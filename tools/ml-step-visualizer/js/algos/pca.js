// Principal component analysis on two columns: centre the rows, measure how the two columns vary together
// (the covariance matrix), then find the direction of widest spread by power iteration: multiply a direction by
// the matrix, rescale it to length 1, and repeat until it stops turning.
import { fmt, val, par, count, cap, mean, sd, sum } from '../core.js';

const MAX_STEPS = 40, TURN = 1e-7;   // stop when the direction turns by less than this many radians
const numCols = ds => ds.cols.filter(c => c.type === 'num');
const unitOf = c => (c.unit ? ` (${c.unit})` : '');
const deg = a => fmt(a * 180 / Math.PI, 1) + '°';

/** The covariance matrix of two columns, dividing by n − 1: [[a, b], [b, d]]. */
export function covariance(x, y) {
  const n = x.length, mx = mean(x), my = mean(y), k = n > 1 ? n - 1 : 1;
  return { a: sum(x.map(v => (v - mx) ** 2)) / k, b: sum(x.map((v, i) => (v - mx) * (y[i] - my))) / k, d: sum(y.map(v => (v - my) ** 2)) / k };
}

function* run({ ds, rows, set }) {
  const cx = ds.cols.find(c => c.key === set.fx), cy = ds.cols.find(c => c.key === set.fy), n = rows.length, scaled = set.scale;
  const X = rows.map(r => r[cx.key]), Y = rows.map(r => r[cy.key]);
  const mx = mean(X), my = mean(Y), sx = sd(X, 1), sy = sd(Y, 1);
  const state = (extra = {}) => ({ mean: null, scale: scaled ? [sx, sy] : [1, 1], v: null, trail: [], ...extra });
  const things = ds.things;

  yield {
    title: `${cap(count(n, ds.thing))}, two measurements each`,
    body: `Each dot is one row: ${cx.label} across, ${cy.label} up. <b>Principal component analysis</b> (PCA) looks for the single direction along which the dots are most spread out. Describe every ${ds.thing} by where it falls along that direction and you keep as much of the difference between ${things} as one number can hold.`,
    state: state(), table: { col: cx.key },
  };
  if (n < 2 || sx < 1e-12 || sy < 1e-12) {
    yield { title: 'Nothing to spread', body: `PCA needs at least two rows and some variety in both columns. ${n < 2 ? 'Add rows' : `Every row has the same ${sx < 1e-12 ? cx.label : cy.label}`}: change a cell.`, state: state(), table: {}, result: { state: 'flat' } };
    return;
  }

  // centred (and perhaps rescaled) columns
  const u = X.map(v => (v - mx) / (scaled ? sx : 1)), w = Y.map(v => (v - my) / (scaled ? sy : 1));
  const uName = scaled ? `z(${cx.label})` : `${cx.label} − mean`, wName = scaled ? `z(${cy.label})` : `${cy.label} − mean`;
  const cCols = [{ label: scaled ? 'z across' : 'across − mean', values: u, fmt: v => fmt(v, 2) }, { label: scaled ? 'z up' : 'up − mean', values: w, fmt: v => fmt(v, 2) }];
  yield {
    title: scaled ? 'Centre each column and rescale it' : 'Centre each column on its average',
    body: scaled
      ? `${cap(cx.label)} and ${cy.label} are counted in different units, so their spreads cannot be compared as they stand. Each value becomes its distance from the column’s average, counted in standard deviations. After this both columns have average 0 and spread 1.`
      : `Subtract each column’s average from it, so the cloud of dots is centred on 0. The cross marks the average ${ds.thing}. Spread is now measured from there.`,
    math: `mean of ${cx.label} = (${X.slice(0, 3).map(val).join(' + ')} + …) / ${n} = <em>${fmt(mx)}</em>\nmean of ${cy.label} = (${Y.slice(0, 3).map(val).join(' + ')} + …) / ${n} = <em>${fmt(my)}</em>`
      + (scaled ? `\nsd of ${cx.label} = ${fmt(sx)}      sd of ${cy.label} = ${fmt(sy)}      (dividing by n − 1 = ${n - 1})\nrow 1: ((${val(X[0])} − ${fmt(mx)}) / ${fmt(sx)}, (${val(Y[0])} − ${fmt(my)}) / ${fmt(sy)}) = <em>(${fmt(u[0])}, ${fmt(w[0])})</em>`
        : `\nrow 1: (${val(X[0])} − ${fmt(mx)}, ${val(Y[0])} − ${fmt(my)}) = <em>(${fmt(u[0])}, ${fmt(w[0])})</em>`),
    state: state({ mean: [mx, my] }), table: { cols: cCols },
  };

  const { a, b, d } = covariance(u, w);
  yield {
    title: 'How the two columns vary, alone and together',
    body: `The <b>covariance matrix</b> holds three numbers. On the diagonal, the <b>variance</b> of each column: the average squared distance from 0. Off the diagonal, the <b>covariance</b>: the average of (across × up). It is positive when the two tend to be large together${b > 0 ? ', as here' : ''}, negative when one rises as the other falls${b < 0 ? ', as here' : ''}.`,
    math: `variance across = (${psq(u[0])} + ${psq(u[1])} + …) / ${n - 1} = <em>${fmt(a, 4)}</em>\n`
      + `variance up     = (${psq(w[0])} + ${psq(w[1])} + …) / ${n - 1} = <em>${fmt(d, 4)}</em>\n`
      + `covariance      = (${par(u[0], 2)} × ${par(w[0], 2)} + ${par(u[1], 2)} × ${par(w[1], 2)} + …) / ${n - 1} = <em>${fmt(b, 4)}</em>\n`
      + `C = [ ${fmt(a, 4)}  ${fmt(b, 4)} ]\n    [ ${fmt(b, 4)}  ${fmt(d, 4)} ]`,
    state: state({ mean: [mx, my] }), table: { cols: cCols },
  };

  // power iteration
  const spread = v => a * v[0] * v[0] + 2 * b * v[0] * v[1] + d * v[1] * v[1];
  let v = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  const trail = [], spreads = [spread(v)];
  yield {
    title: 'Guess a direction',
    body: `A direction is an arrow of length 1. The spread of the dots along it is <b>vᵀCv</b>: how far, on average, the dots stand out along that arrow, squared. The aim is the arrow that makes this as large as possible. Start with a guess, 30° above the horizontal.` + (scaled ? ` With both columns rescaled, both variances are 1, so the answer will be one of the two diagonals: the sign of the covariance (${fmt(b, 3)}) decides which.` : ''),
    math: `v = (${fmt(v[0])}, ${fmt(v[1])})      angle ${deg(Math.atan2(v[1], v[0]))}\nspread along v = vᵀCv = ${fmt(a, 4)}·${fmt(v[0])}² + 2·${par(b, 4)}·${fmt(v[0])}·${fmt(v[1])} + ${fmt(d, 4)}·${fmt(v[1])}² = <em>${fmt(spreads[0], 4)}</em>`,
    state: state({ mean: [mx, my], v: v.slice(), spreads: spreads.slice() }), table: { cols: cCols },
  };
  let it = 0, settled = false;
  while (it < MAX_STEPS) {
    const cv = [a * v[0] + b * v[1], b * v[0] + d * v[1]], len = Math.hypot(cv[0], cv[1]);
    if (len < 1e-15) break;
    const next = [cv[0] / len, cv[1] / len], turn = Math.acos(Math.min(1, Math.abs(next[0] * v[0] + next[1] * v[1])));
    it++;
    trail.push(v.slice()); if (trail.length > 8) trail.shift();
    const v0 = v; v = next; spreads.push(spread(v));
    yield {
      title: `Step ${it}: multiply by C, rescale to length 1`,
      body: it === 1
        ? `Multiplying a direction by the covariance matrix stretches it most along the direction of widest spread, so the result leans further that way. Rescale it back to length 1 and repeat. This is <b>power iteration</b>.`
        : turn < 1e-3 ? `The arrow barely turns now: it has found the direction the matrix stretches most.` : `The same again. The arrow turned by ${deg(turn)}.`,
      math: `C·v = (${fmt(a, 4)}·${par(v0[0])} + ${par(b, 4)}·${par(v0[1])},  ${par(b, 4)}·${par(v0[0])} + ${fmt(d, 4)}·${par(v0[1])}) = (${fmt(cv[0], 4)}, ${fmt(cv[1], 4)})\n`
        + `length = √(${fmt(cv[0], 4)}² + ${fmt(cv[1], 4)}²) = ${fmt(len, 4)}\n`
        + `v ← (${fmt(cv[0], 4)}, ${fmt(cv[1], 4)}) / ${fmt(len, 4)} = <em>(${fmt(v[0], 4)}, ${fmt(v[1], 4)})</em>      angle ${deg(Math.atan2(v[1], v[0]))}, turned ${deg(turn)}\n`
        + `spread along v = vᵀCv = <em>${fmt(spreads[it], 4)}</em>`,
      state: state({ mean: [mx, my], v: v.slice(), trail: trail.slice(), spreads: spreads.slice() }), table: { cols: cCols },
    };
    if (turn < TURN) { settled = true; break; }
  }

  // the answer, and its check: in two dimensions the second direction is the perpendicular one, and the two spreads add up to the total
  // a start exactly at right angles to the answer never turns toward it: then the perpendicular is the answer
  if (spread([-v[1], v[0]]) > spread(v) + 1e-12) v = [-v[1], v[0]];
  if (v[0] < 0 || (Math.abs(v[0]) < 1e-12 && v[1] < 0)) v = [-v[0], -v[1]];
  const l1 = spread(v), total = a + d, v2 = [-v[1], v[0]], l2 = spread(v2), ratio = total > 0 ? l1 / total : 0;
  const t1 = u.map((x, i) => x * v[0] + w[i] * v[1]), t2 = u.map((x, i) => x * v2[0] + w[i] * v2[1]);
  const lost = sum(t2.map(t => t * t)) / (n - 1);
  const sCols = [...cCols, { label: 'PC1', values: t1, fmt: v => fmt(v, 2) }, { label: 'PC2', values: t2, fmt: v => fmt(v, 2) }];
  const end = state({ mean: [mx, my], v, v2, l1, l2, spreads: spreads.slice(), done: true });
  yield {
    title: settled ? `Settled after ${count(it, 'step')}: the first principal component` : `Stopped after ${count(it, 'step')}`,
    body: (settled ? `Multiplying by C no longer turns the arrow, so C only stretches it: v is an <b>eigenvector</b> of C, and the stretch, ${fmt(l1, 4)}, is its <b>eigenvalue</b>. ` : `The arrow is still turning very slowly, because the two directions spread almost equally. `)
      + `This is the <b>first principal component</b>. The second is the direction at right angles to it. Between them they account for all the spread: ${fmt(100 * ratio, 1)}% lies along the first.`,
    math: `PC1 = (${fmt(v[0], 4)}, ${fmt(v[1], 4)})      spread λ1 = <em>${fmt(l1, 4)}</em>\n`
      + `PC2 = (${fmt(v2[0], 4)}, ${fmt(v2[1], 4)})      spread λ2 = <em>${fmt(l2, 4)}</em>\n`
      + `λ1 + λ2 = ${fmt(l1 + l2, 4)} = variance across + variance up = ${fmt(a, 4)} + ${fmt(d, 4)}\n`
      + `share along PC1 = ${fmt(l1, 4)} / ${fmt(total, 4)} = <em>${fmt(100 * ratio, 1)}%</em>`,
    state: end, table: { cols: cCols },
  };
  yield {
    title: `Keep one number per ${ds.thing}: its place along PC1`,
    body: `Drop each dot straight onto the PC1 line. Where it lands is its <b>score</b>: one number in place of two. What is lost is the short distance from each dot to the line, and no other straight line loses less. With ${fmt(100 * ratio, 1)}% of the spread along PC1, the one number keeps ${ratio > 0.9 ? 'almost all' : ratio > 0.7 ? 'most' : 'only part'} of what told the ${things} apart.`,
    math: `score of row 1 = ${par(u[0], 3)} × ${par(v[0], 4)} + ${par(w[0], 3)} × ${par(v[1], 4)} = <em>${fmt(t1[0], 3)}</em>\n`
      + `left over (distance to the line) for row 1 = ${fmt(t2[0], 3)}\n`
      + `average squared leftover = (${psq(t2[0])} + ${psq(t2[1])} + …) / ${n - 1} = <em>${fmt(lost, 4)}</em> = λ2`,
    state: { ...end, project: true }, table: { cols: sCols, col: null },
    result: { state: settled ? 'settled' : 'unsettled', iters: it, mean: [mx, my], sd: [sx, sy], cov: [a, b, d], v, l1, l2, ratio, scores: t1 },
  };
}
const psq = x => (x < 0 ? `(${fmt(x, 3)})²` : `${fmt(x, 3)}²`);

/** Where a row lands on the PC1 line: its score along PC1, taken in the centred (perhaps rescaled) space, then put back in the table's units. */
const foot = (st, x, y) => {
  const [mx, my] = st.mean, [sx, sy] = st.scale, t = ((x - mx) / sx) * st.v[0] + ((y - my) / sy) * st.v[1];
  return [mx + t * st.v[0] * sx, my + t * st.v[1] * sy];
};

function draw(p, st, c) {
  const k = c.kit, T = k.theme, cx = c.set.fx, cy = c.set.fy;
  const pts = c.rows.map(r => [r[cx], r[cy]]), tc = c.ds.cols.find(col => col.target && col.type === 'cat');
  const label = r => (tc ? tc.values.indexOf(r[tc.key]) : 0);
  if (st.mean && st.v) {
    const [mx, my] = st.mean, [sx, sy] = st.scale;
    // a direction in the centred (perhaps rescaled) space, back in the table's units
    const dir = v => [v[0] * sx, v[1] * sy];
    const lineThrough = (v, o) => { const q = dir(v); p.abc(q[1], -q[0], -(q[1] * mx - q[0] * my), o); };
    st.trail.forEach((v, i) => lineThrough(v, { color: k.alpha(T.c('--ink'), 0.06 + 0.1 * (i + 1) / st.trail.length), width: 1.5 }));
    if (st.project) pts.forEach(([x, y]) => { const f = foot(st, x, y); p.line(x, y, f[0], f[1], { color: k.alpha(T.series(1), 0.8), width: 1.5 }); });
    if (st.v2) lineThrough(st.v2, { color: T.c('--ink-muted'), width: 1.5, dash: [5, 4] });
    lineThrough(st.v, { color: T.c('--ink'), width: st.done ? 2.5 : 2 });
    const arrow = (v, len, name) => { const q = dir(v), e = [mx + len * q[0], my + len * q[1]]; p.arrow(mx, my, e[0], e[1], { color: T.c('--gilt-ink'), width: 3, head: 11 }); p.text(e[0], e[1], name, { dx: 8, dy: -10, size: 12, weight: 760, bg: true }); };
    arrow(st.v, st.done ? 2 * Math.sqrt(st.l1) : 1.5, st.done ? 'PC1' : 'v');
    if (st.v2) arrow(st.v2, 2 * Math.sqrt(Math.max(st.l2, 0)), 'PC2');
  }
  if (st.project) pts.forEach(([x, y], i) => { const f = foot(st, x, y); p.dot(f[0], f[1], { r: 3, color: T.series(Math.max(0, label(c.rows[i]))), ring: false }); });
  p.dots(c.rows.map(r => ({ x: r[cx], y: r[cy], label: Math.max(0, label(r)) })), { r: 5, alpha: st.project ? 0.55 : 1 });
  if (st.mean) p.dot(st.mean[0], st.mean[1], { shape: 'plus', r: 8, color: T.c('--gilt'), ringColor: T.c('--ink') });
  if (st.spreads && st.spreads.length > 1 && !st.project) {
    // the spread along the arrow after each step: it only ever grows
    const r = p.rect, w = Math.min(170, Math.max(150, r.W * 0.34)), h = 74, x = r.L + r.W - w - 8, y = r.T + r.H - h - 8, g = p.g, vals = st.spreads;
    g.fillStyle = k.alpha(T.c('--plot-ground'), 0.9); g.fillRect(x, y, w, h); g.strokeStyle = T.c('--ink-faint'); g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w, h);
    g.font = `700 10.5px ${T.c('--font-sans')}`; g.fillStyle = T.c('--ink-muted'); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('spread along v', x + 7, y + 10);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1, X = i => x + 8 + (w - 16) * i / (vals.length - 1), Y = v => y + h - 8 - (h - 30) * (v - lo) / span;
    g.beginPath(); vals.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.strokeStyle = T.c('--gilt-ink'); g.lineWidth = 2; g.stroke();
  }
}

export default {
  id: 'pca', name: 'Principal component analysis', speed: 2,
  datasets: { iris: true, housing: true, tennis: 'PCA measures spread along directions in space, which needs numbers, and the tennis table holds only words.' },
  settings: ds => [
    { key: 'fx', type: 'select', label: 'measurement across', options: numCols(ds).map(c => [c.key, c.label]), value: ds.id === 'housing' ? 'size' : 'pl' },
    { key: 'fy', type: 'select', label: 'measurement up', options: numCols(ds).map(c => [c.key, c.label]), value: ds.id === 'housing' ? 'price' : 'pw' },
    { key: 'scale', type: 'check', label: 'rescale each column to spread 1 first', value: ds.id === 'housing' },
  ],
  plot(ds, set) {
    const cx = ds.cols.find(c => c.key === set.fx), cy = ds.cols.find(c => c.key === set.fy);
    return { key: set.fx + '|' + set.fy, opts: { x: cx.view, y: cy.view, equal: ds.id === 'iris', xLabel: cx.label + unitOf(cx), yLabel: cy.label + unitOf(cy), title: 'the rows and the direction of widest spread' } };
  },
  run, draw,
  handles: (step, c) => c.rows.map((r, i) => ({ x: r[c.set.fx], y: r[c.set.fy], row: i })),
  drop: (h, at, c) => ({ row: h.row, patch: { [c.set.fx]: at.x, [c.set.fy]: at.y } }),
  hint: 'Drag any dot to change that row, and watch the direction swing.',
  tries: [
    { title: 'Two columns that move together', text: 'Petal length and petal width rise together, so one direction holds almost all the spread.', ds: 'iris', set: { fx: 'pl', fy: 'pw', scale: false }, end: true },
    { title: 'Two columns that do not', text: 'Sepal width hardly follows sepal length. The spread is shared between the two directions, and power iteration takes longer to decide.', ds: 'iris', set: { fx: 'sl', fy: 'sw', scale: false }, run: true },
    { title: 'Forget to rescale', text: 'Size is counted in thousands of square feet, age in years. Without rescaling, PC1 is simply “size”, because size has the biggest numbers.', ds: 'housing', set: { fx: 'size', fy: 'age', scale: false }, end: true },
    { title: 'Rescale, and age matters again', text: 'The same two columns on equal footing: now the direction shows how size and age trade off.', ds: 'housing', set: { fx: 'size', fy: 'age', scale: true }, end: true },
  ],
  notes: [
    ['What it is doing', 'It finds the straight line through the middle of the cloud along which the rows are most spread out. Describing each row by its place along that line keeps as much of the difference between rows as any single number can.'],
    ['What a step does', 'The covariance matrix turns any direction toward the direction of widest spread. Power iteration multiplies by it again and again, rescaling each time, until the arrow stops turning. The corner chart is the spread along the arrow: it climbs to its largest value and stays.'],
    ['Where it goes wrong', 'It only finds straight directions. It is ruled by the biggest numbers, so columns in different units must be rescaled first. And “most spread” is not the same as “most useful”: a direction that separates two classes can have little spread.'],
  ],
};
