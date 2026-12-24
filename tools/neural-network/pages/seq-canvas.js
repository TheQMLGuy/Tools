// A canvas for pictures that are not x-y plots: a network unrolled through time, the inside of a cell, a grid of pixels.
// (The kit's Plot is for x-y data.) It follows the kit's rules for a plot: the host element owns the size (class
// "lab-plot"), the canvas is created inside it, every colour comes from `theme`, and the picture is redrawn when the
// host is resized or the theme flips. The three sequence pages and the CNN page all draw with it.
//
//   const sk = new Sketch('#host', { title: 'unrolled through time', draw(s) { s.rect(…); s.text(…); s.zone(x, y, w, h, data); } });
//   sk.on('click', (zone, X, Y) => …)   zone is the data of the top-most zone under the pointer, or null
//   sk.request()                        redraw on the next frame
import { theme, alpha, mix, ramp, diverge, clamp, fmt } from '../../../lab/lab.js';

export class Sketch {
  /** opts.draw(sketch) paints everything. opts.scroll: true lets a finger scroll the page over this canvas (no dragging in it). */
  constructor(host, { draw, title = '', scroll = false } = {}) {
    this.host = typeof host === 'string' ? document.querySelector(host) : host;
    this._draw = draw; this.zones = []; this._raf = 0; this.w = 0; this.h = 0;
    this._on = { click: [], move: [], leave: [], down: [], drag: [], up: [] };
    this.canvas = document.createElement('canvas'); this.host.appendChild(this.canvas);
    if (title) { this.titleEl = document.createElement('div'); this.titleEl.className = 'lab-plot-title'; this.titleEl.textContent = title; this.host.appendChild(this.titleEl); }
    this._tip = document.createElement('div'); this._tip.className = 'lab-tip'; this._tip.hidden = true; this.host.appendChild(this._tip);
    if (scroll) this.host.style.touchAction = 'pan-y';
    new ResizeObserver(() => this.draw()).observe(this.host);
    theme.onChange(() => this.draw());
    this._bind(); this.draw();
  }
  setTitle(text) { if (this.titleEl) this.titleEl.textContent = text; }
  request() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); }); }
  draw() {
    if (!this.host.isConnected) return;
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2), c = this.canvas;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = this.g = c.getContext('2d'); this.w = w; this.h = h;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
    this.zones.length = 0;
    if (this._draw) this._draw(this);
  }

  /* ----- marks, in pixels ----- */
  rect(x, y, w, h, { fill = null, stroke = null, width = 1, radius = 0, dash = null } = {}) {
    const g = this.g; g.beginPath();
    if (radius) g.roundRect(x, y, w, h, radius); else g.rect(x, y, w, h);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]); }
  }
  line(x1, y1, x2, y2, { color = theme.c('--ink-muted'), width = 1.5, dash = null } = {}) {
    const g = this.g; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]);
  }
  /** A line through points [[x, y], …] with square corners; o.arrow puts a head on the last point. */
  wire(pts, { color = theme.c('--ink-muted'), width = 1.5, dash = null, arrow = false, head = 7 } = {}) {
    const g = this.g; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round'; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]);
    if (arrow && pts.length > 1) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0] - head * Math.cos(ang - 0.42), b[1] - head * Math.sin(ang - 0.42)); g.lineTo(b[0] - head * Math.cos(ang + 0.42), b[1] - head * Math.sin(ang + 0.42)); g.closePath();
      g.fillStyle = color; g.fill();
    }
  }
  circle(x, y, r, { fill = null, stroke = null, width = 1.5 } = {}) {
    const g = this.g; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
  }
  /** Text. Colour is always an ink token unless told otherwise. o: size, weight, color, align, baseline, mono, max (px to squeeze into). */
  text(str, x, y, { size = 12, weight = 600, color = theme.c('--ink'), align = 'left', baseline = 'middle', mono = false, max = undefined } = {}) {
    const g = this.g; g.font = `${weight} ${size}px ${theme.c(mono ? '--font-mono' : '--font-sans')}`;
    g.textAlign = align; g.textBaseline = baseline; g.fillStyle = color; g.fillText(str, x, y, max);
  }
  measure(str, { size = 12, weight = 600, mono = false } = {}) { const g = this.g; g.font = `${weight} ${size}px ${theme.c(mono ? '--font-mono' : '--font-sans')}`; return g.measureText(str).width; }
  /** A round node with an operator in it: '×' or '+'. */
  op(x, y, sym, r = 10) {
    this.circle(x, y, r, { fill: theme.c('--ground-raised'), stroke: theme.c('--ink-muted') });
    this.text(sym, x, y + 0.5, { size: r * 1.5, weight: 700, align: 'center', color: theme.c('--ink') });
  }

  /* ----- pointer ----- */
  /** Remember that this rectangle means `data`; later zones lie on top of earlier ones. */
  zone(x, y, w, h, data) { this.zones.push({ x, y, w, h, data }); }
  hit(X, Y) { for (let i = this.zones.length - 1; i >= 0; i--) { const z = this.zones[i]; if (X >= z.x && X < z.x + z.w && Y >= z.y && Y < z.y + z.h) return z.data; } return null; }
  /** 'click' (zone, X, Y, event) · 'move' (zone, X, Y) · 'leave' () · 'down' / 'drag' / 'up' (zone, X, Y, event) while a button is held. */
  on(type, fn) { this._on[type].push(fn); if (type === 'click' || type === 'down') this.host.classList.add('is-pointer'); return this; }
  /** A small read-out at a pixel. tip(null) hides it. */
  tip(text, X, Y) {
    if (text === null || text === undefined) { this._tip.hidden = true; return; }
    this._tip.textContent = text; this._tip.hidden = false;
    this._tip.style.left = X + 'px'; this._tip.style.top = clamp(Y, 18, this.h - 18) + 'px';
    this._tip.style.transform = X > this.w * 0.6 ? 'translate(calc(-100% - 12px), -50%)' : 'translate(12px, -50%)';
  }
  _bind() {
    const c = this.canvas; let down = null;
    const at = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const fire = (type, X, Y, e) => this._on[type].forEach(f => f(this.hit(X, Y), X, Y, e));
    c.addEventListener('pointerdown', e => {
      const [X, Y] = at(e); down = { X, Y, moved: false };
      if (this._on.down.length || this._on.drag.length) { try { c.setPointerCapture(e.pointerId); } catch (_) { /* no capture, no harm */ } }
      fire('down', X, Y, e);
    });
    c.addEventListener('pointermove', e => {
      const [X, Y] = at(e);
      if (down) { if (Math.hypot(X - down.X, Y - down.Y) > 4) down.moved = true; fire('drag', X, Y, e); }
      else fire('move', X, Y, e);
    });
    c.addEventListener('pointerup', e => {
      if (!down) return; const [X, Y] = at(e), moved = down.moved; down = null;
      fire('up', X, Y, e); if (!moved) fire('click', X, Y, e);
    });
    c.addEventListener('pointercancel', () => { down = null; });
    c.addEventListener('pointerleave', () => { if (!down) { this._on.leave.forEach(f => f()); this.tip(null); } });
  }
}

/* ---------- colours for values ---------- */
/** A signed value (a state, a weight): orange below zero, blue above, the plot ground at zero. `scale` is the value drawn at full colour. */
export const signed = (v, scale = 1) => diverge(clamp(v / scale, -1, 1));
/** How open a gate is, 0 to 1: the plot ground when shut, magenta when open. */
export const gateColor = v => ramp(clamp(v, 0, 1), theme.series(4));
/** Ink that reads on top of a cell filled with `strength` (0..1) of a data colour. */
export const inkOn = strength => (strength > 0.55 ? theme.c(theme.dark ? '--ground-sunk' : '--ground-raised') : theme.c('--ink'));

/** A vector drawn as a column of cells centred on (cx, cy), `sh` tall in all: one cell per entry, coloured by its value.
    o.gate: entries are 0..1 (gate colours); otherwise signed, with o.scale drawn at full colour.
    o.unit: the entry to outline in gold. o.above: a name over the column. o.below: text under it (or true for the outlined entry's value).
    o.numbers: write each value in its cell when there is room. Clicking the column gives the zone { unit }. */
export function vstrip(s, cx, cy, sh, vals, { gate = false, scale = 1, unit = -1, w = 18, above = '', below = '', numbers = false, size = 11 } = {}) {
  const n = vals.length, ch = sh / n, x = Math.round(cx - w / 2), y = Math.round(cy - sh / 2), line = theme.c('--line');
  for (let k = 0; k < n; k++) {
    const v = vals[k];
    s.rect(x, y + k * ch, w, ch, { fill: gate ? gateColor(v) : signed(v, scale), stroke: ch >= 5 ? line : null });
    if (numbers && ch >= 13 && w >= 36) s.text(fmt(v, 2), cx, y + k * ch + ch / 2 + 0.5, { size: Math.min(11, ch - 3), mono: true, weight: 560, align: 'center', color: inkOn(gate ? v : Math.min(1, Math.abs(v) / scale)) });
    s.zone(x - 3, y + k * ch, w + 6, ch, { unit: k, value: v });
  }
  s.rect(x - 0.5, y - 0.5, w + 1, sh + 1, { stroke: theme.c('--ink-muted'), width: 1 });
  if (unit >= 0 && unit < n) s.rect(x - 2, y + unit * ch - 1, w + 4, ch + 2, { stroke: theme.c('--gilt'), width: 2 });
  if (above) s.text(above, cx, y - 8, { size, align: 'center', color: theme.c('--ink-muted'), weight: 640 });
  if (below) {   // a long number (−1.93e−3) under the last column would run into the frame: move it in just enough
    const t = below === true ? fmt(vals[Math.max(0, unit)], 2) : below, half = s.measure(t, { size, mono: true, weight: 640 }) / 2 + 4;
    s.text(t, clamp(cx, half, s.w - half), y + sh + 10, { size, mono: true, align: 'center', weight: 640 });
  }
  return { x, y, w, h: sh, cx, cy, top: y, bottom: y + sh, left: x, right: x + w };
}
export { theme, alpha, mix, ramp, diverge, clamp, fmt };
