/* The playground kit. One module, no dependencies.
   theme  · colours read from the design tokens, re-read when the theme flips
   rng    · seeded random numbers, so a page shows the same thing every time until you ask for new data
   data   · small 2-D datasets
   Plot   · a canvas in world coordinates: axes, points you can add and drag, regions, contours
   Chart  · a line chart of values over steps (loss curves), with a hover read-out
   ui     · sliders, segmented choices, buttons, read-outs, the story panel, experiments
   Transport · step / run / reset
   la     · the little linear algebra the tools need
   See lab/README.md for how a page is put together. */

const root = document.documentElement;

/* ---------- theme ---------- */
const cssCache = new Map();
const themeListeners = new Set();
export const theme = {
  /** A design token, e.g. theme.c('--ink'). */
  c(name) {
    if (!cssCache.has(name)) cssCache.set(name, getComputedStyle(root).getPropertyValue(name).trim() || '#888888');
    return cssCache.get(name);
  },
  /** Categorical colour of series or class i (0-based). The order is fixed; past eight it stays on the last. */
  series(i) { return this.c('--s' + (Math.min(Math.max(i | 0, 0), 7) + 1)); },
  get dark() { return root.getAttribute('data-theme') !== 'light'; },
  onChange(fn) { themeListeners.add(fn); return () => themeListeners.delete(fn); },
};
new MutationObserver(() => { cssCache.clear(); themeListeners.forEach(f => f()); })
  .observe(root, { attributes: true, attributeFilter: ['data-theme'] });

const hexToRgb = hex => {
  let h = String(hex).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isNaN(n) ? [136, 136, 136] : [n >> 16 & 255, n >> 8 & 255, n & 255];
};
/** A colour with transparency. */
export const alpha = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
/** A colour between two colours, t in 0..1. */
export const mix = (a, b, t) => {
  const A = hexToRgb(a), B = hexToRgb(b), u = Math.min(1, Math.max(0, t));
  return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * u)).join(',') + ')';
};
/** Sequential: the plot ground at 0, the colour at 1. For magnitudes (attention weights, probabilities). */
export const ramp = (t, color = theme.series(0)) => mix(theme.c('--plot-ground'), color, t);
/** Diverging: series 2 (orange) at -1, the plot ground at 0, series 1 (blue) at +1. For signed values (weights, gradients). */
export const diverge = v => mix(theme.c('--plot-ground'), v < 0 ? theme.series(1) : theme.series(0), Math.min(1, Math.abs(v)));

/* ---------- numbers ---------- */
/** A number as people read it: 3 significant decimals, no -0, scientific only when it must be. */
export function fmt(x, d = 3) {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e6 || a < Math.pow(10, -d))) return x.toExponential(2).replace('e+', 'e').replace('-', '−');
  const s = x.toFixed(d);
  return (Number(s) === 0 ? (0).toFixed(d) : s).replace('-', '−');
}
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Text made safe to put inside HTML. Use it on anything a visitor typed before it goes into a story, a table or a label. */
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Seeded random numbers (mulberry32). r() is uniform in [0,1). */
export function rng(seed = 1) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (a, b) => a + (b - a) * r();
  r.int = n => Math.floor(r() * n);
  r.normal = (mu = 0, sd = 1) => { let u = 0; while (u === 0) u = r(); return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  r.pick = arr => arr[r.int(arr.length)];
  r.shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = r.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return r;
}

/* ---------- datasets: points {x, y, label} that sit inside about [-4, 4] ---------- */
export const data = {
  blobs(r, { centers = [[-2, -1.4], [2, -1], [0, 2.1]], n = 30, spread = 0.65 } = {}) {
    const out = [];
    centers.forEach((c, k) => { for (let i = 0; i < n; i++) out.push({ x: r.normal(c[0], spread), y: r.normal(c[1], spread), label: k }); });
    return out;
  },
  moons(r, { n = 80, noise = 0.18 } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const top = i % 2 === 0, t = Math.PI * r();
      const x = top ? Math.cos(t) : 1 - Math.cos(t), y = top ? Math.sin(t) : 0.5 - Math.sin(t);
      out.push({ x: (x - 0.5) * 2.4 + r.normal(0, noise), y: (y - 0.25) * 2.4 + r.normal(0, noise), label: top ? 0 : 1 });
    }
    return out;
  },
  circles(r, { n = 80, noise = 0.15, inner = 1, outer = 2.7 } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const k = i % 2, rad = (k ? outer : inner) + r.normal(0, noise), t = 2 * Math.PI * r();
      out.push({ x: rad * Math.cos(t), y: rad * Math.sin(t), label: k });
    }
    return out;
  },
  xor(r, { n = 80, noise = 0.45 } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const sx = r() < 0.5 ? -1 : 1, sy = r() < 0.5 ? -1 : 1;
      out.push({ x: sx * 1.7 + r.normal(0, noise), y: sy * 1.7 + r.normal(0, noise), label: sx * sy > 0 ? 0 : 1 });
    }
    return out;
  },
  spiral(r, { n = 100, turns = 1.4, noise = 0.1 } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const k = i % 2, t = (Math.floor(i / 2) / (n / 2)) * turns * 2 * Math.PI, rad = 0.35 + t / (turns * 2 * Math.PI) * 3;
      out.push({ x: rad * Math.cos(t + k * Math.PI) + r.normal(0, noise), y: rad * Math.sin(t + k * Math.PI) + r.normal(0, noise), label: k });
    }
    return out;
  },
  /** Two classes a straight line can (almost) split. */
  split(r, { n = 60, gap = 1.3, spread = 0.8 } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) { const k = i % 2, s = k ? 1 : -1; out.push({ x: r.normal(s * gap, spread), y: r.normal(s * gap * 0.6, spread), label: k }); }
    return out;
  },
  /** Regression: y = slope * x + intercept + noise. Points {x, y}. */
  line(r, { n = 24, slope = 0.8, intercept = 0.5, noise = 0.6, x = [-3.5, 3.5] } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) { const xi = r.range(x[0], x[1]); out.push({ x: xi, y: slope * xi + intercept + r.normal(0, noise) }); }
    return out;
  },
  /** Regression on a curve: y = f(x) + noise. */
  curve(r, f, { n = 40, noise = 0.25, x = [-3.5, 3.5] } = {}) {
    const out = [];
    for (let i = 0; i < n; i++) { const xi = r.range(x[0], x[1]); out.push({ x: xi, y: f(xi) + r.normal(0, noise) }); }
    return out;
  },
};

/* ---------- drawing helpers ---------- */
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'down', 'cross', 'circle'];
function marker(g, shape, x, y, r) {
  g.beginPath();
  switch (shape) {
    case 'square': g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8); break;
    case 'triangle': g.moveTo(x, y - r * 1.15); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); g.closePath(); break;
    case 'down': g.moveTo(x, y + r * 1.15); g.lineTo(x + r, y - r * 0.8); g.lineTo(x - r, y - r * 0.8); g.closePath(); break;
    case 'diamond': g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.05, y); g.lineTo(x, y + r * 1.2); g.lineTo(x - r * 1.05, y); g.closePath(); break;
    case 'plus': { const w = r * 0.38; g.rect(x - w, y - r * 1.1, w * 2, r * 2.2); g.rect(x - r * 1.1, y - w, r * 2.2, w * 2); break; }
    case 'cross': { const w = r * 0.42, l = r * 1.1; g.moveTo(x - l, y - l + w); g.lineTo(x - l + w, y - l); g.lineTo(x, y - w); g.lineTo(x + l - w, y - l); g.lineTo(x + l, y - l + w); g.lineTo(x + w, y); g.lineTo(x + l, y + l - w); g.lineTo(x + l - w, y + l); g.lineTo(x, y + w); g.lineTo(x - l + w, y + l); g.lineTo(x - l, y + l - w); g.lineTo(x - w, y); g.closePath(); break; }
    default: g.arc(x, y, r, 0, Math.PI * 2);
  }
}
/** Round tick positions covering [lo, hi], about `want` of them. */
export function ticks(lo, hi, want = 6) {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / want, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  const step = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12));
  return out;
}
const tickText = v => (Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3)) ? v.toExponential(0) : String(+v.toPrecision(6));

function fitCanvas(host, canvas) {
  const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const $ = x => (typeof x === 'string' ? document.querySelector(x) : x);

/* ---------- Plot ---------- */
/** A canvas in world coordinates.
    new Plot(host, { x: [-4, 4], y: [-4, 4], equal: true, xLabel, yLabel, axes, grid, title, draw(p) { ... } })
    `host` is an element with a CSS height (class "lab-plot"); the plot creates its own canvas inside it.
    Everything is drawn in `draw(p)`, with the p.* methods below, all in world coordinates. Call p.request() to redraw. */
export class Plot {
  constructor(host, opts = {}) {
    this.host = $(host);
    this.o = Object.assign({ x: [-4, 4], y: [-4, 4], equal: false, axes: true, yTicks: true, grid: true, xLabel: '', yLabel: '', title: '', pad: null, avoid: false, draw: null }, opts);
    this.canvas = el('canvas');
    this.host.appendChild(this.canvas);
    if (this.o.title) this.host.appendChild(el('div', 'lab-plot-title', this.o.title));
    this._tip = el('div', 'lab-tip'); this._tip.hidden = true; this.host.appendChild(this._tip);
    this._on = { click: [], move: [], leave: [] };
    this._drags = [];
    this._raf = 0;
    this.view = { x: this.o.x.slice(), y: this.o.y.slice() };
    new ResizeObserver(() => this.draw()).observe(this.host);
    theme.onChange(() => this.draw());
    this._bind();
    this.draw();
  }
  /** Change the visible range. */
  setView({ x, y }) { if (x) this.o.x = x.slice(); if (y) this.o.y = y.slice(); this.request(); }
  /** Redraw on the next frame (cheap to call many times). */
  request() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); }); }

  _layout() {
    const { g, w, h } = fitCanvas(this.host, this.canvas);
    this.g = g; this.w = w; this.h = h;
    const ax = this.o.axes;
    const pad = this.o.pad || (ax ? [this.o.title ? 28 : 14, 16, this.o.xLabel ? 44 : 30, this.o.yLabel ? 58 : 44] : [0, 0, 0, 0]);
    let L = pad[3], T = pad[0], W = Math.max(10, w - pad[1] - pad[3]), H = Math.max(10, h - pad[0] - pad[2]);
    let [x0, x1] = this.o.x, [y0, y1] = this.o.y;
    if (this.o.equal) {
      // one unit of x is as long on screen as one unit of y: widen whichever range is too short
      const s = Math.min(W / (x1 - x0), H / (y1 - y0));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      x0 = cx - W / s / 2; x1 = cx + W / s / 2; y0 = cy - H / s / 2; y1 = cy + H / s / 2;
    }
    this.view = { x: [x0, x1], y: [y0, y1] };
    this.rect = { L, T, W, H };
    this.sx = W / (x1 - x0); this.sy = H / (y1 - y0);
  }
  /** World to pixels. */
  px(x, y) { const r = this.rect, v = this.view; return [r.L + (x - v.x[0]) * this.sx, r.T + r.H - (y - v.y[0]) * this.sy]; }
  /** Pixels to world. */
  world(px, py) { const r = this.rect, v = this.view; return { x: v.x[0] + (px - r.L) / this.sx, y: v.y[0] + (r.T + r.H - py) / this.sy }; }

  draw() {
    if (!this.host.isConnected) return;
    this._layout();
    const { g, w, h, rect: r, view: v } = this;
    this._boxes = [];
    g.clearRect(0, 0, w, h);
    g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
    const xt = ticks(v.x[0], v.x[1], Math.max(3, Math.round(r.W / 90))), yt = ticks(v.y[0], v.y[1], Math.max(3, Math.round(r.H / 60)));
    if (this.o.grid) {
      g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.beginPath();
      for (const t of xt) { const X = Math.round(this.px(t, 0)[0]) + 0.5; g.moveTo(X, r.T); g.lineTo(X, r.T + r.H); }
      for (const t of yt) { const Y = Math.round(this.px(0, t)[1]) + 0.5; g.moveTo(r.L, Y); g.lineTo(r.L + r.W, Y); }
      g.stroke();
    }
    g.save(); g.beginPath(); g.rect(r.L, r.T, r.W, r.H); g.clip();
    if (this.o.draw) this.o.draw(this);
    g.restore();
    if (this.o.axes) {
      g.fillStyle = theme.c('--plot-axis'); g.font = '500 11px ' + theme.c('--font-mono'); g.textBaseline = 'top'; g.textAlign = 'center';
      for (const t of xt) g.fillText(tickText(t), this.px(t, 0)[0], r.T + r.H + 6);
      g.textAlign = 'right'; g.textBaseline = 'middle';
      if (this.o.yTicks) for (const t of yt) g.fillText(tickText(t), r.L - 7, this.px(0, t)[1]);
      g.fillStyle = theme.c('--ink-muted'); g.font = '600 12px ' + theme.c('--font-sans');
      if (this.o.xLabel) { g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText(this.o.xLabel, r.L + r.W / 2, h - 5); }
      if (this.o.yLabel) { g.save(); g.translate(13, r.T + r.H / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.o.yLabel, 0, 0); g.restore(); }
      g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1; g.strokeRect(r.L + 0.5, r.T + 0.5, r.W - 1, r.H - 1);
    }
  }

  /* ----- marks (world coordinates) ----- */
  _stroke(o) { const g = this.g; g.strokeStyle = o.color || theme.c('--ink'); g.lineWidth = o.width || 2; g.setLineDash(o.dash || []); g.globalAlpha = o.alpha ?? 1; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
  line(x1, y1, x2, y2, o = {}) { const g = this.g, a = this.px(x1, y1), b = this.px(x2, y2); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); this._stroke(o); }
  /** The infinite line a*x + b*y + c = 0, drawn across the whole view. */
  abc(a, b, c, o = {}) {
    const v = this.view;
    if (Math.abs(b) > Math.abs(a)) this.line(v.x[0], -(a * v.x[0] + c) / b, v.x[1], -(a * v.x[1] + c) / b, o);
    else if (Math.abs(a) > 1e-12) this.line(-(b * v.y[0] + c) / a, v.y[0], -(b * v.y[1] + c) / a, v.y[1], o);
  }
  /** A polyline through [{x, y}] or [[x, y]]. o.fill fills the shape. */
  path(pts, o = {}) {
    if (!pts.length) return;
    const g = this.g; g.beginPath();
    pts.forEach((p, i) => { const q = Array.isArray(p) ? this.px(p[0], p[1]) : this.px(p.x, p.y); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); });
    if (o.close) g.closePath();
    if (o.fill) { g.fillStyle = o.fill; g.fill(); }
    if (o.color !== null) this._stroke(o);
  }
  /** The curve y = f(x) across the view. */
  fn(f, o = {}) {
    const g = this.g, v = this.view, n = o.samples || Math.max(60, Math.round(this.rect.W / 2));
    g.beginPath(); let pen = false;
    for (let i = 0; i <= n; i++) {
      const x = v.x[0] + (v.x[1] - v.x[0]) * i / n, y = f(x);
      if (!Number.isFinite(y)) { pen = false; continue; }
      const q = this.px(x, clamp(y, v.y[0] - 1e3 * (v.y[1] - v.y[0]), v.y[1] + 1e3 * (v.y[1] - v.y[0])));
      pen ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); pen = true;
    }
    this._stroke(o);
  }
  /** One marker. o: color, r (px), shape, ring (false to drop the outline), fill (false = hollow), alpha. */
  dot(x, y, o = {}) {
    const g = this.g, q = this.px(x, y), r = o.r ?? 5, color = o.color || theme.series(0);
    g.globalAlpha = o.alpha ?? 1;
    marker(g, o.shape || 'circle', q[0], q[1], r);
    if (o.fill === false) { g.lineWidth = o.width || 2; g.strokeStyle = color; g.stroke(); }
    else { g.fillStyle = color; g.fill(); if (o.ring !== false) { g.lineWidth = 1.5; g.strokeStyle = o.ringColor || theme.c('--plot-ring'); g.stroke(); } }
    g.globalAlpha = 1;
  }
  /** Many markers: each point's `label` picks its colour and its shape, so classes never rely on colour alone.
      o.color / o.shape / o.r / o.alpha / o.fill may be values or functions of (point, index). */
  dots(pts, o = {}) {
    const get = (k, p, i, dflt) => (typeof o[k] === 'function' ? o[k](p, i) : (o[k] ?? dflt));
    pts.forEach((p, i) => {
      const k = p.label ?? 0;
      this.dot(p.x, p.y, { color: get('color', p, i, k < 0 ? theme.c('--ink-faint') : theme.series(k)), shape: get('shape', p, i, k < 0 ? 'cross' : SHAPES[k % SHAPES.length]), r: get('r', p, i, 5), alpha: get('alpha', p, i, 1), fill: get('fill', p, i, true), ring: o.ring, ringColor: o.ringColor });
    });
  }
  /** A circle with a radius in world units (needs equal: true to be round). */
  circle(x, y, rad, o = {}) {
    const g = this.g, q = this.px(x, y);
    g.beginPath(); g.ellipse(q[0], q[1], Math.abs(rad * this.sx), Math.abs(rad * this.sy), 0, 0, Math.PI * 2);
    if (o.fill) { g.fillStyle = o.fill; g.fill(); }
    if (o.color !== null) this._stroke(o);
  }
  rect2(x1, y1, x2, y2, o = {}) {
    const g = this.g, a = this.px(x1, y1), b = this.px(x2, y2);
    const X = Math.min(a[0], b[0]), Y = Math.min(a[1], b[1]), W = Math.abs(b[0] - a[0]), H = Math.abs(b[1] - a[1]);
    if (o.fill) { g.fillStyle = o.fill; g.fillRect(X, Y, W, H); }
    if (o.color) { g.beginPath(); g.rect(X, Y, W, H); this._stroke(o); }
  }
  arrow(x1, y1, x2, y2, o = {}) {
    const g = this.g, a = this.px(x1, y1), b = this.px(x2, y2), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), s = o.head || 9;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) return;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); this._stroke(o);
    g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0] - s * Math.cos(ang - 0.4), b[1] - s * Math.sin(ang - 0.4)); g.lineTo(b[0] - s * Math.cos(ang + 0.4), b[1] - s * Math.sin(ang + 0.4)); g.closePath();
    g.fillStyle = o.color || theme.c('--ink'); g.globalAlpha = o.alpha ?? 1; g.fill(); g.globalAlpha = 1;
  }
  /** Text at a world point. o: color, size, align, baseline, dx, dy (px), bg (true puts a ground-coloured plate behind it), weight, mono,
      avoid (true: step aside from the labels drawn before it and stay inside the frame; new Plot(host, { avoid: true }) turns it on for every label with bg). */
  text(x, y, str, o = {}) {
    const g = this.g, q = this.px(x, y); let X = q[0] + (o.dx || 0), Y = q[1] + (o.dy || 0);
    g.font = `${o.weight || 600} ${o.size || 12}px ${theme.c(o.mono ? '--font-mono' : '--font-sans')}`;
    g.textAlign = o.align || 'left'; g.textBaseline = o.baseline || 'middle';
    if (o.avoid ?? (this.o.avoid && o.bg)) [X, Y] = this._aside(q, str, o);
    if (o.bg) {
      const m = g.measureText(str), wd = m.width + 8, hh = (o.size || 12) + 6;
      const bx = g.textAlign === 'center' ? X - wd / 2 : g.textAlign === 'right' ? X - wd + 4 : X - 4;
      const by = g.textBaseline === 'top' ? Y - 3 : g.textBaseline === 'bottom' ? Y - hh + 3 : Y - hh / 2;
      g.fillStyle = alpha(theme.c('--plot-ground'), 0.86); g.fillRect(bx, by, wd, hh);
    }
    g.fillStyle = o.color || theme.c('--ink'); g.fillText(str, X, Y);
  }
  /** Where a label can go without covering an earlier one: its own place, else mirrored about its point, else a line or two up or down. */
  _aside(q, str, o) {
    const g = this.g, r = this.rect, size = o.size || 12, wd = g.measureText(str).width + 8, hh = size + 6, dx = o.dx || 0, dy = o.dy || 0, al = g.textAlign, mid = g.textBaseline === 'top' ? hh / 2 - 3 : g.textBaseline === 'bottom' ? 3 - hh / 2 : 0;
    const left = (X, a) => (a === 'center' ? X - wd / 2 : a === 'right' ? X - wd + 4 : X - 4), flip = al === 'left' ? 'right' : al === 'right' ? 'left' : 'center';
    // a label whose point is outside the frame is left alone: moving it in would name an empty place
    if (q[0] < r.L - 2 || q[0] > r.L + r.W + 2 || q[1] < r.T - 2 || q[1] > r.T + r.H + 2) return [q[0] + dx, q[1] + dy];
    let best = null;
    const side = dy < 0 ? -1 : 1, up = hh + 1, tries = [[dx, dy, al], [dx, -dy, al], [-dx, dy, flip], [-dx, -dy, flip], ...[1, -1, 2, -2, 3, -3].flatMap(k => [[dx, dy + k * side * up, al], [-dx, dy + k * side * up, flip]])];
    for (let i = 0; i < tries.length && (!best || best.hit > 0); i++) {
      const [tx, ty, a] = tries[i], bx = clamp(left(q[0] + tx, a), r.L + 2, Math.max(r.L + 2, r.L + r.W - wd - 2)), by = clamp(q[1] + ty + mid - hh / 2, r.T + 2, Math.max(r.T + 2, r.T + r.H - hh - 2));
      let hit = 0; for (const b of this._boxes) hit += Math.max(0, Math.min(bx + wd, b[0] + b[2]) - Math.max(bx, b[0])) * Math.max(0, Math.min(by + hh, b[1] + b[3]) - Math.max(by, b[1]));
      if (!best || hit < best.hit) best = { hit, bx, by };
    }
    this._boxes.push([best.bx, best.by, wd, hh]);
    return [best.bx + (al === 'center' ? wd / 2 : al === 'right' ? wd - 4 : 4), best.by + hh / 2 - mid];
  }
  /** Colour every cell of the view by f(x, y) → CSS colour (or null to skip). `res` is the cell size in px. */
  heat(f, { res = 6 } = {}) {
    const g = this.g, r = this.rect;
    for (let py = r.T; py < r.T + r.H; py += res) for (let pxl = r.L; pxl < r.L + r.W; pxl += res) {
      const p = this.world(pxl + res / 2, py + res / 2), c = f(p.x, p.y);
      if (c) { g.fillStyle = c; g.fillRect(pxl, py, res + 0.5, res + 0.5); }
    }
  }
  /** Shade the view by predicted class: classOf(x, y) → class index (or -1 for none). The classic decision-region picture. */
  regions(classOf, { res = 6, opacity = 0.22 } = {}) {
    const cols = [];
    this.heat((x, y) => { const k = classOf(x, y); if (k < 0 || k === undefined || k === null) return null; return cols[k] || (cols[k] = alpha(theme.series(k), opacity)); }, { res });
  }
  /** The curve where f(x, y) = level (marching squares): decision boundaries, margins, level sets. */
  contour(f, level = 0, o = {}) {
    const g = this.g, r = this.rect, res = o.res || 8;
    const nx = Math.ceil(r.W / res), ny = Math.ceil(r.H / res), vals = new Float64Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const p = this.world(r.L + i * res, r.T + j * res); vals[j * (nx + 1) + i] = f(p.x, p.y) - level; }
    const cut = (a, b) => a / (a - b);
    g.beginPath();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = vals[j * (nx + 1) + i], b = vals[j * (nx + 1) + i + 1], c = vals[(j + 1) * (nx + 1) + i + 1], d = vals[(j + 1) * (nx + 1) + i];
      const X = r.L + i * res, Y = r.T + j * res, pts = [];
      if ((a > 0) !== (b > 0)) pts.push([X + cut(a, b) * res, Y]);
      if ((b > 0) !== (c > 0)) pts.push([X + res, Y + cut(b, c) * res]);
      if ((d > 0) !== (c > 0)) pts.push([X + cut(d, c) * res, Y + res]);
      if ((a > 0) !== (d > 0)) pts.push([X, Y + cut(a, d) * res]);
      for (let k = 0; k + 1 < pts.length; k += 2) { g.moveTo(pts[k][0], pts[k][1]); g.lineTo(pts[k + 1][0], pts[k + 1][1]); }
    }
    this._stroke(o);
  }

  /* ----- interaction ----- */
  /** plot.on('click', ({x, y}, event) => …), plot.on('move', (point, event) => …), plot.on('leave', () => …). */
  on(type, fn) { this._on[type].push(fn); if (type === 'click') this.host.classList.add('is-pointer'); return this; }
  /** Make points draggable. getPoints() returns the live array of {x, y}; onDrag(point, index, {x, y}) runs while dragging,
      onEnd(point, index) when it is dropped, onTap(point, index, event) when it is pressed without being moved. */
  draggable(getPoints, { onDrag, onEnd, onTap, radius = 14, can = null } = {}) { this._drags.push({ getPoints, onDrag, onEnd, onTap, radius, can }); return this; }
  /** A small read-out at a world point. tip(null) hides it. */
  tip(text, x, y) {
    if (text === null || text === undefined) { this._tip.hidden = true; return; }
    const q = this.px(x, y); this._tip.textContent = text; this._tip.hidden = false;
    const flip = q[0] > this.w * 0.62;
    this._tip.style.left = q[0] + 'px'; this._tip.style.top = clamp(q[1], 18, this.h - 18) + 'px';
    this._tip.style.transform = flip ? 'translate(calc(-100% - 12px), -50%)' : 'translate(12px, -50%)';
  }
  _bind() {
    const c = this.canvas; let down = null, drag = null;
    const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const inside = (X, Y) => X >= this.rect.L && X <= this.rect.L + this.rect.W && Y >= this.rect.T && Y <= this.rect.T + this.rect.H;
    const hit = (X, Y) => {
      let best = null;
      for (const d of this._drags) d.getPoints().forEach((p, i) => {
        if (d.can && !d.can(p, i)) return;
        const q = this.px(p.x, p.y), dist = Math.hypot(q[0] - X, q[1] - Y);
        if (dist <= d.radius && (!best || dist < best.dist)) best = { d, p, i, dist };
      });
      return best;
    };
    c.addEventListener('pointerdown', e => {
      const [X, Y] = at(e); if (!inside(X, Y)) return;
      down = { X, Y, moved: false }; drag = hit(X, Y);
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      const [X, Y] = at(e), w = this.world(X, Y);
      if (down && Math.hypot(X - down.X, Y - down.Y) > 4) down.moved = true;
      if (drag) { const v = this.view; w.x = clamp(w.x, v.x[0], v.x[1]); w.y = clamp(w.y, v.y[0], v.y[1]); drag.d.onDrag && drag.d.onDrag(drag.p, drag.i, w); this.request(); return; }
      c.style.cursor = this._drags.length && hit(X, Y) ? 'grab' : '';
      if (inside(X, Y)) this._on.move.forEach(f => f(w, e)); else this._on.leave.forEach(f => f());
    });
    const up = e => {
      if (!down) return;
      const [X, Y] = at(e);
      if (drag) { if (!down.moved && drag.d.onTap) drag.d.onTap(drag.p, drag.i, e); else drag.d.onEnd && drag.d.onEnd(drag.p, drag.i); }
      else if (!down.moved && inside(X, Y)) this._on.click.forEach(f => f(this.world(X, Y), e));
      down = null; drag = null; this.request();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', () => { down = null; drag = null; });
    c.addEventListener('pointerleave', () => { if (!down) { this._on.leave.forEach(f => f()); this.tip(null); } });
  }
}

/* ---------- Chart: values over steps ---------- */
/** new Chart(host, { series: [{ name: 'train loss' }, { name: 'test loss' }], log: false, yMin, yMax, xLabel: 'epoch', yLabel })
    chart.push(v0, v1, …) adds one step; chart.set(i, array) replaces a series; chart.clear().
    `host` needs a CSS height (class "lab-chart"). Hovering shows the values at that step. */
export class Chart {
  constructor(host, opts = {}) {
    this.host = $(host);
    this.o = Object.assign({ series: [{ name: 'value' }], log: false, yMin: null, yMax: null, xLabel: '', yLabel: '', mark: null }, opts);
    this.d = this.o.series.map(() => []);
    this.canvas = el('canvas'); this.host.appendChild(this.canvas);
    this._tip = el('div', 'lab-tip'); this._tip.hidden = true; this.host.appendChild(this._tip);
    this.hover = null; this._raf = 0;
    new ResizeObserver(() => this.draw()).observe(this.host);
    theme.onChange(() => this.draw());
    this.canvas.addEventListener('pointermove', e => { const b = this.canvas.getBoundingClientRect(); this.hover = e.clientX - b.left; this.draw(); });
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; this._tip.hidden = true; this.draw(); });
    this.draw();
  }
  push(...vals) { vals.forEach((v, i) => this.d[i] && this.d[i].push(v)); this.request(); }
  set(i, arr) { this.d[i] = arr.slice(); this.request(); }
  clear() { this.d = this.o.series.map(() => []); this.request(); }
  /** Put a marker on step k (for example, "you are here"). null removes it. */
  mark(k) { this.o.mark = k; this.request(); }
  request() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); }); }
  draw() {
    if (!this.host.isConnected) return;
    const { g, w, h } = fitCanvas(this.host, this.canvas);
    g.clearRect(0, 0, w, h); g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
    const L = 46, R = 12, T = this.o.series.length > 1 ? 24 : 12, B = this.o.xLabel ? 34 : 22, W = w - L - R, H = h - T - B;
    const n = Math.max(1, ...this.d.map(a => a.length));
    const tr = v => (this.o.log ? Math.log10(Math.max(v, 1e-12)) : v);
    let lo = Infinity, hi = -Infinity;
    for (const a of this.d) for (const v of a) if (Number.isFinite(v)) { const t = tr(v); if (t < lo) lo = t; if (t > hi) hi = t; }
    if (!(lo < Infinity)) { lo = 0; hi = 1; }
    if (this.o.yMin !== null) lo = tr(this.o.yMin); if (this.o.yMax !== null) hi = tr(this.o.yMax);
    if (hi - lo < 1e-9) { hi += 0.5; lo -= 0.5; } else if (this.o.yMin === null && !this.o.log) { const m = (hi - lo) * 0.08; hi += m; lo = Math.min(lo, Math.max(lo - m, lo >= 0 ? 0 : -Infinity)); }
    const X = i => L + (n <= 1 ? W / 2 : W * i / (n - 1)), Y = v => T + H - (tr(v) - lo) / (hi - lo) * H;
    g.font = '500 11px ' + theme.c('--font-mono'); g.textAlign = 'right'; g.textBaseline = 'middle';
    // on a log axis the ticks sit on whole powers of ten, written as plain numbers
    let yt = ticks(lo, hi, Math.max(2, Math.round(H / 34)));
    if (this.o.log) { const whole = []; for (let e = Math.ceil(lo - 1e-9); e <= hi + 1e-9; e++) whole.push(e); if (whole.length >= 2) yt = whole; else yt = ticks(lo, hi, 3); }
    const yText = t => { if (!this.o.log) return tickText(t); const v = Math.pow(10, t); return Number.isInteger(t) ? (t >= -3 && t <= 4 ? String(+v.toPrecision(1)) : '1e' + t) : String(+v.toPrecision(2)); };
    for (const t of yt) {
      const y = T + H - (t - lo) / (hi - lo) * H;
      g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(L, Math.round(y) + 0.5); g.lineTo(L + W, Math.round(y) + 0.5); g.stroke();
      g.fillStyle = theme.c('--plot-axis'); g.fillText(yText(t), L - 6, y);
    }
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = theme.c('--plot-axis');
    for (const t of ticks(0, n - 1, Math.max(2, Math.round(W / 80)))) if (Number.isInteger(t)) g.fillText(String(t), X(t), T + H + 5);
    if (this.o.xLabel) { g.fillStyle = theme.c('--ink-muted'); g.font = '600 11px ' + theme.c('--font-sans'); g.fillText(this.o.xLabel, L + W / 2, h - 14); }
    this.d.forEach((a, s) => {
      if (!a.length) return;
      const color = this.o.series[s].color || theme.series(s);
      g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = 'round'; g.setLineDash(this.o.series[s].dash || []); g.beginPath();
      let pen = false; a.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } const y = clamp(Y(v), T - 2, T + H + 2); pen ? g.lineTo(X(i), y) : g.moveTo(X(i), y); pen = true; });
      g.stroke(); g.setLineDash([]);
      const last = a.length - 1; if (Number.isFinite(a[last])) { g.fillStyle = color; g.beginPath(); g.arc(X(last), clamp(Y(a[last]), T, T + H), 3.5, 0, 7); g.fill(); }
    });
    if (this.o.series.length > 1) {   // legend: a swatch and the name, text in ink
      let lx = L; g.font = '600 11px ' + theme.c('--font-sans'); g.textAlign = 'left'; g.textBaseline = 'middle';
      this.o.series.forEach((s, i) => { g.fillStyle = s.color || theme.series(i); g.fillRect(lx, 9, 12, 3); g.fillStyle = theme.c('--ink-muted'); g.fillText(s.name, lx + 17, 11); lx += 17 + g.measureText(s.name).width + 16; });
    }
    if (this.o.mark !== null && this.o.mark < n) { g.strokeStyle = theme.c('--gilt-ink'); g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(this.o.mark), T); g.lineTo(X(this.o.mark), T + H); g.stroke(); g.setLineDash([]); }
    if (this.hover !== null && n > 0 && this.d.some(a => a.length)) {
      const i = clamp(Math.round((this.hover - L) / (W || 1) * (n - 1)), 0, n - 1);
      g.strokeStyle = theme.c('--ink-faint'); g.lineWidth = 1; g.beginPath(); g.moveTo(X(i) + 0.5, T); g.lineTo(X(i) + 0.5, T + H); g.stroke();
      const lines = [(this.o.xLabel || 'step') + ' ' + i];
      this.d.forEach((a, s) => { if (i < a.length) lines.push(this.o.series[s].name + '  ' + fmt(a[i], 4)); });
      this._tip.textContent = lines.join('\n'); this._tip.hidden = false;
      this._tip.style.left = X(i) + 'px'; this._tip.style.top = (T + H / 2) + 'px';
      this._tip.style.transform = X(i) > w * 0.6 ? 'translate(calc(-100% - 10px), -50%)' : 'translate(10px, -50%)';
    }
  }
}

/* ---------- controls ---------- */
// Read-out labels are set in capitals, which would turn a symbol into another one (πr² into ΠR², k into K). Labels with symbols keep their case.
const exact = text => /[\u0370-\u03ff²³₀-₉|=÷√∂′½]/.test(text) || /(^|[\s(])[b-zB-Z](?=$|[\s),-])/.test(text);
export const ui = {
  /** A titled card inside `parent`; returns the element to put things in. */
  card(parent, title) {
    const c = el('div', 'lab-card');
    if (title) c.appendChild(el('div', 'lab-label', `<span>${title}</span>`));
    const body = el('div', 'lab-stack'); c.appendChild(body); $(parent).appendChild(c);
    return body;
  },
  /** A slider. format(v) is what is shown beside the label. Returns { value, set(v), input, el }. */
  slider(parent, { label, min = 0, max = 1, step = 0.01, value = 0.5, format = v => fmt(v, 2), onInput, hint = '', log = false }) {
    // log: the slider moves in log10 space, so 0.001 and 0.1 are as easy to reach as each other
    const to = v => (log ? Math.log10(v) : v), from = v => (log ? Math.pow(10, v) : v);
    const f = el('div', 'lab-field'), head = el('div', 'lab-field-head'), lab = el('label'), val = el('span', 'lab-field-val');
    const input = el('input', 'lab-range'); input.type = 'range';
    input.min = to(min); input.max = to(max); input.step = log ? 'any' : step; input.value = to(value);
    const id = 'f' + Math.random().toString(36).slice(2, 8); input.id = id; lab.htmlFor = id; lab.textContent = label;
    head.append(lab, val); f.append(head, input);
    if (hint) f.appendChild(el('div', 'lab-field-hint', hint));
    $(parent).appendChild(f);
    const api = { el: f, input, get value() { return from(parseFloat(input.value)); }, set(v, silent) { input.value = to(v); val.textContent = format(api.value); if (!silent && onInput) onInput(api.value); } };
    val.textContent = format(api.value);
    input.addEventListener('input', () => { val.textContent = format(api.value); onInput && onInput(api.value); });
    return api;
  },
  /** A small set of choices shown as buttons. options: [[value, label], …]. Returns { value, set(v) }. */
  seg(parent, { label = '', options, value, onChange, exact = false }) {
    const f = el('div', 'lab-field');
    if (label) f.appendChild(el('div', 'lab-field-head', `<span>${label}</span>`));
    const row = el('div', 'lab-seg' + (exact ? ' is-exact' : '')); row.setAttribute('role', 'group'); if (label) row.setAttribute('aria-label', label);
    let cur = value;
    const btns = options.map(([v, text]) => { const b = el('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-pressed', String(v === cur)); b.addEventListener('click', () => api.set(v)); row.appendChild(b); return [v, b]; });
    f.appendChild(row); $(parent).appendChild(f);
    const api = { el: f, get value() { return cur; }, set(v, silent) { cur = v; btns.forEach(([bv, b]) => b.setAttribute('aria-pressed', String(bv === v))); if (!silent && onChange) onChange(v); } };
    return api;
  },
  /** A dropdown, for longer lists. options: [[value, label], …]. */
  select(parent, { label = '', options, value, onChange }) {
    const f = el('div', 'lab-field'), s = el('select', 'lab-select');
    if (label) { const id = 'f' + Math.random().toString(36).slice(2, 8); s.id = id; f.appendChild(el('div', 'lab-field-head', `<label for="${id}">${label}</label>`)); }
    options.forEach(([v, text]) => { const o = el('option'); o.value = v; o.textContent = text; s.appendChild(o); });
    s.value = value; f.appendChild(s); $(parent).appendChild(f);
    s.addEventListener('change', () => onChange && onChange(s.value));
    return { el: f, input: s, get value() { return s.value; }, set(v, silent) { s.value = v; if (!silent && onChange) onChange(v); } };
  },
  /** A checkbox. */
  check(parent, { label, value = false, onChange }) {
    const l = el('label', 'lab-check'), i = el('input'); i.type = 'checkbox'; i.checked = value; l.append(i, document.createTextNode(label)); $(parent).appendChild(l);
    i.addEventListener('change', () => onChange && onChange(i.checked));
    return { el: l, input: i, get value() { return i.checked; }, set(v, silent) { i.checked = v; if (!silent && onChange) onChange(v); } };
  },
  /** A button. kind: 'act' (gold, the main verb), 'plain', 'ghost'. */
  button(parent, { label, kind = 'plain', onClick, title = '' }) {
    const b = el('button', 'q-btn q-btn-' + kind); b.type = 'button'; b.textContent = label; if (title) b.title = title;
    b.addEventListener('click', e => onClick && onClick(e)); $(parent).appendChild(b);
    return b;
  },
  /** A row to hold buttons. */
  row(parent) { const r = el('div', 'lab-btns'); $(parent).appendChild(r); return r; },
  /** Named numbers. items: [[key, label], …]. Returns { set(key, text, gilt?) }. */
  readout(parent, items) {
    const dl = el('dl', 'lab-read'), cells = {};
    items.forEach(([k, text]) => { const d = el('div'), dd = el('dd'); d.append(el('dt', exact(text) ? 'is-exact' : '', text), dd); dd.textContent = '—'; cells[k] = dd; dl.appendChild(d); });
    $(parent).appendChild(dl);
    return { el: dl, set(k, text, gilt) { if (cells[k]) { cells[k].textContent = text; cells[k].classList.toggle('is-gilt', !!gilt); } } };
  },
  /** The story panel: what just happened, in words, with the real numbers.
      story.set({ step: 'step 3 of 12', title: 'Move each centroid', body: 'html…', math: 'plain text lines' }) */
  story(parent) {
    const s = $(parent); s.classList.add('lab-story'); s.setAttribute('aria-live', 'polite');
    return { el: s, set({ step = '', title = '', body = '', math = '' }) {
      s.innerHTML = (step ? `<div class="lab-story-step">${step}</div>` : '') + (title ? `<h2 class="lab-story-title">${title}</h2>` : '') + (body ? `<div class="lab-story-body">${body}</div>` : '') + (math ? `<pre class="lab-math">${math}</pre>` : '');
    } };
  },
  /** A legend. items: [[label, colour, 'dot' | 'line' | 'square'], …]. */
  legend(parent, items) {
    const l = el('div', 'lab-legend');
    const fill = () => { l.innerHTML = items.map(([text, color, kind]) => `<span><i class="${kind === 'line' ? 'is-line' : kind === 'square' ? 'is-square' : ''}" style="color:${typeof color === 'function' ? color() : color}"></i>${text}</span>`).join(''); };
    fill(); theme.onChange(fill); $(parent).appendChild(l);
    return l;
  },
  /** Experiments worth running, each with a button that sets it up. items: [{ title, text, run() }]. */
  tries(parent, items, buttonLabel = 'show me') {
    const box = el('div', 'lab-try');
    items.forEach(it => { const d = el('div', 'lab-try-item'); d.append(el('h3', '', it.title), el('p', '', it.text)); const b = el('button', 'q-btn q-btn-plain'); b.type = 'button'; b.textContent = buttonLabel; b.addEventListener('click', () => it.run()); d.appendChild(b); box.appendChild(d); });
    $(parent).appendChild(box);
    return box;
  },
  /** A table of real values. columns: [{ key, label, text?: true, format? }], rows: array of objects. opts.hl(row, i) highlights. */
  table(parent, columns, rows = [], opts = {}) {
    const wrap = el('div', 'lab-table-wrap'), t = el('table', 'lab-table'); wrap.appendChild(t); $(parent).appendChild(wrap);
    const api = { el: wrap, set(rs, o = opts) {
      t.innerHTML = '<thead><tr>' + columns.map(c => `<th class="${c.text ? 'is-text' : ''}">${c.label}</th>`).join('') + '</tr></thead><tbody>' +
        rs.map((r, i) => `<tr class="${o.hl && o.hl(r, i) ? 'is-hl' : ''}${o.dim && o.dim(r, i) ? ' is-dim' : ''}">` + columns.map(c => { const v = r[c.key]; return `<td class="${c.text ? 'is-text' : ''}">${c.format ? c.format(v, r, i) : (typeof v === 'number' ? fmt(v, 3) : esc(v ?? ''))}</td>`; }).join('') + '</tr>').join('') + '</tbody>';
      // keep the highlighted row in view by scrolling the table's own box, never the page
      const hl = t.querySelector('tr.is-hl');
      if (hl && o.follow !== false) { const r = hl.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), head = t.tHead ? t.tHead.offsetHeight : 0; if (r.top < wr.top + head) wrap.scrollTop -= wr.top + head - r.top; else if (r.bottom > wr.bottom) wrap.scrollTop += r.bottom - wr.bottom; }
    } };
    api.set(rows); return api;
  },
};

/* ---------- Transport: step, run, reset ---------- */
/** new Transport(parent, { onStep() { …; return done }, onReset(), speed: 4 (steps per second), stepLabel: 'step', runLabel: 'run' })
    onStep does one step of the algorithm and returns true when there is nothing left to do.
    Keys: Space runs or pauses, → steps, R resets (when focus is not in a field). */
export class Transport {
  constructor(parent, o = {}) {
    this.o = Object.assign({ speed: 4, stepLabel: 'step', runLabel: 'run', resetLabel: 'reset', speeds: true, keys: true }, o);
    this.running = false; this._t = 0; this._last = 0; this.done = false;
    const row = el('div', 'lab-btns'); $(parent).appendChild(row); this.el = row;
    this.bStep = ui.button(row, { label: this.o.stepLabel, kind: 'plain', onClick: () => { this.pause(); this.step(); }, title: 'One step (→)' });
    this.bRun = ui.button(row, { label: this.o.runLabel, kind: 'act', onClick: () => this.toggle(), title: 'Run or pause (Space)' });
    this.bReset = ui.button(row, { label: this.o.resetLabel, kind: 'ghost', onClick: () => this.reset(), title: 'Start over (R)' });
    this.speed = this.o.speed;
    if (this.o.keys) window.addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.code === 'Space') { e.preventDefault(); this.toggle(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.pause(); this.step(); }
      else if (e.key === 'r' || e.key === 'R') this.reset();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
  }
  step() { if (this.done) return true; this.done = !!(this.o.onStep && this.o.onStep()); if (this.done) this.pause(); this._sync(); return this.done; }
  run() {
    if (this.running || this.done) return;
    this.running = true; this._last = performance.now(); this._sync();
    const tick = now => {
      if (!this.running) return;
      // several steps per frame when the speed asks for more than the screen can show
      let due = Math.floor((now - this._last) * this.speed / 1000);
      // but never more than 50 ms of work at once: a step slower than its turn would otherwise owe more steps every
      // frame, and the page would freeze with its pause button dead
      if (due > 0) { this._last = now; due = Math.min(due, 200); const stop = performance.now() + 50; do this.step(); while (--due > 0 && this.running && performance.now() < stop); }
      this._t = requestAnimationFrame(tick);
    };
    this._t = requestAnimationFrame(tick);
  }
  pause() { this.running = false; cancelAnimationFrame(this._t); this._sync(); }
  toggle() { this.running ? this.pause() : this.run(); }
  reset() { this.pause(); this.done = false; this.o.onReset && this.o.onReset(); this._sync(); }
  /** Call when the algorithm has more to do again (new data, new settings). */
  rearm() { this.done = false; this._sync(); }
  _sync() { this.bRun.textContent = this.running ? 'pause' : this.o.runLabel; this.bRun.disabled = this.done; this.bStep.disabled = this.done; }
}

/* ---------- linear algebra, just enough ---------- */
export const la = {
  zeros: (r, c) => Array.from({ length: r }, () => new Array(c).fill(0)),
  T: A => A[0].map((_, j) => A.map(row => row[j])),
  mul: (A, B) => A.map(row => B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0))),
  mv: (A, v) => A.map(row => row.reduce((s, x, k) => s + x * v[k], 0)),
  dot: (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
  norm: a => Math.sqrt(a.reduce((s, v) => s + v * v, 0)),
  mean: a => a.reduce((s, v) => s + v, 0) / a.length,
  /** Solve A x = b by Gaussian elimination with partial pivoting. Returns null if A is singular. */
  solve(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
    return x;
  },
  /** Eigenvalues and eigenvectors of a symmetric matrix (Jacobi rotations). Returns { values, vectors } sorted largest first; vectors[k] is the k-th eigenvector. */
  eigSym(A0) {
    const n = A0.length, A = A0.map(r => r.slice()), V = la.zeros(n, n).map((r, i) => { r[i] = 1; return r; });
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
      if (off < 1e-22) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    const order = A.map((r, i) => i).sort((a, b) => A[b][b] - A[a][a]);
    return { values: order.map(i => A[i][i]), vectors: order.map(i => V.map(r => r[i])) };
  },
};

/* ---------- the top bar, built from <body data-lab-…> ---------- */
function mountTop() {
  const b = document.body;
  if (!b.classList.contains('lab') || document.querySelector('.lab-top')) return;
  const home = esc(b.dataset.labHome || '../../'), title = esc(b.dataset.labTitle || document.title), section = esc(b.dataset.labSection || ''), sid = esc(b.dataset.labSectionId || '');
  const top = el('header', 'lab-top');
  top.innerHTML =
    `<a class="lab-brand" href="${home}index.html" aria-label="Tools, home">${window.QMLMark || 'Q'}</a>` +
    `<nav class="lab-crumb" aria-label="Where you are"><a href="${home}index.html">tinker</a>` +
    (section ? `<i>/</i><a href="${home}index.html${sid ? '#' + sid : ''}">${section}</a>` : '') + `<i>/</i><b>${title}</b></nav>` +
    `<div class="lab-top-slot" id="lab-top-slot"></div>` +
    `<label class="q-qubit" title="Codex (dark) or Vellum (light)"><button type="button" role="switch" aria-checked="false" class="q-qubit-track" data-codex-toggle aria-label="Vellum theme"><span class="q-qubit-zero" aria-hidden="true">0</span><span class="q-qubit-one" aria-hidden="true">1</span><span class="q-qubit-knob" aria-hidden="true"></span></button><span class="q-qubit-label">vellum</span></label>`;
  b.insertBefore(top, b.firstChild);
  const t = top.querySelector('[data-codex-toggle]'), sync = () => { const on = root.getAttribute('data-theme') === 'light'; t.setAttribute('aria-checked', String(on)); t.closest('.q-qubit').classList.toggle('is-on', on); };
  t.__qml = true;   // tell codex.js this switch is already wired
  t.addEventListener('click', e => { e.preventDefault(); if (window.QMLTheme) window.QMLTheme.toggle(); else root.setAttribute('data-theme', root.getAttribute('data-theme') === 'light' ? 'dark' : 'light'); });
  theme.onChange(sync); sync();
}
if (typeof document !== 'undefined') { if (document.body) mountTop(); else document.addEventListener('DOMContentLoaded', mountTop); }
