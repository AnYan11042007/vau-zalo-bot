import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv, isTruthy } from "./env.mjs";
import { fetchAllNrlEvents, shouldRemindBeforeOpen } from "./nrl.mjs";
import {
  evaluateRssExpiryReminder,
  extractKeywordLines,
  fetchRssFeed,
  findMatchedKeywords,
  resolveConfiguredFeeds,
} from "./rss.mjs";
import {
  formatNrlEventMessage,
  formatRssErrorAlertMessage,
  formatRssExpiryReminderMessage,
  formatRssItemMessage,
} from "./formatter.mjs";
import { parseChatIds, sendZaloMessage } from "./zalo.mjs";
import { loadState, saveState } from "./state.mjs";

loadDotEnv();

const ROOT_DIR = process.cwd();
const CONFIG_PATH = path.resolve(ROOT_DIR, process.env.CONFIG_PATH || "config.json");
const STATE_PATH = path.resolve(ROOT_DIR, process.env.STATE_PATH || "data/state.json");

function loadConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

function maskChatId(chatId) {
  const s = String(chatId || "");
  if (s.length <= 4) return "***";
  return `***${s.slice(-4)}`;
}

async function deliverMessages(notifications, { dryRun, token, chatIds }) {
  if (notifications.length === 0) return { delivered: [], failed: [] };

  const delivered = [];
  const failed = [];

  if (dryRun) {
    console.log(`\n========== DRY RUN: ${notifications.length} thông báo sẽ được gửi ==========`);
    for (const [idx, item] of notifications.entries()) {
      console.log(`\n--- [${idx + 1}/${notifications.length}] (${item.type}:${item.id}) ---`);
      console.log(item.text);
      delivered.push(item);
    }
    console.log("\n=====================================================================\n");
    return { delivered, failed };
  }

  if (!token) {
    throw new Error("Thiếu biến môi trường ZALO_BOT_TOKEN.");
  }
  if (chatIds.length === 0) {
    throw new Error("Thiếu biến môi trường ZALO_CHAT_IDS (chạy `npm run get-chat-id` để lấy).");
  }

  for (const item of notifications) {
    let anySuccess = false;
    for (const chatId of chatIds) {
      try {
        await sendZaloMessage({
          token,
          chatId,
          text: item.text,
          textStyles: item.textStyles,
        });
        anySuccess = true;
        console.log(`[Zalo] Đã gửi (${item.type}:${item.id}) tới chat ${maskChatId(chatId)}`);
      } catch (err) {
        console.error(`[Zalo] Lỗi gửi (${item.type}:${item.id}) tới chat ${maskChatId(chatId)}: ${err.message}`);
      }
    }

    if (anySuccess) {
      delivered.push(item);
    } else {
      failed.push(item);
    }
  }

  return { delivered, failed };
}

export async function runBot({ dryRun = false, nowMs = Date.now() } = {}) {
  const config = loadConfig();
  const state = loadState(STATE_PATH);
  const initialFingerprint = JSON.stringify({
    nrl: state.nrl,
    rss: state.rss,
  });
  const timezone = config.timezone || "Asia/Ho_Chi_Minh";
  const maxPerRun = Number(config.maxNotificationsPerRun || 10);

  const token = (process.env.ZALO_BOT_TOKEN || "").trim();
  const chatIds = parseChatIds(process.env.ZALO_CHAT_IDS || "");

  const queue = [];
  const pendingMarkNrlSeen = [];
  const pendingMarkNrlReminded = [];
  const pendingMarkRssSeen = [];
  const pendingMarkRssFeedSeeded = [];

  let sourcesAttempted = 0;
  let sourcesSucceeded = 0;

  // 1. Check VAU Ngày Rèn Luyện (https://nrl.vau.edu.vn/events)
  if (config.nrl?.enabled !== false) {
    sourcesAttempted++;
    try {
      const events = await fetchAllNrlEvents(config.nrl);
      sourcesSucceeded++;
      console.log(`[NRL] Lấy được ${events.length} sự kiện công khai từ ${config.nrl.baseUrl}`);

      const seenSet = new Set(state.nrl.seenIds);
      const remindedSet = new Set(state.nrl.remindedOpenIds);
      const isFirstNrlRun = !state.nrl.seeded;
      const notifyExistingOnFirstRun = config.nrl.notifyExistingOnFirstRun !== false;
      const remindMins = Number(config.nrl.remindBeforeOpenMinutes ?? 30);
      const nrlPingAll = config.nrl.pingAll !== false;

      for (const ev of events) {
        const isNew = !seenSet.has(ev.id);

        if (isNew) {
          if (isFirstNrlRun && !notifyExistingOnFirstRun) {
            pendingMarkNrlSeen.push(ev.id);
          } else {
            const msg = formatNrlEventMessage(ev, { mode: "new", timezone, pingAll: nrlPingAll });
            queue.push({
              type: "nrl_new",
              id: ev.id,
              text: msg.text,
              textStyles: msg.textStyles,
              onDelivered: () => {
                state.nrl.seenIds.push(ev.id);
                if (shouldRemindBeforeOpen(ev, nowMs, remindMins)) {
                  state.nrl.remindedOpenIds.push(ev.id);
                }
              },
            });
          }
        } else if (
          !remindedSet.has(ev.id) &&
          shouldRemindBeforeOpen(ev, nowMs, remindMins)
        ) {
          const msg = formatNrlEventMessage(ev, { mode: "remind_open", timezone, pingAll: nrlPingAll });
          queue.push({
            type: "nrl_remind_open",
            id: ev.id,
            text: msg.text,
            textStyles: msg.textStyles,
            onDelivered: () => {
              state.nrl.remindedOpenIds.push(ev.id);
            },
          });
        }
      }

      if (isFirstNrlRun && events.length > 0) {
        state.nrl.seeded = true;
      }
    } catch (err) {
      console.error(`[NRL] Lỗi khi kiểm tra nrl.vau.edu.vn: ${err.message}`);
    }
  }

  // 2. Check RSS / Atom feeds (Fanpage Facebook DoanTNHoiSV.VAU qua RSS, website khác...)
  if (config.rss?.enabled !== false) {
    const feeds = resolveConfiguredFeeds(config.rss, process.env);
    if (feeds.length === 0) {
      console.log(
        "[RSS] Chưa cấu hình URL RSS nào (đặt FB_RSS_URL trong .env / GitHub Secrets để theo dõi Fanpage Facebook)."
      );
    }

    const seenRss = new Set(state.rss.seenIds);
    const seededFeeds = new Set(state.rss.seededFeedIds);
    const feedErrors = state.rss.feedErrors || (state.rss.feedErrors = {});
    const expiryRemindedDates = new Set(state.rss.expiryRemindedDates || []);
    const pingKeywords =
      config.rss.pingKeywords ||
      config.rss.priorityKeywords || [
        "NRL",
        "ĐRL",
        "DRL",
        "ngày rèn luyện",
        "điểm rèn luyện",
      ];
    const initialSendLimit = Number(config.rss.initialItemsToSendOnFirstRun ?? 1);
    const alertAfterErrors = Number(config.rss.alertAfterConsecutiveErrors ?? 2);
    const errorCooldownMs = Number(config.rss.errorAlertCooldownHours ?? 24) * 60 * 60 * 1000;

    // Scheduled reminder before/on RSS.app trial expiration date
    const expiryDateStr = (config.rss.expiryReminderDate || "").trim();
    const remindDaysBefore = Number(config.rss.remindDaysBeforeExpiry ?? 1);
    if (feeds.length > 0 && expiryDateStr) {
      const expiryEval = evaluateRssExpiryReminder(expiryDateStr, nowMs, timezone);
      if (
        expiryEval &&
        expiryEval.daysLeft <= remindDaysBefore &&
        expiryEval.daysLeft >= 0 &&
        !expiryRemindedDates.has(expiryEval.todayKey)
      ) {
        const msg = formatRssExpiryReminderMessage({
          expiryDateStr,
          daysLeft: expiryEval.daysLeft,
        });
        queue.push({
          type: "rss_expiry_reminder",
          id: `expiry:${expiryEval.todayKey}`,
          text: msg.text,
          textStyles: msg.textStyles,
          onDelivered: () => {
            state.rss.expiryRemindedDates.push(expiryEval.todayKey);
          },
        });
      }
    }

    for (const feed of feeds) {
      sourcesAttempted++;
      try {
        const items = await fetchRssFeed(feed);
        sourcesSucceeded++;
        if (feedErrors[feed.id]) {
          delete feedErrors[feed.id];
        }
        console.log(`[RSS] "${feed.name}": lấy được ${items.length} bài viết`);

        const isFirstFeedRun = !seededFeeds.has(feed.id);
        const unseen = items.filter((item) => !seenRss.has(item.id));

        const matching = unseen.filter((item) => {
          if (!feed.keywords || feed.keywords.length === 0) return true;
          return findMatchedKeywords(item, feed.keywords).length > 0;
        });

        let toNotify = matching;
        if (isFirstFeedRun) {
          toNotify = matching.slice(0, Math.max(0, initialSendLimit));
          const notifyIds = new Set(toNotify.map((i) => i.id));
          for (const item of unseen) {
            if (!notifyIds.has(item.id)) {
              pendingMarkRssSeen.push(item.id);
            }
          }
          pendingMarkRssFeedSeeded.push(feed.id);
        } else {
          // Mark non-matching unseen items as seen so we don't re-evaluate forever
          const matchIds = new Set(matching.map((i) => i.id));
          for (const item of unseen) {
            if (!matchIds.has(item.id)) {
              pendingMarkRssSeen.push(item.id);
            }
          }
        }

        // Send oldest-first among new items so the newest appears at the bottom of Zalo chat
        for (const item of [...toNotify].reverse()) {
          const pingMatches = findMatchedKeywords(item, pingKeywords);
          const keywordLines =
            pingMatches.length > 0 ? extractKeywordLines(item, pingKeywords) : [];
          const msg = formatRssItemMessage(item, feed, {
            pingMatches,
            keywordLines,
            timezone,
          });
          queue.push({
            type: "rss_new",
            id: item.id,
            text: msg.text,
            textStyles: msg.textStyles,
            onDelivered: () => {
              state.rss.seenIds.push(item.id);
            },
          });
        }
      } catch (err) {
        const errMsg = err?.message || String(err);
        console.error(`[RSS] Lỗi khi đọc "${feed.name || feed.id}": ${errMsg}`);

        const prev = feedErrors[feed.id] || { count: 0, lastError: null, alertedAt: null };
        const nextCount = Number(prev.count || 0) + 1;
        const lastAlertMs = prev.alertedAt ? Date.parse(prev.alertedAt) : 0;
        const cooldownExpired = !lastAlertMs || nowMs - lastAlertMs >= errorCooldownMs;

        feedErrors[feed.id] = {
          count: nextCount,
          lastError: errMsg.slice(0, 200),
          alertedAt: prev.alertedAt || null,
        };

        if (nextCount >= alertAfterErrors && cooldownExpired) {
          const alertMsg = formatRssErrorAlertMessage({
            feedName: feed.name || feed.id,
            errorMessage: errMsg.slice(0, 200),
            consecutiveErrors: nextCount,
          });
          queue.push({
            type: "rss_error_alert",
            id: `err:${feed.id}:${nextCount}`,
            text: alertMsg.text,
            textStyles: alertMsg.textStyles,
            onDelivered: () => {
              feedErrors[feed.id].alertedAt = new Date(nowMs).toISOString();
            },
          });
        }
      }
    }
  }

  if (sourcesAttempted > 0 && sourcesSucceeded === 0 && queue.length === 0) {
    throw new Error("Tất cả nguồn dữ liệu đều lỗi trong lần chạy này.");
  }

  const batch = queue.slice(0, maxPerRun);
  if (queue.length > maxPerRun) {
    console.log(
      `[Bot] Có ${queue.length} thông báo mới, gửi trước ${maxPerRun} tin (phần còn lại sẽ gửi ở lượt sau).`
    );
  }

  const { delivered, failed } = await deliverMessages(batch, {
    dryRun,
    token,
    chatIds,
  });

  if (!dryRun) {
    for (const item of delivered) {
      item.onDelivered();
    }
    state.nrl.seenIds.push(...pendingMarkNrlSeen);
    state.nrl.remindedOpenIds.push(...pendingMarkNrlReminded);
    state.rss.seenIds.push(...pendingMarkRssSeen);
    state.rss.seededFeedIds.push(...pendingMarkRssFeedSeeded);

    const afterFingerprint = JSON.stringify({
      nrl: state.nrl,
      rss: state.rss,
    });

    if (afterFingerprint !== initialFingerprint) {
      const nowIso = new Date(nowMs).toISOString();
      if (!state.initializedAt) state.initializedAt = nowIso;
      state.lastRunAt = nowIso;
      saveState(STATE_PATH, state);
      console.log(`[State] Đã cập nhật trạng thái vào ${path.relative(ROOT_DIR, STATE_PATH)}`);
    } else {
      console.log("[State] Không có thay đổi mới, giữ nguyên data/state.json.");
    }
  }

  console.log(
    `[Done] Hoàn tất: gửi thành công ${delivered.length}/${batch.length} thông báo${
      dryRun ? " (DRY RUN)" : ""
    }.`
  );

  if (failed.length > 0 && delivered.length === 0) {
    throw new Error(`Không gửi được tin nhắn nào qua Zalo (${failed.length} tin lỗi).`);
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const dryRun =
    process.argv.includes("--dry-run") || isTruthy(process.env.DRY_RUN);
  runBot({ dryRun }).catch((err) => {
    console.error(`[FATAL] ${err.message}`);
    process.exit(1);
  });
}
