export function formatDateTimeVN(isoOrDate, timezone = "Asia/Ho_Chi_Minh") {
  if (!isoOrDate) return "Chưa rõ";
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return String(isoOrDate);

  const formatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  });
  return formatter.format(date);
}

function formatSemester(academicTerm) {
  if (!academicTerm) return "";
  const semMap = {
    SEMESTER_1: "HK1",
    SEMESTER_2: "HK2",
    SEMESTER_3: "HK Hè",
  };
  const sem = semMap[academicTerm.semester] || academicTerm.semester || "";
  const year = academicTerm.yearRange || "";
  return [sem, year].filter(Boolean).join(" • ");
}

function shorten(text, maxLen = 220) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildHeaderStyle(headerLine, highlightRed = false) {
  return [
    {
      start: 0,
      len: headerLine.length,
      st: highlightRed ? ["b", "c_db342e"] : ["b"],
    },
  ];
}

export function formatNrlEventMessage(
  event,
  { mode = "new", timezone = "Asia/Ho_Chi_Minh", pingAll = true } = {}
) {
  const prefix = pingAll ? "@All " : "";
  const header =
    mode === "remind_open"
      ? `${prefix}⏰ [VAU NRL] SẮP MỞ ĐĂNG KÝ SỰ KIỆN!`
      : `${prefix}🆕 [VAU NRL] SỰ KIỆN NGÀY RÈN LUYỆN MỚI`;

  const points =
    event.pointsPerAttendance !== undefined && event.pointsPerAttendance !== null
      ? `+${event.pointsPerAttendance} ngày rèn luyện`
      : "Xem trên trang";

  const slotInfo = event.capacity
    ? `${event.registrationCount ?? 0}/${event.capacity}${event.isFull ? " (ĐÃ FULL)" : ""}`
    : `${event.registrationCount ?? 0} đã đăng ký`;

  const lines = [
    header,
    "",
    `📌 ${event.title}`,
    `⭐ Quyền lợi: ${points}`,
    `📝 Mở ĐK: ${formatDateTimeVN(event.registrationOpenAt, timezone)}`,
    `⏳ Đóng ĐK: ${formatDateTimeVN(event.registrationCloseAt, timezone)}`,
    `📅 Diễn ra: ${formatDateTimeVN(event.startAt, timezone)}`,
  ];

  if (event.location) {
    lines.push(`📍 Địa điểm: ${event.location}`);
  }
  lines.push(`👥 Slot: ${slotInfo}`);

  const term = formatSemester(event.academicTerm);
  if (term) {
    lines.push(`🎓 Học kỳ: ${term}`);
  }

  const desc = shorten(event.description, 180);
  if (desc) {
    lines.push("", `ℹ️ ${desc}`);
  }

  lines.push("", `🔗 Đăng ký ngay: ${event.url}`);

  return {
    text: lines.join("\n"),
    textStyles: buildHeaderStyle(header, pingAll),
  };
}

export function formatRssItemMessage(
  item,
  feed,
  { pingMatches = [], keywordLines = [], timezone = "Asia/Ho_Chi_Minh" } = {}
) {
  const shouldPing = pingMatches.length > 0;
  const feedLabel = feed.name || "Fanpage";
  const header = shouldPing
    ? `@All 🚨 [NRL / ĐRL] ${feedLabel}`
    : `📢 [THÔNG BÁO MỚI] ${feedLabel}`;

  const cleanTitle = String(item.title || "").replace(/\s+/g, " ").trim();
  const preview = shorten(item.summary, 300);
  const titleStem = cleanTitle.replace(/\.{3}|…$/g, "").trim().slice(0, 40);
  const isDuplicatePreview =
    Boolean(preview) &&
    Boolean(titleStem) &&
    preview.toLowerCase().startsWith(titleStem.toLowerCase());

  const lines = [header, "", `📌 ${isDuplicatePreview ? preview : cleanTitle}`];

  if (item.publishedAt) {
    const parsed = new Date(item.publishedAt);
    const formatted = Number.isNaN(parsed.getTime())
      ? item.publishedAt
      : formatDateTimeVN(parsed, timezone);
    lines.push(`🕒 Thời gian: ${formatted}`);
  }

  const sectionLabel = "🎯 Thông tin NRL / ĐRL trong bài:";
  if (shouldPing) {
    if (keywordLines.length > 0) {
      lines.push("", sectionLabel);
      for (const kl of keywordLines) {
        lines.push(`• ${kl}`);
      }
    } else {
      lines.push(`🏷️ Từ khóa khớp: ${pingMatches.slice(0, 5).join(", ")}`);
    }
  }

  if (preview && !isDuplicatePreview && preview !== cleanTitle) {
    lines.push("", preview);
  }

  const link = item.link || feed.sourceUrl;
  if (link) {
    lines.push("", `🔗 Xem chi tiết: ${link}`);
  }

  const text = lines.join("\n");
  const textStyles = buildHeaderStyle(header, shouldPing);
  if (shouldPing && keywordLines.length > 0) {
    const secIdx = text.indexOf(sectionLabel);
    if (secIdx !== -1) {
      textStyles.push({
        start: secIdx,
        len: sectionLabel.length,
        st: ["b", "c_f27806"],
      });
    }
  }

  return { text, textStyles };
}

export function formatRssExpiryReminderMessage({ expiryDateStr, daysLeft }) {
  const header =
    daysLeft <= 0
      ? "⚠️ [NHẮC HẾT HẠN RSS] LINK RSS.APP ĐÃ ĐẾN HẠN HÔM NAY!"
      : `⏰ [NHẮC HẾT HẠN RSS] LINK RSS.APP CÒN ${daysLeft} NGÀY NỮA HẾT HẠN!`;

  const [y, m, d] = String(expiryDateStr).split("-");
  const dateVN = y && m && d ? `${d}/${m}/${y}` : expiryDateStr;

  const lines = [
    header,
    "",
    `📅 Ngày hết hạn dùng thử dự kiến: ${dateVN}`,
    "👉 Bạn hãy tạo 3 link RSS mới (từ RSS.app) rồi cập nhật lại vào Secret FB_RSS_URL trên GitHub (và cập nhật ngày mới trong config.json nếu muốn nhắc tiếp) để không bị gián đoạn thông báo Facebook nhé!",
  ];

  const text = lines.join("\n");
  return { text, textStyles: buildHeaderStyle(header, true) };
}

export function formatRssErrorAlertMessage({ feedName, errorMessage, consecutiveErrors }) {
  const header = "⚠️ [CẢNH BÁO BOT] LINK RSS ĐANG BỊ LỖI / CÓ THỂ ĐÃ HẾT HẠN!";
  const lines = [
    header,
    "",
    `📌 Kênh: ${feedName}`,
    `❗ Lỗi (${consecutiveErrors} lượt liên tiếp): ${errorMessage}`,
    "",
    "👉 Nếu gói dùng thử RSS.app đã hết hạn, bạn hãy tạo link RSS mới rồi dán đè vào Secret FB_RSS_URL trên GitHub nhé!",
  ];

  const text = lines.join("\n");
  return { text, textStyles: buildHeaderStyle(header, true) };
}
