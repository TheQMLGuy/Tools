// Matrix to graph. A square matrix A is a directed graph: A[i][j] is the weight of the arrow i -> j, 0 means none.
// The visitor edits either side and the other follows. The page reads the matrix several ways (A², Aᵏ, reachability,
// the row-stochastic matrix of a random walk) and walks the graph breadth-first, depth-first or at random, one step at a time.
import { Plot, Chart, Transport, ui, theme, fmt, esc, mix, alpha, la } from '../../lab/lab.js';

/* ---------- the math (pure functions, exported for the test) ---------- */
const MAXN = 8, WALK_TOL = 1e-9, WALK_CAP = 200;
const zeros = n => Array.from({ length: n }, () => new Array(n).fill(0));
const eye = n => zeros(n).map((r, i) => { r[i] = 1; return r; });
// whether there is an arrow at all, whatever its weight
const pattern = A => A.map(r => r.map(v => (v !== 0 ? 1 : 0)));
const matmul = (A, B) => la.mul(A, B);
function power(A, k) { let M = eye(A.length); for (let t = 0; t < k; t++) M = matmul(M, A); return M; }
// j is reachable from i when some walk of 0 to n-1 steps leads there: the pattern of I + B + B² + … + Bⁿ⁻¹
function reach(A) {
  const n = A.length, B = pattern(A); let P = eye(n), S = eye(n);
  for (let k = 1; k < n; k++) { P = pattern(matmul(P, B)); S = S.map((r, i) => r.map((v, j) => (v || P[i][j] ? 1 : 0))); }
  return S;
}
// the first k at which (Bᵏ)[i][j] becomes non-zero: the length of a shortest walk (Infinity if none)
function walkLength(A, i, j) {
  const n = A.length, B = pattern(A); let P = eye(n);
  for (let k = 0; k < n; k++) { if (P[i][j]) return k; P = pattern(matmul(P, B)); }
  return Infinity;
}
const outs = (A, u) => A[u].map((v, j) => (v !== 0 ? j : -1)).filter(j => j >= 0);
// every walk of exactly k steps from i to j (at most `limit` listed), with the product of its weights
function walks(A, i, j, k, limit = 6) {
  const out = []; let count = 0;
  const go = (u, path, prod) => {
    if (path.length === k + 1) { if (u === j) { count++; if (out.length < limit) out.push({ path: path.slice(), prod }); } return; }
    for (const v of outs(A, u)) { path.push(v); go(v, path, prod * A[u][v]); path.pop(); }
  };
  go(i, [i], 1);
  return { list: out, count };
}
// connected parts, arrows read both ways (union-find)
function weakParts(A) {
  const n = A.length, up = [...Array(n).keys()], find = x => (up[x] === x ? x : (up[x] = find(up[x])));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (A[i][j] !== 0) up[find(i)] = find(j);
  return relabel(Array.from({ length: n }, (_, i) => find(i)));
}
// strongly connected parts: Tarjan's algorithm (every node reaches every other inside a part)
function strongParts(A) {
  const n = A.length, idx = new Array(n).fill(-1), low = new Array(n).fill(0), on = new Array(n).fill(false), st = [], comp = new Array(n).fill(-1);
  let t = 0, c = 0;
  const visit = u => {
    idx[u] = low[u] = t++; st.push(u); on[u] = true;
    for (const v of outs(A, u)) { if (idx[v] < 0) { visit(v); low[u] = Math.min(low[u], low[v]); } else if (on[v]) low[u] = Math.min(low[u], idx[v]); }
    if (low[u] === idx[u]) { let w; do { w = st.pop(); on[w] = false; comp[w] = c; } while (w !== u); c++; }
  };
  for (let u = 0; u < n; u++) if (idx[u] < 0) visit(u);
  return relabel(comp);
}
// number parts 0, 1, 2… in the order their first node appears
function relabel(ids) { const m = new Map(); return ids.map(x => { if (!m.has(x)) m.set(x, m.size); return m.get(x); }); }
const isSymmetric = A => A.every((r, i) => r.every((v, j) => v === A[j][i]));
// fill in every missing reverse arrow; a pair with two different weights gets their average both ways
function symmetrize(A) {
  return A.map((r, i) => r.map((v, j) => { const w = A[j][i]; if (v === w) return v; if (v === 0) return w; if (w === 0) return v; return (v + w) / 2; }));
}
// put node order[t] in place t: rows and columns move together (P A Pᵀ)
const permuteMatrix = (A, order) => order.map(a => order.map(b => A[a][b]));
// the random walk: divide every row by its sum. A node with no way out keeps the walker (a loop of weight 1).
function rowStochastic(A) {
  return A.map((r, i) => { const s = r.reduce((a, v) => a + v, 0); return s > 0 ? r.map(v => v / s) : r.map((v, j) => (j === i ? 1 : 0)); });
}
// the distribution the walk keeps: π P = π with Σπ = 1. null when it is not unique (more than one closed part).
function stationary(P) {
  const n = P.length, M = la.T(P).map((r, i) => r.map((v, j) => v - (i === j ? 1 : 0))), b = new Array(n).fill(0);
  M[n - 1] = new Array(n).fill(1); b[n - 1] = 1;
  const x = la.solve(M, b);
  return x && x.every(v => v > -1e-9) ? x.map(v => Math.max(0, v)) : null;
}
const vecP = (pi, P) => P[0].map((_, j) => pi.reduce((s, p, i) => s + p * P[i][j], 0));
const l1 = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);

// breadth-first search: a queue; each step takes the node at its front and queues its unseen out-neighbours
function bfsInit(A, s) {
  const n = A.length, seen = new Array(n).fill(false), level = new Array(n).fill(-1), parent = new Array(n).fill(-1);
  seen[s] = true; level[s] = 0;
  return { kind: 'bfs', s, queue: [s], seen, level, parent, order: [], cur: -1, fresh: [], old: [], step: 0, done: false };
}
function bfsStep(A, r) {
  if (!r.queue.length) { r.done = true; return r; }
  const u = r.queue.shift(); r.cur = u; r.order.push(u); r.fresh = []; r.old = [];
  for (const v of outs(A, u)) { if (!r.seen[v]) { r.seen[v] = true; r.level[v] = r.level[u] + 1; r.parent[v] = u; r.queue.push(v); r.fresh.push(v); } else r.old.push(v); }
  r.step++; r.done = !r.queue.length; return r;
}
// depth-first search, as the recursion runs it: a stack of nodes still being explored; each step goes one arrow deeper
// to the first unseen out-neighbour of the node on top, or, if it has none left, backs up (pops it)
function dfsInit(A, s) {
  const n = A.length, seen = new Array(n).fill(false), parent = new Array(n).fill(-1);
  seen[s] = true;
  return { kind: 'dfs', s, stack: [s], seen, parent, order: [s], cur: s, act: 'start', from: -1, step: 0, done: false };
}
function dfsStep(A, r) {
  if (!r.stack.length) { r.done = true; return r; }
  const u = r.stack[r.stack.length - 1], v = outs(A, u).find(w => !r.seen[w]);
  if (v !== undefined) { r.seen[v] = true; r.parent[v] = u; r.order.push(v); r.stack.push(v); r.cur = v; r.from = u; r.act = 'go'; }
  else { r.stack.pop(); r.from = u; r.cur = r.stack.length ? r.stack[r.stack.length - 1] : -1; r.act = 'back'; }
  r.step++; r.done = !r.stack.length; return r;
}
// the random walk: a probability for every node, all of it on the start node; each step π ← π P
function walkInit(A, s) {
  const n = A.length, P = rowStochastic(A), pi = new Array(n).fill(0); pi[s] = 1;
  return { kind: 'walk', s, P, pi, prev: pi.slice(), hist: [pi.slice()], stat: stationary(P), change: Infinity, period: 0, step: 0, done: false };
}
function walkStep(A, r) {
  r.prev = r.pi; r.pi = vecP(r.pi, r.P); r.hist.push(r.pi.slice()); r.step++;
  r.change = l1(r.pi, r.prev);
  r.period = 0;
  if (r.change > 1e-6) for (let d = 2; d <= A.length && d < r.hist.length; d++) if (l1(r.pi, r.hist[r.hist.length - 1 - d]) < WALK_TOL) { r.period = d; break; }
  r.done = r.change < WALK_TOL || r.step >= WALK_CAP || (r.period > 0 && r.step >= 6 * r.period + 8);
  return r;
}

/* ---------- presets ---------- */
const ring = (n, rad = 1, rot = -Math.PI / 2) => Array.from({ length: n }, (_, i) => ({ x: rad * Math.cos(rot + 2 * Math.PI * i / n), y: -rad * Math.sin(rot + 2 * Math.PI * i / n) }));
const num = n => Array.from({ length: n }, (_, i) => String(i + 1));
const PRESETS = {
  small: () => ({ names: num(5), pos: ring(5), A: [[0, 1, 1, 0, 0], [0, 0, 1, 1, 0], [0, 0, 0, 1, 0], [0, 0, 0, 0, 1], [1, 0, 0, 0, 0]] }),
  islands: () => {
    const A = zeros(6); [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 4]].forEach(([i, j]) => { A[i][j] = 1; });
    const pos = [...ring(3, 0.55).map(p => ({ x: p.x - 0.75, y: p.y })), ...ring(3, 0.55, Math.PI / 2).map(p => ({ x: p.x + 0.75, y: p.y }))];
    // shuffle the names so the blocks are hidden until the nodes are sorted
    const order = [0, 3, 1, 4, 5, 2];
    return { names: order.map(i => String(i + 1)), pos: order.map(i => pos[i]), A: permuteMatrix(A, order) };
  },
  cycle: () => { const A = zeros(4); for (let i = 0; i < 4; i++) A[i][(i + 1) % 4] = 1; return { names: num(4), pos: ring(4, 1, Math.PI / 2 + Math.PI / 4), A }; },
  undirected: () => { const A = zeros(6); [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 3]].forEach(([i, j]) => { A[i][j] = 1; A[j][i] = 1; }); return { names: num(6), pos: ring(6), A }; },
  attention: () => {
    const words = ['the', 'cat', 'sat', 'on', 'mat'];
    const scores = [[0], [0.4, 1.2], [0.1, 1.6, 0.5], [0, 0.3, 1.1, 0.6], [0.6, 0.9, 0.3, 1.0, 0.8]];
    const A = zeros(5);
    scores.forEach((row, i) => {
      const e = row.map(Math.exp), s = e.reduce((a, v) => a + v, 0);
      let left = 100; row.forEach((_, j) => { const v = j === row.length - 1 ? left : Math.round(100 * e[j] / s); A[i][j] = v / 100; left -= v; });
    });
    return { names: words, pos: words.map((w, i) => ({ x: -1.1 + 0.55 * i, y: 0.35 * Math.cos(i * 1.3) })), A };
  },
  layer: () => {
    const A = zeros(5), W = [[0.8, -0.5, 0.3], [-0.2, 0.9, 0.6]];       // W[o][i]: output o from input i
    W.forEach((row, o) => row.forEach((w, i) => { A[i][3 + o] = w; }));   // the arrow input i -> output o
    return { names: ['x1', 'x2', 'x3', 'h1', 'h2'], pos: [{ x: -0.8, y: 0.8 }, { x: -0.8, y: 0 }, { x: -0.8, y: -0.8 }, { x: 0.8, y: 0.45 }, { x: 0.8, y: -0.45 }], A };
  },
  weather: () => ({ names: ['sun', 'rain', 'fog'], pos: ring(3, 0.85), A: [[0.7, 0.2, 0.1], [0.3, 0.4, 0.3], [0.4, 0.3, 0.3]] }),
};
const PRESET_NAMES = [['small', 'a small directed graph'], ['islands', 'two islands'], ['cycle', 'a four-cycle'], ['undirected', 'an undirected ring'], ['attention', 'an attention pattern'], ['layer', 'a network layer'], ['weather', 'a Markov chain']];

/* ---------- page state ---------- */
const S = { preset: 'small', n: 0, A: [], names: [], pos: [], view: 'A', k: 3, colourBy: 'none', clickMode: 'add', pick: -1, hoverCell: null, hoverHead: null, proc: 'bfs', start: 0, run: null, blocks: null, say: { kind: 'view' }, hits: [] };
const W = v => { if (!Number.isFinite(v)) return '—'; if (Number.isInteger(v)) return String(v).replace('-', '−'); const s = (Math.round(v * 1000) / 1000).toString(); return s.replace('-', '−'); };
const P3 = v => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(3));
// a distance: plain while it can be read (0.941), powers of ten once it is tiny (3.2e−5)
const dist = v => (v === 0 || v >= 1e-3 ? P3(v) : v.toExponential(1).replace('-', '−'));
const nm = i => esc(S.names[i]);
const list = a => (a.length ? a.map(nm).join(', ') : 'none');
const setOf = a => '{' + a.map(nm).join(', ') + '}';

/* ---------- side panel ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');

const walkCard = ui.card(side, 'Walk the graph');
const transport = new Transport(walkCard, { speed: 2, onStep: stepOnce, onReset: () => restartRun(true) });
const procSeg = ui.seg(walkCard, { label: 'each step', options: [['bfs', 'breadth-first'], ['dfs', 'depth-first'], ['walk', 'random walk']], value: S.proc, onChange: v => { S.proc = v; if (v === 'walk') setView('P', true); else if (S.view === 'P') setView('A', true); restartRun(true); } });
const startSel = ui.select(walkCard, { label: 'start at node', options: [], value: '0', onChange: v => { S.start = +v; restartRun(true); } });
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartHost.style.height = '120px'; walkCard.appendChild(chartHost);
const walkChart = new Chart(chartHost, { series: [{ name: 'distance to the settled distribution', get color() { return theme.c('--gilt-ink'); } }], log: true, xLabel: 'step' });

const readCard = ui.card(side, 'Read the matrix as');
const viewSeg = ui.seg(readCard, { exact: true, options: [['A', 'A'], ['A2', 'A²'], ['Ak', 'Aᵏ'], ['reach', 'who reaches whom'], ['P', 'random walk']], value: S.view, onChange: v => setView(v) });
const kSlider = ui.slider(readCard, { label: 'k, steps in a walk', min: 1, max: 7, step: 1, value: S.k, format: v => String(Math.round(v)), onInput: v => { S.k = Math.round(v); S.say = { kind: 'view' }; show(); } });
const colSeg = ui.seg(readCard, { label: 'colour the nodes by', options: [['none', 'nothing'], ['weak', 'connected parts'], ['strong', 'strongly connected']], value: S.colourBy, onChange: v => { S.colourBy = v; S.say = { kind: 'parts' }; show(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['n', 'nodes'], ['e', 'arrows (non-zero entries)'], ['sym', 'symmetric'], ['weak', 'connected parts'], ['strong', 'strongly connected parts'], ['step', 'walk steps']]);

const editCard = ui.card(side, 'Change the matrix');
const presetSel = ui.select(editCard, { label: 'start from', options: PRESET_NAMES, value: S.preset, onChange: v => { load(v); S.say = { kind: 'preset' }; show(); } });
const clickSeg = ui.seg(editCard, { label: 'a tap on the graph', options: [['add', 'adds or strengthens'], ['cut', 'removes']], value: S.clickMode, onChange: v => { S.clickMode = v; S.pick = -1; plot.request(); } });
const rowA = ui.row(editCard);
ui.button(rowA, { label: 'transpose', onClick: () => doTranspose() });
ui.button(rowA, { label: 'make symmetric', onClick: () => doSymmetric() });
ui.button(rowA, { label: 'shuffle names', onClick: () => doShuffle() });
ui.button(rowA, { label: 'sort into blocks', onClick: () => doBlocks() });
const rowB = ui.row(editCard);
ui.button(rowB, { label: 'add node', kind: 'ghost', onClick: () => addNode() });
ui.button(rowB, { label: 'remove node', kind: 'ghost', onClick: () => removeNode() });
ui.button(rowB, { label: 'clear arrows', kind: 'ghost', onClick: () => { S.A = zeros(S.n); edited({ kind: 'event', title: 'Every entry is 0', body: 'With every entry 0 there are no arrows. Type a weight into a cell, or tap two nodes, to draw one.' }); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Count two-step walks', text: 'Square the matrix and look at its biggest entry: it counts the walks of two arrows.', run() { load('small'); setView('A2', true); const c = biggest(power(S.A, 2)); S.say = { kind: 'view', cell: c }; experimentNote = 'two'; show(); scrollUp(); } },
  { title: 'Turn every arrow round', text: 'Transpose the matrix and do the same breadth-first search again.', run() {
    load('small'); procSeg.set('bfs', true); S.proc = 'bfs'; S.start = 0; startSel.set('0', true);
    const before = reach(S.A)[0].reduce((a, v) => a + v, 0) - 1;
    doTranspose(true); restartRun(false); finishRun();
    const after = S.run.order.length - 1;
    S.say = { kind: 'event', title: 'The transpose reverses every arrow', body: `Before, node 1 could reach <b>${before}</b> other nodes. After transposing, A<sup>T</sup>[i][j] = A[j][i], so every arrow points the other way and the search from node 1 now finds the nodes that could reach it: <b>${after}</b> of them, ${list(S.run.order.slice(1))}.`, math: `row 1 of Aᵀ = column 1 of A = [${S.A[0].map(W).join(' ')}]` };
    show(); scrollUp();
  } },
  { title: 'Same graph, new names', text: 'Shuffle the node names: the matrix looks different, the graph does not change.', run() { load('small'); doShuffle(); scrollUp(); } },
  { title: 'Two islands make blocks', text: 'A graph in two pieces hides two blocks in its matrix. Sort the nodes to see them.', run() { load('islands'); colSeg.set('weak', true); S.colourBy = 'weak'; doBlocks(); scrollUp(); } },
  { title: 'A random walk settles', text: 'Walk at random on a three-state weather chain. The probabilities stop changing.', run() { load('weather'); S.proc = 'walk'; procSeg.set('walk', true); setView('P', true); S.start = 0; startSel.set('0', true); restartRun(false); finishRun(); show(); scrollUp(); } },
  { title: 'A walk that never settles', text: 'On a cycle the walker goes round and round: the chain is periodic.', run() { load('cycle'); S.proc = 'walk'; procSeg.set('walk', true); setView('P', true); S.start = 0; startSel.set('0', true); restartRun(false); finishRun(); show(); scrollUp(); } },
]);
let experimentNote = '';
const scrollUp = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

/* ---------- the graph ---------- */
const NODE_R = p => (p.w < 420 ? 14 : 17);
const plot = new Plot('#plot', {
  x: [-1.35, 1.35], y: [-1.3, 1.3], equal: true, axes: false, grid: false, pad: [30, 10, 10, 10], title: 'the graph',
  draw(p) { drawGraph(p); },
});
// the arrows and their weight labels, drawn in pixels; the label points are kept for tapping
function drawGraph(p) {
  const g = p.g, n = S.n, A = S.view === 'P' && S.run && S.run.kind === 'walk' ? S.run.P : S.A, R = NODE_R(p), sym = isSymmetric(S.A);
  const weighted = A.some(r => r.some(v => v !== 0 && v !== 1)), hl = highlighted();
  const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), gilt = theme.c('--gilt'), neg = theme.series(1), ground = theme.c('--plot-ground');
  const maxW = Math.max(1e-9, ...A.flat().map(Math.abs));
  S.hits = [];
  const P = S.pos.map(q => p.px(q.x, q.y));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const w = A[i][j]; if (w === 0) continue;
    if (sym && j < i) continue;                       // an undirected pair is drawn once
    const on = hl.has(i + ',' + j) || (sym && hl.has(j + ',' + i));
    const col = on ? gilt : w < 0 ? neg : muted, width = on ? 3.5 : 1.2 + 2.2 * Math.abs(w) / maxW;
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = width; g.setLineDash(w < 0 && !on ? [6, 4] : []); g.lineCap = 'round';
    let lx, ly;
    if (i === j) {
      // a loop: a small circle on the side away from the middle
      const c = p.px(0, 0), dx = P[i][0] - c[0], dy = P[i][1] - c[1], d = Math.hypot(dx, dy) || 1, ux = dx / d || 0, uy = dy / d || -1;
      const cx = P[i][0] + ux * (R + 9), cy = P[i][1] + uy * (R + 9);
      g.beginPath(); g.arc(cx, cy, 11, 0, Math.PI * 2); g.stroke();
      if (!sym) head(g, cx - uy * 11, cy + ux * 11, -ux, -uy, 7);
      lx = cx + ux * 22; ly = cy + uy * 22;
    } else {
      const a = P[i], b = P[j], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const bend = !sym && A[j][i] !== 0 ? 0.16 * d : 0, cx = (a[0] + b[0]) / 2 - uy * bend, cy = (a[1] + b[1]) / 2 + ux * bend;
      const sdx = cx - a[0], sdy = cy - a[1], sd = Math.hypot(sdx, sdy) || 1, edx = b[0] - cx, edy = b[1] - cy, ed = Math.hypot(edx, edy) || 1;
      const s0 = [a[0] + sdx / sd * R, a[1] + sdy / sd * R], e0 = [b[0] - edx / ed * (R + 2), b[1] - edy / ed * (R + 2)];
      g.beginPath(); g.moveTo(s0[0], s0[1]); g.quadraticCurveTo(cx, cy, e0[0], e0[1]); g.stroke();
      if (!sym) head(g, e0[0], e0[1], edx / ed, edy / ed, 8 + width);
      lx = 0.25 * s0[0] + 0.5 * cx + 0.25 * e0[0]; ly = 0.25 * s0[1] + 0.5 * cy + 0.25 * e0[1];
    }
    g.setLineDash([]);
    S.hits.push({ i, j, X: lx, Y: ly });
    if (weighted || on) label(g, lx, ly, W(A === S.A ? w : +w.toFixed(2)), on ? ink : muted, ground);
  }
  // the nodes
  const parts = S.colourBy === 'weak' ? weakParts(S.A) : S.colourBy === 'strong' ? strongParts(S.A) : null;
  const r = S.run, walk = r && r.kind === 'walk', maxPi = walk ? Math.max(...r.pi) : 1;
  for (let i = 0; i < n; i++) {
    const [X, Y] = P[i];
    let fill = theme.c('--ground-raised'), ring = ink, ringW = 2, dash = [];
    if (parts) fill = mix(ground, theme.series(parts[i] % 8), 0.55);
    if (r && !walk) {
      if (r.kind === 'bfs') { if (r.order.includes(i)) { if (parts) { ring = gilt; ringW = 4; } else fill = gilt; } else if (r.seen[i]) { ring = theme.c('--gilt-ink'); dash = [4, 3]; ringW = 2.5; } }
      else { if (r.seen[i] && !r.stack.includes(i)) { if (parts) { ring = theme.c('--gilt-ink'); ringW = 3; } else fill = mix(ground, gilt, 0.45); } if (r.stack.includes(i)) { if (parts) { ring = gilt; ringW = 4; } else fill = gilt; } }
    }
    if (walk) fill = mix(ground, gilt, 0.12 + 0.88 * r.pi[i] / (maxPi || 1));
    g.beginPath(); g.arc(X, Y, R, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
    g.lineWidth = ringW; g.strokeStyle = ring; g.setLineDash(dash); g.stroke(); g.setLineDash([]);
    const cur = r && !walk && r.cur === i && !r.done;
    if (cur || S.pick === i) { g.beginPath(); g.arc(X, Y, R + 5, 0, Math.PI * 2); g.lineWidth = 2.5; g.strokeStyle = S.pick === i ? gilt : ink; g.stroke(); }
    if (hl.nodes.has(i)) { g.beginPath(); g.arc(X, Y, R + 4, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = gilt; g.stroke(); }
    g.fillStyle = ink; g.font = `700 ${S.names[i].length > 2 ? 10.5 : 12.5}px ${theme.c('--font-sans')}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(S.names[i], X, Y + 0.5);
    if (walk) label(g, X, Y + R + 11, P3(r.pi[i]), ink, ground);
    else if (r && r.kind === 'bfs' && r.level[i] >= 0 && (r.order.includes(i) || r.seen[i])) label(g, X + R + 18, Y - R - 6, 'level ' + r.level[i], muted, ground, 10.5);
  }
}
function head(g, x, y, ux, uy, s) {
  g.beginPath(); g.moveTo(x, y); g.lineTo(x - s * ux + s * 0.45 * uy, y - s * uy - s * 0.45 * ux); g.lineTo(x - s * ux - s * 0.45 * uy, y - s * uy + s * 0.45 * ux); g.closePath(); g.fill();
}
function label(g, x, y, text, color, ground, size = 11.5) {
  g.font = `650 ${size}px ${theme.c('--font-mono')}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = g.measureText(text).width + 8; g.fillStyle = alpha(ground, 0.9); g.fillRect(x - w / 2, y - size / 2 - 3, w, size + 6);
  g.fillStyle = color; g.fillText(text, x, y + 0.5);
}
// which arrows and nodes to light up: the hovered cell (and the walks it counts), a hovered row or column
function highlighted() {
  const set = new Set(); set.nodes = new Set();
  const c = S.hoverCell || (S.say.kind === 'view' && S.say.cell), h = S.hoverHead || (!S.hoverCell && S.say.kind === 'view' && !S.say.cell && S.view === 'A' ? { kind: 'row', i: S.pick >= 0 ? S.pick : 0 } : null);
  if (h) { for (let t = 0; t < S.n; t++) { if (h.kind === 'row' && S.A[h.i][t] !== 0) set.add(h.i + ',' + t); if (h.kind === 'col' && S.A[t][h.i] !== 0) set.add(t + ',' + h.i); } set.nodes.add(h.i); return set; }
  if (!c) return set;
  const [i, j] = c; set.nodes.add(i); set.nodes.add(j);
  if (S.view === 'A' || S.view === 'P') { set.add(i + ',' + j); return set; }
  if (S.view === 'reach') { const path = shortestPath(i, j); for (let t = 0; t + 1 < path.length; t++) set.add(path[t] + ',' + path[t + 1]); return set; }
  const k = S.view === 'A2' ? 2 : S.k, w = walks(S.A, i, j, k, 6);
  for (const { path } of w.list) for (let t = 0; t + 1 < path.length; t++) set.add(path[t] + ',' + path[t + 1]);
  return set;
}
function shortestPath(i, j) {
  const r = bfsInit(S.A, i); while (!r.done) bfsStep(S.A, r);
  if (!r.seen[j]) return [];
  const path = [j]; while (path[0] !== i) path.unshift(r.parent[path[0]]);
  return path;
}

// tapping nodes draws arrows; dragging moves them
plot.draggable(() => S.pos, {
  radius: 20,
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; },
  onTap(pt, i, e) {
    if (S.pick < 0) { S.pick = i; plot.request(); S.say = { kind: 'pick', i }; tell(); return; }
    const a = S.pick; S.pick = -1;
    if (S.clickMode === 'cut') {
      if (S.A[a][i] === 0) { S.say = { kind: 'event', title: 'No arrow to remove', body: `There is no arrow from ${nm(a)} to ${nm(i)}: A[${nm(a)}][${nm(i)}] is already 0.` }; show(); return; }
      const old = S.A[a][i]; S.A[a][i] = 0;
      edited({ kind: 'event', title: 'An arrow removed, an entry set to 0', body: `The arrow ${nm(a)} → ${nm(i)} is gone, so row ${nm(a)}, column ${nm(i)} of the matrix is now 0.`, math: `A[${nm(a)}][${nm(i)}]: ${W(old)} → 0`, cell: [a, i] });
      return;
    }
    const old = S.A[a][i]; S.A[a][i] = old + 1;
    edited({ kind: 'event', title: old ? 'A heavier arrow, a bigger entry' : 'A new arrow is a new entry', body: `${old ? 'The arrow' : 'An arrow'} from <b>${nm(a)}</b> to <b>${nm(i)}</b> ${old ? 'now weighs one more' : 'was drawn'}, so the entry in row ${nm(a)}, column ${nm(i)} changed. ${a === i ? 'An arrow from a node to itself is a <b>loop</b>: an entry on the diagonal.' : 'Row ' + nm(a) + ' is everything leaving ' + nm(a) + '.'}`, math: `A[${nm(a)}][${nm(i)}]: ${W(old)} → ${W(S.A[a][i])}\nrow ${nm(a)} = [${S.A[a].map(W).join(' ')}]`, cell: [a, i] });
  },
});
plot.on('click', (at, e) => {
  const [X, Y] = plot.px(at.x, at.y), h = S.hits.find(t => Math.hypot(t.X - X, t.Y - Y) < 14);
  if (!h) { if (S.pick >= 0) { S.pick = -1; S.say = { kind: 'view' }; show(); } return; }
  S.pick = -1;
  const { i, j } = h, old = S.A[i][j], sym = isSymmetric(S.A);
  const set = v => { S.A[i][j] = v; if (sym && i !== j) S.A[j][i] = v; };
  if (S.view === 'P') { S.say = { kind: 'event', title: 'These are probabilities', body: 'In the random-walk view the labels are the row-normalised probabilities, not the weights. Switch to <b>A</b> to change a weight.' }; show(); return; }
  if (S.clickMode === 'cut') set(0); else set(old + (e && e.shiftKey ? -1 : 1));
  const both = sym && i !== j ? ` and A[${nm(j)}][${nm(i)}] with it, to keep the matrix symmetric` : '';
  edited({ kind: 'event', title: S.A[i][j] === 0 ? 'An arrow removed, an entry set to 0' : 'A weight changed, an entry changed', body: `Tapping the weight on ${nm(i)} → ${nm(j)} changed A[${nm(i)}][${nm(j)}]${both}.${S.A[i][j] === 0 ? ' A weight of 0 means no arrow, so it disappears.' : ''}`, math: `A[${nm(i)}][${nm(j)}]: ${W(old)} → ${W(S.A[i][j])}`, cell: [i, j] });
});
plot.on('move', at => {
  const [X, Y] = plot.px(at.x, at.y), h = S.hits.find(t => Math.hypot(t.X - X, t.Y - Y) < 14);
  if (h) { const A = S.view === 'P' && S.run && S.run.kind === 'walk' ? S.run.P : S.A; plot.tip(`${S.names[h.i]} → ${S.names[h.j]}\n${S.view === 'P' ? 'probability' : 'weight'} ${W(+A[h.i][h.j].toFixed(4))}`, at.x, at.y); } else plot.tip(null);
});
plot.on('leave', () => plot.tip(null));

/* ---------- the matrices ---------- */
const matA = document.querySelector('#matA'), matV = document.querySelector('#matV');
let inputs = [];
function buildMatrix() {
  const n = S.n, small = n > 6;
  matA.classList.toggle('is-small', small); matV.classList.toggle('is-small', small);
  let h = `<colgroup><col style="width:34px">${'<col>'.repeat(n)}<col style="width:30px"></colgroup><thead><tr><th class="is-corner" title="row: from, column: to"></th>`;
  for (let j = 0; j < n; j++) h += `<th data-col="${j}">${nm(j)}</th>`;
  h += '<th class="is-sum" title="row sum: weight going out">out</th></tr></thead><tbody>';
  for (let i = 0; i < n; i++) {
    h += `<tr><th data-row="${i}">${nm(i)}</th>`;
    for (let j = 0; j < n; j++) h += `<td data-i="${i}" data-j="${j}"><input type="text" inputmode="decimal" spellcheck="false" autocomplete="off" aria-label="A row ${nm(i)} column ${nm(j)}" data-i="${i}" data-j="${j}"></td>`;
    h += `<td class="is-sum" data-sum="${i}"></td></tr>`;
  }
  h += `<tr><th class="is-sum" title="column sum: weight coming in">in</th>${Array.from({ length: n }, (_, j) => `<td class="is-sum" data-csum="${j}"></td>`).join('')}<td></td></tr></tbody>`;
  matA.innerHTML = h;
  inputs = [...matA.querySelectorAll('input')];
  inputs.forEach(inp => {
    inp.addEventListener('input', () => {
      const i = +inp.dataset.i, j = +inp.dataset.j, t = inp.value.trim().replace('−', '-'), v = t === '' ? 0 : parseFloat(t);
      if (!Number.isFinite(v)) return;
      const old = S.A[i][j]; if (v === old) return;
      S.A[i][j] = v;
      edited({ kind: 'event', title: v === 0 ? 'An entry set to 0, an arrow gone' : old === 0 ? 'A new entry is a new arrow' : 'A new weight on an arrow', body: `Row ${nm(i)}, column ${nm(j)} is the arrow from <b>${nm(i)}</b> to <b>${nm(j)}</b>. ${v === 0 ? 'At 0 it is not drawn.' : v < 0 ? 'A negative weight is drawn dashed.' : 'Its weight is the number in the cell.'}`, math: `A[${nm(i)}][${nm(j)}]: ${W(old)} → ${W(v)}`, cell: [i, j] }, inp);
    });
    inp.addEventListener('blur', () => { const i = +inp.dataset.i, j = +inp.dataset.j; inp.value = W(S.A[i][j]); });
    inp.addEventListener('focus', () => inp.select());
  });
  bindHover(matA);
  let v = `<colgroup><col style="width:34px">${'<col>'.repeat(n)}</colgroup><thead><tr><th class="is-corner"></th>${Array.from({ length: n }, (_, j) => `<th data-col="${j}">${nm(j)}</th>`).join('')}</tr></thead><tbody>`;
  for (let i = 0; i < n; i++) v += `<tr><th data-row="${i}">${nm(i)}</th>${Array.from({ length: n }, (_, j) => `<td data-i="${i}" data-j="${j}"></td>`).join('')}</tr>`;
  matV.innerHTML = v + '</tbody>';
  bindHover(matV);
  startSel.input.innerHTML = S.names.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join('');
  startSel.input.value = String(Math.min(S.start, n - 1));
}
function bindHover(table) {
  table.addEventListener('pointerover', e => {
    const td = e.target.closest('td[data-i]'), th = e.target.closest('th[data-row], th[data-col]');
    if (td) { S.hoverCell = [+td.dataset.i, +td.dataset.j]; S.hoverHead = null; }
    else if (th) { S.hoverHead = th.dataset.row !== undefined ? { kind: 'row', i: +th.dataset.row } : { kind: 'col', i: +th.dataset.col }; S.hoverCell = null; }
    else return;
    paintMatrices(); tell(); plot.request();
  });
  table.addEventListener('pointerleave', () => { S.hoverCell = null; S.hoverHead = null; paintMatrices(); tell(); plot.request(); });
}
// what the second matrix shows for each view
function viewMatrix() {
  if (S.view === 'A2') return power(S.A, 2);
  if (S.view === 'Ak') return power(S.A, S.k);
  if (S.view === 'reach') return reach(S.A);
  if (S.view === 'P') return rowStochastic(S.A);
  return null;
}
function paintMatrices(skip) {
  const n = S.n, c = S.hoverCell || (S.say.cell && S.say.kind !== 'event' ? S.say.cell : null), h = S.hoverHead;
  const inBlock = (i, j) => S.blocks && S.blocks.some(([a, b]) => i >= a && i < b && j >= a && j < b);
  inputs.forEach(inp => {
    const i = +inp.dataset.i, j = +inp.dataset.j, v = S.A[i][j];
    if (inp !== skip && document.activeElement !== inp) inp.value = W(v);
    inp.classList.toggle('is-on', v !== 0); inp.classList.toggle('is-neg', v < 0);
    const td = inp.parentElement;
    td.classList.toggle('is-hl', !!(c && c[0] === i && c[1] === j) || !!(h && ((h.kind === 'row' && h.i === i) || (h.kind === 'col' && h.i === j)) && v !== 0));
    td.classList.toggle('is-block', !!inBlock(i, j));
  });
  for (let i = 0; i < n; i++) {
    matA.querySelector(`[data-sum="${i}"]`).textContent = W(+S.A[i].reduce((a, v) => a + v, 0).toFixed(3));
    matA.querySelector(`[data-csum="${i}"]`).textContent = W(+S.A.reduce((a, r) => a + r[i], 0).toFixed(3));
  }
  for (const t of [matA, matV]) t.querySelectorAll('th[data-row], th[data-col]').forEach(th => {
    const i = th.dataset.row !== undefined ? +th.dataset.row : +th.dataset.col, isRow = th.dataset.row !== undefined;
    th.classList.toggle('is-hl', !!(h && h.i === i && (h.kind === 'row') === isRow) || !!(c && (isRow ? c[0] === i : c[1] === i)));
  });
  const M = viewMatrix(), card = document.querySelector('#viewCard');
  card.hidden = !M;
  if (M) {
    matV.querySelectorAll('td[data-i]').forEach(td => {
      const i = +td.dataset.i, j = +td.dataset.j, v = M[i][j];
      td.textContent = S.view === 'reach' ? (v ? '1' : '·') : S.view === 'P' ? (v === 0 ? '0' : v === 1 ? '1' : v.toFixed(2)) : W(+v.toFixed(3));
      td.classList.toggle('is-on', v !== 0); td.classList.toggle('is-hl', !!(c && c[0] === i && c[1] === j)); td.classList.toggle('is-block', !!inBlock(i, j));
    });
    const T = { A2: ['A squared', 'two-step walks'], Ak: [`A to the power ${S.k}`, `${S.k}-step walks`], reach: ['who reaches whom', 'I + A + … + Aⁿ⁻¹, as 0 or 1'], P: ['the random walk P', 'each row divided by its sum'] }[S.view];
    document.querySelector('#viewTitle').textContent = T[0]; document.querySelector('#viewNote').textContent = T[1];
    let vec = card.querySelector('.mg-vec');
    if (S.view === 'P' && S.run && S.run.kind === 'walk') { if (!vec) { vec = document.createElement('div'); vec.className = 'mg-vec'; card.appendChild(vec); } vec.innerHTML = `π after ${S.run.step} steps = [<b>${S.run.pi.map(P3).join(' ')}</b>]`; }
    else if (vec) vec.remove();
  }
  document.querySelector('#matNote').textContent = S.view === 'P' ? 'weights; P divides each row by its sum' : 'row = from, column = to; type a weight';
}

/* ---------- edits ---------- */
// the matrix changed: the walk starts again, the blocks outline goes, everything is redrawn
function edited(say, skip) {
  S.blocks = null; S.say = say; restartRun(false); show(skip);
}
function load(name) {
  const p = PRESETS[name](); S.preset = name; presetSel.set(name, true);
  S.A = p.A.map(r => r.slice()); S.names = p.names.slice(); S.pos = p.pos.map(q => ({ ...q })); S.n = S.A.length;
  S.pick = -1; S.hoverCell = null; S.hoverHead = null; S.blocks = null; S.start = 0; experimentNote = '';
  buildMatrix(); restartRun(false);
}
function apply(order) {        // reorder the nodes: the matrix, the names and the positions move together
  S.A = permuteMatrix(S.A, order); S.names = order.map(i => S.names[i]); S.pos = order.map(i => S.pos[i]);
  S.start = order.indexOf(S.start); buildMatrix();
}
function doTranspose(quiet) {
  const old = S.A; S.A = la.T(S.A); S.blocks = null;
  if (quiet) return;
  const changed = old.flat().filter((v, t) => v !== S.A.flat()[t]).length;
  edited({ kind: 'event', title: 'The transpose turns every arrow round', body: changed ? `A<sup>T</sup>[i][j] = A[j][i]: rows became columns, so every arrow i → j is now j → i. <b>${changed}</b> entries moved. Press <b>transpose</b> again to turn them back.` : 'This matrix is symmetric, so its transpose is itself: every arrow already had a partner going back.', math: `row ${nm(0)} of Aᵀ = column ${nm(0)} of A = [${S.A[0].map(W).join(' ')}]` });
}
function doSymmetric() {
  const before = S.A.flat().filter(v => v !== 0).length, was = isSymmetric(S.A);
  S.A = symmetrize(S.A);
  const added = S.A.flat().filter(v => v !== 0).length - before;
  edited({ kind: 'event', title: 'Symmetric means undirected', body: was ? 'The matrix was already symmetric: A[i][j] = A[j][i] for every pair.' : `Every arrow now has a partner going back with the same weight (<b>${added}</b> missing entries filled in; a pair with two different weights takes their average). A symmetric matrix is an undirected graph, so the arrows are drawn as plain lines.`, math: `A = Aᵀ  ${isSymmetric(S.A) ? 'holds' : 'fails'}` });
}
function doShuffle() {
  const n = S.n, perm = [...Array(n).keys()];
  let tries = 0; do { for (let i = n - 1; i > 0; i--) { const j = Math.floor(seeded() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; } } while (perm.every((v, i) => v === i) && ++tries < 20);
  const before = S.A.map(r => r.slice()), names = S.names.slice(), degOut = before.map(r => r.filter(v => v).length).sort().join(' ');
  apply(perm);
  const moved = before.flat().filter((v, t) => v !== S.A.flat()[t]).length, after = S.A.map(r => r.filter(v => v).length).sort().join(' ');
  edited({ kind: 'event', title: 'Same graph, a different matrix', body: `The nodes were listed in a new order, ${perm.map(i => esc(names[i])).join(', ')}. Rows and columns moved together (P A P<sup>T</sup>), so <b>${moved}</b> cells of the matrix changed, yet every node keeps the same arrows: the picture is identical. Anything that is about the graph, not the numbering, cannot change: the number of arrows, the out-degrees (${degOut} before, ${after} after), who reaches whom.`, math: `new order: ${perm.map(i => names[i]).join(' ')}\narrows ${before.flat().filter(v => v).length} → ${S.A.flat().filter(v => v).length}` });
}
function doBlocks() {
  const parts = weakParts(S.A), order = [...Array(S.n).keys()].sort((a, b) => parts[a] - parts[b] || a - b);
  const names = order.map(i => S.names[i]);
  apply(order);
  const p2 = weakParts(S.A), blocks = []; let a = 0;
  for (let i = 1; i <= S.n; i++) if (i === S.n || p2[i] !== p2[a]) { blocks.push([a, i]); a = i; }
  const outside = S.A.flat().filter((v, t) => v !== 0 && !blocks.some(([x, y]) => Math.floor(t / S.n) >= x && Math.floor(t / S.n) < y && t % S.n >= x && t % S.n < y)).length;
  S.say = { kind: 'event', title: blocks.length > 1 ? `${blocks.length} parts, ${blocks.length} blocks` : 'One piece, one block', body: blocks.length > 1 ? `The nodes are now listed part by part: ${blocks.map(([x, y]) => setOf([...Array(y - x).keys()].map(t => x + t))).join(' then ')}. No arrow joins two parts, so every entry outside the outlined diagonal blocks is 0 (${outside} are not): the matrix is <b>block diagonal</b>, and each block is the matrix of one piece of the graph.` : 'Every node is joined to every other, ignoring direction, so there is only one block: the whole matrix.', math: `order: ${names.join(' ')}\nblocks: ${blocks.map(([x, y]) => `${y - x}×${y - x}`).join(', ')}    non-zero entries outside them: ${outside}` };
  restartRun(false); S.blocks = blocks.length > 1 ? blocks : null; show();
}
let seed = 7; const seeded = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function addNode() {
  if (S.n >= MAXN) { S.say = { kind: 'event', title: `At most ${MAXN} nodes`, body: `This page keeps the matrix readable by stopping at ${MAXN} nodes.` }; show(); return; }
  const n = S.n, used = new Set(S.names); let k = n + 1; while (used.has(String(k))) k++;
  S.A = S.A.map(r => [...r, 0]); S.A.push(new Array(n + 1).fill(0)); S.names.push(String(k));
  const ang = Math.PI * 2 * seeded(); S.pos.push({ x: 1.05 * Math.cos(ang), y: 1.05 * Math.sin(ang) }); S.n = n + 1;
  buildMatrix(); edited({ kind: 'event', title: 'A new node is a new row and a new column', body: `Node <b>${k}</b> has no arrows yet, so its row and column are all zeros. Tap it and then another node to give it one.` });
}
function removeNode() {
  if (S.n <= 2) { S.say = { kind: 'event', title: 'Two nodes at least', body: 'A graph here keeps at least two nodes.' }; show(); return; }
  const i = S.pick >= 0 ? S.pick : S.n - 1, name = S.names[i];
  const keep = [...Array(S.n).keys()].filter(t => t !== i);
  S.A = keep.map(a => keep.map(b => S.A[a][b])); S.names = keep.map(t => S.names[t]); S.pos = keep.map(t => S.pos[t]); S.n--; S.pick = -1; S.start = Math.min(S.start, S.n - 1);
  buildMatrix(); edited({ kind: 'event', title: 'A node removed: its row and column go', body: `Node <b>${esc(name)}</b> and every arrow into or out of it are gone, which deletes row ${esc(name)} and column ${esc(name)}. (Tap a node first to choose which one goes; otherwise the last one does.)` });
}
function biggest(M) { let best = [0, 1], v = -Infinity; M.forEach((r, i) => r.forEach((x, j) => { if (i !== j && x > v) { v = x; best = [i, j]; } })); return best; }
function setView(v, silent) { S.view = v; viewSeg.set(v, true); S.say = { kind: 'view' }; experimentNote = ''; if (!silent) show(); }

/* ---------- the walk: one step at a time ---------- */
function restartRun(tellNow) {
  transport.pause();
  const A = S.A, s = Math.min(S.start, S.n - 1);
  if (S.proc === 'walk' && A.some(r => r.some(v => v < 0))) S.run = { kind: 'walk', blocked: true, step: 0, done: true, pi: new Array(S.n).fill(0), P: zeros(S.n), hist: [] };
  else S.run = S.proc === 'bfs' ? bfsInit(A, s) : S.proc === 'dfs' ? dfsInit(A, s) : walkInit(A, s);
  walkChart.clear();
  if (S.run.kind === 'walk' && !S.run.blocked && S.run.stat) walkChart.push(l1(S.run.pi, S.run.stat));
  transport.rearm(); if (S.run.done) { transport.done = true; transport._sync(); }
  if (tellNow) { S.say = { kind: 'proc' }; show(); }
}
function stepOnce() {
  const r = S.run; if (r.done) return true;
  if (r.kind === 'bfs') bfsStep(S.A, r); else if (r.kind === 'dfs') dfsStep(S.A, r); else { walkStep(S.A, r); if (r.stat) walkChart.push(Math.max(1e-16, l1(r.pi, r.stat))); }
  S.say = { kind: 'proc' }; if (!quiet) show();
  return r.done;
}
let quiet = false;
function finishRun() { quiet = true; let g = 0; while (!S.run.done && !transport.step() && g++ < 1000); quiet = false; transport.done = true; transport._sync(); }

/* ---------- words ---------- */
function tell() {
  if (S.hoverHead) return tellHead(S.hoverHead);
  if (S.hoverCell) return tellCell(S.hoverCell);
  const say = S.say;
  if (say.kind === 'event') return story.set({ step: 'the matrix changed', title: say.title, body: say.body, math: say.math || '' });
  if (say.kind === 'pick') return story.set({ step: 'drawing an arrow', title: `From ${nm(say.i)} to …`, body: `Now tap the node the arrow should point to (${nm(say.i)} again for a loop). ${S.clickMode === 'cut' ? 'A tap on the graph removes arrows right now, so this takes the arrow away.' : 'It adds 1 to A[' + nm(say.i) + '][that node].'} Tap empty ground to cancel.`, math: `row ${nm(say.i)} now = [${S.A[say.i].map(W).join(' ')}]` });
  if (say.kind === 'proc') return tellProc();
  if (say.kind === 'parts') return tellParts();
  if (say.kind === 'preset') return tellPreset();
  return tellView(say.cell);
}
function tellHead(h) {
  const i = h.i, row = h.kind === 'row', idx = [...Array(S.n).keys()].filter(t => (row ? S.A[i][t] : S.A[t][i]) !== 0);
  const vals = row ? S.A[i] : S.A.map(r => r[i]), sum = vals.reduce((a, v) => a + v, 0);
  story.set({ step: row ? `row ${nm(i)}` : `column ${nm(i)}`, title: row ? `Row ${nm(i)} is every arrow leaving ${nm(i)}` : `Column ${nm(i)} is every arrow arriving at ${nm(i)}`,
    body: idx.length ? `${row ? 'Node' : 'Arrows reach node'} <b>${nm(i)}</b> ${row ? 'points to' : 'from'} ${list(idx)}: ${idx.length} non-zero ${idx.length === 1 ? 'entry' : 'entries'}, lit on the graph. ${row ? 'Their sum is the weight going out' : 'Their sum is the weight coming in'}.` : `${row ? 'Nothing leaves' : 'Nothing arrives at'} node <b>${nm(i)}</b>: the ${row ? 'row' : 'column'} is all zeros.`,
    math: `${row ? 'row' : 'column'} ${nm(i)} = [${vals.map(W).join(' ')}]\n${row ? 'out' : 'in'}-weight = ${idx.map(t => W(vals[t])).join(' + ') || '0'} = ${W(+sum.toFixed(3))}` });
}
function tellCell([i, j]) {
  const v = S.view, a = S.A[i][j];
  if (v === 'A') return story.set({ step: `A[${nm(i)}][${nm(j)}]`, title: a ? `An arrow from ${nm(i)} to ${nm(j)}` : `No arrow from ${nm(i)} to ${nm(j)}`, body: a ? `Row ${nm(i)}, column ${nm(j)} holds <b>${W(a)}</b>: the weight of the arrow ${nm(i)} → ${nm(j)}, lit on the graph.${S.A[j][i] ? ` The entry across the diagonal, A[${nm(j)}][${nm(i)}] = ${W(S.A[j][i])}, is the arrow back.` : ` A[${nm(j)}][${nm(i)}] is 0: no arrow back, so the matrix is not symmetric here.`}` : `Row ${nm(i)}, column ${nm(j)} is 0. Type a number into it, or tap ${nm(i)} then ${nm(j)} on the graph, to draw the arrow.`, math: `A[${nm(i)}][${nm(j)}] = ${W(a)}    A[${nm(j)}][${nm(i)}] = ${W(S.A[j][i])}` });
  if (v === 'P') {
    const r = S.A[i], s = r.reduce((x, y) => x + y, 0), P = rowStochastic(S.A);
    return story.set({ step: `P[${nm(i)}][${nm(j)}]`, title: `The chance of stepping from ${nm(i)} to ${nm(j)}`, body: s > 0 ? `A walker at <b>${nm(i)}</b> picks an outgoing arrow with probability in proportion to its weight. Row ${nm(i)} of A sums to ${W(+s.toFixed(3))}, so P[${nm(i)}][${nm(j)}] = ${W(a)} ÷ ${W(+s.toFixed(3))}.` : `Node <b>${nm(i)}</b> has no way out, so this page keeps the walker there: P[${nm(i)}][${nm(i)}] = 1.`, math: `P[${nm(i)}][${nm(j)}] = A[${nm(i)}][${nm(j)}] ÷ (row sum) = ${W(a)} ÷ ${W(+s.toFixed(3))} = ${P[i][j].toFixed(4)}` });
  }
  if (v === 'reach') {
    const R = reach(S.A), L = walkLength(S.A, i, j), path = shortestPath(i, j);
    return story.set({ step: `reach[${nm(i)}][${nm(j)}]`, title: R[i][j] ? `${nm(j)} can be reached from ${nm(i)}` : `${nm(j)} cannot be reached from ${nm(i)}`, body: R[i][j] ? (i === j ? 'Every node reaches itself with a walk of no steps: that is the I in I + A + … + Aⁿ⁻¹.' : `The shortest walk is ${path.map(nm).join(' → ')}: <b>${L}</b> step${L === 1 ? '' : 's'}, so (A<sup>${L}</sup>)[${nm(i)}][${nm(j)}] is the first power with a non-zero entry here (counting arrows, whatever their weights).`) : `No power of A up to A<sup>${S.n - 1}</sup> has a non-zero (${nm(i)}, ${nm(j)}) entry, and a longer walk would have to repeat a node, so no walk exists at all.`, math: R[i][j] ? `first k with (Bᵏ)[${nm(i)}][${nm(j)}] ≠ 0: k = ${L}    (B = A with every non-zero set to 1)` : `(Bᵏ)[${nm(i)}][${nm(j)}] = 0 for k = 0 … ${S.n - 1}` });
  }
  const k = v === 'A2' ? 2 : S.k, M = power(S.A, k), w = walks(S.A, i, j, k, 6);
  const head = `(A${k === 2 ? '²' : '^' + k})[${nm(i)}][${nm(j)}]`;
  let math;
  if (k === 2) {
    const terms = [...Array(S.n).keys()].filter(t => S.A[i][t] !== 0 && S.A[t][j] !== 0);
    math = `${head} = Σ over k of A[${nm(i)}][k]·A[k][${nm(j)}]\n` + (terms.length ? `= ${terms.map(t => `A[${nm(i)}][${nm(t)}]·A[${nm(t)}][${nm(j)}]`).join(' + ')}\n= ${terms.map(t => `${W(S.A[i][t])}·${W(S.A[t][j])}`).join(' + ')} = <em>${W(+M[i][j].toFixed(4))}</em>` : `every term has a 0 in it: <em>0</em>`);
  } else {
    math = `${head} = <em>${W(+M[i][j].toFixed(4))}</em>, the sum over ${w.count} walk${w.count === 1 ? '' : 's'} of the product of their weights\n` + w.list.map(x => `${x.path.map(t => S.names[t]).join('→')}   ${x.path.slice(1).map((t, q) => W(S.A[x.path[q]][t])).join('·')} = ${W(+x.prod.toFixed(4))}`).join('\n') + (w.count > w.list.length ? `\n… and ${w.count - w.list.length} more` : '');
  }
  const unit = S.A.every(r => r.every(x => x === 0 || x === 1));
  const cancel = w.count > 0 && Math.abs(M[i][j]) < 1e-12 ? ` Here the walks exist but their products cancel to 0: with negative weights a zero entry does not mean "no walk".` : '';
  story.set({ step: `${k}-step walks from ${nm(i)} to ${nm(j)}`, title: w.count ? `${w.count} walk${w.count === 1 ? '' : 's'} of ${k} steps from ${nm(i)} to ${nm(j)}` : `No walk of ${k} steps from ${nm(i)} to ${nm(j)}`,
    body: (w.count ? `Each term of the sum is one walk ${nm(i)} → … → ${nm(j)} that uses ${k} arrows; ${w.list.length < w.count ? 'some are' : 'they are'} lit on the graph. ${unit ? 'Every weight is 1, so every walk adds 1 and the entry simply <b>counts</b> the walks.' : 'Each walk adds the product of its weights, so the entry is a weighted count.'}` : `Every way of choosing ${k - 1} middle node${k > 2 ? 's' : ''} hits a missing arrow, so every term is 0.`) + cancel + (experimentNote === 'two' && !S.hoverCell ? ' This is the biggest entry of A²; hover any cell to see its walks.' : ''),
    math });
}
function tellView(cell) {
  if (cell) return tellCell(cell);
  const v = S.view;
  if (v === 'A') { const f = S.pick >= 0 ? S.pick : 0; return tellHead({ kind: 'row', i: f }); }
  if (v === 'A2' || v === 'Ak') return tellCell(biggest(power(S.A, v === 'A2' ? 2 : S.k)));
  if (v === 'reach') {
    const R = reach(S.A), full = R.every(r => r.every(x => x)), sp = strongParts(S.A), ns = Math.max(...sp) + 1;
    return story.set({ step: 'who reaches whom', title: full ? 'Every node reaches every other' : 'Some nodes cannot reach others', body: `A 1 in row i, column j means some walk leads from i to j. It is the pattern of I + A + A² + … + A<sup>${S.n - 1}</sup>: a shortest walk never visits a node twice, so it has at most ${S.n - 1} steps. ${full ? 'All entries are 1: the graph is <b>strongly connected</b>.' : `The graph splits into <b>${ns}</b> strongly connected part${ns === 1 ? '' : 's'}: inside a part everyone reaches everyone.`} Hover a cell for the shortest walk.`, math: `rows: ${R.map((r, i) => `${S.names[i]}→${r.reduce((a, x) => a + x, 0)}`).join('  ')}   (how many nodes each one reaches, itself included)` });
  }
  if (v === 'P') return tellProc();
}
function tellParts() {
  const w = weakParts(S.A), s = strongParts(S.A), nw = Math.max(...w) + 1, ns = Math.max(...s) + 1;
  const groups = ids => [...new Set(ids)].map(c => setOf([...Array(S.n).keys()].filter(i => ids[i] === c))).join(' ');
  story.set({ step: 'parts of the graph', title: S.colourBy === 'strong' ? `${ns} strongly connected part${ns === 1 ? '' : 's'}` : `${nw} connected part${nw === 1 ? '' : 's'}`,
    body: S.colourBy === 'strong' ? `Inside a <b>strongly connected</b> part every node can reach every other along the arrows. Parts with arrows between them in one direction only stay separate. Found with Tarjan's algorithm, one depth-first search.` : S.colourBy === 'weak' ? `Ignoring the direction of the arrows, the graph falls into ${nw} piece${nw === 1 ? '' : 's'} with nothing between them. ${nw > 1 ? 'Press <b>sort into blocks</b> to see each piece as a block of the matrix.' : ''}` : 'Choose how to colour the nodes: by connected parts (arrows read both ways) or strongly connected parts (arrows followed as drawn).',
    math: `connected parts: ${groups(w)}\nstrongly connected: ${groups(s)}` });
}
function tellPreset() {
  const t = {
    small: ['A small directed graph', 'Five nodes and seven arrows, every weight 1. Hover a row number to see a node\'s outgoing arrows; switch to <b>A²</b> to count walks.'],
    islands: ['Two islands', 'Six nodes in two pieces with no arrow between them, but the names are mixed so the matrix hides it. Press <b>sort into blocks</b>.'],
    cycle: ['A four-cycle', 'Each node points to the next, round in a ring. Its powers move every walker one place along: A⁴ = I.'],
    undirected: ['An undirected ring', 'Every arrow has a partner going back, so the matrix is symmetric and the arrows are drawn as lines.'],
    attention: ['An attention pattern', `Row i is how much token i reads from each token: a softmax of scores, so each row sums to 1. With a causal mask a token reads only itself and earlier tokens: the matrix is lower triangular, and no arrow points forward.`],
    layer: ['A network layer', 'Inputs x1, x2, x3 feed outputs h1, h2: h = Wx. Each weight W[o][i] is an arrow from input i to output o (A = Wᵀ here, since rows are "from"). Negative weights are dashed. Two layers in a row would be A²: the paths from inputs, through the middle, to outputs.'],
    weather: ['A Markov chain', 'Three weather states; row i is the chance of each state tomorrow given state i today, so every row sums to 1. Choose <b>random walk</b> and press <b>run</b>.'],
  }[S.preset];
  story.set({ step: 'start from', title: t[0], body: t[1], math: `row sums: ${S.A.map(r => W(+r.reduce((a, v) => a + v, 0).toFixed(3))).join(' ')}    arrows: ${S.A.flat().filter(v => v).length}` });
}
function tellProc() {
  const r = S.run, n = S.n;
  if (r.kind === 'bfs') {
    if (r.step === 0) return story.set({ step: 'breadth-first search', title: `Start at ${nm(r.s)}`, body: `Breadth-first search keeps a <b>queue</b> of nodes seen but not yet visited, the <b>frontier</b>. It starts with ${nm(r.s)} alone. Each step takes the node at the front, visits it, and puts its unseen out-neighbours at the back, so nodes are visited in order of how many arrows away they are.`, math: `queue (frontier): ${nm(r.s)}\nseen: ${setOf([r.s])}` });
    const seen = [...Array(n).keys()].filter(i => r.seen[i]);
    if (r.done) {
      const R = reach(S.A), row = R[r.s].reduce((a, v) => a + v, 0), lv = [...Array(n).keys()].filter(i => r.seen[i] && i !== r.s);
      return story.set({ step: `done after ${r.step} steps`, title: `Visited ${r.order.length} of ${n} nodes`, body: `The queue is empty. Every node that any walk from ${nm(r.s)} can reach has been visited, in the order ${list(r.order)}: exactly the 1s in row ${nm(r.s)} of the who-reaches-whom matrix (${row}). The <b>level</b> of a node is its distance in arrows: the first power k with a non-zero (${nm(r.s)}, j) entry.${n > r.order.length ? ` ${n - r.order.length} node${n - r.order.length === 1 ? ' is' : 's are'} out of reach.` : ''}`, math: lv.map(j => `level ${nm(j)} = ${r.level[j]}   first k with (Bᵏ)[${S.names[r.s]}][${S.names[j]}] ≠ 0: ${walkLength(S.A, r.s, j)}`).slice(0, 6).join('\n') || 'no other node reached' });
    }
    return story.set({ step: `breadth-first, step ${r.step}`, title: `Visit ${nm(r.cur)}, the front of the queue`, body: `${nm(r.cur)} points to ${list(outs(S.A, r.cur))}. ${r.fresh.length ? `New: ${list(r.fresh)}, which join${r.fresh.length === 1 ? 's' : ''} the back of the queue at level ${r.level[r.cur] + 1}.` : 'Nothing new.'} ${r.old.length ? `${list(r.old)} ${r.old.length === 1 ? 'was' : 'were'} seen already and ${r.old.length === 1 ? 'is' : 'are'} skipped.` : ''}`,
      math: `visited, in order: ${r.order.map(i => S.names[i]).join(' ')}\nqueue (frontier): ${r.queue.map(i => S.names[i]).join(' ') || 'empty'}\nseen: ${setOf(seen)}` });
  }
  if (r.kind === 'dfs') {
    const seen = [...Array(n).keys()].filter(i => r.seen[i]);
    const stackTxt = `stack (deepest last): ${r.stack.map(i => S.names[i]).join(' ') || 'empty'}\nvisited, in order: ${r.order.map(i => S.names[i]).join(' ')}\nseen: ${setOf(seen)}`;
    if (r.step === 0) return story.set({ step: 'depth-first search', title: `Start at ${nm(r.s)}`, body: `Depth-first search goes as deep as it can: from the node on top of its <b>stack</b> it follows the first arrow to an unseen node and pushes it. When a node has no unseen out-neighbour left it is popped and the search backs up. The stack is the frontier.`, math: stackTxt });
    if (r.done) return story.set({ step: `done after ${r.step} steps`, title: `Visited ${r.order.length} of ${n} nodes`, body: `The stack is empty. Depth-first found the same nodes as breadth-first would, row ${nm(r.s)} of the who-reaches-whom matrix, but in a different order: ${list(r.order)}. It pushed ${r.order.length - 1} times and backed up ${r.order.length} times.`, math: stackTxt });
    return story.set({ step: `depth-first, step ${r.step}`, title: r.act === 'go' ? `Go deeper: ${nm(r.from)} → ${nm(r.cur)}` : `Back up from ${nm(r.from)}`, body: r.act === 'go' ? `The first unseen out-neighbour of ${nm(r.from)} is ${nm(r.cur)}: visit it and push it on the stack.` : `Every out-neighbour of ${nm(r.from)} (${list(outs(S.A, r.from))}) is seen already, so ${nm(r.from)} is finished and popped.${r.cur >= 0 ? ` The search goes back to ${nm(r.cur)}.` : ''}`, math: stackTxt });
  }
  // the random walk
  if (r.blocked) return story.set({ step: 'random walk', title: 'A walk needs weights that are not negative', body: 'Some weights are negative, and a probability cannot be. Make every weight 0 or more (or choose the Markov chain to start from) to walk at random.' });
  const stat = r.stat, gap = stat ? l1(r.pi, stat) : NaN, j = r.pi.indexOf(Math.max(...r.pi));
  const dead = S.A.map((row, i) => row.every(v => v === 0) ? i : -1).filter(i => i >= 0);
  const deadNote = dead.length ? ` ${list(dead)} ${dead.length === 1 ? 'has' : 'have'} no way out; the walker stays put there.` : '';
  const statLine = stat ? `settled distribution (π P = π, Σπ = 1): [${stat.map(P3).join(' ')}]` : 'π P = π has more than one solution: where the walk ends up depends on where it starts';
  if (r.step === 0) return story.set({ step: 'random walk', title: `All the probability starts on ${nm(r.s)}`, body: `A walker stands on ${nm(r.s)}. Each step it follows one outgoing arrow, chosen with probability in proportion to the weight: row i of <b>P</b> is row i of A divided by its sum. The row vector π of where it might be is multiplied by P each step.${deadNote}`, math: `π = [${r.pi.map(P3).join(' ')}]\n${statLine}` });
  const sum = [...Array(n).keys()].filter(i => r.prev[i] !== 0 && r.P[i][j] !== 0);
  const work = `π[${S.names[j]}] = Σ π[i]·P[i][${S.names[j]}] = ${sum.map(i => `${P3(r.prev[i])}·${r.P[i][j].toFixed(2)}`).join(' + ') || '0'} = ${P3(r.pi[j])}`;
  if (r.done) {
    const per = r.period > 0;
    return story.set({ step: `${per ? 'stopped' : 'settled'} after ${r.step} steps`, title: per ? `It repeats every ${r.period} steps and never settles` : 'The probabilities stopped changing',
      body: per ? `The chain is <b>periodic</b>: the walker returns to where it was every ${r.period} steps, so π keeps cycling. ${stat ? `π P = π still has a solution, the uniform-looking [${stat.map(P3).join(' ')}], and the average of π over a period equals it, but the walk itself never arrives there.` : ''} Add a loop to any node (a diagonal entry) to break the rhythm.` : `π no longer moves (change below ${WALK_TOL}). ${stat ? `It is the distribution the chain keeps, the solution of π P = π: off by <b>${dist(gap)}</b>. Start the walk anywhere else and it ends here too.` : 'The chain has more than one closed part, so another start can end somewhere else.'}${deadNote} PageRank is this walk on the web graph, with a small jump to a random page added so that it always settles.`,
      math: `π = [${r.pi.map(P3).join(' ')}]\n${statLine}` });
  }
  story.set({ step: `random walk, step ${r.step}`, title: 'π ← π P', body: `Each node's new probability collects what flows in along its arrows: the probability of each node before, times its chance of stepping here. ${stat ? `Distance to the settled distribution: <b>${dist(gap)}</b>.` : ''}${r.period ? ` π equals what it was ${r.period} steps ago: the walk is going round.` : ''}${deadNote}`, math: `${work}\nπ = [${r.pi.map(P3).join(' ')}]\nchange this step ${dist(r.change)}` });
}

/* ---------- keeping the page in step ---------- */
function show(skip) {
  const sp = strongParts(S.A), wp = weakParts(S.A);
  read.set('n', String(S.n)); read.set('e', String(S.A.flat().filter(v => v !== 0).length));
  read.set('sym', isSymmetric(S.A) ? 'yes' : 'no', isSymmetric(S.A)); read.set('weak', String(Math.max(...wp) + 1)); read.set('strong', String(Math.max(...sp) + 1));
  read.set('step', String(S.run.step));
  kSlider.el.style.display = S.view === 'Ak' ? '' : 'none';
  chartHost.style.display = S.proc === 'walk' ? '' : 'none';
  paintMatrices(skip); tell(); plot.request(); keyFill();
}
// the key under the stage follows what is on the graph
function keyFill() {
  const k = ['<span><i class="is-arrow"></i>arrow i → j: A[i][j] ≠ 0</span>'];
  if (S.A.some(r => r.some(v => v < 0))) k.push('<span><i class="is-neg"></i>negative weight</span>');
  k.push('<span><i class="is-hl"></i>lit: what the matrix cell or row under the pointer means</span>');
  if (S.proc === 'bfs') k.push('<span><i class="is-seen"></i>visited</span>', '<span><i class="is-front"></i>in the queue (frontier)</span>', '<span><i class="is-cur"></i>visited this step</span>');
  else if (S.proc === 'dfs') k.push('<span><i class="is-seen"></i>on the stack</span>', '<span><i class="is-cur"></i>top of the stack</span>');
  else k.push('<span><i class="is-seen"></i>more gold: more probability of being there</span>');
  document.querySelector('#key').innerHTML = k.join('');
}
theme.onChange(() => plot.request());
load('small'); S.say = { kind: 'view' }; show();

export { S, pattern, power, reach, walkLength, walks, weakParts, strongParts, isSymmetric, symmetrize, permuteMatrix, rowStochastic, stationary, bfsInit, bfsStep, dfsInit, dfsStep, walkInit, walkStep, PRESETS };
