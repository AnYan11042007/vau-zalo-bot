import crypto from "node:crypto";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; VAU-NRL-NotifyBot/1.0; +https://github.com)";

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

export function decodeHtmlEntities(input = "") {
  return String(input).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? full;
  });
}

export function stripHtml(input = "") {
  const withoutCdata = String(input)
    .replace(/^<!\[CDATA\[/, "")
    .replace(/\]\]>$/, "");
  const withBreaks = withoutCdata
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n");
  const stripped = withBreaks.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(stripped)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function unwrapCdata(raw = "") {
  const trimmed = raw.trim();
  const cdata = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return cdata ? cdata[1] : trimmed;
}

function extractTag(block, tagName) {
  const regex = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`,
    "i"
  );
  const match = block.match(regex);
  return match ? unwrapCdata(match[1]) : "";
}

function extractAtomLink(block) {
  const alt = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (alt) return decodeHtmlEntities(alt[1].trim());
  const any = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (any) return decodeHtmlEntities(any[1].trim());
  const textLink = extractTag(block, "link");
  return decodeHtmlEntities(textLink.trim());
}

function buildStableId(feedId, guid, link, title) {
  const seed = (guid || link || title || "").trim();
  const hash = crypto.createHash("sha256").update(`${feedId}::${seed}`).digest("hex").slice(0, 16);
  return `${feedId}:${hash}`;
}

/**
 * Parse RSS 2.0 (<item>) or Atom (<entry>) XML into normalized feed items.
 */
export function parseFeedXml(xml, feedId = "rss") {
  const items = [];

  // RSS 2.0
  const rssItems = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)];
  for (const m of rssItems) {
    const block = m[1];
    const title = stripHtml(extractTag(block, "title"));
    const link = decodeHtmlEntities(extractTag(block, "link").trim());
    const guid = stripHtml(extractTag(block, "guid"));
    const description = stripHtml(
      extractTag(block, "content:encoded") || extractTag(block, "description")
    );
    const pubDate = stripHtml(
      extractTag(block, "pubDate") || extractTag(block, "dc:date")
    );

    if (!title && !description && !link) continue;
    items.push({
      id: buildStableId(feedId, guid, link, title),
      title: title || description.slice(0, 100) || "Thông báo mới",
      link,
      summary: description,
      publishedAt: pubDate || null,
    });
  }

  if (items.length > 0) return items;

  // Atom
  const atomEntries = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)];
  for (const m of atomEntries) {
    const block = m[1];
    const title = stripHtml(extractTag(block, "title"));
    const link = extractAtomLink(block);
    const guid = stripHtml(extractTag(block, "id"));
    const summary = stripHtml(
      extractTag(block, "content") || extractTag(block, "summary")
    );
    const publishedAt = stripHtml(
      extractTag(block, "published") || extractTag(block, "updated")
    );

    if (!title && !summary && !link) continue;
    items.push({
      id: buildStableId(feedId, guid, link, title),
      title: title || summary.slice(0, 100) || "Thông báo mới",
      link,
      summary,
      publishedAt: publishedAt || null,
    });
  }

  return items;
}

export function normalizeVietnamese(text = "") {
  return String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

/**
 * Returns matched keywords (case-insensitive, supports both exact and accent-folded matching).
 */
export function findMatchedKeywords(item, keywords = []) {
  if (!Array.isArray(keywords) || keywords.length === 0) return [];
  const haystackRaw = `${item.title || ""}\n${item.summary || ""}`.toLowerCase();
  const haystackFolded = normalizeVietnamese(haystackRaw);

  const matched = [];
  for (const kw of keywords) {
    const clean = String(kw || "").trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    const folded = normalizeVietnamese(clean);
    if (haystackRaw.includes(lower) || (folded.length >= 3 && haystackFolded.includes(folded))) {
      matched.push(clean);
    }
  }
  return matched;
}

export function resolveConfiguredFeeds(rssConfig = {}, env = process.env) {
  const feeds = [];
  const baseFeeds = Array.isArray(rssConfig.feeds) ? rssConfig.feeds : [];

  for (const feed of baseFeeds) {
    const envUrl = feed.rssUrlEnv ? (env[feed.rssUrlEnv] || "").trim() : "";
    const url = envUrl || (feed.rssUrl || "").trim();
    if (!url) continue;
    feeds.push({
      id: feed.id || "rss-feed",
      name: feed.name || feed.id || "RSS Feed",
      sourceUrl: feed.sourceUrl || url,
      rssUrl: url,
      keywords: Array.isArray(feed.keywords) ? feed.keywords : [],
    });
  }

  const extraRaw = (env.EXTRA_RSS_FEEDS_JSON || "").trim();
  if (extraRaw) {
    try {
      const extra = JSON.parse(extraRaw);
      if (Array.isArray(extra)) {
        for (const feed of extra) {
          if (!feed?.rssUrl) continue;
          feeds.push({
            id: feed.id || `extra-${feeds.length + 1}`,
            name: feed.name || feed.id || "Kênh theo dõi",
            sourceUrl: feed.sourceUrl || feed.rssUrl,
            rssUrl: String(feed.rssUrl).trim(),
            keywords: Array.isArray(feed.keywords) ? feed.keywords : [],
          });
        }
      }
    } catch (err) {
      console.warn(`[RSS] EXTRA_RSS_FEEDS_JSON invalid JSON: ${err.message}`);
    }
  }

  return feeds;
}

export async function fetchRssFeed(feed, fetchImpl = fetch) {
  const res = await fetchImpl(feed.rssUrl, {
    headers: {
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "User-Agent": DEFAULT_USER_AGENT,
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`RSS feed "${feed.name}" returned HTTP ${res.status}`);
  }

  const xml = await res.text();
  return parseFeedXml(xml, feed.id);
}
