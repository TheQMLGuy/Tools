// Linear regression by gradient descent on one column. The model is ŷ = w·z + b, where z is the column
// rescaled to mean 0 and spread 1 (or the raw column, to see why that step matters). The loss is the mean squared error.
import { fmt, sig, psig, val, count, cap, mean, sd, sum, range } from '../core.js';
import { target } from '../datasets.js';
import { inset, note } from '../draw.js';

const MAX_STEPS = 120;
// The column to predict: the table's own number to predict if it has one (price), otherwise petal width.
const yColumn = ds => (target(ds).type === 'num' ? target(ds) : ds.cols.find(c => c.key === 'pw'));
const xColumns = ds => ds.cols.filter(c => c.type === 'num' && c !== yColumn(ds));

/** Least squares solved exactly (the normal equations for one column). */
export function exactLine(x, y) {
  const mx = mean(x), my = mean(y), sxx = sum(x.map(v => (v - mx) ** 2)), sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  const slope = sxx > 0 ? sxy / sxx : 0;
  return { slope, icpt: my - slope * mx };
}

function* run({ ds, rows, set }) {
  const xc = ds.cols.find(c => c.key === set.fx), yc = yColumn(ds), n = rows.length, all = range(n);
  const x = rows.map(r => r[xc.key]), y = rows.map(r => r[yc.key]);
  const mx = mean(x), sx = sd(x), my = mean(y), sy = sd(y), lr = set.rate, scaled = set.rescale;
  const state = (extra = {}) => ({ line: null, trail: [], losses: [], ...extra });

  yield {
    title: `${cap(count(n, ds.thing))}: predict ${yc.label} from ${xc.label}`,
    body: `Each dot is one row of the table. <b>Linear regression</b> looks for the straight line that misses the dots by as little as possible, and <b>gradient descent</b> finds it by starting with a bad line and improving it a little at a time.`,
    state: state(), table: {},
  };
  if (sx < 1e-12) {
    yield { title: 'Every row has the same ' + xc.label, body: `A line needs at least two different values of ${xc.label} to have a slope. Change a cell in that column.`, state: state(), table: { col: xc.key }, result: { state: 'flat' } };
    return;
  }

  const z = scaled ? x.map(v => (v - mx) / sx) : x.slice();
  const zName = scaled ? 'z' : xc.label, zCol = scaled ? [{ label: 'z', values: z, fmt: v => fmt(v, 3) }] : [];
  // back from (w, b) on z to a slope and an intercept in the table's own units
  const raw = (w, b) => (scaled ? { slope: w / sx, icpt: b - w * mx / sx } : { slope: w, icpt: b });
  const loss = (w, b) => mean(z.map((v, i) => (w * v + b - y[i]) ** 2));
  // the largest rate that still settles: 2 / (largest curvature of the loss bowl), from the matrix 2·[[mean z², mean z], [mean z, 1]]
  const a = mean(z.map(v => v * v)), mz = mean(z), limit = 1 / ((a + 1) / 2 + Math.sqrt(((a - 1) / 2) ** 2 + mz * mz));

  if (scaled) yield {
    title: `Rescale ${xc.label} first`,
    body: `${cap(xc.label)} runs from ${val(Math.min(...x))} to ${val(Math.max(...x))}, far from the size of the numbers gradient descent works well with. So each value is replaced by its distance from the average, counted in standard deviations. The line is fitted on this new column <b>z</b> and converted back at the end.`,
    math: `mean = (${x.slice(0, 3).map(val).join(' + ')} + …) / ${n} = ${sig(mx)}\nsd   = √(mean of (${xc.label} − mean)²) = ${sig(sx)}\nz₁   = (${val(x[0])} − ${sig(mx)}) / ${sig(sx)} = <em>${fmt(z[0])}</em>`,
    state: state(), table: { cols: zCol, col: xc.key },
  };

  let w = 0, b = 0, L = loss(0, 0);
  const trail = [], losses = [L], L0 = L;
  const cols = (wv, bv) => [...zCol, { label: 'ŷ', values: z.map(v => wv * v + bv), fmt: sig }, { label: 'ŷ − y', values: z.map((v, i) => wv * v + bv - y[i]), fmt: sig }];
  yield {
    title: 'Start with a flat line at zero',
    body: `The line is ŷ = w·${zName} + b, and both numbers start at 0, so it predicts 0 for every ${ds.thing}. The <b>loss</b> is the average of the squared misses: the number gradient descent will push down.` + (scaled ? '' : ` The ${xc.label} column is used as it is, without rescaling.`),
    math: `w = 0, b = 0\nloss = mean((ŷ − y)²) = (${psig(-y[0])}² + ${psig(-y[1])}² + …) / ${n} = <em>${sig(L)}</em>`,
    state: state({ line: raw(0, 0), losses: [L] }), table: { cols: cols(0, 0) },
  };

  let outcome = 'unsettled', it = 0;
  while (it < MAX_STEPS) {
    const err = z.map((v, i) => w * v + b - y[i]);
    const gw = 2 * mean(err.map((e, i) => e * z[i])), gb = 2 * mean(err), w0 = w, b0 = b, before = L;
    if (Math.max(Math.abs(gw), Math.abs(gb)) < 2e-5 * (sy || 1)) { outcome = 'settled'; break; }
    it++;
    trail.push(raw(w, b)); if (trail.length > 10) trail.shift();
    w = w0 - lr * gw; b = b0 - lr * gb; L = loss(w, b); losses.push(L);
    const math =
      `ŷ₁ = ${sig(w0)} × ${psig(z[0])} + ${psig(b0)} = ${sig(w0 * z[0] + b0)}      miss₁ = ŷ₁ − y₁ = ${sig(err[0])}\n` +
      `∂loss/∂w = 2·mean(miss × ${zName}) = <em>${sig(gw)}</em>      ∂loss/∂b = 2·mean(miss) = <em>${sig(gb)}</em>\n` +
      `w ← ${sig(w0)} − ${fmt(lr, 2)} × ${psig(gw)} = <em>${sig(w)}</em>\n` +
      `b ← ${sig(b0)} − ${fmt(lr, 2)} × ${psig(gb)} = <em>${sig(b)}</em>\n` +
      `loss ${sig(before)} → <em>${sig(L)}</em>`;
    const st = state({ line: raw(w, b), trail: trail.slice(), losses: losses.slice() }), tbl = { cols: cols(w, b) };
    if (!Number.isFinite(L) || L > 1e6 * L0) {
      outcome = 'diverged';
      yield {
        title: 'The loss ran away',
        body: `Each step jumped clear across the valley of the loss and landed higher up the far side than where it began. With this column the largest rate that still settles is <b>${limit < 0.01 ? fmt(limit) : fmt(limit, 2)}</b>; the rate here is <b>${fmt(lr, 2)}</b>.` + (scaled ? ' Lower the rate.' : ' Rescaling the column first makes the valley round, and ordinary rates work again.'),
        math, state: st, table: tbl, result: { state: outcome, iters: it },
      };
      return;
    }
    const dir = (g, name) => (Math.abs(g) < 1e-9 ? `${name} stays` : g < 0 ? `${name} goes up` : `${name} comes down`);
    yield {
      title: L > before * (1 + 1e-12) ? `Step ${it}: overshot, the loss went up` : `Step ${it}: one step downhill`,
      body: it === 1
        ? `The <b>gradient</b> says how the loss would change if each number grew a little. A negative gradient means growing helps. So each number moves against its gradient, by the <b>rate</b> times the gradient.`
        : `Same recipe with the new line: ${dir(gw, 'w')}, ${dir(gb, 'b')}.` + (Math.abs(L - before) < 1e-9 * before && it > 3 ? ' The loss is not moving: at this rate every step lands exactly as far up the other side.' : ''),
      math, state: st, table: tbl,
    };
  }

  const fit = raw(w, b), ex = exactLine(x, y), Lnow = loss(w, b), r2 = sy > 0 ? 1 - Lnow / (sy * sy) : 0;
  const exw = scaled ? ex.slope * sx : ex.slope, exb = scaled ? ex.icpt + ex.slope * mx : ex.icpt, Lbest = loss(exw, exb);
  const eq = l => `${yc.label} = ${fmt(l.slope, Math.abs(l.slope) < 1 ? 4 : 3)} × ${xc.label} ${l.icpt < 0 ? '−' : '+'} ${sig(Math.abs(l.icpt))}`;
  const stEnd = state({ line: fit, trail: [], losses: losses.slice(), done: true }), tblEnd = { cols: cols(w, b) };
  if (outcome === 'settled') yield {
    title: `Settled after ${count(it, 'step')}`,
    body: `Both gradients are now as good as zero, so no small change to the line can lower the loss. Converted back to the table’s units the line is <b>${eq(fit)}</b>. Solving for the best line directly, without any steps, gives ${eq(ex)}. The line explains <b>${fmt(100 * r2, 1)}%</b> of the variation in ${yc.label} (R²).`,
    math: (scaled ? `slope     = w / sd = ${sig(w)} / ${sig(sx)} = <em>${fmt(fit.slope, 4)}</em>\nintercept = b − w × mean / sd = ${sig(b)} − ${psig(w)} × ${sig(mx)} / ${sig(sx)} = <em>${sig(fit.icpt)}</em>\n` : `slope = w = <em>${fmt(fit.slope, 4)}</em>      intercept = b = <em>${sig(fit.icpt)}</em>\n`)
      + `loss = ${sig(Lnow)}      R² = 1 − loss / variance of ${yc.label} = 1 − ${sig(Lnow)} / ${sig(sy * sy)} = <em>${fmt(r2)}</em>`,
    state: stEnd, table: tblEnd,
    result: { state: outcome, iters: it, slope: fit.slope, icpt: fit.icpt, exact: ex, r2, loss: Lnow },
  };
  else yield {
    title: `Not settled after ${MAX_STEPS} steps`,
    body: (Math.abs(losses[losses.length - 1] - losses[losses.length - 3]) < 1e-9 * L0
      ? `The line keeps jumping from one side of the valley to the other and the loss has stopped changing: the rate sits exactly on the limit of ${fmt(limit, 2)}.`
      : `The line is still creeping toward the dots. Each step is real progress, but at this rate it takes many of them.`)
      + ` Solving for the best line directly, without any steps, gives <b>${eq(ex)}</b>, with a loss of ${sig(Lbest)}. Gradient descent is at a loss of <b>${sig(Lnow)}</b>.`,
    math: `loss now   = ${sig(Lnow)}\nbest loss  = ${sig(Lbest)}\nstill to go = ${sig(Lnow - Lbest)}`,
    state: stEnd, table: tblEnd,
    result: { state: outcome, iters: it, slope: fit.slope, icpt: fit.icpt, exact: ex, r2, loss: Lnow },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, xc = c.ds.cols.find(col => col.key === c.set.fx), yc = yColumn(c.ds);
  const at = l => v => l.slope * v + l.icpt;
  if (st.line) {
    st.trail.forEach((l, i) => p.fn(at(l), { color: k.alpha(T.c('--ink'), 0.05 + 0.12 * (i + 1) / st.trail.length), width: 1.5 }));
    for (const r of c.rows) p.line(r[xc.key], r[yc.key], r[xc.key], at(st.line)(r[xc.key]), { color: T.series(1), width: 1.5 });
    p.fn(at(st.line), { color: T.c('--ink'), width: 3 });
  }
  p.dots(c.rows.map(r => ({ x: r[xc.key], y: r[yc.key], label: 0 })), { r: 5 });
  inset(p, k, st.losses.map(v => Math.log10(Math.max(v, 1e-12))), 'loss after each step (log)');
  if (c.rows.length === 0) note(p, k, 'No rows.');
}

export default {
  id: 'linear-regression', name: 'Linear regression', speed: 7,
  datasets: { housing: true, iris: true, tennis: 'Linear regression predicts a number from a number, and the tennis table holds only words.' },
  settings: ds => [
    { key: 'fx', type: 'select', label: `predict ${yColumn(ds).label} from`, options: xColumns(ds).map(c => [c.key, c.label]), value: ds.id === 'iris' ? 'pl' : 'size' },
    { key: 'rate', type: 'slider', label: 'learning rate', min: 0.01, max: 1.2, step: 0.01, value: 0.1, format: v => fmt(v, 2), hint: 'how far each step goes' },
    { key: 'rescale', type: 'check', label: 'rescale the column first', value: true },
  ],
  plot(ds, set) {
    const xc = ds.cols.find(c => c.key === set.fx), yc = yColumn(ds);
    return { key: set.fx, opts: { x: xc.view, y: yc.view, xLabel: `${xc.label}${xc.unit ? ` (${xc.unit})` : ''}`, yLabel: `${yc.label} (${yc.unit})`, title: 'the rows and the line' } };
  },
  run, draw,
  handles: (step, c) => c.rows.map((r, i) => ({ x: r[c.set.fx], y: r[yColumn(c.ds).key], row: i })),
  drop: (h, at, c) => ({ row: h.row, patch: { [c.set.fx]: at.x, [yColumn(c.ds).key]: at.y } }),
  tries: [
    { title: 'The perfect step', text: 'On a rescaled column the loss is a round bowl, so a rate of 0.5 lands on the bottom in one step.', set: { rate: 0.5, rescale: true }, run: true },
    { title: 'A step that bounces forever', text: 'At a rate of exactly 1 each step lands as high on the far side as it started.', set: { rate: 1, rescale: true }, run: true },
    { title: 'A step that runs away', text: 'A little past 1 and every step lands higher than the last.', set: { rate: 1.1, rescale: true }, run: true },
    { title: 'Skip the rescaling', text: 'Feed the raw column in. Sizes in the thousands make the gradient enormous and the first step is already lost.', set: { rate: 0.1, rescale: false }, run: true },
  ],
  notes: [
    ['What the line is fitted to', 'Each dot misses the line by some vertical distance, drawn in orange. Square each miss and average them: that is the loss. Squaring makes one big miss cost more than several small ones, which is why a single far-away row can pull the whole line.'],
    ['What a step does', 'The gradient is two numbers: how the loss changes when the slope grows, and how it changes when the height grows. Gradient descent moves both against their gradients. The small chart in the corner is the loss after every step so far.'],
    ['Why the column is rescaled', 'Gradient descent takes one step size for both numbers. If one column is counted in thousands, the loss is a long narrow canyon and no single step size suits both directions. Rescaling to mean 0 and spread 1 makes it a round bowl. Untick the box to watch the canyon win.'],
  ],
};
