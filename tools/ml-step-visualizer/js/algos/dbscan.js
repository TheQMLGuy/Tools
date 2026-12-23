// DBSCAN: a flower with enough neighbours within a fixed distance is a "core" flower; a cluster is everything
// that can be reached by hopping from core flower to core flower; whatever is never reached is noise.
// Like k-means it never reads the species column, but it is not told how many groups to find.
import { fmt, val, count, range, axes, axisSettings, scatterPlot, scatterHandles, scatterDrop } from '../core.js';
import { target } from '../datasets.js';
import { countsText } from '../trees.js';

const NAMES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const name = j => (j < 0 ? 'noise' : NAMES[j % 26]);

/** Neighbours of every point: the indices within distance eps, the point itself included (as in scikit-learn). */
export function neighbourhoods(pts, eps) {
  return pts.map(p => range(pts.length).filter(j => Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) <= eps + 1e-12));
}

function* run({ ds, rows, set }) {
  const tc = target(ds), { cx, cy, xy } = axes(ds, set), n = rows.length, all = range(n), eps = set.eps, minPts = set.minPts;
  const pts = rows.map(xy), nb = neighbourhoods(pts, eps), core = nb.map(l => l.length >= minPts);
  const label = new Array(n).fill(-2);   // −2 not reached yet, −1 noise, 0, 1, … a cluster
  const kindOf = i => (core[i] ? 'core' : label[i] >= 0 ? 'border' : 'noise');
  const state = (extra = {}) => ({ eps, label: label.slice(), core: null, ...extra });
  const nCol = { label: 'neighbours', values: nb.map(l => l.length), fmt: v => String(v) };
  const kCol = () => ({ label: 'kind', values: all.map(i => (core[i] ? 'core' : nb[i].some(j => core[j]) ? 'border' : 'noise')) });
  const cCol = () => ({ label: 'cluster', values: label.map(l => (l === -2 ? '' : name(l))), swatch: label.map(l => (l >= 0 ? l : -1)) });

  yield {
    title: `${count(n, ds.thing)}, no names, no number of groups`,
    body: `<b>DBSCAN</b> finds groups of ${ds.things} that sit densely together, and calls the stragglers <b>noise</b>. It needs two settings: a reach, <b>ε = ${val(eps)}</b>, and a crowd size, <b>${minPts}</b>. It is not told how many groups there are, and it never reads the species column.`,
    state: state(), table: { dimCols: [tc.key] },
  };
  if (!n) return;
  const f = 0, inside = nb[f];
  yield {
    title: `Who is within ${val(eps)} of ${ds.thing} 1?`,
    body: `Draw a circle of radius ε around the ${ds.thing} and count everyone inside it, the ${ds.thing} itself included. If at least ${minPts} are inside, the ${ds.thing} is a <b>core</b> point: it sits in a crowd.`,
    math: inside.slice(0, 6).map(j => `${ds.thing} ${j + 1}: d = ${fmt(Math.hypot(pts[f][0] - pts[j][0], pts[f][1] - pts[j][1]))}`).join('      ') + (inside.length > 6 ? '      …' : '')
      + `\n${inside.length} within ${val(eps)}   ${inside.length >= minPts ? '≥' : '<'} ${minPts}   →   <em>${core[f] ? 'core' : 'not core'}</em>`,
    state: state({ ring: [f], focus: f, links: inside.map(j => [f, j]) }), table: { dimCols: [tc.key], cols: [{ ...nCol, values: nCol.values.map((v, i) => (i === f ? v : null)) }], hl: inside },
  };
  const nCore = core.filter(Boolean).length;
  yield {
    title: `Count the neighbours of every ${ds.thing}`,
    body: `The same count for all of them. <b>${count(nCore, 'core point')}</b> have a crowd of at least ${minPts} within reach. A ${ds.thing} that is not core but is within reach of a core point is a <b>border</b> point; one with no core point within reach is noise.`,
    math: `core: ${nCore}      not core: ${n - nCore}\n` + all.filter(i => core[i]).slice(0, 12).map(i => i + 1).join(', ') + (nCore > 12 ? ', …' : '') + (nCore ? '   are core' : 'nobody is core: there will be no clusters'),
    state: state({ core: core.slice() }), table: { dimCols: [tc.key], cols: [nCol, kCol()], hl: all.filter(i => core[i]) },
  };

  let k = 0;
  for (const seed of all) {
    if (label[seed] !== -2 || !core[seed]) continue;
    const c = k++;
    label[seed] = c;
    let wave = [seed], hops = 0, members = 1;
    yield {
      title: `Cluster ${name(c)} starts at ${ds.thing} ${seed + 1}`,
      body: `Take the first core ${ds.thing} that has no cluster yet. It starts cluster <b>${name(c)}</b>. Now spread out from it: everything within reach of a core member joins too.`,
      math: `${ds.thing} ${seed + 1}: ${nb[seed].length} neighbours, core   →   cluster <em>${name(c)}</em>`,
      state: state({ core: core.slice(), ring: [seed], focus: seed }), table: { dimCols: [tc.key], cols: [nCol, cCol()], hl: [seed] },
    };
    while (wave.length) {
      const next = [], links = [];
      for (const i of wave) if (core[i]) for (const j of nb[i]) {
        if (label[j] >= 0) continue;           // already in a cluster (this one, or an earlier one)
        label[j] = c; next.push(j); links.push([i, j]);
      }
      hops++;
      if (!next.length) break;
      members += next.length;
      const newCore = next.filter(j => core[j]), newBorder = next.filter(j => !core[j]);
      yield {
        title: `Cluster ${name(c)}, hop ${hops}: ${count(next.length, ds.thing)} ${next.length === 1 ? 'joins' : 'join'}`,
        body: (hops === 1 ? `Every ${ds.thing} within ε of a core member joins the cluster. ` : '')
          + (newCore.length ? `${count(newCore.length, 'newcomer')} ${newCore.length === 1 ? 'is' : 'are'} core, so the cluster will spread again from ${newCore.length === 1 ? 'it' : 'them'}.` : `None of the newcomers is core, so the spreading stops here.`)
          + (newBorder.length ? ` ${count(newBorder.length, 'border point')} ${newBorder.length === 1 ? 'joins' : 'join'} but ${newBorder.length === 1 ? 'does' : 'do'} not pass the cluster on.` : ''),
        math: `joined: ${next.slice(0, 14).map(j => j + 1).join(', ')}${next.length > 14 ? ', …' : ''}\n`
          + `core among them: ${newCore.length ? newCore.slice(0, 14).map(j => j + 1).join(', ') : 'none'}      cluster ${name(c)} now has <em>${members}</em>`,
        state: state({ core: core.slice(), ring: newCore, links, focus: -1 }), table: { dimCols: [tc.key], cols: [nCol, cCol()], hl: next },
      };
      wave = newCore;
    }
  }

  for (const i of all) if (label[i] === -2) label[i] = -1;
  const noise = all.filter(i => label[i] < 0), sizes = range(k).map(c => all.filter(i => label[i] === c).length);
  const species = range(k).map(c => tc.values.map(v => all.filter(i => label[i] === c && rows[i][tc.key] === v).length));
  yield {
    title: k ? `Finished: ${count(k, 'cluster')} and ${noise.length} noise` : 'Finished: everything is noise',
    body: (k ? `No core point is left without a cluster. ` + (noise.length ? `The ${count(noise.length, ds.thing)} never reached ${noise.length === 1 ? 'is' : 'are'} <b>noise</b>: too far from any crowd to belong to one.` : `Every ${ds.thing} was reached, so there is no noise.`) : `No ${ds.thing} has ${minPts} neighbours within ${val(eps)}, so no cluster can start. Make ε larger or the crowd smaller.`)
      + ` Now uncover the species column: the marker shapes show the true species, the colours the clusters DBSCAN found without it.`,
    math: range(k).map(c => `cluster ${name(c)}: ${count(sizes[c], ds.thing)}   ${countsText(species[c], tc.values)}`).join('\n') + `${k ? '\n' : ''}noise: ${noise.length}${noise.length ? '   (' + noise.slice(0, 12).map(i => i + 1).join(', ') + (noise.length > 12 ? ', …' : '') + ')' : ''}`,
    state: state({ core: core.slice(), final: true }), table: { cols: [nCol, kCol(), cCol()], hl: noise },
    result: { labels: label.slice(), core: core.slice(), clusters: k, noise: noise.length, sizes },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, tc = target(c.ds), { xy } = axes(c.ds, c.set), pts = c.rows.map(xy);
  const colour = i => (st.label[i] >= 0 ? T.series(st.label[i]) : st.label[i] === -1 ? T.c('--ink-faint') : T.c('--ink-muted'));
  (st.ring || []).forEach(i => pts[i] && p.circle(pts[i][0], pts[i][1], st.eps, { color: k.alpha(T.c('--gilt-ink'), 0.9), width: 1.5, fill: k.alpha(T.c('--gilt'), 0.07) }));
  (st.links || []).forEach(([i, j]) => pts[i] && pts[j] && p.line(pts[i][0], pts[i][1], pts[j][0], pts[j][1], { color: T.c('--gilt-ink'), width: 1.8 }));
  pts.forEach((q, i) => {
    const isCore = st.core && st.core[i];
    p.dot(q[0], q[1], {
      r: isCore ? 6 : 4.5, color: colour(i), fill: !(st.core && !isCore && st.label[i] >= 0),
      shape: st.final ? ['circle', 'square', 'triangle'][tc.values.indexOf(c.rows[i][tc.key])] || 'circle' : st.label[i] === -1 ? 'cross' : 'circle',
      ringColor: isCore ? T.c('--ink') : undefined,
    });
  });
  if (st.focus >= 0 && pts[st.focus]) p.dot(pts[st.focus][0], pts[st.focus][1], { r: 11, fill: false, color: T.c('--gilt'), width: 3 });
}

export default {
  id: 'dbscan', name: 'DBSCAN', speed: 1.4,
  datasets: {
    iris: true,
    tennis: 'DBSCAN measures distances between numbers, and the tennis table holds only words.',
    housing: 'DBSCAN uses one reach ε for both columns. Size is counted in thousands and bedrooms in ones, so a single reach cannot suit both without rescaling first; this page clusters the iris measurements only.',
  },
  settings: ds => [
    { key: 'eps', type: 'slider', label: 'reach ε', min: 0.1, max: 1.5, step: 0.05, value: 0.4, format: v => fmt(v, 2) + ' cm', hint: 'how close counts as a neighbour' },
    { key: 'minPts', type: 'slider', label: 'crowd size for a core point', min: 2, max: 10, step: 1, value: 4, format: v => String(v) },
    ...axisSettings(ds, 'pl', 'pw'),
  ],
  plot: (ds, set) => scatterPlot(ds, set, 'the flowers, their reach and the clusters'),
  run, draw,
  handles: (step, c) => scatterHandles(c.rows, c.ds, c.set),
  drop: (h, at, c) => scatterDrop(h, at, c.set),
  hint: 'Drag any dot to change that row. Big dots are core points, hollow dots are border points, crosses are noise.',
  tries: [
    { title: 'Too short a reach', text: 'ε = 0.15: hardly anyone has a crowd, and most flowers end up as noise.', set: { eps: 0.15, minPts: 4 }, end: true },
    { title: 'Too long a reach', text: 'ε = 1.5: everything is within reach of everything, and two species merge into one cluster.', set: { eps: 1.5, minPts: 4 }, end: true },
    { title: 'A chain that joins two species', text: 'ε = 0.6 with a crowd of 3: Versicolor and Virginica touch, and one cluster creeps from one into the other.', set: { eps: 0.6, minPts: 3 }, run: true },
    { title: 'Mixed-up measurements', text: 'Sepal length against sepal width: no dense groups stand apart, so the clusters stop matching the species.', set: { fx: 'sl', fy: 'sw', eps: 0.3, minPts: 4 }, end: true },
  ],
  notes: [
    ['What it is doing', 'It marks every point that has a crowd of neighbours within reach as a core point. A cluster is a set of core points that can reach each other in hops, plus the border points within reach of them. Anything left over is noise.'],
    ['What to watch', 'Big ringed dots are core points. Each hop, the gold circles are the core points the cluster spreads from, and the gold lines show who reached whom. Hollow dots are border points: in a cluster, but not passing it on.'],
    ['Where it goes wrong', 'One reach must suit every part of the picture, so a tight group and a loose one cannot both be found well. A thin chain of points can join two groups into one. And distance treats every column alike, so columns in different units must be rescaled first.'],
  ],
};
