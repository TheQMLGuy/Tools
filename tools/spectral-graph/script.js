// Spectral graph theory. An editable undirected graph; its adjacency, degree and Laplacian matrices; the eigenvalues of
// the Laplacian as a spectrum; any eigenvector drawn as node colours; the Fiedler vector's sign split against the best
// ratio cut found by trying every split; the spectral embedding; and power iteration finding the Fiedler vector step by step.
import { Plot, Transport, ui, theme, diverge } from '../../lab/lab.js';
import * as G from './spectral-engine.js';

const MAXN = 16;
const S = { preset: 'bridge', pos: [], E: [], n: 0, A: [], L: [], sp: null, k: 1, mode: 'join', pick: -1, mat: 'L', pw: null, paint: 'vec', best: null, fied: null, comp: null, say: { kind: 'start' } };
const f3 = x => (Math.abs(x) < 5e-4 ? 0 : x).toFixed(3).replace('-', '−');
const f2 = x => (Math.abs(x) < 5e-3 ? 0 : x).toFixed(2).replace('-', '−');
const nm = i => String(i + 1);
const setOf = side => '{' + side.map((s, i) => (s ? nm(i) : null)).filter(Boolean).join(', ') + '}';
const notSet = side => setOf(side.map(s => !s));
const sub = k => String(k).split('').map(c => '₀₁₂₃₄₅₆₇₈₉'[+c]).join('');
// node colour: positive blue, negative orange, strength by size relative to the largest entry
const tint = (v, i) => { if (!v) return theme.c('--ground-raised'); const mx = Math.max(1e-12, ...v.map(Math.abs)); return diverge(v[i] / mx); };

const story = ui.story('#story');
const side = document.querySelector('#side');

/* ---------- side panel ---------- */
const pwCard = ui.card(side, 'Find an eigenvector by power iteration');
const transport = new Transport(pwCard, { speed: 3, onStep: stepOnce, onReset: () => { restartPower(); S.paint = 'power'; S.say = { kind: 'power' }; show(); } });
const kSel = ui.select(pwCard, { label: 'colour the nodes by eigenvector', options: [], value: '1', onChange: v => pickK(+v) });

const editCard = ui.card(side, 'The graph');
const presetSel = ui.select(editCard, { label: 'start from', options: [['bridge', 'two clusters and a bridge'], ['path', 'a path'], ['cycle', 'a cycle'], ['complete', 'a complete graph'], ['grid', 'a grid']], value: S.preset, onChange: v => { load(v); S.say = { kind: 'start' }; show(); } });
ui.seg(editCard, { label: 'a tap on a node', options: [['join', 'joins two nodes'], ['delete', 'deletes it']], value: S.mode, onChange: v => { S.mode = v; S.pick = -1; plot.request(); } });
const rowB = ui.row(editCard);
ui.button(rowB, { label: 'remove the bridge', onClick: () => cutBridge() });
ui.button(rowB, { label: 'clear', kind: 'ghost', onClick: () => { S.pos = []; S.E = []; rebuild({ kind: 'event', title: 'An empty graph', body: 'Click empty ground to add nodes, then tap two nodes to join them.' }); } });

const matCard = ui.card(side, 'The matrices');
ui.seg(matCard, { exact: true, options: [['A', 'A, adjacency'], ['D', 'D, degree'], ['L', 'L = D − A']], value: S.mat, onChange: v => { S.mat = v; paintMatrix(); } });
const matWrap = document.createElement('div'); matWrap.className = 'sg-wrap'; matCard.appendChild(matWrap);
const matTable = document.createElement('table'); matTable.className = 'sg-mat'; matWrap.appendChild(matTable);

const read = ui.readout(ui.card(side, 'Right now'), [['n', 'nodes'], ['e', 'edges'], ['zero', 'zero eigenvalues'], ['parts', 'connected parts'], ['l2', 'λ₂, connectivity'], ['fcut', 'Fiedler split: edges cut'], ['fratio', 'Fiedler ratio cut'], ['bratio', 'best ratio cut']]);

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Cut the bridge', text: 'Remove the one edge between the clusters. λ₂ drops to exactly 0.', run() { load('bridge'); cutBridge(); scrollUp(); } },
  { title: 'Watch an eigenvector being found', text: 'Start from random numbers on the nodes and multiply by cI − L until the pattern stops changing.', run() { load('bridge'); restartPower(); S.paint = 'power'; for (let t = 0; t < 3; t++) transport.step(); S.say = { kind: 'power' }; show(); scrollUp(); } },
  { title: 'A path bends like a string', text: 'The Fiedler vector of a path is half a cosine wave: one end up, the other down.', run() { load('path'); pickK(1); S.say = { kind: 'vec', note: 'path' }; show(); scrollUp(); } },
  { title: 'A cycle has no best direction', text: 'Its eigenvalues come in equal pairs, so its Fiedler vector is not unique.', run() { load('cycle'); pickK(1); S.say = { kind: 'vec', note: 'cycle' }; show(); scrollUp(); } },
  { title: 'Higher eigenvectors wiggle more', text: 'On the grid, colour by the last eigenvector: neighbours get opposite signs.', run() { load('grid'); pickK(S.n - 1); S.say = { kind: 'vec', note: 'wiggle' }; show(); scrollUp(); } },
]);
const scrollUp = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

/* ---------- the graph ---------- */
const paintVec = () => (S.paint === 'power' && S.pw ? S.pw.x : S.sp && S.n > 0 ? S.sp.vectors[S.k] : null) || null;
const plot = new Plot('#plot', { x: [-1.45, 1.45], y: [-1.2, 1.2], equal: true, axes: false, grid: false, pad: [30, 10, 10, 10], title: 'the graph, coloured by an eigenvector', draw: p => drawGraph(p) });
function drawGraph(p) {
  const v = paintVec(), split = S.fied ? S.fied.side : null, best = S.best ? S.best.side : null;
  const showSplit = S.paint === 'vec' && S.k === 1 && split;
  for (const [i, j] of S.E) {
    const a = S.pos[i], b = S.pos[j], crossF = showSplit && split[i] !== split[j], crossB = showSplit && best && best[i] !== best[j];
    p.line(a.x, a.y, b.x, b.y, crossF ? { color: theme.c('--gilt'), width: 3.5, dash: [7, 5] } : { color: theme.c('--ink-faint'), width: 2 });
    if (crossB && !crossF) p.line(a.x, a.y, b.x, b.y, { color: theme.c('--ink'), width: 2, dash: [1.5, 4] });
  }
  const small = p.w < 420, r = small ? 9 : 12;
  S.pos.forEach((q, i) => {
    const val = v ? v[i] : 0;
    p.dot(q.x, q.y, { color: tint(v, i), shape: v && val < -1e-9 ? 'square' : 'circle', r, ringColor: theme.c('--ink') });
    if (S.pick === i) p.dot(q.x, q.y, { fill: false, color: theme.c('--gilt'), r: r + 6, width: 2.5 });
    p.text(q.x, q.y, nm(i), { align: 'center', size: small ? 10 : 11.5, weight: 760, color: theme.c('--ink') });
    if (v && S.n <= 12) p.text(q.x, q.y, f2(val), { align: 'center', dy: r + 11, size: 10.5, mono: true, bg: true, color: theme.c('--ink-muted') });
  });
}
plot.draggable(() => S.pos, {
  radius: 16,
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; },
  onTap(pt, i) {
    if (S.mode === 'delete') {
      const keep = S.pos.map((_, t) => t).filter(t => t !== i), map = new Map(keep.map((t, k) => [t, k]));
      S.pos = keep.map(t => S.pos[t]); S.E = S.E.filter(([a, b]) => a !== i && b !== i).map(([a, b]) => [map.get(a), map.get(b)]); S.pick = -1;
      rebuild({ kind: 'event', title: `Node ${nm(i)} deleted`, body: 'It and its edges are gone, and the nodes after it are renumbered. Its row and column left every matrix.' }); return;
    }
    if (S.pick < 0) { S.pick = i; plot.request(); S.say = { kind: 'event', title: `Join ${nm(i)} to …`, body: `Tap another node to join it to ${nm(i)}, or the same node to cancel. If they are joined already, the edge is removed.` }; tell(); return; }
    const a = Math.min(S.pick, i), b = Math.max(S.pick, i); S.pick = -1;
    if (a === b) { S.say = { kind: 'start' }; show(); return; }
    const at = S.E.findIndex(([x, y]) => x === a && y === b), before = S.n >= 2 ? S.sp.values[1] : 0;
    if (at >= 0) S.E.splice(at, 1); else S.E.push([a, b]);
    rebuild({ kind: 'edge', a, b, added: at < 0, before });
  },
});
plot.on('click', at => {
  if (S.pick >= 0) { S.pick = -1; S.say = { kind: 'start' }; show(); return; }
  if (S.mode !== 'join') return;
  if (S.pos.length >= MAXN) { S.say = { kind: 'event', title: `At most ${MAXN} nodes`, body: `Trying every cut doubles in work with each node; this page stops at ${MAXN}.` }; tell(); return; }
  S.pos.push({ x: at.x, y: at.y });
  rebuild({ kind: 'event', title: `Node ${S.pos.length} added`, body: 'A node with no edges is a piece on its own, so it adds one more zero eigenvalue. Tap it and another node to join it in.' });
});

/* ---------- the spectrum and the embedding ---------- */
const spec = new Plot('#spec', {
  x: [-0.3, 6], y: [0, 1.3], title: 'spectrum: eigenvalues of L', xLabel: 'eigenvalue', yTicks: false, pad: [26, 14, 38, 18],
  draw(p) {
    if (!S.sp || !S.n) return;
    const vals = S.sp.values, seen = new Map();
    vals.forEach((l, k) => {
      const key = l.toFixed(6), m = seen.get(key) || 0; seen.set(key, m + 1);
      const on = k === S.k, col = on ? theme.c('--gilt') : l === 0 ? theme.c('--ink') : theme.c('--ink-muted');
      p.line(l, 0, l, 0.7, { color: col, width: on ? 3 : 1.6 });
      p.dot(l, 0.7 + 0.13 * m, { color: col, r: on ? 6 : 4.5 });
    });
    p.text(vals[S.k], 1.2, `λ${sub(S.k + 1)} = ${f3(vals[S.k])}`, { align: 'center', size: 11, color: theme.c('--ink'), bg: true });
  },
});
spec.on('click', at => { if (!S.n) return; let k = 0; S.sp.values.forEach((l, t) => { if (Math.abs(l - at.x) < Math.abs(S.sp.values[k] - at.x)) k = t; }); pickK(k); });
const emb = new Plot('#emb', {
  x: [-0.8, 0.8], y: [-0.8, 0.8], equal: true, title: 'spectral embedding', xLabel: 'eigenvector 2', yLabel: 'eigenvector 3', pad: [28, 14, 40, 52],
  draw(p) {
    if (!S.sp || S.n < 3) { p.text(0, 0, 'needs 3 nodes', { align: 'center', color: theme.c('--ink-muted') }); return; }
    const x = S.sp.vectors[1], y = S.sp.vectors[2], v = paintVec();
    p.line(0, -5, 0, 5, { color: theme.c('--ink-faint'), width: 1, dash: [4, 4] });
    for (const [i, j] of S.E) p.line(x[i], y[i], x[j], y[j], { color: theme.c('--ink-faint'), width: 1.2, alpha: 0.7 });
    S.pos.forEach((_, i) => { p.dot(x[i], y[i], { color: tint(v, i), shape: v && v[i] < -1e-9 ? 'square' : 'circle', r: 6.5, ringColor: theme.c('--ink') }); });
    // nodes that land on (nearly) the same place share one label
    const groups = [];
    S.pos.forEach((_, i) => { const a = p.px(x[i], y[i]), g = groups.find(q => Math.hypot(q.at[0] - a[0], q.at[1] - a[1]) < 15); g ? g.ids.push(i) : groups.push({ at: a, ids: [i] }); });
    for (const { ids } of groups) { const i = ids[0], right = x[i] > 0; p.text(x[i], y[i], ids.map(nm).join(', '), { dx: right ? 11 : -11, align: right ? 'left' : 'right', size: 11, color: theme.c('--ink') }); }
  },
});

/* ---------- state changes ---------- */
function load(name) { const g = G.preset(name); S.preset = name; presetSel.set(name, true); S.pos = g.pos; S.E = g.E; S.pick = -1; S.k = 1; S.paint = 'vec'; rebuild(null); }
function rebuild(say) {
  S.n = S.pos.length; S.A = G.adjacency(S.n, S.E); S.L = G.laplacian(S.A); S.sp = G.spectrum(S.L); S.comp = G.parts(S.n, S.E);
  S.k = Math.min(S.k, Math.max(0, S.n - 1));
  S.fied = S.n >= 2 ? { side: G.signSplit(S.sp.vectors[1]), ...G.cutOf(S.n, S.E, G.signSplit(S.sp.vectors[1])) } : null;
  S.best = G.bestCut(S.n, S.E);
  kSel.input.innerHTML = S.sp.values.map((l, k) => `<option value="${k}">${k + 1}: λ = ${f3(l)}${k === 1 ? ' (Fiedler)' : ''}</option>`).join('');
  kSel.input.value = String(S.k);
  const mx = Math.max(1, ...S.sp.values); spec.setView({ x: [-0.06 * mx - 0.2, mx * 1.08 + 0.2] });
  if (S.n >= 3) { const xs = S.sp.vectors[1], ys = S.sp.vectors[2], m = Math.max(0.3, ...xs.map(Math.abs), ...ys.map(Math.abs)) * 1.25; emb.setView({ x: [-m, m], y: [-m, m] }); }
  restartPower();
  if (say) { S.paint = 'vec'; S.say = say; }
  buildMatrix(); show();
}
function pickK(k) { S.k = k; S.paint = 'vec'; kSel.input.value = String(k); S.say = { kind: 'vec' }; show(); }
// a bridge is an edge whose removal adds a connected part; take the one the Fiedler split cuts, if any
function cutBridge() {
  const before = S.n >= 2 ? S.sp.values[1] : 0, cand = S.E.map((e, t) => t).filter(t => G.parts(S.n, S.E.filter((_, u) => u !== t)).count > S.comp.count);
  if (!cand.length) { S.say = { kind: 'event', title: 'No bridge here', body: 'Every edge lies on a cycle: removing any single one leaves the graph in one piece. A bridge is an edge whose removal splits it.' }; show(); return; }
  const t = cand.find(u => S.fied && S.fied.side[S.E[u][0]] !== S.fied.side[S.E[u][1]]) ?? cand[0], [a, c] = S.E[t];
  S.E.splice(t, 1); rebuild({ kind: 'edge', a, b: c, added: false, before, bridge: true });
}

/* ---------- power iteration ---------- */
function restartPower() { transport.pause(); S.pw = S.n >= 2 ? G.powerInit(S.L) : null; transport.rearm(); if (!S.pw || S.pw.done) { transport.done = true; transport._sync(); } }
function stepOnce() { if (!S.pw || S.pw.done) return true; G.powerStep(S.L, S.pw); S.paint = 'power'; S.say = { kind: 'power' }; show(); transport.speed = S.pw.step < 10 ? 3 : 40; return S.pw.done; }

/* ---------- the matrices ---------- */
function buildMatrix() {
  const n = S.n; matTable.classList.toggle('is-small', n > 9);
  matTable.innerHTML = n ? `<colgroup><col style="width:20px">${'<col>'.repeat(n)}</colgroup><thead><tr><th></th>${Array.from({ length: n }, (_, j) => `<th>${j + 1}</th>`).join('')}</tr></thead><tbody>${Array.from({ length: n }, (_, i) => `<tr><th>${i + 1}</th>${Array.from({ length: n }, (_, j) => `<td data-i="${i}" data-j="${j}"></td>`).join('')}</tr>`).join('')}</tbody>` : '';
  paintMatrix();
}
function paintMatrix() {
  const M = S.mat === 'A' ? S.A : S.mat === 'D' ? G.degreeMatrix(S.A) : S.L;
  matTable.querySelectorAll('td').forEach(td => { const i = +td.dataset.i, j = +td.dataset.j, v = M[i][j]; td.textContent = String(v).replace('-', '−'); td.classList.toggle('is-on', v !== 0 && i !== j); td.classList.toggle('is-diag', i === j && v !== 0); });
}

/* ---------- words ---------- */
function spectrumLine() { return `eigenvalues of L: ${S.sp.values.map(f3).join('  ')}\nzero eigenvalues ${S.sp.values.filter(l => l === 0).length} = connected parts ${S.comp.count}`; }
function tell() {
  const say = S.say, n = S.n, vals = S.sp.values;
  if (!n) return story.set({ step: 'empty', title: 'No graph yet', body: 'Click empty ground to add nodes, then tap two nodes to join them.' });
  if (say.kind === 'event') return story.set({ step: 'the graph changed', title: say.title, body: say.body, math: spectrumLine() });
  if (n < 2) return story.set({ step: 'one node', title: 'One node, one eigenvalue: 0', body: 'Add another node to see a second eigenvalue.', math: spectrumLine() });
  const zeros = vals.filter(l => l === 0).length;
  if (say.kind === 'edge') {
    const now = vals[1];
    return story.set({ step: say.added ? 'edge added' : 'edge removed', title: say.bridge && now === 0 ? 'Without the bridge, λ₂ is exactly 0' : `${say.added ? 'Joined' : 'Unjoined'} ${nm(say.a)} and ${nm(say.b)}: λ₂ ${now > say.before + 1e-9 ? 'went up' : now < say.before - 1e-9 ? 'went down' : 'stayed'}`,
      body: `${say.added ? 'An extra edge only ties the graph together more tightly, so no eigenvalue goes down' : 'Taking an edge away loosens the graph, so no eigenvalue goes up'}. λ₂ moved from <b>${f3(say.before)}</b> to <b>${f3(now)}</b>. The graph has <b>${S.comp.count}</b> connected part${S.comp.count === 1 ? '' : 's'} and L has <b>${zeros}</b> zero eigenvalue${zeros === 1 ? '' : 's'}: always the same number, because a vector that is constant on one part and 0 elsewhere has xᵀLx = 0.${say.bridge && now === 0 ? ' The Fiedler vector is now constant on each piece, positive on one and negative on the other.' : ''}`,
      math: spectrumLine() });
  }
  if (say.kind === 'power') return tellPower();
  return tellVec(say.note);
}
function tellVec(note) {
  const k = S.k, v = S.sp.vectors[k], l = S.sp.values[k], n = S.n;
  const terms = S.E.map(([i, j]) => (v[i] - v[j]) ** 2), sum = terms.reduce((a, t) => a + t, 0);
  const top = S.E.map(([i, j], t) => [i, j, terms[t]]).sort((a, b) => b[2] - a[2]).slice(0, 3);
  const quadLine = `vᵀLv = Σ over edges (vᵢ − vⱼ)² = ${top.map(([i, j]) => `(${f2(v[i])} − ${v[j] < 0 && f2(v[j]) !== '0.00' ? `(${f2(v[j])})` : f2(v[j])})²`).join(' + ') || '0'}${S.E.length > 3 ? ' + …' : ''} = ${f3(sum)} = λ${sub(k + 1)}`;
  if (k === 0) return story.set({ step: 'eigenvector 1', title: 'λ₁ = 0: the same number on every node', body: 'A vector that is equal on every node changes by nothing across any edge, so vᵀLv = 0 and its eigenvalue is 0. Every graph has it. With more than one piece the zero eigenvalue repeats, once per piece.', math: `v = (${v.map(f2).join(', ')})\n${quadLine}` });
  if (k === 1) {
    const f = S.fied, b = S.best;
    const extra = note === 'path' ? ` On a path the Fiedler vector is a sampled half cosine and λ₂ = 2 − 2cos(π/n) = ${f3(2 - 2 * Math.cos(Math.PI / n))}.` : note === 'cycle' ? ` On a cycle λ₂ = λ₃ = 2 − 2cos(2π/n) = ${f3(2 - 2 * Math.cos(2 * Math.PI / n))}: any mix of the two eigenvectors is one too, so which split you get is arbitrary. The sign split still cuts only 2 edges.` : '';
    const cmp = b ? (Math.abs(f.ratio - b.ratio) < 1e-9 ? 'exactly the best of all' : `against the best, ${f3(b.ratio)}`) : '';
    return story.set({ step: 'the Fiedler vector', title: l === 0 ? 'λ₂ = 0: the graph is in pieces' : `The Fiedler vector splits the graph: ${f.cut} edge${f.cut === 1 ? '' : 's'} cut`,
      body: `Colour shows eigenvector 2: positive blue circles, negative orange squares. Cutting by sign gives ${setOf(f.side)} and ${notSet(f.side)}, cutting <b>${f.cut}</b> edge${f.cut === 1 ? '' : 's'} (gold dashes). Its ratio cut, edges cut × (1/|S| + 1/|rest|), is <b>${f3(f.ratio)}</b>, ${cmp}${b ? ` (all ${2 ** (n - 1) - 1} splits tried; where the best differs it is drawn dotted)` : ''}. Every cut obeys λ₂ ≤ ratio cut: here ${f3(l)} ≤ ${b ? f3(b.ratio) : '—'}.${extra}`,
      math: `${quadLine}\nFiedler split: cut ${f.cut}, sizes ${f.a} + ${f.b}, ratio ${f.cut}·(1/${f.a} + 1/${f.b}) = ${f3(f.ratio)}${b ? `\nbest split ${setOf(b.side)} | ${notSet(b.side)}: cut ${b.cut}, ratio ${f3(b.ratio)}` : ''}` });
  }
  const sign = S.E.filter(([i, j]) => v[i] * v[j] < -1e-12).length;
  return story.set({ step: `eigenvector ${k + 1}`, title: `λ${sub(k + 1)} = ${f3(l)}: ${note === 'wiggle' ? 'the most wiggly pattern' : 'a pattern that changes more along the edges'}`, body: `Larger eigenvalues belong to patterns that change more across the edges. This one changes sign across <b>${sign}</b> of the ${S.E.length} edges${note === 'wiggle' ? ': nearly every neighbour has the opposite sign, which is what the largest eigenvalue of L rewards' : ''}. Eigenvectors of different eigenvalues are at right angles, so each new one has to wiggle in a new way.`, math: `v = (${v.map(f2).join(', ')})\n${quadLine}` });
}
function tellPower() {
  const p = S.pw; if (!p) return story.set({ step: 'power iteration', title: 'Needs two nodes', body: 'Add nodes first.' });
  const l2 = S.sp.values[1], l3 = S.sp.values[2] ?? l2, rate = (p.c - l3) / (p.c - l2), cos = Math.abs(p.x.reduce((s, x, i) => s + x * S.sp.vectors[1][i], 0));
  const deg = Math.abs(l2 - l3) < 1e-9;
  const head = `M = ${p.c}·I − L     (c = 2 × largest degree, so M has no negative eigenvalue)`;
  if (p.step === 0) return story.set({ step: 'power iteration', title: 'Random numbers on the nodes', body: 'Each node gets a random number; the average is taken away and the vector is scaled to length 1. Each step multiplies by M = cI − L, removes the average again, and rescales. M stretches each eigenvector of L by c − λ, most for the smallest λ; removing the average throws away the λ = 0 part, so what survives is the Fiedler vector. Press <b>step</b>.', math: `${head}\nx = (${p.x.map(f2).join(', ')})\nxᵀLx = ${f3(p.rq)}` });
  const terms = S.L[0].map((v, j) => (v ? `${String(v).replace('-', '−')}·${f2(p.prev[j])}` : null)).filter(Boolean);
  return story.set({ step: p.done ? `found after ${p.step} steps` : `power iteration, step ${p.step}`, title: p.done ? 'The pattern stopped changing: an eigenvector' : 'Multiply by cI − L, remove the average, rescale',
    body: `${p.done ? `The residual ‖Lx − (xᵀLx)x‖ is below 10⁻⁶, so Lx = λx: x is an eigenvector, with λ = xᵀLx = <b>${f3(p.rq)}</b>, the true λ₂ = ${f3(l2)}.` : `xᵀLx, the current estimate of λ₂, is <b>${f3(p.rq)}</b> (true ${f3(l2)}).`} ${deg ? 'λ₂ = λ₃ here, so x settles on some vector of that pair, not a particular one.' : `Each step shrinks what is left of the other eigenvectors by at least (c − λ₃)/(c − λ₂) = ${f3(rate)}; x agrees with the Fiedler vector to |cos| = ${cos.toFixed(6)}.`} The nodes are coloured by x.`,
    math: `${head}\n(Mx)₁ = ${p.c}·${f2(p.prev[0])} − (${terms.join(' + ')}) = ${f3(p.y[0])}\nx = (${p.x.map(f2).join(', ')})\nxᵀLx = ${f3(p.rq)}    residual ${p.res.toExponential(2)}` });
}

/* ---------- keeping the page in step ---------- */
function show() {
  const vals = S.sp.values;
  read.set('n', String(S.n)); read.set('e', String(S.E.length)); read.set('zero', String(vals.filter(l => l === 0).length)); read.set('parts', String(S.comp.count));
  read.set('l2', S.n >= 2 ? f3(vals[1]) : '—', true);
  read.set('fcut', S.fied ? String(S.fied.cut) : '—'); read.set('fratio', S.fied ? f3(S.fied.ratio) : '—'); read.set('bratio', S.best ? f3(S.best.ratio) : '—');
  document.querySelector('#key').innerHTML = '<span><i class="is-pos"></i>positive entry (circle)</span><span><i class="is-neg"></i>negative entry (square)</span>' + (S.paint === 'vec' && S.k === 1 ? '<span><i class="is-cut"></i>cut by the Fiedler signs</span><span><i class="is-best"></i>cut by the best split, where different</span>' : '') + `<span>${S.paint === 'power' && S.pw ? `colours: power iteration, step ${S.pw.step}` : `colours: eigenvector ${S.k + 1}`}</span>`;
  tell(); plot.request(); spec.request(); emb.request();
}
theme.onChange(() => { plot.request(); spec.request(); emb.request(); });
load('bridge'); S.say = { kind: 'start' }; show();

export { S };
