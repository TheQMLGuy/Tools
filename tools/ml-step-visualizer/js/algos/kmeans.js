// K-means (Lloyd's algorithm): give every flower to its nearest centre, move each centre to the middle of its
// flowers, and repeat until nobody changes centre. It never looks at the species column.
import { fmt, val, count, mean, sum, range, rng, axes, axisSettings, scatterPlot, scatterHandles, scatterDrop } from '../core.js';
import { target } from '../datasets.js';
import { countsText } from '../trees.js';
import { inset } from '../draw.js';

const NAMES = ['A', 'B', 'C', 'D', 'E'];
const startKey = set => `${set.fx}|${set.fy}|${set.k}`;
const nearest = (p, centres) => centres.reduce((best, c, j) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]); return d < best.d ? { j, d } : best; }, { j: -1, d: Infinity });

function* run({ ds, rows, set }) {
  const tc = target(ds), { cx, cy, xy } = axes(ds, set), n = rows.length, all = range(n), k = Math.min(set.k, n);
  const pts = rows.map(xy);
  const placed = set.start && set.start.key === startKey(set) && set.start.pts.length === k;
  let picks = [];
  if (!placed) { const r = rng(set.seed), pool = all.slice(); while (picks.length < k) picks.push(pool.splice(r.int(pool.length), 1)[0]); }
  let centres = placed ? set.start.pts.map(p => p.slice()) : picks.map(i => pts[i].slice());
  const trail = centres.map(c => [c.slice()]), inertias = [];
  const state = (extra = {}) => ({ centres: centres.map(c => c.slice()), assign: null, trail: trail.map(t => t.map(c => c.slice())), inertias: inertias.slice(), ...extra });
  const clusterCol = a => ({ label: 'centre', values: a.map(j => NAMES[j]), swatch: a });

  yield {
    title: `${count(n, 'flower')} and no names`,
    body: `Cover the species column: <b>k-means</b> never reads it. It is given only the two measurements and a number, <b>k = ${k}</b>, and asked to sort the flowers into ${k} groups of flowers that sit close together.`,
    state: { centres: [], assign: null, trail: [], inertias: [] }, table: { dimCols: [tc.key] },
  };
  yield {
    title: placed ? `Start from the ${k} centres you placed` : `Pick ${k} flowers as starting centres`,
    body: (placed ? `The centres start where you dragged them.` : `Each group needs a centre to start from. The usual way is to pick ${k} rows at random and put a centre on each.`)
      + ` Where the centres start can change where they end up. Drag a centre now to choose your own start.`,
    math: centres.map((c, j) => `centre ${NAMES[j]} = (${val(+c[0].toFixed(2))}, ${val(+c[1].toFixed(2))})${placed ? '' : `   flower ${picks[j] + 1}`}`).join('\n'),
    state: state({ place: true }), table: { dimCols: [tc.key], hl: picks },
  };

  let assign = null, round = 0;
  while (round < 50) {
    round++;
    const near = pts.map(p => nearest(p, centres)), next = near.map(m => m.j), moved = assign ? all.filter(i => assign[i] !== next[i]) : all;
    const inertia = sum(near.map(m => m.d * m.d));
    if (round === 1 && n) {
      const p = pts[0];
      yield {
        title: 'Which centre is flower 1 closest to?',
        body: `Measure the straight-line distance from the flower to each centre and take the smallest. Every flower is given to its nearest centre in the same way.`,
        math: centres.map((c, j) => `to ${NAMES[j]}: √((${val(p[0])} − ${val(+c[0].toFixed(2))})² + (${val(p[1])} − ${val(+c[1].toFixed(2))})²) = ${fmt(Math.hypot(p[0] - c[0], p[1] - c[1]))}${j === next[0] ? '   ← nearest' : ''}`).join('\n'),
        state: state({ focus: 0, assign: all.map(i => (i === 0 ? next[0] : -1)) }), table: { dimCols: [tc.key], hl: [0] },
      };
    }
    const sizes = range(k).map(j => next.filter(a => a === j).length);
    const dCol = { label: 'distance', values: near.map(m => m.d), fmt: v => fmt(v, 3) };
    if (assign && moved.length === 0) {
      const tcounts = range(k).map(j => tc.values.map(v => all.filter(i => next[i] === j && rows[i][tc.key] === v).length));
      inertias.push(inertia);
      yield {
        title: `Round ${round}: nobody changes centre. Finished`,
        body: `Every flower is already with its nearest centre, so the centres have nowhere to move and the algorithm stops. Now uncover the species column and compare: the marker shapes show the true species, the colours show the groups k-means found without it.`,
        math: tcounts.map((cnt, j) => `group ${NAMES[j]}: ${count(sizes[j], 'flower')}   ${countsText(cnt, tc.values)}`).join('\n') + `\nsum of squared distances to the centres = <em>${fmt(inertia)}</em>`,
        state: state({ assign: next.slice(), final: true }), table: { cols: [clusterCol(next), dCol] },
        result: { centres: centres.map(c => c.slice()), assign: next.slice(), inertia, rounds: round - 1, sizes },
      };
      return;
    }
    assign = next; inertias.push(inertia);
    yield {
      title: `Round ${round}: give every flower to its nearest centre`,
      body: round === 1
        ? `Each flower takes the colour of the centre it is closest to. The lines are those distances. Their squares added up is the number k-means is trying to make small.`
        : `The centres moved, so some flowers are now closer to a different one. ${count(moved.length, 'flower')} changed group${moved.length ? ': ' + moved.slice(0, 8).map(i => i + 1).join(', ') + (moved.length > 8 ? ', …' : '') : ''}.`,
      math: sizes.map((s, j) => `group ${NAMES[j]}: ${count(s, 'flower')}`).join('      ') + `\nsum of squared distances = ${near.slice(0, 2).map(m => fmt(m.d) + '²').join(' + ')} + … = <em>${fmt(inertia)}</em>`,
      state: state({ assign: assign.slice(), lines: true }), table: { dimCols: [tc.key], cols: [clusterCol(assign), dCol], hl: round > 1 ? moved : [] },
    };
    const before = centres.map(c => c.slice()), lines = [];
    centres = centres.map((c, j) => {
      const mine = all.filter(i => assign[i] === j);
      if (!mine.length) { lines.push(`centre ${NAMES[j]}: no flowers, so it stays at (${fmt(c[0], 2)}, ${fmt(c[1], 2)})`); return c; }
      const m = [mean(mine.map(i => pts[i][0])), mean(mine.map(i => pts[i][1]))];
      lines.push(`centre ${NAMES[j]}: ${cx.label} = (${mine.slice(0, 3).map(i => val(pts[i][0])).join(' + ')}${mine.length > 3 ? ' + …' : ''}) / ${mine.length} = <em>${fmt(m[0])}</em>   ${cy.label} = <em>${fmt(m[1])}</em>`);
      return m;
    });
    centres.forEach((c, j) => trail[j].push(c.slice()));
    yield {
      title: `Round ${round}: move each centre to the middle of its flowers`,
      body: `The middle of a group is the average of its flowers, one measurement at a time. That is the spot with the smallest total squared distance to them, so this move can only lower the sum.`,
      math: lines.join('\n'),
      state: state({ assign: assign.slice(), from: before, lines: true }), table: { dimCols: [tc.key], cols: [clusterCol(assign)] },
    };
  }
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, tc = target(c.ds), { xy } = axes(c.ds, c.set), pts = c.rows.map(xy);
  const colour = j => (j >= 0 ? T.series(j) : T.c('--ink-faint'));
  if (st.assign && st.lines) pts.forEach((q, i) => { const j = st.assign[i]; if (j >= 0 && st.centres[j]) p.line(q[0], q[1], st.centres[j][0], st.centres[j][1], { color: k.alpha(colour(j), 0.4), width: 1 }); });
  if (st.focus !== undefined) st.centres.forEach((ctr, j) => p.line(pts[st.focus][0], pts[st.focus][1], ctr[0], ctr[1], { color: j === st.assign[st.focus] ? T.c('--gilt-ink') : k.alpha(T.c('--ink'), 0.4), width: j === st.assign[st.focus] ? 2.5 : 1.2 }));
  p.dots(pts.map((q, i) => ({ x: q[0], y: q[1], label: st.final ? tc.values.indexOf(c.rows[i][tc.key]) : 0 })), {
    r: 5, color: (q, i) => (st.assign ? colour(st.assign[i]) : T.c('--ink-muted')), shape: st.final ? undefined : 'circle',
  });
  st.trail.forEach((t, j) => { if (t.length > 1) p.path(t, { color: k.alpha(colour(j), 0.7), width: 1.5, dash: [4, 3] }); });
  if (st.from) st.from.forEach((f, j) => p.arrow(f[0], f[1], st.centres[j][0], st.centres[j][1], { color: T.c('--ink'), width: 2 }));
  st.centres.forEach((ctr, j) => {
    p.dot(ctr[0], ctr[1], { shape: 'cross', r: 9, color: colour(j), ringColor: T.c('--ink') });
    p.text(ctr[0], ctr[1], NAMES[j], { dx: 12, dy: -12, size: 12, weight: 760, bg: true });
  });
  inset(p, k, st.inertias, 'sum of squared distances');
}

export default {
  id: 'kmeans', name: 'K-means clustering', speed: 1.4,
  datasets: {
    iris: true,
    tennis: 'K-means averages numbers to find the middle of a group, and the tennis table holds only words.',
    housing: 'K-means measures one distance across all its columns. Size, age and price are on scales too different for that without rescaling them first, so this page clusters the iris measurements only.',
  },
  settings: ds => [
    { key: 'k', type: 'slider', label: 'groups to find, k', min: 2, max: 5, step: 1, value: 3, format: v => String(v) },
    ...axisSettings(ds, 'pl', 'pw'),
    { key: 'seed', type: 'button', label: 'new starting centres', value: 1, clears: ['start'] },
    { key: 'start', type: 'hidden', value: null },
  ],
  plot: (ds, set) => scatterPlot(ds, set, 'the flowers and the centres'),
  run, draw,
  handles: (step, c) => [...(step.state.place ? step.state.centres.map((ctr, j) => ({ x: ctr[0], y: ctr[1], centre: j })) : []), ...scatterHandles(c.rows, c.ds, c.set)],
  drop(h, at, c, step) {
    if (h.centre === undefined) return scatterDrop(h, at, c.set);
    const pts = step.state.centres.map(ctr => ctr.slice()); pts[h.centre] = [at.x, at.y];
    return { set: { start: { key: startKey(c.set), pts } }, stay: true };
  },
  hint: 'On the “starting centres” step, drag a centre to choose your own start. Drag any dot to change that row.',
  tries: [
    { title: 'An unlucky start', text: 'Two centres begin inside the same tight group. Watch them split it while the third centre is left to cover both of the other species.', set: { k: 3, seed: 8, start: null, fx: 'pl', fy: 'pw' }, run: true },
    { title: 'Ask for two groups', text: 'k is your choice, not something the data tells the algorithm. With k = 2 two species must share.', set: { k: 2, start: null }, run: true },
    { title: 'Ask for five', text: 'With k = 5 it will find five groups whether or not five are there.', set: { k: 5, start: null }, run: true },
    { title: 'Measurements that overlap', text: 'On sepal length and sepal width the species run together, and the groups stop matching them.', set: { k: 3, fx: 'sl', fy: 'sw', start: null }, run: true },
  ],
  notes: [
    ['What it is doing', 'Two moves, taken in turn. First every flower joins its nearest centre. Then every centre moves to the average of the flowers that joined it. Each move can only shrink the total squared distance from flowers to centres, so the process must stop.'],
    ['What to watch', 'Colour is the group a flower is in right now. The crosses are the centres and the dashed trails show where they have been. The corner chart is the total squared distance after each round: it only ever goes down.'],
    ['Where it goes wrong', 'It stops at the first arrangement where nobody wants to move, which depends on where the centres began and is not always the best one. It must be told k. And because it uses plain distance, it prefers round groups of similar size and splits long thin ones.'],
  ],
};
