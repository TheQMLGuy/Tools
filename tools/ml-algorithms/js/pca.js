// Principal component analysis on points you can move. A gold line through the centre of the points can be turned by
// hand: the page shows the variance of the points' shadows on it, and that variance for every direction at once.
// `step` finds the best direction the way a computer does: build the covariance matrix, multiply a direction by it
// again and again until it stops turning (power iteration), subtract what that direction explains, and repeat.
import { Plot, Transport, ui, theme, rng, clamp, la } from '../../../lab/lab.js';

/* ---------- the math ---------- */
// The centre of the points and their covariance matrix C = [[a, b], [b, c]]: a and c are the variances of the two
// features, b is how they move together. All three divide by the number of points.
function stats(pts) {
  const n = pts.length; if (!n) return { n: 0, mean: [0, 0], C: [[0, 0], [0, 0]], total: 0 };
  let mx = 0, my = 0; for (const p of pts) { mx += p.x; my += p.y; } mx /= n; my /= n;
  let a = 0, b = 0, c = 0; for (const p of pts) { const dx = p.x - mx, dy = p.y - my; a += dx * dx; b += dx * dy; c += dy * dy; }
  return { n, mean: [mx, my], C: [[a / n, b / n], [b / n, c / n]], total: (a + c) / n };
}
const unit = ang => [Math.cos(ang), Math.sin(ang)];
// The variance of the points' shadows on a line with direction u (length 1): uᵀ C u.
const varAlong = (C, u) => C[0][0] * u[0] * u[0] + 2 * C[0][1] * u[0] * u[1] + C[1][1] * u[1] * u[1];
// What is lost by keeping only the shadows: the mean squared distance from each point to the line. Measured directly.
const meanSqDrop = (pts, mean, u) => pts.reduce((s, p) => s + ((p.y - mean[1]) * u[0] - (p.x - mean[0]) * u[1]) ** 2, 0) / pts.length;
// One multiplication of power iteration: w = C u, then cut w back to length 1. `turn` is how far the direction moved (radians).
function multiply(C, u) {
  const w = [C[0][0] * u[0] + C[0][1] * u[1], C[1][0] * u[0] + C[1][1] * u[1]], len = Math.hypot(w[0], w[1]);
  const v = len > 0 ? [w[0] / len, w[1] / len] : u.slice();
  return { w, len, u: v, turn: Math.abs(Math.asin(clamp(u[0] * v[1] - u[1] * v[0], -1, 1))) };
}
const TOL = 1e-6, CAP = 400;      // settled when one multiplication turns the direction by less than TOL radians; give up after CAP
// A direction the matrix does not turn is an eigenvector, but possibly the wrong one: the direction of least variance
// stays put too. If the direction at right angles has more variance, this one is balanced on that knife edge.
const onKnifeEdge = (C, u) => varAlong(C, [-u[1], u[0]]) > varAlong(C, u) * (1 + 1e-9) + 1e-15;
// One step of the search: multiply, then decide. On the knife edge the direction is nudged by one degree, once.
function advance(C, u, nudged) {
  const m = multiply(C, u);
  if (m.turn >= TOL) return { ...m, settled: false, nudge: false };
  if (!nudged && onKnifeEdge(C, m.u)) return { ...m, u: unit(Math.atan2(m.u[1], m.u[0]) + Math.PI / 180), settled: false, nudge: true };
  return { ...m, settled: true, nudge: false };
}
// Power iteration to the end, from u0.
function iterate(C, u0, nudged = false) {
  let u = u0.slice(), steps = 0;
  while (steps < CAP) { const r = advance(C, u, nudged); steps++; u = r.u; nudged = nudged || r.nudge; if (r.settled) return { u, steps, settled: true }; }
  return { u, steps, settled: false };
}
// Remove what one direction explains: C − λ v vᵀ. What is left has no variance along v.
const deflate = (C, lambda, v) => [[C[0][0] - lambda * v[0] * v[0], C[0][1] - lambda * v[0] * v[1]], [C[1][0] - lambda * v[1] * v[0], C[1][1] - lambda * v[1] * v[1]]];
// Where to start the second search: whichever of (1, 0) and (0, 1) what is left stretches more. Null if nothing is left.
function secondStart(C2, total) {
  const ex = Math.hypot(C2[0][0], C2[1][0]), ey = Math.hypot(C2[0][1], C2[1][1]);
  return Math.max(ex, ey) < 1e-9 * total ? null : ex >= ey ? [1, 0] : [0, 1];
}
// Both components, by power iteration and deflation.
function principal(C, u0 = [1, 0]) {
  const one = iterate(C, u0), v1 = one.u, l1 = varAlong(C, v1), C2 = deflate(C, l1, v1), s = secondStart(C2, C[0][0] + C[1][1]);
  if (!s) { const v2 = [-v1[1], v1[0]]; return { v1, l1, v2, l2: Math.max(0, varAlong(C, v2)), steps1: one.steps, steps2: 0, settled: one.settled }; }
  const two = iterate(C2, s, true);
  return { v1, l1, v2: two.u, l2: varAlong(C, two.u), steps1: one.steps, steps2: two.steps, settled: one.settled && two.settled };
}
// Data sets. `cloud` is a group with its own spread along a long and a short direction, turned by `deg` degrees.
function makeData(kind, seed) {
  const r = rng(seed), out = [];
  const cloud = (cx, cy, long, short, deg, n) => {
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
    for (let i = 0; i < n; i++) { const a = r.normal(0, long), b = r.normal(0, short); out.push({ x: cx + a * c - b * s, y: cy + a * s + b * c }); }
  };
  if (kind === 'round') cloud(0.2, 0, 1.2, 1.2, 0, 60);
  else if (kind === 'few') cloud(0, -0.4, 1.7, 0.45, 8, 14);                 // a thin streak of only 14 points
  else if (kind === 'curved') for (let i = 0; i < 44; i++) {                // an arch, leaning a little
    const t = r.range(-1.25, 1.25), x = 3.3 * Math.sin(t) + r.normal(0, 0.18), y = 2.6 * Math.cos(t) - 1.9 + r.normal(0, 0.18);
    out.push({ x: 0.978 * x - 0.208 * y, y: 0.208 * x + 0.978 * y });
  } else cloud(0.2, 0.1, 1.9, 0.7, 28, 40);
  for (const p of out) { p.x = clamp(p.x, -4.9, 4.9); p.y = clamp(p.y, -3.4, 3.4); }
  return out;
}

/* ---------- page ---------- */
const SEED = { streak: 4, round: 4, curved: 1, few: 1 };     // for each data set, a draw that shows its point clearly
const FAR = { x: 4.2, y: 3.2 };       // where the far point of the third experiment is put
const rad = d => d * Math.PI / 180;
const degOf = u => ((Math.atan2(u[1], u[0]) * 180 / Math.PI) % 180 + 180) % 180;       // a line's direction, 0° to 180°
const S = { kind: 'streak', seed: SEED.streak, pts: [], ang: rad(100), walk: null, found: null, ghost: null, drops: true, st: null, top: null };
const usable = () => S.st && S.st.n >= 2 && S.st.total > 1e-12;
const dirDeg = () => degOf(unit(S.ang));
const pct = v => (100 * v).toFixed(1) + '%';
// Plain decimals, with a real minus sign and no "−0.000".
const fx = (v, d = 3) => { const t = v.toFixed(d); return (Number(t) === 0 ? (0).toFixed(d) : t).replace('-', '−'); };
const par = (v, d = 3) => { const t = fx(v, d); return t[0] === '−' ? `(${t})` : t; };       // the same, safe to put after an operator
const showDeg = (d, digits = 1) => { let t = Number(d.toFixed(digits)); if (t >= 180) t -= 180; return t.toFixed(digits) + '°'; };

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'Find the direction');
const transport = new Transport(mainCard, { speed: 1.5, onStep: stepOnce, onReset: () => { if (S.walk) S.ang = S.walk.start; S.walk = null; S.found = null; S.ghost = null; transport.speed = 1.5; show(); } });
const slider = ui.slider(mainCard, { label: 'direction of the gold line', min: 0, max: 180, step: 0.1, value: 100, format: v => v.toFixed(1) + '°', onInput: v => setDeg(v), hint: 'Step starts from wherever the line points.' });

const read = ui.readout(ui.card(side, 'Right now'), [['var', 'variance along the line'], ['share', 'share of all the variance'], ['lost', 'lost: mean squared drop'], ['dir', 'the line points at'], ['pc1', 'PC1, found by stepping'], ['pc2', 'PC2']]);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['streak', 'a streak'], ['round', 'round'], ['curved', 'curved']], value: S.kind, onChange: v => { load(v); fresh(); } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { load(S.kind, S.seed + 1); fresh(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; S.ghost = null; fresh(); } });
ui.check(dataCard, { label: 'drop every point onto the line', value: S.drops, onChange: v => { S.drops = v; plot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Find it by hand first', text: 'Turn the gold line until the variance is as large as you can make it. Then let the algorithm check you.', run: () => {
    load('streak'); S.ang = rad(100); fresh();
    experiment('Turn the line until the variance stops growing', `The line starts almost across the streak, where the shadows are bunched together: only <b>${pct(varAlong(S.st.C, unit(S.ang)) / S.st.total)}</b> of the spread survives. Drag the gold handle and watch <b>variance along the line</b> climb. When you cannot make it any bigger, note the direction, then press <b>step</b> a few times and compare.`);
  } },
  { title: 'A round cloud', text: 'No direction is much better than another. The curve is nearly flat, and the search crawls.', run: () => {
    load('round'); S.ang = rad(100); fresh();
    const here = principal(S.st.C, unit(S.ang)), streak = principal(stats(makeData('streak', SEED.streak)).C, unit(rad(100)));
    experiment('Nearly round: a best direction exists, but it means nothing', `The most variance any direction keeps is <b>${fx(S.top.values[0])}</b>, the least is <b>${fx(S.top.values[1])}</b>. With so little between them, the best direction is decided by the accident of where these ${S.st.n} points fell. Power iteration feels it too: it needs <b>${here.steps1}</b> multiplications to settle here, against ${streak.steps1} for the streak. Press <b>run</b> and watch it crawl, then press <b>new points</b> and see the answer jump.`);
  } },
  { title: 'One far point', text: 'A thin streak of 14 points, and a fifteenth far away. It pulls the whole axis toward itself.', run: () => {
    load('few'); S.st = stats(S.pts);
    const before = principal(S.st.C);
    S.ghost = { ang: Math.atan2(before.v1[1], before.v1[0]), mean: S.st.mean.slice() };
    S.pts.push({ x: FAR.x, y: FAR.y }); S.st = stats(S.pts);
    S.found = principal(S.st.C); S.ang = Math.atan2(S.found.v1[1], S.found.v1[0]); fresh(true);
    experiment('One point in fifteen turned the axis', `A single point was added far from the other 14. PC1 swung from <b>${showDeg(degOf(before.v1))}</b> (the dashed line) to <b>${showDeg(degOf(S.found.v1))}</b>, and the variance across it grew from ${fx(before.l2)} to <b>${fx(S.found.l2)}</b>. Variance counts every point by its distance squared, so one far point outweighs many near ones. Drag it around and the axis follows.`);
  } },
  { title: 'Change the units', text: 'Divide feature 1 by 4, as if it were recorded in a bigger unit. Nothing else changes.', run: () => {
    load('streak'); S.st = stats(S.pts);
    const before = principal(S.st.C), mx = S.st.mean[0];
    S.ghost = { ang: Math.atan2(before.v1[1], before.v1[0]), mean: S.st.mean.slice() };
    for (const p of S.pts) p.x = mx + (p.x - mx) / 4;
    S.st = stats(S.pts);
    S.found = principal(S.st.C); S.ang = Math.atan2(S.found.v1[1], S.found.v1[0]); fresh(true);
    experiment('Same points, different units, different answer', `Every point's feature 1 was divided by 4, as if it had been recorded in a unit four times larger. No point changed its place among the others, yet PC1 swung from <b>${showDeg(degOf(before.v1))}</b> (the dashed line) to <b>${showDeg(degOf(S.found.v1))}</b>: feature 2 now has the bigger numbers, so it wins. PCA cannot know what the units mean, which is why features are usually rescaled to the same spread first.`);
  } },
]);

/* ---------- the stage ---------- */
const HANDLE = { x: 0, y: 0 }, CUR = { x: 0, y: 0 };      // where the two gold grips are drawn, so they can be grabbed
// One found component: a bar two standard deviations long each way, in its own colour.
function axis(p, mean, v, lambda, k, name) {
  const len = Math.max(2 * Math.sqrt(Math.max(lambda, 0)), 0.3), col = theme.series(k);
  p.line(mean[0] - len * v[0], mean[1] - len * v[1], mean[0] + len * v[0], mean[1] + len * v[1], { color: col, width: 5 });
  const s = v[0] < 0 ? -1 : 1;     // label the right-hand end
  p.text(mean[0] + s * len * v[0], mean[1] + s * len * v[1], name, { color: col, bg: true, dx: 9, weight: 720 });
}
const plot = new Plot('#plot', {
  x: [-5.2, 5.2], y: [-3.7, 3.7], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'the points and the gold line',
  draw(p) {
    const st = S.st; if (!st) return;
    const [mx, my] = st.mean, u = unit(S.ang), gilt = theme.c('--gilt'), ink = theme.c('--ink'), muted = theme.c('--ink-muted');
    if (st.n) {
      if (S.ghost) {      // where PC1 was before an experiment changed the points
        const g = unit(S.ghost.ang), m = S.ghost.mean;
        p.abc(-g[1], g[0], g[1] * m[0] - g[0] * m[1], { color: muted, width: 1.75, dash: [7, 5] });
        const s = g[0] < 0 ? -1 : 1; p.text(m[0] - s * 3.1 * g[0], m[1] - s * 3.1 * g[1], 'before', { color: muted, bg: true, align: 'center' });
      }
      const feet = S.pts.map(pt => { const t = (pt.x - mx) * u[0] + (pt.y - my) * u[1]; return [mx + t * u[0], my + t * u[1]]; });
      if (S.drops) S.pts.forEach((pt, i) => p.line(pt.x, pt.y, feet[i][0], feet[i][1], { color: muted, width: 1, alpha: 0.75 }));
      if (S.found) axis(p, st.mean, S.found.v1, S.found.l1, 1, 'PC1');
      if (S.found && S.found.v2) axis(p, st.mean, S.found.v2, S.found.l2, 2, 'PC2');
      p.abc(-u[1], u[0], u[1] * mx - u[0] * my, { color: gilt, width: 2.5 });
      if (S.drops) for (const f of feet) p.dot(f[0], f[1], { r: 2.5, color: theme.c('--gilt-ink'), ring: false });
    }
    p.dots(S.pts, { r: 4.5 });
    if (st.n) {
      p.dot(mx, my, { shape: 'plus', color: ink, r: 7, ring: false });      // the centre of the points
      const v = p.view; let R = 2.6;                                        // the grip, kept inside the picture
      while (R > 0.6 && (mx + R * u[0] < v.x[0] + 0.3 || mx + R * u[0] > v.x[1] - 0.3 || my + R * u[1] < v.y[0] + 0.3 || my + R * u[1] > v.y[1] - 0.3)) R -= 0.2;
      HANDLE.x = mx + R * u[0]; HANDLE.y = my + R * u[1];
      p.dot(HANDLE.x, HANDLE.y, { r: 8, color: gilt, ringColor: ink });
    }
  },
});
plot.draggable(() => (S.st && S.st.n ? [HANDLE] : []), { radius: 18, onDrag(_, __, at) {
  const [mx, my] = S.st.mean; if (Math.hypot(at.x - mx, at.y - my) < 0.05) return;
  S.ang = Math.atan2(at.y - my, at.x - mx); turned();
} });
plot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; changed(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); changed(); } },
});
plot.on('click', at => { S.pts.push({ x: at.x, y: at.y }); changed(); });

// The variance of the shadows for every direction the line can point: one curve, with its top and bottom marked.
const curve = new Plot('#curve', {
  x: [0, 180], y: [0, 1], xLabel: 'direction of the line, degrees', title: 'variance along every direction',
  draw(p) {
    if (!usable()) return;
    const C = S.st.C, W = S.walk, v = p.view, gilt = theme.c('--gilt'), f = d => varAlong(C, unit(rad(d)));
    const second = !!(W && W.C2 && (W.phase === 'deflate' || W.phase === 'mul2')), f2 = d => varAlong(W.C2, unit(rad(d)));
    S.top.degs.forEach((d, k) => {      // the true answers: where the curve is highest and lowest
      p.line(d, 0, d, v.y[1], { color: theme.series(k + 1), width: 1.5, dash: [4, 4] });
      p.text(d, v.y[1], k ? 'PC2' : 'PC1', { color: theme.series(k + 1), baseline: 'top', dy: 5, dx: d > 150 ? -5 : 5, align: d > 150 ? 'right' : 'left', weight: 720, bg: true });
    });
    p.fn(f, { color: theme.c('--ink'), width: 2 });
    if (W && W.C2) p.fn(f2, { color: theme.series(2), width: 2, dash: [5, 4] });      // what is left once PC1 is removed
    if (W) { for (const d of W.trail1) p.dot(d, f(d), { r: 3, color: theme.c('--gilt-ink'), ring: false }); if (W.C2) for (const d of W.trail2) p.dot(d, f2(d), { r: 3, color: theme.c('--gilt-ink'), ring: false }); }
    const d = dirDeg(), y = second ? f2(d) : f(d);
    CUR.x = d; CUR.y = y;
    p.line(d, 0, d, y, { color: gilt, width: 1.5, dash: [3, 3] });
    p.dot(d, y, { r: 7, color: gilt, ringColor: theme.c('--ink') });
  },
});
curve.draggable(() => (usable() ? [CUR] : []), { radius: 18, onDrag(_, __, at) { setDeg(at.x); } });
curve.on('click', at => { if (usable()) setDeg(at.x); });
curve.on('move', at => { if (!usable()) return curve.tip(null); const d = clamp(at.x, 0, 180), y = varAlong(S.st.C, unit(rad(d))); curve.tip(`${showDeg(d)}: variance ${fx(y)}`, d, y); });
curve.on('leave', () => curve.tip(null));

const matBox = document.createElement('div');
{ const body = ui.card('#col', 'The covariance matrix'); body.appendChild(matBox); document.querySelector('#col').insertBefore(body.parentElement, document.querySelector('#curve')); }

/* ---------- finding the components one multiplication at a time ---------- */
// S.walk records the search so far. Its `phase` says what the last step did:
// 'cov' (matrix built) → 'mul1' … (multiplications, until settled) → 'deflate' → 'mul2' … → 'sum' (the summary).
function stepOnce() {
  if (!usable()) { show(); return true; }
  const C = S.st.C; let W = S.walk, done = false;
  if (!W) { W = S.walk = { phase: 'cov', count: 1, n: 0, start: S.ang, trail1: [dirDeg()], trail2: [] }; S.found = null; S.ghost = null; transport.speed = 1.5; show(); return false; }
  W.count++;
  const search = (M, nudged) => {       // one multiplication by M of the direction the gold line has now
    const from = unit(S.ang), r = advance(M, from, nudged);
    W.n++; W.last = { from, w: r.w, len: r.len, raw: r.len > 0 ? [r.w[0] / r.len, r.w[1] / r.len] : from, to: r.u, turn: r.turn, nudge: r.nudge };
    S.ang = Math.atan2(r.u[1], r.u[0]);
    transport.speed = W.n > 5 ? Math.min(60, 1.5 * 1.22 ** (W.n - 5)) : 1.5;       // a long crawl speeds up as it goes
    return r;
  };
  if (W.phase === 'cov' || (W.phase === 'mul1' && !W.settled1)) {
    if (W.phase === 'cov') W.n = 0;
    const r = search(C, W.nudged1); W.phase = 'mul1'; W.nudged1 = W.nudged1 || r.nudge; W.trail1.push(dirDeg());
    if (r.settled || W.n >= CAP) { W.settled1 = true; W.gaveUp1 = !r.settled; W.n1 = W.n; W.v1 = r.u; W.l1 = varAlong(C, r.u); S.found = { v1: W.v1, l1: W.l1 }; transport.speed = 1.5; }
  } else if (W.phase === 'mul1') {
    W.C2 = deflate(C, W.l1, W.v1); W.phase = 'deflate'; W.n = 0;
    const s = secondStart(W.C2, S.st.total);
    if (s) { S.ang = Math.atan2(s[1], s[0]); W.start2 = s; W.trail2.push(dirDeg()); }
    else { W.flat = true; W.v2 = [-W.v1[1], W.v1[0]]; W.l2 = Math.max(0, varAlong(C, W.v2)); S.found = { v1: W.v1, l1: W.l1, v2: W.v2, l2: W.l2 }; }
  } else if ((W.phase === 'deflate' && !W.flat) || (W.phase === 'mul2' && !W.settled2)) {
    const r = search(W.C2, true); W.phase = 'mul2'; W.trail2.push(dirDeg());
    if (r.settled || W.n >= CAP) { W.settled2 = true; W.gaveUp2 = !r.settled; W.v2 = r.u; W.l2 = varAlong(C, r.u); S.found = { v1: W.v1, l1: W.l1, v2: W.v2, l2: W.l2 }; transport.speed = 1.5; }
  } else { W.phase = 'sum'; S.ang = Math.atan2(W.v1[1], W.v1[0]); done = true; }
  show();
  return done;
}

/* ---------- words ---------- */
const vec = (v, d = 3) => `(${fx(v[0], d)}, ${fx(v[1], d)})`;
// The arithmetic behind the read-outs, for wherever the gold line points now.
function handMath() {
  const st = S.st, C = st.C, u = unit(S.ang), v = varAlong(C, u);
  return `u = (cos ${showDeg(dirDeg())}, sin ${showDeg(dirDeg())}) = ${vec(u)}          C = [a b; b c] = [${fx(C[0][0])} ${fx(C[0][1])}; ${fx(C[1][0])} ${fx(C[1][1])}]\n` +
    `variance along u = a × u₁² + 2 × b × u₁ × u₂ + c × u₂²\n` +
    `                 = ${fx(C[0][0])} × ${fx(u[0] * u[0])} + 2 × ${par(C[0][1])} × ${par(u[0] * u[1])} + ${fx(C[1][1])} × ${fx(u[1] * u[1])} = <em>${fx(v)}</em>\n` +
    `share of the total = ${fx(v)} ÷ (${fx(C[0][0])} + ${fx(C[1][1])}) = <em>${pct(v / st.total)}</em>          lost = mean squared drop = <em>${fx(meanSqDrop(S.pts, st.mean, u))}</em>`;
}
// One multiplication, written out: M × u, its length, and the direction it leaves.
function mulMath(M, L, name) {
  const [u1, u2] = L.from, [w1, w2] = L.w;
  return `${name} × u = (${fx(M[0][0])} × ${par(u1)} + ${par(M[0][1])} × ${par(u2)},  ${par(M[1][0])} × ${par(u1)} + ${par(M[1][1])} × ${par(u2)}) = ${vec(L.w)}\n` +
    `length = √(${par(w1)}² + ${par(w2)}²) = <em>${fx(L.len)}</em>\n` +
    `new u = ${vec(L.w)} ÷ ${fx(L.len)} = ${vec(L.raw)}          direction ${showDeg(degOf(L.from), 2)} → <em>${showDeg(degOf(L.to), 2)}</em>`;
}
function tell() {
  const st = S.st, W = S.walk;
  if (!usable()) return story.set({ step: 'no spread', title: 'Nothing to measure yet', body: st.n < 2 ? 'Variance is about how points differ from one another, so it needs at least two of them. Click the picture to add points.' : 'Every point is in the same place, so there is no spread in any direction. Drag one away.' });
  const C = st.C, u = unit(S.ang), v = varAlong(C, u);
  if (!W) return story.set({ step: 'by hand', title: `Along this line the points keep ${pct(v / st.total)} of their spread`,
    body: `Each point's shadow on the gold line is one number. The variance of those numbers says how spread out the shadows are: <b>${fx(v)}</b> here, out of ${fx(st.total)} in total. Turn the line to change it, or press <b>step</b> and let multiplication by the covariance matrix do the turning.`, math: handMath() });
  const step = `step ${W.count}`, L = W.last;
  if (W.phase === 'cov') {
    const few = st.n > 3, list = f => (few ? `${f(S.pts[0])} + ${f(S.pts[1])} + … + ${f(S.pts.at(-1))}` : S.pts.map(f).join(' + ')), [mx, my] = st.mean;
    return story.set({ step, title: 'Centre the points, then sum up how they spread', body: `The centre of the points is the plus sign. Measured from there, the whole cloud boils down to three numbers: the variance of each feature, and how the two features move together. They make the <b>covariance matrix C</b>, shown beside the picture. From here on the search uses only C.`,
      math: `centre = (${fx(mx)}, ${fx(my)})          each term below is measured from the centre\n` +
        `a = variance of feature 1 = (${list(p => fx((p.x - mx) ** 2))}) ÷ ${st.n} = <em>${fx(C[0][0])}</em>\n` +
        `b = moving together       = (${list(p => par((p.x - mx) * (p.y - my)))}) ÷ ${st.n} = <em>${fx(C[0][1])}</em>\n` +
        `c = variance of feature 2 = (${list(p => fx((p.y - my) ** 2))}) ÷ ${st.n} = <em>${fx(C[1][1])}</em>` });
  }
  if (W.phase === 'mul1' && !W.settled1) return story.set({ step, title: L.nudge ? 'Balanced exactly across the long axis: nudged by 1°' : `Multiply by C: the line turns ${fx(L.turn * 180 / Math.PI, 2)}° toward the long axis`,
    body: L.nudge ? `Multiplying did not turn the line, yet the direction at right angles has more variance. The line was balanced exactly across the long axis, the one place where multiplication cannot pull it over. It has been nudged by 1° so the next multiplications can.`
      : W.n === 1 ? `Multiplying a direction by C stretches the part of it that lies along the cloud's long axis more than the part that lies across. So the result leans toward the long axis. Cut it back to length 1, and do it again.`
        : `Multiplication ${W.n}. Every time, the part along the long axis is stretched more than the part across, so the lean grows. The search stops when a multiplication no longer turns the line.`,
    math: mulMath(C, L, 'C') });
  if (W.phase === 'mul1') return story.set({ step, title: W.gaveUp1 ? `Still turning after ${CAP} multiplications` : 'It no longer turns: this is PC1',
    body: W.gaveUp1 ? `Each multiplication still turns the line by ${fx(L.turn * 180 / Math.PI, 4)}°. The cloud is so nearly round that the pull toward its long axis is almost nothing. The search stops here and takes this direction, <b>${showDeg(degOf(W.v1), 2)}</b>, as PC1.`
      : `C × u now points the same way as u, only longer. A direction that a matrix stretches without turning is its <b>eigenvector</b>, and the stretch is the variance along it: <b>${fx(W.l1)}</b>, the top of the curve. It took ${W.n1} multiplication${W.n1 === 1 ? '' : 's'}. This direction, ${showDeg(degOf(W.v1), 2)}, is the first principal component.`,
    math: mulMath(C, L, 'C') + `\nvariance along PC1 = <em>${fx(W.l1)}</em> of ${fx(st.total)}: ${pct(W.l1 / st.total)}` });
  if (W.phase === 'deflate') {
    const v1 = W.v1, row = i => `(${fx(C[i][0])} − ${fx(W.l1)} × ${par(v1[i] * v1[0])},  ${par(C[i][1])} − ${fx(W.l1)} × ${par(v1[i] * v1[1])}) = ${vec(W.C2[i])}`;
    return story.set({ step, title: W.flat ? 'Nothing is left once PC1 is removed' : 'Remove everything PC1 explains',
      body: W.flat ? `Subtracting PC1's share from C leaves nothing: every point lies on one line. PC2 is the direction at right angles to it, with no variance at all.`
        : `Subtract from C the part that lies along PC1. What is left (the second matrix, and the dashed curve) has no spread along PC1, so its long axis is the best of the remaining directions. The search starts again from ${vec(W.start2, 0)}.`,
      math: `what is left = C − variance along PC1 × (v₁ times v₁), with v₁ = ${vec(v1)}\ntop row:     ${row(0)}\nbottom row:  ${row(1)}` });
  }
  if (W.phase === 'mul2' && !W.settled2) return story.set({ step, title: 'One multiplication lands on what is left',
    body: `What is left has spread in a single direction, so whatever direction goes in, the same one comes out. One more multiplication will confirm that it has stopped turning.`, math: mulMath(W.C2, L, 'what is left') });
  if (W.phase === 'mul2') return story.set({ step, title: 'PC2: at right angles to PC1',
    body: `It no longer turns, so this is the second principal component: <b>${showDeg(degOf(W.v2), 2)}</b>, with variance <b>${fx(W.l2)}</b>, the bottom of the curve. The two components are at right angles, and their variances add up to the total.`,
    math: mulMath(W.C2, L, 'what is left') + `\nv₁ · v₂ = ${fx(W.v1[0])} × ${par(W.v2[0])} + ${par(W.v1[1])} × ${par(W.v2[1])} = <em>${fx(W.v1[0] * W.v2[0] + W.v1[1] * W.v2[1])}</em>          ${fx(W.l1)} + ${fx(W.l2)} = ${fx(W.l1 + W.l2)}` });
  story.set({ step, title: `Keep PC1 alone: ${pct(W.l1 / st.total)} of the spread for half the numbers`,
    body: `The gold line now lies along PC1. Replace each point by its shadow there and two numbers per point become one. The price is the drops: their mean square is exactly the variance along PC2, the smallest loss any line can have.`,
    math: `variance along PC1 = ${fx(W.l1)}          along PC2 = ${fx(W.l2)}          total = ${fx(st.total)}\nkept by PC1 alone = ${fx(W.l1)} ÷ ${fx(st.total)} = <em>${pct(W.l1 / st.total)}</em>\nmean squared drop to the PC1 line = (${S.pts.length > 3 ? 'd₁² + d₂² + … ' : 'all the squared drops'}) ÷ ${st.n} = <em>${fx(meanSqDrop(S.pts, st.mean, W.v1))}</em>` });
}
// An experiment was set up from the list at the bottom of the side panel: say what to look at, and bring the picture back into view.
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: handMath() });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
// Redraw everything from the state.
function show() {
  S.st = stats(S.pts);
  const st = S.st, ok = usable(), u = unit(S.ang);
  if (ok) { const e = la.eigSym(st.C); S.top = { values: e.values, degs: e.vectors.map(degOf) }; } else S.top = null;      // the kit's own answer, for the marks on the curve
  const v = ok ? varAlong(st.C, u) : NaN;
  read.set('var', ok ? fx(v) : '—', true);
  read.set('share', ok ? pct(v / st.total) : '—');
  read.set('lost', ok ? fx(meanSqDrop(S.pts, st.mean, u)) : '—');
  read.set('dir', showDeg(dirDeg()));
  read.set('pc1', S.found ? showDeg(degOf(S.found.v1), 2) : '—');
  read.set('pc2', S.found && S.found.v2 ? showDeg(degOf(S.found.v2), 2) : '—');
  slider.set(dirDeg(), true);
  curve.setView({ y: [0, ok ? S.top.values[0] * 1.2 : 1] });
  paint(); tell(); plot.request(); curve.request();
}
// The card with the matrices.
function paint() {
  const st = S.st, W = S.walk, ok = usable(), f = S.found;
  const grid = (M, cls) => `<div class="pc-grid ${cls}">` + [0, 1].flatMap(i => [0, 1].map(j => `<span>${M ? fx(M[i][j]) : '·'}</span>`)).join('') + '</div>';
  matBox.innerHTML = `<div class="pc-mats"><div><div class="pc-cap">C, from all the points</div>${grid(ok ? st.C : null, !ok ? 'is-wait' : W && W.phase === 'cov' ? 'is-now' : '')}</div>` +
    `<div><div class="pc-cap">what is left without PC1</div>${grid(W && W.C2 ? W.C2 : null, W && W.C2 ? (W.phase === 'deflate' ? 'is-now' : '') : 'is-wait')}</div></div>` +
    `<div class="pc-say">${!ok ? 'Add at least two points.' : `total variance <b>${fx(st.C[0][0])} + ${fx(st.C[1][1])} = ${fx(st.total)}</b>` + (f && f.v2 ? `<br>PC1 keeps <b>${fx(f.l1)}</b>, PC2 keeps <b>${fx(f.l2)}</b>` : f ? `<br>PC1 keeps <b>${fx(f.l1)}</b>` : '')}</div>`;
}
// The line was turned by hand: a search in progress is dropped, and step will start again from the new direction.
function turned() {
  if (S.walk) { S.walk = null; transport.pause(); transport.rearm(); transport.speed = 1.5; }
  show();
}
function setDeg(d) { S.ang = rad(clamp(d, 0, 180)) - (S.ang < 0 ? Math.PI : 0); turned(); }
// The points changed. A search in progress starts over. Components already found are found again at once for the
// new points, and the gold line follows PC1 if it was lying on it, so dragging a point shows the axis moving.
function changed() {
  transport.pause(); transport.rearm(); transport.speed = 1.5; S.walk = null;
  S.st = stats(S.pts);
  if (S.found && usable()) {
    const on = Math.abs(Math.sin(S.ang - Math.atan2(S.found.v1[1], S.found.v1[0]))) < 1e-3, u = unit(S.ang);
    S.found = principal(S.st.C, S.found.v1);
    if (on) { const s = S.found.v1[0] * u[0] + S.found.v1[1] * u[1] < 0 ? -1 : 1; S.ang = Math.atan2(s * S.found.v1[1], s * S.found.v1[0]); }
  } else S.found = null;
  show();
}
function load(kind, seed = SEED[kind]) { S.kind = kind; S.seed = seed; dataSeg.set(kind, true); S.pts = makeData(kind, seed); S.ghost = null; }
// After new data or an experiment: no search in progress; `keep` leaves components an experiment has just found.
function fresh(keep = false) { transport.pause(); transport.rearm(); transport.speed = 1.5; S.walk = null; if (!keep) S.found = null; show(); }
theme.onChange(paint);
load(S.kind, S.seed); fresh();

export { S, stats, varAlong, principal, changed };
