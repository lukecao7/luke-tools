importScripts("core.js");
const C = AwareCore;
let state;
let savedSpots = [];
let queue = Promise.resolve();

function normalizeSpotUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    if (!C.siteForUrl(parsed.href)) return null;
    return parsed.href;
  } catch { return null; }
}
function canonicalSpotKey(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("t");
    parsed.hash = "";
    return parsed.href;
  } catch { return url; }
}
function normalizeSpots(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    const url = normalizeSpotUrl(item?.url);
    if (!url) continue;
    const key = canonicalSpotKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({
      id: typeof item.id === "string" && item.id ? item.id : `${item.savedAt || Date.now()}-${clean.length}`,
      url,
      title: String(item.title || "").trim().slice(0, 120) || url,
      site: C.siteForUrl(url),
      timeSec: Number.isFinite(item.timeSec) && item.timeSec >= 0 ? Math.floor(item.timeSec) : 0,
      savedAt: Number.isFinite(item.savedAt) ? item.savedAt : Date.now()
    });
    if (clean.length >= 12) break;
  }
  return clean;
}

async function loadState() {
  if (state) return;
  const stored = await chrome.storage.local.get("ledger");
  const spotStore = await chrome.storage.local.get("savedSpots");
  savedSpots = normalizeSpots(spotStore?.savedSpots);
  let {browserEpoch} = await chrome.storage.session.get("browserEpoch");
  if (!browserEpoch) {
    browserEpoch = crypto.randomUUID();
    await chrome.storage.session.set({browserEpoch});
  }
  state = [1, 2, 3, 4].includes(stored.ledger?.version) ? C.upgradeState(stored.ledger) : C.freshState(browserEpoch);
  C.ensureGuard(state);
  if (state.epoch !== browserEpoch) {
    state.epoch = browserEpoch;
    state.active = null;
    state.sessions = {};
  }
  C.resetGuardIfCooledDown(state, Date.now());
  await pruneSessions();
  if ([1, 2, 3].includes(stored.ledger?.version)) {
    // Keep the original aggregates recoverable; migration only runs once.
    const backupKey = stored.ledger.version === 1 ? "ledgerBeforeSixAm"
      : stored.ledger.version === 2 ? "ledgerBeforeHourly" : "ledgerBeforeSharedSessions";
    await chrome.storage.local.set({[backupKey]: stored.ledger, ledger: state});
  }
}
async function pruneSessions(changedTabId, changedSite) {
  const tabs = await chrome.tabs.query({});
  const openSites = new Set(tabs.map(tab => tab.id === changedTabId ? changedSite
    : C.siteForUrl(tab.pendingUrl || tab.url)).filter(Boolean));
  for (const site of Object.keys(state.sessions)) {
    if (!openSites.has(site)) delete state.sessions[site];
  }
}
function serialized(task) {
  const result = queue.then(async () => { await loadState(); return task(); });
  queue = result.catch(error => console.error("时长记录失败", error));
  return result;
}
async function save() {
  const dates = Object.keys(state.days).sort();
  for (const date of dates.slice(0, Math.max(0, dates.length - 90))) {
    delete state.days[date];
    delete state.hours[date];
  }
  // Ledger and cursor are one write, so a worker restart cannot replay an interval.
  await chrome.storage.local.set({ledger: state});
}
async function saveSpots() {
  await chrome.storage.local.set({savedSpots});
}
async function updateBadge(now, activeSite) {
  if (!chrome.action?.setBadgeText) return;
  try {
    let site = activeSite;
    if (site === undefined) {
      const tabs = await chrome.tabs.query({active: true, lastFocusedWindow: true}).catch(() => []);
      site = tabs[0] ? C.siteForUrl(tabs[0].pendingUrl || tabs[0].url) : null;
    }
    if (!site) {
      await chrome.action.setBadgeText({text: ""});
      return;
    }
    const g = C.guardStatus(state.guard, now);
    let text = "";
    let color = "#8d7480";
    if (g.phase === "blocked") {
      text = "停";
      color = "#c9405b";
    } else if (g.phase === "finishing") {
      text = "尾";
      color = "#d46a3a";
    } else {
      const mins = Math.max(1, Math.ceil(g.remainingMs / 60000));
      text = `${mins}m`;
      color = g.phase === "normal" ? "#8d7480" : "#d46a3a";
    }
    await chrome.action.setBadgeText({text});
    if (chrome.action.setBadgeBackgroundColor) await chrome.action.setBadgeBackgroundColor({color});
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({color: "#ffffff"});
  } catch { /* Badge updates are non-critical UI enhancements. */ }
}
function snapshot(now, tabId, site, documentId) {
  const date = C.dayKey(now);
  const row = state.days[date] || {};
  return {
    ok: true, version: chrome.runtime.getManifest().version, date, at: now, site, today: row, totalMs: C.total(row),
    hourly: state.hours[date] || {},
    siteMs: row[site] || 0,
    sessionMs: state.sessions[site]?.ms || 0,
    guard: C.guardStatus(state.guard, now),
    savedSpots: savedSpots.slice(),
    running: state.active?.tabId === tabId && state.active?.site === site
      && state.active?.documentId === documentId && now - state.active.lastSeen <= C.MAX_GAP
      && (!Number.isFinite(state.active.countUntil) || now < state.active.countUntil),
    runningUntil: state.active?.countUntil ?? null,
    position: state.position,
    history: Object.entries(state.days).sort(([a], [b]) => b.localeCompare(a)).slice(0, 7)
      .map(([date, sites]) => ({date, ms: C.total(sites)}))
  };
}
function ping(tabId) {
  if (Number.isInteger(tabId)) chrome.tabs.sendMessage(tabId, {type: "REFRESH"}).catch(() => {});
}
async function broadcastRefresh() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const tab of tabs) {
    if (C.siteForUrl(tab.pendingUrl || tab.url)) ping(tab.id);
  }
}
async function pingActive(windowId) {
  const tabs = await chrome.tabs.query(windowId >= 0 ? {active: true, windowId} : {active: true, lastFocusedWindow: true});
  if (tabs[0]) ping(tabs[0].id);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const at = Date.now();
  serialized(async () => {
    const isPopup = sender.url === chrome.runtime.getURL("popup.html");
    if (message.type === "DASHBOARD" && isPopup) {
      C.advance(state, at);
      C.resetGuardIfCooledDown(state, at);
      await save();
      return snapshot(at, null, null);
    }
    if (message.type === "REMOVE_SPOT") {
      if (!isPopup && (!sender.tab || sender.frameId !== 0 || !C.siteForUrl(sender.url))) return {ok: false};
      savedSpots = savedSpots.filter(item => item.id !== message.id);
      await saveSpots();
      await broadcastRefresh();
      return {ok: true, savedSpots: savedSpots.slice()};
    }
    if (!sender.tab || sender.frameId !== 0) return {ok: false};
    const site = C.siteForUrl(sender.url);
    if (!site) return {ok: false};
    if (message.type === "POSITION") {
      if (!Number.isFinite(message.x) || !Number.isFinite(message.y)) return {ok: false};
      state.position = {x: Math.max(0, Math.min(1, message.x)), y: Math.max(0, Math.min(1, message.y))};
      await save();
      return {ok: true};
    }
    if (message.type === "EXTEND_GUARD") {
      C.advance(state, at);
      C.extendGuard(state, at);
      await save();
      await updateBadge(at, site);
      await broadcastRefresh();
      return snapshot(at, sender.tab.id, site, sender.documentId);
    }
    if (message.type === "FINISH_GUARD_NOW") {
      C.advance(state, at);
      C.finishGuardNow(state, at);
      state.active = null;
      await save();
      await updateBadge(at, site);
      await broadcastRefresh();
      return snapshot(at, sender.tab.id, site, sender.documentId);
    }
    if (message.type === "CLOSE_TAB") {
      C.advance(state, at);
      if (state.active?.tabId === sender.tab.id) state.active = null;
      await save();
      if (typeof chrome.tabs.remove === "function") {
        await chrome.tabs.remove(sender.tab.id).catch(() => {});
      }
      return {ok: true};
    }
    if (message.type === "SAVE_SPOT") {
      const url = normalizeSpotUrl(message.url || sender.url);
      if (!url) return {ok: false};
      const key = canonicalSpotKey(url);
      const entry = {
        id: `${at}-${Math.random().toString(36).slice(2, 8)}`,
        url,
        title: String(message.title || "").trim().slice(0, 120) || url,
        site: C.siteForUrl(url),
        timeSec: Number.isFinite(message.timeSec) && message.timeSec >= 0 ? Math.floor(message.timeSec) : 0,
        savedAt: at
      };
      savedSpots = [entry, ...savedSpots.filter(item => canonicalSpotKey(item.url) !== key)].slice(0, 12);
      await saveSpots();
      await broadcastRefresh();
      if (message.closeTab) {
        C.advance(state, at);
        if (state.active?.tabId === sender.tab.id) state.active = null;
        await save();
        if (typeof chrome.tabs.remove === "function") {
          await chrome.tabs.remove(sender.tab.id).catch(() => {});
        }
      }
      return {ok: true, savedSpots: savedSpots.slice()};
    }
    if (message.type !== "HEARTBEAT") return {ok: false};
    const tab = await chrome.tabs.get(sender.tab.id).catch(() => null);
    const win = tab ? await chrome.windows.get(tab.windowId).catch(() => null) : null;
    const lockState = await chrome.idle.queryState(60);
    // Use the page's event time, bounded by the heartbeat lease, so delivery
    // latency is not added to a pause. Never move an existing cursor backwards.
    const observedAt = Number.isFinite(message.observedAt) ? Math.min(at, Math.max(at - C.MAX_GAP, message.observedAt)) : at;
    const lastInteractionAt = Number.isFinite(message.lastInteractionAt) ? Math.min(observedAt, message.lastInteractionAt) : undefined;
    const countUntil = C.recordingUntil(message.playback, lastInteractionAt);
    const rawReason = !message.visible ? "hidden" : !tab?.active ? "inactive-tab"
      : !win ? "window-unavailable" : win.state === "minimized" ? "minimized-window"
      : !win.focused && message.playback !== "playing" ? "unfocused-window"
      : lockState === "locked" ? "locked"
      : C.siteForUrl(tab.url) !== site ? "left-site"
      : countUntil !== null && countUntil <= observedAt ? "idle" : "recording";
    const cursorAt = Math.max(state.active?.at || observedAt, observedAt);
    const wasBlocked = C.guardStatus(state.guard, cursorAt).blocked;
    // A throttled interaction can arrive after the old deadline. Extend only
    // an overlapping active interval; an interaction after expiry starts anew.
    if (!wasBlocked && state.active?.tabId === sender.tab.id && state.active.documentId === sender.documentId
      && Number.isFinite(state.active.countUntil) && lastInteractionAt >= state.active.at
      && lastInteractionAt <= state.active.countUntil) {
      state.active.countUntil = Math.max(state.active.countUntil, lastInteractionAt + C.INTERACTION_TIMEOUT);
    }
    C.advance(state, cursorAt);
    C.resetGuardIfCooledDown(state, cursorAt);
    C.updateGuardGrace(state, message.videoInfo, Boolean(message.visible && tab?.active), Boolean(message.pageReady));
    const guard = C.guardStatus(state.guard, at);
    const reason = guard.blocked ? "guard-paused" : rawReason;
    const running = reason === "recording";
    if (guard.blocked) {
      state.active = null;
    } else if (running) {
      state.sessions[site] ||= {site, ms: 0};
      state.active = {tabId: tab.id, documentId: sender.documentId, site, at: cursorAt, lastSeen: at, countUntil};
    } else if (state.active?.tabId === sender.tab.id && state.active?.documentId === sender.documentId) {
      state.active = null;
    }
    await save();
    if (tab?.active) await updateBadge(at, site);
    if (!wasBlocked && guard.blocked) await broadcastRefresh();
    return {...snapshot(at, sender.tab.id, site, sender.documentId), reason};
  }).then(respond, () => respond({ok: false, error: "记录暂时中断，请刷新页面"}));
  return true;
});

chrome.tabs.onActivated.addListener(({tabId}) => {
  const at = Date.now();
  serialized(async () => {
    C.advance(state, at);
    state.active = null;
    C.resetGuardIfCooledDown(state, at);
    await save();
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    await updateBadge(at, tab ? C.siteForUrl(tab.pendingUrl || tab.url) : null);
    ping(tabId);
  });
});
chrome.windows.onFocusChanged.addListener(windowId => {
  const at = Date.now();
  serialized(async () => {
    const oldTabId = state.active?.tabId;
    C.advance(state, at);
    state.active = null;
    C.resetGuardIfCooledDown(state, at);
    await save();
    ping(oldTabId);
    if (windowId >= 0) {
      await pingActive(windowId);
      await updateBadge(at);
    }
  });
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url && change.status !== "loading" && change.status !== "complete") return;
  const at = Date.now();
  serialized(async () => {
    C.advance(state, at);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const nextSite = C.siteForUrl(change.url || tab?.pendingUrl || tab?.url);
    if (state.active?.tabId === tabId && (state.active.site !== nextSite || change.status === "loading")) state.active = null;
    await pruneSessions(tabId, nextSite);
    await save();
    if (tab?.active) await updateBadge(at, nextSite);
    if (nextSite) ping(tabId);
  });
});
chrome.tabs.onRemoved.addListener(tabId => {
  const at = Date.now();
  serialized(async () => {
    C.advance(state, at);
    if (state.active?.tabId === tabId) state.active = null;
    await pruneSessions();
    await save();
    await updateBadge(at);
  });
});
chrome.idle.onStateChanged.addListener(status => {
  if (status === "idle") return; // Watching without touching the mouse still counts.
  const at = Date.now();
  serialized(async () => {
    C.advance(state, at);
    if (status === "locked") state.active = null;
    await save();
    await pingActive();
  });
});
