importScripts("core.js");
const C = AwareCore;
let state;
let exemptTabs = new Set();
let queue = Promise.resolve();

async function saveExemptTabs() {
  if (typeof chrome.storage.session?.set === "function") {
    await chrome.storage.session.set({exemptTabs: [...exemptTabs]});
  }
}

async function loadState() {
  if (state) return;
  const stored = await chrome.storage.local.get("ledger");
  const sess = await chrome.storage.session.get(["browserEpoch", "exemptTabs"]);
  let browserEpoch = sess?.browserEpoch;
  if (!browserEpoch) {
    browserEpoch = crypto.randomUUID();
    if (typeof chrome.storage.session?.set === "function") {
      await chrome.storage.session.set({browserEpoch});
    }
  }
  exemptTabs = new Set(Array.isArray(sess?.exemptTabs) ? sess.exemptTabs.filter(Number.isInteger) : []);
  state = [1, 2, 3, 4].includes(stored.ledger?.version) ? C.upgradeState(stored.ledger) : C.freshState(browserEpoch);
  C.ensureGuard(state);
  if (state.epoch !== browserEpoch) {
    state.epoch = browserEpoch;
    state.active = null;
    state.sessions = {};
    exemptTabs.clear();
    await saveExemptTabs();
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
  const openSites = new Set();
  const validTabIds = new Set();
  for (const tab of tabs) {
    const s = tab.id === changedTabId ? changedSite : C.siteForUrl(tab.pendingUrl || tab.url);
    if (s) {
      openSites.add(s);
      validTabIds.add(tab.id);
    }
  }
  for (const site of Object.keys(state.sessions)) {
    if (!openSites.has(site)) delete state.sessions[site];
  }
  let changed = false;
  for (const tabId of [...exemptTabs]) {
    if (!validTabIds.has(tabId)) {
      exemptTabs.delete(tabId);
      changed = true;
    }
  }
  if (changed) await saveExemptTabs();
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
async function updateBadge(now, activeSite, activeTabId) {
  if (!chrome.action?.setBadgeText) return;
  try {
    let site = activeSite;
    let tabId = activeTabId;
    if (site === undefined || tabId === undefined) {
      const tabs = await chrome.tabs.query({active: true, lastFocusedWindow: true}).catch(() => []);
      tabId = tabs[0]?.id ?? null;
      site = tabs[0] ? C.siteForUrl(tabs[0].pendingUrl || tabs[0].url) : null;
    }
    if (!site) {
      await chrome.action.setBadgeText({text: ""});
      return;
    }
    let text = "";
    let color = "#8d7480";
    if (Number.isInteger(tabId) && exemptTabs.has(tabId)) {
      text = "免";
      color = "#5f8575";
    } else {
      const g = C.guardStatus(state.guard, now);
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
    }
    await chrome.action.setBadgeText({text});
    if (chrome.action.setBadgeBackgroundColor) await chrome.action.setBadgeBackgroundColor({color});
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({color: "#ffffff"});
  } catch { /* Badge updates are non-critical UI enhancements. */ }
}
function snapshot(now, tabId, site, documentId) {
  const date = C.dayKey(now);
  const row = state.days[date] || {};
  const tabExempt = Number.isInteger(tabId) && exemptTabs.has(tabId);
  return {
    ok: true, version: chrome.runtime.getManifest().version, date, at: now, site, today: row, totalMs: C.total(row),
    hourly: state.hours[date] || {},
    siteMs: row[site] || 0,
    sessionMs: state.sessions[site]?.ms || 0,
    guard: C.guardStatus(state.guard, now),
    tabExempt,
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
    if (message.type === "DASHBOARD" && sender.url === chrome.runtime.getURL("popup.html")) {
      C.advance(state, at);
      C.resetGuardIfCooledDown(state, at);
      await save();
      return snapshot(at, null, null);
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
    if (message.type === "SET_TAB_EXEMPT") {
      C.advance(state, at);
      const exempt = Boolean(message.exempt);
      if (exempt) {
        exemptTabs.add(sender.tab.id);
        if (state.active?.tabId === sender.tab.id) state.active.exempt = true;
      } else {
        exemptTabs.delete(sender.tab.id);
        if (state.active?.tabId === sender.tab.id) {
          state.active.exempt = false;
          if (C.guardStatus(state.guard, at).blocked) state.active = null;
        }
      }
      await saveExemptTabs();
      await save();
      await updateBadge(at, site, sender.tab.id);
      return snapshot(at, sender.tab.id, site, sender.documentId);
    }
    if (message.type === "EXTEND_GUARD") {
      C.advance(state, at);
      const durationMs = message.minutes === 15 ? C.GUARD_EXTEND_LONG_MS : C.GUARD_EXTEND_SHORT_MS;
      C.extendGuard(state, at, durationMs);
      await save();
      await updateBadge(at, site, sender.tab.id);
      await broadcastRefresh();
      return snapshot(at, sender.tab.id, site, sender.documentId);
    }
    if (message.type === "FINISH_GUARD_NOW") {
      C.advance(state, at);
      C.finishGuardNow(state, at);
      state.active = null;
      await save();
      await updateBadge(at, site, sender.tab.id);
      await broadcastRefresh();
      return snapshot(at, sender.tab.id, site, sender.documentId);
    }
    if (message.type === "CLOSE_TAB") {
      C.advance(state, at);
      if (state.active?.tabId === sender.tab.id) state.active = null;
      exemptTabs.delete(sender.tab.id);
      await saveExemptTabs();
      await save();
      if (typeof chrome.tabs.remove === "function") {
        await chrome.tabs.remove(sender.tab.id).catch(() => {});
      }
      return {ok: true};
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
    const isExempt = exemptTabs.has(sender.tab.id);
    const wasBlocked = C.guardStatus(state.guard, cursorAt).blocked;
    // A throttled interaction can arrive after the old deadline. Extend only
    // an overlapping active interval; an interaction after expiry starts anew.
    if ((!wasBlocked || isExempt) && state.active?.tabId === sender.tab.id && state.active.documentId === sender.documentId
      && Number.isFinite(state.active.countUntil) && lastInteractionAt >= state.active.at
      && lastInteractionAt <= state.active.countUntil) {
      state.active.countUntil = Math.max(state.active.countUntil, lastInteractionAt + C.INTERACTION_TIMEOUT);
    }
    C.advance(state, cursorAt);
    C.resetGuardIfCooledDown(state, cursorAt);
    if (!isExempt) {
      C.updateGuardGrace(state, message.videoInfo, Boolean(message.visible && tab?.active), Boolean(message.pageReady));
    }
    const guard = C.guardStatus(state.guard, at);
    const blockedForTab = !isExempt && guard.blocked;
    const reason = blockedForTab ? "guard-paused" : rawReason;
    const running = reason === "recording";
    if (blockedForTab) {
      state.active = null;
    } else if (running) {
      state.sessions[site] ||= {site, ms: 0};
      state.active = {tabId: tab.id, documentId: sender.documentId, site, at: cursorAt, lastSeen: at, countUntil, exempt: isExempt};
    } else if (state.active?.tabId === sender.tab.id && state.active?.documentId === sender.documentId) {
      state.active = null;
    }
    await save();
    if (tab?.active) await updateBadge(at, site, tab.id);
    if (!isExempt && !wasBlocked && guard.blocked) await broadcastRefresh();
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
    await updateBadge(at, tab ? C.siteForUrl(tab.pendingUrl || tab.url) : null, tabId);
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
    if (tab?.active) await updateBadge(at, nextSite, tabId);
    if (nextSite) ping(tabId);
  });
});
chrome.tabs.onRemoved.addListener(tabId => {
  const at = Date.now();
  serialized(async () => {
    C.advance(state, at);
    if (state.active?.tabId === tabId) state.active = null;
    exemptTabs.delete(tabId);
    await saveExemptTabs();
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
