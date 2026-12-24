// Label propagation. A few points carry a label, most do not. Join the points into a graph of neighbours, hold the
// labelled ones fixed, and let every other point repeatedly take the weighted average of its neighbours' colours.
// Colour flows along the edges until nothing changes. The page also solves the same problem in one go with a linear
// system (the closed form) and shows how far the stepping still is from it.
import { Plot, Chart, Transport, ui, theme, rng, data, la, fmt, mix, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const TOL = 1e-8, CAP = 20000;       // settled when no node moves by more than TOL in one sweep
// The graph. kNN: join every point to its k nearest, and keep an edge if either end wants it (weight 1).
// radius: join every pair closer than r, with weight exp(-2 d² / r²) so that nearer pairs pull harder.
function buildGraph(pts, mode, k, r) {
  const n = pts.length, W = Array.from({ length: n }, () => new Map()), d = (i, j) => Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
  if (mode === 'knn') {
    for (let i = 0; i < n; i++) {
      const o = []; for (let j = 0; j < n; j++) if (j !== i) o.push([d(i, j), j]);
      o.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (const [, j] of o.slice(0, k)) { W[i].set(j, 1); W[j].set(i, 1); }
    }
  } else {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dd = d(i, j); if (dd < r) { const w = Math.exp(-2 * dd * dd / (r * r)); W[i].set(j, w); W[j].set(i, w); } }
  }
  const deg = Float64Array.from(W, m => { let s = 0; for (const w of m.values()) s += w; return s; }), edges = [];
  for (let i = 0; i < n; i++) for (const [j, w] of W[i]) if (i < j) edges.push([i, j, w]);
  return { n, W, deg, edges };
}
// The colour of a node is F = (share of "circle", share of "square") that has reached it. A labelled node is fixed at
// (1, 0) or (0, 1). Every other node starts at (0, 0), so a colour's strength is the amount of label that has arrived.
function startRun(lab) {
  const n = lab.length, F = new Float64Array(2 * n);
  lab.forEach((l, i) => { if (l >= 0) F[2 * i + l] = 1; });
  return { F, prev: F.slice(), step: 0, change: Infinity, moved: -1, done: false };
}
// One sweep: every unlabelled node takes the weighted average of its neighbours' colours, all at once (from the old colours).
function sweep(run, g, lab) {
  const { F } = run, G = F.slice(); let big = 0, moved = -1;
  for (let i = 0; i < g.n; i++) {
    if (lab[i] >= 0 || !(g.deg[i] > 0)) continue;
    let a = 0, b = 0; for (const [j, w] of g.W[i]) { a += w * F[2 * j]; b += w * F[2 * j + 1]; }
    G[2 * i] = a / g.deg[i]; G[2 * i + 1] = b / g.deg[i];
    const c = Math.max(Math.abs(G[2 * i] - F[2 * i]), Math.abs(G[2 * i + 1] - F[2 * i + 1]));
    if (c > big) { big = c; moved = i; }
  }
  run.prev = F; run.F = G; run.step++; run.change = big; run.moved = moved;
  if (big < TOL || run.step >= CAP) run.done = true;
  return run;
}
// An unlabelled node is reached if a path of unlabelled nodes leads from it to a labelled one. Colour can only flow along such paths.
function reached(g, lab) {
  const seen = new Uint8Array(g.n), q = [];
  lab.forEach((l, i) => { if (l >= 0) for (const j of g.W[i].keys()) if (lab[j] < 0 && !seen[j]) { seen[j] = 1; q.push(j); } });
  while (q.length) { const i = q.pop(); for (const j of g.W[i].keys()) if (lab[j] < 0 && !seen[j]) { seen[j] = 1; q.push(j); } }
  return seen;
}
// The answer the stepping is heading for, in one solve: with the unlabelled nodes U and labelled nodes L, and P = D⁻¹W,
//   F_U = (I − P_UU)⁻¹ P_UL Y_L.   Only nodes that are reached are in the system (the others would make it singular: they stay at 0).
function closedForm(g, lab) {
  const seen = reached(g, lab), idx = [], pos = new Map(); seen.forEach((s, i) => { if (s) { pos.set(i, idx.length); idx.push(i); } });
  const star = new Float64Array(2 * g.n); lab.forEach((l, i) => { if (l >= 0) star[2 * i + l] = 1; });
  const m = idx.length; if (!m) return { star, seen };
  const A = la.zeros(m, m), b = [new Array(m).fill(0), new Array(m).fill(0)];
  idx.forEach((i, r) => {
    A[r][r] += 1;
    for (const [j, w] of g.W[i]) { const p = w / g.deg[i]; if (lab[j] >= 0) b[lab[j]][r] += p; else A[r][pos.get(j)] -= p; }
  });
  for (const c of [0, 1]) { const x = la.solve(A, b[c]); if (x) idx.forEach((i, r) => { star[2 * i + c] = x[r]; }); }
  return { star, seen };
}
// Two labelled points per class: the point nearest the middle of the class, and the one furthest from it.
function pickLabels(pts) {
  const lab = new Array(pts.length).fill(-1);
  for (const c of [0, 1]) {
    const idx = pts.map((p, i) => i).filter(i => pts[i].truth === c); if (!idx.length) continue;
    const cx = idx.reduce((s, i) => s + pts[i].x, 0) / idx.length, cy = idx.reduce((s, i) => s + pts[i].y, 0) / idx.length;
    const dist = (i, x, y) => Math.hypot(pts[i].x - x, pts[i].y - y);
    const first = idx.reduce((b, i) => (dist(i, cx, cy) < dist(b, cx, cy) ? i : b), idx[0]);
    const second = idx.reduce((b, i) => (dist(i, pts[first].x, pts[first].y) > dist(b, pts[first].x, pts[first].y) ? i : b), idx[0]);
    lab[first] = c; lab[second] = c;
  }
  return lab;
}
function makeData(kind, seed) {
  const r = rng(seed); let raw;
  if (kind === 'moons') raw = data.moons(r, { n: 70, noise: 0.13 }).map(p => ({ x: p.x * 1.5, y: p.y * 1.5, label: p.label }));
  else if (kind === 'circles') raw = data.circles(r, { n: 70, noise: 0.12, inner: 1.1, outer: 2.8 });
  else if (kind === 'spirals') raw = data.spiral(r, { n: 80, turns: 1.2, noise: 0.08 });
  else raw = data.blobs(r, { centers: [[-1.9, -0.8], [1.9, 0.8]], n: 35, spread: 0.85 });
  return raw.map(p => ({ x: clamp(p.x, -4.8, 4.8), y: clamp(p.y, -3.4, 3.4), truth: p.label, lab: -1 }));
}

/* ---------- page ---------- */
const NAME = ['circle', 'square'], ONE = ['a circle', 'a square'];
const S = { kind: 'moons', seed: 2, pts: [], mode: 'knn', k: 6, radius: 0.9, place: '0', g: null, lab: [], run: null, star: null, seen: null, hover: -1, auto: -1, ver: 0, quiet: false, truthN: 0 };
const f3 = (x, d = 3) => { if (!Number.isFinite(x)) return x > 0 ? '∞' : x < 0 ? '−∞' : '—'; const s = x.toFixed(d); return (Number(s) === 0 ? (0).toFixed(d) : s).replace('-', '−'); };
const gapText = v => (v === 0 || v >= 1e-3 ? f3(v) : v.toExponential(1).replace('-', '−'));   // plain while it can be read, powers of ten once it is tiny
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const pair = (a, b) => `(${f3(a)}, ${f3(b)})`;

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'The graph');
const transport = new Transport(mainCard, { speed: 4, onStep: stepOnce, onReset: () => restart(false) });
const modeSeg = ui.seg(mainCard, { label: 'who is a neighbour', options: [['knn', 'k nearest'], ['radius', 'within a radius']], value: S.mode, onChange: v => { S.mode = v; changed(); } });
const kSlider = ui.slider(mainCard, { label: 'k, neighbours per point', min: 1, max: 14, step: 1, value: S.k, format: v => String(Math.round(v)), onInput: v => { S.k = Math.round(v); changed(); } });
const rSlider = ui.slider(mainCard, { label: 'radius, nearer pairs pull harder', min: 0.3, max: 1.8, step: 0.05, value: S.radius, format: v => v.toFixed(2), onInput: v => { S.radius = +v.toFixed(2); changed(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['step', 'sweeps so far'], ['edges', 'edges in the graph'], ['lab', 'labelled points'], ['dec', 'points with a colour'], ['isl', 'no label can reach'], ['right', 'called right'], ['dist', 'distance to exact answer']]);

const dataCard = ui.card(side, 'Data and labels');
const dataSel = ui.select(dataCard, { label: 'data set', options: [['moons', 'two moons'], ['circles', 'a ring round a core'], ['spirals', 'two spirals'], ['blobs', 'two groups']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const placeSeg = ui.seg(dataCard, { label: 'a click on empty ground adds', options: [['0', 'a circle'], ['1', 'a square'], ['u', 'an unlabelled point']], value: S.place, onChange: v => { S.place = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'reset labels', kind: 'ghost', onClick: () => { S.lab = pickLabels(S.pts); changed(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'A small k leaves islands', text: 'Join each point to only its nearest neighbour. Groups form that no label can reach.', run() {
    setup('moons', 1, 'knn', 1, S.radius); changed();
    const s = stats();
    experiment('Colour cannot cross a gap in the graph', `With k = 1 most points pair up with a single neighbour, and a pair with no labelled member is cut off from everything. <b>${s.island}</b> of ${s.unl} unlabelled points are unreachable: they keep no colour, drawn as grey diamonds, and the exact solve has no answer for them. Raise k and the islands join up.`);
  } },
  { title: 'A big k leaks across the gap', text: 'Let every point reach far. Edges start to cross between the two moons.', run() {
    setup('moons', 1, 'knn', 14, S.radius); changed();
    const s = stats(), good = solveFor('moons', 1, 'knn', 6, S.radius);
    experiment('Too many neighbours blur the classes', `At k = 14 many edges run straight across the gap between the moons, so colour pours across it. <b>${s.right}</b> of ${s.truthN} are right, against <b>${good.right}</b> of ${good.truthN} at k = 6. The same labels and the same data: only the graph changed.`);
  } },
  { title: 'One wrong label spreads', text: 'Flip one label to the wrong class. Its whole neighbourhood follows it.', run() {
    setup('moons', 2, 'knn', 6, S.radius);
    const i = S.pts.findIndex((p, t) => S.lab[t] === 0); S.lab[i] = 1;
    changed();
    const s = stats(), good = solveFor('moons', 2, 'knn', 6, S.radius);
    experiment('The graph trusts every label', `The labelled circle <b>#${i + 1}</b> was relabelled as a square. Nothing in the algorithm can doubt a label: it is held fixed, so everything near it drifts to square. <b>${s.right}</b> of ${s.truthN} are right now, against <b>${good.right}</b> with the true labels.`);
  } },
  { title: 'Radius instead of neighbours', text: 'Join every pair closer than a radius, and weigh nearer pairs more. Dense places get more edges.', run() {
    setup('moons', 2, 'radius', S.k, 0.6); changed();
    const s = stats();
    experiment('A soft graph', `Every pair closer than 0.6 is joined, with weight exp(−2d²/r²): a pair at distance 0 pulls with weight 1, a pair at the radius with weight 0.14. The graph has <b>${S.g.edges.length}</b> edges; <b>${s.right}</b> of ${s.truthN} points are right and <b>${s.island}</b> are unreachable. Drag the radius slider to trade islands for leaks.`);
  } },
  { title: 'One label per class', text: 'Take away a labelled point from each class. The colour has further to travel, and the stepping takes longer.', run() {
    setup('moons', 2, 'knn', 6, S.radius);
    const keep = [0, 1].map(c => S.lab.findIndex(l => l === c)); S.lab = S.lab.map((l, i) => (l >= 0 && !keep.includes(i) ? -1 : l));
    changed();
    const s = stats(), full = solveFor('moons', 2, 'knn', 6, S.radius);
    experiment('Fewer labels, a longer walk', `With one label per class the colour needs <b>${S.run.step}</b> sweeps to settle, against <b>${full.steps}</b> with two. <b>${s.right}</b> of ${s.truthN} points end up right. Press <b>reset</b> and <b>run</b> to watch it creep along the moons.`);
  } },
]);

/* ---------- the stage: how far from the exact answer, and how many are right ---------- */
const errCard = ui.card('#col', 'Distance to the exact answer');
const errHost = document.createElement('div'); errHost.className = 'lab-chart'; errCard.appendChild(errHost);
const errChart = new Chart(errHost, { series: [{ name: 'largest gap to the exact answer', get color() { return theme.c('--gilt-ink'); } }], log: true, xLabel: 'sweep' });
const accCard = ui.card('#col', 'Points with a colour, and right');
const accHost = document.createElement('div'); accHost.className = 'lab-chart'; accCard.appendChild(accHost);
const accChart = new Chart(accHost, { series: [{ name: 'have a colour', get color() { return theme.c('--ink-muted'); }, dash: [4, 3] }, { name: 'are right', get color() { return theme.c('--gilt-ink'); } }], yMin: 0, yMax: 1, xLabel: 'sweep' });

const plot = new Plot('#plot', {
  x: [-5.2, 5.2], y: [-3.7, 3.7], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'points, graph and colour that has arrived',
  draw(p) {
    const g = S.g; if (!g) return;
    const faint = theme.c('--ink-faint'), ground = theme.c('--plot-ground'), run = S.run, F = run.F, foc = focusNode();
    const wmax = S.mode === 'radius' ? 1 : 1;
    for (const [i, j, w] of g.edges) p.line(S.pts[i].x, S.pts[i].y, S.pts[j].x, S.pts[j].y, { color: faint, width: 1, alpha: S.mode === 'radius' ? 0.12 + 0.55 * w / wmax : 0.5 });
    if (foc >= 0) for (const [j] of g.W[foc]) p.line(S.pts[foc].x, S.pts[foc].y, S.pts[j].x, S.pts[j].y, { color: theme.c('--gilt'), width: 2.25 });
    S.pts.forEach((pt, i) => {
      const l = S.lab[i], m = F[2 * i] + F[2 * i + 1], pred = call(i);
      if (l >= 0) { p.dot(pt.x, pt.y, { fill: false, color: theme.c('--gilt'), r: 11.5, width: 2.5 }); p.dot(pt.x, pt.y, { color: theme.series(l), shape: ['circle', 'square'][l], r: 7.5, ringColor: theme.c('--ink') }); return; }
      if (!S.seen[i]) { p.dot(pt.x, pt.y, { fill: false, color: faint, shape: 'diamond', r: 5.5, width: 2 }); return; }
      if (pred < 0) { p.dot(pt.x, pt.y, { fill: false, color: faint, r: 5.5, width: 2 }); return; }
      p.dot(pt.x, pt.y, { color: mix(ground, theme.series(pred), 0.2 + 0.8 * clamp(m, 0, 1)), shape: ['circle', 'square'][pred], r: 5.5 });
    });
    if (foc >= 0) { const pt = S.pts[foc]; p.dot(pt.x, pt.y, { fill: false, color: theme.c('--ink'), r: 14, width: 2 }); }
  },
});
plot.draggable(() => S.pts, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; moved(); },
  onTap(pt, i, e) {
    if (e.shiftKey) { S.pts.splice(i, 1); S.lab.splice(i, 1); changed(); return; }
    S.lab[i] = S.lab[i] === 0 ? 1 : S.lab[i] === 1 ? -1 : 0;       // a tap turns a point: unlabelled, circle, square, unlabelled
    if (S.pts[i].truth === null && S.lab[i] >= 0) S.pts[i].truth = S.lab[i];
    changed();
  },
});
plot.on('click', at => {
  const u = S.place === 'u';
  S.pts.push({ x: at.x, y: at.y, truth: u ? null : +S.place, lab: -1 }); S.lab.push(u ? -1 : +S.place); changed();
});
plot.on('move', at => {
  const here = plot.px(at.x, at.y); let near = -1, best = 15;
  S.pts.forEach((p, i) => { const q = plot.px(p.x, p.y), d = Math.hypot(q[0] - here[0], q[1] - here[1]); if (d < best) { best = d; near = i; } });
  if (near !== S.hover) { S.hover = near; tell(); plot.request(); }
  if (near >= 0) { const F = S.run.F, p = S.pts[near]; plot.tip(`point #${near + 1}${S.lab[near] >= 0 ? `, labelled ${NAME[S.lab[near]]}` : ''}\ncolour ${pair(F[2 * near], F[2 * near + 1])}`, p.x, p.y); } else plot.tip(null);
});
plot.on('leave', () => { plot.tip(null); if (S.hover !== -1) { S.hover = -1; tell(); plot.request(); } });

/* ---------- the run, one sweep at a time ---------- */
// The class a node is called: the larger of its two colours; none if both are 0 or they are level.
function call(i) { const a = S.run.F[2 * i], b = S.run.F[2 * i + 1]; return a + b <= 1e-12 || a === b ? -1 : b > a ? 1 : 0; }
function maxGap() { let d = 0; const F = S.run.F, st = S.star; for (let k = 0; k < F.length; k++) d = Math.max(d, Math.abs(F[k] - st[k])); return d; }
function record() {
  const unl = S.pts.map((p, i) => i).filter(i => S.lab[i] < 0 && S.pts[i].truth !== null);
  let have = 0, right = 0; for (const i of unl) { const c = call(i); if (c >= 0) have++; if (c >= 0 && c === S.pts[i].truth) right++; }
  const n = unl.length || 1;
  errChart.push(maxGap()); accChart.push(have / n, right / n);
}
function stepOnce() {
  const r = S.run; if (r.done || !S.g) { show(); return true; }
  sweep(r, S.g, S.lab); record();
  S.auto = r.moved;
  transport.speed = r.step < 8 ? 4 : r.step < 30 ? 25 : 150;
  if (!S.quiet) show();
  return r.done;
}
function restart(solveNow) {
  transport.pause();
  S.g = buildGraph(S.pts, S.mode, S.k, S.radius);
  const cf = closedForm(S.g, S.lab); S.star = cf.star; S.seen = cf.seen;
  S.island = S.pts.some((p, i) => S.lab[i] < 0 && !S.seen[i]);
  S.run = startRun(S.lab); S.auto = -1; S.hover = -1;
  errChart.clear(); accChart.clear(); record();
  transport.rearm();
  if (solveNow) finish(); else show();
}
function finish() {
  S.quiet = true; let g = 0;
  while (!S.run.done && !transport.step() && g++ < CAP + 5);
  S.quiet = false; transport.done = true; transport._sync(); show();
}
// The labels, the graph or a setting changed: the stepping is run to the end at once. `reset` goes back to the start to watch it.
function changed() { S.ver++; restart(true); }
// A point was dragged: only the graph moves. Rebuilt and settled again straight away.
function moved() { restart(true); }

/* ---------- words ---------- */
function focusNode() {
  if (S.hover >= 0 && S.hover < S.pts.length) return S.hover;
  if (S.auto >= 0 && S.run.step > 0 && !S.run.done) return S.auto;
  return S.settledPick;
}
// The least certain unlabelled node that has a colour: the one worth looking at once everything has settled.
function pickSettled() {
  let best = -1, gap = Infinity;
  S.pts.forEach((p, i) => { if (S.lab[i] >= 0 || !S.seen[i]) return; const F = S.run.F, d = Math.abs(F[2 * i] - F[2 * i + 1]); if (d < gap) { gap = d; best = i; } });
  if (best < 0) best = S.pts.findIndex((p, i) => S.lab[i] < 0 && S.g.deg[i] > 0);
  return best;
}
// The arithmetic of one node: the colours of its neighbours, their weighted average, and what the node holds.
function nodeMath(i) {
  const r = S.run, g = S.g, src = r.step > 0 ? r.prev : r.F, nbrs = [...g.W[i]];
  let a = 0, b = 0; for (const [j, w] of nbrs) { a += w * src[2 * j]; b += w * src[2 * j + 1]; }
  const weighted = S.mode === 'radius', show_ = nbrs.slice(0, 3);
  const lines = [`#${i + 1} has ${plural(nbrs.length, 'neighbour')}${weighted ? '' : ', each counting 1'}:`];
  for (const [j, w] of show_) lines.push(`  #${j + 1}${S.lab[j] >= 0 ? '*' : ' '} ${weighted ? 'w ' + f3(w, 2) + '  ' : ''}colour ${pair(src[2 * j], src[2 * j + 1])}`);
  if (nbrs.length > 3) lines.push(`  … and ${nbrs.length - 3} more`);
  const avg = g.deg[i] > 0 ? [a / g.deg[i], b / g.deg[i]] : [0, 0];
  lines.push(`${r.step > 0 ? 'average before this sweep' : 'average the first sweep will give'} = ${weighted ? '(Σ w·colour) ÷ Σ w' : 'sum ÷ ' + nbrs.length} = ${pair(a, b)} ÷ ${f3(g.deg[i], weighted ? 3 : 0)} = <em>${pair(avg[0], avg[1])}</em>`);
  return { text: lines.join('\n'), avg };
}
function stats() {
  const unl = S.pts.map((p, i) => i).filter(i => S.lab[i] < 0), withTruth = unl.filter(i => S.pts[i].truth !== null);
  const right = withTruth.filter(i => call(i) === S.pts[i].truth).length, have = unl.filter(i => call(i) >= 0).length, island = unl.filter(i => !S.seen[i]).length;
  return { unl: unl.length, truthN: withTruth.length, right, have, island, labelled: S.lab.filter(l => l >= 0).length };
}
// Solve another set-up to the end without touching the page (the experiments compare against it).
function solveFor(kind, seed, mode, k, radius) {
  const pts = makeData(kind, seed), lab = pickLabels(pts), g = buildGraph(pts, mode, k, radius), run = startRun(lab);
  while (!run.done) sweep(run, g, lab);
  const seen = reached(g, lab), t = pts.map((p, i) => i).filter(i => lab[i] < 0 && pts[i].truth !== null);
  const right = t.filter(i => { const a = run.F[2 * i], b = run.F[2 * i + 1]; return a + b > 1e-12 && a !== b && (b > a ? 1 : 0) === pts[i].truth; }).length;
  return { right, truthN: t.length, steps: run.step, island: pts.filter((p, i) => lab[i] < 0 && !seen[i]).length };
}
function tell() {
  const n = S.pts.length, r = S.run, s = stats();
  if (!n) return story.set({ step: 'no points', title: 'Nothing to label', body: 'There are no points. Under <b>a click on empty ground adds</b> choose a kind, then click the picture to add points. A circle or square is a labelled point; the third choice is an unlabelled one.' });
  if (!s.labelled) return story.set({ step: 'no labels', title: 'Nothing to spread', body: `None of the ${n} points carries a label, so there is nothing to flow along the graph. Tap a point to label it: a tap turns it circle, square, then back to unlabelled.` });
  const foc = focusNode(), nm = foc >= 0 && S.lab[foc] < 0 ? nodeMath(foc) : null;
  const unlN = s.unl, isl = s.island ? ` <b>${plural(s.island, 'point')}</b> ${s.island === 1 ? 'is' : 'are'} on an island no label can reach: ${s.island === 1 ? 'it stays' : 'they stay'} colourless, drawn as grey diamonds.` : '';
  const hov = S.hover >= 0 && S.lab[S.hover] >= 0 ? ` (point #${S.hover + 1} is labelled, so it never changes; showing another)` : '';
  if (r.step === 0) return story.set({ step: 'start', title: 'Only the labelled points know anything',
    body: `The <b>${s.labelled}</b> labelled points are fixed at 1 for their class. Every other point starts with no colour: (0, 0). Each sweep it takes the average of its neighbours' colours, so colour flows out along the edges.${isl}`,
    math: nm ? nm.text : `${plural(unlN, 'unlabelled point')}, none with a colour yet` });
  const gap = maxGap(), settled = r.done;
  if (settled) return story.set({ step: `settled after ${r.step} sweeps`, title: 'No point is changing any more',
    body: `The last sweep moved no point by more than ${TOL}. <b>${s.right}</b> of ${s.truthN} unlabelled points are right. One solve of a linear system gives the same answer; the stepping is within <b>${gapText(gap)}</b> of it.${isl}`,
    math: (nm ? nm.text + '\n' : '') + `exact answer, (I − P_UU)⁻¹ P_UL Y_L over ${S.seen.reduce((a, v) => a + v, 0)} reached points: largest gap to the stepping <em>${gapText(gap)}</em>` });
  story.set({ step: `sweep ${r.step}`, title: 'Every unlabelled point averages its neighbours',
    body: `The largest change in any point is <b>${f3(r.change, 4)}</b>${foc >= 0 && S.hover < 0 ? ', at the ringed point' : ''}. Colour strength is the label that has reached a point so far. <b>${s.have}</b> of ${unlN} unlabelled points have a colour.${hov}`,
    math: nm ? nm.text + `\nit held ${pair(r.prev[2 * foc], r.prev[2 * foc + 1])} before this sweep and now holds <em>${pair(r.F[2 * foc], r.F[2 * foc + 1])}</em>` : `largest change ${f3(r.change, 6)}` });
}
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: `sweeps to settle ${S.run.step}    edges ${S.g.edges.length}    labelled ${S.lab.filter(l => l >= 0).length}    unreachable ${stats().island}` });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
function show() {
  const s = stats(), r = S.run, n = S.pts.length;
  S.settledPick = r.done && S.seen ? pickSettled() : (r.step === 0 ? firstFocus() : -1);
  read.set('step', String(r.step)); read.set('edges', String(S.g.edges.length)); read.set('lab', `${s.labelled} of ${n}`);
  read.set('dec', `${s.have} of ${s.unl}`); read.set('isl', String(s.island), s.island > 0);
  read.set('right', s.truthN ? `${s.right} of ${s.truthN}` : '—'); read.set('dist', S.star ? gapText(maxGap()) : '—');
  kSlider.el.style.display = S.mode === 'knn' ? '' : 'none'; rSlider.el.style.display = S.mode === 'radius' ? '' : 'none';
  tell(); plot.request();
}
// Before the first sweep: an unlabelled neighbour of a labelled point, where the first colour will arrive.
function firstFocus() {
  for (let i = 0; i < S.pts.length; i++) if (S.lab[i] >= 0) for (const j of S.g.W[i].keys()) if (S.lab[j] < 0) return j;
  return S.pts.findIndex((p, i) => S.lab[i] < 0 && S.g.deg[i] > 0);
}
function setup(kind, seed, mode, k, radius) {
  if (kind !== S.kind || seed !== S.seed || !S.pts.length) { S.kind = kind; S.seed = seed; dataSel.set(kind, true); S.pts = makeData(kind, seed); S.lab = pickLabels(S.pts); }
  else S.lab = pickLabels(S.pts);
  S.mode = mode; S.k = k; S.radius = radius; modeSeg.set(mode, true); kSlider.set(k, true); rSlider.set(radius, true);
}
function newData() { S.pts = makeData(S.kind, S.seed); S.lab = pickLabels(S.pts); changed(); }
theme.onChange(() => { plot.request(); });
newData();

export { S, TOL, buildGraph, startRun, sweep, reached, closedForm, pickLabels, makeData, stats };
