(() => {
  if (globalThis.__stayAwareLoaded) return;
  globalThis.__stayAwareLoaded = true;
  const C = AwareCore;
  const site = C.siteForUrl(location.href);
  if (!site) return;
  const name = C.SITES.find(s => s.id === site).label;
  const BLUR_STYLE_ID = "stay-aware-blur-style";
  const host = document.createElement("stay-aware-reminder");
  host.setAttribute("aria-label", "浏览时长常驻提醒");
  host.dataset.awareVersion = chrome.runtime.getManifest().version;
  const root = host.attachShadow({mode: "closed"});

  root.innerHTML = `
    <style>
      :host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;
        width: 0 !important; height: 0 !important; display: block !important;
        opacity: 1 !important; visibility: visible !important; z-index: 2147483647 !important; }
      .panel { all: initial; box-sizing: border-box; position: fixed; inset: auto;
        width: calc(320px * var(--aware-scale, 1)); max-width: calc(100vw - 24px); margin: 0; padding: 0;
        border: 0; background: transparent; color: #8c1f40;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: calc(12px * var(--aware-scale, 1)); line-height: 1.4; cursor: grab; user-select: none; touch-action: none;
        opacity: 1; visibility: visible; pointer-events: none; color-scheme: light;
      }
      *, *::before, *::after { box-sizing: border-box; }
      .panel::backdrop { background: transparent; pointer-events: none; }
      .panel:focus-visible { outline: none; }
      .panel:focus-visible .heart-art { filter: drop-shadow(0 0 5px #f3567a); }
      .summary { position: relative; height: calc(330px * var(--aware-scale, 1)); white-space: nowrap; }
      .heart-art { position: absolute; inset: 0 0 auto; height: calc(270px * var(--aware-scale, 1)); pointer-events: none; }
      .heart-canvas { display: block; width: 100%; height: 100%; pointer-events: auto; }
      .time-switch, .stats-toggle, .details { pointer-events: auto; }
      .time-switch { all: unset; pointer-events: auto; position: absolute; top: calc(265px * var(--aware-scale, 1)); left: 50%; transform: translateX(-50%);
        display: block; padding: calc(3px * var(--aware-scale, 1)) calc(10px * var(--aware-scale, 1));
        border-radius: calc(6px * var(--aware-scale, 1)); background: #fffdf8e8;
        border: 1px solid #d8ccc355; box-shadow: 0 2px 8px #562b4008; cursor: pointer; }
      .time-switch:focus-visible { outline: 2px solid #e05173; outline-offset: 3px; }
      .time { font-size: calc(26px * var(--aware-scale, 1)); line-height: calc(34px * var(--aware-scale, 1));
        font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: calc(.6px * var(--aware-scale, 1)); color: #654038; }
      .stats-toggle { all: unset; pointer-events: auto; position: absolute; left: calc(50% + 91px * var(--aware-scale, 1)); top: calc(273px * var(--aware-scale, 1));
        display: grid; place-items: center; width: calc(27px * var(--aware-scale, 1)); height: calc(27px * var(--aware-scale, 1));
        border: 1px solid #ffffffcc; border-radius: 50%; background: #ffffffb3; backdrop-filter: blur(12px);
        box-shadow: 0 3px 12px #562b4010; color: #9a6177; cursor: pointer; }
      .stats-toggle svg { width: 13px; height: 13px; }
      .stats-toggle:is(:hover, [aria-expanded="true"]) { background: #fff; border-color: #e76d8a; }
      .stats-toggle:focus-visible { outline: 2px solid #e05173; outline-offset: 3px; }
      .details { position: absolute; width: calc(320px * var(--aware-scale, 1)); max-width: calc(100vw - 24px); right: calc(-1px * var(--aware-scale, 1)); top: calc(100% + calc(9px * var(--aware-scale, 1))); padding: calc(12px * var(--aware-scale, 1));
        border: calc(1px * var(--aware-scale, 1)) solid #f1dbe0; border-radius: calc(12px * var(--aware-scale, 1)); background: #fffcfd; color: #45343b;
        box-shadow: 0 calc(5px * var(--aware-scale, 1)) calc(20px * var(--aware-scale, 1)) #6b1d321c; cursor: default; visibility: hidden; opacity: 0;
        transition: opacity .12s ease; }
      .details::before { content: ""; position: absolute; left: 0; right: 0; height: calc(10px * var(--aware-scale, 1)); bottom: 100%; }
      .panel[data-side="up"] .details { top: auto; bottom: calc(100% + calc(9px * var(--aware-scale, 1))); }
      .panel[data-side="up"] .details::before { bottom: auto; top: 100%; }
      .panel[data-align="left"] .details { right: auto; left: calc(-1px * var(--aware-scale, 1)); }
      .panel:is(:hover, :focus-visible) .details, .panel:has(.time-switch:focus-visible) .details { visibility: visible; opacity: 1; }
      .panel[data-dragging="true"] .details, .panel[data-statistics="true"] .details, .panel[data-blocked="true"] .details { visibility: hidden; opacity: 0; }
      .panel[data-dragging="true"], .panel[data-dragging="true"] .time-switch { cursor: grabbing; }
      .detail-head { display: flex; justify-content: space-between; align-items: center; gap: calc(6px * var(--aware-scale, 1));
        margin-bottom: calc(10px * var(--aware-scale, 1)); font-size: calc(10px * var(--aware-scale, 1)); color: #81525e; }
      .state { font-size: calc(9px * var(--aware-scale, 1)); color: #81525e; white-space: nowrap; }
      .panel[data-status="running"] .state { color: #b52343; }
      .detail-row { display: flex; justify-content: space-between; align-items: center; padding: calc(3px * var(--aware-scale, 1)) 0; font-size: calc(11px * var(--aware-scale, 1)); }
      .detail-row span:last-child { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: calc(12px * var(--aware-scale, 1)); font-variant-numeric: tabular-nums; color: #8a3449; }
      .note { margin-top: calc(9px * var(--aware-scale, 1)); padding-top: calc(8px * var(--aware-scale, 1)); border-top: calc(1px * var(--aware-scale, 1)) solid #f5e6eb; color: #81525e; font-size: calc(10px * var(--aware-scale, 1)); line-height: 1.6; }
      .exempt-toggle { all: unset; display: block; width: 100%; margin-top: calc(8px * var(--aware-scale, 1));
        padding: calc(6px * var(--aware-scale, 1)) calc(10px * var(--aware-scale, 1)); border-radius: calc(8px * var(--aware-scale, 1));
        border: 1px solid #ecd6dc; background: #fff7f8; color: #7b4a57; text-align: center;
        font-size: calc(11px * var(--aware-scale, 1)); cursor: pointer; transition: background .15s ease, border-color .15s ease; }
      .exempt-toggle:hover { background: #fcecef; border-color: #e2bec8; }
      .exempt-toggle:focus-visible { outline: 2px solid #e05173; outline-offset: 2px; }
      .panel[data-exempt="true"] .state { color: #4a7865; }
      .panel[data-exempt="true"] .exempt-toggle { background: #f2f8f5; border-color: #cfe3da; color: #416d5b; }
      .panel[data-exempt="true"] .exempt-toggle:hover { background: #e6f2ec; }
      .panel[data-status="error"] .heart-art { opacity: .55; }

      .stats-panel { all: initial; box-sizing: border-box; position: fixed; inset: auto; margin: 0; padding: 0;
        border: 1px solid #e8e5ed; border-radius: 16px; background: #fff; color: #353443;
        box-shadow: 0 12px 40px #251b3824; overflow: hidden; display: none; }
      .stats-panel:popover-open { display: flex; flex-direction: column; }
      .stats-panel::backdrop { background: transparent; pointer-events: none; }
      .stats-heading { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
        gap: 12px; padding: calc(13px * var(--stats-scale, 1)) calc(20px * var(--stats-scale, 1)); border-bottom: 1px solid #f0edf5;
        font: 600 calc(15px * var(--stats-scale, 1))/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
      .stats-close { all: unset; flex-shrink: 0; padding: 4px 9px; border-radius: 6px; color: #7d7788; font-size: calc(12px * var(--stats-scale, 1)); font-weight: 400; cursor: pointer; }
      .stats-close:hover { background: #f5f3fa; }
      .stats-close:focus-visible { outline: 2px solid #8d81ca; outline-offset: 2px; }
      .stats-content { min-height: 0; overflow: auto; overscroll-behavior: contain; }

      /* Gentle wrap-up / extension pill (shown only in buffer, finishing, overtime) */
      .guard-pill { all: initial; box-sizing: border-box; position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        margin: 0; padding: 8px 14px; border-radius: 999px;
        background: rgba(255, 251, 249, 0.94); backdrop-filter: blur(14px);
        border: 1px solid #f1d2d9; box-shadow: 0 6px 24px rgba(107, 29, 50, 0.14);
        color: #6b2f3f; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px; line-height: 1.4; font-variant-numeric: tabular-nums;
        display: none; align-items: center; gap: 10px; max-width: calc(100vw - 32px); color-scheme: light; }
      .guard-pill:popover-open { display: flex; }
      .guard-pill::backdrop { background: transparent; pointer-events: none; }
      .guard-pill-dot { width: 8px; height: 8px; border-radius: 50%; background: #d46a3a; flex-shrink: 0; }
      .guard-pill-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .guard-pill-action { all: unset; flex-shrink: 0; padding: 3px 10px; border-radius: 999px;
        background: #b52343; color: #fff; font-size: 12px; font-weight: 500; cursor: pointer; }
      .guard-pill-action:hover { background: #9b1d39; }
      .guard-pill-action:focus-visible { outline: 2px solid #e05173; outline-offset: 2px; }
      .guard-pill-action[hidden] { display: none; }

      /* Warm frosted full-screen blur overlay (NO grayscale) */
      .guard-overlay { all: initial; box-sizing: border-box; position: fixed; inset: 0; width: 100vw; height: 100vh;
        margin: 0; padding: 24px; border: 0;
        background: rgba(255, 249, 246, 0.74);
        backdrop-filter: blur(26px) saturate(1.12);
        -webkit-backdrop-filter: blur(26px) saturate(1.12);
        display: none; place-items: center; overflow: auto;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        color: #462b33; color-scheme: light; }
      .guard-overlay:popover-open { display: grid; }
      .guard-overlay::backdrop { background: rgba(255, 248, 245, 0.25); }
      .guard-card { width: min(420px, 100%); padding: 30px 28px 22px; border-radius: 22px;
        background: rgba(255, 253, 251, 0.96); border: 1px solid #f2dce1;
        box-shadow: 0 20px 60px rgba(107, 29, 50, 0.14); text-align: center; }
      .guard-badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px;
        background: #fdf1f3; color: #b52343; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .guard-title { margin: 16px 0 8px; font-size: 24px; line-height: 1.3; font-weight: 600; color: #3c222a; }
      .guard-desc { margin: 0 0 22px; font-size: 14px; line-height: 1.65; color: #75535d; }
      .guard-btn-primary { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 13px 18px; border-radius: 12px;
        background: #c53455; color: #fff; font-size: 15px; font-weight: 600; text-align: center; cursor: pointer;
        box-shadow: 0 6px 18px rgba(197, 52, 85, 0.26); transition: background .15s ease, transform .1s ease; }
      .guard-btn-primary:hover { background: #ad2947; }
      .guard-btn-primary:active { transform: translateY(1px); }
      .guard-btn-primary:focus-visible { outline: 2px solid #e05173; outline-offset: 3px; }

      .guard-extend-wrap { margin-top: 18px; padding-top: 16px; border-top: 1px solid #f4e6ea; }
      .guard-extend-choices { display: flex; flex-direction: column; align-items: center; gap: 10px; }
      .guard-extend-choices[hidden] { display: none; }
      .guard-btn-extend-short { all: unset; box-sizing: border-box; padding: 9px 18px; border-radius: 10px;
        background: #fff7f8; border: 1px solid #ebd2d9; color: #7b4a57; font-size: 13px; font-weight: 500;
        cursor: pointer; transition: background .15s ease, border-color .15s ease; }
      .guard-btn-extend-short:hover { background: #fcecef; border-color: #e2bec8; }
      .guard-btn-extend-short:focus-visible { outline: 2px solid #e05173; outline-offset: 2px; }
      .guard-extend-sublinks { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px; }
      .guard-extend-sep { font-size: 11px; color: #ccb6bd; user-select: none; }
      .guard-btn-extend-long, .guard-btn-exempt { all: unset; padding: 3px 7px; border-radius: 6px;
        font-size: 11px; line-height: 1.4; color: #a78d95; cursor: pointer; transition: color .15s ease, background .15s ease; }
      .guard-btn-extend-long:hover, .guard-btn-exempt:hover { color: #76545f; background: #faf1f3; }
      .guard-btn-extend-long:disabled, .guard-btn-exempt:disabled { opacity: .6; cursor: wait; }
      .guard-btn-extend-long:focus-visible, .guard-btn-exempt:focus-visible { outline: 2px solid #e05173; outline-offset: 2px; }

      .guard-wait-box { display: flex; flex-direction: column; gap: 10px; text-align: left; padding: 12px 14px;
        border-radius: 12px; background: #fff7f8; border: 1px solid #f3dce2; }
      .guard-wait-box[hidden] { display: none; }
      .guard-wait-text { font-size: 13px; line-height: 1.5; color: #754a56; font-variant-numeric: tabular-nums; }
      .guard-wait-track { height: 6px; border-radius: 999px; background: #f2dfe4; overflow: hidden; }
      .guard-wait-bar { height: 100%; width: 0%; border-radius: 999px; background: #d46a3a; transition: width .2s linear; }
      .guard-wait-actions { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
      .guard-wait-cancel { all: unset; padding: 7px 12px; border-radius: 8px; font-size: 12px; color: #8c6b74; cursor: pointer; }
      .guard-wait-cancel:hover { background: #f3e4e8; color: #59353f; }
      .guard-wait-confirm { all: unset; padding: 7px 14px; border-radius: 8px; font-size: 13px; font-weight: 500;
        background: #d46a3a; color: #fff; cursor: pointer; }
      .guard-wait-confirm:hover:not(:disabled) { background: #be5a2d; }
      .guard-wait-confirm:disabled { background: #e8d8dc; color: #9c868d; cursor: not-allowed; }
      .guard-wait-confirm:focus-visible, .guard-wait-cancel:focus-visible { outline: 2px solid #e05173; outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) {
        * { animation: none !important; transition: none !important; }
      }
    </style>
    <aside class="panel" popover="manual" tabindex="0" aria-label="常驻浏览时长；单击数字切换本轮连续、今日累计和本次浏览，悬停查看明细，拖动或用方向键移动">
      <div class="summary">
        <div class="heart-art"></div>
        <button class="time-switch" type="button" aria-label="显示本轮连续，单击切换显示方式" title="单击切换本轮连续 / 今日累计 / 本次浏览"><span class="time" role="timer" aria-live="off">00:00:00</span></button>
        <button class="stats-toggle" type="button" aria-expanded="false" aria-controls="aware-statistics" aria-label="时长分布" title="展开各网站的小时分布"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 12V8M8 12V3M13 12V6"/></svg></button>
      </div>
      <div class="details">
        <div class="detail-head"><span>浏览时长明细 · 满 30 分钟提醒</span><span class="state">正在连接</span></div>
        <div class="detail-row"><span>本轮连续</span><span class="guard-time">00:00:00 / 30:00</span></div>
        <div class="detail-row"><span>今日累计</span><span class="total">00:00:00</span></div>
        <div class="detail-row"><span>${name}今日</span><span class="site">00:00:00</span></div>
        <div class="detail-row"><span>${name}本次</span><span class="session">00:00:00</span></div>
        <div class="note">满 30 分钟将全屏模糊提醒 · 离开 3 小时重置</div>
        <button class="exempt-toggle" type="button">本页免限（关页失效）</button>
      </div>
    </aside>
    <section class="stats-panel" id="aware-statistics" popover="manual" aria-label="浏览时长分布">
      <div class="stats-heading"><span>时长分布</span><button class="stats-close" type="button" aria-label="收起时长分布">收起</button></div>
      <div class="stats-content"></div>
    </section>
    <div class="guard-pill" popover="manual" role="status" aria-live="polite">
      <span class="guard-pill-dot" aria-hidden="true"></span>
      <span class="guard-pill-text"></span>
      <button class="guard-pill-action" type="button" hidden></button>
    </div>
    <section class="guard-overlay" popover="manual" role="dialog" aria-modal="true" aria-labelledby="aware-guard-title">
      <div class="guard-card">
        <span class="guard-badge">本轮已满 30 分钟</span>
        <h2 class="guard-title" id="aware-guard-title">先停一下吧</h2>
        <p class="guard-desc"></p>
        <button class="guard-btn-primary" type="button">刷够了，关闭此页</button>
        <div class="guard-extend-wrap">
          <div class="guard-extend-choices">
            <button class="guard-btn-extend-short" type="button">等 5 秒，再看 5 分钟</button>
            <div class="guard-extend-sublinks">
              <button class="guard-btn-extend-long" type="button">不等，直接再看 15 分钟</button>
              <span class="guard-extend-sep" aria-hidden="true">·</span>
              <button class="guard-btn-exempt" type="button">本页免限（关页失效）</button>
            </div>
          </div>
          <div class="guard-wait-box" hidden>
            <div class="guard-wait-text"></div>
            <div class="guard-wait-track"><div class="guard-wait-bar"></div></div>
            <div class="guard-wait-actions">
              <button class="guard-wait-cancel" type="button">算了，直接关掉</button>
              <button class="guard-wait-confirm" type="button" disabled>确认，再看 5 分钟</button>
            </div>
          </div>
        </div>
      </div>
    </section>`;

  const panel = root.querySelector(".panel");
  const timeEl = root.querySelector(".time");
  const timeButton = root.querySelector(".time-switch");
  const guardTimeEl = root.querySelector(".guard-time");
  const totalEl = root.querySelector(".total");
  const siteEl = root.querySelector(".site");
  const sessionEl = root.querySelector(".session");
  const statusEl = root.querySelector(".state");
  const noteEl = root.querySelector(".note");
  const exemptToggleBtn = root.querySelector(".exempt-toggle");
  const heart = AwareHeart.create(root.querySelector(".heart-art"));
  const statsButton = root.querySelector(".stats-toggle");
  const statsPanel = root.querySelector(".stats-panel");
  const statistics = AwareStats.create(root.querySelector(".stats-content"), {showBrand: false});
  const guardPill = root.querySelector(".guard-pill");
  const guardPillText = root.querySelector(".guard-pill-text");
  const guardPillAction = root.querySelector(".guard-pill-action");
  const guardOverlay = root.querySelector(".guard-overlay");
  const guardBadge = root.querySelector(".guard-badge");
  const guardTitle = root.querySelector(".guard-title");
  const guardDesc = root.querySelector(".guard-desc");
  const closePageBtn = root.querySelector(".guard-btn-primary");
  const extendChoices = root.querySelector(".guard-extend-choices");
  const extendShortBtn = root.querySelector(".guard-btn-extend-short");
  const extendLongBtn = root.querySelector(".guard-btn-extend-long");
  const overlayExemptBtn = root.querySelector(".guard-btn-exempt");
  const waitBox = root.querySelector(".guard-wait-box");
  const waitText = root.querySelector(".guard-wait-text");
  const waitBar = root.querySelector(".guard-wait-bar");
  const waitCancelBtn = root.querySelector(".guard-wait-cancel");
  const waitConfirmBtn = root.querySelector(".guard-wait-confirm");

  let statisticsOpen = false;
  let data = null;
  let receivedAt = 0;
  let position = {x: 1, y: 0};
  let positionLoaded = false;
  let sending = false;
  const pendingHeartbeats = [];
  let playback = "browsing";
  let lastInteractionAt = Date.now();
  let lastInteractionSentAt = -Infinity;
  let interactionHeartbeatTimer;
  let idleTimer;
  let drag = null;
  let suppressClick = false;
  let displayMode = "guard";
  let modeRevision = 0;
  let failure = false;
  let repairQueued = false;
  let appliedScale = 0;

  // Guard state on the page
  let guardBlocked = false;
  let tabExempt = false;
  let pausedByGuard = [];
  let waitTimer = null;
  let waitActive = false;
  let waitElapsedMs = 0;
  let waitLastTick = 0;
  let extendingInFlight = false;

  const MODES = ["guard", "today", "session"];
  const MODE_LABEL = {guard: "本轮连续", today: "今日累计", session: `${name}本次`};

  function formatMinSec(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(s / 60), r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }
  function formatChineseMinutes(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins === 0) return `${secs} 秒`;
    return secs === 0 ? `${mins} 分钟` : `${mins} 分 ${secs} 秒`;
  }
  function formatCooldownRemaining(ms) {
    const totalMins = Math.max(1, Math.ceil((ms || 0) / 60000));
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hours === 0) return `${mins} 分钟`;
    return mins === 0 ? `${hours} 小时` : `${hours} 小时 ${mins} 分钟`;
  }
  function canonicalPageKey() {
    try {
      const u = new URL(location.href);
      u.searchParams.delete("t");
      u.hash = "";
      return u.href;
    } catch { return location.href; }
  }

  function visibleVideos() {
    return [...document.querySelectorAll("video, bwp-video")].filter(video => {
      const r = video.getBoundingClientRect();
      const style = getComputedStyle(video);
      return typeof video.paused === "boolean" && r.width > 0 && r.height > 0
        && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
        && style.display !== "none" && style.visibility !== "hidden";
    });
  }
  function inspectPrimaryVideo() {
    const videos = visibleVideos();
    if (!videos.length) return null;
    videos.sort((a, b) => {
      const aPlaying = !a.paused && !a.ended ? 1 : 0;
      const bPlaying = !b.paused && !b.ended ? 1 : 0;
      if (aPlaying !== bPlaying) return bPlaying - aPlaying;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return (rb.width * rb.height) - (ra.width * ra.height);
    });
    const v = videos[0];
    const durationSec = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const currentTimeSec = Number.isFinite(v.currentTime) && v.currentTime >= 0 ? v.currentTime : 0;
    const remainingMs = durationSec > 0 ? Math.max(0, Math.round((durationSec - currentTimeSec) * 1000)) : 0;
    return {
      key: `${canonicalPageKey()}::${Math.round(durationSec)}`,
      playing: !v.paused && !v.ended,
      ended: Boolean(v.ended),
      loop: Boolean(v.loop),
      durationSec,
      currentTimeSec,
      remainingMs
    };
  }
  function videoPlayback() {
    const videos = visibleVideos();
    if (!videos.length) return "browsing";
    if (videos.some(video => !video.paused && !video.ended)) return "playing";
    return videos.every(video => video.ended) ? "ended" : "paused";
  }
  function pauseAllPlayingVideos(remember = false) {
    for (const v of document.querySelectorAll("video, bwp-video")) {
      if (typeof v.pause !== "function" || v.paused || v.ended) continue;
      if (remember && !pausedByGuard.includes(v)) pausedByGuard.push(v);
      try { v.pause(); } catch { /* Ignore custom player restrictions. */ }
    }
  }
  function resumePausedVideos() {
    const list = pausedByGuard.splice(0);
    for (const v of list) {
      if (!v.isConnected || v.ended || typeof v.play !== "function") continue;
      try { const p = v.play(); if (p?.catch) p.catch(() => {}); } catch { /* Ignore autoplay rejection. */ }
    }
  }

  function syncBlurStyle(blocked) {
    const existing = document.getElementById(BLUR_STYLE_ID);
    if (!blocked) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const target = document.head || document.documentElement;
    if (!target) return;
    const el = document.createElement("style");
    el.id = BLUR_STYLE_ID;
    // Pure blur only — never grayscale.
    el.textContent = "video, bwp-video { filter: blur(18px) !important; }";
    target.appendChild(el);
  }

  function resetExtendWait() {
    clearInterval(waitTimer);
    waitTimer = null;
    waitActive = false;
    waitElapsedMs = 0;
    waitLastTick = 0;
    extendingInFlight = false;
    extendChoices.hidden = false;
    extendLongBtn.disabled = false;
    extendLongBtn.textContent = "不等，直接再看 15 分钟";
    overlayExemptBtn.disabled = false;
    overlayExemptBtn.textContent = "本页免限（关页失效）";
    waitBox.hidden = true;
    waitBar.style.width = "0%";
    waitConfirmBtn.disabled = true;
    waitConfirmBtn.textContent = "确认，再看 5 分钟";
  }
  function updateExtendWaitUI() {
    const totalMs = (data?.guard?.waitSeconds || C.GUARD_WAIT_SECONDS) * 1000;
    const clamped = Math.min(totalMs, waitElapsedMs);
    const leftSec = Math.max(0, Math.ceil((totalMs - clamped) / 1000));
    const pct = totalMs > 0 ? Math.min(100, (clamped / totalMs) * 100) : 100;
    waitBar.style.width = `${pct}%`;
    if (leftSec > 0) {
      waitText.textContent = `稍等 ${leftSec} 秒后可再看 5 分钟（切走页面会暂停计时）`;
      waitConfirmBtn.disabled = true;
    } else {
      waitText.textContent = "已等待完成，点击确认可再看 5 分钟。";
      waitConfirmBtn.disabled = extendingInFlight;
    }
  }
  function startExtendWait() {
    if (waitActive || extendingInFlight) return;
    waitActive = true;
    waitElapsedMs = 0;
    waitLastTick = performance.now();
    extendChoices.hidden = true;
    waitBox.hidden = false;
    updateExtendWaitUI();
    const totalMs = (data?.guard?.waitSeconds || C.GUARD_WAIT_SECONDS) * 1000;
    waitTimer = setInterval(() => {
      const now = performance.now();
      if (guardBlocked && document.visibilityState === "visible") {
        waitElapsedMs += Math.max(0, Math.min(500, now - waitLastTick));
      }
      waitLastTick = now;
      updateExtendWaitUI();
      if (waitElapsedMs >= totalMs) {
        clearInterval(waitTimer);
        waitTimer = null;
      }
    }, 200);
  }
  async function requestExtension(minutes) {
    if (extendingInFlight) return;
    extendingInFlight = true;
    if (minutes === 15) {
      extendLongBtn.disabled = true;
      extendLongBtn.textContent = "正在开启 15 分钟…";
    } else {
      waitConfirmBtn.disabled = true;
      waitConfirmBtn.textContent = "正在开启 5 分钟…";
    }
    try {
      const result = await chrome.runtime.sendMessage({type: "EXTEND_GUARD", minutes});
      if (result?.ok) {
        data = result;
        receivedAt = performance.now();
        failure = false;
        render();
        resumePausedVideos();
        void heartbeat();
        return;
      }
    } catch { /* Fall through to restore buttons. */ }
    extendingInFlight = false;
    if (minutes === 15) {
      extendLongBtn.disabled = false;
      extendLongBtn.textContent = "不等，直接再看 15 分钟";
    } else {
      waitConfirmBtn.textContent = "确认，再看 5 分钟";
      updateExtendWaitUI();
    }
  }
  async function setTabExempt(exempt, resumeVideo = false) {
    if (extendingInFlight) return;
    extendingInFlight = true;
    overlayExemptBtn.disabled = true;
    exemptToggleBtn.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({type: "SET_TAB_EXEMPT", exempt});
      if (result?.ok) {
        data = result;
        receivedAt = performance.now();
        failure = false;
        extendingInFlight = false;
        overlayExemptBtn.disabled = false;
        exemptToggleBtn.disabled = false;
        render();
        if (exempt && resumeVideo) resumePausedVideos();
        void heartbeat();
        return;
      }
    } catch { /* Fall through to restore controls. */ }
    extendingInFlight = false;
    overlayExemptBtn.disabled = false;
    exemptToggleBtn.disabled = false;
  }

  function updateGuardUI(guard, isExempt) {
    if (!guard) return;
    tabExempt = Boolean(isExempt);
    const prevBlocked = guardBlocked;
    guardBlocked = Boolean(guard.blocked && !tabExempt);
    panel.dataset.blocked = String(guardBlocked);
    panel.dataset.exempt = String(tabExempt);
    syncBlurStyle(guardBlocked);

    if (guardBlocked && !prevBlocked) {
      pauseAllPlayingVideos(true);
      if (document.fullscreenElement) {
        try { document.exitFullscreen().catch(() => {}); } catch { /* Ignore fullscreen exit errors. */ }
      }
      if (statisticsOpen) toggleStatistics(false);
      resetExtendWait();
    } else if (!guardBlocked && prevBlocked) {
      resetExtendWait();
      if (guardOverlay.matches(":popover-open")) {
        try { guardOverlay.hidePopover(); } catch { /* Ignore */ }
      }
    }

    if (guardBlocked) {
      pauseAllPlayingVideos(false);
      if (guardPill.matches(":popover-open")) {
        try { guardPill.hidePopover(); } catch { /* Ignore */ }
      }
      const isOvertime = guard.extendCount > 0;
      const lastMins = Math.max(1, Math.round((guard.lastExtendMs || C.GUARD_EXTEND_SHORT_MS) / 60000));
      guardBadge.textContent = isOvertime
        ? `${lastMins} 分钟续看已到 · 第 ${guard.extendCount} 次`
        : "本轮已满 30 分钟";
      guardTitle.textContent = isOvertime ? `这 ${lastMins} 分钟看完了` : "先停一下吧";
      guardDesc.textContent = `本轮已连续浏览 ${formatChineseMinutes(guard.activeMs)}。离开 B 站、小红书和 YouTube 满 3 小时后自动重新计时（还差约 ${formatCooldownRemaining(guard.cooldownRemainingMs)}）。`;
      if (!guardOverlay.matches(":popover-open")) {
        try { guardOverlay.showPopover(); } catch { /* Retried in mount */ }
      }
      if (!prevBlocked) {
        queueMicrotask(() => { try { closePageBtn.focus(); } catch { /* Ignore */ } });
      }
      return;
    }

    // Not blocked: manage gentle phase pill (hidden for exempt tabs)
    const showPill = !tabExempt && (guard.phase === "buffer" || guard.phase === "finishing" || guard.phase === "overtime");
    if (!showPill) {
      if (guardPill.matches(":popover-open")) {
        try { guardPill.hidePopover(); } catch { /* Ignore */ }
      }
      return;
    }
    if (guard.phase === "buffer") {
      guardPillText.textContent = `本轮还剩 ${formatMinSec(guard.remainingMs)} · 满 30 分钟将全屏模糊提醒`;
      guardPillAction.hidden = true;
    } else if (guard.phase === "finishing") {
      guardPillText.textContent = "已满 30 分钟 · 看完当前这条后自动暂停";
      guardPillAction.textContent = "现在就停";
      guardPillAction.dataset.action = "finish-now";
      guardPillAction.hidden = false;
    } else if (guard.phase === "overtime") {
      guardPillText.textContent = `续看中（第 ${guard.extendCount} 次）· 还剩 ${formatMinSec(guard.remainingMs)}`;
      guardPillAction.textContent = "提前收工";
      guardPillAction.dataset.action = "close-tab";
      guardPillAction.hidden = false;
    }
    if (!guardPill.matches(":popover-open")) {
      try { guardPill.showPopover(); } catch { /* Retried in mount */ }
    }
  }

  closePageBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({type: "CLOSE_TAB"}).catch(() => {});
  });
  waitCancelBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({type: "CLOSE_TAB"}).catch(() => {});
  });
  extendShortBtn.addEventListener("click", startExtendWait);
  extendLongBtn.addEventListener("click", () => { void requestExtension(15); });
  overlayExemptBtn.addEventListener("click", () => { void setTabExempt(true, true); });
  exemptToggleBtn.addEventListener("click", event => {
    event.stopPropagation();
    void setTabExempt(!tabExempt, false);
  });
  waitConfirmBtn.addEventListener("click", () => {
    if (!waitConfirmBtn.disabled) void requestExtension(5);
  });
  guardPillAction.addEventListener("click", async () => {
    const action = guardPillAction.dataset.action;
    if (action === "close-tab") {
      chrome.runtime.sendMessage({type: "CLOSE_TAB"}).catch(() => {});
    } else if (action === "finish-now") {
      const result = await chrome.runtime.sendMessage({type: "FINISH_GUARD_NOW"}).catch(() => null);
      if (result?.ok) {
        data = result;
        receivedAt = performance.now();
        render();
      }
    }
  });

  // Prevent underlying page interaction, scrolling, or playback while blurred.
  document.addEventListener("play", event => {
    if (!guardBlocked) return;
    const target = event.target;
    if (target && typeof target.pause === "function") {
      try { target.pause(); } catch { /* Ignore */ }
    }
  }, true);
  document.addEventListener("playing", event => {
    if (!guardBlocked) return;
    const target = event.target;
    if (target && typeof target.pause === "function") {
      try { target.pause(); } catch { /* Ignore */ }
    }
  }, true);
  window.addEventListener("keydown", event => {
    if (!guardBlocked) return;
    if (event.metaKey || event.ctrlKey) return; // Always keep browser shortcuts like Cmd+W / Cmd+T.
    const path = event.composedPath();
    if (path.includes(guardOverlay)) {
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.addEventListener("wheel", event => {
    if (!guardBlocked) return;
    if (event.composedPath().includes(guardOverlay)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, {capture: true, passive: false});
  window.addEventListener("touchmove", event => {
    if (!guardBlocked) return;
    if (event.composedPath().includes(guardOverlay)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, {capture: true, passive: false});

  function viewport() {
    return {width: Math.min(innerWidth, document.documentElement?.clientWidth || innerWidth), height: innerHeight};
  }
  function updateSize(v) {
    const screenWidth = screen.width || 1280;
    const screenHeight = screen.height || 800;
    const displayScale = .775 * Math.max(1, Math.min(screenWidth / 1280, screenHeight / 800));
    const desiredScale = Math.max(0.1, Math.min(displayScale, (v.width - 24) / 320, (v.height - 24) / 330));
    const statsScale = Math.min(1.15, Math.max(1, desiredScale));
    const scale = Math.min(desiredScale, 600 * statsScale / 320);
    if (Math.abs(scale - appliedScale) < 0.0001) return;
    panel.style.setProperty("--aware-scale", String(scale));
    appliedScale = scale;
  }
  function place() {
    const v = viewport();
    updateSize(v);
    const r = {width: panel.offsetWidth, height: panel.offsetHeight};
    const maxX = Math.max(12, v.width - r.width - 12);
    const maxY = Math.max(12, v.height - r.height - 12);
    const x = 12 + position.x * (maxX - 12);
    const y = 12 + position.y * (maxY - 12);
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
    const details = root.querySelector(".details");
    const detailHeight = details.offsetHeight;
    panel.dataset.side = y + r.height + detailHeight + 20 > v.height ? "up" : "down";
    panel.dataset.align = x + r.width - details.offsetWidth < 12 ? "left" : "right";
    placeStatistics(v, r, x, y);
  }
  function placeStatistics(v, r, x, y) {
    if (!statisticsOpen) return;
    const gap = 10;
    const above = Math.max(0, y - 12 - gap);
    const below = Math.max(0, v.height - y - r.height - 12 - gap);
    const up = above > below;
    const statsScale = Math.min(1.15, Math.max(1, appliedScale));
    const width = r.width;
    const height = Math.min(660 * statsScale, up ? above : below);
    const left = x;
    statsPanel.style.setProperty("--stats-scale", String(statsScale));
    statsPanel.style.width = `${width}px`;
    statsPanel.style.maxHeight = `${height}px`;
    statsPanel.style.left = `${left}px`;
    const top = up ? y - gap - statsPanel.getBoundingClientRect().height : y + r.height + gap;
    statsPanel.style.top = `${top}px`;
  }
  function mount(raise = false) {
    if (!document.documentElement) return;
    const fs = document.fullscreenElement;
    const parent = fs && !/^(VIDEO|IFRAME|CANVAS|IMG)$/.test(fs.tagName) ? fs : document.documentElement;
    if (host.parentNode !== parent) {
      if (panel.matches(":popover-open")) panel.hidePopover();
      if (statsPanel.matches(":popover-open")) statsPanel.hidePopover();
      if (guardPill.matches(":popover-open")) guardPill.hidePopover();
      if (guardOverlay.matches(":popover-open")) guardOverlay.hidePopover();
      parent.appendChild(host);
    }
    host.removeAttribute("hidden");
    if (host.hasAttribute("style")) host.removeAttribute("style");
    if (raise) {
      if (panel.matches(":popover-open")) panel.hidePopover();
      if (statsPanel.matches(":popover-open")) statsPanel.hidePopover();
      if (guardPill.matches(":popover-open")) guardPill.hidePopover();
      if (guardOverlay.matches(":popover-open")) guardOverlay.hidePopover();
    }
    if (guardBlocked) {
      if (panel.matches(":popover-open")) panel.hidePopover();
      if (statsPanel.matches(":popover-open")) statsPanel.hidePopover();
      if (guardPill.matches(":popover-open")) guardPill.hidePopover();
      if (!guardOverlay.matches(":popover-open")) {
        try { guardOverlay.showPopover(); } catch { /* Retry on next render. */ }
      }
      return;
    }
    if (guardOverlay.matches(":popover-open")) guardOverlay.hidePopover();
    if (!panel.matches(":popover-open")) {
      try { panel.showPopover(); } catch { /* Retry after fullscreen finishes. */ }
    }
    if (statisticsOpen && !statsPanel.matches(":popover-open")) {
      try { statsPanel.showPopover(); } catch { /* Retry on next render. */ }
    }
    const phase = data?.guard?.phase;
    const showPill = !tabExempt && (phase === "buffer" || phase === "finishing" || phase === "overtime");
    if (showPill && !guardPill.matches(":popover-open")) {
      try { guardPill.showPopover(); } catch { /* Retry on next render. */ }
    }
    if (!drag) place();
  }
  function scheduleRepair() {
    if (repairQueued) return;
    repairQueued = true;
    queueMicrotask(() => { repairQueued = false; mount(); });
  }
  panel.addEventListener("toggle", event => { if (event.newState === "closed" && !guardBlocked) scheduleRepair(); });
  guardOverlay.addEventListener("toggle", event => { if (event.newState === "closed" && guardBlocked) scheduleRepair(); });
  new MutationObserver(scheduleRepair).observe(host, {attributes: true, attributeFilter: ["style", "hidden"]});

  function updatePlayback(event) {
    const next = videoPlayback();
    const forceFinishCheck = event?.type === "ended" && data?.guard?.phase === "finishing";
    if (next === playback && !forceFinishCheck) return;
    playback = next;
    render();
    void heartbeat();
  }
  function scheduleIdleCheck() {
    clearTimeout(idleTimer);
    const remaining = lastInteractionAt + C.INTERACTION_TIMEOUT - Date.now();
    if (remaining > 0 && document.visibilityState === "visible") {
      idleTimer = setTimeout(() => { render(); void heartbeat(); }, remaining);
    }
  }
  function recordInteraction(event) {
    if ((event && !event.isTrusted) || document.visibilityState !== "visible" || guardBlocked) return;
    const wasIdle = Date.now() >= lastInteractionAt + C.INTERACTION_TIMEOUT;
    lastInteractionAt = Date.now();
    scheduleIdleCheck();
    const sinceSent = performance.now() - lastInteractionSentAt;
    if (wasIdle || sinceSent >= 1000) {
      clearTimeout(interactionHeartbeatTimer);
      interactionHeartbeatTimer = undefined;
      lastInteractionSentAt = performance.now();
      void heartbeat();
    } else if (!interactionHeartbeatTimer) {
      interactionHeartbeatTimer = setTimeout(() => {
        interactionHeartbeatTimer = undefined;
        lastInteractionSentAt = performance.now();
        void heartbeat();
      }, 1000 - sinceSent);
    }
    if (wasIdle) render();
  }
  for (const event of ["pointermove", "pointerdown", "click", "keydown", "wheel", "touchmove"]) {
    document.addEventListener(event, recordInteraction, {capture: true, passive: true});
  }
  for (const event of ["play", "playing", "pause", "ended", "emptied", "loadedmetadata"]) {
    document.addEventListener(event, updatePlayback, true);
  }
  let playbackCheckQueued = false;
  new MutationObserver(() => {
    if (playbackCheckQueued) return;
    playbackCheckQueued = true;
    queueMicrotask(() => {
      playbackCheckQueued = false;
      updatePlayback();
    });
  }).observe(document, {childList: true, subtree: true});

  function displayedDuration() {
    if (!data) return 0;
    if (displayMode === "guard") return data.guard?.activeMs || 0;
    return displayMode === "session" ? data.sessionMs : data.date === C.dayKey() ? data.totalMs : 0;
  }
  function render() {
    if (statisticsOpen && data) statistics.update(data);
    if (data?.guard) updateGuardUI(data.guard, Boolean(data.tabExempt));
    mount();
    const modeLabel = MODE_LABEL[displayMode] || MODE_LABEL.guard;
    const nextMode = MODES[(MODES.indexOf(displayMode) + 1) % MODES.length];
    const nextLabel = MODE_LABEL[nextMode];
    panel.dataset.mode = displayMode;
    timeButton.setAttribute("aria-label", failure ? "请刷新页面以恢复记录" : `显示${modeLabel}，单击切换为${nextLabel}`);
    timeButton.title = `当前显示${modeLabel}；单击切换为${nextLabel}`;
    if (!data) { panel.dataset.status = failure ? "error" : "connecting"; return; }
    const age = performance.now() - receivedAt;
    const countUntil = C.recordingUntil(playback, lastInteractionAt);
    const idle = countUntil !== null && Date.now() >= countUntil;
    const live = data.running && document.visibilityState === "visible" && age < 3000 && !failure && !idle && !guardBlocked;
    const freshDay = data.date === C.dayKey();
    const total = freshDay ? data.totalMs : 0;
    const guardMs = data.guard?.activeMs || 0;
    const duration = displayedDuration();
    timeEl.textContent = failure ? "请刷新页面" : C.format(duration);
    heart.update(guardMs, live && !tabExempt);
    guardTimeEl.textContent = `${C.format(guardMs)} / 30:00`;
    totalEl.textContent = C.format(total);
    siteEl.textContent = C.format(freshDay ? data.siteMs : 0);
    sessionEl.textContent = C.format(data.sessionMs);
    statusEl.textContent = failure ? "请刷新恢复记录"
      : tabExempt ? "本页已免限"
      : guardBlocked ? "已满 30 分钟 · 暂停计时"
      : age >= 3000 ? "连接恢复中"
      : idle ? "5 秒未操作 · 不计时"
      : live ? "正在记录" : "后台不计时";
    panel.dataset.status = failure ? "error" : live ? "running" : idle || guardBlocked ? "paused" : "background";
    exemptToggleBtn.textContent = tabExempt ? "恢复本页限制" : "本页免限（关页失效）";
    const g = data.guard;
    if (tabExempt) {
      noteEl.textContent = "当前窗口不受 30 分钟限制 · 关闭后不记忆";
    } else if (g?.phase === "overtime") {
      noteEl.textContent = `续看中（第 ${g.extendCount} 次）· 还剩 ${formatMinSec(g.remainingMs)}`;
    } else if (g?.phase === "buffer") {
      noteEl.textContent = `距 30 分钟全屏模糊还有 ${formatMinSec(g.remainingMs)}`;
    } else if (g?.phase === "finishing") {
      noteEl.textContent = "已满 30 分钟 · 当前视频结束后暂停";
    } else {
      noteEl.textContent = "满 30 分钟将全屏模糊提醒 · 离开 3 小时重置";
    }
  }
  function toggleDisplayMode() {
    displayMode = MODES[(MODES.indexOf(displayMode) + 1) % MODES.length];
    modeRevision++;
    render();
    try { chrome.storage.local.set({displayMode}).catch(() => {}); } catch { /* Reloaded extension needs refresh. */ }
  }
  timeButton.addEventListener("click", toggleDisplayMode);
  function toggleStatistics(open = !statisticsOpen) {
    statisticsOpen = open;
    panel.dataset.statistics = String(open);
    statsButton.setAttribute("aria-expanded", String(open));
    if (open) {
      if (data) statistics.update(data);
      mount();
      void heartbeat();
    } else {
      if (statsPanel.matches(":popover-open")) statsPanel.hidePopover();
      if (!guardBlocked) statsButton.focus();
    }
  }
  statsButton.addEventListener("click", () => toggleStatistics());
  root.querySelector(".stats-close").addEventListener("click", () => toggleStatistics(false));
  statsPanel.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); toggleStatistics(false); }
  });
  statsPanel.addEventListener("click", event => event.stopPropagation());
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.displayMode) return;
    modeRevision++;
    const next = changes.displayMode.newValue;
    displayMode = MODES.includes(next) ? next : "guard";
    render();
  });
  chrome.storage.local.get("displayMode").then(stored => {
    if (modeRevision) return;
    if (MODES.includes(stored.displayMode)) displayMode = stored.displayMode;
    render();
  }).catch(() => {});

  async function heartbeat() {
    playback = videoPlayback();
    host.dataset.playback = playback;
    const videoInfo = inspectPrimaryVideo();
    const pageReady = document.readyState === "complete" || document.readyState === "interactive";
    const message = {
      type: "HEARTBEAT",
      visible: document.visibilityState === "visible",
      playback,
      videoInfo,
      pageReady,
      lastInteractionAt,
      observedAt: Date.now()
    };
    if (sending) { pendingHeartbeats.push(message); return; }
    sending = true;
    try {
      let next = message;
      while (next) {
        const result = await chrome.runtime.sendMessage(next);
        if (!result?.ok) throw new Error(result?.error || "暂时无法记录");
        data = result;
        host.dataset.recording = String(result.running);
        host.dataset.recordingReason = result.reason || "unknown";
        host.dataset.workerVersion = result.version || "unknown";
        host.dataset.guardPhase = result.guard?.phase || "normal";
        receivedAt = performance.now();
        failure = false;
        if (!positionLoaded) { position = result.position || position; positionLoaded = true; }
        next = pendingHeartbeats.shift();
      }
    } catch {
      pendingHeartbeats.length = 0;
      failure = true;
      statusEl.textContent = "请刷新以恢复记录";
    } finally {
      sending = false;
      render();
    }
  }

  function moveTo(x, y) {
    const v = viewport();
    const r = panel.getBoundingClientRect();
    const availableX = Math.max(0, v.width - r.width - 24);
    const availableY = Math.max(0, v.height - r.height - 24);
    position = {
      x: availableX ? Math.max(0, Math.min(1, (x - 12) / availableX)) : 0,
      y: availableY ? Math.max(0, Math.min(1, (y - 12) / availableY)) : 0
    };
    place();
  }
  function savePosition() {
    chrome.runtime.sendMessage({type: "POSITION", ...position}).catch(() => {});
  }
  panel.addEventListener("pointerdown", event => {
    if (event.target.closest(".stats-toggle")) return;
    if (event.button !== 0 || !event.isPrimary || !event.target.closest(".summary")) return;
    event.stopPropagation();
    const r = panel.getBoundingClientRect();
    suppressClick = false;
    drag = {pointerId: event.pointerId, x: event.clientX - r.left, y: event.clientY - r.top,
      startX: event.clientX, startY: event.clientY, moved: false};
    (event.target.closest(".time-switch") || panel).setPointerCapture(event.pointerId);
  });
  panel.addEventListener("pointermove", event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
    drag.moved = true;
    suppressClick = true;
    panel.dataset.dragging = "true";
    moveTo(event.clientX - drag.x, event.clientY - drag.y);
  });
  function endDrag(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const moved = drag.moved;
    suppressClick = moved || event.type !== "pointerup";
    drag = null;
    panel.dataset.dragging = "false";
    if (moved) savePosition();
  }
  panel.addEventListener("pointerup", endDrag);
  panel.addEventListener("pointercancel", endDrag);
  panel.addEventListener("lostpointercapture", endDrag);
  panel.addEventListener("click", event => {
    if (suppressClick && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); }
    suppressClick = false;
  }, true);
  panel.addEventListener("click", event => event.stopPropagation());
  panel.addEventListener("keydown", event => {
    const directions = {ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20]};
    if (!directions[event.key]) return;
    event.preventDefault(); event.stopPropagation();
    const [dx, dy] = directions[event.key];
    const r = panel.getBoundingClientRect();
    moveTo(r.left + dx, r.top + dy); savePosition();
  });
  document.addEventListener("fullscreenchange", () => { mount(true); void heartbeat(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      waitLastTick = performance.now();
      recordInteraction();
    } else {
      clearTimeout(idleTimer);
      clearTimeout(interactionHeartbeatTimer);
      interactionHeartbeatTimer = undefined;
    }
    render();
    void heartbeat();
  });
  window.addEventListener("pageshow", () => { recordInteraction(); mount(); void heartbeat(); });
  window.addEventListener("pagehide", () => {
    chrome.runtime.sendMessage({type: "HEARTBEAT", visible: false, playback, lastInteractionAt, observedAt: Date.now()}).catch(() => {});
  });
  window.addEventListener("focus", () => { recordInteraction(); });
  window.addEventListener("resize", () => { place(); });
  chrome.runtime.onMessage.addListener(message => { if (message.type === "REFRESH") void heartbeat(); });
  if (!document.documentElement) {
    document.addEventListener("DOMContentLoaded", () => { mount(); syncBlurStyle(guardBlocked); }, {once: true});
  }
  mount();
  playback = videoPlayback();
  scheduleIdleCheck();
  void heartbeat();
  setInterval(() => { if (document.visibilityState === "visible") { void heartbeat(); render(); } }, 1000);
})();
