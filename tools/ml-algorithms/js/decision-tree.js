// A decision tree (CART) grown one cut at a time. Every cut is found on the page: for the box being cut, the spot halfway
// between each pair of neighbouring points is scored by the weighted impurity of its two sides, and the lowest score wins.
// Boxes are cut in the order they were made (breadth first), so the tree fills in level by level.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha, clamp } from '../../../lab/lab.js';

const NAMES = ['blue', 'orange', 'teal'], FEAT = ['x₁', 'x₂'], SIDES = [['left', 'right'], ['below', 'above']];
const BIG = 1e3;   // the first box is the whole plane
const featColor = f => theme.series(f ? 6 : 4);   // cuts across x₁ and across x₂ get their own colours, away from the class colours
const S = { seed: 3, kind: 'moons', pts: [], test: [], crit: 'gini', maxDepth: 4, minLeaf: 1, minGain: 0, step: 0, cuts: 0, cls: 0, showTest: true, my: { on: true, f: 0, t: null }, sel: null, state: 'ready' };
let T = { root: null, nodes: [], queue: [] };

/* ---------- the math ---------- */
// How mixed a box is. Gini: the chance two points drawn from it differ in colour. Entropy: bits still needed to learn a point's colour.
function impurity(counts, n) {
  if (!n) return 0;
  let s = 0;
  if (S.crit === 'gini') { for (const c of counts) s += (c / n) ** 2; return 1 - s; }
  for (const c of counts) if (c) s -= (c / n) * Math.log2(c / n);
  return s;
}
function makeNode(idx, depth, box) {
  const counts = [0, 0, 0]; for (const i of idx) counts[S.pts[i].label]++;
  const n = idx.length, node = { id: T.nodes.length, depth, idx, n, counts, imp: impurity(counts, n), answer: counts.indexOf(Math.max(...counts)), box, split: null, left: null, right: null, tx: 0.5 };
  // a box is finished before it is ever scored if it is empty, one colour, as deep as allowed, or too small to share out
  node.why = !n ? 'empty' : node.imp === 0 ? 'pure' : depth >= S.maxDepth ? 'depth' : n < 2 * S.minLeaf ? 'small' : '';
  T.nodes.push(node); if (!node.why) T.queue.push(node);
  return node;
}
// The two sides a cut would make, and its score: the impurity of each side weighted by its share of the points.
function cutAt(node, f, t) {
  const key = f ? 'y' : 'x', l = [0, 0, 0], r = [0, 0, 0];
  for (const i of node.idx) (S.pts[i][key] < t ? l : r)[S.pts[i].label]++;
  const nl = l[0] + l[1] + l[2], nr = node.n - nl, il = impurity(l, nl), ir = impurity(r, nr), after = (nl * il + nr * ir) / node.n;
  return { f, t, l, r, nl, nr, il, ir, after, gain: node.imp - after, ok: nl >= S.minLeaf && nr >= S.minLeaf };
}
// Score every cut that could matter: halfway between each pair of neighbouring values, across x₁ and across x₂.
function scan(node) {
  const curves = [[], []]; let best = null;
  for (const f of [0, 1]) {
    const vals = [...new Set(node.idx.map(i => S.pts[i][f ? 'y' : 'x']))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < vals.length; i++) {
      const c = cutAt(node, f, (vals[i] + vals[i + 1]) / 2);
      curves[f].push(c);
      if (c.ok && (!best || c.gain > best.gain + 1e-12)) best = c;     // a tie goes to the first one found
    }
  }
  return { curves, best, tried: curves[0].length + curves[1].length };
}
function applyCut(node, c, mine) {
  const key = c.f ? 'y' : 'x', lb = { ...node.box }, rb = { ...node.box };
  if (c.f === 0) { lb.x1 = c.t; rb.x0 = c.t; } else { lb.y1 = c.t; rb.y0 = c.t; }
  node.split = { f: c.f, t: c.t, gain: c.gain, after: c.after, mine };
  node.left = makeNode(node.idx.filter(i => S.pts[i][key] < c.t), node.depth + 1, lb);
  node.right = makeNode(node.idx.filter(i => S.pts[i][key] >= c.t), node.depth + 1, rb);
}
// One step of the algorithm: take the next unfinished box, score every cut, and make the best one if it gains enough.
function advance(forced) {
  const node = T.queue.shift(), sc = scan(node), c = forced || sc.best;
  const made = !!forced || (!!c && c.gain > Math.max(S.minGain, 1e-12));
  if (made) { applyCut(node, c, !!forced); S.cuts++; } else node.why = 'nogain';
  S.step++; S.sel = null; S.my.t = null;
  if (made) pushChart();
  return { node, sc, c, made };
}
function leafAt(x, y) { let n = T.root; while (n.split) n = (n.split.f ? y : x) < n.split.t ? n.left : n.right; return n; }
const right = pts => pts.filter(q => leafAt(q.x, q.y).answer === q.label).length;

/* ---------- page ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');

const transport = new Transport(ui.card(side, 'Grow the tree'), { speed: 2.5, stepLabel: 'step', onStep: () => { if (!T.queue.length) return true; tell(advance()); return !T.queue.length; }, onReset: () => start('Back to one box.') });
const depthSlider = ui.slider(transport.el.parentElement, {
  label: 'deepest it may grow', min: 1, max: 10, step: 1, value: S.maxDepth, format: v => `${v} cut${v > 1 ? 's' : ''} deep`,
  onInput: v => { S.maxDepth = v; rebuild('The depth limit changed, so the tree was grown again from the top.'); },
});

const read = ui.readout(ui.card(side, 'The tree right now'), [['leaves', 'boxes'], ['depth', 'deepest box'], ['train', 'training points right'], ['test', 'unseen points right'], ['imp', 'impurity left'], ['next', 'next to cut']]);

const myCard = ui.card(side, 'Your own cut');
const mySeg = ui.seg(myCard, { options: [['off', 'hide'], [0, 'across x₁'], [1, 'across x₂']], value: 0, onChange: v => { S.my.on = v !== 'off'; if (S.my.on) { S.my.f = v; S.my.t = null; } refreshMine(); } });
const myRead = ui.readout(myCard, [['cut', 'your cut'], ['gain', 'its gain'], ['best', 'best gain here']]);
ui.button(ui.row(myCard), { label: 'cut here', onClick: cutMine });

const chartCard = ui.card(side, 'Share of points it gets right');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'training points' }, { name: 'unseen points' }], xLabel: 'cuts made', yMax: 1 });
// the two lines are not classes, so they stay out of the class colours
const tint = () => { chart.o.series[0].color = theme.c('--ink'); chart.o.series[1].color = theme.c('--gilt-ink'); chart.request(); };
tint(); theme.onChange(tint);
const pushChart = () => chart.push(S.pts.length ? right(S.pts) / S.pts.length : NaN, S.test.length ? right(S.test) / S.test.length : NaN);

const stopCard = ui.card(side, 'When to stop cutting');
const leafSlider = ui.slider(stopCard, { label: 'fewest points in a box', min: 1, max: 20, step: 1, value: S.minLeaf, format: v => String(v), onInput: v => { S.minLeaf = v; rebuild('The smallest box allowed changed, so the tree was grown again from the top.'); } });
const gainSlider = ui.slider(stopCard, { label: 'smallest gain worth a cut', min: 0, max: 0.2, step: 0.01, value: S.minGain, format: v => fmt(v, 3), onInput: v => { S.minGain = v; rebuild('The smallest gain worth a cut changed, so the tree was grown again from the top.'); } });
ui.seg(stopCard, { label: 'how "mixed" is measured', options: [['gini', 'gini'], ['entropy', 'entropy']], value: S.crit, onChange: v => { S.crit = v; rebuild(`Boxes are now scored by ${v}, so the tree was grown again from the top.`); } });

const dataCard = ui.card(side, 'Data');
const kindSeg = ui.seg(dataCard, { label: 'shape', options: [['moons', 'two moons'], ['blobs', 'three blobs'], ['noisy', 'stray labels'], ['slant', 'slanted border'], ['xor', 'four corners']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
ui.seg(dataCard, { label: 'a click adds', options: [[0, 'blue'], [1, 'orange'], [2, 'teal']], value: S.cls, onChange: v => { S.cls = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; S.test = []; start(); } });
ui.check(dataCard, { label: 'show the unseen points (hollow)', value: S.showTest, onChange: v => { S.showTest = v; plane.request(); } });
ui.legend(dataCard, [['cuts across x₁', () => featColor(0), 'line'], ['cuts across x₂', () => featColor(1), 'line'], ['your cut', () => theme.c('--gilt-ink'), 'line']]);

// The experiments sit below the fold on a small screen, so each one brings the pictures back into view.
const showStage = () => window.scrollTo({ top: innerWidth > 1020 ? 0 : document.querySelector('.lab-stage').getBoundingClientRect().top + scrollY - 64, behavior: 'smooth' });
function setup(kind, { depth = 4, leaf = 1, gain = 0, seed = 0 } = {}) {
  S.kind = kind; kindSeg.set(kind, true); if (seed) S.seed = seed;
  S.maxDepth = depth; depthSlider.set(depth, true); S.minLeaf = leaf; leafSlider.set(leaf, true); S.minGain = gain; gainSlider.set(gain, true);
  newData();
}
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Grow it all the way', text: 'Two clouds where one point in five carries the wrong colour. Ten cuts deep, the tree walls off every stray: all training points right, and fewer unseen points right than a tree two cuts deep.', run: () => { setup('noisy', { depth: 10, seed: 3 }); transport.speed = 8; transport.run(); } },
  { title: 'A slanted border', text: 'Every cut runs straight along an axis, so a slanted border has to be built as a staircase.', run: () => { setup('slant', { depth: 6 }); transport.run(); } },
  { title: 'A cut that looks useless', text: 'On four corners no first cut gains much, though it opens up two easy ones. Ask for a gain of 0.1 and the tree refuses to start. Then slide that back to 0.', run: () => { setup('xor', { depth: 3, gain: 0.1 }); transport.run(); } },
  { title: 'Pick the cuts yourself', text: 'Drag the gold handle, watch its gain, and press "cut here". Can you beat the best gain?', run: () => { setup('blobs', { depth: 4 }); S.my.on = true; S.my.f = 0; mySeg.set(0, true); story.set({ step: 'your turn', title: 'Cut the box yourself', body: 'Drag the gold handle across the left picture. The gold dot on the curve shows the score of your cut; the panel shows its gain beside the best gain any cut can reach. Press <b>cut here</b> to make your cut, then do the same in the next box.' }); } },
].map(t => ({ ...t, run: () => { t.run(); showStage(); } })));

/* ---------- words for the story ---------- */
const pl = n => `${n} point${n === 1 ? '' : 's'}`;
const ct = counts => { const parts = counts.map((c, k) => (c ? `${c} ${NAMES[k]}` : '')).filter(Boolean); return parts.length === 1 ? 'all ' + parts[0].replace(/^\d+ /, '') : parts.join(', '); };
function impText(counts, n) {
  const live = counts.filter(c => c > 0);
  return (S.crit === 'gini' ? '1 − ' + live.map(c => `(${c}/${n})²`).join(' − ') : live.map(c => `−(${c}/${n})·log₂(${c}/${n})`).join(' ')) + ` = ${fmt(impurity(counts, n))}`;
}
const childText = (n, where) => `The ${where} side ` + (n.why === 'pure' ? `is all ${NAMES[n.answer]}, so it is finished.` : n.why === 'depth' ? `is still mixed but as deep as the tree may go, so it stops and answers ${NAMES[n.answer]}.` : n.why === 'small' ? `is too small to share out again, so it stops and answers ${NAMES[n.answer]}.` : 'is still mixed and waits its turn.');
function finishText() {
  const n = S.pts.length, m = S.test.length, a = right(S.pts), b = right(S.test), boxes = T.nodes.filter(q => !q.split).length;
  return `Nothing is left to cut. The tree has <b>${boxes}</b> boxes and gets <b>${a} of ${n}</b> training points right` + (m ? ` and <b>${b} of ${m}</b> unseen points right.` : '.') +
    (m && a / n - b / m > 0.08 ? ' It knows these particular points better than it knows the pattern behind them: that gap is <b>overfitting</b>.' : '');
}
// Say what a step did, with its arithmetic.
function tell({ node, sc, c, made }, mine, note) {
  const done = !T.queue.length, word = S.crit;
  S.state = done ? 'done' : 'growing';
  let title, body, math = '';
  if (!made) {
    title = `Box ${node.id} is left whole`;
    body = `It holds ${pl(node.n)} (${ct(node.counts)}). ` + (c
      ? `The tree scored all ${sc.tried} possible cuts. The best, ${FEAT[c.f]} = ${fmt(c.t, 2)}, would gain only <b>${fmt(c.gain)}</b>, and a cut has to gain more than ${fmt(S.minGain, 3)}.`
      : `No cut leaves at least ${S.minLeaf} points on both sides.`) + ` So it stays as it is and answers ${NAMES[node.answer]}.`;
  } else {
    const [a, b] = SIDES[c.f];
    title = `${mine ? 'You cut' : 'Cut'} box ${node.id} at ${FEAT[c.f]} = ${fmt(c.t, 2)}`;
    body = (mine
      ? `Your cut puts ${pl(c.nl)} ${a} (${ct(c.l)}) and ${c.nr} ${b} (${ct(c.r)}), a gain of <b>${fmt(c.gain)}</b>.` + (sc.best ? ` The best cut on offer was ${FEAT[sc.best.f]} = ${fmt(sc.best.t, 2)}, gaining ${fmt(sc.best.gain)}.` : '')
      : `This box held ${pl(node.n)} (${ct(node.counts)}). The tree scored all <b>${sc.tried}</b> places a cut could go, ${sc.curves[0].length} across x₁ and ${sc.curves[1].length} across x₂, and took the one that leaves the two sides least mixed: ${pl(c.nl)} ${a} (${ct(c.l)}) and ${c.nr} ${b} (${ct(c.r)}).`) +
      ` ${childText(node.left, a)} ${childText(node.right, b)}`;
    math =
      `before  ${word} = ${impText(node.counts, node.n)}\n` +
      `${a.padEnd(7)} ${word} = ${impText(c.l, c.nl)}\n` +
      `${b.padEnd(7)} ${word} = ${impText(c.r, c.nr)}\n` +
      `after   ${c.nl}/${node.n} × ${fmt(c.il)} + ${c.nr}/${node.n} × ${fmt(c.ir)} = <em>${fmt(c.after)}</em>\n` +
      `gain    ${fmt(node.imp)} − ${fmt(c.after)} = <em>${fmt(c.gain)}</em>`;
  }
  if (note) body = note + ' Its latest step: ' + body.charAt(0).toLowerCase() + body.slice(1);
  if (done) body += ' ' + finishText();
  story.set({ step: `step ${S.step}` + (done ? ' · finished' : ''), title, body, math });
  refresh();
}

/* ---------- left: the plane, cut into boxes ---------- */
const handle = { x: 0, y: 0 };
// Your cut starts in the middle of the points of the box that is next in line.
function myT(node) {
  if (S.my.t === null) { const vals = node.idx.map(i => S.pts[i][S.my.f ? 'y' : 'x']); S.my.t = (Math.min(...vals) + Math.max(...vals)) / 2; }
  return S.my.t;
}
const inView = (b, v) => [Math.max(b.x0, v.x[0]), Math.max(b.y0, v.y[0]), Math.min(b.x1, v.x[1]), Math.min(b.y1, v.y[1])];
const shown = () => (S.sel !== null && T.nodes[S.sel]) || T.queue[0] || T.root;   // the box whose scores are on display
const plane = new Plot('#plane', {
  x: [-4.2, 4.2], y: [-4.2, 4.2], equal: true, xLabel: 'x₁', yLabel: 'x₂', title: 'the boxes',
  draw(p) {
    if (!T.root) return;
    const v = p.view, ink = theme.c('--ink'), kinds = Math.max(2, T.root.counts.filter(c => c).length), cur = T.queue[0], sel = shown();
    for (const n of T.nodes) if (!n.split && n.n) {                    // each box in its majority colour, stronger the purer it is
      const [x0, y0, x1, y1] = inView(n.box, v), share = n.counts[n.answer] / n.n;
      p.rect2(x0, y0, x1, y1, { fill: alpha(theme.series(n.answer), 0.06 + 0.3 * Math.max(0, share - 1 / kinds) / (1 - 1 / kinds)) });
    }
    for (const n of T.nodes) if (n.split) {
      const [x0, y0, x1, y1] = inView(n.box, v), o = { color: ink, width: Math.max(1.2, 3 - n.depth * 0.45) };
      if (n.split.f === 0) p.line(n.split.t, y0, n.split.t, y1, o); else p.line(x0, n.split.t, x1, n.split.t, o);
    }
    if (sel && sel !== cur && sel !== T.root) { const [x0, y0, x1, y1] = inView(sel.box, v); p.rect2(x0, y0, x1, y1, { color: ink, width: 2, dash: [2, 4] }); }
    if (cur) {
      const [x0, y0, x1, y1] = inView(cur.box, v);
      if (cur !== T.root) p.rect2(x0, y0, x1, y1, { color: theme.c('--gilt'), width: 2.5, dash: [7, 5] });
      if (S.my.on) { const t = myT(cur), o = { color: theme.c('--gilt'), width: 2.5 }; if (S.my.f === 0) p.line(t, y0, t, y1, o); else p.line(x0, t, x1, t, o); }
    }
    if (S.showTest) p.dots(S.test, { r: 3.6, fill: false, alpha: 0.8 });
    p.dots(S.pts, { r: 5 });
    for (const h of myHandle()) p.dot(h.x, h.y, { color: theme.c('--gilt'), r: 8, ringColor: ink });
  },
});
function myHandle() {
  const node = T.queue[0];
  if (!node || !S.my.on || !plane.view) return [];
  const [x0, y0, x1, y1] = inView(node.box, plane.view), t = myT(node);
  handle.x = S.my.f ? (x0 + x1) / 2 : t; handle.y = S.my.f ? t : (y0 + y1) / 2;
  return [handle];
}
plane.draggable(myHandle, {
  radius: 18,
  onDrag(_, __, at) { const b = T.queue[0].box; S.my.t = S.my.f ? clamp(at.y, b.y0, b.y1) : clamp(at.x, b.x0, b.x1); refreshMine(); },
});
plane.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; rebuild('The points changed, so the tree was grown again from the top.'); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); rebuild('A point was removed, so the tree was grown again from the top.'); } },
});
plane.on('click', at => { S.pts.push({ x: at.x, y: at.y, label: S.cls }); rebuild('A point was added, so the tree was grown again from the top.'); });
plane.on('move', at => { if (!T.root.n) return; const n = leafAt(at.x, at.y); plane.tip(`box ${n.id} answers ${NAMES[n.answer]}\n${ct(n.counts)}`, at.x, at.y); });
plane.on('leave', () => plane.tip(null));

/* ---------- top right: the tree as a diagram ---------- */
// Leaves are spread evenly left to right; every other box sits midway above its two children.
function layoutTree() {
  const leaves = [];
  (function walk(n) { if (n.split) { walk(n.left); walk(n.right); n.tx = (n.left.tx + n.right.tx) / 2; } else { n.tx = leaves.length; leaves.push(n); } })(T.root);
  for (const n of T.nodes) n.tx = (n.tx + 0.5) / leaves.length;
}
const treePlot = new Plot('#tree', {
  x: [0, 1], y: [-1.55, 0.55], axes: false, grid: false, pad: [34, 10, 10, 10], title: 'the tree: left branch is "yes"',
  draw(p) {
    if (!T.root) return;
    const ux = 1 / p.sx, uy = 1 / p.sy, ink = theme.c('--ink'), cur = T.queue[0], sel = shown();
    const leaves = T.nodes.filter(n => !n.split).length, deep = Math.max(1, ...T.nodes.map(n => n.depth));
    const bw = clamp(p.rect.W / leaves - 8, 4, 72), gap = p.rect.H / (deep + 1.1), bh = clamp(gap * 0.34, 4, 16), words = bw >= 48 && gap >= 38;
    for (const n of T.nodes) if (n.split) for (const ch of [n.left, n.right]) p.line(n.tx, -n.depth, ch.tx, -ch.depth, { color: theme.c('--ink-faint'), width: 1.2 });
    for (const n of T.nodes) {
      const x0 = n.tx - bw / 2 * ux, y0 = -n.depth - bh / 2 * uy, y1 = -n.depth + bh / 2 * uy; let x = x0;
      n.counts.forEach((c, k) => { if (c) { const w = bw * ux * c / n.n; p.rect2(x, y0, x + w, y1, { fill: theme.series(k) }); x += w; } });   // the box's points, by colour
      if (n === cur) p.rect2(x0, y0, x0 + bw * ux, y1, { color: theme.c('--gilt'), width: 3 });
      else p.rect2(x0, y0, x0 + bw * ux, y1, { color: n === sel ? ink : theme.c('--plot-ring'), width: n === sel ? 2.5 : 1 });
      if (!words) continue;
      const o = { align: 'center', size: 11, mono: true, color: theme.c('--ink-muted') };
      if (n.split) p.text(n.tx, -n.depth, `${FEAT[n.split.f]} < ${fmt(n.split.t, 2)}`, { ...o, dy: -(bh / 2 + 9), bg: true });
      else p.text(n.tx, -n.depth, String(n.n), { ...o, dy: bh / 2 + 9 });
    }
  },
});
function nodeNear(at) {
  const q = treePlot.px(at.x, at.y); let best = null, d = 26;
  for (const n of T.nodes) { const a = treePlot.px(n.tx, -n.depth), dist = Math.hypot(a[0] - q[0], a[1] - q[1]); if (dist < d) { d = dist; best = n; } }
  return best;
}
treePlot.on('click', at => { const n = nodeNear(at); S.sel = n ? n.id : null; refresh(); });
treePlot.on('move', at => { const n = nodeNear(at); if (n) treePlot.tip(`box ${n.id}: ${n.n} points\n${ct(n.counts)}\n${S.crit} ${fmt(n.imp)}` + (n.split ? `\ncut at ${FEAT[n.split.f]} = ${fmt(n.split.t, 2)}` : `\nanswers ${NAMES[n.answer]}`), n.tx, -n.depth); else treePlot.tip(null); });
treePlot.on('leave', () => treePlot.tip(null));

/* ---------- bottom right: the score of every possible cut of one box ---------- */
const scanPlot = new Plot('#scan', {
  x: [-5, 5], y: [0, 0.55], xLabel: 'where the cut goes', yLabel: 'impurity after', title: 'every possible cut',
  draw(p) {
    const n = shown(), v = p.view, muted = theme.c('--ink-muted');
    if (!n || !n.n) { p.text(0, (v.y[0] + v.y[1]) / 2, 'no points yet', { align: 'center', color: muted }); return; }
    if (n.imp === 0) { p.text(0, (v.y[0] + v.y[1]) / 2, `box ${n.id} is all ${NAMES[n.answer]}: nothing to cut`, { align: 'center', color: muted }); return; }
    const sc = scan(n);
    p.line(v.x[0], n.imp, v.x[1], n.imp, { color: muted, width: 1.2, dash: [5, 4] });
    p.text(v.x[0], n.imp, `uncut: ${fmt(n.imp)}`, { dx: 8, dy: 10, size: 11, color: muted, bg: true, mono: true });
    sc.curves.forEach((cv, f) => {
      p.path(cv.map(c => [c.t, c.after]), { color: featColor(f), width: 2 });
      if (cv.length <= 70) for (const c of cv) p.dot(c.t, c.after, { color: featColor(f), r: 2.4, ring: false, alpha: c.ok ? 1 : 0.35 });
    });
    const pick = n.split ? cutAt(n, n.split.f, n.split.t) : sc.best;
    if (pick) {
      p.dot(pick.t, pick.after, { color: theme.c('--ink'), r: 5.5, ringColor: theme.c('--plot-ring') });
      p.text(pick.t, pick.after, `${n.split ? (n.split.mine ? 'your cut' : 'chosen') : 'lowest'}: ${FEAT[pick.f]} = ${fmt(pick.t, 2)}`, { dy: 15, align: pick.t > 2.5 ? 'right' : pick.t < -2.5 ? 'left' : 'center', size: 11, color: theme.c('--ink'), bg: true, mono: true });
    }
    if (n === T.queue[0] && S.my.on) {
      const c = cutAt(n, S.my.f, myT(n));
      p.line(c.t, v.y[0], c.t, v.y[1], { color: alpha(theme.c('--gilt'), 0.5), width: 1.5 });
      p.dot(c.t, c.after, { color: theme.c('--gilt'), r: 6, ringColor: theme.c('--ink') });
    }
  },
});
scanPlot.on('move', at => {
  const n = shown(); if (!n || n.imp === 0) return;
  const a = cutAt(n, 0, at.x), b = cutAt(n, 1, at.x);
  scanPlot.tip(`a cut at ${fmt(at.x, 2)}\nacross x₁: ${fmt(a.after)} (gain ${fmt(a.gain)})\nacross x₂: ${fmt(b.after)} (gain ${fmt(b.gain)})`, at.x, at.y);
});
scanPlot.on('leave', () => scanPlot.tip(null));
// a click on the curves puts your cut there, on whichever curve is nearer
scanPlot.on('click', at => {
  const n = T.queue[0]; if (!n || n !== shown()) return;
  const f = Math.abs(cutAt(n, 0, at.x).after - at.y) <= Math.abs(cutAt(n, 1, at.x).after - at.y) ? 0 : 1;
  S.my.on = true; S.my.f = f; S.my.t = at.x; mySeg.set(f, true); refreshMine();
});

/* ---------- keeping the page in step with the state ---------- */
function cutMine() {
  const node = T.queue[0];
  if (!node || !S.my.on) { story.set({ title: 'No cut to make', body: node ? 'Your cut is hidden. Choose "across x₁" or "across x₂" above the button first.' : 'No box is waiting to be cut. Press <b>reset</b> to start again from one box.' }); return; }
  const c = cutAt(node, S.my.f, myT(node));
  if (!c.nl || !c.nr) { story.set({ title: 'That cut leaves one side empty', body: 'Drag the gold handle in among the points of the outlined box, so that some fall on each side.' }); return; }
  transport.pause(); tell(advance(c), true); syncTransport();
}
function syncTransport() { if (T.queue.length) transport.rearm(); else { transport.done = true; transport.pause(); } }
function refreshMine() {
  const node = T.queue[0], best = node ? scan(node).best : null;
  if (node && S.my.on) { const c = cutAt(node, S.my.f, myT(node)); myRead.set('cut', `${FEAT[c.f]} = ${fmt(c.t, 2)}`); myRead.set('gain', fmt(c.gain), true); }
  else { myRead.set('cut', '—'); myRead.set('gain', '—'); }
  myRead.set('best', best ? fmt(best.gain) : '—');
  plane.request(); scanPlot.request();
}
function refresh() {
  layoutTree();
  const boxes = T.nodes.filter(n => !n.split), n = S.pts.length, deep = Math.max(0, ...T.nodes.map(q => q.depth)), sh = shown();
  read.set('leaves', String(boxes.length)); read.set('depth', `${deep} cut${deep === 1 ? '' : 's'}`);
  read.set('train', n ? `${right(S.pts)} of ${n}` : '—', true); read.set('test', S.test.length ? `${right(S.test)} of ${S.test.length}` : '—');
  read.set('imp', n ? fmt(boxes.reduce((s, b) => s + b.n * b.imp, 0) / n) : '—');
  read.set('next', T.queue.length ? `box ${T.queue[0].id}` : 'none');
  treePlot.setView({ y: [-(Math.max(1, deep) + 0.55), 0.55] });
  scanPlot.host.querySelector('.lab-plot-title').textContent = `every possible cut of box ${sh.id}` + (sh === T.queue[0] ? ' (next in line)' : '');
  // frame the curves: from just under the best cut to just over the uncut box
  const low = sh.n && sh.imp > 0 ? Math.min(sh.imp, ...scan(sh).curves.flat().map(c => c.after)) : 0, span = Math.max(0.02, sh.imp - low);
  scanPlot.setView({ y: [Math.max(0, low - 0.3 * span), sh.imp + 0.22 * span] });
  refreshMine(); treePlot.request();
}
// Plant a fresh tree: one box holding every point.
function plant() {
  T = { root: null, nodes: [], queue: [] };
  T.root = makeNode(S.pts.map((_, i) => i), 0, { x0: -BIG, y0: -BIG, x1: BIG, y1: BIG });
  S.step = 0; S.cuts = 0; S.sel = null; S.my.t = null; chart.clear(); pushChart();
}
function start(note) {
  transport.pause(); transport.speed = 2.5; plant(); S.state = T.queue.length ? 'ready' : 'done'; syncTransport();
  const r = T.root;
  story.set({ step: 'ready', title: 'One box, every point in it', body: (note ? note + ' ' : '') + (T.queue.length
    ? `The whole picture is one box of ${r.n} points (${ct(r.counts)}), and its ${S.crit} impurity is <b>${fmt(r.imp)}</b>. The lower right picture scores every place a first cut could go: the lower the curve, the less mixed the two sides. Press <b>step</b> to make the best cut, <b>run</b> to keep cutting, or drag the gold handle and press <b>cut here</b> to make your own.`
    : 'There is nothing to cut yet. Click the left picture to add points of at least two colours.') });
  refresh();
}
// The data or a setting changed: grow the tree again, as far as it had got.
function rebuild(note) {
  transport.pause();
  const upTo = S.state === 'done' ? Infinity : S.step;
  if (!upTo) { start(note); return; }
  plant(); let last = null;
  for (let i = 0; i < upTo && T.queue.length; i++) last = advance();
  syncTransport();
  if (last) tell(last, false, note); else start(note);
}
function gen(r) {
  if (S.kind === 'blobs') return data.blobs(r, { n: 30, spread: 1.0 });
  if (S.kind === 'xor') return data.xor(r, { n: 90, noise: 0.6 });
  if (S.kind === 'noisy') return data.split(r, { n: 90, gap: 1.3, spread: 0.8 }).map(p => ({ ...p, label: r() < 0.2 ? 1 - p.label : p.label }));   // one label in five is wrong
  if (S.kind === 'slant') return Array.from({ length: 90 }, () => { const x = r.range(-3.6, 3.6), y = r.range(-3.6, 3.6); return { x, y, label: y > x + r.normal(0, 0.3) ? 1 : 0 }; });
  return data.moons(r, { n: 90, noise: 0.34 });
}
function newData() { S.pts = gen(rng(S.seed)); S.test = gen(rng(S.seed + 1000)); start(); }
newData();

window.__lab = { S, plane, treePlot, scanPlot, tree: () => T, leafAt, handle: () => myHandle()[0] };   // read by the tests, used by nothing on the page
