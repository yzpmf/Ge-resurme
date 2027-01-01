/* Reveal the already-loaded homepage without navigating or initializing it twice. */
(function () {
  'use strict';
  const root = document.documentElement;
  const content = document.getElementById('site-content');
  if (!content) {
    // An older cached standalone welcome document may still request this file.
    location.replace('index.html?__welcome=show');
    return;
  }
  const page = document.getElementById('site-welcome');
  const canvas = document.getElementById('hello-canvas');
  const stage = page ? page.querySelector('.hello-stage') : null;
  const active = root.classList.contains('welcome-active');
  const preview = root.dataset.welcomeMode === 'preview';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function stylesheetReady(link) {
    if (!link || link.dataset.loaded || link.sheet) return Promise.resolve();
    return new Promise(resolve => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', resolve, { once: true });
    });
  }

  function paint() {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  const mainStyleReady = stylesheetReady(document.querySelector('[data-site-style="main"]'));
  if (!active) {
    if (page) page.remove();
    mainStyleReady.then(() => root.classList.remove('site-booting'));
    return;
  }

  // Single-stroke G1 cubic Bezier centerline [x, y, inDx, inDy, outDx, outDy] in 440x170 logical space
  const NODES = [
    [32.8, 124.0, 0.0, 0.0, 26.0, -11.5],
    [102.7, 42.0, -2.0, 30.0, 1.2, -18.1],
    [76.2, 35.5, 8.4, -14.6, -8.5, 14.6],
    [64.2, 135.8, 4.4, -27.5, 0.5, -29.7],
    [95.2, 80.8, -17.2, 2.2, 15.5, -2.0],
    [108.8, 109.0, 2.6, -12.3, -3.1, 14.3],
    [120.2, 136.4, -15.9, -1.8, 17.1, 1.9],
    [178.2, 93.0, 0.5, 20.5, -0.6, -24.0],
    [144.0, 100.5, 5.3, -29.4, -4.3, 23.6],
    [176.0, 138.2, -23.0, -0.2, 24.3, 0.2],
    [250.3, 43.3, 3.5, 34.7, -2.1, -20.6],
    [225.3, 39.0, 10.1, -22.4, -10.4, 23.0],
    [213.0, 106.7, -0.2, -21.6, 0.2, 18.1],
    [236.5, 137.5, -13.9, -1.3, 21.1, 1.9],
    [309.8, 42.5, 1.5, 35.0, -1.0, -22.0],
    [283.8, 41.5, 12.4, -20.6, -11.7, 19.4],
    [273.2, 109.0, -0.2, -20.1, 0.2, 18.1],
    [295.5, 138.3, -14.0, 0.6, 22.0, -1.0],
    [353.0, 81.5, -24.5, -1.5, 15.6, -2.0],
    [375.3, 106.5, 2.8, -13.5, -2.9, 13.8],
    [347.2, 137.5, 16.9, -1.5, -16.4, 1.5],
    [330.0, 109.0, -0.8, 16.4, 0.8, -17.1],
    [353.0, 81.5, -15.6, 1.4, 12.6, -1.1],
    [387.0, 91.8, -11.3, -1.4, 9.5, 1.2],
    [406.5, 79.2, -4.2, 10.0, 0.0, 0.0]
  ];

  // Arc-length spectrum stops sampled along writing order (cyan -> mint -> gold -> orange -> coral -> magenta -> violet -> royal blue)
  const STOPS = [
    [0.00, 10, 196, 242],
    [0.09, 66, 191, 181],
    [0.17, 139, 176, 113],
    [0.25, 197, 159, 58],
    [0.34, 242, 138, 12],
    [0.43, 242, 90, 34],
    [0.51, 238, 46, 55],
    [0.59, 234, 6, 77],
    [0.68, 223, 0, 98],
    [0.77, 172, 0, 140],
    [0.87, 114, 0, 194],
    [0.94, 78, 0, 220],
    [1.00, 51, 8, 245]
  ];

  // Natural monotone passes; shadow ranges mark self-crossings where later stroke passes over earlier stroke
  const PASSES = [
    { u0: 0.000, u1: 0.090, sh: null },
    { u0: 0.090, u1: 0.173, sh: [0.112, 0.166] },
    { u0: 0.173, u1: 0.270, sh: [0.196, 0.232] },
    { u0: 0.270, u1: 0.342, sh: null },
    { u0: 0.342, u1: 0.402, sh: [0.362, 0.397] },
    { u0: 0.402, u1: 0.505, sh: null },
    { u0: 0.505, u1: 0.596, sh: [0.526, 0.586] },
    { u0: 0.596, u1: 0.698, sh: null },
    { u0: 0.698, u1: 0.789, sh: [0.720, 0.780] },
    { u0: 0.789, u1: 0.904, sh: null },
    { u0: 0.904, u1: 1.000, sh: [0.916, 0.946] }
  ];

  const VIEW_W = 440;
  const VIEW_H = 170;
  const BASE_W = 15.2;
  const SAMPLES = 720;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Smooth cubic-bezier(0.36, 0.12, 0.32, 1.00) solver for steady, unhurried handwriting cadence
  function cubicEase(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const x1 = 0.36, y1 = 0.12, x2 = 0.32, y2 = 1.00;
    let s = t;
    for (let i = 0; i < 6; i++) {
      const ms = 1 - s;
      const bx = 3 * ms * ms * s * x1 + 3 * ms * s * s * x2 + s * s * s - t;
      if (Math.abs(bx) < 1e-5) break;
      const dx = 3 * ms * ms * x1 + 6 * ms * s * (x2 - x1) + 3 * s * s * (1 - x2);
      if (Math.abs(dx) < 1e-6) break;
      s -= bx / dx;
    }
    const ms = 1 - s;
    return 3 * ms * ms * s * y1 + 3 * ms * s * s * y2 + s * s * s;
  }

  function easeOutBack(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const c1 = 0.75;
    const c3 = c1 + 1;
    const m = t - 1;
    return 1 + c3 * m * m * m + c1 * m * m;
  }

  function colorAt(u) {
    if (u <= 0) return 'rgb(10,196,242)';
    if (u >= 1) return 'rgb(51,8,245)';
    for (let i = 0; i < STOPS.length - 1; i++) {
      const a = STOPS[i], b = STOPS[i + 1];
      if (u <= b[0]) {
        const f = (u - a[0]) / (b[0] - a[0]);
        const r = Math.round(a[1] + (b[1] - a[1]) * f);
        const g = Math.round(a[2] + (b[2] - a[2]) * f);
        const bl = Math.round(a[3] + (b[3] - a[3]) * f);
        return 'rgb(' + r + ',' + g + ',' + bl + ')';
      }
    }
    return 'rgb(51,8,245)';
  }

  function buildCurveTable() {
    const rawX = [NODES[0][0]];
    const rawY = [NODES[0][1]];
    const rawS = [0];
    const SUB = 36;
    let acc = 0;
    for (let i = 0; i < NODES.length - 1; i++) {
      const n0 = NODES[i], n1 = NODES[i + 1];
      const x0 = n0[0], y0 = n0[1];
      const x1 = x0 + n0[4], y1 = y0 + n0[5];
      const x3 = n1[0], y3 = n1[1];
      const x2 = x3 + n1[2], y2 = y3 + n1[3];
      for (let s = 1; s <= SUB; s++) {
        const t = s / SUB, mt = 1 - t;
        const bx = mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
        const by = mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
        const dx = bx - rawX[rawX.length - 1];
        const dy = by - rawY[rawY.length - 1];
        acc += Math.hypot(dx, dy);
        rawX.push(bx);
        rawY.push(by);
        rawS.push(acc);
      }
    }
    const px = new Float32Array(SAMPLES + 1);
    const py = new Float32Array(SAMPLES + 1);
    const cols = new Array(SAMPLES + 1);
    let j = 0;
    for (let k = 0; k <= SAMPLES; k++) {
      const u = k / SAMPLES;
      const target = u * acc;
      while (j < rawS.length - 2 && rawS[j + 1] < target) j++;
      const span = rawS[j + 1] - rawS[j];
      const f = span > 1e-8 ? (target - rawS[j]) / span : 0;
      px[k] = rawX[j] + (rawX[j + 1] - rawX[j]) * f;
      py[k] = rawY[j] + (rawY[j + 1] - rawY[j]) * f;
      cols[k] = colorAt(u);
    }
    return { px, py, cols };
  }

  let rafId = 0;
  let resizeHandler = null;

  function runLiquidHello() {
    if (reducedMotion.matches || !canvas || !stage) return Promise.resolve();
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve();

    const table = buildCurveTable();
    const px = table.px, py = table.py, cols = table.cols;

    function syncSize() {
      const rect = stage.getBoundingClientRect();
      const cssW = Math.max(240, rect.width || Math.min(window.innerWidth * 0.82, 650));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssW * (VIEW_H / VIEW_W) * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }
    syncSize();

    // Timeline parameters (unhurried ~3.3s cursive write, ~3.8s total before fade-out)
    const POP_MS = 220;
    const WRITE_DELAY = 110;
    const WRITE_MS = 3300;
    const LAG_MS = 220;
    const SETTLE_END = WRITE_DELAY + WRITE_MS + LAG_MS + 40; // ~3670ms
    const DONE_MS = SETTLE_END + 160; // ~3830ms

    function renderAt(elapsed) {
      const cw = canvas.width, ch = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(cw / VIEW_W, 0, 0, ch / VIEW_H, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const pop = easeOutBack(clamp(elapsed / POP_MS, 0, 1));
      if (pop <= 0.005) return;

      const tw = clamp((elapsed - WRITE_DELAY) / WRITE_MS, 0, 1);
      const twLag = clamp((elapsed - WRITE_DELAY - LAG_MS) / WRITE_MS, 0, 1);
      const uHead = cubicEase(tw);
      const uTail = cubicEase(twLag);

      const span = Math.max(0, uHead - uTail);
      const vel = clamp(span / 0.085, 0, 1.1);
      const settle = 1 - smoothstep(WRITE_DELAY + WRITE_MS - 40, SETTLE_END, elapsed);
      // Moving pen-tip swells to ~1.20x (+1/5) of settled line width
      const swell = (0.06 + 0.145 * vel) * settle;

      function widthAtU(u) {
        if (u <= uTail || span < 1e-5 || swell <= 1e-4) return BASE_W * Math.min(1, pop);
        const xi = clamp((u - uTail) / span, 0, 1);
        const bulb = xi * xi * (3 - 2 * xi);
        return BASE_W * Math.min(1, pop) * (1 + swell * bulb);
      }

      // Initial ink droplet before stroke advances
      const fHead = uHead * SAMPLES;
      const headIdx = Math.min(SAMPLES, Math.floor(fHead));
      const frac = fHead - headIdx;
      const nextIdx = Math.min(SAMPLES, headIdx + 1);
      const tipX = px[headIdx] + (px[nextIdx] - px[headIdx]) * frac;
      const tipY = py[headIdx] + (py[nextIdx] - py[headIdx]) * frac;
      const tipW = BASE_W * Math.min(1.03, pop) * (1 + 0.18 * settle * (1 - smoothstep(0, 0.05, uHead)) + swell * smoothstep(0, 0.03, uHead));

      if (fHead < 0.5) {
        ctx.fillStyle = cols[0];
        ctx.beginPath();
        ctx.arc(px[0], py[0], tipW * 0.5, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      const taperIdx = Math.max(0, Math.floor(uTail * SAMPLES) - 2);

      for (let p = 0; p < PASSES.length; p++) {
        const pass = PASSES[p];
        const i0 = Math.round(pass.u0 * SAMPLES);
        if (i0 > headIdx) break;
        const i1 = Math.min(headIdx, Math.round(pass.u1 * SAMPLES));

        // 1) Dynamic 3D overlap shadow strictly clipped onto underlying earlier stroke via source-atop
        if (pass.sh) {
          const s0 = Math.round(pass.sh[0] * SAMPLES);
          const s1 = Math.min(headIdx, Math.round(pass.sh[1] * SAMPLES));
          if (s1 > s0) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-atop';
            const midW = widthAtU(((s0 + s1) * 0.5) / SAMPLES);
            const layers = [
              [midW + 11.5, 'rgba(24, 14, 38, 0.055)'],
              [midW + 6.5, 'rgba(24, 14, 38, 0.075)'],
              [midW + 2.4, 'rgba(24, 14, 38, 0.095)']
            ];
            for (let L = 0; L < layers.length; L++) {
              ctx.beginPath();
              ctx.moveTo(px[s0] - 1.7, py[s0] + 2.1);
              for (let k = s0 + 2; k < s1; k += 2) {
                ctx.lineTo(px[k] - 1.7, py[k] + 2.1);
              }
              ctx.lineTo(px[s1] - 1.7, py[s1] + 2.1);
              ctx.lineWidth = layers[L][0];
              ctx.strokeStyle = layers[L][1];
              ctx.stroke();
            }
            ctx.restore();
          }
        }

        // 2) Settled constant-width body segments (step = 3 samples)
        const bodyEnd = Math.min(i1, taperIdx);
        if (bodyEnd > i0) {
          ctx.lineWidth = (p === 10 ? BASE_W + 0.8 : BASE_W) * Math.min(1, pop);
          for (let k = i0; k < bodyEnd; k += 3) {
            const kEnd = Math.min(bodyEnd, k + 3);
            ctx.beginPath();
            ctx.moveTo(px[k], py[k]);
            for (let m = k + 1; m <= kEnd; m++) ctx.lineTo(px[m], py[m]);
            ctx.strokeStyle = cols[(k + kEnd) >> 1];
            ctx.stroke();
          }
        }

        // 3) Swollen liquid teardrop head zone (step = 1 sample for silky taper)
        const tipStart = Math.max(i0, taperIdx);
        if (i1 > tipStart) {
          for (let k = tipStart; k < i1; k++) {
            const uMid = (k + 0.5) / SAMPLES;
            ctx.beginPath();
            ctx.moveTo(px[k], py[k]);
            ctx.lineTo(px[k + 1], py[k + 1]);
            ctx.lineWidth = widthAtU(uMid);
            ctx.strokeStyle = cols[k];
            ctx.stroke();
          }
        }

        // 4) Sub-sample fractional leading droplet cap on active pass
        if (headIdx >= i0 && headIdx <= Math.round(pass.u1 * SAMPLES) && (i1 === headIdx)) {
          const leadW = widthAtU(uHead);
          if (frac > 1e-3) {
            ctx.beginPath();
            ctx.moveTo(px[headIdx], py[headIdx]);
            ctx.lineTo(tipX, tipY);
            ctx.lineWidth = leadW;
            ctx.strokeStyle = cols[headIdx];
            ctx.stroke();
          } else {
            ctx.fillStyle = cols[headIdx];
            ctx.beginPath();
            ctx.arc(tipX, tipY, leadW * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    let startTs = 0;
    resizeHandler = () => {
      syncSize();
      if (startTs) renderAt(performance.now() - startTs);
    };
    window.addEventListener('resize', resizeHandler, { passive: true });

    return new Promise(resolve => {
      let finished = false;
      function finish() {
        if (finished) return;
        finished = true;
        if (rafId) cancelAnimationFrame(rafId);
        resolve();
      }

      function tick(now) {
        if (!startTs) startTs = now;
        const elapsed = now - startTs;
        renderAt(elapsed);
        if (elapsed < DONE_MS) {
          rafId = requestAnimationFrame(tick);
        } else {
          renderAt(DONE_MS + 50);
          finish();
        }
      }

      rafId = requestAnimationFrame(tick);
      reducedMotion.addEventListener('change', e => { if (e.matches) finish(); }, { once: true });
      setTimeout(finish, 4600);

      // In preview mode (?__welcome=preview), clicking replays the animation for convenient inspection
      if (preview) {
        stage.style.cursor = 'pointer';
        stage.title = '点击重播 Hello 动效';
        stage.addEventListener('click', () => {
          if (rafId) cancelAnimationFrame(rafId);
          startTs = 0;
          finished = false;
          rafId = requestAnimationFrame(tick);
        });
      }
    });
  }

  const writingReady = runLiquidHello();

  // Leave as soon as the liquid stroke finishes (or user clicks/presses a key after main CSS is ready).
  let skipResolve;
  const userSkipped = new Promise(resolve => { skipResolve = resolve; });
  if (!preview) {
    const trySkip = () => mainStyleReady.then(skipResolve);
    setTimeout(() => {
      if (!page || !root.classList.contains('welcome-active')) return;
      page.addEventListener('click', trySkip, { once: true });
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') trySkip();
      }, { once: true });
    }, 450);
  }

  const homeReady = Promise.race([
    Promise.all([mainStyleReady, writingReady]),
    userSkipped
  ]);

  homeReady.then(async () => {
    if (preview) return;
    if (resizeHandler) {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
    if (rafId) cancelAnimationFrame(rafId);
    if (document.fonts && document.fonts.status !== 'loaded') root.classList.add('welcome-font-fallback');
    root.classList.add('welcome-prepared');
    root.classList.remove('site-booting');
    await paint();
    page.classList.add('is-leaving');
    await new Promise(resolve => setTimeout(resolve, reducedMotion.matches ? 0 : 280));
    content.inert = false;
    root.classList.remove('welcome-active', 'welcome-prepared');
    root.dataset.welcomeState = 'entered';
    page.remove();
    try { sessionStorage.setItem('gzh-welcome-20261001', '1'); } catch (_) {}
  });
})();
