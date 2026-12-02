/* Shared, dependency-free accounting and 30-minute session guard. All durations are milliseconds. */
(() => {
  const SITES = [
    {id: "bilibili", domain: "bilibili.com", label: "B 站"},
    {id: "xiaohongshu", domain: "xiaohongshu.com", label: "小红书"},
    {id: "youtube", domain: "youtube.com", label: "YouTube"}
  ];
  const MAX_GAP = 15000;
  const INTERACTION_TIMEOUT = 5000;
  const DAY_START_HOUR = 6;
  const GUARD_LIMIT_MS = 30 * 60 * 1000;
  const GUARD_BUFFER_MS = 5 * 60 * 1000;
  const GUARD_EXTEND_SHORT_MS = 5 * 60 * 1000;
  const GUARD_EXTEND_LONG_MS = 15 * 60 * 1000;
  const GUARD_GRACE_MS = 3 * 60 * 1000;
  const GUARD_COOLDOWN_MS = 3 * 60 * 60 * 1000;
  const GUARD_WAIT_SECONDS = 5;

  function freshGuard() {
    return {
      activeMs: 0,
      nextLimitMs: GUARD_LIMIT_MS,
      extendCount: 0,
      lastExtendMs: 0,
      lastActiveAt: null,
      limitReachedAt: null,
      graceVideoKey: null,
      graceDeadlineMs: null,
      graceDone: false
    };
  }
  function ensureGuard(state) {
    if (!state.guard || typeof state.guard !== "object") {
      state.guard = freshGuard();
      return state.guard;
    }
    const g = state.guard;
    if (!Number.isFinite(g.activeMs) || g.activeMs < 0) g.activeMs = 0;
    if (!Number.isFinite(g.nextLimitMs) || g.nextLimitMs < GUARD_LIMIT_MS) g.nextLimitMs = GUARD_LIMIT_MS;
    if (!Number.isInteger(g.extendCount) || g.extendCount < 0) g.extendCount = 0;
    if (!Number.isFinite(g.lastExtendMs) || g.lastExtendMs < 0) g.lastExtendMs = 0;
    if (!Number.isFinite(g.lastActiveAt)) g.lastActiveAt = null;
    if (!Number.isFinite(g.limitReachedAt)) g.limitReachedAt = null;
    if (typeof g.graceVideoKey !== "string" || !g.graceVideoKey) g.graceVideoKey = null;
    if (!Number.isFinite(g.graceDeadlineMs)) g.graceDeadlineMs = null;
    g.graceDone = Boolean(g.graceDone);
    return g;
  }
  function resetGuardIfCooledDown(state, now) {
    const g = ensureGuard(state);
    if (g.lastActiveAt !== null && now - g.lastActiveAt >= GUARD_COOLDOWN_MS) {
      state.guard = freshGuard();
      return true;
    }
    return false;
  }
  function canFinishCurrentVideo(videoInfo) {
    return Boolean(videoInfo && typeof videoInfo.key === "string" && videoInfo.key
      && videoInfo.playing && !videoInfo.ended && !videoInfo.loop
      && Number.isFinite(videoInfo.durationSec) && videoInfo.durationSec >= 60
      && Number.isFinite(videoInfo.remainingMs) && videoInfo.remainingMs > 0
      && videoInfo.remainingMs <= GUARD_GRACE_MS);
  }
  function updateGuardGrace(state, videoInfo, visible = true, pageReady = true) {
    const g = ensureGuard(state);
    if (g.activeMs < g.nextLimitMs) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      return g;
    }
    if (g.extendCount > 0 || g.graceDone) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
      return g;
    }
    if (g.graceVideoKey === null) {
      if (visible && canFinishCurrentVideo(videoInfo)) {
        g.graceVideoKey = videoInfo.key;
        g.graceDeadlineMs = g.nextLimitMs + GUARD_GRACE_MS;
      } else if (visible && pageReady) {
        g.graceDone = true;
      }
      return g;
    }
    if (g.graceDeadlineMs !== null && g.activeMs >= g.graceDeadlineMs) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
      return g;
    }
    if (!visible) return g;
    if (videoInfo?.ended) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
      return g;
    }
    if (videoInfo && videoInfo.key !== g.graceVideoKey) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
      return g;
    }
    if (!videoInfo && pageReady) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
    }
    return g;
  }
  function guardStatus(guard, now) {
    const g = ensureGuard({guard});
    const cooldownRemainingMs = g.lastActiveAt !== null
      ? Math.max(0, GUARD_COOLDOWN_MS - Math.max(0, now - g.lastActiveAt))
      : 0;
    const finishing = g.extendCount === 0 && !g.graceDone && g.activeMs >= g.nextLimitMs
      && g.graceVideoKey !== null && g.graceDeadlineMs !== null && g.activeMs < g.graceDeadlineMs;
    const blocked = g.activeMs >= g.nextLimitMs && !finishing;
    const remainingMs = Math.max(0, g.nextLimitMs - g.activeMs);
    const graceRemainingMs = finishing ? Math.max(0, g.graceDeadlineMs - g.activeMs) : 0;
    let phase = "normal";
    if (blocked) phase = "blocked";
    else if (finishing) phase = "finishing";
    else if (g.extendCount > 0) phase = "overtime";
    else if (g.activeMs >= GUARD_LIMIT_MS - GUARD_BUFFER_MS) phase = "buffer";
    return {
      phase,
      blocked,
      activeMs: g.activeMs,
      nextLimitMs: g.nextLimitMs,
      remainingMs,
      graceRemainingMs,
      extendCount: g.extendCount,
      lastExtendMs: g.lastExtendMs || GUARD_EXTEND_SHORT_MS,
      lastActiveAt: g.lastActiveAt,
      limitReachedAt: g.limitReachedAt,
      cooldownRemainingMs,
      limitMs: GUARD_LIMIT_MS,
      bufferMs: GUARD_BUFFER_MS,
      extendShortMs: GUARD_EXTEND_SHORT_MS,
      extendLongMs: GUARD_EXTEND_LONG_MS,
      cooldownMs: GUARD_COOLDOWN_MS,
      waitSeconds: GUARD_WAIT_SECONDS
    };
  }
  function extendGuard(state, now, durationMs = GUARD_EXTEND_SHORT_MS) {
    if (resetGuardIfCooledDown(state, now)) return state.guard;
    const g = ensureGuard(state);
    const ms = durationMs === GUARD_EXTEND_LONG_MS ? GUARD_EXTEND_LONG_MS : GUARD_EXTEND_SHORT_MS;
    g.extendCount += 1;
    g.lastExtendMs = ms;
    g.nextLimitMs = Math.max(g.activeMs, g.nextLimitMs) + ms;
    g.graceVideoKey = null;
    g.graceDeadlineMs = null;
    g.graceDone = true;
    g.limitReachedAt = null;
    g.lastActiveAt = now;
    return g;
  }
  function finishGuardNow(state, now) {
    const g = ensureGuard(state);
    if (g.activeMs >= g.nextLimitMs) {
      g.graceVideoKey = null;
      g.graceDeadlineMs = null;
      g.graceDone = true;
      g.limitReachedAt ??= now;
    }
    return g;
  }

  function recordingUntil(playback, lastInteractionAt) {
    if (playback === "playing") return null;
    return Number.isFinite(lastInteractionAt) ? lastInteractionAt + INTERACTION_TIMEOUT : 0;
  }
  function siteForUrl(url) {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol)) return null;
      const host = parsed.hostname.toLowerCase();
      // Creator management is work, so Studio never contributes browsing time.
      if (host === "studio.youtube.com" || host.endsWith(".studio.youtube.com")) return null;
      return SITES.find(s => host === s.domain || host.endsWith("." + s.domain))?.id || null;
    } catch { return null; }
  }
  function dayKey(time = Date.now()) {
    const d = new Date(time);
    // Use local calendar arithmetic so a DST change still rolls over at 06:00.
    if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function freshState(epoch) {
    return {version: 4, epoch, days: {}, hours: {}, sessions: {}, active: null, position: {x: 1, y: 0}, guard: freshGuard()};
  }
  function upgradeState(ledger, now = Date.now()) {
    const next = structuredClone(ledger);
    if (next.version === 4) {
      ensureGuard(next);
      return next;
    }
    // Before 06:00, all of the current calendar day's existing time belongs
    // to the previous usage day. Older aggregates have no hourly breakdown.
    const d = new Date(now);
    if (next.version === 1 && d.getHours() < DAY_START_HOUR) {
      const calendarKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const row = next.days[calendarKey];
      if (row) {
        const target = next.days[dayKey(now)] ||= {};
        for (const s of SITES) target[s.id] = (target[s.id] || 0) + (row[s.id] || 0);
        delete next.days[calendarKey];
      }
    }
    // Daily aggregates cannot reveal when old browsing took place.
    if (next.version < 3) next.hours = {};
    // Old sessions were per tab. Their intervals never overlapped, so merge
    // them once per site without changing the daily or hourly ledger.
    const sessions = {};
    for (const session of Object.values(next.sessions || {})) {
      if (!SITES.some(s => s.id === session.site)) continue;
      const shared = sessions[session.site] ||= {site: session.site, ms: 0};
      shared.ms += session.ms;
    }
    next.sessions = sessions;
    ensureGuard(next);
    next.version = 4;
    return next;
  }
  function addInterval(days, site, start, end, hours) {
    while (start < end) {
      const d = new Date(start);
      // Split at each local clock hour, including 06:00. Elapsed-time
      // arithmetic also handles a repeated/skipped hour on DST changes.
      const nextHour = start + (60 - d.getMinutes()) * 60000 - d.getSeconds() * 1000 - d.getMilliseconds();
      const next = Math.min(end, nextHour);
      const key = dayKey(start);
      const row = days[key] ||= {};
      row[site] = (row[site] || 0) + next - start;
      if (hours) {
        const bins = (hours[key] ||= {})[site] ||= Array(24).fill(0);
        bins[d.getHours()] += next - start;
      }
      start = next;
    }
  }
  function advance(state, now) {
    const a = state.active;
    if (!a) return;
    // An expired heartbeat is no longer an active owner. Keeping it alive
    // makes another document appear to run while no interval is persisted.
    if (now - a.lastSeen > MAX_GAP || now - a.at > MAX_GAP) {
      state.active = null;
      return;
    }
    const end = Number.isFinite(a.countUntil) ? Math.min(now, a.countUntil) : now;
    const delta = end - a.at;
    // Missing heartbeats (sleep, crash, a frozen page) never turn into hours of usage.
    if (delta > 0) {
      addInterval(state.days, a.site, a.at, end, state.hours ||= {});
      const session = state.sessions[a.site];
      if (session?.site === a.site) session.ms += delta;
      if (!a.exempt) {
        const g = ensureGuard(state);
        g.activeMs += delta;
        g.lastActiveAt = end;
        if (g.activeMs >= g.nextLimitMs && g.limitReachedAt === null) g.limitReachedAt = end;
      }
    }
    a.at = now;
    if (Number.isFinite(a.countUntil) && now >= a.countUntil) state.active = null;
  }
  function total(row = {}) { return SITES.reduce((sum, s) => sum + (row[s.id] || 0), 0); }
  function format(ms) {
    const seconds = Math.floor(Math.max(0, ms) / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(n => String(n).padStart(2, "0")).join(":");
  }
  globalThis.AwareCore = {
    SITES, MAX_GAP, INTERACTION_TIMEOUT, DAY_START_HOUR,
    GUARD_LIMIT_MS, GUARD_BUFFER_MS, GUARD_EXTEND_SHORT_MS, GUARD_EXTEND_LONG_MS,
    GUARD_GRACE_MS, GUARD_COOLDOWN_MS, GUARD_WAIT_SECONDS,
    freshGuard, ensureGuard, resetGuardIfCooledDown, updateGuardGrace, guardStatus, extendGuard, finishGuardNow,
    recordingUntil, siteForUrl, dayKey, freshState, upgradeState, addInterval, advance, total, format
  };
})();
