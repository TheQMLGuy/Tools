// K-nearest neighbours. To name a query point: measure its distance to every labelled point, keep the k nearest,
// let them vote. Nothing is trained. Everything on screen is computed from the points on screen: the neighbours,
// the vote, the shaded ground, and the accuracy of every k (each point left out in turn and named by the rest).
import { Plot, Chart, Transport, ui, theme, rng, fmt, alpha, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const DIST = {
  euclid: (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by),             // the straight line
  manhattan: (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by), // across, then up
};
// Every labelled point with its distance to (x, y), nearest first. Equal distances keep their order in the list.
// `skip` leaves one point out (for leave-one-out).
function neighbours(pts, x, y, metric, skip = -1) {
  const d = DIST[metric], out = [];
  for (let i = 0; i < pts.length; i++) if (i !== skip) out.push({ i, d: d(x, y, pts[i].x, pts[i].y), label: pts[i].label });
  return out.sort((a, b) => a.d - b.d || a.i - b.i);
}
// The k nearest vote. Plain: one vote each. Weighted: a vote of 1 / distance, so a close neighbour counts for more;
// a neighbour at distance 0 would have an infinite vote, so then only the neighbours at distance 0 count, one vote each.
// A tie goes to the tied class whose nearest member is closest.
// `trace`, if given, receives the winner after each neighbour is added (the winner for k = 1, 2, 3, ...).
function vote(nb, k, nClasses, weighted, trace = null) {
  const kk = Math.min(k, nb.length), votes = new Array(nClasses).fill(0), first = new Array(nClasses).fill(Infinity);
  const exact = weighted && kk > 0 && nb[0].d === 0;
  let winner = -1;
  for (let r = 0; r < kk; r++) {
    const q = nb[r];
    if (first[q.label] === Infinity) first[q.label] = r;
    votes[q.label] += !weighted ? 1 : exact ? (q.d === 0 ? 1 : 0) : 1 / q.d;
    if (trace || r === kk - 1) {
      winner = -1;
      for (let c = 0; c < nClasses; c++) if (first[c] < Infinity && (winner < 0 || votes[c] > votes[winner] || (votes[c] === votes[winner] && first[c] < first[winner]))) winner = c;
      if (trace) trace.push(winner);
    }
  }
  const tied = winner >= 0 && votes.filter((v, c) => first[c] < Infinity && v === votes[winner]).length > 1;
  return { votes, winner, tied, exact, top: nb.slice(0, kk) };
}
// The same vote without building the sorted list: find how far the k-th nearest is, then count everything nearer.
// The shaded ground asks this thousands of times per picture. It gives the same answer as vote() everywhere.
function makeClassifier(pts, k, metric, weighted, nClasses) {
  const n = pts.length, d = DIST[metric], kk = Math.min(k, n);
  const xs = Float64Array.from(pts, p => p.x), ys = Float64Array.from(pts, p => p.y), ls = Int8Array.from(pts, p => p.label);
  const dist = new Float64Array(n), sorted = new Float64Array(n), votes = new Float64Array(nClasses), minD = new Float64Array(nClasses), minI = new Int32Array(nClasses);
  return (x, y) => {
    if (!n) return -1;
    for (let i = 0; i < n; i++) dist[i] = d(x, y, xs[i], ys[i]);
    sorted.set(dist); sorted.sort();
    const t = sorted[kk - 1], exact = weighted && sorted[0] === 0;
    let atT = 0; for (let r = kk - 1; r >= 0 && sorted[r] === t; r--) atT++;      // how many of the k places go to points exactly t away
    votes.fill(0); minD.fill(Infinity);
    for (let i = 0; i < n; i++) {
      const di = dist[i];
      if (di > t) continue;
      if (di === t) { if (atT === 0) continue; atT--; }
      const c = ls[i];
      votes[c] += !weighted ? 1 : exact ? (di === 0 ? 1 : 0) : 1 / di;
      if (di < minD[c]) { minD[c] = di; minI[c] = i; }
    }
    let win = -1;
    for (let c = 0; c < nClasses; c++) {
      if (minD[c] === Infinity) continue;
      if (win < 0 || votes[c] > votes[win] || (votes[c] === votes[win] && (minD[c] < minD[win] || (minD[c] === minD[win] && minI[c] < minI[win])))) win = c;
    }
    return win;
  };
}
// For every k, two scores. `loo`: each point is taken out in turn and named by the rest (k = 1 .. n − 1): the honest one.
// `seen`: each point is named with itself still in the data (k = 1 .. n): at k = 1 it is always right.
function accuracyCurves(pts, metric, weighted, nClasses) {
  const n = pts.length, loo = new Array(Math.max(0, n - 1)).fill(0), seen = new Array(n).fill(0);
  pts.forEach((p, i) => {
    const all = neighbours(pts, p.x, p.y, metric), rest = all.filter(q => q.i !== i), a = [], b = [];
    vote(all, n, nClasses, weighted, a); vote(rest, n - 1, nClasses, weighted, b);
    a.forEach((w, k) => { if (w === p.label) seen[k]++; });
    b.forEach((w, k) => { if (w === p.label) loo[k]++; });
  });
  return { loo: loo.map(c => c / n), seen: seen.map(c => c / n) };
}
// Data sets with classes of different sizes and a few points that carry the wrong label, as real data does.
function makeData(kind, seed) {
  const r = rng(seed), out = [];
  const blob = (cx, cy, sd, n, label) => { for (let i = 0; i < n; i++) out.push({ x: r.normal(cx, sd), y: r.normal(cy, sd), label }); };
  let strays = 4;
  if (kind === 'moons') {
    for (let i = 0; i < 64; i++) {
      const top = i < 36, t = Math.PI * r(), x = top ? Math.cos(t) : 1 - Math.cos(t), y = top ? Math.sin(t) : 0.5 - Math.sin(t);
      out.push({ x: (x - 0.5) * 3.2 + r.normal(0, 0.24), y: (y - 0.25) * 2.6 + r.normal(0, 0.24), label: top ? 0 : 1 });
    }
    strays = 2;
  } else if (kind === 'checks') {
    blob(-2.2, 1.6, 0.62, 17, 0); blob(2.2, -1.6, 0.62, 17, 0); blob(-2.2, -1.6, 0.62, 13, 1); blob(2.2, 1.6, 0.62, 13, 1);
    strays = 2;
  } else { blob(-1.9, -0.8, 0.9, 28, 0); blob(2.0, -0.6, 0.9, 22, 1); blob(0.1, 1.4, 0.9, 16, 2); }
  const nC = 1 + Math.max(...out.map(p => p.label));
  for (let s = 0; s < strays; s++) { const p = out[r.int(out.length)]; if (!p.stray) { p.label = (p.label + 1 + r.int(nC - 1)) % nC; p.stray = true; } }
  for (const p of out) { p.x = clamp(p.x, -4.9, 4.9); p.y = clamp(p.y, -3.4, 3.4); }
  return out;
}

/* ---------- page ---------- */
const NAMES = ['circles', 'squares', 'triangles'], ONE = ['a circle', 'a square', 'a triangle'], NC = 3;
const S = { kind: 'groups', seed: 5, pts: [], k: 5, kWant: 5, metric: 'euclid', weighted: false, q: { x: -1.45, y: 0.6 }, walk: null, place: 'query', regions: true, curves: { loo: [], seen: [] }, ans: null, ver: 0 };
const pct = v => (Number.isFinite(v) ? (100 * v).toFixed(1) + '%' : '—');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const kNow = () => Math.min(S.k, S.pts.length);
const voteNum = v => (S.weighted ? fmt(v, 2) : String(v));
const votesText = votes => NAMES.map((nm, c) => `${nm} ${voteNum(votes[c])}`).join(' · ');
const bestK = () => { let b = -1; S.curves.loo.forEach((v, i) => { if (b < 0 || v > S.curves.loo[b]) b = i; }); return b + 1; };

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'The neighbours');
const transport = new Transport(mainCard, { speed: 3, onStep: stepOnce, onReset: () => { S.walk = null; show(); } });
const kSlider = ui.slider(mainCard, {
  label: 'k, how many neighbours vote', min: 1, max: 66, step: 1, value: S.k, format: v => String(Math.round(v)),
  onInput: v => { S.kWant = Math.round(v); changed(); },
});
const metricSeg = ui.seg(mainCard, { label: 'how distance is measured', options: [['euclid', 'straight line'], ['manhattan', 'city blocks']], value: S.metric, onChange: v => { S.metric = v; changed(); } });
const weightCheck = ui.check(mainCard, { label: 'a closer neighbour gets a bigger vote (1 ÷ distance)', value: S.weighted, onChange: v => { S.weighted = v; changed(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['pred', 'the query is called'], ['best', 'best k'], ['loo', 'right when left out'], ['seen', 'right on seen points']]);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['groups', 'three groups'], ['moons', 'two moons'], ['checks', 'four corners']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const placeSeg = ui.seg(dataCard, { label: 'a click places', options: [['query', 'the query'], ['0', 'a circle'], ['1', 'a square'], ['2', 'a triangle']], value: S.place, onChange: v => { S.place = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; changed(); } });
ui.check(dataCard, { label: 'shade the ground by what each spot would be called', value: S.regions, onChange: v => { S.regions = v; plot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'k = 1 memorises', text: 'A few points carry the wrong label. With one neighbour, each of them rules its own island.', run: () => {
    setup('groups', 5, 1, 'euclid', false);
    // the wrongly labelled point that stands furthest from everything else has the biggest island
    let s = null, far = -1;
    S.pts.forEach((p, i) => { if (!p.stray) return; const d = neighbours(S.pts, p.x, p.y, 'euclid', i)[0].d; if (d > far) { far = d; s = p; } });
    if (!s) return changed();
    const off = Math.min(0.3, 0.4 * far);     // beside it, and still nearer to it than to anything else
    S.q = { x: s.x + 0.87 * off, y: s.y + 0.49 * off };
    changed();
    const b = bestK();
    experiment('One neighbour believes every label, even a wrong one', `The query sits beside ${ONE[s.label]} that is surrounded by another class, and with k = 1 that single point decides. Asked about points it already holds, k = 1 scores <b>${pct(S.curves.seen[0])}</b>, because every point is its own nearest neighbour. With each point left out and named by the rest it scores <b>${pct(S.curves.loo[0])}</b>, against <b>${pct(S.curves.loo[b - 1])}</b> for k = ${b}. Slide k up and watch the islands dissolve.`);
  } },
  { title: 'k = every point', text: 'Let all the points vote on every question. The answer stops depending on where you ask.', run: () => {
    setup('groups', 5, 999, 'euclid', false); changed();
    const n = S.pts.length, counts = NAMES.map((_, c) => S.pts.filter(p => p.label === c).length), w = S.ans.winner;
    experiment('Everyone votes, so the biggest class always wins', `With k = ${n} the same ${n} points vote wherever the query stands, so the answer never changes: <b>${NAMES[w]}</b>, the class with the most points (${counts[w]} of ${n}). The whole ground is one colour. Drag the query anywhere and nothing happens. A k this large has stopped looking at what is near.`);
  } },
  { title: 'Read the best k off the chart', text: 'Leave each point out, ask the rest, and count how often they are right. Do it for every k.', run: () => {
    setup(S.kind, S.seed, bestK() || 1, S.metric, S.weighted); changed();
    const b = kNow();
    experiment(`k = ${b} is right most often on points it has not seen`, `The chart tests every k on these points. The <b>left out</b> curve takes each point away in turn and asks the others what it is: at k = ${b} they are right <b>${pct(S.curves.loo[b - 1])}</b> of the time, the highest of any k. The <b>seen</b> curve leaves the point in, which flatters small k: at k = 1 it reads ${pct(S.curves.seen[0])} on any data. Trust the left-out curve.`);
  } },
  { title: 'City blocks', text: 'Measure distance along the axes instead of straight across. Some spots change their answer.', run: () => {
    setup(S.kind, S.seed, Math.min(Math.max(S.k, 3), 9), 'manhattan', false);
    const a = makeClassifier(S.pts, S.k, 'euclid', false, NC), b = makeClassifier(S.pts, S.k, 'manhattan', false, NC), spot = findSpot((x, y) => a(x, y) !== b(x, y));
    if (spot) S.q = spot;
    changed();
    experiment('The same points, a different idea of near', `Distance is now across plus up, so each link is drawn as two legs and the dashed outline of equally far spots is a diamond instead of a circle. ` + (spot ? `The query stands where that matters: by straight lines it would be called <b>${NAMES[a(spot.x, spot.y)]}</b>, by city blocks it is called <b>${NAMES[S.ans.winner]}</b>.` : `On these points no spot changes its answer at k = ${kNow()}.`) + ` Switch back to <b>straight line</b> to compare.`);
  } },
  { title: 'A bigger vote for closer neighbours', text: 'Weigh each vote by 1 ÷ distance. One very close neighbour can beat several far ones.', run: () => {
    setup(S.kind, S.seed, Math.max(S.k === S.pts.length ? 7 : S.k, 5), 'euclid', true);
    const a = makeClassifier(S.pts, S.k, 'euclid', false, NC), b = makeClassifier(S.pts, S.k, 'euclid', true, NC), spot = findSpot((x, y) => a(x, y) !== b(x, y));
    if (spot) S.q = spot;
    changed();
    experiment('Near neighbours speak louder', `Each of the ${kNow()} neighbours now votes with a weight of 1 ÷ its distance. ` + (spot ? `Counting heads here would give <b>${NAMES[a(spot.x, spot.y)]}</b>; weighing by distance gives <b>${NAMES[S.ans.winner]}</b>, because its neighbours are the close ones.` : `On these points no spot changes its answer at k = ${kNow()}.`) + ` A point at distance 0 gets the whole say, so on points it already holds this model is always right, at every k: look at the seen curve.`);
  } },
]);

/* ---------- the stage: the vote and the accuracy of every k, beside the data ---------- */
const voteCard = ui.card('#col', 'The vote');
const voteBox = document.createElement('div'); voteBox.className = 'kn-vote'; voteCard.appendChild(voteBox);
const verdictBox = document.createElement('div'); verdictBox.className = 'kn-verdict'; voteCard.appendChild(verdictBox);
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; ui.card('#col', 'Share named right, for every k').appendChild(chartHost);
const chart = new Chart(chartHost, {
  series: [{ name: 'left out', get color() { return theme.c('--gilt-ink'); } }, { name: 'seen', get color() { return theme.c('--ink-muted'); }, dash: [4, 3] }],
  xLabel: 'k', yMin: 0, yMax: 1, mark: S.k,
});

const plot = new Plot('#plot', {
  x: [-5.2, 5.2], y: [-3.7, 3.7], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'labelled points and the query',
  draw(p) {
    const a = S.ans; if (!a) return;
    const muted = theme.c('--ink-muted'), q = S.q, k = a.top.length, shown = S.walk === null ? k : Math.min(S.walk, k);
    if (S.regions && S.pts.length) drawRegions(p);
    if (S.walk === 0) for (const t of a.nb) link(p, t, alpha(muted, 0.4), 1);
    if (shown > 0) {
      const far = a.nb[shown - 1].d;      // everything inside this outline is nearer than the farthest neighbour shown
      if (S.metric === 'euclid') p.circle(q.x, q.y, far, { color: muted, width: 1.25, dash: [5, 5] });
      else p.path([[q.x + far, q.y], [q.x, q.y + far], [q.x - far, q.y], [q.x, q.y - far]], { close: true, color: muted, width: 1.25, dash: [5, 5] });
      for (let r = shown - 1; r >= 0; r--) link(p, a.nb[r], theme.series(a.nb[r].label), 2);
    }
    p.dots(S.pts, { r: 5 });
    for (let r = 0; r < shown; r++) { const t = S.pts[a.nb[r].i]; p.dot(t.x, t.y, { fill: false, color: theme.c('--gilt'), r: 8.5, width: 2 }); }
    if (shown <= 8) {   // each distance, written just beyond its neighbour, pushed further out if another label is in the way
      const placed = [], A = p.px(q.x, q.y);
      for (let r = 0; r < shown; r++) {
        const t = S.pts[a.nb[r].i], B = p.px(t.x, t.y), len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, ux = (B[0] - A[0]) / len, uy = (B[1] - A[1]) / len;
        let out = 1, X, Y;
        do { X = B[0] + 19 * out * ux; Y = B[1] + 15 * out * uy; out += 0.8; } while (out < 5 && placed.some(o => Math.abs(o[0] - X) < 36 && Math.abs(o[1] - Y) < 16));
        placed.push([X, Y]);
        p.text(t.x, t.y, fmt(a.nb[r].d, 2), { size: 10.5, mono: true, align: 'center', bg: true, color: theme.c('--ink'), dx: X - B[0], dy: Y - B[1] });
      }
    }
    const named = (S.walk === null || S.walk > k) && a.winner >= 0;
    p.dot(q.x, q.y, { shape: 'diamond', r: 12.5, fill: false, color: theme.c('--gilt'), width: 2.5 });
    p.dot(q.x, q.y, { shape: 'diamond', r: 8, color: named ? theme.series(a.winner) : theme.c('--ground-raised'), ringColor: theme.c('--ink') });
  },
});
// One link from the query to a labelled point: a straight line, or the two legs of a city-block walk.
function link(p, t, color, width) {
  const q = S.q, to = S.pts[t.i];
  if (S.metric === 'euclid') p.line(q.x, q.y, to.x, to.y, { color, width });
  else p.path([[q.x, q.y], [to.x, q.y], [to.x, to.y]], { color, width });
}
// The ground, tinted by what a query standing there would be called. The answer for each cell is kept until the
// points or the settings change, so moving the query does not recompute it.
let ground = null;
function drawRegions(p) {
  const res = 6, r = p.rect, nx = Math.ceil(r.W / res), ny = Math.ceil(r.H / res), key = [S.ver, nx, ny, r.L, r.T, r.W, r.H].join(' ');
  if (!ground || ground.key !== key) {
    const f = makeClassifier(S.pts, S.k, S.metric, S.weighted, NC), cls = new Int8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const w = p.world(r.L + (i + 0.5) * res, r.T + (j + 0.5) * res); cls[j * nx + i] = f(w.x, w.y); }
    ground = { key, cls };
  }
  const g = p.g, cols = NAMES.map((_, c) => alpha(theme.series(c), 0.17));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = ground.cls[j * nx + i]; if (c >= 0) { g.fillStyle = cols[c]; g.fillRect(r.L + i * res, r.T + j * res, res, res); } }
}
// A spot where `differs` is true: deep inside such a patch, and with its neighbours close by.
function findSpot(differs) {
  const nx = 46, ny = 32, at = (i, j) => ({ x: -4.6 + 9.2 * i / (nx - 1), y: -3.2 + 6.4 * j / (ny - 1) }), cell = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const w = at(i, j); cell.push(differs(w.x, w.y)); }
  let best = null, top = -Infinity;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!cell[j * nx + i]) continue;
    let s = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (i + di >= 0 && i + di < nx && j + dj >= 0 && j + dj < ny && cell[(j + dj) * nx + i + di]) s++;
    const w = at(i, j), nb = neighbours(S.pts, w.x, w.y, 'euclid'), score = s - 3 * nb[Math.min(S.k, nb.length) - 1].d;
    if (score > top) { top = score; best = w; }
  }
  return best;
}

plot.draggable(() => [S.q], { radius: 17, onDrag(q, _, at) { q.x = at.x; q.y = at.y; asked(); } });
plot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; changed(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); changed(); } },
});
plot.on('click', at => {
  if (S.place === 'query') { S.q = { x: at.x, y: at.y }; asked(); }
  else { S.pts.push({ x: at.x, y: at.y, label: +S.place }); changed(); }
});
plot.on('move', at => {
  if (!S.pts.length) return plot.tip(null);
  const v = vote(neighbours(S.pts, at.x, at.y, S.metric), S.k, NC, S.weighted);
  plot.tip(`asked here: ${NAMES[v.winner]}\n${NAMES.map((nm, c) => (v.votes[c] ? `${nm} ${voteNum(v.votes[c])}` : '')).filter(Boolean).join(' · ')}`, at.x, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- the search, one neighbour at a time ---------- */
// S.walk is null when the whole answer is on screen. Stepping starts the search over: 0 = every distance measured,
// r = the r nearest found, k + 1 = the vote counted.
function stepOnce() {
  if (!S.pts.length) { show(); return true; }
  const k = kNow();
  S.walk = S.walk === null ? 0 : S.walk + 1;
  transport.speed = k > 12 ? 14 : 3;
  show();
  return S.walk > k;
}

/* ---------- words ---------- */
function distText(t) {
  const dx = fmt(Math.abs(t.x - S.q.x), 2), dy = fmt(Math.abs(t.y - S.q.y), 2);
  return S.metric === 'euclid' ? `√(${dx}² + ${dy}²)` : `${dx} + ${dy}`;
}
function nbLine(t, r) {
  const p = S.pts[t.i];
  return `${r + 1}. ${ONE[t.label]} at (${fmt(p.x, 2)}, ${fmt(p.y, 2)}): ${distText(p)} = <em>${fmt(t.d)}</em>` + (S.weighted && !S.ans.exact ? `, vote 1 ÷ ${fmt(t.d)} = ${fmt(1 / t.d)}` : '');
}
// The arithmetic of the whole answer: the nearest neighbours, then the count.
function answerMath(most = 5) {
  const a = S.ans, k = a.top.length, lines = a.top.slice(0, most).map(nbLine);
  if (k > most) lines.push(`… and ${k - most} more, the farthest ${fmt(a.top[k - 1].d)} away`);
  lines.push(`votes: ${votesText(a.votes)} → <em>${NAMES[a.winner]}</em>`);
  return lines.join('\n');
}
function headcount(top) {
  const parts = NAMES.map((nm, c) => { const m = top.filter(t => t.label === c).length; return m ? plural(m, nm.slice(0, -1)) : ''; }).filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0];
}
function tell() {
  const n = S.pts.length, a = S.ans, k = a.top.length;
  if (!n) return story.set({ step: 'no points', title: 'Nobody to ask', body: 'There are no labelled points, so there are no neighbours to vote. Under <b>a click places</b> choose a shape, then click the picture to add points.' });
  const dName = S.metric === 'euclid' ? 'straight-line' : 'city-block';
  if (S.walk === 0) {
    const near = a.nb[0], far = a.nb[n - 1];
    return story.set({ step: `step 1 of ${k + 2}`, title: 'Measure the distance to every labelled point', body: `Nothing was learned ahead of time. To answer one question the model measures the ${dName} distance from the gold diamond to each of the <b>${n}</b> labelled points: the faint lines. Next it will pick out ${k === 1 ? 'the nearest one' : 'the ' + k + ' nearest'}.`,
      math: `distance = ${S.metric === 'euclid' ? '√(across² + up²)' : 'across + up'}\nnearest:  ${ONE[near.label]} at (${fmt(S.pts[near.i].x, 2)}, ${fmt(S.pts[near.i].y, 2)}): ${distText(S.pts[near.i])} = <em>${fmt(near.d)}</em>\nfarthest: ${ONE[far.label]} at (${fmt(S.pts[far.i].x, 2)}, ${fmt(S.pts[far.i].y, 2)}): ${distText(S.pts[far.i])} = <em>${fmt(far.d)}</em>` });
  }
  if (S.walk !== null && S.walk <= k) {
    const r = S.walk, t = a.top[r - 1], sofar = vote(a.nb, r, NC, S.weighted);
    return story.set({ step: `step ${r + 1} of ${k + 2}`, title: `Neighbour ${r} of ${k}: ${ONE[t.label]}`, body: `The ${r === 1 ? 'closest' : 'next closest'} labelled point is ${ONE[t.label]}, <b>${fmt(t.d)}</b> away. It ${S.weighted && !a.exact ? `votes for ${NAMES[t.label]} with a weight of 1 ÷ ${fmt(t.d)}` : `casts one vote for ${NAMES[t.label]}`}. The dashed outline passes through it: nothing still unpicked is inside.`,
      math: `${nbLine(t, r - 1)}\nvotes so far: ${votesText(sofar.votes)}` });
  }
  const how = k === 1 ? `The single labelled point nearest the gold diamond is ${ONE[a.top[0].label]}, and it alone decides.`
    : `The ${k} labelled points nearest the gold diamond are ${headcount(a.top)}. ` + (S.weighted ? (a.exact ? 'One of them is at distance 0, so it gets the whole say.' : 'Each votes with a weight of 1 ÷ its distance, so a close neighbour counts for more than a far one.') : 'Each casts one vote and the most votes win.');
  const tie = a.tied ? ' The top classes are level, so the tie goes to the one whose nearest member is closest.' : '';
  const end = S.walk === null ? ' Press <b>step</b> to watch the search one neighbour at a time.' : ' That is the whole algorithm: measure, keep the nearest, count.';
  story.set({ step: S.walk === null ? `k = ${k}` : `step ${k + 2} of ${k + 2}`, title: a.tied ? `A tie, settled by the nearest neighbour: ${NAMES[a.winner]}` : `The query is called ${NAMES[a.winner]}`, body: how + tie + end, math: answerMath() });
}
// An experiment was set up from the list at the bottom of the side panel: say what to look at, and bring the picture back into view.
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: S.pts.length ? answerMath(2) : '' });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
// Redraw everything from the state. The answer for the query is worked out here, once.
function show() {
  const nb = neighbours(S.pts, S.q.x, S.q.y, S.metric);
  S.ans = { nb, ...vote(nb, S.k, NC, S.weighted) };
  const a = S.ans, k = a.top.length, n = S.pts.length, b = bestK();
  const named = S.walk === null || S.walk > k, shown = S.walk === null ? k : Math.min(S.walk, k);
  read.set('pred', named && a.winner >= 0 ? NAMES[a.winner] : '—', true);
  read.set('best', b ? String(b) : '—');
  read.set('loo', k >= 1 && k <= n - 1 ? pct(S.curves.loo[k - 1]) : '—');
  read.set('seen', k >= 1 ? pct(S.curves.seen[k - 1]) : '—');
  paintVote();
  verdictBox.innerHTML = !n ? 'No labelled points yet.' : named ? `Called <b>${NAMES[a.winner]}</b>${a.tied ? ', after a tie' : ''}: ${S.weighted ? `${voteNum(a.votes[a.winner])} of ${voteNum(a.votes.reduce((s, v) => s + v, 0))} vote weight` : `${a.votes[a.winner]} of ${k} votes`}.` : `${shown} of ${plural(k, 'neighbour')} found so far.`;
  chart.mark(k || null);
  tell();
  plot.request();
}
// The bars: the votes cast so far, as shares of the whole. Painted again when the theme flips, because the colours change.
function paintVote() {
  const a = S.ans; if (!a) return;
  const k = a.top.length, part = vote(a.nb, S.walk === null ? k : Math.min(S.walk, k), NC, S.weighted), total = part.votes.reduce((s, v) => s + v, 0) || 1;
  voteBox.innerHTML = NAMES.map((nm, c) => `<span class="kn-name"><i class="kn-sw is-${c}" style="color:${theme.series(c)}"></i>${nm}</span><span class="kn-bar"><i style="width:${(100 * part.votes[c] / total).toFixed(1)}%;background:${theme.series(c)}"></i></span><span class="kn-num">${voteNum(part.votes[c])}</span>`).join('');
}
// The query moved: the labelled points and the shaded ground stay as they are.
function asked() { transport.pause(); S.walk = null; transport.rearm(); show(); }
// The labelled points or a setting changed: every answer on the page is worked out again.
function changed() {
  const n = S.pts.length;
  // k can be at most the number of points; the k that was asked for comes back when there are enough points again
  kSlider.input.max = Math.max(1, n); S.k = clamp(S.kWant, 1, Math.max(1, n)); kSlider.set(S.k, true);
  S.ver++;
  S.curves = accuracyCurves(S.pts, S.metric, S.weighted, NC);
  chart.set(0, [NaN, ...S.curves.loo]); chart.set(1, [NaN, ...S.curves.seen]);
  asked();
}
// Load a data set and settings without redrawing yet (the experiments call changed() when they are ready).
function setup(kind, seed, k, metric, weighted) {
  if (kind !== S.kind || seed !== S.seed || !S.pts.length) { S.kind = kind; S.seed = seed; dataSeg.set(kind, true); S.pts = makeData(kind, seed); }
  S.k = S.kWant = Math.min(k, S.pts.length); S.metric = metric; S.weighted = weighted;
  metricSeg.set(metric, true); weightCheck.set(weighted, true);
}
function newData() { S.pts = makeData(S.kind, S.seed); changed(); }
theme.onChange(paintVote);
newData();

export { S, neighbours, vote, makeClassifier, accuracyCurves };
