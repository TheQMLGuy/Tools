// Logistic regression on one measurement: p(yes) = 1 / (1 + e^−(w·z + b)), fitted by gradient descent on the
// cross-entropy loss. "Yes" is one species; every other flower is a "no".
import { fmt, psig, val, count, cap, mean, sd, range } from '../core.js';
import { target } from '../datasets.js';
import { inset } from '../draw.js';

const MAX_STEPS = 150;
const sigmoid = t => 1 / (1 + Math.exp(-t));
// −ln σ(t), computed so that it stays finite for large |t|
const softplus = t => (t > 30 ? t : Math.log1p(Math.exp(t)));

/** Where each dot sits: at height 0 or 1, with repeated values stacked a little apart so none hides another. */
function places(rows, key, yes, tkey) {
  const seen = new Map();
  return rows.map(r => {
    const y = r[tkey] === yes ? 1 : 0, id = r[key] + '|' + y, k = seen.get(id) || 0;
    seen.set(id, k + 1);
    return { x: r[key], y: y ? 1 - 0.034 * k : 0.034 * k };
  });
}

function* run({ ds, rows, set }) {
  const tc = target(ds), xc = ds.cols.find(c => c.key === set.fx), yes = set.yes, n = rows.length, lr = set.rate;
  const x = rows.map(r => r[xc.key]), y = rows.map(r => (r[tc.key] === yes ? 1 : 0)), nYes = y.filter(Boolean).length;
  const mx = mean(x), sx = sd(x);
  const yCol = { label: `${yes}?`, values: y, fmt: v => (v ? '1' : '0') };
  const state = (extra = {}) => ({ curve: null, losses: [], ...extra });

  yield {
    title: `Is this flower a ${yes}? Answer from its ${xc.label}`,
    body: `Write the answer as a number: <b>1</b> for the ${count(nYes, yes + ' flower', yes + ' flowers')}, <b>0</b> for the other ${n - nYes}. <b>Logistic regression</b> fits an S-shaped curve that turns a measurement into the probability that the answer is 1.`,
    state: state(), table: { cols: [yCol], col: xc.key },
  };
  if (sx < 1e-12 || nYes === 0 || nYes === n) {
    yield {
      title: sx < 1e-12 ? `Every flower has the same ${xc.label}` : `The table has ${nYes ? 'only' : 'no'} ${yes} flowers`,
      body: sx < 1e-12 ? `The curve needs at least two different values of ${xc.label}. Change a cell in that column.` : `There must be some flowers that are ${yes} and some that are not, or there is nothing to tell apart. Change a cell in the species column.`,
      state: state(), table: { cols: [yCol] }, result: { state: 'flat' },
    };
    return;
  }

  const z = x.map(v => (v - mx) / sx), zCol = { label: 'z', values: z, fmt: v => fmt(v, 3) };
  const raw = (w, b) => ({ a: w / sx, c: b - w * mx / sx });
  const probs = (w, b) => z.map(v => sigmoid(w * v + b));
  const loss = (w, b) => mean(z.map((v, i) => softplus((y[i] ? -1 : 1) * (w * v + b))));
  const right = (w, b) => z.filter((v, i) => (w * v + b > 0) === !!y[i]).length;
  const cols = (w, b) => { const p = probs(w, b); return [yCol, zCol, { label: 'p', values: p, fmt: v => fmt(v, 3) }, { label: 'p − y', values: p.map((v, i) => v - y[i]), fmt: v => fmt(v, 3) }]; };

  yield {
    title: `Rescale ${xc.label} first`,
    body: `As with a straight-line fit, gradient descent behaves best when the column is centred on 0 with a spread of 1. Each value becomes its distance from the average in standard deviations, <b>z</b>.`,
    math: `mean = (${x.slice(0, 3).map(val).join(' + ')} + …) / ${n} = ${fmt(mx)}\nsd   = √(mean of (${xc.label} − mean)²) = ${fmt(sx)}\nz₁   = (${val(x[0])} − ${fmt(mx)}) / ${fmt(sx)} = <em>${fmt(z[0])}</em>`,
    state: state(), table: { cols: [yCol, zCol], col: xc.key },
  };

  let w = 0, b = 0, L = loss(0, 0);
  const losses = [L];
  yield {
    title: 'Start knowing nothing: every flower gets 0.5',
    body: `The curve is p = 1 / (1 + e<sup>−(w·z + b)</sup>). With w = 0 and b = 0 it is flat at one half. The <b>loss</b> charges each flower −ln of the probability the curve gave to its true answer, so a confident wrong answer costs a lot.`,
    math: `w = 0, b = 0      p = 1 / (1 + e⁰) = 0.5 for every flower\nloss = mean(−ln p(true answer)) = −ln 0.5 = <em>${fmt(L)}</em>`,
    state: state({ curve: raw(0, 0), losses: [L] }), table: { cols: cols(0, 0) },
  };

  let outcome = 'unsettled', it = 0;
  while (it < MAX_STEPS) {
    const p = probs(w, b), miss = p.map((v, i) => v - y[i]);
    const gw = mean(miss.map((e, i) => e * z[i])), gb = mean(miss), w0 = w, b0 = b, before = L;
    if (Math.max(Math.abs(gw), Math.abs(gb)) < 1e-3) { outcome = 'settled'; break; }
    it++;
    w = w0 - lr * gw; b = b0 - lr * gb; L = loss(w, b); losses.push(L);
    const t1 = w0 * z[0] + b0;
    yield {
      title: L > before + 1e-12 ? `Step ${it}: overshot, the loss went up` : `Step ${it}: bend the curve toward the answers`,
      body: it === 1
        ? `For each flower the miss is p − y: how far the curve’s probability is from the true 0 or 1. The <b>gradient</b> averages those misses (weighted by z for the slope w), and both numbers move against it, by the <b>rate</b> times the gradient.`
        : `Same recipe with the new curve. ${gw < 0 ? 'The curve gets steeper' : 'The curve gets shallower'} (w ${gw < 0 ? 'up' : 'down'}) and shifts ${gb < 0 ? 'toward more yes' : 'toward more no'} (b ${gb < 0 ? 'up' : 'down'}).`,
      math:
        `t₁ = w·z₁ + b = ${fmt(w0)} × ${psig(z[0])} + ${psig(b0)} = ${fmt(t1)}      p₁ = 1 / (1 + e^${fmt(-t1)}) = ${fmt(p[0])}      miss₁ = p₁ − y₁ = ${fmt(miss[0])}\n` +
        `∂loss/∂w = mean(miss × z) = <em>${fmt(gw, 4)}</em>      ∂loss/∂b = mean(miss) = <em>${fmt(gb, 4)}</em>\n` +
        `w ← ${fmt(w0)} − ${fmt(lr, 1)} × ${psig(gw)} = <em>${fmt(w)}</em>\n` +
        `b ← ${fmt(b0)} − ${fmt(lr, 1)} × ${psig(gb)} = <em>${fmt(b)}</em>\n` +
        `loss ${fmt(before, 4)} → <em>${fmt(L, 4)}</em>`,
      state: state({ curve: raw(w, b), losses: losses.slice() }), table: { cols: cols(w, b) },
    };
  }

  const fit = raw(w, b), cut = -fit.c / fit.a, ok = right(w, b), side = fit.a > 0 ? 'above' : 'below', said = z.filter(v => w * v + b > 0).length;
  const p = probs(w, b), gNow = Math.max(Math.abs(mean(p.map((v, i) => (v - y[i]) * z[i]))), Math.abs(mean(p.map((v, i) => v - y[i]))));
  const rising = losses.slice(-7).some((v, i, a) => i > 0 && v > a[i - 1] + 1e-9);
  const why = outcome === 'settled'
    ? `Both gradients are now smaller than 0.001: the curve has stopped moving.`
    : rising
      ? `The loss is jumping up and down instead of falling: the rate of ${fmt(lr, 1)} is too large for this curve. Lower it.`
      : ok === n
        ? `The curve is still getting steeper, and it always will. ${cap(xc.label)} separates the ${yes} flowers perfectly, so a steeper curve is always a little better and there is no best one. Libraries stop this by charging for large weights.`
        : `The curve is still creeping: the loss keeps falling, but slowly, because the classes barely overlap and the best curve is very steep. A larger rate gets there sooner.`;
  yield {
    title: outcome === 'settled' ? `Settled after ${count(it, 'step')}` : `Not settled after ${MAX_STEPS} steps`,
    body: `${why} In centimetres, the curve crosses one half at <b>${fmt(cut, 2)} cm</b>: a flower with ${xc.label} ${side} that is called ${yes}. ` + (said === 0 || said === n ? `Every flower in the table falls on the same side of that cut, so the rule says “${said ? '' : 'not '}${yes}” for all of them and gets <b>${ok} of ${n}</b> right.` : `That rule gets <b>${ok} of ${n}</b> flowers right.`),
    math: `p = 1 / (1 + e^−(a × ${xc.label} + c))\na = w / sd = ${fmt(w)} / ${fmt(sx)} = <em>${fmt(fit.a)}</em>      c = b − w × mean / sd = <em>${fmt(fit.c)}</em>\np = 0.5 where ${xc.label} = −c / a = <em>${fmt(cut, 3)}</em>      loss = ${fmt(L, 4)}`,
    state: state({ curve: fit, losses: losses.slice(), cut, done: true }), table: { cols: cols(w, b), hl: range(n).filter(i => (w * z[i] + b > 0) !== !!y[i]) },
    result: { state: outcome, iters: it, w, b, a: fit.a, c: fit.c, cut, right: ok, loss: L, grad: gNow },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, tc = target(c.ds), pts = places(c.rows, c.set.fx, c.set.yes, tc.key);
  p.line(p.view.x[0], 0.5, p.view.x[1], 0.5, { color: T.c('--ink-faint'), width: 1, dash: [3, 4] });
  if (st.curve) {
    const f = v => sigmoid(st.curve.a * v + st.curve.c);
    pts.forEach(q => p.line(q.x, q.y, q.x, f(q.x), { color: k.alpha(T.series(1), 0.55), width: 1 }));
    p.fn(f, { color: T.c('--ink'), width: 3 });
    if (st.cut !== undefined && Number.isFinite(st.cut)) {
      p.line(st.cut, -1, st.cut, 2, { color: T.c('--gilt-ink'), width: 2, dash: [6, 4] });
      p.text(st.cut, 0.5, `one half at ${fmt(st.cut, 2)}`, { dx: 8, dy: -10, size: 11, color: T.c('--ink'), bg: true });
    }
  }
  p.dots(pts.map((q, i) => ({ ...q, label: tc.values.indexOf(c.rows[i][tc.key]) })), { r: 5 });
  inset(p, k, st.losses, 'loss after each step');
}

export default {
  id: 'logistic-regression', name: 'Logistic regression', speed: 6,
  datasets: {
    iris: true,
    tennis: 'Logistic regression here turns a measured number into a probability, and the tennis table holds only words.',
    housing: 'Logistic regression answers yes or no, and the housing table has a price to predict, not a class.',
  },
  settings: ds => [
    { key: 'yes', type: 'seg', label: 'the question: is it a', options: target(ds).values.map(v => [v, v]), value: 'Virginica' },
    { key: 'fx', type: 'select', label: 'answer from', options: ds.cols.filter(c => c.type === 'num').map(c => [c.key, c.label]), value: 'sl' },
    { key: 'rate', type: 'slider', label: 'learning rate', min: 0.1, max: 12, step: 0.1, value: 2, format: v => fmt(v, 1), hint: 'how far each step goes' },
  ],
  plot(ds, set) {
    const xc = ds.cols.find(c => c.key === set.fx);
    return { key: set.fx, opts: { x: xc.view, y: [-0.12, 1.12], xLabel: `${xc.label} (${xc.unit})`, yLabel: `probability of ${set.yes}`, title: 'the flowers at 0 and 1, and the curve' } };
  },
  run, draw,
  handles: (step, c) => places(c.rows, c.set.fx, c.set.yes, target(c.ds).key).map((q, i) => ({ ...q, row: i })),
  drop: (h, at, c) => ({ row: h.row, patch: { [c.set.fx]: at.x } }),
  tries: [
    { title: 'A class that separates perfectly', text: 'Setosa from petal length: no overlap at all. The curve never stops getting steeper.', set: { yes: 'Setosa', fx: 'pl', rate: 4 }, run: true },
    { title: 'A class in the middle', text: 'Versicolor sits between the other two. One S-curve has one cut, so it cannot fence off the middle.', set: { yes: 'Versicolor', fx: 'pl', rate: 2 }, run: true },
    { title: 'A rate that is too large', text: 'At 12 each step throws the curve past the answer and the loss jumps about.', set: { yes: 'Virginica', fx: 'sl', rate: 12 }, run: true },
    { title: 'A better measurement', text: 'Petal length tells Virginica apart far better than sepal length. The best curve is steep, so it takes about a hundred steps.', set: { yes: 'Virginica', fx: 'pl', rate: 12 }, run: true },
  ],
  notes: [
    ['What the curve means', 'The flowers sit at height 1 if they are the species asked about and at 0 if they are not. The curve is the model’s probability of “yes” at each measurement. The thin orange lines are how far each flower’s probability is from its true answer.'],
    ['What a step does', 'Each step works out the average miss, and the average miss weighted by where the flower sits. It then shifts the curve (b) and steepens or flattens it (w) to shrink those misses. The loss in the corner chart falls as the curve fits.'],
    ['Where it goes wrong', 'A single curve has a single place where it crosses one half, so it can only cut a measurement in two. And when the classes do not overlap at all, there is no best curve: every steeper one fits slightly better, and the weights grow without end.'],
  ],
};
