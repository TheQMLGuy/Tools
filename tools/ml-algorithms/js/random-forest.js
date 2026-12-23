// A random forest, grown one tree at a time. Each tree is a real decision tree (Gini impurity, best cut halfway between
// neighbouring points) grown on its own bootstrap sample, looking at a random feature for each cut. The forest's answer
// is the majority vote. The out-of-bag error is computed from the votes of the trees that never drew each point.
// Every tree draws from its own seeded stream of random numbers, so moving a point regrows the same forest on the new data.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha, clamp } from '../../../lab/lab.js';

const NAMES = ['blue', 'orange', 'teal'], S0 = 3, LO = -4.2, SPAN = 8.4, PAD = [30, 10, 26, 34];
const S = { seed: S0, kind: 'stray', pts: [], test: [], target: 25, depth: 8, mtry: 1, boot: true, cls: 0, showTest: false, sel: null, q: { x: 0.2, y: 0.1 }, state: 'ready' };
let F = { trees: [], oob: [], seen: [], lone: null, loneMiss: 0, loneErr: NaN };

/* ---------- the math ---------- */
const gini = (c, n) => 1 - ((c[0] / n) ** 2 + (c[1] / n) ** 2 + (c[2] / n) ** 2);
const top = v => v.indexOf(Math.max(...v));                            // the most common answer; a tie goes to the first colour
// Grow a tree on a list of point indices (a point drawn twice is in the list twice). o.mtry is how many features a cut may look at.
function grow(idx, depth, o) {
  const counts = [0, 0, 0]; for (const i of idx) counts[S.pts[i].label]++;
  const n = idx.length, imp = gini(counts, n), node = { n, counts, answer: top(counts), tried: [] };
  if (imp === 0 || depth >= o.depth) return node;
  const order = o.mtry === 2 ? [0, 1] : o.r() < 0.5 ? [0, 1] : [1, 0];
  let best = null;
  // score every cut on the features this box was dealt; if none of them can lower the impurity, look at the other feature too
  for (let k = 0; k < 2 && (k < o.mtry || !best); k++) {
    const f = order[k], key = f ? 'y' : 'x', by = idx.slice().sort((a, b) => S.pts[a][key] - S.pts[b][key]), l = [0, 0, 0], r = counts.slice();
    node.tried.push(f);
    for (let i = 0; i + 1 < n; i++) {
      const lab = S.pts[by[i]].label; l[lab]++; r[lab]--;
      const a = S.pts[by[i]][key], b = S.pts[by[i + 1]][key];
      if (b <= a) continue;                                           // equal values cannot be told apart
      const gain = imp - ((i + 1) * gini(l, i + 1) + (n - i - 1) * gini(r, n - i - 1)) / n;
      if (gain > 1e-12 && (!best || gain > best.gain + 1e-12)) best = { f, t: (a + b) / 2, gain };
    }
  }
  if (!best) return node;
  const key = best.f ? 'y' : 'x';
  node.f = best.f; node.t = best.t;
  node.left = grow(idx.filter(i => S.pts[i][key] < best.t), depth + 1, o);
  node.right = grow(idx.filter(i => S.pts[i][key] >= best.t), depth + 1, o);
  return node;
}
const answer = (root, x, y) => { let n = root; while (n.left) n = (n.f ? y : x) < n.t ? n.left : n.right; return n.answer; };
const leavesOf = n => (n.left ? leavesOf(n.left) + leavesOf(n.right) : 1);
const votes = (x, y) => { const v = [0, 0, 0]; for (const t of F.trees) v[answer(t.root, x, y)]++; return v; };
// One more tree: draw its sample, grow it, and let it vote on the points it never drew and on the unseen points.
function addTree() {
  const k = F.trees.length, n = S.pts.length, r = rng(S.seed * 7919 + 101 * (k + 1));
  const idx = S.boot ? Array.from({ length: n }, () => r.int(n)) : S.pts.map((_, i) => i);
  const times = new Array(n).fill(0); for (const i of idx) times[i]++;
  const root = grow(idx, 0, { depth: S.depth, mtry: S.mtry, r });
  const t = { root, idx, times, leaves: leavesOf(root), oobN: 0, oobRight: 0 };
  S.pts.forEach((q, i) => { if (!times[i]) { const a = answer(root, q.x, q.y); F.oob[i][a]++; t.oobN++; if (a === q.label) t.oobRight++; } });
  S.test.forEach((q, j) => { F.seen[j][answer(root, q.x, q.y)]++; });
  F.trees.push(t);
  const e = errors(); chart.push(e.oob, e.test, F.loneErr);
  return t;
}
// Out-of-bag: each training point is judged only by the trees that never drew it. Unseen: every tree votes.
function errors() {
  let judged = 0, wrong = 0, miss = 0;
  S.pts.forEach((q, i) => { const v = F.oob[i]; if (v[0] + v[1] + v[2]) { judged++; if (top(v) !== q.label) wrong++; } });
  S.test.forEach((q, j) => { if (top(F.seen[j]) !== q.label) miss++; });
  return { judged, wrong, miss, oob: judged ? wrong / judged : NaN, test: S.test.length ? miss / S.test.length : NaN };
}

/* ---------- page ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');
const pct = v => (Number.isNaN(v) ? '—' : (100 * v).toFixed(1) + '%');
const tally = v => v.map((c, k) => (c ? `${c} ${NAMES[k]}` : '')).filter(Boolean).join(' · ') || '—';

const transport = new Transport(ui.card(side, 'Grow the forest'), {
  speed: 4,
  onStep() {
    if (!S.pts.length) { story.set({ title: 'Nothing to grow from', body: 'Click the middle picture to add some points.' }); return true; }
    if (F.trees.length >= S.target) return true;
    addTree(); tell();
    return F.trees.length >= S.target;
  },
  onReset: () => start('Back to an empty forest.'),
});
const targetSlider = ui.slider(transport.el.parentElement, { label: 'trees in the forest', min: 1, max: 40, step: 1, value: S.target, format: v => String(v), onInput: v => { S.target = v; rebuild('The size of the forest changed.'); } });
const depthSlider = ui.slider(transport.el.parentElement, { label: 'deepest each tree may grow', min: 1, max: 10, step: 1, value: S.depth, format: v => `${v} cut${v > 1 ? 's' : ''} deep`, onInput: v => { S.depth = v; rebuild('The depth limit changed, so every tree was grown again.'); } });

const read = ui.readout(ui.card(side, 'The forest right now'), [['n', 'trees'], ['oob', 'out-of-bag error'], ['test', 'unseen error, forest'], ['lone', 'unseen error, one tree'], ['vote', 'votes at the gold point']]);

const chartCard = ui.card(side, 'Error as trees are added');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'out-of-bag' }, { name: 'unseen' }, { name: 'one tree', dash: [4, 4] }], xLabel: 'trees', yMin: 0 });
// the lines are not classes, so they stay out of the class colours
const tint = () => { ['--ink', '--gilt-ink', '--ink-faint'].forEach((c, i) => { chart.o.series[i].color = theme.c(c); }); chart.request(); };
tint(); theme.onChange(tint);

const chanceCard = ui.card(side, 'Where the randomness comes from');
const bootCheck = ui.check(chanceCard, { label: 'each tree draws its own sample', value: S.boot, onChange: v => { S.boot = v; rebuild(v ? 'Each tree now draws its own sample.' : 'Every tree is now handed every point.'); } });
const mtrySeg = ui.seg(chanceCard, { label: 'features a cut may look at', options: [[1, 'one, at random'], [2, 'both']], value: S.mtry, onChange: v => { S.mtry = v; rebuild(v === 1 ? 'Each cut may now look at one feature, picked at random.' : 'Each cut may now weigh both features.'); } });

const dataCard = ui.card(side, 'Data');
const kindSeg = ui.seg(dataCard, { label: 'shape', options: [['stray', 'moons with strays'], ['moons', 'two moons'], ['blobs', 'three blobs'], ['xor', 'four corners']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
ui.seg(dataCard, { label: 'a click adds', options: [[0, 'blue'], [1, 'orange'], [2, 'teal']], value: S.cls, onChange: v => { S.cls = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; S.test = []; start(); } });
ui.check(dataCard, { label: 'show the unseen points (hollow)', value: S.showTest, onChange: v => { S.showTest = v; forestPlot.request(); } });

// The experiments sit below the fold on a small screen, so each one brings the pictures back into view.
const showStage = () => window.scrollTo({ top: innerWidth > 1020 ? 0 : document.querySelector('.lab-stage').getBoundingClientRect().top + scrollY - 64, behavior: 'smooth' });
function setup(kind, { target = 25, depth = 8, mtry = 1, boot = true, seed = S0 } = {}) {
  S.kind = kind; kindSeg.set(kind, true); S.seed = seed;
  S.target = target; targetSlider.set(target, true); S.depth = depth; depthSlider.set(depth, true);
  S.mtry = mtry; mtrySeg.set(mtry, true); S.boot = boot; bootCheck.set(boot, true);
  newData();
}
ui.tries(ui.card(side, 'Try this'), [
  { title: 'One tree against the crowd', text: 'One point in ten carries the wrong colour. The lone tree boxes in every stray; the vote of 25 trees smooths most of them away. Compare the two errors on unseen points.', run: () => { setup('stray'); transport.run(); } },
  { title: 'No randomness, no forest', text: 'Hand every tree every point and let every cut weigh both features. All 25 trees come out the same, and their vote is one tree\'s opinion.', run: () => { setup('stray', { mtry: 2, boot: false }); transport.run(); } },
  { title: 'Ask about a hard spot', text: 'Puts the gold point where the trees disagree most. The corner mark on each small picture shows how that tree voted.', run: hardSpot },
  { title: 'A test that costs nothing', text: 'Forty trees on two moons. Watch the out-of-bag line settle near the unseen-points line, without using any unseen points.', run: () => { setup('moons', { target: 40 }); transport.speed = 8; transport.run(); } },
].map(t => ({ ...t, run: () => { t.run(); showStage(); } })));
function hardSpot() {
  transport.pause(); while (S.pts.length && F.trees.length < S.target) addTree();
  if (!F.trees.length) return;
  let best = null;   // the spot, among the points' own neighbourhood, where the winner's lead over the runner-up is smallest
  for (let x = -3; x <= 3.001; x += 0.1) for (let y = -3; y <= 3.001; y += 0.1) {
    const v = votes(x, y).sort((a, b) => b - a), lead = v[0] - v[1], d = Math.hypot(x, y);
    if (!best || lead < best.lead || (lead === best.lead && d < best.d)) best = { x, y, lead, d };
  }
  S.q.x = best.x; S.q.y = best.y; S.sel = null; syncTransport();
  const v = votes(S.q.x, S.q.y);
  story.set({ step: 'a hard spot', title: `At the gold point the forest is split: ${tally(v)}`, body: `Each tree was asked which colour the spot (${fmt(S.q.x, 1)}, ${fmt(S.q.y, 1)}) belongs to. The forest answers <b>${NAMES[top(v)]}</b> because more trees said so, but only just. The small square in the corner of each tree on the right shows how that tree voted. Drag the gold point away from the border and watch the vote become one-sided.` });
  S.state = F.trees.length >= S.target ? 'done' : 'growing';
  refresh();
}

/* ---------- words for the story ---------- */
function tell(note) {
  const k = F.trees.length, t = F.trees[k - 1], n = S.pts.length, m = S.test.length, e = errors(), done = k >= S.target;
  S.state = done ? 'done' : 'growing';
  const distinct = t.times.filter(c => c > 0).length, out = n - distinct, same = !S.boot && S.mtry === 2;
  const title = same ? `Tree ${k}: the same tree again` : S.boot ? `Tree ${k}: ${distinct} points drawn, ${out} left out` : `Tree ${k}: every point, random cuts`;
  let body = same
    ? `Tree ${k} was handed every point and may weigh both features at every cut, exactly like every other tree. So it <b>is</b> every other tree, with the same ${t.leaves} boxes. A crowd of identical voters is no wiser than one of them.`
    : (S.boot ? `Tree ${k} drew ${n} points at random, putting each one back before the next draw. <b>${distinct}</b> different points came up, some more than once, and <b>${out}</b> never came up at all.` : `Tree ${k} was handed all ${n} points.`) +
      ` It grew ${t.leaves} boxes` + (S.mtry === 1 ? ', looking at only one feature, picked at random, for each cut.' : ', weighing both features for each cut.') +
      (t.oobN ? ` The ${t.oobN} points it never saw then tested it: it got <b>${t.oobRight}</b> right.` : '');
  if (m) body += ` With ${k} tree${k > 1 ? 's' : ''} voting, the forest gets <b>${e.miss} of ${m}</b> unseen points wrong; the lone tree on the left gets ${F.loneMiss}.`;
  if (done) body += ` The forest is complete at ${k} trees.`;
  if (note) body = note + ' ' + body;
  const math =
    (S.boot ? `chance a point is never drawn   (1 − 1/${n})^${n} = ${fmt(Math.pow(1 - 1 / n, n))}      this tree left out ${out}/${n} = ${fmt(out / n)}\n` +
      `tree ${k} on its own left-out points   ${t.oobRight} of ${t.oobN} right\n` +
      `out-of-bag error   ${e.wrong} wrong of ${e.judged} judged = <em>${pct(e.oob)}</em>` + (n - e.judged ? `   (${n - e.judged} point${n - e.judged > 1 ? 's have' : ' has'} been drawn by every tree so far)` : '') + '\n'
      : 'out-of-bag error   no point is ever left out, so there is nothing to test with\n') +
    (m ? `unseen-points error   forest ${e.miss}/${m} = <em>${pct(e.test)}</em>      one deep tree ${F.loneMiss}/${m} = ${pct(F.loneErr)}` : '');
  story.set({ step: `tree ${k} of ${S.target}` + (done ? ' · finished' : ''), title, body, math });
  refresh();
}

/* ---------- left: one tree ---------- */
const picked = () => (S.sel !== null && F.trees[S.sel]) || null;
const onePlot = new Plot('#one', {
  x: [LO, LO + SPAN], y: [LO, LO + SPAN], equal: true, pad: PAD, title: 'one deep tree, every point',
  draw(p) {
    const t = picked(), root = t ? t.root : F.lone;
    if (!root) return;
    p.regions((x, y) => answer(root, x, y), { res: 4, opacity: 0.36 });
    if (!t) p.dots(S.pts, { r: 4.5 });
    else {   // the sample this tree drew: bigger means drawn more than once, hollow means never drawn
      p.dots(S.pts.filter((_, i) => !t.times[i]), { r: 3.4, fill: false, alpha: 0.75 });
      p.dots(S.pts.map((q, i) => ({ ...q, times: t.times[i] })).filter(q => q.times), { r: q => Math.min(9, 3 + 1.7 * q.times) });
    }
    p.dot(S.q.x, S.q.y, { color: theme.c('--gilt'), r: 5, ringColor: theme.c('--ink') });
  },
});
onePlot.on('move', at => { const t = picked(), root = t ? t.root : F.lone; if (root) onePlot.tip(`${t ? 'tree ' + (S.sel + 1) : 'the lone tree'} says ${NAMES[answer(root, at.x, at.y)]}`, at.x, at.y); });
onePlot.on('leave', () => onePlot.tip(null));

/* ---------- middle: the forest's vote ---------- */
const forestPlot = new Plot('#forest', {
  x: [LO, LO + SPAN], y: [LO, LO + SPAN], equal: true, pad: PAD, title: 'the forest',
  draw(p) {
    const N = F.trees.length, kinds = Math.max(2, [0, 1, 2].filter(k => S.pts.some(q => q.label === k)).length), shades = [[], [], []];
    // colour = the winning colour, strength = how one-sided the vote was
    if (N) p.heat((x, y) => {
      const v = votes(x, y), k = top(v), a = Math.round(20 * Math.max(0, v[k] / N - 1 / kinds) / (1 - 1 / kinds));
      return shades[k][a] || (shades[k][a] = alpha(theme.series(k), 0.05 + 0.36 * a / 20));
    }, { res: 5 });
    if (S.showTest) p.dots(S.test, { r: 3.4, fill: false, alpha: 0.8 });
    p.dots(S.pts, { r: 4.5 });
    p.dot(S.q.x, S.q.y, { color: theme.c('--gilt'), r: 8, ringColor: theme.c('--ink') });
  },
});
// the gold point first, so that it can be picked up even when it sits on a data point
forestPlot.draggable(() => [S.q], { radius: 18, onDrag(_, __, at) { S.q.x = at.x; S.q.y = at.y; refresh(); } });
forestPlot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; rebuild('The points changed, so every tree was grown again on its own sample of them.'); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); rebuild('A point was removed, so every tree was grown again.'); } },
});
forestPlot.on('click', at => { S.pts.push({ x: at.x, y: at.y, label: S.cls }); rebuild('A point was added, so every tree was grown again.'); });
forestPlot.on('move', at => { if (F.trees.length) forestPlot.tip(`votes here\n${tally(votes(at.x, at.y))}`, at.x, at.y); });
forestPlot.on('leave', () => forestPlot.tip(null));

/* ---------- right: every tree, small ---------- */
const grid = () => { const N = F.trees.length, cols = Math.max(1, Math.ceil(Math.sqrt(N))); return { N, cols, rows: Math.max(1, Math.ceil(N / cols)) }; };
const EDGE = 0.045;   // the gap round each small picture, as a share of its cell
const thumbs = new Plot('#thumbs', {
  x: [0, 1], y: [0, 1], axes: false, grid: false, pad: [30, 8, 8, 8], title: 'every tree and its sample',
  draw(p) {
    const { N, cols, rows } = grid(), ink = theme.c('--ink');
    if (!N) { p.text(0.5, 0.5, 'no trees yet', { align: 'center', color: theme.c('--ink-muted') }); return; }
    const shade = [0, 1, 2].map(k => alpha(theme.series(k), 0.5)), inner = 1 - 2 * EDGE;
    p.heat((X, Y) => {
      const cx = X * cols, cy = (1 - Y) * rows, c = Math.floor(cx), rw = Math.floor(cy), k = rw * cols + c, u = cx - c, v = 1 - (cy - rw);
      if (k >= N || u < EDGE || u > 1 - EDGE || v < EDGE || v > 1 - EDGE) return null;
      return shade[answer(F.trees[k].root, LO + (u - EDGE) / inner * SPAN, LO + (v - EDGE) / inner * SPAN)];
    }, { res: 3 });
    const cell = p.rect.W / cols, rad = clamp(cell / 48, 1.1, 3.2);
    F.trees.forEach((t, k) => {
      const c = k % cols, rw = Math.floor(k / cols);
      const at = (x, y) => [(c + EDGE + (x - LO) / SPAN * inner) / cols, 1 - (rw + 1 - EDGE - (y - LO) / SPAN * inner) / rows];
      S.pts.forEach((q, i) => { if (t.times[i]) { const a = at(q.x, q.y); p.dot(a[0], a[1], { color: theme.series(q.label), r: rad, ring: rad > 2.2 }); } });
      const x0 = (c + EDGE) / cols, x1 = (c + 1 - EDGE) / cols, y0 = 1 - (rw + 1 - EDGE) / rows, y1 = 1 - (rw + EDGE) / rows;
      if (k === S.sel) p.rect2(x0, y0, x1, y1, { color: ink, width: 3 });
      const g = at(S.q.x, S.q.y); p.dot(g[0], g[1], { color: theme.c('--gilt'), r: Math.max(2, rad), ringColor: ink });
      p.dot(x1, y1, { color: theme.series(answer(t.root, S.q.x, S.q.y)), shape: 'square', r: clamp(cell / 16, 3, 6), ringColor: ink });   // this tree's vote at the gold point
      if (cell > 80) p.text(x0, y1, String(k + 1), { dx: 5, dy: 9, size: 11, mono: true, color: ink, bg: true });
    });
  },
});
const treeAt = at => { const { N, cols, rows } = grid(), k = Math.floor((1 - at.y) * rows) * cols + Math.floor(at.x * cols); return k >= 0 && k < N && at.x >= 0 && at.x < 1 && at.y > 0 && at.y <= 1 ? k : -1; };
thumbs.on('click', at => { const k = treeAt(at); S.sel = k < 0 || k === S.sel ? null : k; refresh(); });
thumbs.on('move', at => { const k = treeAt(at); if (k < 0) { thumbs.tip(null); return; } const t = F.trees[k], d = t.times.filter(c => c).length; thumbs.tip(`tree ${k + 1}: ${t.leaves} boxes\n${d} points drawn, ${S.pts.length - d} left out\nsays ${NAMES[answer(t.root, S.q.x, S.q.y)]} at the gold point`, at.x, at.y); });
thumbs.on('leave', () => thumbs.tip(null));

/* ---------- keeping the page in step with the state ---------- */
function syncTransport() { if (S.pts.length && F.trees.length < S.target) transport.rearm(); else { transport.done = true; transport.pause(); } }
function refresh() {
  const e = errors(), N = F.trees.length, t = picked();
  read.set('n', `${N} of ${S.target}`); read.set('oob', pct(e.oob), true); read.set('test', N ? pct(e.test) : '—'); read.set('lone', pct(F.loneErr));
  read.set('vote', N ? tally(votes(S.q.x, S.q.y)) : '—');
  onePlot.host.querySelector('.lab-plot-title').textContent = t ? `tree ${S.sel + 1} and its sample` : 'one deep tree, every point';
  forestPlot.host.querySelector('.lab-plot-title').textContent = N ? `the vote of ${N} tree${N > 1 ? 's' : ''}` : 'the forest: no trees yet';
  onePlot.request(); forestPlot.request(); thumbs.request();
}
// An empty forest, and the lone deep tree it will be compared with.
function plant() {
  const n = S.pts.length;
  F = { trees: [], oob: S.pts.map(() => [0, 0, 0]), seen: S.test.map(() => [0, 0, 0]), lone: n ? grow(S.pts.map((_, i) => i), 0, { depth: S.depth, mtry: 2 }) : null, loneMiss: 0, loneErr: NaN };
  if (F.lone && S.test.length) { F.loneMiss = S.test.filter(q => answer(F.lone, q.x, q.y) !== q.label).length; F.loneErr = F.loneMiss / S.test.length; }
  if (S.sel !== null && S.sel >= S.target) S.sel = null;
  chart.clear();
}
function start(note) {
  transport.pause(); transport.speed = 4; plant(); S.sel = null; S.state = 'ready'; syncTransport();
  const m = S.test.length;
  story.set({ step: 'ready', title: 'One tree, and an empty forest', body: (note ? note + ' ' : '') + (S.pts.length
    ? `The left picture is a single tree grown ${S.depth} cuts deep on every point. Its boxes follow each point, strays included` + (m ? `, and it gets <b>${F.loneMiss} of ${m}</b> unseen points wrong` : '') + `. A forest grows many trees instead, each on its own random sample of the points, and lets them vote. Press <b>step</b> to grow the first tree, or <b>run</b> to grow all ${S.target}.`
    : 'There are no points. Click the middle picture to add some.') });
  refresh();
}
// The data or a setting changed: grow the same trees again (each from its own seed), as many as there were.
function rebuild(note) {
  transport.pause();
  const upTo = S.state === 'done' ? S.target : Math.min(F.trees.length, S.target);
  if (!upTo || !S.pts.length) { start(note); return; }
  plant(); while (F.trees.length < upTo) addTree();
  syncTransport(); tell(note);
}
function gen(r) {
  if (S.kind === 'blobs') return data.blobs(r, { n: 30, spread: 1.0 });
  if (S.kind === 'xor') return data.xor(r, { n: 90, noise: 0.6 });
  if (S.kind === 'moons') return data.moons(r, { n: 90, noise: 0.34 });
  return data.moons(r, { n: 120, noise: 0.25 }).map(p => ({ ...p, label: r() < 0.1 ? 1 - p.label : p.label }));   // one label in ten is wrong
}
function newData() { S.pts = gen(rng(S.seed)); S.test = gen(rng(S.seed + 1000)); start(); }
newData();

window.__lab = { S, forest: () => F, onePlot, forestPlot, thumbs, transport };   // read by the tests, used by nothing on the page
