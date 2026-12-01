const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createWorker(url = "https://www.bilibili.com/video/BV1test", existing = {}) {
  let now = new Date("2026-12-01T10:00:00+08:00").getTime();
  let listener;
  let activated;
  let removed;
  let tab = {id: 1, windowId: 1, active: true, url};
  const tabs = new Map([[1, tab]]);
  const closedTabIds = [];
  const badge = {text: "", color: ""};
  const stored = structuredClone(existing);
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
        session: {async get() { return {browserEpoch: "guard-test-browser"}; }}
      },
      action: {
        async setBadgeText({text}) { badge.text = text; },
        async setBadgeBackgroundColor({color}) { badge.color = color; },
        async setBadgeTextColor() {}
      },
      runtime: {
        id: "test-extension",
        getManifest: () => ({version: "2.0.0"}),
        getURL: file => `chrome-extension://test-extension/${file}`,
        onMessage: {addListener(fn) { listener = fn; }}
      },
      tabs: {
        async get(id) { if (!tabs.has(id)) throw new Error("Tab closed"); return {...tabs.get(id)}; },
        async query(query) { return [...tabs.values()].filter(t => !query.active || t.active).map(t => ({...t})); },
        async sendMessage() {},
        async remove(id) { closedTabIds.push(id); tabs.delete(id); if (removed) removed(id); },
        onActivated: {addListener(fn) { activated = fn; }},
        onUpdated: event(),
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
    async extend(ms) {
      now = start + ms;
      return send({type: "EXTEND_GUARD"});
    },
    async finishNow(ms) {
      now = start + ms;
      return send({type: "FINISH_GUARD_NOW"});
    },
    async closeCurrentTab(ms) {
      now = start + ms;
      return send({type: "CLOSE_TAB"});
    },
    async saveSpot(ms, spot) {
      now = start + ms;
      return send({type: "SAVE_SPOT", ...spot});
    },
    async removeSpot(ms, id, fromPopup = false) {
      now = start + ms;
      const s = fromPopup
        ? {id: "test-extension", url: "chrome-extension://test-extension/popup.html"}
        : sender;
      return send({type: "REMOVE_SPOT", id}, s);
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
    ledger: () => stored.ledger
  };
}

test("phases progress cleanly: 0-25m normal -> 25-30m buffer -> 30m blocked", async () => {
  const w = createWorker();
  const at20 = await w.watchMinutes(0, 20, "playing");
  assert.equal(at20.guard.phase, "normal");
  assert.equal(at20.guard.hideRecommendations, false);
  assert.equal(at20.guard.blocked, false);
  assert.equal(w.badge().text, "10m");

  const at25 = await w.watchMinutes(20 * 60000, 5, "playing");
  assert.equal(at25.guard.phase, "buffer");
  assert.equal(at25.guard.hideRecommendations, true);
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

  // Still watching the same video 60s later
  const at31 = await w.watchMinutes(30 * 60000, 1, "playing", {videoInfo: {...vidA, currentTimeSec: 840, remainingMs: 60000}});
  assert.equal(at31.guard.phase, "finishing");
  assert.equal(at31.guard.blocked, false);

  // The moment the video ends, immediately blocks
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

test("extending grants repeatable 3-minute extensions and re-blocks strictly at each 3-minute mark", async () => {
  const w = createWorker();
  await w.watchMinutes(0, 30, "playing");

  // First +3 min extension
  const ext1 = await w.extend(30 * 60000 + 15000);
  assert.equal(ext1.guard.phase, "overtime");
  assert.equal(ext1.guard.blocked, false);
  assert.equal(ext1.guard.extendCount, 1);
  assert.equal(ext1.guard.remainingMs, 3 * 60000);

  // Even with a finishing video, extension 1 blocks strictly at +3 min (no extra grace)
  const vid = {key: "https://www.bilibili.com/video/BV1test::600", playing: true, ended: false, loop: false, durationSec: 600, currentTimeSec: 540, remainingMs: 60000};
  const mid = await w.watchMinutes(30 * 60000 + 15000, 2, "playing", {videoInfo: vid});
  assert.equal(mid.guard.phase, "overtime");
  assert.equal(mid.guard.blocked, false);

  const hit1 = await w.watchMinutes(32 * 60000 + 15000, 1, "playing", {videoInfo: vid});
  assert.equal(hit1.guard.phase, "blocked");
  assert.equal(hit1.guard.blocked, true);
  assert.equal(hit1.guard.extendCount, 1);

  // Second +3 min extension
  const ext2 = await w.extend(33 * 60000 + 30000);
  assert.equal(ext2.guard.phase, "overtime");
  assert.equal(ext2.guard.extendCount, 2);
  assert.equal(ext2.guard.remainingMs, 3 * 60000);

  const hit2 = await w.watchMinutes(33 * 60000 + 30000, 3, "playing");
  assert.equal(hit2.guard.phase, "blocked");
  assert.equal(hit2.guard.extendCount, 2);
});

test("staying on blocked blur screen never adds time and never pushes back 45m cooldown reset", async () => {
  const w = createWorker();
  const hit = await w.watchMinutes(0, 30, "playing");
  assert.equal(hit.guard.blocked, true);
  const totalAtBlock = hit.totalMs;
  const lastActiveAt = hit.guard.lastActiveAt;

  // User clicks/reopens at +10 min while blocked
  const reopen10 = await w.heartbeat(40 * 60000, "playing");
  assert.equal(reopen10.guard.blocked, true);
  assert.equal(reopen10.running, false);
  assert.equal(reopen10.totalMs, totalAtBlock);
  assert.equal(reopen10.guard.lastActiveAt, lastActiveAt);
  assert.equal(reopen10.guard.cooldownRemainingMs, 35 * 60000);

  // At +45 min since last active watching, cooldown completes and resets cleanly to 0
  const reset = await w.heartbeat(75 * 60000, "playing");
  assert.equal(reset.guard.phase, "normal");
  assert.equal(reset.guard.blocked, false);
  assert.equal(reset.guard.activeMs, 0);
  assert.equal(reset.guard.extendCount, 0);
  assert.equal(reset.running, true);
});

test("no daily cap: multiple 30-minute rounds separated by 45-minute breaks work freely across sites", async () => {
  const w = createWorker("https://www.bilibili.com/video/BV1test");
  // Round 1: 15m bilibili + 10m xiaohongshu + 5m youtube = 30m -> blocked
  await w.watchMinutes(0, 15, "playing");
  await w.switchToTab(15 * 60000, 2, "https://www.xiaohongshu.com/search_result?keyword=tokyo");
  const afterXhs = await w.watchMinutes(15 * 60000, 10, "browsing");
  assert.equal(afterXhs.guard.phase, "buffer");
  await w.switchToTab(25 * 60000, 3, "https://www.youtube.com/watch?v=xyz");
  const round1End = await w.watchMinutes(25 * 60000, 5, "playing");
  assert.equal(round1End.guard.phase, "blocked");

  // 45m break -> Round 2 starts fresh on Xiaohongshu even if today already has 30m+
  await w.switchToTab(75 * 60000, 2, "https://www.xiaohongshu.com/search_result?keyword=tokyo");
  const round2Start = await w.heartbeat(75 * 60000, "browsing");
  assert.equal(round2Start.guard.phase, "normal");
  assert.equal(round2Start.guard.activeMs, 0);
  assert.equal(round2Start.totalMs, 30 * 60000);
  assert.equal(round2Start.running, true);

  // Switching to a non-target site clears the toolbar badge
  await w.switchToTab(76 * 60000, 4, "https://docs.google.com/");
  assert.equal(w.badge().text, "");
});

test("SAVE_SPOT deduplicates timestamps, closes tab when requested, and REMOVE_SPOT cleans up", async () => {
  const w = createWorker("https://www.youtube.com/watch?v=demo");
  const saved1 = await w.saveSpot(1000, {
    url: "https://www.youtube.com/watch?v=demo&t=120s",
    title: "Demo Video",
    timeSec: 120,
    closeTab: false
  });
  assert.equal(saved1.ok, true);
  assert.equal(saved1.savedSpots.length, 1);
  assert.equal(saved1.savedSpots[0].timeSec, 120);

  const saved2 = await w.saveSpot(2000, {
    url: "https://www.youtube.com/watch?v=demo&t=245s",
    title: "Demo Video",
    timeSec: 245,
    closeTab: true
  });
  assert.equal(saved2.savedSpots.length, 1);
  assert.equal(saved2.savedSpots[0].timeSec, 245);
  assert.deepEqual(w.closedTabIds(), [1]);

  const removed = await w.removeSpot(3000, saved2.savedSpots[0].id, true);
  assert.equal(removed.ok, true);
  assert.equal(removed.savedSpots.length, 0);
});

test("CLOSE_TAB stops recording and closes the sender tab", async () => {
  const w = createWorker();
  await w.heartbeat(0, "playing");
  const res = await w.closeCurrentTab(5000);
  assert.equal(res.ok, true);
  assert.deepEqual(w.closedTabIds(), [1]);
  assert.equal(w.ledger().active, null);
});

test("assets and source honor user constraints: no grayscale filter, no 5m flower burst, v2.0.0 manifest", () => {
  const root = path.join(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.version, "2.0.0");
  for (const file of ["content.js", "stats.js", "heart.js"]) {
    const src = fs.readFileSync(path.join(root, file), "utf8");
    assert.equal(/grayscale\s*\(/i.test(src), false, `${file} must not use grayscale`);
  }
  const heartSrc = fs.readFileSync(path.join(root, "heart.js"), "utf8");
  assert.equal(heartSrc.includes("celebrate("), false);
  const contentSrc = fs.readFileSync(path.join(root, "content.js"), "utf8");
  assert.equal(contentSrc.includes("backdrop-filter: blur("), true);
  assert.equal(contentSrc.includes("多看 3 分钟"), true);
});
