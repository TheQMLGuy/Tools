// K-means clustering (Lloyd's algorithm). Two steps repeat: every point joins its nearest centroid, then every
// centroid moves to the mean of its points. Neither step can raise the within-cluster sum of squares.
// Everything on screen is computed from the points on screen, including the elbow chart and the "best found" figure.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
// Index of the centroid nearest to p. A tie goes to the lower index.
function nearest(p, cents) {
  let best = -1, bd = Infinity;
  for (let k = 0; k < cents.length; k++) { const d = dist2(p, cents[k]); if (d < bd) { bd = d; best = k; } }
  return best;
}
// The assign step: every point joins its nearest centroid.
const assignStep = (pts, cents) => pts.map(p => nearest(p, cents));
// The move step: every centroid goes to the mean of its points. A centroid that owns no points has no mean, so it stays.
function moveStep(pts, assign, cents) {
  const sum = cents.map(() => ({ x: 0, y: 0, n: 0 }));
  pts.forEach((p, i) => { const s = sum[assign[i]]; if (s) { s.x += p.x; s.y += p.y; s.n++; } });
  return cents.map((c, k) => (sum[k].n ? { x: sum[k].x / sum[k].n, y: sum[k].y / sum[k].n, n: sum[k].n } : { x: c.x, y: c.y, n: 0 }));
}
// What k-means lowers: the squared distance from each point to its own centroid, added up over all points.
const wcss = (pts, assign, cents) => pts.reduce((s, p, i) => s + (assign[i] >= 0 ? dist2(p, cents[assign[i]]) : 0), 0);
// A random start: k different points of the data, every point as likely as any other.
function startRandom(pts, k, r) {
  return r.shuffle(pts.map((_, i) => i)).slice(0, k).map(i => ({ x: pts[i].x, y: pts[i].y }));
}
// k-means++: the first centroid is a random point. Each later one is a point drawn with probability
// proportional to its squared distance from the nearest centroid already chosen, so far-away points are favoured.
function startPlusPlus(pts, k, r) {
  const first = pts[r.int(pts.length)], cents = [{ x: first.x, y: first.y }];
  while (cents.length < k) {
    const d = pts.map(p => dist2(p, cents[nearest(p, cents)])), total = d.reduce((a, b) => a + b, 0);
    let pick = r.int(pts.length);
    if (total > 0) { let u = r() * total; pick = pts.length - 1; for (let i = 0; i < pts.length; i++) { u -= d[i]; if (u < 0) { pick = i; break; } } }
    cents.push({ x: pts[pick].x, y: pts[pick].y });
  }
  return cents;
}
// Both steps, repeated until a whole round changes nothing.
function lloyd(pts, start, maxRounds = 300) {
  let cents = start.map(c => ({ x: c.x, y: c.y })), assign = assignStep(pts, cents), rounds = 1;
  for (; rounds < maxRounds; rounds++) {
    cents = moveStep(pts, assign, cents);
    const next = assignStep(pts, cents);
    if (next.every((a, i) => a === assign[i])) break;
    assign = next;
  }
  return { cents, assign, wcss: wcss(pts, assign, cents), rounds };
}
// The elbow: for each k from 1 to kmax, the lowest sum reached from several k-means++ starts.
const STARTS = 30;
function elbow(pts, kmax, seed = 1) {
  const out = [];
  for (let k = 1; k <= kmax; k++) {
    if (k > pts.length) { out.push(NaN); continue; }
    const r = rng(seed * 100 + k); let best = Infinity;
    for (let s = 0; s < STARTS; s++) best = Math.min(best, lloyd(pts, startPlusPlus(pts, k, r)).wcss);
    out.push(best);
  }
  return out;
}
// Many runs from each kind of start: how often does each end more than 5% above the best sum any run reached?
function tally(pts, k, runs = 60, seed = 11) {
  const go = (start, r) => Array.from({ length: runs }, () => { const s = start(pts, k, r); return { start: s, wcss: lloyd(pts, s).wcss }; });
  const random = go(startRandom, rng(seed)), plus = go(startPlusPlus, rng(seed + 1));
  const best = Math.min(...random.map(x => x.wcss), ...plus.map(x => x.wcss));
  const stuck = list => list.filter(x => x.wcss > best * 1.05).length;
  return { runs, best, random: stuck(random), plus: stuck(plus), worst: random.reduce((a, b) => (b.wcss > a.wcss ? b : a)) };
}
function makeData(kind, seed) {
  const r = rng(seed);
  if (kind === 'moons') return data.moons(r, { n: 100, noise: 0.16 });
  if (kind === 'rings') return data.circles(r, { n: 100, noise: 0.14, inner: 0.9, outer: 2.8 });
  if (kind === 'spread') return Array.from({ length: 90 }, () => ({ x: r.range(-3.6, 3.6), y: r.range(-3.4, 3.4) }));
  return data.blobs(r, { n: 30 });
}

/* ---------- page ---------- */
const KMAX = 8, SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'down', 'cross', 'circle'];
const S = { kind: 'blobs', seed: 4, pts: [], k: 3, init: 'random', initSeed: 34, start: [], cents: [], assign: [], assigned: false, phase: 'assign', step: 0, trails: [], lines: true, regions: true, switched: null, moved: null, best: [] };
const copy = cs => cs.map(c => ({ x: c.x, y: c.y }));
const sum = () => wcss(S.pts, S.assign, S.cents);
const bestForK = () => S.best[S.k - 1];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'K-means');
const transport = new Transport(mainCard, { speed: 2.5, onStep: stepOnce, onReset: () => toStart('Back to the starting centroids.') });
const kSlider = ui.slider(mainCard, {
  label: 'k, the number of centroids', min: 1, max: KMAX, step: 1, value: S.k, format: v => String(Math.round(v)),
  onInput: v => { S.k = Math.round(v); elbowChart.mark(S.k); placeStart(); },
});
const initSeg = ui.seg(mainCard, { label: 'where the centroids start', options: [['random', 'random points'], ['plus', 'k-means++']], value: S.init, onChange: v => { S.init = v; placeStart(); } });
ui.button(ui.row(mainCard), { label: 'new start', onClick: () => { S.initSeed++; placeStart(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['sum', 'sum of squares'], ['best', 'best found, same k'], ['switched', 'points that switched'], ['moved', 'farthest centroid move']]);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['blobs', 'three groups'], ['moons', 'two moons'], ['rings', 'two rings'], ['spread', 'no groups']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; refreshElbow(); placeStart(); } });
ui.check(dataCard, { label: 'draw each point’s line to its centroid', value: S.lines, onChange: v => { S.lines = v; plot.request(); } });
ui.check(dataCard, { label: 'shade the ground each centroid owns', value: S.regions, onChange: v => { S.regions = v; plot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'A start that gets stuck', text: 'Two centroids begin inside one group. They split it between them and never leave.', run: () => {
    setData('blobs', 4); setK(3);
    S.start = [{ x: -2.5, y: -1.4 }, { x: -1.5, y: -1.4 }, { x: 1, y: 0.55 }];
    toStart('Two centroids start inside the lower left group and the third sits between the other two groups.'); transport.run();
  } },
  { title: 'Random start against k-means++', text: 'Run 60 starts of each kind on these points and count how many end badly.', run: () => {
    if (S.pts.length < S.k) return;
    const t = tally(S.pts, S.k);
    initSeg.set('random', true); S.init = 'random'; S.start = copy(t.worst.start); toStart();
    story.set({ step: 'experiment', title: `${t.random} of ${t.runs} random starts ended badly; ${t.plus} of ${t.runs} k-means++ starts did`, body: `Each start was run until it stopped. “Badly” means its sum of squares ended more than 5% above the lowest any run reached, <b>${fmt(t.best)}</b>. The worst random start, which ended at <b>${fmt(t.worst.wcss)}</b>, is on screen now. Press <b>run</b> and watch where it goes wrong.` });
  } },
  { title: 'Two moons', text: 'Two crescents that any eye can tell apart. K-means cuts straight across both.', run: () => {
    setData('moons', 4); setK(2); initSeg.set('plus', true); S.init = 'plus'; placeStart(); transport.run();
  } },
  { title: 'No groups, no elbow', text: 'Points scattered evenly. Compare the elbow chart with the one for three groups.', run: () => {
    setData('spread', 4); setK(3); placeStart();
    story.set({ step: 'experiment', title: 'An elbow chart with no elbow', body: `These points were scattered evenly, so there are no groups to find. The lower chart shows the best sum of squares for each k: it slides down smoothly and no k stands out. Now pick <b>three groups</b> under Data: the curve drops steeply until k = 3 and is nearly flat after it. That bend is the elbow.` });
  } },
  { title: 'Do it by hand', text: 'Drag the centroids and try to reach the best sum yourself.', run: () => {
    if (S.pts.length < S.k) return;
    toStart(); S.assign = assignStep(S.pts, S.cents); S.assigned = true;
    edited('Your turn');
    story.set({ step: 'your move', title: 'Place the centroids yourself', body: `Drag the numbered diamonds. Every point stays with whichever centroid is nearest, and the sum of squares in the panel is your score: <b>${fmt(sum())}</b> now. The lowest found for k = ${S.k} is <b>${fmt(bestForK())}</b>. When you are close, press <b>step</b> and see how little is left to fix.` });
  } },
]);

/* ---------- the stage: two charts beside the data ---------- */
const mkChart = (title, opts) => { const host = document.createElement('div'); host.className = 'lab-chart'; ui.card('#charts', title).appendChild(host); return new Chart(host, opts); };
const chart = mkChart('Sum of squares after each step', { series: [{ name: 'sum of squares' }], xLabel: 'step', yMin: 0 });
const elbowChart = mkChart('Elbow: best sum of squares for each k', { series: [{ name: 'best sum' }], xLabel: 'k', yMin: 0, mark: S.k });

const plot = new Plot('#plot', {
  x: [-4.4, 4.4], y: [-4.4, 4.4], equal: true, xLabel: 'x', yLabel: 'y', title: 'the points and the centroids',
  draw(p) {
    if (S.regions && S.cents.length > 1) shade(p, (x, y) => nearest({ x, y }, S.cents));
    if (S.lines && S.assigned) S.pts.forEach((q, i) => { const c = S.cents[S.assign[i]]; if (c) p.line(q.x, q.y, c.x, c.y, { color: alpha(theme.series(S.assign[i]), 0.5), width: 1 }); });
    // where each centroid has been
    for (const t of S.trails) {
      if (t.length < 2) continue;
      p.path(t, { color: theme.c('--ink-muted'), width: 1.5 });
      t.slice(0, -1).forEach(q => p.dot(q.x, q.y, { color: theme.c('--ink-muted'), r: 2.5, ring: false }));
    }
    p.dots(S.pts.map((q, i) => ({ x: q.x, y: q.y, label: S.assign[i] })), {
      r: 4.5, shape: q => (q.label < 0 ? 'circle' : SHAPES[q.label % SHAPES.length]), color: q => (q.label < 0 ? theme.c('--ink-faint') : theme.series(q.label)),
    });
    S.cents.forEach((c, k) => {
      p.dot(c.x, c.y, { color: theme.series(k), r: 11, shape: 'diamond', ringColor: theme.c('--ink') });
      p.text(c.x, c.y, String(k + 1), { align: 'center', size: 11, weight: 800, color: theme.c('--plot-ring'), dy: 0.5 });
    });
  },
});
// Tint the ground by its nearest centroid. The cells are whole pixels that never overlap, so the tint stays even
// and the grid still shows through (the kit's regions() overlaps its cells by half a pixel, which leaves a hatch).
function shade(p, classOf, opacity = 0.17, res = 6) {
  const g = p.g, r = p.rect, cols = [];
  for (let py = r.T; py < r.T + r.H; py += res) for (let px = r.L; px < r.L + r.W; px += res) {
    const w = p.world(px + res / 2, py + res / 2), k = classOf(w.x, w.y);
    if (k >= 0) { g.fillStyle = cols[k] || (cols[k] = alpha(theme.series(k), opacity)); g.fillRect(px, py, res, res); }
  }
}
// centroids first, so a centroid sitting on a point is the thing you grab
plot.draggable(() => S.cents, { radius: 18, onDrag(c, k, at) { c.x = at.x; c.y = at.y; edited(`You moved centroid ${k + 1}`); } });
plot.draggable(() => S.pts, {
  onDrag(q, _, at) { q.x = at.x; q.y = at.y; dataChanged('The points changed'); },
  onTap(q, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); S.assign.splice(i, 1); dataChanged('One point was removed'); } },
});
plot.on('click', at => { S.pts.push({ x: at.x, y: at.y }); S.assign.push(-1); dataChanged('One point was added'); });
plot.on('move', at => {
  if (!S.cents.length) return plot.tip(null);
  const near = nearest(at, S.cents);
  plot.tip(S.cents.map((c, k) => `to centroid ${k + 1}: ${fmt(Math.sqrt(dist2(at, c)), 2)}${k === near && S.cents.length > 1 ? '  nearest' : ''}`).join('\n'), at.x, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- one half-step of k-means ---------- */
function stepOnce() {
  if (!S.pts.length || S.pts.length < S.k) { story.set({ title: 'Not enough points', body: `K-means needs at least as many points as centroids: there are ${plural(S.pts.length, 'point')} and k is ${S.k}. Click the picture to add points, or lower k.` }); return true; }
  const before = S.assigned ? sum() : null;
  let done = false, title, body, math;
  S.step++;
  if (S.phase === 'assign') {
    const next = assignStep(S.pts, S.cents), first = !S.assigned;
    const changed = next.map((a, i) => a !== S.assign[i]), switched = changed.filter(Boolean).length;
    const ex = Math.max(0, changed.indexOf(true)), q = S.pts[ex];
    S.assign = next; S.assigned = true; S.phase = 'move'; S.switched = switched;
    const after = sum(); chart.push(after);
    math = `point ${ex + 1} at (${fmt(q.x, 2)}, ${fmt(q.y, 2)})\n` +
      S.cents.map((c, k) => `  squared distance to centroid ${k + 1} = ${fmt(dist2(q, c))}${k === next[ex] ? '   <em>nearest</em>' : ''}`).join('\n') +
      `\nsum of squares ${before === null ? '' : fmt(before) + ' → '}<em>${fmt(after)}</em>`;
    const atMeans = moveStep(S.pts, S.assign, S.cents).every((m, k) => dist2(m, S.cents[k]) < 1e-18);
    if (!first && switched === 0 && atMeans) { done = true; ({ title, body } = finished(after, 'No point switched, and every centroid already sits at the mean of its points.')); }
    else if (first) { title = 'Every point joins its nearest centroid'; body = `Each point measured its distance to all ${plural(S.k, 'centroid')} and took the colour of the closest. The thin lines are those distances; squared and added up they make the <b>sum of squares</b>, the one number k-means tries to make small. Next, each centroid will move to the middle of its own points.`; }
    else { title = switched ? `${plural(switched, 'point')} switched sides` : 'No point switched'; body = `The centroids moved last step, so some points found that a different centroid is now closer. A point only switches to a shorter line, so the sum cannot go up.`; }
  } else {
    const next = moveStep(S.pts, S.assign, S.cents), moves = next.map((m, k) => Math.sqrt(dist2(m, S.cents[k])));
    math = next.map((m, k) => (m.n ? `centroid ${k + 1}: mean of ${plural(m.n, 'point')} = (${fmt(m.x)}, ${fmt(m.y)})   moved ${fmt(moves[k])}` : `centroid ${k + 1}: owns no points, so it stays at (${fmt(m.x)}, ${fmt(m.y)})`)).join('\n');
    S.cents = copy(next); S.cents.forEach((c, k) => S.trails[k] && S.trails[k].push({ x: c.x, y: c.y }));
    S.phase = 'assign'; S.moved = Math.max(...moves);
    const after = sum(); chart.push(after);
    math += `\nsum of squares ${fmt(before)} → <em>${fmt(after)}</em>`;
    const empty = next.filter(m => !m.n).length;
    if (assignStep(S.pts, S.cents).every((a, i) => a === S.assign[i])) { done = true; ({ title, body } = finished(after, S.moved > 1e-9 ? 'The centroids moved to their means one last time, and no point ended up closer to a different centroid.' : 'No centroid had to move, and no point is closer to a different centroid.')); }
    else { title = 'Every centroid moves to the mean of its points'; body = `The mean of a set of points is the spot with the smallest total squared distance to them, so this step cannot raise the sum either.` + (empty ? ` <b>${plural(empty, 'centroid')}</b> owns no points at all and has nowhere to go: a real k-means run can strand a centroid like this.` : '') + ` The borders moved with the centroids, so some points now sit on the wrong side. The next step fixes that.`; }
  }
  story.set({ step: `step ${S.step} · round ${Math.ceil(S.step / 2)}`, title, body, math });
  refresh();
  return done;
}
// The words for the last step: it stopped, and was the place it stopped any good?
function finished(after, what) {
  const best = bestForK(), stuck = Number.isFinite(best) && after > best * 1.02 + 1e-9;
  if (Number.isFinite(best) && after < best) { S.best[S.k - 1] = after; showElbow(); }
  const why = `${what} So neither step can change anything now, and k-means stops with a sum of squares of <b>${fmt(after)}</b>. `;
  return stuck
    ? { title: 'It stopped, but it is stuck', body: why + `That is not the best there is: the lowest of ${STARTS} k-means++ starts with the same k is <b>${fmt(best)}</b>. K-means only ever improves the arrangement it has, and from here neither of its two moves helps. Press <b>new start</b> to try other starting places.` }
    : { title: 'Nothing changes any more', body: why + (Number.isFinite(best) ? `That matches the lowest of ${STARTS} k-means++ starts with the same k (${fmt(Math.min(best, after))}).` : '') };
}

/* ---------- keeping the page in step with the state ---------- */
function refresh() {
  read.set('sum', S.assigned && S.pts.length ? fmt(sum()) : '—', true);
  read.set('best', Number.isFinite(bestForK()) ? fmt(bestForK()) : '—');
  read.set('switched', S.switched === null ? '—' : String(S.switched));
  read.set('moved', S.moved === null ? '—' : fmt(S.moved));
  plot.request();
}
function showElbow() { elbowChart.set(0, [NaN, ...S.best]); elbowChart.mark(S.k); }
function refreshElbow() { S.best = elbow(S.pts, KMAX); showElbow(); }
let elbowTimer = 0;
const elbowSoon = () => { clearTimeout(elbowTimer); elbowTimer = setTimeout(() => { refreshElbow(); refresh(); }, 140); };
// Put the centroids back on their starting places, with no point assigned yet.
function toStart(note) {
  transport.pause();
  S.cents = copy(S.start); S.assign = S.pts.map(() => -1); S.assigned = false; S.phase = 'assign'; S.step = 0; S.switched = S.moved = null;
  S.trails = S.cents.map(c => [{ x: c.x, y: c.y }]);
  chart.clear(); chart.push(NaN); transport.rearm();   // the chart's first slot is step 0, before any point has a centroid
  if (S.pts.length < S.k) story.set({ step: 'ready', title: S.pts.length ? 'Not enough points' : 'No points', body: `Click the picture to add points. K-means needs at least as many points as centroids (k is ${S.k}).` });
  else story.set({ step: 'ready', title: `${S.k === 1 ? 'One centroid' : S.k + ' centroids'}, no groups yet`, body: (note ? note + ' ' : '') + `The numbered diamonds are the <b>centroids</b>: each is a guess at where the centre of one group is. The shading shows which centroid is nearest to every spot. No point belongs to a group yet. Press <b>step</b> and every point will join its nearest centroid, or press <b>run</b> to keep going until nothing changes.` });
  refresh();
}
// Choose new starting centroids with the chosen method.
function placeStart(note) {
  const k = Math.min(S.k, S.pts.length);
  S.start = k ? (S.init === 'plus' ? startPlusPlus : startRandom)(S.pts, k, rng(S.initSeed * 1000 + S.k)) : [];
  toStart(note);
}
// Something was moved by hand. Points stay with their nearest centroid; the run starts again from here.
function edited(note) {
  transport.pause();
  if (S.cents.length < S.k) return placeStart();
  if (S.assigned) S.assign = assignStep(S.pts, S.cents);
  S.phase = S.assigned ? 'move' : 'assign'; S.step = 0; S.switched = S.moved = null;
  S.trails = S.cents.map(c => [{ x: c.x, y: c.y }]);
  chart.clear(); chart.push(S.assigned && S.pts.length ? sum() : NaN);
  transport.rearm();
  story.set({ step: 'your move', title: note, body: S.assigned
    ? `Every point is with its nearest centroid, which gives a sum of squares of <b>${fmt(sum())}</b>. Press <b>step</b>: each centroid will move to the mean of its own points.`
    : `Press <b>step</b> and every point will join its nearest centroid.` });
  refresh();
}
function dataChanged(note) { elbowSoon(); edited(note); }
function setK(k) { S.k = k; kSlider.set(k, true); elbowChart.mark(k); }
function setData(kind, seed) { S.kind = kind; S.seed = seed; dataSeg.set(kind, true); S.pts = makeData(kind, seed).map(q => ({ x: q.x, y: q.y })); refreshElbow(); }
function newData() { setData(S.kind, S.seed); placeStart(); }
newData();
