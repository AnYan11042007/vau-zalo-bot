import test from "node:test";
import assert from "node:assert/strict";
import { parseEventsFromNextHtml, shouldRemindBeforeOpen } from "../src/nrl.mjs";
import {
  evaluateRssExpiryReminder,
  extractKeywordLines,
  parseFeedXml,
  parseMultiLineFeeds,
  findMatchedKeywords,
  stripHtml,
} from "../src/rss.mjs";
import {
  formatNrlEventMessage,
  formatRssErrorAlertMessage,
  formatRssExpiryReminderMessage,
  formatRssItemMessage,
} from "../src/formatter.mjs";
import { extractChatsFromUpdates, parseChatIds, truncateMessage } from "../src/zalo.mjs";

const PING_KEYWORDS = ["NRL", "ĐRL", "DRL", "ngày rèn luyện", "điểm rèn luyện"];

test("parseFeedXml parses RSS 2.0 with CDATA and Vietnamese entities", () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[[ĐRL] Thông báo chấm điểm rèn luyện HK1 &amp; nộp minh chứng]]></title>
      <link>https://www.facebook.com/DoanTNHoiSV.VAU/posts/12345</link>
      <guid>fb-12345</guid>
      <pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate>
      <description><![CDATA[<p>Sinh viên VAU lưu ý thời hạn nộp <b>minh chứng ngày rèn luyện</b> trước 30/11.</p>]]></description>
    </item>
  </channel></rss>`;

  const items = parseFeedXml(rss, "doan-hoi");
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "[ĐRL] Thông báo chấm điểm rèn luyện HK1 & nộp minh chứng");
  assert.equal(items[0].link, "https://www.facebook.com/DoanTNHoiSV.VAU/posts/12345");
  assert.match(items[0].summary, /minh chứng ngày rèn luyện/);

  const matched = findMatchedKeywords(items[0], PING_KEYWORDS);
  assert.deepEqual(matched, ["ĐRL", "DRL", "ngày rèn luyện", "điểm rèn luyện"]);
});

test("findMatchedKeywords only triggers on NRL/ĐRL/DRL/ngày rèn luyện/điểm rèn luyện", () => {
  const postWithNrl = { title: "Mở đăng ký cộng 0.5 NRL học kỳ 1", summary: "" };
  const postWithDrl = { title: "Lịch chấm điểm rèn luyện", summary: "" };
  const postNormal = {
    title: "Tưởng nhớ ngày mất cụ Phó bảng Nguyễn Sinh Sắc",
    summary: "Một bức ảnh kỷ niệm đẹp",
  };
  const postFalsePositive = {
    title: "Link kiểm tra https://example.com/abcxyzdrl123",
    summary: "Không liên quan",
  };

  assert.deepEqual(findMatchedKeywords(postWithNrl, PING_KEYWORDS), ["NRL"]);
  assert.deepEqual(findMatchedKeywords(postWithDrl, PING_KEYWORDS), ["điểm rèn luyện"]);
  assert.deepEqual(findMatchedKeywords(postNormal, PING_KEYWORDS), []);
  assert.deepEqual(findMatchedKeywords(postFalsePositive, PING_KEYWORDS), []);
});

test("parseMultiLineFeeds supports multiple channels with names or bare URLs", () => {
  const raw = `
    # Danh sách kênh Facebook
    CLB SV 5 Tốt | https://rss.app/feeds/aaa.xml
    https://rss.app/feeds/bbb.xml | Đoàn Thanh niên
    https://rss.app/feeds/ccc.xml
  `;
  const feeds = parseMultiLineFeeds(raw);
  assert.equal(feeds.length, 3);
  assert.equal(feeds[0].name, "CLB SV 5 Tốt");
  assert.equal(feeds[0].rssUrl, "https://rss.app/feeds/aaa.xml");
  assert.equal(feeds[1].name, "Đoàn Thanh niên");
  assert.equal(feeds[1].rssUrl, "https://rss.app/feeds/bbb.xml");
  assert.equal(feeds[2].name, "");
  assert.equal(feeds[2].rssUrl, "https://rss.app/feeds/ccc.xml");
});

test("parseFeedXml parses Atom feed", () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>tag:vau,2026:1</id>
      <title>Ngày hội tình nguyện VAU</title>
      <link rel="alternate" href="https://example.com/post/1"/>
      <updated>2026-11-28T01:00:00Z</updated>
      <summary>Cộng 0.5 ngày rèn luyện</summary>
    </entry>
  </feed>`;

  const items = parseFeedXml(atom, "atom-test");
  assert.equal(items.length, 1);
  assert.equal(items[0].link, "https://example.com/post/1");
  assert.equal(items[0].title, "Ngày hội tình nguyện VAU");
});

test("shouldRemindBeforeOpen triggers only inside window and not when full", () => {
  const ev = {
    id: "ev1",
    registrationOpenAt: "2026-11-28T01:00:00.000Z",
    registrationCloseAt: "2026-12-01T01:00:00.000Z",
    isFull: false,
  };

  assert.equal(shouldRemindBeforeOpen(ev, Date.parse("2026-11-28T00:10:00.000Z"), 30), false);
  assert.equal(shouldRemindBeforeOpen(ev, Date.parse("2026-11-28T00:40:00.000Z"), 30), true);
  assert.equal(shouldRemindBeforeOpen(ev, Date.parse("2026-11-28T01:10:00.000Z"), 30), true);
  assert.equal(shouldRemindBeforeOpen(ev, Date.parse("2026-11-28T02:00:00.000Z"), 30), false);
  assert.equal(
    shouldRemindBeforeOpen({ ...ev, isFull: true }, Date.parse("2026-11-28T00:45:00.000Z"), 30),
    false
  );
});

test("parseEventsFromNextHtml extracts RSC embedded events", () => {
  const payload = JSON.stringify({
    events: [{ id: "abc123", title: "Hội thảo VAU", pointsPerAttendance: 0.5 }],
    tab: "open",
    totalCount: 1,
  });
  const fakeChunk = `b:["$","div",null,${payload}]`;
  const html = `<script>self.__next_f.push([1,${JSON.stringify(fakeChunk)}])</script>`;
  const events = parseEventsFromNextHtml(html, "https://nrl.vau.edu.vn");
  assert.equal(events.length, 1);
  assert.equal(events[0].url, "https://nrl.vau.edu.vn/events/abc123");
});

test("FetchRSS watermark removal, generic title cleanup, and extractKeywordLines", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title>Photos from CLB Sinh viên 5 tốt Học viện Hàng không Việt Nam's post</title>
      <link>https://www.facebook.com/123/posts/456</link>
      <description><![CDATA[📣 MỞ LINK ĐĂNG KÝ NGÀY HỘI<br/>- Quyền lợi: Cộng 0.5 NRL và 2 điểm rèn luyện.<br/>- Giải Nhất: 2.5 NRL cho mỗi thành viên.<br/>(Feed generated with FetchRSS )]]></description>
    </item>
  </channel></rss>`;

  const items = parseFeedXml(xml, "fetchrss-test");
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "📣 MỞ LINK ĐĂNG KÝ NGÀY HỘI");
  assert.doesNotMatch(items[0].summary, /FetchRSS/i);

  const lines = extractKeywordLines(items[0], PING_KEYWORDS);
  assert.deepEqual(lines, [
    "Quyền lợi: Cộng 0.5 NRL và 2 điểm rèn luyện.",
    "Giải Nhất: 2.5 NRL cho mỗi thành viên.",
  ]);

  const msg = formatRssItemMessage(
    items[0],
    { name: "CLB SV 5 Tốt", sourceUrl: "https://fb.com" },
    { pingMatches: ["NRL", "điểm rèn luyện"], keywordLines: lines }
  );
  assert.match(msg.text, /^@All 🚨 \[NRL \/ ĐRL\] CLB SV 5 Tốt/);
  assert.match(msg.text, /🎯 Thông tin NRL \/ ĐRL trong bài:/);
  assert.match(msg.text, /• Quyền lợi: Cộng 0\.5 NRL và 2 điểm rèn luyện\./);
  assert.equal(msg.textStyles.length, 2);
});

test("RSS expiry countdown and error alert messages work accurately in VN timezone", () => {
  // 2026-12-03 08:00 VN = 2026-12-03T01:00:00Z -> 1 day before 2026-12-04
  const oneDayBefore = evaluateRssExpiryReminder(
    "2026-12-04",
    Date.parse("2026-12-03T01:00:00Z"),
    "Asia/Ho_Chi_Minh"
  );
  assert.deepEqual(oneDayBefore, { todayKey: "2026-12-03", daysLeft: 1 });

  const onExpiryDay = evaluateRssExpiryReminder(
    "2026-12-04",
    Date.parse("2026-12-04T02:00:00Z"),
    "Asia/Ho_Chi_Minh"
  );
  assert.deepEqual(onExpiryDay, { todayKey: "2026-12-04", daysLeft: 0 });

  const reminderMsg = formatRssExpiryReminderMessage({
    expiryDateStr: "2026-12-04",
    daysLeft: 1,
  });
  assert.match(reminderMsg.text, /CÒN 1 NGÀY NỮA HẾT HẠN/);
  assert.match(reminderMsg.text, /04\/12\/2026/);
  assert.deepEqual(reminderMsg.textStyles[0].st, ["b", "c_db342e"]);

  const errMsg = formatRssErrorAlertMessage({
    feedName: "Đoàn Thanh niên VAU",
    errorMessage: "HTTP 403",
    consecutiveErrors: 2,
  });
  assert.match(errMsg.text, /Đoàn Thanh niên VAU/);
  assert.match(errMsg.text, /2 lượt liên tiếp/);
});

test("formatters add @All + red textStyles ONLY when matched", () => {
  const nrlMsg = formatNrlEventMessage(
    {
      id: "ev-1",
      title: "TỌA ĐÀM ANA",
      pointsPerAttendance: 0.5,
      registrationOpenAt: "2026-11-28T01:00:00.000Z",
      registrationCloseAt: "2026-12-01T01:00:00.000Z",
      startAt: "2026-12-03T01:00:00.000Z",
      capacity: 500,
      registrationCount: 12,
      isFull: false,
      url: "https://nrl.vau.edu.vn/events/ev-1",
      academicTerm: { yearRange: "2026-2027", semester: "SEMESTER_1" },
    },
    { mode: "new", pingAll: true }
  );
  assert.match(nrlMsg.text, /^@All /);
  assert.deepEqual(nrlMsg.textStyles[0].st, ["b", "c_db342e"]);

  const rssPing = formatRssItemMessage(
    { title: "Thông báo ĐRL", summary: "Chi tiết", link: "https://fb.com/1" },
    { name: "Đoàn - Hội VAU", sourceUrl: "https://fb.com" },
    { pingMatches: ["ĐRL"] }
  );
  assert.match(rssPing.text, /^@All 🚨 \[NRL \/ ĐRL\] Đoàn - Hội VAU/);
  assert.deepEqual(rssPing.textStyles[0].st, ["b", "c_db342e"]);

  const rssNoPing = formatRssItemMessage(
    { title: "Tin tức chung", summary: "Chi tiết", link: "https://fb.com/2" },
    { name: "CLB Lý luận trẻ", sourceUrl: "https://fb.com" },
    { pingMatches: [] }
  );
  assert.doesNotMatch(rssNoPing.text, /@All/);
  assert.deepEqual(rssNoPing.textStyles[0].st, ["b"]);

  assert.deepEqual(parseChatIds("id1, id2; id3\nid4"), ["id1", "id2", "id3", "id4"]);
  assert.equal(truncateMessage("a".repeat(2500), 100).length <= 100, true);
  assert.equal(stripHtml("<p>Hello&nbsp;<b>VAU</b></p>"), "Hello VAU");

  const chatsSingle = extractChatsFromUpdates({
    ok: true,
    result: {
      event_name: "message.text.received",
      message: {
        chat: { id: "chat_abc", chat_type: "PRIVATE" },
        from: { id: "user_1", display_name: "Sinh Vien" },
        text: "hi",
      },
    },
  });
  assert.equal(chatsSingle.length, 1);
  assert.equal(chatsSingle[0].chatId, "chat_abc");
});
