const ALARM_NAME = "nightly-tab-reset";
const LAST_RUN_DATE_KEY = "lastRunLocalDate";

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getNextMidnightTimestamp(now = new Date()) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
}

async function scheduleNextMidnightAlarm() {
  const when = getNextMidnightTimestamp();
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.create(ALARM_NAME, { when });
  console.log(`[ZeroTab] Next reset scheduled at ${new Date(when).toString()}`);
}

async function runNightlyReset() {
  const tabs = await chrome.tabs.query({});
  const closableTabIds = [];

  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue;
    }

    const isActive = Boolean(tab.active);
    const isPinned = Boolean(tab.pinned);
    const isInGroup = typeof tab.groupId === "number" && tab.groupId !== -1;

    if (!isActive && !isPinned && !isInGroup) {
      closableTabIds.push(tab.id);
    }
  }

  if (closableTabIds.length === 0) {
    console.log("[ZeroTab] No tabs to close.");
    return;
  }

  try {
    await chrome.tabs.remove(closableTabIds);
    console.log(`[ZeroTab] Closed ${closableTabIds.length} inactive tab(s).`);
  } catch (error) {
    console.error("[ZeroTab] Failed to close one or more tabs:", error);
  }
}

async function saveTodayAsLastRun() {
  const today = getLocalDateString();
  await chrome.storage.local.set({ [LAST_RUN_DATE_KEY]: today });
}

async function maybeCatchUpIfMissed() {
  const today = getLocalDateString();
  const saved = await chrome.storage.local.get(LAST_RUN_DATE_KEY);
  const lastRunDate = saved[LAST_RUN_DATE_KEY];

  if (lastRunDate === today) {
    return;
  }

  // Browserが深夜に閉じていて実行できなかった場合、次回起動時に1回だけ補完実行する。
  await runNightlyReset();
  await saveTodayAsLastRun();
}

async function handleResetFlow() {
  await runNightlyReset();
  await saveTodayAsLastRun();
  await scheduleNextMidnightAlarm();
}

async function initialize() {
  await maybeCatchUpIfMissed();
  await scheduleNextMidnightAlarm();
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    saveTodayAsLastRun()
      .then(() => scheduleNextMidnightAlarm())
      .catch((error) => {
        console.error("[ZeroTab] Initialization failed on first install:", error);
      });
    return;
  }

  initialize().catch((error) => {
    console.error("[ZeroTab] Initialization failed on install/update:", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  initialize().catch((error) => {
    console.error("[ZeroTab] Initialization failed on startup:", error);
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM_NAME) {
    return;
  }

  handleResetFlow().catch((error) => {
    console.error("[ZeroTab] Alarm flow failed:", error);
  });
});
