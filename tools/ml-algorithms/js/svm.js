// Support vector machine. Find the boundary with the widest empty street between two classes, allowing a few points
// to break the rules at a price C each. It is trained for real by SMO (sequential minimal optimisation), the way LIBSVM
// does it: every point has a weight alpha between 0 and C; each step takes the pair of points that disagree most about
// their weights and moves weight between them until the pair agrees. Stop when no pair disagrees by more than 0.0001.
// Everything on screen is computed from the points on screen: the alphas, the boundary, the margins, both costs.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const TOL = 1e-4, CAP = 50000;            // SMO stops when the biggest disagreement between two points is below TOL
const sgn = p => (p.label ? 1 : -1);      // circles are -1, squares are +1
function kernelFn(kind, gamma) {
  return kind === 'linear' ? (a, b) => a.x * b.x + a.y * b.y : (a, b) => Math.exp(-gamma * ((a.x - b.x) ** 2 + (a.y - b.y) ** 2));
}
// The dual problem:  minimise 1/2 aᵀQa − Σa  with 0 ≤ a ≤ C and Σ a·y = 0, where Q_ij = y_i y_j K(x_i, x_j).
// G = Qa − 1 is its gradient, kept up to date after every step. All alphas start at 0, so G starts at −1.
function newSMO(pts, kind, C, gamma) {
  const n = pts.length, k = kernelFn(kind, gamma), K = new Float64Array(n * n), y = Int8Array.from(pts, sgn);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) K[i * n + j] = K[j * n + i] = k(pts[i], pts[j]);
  const ok = y.includes(1) && y.includes(-1);       // with only one class there is nothing to separate
  return { n, kind, C, gamma, y, K, a: new Float64Array(n), G: new Float64Array(n).fill(-1), iter: 0, done: !ok, ok, gap: 0, capped: false };
}
// A point's "pull" is -y·G. The up set can have its alpha pushed up (in the direction of y), the low set can be pushed
// down. At the optimum every pull in the up set is no bigger than every pull in the low set. The pair that breaks this
// the most is the up point with the biggest pull (i) and the low point with the smallest (j).
const canUp = (m, t) => (m.y[t] === 1 ? m.a[t] < m.C : m.a[t] > 0);
const canDown = (m, t) => (m.y[t] === 1 ? m.a[t] > 0 : m.a[t] < m.C);
function worstPair(m) {
  let i = -1, j = -1, hi = -Infinity, lo = Infinity;
  for (let t = 0; t < m.n; t++) {
    const v = -m.y[t] * m.G[t];
    if (canUp(m, t) && v > hi + 1e-12) { hi = v; i = t; }        // a tie (within 1e-12) goes to the lower number
    if (canDown(m, t) && v < lo - 1e-12) { lo = v; j = t; }
  }
  return { i, j, hi, lo, gap: hi - lo };
}
// The bias b of the score f(x) = Σ a_s y_s K(x_s, x) + b: from the points whose alpha is strictly between 0 and C
// (they sit exactly on a margin, so y·f = 1), or halfway between the two limits when there are none.
function bias(m) {
  let s = 0, c = 0, hi = -Infinity, lo = Infinity;
  for (let t = 0; t < m.n; t++) {
    const v = -m.y[t] * m.G[t];
    if (m.a[t] > 0 && m.a[t] < m.C) { s += v; c++; }
    if (canUp(m, t) && v > hi) hi = v;
    if (canDown(m, t) && v < lo) lo = v;
  }
  if (c) return s / c;
  return Number.isFinite(hi) && Number.isFinite(lo) ? (hi + lo) / 2 : 0;
}
const snap = (v, C) => (v < 1e-12 * C ? 0 : v > C * (1 - 1e-12) ? C : v);
// One step: move weight between the worst pair. Returns what happened, or null when nothing disagrees by more than TOL.
function smoStep(m) {
  const w = worstPair(m);
  if (!m.ok || w.i < 0 || w.j < 0 || w.gap < TOL) { m.done = true; m.gap = Number.isFinite(w.gap) ? Math.max(0, w.gap) : 0; return null; }
  const { i, j } = w, { n, y, K, a, G, C } = m, b = bias(m);
  const Ei = y[i] * G[i] + b, Ej = y[j] * G[j] + b;          // the score minus the label, f(x) − y, at each of the two
  const eta = Math.max(K[i * n + i] + K[j * n + j] - 2 * K[i * n + j], 1e-12);
  const ai = a[i], aj = a[j];
  const L = y[i] !== y[j] ? Math.max(0, aj - ai) : Math.max(0, ai + aj - C), H = y[i] !== y[j] ? Math.min(C, C + aj - ai) : Math.min(C, ai + aj);
  const ajRaw = aj + y[j] * (Ei - Ej) / eta;
  const ajNew = snap(clamp(ajRaw, L, H), C), aiNew = snap(clamp(ai + y[i] * y[j] * (aj - ajNew), 0, C), C);
  const di = aiNew - ai, dj = ajNew - aj;
  if (di === 0 && dj === 0) { m.done = true; m.gap = w.gap; return null; }
  for (let t = 0; t < n; t++) G[t] += y[t] * (y[i] * K[t * n + i] * di + y[j] * K[t * n + j] * dj);
  a[i] = aiNew; a[j] = ajNew; m.iter++;
  if (m.iter >= CAP) { m.done = true; m.capped = true; }
  return { i, j, gap: w.gap, hi: w.hi, lo: w.lo, Ei, Ej, eta, L, H, ai, aj, ajRaw, ajNew, aiNew, clipped: ajRaw !== ajNew };
}
function solve(pts, kind, C, gamma) { const m = newSMO(pts, kind, C, gamma); while (!m.done) smoStep(m); return m; }
// The score f(x, y) = Σ a_s y_s K(x_s, x) + b as a function, and for a straight line its w and b.
function scoreFn(m, pts, b) {
  const sv = []; for (let t = 0; t < m.n; t++) if (m.a[t] > 0) sv.push(t);
  if (m.kind === 'linear') {
    let w1 = 0, w2 = 0; for (const t of sv) { w1 += m.a[t] * m.y[t] * pts[t].x; w2 += m.a[t] * m.y[t] * pts[t].y; }
    return Object.assign((x, y) => w1 * x + w2 * y + b, { w: [w1, w2], b });
  }
  const X = sv.map(t => pts[t].x), Y = sv.map(t => pts[t].y), c = sv.map(t => m.a[t] * m.y[t]), g = m.gamma;
  return Object.assign((x, y) => { let s = b; for (let k = 0; k < c.length; k++) s += c[k] * Math.exp(-g * ((x - X[k]) ** 2 + (y - Y[k]) ** 2)); return s; }, { b });
}
// Score at every training point, from the gradient: f_t = y_t (G_t + 1) + b.
const scoresAt = (m, b) => Array.from(m.a, (_, t) => m.y[t] * (m.G[t] + 1) + b);
// Both costs. w2 = |w|² = aᵀQa. Primal: 1/2 |w|² + C Σ slack, slack_t = max(0, 1 − y_t f_t). Dual: Σ a − 1/2 |w|².
function costs(m, f) {
  let w2 = 0, sa = 0, slack = 0, errors = 0, inside = 0;
  for (let t = 0; t < m.n; t++) {
    w2 += m.a[t] * (m.G[t] + 1); sa += m.a[t];
    const s = Math.max(0, 1 - m.y[t] * f[t]); slack += s; if (s > 0) inside++; if (m.y[t] * f[t] <= 0) errors++;
  }
  return { w2, slack, inside, errors, primal: 0.5 * w2 + m.C * slack, dual: sa - 0.5 * w2 };
}
// A line drawn by hand: two handles A, B on the boundary, and a distance d to the +1 margin on side `sign`.
// n is the unit normal towards that side; the score is f(x) = n·(x − A) / d, so f(A) = 0 and f = 1 at distance d.
function handLine(h) {
  const dx = h.B.x - h.A.x, dy = h.B.y - h.A.y, len = Math.hypot(dx, dy) || 1e-9, n = [-h.sign * dy / len, h.sign * dx / len];
  const w = [n[0] / h.d, n[1] / h.d], b = -(w[0] * h.A.x + w[1] * h.A.y);
  return Object.assign((x, y) => w[0] * x + w[1] * y + b, { w, b, n, len });
}
function handCosts(pts, f, C) {
  const w2 = f.w[0] ** 2 + f.w[1] ** 2; let slack = 0, errors = 0, inside = 0;
  for (const p of pts) { const v = sgn(p) * f(p.x, p.y), s = Math.max(0, 1 - v); slack += s; if (s > 0) inside++; if (v <= 0) errors++; }
  return { w2, slack, inside, errors, primal: 0.5 * w2 + C * slack };
}
// Data sets: some points a straight line almost separates, some it cannot.
function makeData(kind, seed) {
  const r = rng(seed), out = [];
  const blob = (cx, cy, sd, n, label) => { for (let i = 0; i < n; i++) out.push({ x: r.normal(cx, sd), y: r.normal(cy, sd), label }); };
  if (kind === 'apart') { blob(-1.7, -0.9, 0.78, 20, 0); blob(1.7, 0.9, 0.78, 20, 1); }
  else if (kind === 'overlap') { blob(-1, -0.5, 1.1, 24, 0); blob(1, 0.6, 1.1, 24, 1); }
  else if (kind === 'ring') out.push(...data.circles(r, { n: 56, noise: 0.16, inner: 1, outer: 2.7 }));
  else if (kind === 'moons') for (const p of data.moons(r, { n: 56, noise: 0.17 })) out.push({ x: p.x * 1.5, y: p.y * 1.5, label: p.label });
  else out.push(...data.xor(r, { n: 48, noise: 0.5 }));
  // classes in a fixed order, so the alpha bars read as two runs
  out.sort((p, q) => p.label - q.label);
  for (const p of out) { p.x = clamp(p.x, -4.8, 4.8); p.y = clamp(p.y, -3.4, 3.4); }
  return out;
}

/* ---------- page ---------- */
const ONE = ['a circle', 'a square'], NAME = ['circle', 'square'];
const S = { kind: 'apart', seed: 2, pts: [], kernel: 'linear', C: 1, gamma: 0.5, mode: 'smo', place: '1', smo: null, last: null, ver: 0, quiet: false, best: null, hover: -1,
  hand: { A: { x: -1, y: 0 }, B: { x: 1, y: 0 }, d: 1, s: 0.5, sign: 1, n: [0, 1] }, F: null, fv: [], cost: null };
const f3 = (x, d = 3) => { if (!Number.isFinite(x)) return x > 0 ? '∞' : x < 0 ? '−∞' : '—'; const s = x.toFixed(d); return (Number(s) === 0 ? (0).toFixed(d) : s).replace('-', '−'); };
const nice = v => f3(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const who = t => `${ONE[S.pts[t].label]} (#${t + 1})`;

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'The machine');
const transport = new Transport(mainCard, { speed: 4, onStep: stepOnce, onReset: () => restart(false) });
const kernelSeg = ui.seg(mainCard, { label: 'kernel, how closeness is measured', options: [['linear', 'straight line'], ['rbf', 'RBF, curved']], value: S.kernel, onChange: v => { S.kernel = v; if (v === 'rbf' && S.mode === 'hand') { S.mode = 'smo'; modeSeg.set('smo', true); } changed(); } });
const cSlider = ui.slider(mainCard, {
  label: 'C, the price of breaking a rule', min: 0.01, max: 100, value: S.C, log: true, format: v => nice(+v.toPrecision(3)),
  onInput: v => { S.C = +v.toPrecision(3); changed(); },
});
const gSlider = ui.slider(mainCard, {
  label: 'gamma, how local an RBF bump is', min: 0.02, max: 30, value: S.gamma, log: true, format: v => nice(+v.toPrecision(3)),
  onInput: v => { S.gamma = +v.toPrecision(3); changed(); },
});
const modeSeg = ui.seg(mainCard, { exact: true, label: 'who draws the line', options: [['smo', 'SMO finds it'], ['hand', 'I draw it']], value: S.mode, onChange: v => { S.mode = v; if (v === 'hand') handStart(); syncControls(); show(); } });
const handRow = ui.row(mainCard);
ui.button(handRow, { label: 'snap to the best line', kind: 'act', onClick: () => { handSnap(); show(); } });
ui.button(handRow, { label: 'start again', kind: 'ghost', onClick: () => { handStart(); show(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['steps', 'SMO steps'], ['sv', 'support vectors, alpha > 0'], ['width', 'margin width, 2 ÷ |w|'], ['slack', 'total slack'], ['primal', 'cost, ½|w|² + C·slack'], ['dual', 'dual score'], ['gap', 'biggest disagreement'], ['errors', 'on the wrong side'], ['best', 'lowest possible cost']]);

const dataCard = ui.card(side, 'Data');
const dataSel = ui.select(dataCard, { label: 'data set', options: [['apart', 'two groups'], ['overlap', 'overlapping groups'], ['ring', 'a ring round a core'], ['moons', 'two moons'], ['xor', 'four corners']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const placeSeg = ui.seg(dataCard, { label: 'a click places', options: [['0', 'a circle'], ['1', 'a square']], value: S.place, onChange: v => { S.place = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; changed(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'A tiny C gives up', text: 'Make every broken rule almost free and the machine stops caring about the points.', run() {
    setup('overlap', 3, 'linear', 0.01, S.gamma); changed();
    const a = S.smo, ref = solve(S.pts, 'linear', 1, 0), c = S.cost, cr = costs(ref, scoresAt(ref, bias(ref))), wr = 2 / Math.sqrt(cr.w2);
    experiment('A cheap rule is a rule nobody follows', `With C = 0.01 a point may break the margin for a price of at most 0.01, so the cheapest answer is a very wide street: <b>${f3(2 / Math.sqrt(c.w2), 1)}</b> wide, with <b>${a.a.reduce((s, v) => s + (v > 0 ? 1 : 0), 0)} of ${S.pts.length}</b> points inside it as support vectors and <b>${c.errors}</b> on the wrong side. At C = 1 the street is ${f3(wr, 2)} wide and ${cr.errors} points are on the wrong side. Slide C up and watch the street narrow.`);
  } },
  { title: 'A huge C chases one stray', text: 'One circle sits deep among the squares. With a high price it bends the whole line round it.', run() {
    setup('apart', 2, 'linear', 100, S.gamma);
    const sq = S.pts.filter(p => p.label === 1), mx = sq.reduce((s, p) => s + p.x, 0) / sq.length, my = sq.reduce((s, p) => s + p.y, 0) / sq.length;
    S.pts.unshift({ x: mx - 0.35, y: my + 0.2, label: 0 });
    changed();
    const hi = S.smo, chi = S.cost, lo = solve(S.pts, 'linear', 1, 0), clo = costs(lo, scoresAt(lo, bias(lo)));
    const ang = m => { const f = scoreFn(m, S.pts, bias(m)); return Math.atan2(f.w[1], f.w[0]) * 180 / Math.PI; };
    experiment('One stray point decides the line', `The stray circle sits among the squares. At C = 100 it costs so much to leave it on the wrong side that the machine tilts the line by <b>${f3(Math.abs(ang(hi) - ang(lo)), 1)}°</b> and squeezes the street from <b>${f3(2 / Math.sqrt(clo.w2), 2)}</b> to <b>${f3(2 / Math.sqrt(chi.w2), 2)}</b> wide, with ${chi.errors} points still wrong. At C = 1 it lets the stray go (${clo.errors} wrong) and keeps the wide street.`);
  } },
  { title: 'A line cannot split a ring', text: 'Squares in a ring round a core of circles. No straight line gets them apart.', run() {
    setup('ring', 3, 'linear', 1, S.gamma); changed();
    const lin = S.cost.errors, n = S.pts.length, rbf = solve(S.pts, 'rbf', 10, 0.5), cr = costs(rbf, scoresAt(rbf, bias(rbf)));
    experiment('Straight is not enough', `However the line is turned, a good share of the points ends up on the wrong side: <b>${lin} of ${n}</b> here. Switch the kernel to <b>RBF, curved</b>: the same machine, with a score built from round bumps, bends its boundary into a ring and gets <b>${cr.errors}</b> wrong at C = 10, gamma = 0.5.`);
  } },
  { title: 'A huge gamma memorises', text: 'Make every RBF bump so narrow it covers only its own point. Zero mistakes, and no idea.', run() {
    setup('overlap', 3, 'rbf', 100, 30); changed();
    const c = S.cost, n = S.pts.length, a = S.smo, svs = a.a.reduce((s, v) => s + (v > 0 ? 1 : 0), 0), calm = solve(S.pts, 'rbf', 1, 0.3), cc = costs(calm, scoresAt(calm, bias(calm)));
    experiment('Zero mistakes, nothing learned', `At gamma = 30 each bump is a tiny island round its own point, so the machine gets <b>${c.errors}</b> of ${n} wrong and uses <b>${svs} of ${n}</b> points as support vectors: it has memorised the points, the overlap included, and the boundary is a scatter of islands. Gamma = 0.3 gets ${cc.errors} wrong and draws one smooth boundary that a new point would be sorted by.`);
  } },
  { title: 'Draw it yourself', text: 'Drag three gold handles. The page scores your line against the best one SMO can find.', run() {
    setup('apart', 2, 'linear', 1, S.gamma); modeSeg.set('hand', true); S.mode = 'hand'; handStart(); changed();
    experiment('Beat the machine, if you can', `Your starting line is the one halfway between the two group centres. Two handles on the boundary turn and slide it; the third sits on the +1 margin and sets how wide the street is. The cost is <b>${f3(S.cost.primal, 2)}</b> and no line can go below <b>${f3(S.best.cost.primal, 2)}</b>. Try to close the gap, or press <b>snap to the best line</b>.`);
  } },
]);

/* ---------- the stage: both costs, and the alphas, beside the data ---------- */
const costCard = ui.card('#col', 'The two costs meet');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; costCard.appendChild(chartHost);
const chart = new Chart(chartHost, {
  series: [{ name: 'primal, the cost', get color() { return theme.c('--gilt-ink'); } }, { name: 'dual, the score', get color() { return theme.c('--ink-muted'); }, dash: [4, 3] }],
  xLabel: 'SMO step',
});
const alphaCard = ui.card('#col', 'The weight alpha of each point');
const alphaHost = document.createElement('div'); alphaHost.className = 'lab-plot sv-alpha'; alphaCard.appendChild(alphaHost);
const aplot = new Plot(alphaHost, {
  x: [0.5, 40.5], y: [0, 1], xLabel: 'point number', yLabel: 'alpha',
  draw(p) {
    const m = S.smo; if (!m) return;
    p.line(0, m.C, m.n + 1, m.C, { color: theme.c('--ink-muted'), width: 1.25, dash: [5, 4] });
    p.text(m.n + 0.4, m.C, 'C', { size: 11, align: 'right', baseline: 'bottom', color: theme.c('--ink-muted'), dy: -2 });
    for (let t = 0; t < m.n; t++) {
      const k = S.pts[t].label, hl = S.last && (S.last.i === t || S.last.j === t) || S.hover === t;
      if (m.a[t] > 0) p.rect2(t + 0.6, 0, t + 1.4, m.a[t], { fill: alpha(theme.series(k), 0.9), color: hl ? theme.c('--gilt') : null, width: 2 });
      p.dot(t + 1, 0, { color: theme.series(k), shape: ['circle', 'square'][k], r: hl ? 4.5 : 3, ring: false });
    }
    if (S.last && S.mode !== 'hand') for (const t of [S.last.i, S.last.j]) p.text(t + 1, m.a[t], t === S.last.i ? 'i' : 'j', { size: 11, align: 'center', baseline: 'bottom', dy: -4, color: theme.c('--gilt-ink'), bg: true });
  },
});
aplot.on('move', at => {
  const m = S.smo; if (!m || !m.n) return;
  const t = clamp(Math.round(at.x) - 1, 0, m.n - 1); S.hover = t; plot.request(); aplot.request();
  aplot.tip(`point #${t + 1}, ${NAME[S.pts[t].label]}\nalpha ${f3(m.a[t], 3)}${m.a[t] >= m.C ? ' = C' : m.a[t] === 0 ? '' : ''}`, t + 1, m.a[t]);
});
aplot.on('leave', () => { S.hover = -1; aplot.tip(null); plot.request(); aplot.request(); });

const plot = new Plot('#plot', {
  x: [-5.2, 5.2], y: [-3.7, 3.7], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'points, boundary and margins',
  draw(p) {
    const F = S.F, hand = S.mode === 'hand', lin = F && F.w, ink = theme.c('--ink'), muted = theme.c('--ink-muted');
    if (F) {
      const c0 = [alpha(theme.series(0), 0.1), alpha(theme.series(0), 0.2)], c1 = [alpha(theme.series(1), 0.1), alpha(theme.series(1), 0.2)];
      p.heat((x, y) => { const v = F(x, y); return v > 0 ? c1[v >= 1 ? 1 : 0] : c0[v <= -1 ? 1 : 0]; }, { res: 6 });
      if (lin) {
        p.abc(F.w[0], F.w[1], F.b - 1, { color: muted, width: 1.5, dash: [6, 5] });
        p.abc(F.w[0], F.w[1], F.b + 1, { color: muted, width: 1.5, dash: [6, 5] });
        p.abc(F.w[0], F.w[1], F.b, { color: ink, width: 2.5 });
      } else {
        p.contour(F, 1, { color: muted, width: 1.5, dash: [6, 5] }); p.contour(F, -1, { color: muted, width: 1.5, dash: [6, 5] }); p.contour(F, 0, { color: ink, width: 2.5 });
      }
    }
    // slack: from every point that is inside its margin or beyond it to the margin it should be behind
    if (lin) {
      const w2 = F.w[0] ** 2 + F.w[1] ** 2;
      S.pts.forEach((pt, t) => { const v = S.fv[t], yy = sgn(pt); if (yy * v < 1 && w2 > 0) { const k = (yy - v) / w2; p.line(pt.x, pt.y, pt.x + k * F.w[0], pt.y + k * F.w[1], { color: theme.series(pt.label), width: 2, alpha: 0.9 }); } });
    }
    p.dots(S.pts, { r: 5.5 });
    const m = S.smo;
    if (!hand && m) S.pts.forEach((pt, t) => {
      if (!(m.a[t] > 0)) return;
      if (m.a[t] < m.C) p.dot(pt.x, pt.y, { fill: false, color: theme.c('--gilt'), r: 10, width: 2.25 });
      else { p.dot(pt.x, pt.y, { fill: false, color: theme.c('--ink'), r: 10, width: 2 }); p.dot(pt.x, pt.y, { fill: false, color: theme.c('--gilt'), r: 13.5, width: 2 }); }
    });
    if (!hand && S.last) for (const [t, lab] of [[S.last.i, 'i'], [S.last.j, 'j']]) { const pt = S.pts[t]; p.dot(pt.x, pt.y, { fill: false, color: theme.c('--gilt'), r: 17, width: 3 }); p.text(pt.x, pt.y, lab, { size: 12, color: theme.c('--gilt-ink'), align: 'center', baseline: 'bottom', dy: -20, bg: true, mono: true }); }
    if (S.hover >= 0 && S.pts[S.hover]) { const pt = S.pts[S.hover]; p.dot(pt.x, pt.y, { fill: false, color: theme.c('--ink'), r: 16, width: 2 }); }
    if (hand) {
      const h = S.hand, M = handM(), A = h.A, B = h.B;
      p.line(A.x, A.y, B.x, B.y, { color: theme.c('--gilt'), width: 1.5, alpha: 0.5 });
      p.dot(A.x, A.y, { color: theme.c('--gilt'), r: 8, ringColor: ink }); p.dot(B.x, B.y, { color: theme.c('--gilt'), r: 8, ringColor: ink });
      p.dot(M.x, M.y, { color: theme.c('--gilt'), shape: 'diamond', r: 8.5, ringColor: ink });
      p.text(M.x, M.y, 'margin', { size: 11, color: ink, bg: true, dx: 14, dy: -2 });
    }
  },
});
plot.draggable(() => (S.mode === 'hand' ? [S.hand.A, S.hand.B, handM()] : []), {
  radius: 17,
  onDrag(pt, i, at) { handDrag(i, at); show(); },
});
plot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; changed(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); changed(); } },
});
plot.on('click', at => { S.pts.push({ x: at.x, y: at.y, label: +S.place }); changed(); });
plot.on('move', at => {
  if (!S.F) return plot.tip(null);
  let near = -1, best = 14;
  S.pts.forEach((p, t) => { const q = plot.px(p.x, p.y), d = Math.hypot(q[0] - plot.px(at.x, at.y)[0], q[1] - plot.px(at.x, at.y)[1]); if (d < best) { best = d; near = t; } });
  if (near >= 0) {
    const m = S.smo, p = S.pts[near];
    return plot.tip(`point #${near + 1}, ${NAME[p.label]}\ny·f = ${f3(sgn(p) * S.fv[near], 3)}${S.mode === 'hand' ? '' : `\nalpha ${f3(m.a[near], 3)}`}`, p.x, p.y);
  }
  const v = S.F(at.x, at.y);
  plot.tip(`f = ${f3(v, 3)}\n${v > 0 ? 'called a square' : 'called a circle'}${Math.abs(v) < 1 ? ', inside the margin' : ''}`, at.x, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- the run, one pair at a time ---------- */
function stepOnce() {
  const m = S.smo;
  if (!m || m.done) { show(); return true; }
  S.last = smoStep(m);
  if (S.last) pushCost();
  transport.speed = m.iter < 10 ? 3 : m.iter < 40 ? 10 : 40;
  if (!S.quiet) show();
  return m.done;
}
function pushCost() {
  const m = S.smo, c = costs(m, scoresAt(m, bias(m)));
  chart.push(c.primal, c.dual);
}
function restart(solveNow) {
  transport.pause();
  S.smo = newSMO(S.pts, S.kernel, S.C, S.gamma); S.last = null; S.best = null;
  chart.clear(); if (S.smo.ok) pushCost();
  transport.rearm();
  if (!S.smo.ok) { transport.done = true; transport._sync(); }
  if (solveNow) finish(); else show();
}
function finish() {
  S.quiet = true; let g = 0;
  while (!S.smo.done && !transport.step() && g++ < CAP + 5);
  S.quiet = false; transport.done = true; transport._sync(); S.last = null; show();
}
// The labelled points or a setting changed: SMO is run to the end at once, so the page always shows an answer.
// `reset` goes back to alpha = 0 so the search can be watched.
function changed() { S.ver++; restart(true); }

/* ---------- drawing a line by hand ---------- */
const handM = () => { const h = S.hand, dx = h.B.x - h.A.x, dy = h.B.y - h.A.y, len = Math.hypot(dx, dy) || 1e-9, n = [-h.sign * dy / len, h.sign * dx / len]; return { x: h.A.x + h.s * dx + n[0] * h.d, y: h.A.y + h.s * dy + n[1] * h.d }; };
function handDrag(i, at) {
  const h = S.hand;
  if (i === 2) {
    const dx = h.B.x - h.A.x, dy = h.B.y - h.A.y, len = Math.hypot(dx, dy) || 1e-9, qx = at.x - h.A.x, qy = at.y - h.A.y;
    h.s = (qx * dx + qy * dy) / (len * len);
    const dist = (-qx * dy + qy * dx) / len;      // distance to the side the normal (-dy, dx) points to
    h.sign = dist >= 0 ? 1 : -1; h.d = Math.max(Math.abs(dist), 0.03);
    h.n = [-h.sign * dy / len, h.sign * dx / len];
  } else {
    (i === 0 ? h.A : h.B).x = at.x; (i === 0 ? h.A : h.B).y = at.y;
    const dx = h.B.x - h.A.x, dy = h.B.y - h.A.y, len = Math.hypot(dx, dy) || 1e-9, n = [-h.sign * dy / len, h.sign * dx / len];
    if (n[0] * h.n[0] + n[1] * h.n[1] < 0) { h.sign = -h.sign; n[0] = -n[0]; n[1] = -n[1]; }
    h.n = n;
  }
}
// The classic first guess: the line halfway between the two group centres, at right angles to the line joining them.
function handStart() {
  const c = [0, 1].map(k => { const q = S.pts.filter(p => p.label === k); return q.length ? [q.reduce((s, p) => s + p.x, 0) / q.length, q.reduce((s, p) => s + p.y, 0) / q.length] : [k ? 1 : -1, 0]; });
  const mx = (c[0][0] + c[1][0]) / 2, my = (c[0][1] + c[1][1]) / 2;
  let ux = c[1][0] - c[0][0], uy = c[1][1] - c[0][1]; const len = Math.hypot(ux, uy) || 1; ux /= len; uy /= len;
  // the handles run along the boundary, at right angles to u; sign -1 makes the +1 side the side u points to (the squares)
  S.hand = { A: { x: mx + 1.4 * uy, y: my - 1.4 * ux }, B: { x: mx - 1.4 * uy, y: my + 1.4 * ux }, d: 0.6, s: 0.5, sign: -1, n: [ux, uy] };
}
// Put the handles on the best line: through the point of the boundary nearest the middle of the data.
function handSnap() {
  const b = bestLinear(); if (!b) return;
  const w = b.f.w, len = Math.hypot(w[0], w[1]); if (!(len > 0)) return;
  let cx = 0, cy = 0; for (const p of S.pts) { cx += p.x; cy += p.y; } cx /= S.pts.length; cy /= S.pts.length;
  const k = -(w[0] * cx + w[1] * cy + b.f.b) / (len * len), px = cx + k * w[0], py = cy + k * w[1], tx = -w[1] / len, ty = w[0] / len;
  S.hand = { A: { x: px - 1.4 * tx, y: py - 1.4 * ty }, B: { x: px + 1.4 * tx, y: py + 1.4 * ty }, d: 1 / len, s: 0.5, sign: -1, n: [w[0] / len, w[1] / len] };
}
// The lowest cost a straight line can have on these points and this C: SMO run to the end in the background.
function bestLinear() {
  if (S.pts.length < 2) return null;
  const key = S.ver + ' ' + S.C;
  if (!S.best || S.best.key !== key) {
    const m = solve(S.pts, 'linear', S.C, 0); if (!m.ok) return null;
    const b = bias(m), f = scoreFn(m, S.pts, b), c = costs(m, scoresAt(m, b));
    S.best = { key, f, cost: c, m, width: 2 / Math.sqrt(c.w2) };
  }
  return S.best;
}

/* ---------- words ---------- */
const countSV = m => { let free = 0, bound = 0; for (let t = 0; t < m.n; t++) if (m.a[t] > 0) { if (m.a[t] < m.C) free++; else bound++; } return { free, bound, all: free + bound }; };
function stepMath(l, m, b) {
  const c = S.cost;
  return [
    `pull  #${l.i + 1} ${f3(l.hi)}   #${l.j + 1} ${f3(l.lo)}   gap = <em>${f3(l.gap)}</em>   (stop below ${TOL})`,
    `E_i = f(x_i) − y_i = ${f3(l.Ei)}   E_j = ${f3(l.Ej)}   (b = ${f3(b)})   eta = K_ii + K_jj − 2 K_ij = ${f3(l.eta)}`,
    `alpha_j  ${f3(l.aj)} + y_j (E_i − E_j) / eta = ${f3(l.ajRaw)}` + (l.clipped ? `  → cut to [${f3(l.L)}, ${f3(l.H)}] = <em>${f3(l.ajNew)}</em>` : `  inside [${f3(l.L)}, ${f3(l.H)}] = <em>${f3(l.ajNew)}</em>`),
    `alpha_i  ${f3(l.ai)} + y_i y_j (${f3(l.aj)} − ${f3(l.ajNew)}) = <em>${f3(l.aiNew)}</em>`,
    `Σ alpha·y = ${f3(m.a.reduce((s, v, t) => s + v * m.y[t], 0), 3)}    primal ${f3(c.primal)}  dual ${f3(c.dual)}`,
  ].join('\n');
}
function tell() {
  const m = S.smo, n = S.pts.length, c = S.cost;
  if (!n) return story.set({ step: 'no points', title: 'Nothing to separate', body: 'There are no points. Under <b>a click places</b> choose a shape, then click the picture to add points of both kinds.' });
  if (!m.ok) return story.set({ step: 'one class', title: 'A street needs two sides', body: 'All the points are ' + NAME[S.pts[0].label] + 's. There is nothing to separate. Choose the other shape under <b>a click places</b> and add a few.' });
  if (S.mode === 'hand') {
    const b = bestLinear(), f = S.F, w = Math.hypot(f.w[0], f.w[1]), above = c.primal - b.cost.primal;
    return story.set({ step: 'your line', title: above < 1e-6 * Math.max(1, b.cost.primal) + 1e-9 ? 'That is the best line there is' : `Your cost is ${f3(above, 2)} above the lowest possible`,
      body: `The street between the dashed lines is <b>${f3(2 / w, 2)}</b> wide. <b>${plural(c.inside, 'point')}</b> ${c.inside === 1 ? 'is' : 'are'} inside it or on the wrong side, and each pays its slack: how far it would have to move to be clear. The cost adds half the squared slope of the score to C times all the slack. SMO found a line that costs <b>${f3(b.cost.primal, 2)}</b> with a street ${f3(b.width, 2)} wide; the cost cannot go lower for a straight line.`,
      math: `|w| = ${f3(w)}    margin width = 2 ÷ |w| = <em>${f3(2 / w)}</em>\n½|w|² = ${f3(0.5 * c.w2)}\nslack, Σ max(0, 1 − y·f) = ${f3(c.slack)}   (${plural(c.inside, 'point')})\ncost = ½|w|² + C·slack = ${f3(0.5 * c.w2)} + ${nice(S.C)} × ${f3(c.slack)} = <em>${f3(c.primal)}</em>\nlowest possible (SMO) = ${f3(b.cost.primal)}` });
  }
  const sv = countSV(m);
  if (m.iter === 0 && !S.last && !m.done) return story.set({ step: 'start', title: 'Every alpha starts at zero',
    body: `Each of the <b>${n}</b> points gets a weight <b>alpha</b>, between 0 and C. Points with weight above zero will become the <b>support vectors</b>: the only ones that decide where the boundary goes. At the start nobody has any weight, so there is no boundary yet and the cost is the worst it can be: every point breaks the margin by 1.`,
    math: `alpha = 0 for all ${n} points\nprimal = C × ${n} = ${f3(c.primal)}    dual = ${f3(c.dual)}\nPress step to move weight between the two points that disagree most.` });
  if (S.last) {
    const l = S.last, b = bias(m);
    return story.set({ step: `step ${m.iter}`, title: `Trade weight between ${who(l.i)} and ${who(l.j)}`,
      body: `Each point feels a <b>pull</b>: how much the cost would fall if its weight changed. These two disagree most, by ${f3(l.gap)}, so SMO moves weight between them, keeping alpha·y balanced, until their pulls match${l.clipped ? '. One of them hit 0 or C first' : ''}.`,
      math: stepMath(l, m, b) });
  }
  const kk = S.kernel === 'linear' ? `The street between the dashed lines is <b>${f3(2 / Math.sqrt(c.w2), 2)}</b> wide.` : 'The dashed curves are where the score is +1 and −1.';
  const stop = m.capped ? ' SMO was stopped at the step limit before it settled.' : '';
  story.set({ step: m.iter ? `solved in ${m.iter} steps` : 'solved', title: 'No pair of points disagrees any more',
    body: `${kk} <b>${sv.all}</b> of ${n} points have weight: <b>${sv.free}</b> on a margin (gold ring) and <b>${sv.bound}</b> inside it or past it (double ring, alpha = C). All the others have alpha 0: removing one would change nothing. <b>${plural(c.errors, 'point')}</b> ${c.errors === 1 ? 'is' : 'are'} on the wrong side.${stop} Press <b>reset</b>, then <b>step</b>, to watch SMO get here.`,
    math: `alpha = 0 → y·f ≥ 1    0 < alpha < C → y·f = 1    alpha = C → y·f ≤ 1\nbiggest disagreement ${f3(m.gap, 5)} (stops below ${TOL})    Σ alpha·y = ${f3(m.a.reduce((s, v, t) => s + v * m.y[t], 0), 6)}    b = ${S.F ? f3(S.F.b) : '—'}\nprimal = ${f3(c.primal)}    dual = ${f3(c.dual)}    gap = ${f3(c.primal - c.dual, 4)}` + (S.kernel === 'linear' && S.F ? `\nw = (${f3(S.F.w[0])}, ${f3(S.F.w[1])})    margin width 2 ÷ |w| = <em>${f3(2 / Math.sqrt(c.w2))}</em>` : ''), });
}
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: S.cost && S.mode === 'smo' && S.smo.ok ? `primal = ${f3(S.cost.primal)}    dual = ${f3(S.cost.dual)}    support vectors ${countSV(S.smo).all} of ${S.pts.length}    wrong side ${S.cost.errors}` : '' });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
function show() {
  const m = S.smo, n = S.pts.length, hand = S.mode === 'hand';
  S.F = null; S.fv = []; S.cost = null;
  if (n && m && m.ok) {
    if (hand) { S.F = handLine(S.hand); S.fv = S.pts.map(p => S.F(p.x, p.y)); S.cost = handCosts(S.pts, S.F, S.C); }
    else {
      const b = bias(m); S.fv = scoresAt(m, b); S.cost = costs(m, S.fv);
      if (m.a.some(v => v > 0)) S.F = scoreFn(m, S.pts, b);
    }
  }
  const c = S.cost, lin = S.kernel === 'linear';
  read.set('steps', hand ? '—' : m ? String(m.iter) : '—');
  read.set('sv', hand || !m || !m.ok ? '—' : `${countSV(m).all} of ${n}`);
  read.set('width', c && lin && (hand || S.F) ? f3(2 / Math.sqrt(c.w2), 2) : '—');
  read.set('slack', c ? f3(c.slack, 2) : '—');
  read.set('primal', c ? f3(c.primal, 2) : '—', hand);
  read.set('dual', c && !hand ? f3(c.dual, 2) : '—');
  read.set('gap', hand || !m || !m.ok ? '—' : f3(worstPair(m).gap, 4));
  read.set('errors', c ? String(c.errors) : '—');
  const b = hand && lin ? bestLinear() : null;
  read.set('best', b ? f3(b.cost.primal, 2) : '—');
  if (n) { aplot.setView({ x: [0.5, n + 0.5], y: [0, 1.15 * (m ? m.C : 1)] }); }
  syncControls();
  tell();
  plot.request(); aplot.request();
}
function syncControls() {
  const lin = S.kernel === 'linear', hand = S.mode === 'hand';
  gSlider.el.style.display = lin ? 'none' : '';
  modeSeg.el.style.display = lin ? '' : 'none';
  handRow.style.display = hand && lin ? '' : 'none';
  transport.el.style.display = hand ? 'none' : '';
}
// Load a data set and settings without redrawing yet (the experiments call changed() when they are ready).
function setup(kind, seed, kernel, C, gamma) {
  if (kind !== S.kind || seed !== S.seed || !S.pts.length) { S.kind = kind; S.seed = seed; dataSel.set(kind, true); S.pts = makeData(kind, seed); }
  S.kernel = kernel; S.C = C; S.gamma = gamma; kernelSeg.set(kernel, true); cSlider.set(C, true); gSlider.set(gamma, true);
  S.mode = 'smo'; modeSeg.set('smo', true);
}
function newData() { S.pts = makeData(S.kind, S.seed); if (S.mode === 'hand') handStart(); changed(); }
theme.onChange(() => { aplot.request(); });
newData();

export { S, TOL, newSMO, smoStep, solve, bias, costs, scoresAt, scoreFn, worstPair, handLine, handCosts, makeData };
