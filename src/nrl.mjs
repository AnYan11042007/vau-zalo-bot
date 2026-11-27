const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; VAU-NRL-NotifyBot/1.0; +https://nrl.vau.edu.vn/events)";

/**
 * Fetch paginated public events for a single status from https://nrl.vau.edu.vn/api/events
 */
export async function fetchNrlEventsByStatus({
  baseUrl = "https://nrl.vau.edu.vn",
  status = "open",
  pageSize = 20,
  maxPages = 5,
  fetchImpl = fetch,
} = {}) {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const all = [];
  const seen = new Set();

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      status,
      page: String(page),
      pageSize: String(pageSize),
    });
    const url = `${cleanBase}/api/events?${params.toString()}`;
    const res = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`NRL API returned HTTP ${res.status} for status=${status}`);
    }

    const data = await res.json();
    const events = Array.isArray(data?.events) ? data.events : [];
    for (const ev of events) {
      if (!ev?.id || seen.has(ev.id)) continue;
      seen.add(ev.id);
      all.push({
        ...ev,
        _tabStatus: status,
        url: `${cleanBase}/events/${ev.id}`,
      });
    }

    const total = Number(data?.total ?? events.length);
    if (all.length >= total || events.length < pageSize) {
      break;
    }
  }

  return all;
}

/**
 * Fallback parser: extract events embedded in Next.js RSC script payload on /events
 */
export function parseEventsFromNextHtml(html, baseUrl = "https://nrl.vau.edu.vn") {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const matches = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)];
  for (const m of matches) {
    if (!m[1].includes("events") || !m[1].includes("totalCount")) continue;
    try {
      const decoded = JSON.parse(`"${m[1]}"`);
      const idx = decoded.indexOf('{"events":');
      if (idx === -1) continue;

      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;

      for (let i = idx; i < decoded.length; i++) {
        const ch = decoded[i];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === "\\") {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }
        if (ch === '"') {
          inString = true;
        } else if (ch === "{") {
          depth++;
        } else if (ch === "}") {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }

      if (end > idx) {
        const parsed = JSON.parse(decoded.slice(idx, end));
        if (Array.isArray(parsed.events)) {
          return parsed.events.map((ev) => ({
            ...ev,
            _tabStatus: parsed.tab || "open",
            url: `${cleanBase}/events/${ev.id}`,
          }));
        }
      }
    } catch {
      // Ignore malformed chunk and try next
    }
  }
  return [];
}

/**
 * Fetch all active/upcoming public events from nrl.vau.edu.vn (no login required).
 */
export async function fetchAllNrlEvents(nrlConfig = {}, fetchImpl = fetch) {
  const baseUrl = (nrlConfig.baseUrl || "https://nrl.vau.edu.vn").replace(/\/+$/, "");
  const statuses =
    Array.isArray(nrlConfig.statuses) && nrlConfig.statuses.length > 0
      ? nrlConfig.statuses
      : ["open", "ongoing_or_upcoming"];
  const pageSize = Number(nrlConfig.pageSize || 20);

  const byId = new Map();
  let apiSucceeded = false;

  for (const status of statuses) {
    try {
      const list = await fetchNrlEventsByStatus({
        baseUrl,
        status,
        pageSize,
        fetchImpl,
      });
      apiSucceeded = true;
      for (const ev of list) {
        if (!byId.has(ev.id)) {
          byId.set(ev.id, ev);
        }
      }
    } catch (err) {
      console.warn(`[NRL] API status=${status} failed: ${err.message}`);
    }
  }

  if (!apiSucceeded) {
    console.warn("[NRL] Falling back to HTML RSC parsing on /events...");
    const res = await fetchImpl(`${baseUrl}/events`, {
      headers: { "User-Agent": DEFAULT_USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`NRL /events fallback returned HTTP ${res.status}`);
    }
    const html = await res.text();
    for (const ev of parseEventsFromNextHtml(html, baseUrl)) {
      if (!byId.has(ev.id)) {
        byId.set(ev.id, ev);
      }
    }
  }

  return [...byId.values()];
}

/**
 * Decide whether an already-seen event should trigger a "registration opening soon" reminder.
 * Triggers when now is within [openAt - remindBeforeOpenMinutes, openAt + 15min]
 * and registration is not closed or full.
 */
export function shouldRemindBeforeOpen(event, nowMs, remindBeforeOpenMinutes = 30) {
  if (!remindBeforeOpenMinutes || remindBeforeOpenMinutes <= 0) return false;
  if (!event?.registrationOpenAt) return false;
  if (event.isFull) return false;

  const openMs = Date.parse(event.registrationOpenAt);
  if (Number.isNaN(openMs)) return false;

  if (event.registrationCloseAt) {
    const closeMs = Date.parse(event.registrationCloseAt);
    if (!Number.isNaN(closeMs) && nowMs >= closeMs) return false;
  }

  const windowStart = openMs - remindBeforeOpenMinutes * 60 * 1000;
  const windowEnd = openMs + 15 * 60 * 1000;
  return nowMs >= windowStart && nowMs <= windowEnd;
}
