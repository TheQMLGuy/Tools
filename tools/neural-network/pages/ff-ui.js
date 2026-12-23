/* Drawing and controls shared by the feed-forward pages: a field painted over a plane, a network diagram with the
   real weights, the training and network cards, and the words for one neuron's sum and one weight's update.
   Needs the DOM (it builds on lab.js); the math lives in ff-net.js and ff-labs.js. */
import { Plot, Transport, ui, theme, alpha, diverge, fmt, clamp } from '../../../lab/lab.js';
import { Tensor } from '../../../lab/grad.js';
import { ACT } from './ff-net.js';

/** Wrap a function so that many calls in one frame run it once, on the next frame. */
export function onFrame(fn) { let raf = 0; return () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fn(); }); }; }
/** After an experiment is set up from further down the page, bring the pictures back into view. */
export const toTop = () => { if (window.scrollY > 80) window.scrollTo({ top: 0, behavior: 'smooth' }); };
/** Rename a plot (its title is the small caption in its corner). */
export const retitle = (plot, text) => { const t = plot.host.querySelector('.lab-plot-title'); if (t && t.textContent !== text) t.textContent = text; };

/* ---------- colours as numbers, for painting pixel by pixel ---------- */
export const rgb = hex => { let h = String(hex).trim().replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h.slice(0, 6), 16); return Number.isNaN(n) ? [136, 136, 136] : [n >> 16 & 255, n >> 8 & 255, n & 255]; };
/** The colours a field needs, read from the theme once per redraw. */
export const palette = () => ({ ground: rgb(theme.c('--plot-ground')), pos: rgb(theme.series(0)), neg: rgb(theme.series(1)), ink: rgb(theme.c('--ink')) });
/** Write the colour between a and b (t from 0 to 1) into buf at o. */
export const put = (buf, o, a, b, t) => { const u = t < 0 ? 0 : t > 1 ? 1 : t; buf[o] = a[0] + (b[0] - a[0]) * u; buf[o + 1] = a[1] + (b[1] - a[1]) * u; buf[o + 2] = a[2] + (b[2] - a[2]) * u; };
/** A signed value from −1 to 1 as a colour: orange below zero, the plot ground at zero, blue above. */
export const putSigned = (buf, o, pal, v, strength = 0.6) => put(buf, o, pal.ground, v < 0 ? pal.neg : pal.pos, Math.abs(v) * strength);

/* ---------- a field over a plot: sample the visible plane on a grid, paint it, draw its level lines ---------- */
/** The centres of a grid of cells covering the plot's view: { nx, ny, X }, X a Tensor with one world point per row (top row first). */
export function planeGrid(p, cell = 6) {
  const r = p.rect, nx = Math.max(2, Math.round(r.W / cell)), ny = Math.max(2, Math.round(r.H / cell)), X = new Tensor(nx * ny, 2);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = p.world(r.L + (i + 0.5) * r.W / nx, r.T + (j + 0.5) * r.H / ny), o = 2 * (j * nx + i); X.d[o] = q.x; X.d[o + 1] = q.y; }
  return { nx, ny, X, key: [r.W, r.H, p.view.x, p.view.y].join() };
}
/** The grid for a plot, rebuilt only when the plot's size or view changed. `hold` is any object that keeps it between redraws. */
export function gridFor(p, hold, cell = 6) { const key = [p.rect.W, p.rect.H, p.view.x, p.view.y].join(); if (!hold.grid || hold.grid.key !== key) hold.grid = planeGrid(p, cell); return hold.grid; }
const scratch = new Map();
/** Paint a field over the whole of a plot. fill(k, buf, o) writes the red, green and blue of grid cell k at buf[o..o+2].
    The grid is drawn small and scaled up smoothly, so the field has no visible cells. */
export function paintPlane(p, grid, fill) {
  const { nx, ny } = grid, key = nx + 'x' + ny, r = p.rect; let c = scratch.get(key);
  if (!c) { c = document.createElement('canvas'); c.width = nx; c.height = ny; c.ctx = c.getContext('2d'); c.img = c.ctx.createImageData(nx, ny); scratch.set(key, c); }
  const buf = c.img.data;
  for (let k = 0, o = 0; k < nx * ny; k++, o += 4) { fill(k, buf, o); buf[o + 3] = 255; }
  c.ctx.putImageData(c.img, 0, 0);
  p.g.imageSmoothingEnabled = true; p.g.drawImage(c, r.L, r.T, r.W, r.H);
}
/** The line where a field on a grid crosses `level` (marching squares between cell centres). value(k) is the field at cell k. */
export function gridContour(p, grid, value, level, style = {}) {
  const { nx, ny } = grid, r = p.rect, cw = r.W / nx, ch = r.H / ny, g = p.g, cut = (a, b) => a / (a - b);
  g.beginPath();
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const a = value(j * nx + i) - level, b = value(j * nx + i + 1) - level, c = value((j + 1) * nx + i + 1) - level, d = value((j + 1) * nx + i) - level;
    if ((a > 0) === (b > 0) && (b > 0) === (c > 0) && (c > 0) === (d > 0)) continue;
    const X = r.L + (i + 0.5) * cw, Y = r.T + (j + 0.5) * ch, pts = [];
    if ((a > 0) !== (b > 0)) pts.push(X + cut(a, b) * cw, Y);
    if ((b > 0) !== (c > 0)) pts.push(X + cw, Y + cut(b, c) * ch);
    if ((d > 0) !== (c > 0)) pts.push(X + cut(d, c) * cw, Y + ch);
    if ((a > 0) !== (d > 0)) pts.push(X, Y + cut(a, d) * ch);
    for (let k = 0; k + 3 < pts.length; k += 4) { g.moveTo(pts[k], pts[k + 1]); g.lineTo(pts[k + 2], pts[k + 3]); }
  }
  p._stroke(style);
}

/* ---------- a network diagram: neurons in columns, a line for every weight ---------- */
/** Where the neurons go inside a w×h box. sizes: neurons per layer, inputs first. */
function netLayout(sizes, w, h, { padX = 22, top = 30, bottom = 26, maxR = 15, minR = 3, maxGap = 54 } = {}) {
  const most = Math.max(...sizes), gap = Math.min(maxGap, (h - top - bottom) / most), r = clamp(gap * 0.4, minR, maxR);
  const x = sizes.map((_, l) => (sizes.length === 1 ? w / 2 : padX + r + (w - 2 * padX - 2 * r) * l / (sizes.length - 1)));
  const cy = top + (h - top - bottom) / 2;
  const y = sizes.map(n => Array.from({ length: n }, (_, j) => cy + (j - (n - 1) / 2) * gap));
  return { sizes, x, y, r, gap, w, h };
}
/** A number that fits inside a neuron: two decimals, no leading zero. */
export const tiny = v => { if (!Number.isFinite(v)) return '—'; const a = Math.abs(v), s = a >= 999.5 ? a.toExponential(0).replace('e+', 'e') : a >= 9.95 ? a.toFixed(0) : a >= 0.995 ? a.toFixed(1) : a.toFixed(2).replace(/^0\./, '.'); return (v < 0 && Number(s.replace(/^\./, '0.')) !== 0 ? '−' : '') + s; };

/** A picture of a network with its real numbers.
      const view = new NetView(host, { title, onPick(node) });      // node is { l, j } or null (a click on nothing)
      view.set({ sizes, weights, names, value(l, j), label(l, j), tip(l, j), sel });
    weights[l] is the flat array of layer l's weights (row = from, column = to). A line is blue for a positive weight and
    orange for a negative one, and thicker the larger the weight. value(l, j) from −1 to 1 colours a neuron the same way;
    label is the short text inside it; tip the text shown when the pointer is on it; sel gets a gold ring. */
export class NetView {
  constructor(host, { title = '', onPick = null } = {}) {
    this.m = null; this.hover = null; this.lay = null;
    this.plot = new Plot(host, { axes: false, grid: false, x: [0, 1], y: [0, 1], title, draw: p => this._draw(p) });
    const node = e => { const b = this.plot.canvas.getBoundingClientRect(), X = e.clientX - b.left, Y = e.clientY - b.top; return { X, Y, n: this.lay ? this._hit(X, Y) : null }; };
    this.plot.on('move', (w, e) => {
      const { X, Y, n } = node(e); this.hover = n; this.plot.canvas.style.cursor = n ? 'pointer' : 'default';
      if (n && this.m.tip) { const q = this.plot.world(X, Y); this.plot.tip(this.m.tip(n.l, n.j), q.x, q.y); } else this.plot.tip(null);
      this.plot.request();
    });
    this.plot.on('leave', () => { this.hover = null; this.plot.tip(null); this.plot.request(); });
    this.plot.on('click', (w, e) => { if (onPick) onPick(node(e).n); });
  }
  set(m) { this.m = m; this.plot.request(); }
  _hit(X, Y) {
    const lay = this.lay, reach = Math.max(lay.r + 4, 11); let best = null;
    for (let l = 0; l < lay.sizes.length; l++) for (let j = 0; j < lay.sizes[l]; j++) { const d = Math.hypot(lay.x[l] - X, lay.y[l][j] - Y); if (d <= reach && (!best || d < best.d)) best = { l, j, d }; }
    return best && { l: best.l, j: best.j };
  }
  _draw(p) {
    const m = this.m, g = p.g; if (!m) return;
    const lay = this.lay = netLayout(m.sizes, p.w, p.h), r = lay.r, pos = theme.series(0), neg = theme.series(1), mark = this.hover;
    let big = 2; for (const W of m.weights) for (let i = 0; i < W.length; i++) if (Math.abs(W[i]) > big) big = Math.abs(W[i]);
    g.lineCap = 'butt';
    for (let l = 0; l + 1 < lay.sizes.length; l++) {
      const n = lay.sizes[l], c = lay.sizes[l + 1], W = m.weights[l];
      for (let i = 0; i < n; i++) for (let j = 0; j < c; j++) {
        const w = W[i * c + j]; if (!Number.isFinite(w)) continue;
        const t = Math.min(1, Math.abs(w) / big), lit = !mark || (mark.l === l + 1 && mark.j === j) || (mark.l === l && mark.j === i);   // pointing at a neuron fades every line that does not touch it
        g.strokeStyle = alpha(w >= 0 ? pos : neg, lit ? 0.22 + 0.7 * t : 0.1); g.lineWidth = 0.6 + 4.4 * t;
        g.beginPath(); g.moveTo(lay.x[l] + r, lay.y[l][i]); g.lineTo(lay.x[l + 1] - r, lay.y[l + 1][j]); g.stroke();
      }
    }
    for (let l = 0; l < lay.sizes.length; l++) for (let j = 0; j < lay.sizes[l]; j++) {
      const X = lay.x[l], Y = lay.y[l][j], on = m.sel && m.sel.l === l && m.sel.j === j, hov = this.hover && this.hover.l === l && this.hover.j === j, v = m.value ? m.value(l, j) : 0;
      g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2); g.fillStyle = Number.isFinite(v) ? diverge(clamp(v, -1, 1) * 0.85) : theme.c('--ground-raised'); g.fill();
      g.lineWidth = on ? 3 : hov ? 2.25 : 1.25; g.strokeStyle = on ? theme.c('--gilt') : hov ? theme.c('--ink') : theme.c('--ink-muted'); g.stroke();
      const s = m.label && r >= 10.5 ? m.label(l, j) : '';
      if (s) { g.fillStyle = theme.c('--ink'); g.font = `600 ${r >= 13 ? 10.5 : 9}px ${theme.c('--font-mono')}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, X, Y + 0.5); }
    }
    g.fillStyle = theme.c('--ink-muted'); g.font = '700 10px ' + theme.c('--font-sans'); g.textBaseline = 'middle'; g.textAlign = 'center';
    (m.names || []).forEach((s, l) => { const t = s.toUpperCase(), half = g.measureText(t).width / 2; g.fillText(t, clamp(lay.x[l], 5 + half, p.w - 5 - half), p.h - 12); });
  }
}
/** Layer captions for a network with the given sizes: input, hidden 1…, output. */
export const layerNames = (sizes, first = 'input', last = 'output') => sizes.map((_, l) => (l === 0 ? first : l === sizes.length - 1 ? last : sizes.length === 3 ? 'hidden' : 'hidden ' + l));

/* ---------- the cards every page has ---------- */
/** Step / run / reset, the learning rate and the optimiser. S holds { lr, opt }; the callbacks run after S is updated. */
export function trainCard(side, { S, title = 'Training', speed = 90, onStep, onReset, onLr, onOpt, lrRange = [0.001, 3], extra = null }) {
  const card = ui.card(side, title);
  const transport = new Transport(card, { speed, onStep, onReset });
  const lr = ui.slider(card, { label: 'learning rate', min: lrRange[0], max: lrRange[1], value: S.lr, log: true, format: v => fmt(v, 3), onInput: v => { S.lr = v; onLr(v); } });
  if (extra) extra(card);
  const opt = ui.seg(card, { label: 'optimiser', options: [['gd', 'gradient descent'], ['adam', 'adam']], value: S.opt, onChange: v => { S.opt = v; onOpt(v); } });
  opt.el.classList.add('ff-inline');
  return { card, transport, lr, opt };
}
/** How many hidden layers, how many neurons in each, which activation, and a button for new random weights. */
export function netCard(side, { S, title = 'Network', layers = [0, 1, 2, 3], maxUnits = 6, unitsLabel = 'neurons in each', acts = [['tanh', 'tanh'], ['relu', 'relu']], onChange, onNewWeights }) {
  const card = ui.card(side, title), out = { card };
  if (layers) { out.layers = ui.seg(card, { label: 'hidden layers', options: layers.map(v => [v, String(v)]), value: S.layers, onChange: v => { S.layers = v; onChange(); } }); out.layers.el.classList.add('ff-inline'); }
  out.units = ui.slider(card, { label: unitsLabel, min: 1, max: maxUnits, step: 1, value: S.units, format: v => String(Math.round(v)), onInput: v => { S.units = Math.round(v); onChange(); } });
  out.act = ui.seg(card, { label: 'activation', options: acts, value: S.act, onChange: v => { S.act = v; onChange(); } }); out.act.el.classList.add('ff-inline');
  out.row = ui.row(card); out.row.classList.add('ff-side-btns');
  ui.button(out.row, { label: 'new weights', onClick: onNewWeights, title: 'Start again from different random weights' });
  return out;
}

/* ---------- words ---------- */
const num = (v, d = 2) => (v < 0 ? `(${fmt(v, d)})` : fmt(v, d));
/** The sum one neuron computes for a probed input (MLP.probe), spelled out with its real numbers:
    "z = w×in + w×in + bias = …   tanh(z) = …". Layer l ≥ 1; neuron j. */
export function neuronLine(net, pr, l, j) {
  const W = net.W[l - 1], c = W.c, ins = pr.acts[l - 1], z = pr.zs[l][j], a = pr.acts[l][j], act = ACT[net.actOf(l - 1)].text;
  const terms = ins.map((v, i) => `${num(W.d[i * c + j])}×${num(v)}`);
  return `z = ${terms.join(' + ')} + ${num(net.b[l - 1].d[j])} = <em>${fmt(z)}</em>` + (act ? `   ${act}(z) = <em>${fmt(a)}</em>` : '');
}
/** Plain name of a neuron: layer 0 is the input (named by inName), the last layer the output. */
export function neuronName(net, l, j, inName = i => 'input ' + (i + 1), outName = () => 'the output') {
  const L = net.W.length;
  return l === 0 ? inName(j) : l === L ? outName(j) : `neuron ${j + 1}` + (L > 2 ? ` of hidden layer ${l}` : '');
}
/** Plain name of the weight that MLP.where(k, i) points at. */
export function weightName(net, k, i, inName, outName) {
  const q = net.where(k, i), to = neuronName(net, q.layer + 1, q.to, inName, outName);
  return q.bias ? `the bias of ${to}` : `${neuronName(net, q.layer, q.from, inName, outName)} → ${to}`;
}
/** The update of one weight with its real numbers. `top` is what trainStep returned; `opt` is the optimiser just after the step. */
export function updateLines(top, opt, name) {
  if (!Number.isFinite(top.g) || !Number.isFinite(top.after)) return `the weights are no longer numbers (${name})`;
  if (opt.m) {   // Adam: step = rate × (running mean of the gradient) / (running size of the gradient)
    const c1 = 1 - Math.pow(opt.b1, opt.t), c2 = 1 - Math.pow(opt.b2, opt.t), m = opt.m[top.k][top.i] / c1, v = Math.sqrt(opt.v[top.k][top.i] / c2);
    return `steepest weight this step: ${name}   ∂loss/∂w = <em>${fmt(top.g)}</em>\nw ← ${fmt(top.before)} − ${fmt(opt.lr)} × ${num(m, 3)} / ${fmt(v)} = <em>${fmt(top.after)}</em>   (Adam divides its running mean of the gradient by its running size)`;
  }
  return `steepest weight this step: ${name}   ∂loss/∂w = <em>${fmt(top.g)}</em>\nw ← ${fmt(top.before)} − ${fmt(opt.lr)} × ${num(top.g, 3)} = <em>${fmt(top.after)}</em>   (weight − learning rate × gradient)`;
}
