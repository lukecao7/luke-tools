/* A local brush-painted heart filling calmly across each 30-minute round. */
(() => {
  const CYCLE_MS = globalThis.AwareCore?.GUARD_LIMIT_MS || 1800000;
  const W = 320, H = 270, D = 2;
  const random = n => { const a = Math.sin(n * 127.1 + 311.7) * 43758.5453; return a - Math.floor(a); };
  function create(container) {
    const canvas = document.createElement('canvas');
    canvas.width = W * D; canvas.height = H * D;
    canvas.className = 'heart-canvas'; canvas.setAttribute('aria-hidden', 'true');
    container.replaceChildren(canvas); container.dataset.renderer = 'paint';
    const ctx = canvas.getContext('2d');
    const paint = document.createElement('canvas'), outline = document.createElement('canvas');
    paint.width = outline.width = W * D; paint.height = outline.height = H * D;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let ready = false, lastMs = null, progress = 0, shown = 0, from = 0, tweenAt = 0, frame = null, serial = 0;
    let top = 30, bottom = 246, rows = [], falling = [];
    const image = new Image(); image.crossOrigin = 'anonymous';
    function prepare() {
      // Use the generated alpha and dry-brush texture for both contour and fill.
      const raw = document.createElement('canvas');
      raw.width = image.naturalWidth; raw.height = image.naturalHeight;
      const rc = raw.getContext('2d', {willReadFrequently: true}); rc.drawImage(image, 0, 0);
      const rgba = rc.getImageData(0, 0, raw.width, raw.height).data;
      let l = raw.width, t = raw.height, r = 0, b = 0;
      for (let y = 0; y < raw.height; y++) for (let x = 0; x < raw.width; x++) {
        if (rgba[(y * raw.width + x) * 4 + 3] < 90) continue;
        l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
      }
      const scale = Math.min(282 / (r - l + 1), 228 / (b - t + 1));
      const x = (W - (r - l + 1) * scale) / 2, y = 28;
      const pc = paint.getContext('2d', {willReadFrequently: true});
      pc.drawImage(image, (x - l * scale) * D, (y - t * scale) * D, raw.width * scale * D, raw.height * scale * D);
      top = y; bottom = y + (b - t + 1) * scale;
      const {width: w, height: h} = paint, data = pc.getImageData(0, 0, paint.width, paint.height).data;
      const mask = new Uint8Array(w * h), outside = new Uint8Array(w * h);
      const queue = new Int32Array(w * h); let head = 0, tail = 0;
      for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] >= 48;
      const add = i => { if (!mask[i] && !outside[i]) { outside[i] = 1; queue[tail++] = i; } };
      for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { add(y * w); add(y * w + w - 1); }
      while (head < tail) {
        const i = queue[head++], x = i % w, y = Math.floor(i / w);
        if (x) add(i - 1); if (x < w - 1) add(i + 1);
        if (y) add(i - w); if (y < h - 1) add(i + w);
      }
      const oc = outline.getContext('2d'), edge = oc.createImageData(w, h);
      rows = Array.from({length: H}, () => []);
      for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        if (x % D === 0 && y % D === 0) rows[Math.floor(y / D)].push(x / D);
        if (![i - 4, i + 4, i - w * 4, i + w * 4, i - w * 3 - 3, i + w * 3 + 3].some(j => outside[j])) continue;
        const k = i * 4;
        edge.data[k] = 179; edge.data[k + 1] = 42; edge.data[k + 2] = 35;
        edge.data[k + 3] = Math.min(165, data[k + 3] * (.44 + random(x * 7 + y) * .22));
      }
      oc.putImageData(edge, 0, 0);
      ready = true; container.dataset.asset = 'ready'; schedule();
    }
    function level(p) { return bottom - (bottom - top) * p; }
    function drop(p) {
      if (reducedMotion.matches || falling.length >= 9 || p >= 1) return;
      const seed = serial++, y = Math.max(top + 2, Math.min(bottom - 3, level(p) + 4));
      const span = rows[Math.round(y)] || [];
      if (!span.length) return;
      const x = span[Math.floor((.16 + random(seed + 3) * .68) * (span.length - 1))];
      falling.push({x, y, fromX: x + (random(seed + 2) - .5) * 22,
        fromY: Math.max(5, top - 20), seed, start: performance.now(), duration: 800 + random(seed + 4) * 350});
    }
    function fleck(f, now) {
      const t = Math.min(1, (now - f.start) / f.duration), size = 2.5 + random(f.seed + 9) * 3;
      ctx.save();
      ctx.translate(f.fromX + (f.x - f.fromX) * t + Math.sin(t * 5 + f.seed) * 3,
        f.fromY + (f.y - f.fromY) * t * t);
      ctx.rotate(f.seed + t * 3.4); ctx.globalAlpha = Math.min(1, t * 5) * (t > .85 ? (1 - t) / .15 : 1);
      ctx.fillStyle = ['#b81d18', '#d8241c', '#ed3930', '#a7211d'][f.seed % 4];
      ctx.beginPath(); ctx.moveTo(-size, -size * .4); ctx.lineTo(size * .3, -size * .7);
      ctx.lineTo(size, size * .2); ctx.lineTo(-size * .3, size * .62); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f66d56'; ctx.lineWidth = .55;
      ctx.beginPath(); ctx.moveTo(-size * .5, 0); ctx.lineTo(size * .4, -size * .2); ctx.stroke();
      ctx.restore(); return t < 1;
    }
    function render(now) {
      frame = null;
      if (!ready || document.visibilityState !== 'visible') return;
      ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
      container.dataset.phase = 'idle';
      const t = reducedMotion.matches ? 1 : Math.min(1, (now - tweenAt) / 430);
      shown = from + (progress - from) * (1 - Math.pow(1 - t, 3));
      ctx.drawImage(outline, 0, 0, W, H);
      if (shown > 0) {
        ctx.save(); ctx.beginPath();
        // Keep a broken brush edge at the top of the accumulating paint.
        const y = level(shown);
        ctx.moveTo(0, H); ctx.lineTo(0, y);
        for (let x = 0; x <= W; x += 2) ctx.lineTo(x, y + (shown >= .999 ? -12 : (random(x * 3) - .5) * 6 + Math.sin(x * .08) * 1.5));
        ctx.lineTo(W, H); ctx.closePath(); ctx.clip(); ctx.drawImage(paint, 0, 0, W, H); ctx.restore();
      }
      falling = falling.filter(f => fleck(f, now)); container.dataset.falling = String(falling.length);
      if (t < 1 || falling.length) schedule();
    }
    function schedule() { if (frame === null && document.visibilityState === 'visible') frame = requestAnimationFrame(render); }
    function update(ms, live = false) {
      ms = Math.max(0, Number(ms) || 0);
      const p = Math.min(1, ms / CYCLE_MS), delta = lastMs === null ? 0 : ms - lastMs;
      from = shown; progress = p; tweenAt = performance.now();
      if (lastMs === null || p < shown || !live || reducedMotion.matches) shown = from = p;
      if (ready && live && delta > 0 && delta <= 15000 && p > 0 && p < 1) {
        for (let i = 0; i < Math.min(3, Math.max(1, Math.ceil(delta / 5000))); i++) drop(p);
      }
      if (!live || delta < 0) falling = [];
      lastMs = ms; container.dataset.fill = String(Math.round(p * 100)); schedule();
    }
    image.onload = () => { try { prepare(); } catch (error) { container.dataset.asset = 'error'; console.warn('手绘心形加载失败', error); } };
    image.onerror = () => { container.dataset.asset = 'error'; };
    const load = () => {
      if (!image.getAttribute('src') && document.visibilityState === 'visible') image.src = chrome.runtime.getURL('assets/paint-heart.png');
    };
    load();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') { if (frame !== null) cancelAnimationFrame(frame); frame = null; falling = []; }
      else { load(); schedule(); }
    });
    reducedMotion.addEventListener('change', () => { falling = []; schedule(); });
    return {update};
  }
  globalThis.AwareHeart = {CYCLE_MS, create};
})();
