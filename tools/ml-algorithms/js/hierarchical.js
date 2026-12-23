// Hierarchical (agglomerative) clustering. Every point starts as its own cluster; each step joins the two closest
// clusters, where "closest" is set by the linkage: single, complete, average or Ward. The dendrogram is drawn from
// the real join heights, and a cut across it gives the clusters. Everything on screen is computed from the points on screen.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha, clamp, ticks } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// The whole run. D holds the distance between every pair of live clusters. After a join, the distance from the new
// cluster to each other one is worked out from the old distances alone (the Lance–Williams update), so the points
// are never measured again. Ward keeps squared distances and takes the root at the end.
// Returns the joins in order: { a, b, height, size, runnerUp }. Points are nodes 0 … n − 1; join k makes node n + k.
// A tie goes to the pair met first (the lowest-numbered clusters).
function agglomerate(pts, linkage) {
  const n = pts.length, ward = linkage === 'ward';
  const D = pts.map(p => pts.map(q => { const d = dist(p, q); return ward ? d * d : d; }));
  const live = pts.map((_, i) => i), size = pts.map(() => 1), node = pts.map((_, i) => i), merges = [];
  const height = v => (ward ? Math.sqrt(Math.max(v, 0)) : v);
  for (let k = 0; k < n - 1; k++) {
    let i = -1, j = -1, best = Infinity, second = Infinity;
    for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) {
      const d = D[live[a]][live[b]];
      if (d < best) { second = best; best = d; i = live[a]; j = live[b]; } else if (d < second) second = d;
    }
    const ni = size[i], nj = size[j];
    for (const m of live) {
      if (m === i || m === j) continue;
      const di = D[i][m], dj = D[j][m], nm = size[m];
      D[i][m] = D[m][i] =
        linkage === 'single' ? Math.min(di, dj) :
        linkage === 'complete' ? Math.max(di, dj) :
        linkage === 'average' ? (ni * di + nj * dj) / (ni + nj) :
        ((ni + nm) * di + (nj + nm) * dj - nm * best) / (ni + nj + nm);
    }
    merges.push({ a: node[i], b: node[j], height: height(best), size: ni + nj, runnerUp: height(second) });
    size[i] = ni + nj; node[i] = n + k; live.splice(live.indexOf(j), 1);
  }
  return merges;
}
// The points under every node, the left-to-right order of the points that lets the tree be drawn without crossings,
// and where each node sits: across (the middle of its two halves) and up (its join height).
function layout(n, merges) {
  const members = []; for (let i = 0; i < n; i++) members.push([i]);
  merges.forEach(m => members.push(members[m.a].concat(members[m.b])));
  const order = merges.length ? members[n + merges.length - 1] : members.map(m => m[0]);
  const x = new Array(n + merges.length).fill(0), h = new Array(n + merges.length).fill(0);
  order.forEach((leaf, pos) => { x[leaf] = pos; });
  merges.forEach((m, k) => { x[n + k] = (x[m.a] + x[m.b]) / 2; h[n + k] = m.height; });
  return { members, order, x, h };
}
// The clusters left after the first j joins: for every point, the node at the top of its branch.
function clustersAfter(n, merges, j) {
  const parent = new Array(n + j).fill(-1);
  for (let k = 0; k < j; k++) { parent[merges[k].a] = n + k; parent[merges[k].b] = n + k; }
  return Array.from({ length: n }, (_, i) => { let r = i; while (parent[r] >= 0) r = parent[r]; return r; });
}
// Colours that stay put from one join to the next: a cluster of two or more points takes a free colour when it forms,
// a joined cluster keeps the colour of its larger half and hands the other back. There are eight colours; when more
// clusters than that are alive, the rest wait in grey until a colour comes free (largest first).
function colourClusters(n, merges, j, palette = 8) {
  const col = new Map(), size = id => (id < n ? 1 : merges[id - n].size), free = Array.from({ length: palette }, (_, c) => c);
  for (let k = 0; k < j; k++) {
    const { a, b } = merges[k], ca = col.has(a) ? col.get(a) : -1, cb = col.has(b) ? col.get(b) : -1;
    let c = Math.max(ca, cb);
    if (ca >= 0 && cb >= 0) { const keepA = size(a) >= size(b); c = keepA ? ca : cb; free.push(keepA ? cb : ca); free.sort((p, q) => p - q); }
    col.delete(a); col.delete(b); col.set(n + k, c);
    while (free.length) {
      let wait = -1; for (const [id, cc] of col) if (cc < 0 && (wait < 0 || size(id) > size(wait))) wait = id;
      if (wait < 0) break;
      col.set(wait, free.shift());
    }
  }
  return col;   // node of each live cluster of two or more points → colour number, or −1 while it waits
}
// The distance between two clusters under all four rules, straight from the definitions (no shortcuts),
// with the pair of points or the two centres that set it. A and B are lists of point numbers.
function between(pts, A, B) {
  let lo = Infinity, hi = -Infinity, sum = 0, near = null, far = null;
  for (const i of A) for (const j of B) { const d = dist(pts[i], pts[j]); sum += d; if (d < lo) { lo = d; near = [i, j]; } if (d > hi) { hi = d; far = [i, j]; } }
  const centre = L => ({ x: L.reduce((s, i) => s + pts[i].x, 0) / L.length, y: L.reduce((s, i) => s + pts[i].y, 0) / L.length });
  const cA = centre(A), cB = centre(B), gap = dist(cA, cB), growth = A.length * B.length / (A.length + B.length) * gap * gap;
  return { pairs: A.length * B.length, single: lo, near, complete: hi, far, sum, average: sum / (A.length * B.length), cA, cB, gap, growth, ward: Math.sqrt(2 * growth) };
}
// The tallest empty stretch of the tree: the two neighbouring joins whose heights are furthest apart.
function widestGap(merges) {
  let at = -1, gap = 0;
  for (let k = 0; k + 1 < merges.length; k++) { const g = merges[k + 1].height - merges[k].height; if (g > gap) { gap = g; at = k; } }
  return at < 0 ? null : { below: merges[at].height, above: merges[at + 1].height, cut: (merges[at].height + merges[at + 1].height) / 2, clusters: merges.length - at };
}
// The height halfway between the last join that leaves k clusters and the next one.
function cutFor(merges, k) {
  const n = merges.length + 1; k = Math.round(clamp(k, 1, n));
  if (k === 1 || !merges.length) return null;                       // above everything: one cluster
  if (k === n) return merges[0].height / 2;
  return (merges[n - k - 1].height + merges[n - k].height) / 2;
}
const GROUPS = { groups: ['group 1', 'group 2', 'group 3'], bridge: ['the left group', 'the right group', 'the bridge'], bars: ['the top bar', 'the bottom bar'] };
// Points {x, y, g}: g is the group the generator put the point in. The algorithm never sees g; the story uses it to say how a cut did.
function makeData(kind, seed) {
  const r = rng(seed), out = [];
  if (kind === 'bridge') {
    for (const [g, cx] of [[0, -2.5], [1, 2.5]]) for (let i = 0; i < 16; i++) out.push({ x: r.normal(cx, 0.55), y: r.normal(0, 0.55), g });
    for (let i = 0; i < 7; i++) out.push({ x: -1.2 + 0.4 * i + r.normal(0, 0.04), y: r.normal(0, 0.04), g: 2 });
    return out;
  }
  if (kind === 'bars') {
    for (const [g, cy] of [[0, 0.9], [1, -0.9]]) for (let i = 0; i < 20; i++) out.push({ x: -3.2 + 6.4 * i / 19 + r.normal(0, 0.05), y: r.normal(cy, 0.1), g });
    return out;
  }
  return data.blobs(r, { n: 12, spread: 0.6 }).map(p => ({ x: p.x, y: p.y, g: p.label }));
}

/* ---------- page ---------- */
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'down', 'cross', 'circle'];
const COLOURS = ['blue', 'orange', 'aqua', 'yellow', 'magenta', 'green', 'violet', 'red'];
const RULE = { single: 'single', complete: 'complete', average: 'average', ward: 'Ward' };
const MAX_POINTS = 120;
// cut: the height of the cut line, or null for none. cutBy: who put it there ('none', 'auto' = the tallest gap, 'k' = an experiment asked for cutK clusters, 'you').
const S = { kind: 'groups', seed: 3, pts: [], linkage: 'average', step: 0, cut: null, cutBy: 'none', cutK: 2, links: true, flash: -1, hover: -1, hoverLeaf: -1 };
let T = { n: 0, merges: [], members: [], order: [], x: [], h: [], top: 1, info: [] };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const total = () => T.merges.length;
const finished = () => total() > 0 && S.step === total();
const cutHeight = () => (S.cut === null ? T.top * 0.95 : S.cut);
// How many of the joins made so far sit at or below the cut. Heights never go down, so these are the first j joins.
function shown() { let j = 0; if (S.cut === null) return S.step; while (j < S.step && T.merges[j].height <= S.cut) j++; return j; }

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'Agglomerative clustering');
const transport = new Transport(mainCard, { speed: 5, onStep: stepOnce, onReset: () => restart() });
const linkSeg = ui.seg(mainCard, {
  label: 'linkage: how far apart two clusters are', options: [['single', 'single'], ['complete', 'complete'], ['average', 'average'], ['ward', 'ward']], value: S.linkage,
  onChange: v => { S.linkage = v; changed(`The rule is now ${RULE[v]} linkage.`); },
});
const cutSlider = ui.slider(mainCard, {
  label: 'cut height', min: 0, max: 1, step: 'any', value: 1, format: v => (S.cut === null ? 'no cut' : fmt(v, 2)),
  hint: 'joins above this height are undone',
  onInput: v => setCut(v),
});

const read = ui.readout(ui.card(side, 'Right now'), [['merges', 'joins made'], ['clusters', 'clusters now'], ['height', 'last join height'], ['cut', 'clusters at the cut']]);

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Single linkage walks a bridge', text: 'Two round groups with a thin row of points between them. Ask single linkage for two clusters.', run: () => experiment('bridge', 5, 'single') },
  { title: 'Ward on the same bridge', text: 'The same points under a rule that measures whole clusters.', run: () => experiment('bridge', 5, 'ward') },
  { title: 'Complete linkage breaks a bar', text: 'Two long bars side by side. Ask complete linkage for two clusters.', run: () => experiment('bars', 3, 'complete') },
  { title: 'Single linkage keeps the bars', text: 'The same bars under the rule that failed on the bridge.', run: () => experiment('bars', 3, 'single') },
]);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['groups', 'three groups'], ['bridge', 'two groups and a bridge'], ['bars', 'two bars']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; changed(); } });
ui.check(dataCard, { label: 'draw a line for every join', value: S.links, onChange: v => { S.links = v; scatter.request(); } });

const chartCard = ui.card(side, 'Height of each join');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'height' }], xLabel: 'join', yMin: 0 });

/* ---------- left: the points ---------- */
const scatter = new Plot('#scatter', {
  x: [-4.4, 4.4], y: [-4.4, 4.4], equal: true, xLabel: 'x', yLabel: 'y', title: 'the points',
  draw(p) {
    const n = T.n, j = shown(), root = clustersAfter(n, T.merges, j), col = colourClusters(n, T.merges, j);
    const cOf = i => (root[i] < n ? -1 : col.get(root[i]));
    const gilt = theme.c('--gilt-ink');
    // one line per join: its two nearest points under single linkage, otherwise the two cluster centres. Joins the cut has undone are dashed.
    if (S.links) for (let k = 0; k < S.step; k++) {
      const [a, b] = linkLine(k), c = k < j ? cOf(T.members[n + k][0]) : -1;
      p.line(a.x, a.y, b.x, b.y, k < j ? { color: c >= 0 ? theme.series(c) : theme.c('--ink-muted'), width: 1.25, alpha: 0.65 } : { color: theme.c('--ink-faint'), width: 1, dash: [3, 4] });
    }
    // the join that has just been made: ring both clusters and draw what the rule measured
    if (S.flash >= 0 && S.flash < S.step) {
      const m = T.merges[S.flash], f = T.info[S.flash], A = T.members[m.a], B = T.members[m.b];
      if (S.linkage === 'average' && f.pairs <= 160) for (const i of A) for (const q of B) p.line(S.pts[i].x, S.pts[i].y, S.pts[q].x, S.pts[q].y, { color: gilt, width: 1, alpha: 0.28 });
      const pair = S.linkage === 'single' ? f.near : S.linkage === 'complete' ? f.far : null;
      if (pair) p.line(S.pts[pair[0]].x, S.pts[pair[0]].y, S.pts[pair[1]].x, S.pts[pair[1]].y, { color: gilt, width: 3 });
      else { p.line(f.cA.x, f.cA.y, f.cB.x, f.cB.y, { color: gilt, width: 3 }); for (const c of [f.cA, f.cB]) p.dot(c.x, c.y, { color: gilt, shape: 'plus', r: 6, ring: false }); }
      for (const i of A.concat(B)) p.dot(S.pts[i].x, S.pts[i].y, { color: gilt, r: 9, fill: false, width: 1.5 });
      // name the two clusters, each label pushed away from the other cluster
      const pa = p.px(f.cA.x, f.cA.y), pb = p.px(f.cB.x, f.cB.y), len = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) || 1, ux = (pa[0] - pb[0]) / len, uy = (pa[1] - pb[1]) / len;
      p.text(f.cA.x, f.cA.y, 'A', { align: 'center', dx: ux * 20, dy: uy * 20, size: 12, weight: 800, bg: true });
      p.text(f.cB.x, f.cB.y, 'B', { align: 'center', dx: -ux * 20, dy: -uy * 20, size: 12, weight: 800, bg: true });
    }
    if (S.hover >= 0 && T.members[S.hover]) for (const i of T.members[S.hover]) p.dot(S.pts[i].x, S.pts[i].y, { color: theme.c('--ink'), r: 9, fill: false, width: 1.5 });
    p.dots(S.pts.map((q, i) => ({ x: q.x, y: q.y, label: cOf(i) })), {
      r: q => (q.label < 0 ? 4 : 5), shape: q => (q.label < 0 ? 'circle' : SHAPES[q.label]), color: q => (q.label < 0 ? theme.c('--ink-muted') : theme.series(q.label)),
    });
    if (!n) p.text(0, 0, 'click to add points', { align: 'center', color: theme.c('--ink-muted') });
  },
});
function linkLine(k) {
  const f = T.info[k];
  return S.linkage === 'single' ? [S.pts[f.near[0]], S.pts[f.near[1]]] : [f.cA, f.cB];
}
scatter.draggable(() => S.pts, {
  onDrag(q, _, at) { q.x = at.x; q.y = at.y; changed('A point moved, so the whole tree was worked out again.'); },
  onTap(q, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); changed('One point was removed.'); } },
});
scatter.on('click', at => {
  if (S.pts.length >= MAX_POINTS) return;
  S.pts.push({ x: at.x, y: at.y, g: -1 }); changed('One point was added.');
});
scatter.on('move', at => {
  const q = scatter.px(at.x, at.y); let best = -1, bd = 14;
  S.pts.forEach((pt, i) => { const z = scatter.px(pt.x, pt.y), d = Math.hypot(z[0] - q[0], z[1] - q[1]); if (d < bd) { bd = d; best = i; } });
  if (best !== S.hoverLeaf) { S.hoverLeaf = best; dendro.request(); }
  if (best < 0) return scatter.tip(null);
  // measure this point's cluster against every other cluster, by the rule in use
  const root = clustersAfter(T.n, T.merges, shown()), mine = [], others = new Map();
  root.forEach((r, i) => { if (r === root[best]) mine.push(i); else { if (!others.has(r)) others.set(r, []); others.get(r).push(i); } });
  let near = Infinity; for (const o of others.values()) near = Math.min(near, between(S.pts, mine, o)[S.linkage]);
  scatter.tip(`point ${best + 1}\n${mine.length > 1 ? 'in a cluster of ' + mine.length : 'on its own'}` + (others.size ? `\nclosest other cluster: ${fmt(near, 2)}\n(${RULE[S.linkage]} linkage)` : ''), S.pts[best].x, S.pts[best].y);
});
scatter.on('leave', () => { scatter.tip(null); if (S.hoverLeaf >= 0) { S.hoverLeaf = -1; dendro.request(); } });

/* ---------- right: the dendrogram ---------- */
// Across is a row of points, not a number line, so the kit's own axes are off and the page draws the frame and the height scale.
const dendro = new Plot('#dendro', {
  x: [-0.8, 0.8], y: [-0.05, 1], axes: false, grid: false, pad: [28, 16, 30, 46], title: 'the dendrogram',
  draw(p) {
    const g = p.g, r = p.rect, v = p.view, n = T.n, j = shown();
    const yt = ticks(0, T.top, Math.max(3, Math.round(r.H / 60))).filter(t => t <= T.top);
    for (const t of yt) p.line(v.x[0], t, v.x[1], t, { color: theme.c('--plot-grid'), width: 1 });
    if (n < 2) p.text((v.x[0] + v.x[1]) / 2, T.top / 2, 'needs two points', { align: 'center', color: theme.c('--ink-muted') });
    else {
      const root = clustersAfter(n, T.merges, j), col = colourClusters(n, T.merges, j);
      const cOf = i => (root[i] < n ? -1 : col.get(root[i]));
      for (let k = 0; k < S.step; k++) {
        const m = T.merges[k], c = k < j ? cOf(T.members[n + k][0]) : -1, hot = k === S.flash || n + k === S.hover;
        p.path([[T.x[m.a], T.h[m.a]], [T.x[m.a], m.height], [T.x[m.b], m.height], [T.x[m.b], T.h[m.b]]],
          { color: hot ? theme.c(k === S.flash ? '--gilt-ink' : '--ink') : c >= 0 ? theme.series(c) : theme.c('--ink-muted'), width: hot ? 3 : 1.8 });
      }
      const dotR = clamp(r.W / n * 0.34, 1.6, 4.5);
      T.order.forEach((leaf, pos) => {
        const c = cOf(leaf), big = leaf === S.hoverLeaf || (S.hover >= 0 && T.members[S.hover] && T.members[S.hover].includes(leaf));
        p.dot(pos, 0, { color: c < 0 ? theme.c('--ink-muted') : theme.series(c), shape: c < 0 ? 'circle' : SHAPES[c], r: big ? dotR + 3 : dotR, ring: big, ringColor: theme.c('--ink') });
      });
      // the cut
      const c = cutHeight();
      p.line(v.x[0], c, v.x[1], c, { color: theme.c('--gilt'), width: 2, dash: [7, 5] });
      p.dot(v.x[1] - (v.x[1] - v.x[0]) * 0.02, c, { color: theme.c('--gilt'), r: 7, shape: 'diamond', ringColor: theme.c('--ink') });
      const label = S.cut === null ? 'no cut yet: drag this line down' : `cut at ${fmt(c, 2)}: ${plural(n - j, 'cluster')}`;
      p.text(v.x[0], c, label, { dx: 10, dy: c > T.top * 0.86 ? 13 : -12, size: 11, color: theme.c('--ink'), bg: true });
    }
    // outside the kit's clip: the frame, the height scale, and the label under the row of points
    g.restore(); g.save();
    g.fillStyle = theme.c('--plot-axis'); g.font = '500 11px ' + theme.c('--font-mono'); g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const t of yt) g.fillText(String(+t.toPrecision(6)), r.L - 7, p.px(0, t)[1]);
    g.fillStyle = theme.c('--ink-muted'); g.font = '600 12px ' + theme.c('--font-sans'); g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.fillText(n > 1 ? `the ${n} points, in the order the tree puts them` : 'the points', r.L + r.W / 2, p.h - 7);
    g.save(); g.translate(13, r.T + r.H / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle'; g.fillText('distance at the join', 0, 0); g.restore();
    g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1; g.strokeRect(r.L + 0.5, r.T + 0.5, r.W - 1, r.H - 1);
  },
});
// The whole cut line can be grabbed: a row of grips along it.
dendro.draggable(() => (T.n > 1 ? Array.from({ length: 40 }, (_, i) => ({ x: dendro.view.x[0] + (dendro.view.x[1] - dendro.view.x[0]) * (i + 0.5) / 40, y: cutHeight() })) : []), {
  radius: 13, onDrag(_, i, at) { setCut(at.y); },
});
dendro.on('click', at => { if (T.n > 1) setCut(at.y); });
dendro.on('move', at => {
  const q = dendro.px(at.x, at.y); let best = -1, bd = 16;
  for (let k = 0; k < S.step; k++) {
    const m = T.merges[k], z = dendro.px(T.x[T.n + k], m.height), za = dendro.px(T.x[m.a], m.height), zb = dendro.px(T.x[m.b], m.height);
    // distance to the bracket's crossbar
    const d = Math.hypot(clamp(q[0], Math.min(za[0], zb[0]), Math.max(za[0], zb[0])) - q[0], z[1] - q[1]);
    if (d < bd) { bd = d; best = T.n + k; }
  }
  if (best !== S.hover) { S.hover = best; scatter.request(); dendro.request(); }
  if (best < 0) return dendro.tip(null);
  const m = T.merges[best - T.n];
  dendro.tip(`join ${best - T.n + 1}\nheight ${fmt(m.height)}\n${plural(m.size, 'point')}`, T.x[best], m.height);
});
dendro.on('leave', () => { dendro.tip(null); if (S.hover >= 0) { S.hover = -1; scatter.request(); dendro.request(); } });

/* ---------- one join ---------- */
function stepOnce() {
  if (T.n < 2) { tellReady(); return true; }
  if (S.step >= total()) return true;
  const k = S.step++; S.flash = k;
  const done = S.step === total();
  if (done) {
    if (S.cutBy === 'none') S.cutBy = 'auto';
    placeCut(); tellDone('', k);
    if (S.cut !== null) S.flash = -1;      // the picture now shows the clusters under the cut, not the last join
  } else story.set(mergeStory(k));
  refresh();
  return done;
}
// The words and the arithmetic for join k.
function mergeStory(k) {
  const m = T.merges[k], f = T.info[k], A = T.members[m.a], B = T.members[m.b], n = T.n, L = S.linkage, pt = i => `point ${i + 1}`;
  const singles = A.length === 1 && B.length === 1;
  const body = singles
    ? `Two single points join. Between two single points every rule agrees: the distance is the length of the line between them. Of all the pairs of clusters left, this pair is the closest.`
    : L === 'single' ? `<b>Single linkage</b> measures two clusters by their nearest pair of points, the gold line. No other two clusters have a pair that close, so A and B join. It never asks how wide the joined cluster will be.`
    : L === 'complete' ? `<b>Complete linkage</b> measures two clusters by their farthest pair of points, the gold line: that is how wide the joined cluster will be. Every other join on offer would be wider, so A and B join.`
    : L === 'average' ? `<b>Average linkage</b> takes every pair with one point in A and one in B, the thin gold lines, and averages their lengths. No other two clusters have a lower average, so A and B join.`
    : `<b>Ward linkage</b> asks what a join costs: how much the summed squared distance from points to their cluster centre grows when A and B have to share one centre. This join is the cheapest one on offer.`;
  const head = `A: ${plural(A.length, 'point')}   B: ${plural(B.length, 'point')}   clusters ${n - k} → ${n - k - 1}\n`;
  let math = '';
  if (L === 'single') math += `shortest of the ${plural(f.pairs, 'distance')} from a point of A to a point of B\n  = ${pt(f.near[0])} to ${pt(f.near[1])} = <em>${fmt(f.single)}</em>`;
  else if (L === 'complete') math += `longest of the ${plural(f.pairs, 'distance')} from a point of A to a point of B\n  = ${pt(f.far[0])} to ${pt(f.far[1])} = <em>${fmt(f.complete)}</em>`;
  else if (L === 'average') math += `sum of the ${plural(f.pairs, 'distance')} ÷ ${f.pairs} = ${fmt(f.sum)} ÷ ${f.pairs} = <em>${fmt(f.average)}</em>`;
  else math += `centre of A (${fmt(f.cA.x, 2)}, ${fmt(f.cA.y, 2)})   centre of B (${fmt(f.cB.x, 2)}, ${fmt(f.cB.y, 2)})   gap ${fmt(f.gap)}\n` +
    `growth = |A|·|B| ÷ (|A| + |B|) × gap² = ${A.length}·${B.length} ÷ ${A.length + B.length} × ${fmt(f.gap * f.gap)} = ${fmt(f.growth)}\n` +
    `height = √(2 × growth) = <em>${fmt(f.ward)}</em>`;
  const core = head + math;
  if (!singles) math += `\nthe other rules, same two clusters: ` + ['single', 'complete', 'average', 'ward'].filter(x => x !== L).map(x => `${RULE[x]} ${fmt(f[x])}`).join(' · ');
  if (Number.isFinite(m.runnerUp)) math += `\nnext closest pair of clusters: ${fmt(m.runnerUp)}`;
  math += `\ndrawn on the dendrogram at height <em>${fmt(m.height)}</em>`;
  return { step: `join ${k + 1} of ${n - 1}`, title: `Two clusters ${fmt(m.height)} apart become one`, body, math: head + math, core };
}
// The clusters under the cut, biggest first, as lines of text; with what the generator meant each point to be, when it is known.
function cutLines(j) {
  const n = T.n, root = clustersAfter(n, T.merges, j), col = colourClusters(n, T.merges, j), by = new Map();
  root.forEach((r, i) => { if (!by.has(r)) by.set(r, []); by.get(r).push(i); });
  const list = [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  if (list.length > 8) { const lone = list.filter(c => c[1].length === 1).length; return `sizes: ${list.filter(c => c[1].length > 1).map(c => c[1].length).join(', ') || 'none above 1'}${lone ? `, and ${plural(lone, 'single point')}` : ''}`; }
  const names = GROUPS[S.kind];
  return list.map(([r, mem]) => {
    const c = r < n ? -1 : col.get(r), name = r < n ? 'a single point (grey)' : c >= 0 ? COLOURS[c] : 'grey';
    const count = new Map(); mem.forEach(i => { const g = S.pts[i].g; count.set(g, (count.get(g) || 0) + 1); });
    const parts = [...count.entries()].sort((a, b) => a[0] - b[0]).map(([g, c2]) => `${c2} from ${g >= 0 && names[g] ? names[g] : 'points added by hand'}`);
    return `${name}: ${plural(mem.length, 'point')} = ${parts.join(' + ')}`;
  }).join('\n');
}
// Did the cut keep the generator's two main groups apart? Counted, not assumed.
function verdict(j) {
  if (S.kind !== 'bridge' && S.kind !== 'bars') return null;
  const root = clustersAfter(T.n, T.merges, j);
  const major = g => { const c = new Map(); let all = 0; S.pts.forEach((q, i) => { if (q.g === g) { all++; c.set(root[i], (c.get(root[i]) || 0) + 1); } }); let top = -1, cnt = 0; for (const [r, v] of c) if (v > cnt) { cnt = v; top = r; } return { top, cnt, all }; };
  const a = major(0), b = major(1);
  if (!a.all || !b.all) return null;
  const apart = a.top !== b.top, wrong = (a.all - a.cnt) + (b.all - b.cnt), all = a.all + b.all;
  return { apart, wrong, all, clean: apart && wrong <= all * 0.1 };
}
function verdictText(j) {
  const v = verdict(j); if (!v || T.n - j !== 2) return '';
  const names = GROUPS[S.kind], thing = S.kind === 'bars' ? 'bar' : 'group', whole = S.linkage !== 'single';
  let s;
  if (v.clean) s = `The cut separates ${names[0]} from ${names[1]}` + (v.wrong ? `, with ${plural(v.wrong, 'point')} on the wrong side. ` : ' exactly. ');
  else if (!v.apart) s = `The cut does <b>not</b> separate ${names[0]} from ${names[1]}: most of both sit in one cluster. `;
  else s = `The cut does <b>not</b> follow the two ${thing}s: ${v.wrong} of ${v.all} points are grouped with the other ${thing}. `;
  if (S.kind === 'bridge' && !whole && !v.clean) s += `Single linkage only ever looks at the nearest pair of points, so the bridge is a row of stepping stones: each is close to the next, and the two groups are chained into one before some far-off point is picked up. The join the cut undoes is only that straggler.`;
  if (S.kind === 'bridge' && whole && v.clean) s += `This rule measures whole clusters, not their nearest edges. By that measure two round groups stay far apart however many stepping stones lie between them, so the bridge is split along its length.`;
  if (S.kind === 'bars' && !whole && v.clean) s += `Here the chaining habit of single linkage is exactly right: each bar is a row of close neighbours, and the gap between the bars is wider than any gap along them.`;
  if (S.kind === 'bars' && whole && !v.clean) s += `A whole bar is long, and this rule counts length against a cluster. Two half bars lying side by side make a tighter bundle than one whole bar, so the halves were joined across the gap and each bar was cut in two.`;
  return s;
}
function tellDone(note = '', k = -1) {
  const n = T.n, j = shown(), c = cutHeight(), w = widestGap(T.merges);
  let cutText;
  if (S.cut === null) cutText = `Drag the gold line on the right down into the tree to <b>cut</b> it: every join above the line is undone, and each branch left below is one cluster.`;
  else if (S.cutBy === 'auto' && w) cutText = `The gold line is a <b>cut</b>: every join above it is undone, and each branch left below it is one cluster. It sits in the tallest empty stretch of the tree, from height ${fmt(w.below, 2)} to ${fmt(w.above, 2)}, which leaves <b>${plural(n - j, 'cluster')}</b>. Drag it to choose another number.`;
  else if (S.cutBy === 'k') cutText = `The gold <b>cut</b> line has been put where exactly <b>${plural(n - j, 'cluster')}</b> are left: every join above it is undone. ` + verdictText(j);
  else cutText = `Your <b>cut</b> at height ${fmt(c, 2)} leaves <b>${plural(n - j, 'cluster')}</b>.`;
  const last = k >= 0 && S.cutBy !== 'k' ? mergeStory(k) : null;      // an experiment's story is about the cut, so it leaves the last join's sum out
  story.set({
    step: k >= 0 ? `join ${n - 1} of ${n - 1} · finished` : 'finished', title: 'One cluster holds everything',
    body: (note ? note + ' ' : '') + `${k >= 0 ? 'That was the last join. ' : ''}${plural(n - 1, 'join')} turned ${n} points into one cluster under <b>${RULE[S.linkage]} linkage</b>. ` + cutText,
    math: (last ? 'the last join, ' + last.core + '\n' : '') + (S.cut === null ? '' : `joins at or below the cut: ${j} of ${n - 1}   clusters: ${n} − ${j} = <em>${n - j}</em>\n` + cutLines(j)),
  });
}
function tellCut() {
  const c = cutHeight(), j = shown(), n = T.n;
  story.set({
    step: 'the cut', title: `Cut at height ${fmt(c, 2)}: ${plural(n - j, 'cluster')}`,
    body: S.step === 0 ? 'Nothing has been joined yet, so there is nothing to cut. Press <b>step</b> or <b>run</b> first.'
      : `Every join above the gold line is undone${S.step < total() ? ' (only the joins made so far count)' : ''}. Each branch left hanging below the line is one cluster, with the same colour in both pictures. Grey points are on their own. ` + (finished() ? verdictText(j) : ''),
    math: `joins at or below the cut: ${j} of ${S.step}   clusters: ${n} − ${j} = <em>${n - j}</em>\n` + cutLines(j),
  });
}
function tellReady(note = '') {
  const n = T.n;
  if (n < 2) return story.set({ step: 'ready', title: n ? 'One point is not enough' : 'No points', body: 'Clustering needs at least two points. Click the left picture to add some.' });
  const what = { single: 'the gap between their two nearest points', complete: 'the gap between their two farthest points', average: 'the average gap over every pair of points, one from each', ward: 'how much joining them would add to the summed squared distance from points to their cluster centres' }[S.linkage];
  story.set({ step: 'ready', title: `${n} points, ${n} clusters`, body: (note ? note + ' ' : '') + `Every point starts as a cluster of its own. Each press of <b>step</b> finds the two clusters that are closest and joins them; <b>run</b> keeps going until one is left, ${n - 1} joins in all. How far apart two clusters are is the <b>linkage</b>. Right now it is ${RULE[S.linkage]}: ${what}.` });
}

/* ---------- keeping the page in step with the state ---------- */
function refresh() {
  const n = T.n, j = shown();
  read.set('merges', n > 1 ? `${S.step} of ${n - 1}` : '—');
  read.set('clusters', n ? String(n - S.step) : '—', true);
  read.set('height', S.step ? fmt(T.merges[S.step - 1].height) : '—');
  read.set('cut', n && S.cut !== null ? String(n - j) : '—');
  chart.set(0, [NaN, ...T.merges.slice(0, S.step).map(m => m.height)]);
  scatter.request(); dendro.request();
}
// Work the whole tree out again from the points and the rule.
function build() {
  const n = S.pts.length, merges = n > 1 ? agglomerate(S.pts, S.linkage) : [], L = layout(n, merges);
  const tallest = merges.length ? merges[merges.length - 1].height : 0;
  T = { n, merges, ...L, top: tallest > 0 ? tallest * 1.14 : 1, info: merges.map(m => between(S.pts, L.members[m.a], L.members[m.b])) };
  dendro.setView({ x: [-0.8, Math.max(1, n) - 0.2], y: [-T.top * 0.05, T.top] });
  cutSlider.input.max = String(T.top);
}
function placeCut() {
  if (S.cutBy === 'auto') { const w = widestGap(T.merges); S.cut = w ? w.cut : null; }
  else if (S.cutBy === 'k') S.cut = cutFor(T.merges, S.cutK);
  else if (S.cutBy === 'you' && S.cut !== null) S.cut = clamp(S.cut, 0, T.top);
  else if (S.cutBy === 'none') S.cut = null;
  cutSlider.set(cutHeight(), true);
}
function setCut(v) {
  if (T.n < 2) return;
  S.cut = clamp(v, 0, T.top); S.cutBy = 'you'; S.flash = -1;
  cutSlider.set(S.cut, true);
  tellCut(); refresh();
}
// Back to every point on its own.
function restart(note = '') {
  transport.pause(); transport.speed = 5; S.step = 0; S.flash = -1; S.hover = -1; S.cut = null; S.cutBy = 'none';
  placeCut(); transport.rearm(); tellReady(note); refresh();
}
// The points or the rule changed. A finished tree stays finished, so the dendrogram reshapes as you drag; otherwise start over.
function changed(note = '') {
  const wasDone = finished();
  transport.pause(); build(); S.flash = -1; S.hover = -1; S.hoverLeaf = -1;
  if (wasDone && total()) { S.step = total(); placeCut(); tellDone(note); refresh(); }
  else restart(note);
}
function newData() { S.pts = makeData(S.kind, S.seed); build(); restart(); }
// Set up one of the experiments: these points, this rule, run to the end, then cut into two clusters.
function experiment(kind, seed, linkage) {
  S.kind = kind; S.seed = seed; S.linkage = linkage; dataSeg.set(kind, true); linkSeg.set(linkage, true);
  S.pts = makeData(kind, seed); build(); restart();
  S.cutBy = 'k'; S.cutK = 2; transport.speed = 14; transport.run();
  // the button may have been pressed far down the page: bring the pictures back into view
  if (document.querySelector('.lab-stage').getBoundingClientRect().top < 0) window.scrollTo({ top: 0, behavior: 'smooth' });
}
newData();
window.__lab = { S, tree: () => T, scatter, dendro, shown, transport };   // read by the tests, used by nothing on the page
