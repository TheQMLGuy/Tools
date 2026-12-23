// A linear support vector machine: the straight line between two species with the widest empty street on
// either side. Solved the way real libraries solve it, by SMO: change the weights of two flowers at a time.
import { fmt, val, count, sum, range, axes, axisSettings, scatterPlot, scatterHandles, scatterDrop } from '../core.js';
import { target } from '../datasets.js';

const TAU = 1e-3, MAX_ROUNDS = 200;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** SMO with the maximal violating pair. X: [[x, y]], y: +1 / −1, C: the most weight one point may carry.
    A generator: yields one record per round, and returns { w, b, alpha, rounds, settled, gap }. */
export function* smo(X, y, C) {
  const n = X.length, alpha = new Array(n).fill(0), F = y.map(v => -v), eps = 1e-10 * C;   // F_k = w·x_k − y_k
  const wOf = () => { const w = [0, 0]; for (let k = 0; k < n; k++) { w[0] += alpha[k] * y[k] * X[k][0]; w[1] += alpha[k] * y[k] * X[k][1]; } return w; };
  const pick = () => {
    let i = -1, j = -1;
    for (let k = 0; k < n; k++) {
      const up = (y[k] > 0 && alpha[k] < C - eps) || (y[k] < 0 && alpha[k] > eps), low = (y[k] > 0 && alpha[k] > eps) || (y[k] < 0 && alpha[k] < C - eps);
      if (up && (i < 0 || F[k] < F[i] - 1e-12)) i = k;
      if (low && (j < 0 || F[k] > F[j] + 1e-12)) j = k;
    }
    return { i, j, gap: i < 0 || j < 0 ? 0 : F[j] - F[i], b: i < 0 || j < 0 ? 0 : -(F[i] + F[j]) / 2 };
  };
  let rounds = 0, sel = pick();
  while (sel.gap > 2 * TAU && rounds < MAX_ROUNDS) {
    const { i, j } = sel, Fi = F[i], Fj = F[j], ai = alpha[i], aj = alpha[j];
    const d = [X[i][0] - X[j][0], X[i][1] - X[j][1]], eta = dot(d, d);
    const [L, H] = y[i] !== y[j] ? [Math.max(0, aj - ai), Math.min(C, C + aj - ai)] : [Math.max(0, ai + aj - C), Math.min(C, ai + aj)];
    const want = eta > 1e-12 ? aj + y[j] * (Fi - Fj) / eta : (y[j] > 0 ? L : H);   // two flowers on one spot: go as far as allowed
    const ajNew = Math.min(H, Math.max(L, want)), aiNew = ai + y[i] * y[j] * (aj - ajNew);
    alpha[i] = Math.abs(aiNew) < eps ? 0 : aiNew; alpha[j] = Math.abs(ajNew) < eps ? 0 : ajNew;
    const di = (alpha[i] - ai) * y[i], dj = (alpha[j] - aj) * y[j];
    for (let k = 0; k < n; k++) F[k] += di * dot(X[i], X[k]) + dj * dot(X[j], X[k]);
    rounds++; sel = pick();
    yield { round: rounds, i, j, Fi, Fj, eta, ai, aj, aiNew: alpha[i], ajNew: alpha[j], want, held: Math.abs(want - ajNew) > 1e-12, alpha: alpha.slice(), w: wOf(), b: sel.b, gap: sel.gap };
    if (Math.abs(alpha[i] - ai) + Math.abs(alpha[j] - aj) < 1e-14) break;        // no movement possible: stop instead of spinning
  }
  return { w: wOf(), b: sel.b, alpha: alpha.slice(), rounds, settled: sel.gap <= 2 * TAU, gap: sel.gap };
}

function* run({ ds, rows, set }) {
  const tc = target(ds), classes = tc.values, { cx, cy, xy } = axes(ds, set), n = rows.length, all = range(n);
  const [ca, cb] = set.pair.split('-').map(Number), C = set.C;
  const use = all.filter(i => rows[i][tc.key] === classes[ca] || rows[i][tc.key] === classes[cb]), out = all.filter(i => !use.includes(i));
  const X = use.map(i => xy(rows[i])), y = use.map(i => (rows[i][tc.key] === classes[ca] ? 1 : -1));
  const na = y.filter(v => v > 0).length, nb = y.length - na;
  const full = (vals, fill = null) => { const a = new Array(n).fill(fill); use.forEach((i, k) => { a[i] = vals[k]; }); return a; };
  const sideCol = { label: 'side', values: full(y.map(v => (v > 0 ? '+1' : '−1'))) };
  const cols = (alpha, w, b) => [sideCol, { label: 'weight', values: full(alpha), fmt: v => fmt(v, 3) }, ...(w ? [{ label: 'score', values: full(X.map(x => dot(w, x) + b)), fmt: v => fmt(v, 2) }] : [])];
  const state = (extra = {}) => ({ use, y, ca, cb, w: null, b: 0, alpha: new Array(use.length).fill(0), ...extra });
  const width = w => 2 / Math.hypot(w[0], w[1]);

  yield {
    title: `${classes[ca]} or ${classes[cb]}: where should the line go?`,
    body: `Many straight lines separate these two species. A <b>support vector machine</b> picks the one with the widest empty <b>street</b> between them, because a line with room on both sides is the least likely to misjudge a new flower.`,
    state: state(), table: { dim: out },
  };
  if (!na || !nb) {
    yield {
      title: 'Only one species is left',
      body: `The table has ${count(na, 'row')} of ${classes[ca]} and ${count(nb, 'row')} of ${classes[cb]}. A line needs something on each side, so there is nothing to solve. Restore the table or change a species cell.`,
      state: state(), table: { dim: out }, result: { settled: false, w: null },
    };
    return;
  }
  yield {
    title: 'Give every flower a side and a weight',
    body: `${classes[ca]} flowers get side <b>+1</b>, ${classes[cb]} flowers get side <b>−1</b>. Each flower also carries a <b>weight</b>, starting at 0. The line is built from the weighted flowers only, so a flower with weight 0 has no say. No flower may carry more than <b>C = ${val(C)}</b>.`,
    math: `w = sum of  weight × side × (${cx.label}, ${cy.label})  = (0, 0)\nscore of a flower = w · flower + b        the line is where the score is 0, the street edges where it is +1 and −1`,
    state: state(), table: { dim: out, cols: cols(new Array(use.length).fill(0)) },
  };

  const solver = smo(X, y, C); let it = solver.next(), first = true;
  while (!it.done) {
    const r = it.value, I = use[r.i], J = use[r.j], d2 = r.eta, w = r.w;
    const delta = (a0, a1) => `${fmt(a0)} ${a1 >= a0 ? '+' : '−'} ${fmt(Math.abs(a1 - a0))} = <em>${fmt(a1)}</em>`;
    yield {
      title: `Round ${r.round}: flowers ${I + 1} and ${J + 1} disagree most`,
      body: first
        ? `For every flower work out <b>E = w · flower − side</b>. When the line is right, the flowers on the street’s edges all share one E. So the two flowers whose E differ most are the pair most at odds about where the line belongs. Change only their two weights, by equal amounts so the two sides stay in balance, until they agree.`
        : `The same move on the pair now furthest apart.` + (r.held ? ` The step would take a weight past its limit, so it is <b>held</b> at the limit (0 or C).` : ''),
      math: `E(flower ${I + 1}) = ${fmt(r.Fi)}      E(flower ${J + 1}) = ${fmt(r.Fj)}      apart by ${fmt(r.Fj - r.Fi)}\n`
        + `distance² between them = (${val(X[r.i][0])} − ${val(X[r.j][0])})² + (${val(X[r.i][1])} − ${val(X[r.j][1])})² = ${fmt(d2)}\n`
        + (d2 > 1e-12 ? `change = ${fmt(r.Fj - r.Fi)} / ${fmt(d2)} = ${fmt((r.Fj - r.Fi) / d2)}${r.held ? `   held to ${fmt(Math.abs(r.ajNew - r.aj))}` : ''}\n` : `the two flowers sit on the same spot: move as far as the limits allow\n`)
        + `weight of flower ${I + 1}: ${delta(r.ai, r.aiNew)}      weight of flower ${J + 1}: ${delta(r.aj, r.ajNew)}\n`
        + `w = (${fmt(w[0])}, ${fmt(w[1])})      b = ${fmt(r.b)}      street width = 2 / |w| = <em>${fmt(width(w))}</em> cm`,
      state: state({ w, b: r.b, alpha: r.alpha, pair: [r.i, r.j] }),
      table: { dim: out, hl: [I, J], cols: cols(r.alpha, w, r.b) },
    };
    first = false; it = solver.next();
  }
  const res = it.value, w = res.w, b = res.b, f = X.map(x => dot(w, x) + b);
  const sv = range(use.length).filter(k => res.alpha[k] > 1e-9), atC = sv.filter(k => res.alpha[k] > C - 1e-9);
  const inside = range(use.length).filter(k => y[k] * f[k] < 1 - 1e-6), wrong = range(use.length).filter(k => y[k] * f[k] < 0);
  const flat = Math.hypot(w[0], w[1]) < 1e-9;
  yield {
    title: res.settled ? `Settled after ${count(res.rounds, 'round')}: the widest street` : `Not settled after ${res.rounds} rounds`,
    body: (res.settled
      ? `No pair of flowers disagrees by more than ${2 * TAU} any longer, so the weights have stopped changing.`
      : `The weights are still moving: the largest disagreement is ${fmt(res.gap)}. The picture shows the line so far, not the final one. A smaller C settles sooner.`)
      + (flat ? ` Every weight cancelled out, so there is no line at all: with these rows the cheapest answer is to call every flower the same.`
        : ` Only the <b>${count(sv.length, 'ringed flower')}</b> ${sv.length === 1 ? 'has' : 'have'} a weight above 0. These are the <b>support vectors</b>: delete any other flower and the line does not move.`
        + (inside.length ? ` ${count(inside.length, 'flower')} ${inside.length === 1 ? 'sits' : 'sit'} inside the street${wrong.length ? `, ${wrong.length} of them on the wrong side of the line` : ''}: with C = ${val(C)} a wider street was worth that price.` : ` The street is empty: nothing sits inside it.`)),
    math: `w = (${fmt(w[0])}, ${fmt(w[1])})      b = ${fmt(b)}\n`
      + (flat ? '' : `line:  ${fmt(w[0])} × ${cx.label} ${w[1] < 0 ? '−' : '+'} ${fmt(Math.abs(w[1]))} × ${cy.label} ${b < 0 ? '−' : '+'} ${fmt(Math.abs(b))} = 0\nstreet width = 2 / |w| = 2 / ${fmt(Math.hypot(w[0], w[1]))} = <em>${fmt(width(w))}</em> cm\n`)
      + `support vectors: ${sv.length ? sv.map(k => `flower ${use[k] + 1} (${fmt(res.alpha[k], 2)})`).join(', ') : 'none'}\n`
      + `on the right side of the line: <em>${use.length - wrong.length} of ${use.length}</em>`,
    state: state({ w, b, alpha: res.alpha, final: true }),
    table: { dim: out, hl: sv.map(k => use[k]), cols: cols(res.alpha, w, b) },
    result: { settled: res.settled, rounds: res.rounds, w, b, alpha: res.alpha, use, y, C, width: flat ? null : width(w), sv: sv.map(k => use[k] + 1), atC: atC.length, inside: inside.length, right: use.length - wrong.length, gap: res.gap },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, tc = target(c.ds), classes = tc.values, { xy } = axes(c.ds, c.set);
  const used = new Set(st.use), w = st.w, live = w && Math.hypot(w[0], w[1]) > 1e-9;
  if (live) {
    if (st.final) p.regions((x, y) => (w[0] * x + w[1] * y + st.b >= 0 ? st.ca : st.cb), { res: 7, opacity: 0.14 });
    const v = p.view, ends = off => (Math.abs(w[1]) > Math.abs(w[0])
      ? [[v.x[0], -(w[0] * v.x[0] + st.b + off) / w[1]], [v.x[1], -(w[0] * v.x[1] + st.b + off) / w[1]]]
      : [[-(w[1] * v.y[0] + st.b + off) / w[0], v.y[0]], [-(w[1] * v.y[1] + st.b + off) / w[0], v.y[1]]]);
    const a = ends(-1), b = ends(1);
    p.path([a[0], a[1], b[1], b[0]], { close: true, fill: k.alpha(T.c('--gilt'), 0.13), color: null });
    p.abc(w[0], w[1], st.b - 1, { color: T.c('--ink-muted'), width: 1.5, dash: [5, 4] });
    p.abc(w[0], w[1], st.b + 1, { color: T.c('--ink-muted'), width: 1.5, dash: [5, 4] });
    p.abc(w[0], w[1], st.b, { color: T.c('--ink'), width: 2.5 });
  }
  if (st.pair) { const A = xy(c.rows[st.use[st.pair[0]]]), B = xy(c.rows[st.use[st.pair[1]]]); p.line(A[0], A[1], B[0], B[1], { color: T.c('--gilt-ink'), width: 2 }); }
  c.rows.forEach((r, i) => { if (!used.has(i)) p.dot(xy(r)[0], xy(r)[1], { r: 3.5, color: T.c('--ink-faint'), alpha: 0.5, ring: false }); });
  st.use.forEach((i, j) => {
    const q = xy(c.rows[i]);
    if (st.alpha[j] > 1e-9) p.dot(q[0], q[1], { r: 10, fill: false, color: T.c('--ink'), width: 2 });
    if (st.pair && st.pair.includes(j)) p.dot(q[0], q[1], { r: 13, fill: false, color: T.c('--gilt'), width: 3 });
  });
  p.dots(st.use.map(i => ({ x: xy(c.rows[i])[0], y: xy(c.rows[i])[1], label: classes.indexOf(c.rows[i][tc.key]) })), { r: 5 });
}

export default {
  id: 'svm', name: 'Support vector machine', speed: 2,
  datasets: {
    iris: true,
    tennis: 'A support vector machine draws a line through space, which needs numbers on the axes, and the tennis table holds only words.',
    housing: 'This support vector machine separates two classes, and the housing table has a price to predict, not a class.',
  },
  settings: ds => [
    { key: 'pair', type: 'select', label: 'species to separate', options: [['0-1', 'Setosa from Versicolor'], ['1-2', 'Versicolor from Virginica'], ['0-2', 'Setosa from Virginica']], value: '0-1' },
    { key: 'C', type: 'slider', label: 'most weight one flower may carry, C', min: 0.1, max: 100, log: true, value: 1, snap: v => +v.toPrecision(2), format: v => String(+v.toPrecision(2)) },
    ...axisSettings(ds, 'pl', 'pw'),
  ],
  plot: (ds, set) => scatterPlot(ds, set, 'the two species, the line and its street', true),
  run, draw,
  handles: (step, c) => scatterHandles(c.rows, c.ds, c.set),
  drop: (h, at, c) => scatterDrop(h, at, c.set),
  hint: 'Drag any dot to change that row. The line only cares about the ringed flowers.',
  tries: [
    { title: 'Two species that touch', text: 'Versicolor and Virginica nearly overlap. With C = 1 the machine accepts a few flowers inside the street to keep it wide.', set: { pair: '1-2', C: 1, fx: 'pl', fy: 'pw' }, run: true },
    { title: 'Make mistakes expensive', text: 'The same two species with C = 100. A flower inside the street now costs so much that the street shrinks to a sliver.', set: { pair: '1-2', C: 100, fx: 'pl', fy: 'pw' }, end: true },
    { title: 'Make mistakes cheap', text: 'C = 0.1: no flower can pull hard on the line, so the street grows wide and swallows flowers on both sides.', set: { pair: '0-1', C: 0.1, fx: 'pl', fy: 'pw' }, end: true },
    { title: 'Species that cannot be split', text: 'On sepal length and sepal width, Versicolor and Virginica are mixed together. No line separates them; watch what the machine settles for.', set: { pair: '1-2', C: 1, fx: 'sl', fy: 'sw' }, end: true },
  ],
  notes: [
    ['What it is doing', 'It looks for the line with the widest street that the data allows, charging a price for every flower that ends up inside the street. Each flower has a weight saying how hard it pulls on the line. The method shown, SMO, repeatedly takes the two flowers that disagree most and rebalances just those two weights.'],
    ['What to watch', 'The solid line is where the score is 0. The dashed lines are the edges of the street, where the score is +1 and −1. Ringed flowers have a weight above zero: they alone decide where the line is. The gold link joins the pair being rebalanced.'],
    ['Where it goes wrong', 'C is a choice, and it matters. A large C tolerates no flower in the street, so one odd flower can swing the whole line. A small C gives a calm, wide street that misjudges more of the table. And a straight line is a straight line: species that curl around each other need more than this.'],
  ],
};
