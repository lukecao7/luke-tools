const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createWorker(url = "https://www.bilibili.com/video/BV1test", existing = {}, sessionExisting = {browserEpoch: "guard-test-browser"}) {
  let now = new Date("2026-12-01T10:00:00+08:00").getTime();
  let listener;
  let activated;
  let updated;
  let removed;
  let tab = {id: 1, windowId: 1, active: true, url};
  const tabs = new Map([[1, tab]]);
  const closedTabIds = [];
  const badge = {text: "", color: ""};
  const stored = structuredClone(existing);
  const sessionStored = structuredClone(sessionExisting);
  const event = () => ({addListener() {}});
  const sandbox = {
    structuredClone, console, URL, Math,
    Date: class extends Date { static now() { return now; } },
    importScripts() {},
    chrome: {
      storage: {
        local: {
          async get(key) { return {[key]: structuredClone(stored[key])}; },
          async set(value) { Object.assign(stored, structuredClone(value)); }
        },
        session: {
          async get(keys) {
            if (Array.isArray(keys)) {
              const out = {};
              for (const k of keys) out[k] = structuredClone(sessionStored[k]);
              return out;
            }
            return {[keys]: structuredClone(sessionStored[keys])};
          },
          async set(value) { Object.assign(sessionStored, structuredClone(value)); }
        }
      },
      action: {
        async setBadgeText({text}) { badge.text = text; },
        async setBadgeBackgroundColor({color}) { badge.color = color; },
        async setBadgeTextColor() {}
      },
      runtime: {
        id: "test-extension",
        getManifest: () => ({version: "2.1.1"}),
        getURL: file => `chrome-extension://test-extension/${file}`,
        onMessage: {addListener(fn) { listener = fn; }}
      },
      tabs: {
        async get(id) { if (!tabs.has(id)) throw new Error("Tab closed"); return {...tabs.get(id)}; },
        async query(query) { return [...tabs.values()].filter(t => !query.active || t.active).map(t => ({...t})); },
        async sendMessage() {},
        async remove(id) { closedTabIds.push(id); tabs.delete(id); if (removed) removed(id); },
        onActivated: {addListener(fn) { activated = fn; }},
        onUpdated: {addListener(fn) { updated = fn; }},
        onRemoved: {addListener(fn) { removed = fn; }}
      },
      windows: {async get() { return {focused: true, state: "normal"}; }, onFocusChanged: event()},
      idle: {async queryState() { return "active"; }, onStateChanged: event()}
    }
  };
  vm.createContext(sandbox);
  for (const name of ["core.js", "background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", name), "utf8"), sandbox);
  }
  const start = now;
  const sender = {id: "test-extension", frameId: 0, documentId: "doc-1", tab: {id: 1}, url};

  async function send(message, customSender = sender) {
    return new Promise(resolve => listener(message, customSender, resolve));
  }

  return {
    async heartbeat(ms, playback = "playing", {videoInfo = null, pageReady = true, visible = true, interactionMs = ms} = {}) {
      now = start + ms;
      return send({
        type: "HEARTBEAT",
        visible,
        playback,
        videoInfo,
        pageReady,
        lastInteractionAt: start + interactionMs,
        observedAt: start + ms
      });
    },
    async watchMinutes(startMs, minutes, playback = "playing", opts = {}) {
      let t = startMs;
      const target = startMs + minutes * 60000;
      const step = playback === "playing" ? 10000 : 4000;
      let res = await this.heartbeat(t, playback, opts);
      while (t < target) {
        t = Math.min(target, t + step);
        res = await this.heartbeat(t, playback, opts);
      }
      return res;
    },
    async extend(ms, minutes = 5) {
      now = start + ms;
      return send({type: "EXTEND_GUARD", minutes});
    },
    async setExempt(ms, exempt) {
      now = start + ms;
      return send({type: "SET_TAB_EXEMPT", exempt});
    },
    async finishNow(ms) {
      now = start + ms;
      return send({type: "FINISH_GUARD_NOW"});
    },
    async closeCurrentTab(ms) {
      now = start + ms;
      return send({type: "CLOSE_TAB"});
    },
    async closeTabById(ms, id) {
      now = start + ms;
      tabs.delete(id);
      if (removed) removed(id);
      return this.dashboard(ms);
    },
    async navigate(ms, nextUrl) {
      now = start + ms;
      tab.url = sender.url = nextUrl;
      sender.documentId = `doc-${ms}`;
      if (updated) updated(tab.id, {url: nextUrl, status: "complete"});
      return this.dashboard(ms);
    },
    async dashboard(ms) {
      now = start + ms;
      return send({type: "DASHBOARD"}, {id: "test-extension", url: "chrome-extension://test-extension/popup.html"});
    },
    async switchToTab(ms, id, nextUrl) {
      now = start + ms;
      if (!tabs.has(id)) tabs.set(id, {id, windowId: 1, active: false, url: nextUrl});
      for (const t of tabs.values()) t.active = t.id === id;
      tab = tabs.get(id);
      sender.tab.id = id;
      sender.url = tab.url;
      sender.documentId = `doc-${id}`;
      if (activated) activated({tabId: id, windowId: 1});
      return this.dashboard(ms);
    },
    badge: () => ({...badge}),
    closedTabIds: () => closedTabIds.slice(),
    ledger: () => stored.ledger,
    stored: () => structuredClone(stored),
    sessionStored: () => structuredClone(sessionStored)
  };
}

test("phases progress cleanly: 0-25m normal -> 25-30m buffer -> 30m blocked", async () => {
  const w = createWorker();
  const at20 = await w.watchMinutes(0, 20, "playing");
  assert.equal(at20.guard.phase, "normal");
  assert.equal(at20.guard.blocked, false);
  assert.equal(at20.guard.waitSeconds, 5);
  assert.equal(w.badge().text, "10m");

  const at25 = await w.watchMinutes(20 * 60000, 5, "playing");
  assert.equal(at25.guard.phase, "buffer");
  assert.equal(at25.guard.blocked, false);
  assert.equal(w.badge().text, "5m");

  const at30 = await w.watchMinutes(25 * 60000, 5, "playing");
  assert.equal(at30.guard.phase, "blocked");
  assert.equal(at30.guard.blocked, true);
  assert.equal(at30.running, false);
  assert.equal(at30.reason, "guard-paused");
  assert.equal(w.badge().text, "停");
});

test("at 30m with a long video finishing within 3 minutes, grants finishing grace until ended or video switch", async () => {
  const w = createWorker("https://www.youtube.com/watch?v=abc");
  const vidA = {key: "https://www.youtube.com/watch?v=abc::900", playing: true, ended: false, loop: false, durationSec: 900, currentTimeSec: 780, remainingMs: 120000};
  const at30 = await w.watchMinutes(0, 30, "playing", {videoInfo: vidA});
  assert.equal(at30.guard.phase, "finishing");
  assert.equal(at30.guard.blocked, false);
  assert.equal(at30.running, true);
  assert.equal(w.badge().text, "尾");

  const at31 = await w.watchMinutes(30 * 60000, 1, "playing", {videoInfo: {...vidA, currentTimeSec: 840, remainingMs: 60000}});
  assert.equal(at31.guard.phase, "finishing");
  assert.equal(at31.guard.blocked, false);

  const ended = await w.heartbeat(31 * 60000 + 5000, "ended", {videoInfo: {...vidA, playing: false, ended: true, currentTimeSec: 900, remainingMs: 0}});
  assert.equal(ended.guard.phase, "blocked");
  assert.equal(ended.guard.blocked, true);
  assert.equal(ended.running, false);
});

test("switching videos or clicking finish-now during grace immediately enters blocked", async () => {
  const w1 = createWorker("https://www.bilibili.com/video/BV1first");
  const vid1 = {key: "https://www.bilibili.com/video/BV1first::600", playing: true, ended: false, loop: false, durationSec: 600, currentTimeSec: 500, remainingMs: 100000};
  const at30 = await w1.watchMinutes(0, 30, "playing", {videoInfo: vid1});
  assert.equal(at30.guard.phase, "finishing");

  const vid2 = {key: "https://www.bilibili.com/video/BV1second::600", playing: true, ended: false, loop: false, durationSec: 600, currentTimeSec: 5, remainingMs: 595000};
  const switched = await w1.heartbeat(30 * 60000 + 5000, "playing", {videoInfo: vid2});
  assert.equal(switched.guard.phase, "blocked");
  assert.equal(switched.guard.blocked, true);

  const w2 = createWorker("https://www.bilibili.com/video/BV1first");
  await w2.watchMinutes(0, 30, "playing", {videoInfo: vid1});
  const stopped = await w2.finishNow(30 * 60000 + 5000);
  assert.equal(stopped.guard.phase, "blocked");
  assert.equal(stopped.guard.blocked, true);
});

test("supports repeatable 5-minute and direct 15-minute extensions and re-blocks strictly at each mark", async () => {
  const w = createWorker();
  await w.watchMinutes(0, 30, "playing");

  const ext1 = await w.extend(30 * 60000 + 5000, 5);
  assert.equal(ext1.guard.phase, "overtime");
  assert.equal(ext1.guard.blocked, false);
  assert.equal(ext1.guard.extendCount, 1);
  assert.equal(ext1.guard.lastExtendMs, 5 * 60000);
  assert.equal(ext1.guard.remainingMs, 5 * 60000);

  const vid = {key: "https://www.bilibili.com/video/BV1test::600", playing: true, ended: false, loop: false, durationSec: 600, currentTimeSec: 540, remainingMs: 60000};
  const mid1 = await w.watchMinutes(30 * 60000 + 5000, 4, "playing", {videoInfo: vid});
  assert.equal(mid1.guard.phase, "overtime");
  assert.equal(mid1.guard.blocked, false);

  const hit1 = await w.watchMinutes(34 * 60000 + 5000, 1, "playing", {videoInfo: vid});
  assert.equal(hit1.guard.phase, "blocked");
  assert.equal(hit1.guard.blocked, true);
  assert.equal(hit1.guard.extendCount, 1);
  assert.equal(hit1.guard.lastExtendMs, 5 * 60000);

  const ext2 = await w.extend(35 * 60000 + 10000, 15);
  assert.equal(ext2.guard.phase, "overtime");
  assert.equal(ext2.guard.extendCount, 2);
  assert.equal(ext2.guard.lastExtendMs, 15 * 60000);
  assert.equal(ext2.guard.remainingMs, 15 * 60000);

  const mid2 = await w.watchMinutes(35 * 60000 + 10000, 10, "playing");
  assert.equal(mid2.guard.phase, "overtime");
  assert.equal(mid2.guard.remainingMs, 5 * 60000);

  const hit2 = await w.watchMinutes(45 * 60000 + 10000, 5, "playing");
  assert.equal(hit2.guard.phase, "blocked");
  assert.equal(hit2.guard.extendCount, 2);
  assert.equal(hit2.guard.lastExtendMs, 15 * 60000);
});

test("staying on blocked blur screen never adds time and never pushes back 3-hour cooldown reset", async () => {
  const w = createWorker();
  const hit = await w.watchMinutes(0, 30, "playing");
  assert.equal(hit.guard.blocked, true);
  const totalAtBlock = hit.totalMs;
  const lastActiveAt = hit.guard.lastActiveAt;

  // 10 min after block: still blocked, 170 min left
  const reopen10 = await w.heartbeat(40 * 60000, "playing");
  assert.equal(reopen10.guard.blocked, true);
  assert.equal(reopen10.running, false);
  assert.equal(reopen10.totalMs, totalAtBlock);
  assert.equal(reopen10.guard.lastActiveAt, lastActiveAt);
  assert.equal(reopen10.guard.cooldownRemainingMs, 170 * 60000);

  // 2 hours after block: still blocked, 60 min left
  const reopen120 = await w.heartbeat(150 * 60000, "playing");
  assert.equal(reopen120.guard.blocked, true);
  assert.equal(reopen120.guard.cooldownRemainingMs, 60 * 60000);

  // 3 hours after block (30m + 180m = 210m): resets cleanly to 0
  const reset = await w.heartbeat(210 * 60000, "playing");
  assert.equal(reset.guard.phase, "normal");
  assert.equal(reset.guard.blocked, false);
  assert.equal(reset.guard.activeMs, 0);
  assert.equal(reset.guard.extendCount, 0);
  assert.equal(reset.running, true);
});

test("no daily cap: multiple 30-minute rounds separated by 3-hour breaks work freely across sites", async () => {
  const w = createWorker("https://www.bilibili.com/video/BV1test");
  await w.watchMinutes(0, 15, "playing");
  await w.switchToTab(15 * 60000, 2, "https://www.xiaohongshu.com/search_result?keyword=tokyo");
  const afterXhs = await w.watchMinutes(15 * 60000, 10, "browsing");
  assert.equal(afterXhs.guard.phase, "buffer");
  await w.switchToTab(25 * 60000, 3, "https://www.youtube.com/watch?v=xyz");
  const round1End = await w.watchMinutes(25 * 60000, 5, "playing");
  assert.equal(round1End.guard.phase, "blocked");

  // 3 hours break (30m + 180m = 210m)
  await w.switchToTab(210 * 60000, 2, "https://www.xiaohongshu.com/search_result?keyword=tokyo");
  const round2Start = await w.heartbeat(210 * 60000, "browsing");
  assert.equal(round2Start.guard.phase, "normal");
  assert.equal(round2Start.guard.activeMs, 0);
  assert.equal(round2Start.totalMs, 30 * 60000);
  assert.equal(round2Start.running, true);

  await w.switchToTab(211 * 60000, 4, "https://docs.google.com/");
  assert.equal(w.badge().text, "");
});

test("tab exemption excludes that tab from 30m limit, never remembers URL after closing, and resets on site exit", async () => {
  const courseUrl = "https://www.bilibili.com/video/BV1longcourse";
  const w = createWorker(courseUrl);

  // Exempt tab 1 and watch for 45 minutes: daily time counts, guard stays 0 and never blocks
  const enabled = await w.setExempt(0, true);
  assert.equal(enabled.tabExempt, true);
  assert.equal(w.badge().text, "免");

  const after45 = await w.watchMinutes(0, 45, "playing");
  assert.equal(after45.tabExempt, true);
  assert.equal(after45.guard.activeMs, 0);
  assert.equal(after45.guard.phase, "normal");
  assert.equal(after45.totalMs, 45 * 60000);
  assert.equal(after45.running, true);

  // Close tab 1 and open tab 2 with the exact same video URL: NOT exempt!
  await w.closeTabById(45 * 60000, 1);
  await w.switchToTab(45 * 60000 + 1000, 2, courseUrl);
  const newTab = await w.heartbeat(45 * 60000 + 1000, "playing");
  assert.equal(newTab.tabExempt, false);
  assert.equal(w.badge().text, "30m");

  // Tab 2 hits the 30-minute limit normally
  const blockedTab2 = await w.watchMinutes(45 * 60000 + 1000, 30, "playing");
  assert.equal(blockedTab2.guard.blocked, true);
  assert.equal(blockedTab2.running, false);

  // Open tab 3, exempt tab 3 while guard is blocked: tab 3 plays freely and does NOT push back cooldown
  const lastActiveBeforeTab3 = blockedTab2.guard.lastActiveAt;
  await w.switchToTab(76 * 60000, 3, "https://www.youtube.com/watch?v=lecture");
  const blockedTab3 = await w.heartbeat(76 * 60000, "playing");
  assert.equal(blockedTab3.guard.blocked, true);
  assert.equal(blockedTab3.tabExempt, false);

  const exemptTab3 = await w.setExempt(76 * 60000 + 1000, true);
  assert.equal(exemptTab3.tabExempt, true);
  assert.equal(w.badge().text, "免");

  const playingTab3 = await w.watchMinutes(76 * 60000 + 1000, 10, "playing");
  assert.equal(playingTab3.running, true);
  assert.equal(playingTab3.guard.lastActiveAt, lastActiveBeforeTab3);

  // Restoring restriction on tab 3 immediately re-applies blocked state
  const restored = await w.setExempt(86 * 60000 + 2000, false);
  assert.equal(restored.tabExempt, false);
  const afterRestore = await w.heartbeat(86 * 60000 + 3000, "playing");
  assert.equal(afterRestore.guard.blocked, true);
  assert.equal(afterRestore.running, false);

  // Navigating an exempt tab off supported sites clears its exemption
  await w.setExempt(86 * 60000 + 4000, true);
  await w.navigate(86 * 60000 + 5000, "https://example.com/");
  await w.navigate(86 * 60000 + 6000, courseUrl);
  const backOnSite = await w.heartbeat(86 * 60000 + 6000, "playing");
  assert.equal(backOnSite.tabExempt, false);
});

test("tab exemption survives service worker restart within the same browser session, clears on new browser session", async () => {
  const url = "https://www.bilibili.com/video/BV1lecture";
  const w = createWorker(url);
  await w.setExempt(0, true);
  assert.deepEqual(w.sessionStored().exemptTabs, [1]);

  // Same browserEpoch (service worker wake): still exempt
  const woken = createWorker(url, w.stored(), w.sessionStored());
  const wokenRes = await woken.heartbeat(1000, "playing");
  assert.equal(wokenRes.tabExempt, true);

  // New browserEpoch (browser restarted): no longer exempt
  const freshBrowser = createWorker(url, w.stored(), {browserEpoch: "new-browser-session"});
  const freshRes = await freshBrowser.heartbeat(1000, "playing");
  assert.equal(freshRes.tabExempt, false);
});

test("CLOSE_TAB stops recording and closes the sender tab", async () => {
  const w = createWorker();
  await w.heartbeat(0, "playing");
  const res = await w.closeCurrentTab(5000);
  assert.equal(res.ok, true);
  assert.deepEqual(w.closedTabIds(), [1]);
  assert.equal(w.ledger().active, null);
});

test("assets and source honor user constraints: v2.1.1, 3h cooldown, no grayscale, no recommendation hiding, no duplicate save button, 5m + 15m + exempt controls", () => {
  const root = path.join(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.version, "2.1.1");
  for (const file of ["content.js", "stats.js", "heart.js"]) {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    assert.equal(/grayscale\s*\(/i.test(src), false, `${file} must not use grayscale`);
  }
  const contentSrc = fs.readFileSync(path.join(root, "content.js"), "utf8");
  assert.equal(contentSrc.includes("backdrop-filter: blur("), true);
  assert.equal(contentSrc.includes("等 5 秒，再看 5 分钟"), true);
  assert.equal(contentSrc.includes("不等，直接再看 15 分钟"), true);
  assert.equal(contentSrc.includes("本页免限（关页失效）"), true);
  assert.equal(contentSrc.includes("离开 3 小时重置"), true);
  assert.equal(contentSrc.includes("45 分钟"), false);
  assert.equal(contentSrc.includes("recommend-list-v1"), false);
  assert.equal(contentSrc.includes("记下当前进度"), false);
  assert.equal(contentSrc.includes("SAVE_SPOT"), false);
});
