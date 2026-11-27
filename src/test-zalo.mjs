import { loadDotEnv } from "./env.mjs";
import { parseChatIds, sendZaloMessage } from "./zalo.mjs";
import { formatDateTimeVN } from "./formatter.mjs";

loadDotEnv();

async function main() {
  const token = (process.env.ZALO_BOT_TOKEN || "").trim();
  const chatIds = parseChatIds(process.env.ZALO_CHAT_IDS || "");

  if (!token) {
    console.error("Thiếu ZALO_BOT_TOKEN.");
    process.exit(1);
  }
  if (chatIds.length === 0) {
    console.error("Thiếu ZALO_CHAT_IDS.");
    process.exit(1);
  }

  const text = [
    "✅ [TEST] VAU Zalo Notify Bot đã kết nối thành công!",
    `🕒 Thời gian: ${formatDateTimeVN(new Date())}`,
    "📌 Bot sẽ tự động kiểm tra sự kiện mới tại https://nrl.vau.edu.vn/events và các kênh RSS bạn đã cài đặt.",
  ].join("\n");

  for (const chatId of chatIds) {
    await sendZaloMessage({ token, chatId, text });
    const masked = chatId.length > 4 ? `***${chatId.slice(-4)}` : "***";
    console.log(`✅ Đã gửi tin nhắn test thành công tới chat ${masked}`);
  }
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
