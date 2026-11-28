import fs from "node:fs";
import path from "node:path";

const MAX_STORED_IDS = 500;

export function createDefaultState() {
  return {
    version: 1,
    initializedAt: null,
    lastRunAt: null,
    nrl: {
      seeded: false,
      seenIds: [],
      remindedOpenIds: [],
    },
    rss: {
      seededFeedIds: [],
      seenIds: [],
      feedErrors: {},
      expiryRemindedDates: [],
    },
  };
}

export function loadState(statePath) {
  if (!fs.existsSync(statePath)) {
    return createDefaultState();
  }
  try {
    const raw = JSON.parse(fs.readFileSync(statePath, "utf8"));
    const def = createDefaultState();
    return {
      version: 1,
      initializedAt: raw?.initializedAt ?? def.initializedAt,
      lastRunAt: raw?.lastRunAt ?? def.lastRunAt,
      nrl: {
        seeded: Boolean(raw?.nrl?.seeded),
        seenIds: Array.isArray(raw?.nrl?.seenIds) ? raw.nrl.seenIds : [],
        remindedOpenIds: Array.isArray(raw?.nrl?.remindedOpenIds)
          ? raw.nrl.remindedOpenIds
          : [],
      },
      rss: {
        seededFeedIds: Array.isArray(raw?.rss?.seededFeedIds)
          ? raw.rss.seededFeedIds
          : [],
        seenIds: Array.isArray(raw?.rss?.seenIds) ? raw.rss.seenIds : [],
        feedErrors:
          raw?.rss?.feedErrors && typeof raw.rss.feedErrors === "object"
            ? raw.rss.feedErrors
            : {},
        expiryRemindedDates: Array.isArray(raw?.rss?.expiryRemindedDates)
          ? raw.rss.expiryRemindedDates
          : [],
      },
    };
  } catch (err) {
    console.warn(`[State] Không đọc được ${statePath}, khởi tạo mới: ${err.message}`);
    return createDefaultState();
  }
}

export function trimUnique(list, max = MAX_STORED_IDS) {
  const unique = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    unique.push(item);
  }
  return unique.length > max ? unique.slice(unique.length - max) : unique;
}

export function saveState(statePath, state) {
  const normalized = {
    version: 1,
    initializedAt: state.initializedAt,
    lastRunAt: state.lastRunAt,
    nrl: {
      seeded: Boolean(state.nrl.seeded),
      seenIds: trimUnique(state.nrl.seenIds),
      remindedOpenIds: trimUnique(state.nrl.remindedOpenIds),
    },
    rss: {
      seededFeedIds: trimUnique(state.rss.seededFeedIds, 100),
      seenIds: trimUnique(state.rss.seenIds),
      feedErrors:
        state.rss.feedErrors && typeof state.rss.feedErrors === "object"
          ? state.rss.feedErrors
          : {},
      expiryRemindedDates: trimUnique(state.rss.expiryRemindedDates || [], 30),
    },
  };

  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
}
