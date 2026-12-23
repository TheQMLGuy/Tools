// Drawing shared by the worked examples: trees, bar rows, a small "value after each step" inset.
// Everything here draws in canvas pixels on p.g (the kit's Plot gives the context, its size and the theme),
// and takes its colours from the kit (`k`), so it follows the theme switch.

/** Text in canvas pixels. o: size, weight, align, base, color, mono, max (px: longer text is cut with an ellipsis). */
export function txt(p, k, str, x, y, o = {}) {
  const g = p.g;
  g.font = `${o.weight || 600} ${o.size || 12}px ${k.theme.c(o.mono ? '--font-mono' : '--font-sans')}`;
  g.textAlign = o.align || 'left'; g.textBaseline = o.base || 'middle';
  let s = String(str);
  if (o.max && g.measureText(s).width > o.max) { while (s.length > 1 && g.measureText(s + '…').width > o.max) s = s.slice(0, -1); s += '…'; }
  g.fillStyle = o.color || k.theme.c('--ink');
  g.fillText(s, x, y);
  return g.measureText(s).width;
}
export function box(p, x, y, w, h, { fill, stroke, width = 1.5, dash = [], r = 5 } = {}) {
  const g = p.g;
  g.beginPath(); g.roundRect(x, y, w, h, r);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]); }
}
export function seg(p, x1, y1, x2, y2, color, width = 1.5, dash = []) {
  const g = p.g; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]);
}

/** Class counts as small coloured squares with the number beside each: ■9 ■5. Centred on (cx, y). */
export function pips(p, k, counts, cx, y, size = 11) {
  const g = p.g, shown = counts.map((c, i) => [c, i]).filter(([c]) => c > 0);
  g.font = `600 ${size}px ${k.theme.c('--font-mono')}`;
  const widths = shown.map(([c]) => 9 + 3 + g.measureText(String(c)).width), gap = 7;
  let x = cx - (widths.reduce((s, w) => s + w, 0) + gap * (shown.length - 1)) / 2;
  shown.forEach(([c, i], j) => {
    g.fillStyle = k.theme.series(i); g.fillRect(x, y - 4.5, 9, 9);
    txt(p, k, c, x + 12, y + 0.5, { size, mono: true, color: k.theme.c('--ink') });
    x += widths[j] + gap;
  });
}

/* ---------- trees ---------- */
// A node is { id, counts, kind: 'todo' | 'split' | 'leaf', label, pred, kids: [{ edge, node }] }.
const leavesOf = n => (n.kids && n.kids.length ? n.kids.reduce((s, c) => s + leavesOf(c.node), 0) : 1);
const depthOf = n => (n.kids && n.kids.length ? 1 + Math.max(...n.kids.map(c => depthOf(c.node))) : 0);

/** Lay a tree out inside a rectangle: every leaf gets its own column, a parent sits over the middle of its children. */
export function layoutTree(root, r) {
  const nLeaves = leavesOf(root), depth = depthOf(root), slot = r.w / nLeaves;
  const bw = Math.max(34, Math.min(124, slot - 8)), bh = 42;
  const rowGap = depth ? Math.min(92, (r.h - bh) / depth) : 0;
  let next = 0; const out = [];
  (function place(n, d, parent, edge) {
    let x;
    const item = { n, d, parent, edge, w: bw, h: bh };
    out.push(item);
    if (n.kids && n.kids.length) { const xs = n.kids.map(c => place(c.node, d + 1, item, c.edge)); x = (xs[0] + xs[xs.length - 1]) / 2; }
    else x = r.x + (next++ + 0.5) * slot;
    item.x = x; item.y = r.y + d * rowGap + bh / 2;
    return x;
  })(root, 0, null, null);
  return out;
}

/** Draw a tree. o.focus is the id of the node being worked on, o.path the ids a query passes through, o.classes the class names. */
export function drawTree(p, k, root, r, o = {}) {
  const T = k.theme, items = layoutTree(root, r), path = new Set(o.path || []);
  for (const it of items) if (it.parent) {
    const on = path.has(it.n.id) && path.has(it.parent.n.id);
    seg(p, it.parent.x, it.parent.y + it.h / 2, it.x, it.y - it.h / 2, on ? T.c('--gilt-ink') : T.c('--ink-faint'), on ? 3 : 1.5);
  }
  for (const it of items) if (it.parent) {
    const mx = (it.parent.x + it.x) / 2, my = (it.parent.y + it.h / 2 + it.y - it.h / 2) / 2, g = p.g;
    g.font = `600 11px ${T.c('--font-sans')}`;
    const w = Math.min(g.measureText(it.edge).width, it.w + 6) + 8;
    g.fillStyle = T.c('--plot-ground'); g.fillRect(mx - w / 2, my - 8, w, 16);
    txt(p, k, it.edge, mx, my, { size: 11, align: 'center', color: T.c('--ink-muted'), max: it.w + 6 });
  }
  for (const it of items) {
    const n = it.n, x = it.x - it.w / 2, y = it.y - it.h / 2, focus = n.id === o.focus, onPath = path.has(n.id);
    const cls = n.kind === 'leaf' ? T.series(n.pred) : null;
    box(p, x, y, it.w, it.h, {
      fill: cls ? k.alpha(cls, 0.24) : T.c('--ground-raised'),
      stroke: focus || onPath ? T.c('--gilt') : cls || (n.kind === 'todo' ? T.c('--ink-faint') : T.c('--ink-muted')),
      width: focus || onPath ? 3 : 1.5, dash: n.kind === 'todo' && !focus ? [4, 3] : [],
    });
    const head = n.kind === 'leaf' ? o.classes[n.pred] : n.kind === 'split' ? n.label + '?' : 'not split yet';
    txt(p, k, head, it.x, it.y - 9, { size: it.w < 70 ? 10.5 : 12, weight: 720, align: 'center', max: it.w - 8, color: n.kind === 'todo' ? T.c('--ink-muted') : T.c('--ink') });
    if (it.w >= 58) pips(p, k, n.counts, it.x, it.y + 10, it.w < 84 ? 10 : 11);
    else txt(p, k, n.counts.join('·'), it.x, it.y + 10, { size: 10, mono: true, align: 'center', color: T.c('--ink-muted') });
  }
  return items;
}

/** A tree as a small sign: a ring for a question, a filled square for an answer. For a row of trees in a forest. */
export function drawMiniTree(p, k, root, r) {
  const T = k.theme, items = layoutTree(root, { x: r.x + 4, y: r.y + 2, w: r.w - 8, h: r.h - 4 });
  const depth = Math.max(1, ...items.map(it => it.d)), yOf = it => r.y + 8 + it.d * Math.min(20, (r.h - 16) / depth);
  for (const it of items) if (it.parent) seg(p, it.parent.x, yOf(it.parent), it.x, yOf(it), T.c('--ink-faint'), 1);
  for (const it of items) {
    const g = p.g, y = yOf(it);
    if (it.n.kind === 'leaf') { g.fillStyle = T.series(it.n.pred); g.fillRect(it.x - 4, y - 4, 8, 8); }
    else { g.beginPath(); g.arc(it.x, y, 4, 0, 7); g.fillStyle = T.c('--plot-ground'); g.fill(); g.strokeStyle = T.c('--ink-muted'); g.lineWidth = 1.5; g.stroke(); }
  }
}

/** Rows of labelled bars: [{ label, value, text, best, color }]. Values are drawn against `max`. */
export function barRows(p, k, rows, r, { max = 1, title = '', labelW = 96 } = {}) {
  const T = k.theme, rh = Math.min(20, (r.h - (title ? 16 : 0)) / Math.max(1, rows.length));
  let y = r.y;
  if (title) { txt(p, k, title.toUpperCase(), r.x, y + 6, { size: 10.5, weight: 720, color: T.c('--ink-muted') }); y += 16; }
  const bx = r.x + labelW, bw = Math.max(20, r.w - labelW - 58);
  rows.forEach((row, i) => {
    const cy = y + i * rh + rh / 2, w = Math.max(0, Math.min(1, row.value / (max || 1))) * bw;
    txt(p, k, row.label, r.x, cy, { size: 11.5, weight: row.best ? 760 : 600, max: labelW - 8, color: row.best ? T.c('--ink') : T.c('--ink-muted') });
    p.g.fillStyle = T.c('--plot-grid'); p.g.fillRect(bx, cy - rh / 2 + 3, bw, rh - 6);
    p.g.fillStyle = row.color || (row.best ? T.c('--gilt') : T.c('--ink-faint')); p.g.fillRect(bx, cy - rh / 2 + 3, Math.max(w, row.value > 0 ? 1.5 : 0), rh - 6);
    txt(p, k, row.text, bx + bw + 8, cy, { size: 11.5, mono: true, weight: row.best ? 760 : 560 });
  });
}

/** A small chart in the bottom right corner (where these tables leave the plot empty): one value per step so far (a loss going down, usually). */
export function inset(p, k, values, label) {
  const T = k.theme, vals = values.filter(Number.isFinite);
  if (vals.length < 2) return;
  const r = p.rect, w = Math.min(170, Math.max(150, r.W * 0.34)), h = 74, x = r.L + r.W - w - 8, y = r.T + r.H - h - 8, g = p.g;
  box(p, x, y, w, h, { fill: k.alpha(T.c('--plot-ground'), 0.9), stroke: T.c('--ink-faint'), width: 1, r: 4 });
  txt(p, k, label, x + 7, y + 10, { size: 10.5, weight: 700, color: T.c('--ink-muted') });
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const X = i => x + 8 + (w - 16) * i / (values.length - 1), Y = v => y + h - 8 - (h - 30) * (Math.min(Math.max(v, lo), hi) - lo) / span;
  g.beginPath(); let pen = false;
  values.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } pen ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)); pen = true; });
  g.strokeStyle = T.c('--gilt-ink'); g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
  const last = values.length - 1;
  if (Number.isFinite(values[last])) { g.beginPath(); g.arc(X(last), Y(values[last]), 3, 0, 7); g.fillStyle = T.c('--gilt-ink'); g.fill(); }
}

/** A message in the middle of an empty picture. */
export function note(p, k, str) {
  txt(p, k, str, p.w / 2, p.h / 2, { size: 13, align: 'center', color: k.theme.c('--ink-muted') });
}
