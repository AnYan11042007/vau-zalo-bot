import fs from "node:fs";
import path from "node:path";
import { loadDotEnv } from "./env.mjs";
import {
  extractChatsFromUpdates,
  getZaloMe,
  getZaloUpdates,
  parseChatIds,
  sendZaloMessage,
} from "./zalo.mjs";

loadDotEnv();

function saveChatIdsToEnv(newIds) {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return newIds.join(",");
  const current = fs.readFileSync(envPath, "utf8");
  const existingIds = parseChatIds(process.env.ZALO_CHAT_IDS || "");
  const merged = [...new Set([...existingIds, ...newIds])].join(",");

  let updated;
  if (/^ZALO_CHAT_IDS=.*$/m.test(current)) {
    updated = current.replace(/^ZALO_CHAT_IDS=.*$/m, `ZALO_CHAT_IDS=${merged}`);
  } else {
    updated = `${current.trimEnd()}\nZALO_CHAT_IDS=${merged}\n`;
  }
  fs.writeFileSync(envPath, updated, "utf8");
  return merged;
}

async function main() {
  const token = (process.env.ZALO_BOT_TOKEN || "").trim();
  const shouldSave = process.argv.includes("--save");
  const shouldReply = process.argv.includes("--reply");
  const maxSecondsArg = process.argv.find((a) => a.startsWith("--wait="));
  const maxSeconds = maxSecondsArg ? Number(maxSecondsArg.split("=")[1]) || 120 : 120;

  if (!token) {
    console.error("Thiếu ZALO_BOT_TOKEN! Hãy tạo file .env từ .env.example rồi điền token.");
    process.exit(1);
  }

  const me = await getZaloMe({ token });
  const botName = me?.result?.display_name || "Zalo Bot";
  console.log(`✅ Đã kết nối Bot: ${botName} (account: ${me?.result?.account_name || "N/A"})`);
  console.log(`Đang lắng nghe tin nhắn trong tối đa ${maxSeconds} giây...`);
  console.log(`👉 Hãy mở Zalo nhắn 'hi' cho "${botName}" (hoặc @${botName} hi trong nhóm)!`);

  const deadline = Date.now() + maxSeconds * 1000;
  const captured = new Map();

  while (Date.now() < deadline) {
    const remainingSec = Math.max(3, Math.min(20, Math.ceil((deadline - Date.now()) / 1000)));
    const response = await getZaloUpdates({ token, timeout: remainingSec });
    const chats = extractChatsFromUpdates(response);

    if (chats.length > 0) {
      for (const c of chats) {
        captured.set(c.chatId, c);
        console.log(`\n✅ Bắt được chat_id: ${c.chatId} (${c.chatType}) từ ${c.senderName} — "${c.text}"`);
        if (shouldReply) {
          try {
            await sendZaloMessage({
              token,
              chatId: c.chatId,
              text: `✅ Bot ${botName} đã kết nối thành công với cuộc trò chuyện này!\n(chat_id: ${c.chatId})`,
            });
            console.log(`📨 Đã gửi tin nhắn xác nhận về chat_id=${c.chatId}`);
          } catch (err) {
            console.warn(`⚠️ Không gửi được tin xác nhận tới ${c.chatId}: ${err.message}`);
          }
        }
      }
      // Listen briefly (8s) for an optional second chat (e.g., private + group), then finish
      const graceEnd = Date.now() + 8000;
      while (Date.now() < graceEnd) {
        const extra = await getZaloUpdates({ token, timeout: 4 });
        const extraChats = extractChatsFromUpdates(extra);
        for (const c of extraChats) {
          if (!captured.has(c.chatId)) {
            captured.set(c.chatId, c);
            console.log(`\n✅ Bắt thêm chat_id: ${c.chatId} (${c.chatType}) từ ${c.senderName} — "${c.text}"`);
            if (shouldReply) {
              try {
                await sendZaloMessage({
                  token,
                  chatId: c.chatId,
                  text: `✅ Bot ${botName} đã kết nối thành công với cuộc trò chuyện này!\n(chat_id: ${c.chatId})`,
                });
              } catch {
                // ignore
              }
            }
          }
        }
        if (extraChats.length === 0) break;
      }
      break;
    }
  }

  if (captured.size === 0) {
    console.log("\n⏳ Hết thời gian chờ mà chưa nhận được tin nhắn mới.");
    return;
  }

  const ids = [...captured.keys()];
  if (shouldSave) {
    const merged = saveChatIdsToEnv(ids);
    console.log(`\n💾 Đã tự động lưu ZALO_CHAT_IDS=${merged} vào file .env!`);
  } else {
    console.log(`\n👉 ZALO_CHAT_IDS=${ids.join(",")}`);
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
