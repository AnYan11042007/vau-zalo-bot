const DEFAULT_ZALO_API_BASE = "https://bot-api.zapps.me";
const MAX_ZALO_TEXT_LENGTH = 1850;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function truncateMessage(text, maxLength = MAX_ZALO_TEXT_LENGTH) {
  const str = String(text ?? "").trim();
  if (str.length <= maxLength) return str;
  return `${str.slice(0, maxLength - 20).trimEnd()}\n… (xem thêm ở link)`;
}

export function parseChatIds(raw = "") {
  return String(raw)
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Call a Zalo Bot Platform method without ever exposing BOT_TOKEN in error messages.
 */
async function callZaloApi({
  token,
  method,
  body = {},
  apiBase = process.env.ZALO_API_BASE || DEFAULT_ZALO_API_BASE,
  fetchImpl = fetch,
  retries = 2,
}) {
  if (!token) {
    throw new Error("Thiếu ZALO_BOT_TOKEN. Hãy cấu hình trong .env hoặc GitHub Secrets.");
  }

  const cleanBase = apiBase.replace(/\/+$/, "");
  const url = `${cleanBase}/bot${token}/${method}`;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(35000),
      });

      const rawText = await res.text();
      let payload = null;
      try {
        payload = rawText ? JSON.parse(rawText) : null;
      } catch {
        payload = { raw: rawText.slice(0, 300) };
      }

      if (res.ok && payload?.ok !== false) {
        return payload;
      }

      const desc =
        payload?.description ||
        payload?.message ||
        payload?.error_message ||
        `HTTP ${res.status}`;
      const isRetryable = res.status === 429 || res.status >= 500;
      lastError = new Error(`Zalo API ${method} lỗi: ${desc} (HTTP ${res.status})`);

      if (!isRetryable || attempt === retries) {
        throw lastError;
      }
    } catch (err) {
      // Mask token just in case underlying fetch error includes URL
      const safeMsg = String(err?.message || err).replaceAll(token, "***");
      lastError = new Error(safeMsg);
      if (attempt === retries) throw lastError;
    }

    await sleep(1000 * (attempt + 1));
  }

  throw lastError;
}

export async function sendZaloMessage({
  token,
  chatId,
  text,
  textStyles,
  apiBase,
  fetchImpl = fetch,
}) {
  const cleanText = truncateMessage(text);
  const body = {
    chat_id: String(chatId),
    text: cleanText,
  };
  if (Array.isArray(textStyles) && textStyles.length > 0) {
    body.text_styles = textStyles;
  }
  return callZaloApi({
    token,
    method: "sendMessage",
    body,
    apiBase,
    fetchImpl,
  });
}

export async function getZaloMe({
  token,
  apiBase,
  fetchImpl = fetch,
}) {
  return callZaloApi({
    token,
    method: "getMe",
    body: {},
    apiBase,
    fetchImpl,
    retries: 1,
  });
}

export async function getZaloUpdates({
  token,
  timeout = 15,
  apiBase,
  fetchImpl = fetch,
}) {
  try {
    return await callZaloApi({
      token,
      method: "getUpdates",
      body: { timeout },
      apiBase,
      fetchImpl,
      retries: 0,
    });
  } catch (err) {
    if (/request timeout/i.test(err.message)) {
      return { ok: true, result: null, timedOut: true };
    }
    throw err;
  }
}

/**
 * Normalize getUpdates payload (Zalo Bot API may return a single object or an array in `result`).
 */
export function extractChatsFromUpdates(response) {
  const result = response?.result;
  const list = Array.isArray(result) ? result : result ? [result] : [];
  const chats = [];

  for (const item of list) {
    const msg = item?.message || item?.edited_message || item;
    const chatId = msg?.chat?.id || msg?.from?.id;
    if (!chatId) continue;
    chats.push({
      chatId: String(chatId),
      chatType: msg?.chat?.chat_type || "UNKNOWN",
      senderName: msg?.from?.display_name || msg?.from?.name || "Unknown",
      text: msg?.text || "",
      eventName: item?.event_name || "update",
    });
  }

  return chats;
}
