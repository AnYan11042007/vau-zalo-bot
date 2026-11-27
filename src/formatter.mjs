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

export function formatNrlEventMessage(event, { mode = "new", timezone = "Asia/Ho_Chi_Minh" } = {}) {
  const header =
    mode === "remind_open"
      ? "⏰ [VAU NRL] SẮP MỞ ĐĂNG KÝ SỰ KIỆN!"
      : "🆕 [VAU NRL] SỰ KIỆN NGÀY RÈN LUYỆN MỚI";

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
  return lines.join("\n");
}

export function formatRssItemMessage(
  item,
  feed,
  { priorityMatches = [], timezone = "Asia/Ho_Chi_Minh" } = {}
) {
  const isPriority = priorityMatches.length > 0;
  const header = isPriority
    ? `🔥 [THÔNG BÁO NRL/ĐRL] ${feed.name}`
    : `📢 [THÔNG BÁO MỚI] ${feed.name}`;

  const lines = [header, "", `📌 ${item.title}`];

  if (item.publishedAt) {
    const parsed = new Date(item.publishedAt);
    const formatted = Number.isNaN(parsed.getTime())
      ? item.publishedAt
      : formatDateTimeVN(parsed, timezone);
    lines.push(`🕒 Thời gian: ${formatted}`);
  }

  if (isPriority) {
    lines.push(`🏷️ Từ khóa khớp: ${priorityMatches.slice(0, 4).join(", ")}`);
  }

  const preview = shorten(item.summary, 280);
  if (preview && preview !== item.title) {
    lines.push("", preview);
  }

  const link = item.link || feed.sourceUrl;
  if (link) {
    lines.push("", `🔗 Xem chi tiết: ${link}`);
  }

  return lines.join("\n");
}
