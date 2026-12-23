// DBSCAN: clusters are the dense places. A point with at least `minPts` points inside its circle of radius `eps`
// (itself included) is a core point; clusters grow from core point to core point; what no cluster reaches is noise.
// The page advances the real algorithm one examined point at a time, with the queue of points waiting their turn.
import { Plot, Transport, ui, theme, rng, data, fmt, alpha, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const UNSEEN = -2, NOISE = -1;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// The neighbourhood of point i: every point within eps of it, itself included.
function neighbours(pts, i, eps) {
  const out = [];
  for (let j = 0; j < pts.length; j++) if (dist(pts[i], pts[j]) <= eps) out.push(j);
  return out;
}
// A run that can be advanced one point at a time. label[i] is UNSEEN, NOISE or a cluster number;
// kind[i] is '', 'core', 'border' or 'noise'; queue holds the points the growing cluster still has to examine.
function dbscanStart(pts) {
  return { label: pts.map(() => UNSEEN), kind: pts.map(() => ''), queue: [], queued: pts.map(() => false), cluster: -1, clusters: 0, next: 0, focus: -1, steps: 0, done: pts.length === 0 };
}
// Examine one point. Returns what happened, for the story.
function dbscanStep(pts, eps, minPts, st) {
  if (st.done) return { type: 'done' };
  // neighbours that are not in any cluster yet wait in the queue (a point already claimed by an earlier cluster stays there)
  const enqueue = nb => { const added = []; for (const j of nb) if (st.label[j] < 0 && !st.queued[j]) { st.queued[j] = true; st.queue.push(j); added.push(j); } return added; };
  let ev;
  if (st.queue.length) {
    // the cluster being grown reaches the next point in its queue
    const i = st.queue.shift(), wasNoise = st.label[i] === NOISE, nb = neighbours(pts, i, eps);
    st.queued[i] = false; st.label[i] = st.cluster;
    if (nb.length >= minPts) { st.kind[i] = 'core'; ev = { type: 'core', i, nb, added: enqueue(nb) }; }
    else { st.kind[i] = 'border'; ev = { type: 'border', i, nb, wasNoise }; }
  } else {
    // no cluster is growing: take the next point nobody has looked at
    while (st.next < pts.length && st.label[st.next] !== UNSEEN) st.next++;
    const i = st.next, nb = neighbours(pts, i, eps);
    if (nb.length >= minPts) { st.cluster = st.clusters++; st.label[i] = st.cluster; st.kind[i] = 'core'; ev = { type: 'seed', i, nb, added: enqueue(nb) }; }
    else { st.label[i] = NOISE; st.kind[i] = 'noise'; ev = { type: 'noise', i, nb }; }
  }
  st.focus = ev.i; st.steps++; ev.cluster = st.cluster;
  if (!st.queue.length) {
    ev.closed = ev.type !== 'noise';                       // the queue ran dry: this cluster is complete
    while (st.next < pts.length && st.label[st.next] !== UNSEEN) st.next++;
    if (st.next >= pts.length) st.done = true;
  }
  return ev;
}
// The whole run at once: the same steps, without stopping to look.
function dbscan(pts, eps, minPts) {
  const st = dbscanStart(pts);
  while (!st.done) dbscanStep(pts, eps, minPts, st);
  st.focus = -1;
  return st;
}
const count = (st, kind) => st.kind.filter(k => k === kind).length;
// For each point, the distance to its (minPts − 1)-th nearest other point: the smallest radius at which it would be a core point.
function kDistances(pts, minPts) {
  return pts.map(p => { const d = pts.map(q => dist(p, q)).sort((a, b) => a - b); return minPts - 1 < d.length ? d[minPts - 1] : Infinity; });
}
// K-means, for comparison only: Lloyd's algorithm from k-means++ starts, best of several.
function kmeans(pts, k, seed = 1, starts = 10) {
  const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2, r = rng(seed);
  const near = (p, cs) => { let b = 0; for (let j = 1; j < cs.length; j++) if (d2(p, cs[j]) < d2(p, cs[b])) b = j; return b; };
  let best = null;
  for (let s = 0; s < starts; s++) {
    let cs = [pts[r.int(pts.length)]].map(p => ({ x: p.x, y: p.y }));
    while (cs.length < k) {
      const w = pts.map(p => d2(p, cs[near(p, cs)])), total = w.reduce((a, b) => a + b, 0);
      let u = r() * total, pick = pts.length - 1;
      for (let i = 0; i < pts.length; i++) { u -= w[i]; if (u < 0) { pick = i; break; } }
      cs.push({ x: pts[pick].x, y: pts[pick].y });
    }
    let assign = pts.map(p => near(p, cs));
    for (let round = 0; round < 200; round++) {
      cs = cs.map((c, j) => { let sx = 0, sy = 0, n = 0; pts.forEach((p, i) => { if (assign[i] === j) { sx += p.x; sy += p.y; n++; } }); return n ? { x: sx / n, y: sy / n } : c; });
      const next = pts.map(p => near(p, cs));
      if (next.every((a, i) => a === assign[i])) break;
      assign = next;
    }
    const sum = pts.reduce((t, p, i) => t + d2(p, cs[assign[i]]), 0);
    if (!best || sum < best.sum) best = { cents: cs, assign, sum };
  }
  return best;
}
// Datasets: a shape, plus a few stray points that belong to nothing. `label` is the shape a point was drawn from (-1 for a stray).
function makeData(kind, seed) {
  const r = rng(seed), stray = n => Array.from({ length: n }, () => ({ x: r.range(-4, 4), y: r.range(-3.6, 3.6), label: -1 }));
  const blob = (cx, cy, sd, n, label) => Array.from({ length: n }, () => ({ x: r.normal(cx, sd), y: r.normal(cy, sd), label }));
  const ring = (rad, n, label) => Array.from({ length: n }, () => { const t = r.range(0, 2 * Math.PI), d = rad + r.normal(0, 0.1); return { x: d * Math.cos(t), y: d * Math.sin(t), label }; });
  if (kind === 'blobs') return data.blobs(r, { n: 45, spread: 0.45 }).concat(stray(12));
  if (kind === 'rings') return ring(1, 50, 0).concat(ring(2.8, 130, 1), stray(6));
  // two tight groups with a narrow gap between them, and one loose group: three groups to the eye
  if (kind === 'density') return blob(-2.2, 1.1, 0.17, 45, 0).concat(blob(-1.2, 1.1, 0.17, 45, 1), blob(1.5, -0.7, 1.0, 50, 2));
  return data.moons(r, { n: 150, noise: 0.13 }).concat(stray(10));
}

/* ---------- page ---------- */
const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'down', 'cross', 'circle'];
const EPS0 = 0.55, MIN0 = 5, SEED0 = 3;
// settings that suit each shape, applied when the shape is chosen
const PRESET = { moons: [EPS0, MIN0], blobs: [0.7, 5], rings: [0.75, 4], density: [0.25, 5] };
const S = { kind: 'moons', seed: SEED0, pts: [], eps: EPS0, minPts: MIN0, st: null, live: false, ev: null, hover: -1, km: null, showKm: false, kd: [], kTop: 1 };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (ids, max = 14) => ids.slice(0, max).map(i => i + 1).join(', ') + (ids.length > max ? `, … (${ids.length - max} more)` : '');
const colorOf = k => theme.series(k % 8);

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'DBSCAN');
const transport = new Transport(mainCard, { speed: 12, onStep: stepOnce, onReset: () => restart() });
const epsSlider = ui.slider(mainCard, { label: 'radius', min: 0.05, max: 2, step: 0.01, value: S.eps, format: v => fmt(v, 2), hint: 'how far a point looks for neighbours (eps)', onInput: v => { S.eps = v; fitK(); changed('radius'); } });
const minSlider = ui.slider(mainCard, { label: 'minimum points', min: 2, max: 12, step: 1, value: S.minPts, format: v => String(Math.round(v)), hint: 'how many points a circle must hold, its own centre included, to count as dense', onInput: v => { S.minPts = Math.round(v); changed('minimum'); } });
ui.slider(mainCard, { label: 'speed', min: 1, max: 60, step: 1, value: 12, format: v => `${Math.round(v)} a second`, onInput: v => { transport.speed = v; } });

const nowCard = ui.card(side, 'Right now');
const read = ui.readout(nowCard, [['clusters', 'clusters'], ['core', 'core points'], ['border', 'border points'], ['noise', 'noise points'], ['unseen', 'not visited'], ['queue', 'in the queue']]);
// A legend with the marks the plot draws (the kit's legend has dots, lines and squares only). Colours come straight from the tokens.
const MARK = { dot: '<circle cx="7" cy="7" r="5" fill="currentColor"/>', ring: '<circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/>', cross: '<path d="M3 3 L11 11 M11 3 L3 11" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>', small: '<circle cx="7" cy="7" r="3" fill="currentColor"/>' };
const legend = document.createElement('div'); legend.className = 'db-legend';
legend.innerHTML = [['core point', '--s1', 'dot'], ['border point', '--s1', 'ring'], ['noise', '--ink-muted', 'cross'], ['not visited', '--ink-faint', 'small'], ['in the queue', '--gilt', 'ring']]
  .map(([text, token, m]) => `<span><svg viewBox="0 0 14 14" style="color:var(${token})" aria-hidden="true">${MARK[m]}</svg>${text}</span>`).join('');
nowCard.appendChild(legend);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['moons', 'two moons'], ['blobs', 'three groups'], ['rings', 'two rings'], ['density', 'mixed densities']], value: S.kind, onChange: v => { S.kind = v; setParams(...PRESET[v]); newData(); } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; dataChanged(); restart(); } });
const kmCheck = ui.check(dataCard, { label: 'shade what k-means does with the same points', value: false, onChange: v => { S.showKm = v; refreshKm(); if (v) kmStory(); plot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'What k-means makes of two moons', text: 'The same points, split by k-means with k = 2, shaded behind DBSCAN’s answer.', run: () => {
    setData('moons', SEED0); setParams(EPS0, MIN0); showResult(); kmCheck.set(true);
  } },
  { title: 'A radius that is too small', text: 'At 0.14 few circles hold enough points. The moons crumble into scraps and noise.', run: () => { kmCheck.set(false); setData('moons', SEED0); setParams(0.14, MIN0); showResult(); } },
  { title: 'A radius that is too big', text: 'At 1.3 the circles reach across the gap, and the two moons fuse into one cluster.', run: () => { kmCheck.set(false); setData('moons', SEED0); setParams(1.3, MIN0); showResult(); } },
  { title: 'Mixed densities', text: 'Two tight groups and one loose group. No single radius finds all three.', run: () => {
    kmCheck.set(false); setData('density', 5); setParams(0.25, 5); showResult();
    const c = count(S.st, 'noise');
    story.set({ step: 'experiment', title: 'One radius cannot fit two densities', body: `The eye sees three groups: two tight ones side by side at the top left and a loose one at the lower right. At radius <b>${fmt(S.eps, 2)}</b> the two tight groups are separate clusters, but the loose group has too few neighbours per circle and falls apart: <b>${plural(c, 'point')}</b> ${c === 1 ? 'is' : 'are'} noise. Now raise the radius slowly. Before the loose group holds together, the circles bridge the narrow gap and the two tight groups fuse into one. DBSCAN has a single radius for the whole picture, so it cannot treat a dense region and a thin one differently.` });
  } },
  { title: 'Read the radius off the curve', text: 'The right-hand plot shows how far each point must look. The bend is the place to cut.', run: () => {
    kmCheck.set(false); setData('moons', SEED0); setParams(EPS0, MIN0); showResult();
    story.set({ step: 'experiment', title: 'Choosing the radius from the data', body: `For each point, the right-hand plot shows the distance to its ${ordinal(S.minPts - 1)} nearest other point: the smallest radius at which that point would be a core point. The points are sorted, so the long flat stretch is the crowd inside the moons and the steep end is the strays. A radius just above the flat stretch, where the curve <b>bends upward</b>, makes the crowd core and leaves the strays out. Click anywhere on that plot, or drag the gold line, to set the radius there.` });
  } },
]);

/* ---------- left: the points ---------- */
const plot = new Plot('#plot', {
  x: [-4.4, 4.4], y: [-4.4, 4.4], equal: true, xLabel: 'x', yLabel: 'y', title: 'the points',
  draw(p) {
    const st = S.st, ink = theme.c('--ink'), gilt = theme.c('--gilt');
    if (S.showKm && S.km) {
      // k-means' answer as plain shades of ink, so its regions are not mistaken for DBSCAN's cluster colours
      const k = S.km.cents.length, shades = S.km.cents.map((_, j) => alpha(ink, 0.03 + 0.13 * j / Math.max(1, k - 1)));
      const near = (x, y) => { let b = 0, bd = Infinity; S.km.cents.forEach((c, j) => { const d = (x - c.x) ** 2 + (y - c.y) ** 2; if (d < bd) { bd = d; b = j; } }); return b; };
      const g = p.g, r = p.rect, res = 6;
      for (let py = r.T; py < r.T + r.H; py += res) for (let px = r.L; px < r.L + r.W; px += res) { const w = p.world(px + res / 2, py + res / 2); g.fillStyle = shades[near(w.x, w.y)]; g.fillRect(px, py, res, res); }
    }
    if (!st) return;
    const f = st.focus;
    if (f >= 0 && S.pts[f]) {   // the point being examined: its circle and the neighbours inside it
      p.circle(S.pts[f].x, S.pts[f].y, S.eps, { fill: alpha(gilt, 0.1), color: gilt, width: 2 });
      if (S.ev && S.ev.nb) for (const j of S.ev.nb) if (j !== f) p.line(S.pts[f].x, S.pts[f].y, S.pts[j].x, S.pts[j].y, { color: alpha(gilt, 0.55), width: 1 });
    }
    const h = S.hover;
    if (h >= 0 && S.pts[h]) p.circle(S.pts[h].x, S.pts[h].y, S.eps, { fill: alpha(ink, 0.06), color: theme.c('--ink-muted'), width: 1.5, dash: [5, 4] });
    const hov = h >= 0 && S.pts[h] ? new Set(neighbours(S.pts, h, S.eps)) : null;
    S.pts.forEach((q, i) => {
      const k = st.label[i], kind = st.kind[i];
      if (st.queued[i]) p.dot(q.x, q.y, { color: gilt, r: 8.5, fill: false, width: 2 });
      if (hov && hov.has(i)) p.dot(q.x, q.y, { color: ink, r: 7.5, fill: false, width: 1.5 });
      if (k >= 0 && kind === 'core') p.dot(q.x, q.y, { color: colorOf(k), shape: SHAPES[k % 8], r: 5 });
      else if (k >= 0) p.dot(q.x, q.y, { color: colorOf(k), shape: SHAPES[k % 8], r: 4.5, fill: false, width: 2 });
      else if (kind === 'noise') p.dot(q.x, q.y, { color: theme.c('--ink-muted'), shape: 'cross', r: 4.5, ring: false });
      else p.dot(q.x, q.y, { color: theme.c('--ink-faint'), r: 3.5, ring: false });
    });
    if (f >= 0 && S.pts[f]) p.dot(S.pts[f].x, S.pts[f].y, { color: ink, r: 9, fill: false, width: 2.5 });
    if (S.showKm && S.km) S.km.cents.forEach(c => { p.dot(c.x, c.y, { color: ink, r: 9, shape: 'diamond', ringColor: theme.c('--plot-ground') }); p.text(c.x, c.y, 'k-means centre', { dx: 14, dy: -14, size: 11, bg: true }); });
  },
});
const nearPoint = at => { let b = -1, bd = Infinity; S.pts.forEach((q, i) => { const a = plot.px(q.x, q.y), c = plot.px(at.x, at.y), d = Math.hypot(a[0] - c[0], a[1] - c[1]); if (d < bd) { bd = d; b = i; } }); return bd <= 14 ? b : -1; };
plot.draggable(() => S.pts, {
  onDrag(q, _, at) { q.x = at.x; q.y = at.y; dataChanged(); showResult('You moved a point. '); },
  onTap(q, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); S.hover = -1; dataChanged(); showResult('One point was removed. '); } },
});
plot.on('click', at => { S.pts.push({ x: at.x, y: at.y, label: -1 }); dataChanged(); showResult('One point was added. '); });
plot.on('move', at => {
  const i = nearPoint(at);
  if (i !== S.hover) { S.hover = i; plot.request(); }
  if (i < 0) return plot.tip(null);
  const n = neighbours(S.pts, i, S.eps).length, is = S.st.kind[i];
  plot.tip(`point ${i + 1}\n${plural(n, 'point')} within ${fmt(S.eps, 2)}, itself included\n${n >= S.minPts ? 'dense enough: a core point' : `needs ${S.minPts} to be a core point`}${is ? `\nnow: ${is}${S.st.label[i] >= 0 ? ', cluster ' + (S.st.label[i] + 1) : ''}` : ''}`, S.pts[i].x, S.pts[i].y);
});
plot.on('leave', () => { if (S.hover >= 0) { S.hover = -1; plot.request(); } plot.tip(null); });

/* ---------- right: how far each point has to look ---------- */
const kHandle = { x: 0, y: 0 };
const kPlot = new Plot('#kdist', {
  x: [0, 1], y: [0, 1], xLabel: 'points, most crowded first', yLabel: 'distance', title: 'distance to the nearest few',
  draw(p) {
    const n = S.kd.length, v = p.view;
    if (!n) { p.text((v.x[0] + v.x[1]) / 2, (v.y[0] + v.y[1]) / 2, 'no points', { align: 'center', color: theme.c('--ink-muted') }); return; }
    const core = S.kd.filter(d => d <= S.eps).length, gilt = theme.c('--gilt');
    p.rect2(v.x[0], v.y[0], v.x[1], S.eps, { fill: alpha(gilt, 0.08) });
    p.path(S.kd.map((d, i) => [i + 1, Math.min(d, v.y[1] * 2)]), { color: theme.series(0), width: 2 });
    S.kd.forEach((d, i) => { if (n <= 220) p.dot(i + 1, Math.min(d, v.y[1] * 2), { color: d <= S.eps ? theme.series(0) : theme.c('--ink-muted'), r: 2.2, ring: false }); });
    p.line(v.x[0], S.eps, v.x[1], S.eps, { color: gilt, width: 2 });
    p.text(v.x[0], S.eps, `radius ${fmt(S.eps, 2)}: ${core} of ${n} are core`, { dx: 8, dy: -10, size: 11, bg: true });
    kHandle.x = v.x[1] - (v.x[1] - v.x[0]) * 0.06; kHandle.y = S.eps;
    p.dot(kHandle.x, kHandle.y, { color: gilt, r: 7, ringColor: theme.c('--ink') });
  },
});
const setEpsFromPlot = y => { epsSlider.set(clamp(Math.round(y * 100) / 100, 0.05, 2), true); S.eps = epsSlider.value; changed('radius'); };
kPlot.draggable(() => [kHandle], { radius: 18, onDrag(_, __, at) { setEpsFromPlot(at.y); } });
kPlot.on('click', at => setEpsFromPlot(at.y));
kPlot.on('move', at => { const i = clamp(Math.round(at.x) - 1, 0, S.kd.length - 1); if (S.kd.length) kPlot.tip(`${ordinal(i + 1)} most crowded point\n${ordinal(S.minPts - 1)} nearest other point is ${fmt(S.kd[i], 3)} away`, i + 1, Math.min(S.kd[i], kPlot.view.y[1])); });
kPlot.on('leave', () => kPlot.tip(null));
function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

/* ---------- examine one point ---------- */
function stepOnce() {
  if (!S.pts.length) { story.set({ title: 'No points', body: 'Click the left picture to add some.' }); return true; }
  if (S.live) { S.st = dbscanStart(S.pts); S.live = false; }   // a finished result was on screen: start the scan over
  const st = S.st, ev = dbscanStep(S.pts, S.eps, S.minPts, st);
  S.ev = ev;
  const n = ev.nb.length, id = ev.i + 1, c = ev.cluster + 1, q = S.pts[ev.i];
  const counted = `points within ${fmt(S.eps, 2)} of point ${id} at (${fmt(q.x, 2)}, ${fmt(q.y, 2)}): ${list(ev.nb)}\nthat is ${n}, and the minimum is ${S.minPts}: ${n} ${n >= S.minPts ? '≥' : '<'} ${S.minPts} → <em>${n >= S.minPts ? 'core point' : 'not dense'}</em>`;
  const queue = `\nqueue (${st.queue.length}): ${st.queue.length ? list(st.queue) : 'empty'}`;
  let title, body;
  if (ev.type === 'seed') {
    title = `Point ${id} starts cluster ${c}`;
    body = `No cluster was growing, so the scan took the next point nobody had looked at. Its circle holds <b>${plural(n, 'point')}</b>, itself included, which reaches the minimum of ${S.minPts}: this is a dense place, and point ${id} is a <b>core point</b>. It starts a new cluster. ${ev.added.length ? `Its ${plural(ev.added.length, 'neighbour')} not yet in a cluster ${ev.added.length === 1 ? 'goes' : 'go'} into the <b>queue</b> (ringed in gold) to be examined next.` : ''}`;
  } else if (ev.type === 'noise') {
    title = `Point ${id} is not in a dense place`;
    body = `Its circle holds only <b>${plural(n, 'point')}</b>, fewer than the minimum of ${S.minPts}. It is marked <b>noise</b> for now. If a cluster later grows close enough to reach it, it will be taken in as a border point.`;
  } else if (ev.type === 'core') {
    title = `Point ${id} joins cluster ${c} and spreads it`;
    body = `It was waiting in the queue because a core point of cluster ${c} can reach it. Its own circle holds <b>${plural(n, 'point')}</b>, so it is a core point too, and the cluster keeps growing through it: ${ev.added.length ? `${plural(ev.added.length, 'new neighbour')} ${ev.added.length === 1 ? 'joins' : 'join'} the queue.` : 'all its neighbours are already in the cluster or in the queue.'}`;
  } else {
    title = ev.wasNoise ? `Point ${id} was noise; now it is on the edge of cluster ${c}` : `Point ${id} joins cluster ${c} as a border point`;
    body = `A core point of cluster ${c} can reach it, so it belongs to the cluster. But its own circle holds only <b>${plural(n, 'point')}</b>, fewer than ${S.minPts}, so it is a <b>border point</b>: it is in the cluster and the cluster does not grow through it.`;
  }
  if (ev.closed) body += ` The queue is now empty, so cluster ${c} is complete with ${plural(st.label.filter(l => l === ev.cluster).length, 'point')}.`;
  if (st.done) {
    st.focus = -1;
    story.set({ step: `done after ${st.steps} steps`, title: summary(st), body: `Every point has been looked at exactly once. ${plural(count(st, 'core'), 'point')} ${count(st, 'core') === 1 ? 'is a core point' : 'are core points'}, ${count(st, 'border')} sit on the edge of a cluster as border points, and ${count(st, 'noise')} ${count(st, 'noise') === 1 ? 'is' : 'are'} noise. Nobody told DBSCAN how many clusters to find: the radius and the minimum decided. Move either slider and the answer changes at once.`, math: counted });
  } else story.set({ step: `step ${st.steps}`, title, body, math: counted + queue });
  refresh();
  return st.done;
}
const summary = st => `${plural(st.clusters, 'cluster')} and ${plural(count(st, 'noise'), 'noise point')}`;

/* ---------- keeping the page in step with the state ---------- */
function refresh() {
  const st = S.st;
  read.set('clusters', String(st.clusters), true);
  read.set('core', String(count(st, 'core'))); read.set('border', String(count(st, 'border'))); read.set('noise', String(count(st, 'noise')));
  read.set('unseen', String(st.label.filter(l => l === UNSEEN).length)); read.set('queue', String(st.queue.length));
  plot.request(); kPlot.request();
}
// Back to the beginning: nothing visited.
function restart(note) {
  transport.pause(); S.st = dbscanStart(S.pts); S.live = false; S.ev = null; transport.rearm();
  story.set({ step: 'ready', title: S.pts.length ? 'Nothing has been looked at yet' : 'No points', body: S.pts.length
    ? (note || '') + `Hover over any point: the dashed circle is its <b>neighbourhood</b>, everything within the radius of ${fmt(S.eps, 2)}. DBSCAN asks one question of each point: does its circle hold at least ${S.minPts} points, itself included? Press <b>step</b> to ask it of one point, or <b>run</b> to go through them all.`
    : 'Click the left picture to add points.' });
  refresh();
}
// Show the finished result for the current points and settings, at once.
function showResult(note = '') {
  transport.pause(); S.st = dbscan(S.pts, S.eps, S.minPts); S.live = true; S.ev = null; transport.rearm();
  refreshKm();
  if (!S.pts.length) return restart();
  story.set({ step: 'result', title: `Radius ${fmt(S.eps, 2)}, minimum ${S.minPts}: ${summary(S.st)}`, body: note + `This is the finished answer for these settings: ${count(S.st, 'core')} core points, ${count(S.st, 'border')} border points and ${count(S.st, 'noise')} noise. Filled marks are core points, hollow marks are border points, grey crosses are noise. Press <b>step</b> or <b>run</b> to watch it being found from the start, one point at a time.` });
  refresh();
}
function changed(what) {
  if (what === 'minimum') dataChanged();
  showResult();
}
// The k-distance curve depends on the points and on the minimum, not on the radius.
function dataChanged() {
  S.kd = kDistances(S.pts, S.minPts).sort((a, b) => a - b);
  const finite = S.kd.filter(Number.isFinite);
  S.kTop = finite.length ? Math.max(0.6, finite[Math.floor((finite.length - 1) * 0.93)] * 1.35) : 1;   // tall enough for the bend, not for the farthest stray
  kPlot.host.querySelector('.lab-plot-title').textContent = `distance to the ${ordinal(S.minPts - 1)} nearest other point`;
  fitK();
}
// Frame the curve, and keep the radius line in the frame. Not called while the line is being dragged on the plot itself:
// a frame that grew under the pointer would run away with it.
function fitK() { kPlot.setView({ x: [0, Math.max(2, S.kd.length + 1)], y: [0, Math.max(S.kTop, S.eps * 1.15)] }); }
function refreshKm() {
  if (!S.showKm || S.pts.length < 2) { S.km = null; return; }
  S.km = kmeans(S.pts, clamp(dbscan(S.pts, S.eps, S.minPts).clusters, 2, 8), 1);
}
function kmStory() {
  if (!S.km) return;
  story.set({ step: 'compare', title: `K-means with k = ${S.km.cents.length}, behind DBSCAN’s answer`, body: `The pale and dark areas of the ground are the regions k-means gives its ${S.km.cents.length} centres on these same points, and the diamonds are the centres. K-means can only cut the plane with straight borders halfway between centres, so it slices through any shape that is not a round lump. The colours of the points are DBSCAN’s clusters: it follows the crowd from neighbour to neighbour, so a cluster can bend.` });
}
function setParams(eps, minPts) { S.eps = eps; S.minPts = minPts; epsSlider.set(eps, true); minSlider.set(minPts, true); dataChanged(); }
function setData(kind, seed) { S.kind = kind; S.seed = seed; dataSeg.set(kind, true); S.pts = makeData(kind, seed).map(q => ({ x: q.x, y: q.y, label: q.label })); S.hover = -1; dataChanged(); }
function newData() { setData(S.kind, S.seed); refreshKm(); restart(); }
newData();
