// k-nearest neighbours: to name a new flower, measure how far it is from every flower in the table,
// keep the k closest, and let them vote.
import { fmt, val, count, range, axes, axisSettings, scatterPlot, scatterHandles, scatterDrop } from '../core.js';
import { target } from '../datasets.js';

/** The class a point gets from its k nearest neighbours. pts: [[x, y]], labels: class indices. A tied vote goes to the tied class with the nearest member. */
export function vote(pts, labels, q, k, nClasses) {
  const order = pts.map((p, i) => [Math.hypot(p[0] - q[0], p[1] - q[1]), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, k);
  const votes = new Array(nClasses).fill(0);
  for (const [, i] of order) votes[labels[i]]++;
  const top = Math.max(...votes), tied = range(nClasses).filter(c => votes[c] === top);
  const pred = tied.length === 1 ? tied[0] : labels[order.find(([, i]) => tied.includes(labels[i]))[1]];
  return { pred, votes, tied: tied.length > 1, nearest: order.map(([, i]) => i), radius: order.length ? order[order.length - 1][0] : 0 };
}

function* run({ ds, rows, set }) {
  const tc = target(ds), classes = tc.values, { cx, cy, xy } = axes(ds, set), n = rows.length, all = range(n);
  const q = [set.q[cx.key], set.q[cy.key]], k = Math.min(set.k, n);
  const pts = rows.map(xy), labels = rows.map(r => classes.indexOf(r[tc.key])), d = pts.map(p => Math.hypot(p[0] - q[0], p[1] - q[1]));
  const state = (extra = {}) => ({ q, lines: [], ...extra });
  const dCol = upTo => ({ label: 'distance', values: d.map((v, i) => (i < upTo ? v : null)), fmt: v => fmt(v, 3) });

  yield {
    title: `A new flower: which species is it?`,
    body: `The gold diamond is a flower nobody has named, with ${cx.label} <b>${val(q[0])}</b> and ${cy.label} <b>${val(q[1])}</b>. <b>k-nearest neighbours</b> keeps the whole table as its memory and answers by looking up the flowers most like the new one.`,
    state: state(), table: {},
  };
  const shown = Math.min(3, n);
  for (let i = 0; i < shown; i++) {
    const p = pts[i], dx = q[0] - p[0], dy = q[1] - p[1];
    yield {
      title: `How far is it from flower ${i + 1}?`,
      body: i === 0
        ? `“Like” means close on the picture. The straight-line distance comes from Pythagoras: square the difference in each measurement, add, take the root.`
        : `The same sum for the next row.`,
      math: `d = √((${val(q[0])} − ${val(p[0])})² + (${val(q[1])} − ${val(p[1])})²) = √(${fmt(dx * dx)} + ${fmt(dy * dy)}) = <em>${fmt(d[i])}</em>`,
      state: state({ lines: range(i + 1), focus: i }), table: { cols: [dCol(i + 1)], hl: [i] },
    };
  }
  if (n > shown) yield {
    title: `The other ${n - shown} the same way`,
    body: `Nothing new happens for the rest, so they are done in one go. The table now has a distance for every flower.`,
    math: range(Math.min(3, n - shown)).map(j => `flower ${shown + j + 1}: d = ${fmt(d[shown + j])}`).join('      ') + (n - shown > 3 ? '      …' : ''),
    state: state({ lines: all }), table: { cols: [dCol(n)] },
  };
  const order = all.slice().sort((a, b) => d[a] - d[b] || a - b), v = vote(pts, labels, q, k, classes.length), near = v.nearest;
  yield {
    title: 'Sort the table by distance',
    body: `Closest first. The algorithm has no model to consult: this sorted list is all it knows about the new flower.`,
    math: order.slice(0, 5).map(i => `flower ${i + 1}: ${fmt(d[i])}`).join('      ') + (n > 5 ? '      …' : ''),
    state: state({ lines: all }), table: { cols: [dCol(n)], order },
  };
  yield {
    title: `Keep the ${k === 1 ? 'nearest one' : k + ' nearest'}`,
    body: `<b>k = ${k}</b>, so only the first ${count(k, 'row')} of the sorted table ${k === 1 ? 'counts' : 'count'}. The circle passes through the ${k === 1 ? 'nearest flower' : 'farthest of them'}: everything inside it gets a vote, everything outside is ignored.`,
    math: `radius of the circle = distance to neighbour ${k} = <em>${fmt(v.radius)}</em>`,
    state: state({ lines: near, near, radius: v.radius }), table: { cols: [dCol(n)], order, hl: near, dim: all.filter(i => !near.includes(i)) },
  };
  const tallyText = classes.map((c, i) => `${c} ${v.votes[i]}`).join('      ');
  yield {
    title: 'Count the votes',
    body: `Each of the ${count(k, 'neighbour')} votes for its own species.` + (v.tied ? ` The vote is <b>tied</b>, so the tied species whose nearest flower is closest wins.` : ''),
    math: tallyText,
    state: state({ lines: near, near, radius: v.radius }), table: { cols: [dCol(n)], order, hl: near, dim: all.filter(i => !near.includes(i)) },
  };
  yield {
    title: `The new flower is called ${classes[v.pred]}`,
    body: `${v.votes[v.pred]} of ${k} ${k === 1 ? 'neighbour says' : 'neighbours say'} <b>${classes[v.pred]}</b>. The shading shows the answer every other spot on the picture would get with k = ${k}. Click anywhere to move the new flower there.`,
    math: tallyText + `   →   <em>${classes[v.pred]}</em>`,
    state: state({ lines: near, near, radius: v.radius, pred: v.pred, regions: true }), table: { cols: [dCol(n)], order, hl: near, dim: all.filter(i => !near.includes(i)) },
    result: { pred: classes[v.pred], votes: v.votes, nearest: near.map(i => i + 1), radius: v.radius },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, tc = target(c.ds), classes = tc.values, { xy } = axes(c.ds, c.set);
  const pts = c.rows.map(xy), labels = c.rows.map(r => classes.indexOf(r[tc.key]));
  if (st.regions) p.regions((x, y) => vote(pts, labels, [x, y], Math.min(c.set.k, pts.length), classes.length).pred, { res: 7 });
  if (st.radius !== undefined) p.circle(st.q[0], st.q[1], st.radius, { color: T.c('--gilt-ink'), width: 2, fill: k.alpha(T.c('--gilt'), 0.08) });
  for (const i of st.lines) if (pts[i]) p.line(st.q[0], st.q[1], pts[i][0], pts[i][1], { color: st.near || i === st.focus ? T.c('--gilt-ink') : k.alpha(T.c('--ink'), 0.28), width: st.near || i === st.focus ? 2 : 1 });
  p.dots(pts.map((q, i) => ({ x: q[0], y: q[1], label: labels[i] })), { r: 5, alpha: (q, i) => (st.near && !st.near.includes(i) ? 0.45 : 1) });
  p.dot(st.q[0], st.q[1], { shape: 'diamond', r: 8, color: st.pred === undefined ? T.c('--gilt') : T.series(st.pred), ringColor: T.c('--ink') });
}

export default {
  id: 'knn', name: 'k-nearest neighbours', speed: 1.4,
  datasets: {
    iris: true,
    tennis: 'k-nearest neighbours here measures straight-line distance between numbers, and the tennis table holds only words.',
    housing: 'This k-nearest neighbours votes on a class, and the housing table has a price to predict, not a class.',
  },
  settings: ds => [
    { key: 'k', type: 'slider', label: 'neighbours that vote, k', min: 1, max: 15, step: 1, value: 5, format: v => String(v) },
    ...axisSettings(ds, 'pl', 'pw'),
    { key: 'q', type: 'hidden', value: { sl: 6.0, sw: 2.9, pl: 5.0, pw: 1.6 } },
  ],
  plot: (ds, set) => scatterPlot(ds, set, 'the flowers and the new one'),
  run, draw,
  handles: (step, c) => [{ x: c.set.q[c.set.fx], y: c.set.q[c.set.fy], query: true }, ...scatterHandles(c.rows, c.ds, c.set)],
  drop: (h, at, c) => (h.query ? { set: { q: { ...c.set.q, [c.set.fx]: at.x, [c.set.fy]: at.y } } } : scatterDrop(h, at, c.set)),
  click: (at, c) => ({ q: { ...c.set.q, [c.set.fx]: at.x, [c.set.fy]: at.y } }),
  hint: 'Click the picture to move the new flower. Drag any dot to change that row.',
  tries: [
    { title: 'Trust only the nearest', text: 'k = 1: one neighbour decides. Look at the islands in the shading around single odd flowers.', set: { k: 1 }, end: true },
    { title: 'Ask too many', text: 'k = 15: half the table votes, and a small class can be outvoted even on its own ground.', set: { k: 15 }, end: true },
    { title: 'A flower on the border', text: 'Put the new flower between two species and step through to watch a close vote.', set: { k: 5, q: { sl: 6.0, sw: 2.9, pl: 4.8, pw: 1.7 } }, run: true },
    { title: 'Measurements that mix the species', text: 'Sepal length against sepal width: the species overlap, and so do the answers.', set: { fx: 'sl', fy: 'sw', k: 5 }, end: true },
  ],
  notes: [
    ['What it is doing', 'There is no training. The table itself is the model. To answer for a new flower the algorithm measures the distance to every row, sorts, and reads off the species of the closest few.'],
    ['What to watch', 'Lines are the distances being measured. The circle is the reach of the vote: it grows until it holds k flowers. On the last step the shading shows the answer for every possible new flower, so you can see the border the votes draw.'],
    ['Where it goes wrong', 'With k = 1 a single mislabelled flower owns the ground around it. With a large k the vote is swamped by whichever species has the most rows nearby. And distance treats every centimetre alike, so a measurement with a wide range drowns out one with a narrow range.'],
  ],
};
