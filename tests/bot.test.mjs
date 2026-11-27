import test from "node:test";
import assert from "node:assert/strict";
import { parseEventsFromNextHtml, shouldRemindBeforeOpen } from "../src/nrl.mjs";
import { parseFeedXml, findMatchedKeywords, stripHtml } from "../src/rss.mjs";
import { formatNrlEventMessage, formatRssItemMessage } from "../src/formatter.mjs";
import { extractChatsFromUpdates, parseChatIds, truncateMessage } from "../src/zalo.mjs";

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

  const matched = findMatchedKeywords(items[0], ["rèn luyện", "drl", "học bổng"]);
  assert.deepEqual(matched, ["rèn luyện", "drl"]);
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
    registrationOpenAt: "2026-11-28T01:00:00.000Z", // 08:00 VN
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

test("formatters and Zalo helpers produce clean output", () => {
  const msg = formatNrlEventMessage(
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
    { mode: "new" }
  );
  assert.match(msg, /TỌA ĐÀM ANA/);
  assert.match(msg, /\+0\.5 ngày rèn luyện/);
  assert.match(msg, /12\/500/);
  assert.match(msg, /https:\/\/nrl\.vau\.edu\.vn\/events\/ev-1/);

  const rssMsg = formatRssItemMessage(
    { title: "Thông báo ĐRL", summary: "Chi tiết", link: "https://fb.com/1" },
    { name: "Đoàn - Hội VAU", sourceUrl: "https://fb.com" },
    { priorityMatches: ["đrl"] }
  );
  assert.match(rssMsg, /THÔNG BÁO NRL\/ĐRL/);

  assert.deepEqual(parseChatIds("id1, id2; id3\nid4"), ["id1", "id2", "id3", "id4"]);
  assert.equal(truncateMessage("a".repeat(2500), 100).length <= 100, true);
  assert.equal(stripHtml("<p>Hello&nbsp;<b>VAU</b></p>"), "Hello VAU");

  // Single-object Zalo getUpdates response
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
