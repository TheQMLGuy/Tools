// Naive Bayes: score each class by (how common it is) × (how often each observed value turns up in that class),
// then compare the scores. On the tennis table the "how often" is a count; on the flowers it is a bell curve.
import { fmt, val, pct, count, mean, variance, sum, range, argmax, axes, axisSettings, scatterPlot, scatterHandles, scatterDrop } from '../core.js';
import { features, target } from '../datasets.js';
import { txt } from '../draw.js';

/* ---------- words: count how often each value appears in each class ---------- */
function* runWords({ ds, rows, set }) {
  const tc = target(ds), classes = tc.values, feats = features(ds), n = rows.length, all = range(n), a = set.smooth ? 1 : 0;
  const q = Object.fromEntries(feats.map(f => [f.key, set['q_' + f.key]]));
  const inClass = classes.map(c => all.filter(i => rows[i][tc.key] === c)), nc = inClass.map(ix => ix.length);
  const prior = nc.map(v => v / n);
  // one factor per class and column: { num, den, p }
  const factor = (ci, f) => { const hit = inClass[ci].filter(i => rows[i][f.key] === q[f.key]).length, num = hit + a, den = nc[ci] + a * f.values.length; return { hit, num, den, p: den ? num / den : 0 }; };
  const grid = classes.map((c, ci) => [{ num: nc[ci], den: n, p: prior[ci] }, ...feats.map(f => factor(ci, f))]);
  const heads = ['how common', ...feats.map(f => `${f.label} = ${q[f.key]}`)];
  const state = (cols, extra = {}) => ({ kind: 'words', heads, grid, cols, classes, ...extra });
  const day = feats.map(f => q[f.key]).join(', ');

  yield {
    title: `A new day: ${day}. Will tennis be played?`,
    body: `<b>Naive Bayes</b> answers by asking, for each possible answer, how well the new day fits the days that had that answer. It treats every column as a separate clue, which is the “naive” part.`,
    state: state(0), table: {},
  };
  yield {
    title: 'How common is each answer?',
    body: `Before looking at the weather at all: of the ${count(n, 'day')} in the table, how many ended each way? This starting share is called the <b>prior</b>.`,
    math: classes.map((c, ci) => `P(${c}) = ${nc[ci]}/${n} = <em>${fmt(prior[ci])}</em>`).join('\n'),
    state: state(1), table: {},
  };
  for (let j = 0; j < feats.length; j++) {
    const f = feats[j], fs = classes.map((c, ci) => grid[ci][j + 1]), zero = classes.filter((c, ci) => fs[ci].p === 0);
    yield {
      title: `Clue ${j + 1}: ${f.label} = ${q[f.key]}`,
      body: `Take the days that ended in each answer, and count how many of them had ${f.label} = ${q[f.key]}.`
        + (a ? ` One is added to every count, and the number of possible values (${f.values.length}) to the total, so that nothing is ever exactly zero.` : '')
        + (zero.length ? ` It never happened on a <b>${zero.join(' or ')}</b> day. A zero here will wipe out that answer’s whole score, whatever the other clues say.` : ''),
      math: classes.map((c, ci) => a
        ? `P(${q[f.key]} | ${c}) = (${fs[ci].hit} + 1)/(${nc[ci]} + ${f.values.length}) = ${fs[ci].num}/${fs[ci].den} = <em>${fmt(fs[ci].p)}</em>`
        : `P(${q[f.key]} | ${c}) = ${fs[ci].num}/${fs[ci].den} = <em>${fmt(fs[ci].p)}</em>   (${fs[ci].hit} of the ${nc[ci]} ${c} days)`).join('\n'),
      state: state(j + 2, { focus: j + 1 }), table: { col: f.key, hl: all.filter(i => rows[i][f.key] === q[f.key]) },
    };
  }
  const score = grid.map(r => r.reduce((s, c) => s * c.p, 1));
  for (let ci = 0; ci < classes.length; ci++) yield {
    title: `Multiply the clues for ${classes[ci]}`,
    body: ci === 0 ? `The score for an answer is its prior times every clue. Multiplying is what treating the clues as independent means.` : `The same product for the other answer.`,
    math: `score(${classes[ci]}) = ${grid[ci].map(c => `${c.num}/${c.den}`).join(' × ')} = <em>${fmt(score[ci], 4)}</em>`,
    state: state(feats.length + 1, { score: score.slice(0, ci + 1), focusRow: ci }), table: { hl: inClass[ci], dim: all.filter(i => !inClass[ci].includes(i)) },
  };
  const total = sum(score), post = score.map(s => (total > 0 ? s / total : 0)), pred = argmax(score);
  yield total > 0 ? {
    title: `The answer: ${classes[pred]}, with probability ${pct(post[pred])}`,
    body: `The scores are not probabilities yet: they do not add up to 1. Divide each by their sum and they do. The larger share wins.`,
    math: classes.map((c, ci) => `P(${c} | day) = ${fmt(score[ci], 4)} / (${score.map(s => fmt(s, 4)).join(' + ')}) = <em>${fmt(post[ci])}</em>`).join('\n'),
    state: state(feats.length + 1, { score, post, pred }), table: {},
    result: { pred: classes[pred], score, post },
  } : {
    title: 'Every score is zero: no answer',
    body: `Each answer has at least one clue that never occurred with it, so both products are zero and there is nothing to compare. Tick <b>add one to every count</b> to give unseen combinations a small chance instead of none.`,
    math: classes.map((c, ci) => `score(${c}) = ${fmt(score[ci], 4)}`).join('\n'),
    state: state(feats.length + 1, { score, post }), table: {},
    result: { pred: null, score, post },
  };
}

function drawWords(p, st, c) {
  const k = c.kit, T = k.theme, g = p.g, nCols = st.heads.length, left = 58, top = 62, right = 150;
  const cw = (p.w - left - right - 8) / nCols, rh = (p.h - top - 16) / st.classes.length, barH = rh - 46;
  st.heads.forEach((h, j) => {
    if (j >= st.cols) return;
    const [a, b] = h.split(' = ');
    txt(p, k, a, left + j * cw + cw / 2, top - 22, { size: 10.5, align: 'center', color: T.c('--ink-muted'), max: cw - 4 });
    if (b) txt(p, k, b, left + j * cw + cw / 2, top - 9, { size: 11.5, weight: 720, align: 'center', max: cw - 4 });
    if (j === st.focus) { g.strokeStyle = T.c('--gilt'); g.lineWidth = 2; g.strokeRect(left + j * cw + 2, top - 32, cw - 4, p.h - top + 22); }
  });
  st.classes.forEach((name, ci) => {
    const y0 = top + ci * rh, base = y0 + 8 + barH, col = T.series(ci);
    g.fillStyle = col; g.fillRect(12, y0 + rh / 2 - 6, 11, 11);
    txt(p, k, name, 28, y0 + rh / 2, { size: 13, weight: 720 });
    st.grid[ci].forEach((cell, j) => {
      if (j >= st.cols) return;
      const x = left + j * cw + cw * 0.22, w = cw * 0.56, h = cell.p * barH;
      g.fillStyle = T.c('--plot-grid'); g.fillRect(x, y0 + 8, w, barH);
      g.fillStyle = col; g.fillRect(x, base - Math.max(h, cell.p > 0 ? 1.5 : 0), w, Math.max(h, cell.p > 0 ? 1.5 : 0));
      txt(p, k, `${cell.num}/${cell.den}`, x + w / 2, base + 11, { size: 11.5, mono: true, align: 'center' });
      txt(p, k, fmt(cell.p, 2), x + w / 2, base + 25, { size: 10.5, mono: true, align: 'center', color: T.c('--ink-muted') });
      if (j > 0) txt(p, k, '×', left + j * cw, y0 + 8 + barH / 2, { size: 13, align: 'center', color: T.c('--ink-faint') });
    });
    if (st.score && ci < st.score.length) {
      const x = p.w - right + 6;
      txt(p, k, '=', x, y0 + 8 + barH / 2, { size: 13, color: T.c('--ink-faint') });
      txt(p, k, fmt(st.score[ci], 4), x + 16, y0 + 8 + barH / 2 - (st.post ? 12 : 0), { size: 14, mono: true, weight: 700 });
      if (st.post) {
        const bw = right - 36;
        g.fillStyle = T.c('--plot-grid'); g.fillRect(x + 16, y0 + 8 + barH / 2 + 2, bw, 12);
        g.fillStyle = col; g.fillRect(x + 16, y0 + 8 + barH / 2 + 2, bw * st.post[ci], 12);
        txt(p, k, pct(st.post[ci]), x + 16, y0 + 8 + barH / 2 + 27, { size: 13, weight: ci === st.pred ? 800 : 600, color: ci === st.pred ? T.c('--gilt-ink') : T.c('--ink') });
      }
    }
  });
  if (st.score) txt(p, k, st.post ? 'score, and share of the total' : 'score', p.w - right + 6, top - 9, { size: 10.5, color: T.c('--ink-muted') });
}

/* ---------- numbers: a bell curve per class and measurement ---------- */
const FLOOR = 1e-4;
const bell = (x, m, v) => Math.exp(-((x - m) ** 2) / (2 * v)) / Math.sqrt(2 * Math.PI * v);
/** Mean and variance (dividing by n) of each of two columns, for the rows of one class. */
export function classStats(pts) {
  return { n: pts.length, mean: [0, 1].map(d => mean(pts.map(p => p[d]))), raw: [0, 1].map(d => variance(pts.map(p => p[d]))), get var() { return this.raw.map(v => Math.max(v, FLOOR)); } };
}
/** Posterior over classes for a point, from per-class stats and priors (worked in logs so that tiny scores do not vanish). */
export function gaussPosterior(stats, priors, q) {
  const logBell = (x, m, v) => -((x - m) ** 2) / (2 * v) - 0.5 * Math.log(2 * Math.PI * v);
  const logs = stats.map((s, i) => (s && priors[i] > 0 ? Math.log(priors[i]) + logBell(q[0], s.mean[0], s.var[0]) + logBell(q[1], s.mean[1], s.var[1]) : -Infinity));
  const top = Math.max(...logs), e = logs.map(l => (l === -Infinity ? 0 : Math.exp(l - top))), tot = sum(e);
  return { post: e.map(v => v / tot), pred: argmax(logs) };
}

function* runNumbers({ ds, rows, set }) {
  const tc = target(ds), classes = tc.values, { cx, cy, xy } = axes(ds, set), n = rows.length, all = range(n);
  const q = [set.q[cx.key], set.q[cy.key]], names = [cx.label, cy.label];
  const inClass = classes.map(c => all.filter(i => rows[i][tc.key] === c)), prior = inClass.map(ix => ix.length / n);
  const live = range(classes.length).filter(ci => inClass[ci].length > 0);
  const stats = classes.map((c, ci) => (inClass[ci].length ? classStats(inClass[ci].map(i => xy(rows[i]))) : null));
  const state = (shown, extra = {}) => ({ kind: 'numbers', q, stats: stats.map((s, ci) => (s && shown.includes(ci) ? { mean: s.mean, var: s.var } : null)), ...extra });

  yield {
    title: 'A new flower: which species is it?',
    body: `The gold diamond has ${cx.label} <b>${val(q[0])}</b> and ${cy.label} <b>${val(q[1])}</b>. <b>Naive Bayes</b> asks, for each species, how well those two numbers fit the flowers of that species, treating each measurement as a separate clue.`,
    state: state([]), table: {},
  };
  yield {
    title: 'How common is each species?',
    body: `Before any measuring: what share of the table is each species? This is the <b>prior</b>.`,
    math: classes.map((c, ci) => `P(${c}) = ${inClass[ci].length}/${n} = <em>${fmt(prior[ci])}</em>`).join('\n'),
    state: state([]), table: {},
  };
  const shown = [];
  for (const ci of live) {
    const s = stats[ci], ix = inClass[ci], floored = s.raw.some(v => v < FLOOR);
    shown.push(ci);
    yield {
      title: `Describe ${classes[ci]} with two bell curves`,
      body: (shown.length === 1 ? `A number is never repeated exactly, so counting matches does not work. Instead each measurement of each species is summed up by a bell curve: its <b>mean</b> (the centre) and its <b>variance</b> (the average squared distance from the centre). ` : '')
        + `The ovals mark one and two standard deviations around the centre of ${classes[ci]}.` + (floored ? ` One measurement has no spread at all here, so a tiny variance (${FLOOR}) is used to keep the bell from being infinitely thin.` : ''),
      math: [0, 1].map(d => `${names[d].padEnd(12)} mean = (${ix.slice(0, 3).map(i => val(xy(rows[i])[d])).join(' + ')}${ix.length > 3 ? ' + …' : ''}) / ${ix.length} = <em>${fmt(s.mean[d])}</em>   variance = mean of (value − ${fmt(s.mean[d])})² = <em>${fmt(s.raw[d], 4)}</em>`).join('\n'),
      state: state(shown.slice(), { focus: ci }), table: { hl: ix, dim: all.filter(i => !ix.includes(i)) },
    };
  }
  const like = classes.map((c, ci) => (stats[ci] ? [0, 1].map(d => bell(q[d], stats[ci].mean[d], stats[ci].var[d])) : [0, 0]));
  const score = classes.map((c, ci) => prior[ci] * like[ci][0] * like[ci][1]), done = [];
  for (const ci of live) {
    const s = stats[ci];
    done.push(ci);
    yield {
      title: `How well does the new flower fit ${classes[ci]}?`,
      body: (done.length === 1 ? `Read the height of each bell curve at the new flower’s value: tall near the centre, almost nothing far out in the tail. ` : '') + `Then multiply: prior × fit of ${cx.label} × fit of ${cy.label}.`,
      math: [0, 1].map(d => `fit of ${names[d]} = e^(−(${val(q[d])} − ${fmt(s.mean[d])})² / (2 × ${fmt(s.var[d], 4)})) / √(2π × ${fmt(s.var[d], 4)}) = <em>${fmt(like[ci][d])}</em>`).join('\n')
        + `\nscore(${classes[ci]}) = ${fmt(prior[ci])} × ${fmt(like[ci][0])} × ${fmt(like[ci][1])} = <em>${fmt(score[ci])}</em>`,
      state: state(shown.slice(), { focus: ci, link: ci }), table: { hl: inClass[ci], dim: all.filter(i => !inClass[ci].includes(i)) },
    };
  }
  const { post, pred } = gaussPosterior(stats, prior, q);
  yield {
    title: `The answer: ${classes[pred]}, with probability ${pct(post[pred])}`,
    body: `Divide each score by the sum of the scores so that they add up to 1. The shading shows which species would win at every other spot on the picture. Click anywhere to move the new flower.`,
    math: live.map(ci => `P(${classes[ci]} | flower) = ${fmt(score[ci])} / ${fmt(sum(score))} = <em>${fmt(post[ci])}</em>`).join('\n'),
    state: state(shown.slice(), { pred, regions: true, prior }), table: {},
    result: { pred: classes[pred], post, score, stats: stats.map(s => s && { mean: s.mean, var: s.var }) },
  };
}

function drawNumbers(p, st, c) {
  const k = c.kit, T = k.theme, g = p.g, tc = target(c.ds), { xy } = axes(c.ds, c.set);
  if (st.regions) p.regions((x, y) => gaussPosterior(st.stats, st.prior, [x, y]).pred, { res: 7 });
  st.stats.forEach((s, ci) => {
    if (!s) return;
    const [X, Y] = p.px(s.mean[0], s.mean[1]);
    for (const m of [2, 1]) {
      g.beginPath(); g.ellipse(X, Y, Math.sqrt(s.var[0]) * m * p.sx, Math.sqrt(s.var[1]) * m * p.sy, 0, 0, Math.PI * 2);
      g.fillStyle = k.alpha(T.series(ci), m === 1 ? 0.16 : 0.08); g.fill();
      g.strokeStyle = k.alpha(T.series(ci), ci === st.focus ? 1 : 0.6); g.lineWidth = ci === st.focus ? 2.5 : 1.2; g.stroke();
    }
    p.dot(s.mean[0], s.mean[1], { shape: 'plus', r: 6, color: T.series(ci), ringColor: T.c('--ink') });
  });
  if (st.link !== undefined && st.stats[st.link]) p.line(st.q[0], st.q[1], st.stats[st.link].mean[0], st.stats[st.link].mean[1], { color: T.c('--gilt-ink'), width: 2, dash: [5, 4] });
  p.dots(c.rows.map(r => ({ x: xy(r)[0], y: xy(r)[1], label: tc.values.indexOf(r[tc.key]) })), { r: 5 });
  p.dot(st.q[0], st.q[1], { shape: 'diamond', r: 8, color: st.pred === undefined ? T.c('--gilt') : T.series(st.pred), ringColor: T.c('--ink') });
}

export default {
  id: 'naive-bayes', name: 'Naive Bayes', speed: 1.2,
  datasets: { tennis: true, iris: true, housing: 'Naive Bayes picks a class, and the housing table has a price to predict, not a class.' },
  settings: ds => (ds.id === 'tennis'
    ? [
      ...features(ds).map((f, j) => ({ key: 'q_' + f.key, type: 'seg', label: `the new day: ${f.label}`, options: f.values.map(v => [v, v]), value: ['Sunny', 'Cool', 'High', 'Strong'][j] })),
      { key: 'smooth', type: 'check', label: 'add one to every count', value: false },
    ]
    : [...axisSettings(ds, 'pl', 'pw'), { key: 'q', type: 'hidden', value: { sl: 6.0, sw: 2.9, pl: 5.0, pw: 1.6 } }]),
  plot: (ds, set) => (ds.id === 'tennis' ? { key: 'bars', opts: { axes: false, grid: false, title: 'the clues, one column each' } } : scatterPlot(ds, set, 'the flowers, their bell curves and the new one', false)),
  run: ctx => (ctx.ds.id === 'tennis' ? runWords(ctx) : runNumbers(ctx)),
  draw: (p, st, c) => (st.kind === 'words' ? drawWords(p, st, c) : drawNumbers(p, st, c)),
  handles: (step, c) => (c.ds.id === 'tennis' ? [] : [{ x: c.set.q[c.set.fx], y: c.set.q[c.set.fy], query: true }, ...scatterHandles(c.rows, c.ds, c.set)]),
  drop: (h, at, c) => (h.query ? { set: { q: { ...c.set.q, [c.set.fx]: at.x, [c.set.fy]: at.y } } } : scatterDrop(h, at, c.set)),
  click: (at, c) => (c.ds.id === 'tennis' ? null : { q: { ...c.set.q, [c.set.fx]: at.x, [c.set.fy]: at.y } }),
  hint: ds => (ds.id === 'tennis' ? 'Choose the new day on the right. Click a cell in the table to change it.' : 'Click the picture to move the new flower. Drag any dot to change that row.'),
  tries: [
    { title: 'One zero wipes out an answer', text: 'On an overcast day tennis was always played. Ask about an overcast day and the score for No is exactly zero.', ds: 'tennis', set: { q_outlook: 'Overcast', q_temp: 'Cool', q_humidity: 'High', q_wind: 'Strong', smooth: false }, run: true },
    { title: 'Add one to every count', text: 'The same overcast day with smoothing: No becomes unlikely, not impossible.', ds: 'tennis', set: { q_outlook: 'Overcast', q_temp: 'Cool', q_humidity: 'High', q_wind: 'Strong', smooth: true }, run: true },
    { title: 'The textbook day', text: 'Sunny, cool, humid and windy: the example worked in most textbooks. The answer is No at about 80%.', ds: 'tennis', set: { q_outlook: 'Sunny', q_temp: 'Cool', q_humidity: 'High', q_wind: 'Strong', smooth: false }, end: true },
    { title: 'Numbers instead of words', text: 'On the iris table each clue is the height of a bell curve at the new flower’s measurement.', ds: 'iris', run: true },
  ],
  notes: [
    ['What it is doing', 'For each possible answer it multiplies a chain of fractions: how common the answer is, then, for each column, how often the new row’s value appears among rows with that answer. The answer with the largest product wins.'],
    ['Why it is called naive', 'Multiplying the clues together assumes they do not influence each other: that knowing the outlook tells you nothing about the humidity once you know the answer. That is rarely true, yet the method often picks the right answer anyway, because it only has to rank the answers, not price them exactly.'],
    ['Where it goes wrong', 'A value never seen with an answer gives a factor of zero, and a zero wipes out everything it is multiplied with. Adding one to every count fixes that. With numbers, it assumes each measurement follows a bell curve within each class, and it is wrong to the extent that they do not.'],
  ],
};
