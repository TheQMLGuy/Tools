// The Transformer page: a real model (model.js), a line of characters, and one view for each part of the model.
// No view invents a number. Each one reads S.out, the result of running the model on the line at the top.
import { Plot, Chart, Transport, ui, theme, rng, la, fmt, esc, alpha, ramp, diverge, clamp } from '../../../lab/lab.js';
import { GPT, softmaxRow, sampleIndex } from './model.js';
import { TASKS, batch, evaluate } from './tasks.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const range = n => Array.from({ length: n }, (_, i) => i);
const show = ch => (ch === ' ' ? '␣' : ch);                    // how a character is written on screen
const code = ch => `<code>${esc(show(ch))}</code>`;
const pct = p => (p > 0.995 ? '100%' : p < 0.005 ? '<1%' : Math.round(p * 100) + '%');
const argmax = a => { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; };
const ON = { mlp: true, pos: true, mask: true };

const S = {
  task: TASKS.repeat, arch: { ...TASKS.repeat.preset, ...ON }, lr: 0.003, seed: 1,
  model: null, feed: null, test: null, draw: rng(11), dice: rng(77),
  ids: [], answer: null, wroteFrom: Infinity, final: null, started: '', written: '',
  focus: 0, stage: 'attn0', head: 0, mapKind: 'tok', mute: { heads: new Set(), mlp: new Set() }, temp: 1,
  out: null, probs: [], lineLoss: null, baseLoss: null, lastLoss: null, right: null,
};
const V = () => S.task.vocab;
const chAt = i => V()[S.ids[i]];
const knowable = i => (S.task.known ? S.task.known(i + 1) : true);   // is the character after place i fixed by what came before?
// The character that really follows place i, or null when nothing says what it should be.
function truthAt(i) {
  if (S.answer) return S.answer[i + 1] ?? null;
  if (i + 1 < S.ids.length) return chAt(i + 1);
  return i === S.ids.length - 1 && S.final !== null ? V()[S.final] : null;
}
const anyMuted = () => S.mute.heads.size + S.mute.mlp.size > 0;

/* ---------- running the model on the line ---------- */
function lineLoss(probs) {            // mean surprise over the places whose next character could be known
  let s = 0, n = 0;
  probs.forEach((p, i) => { const t = truthAt(i); if (t === null || !knowable(i)) return; s += -Math.log(Math.max(p[V().indexOf(t)], 1e-12)); n++; });
  return n ? s / n : null;
}
function compute() {
  const T = S.ids.length;
  if (!T) { S.out = null; S.probs = []; S.lineLoss = S.baseLoss = null; return; }
  S.focus = clamp(S.focus, 0, T - 1);
  const rows = out => range(T).map(i => softmaxRow(out.logits.row(i)));
  S.out = S.model.forward(S.ids, { keep: true, mute: anyMuted() ? S.mute : null });
  S.probs = rows(S.out); S.lineLoss = lineLoss(S.probs);
  S.baseLoss = anyMuted() ? lineLoss(rows(S.model.forward(S.ids))) : null;
}

/* ---------- a canvas that fills its host and redraws on resize and theme change ---------- */
class Cv {
  constructor(host, draw) {
    Object.assign(this, { host, drawFn: draw, raf: 0, onMove: null, onClick: null });
    this.canvas = el('canvas'); host.appendChild(this.canvas);
    this.tipEl = el('div', 'lab-tip'); this.tipEl.hidden = true; host.appendChild(this.tipEl);
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
    this.off = theme.onChange(() => this.draw());
    const at = e => { const b = this.canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    this.canvas.addEventListener('pointermove', e => this.onMove && this.onMove(...at(e)));
    this.canvas.addEventListener('pointerleave', () => this.tip(null));
    this.canvas.addEventListener('click', e => this.onClick && this.onClick(...at(e)));
  }
  draw() {
    if (!this.host.isConnected) return;
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2), c = this.canvas;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
    Object.assign(this, { g, w, h });
    if (S.out) this.drawFn(this);
  }
  request() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
  tip(text, x, y) {
    if (text == null) { this.tipEl.hidden = true; return; }
    this.tipEl.textContent = text; this.tipEl.hidden = false;
    this.tipEl.style.left = x + 'px'; this.tipEl.style.top = clamp(y, 18, this.h - 18) + 'px';
    this.tipEl.style.transform = x > this.w * 0.6 ? 'translate(calc(-100% - 12px), -50%)' : 'translate(12px, -50%)';
  }
  text(str, x, y, { size = 12, weight = 600, color = theme.c('--ink-muted'), align = 'left', base = 'middle', mono = true } = {}) {
    const g = this.g; g.font = `${weight} ${size}px ${theme.c(mono ? '--font-mono' : '--font-sans')}`; g.textAlign = align; g.textBaseline = base; g.fillStyle = color; g.fillText(str, x, y);
  }
  destroy() { this.ro.disconnect(); this.off(); cancelAnimationFrame(this.raf); }
}

// A matrix of coloured cells inside the box (x, y, w, h). color(i, j) returns a CSS colour, or null for a cell that is hidden.
// Returns at(px, py) → [row, column] or null, for hover and click.
function drawGrid(cv, o) {
  const g = cv.g, padL = o.padL || 0, padT = o.padT || 0;
  let cw = (o.w - padL) / o.cols, ch = (o.h - padT) / o.rows;
  if (o.maxCell) { cw = Math.min(cw, o.maxCell); ch = Math.min(ch, o.maxCell); }
  if (o.square) cw = ch = Math.min(cw, ch);
  const L = o.x + padL + (o.center ? Math.max(0, (o.w - padL - cw * o.cols) / 2) : 0), T = o.y + padT, gap = cw >= 7 && ch >= 7 ? 1 : 0;
  for (let i = 0; i < o.rows; i++) for (let j = 0; j < o.cols; j++) {
    const c = o.color(i, j), X = L + j * cw, Y = T + i * ch;
    if (c === null) { g.strokeStyle = alpha(theme.c('--ink'), 0.16); g.lineWidth = 1; g.beginPath(); g.moveTo(X + 3, Y + ch - 3); g.lineTo(X + cw - 3, Y + 3); g.stroke(); continue; }
    g.fillStyle = c; g.fillRect(X, Y, cw - gap, ch - gap);
  }
  const fs = clamp(Math.min(ch, o.rowLabel ? 99 : cw) - 4, 9, 14);
  if (o.rowLabel) for (let i = 0; i < o.rows; i++) cv.text(o.rowLabel(i), L - 7, T + (i + 0.5) * ch, { size: fs, align: 'right', weight: i === o.hlRow ? 800 : 600, color: theme.c(i === o.hlRow ? '--ink' : '--ink-muted') });
  if (o.colLabel && cw >= 10) for (let j = 0; j < o.cols; j++) cv.text(o.colLabel(j), L + (j + 0.5) * cw, T - 4, { size: clamp(cw - 4, 9, 14), align: 'center', base: 'bottom', weight: j === o.hlCol ? 800 : 600, color: theme.c(j === o.hlCol ? '--ink' : '--ink-muted') });
  if (o.hlRow >= 0 && o.hlRow < o.rows) { g.strokeStyle = theme.c('--gilt'); g.lineWidth = 2; g.strokeRect(L - 1, T + o.hlRow * ch - 1, cw * o.cols + 1, ch + 1); }
  return { L, T, cw, ch, at: (px, py) => { const j = Math.floor((px - L) / cw), i = Math.floor((py - T) / ch); return i >= 0 && i < o.rows && j >= 0 && j < o.cols ? [i, j] : null; } };
}
// Bars from 0 to 100%, one per label. hl marks one bar (the true next character). Returns at(px) → bar index or null.
function drawBars(cv, { labels, values, hl = -1, hlText = '' }) {
  const { g, w, h } = cv, L = 44, R = 12, T = 48, B = 34, n = values.length, bw = (w - L - R) / n, H = h - T - B, col = theme.series(0);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const y = Math.round(T + H * (1 - t)) + 0.5;
    g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
    cv.text(Math.round(t * 100) + '%', L - 7, y, { size: 11, weight: 500, align: 'right', color: theme.c('--plot-axis') });
  }
  values.forEach((v, j) => {
    const x = L + j * bw + Math.max(1, bw * 0.12), bwid = Math.max(2, bw * 0.76), bh = Math.max(v > 0 ? 1 : 0, v * H), y = T + H - bh, r = Math.min(4, bwid / 2, bh);
    g.fillStyle = col; g.beginPath(); g.moveTo(x, T + H); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.lineTo(x + bwid - r, y); g.quadraticCurveTo(x + bwid, y, x + bwid, y + r); g.lineTo(x + bwid, T + H); g.closePath(); g.fill();
    if (j === hl) { const top = Math.min(y, T + H - 8) - 17; g.strokeStyle = theme.c('--gilt'); g.lineWidth = 2.5; g.strokeRect(x - 3, top, bwid + 6, T + H - top); cv.text(hlText, clamp(x + bwid / 2, 70, w - 70), top - 10, { size: 11.5, weight: 800, align: 'center', color: theme.c('--gilt-ink'), mono: false }); }
    if ((v >= 0.03 || j === hl) && bw >= 22) cv.text(pct(v), x + bwid / 2, y - 7, { size: 11, align: 'center', color: theme.c('--ink') });
    cv.text(labels[j], x + bwid / 2, T + H + 15, { size: clamp(bw - 6, 10, 16), weight: 700, align: 'center', color: theme.c(j === hl ? '--ink' : '--ink-muted') });
  });
  g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1; g.beginPath(); g.moveTo(L, T + H + 0.5); g.lineTo(w - R, T + H + 0.5); g.stroke();
  return { at: px => { const j = Math.floor((px - L) / bw); return j >= 0 && j < n ? j : null; } };
}
// The line of characters with an arc from the one in focus to each character it reads; the thicker the arc, the more weight.
function drawArcs(cv, { chars, weights, focus, color }) {
  const { g, w, h } = cv, n = chars.length, m = 12, step = (w - 2 * m) / n, cx = j => m + (j + 0.5) * step, base = h - 42;
  weights.forEach((wt, j) => {
    if (wt < 0.004) return;
    g.strokeStyle = alpha(color, 0.22 + 0.78 * wt); g.lineWidth = 1 + 9 * wt; g.lineCap = 'round'; g.beginPath();
    if (j === focus) g.arc(cx(j), base - 12, 11, Math.PI * 0.75, Math.PI * 2.25);          // a loop: it reads itself
    else { const peak = Math.min(base - 26, 14 + Math.abs(cx(focus) - cx(j)) * 0.36); g.moveTo(cx(focus), base); g.quadraticCurveTo((cx(focus) + cx(j)) / 2, base - 2 * peak, cx(j), base); }   // the curve peaks halfway to its control point
    g.stroke();
  });
  chars.forEach((ch, j) => {
    if (j === focus) { g.fillStyle = theme.c('--gilt'); g.fillRect(cx(j) - Math.min(15, step / 2 - 1), base + 4, Math.min(30, step - 2), 22); }
    cv.text(show(ch), cx(j), base + 15, { size: clamp(step - 6, 11, 17), weight: 700, align: 'center', color: theme.c(j === focus ? '--on-gilt' : j > focus && weights[j] === undefined ? '--ink-faint' : '--ink') });
    if (weights[j] >= 0.1 && step >= 26) cv.text(pct(weights[j]), cx(j), base + 35, { size: 10.5, align: 'center', color: theme.c('--ink-muted') });
  });
}
// The rows of a table (n × d) placed on a flat page: the two directions along which the rows differ most (PCA).
function pca2(M, prev) {
  const n = M.r, d = M.c, mu = new Float64Array(d), X = (i, j) => M.d[i * d + j] - mu[j];
  for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) mu[j] += M.d[i * d + j] / n;
  const C = la.zeros(d, d);
  for (let i = 0; i < n; i++) for (let a = 0; a < d; a++) { const xa = X(i, a); for (let b = a; b < d; b++) C[a][b] += xa * X(i, b) / n; }
  for (let a = 0; a < d; a++) for (let b = 0; b < a; b++) C[a][b] = C[b][a];
  const { values, vectors } = la.eigSym(C), total = values.reduce((s, v) => s + Math.max(v, 0), 0) || 1;
  // an eigenvector's sign is arbitrary: keep each axis pointing the way it did last time, so the map does not flip between steps
  const axes = [0, 1].map(k => { const v = vectors[k], ref = prev && prev[k]; const s = ref ? la.dot(v, ref) : v.reduce((a, x) => (Math.abs(x) > Math.abs(a) ? x : a), 0); return s < 0 ? v.map(x => -x) : v; });
  return { axes, share: (Math.max(values[0], 0) + Math.max(values[1], 0)) / total, pts: range(n).map(i => ({ x: axes[0].reduce((s, v, j) => s + v * X(i, j), 0), y: axes[1].reduce((s, v, j) => s + v * X(i, j), 0) })) };
}
const scaleOf = (...arrays) => { let m = 1e-6; for (const a of arrays) for (const v of a) if (Math.abs(v) > m) m = Math.abs(v); return m; };

/* ---------- the views: one per part of the model ---------- */
let stages = [], view = null;
function makeStages() {
  const st = [{ id: 'chars', kind: 'chars', label: 'characters' }, { id: 'embed', kind: 'embed', label: 'embedding' }];
  for (let l = 0; l < S.arch.layers; l++) { st.push({ id: 'attn' + l, kind: 'attn', layer: l, label: 'attention ' + (l + 1) }); if (S.arch.mlp) st.push({ id: 'mlp' + l, kind: 'mlp', layer: l, label: 'MLP ' + (l + 1) }); }
  st.push({ id: 'odds', kind: 'odds', label: 'odds' }, { id: 'stream', kind: 'stream', label: 'the whole stream' });
  return st;
}
const views = {
  chars(host) {
    const a = el('div', 'lab-card', '<div class="lab-label"><span>every character the model knows, and its number</span></div><div class="tf-vocab"></div>');
    const b = el('div', 'lab-card', '<div class="lab-label"><span>the line, as the model receives it</span></div><div class="tf-vocab"></div>');
    host.append(a, b);
    return { update() {
      a.lastChild.innerHTML = Array.from(V(), (ch, k) => `<span class="tf-vchip${S.out && k === S.ids[S.focus] ? ' is-on' : ''}"><b>${esc(show(ch))}</b><small>${k}</small></span>`).join('');
      b.lastChild.innerHTML = S.ids.map((id, i) => `<span class="tf-vchip${i === S.focus ? ' is-on' : ''}"><b>${esc(show(V()[id]))}</b><small>${id}</small></span>`).join('');
    }, destroy() {} };
  },
  embed(host) {
    const left = el('div', 'tf-col'), right = el('div', 'tf-col'); host.append(left, right);
    const stripHost = el('div', 'lab-plot'); stripHost.style.height = '150px'; left.appendChild(stripHost);
    stripHost.appendChild(el('div', 'lab-plot-title', 'the vector of the character you chose'));
    left.appendChild(el('p', 'lab-hint', 'Each square is one number: orange below zero, blue above, stronger colour for larger. Point at a square to read it.'));
    const head = el('div', 'tf-view-head'); right.appendChild(head);
    ui.seg(head, { options: [['tok', 'characters'], ['pos', 'places']], value: S.mapKind, onChange: v => { S.mapKind = v; prev = null; update(); } });
    const mapHost = el('div', 'lab-plot tf-h-map'); right.appendChild(mapHost);
    let geo = null, rows = [], sc = 1, pts = [], labels = [], prev = null, share = 0;
    const strips = new Cv(stripHost, cv => {
      const i = S.focus, tr = S.out.trace, te = tr.te.row(i), pe = tr.pe ? tr.pe.row(i) : null, x = tr.stream[0].x.row(i);
      rows = pe ? [[`${show(chAt(i))}`, te], [`place ${i}`, pe], ['sum', x]] : [[`${show(chAt(i))}`, te]];
      sc = scaleOf(...rows.map(r => r[1]));
      geo = drawGrid(cv, { x: 8, y: 30, w: cv.w - 18, h: cv.h - 42, rows: rows.length, cols: te.length, padL: 64, maxCell: 40, color: (r, j) => diverge(rows[r][1][j] / sc), rowLabel: r => rows[r][0], hlRow: rows.length - 1 });
    });
    strips.onMove = (x, y) => { const c = geo && geo.at(x, y); strips.tip(c ? `${rows[c[0]][0]}, number ${c[1]}\n${fmt(rows[c[0]][1][c[1]], 3)}` : null, x, y); };
    const plot = new Plot(mapHost, { x: [-2, 2], y: [-2, 2], equal: true, axes: false, title: ' ', draw(p) {
      if (!pts.length) { p.text(0, 0, 'position information is switched off', { align: 'center', color: theme.c('--ink-muted') }); return; }
      if (S.mapKind === 'pos') p.path(pts, { color: alpha(theme.c('--ink'), 0.25), width: 1.5 });
      const on = S.mapKind === 'tok' ? S.ids[S.focus] : S.focus;
      const placed = [];
      pts.forEach((q, k) => {
        let [X, Y] = p.px(q.x, q.y);
        while (placed.some(([a, b]) => Math.abs(a - X) < 15 && Math.abs(b - Y) < 17)) Y += 17;   // two rows on the same spot: stack the labels, never print one over the other
        placed.push([X, Y]); const w = p.world(X, Y);
        if (k === on) p.dot(w.x, w.y, { color: theme.c('--gilt'), r: 13, ring: false });
        p.text(w.x, w.y, labels[k], { align: 'center', size: 16, weight: 800, mono: true, color: theme.c(k === on ? '--on-gilt' : '--ink') });
      });
    } });
    const title = mapHost.querySelector('.lab-plot-title');
    function update() {
      if (!S.out) return;
      const M = S.mapKind === 'tok' ? S.model.tok : S.model.pos;
      if (S.mapKind === 'pos' && !S.arch.pos) pts = [];
      else { const r = pca2(M, prev); pts = S.mapKind === 'pos' ? r.pts.slice(0, S.task.ctx) : r.pts; prev = r.axes; share = r.share; }
      labels = S.mapKind === 'tok' ? Array.from(V(), show) : range(M.r).map(String);
      title.textContent = `the ${S.mapKind === 'tok' ? 'characters' : 'places'}, flattened to a page · ${pct(share)} of the spread kept`;
      const m = Math.max(0.4, ...pts.map(q => Math.max(Math.abs(q.x), Math.abs(q.y)))) * 1.25;
      plot.setView({ x: [-m, m], y: [-m, m] }); strips.request();
    }
    return { update, destroy() { strips.destroy(); } };
  },
  attn(host, st) {
    const l = st.layer, key = () => l + '.' + S.head, head = el('div', 'tf-view-head'); host.appendChild(head);
    const muteBox = { api: null };
    ui.seg(head, { options: range(S.arch.heads).map(h => [h, 'head ' + (h + 1)]), value: S.head, onChange: h => { S.head = h; muteBox.api.set(S.mute.heads.has(key()), true); refresh(); } });
    muteBox.api = ui.check(head, { label: 'mute this head', value: S.mute.heads.has(key()), onChange: on => { on ? S.mute.heads.add(key()) : S.mute.heads.delete(key()); syncMap(); refresh(); } });
    const two = el('div', 'tf-two is-3-2'), gridHost = el('div', 'lab-plot tf-h-grid'), right = el('div', 'tf-col'), arcHost = el('div', 'lab-plot tf-h-arcs'); host.appendChild(two); two.append(gridHost, right); right.appendChild(arcHost);
    gridHost.appendChild(el('div', 'lab-plot-title', 'each row: one character and where it looks'));
    arcHost.appendChild(el('div', 'lab-plot-title', 'where the chosen character looks'));
    const table = ui.table(right, [{ key: 'j', label: 'place', format: v => String(v) }, { key: 'ch', label: 'character', text: true }, { key: 'score', label: 'score', format: v => fmt(v, 2) }, { key: 'w', label: 'weight', format: v => fmt(v, 3) }]);
    const H = () => S.out.trace.layers[l].heads[S.head], seen = (i, j) => !S.arch.mask || j <= i;
    let geo = null;
    const grid = new Cv(gridHost, cv => {
      const A = H().att, T = A.r, col = theme.series(S.head);
      geo = drawGrid(cv, { x: 10, y: 32, w: cv.w - 20, h: cv.h - 42, rows: T, cols: T, padL: 26, padT: 22, square: true, center: true, maxCell: 54, hlRow: S.focus,
        color: (i, j) => (seen(i, j) ? ramp(A.get(i, j), col) : null), rowLabel: i => show(chAt(i)), colLabel: j => show(chAt(j)) });
    });
    grid.onMove = (x, y) => { const c = geo && geo.at(x, y); if (!c || !S.out) return grid.tip(null); const [i, j] = c; grid.tip(seen(i, j) ? `${show(chAt(i))} at place ${i} reads ${show(chAt(j))} at place ${j}\nweight ${fmt(H().att.get(i, j), 3)}   score ${fmt(H().scores.get(i, j), 2)}` : `${show(chAt(i))} at place ${i} cannot see place ${j}: it comes later`, x, y); };
    grid.onClick = (x, y) => { const c = geo && geo.at(x, y); if (c) { S.focus = c[0]; refresh(); } };
    const arcs = new Cv(arcHost, cv => { const A = H().att, i = S.focus; drawArcs(cv, { chars: S.ids.map(id => V()[id]), weights: range(A.c).filter(j => seen(i, j)).map(j => A.get(i, j)), focus: i, color: theme.series(S.head) }); });
    return { update() {
      if (!S.out) return;
      const i = S.focus, rows = range(S.ids.length).filter(j => seen(i, j)).map(j => ({ j, ch: show(chAt(j)), score: H().scores.get(i, j), w: H().att.get(i, j) })), top = argmax(rows.map(r => r.w));
      table.set(rows, { hl: (r, k) => k === top });
      grid.request(); arcs.request();
    }, destroy() { grid.destroy(); arcs.destroy(); } };
  },
  mlp(host, st) {
    const l = st.layer, head = el('div', 'tf-view-head'); host.appendChild(head);
    ui.check(head, { label: 'mute this MLP', value: S.mute.mlp.has(l), onChange: on => { on ? S.mute.mlp.add(l) : S.mute.mlp.delete(l); syncMap(); refresh(); } });
    const actHost = el('div', 'lab-plot'), ioHost = el('div', 'lab-plot'); ioHost.style.height = '150px'; host.append(actHost, ioHost);
    actHost.appendChild(el('div', 'lab-plot-title', 'each row: one character · each column: one neuron'));
    ioHost.appendChild(el('div', 'lab-plot-title', 'what this does to the chosen character\'s vector'));
    const L = () => S.out.trace.layers[l];
    let g1 = null, g2 = null, io = [], sc1 = 1, sc2 = 1;
    const acts = new Cv(actHost, cv => {
      const A = L().act; sc1 = scaleOf(A.d);
      g1 = drawGrid(cv, { x: 8, y: 30, w: cv.w - 16, h: cv.h - 38, rows: A.r, cols: A.c, padL: 24, hlRow: S.focus, color: (i, j) => diverge(A.get(i, j) / sc1), rowLabel: i => show(chAt(i)) });
    });
    acts.onMove = (x, y) => { const c = g1 && g1.at(x, y); acts.tip(c && S.out ? `neuron ${c[1]} for ${show(chAt(c[0]))} at place ${c[0]}\n${fmt(L().act.get(c[0], c[1]), 3)}` : null, x, y); };
    acts.onClick = (x, y) => { const c = g1 && g1.at(x, y); if (c) { S.focus = c[0]; refresh(); } };
    const ioCv = new Cv(ioHost, cv => {
      const i = S.focus, after = L().mlpOut ? S.out.trace.stream.find(s => s.name === `layer ${l + 1} MLP`).x.row(i) : null;
      io = [['before', L().afterAttn.row(i)], ['MLP adds', L().mlpOut.row(i)], ['after', after]]; sc2 = scaleOf(...io.map(r => r[1]));
      g2 = drawGrid(cv, { x: 8, y: 30, w: cv.w - 18, h: cv.h - 40, rows: 3, cols: io[0][1].length, padL: 78, maxCell: 40, color: (r, j) => diverge(io[r][1][j] / sc2), rowLabel: r => io[r][0], hlRow: 1 });
    });
    ioCv.onMove = (x, y) => { const c = g2 && g2.at(x, y); ioCv.tip(c ? `${io[c[0]][0]}, number ${c[1]}\n${fmt(io[c[0]][1][c[1]], 3)}` : null, x, y); };
    return { update() { if (!S.out) return; actHost.style.height = clamp(S.ids.length * 22 + 44, 150, 420) + 'px'; acts.request(); ioCv.request(); }, destroy() { acts.destroy(); ioCv.destroy(); } };
  },
  odds(host) {
    const head = el('div', 'tf-view-head'), sl = el('div', 'tf-slider'); host.appendChild(head); head.appendChild(sl);
    ui.slider(sl, { label: 'temperature', min: 0.1, max: 3, step: 0.05, value: S.temp, format: v => fmt(v, 2), onInput: v => { S.temp = v; cv.request(); renderStory(); } });
    ui.button(ui.row(head), { label: 'write one', onClick: () => { stopWriting(); writeOne(); } });
    const h = el('div', 'lab-plot tf-h-bars'); host.appendChild(h);
    h.appendChild(el('div', 'lab-plot-title', 'odds for the character after the one you chose'));
    host.appendChild(el('p', 'lab-hint', 'Click a bar to say that character next yourself (the line is cut after the chosen character first). Write one lets chance pick by these odds.'));
    let geo = null; const P = () => softmaxRow(S.out.logits.row(S.focus), S.temp);
    const cv = new Cv(h, cv => { const t = truthAt(S.focus); geo = drawBars(cv, { labels: Array.from(V(), show), values: P(), hl: t === null ? -1 : V().indexOf(t), hlText: 'what really follows' }); });
    cv.onMove = (x, y) => { const j = geo && S.out ? geo.at(x) : null; cv.tip(j === null ? null : `${show(V()[j])}   ${(P()[j] * 100).toFixed(1)}%\nscore ${fmt(S.out.logits.get(S.focus, j), 2)}`, x, y); };
    cv.onClick = x => { const j = geo && S.out ? geo.at(x) : null; if (j === null) return; stopWriting(); S.ids = S.ids.slice(0, S.focus + 1); S.final = null; S.wroteFrom = Math.min(S.wroteFrom, S.ids.length); compute(); writeOne(j); };
    return { update() { cv.request(); }, destroy() { cv.destroy(); } };
  },
  stream(host) {
    const h = el('div', 'lab-plot'); host.appendChild(h);
    host.appendChild(el('p', 'lab-hint', 'Read down: each row is the same vector after one more part has added to it. The right-hand column is the model\'s answer if it stopped there.'));
    let geos = [], rowsData = [];
    const layout = cv => { const narrow = cv.w < 680; return { narrow, rowH: narrow ? 84 : 46, top: 34, labW: narrow ? 0 : 132, ansW: narrow ? 0 : 300 }; };
    const cv = new Cv(h, cv => {
      const st = S.out.trace.stream, i = S.focus, t = truthAt(i), ti = t === null ? -1 : V().indexOf(t), lay = layout(cv);
      rowsData = st.map(s => ({ name: s.name === 'embedding' ? 'embedding' : '+ ' + s.name.replace(/^layer (\d+) (.+)$/, '$2 $1'), v: s.x.row(i), p: softmaxRow(S.model.unembed(s.x).row(i)) }));
      const sc = scaleOf(...rowsData.map(r => r.v)); geos = [];
      if (!lay.narrow) { cv.text('AFTER', 12, 16, { size: 10.5, weight: 800, mono: false }); cv.text('THE VECTOR', lay.labW + 12, 16, { size: 10.5, weight: 800, mono: false }); cv.text('IF IT HAD TO ANSWER HERE', cv.w - lay.ansW + 8, 16, { size: 10.5, weight: 800, mono: false }); }
      rowsData.forEach((r, k) => {
        const y = lay.top + k * lay.rowH, best = range(r.p.length).sort((a, b) => r.p[b] - r.p[a]).slice(0, 3), guess = best.map(j => `${show(V()[j])} ${pct(r.p[j])}`).join('   ');
        const last = k === rowsData.length - 1, ink = theme.c(last ? '--ink' : '--ink-muted');
        if (lay.narrow) {
          cv.text(r.name, 10, y + 10, { size: 12.5, weight: 700, color: ink, mono: false });
          geos.push(drawGrid(cv, { x: 10, y: y + 22, w: cv.w - 20, h: 26, rows: 1, cols: r.v.length, color: (a, j) => diverge(r.v[j] / sc) }));
          cv.text(guess + (ti >= 0 ? `     true ${show(t)}: ${pct(r.p[ti])}` : ''), 10, y + 64, { size: 12, color: ink });
        } else {
          cv.text(r.name, 12, y + 17, { size: 13, weight: 700, color: ink, mono: false });
          geos.push(drawGrid(cv, { x: lay.labW + 12, y: y + 3, w: cv.w - lay.labW - lay.ansW - 16, h: 28, rows: 1, cols: r.v.length, color: (a, j) => diverge(r.v[j] / sc) }));
          const ax = cv.w - lay.ansW + 8; cv.text(guess, ax, y + 11, { size: 12.5, color: ink });
          if (ti >= 0) { const bw = lay.ansW - 120; cv.g.fillStyle = theme.c('--plot-grid'); cv.g.fillRect(ax, y + 24, bw, 6); cv.g.fillStyle = theme.c('--gilt'); cv.g.fillRect(ax, y + 24, bw * r.p[ti], 6); cv.text(`true ${show(t)}: ${pct(r.p[ti])}`, ax + bw + 8, y + 27, { size: 11.5, color: theme.c('--ink-muted') }); }
        }
      });
    });
    cv.onMove = (x, y) => { for (let k = 0; k < geos.length; k++) { const c = geos[k].at(x, y); if (c) return cv.tip(`${rowsData[k].name}, number ${c[1]}\n${fmt(rowsData[k].v[c[1]], 3)}`, x, y); } cv.tip(null); };
    return { update() { if (!S.out) return; const lay = layout({ w: h.clientWidth || 800 }); h.style.height = lay.top + S.out.trace.stream.length * lay.rowH + 8 + 'px'; cv.request(); }, destroy() { cv.destroy(); } };
  },
};
const viewEl = $('#view'), mapEl = $('#map');
function mountView() {
  if (view) view.destroy();
  viewEl.textContent = '';
  const st = stages.find(s => s.id === S.stage) || stages[2];
  S.stage = st.id; view = views[st.kind](viewEl, st);
}
function renderMap() {
  mapEl.textContent = '';
  stages.forEach((st, k) => {
    if (k) mapEl.appendChild(el('i', 'tf-arrow', st.kind === 'stream' ? '·' : '→'));
    const b = el('button'); b.type = 'button'; b.dataset.id = st.id;
    b.addEventListener('click', () => { S.stage = st.id; syncMap(); mountView(); refresh(); });
    mapEl.appendChild(b);
  });
  syncMap();
}
function syncMap() {
  for (const b of mapEl.querySelectorAll('button')) {
    const st = stages.find(s => s.id === b.dataset.id), muted = st.kind === 'attn' ? range(S.arch.heads).filter(h => S.mute.heads.has(st.layer + '.' + h)).length : st.kind === 'mlp' && S.mute.mlp.has(st.layer) ? 1 : 0;
    b.innerHTML = esc(st.label) + (muted ? `<small>(${st.kind === 'attn' && S.arch.heads > 1 ? muted + ' muted' : 'muted'})</small>` : '');
    b.setAttribute('aria-pressed', String(st.id === S.stage));
  }
}

/* ---------- the line of characters ---------- */
const seqEl = $('#seq'), typeEl = $('#type'), writtenEl = $('#written');
let chips = [];
function renderSeq() {
  const T = S.ids.length, n = T + (S.final !== null ? 1 : 0);
  if (chips.length !== n) {
    seqEl.textContent = '';
    chips = range(n).map(i => { const b = el('button', 'tf-tok', '<span class="tf-tok-pos"></span><span class="tf-tok-ch"></span><span class="tf-tok-guess"></span><span class="tf-tok-bar"><i></i></span>'); b.type = 'button'; b.addEventListener('click', () => { if (i < S.ids.length) { S.focus = i; refresh(); } }); seqEl.appendChild(b); return b; });
  }
  chips.forEach((b, i) => {
    const last = i >= T, ch = last ? V()[S.final] : chAt(i), [pos, chEl, guess, bar] = b.children, should = S.answer ? S.answer[i] : null, written = i >= S.wroteFrom;
    pos.textContent = last ? 'end' : i; chEl.textContent = show(ch);
    b.disabled = last; b.setAttribute('aria-pressed', String(!last && i === S.focus));
    let state = 'is-open', text = ' ', title = '';
    if (last) { bar.hidden = true; if (should && should !== ch) text = `not ${show(should)}`; title = 'The last character the model wrote. It has no room left to read it.'; }
    else {
      const p = S.probs[i], top = argmax(p), t = truthAt(i), tc = V()[top];
      bar.hidden = t === null; if (t !== null) bar.firstChild.style.width = (100 * p[V().indexOf(t)]).toFixed(1) + '%';
      if (t === null) { text = `→ ${show(tc)} ${pct(p[top])}`; title = `After this the model would say ${show(tc)} (${pct(p[top])}). Nothing says what should follow.`; }
      else if (!knowable(i)) { state = 'is-chance'; text = `~ ${show(tc)} ${pct(p[top])}`; title = `The next character, ${show(t)}, is random. No model could know it.`; }
      else if (tc === t) { state = 'is-right'; text = `✓ ${show(tc)} ${pct(p[top])}`; title = `The model says ${show(tc)} follows (${pct(p[top])}). It does.`; }
      else { state = 'is-wrong'; text = `✗ ${show(tc)} ${pct(p[top])}`; title = `The model says ${show(tc)} follows (${pct(p[top])}). It is really ${show(t)}, which got ${pct(p[V().indexOf(t)])}.`; }
    }
    b.className = `tf-tok ${state}${written ? ' is-written' : ''}${written && should && should !== ch ? ' is-miss' : ''}`;
    guess.textContent = text; b.title = (written ? 'Written by the model. ' : '') + title;
  });
  const free = !S.task.known && S.written.length > 0;
  writtenEl.hidden = !free;
  if (free) writtenEl.innerHTML = `<small>the model wrote</small>${esc(S.started)}<b>${esc(S.written)}</b>`;
}
function setLine(text, { answer = null, wroteFrom = Infinity } = {}) {
  S.ids = Array.from(text, ch => V().indexOf(ch)).filter(id => id >= 0);
  Object.assign(S, { answer, wroteFrom, final: null, started: text, written: '' });
}
function firstAnswer() { if (S.task.answer) for (let i = 0; i < S.ids.length; i++) if (S.task.answer(i + 1)) return i; return S.ids.length - 1; }
// A line to put on show. The model trains on every kind of line; for the one on screen, prefer one where no letter repeats, so it is plain which letter is being read.
function drawLine() { let text = S.task.sample(S.draw); for (let n = 0; S.task.clear && !S.task.clear(text) && n < 40; n++) text = S.task.sample(S.draw); return text; }
function newExample() { stopWriting(); typeEl.value = ''; const text = drawLine(); setLine(text.slice(0, S.task.ctx), { answer: text }); S.focus = firstAnswer(); }
// Hand the model the start of a line and let it write the rest, one character at a time.
function ask() {
  stopWriting(); typeEl.value = '';
  const full = drawLine(), p = S.task.prompt(full);
  setLine(p, { answer: S.task.known ? full : null, wroteFrom: p.length }); S.focus = S.ids.length - 1;
  refresh(); writer = setInterval(() => { if (!writeOne()) stopWriting(); }, 340); syncAsk();
}
let writer = 0;
function stopWriting() { if (writer) { clearInterval(writer); writer = 0; syncAsk(); } }
// Add one character to the end of the line: `choice` if given, otherwise drawn by chance from the model's odds at the current temperature.
function writeOne(choice = null) {
  const t = S.task, T = S.ids.length;
  if (!S.out || !T || S.final !== null || S.written.length >= 120) return false;
  const id = choice ?? sampleIndex(softmaxRow(S.out.logits.row(T - 1), S.temp), S.dice());
  S.written += V()[id];
  if (S.wroteFrom > T) S.wroteFrom = T;
  if (T < t.ctx) S.ids.push(id);
  else if (t.known) S.final = id;                                                        // a puzzle's last character: written, never read
  else { S.ids.shift(); S.ids.push(id); S.answer = null; S.wroteFrom = Math.max(0, S.wroteFrom - 1); }   // plain text: the window slides along
  S.focus = S.ids.length - 1; refresh();
  return S.final === null;
}

/* ---------- the story: what the chosen part is doing, with this line's numbers ---------- */
const story = ui.story('#story');
function renderStory() {
  if (!S.out) { story.set({ title: 'Nothing to read', body: 'The line is empty. Press <b>new example</b>, or type a few characters.' }); return; }
  const st = stages.find(s => s.id === S.stage), k = stages.indexOf(st), i = S.focus, ch = chAt(i), d = S.arch.d, tr = S.out.trace, t = truthAt(i), ti = t === null ? -1 : V().indexOf(t);
  const head = v => Array.from(v.slice(0, 4), x => fmt(x, 2)).join(', ') + ', …';
  let title = '', body = '', math = '';
  if (st.kind === 'chars') {
    title = 'Characters become numbers';
    body = `The model cannot read. Every character it knows has a number, its <b>token</b>. This task has ${V().length} characters, numbered 0 to ${V().length - 1}. The line above reaches the model as the row of numbers on the right: ${code(ch)} at place ${i} arrives as the number <b>${S.ids[i]}</b>.`;
  } else if (st.kind === 'embed') {
    title = `Each number becomes a row of ${d} numbers`;
    body = `A token number is only a label, so the model swaps it for a row of ${d} numbers that it is free to adjust as it learns: the <b>embedding</b> of ${code(ch)}. ` +
      (tr.pe ? `It adds a second row that depends only on where the character sits, the <b>position embedding</b> of place ${i}. Their sum is what enters the first layer. ` : `Position information is switched off, so nothing tells the model where in the line this character sits. `) +
      `The map lays the whole table out flat. Rows that are alike land close together, so you can watch the model sort its characters, and its places, as it trains.`;
    math = tr.pe ? `x = token[${esc(show(ch))}] + place[${i}]\n  = [${head(tr.te.row(i))}] + [${head(tr.pe.row(i))}]\n  = <em>[${head(tr.stream[0].x.row(i))}]</em>` : `x = token[${esc(show(ch))}] = <em>[${head(tr.te.row(i))}]</em>`;
  } else if (st.kind === 'attn') {
    const H = tr.layers[st.layer].heads[S.head], vis = range(S.ids.length).filter(j => !S.arch.mask || j <= i), top = vis[argmax(vis.map(j => H.att.get(i, j)))], w = H.att.get(i, top), dh = d / S.arch.heads;
    title = `Layer ${st.layer + 1}, attention: ${esc(show(ch))} looks back`;
    body = `Here ${code(ch)} at place ${i} decides which characters to read from. It forms a <b>query</b>, each character it can see offers a <b>key</b>, and the better the two match, the higher that character's <b>score</b>. Softmax turns the scores into weights that add up to 1. Head ${S.head + 1} puts <b>${pct(w)}</b> of its weight on ${code(chAt(top))} at place ${top}${top === i ? ' (itself)' : ''}. It then takes a mix of those characters' <b>values</b>, in the same proportions, and adds it to its own vector. ` +
      (S.arch.mask ? `Places after ${i} are hidden from it, the struck-out corner of the grid, because guessing what comes next is the whole test.` : `The mask is off, so it can read the characters after it, including the very one it is meant to guess.`);
    math = `score(${i} → ${top}) = query · key / √${dh} = <em>${fmt(H.scores.get(i, top), 3)}</em>\nweight = e^score / (the same, summed over the ${vis.length} it can see) = <em>${fmt(w, 3)}</em>`;
  } else if (st.kind === 'mlp') {
    const L = tr.layers[st.layer], a = L.act.row(i), on = a.reduce((s, v) => s + (v > 0.1 ? 1 : 0), 0), add = L.mlpOut.row(i);
    title = `Layer ${st.layer + 1}, MLP: each character thinks alone`;
    body = `Attention moved information between places. This part looks nowhere. It takes the vector of ${code(ch)} at place ${i} by itself, spreads it over ${a.length} <b>neurons</b>, lets through the ones that fire, and adds what they say back to the vector. For this character <b>${on} of ${a.length}</b> neurons are clearly on. In the grid, a column that lights up on some rows and not others is a neuron that has found something to detect.`;
    math = `neurons = GELU(x · W1 + b1)        ${a.length} numbers, <em>${on}</em> above 0.1\nadded   = neurons · W2 + b2        ${d} numbers, length <em>${fmt(la.norm(Array.from(add)), 2)}</em>`;
  } else if (st.kind === 'stream') {
    const first = softmaxRow(S.model.unembed(tr.stream[0].x).row(i)), lastP = S.probs[i];
    title = 'The stream: one vector, added to again and again';
    body = `No part of a transformer overwrites what came before. Each one adds its output to the same running vector, the <b>residual stream</b>. Every row here is the vector of ${code(ch)} at place ${i} after one more part has added its piece. Beside it is what the model would answer if it had to stop there` +
      (ti >= 0 && knowable(i) ? `. The character that really follows is ${code(t)}: its odds go from <b>${pct(first[ti])}</b> at the top to <b>${pct(lastP[ti])}</b> at the bottom.` : '.');
  } else {
    const p = softmaxRow(S.out.logits.row(i), S.temp), p1 = S.probs[i], top = argmax(p);
    title = 'Scores become odds';
    body = `The final vector is compared with every character the model knows, which gives each one a score. Softmax turns the scores into odds that add up to 100%. After ${code(ch)} at place ${i} the favourite is ${code(V()[top])} at <b>${pct(p[top])}</b>. ` +
      (ti < 0 ? `Nothing follows yet: press <b>write one</b> and chance picks the next character by these odds. ` : knowable(i) ? `What really follows is ${code(t)}. At temperature 1 the model gave it ${pct(p1[ti])}, so the loss here is −ln(${fmt(p1[ti], 3)}) = <b>${fmt(-Math.log(Math.max(p1[ti], 1e-12)), 3)}</b>. ` : `What follows, ${code(t)}, was picked at random, so no model could know it. The best any model can do here is share its odds evenly among the letters. `) +
      (Math.abs(S.temp - 1) < 0.01 ? `Temperature 1 uses the odds as they are; lower sharpens them, higher flattens them.` : S.temp < 1 ? `Temperature ${fmt(S.temp, 2)} sharpens the odds toward the favourite.` : `Temperature ${fmt(S.temp, 2)} flattens the odds, so unlikely characters get picked more often.`);
    math = `score[${esc(show(V()[top]))}] = <em>${fmt(S.out.logits.get(i, top), 3)}</em>\nodds = e^(score ÷ ${fmt(S.temp, 2)}) / (the same, summed over all ${V().length} characters) = <em>${fmt(p[top], 3)}</em>`;
  }
  if (anyMuted() && S.baseLoss !== null) {
    const names = [...[...S.mute.heads].map(h => { const [l, hh] = h.split('.'); return `head ${+hh + 1} of layer ${+l + 1}`; }), ...[...S.mute.mlp].map(l => `the MLP of layer ${l + 1}`)].join(', ');
    body += `<br><b>Muted: ${names}.</b> Loss on this line with everything working: ${fmt(S.baseLoss, 3)}. Now: <b>${fmt(S.lineLoss, 3)}</b>.`;
  }
  story.set({ step: `part ${k + 1} of ${stages.length} · place ${i}`, title, body, math });
}

/* ---------- the side panel (training, read-outs) and the band under it (the model's shape, experiments) ---------- */
const side = $('#side'), under = $('#under');
const trainCard = ui.card(side, 'Training');
const transport = new Transport(trainCard, { speed: 30, runLabel: 'train', onStep: trainStep, onReset: () => build({ keepLine: true }) });
const lrSlider = ui.slider(trainCard, { label: 'learning rate', min: 0.0003, max: 0.03, value: S.lr, log: true, format: v => fmt(v, 4), hint: 'how far the weights move on each step', onInput: v => { S.lr = v; if (S.model) S.model.opt.lr = v; } });
const read = ui.readout(ui.card(side, 'How it is doing'), [['steps', 'steps'], ['loss', 'loss'], ['floor', 'lowest possible'], ['right', 'answers right'], ['weights', 'weights']]);
const lossCard = ui.card(side, 'Loss on each batch'), rightCard = ui.card(side, 'Answers right, %');
let chart = null, chartRight = null;
function makeCharts() {
  for (const c of [lossCard, rightCard]) c.textContent = '';
  const a = el('div', 'lab-chart'), b = el('div', 'lab-chart'); b.style.height = '134px'; lossCard.appendChild(a); rightCard.appendChild(b);
  chart = new Chart(a, { series: S.task.floor ? [{ name: 'loss' }, { name: 'lowest possible', dash: [5, 4] }] : [{ name: 'loss' }], xLabel: 'step', yMin: 0 });
  chartRight = new Chart(b, { series: [{ name: S.task.answer ? 'answers right' : 'characters guessed right' }], xLabel: 'step', yMin: 0, yMax: 100 });
  rightCard.previousSibling.firstChild.textContent = S.task.answer ? 'Answers right, %' : 'Characters guessed right, %';
}
const modelCard = ui.card(under, 'The model');
const ctl = {
  layers: ui.seg(modelCard, { label: 'layers', options: [[1, '1'], [2, '2'], [3, '3']], value: S.arch.layers, onChange: v => { S.arch.layers = v; build({ keepLine: true }); } }),
  heads: ui.seg(modelCard, { label: 'attention heads in each layer', options: [[1, '1'], [2, '2'], [4, '4']], value: S.arch.heads, onChange: v => { S.arch.heads = v; build({ keepLine: true }); } }),
  d: ui.seg(modelCard, { label: 'width: numbers in each vector', options: [[16, '16'], [32, '32'], [64, '64']], value: S.arch.d, onChange: v => { S.arch.d = v; build({ keepLine: true }); } }),
  pos: ui.check(modelCard, { label: 'tell it where each character sits (positions)', value: true, onChange: v => { S.arch.pos = v; build({ keepLine: true }); } }),
  mask: ui.check(modelCard, { label: 'hide the characters that come later (mask)', value: true, onChange: v => { S.arch.mask = v; build({ keepLine: true }); } }),
  mlp: ui.check(modelCard, { label: 'give each layer an MLP', value: true, onChange: v => { S.arch.mlp = v; build({ keepLine: true }); } }),
};
modelCard.appendChild(el('div', 'lab-field-hint', 'Changing any of these starts again from fresh random weights.'));
function syncControls() { for (const k of Object.keys(ctl)) ctl[k].set(S.arch[k], true); taskSeg.set(S.task.id, true); lrSlider.set(S.lr, true); }

const taskSeg = ui.seg($('#task'), { options: Object.values(TASKS).map(t => [t.id, t.name]), value: S.task.id, onChange: id => setup({ task: id }) });
const seqBtns = $('#seq-btns');
ui.button(seqBtns, { label: 'new example', onClick: () => { newExample(); refresh(); } });
const askBtn = ui.button(seqBtns, { label: 'let it answer', kind: 'plain', onClick: () => (writer ? stopWriting() : ask()) });
function syncAsk() { askBtn.textContent = writer ? 'stop' : S.task.known ? 'let it answer' : 'let it write'; }
typeEl.addEventListener('input', () => {
  stopWriting();
  const clean = Array.from(typeEl.value.toLowerCase()).filter(ch => V().includes(ch)).slice(0, S.task.ctx).join('');
  if (clean !== typeEl.value) typeEl.value = clean;
  setLine(clean); S.focus = S.ids.length - 1; refresh();
});

// A fresh model for the current task and shape.
function build({ keepLine = false } = {}) {
  transport.pause(); stopWriting();
  const t = S.task;
  S.model = new GPT({ vocab: t.vocab.length, ctx: t.ctx, d: S.arch.d, heads: S.arch.heads, layers: S.arch.layers, mlp: S.arch.mlp, pos: S.arch.pos, mask: S.arch.mask }, rng(S.seed), { lr: S.lr });
  S.feed = rng(S.seed + 100); S.test = batch(t, rng(4242), 30);
  S.mute = { heads: new Set(), mlp: new Set() }; S.head = Math.min(S.head, S.arch.heads - 1); S.lastLoss = null;
  if (!keepLine || !S.ids.length) newExample();
  stages = makeStages(); if (!stages.some(s => s.id === S.stage)) S.stage = 'attn0';
  makeCharts(); renderMap(); mountView(); measure(); transport.rearm(); refresh();
}
// Switch task and/or shape (used by the task buttons and the experiments).
function setup({ task = S.task.id, arch = {}, stage = null, train = false } = {}) {
  const changed = task !== S.task.id;
  S.task = TASKS[task]; S.arch = { ...S.task.preset, ...ON, ...arch }; S.lr = S.task.lr || 0.003; S.seed = S.task.seed || 1;
  delete S.arch.lr;
  if (stage) S.stage = stage;
  $('#task-what').textContent = S.task.what;
  typeEl.maxLength = S.task.ctx; typeEl.placeholder = S.task.known ? `your own, from: ${S.task.vocab}` : 'your own: letters, spaces, full stops';
  syncControls(); syncAsk(); build({ keepLine: !changed });
  if (train) transport.run();
}
function measure() { const e = evaluate(S.model, S.test); S.right = e.right; if (S.lastLoss === null) S.lastLoss = e.loss; }
function trainStep() {
  const { loss } = S.model.trainBatch(batch(S.task, S.feed, S.task.batch || 32));
  S.lastLoss = loss;
  if (S.model.steps % 10 === 0) measure();
  S.task.floor ? chart.push(loss, S.task.floor) : chart.push(loss);
  chartRight.push(100 * S.right);
  refresh();
  return false;                       // training has no end: it stops when you pause it
}
function renderRead() {
  const low = S.task.floor && S.lastLoss < S.task.floor - 0.05;
  read.set('steps', String(S.model.steps));
  read.set('loss', S.lastLoss === null ? '—' : fmt(S.lastLoss, 3), true);
  read.set('floor', S.task.floor ? fmt(S.task.floor, 3) + (low ? ' (beaten: it can see the answer)' : '') : 'not known', low);
  read.set('right', S.right === null ? '—' : pct(S.right));
  read.set('weights', S.model.paramCount.toLocaleString('en-US'));
}
function refresh() { compute(); renderSeq(); if (view) view.update(); renderStory(); renderRead(); }

// The mean loss on the test lines' answers with some parts muted: how much the model leans on those parts.
function lossMuted(mute) {
  let s = 0, n = 0;
  for (const ex of S.test) { const { loss } = S.model.forward(ex.ids, { targets: ex.targets, mute }); ex.targets.forEach((_, i) => { if (ex.answer && !ex.answer[i]) return; s += loss.losses[i]; n++; }); }
  return s / n;
}
ui.tries(ui.card(under, 'Try this'), [
  { title: 'Watch attention find its target', text: 'Before training the grid is an even smear. Train, and watch a head lock onto the letter six places back.', run: () => setup({ task: 'repeat', stage: 'attn0', train: true }) },
  { title: 'Take away the sense of place', text: 'With positions off it cannot tell which earlier letter is the one six back. Answers right stalls far below 100%.', run: () => setup({ task: 'repeat', arch: { pos: false }, stage: 'attn0', train: true }) },
  { title: 'Let it see the future', text: 'With the mask off, the loss drops below the lowest possible: it is reading the answer. Then press let it answer and see what it writes with no answer to read.', run: () => setup({ task: 'repeat', arch: { mask: false }, stage: 'attn0', train: true }) },
  { title: 'A puzzle one layer cannot do', text: 'Look up needs two hops: find the letter, then read the digit after it. One layer stalls. Then set layers to 2 and train again.', run: () => setup({ task: 'lookup', arch: { layers: 1 }, stage: 'attn0', train: true }) },
  { title: 'Mute the part that matters most', text: 'Train first. This finds the head whose silence hurts the answers most, mutes it, and shows what the loss becomes.', run: () => {
    transport.pause(); let worst = null;
    for (let l = 0; l < S.arch.layers; l++) for (let h = 0; h < S.arch.heads; h++) { const loss = lossMuted({ heads: new Set([l + '.' + h]), mlp: new Set() }); if (!worst || loss > worst.loss) worst = { l, h, loss }; }
    S.mute = { heads: new Set([worst.l + '.' + worst.h]), mlp: new Set() }; S.head = worst.h; S.stage = 'attn' + worst.l;
    if (!S.answer) newExample();
    syncMap(); mountView(); refresh();
  } },
]);

setup();
// for tests and for the curious: the live state, from the console
window.tf = { S, transport, refresh, setup };
