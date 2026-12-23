// Gaussian naive Bayes. Fitting is counting and averaging: for each class a prior (its share of the points) and, for each
// feature, a mean and a variance, which together are a bell curve. To name a query, multiply prior × bell height at
// feature 1 × bell height at feature 2 for every class and share out the total. Everything on screen is computed from
// the points on screen, including the comparison with a model whose bells are allowed to tilt.
import { Plot, Transport, ui, theme, rng, fmt, alpha, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
// Variance as the plain average of squared distances from the mean (divide by the count, as scikit-learn's GaussianNB does).
const variance = (a, m = mean(a)) => a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length;
function fit(pts, nClasses) {
  const n = pts.length, cls = [];
  // A variance of exactly zero (a class of one point, or points in a row) would make a bell infinitely tall and thin.
  // Like scikit-learn, add a sliver to every variance: 1e-9 × the larger variance of the two features over all points.
  const eps = n ? Math.max(1e-9 * Math.max(variance(pts.map(p => p.x)), variance(pts.map(p => p.y))), 1e-12) : 1e-12;
  for (let c = 0; c < nClasses; c++) {
    const m = pts.filter(p => p.label === c);
    if (!m.length) { cls.push({ n: 0 }); continue; }
    const xs = m.map(p => p.x), ys = m.map(p => p.y), mu = [mean(xs), mean(ys)];
    cls.push({ n: m.length, prior: m.length / n, mu, v: [variance(xs, mu[0]) + eps, variance(ys, mu[1]) + eps],
      cov: m.reduce((s, p) => s + (p.x - mu[0]) * (p.y - mu[1]), 0) / m.length });   // how the two features move together: never used by naive Bayes
  }
  return { n, eps, cls };
}
// The bell curve (normal density) with mean mu and variance v, at x.
const pdf = (x, mu, v) => Math.exp(-((x - mu) ** 2) / (2 * v)) / Math.sqrt(2 * Math.PI * v);
const logpdf = (x, mu, v) => -((x - mu) ** 2) / (2 * v) - 0.5 * Math.log(2 * Math.PI * v);
// For each class: prior × p(x1 | class) × p(x2 | class). Multiplying the two bell heights is the naive step: it treats the
// features as independent within a class. The posterior is each product divided by their sum; the division is done on
// logarithms, so a query far from every class does not turn into 0 ÷ 0.
function posterior(model, x, y) {
  const parts = model.cls.map(c => (c.n ? { prior: c.prior, l1: pdf(x, c.mu[0], c.v[0]), l2: pdf(y, c.mu[1], c.v[1]), log: Math.log(c.prior) + logpdf(x, c.mu[0], c.v[0]) + logpdf(y, c.mu[1], c.v[1]) } : null));
  let top = -Infinity, winner = -1, sum = 0, total = 0;
  parts.forEach((q, c) => { if (q && q.log > top) { top = q.log; winner = c; } });
  parts.forEach(q => { if (q) { q.score = q.prior * q.l1 * q.l2; sum += Math.exp(q.log - top); total += q.score; } });
  return { parts, post: parts.map(q => (q ? Math.exp(q.log - top) / sum : 0)), winner, total };
}
// The same rule without the naive step: each class gets one bell over both features that is allowed to tilt
// (its full covariance). Only used to show what naive Bayes gives up.
function tiltedWinner(model, x, y) {
  let top = -Infinity, winner = -1;
  model.cls.forEach((c, k) => {
    if (!c.n) return;
    const a = c.v[0], d = c.v[1]; let b = c.cov, det = a * d - b * b;
    if (det < 1e-9 * a * d) { b = 0; det = a * d; }          // too few points to measure a tilt
    const dx = x - c.mu[0], dy = y - c.mu[1];
    const lg = Math.log(c.prior) - (d * dx * dx - 2 * b * dx * dy + a * dy * dy) / (2 * det) - 0.5 * Math.log(det);
    if (lg > top) { top = lg; winner = k; }
  });
  return winner;
}
const accuracy = (pts, nameOf) => (pts.length ? pts.filter(p => nameOf(p.x, p.y) === p.label).length / pts.length : NaN);
// Data sets. `cloud` is a group with its own spread along a long and a short direction, turned by `deg` degrees.
function makeData(kind, seed) {
  const r = rng(seed), out = [];
  const cloud = (cx, cy, long, short, deg, n, label) => {
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
    for (let i = 0; i < n; i++) { const a = r.normal(0, long), b = r.normal(0, short); out.push({ x: cx + a * c - b * s, y: cy + a * s + b * c, label }); }
  };
  if (kind === 'tilted') { cloud(-0.23, 0.5, 1.7, 0.28, 25, 34, 0); cloud(0.23, -0.5, 1.7, 0.28, 25, 30, 1); }
  else if (kind === 'crossed') { cloud(0, 0, 1.9, 0.3, 35, 34, 0); cloud(0, 0, 1.9, 0.3, -35, 30, 1); }
  else if (kind === 'rare') { cloud(-1.1, 0, 1, 1, 0, 50, 0); cloud(1.1, 0, 1, 1, 0, 8, 1); }
  else { cloud(-2.2, -0.5, 0.95, 0.5, 0, 28, 0); cloud(2.2, -0.7, 0.6, 0.85, 0, 22, 1); cloud(0.2, 1.6, 1.2, 0.42, 0, 16, 2); }
  for (const p of out) { p.x = clamp(p.x, -4.6, 4.6); p.y = clamp(p.y, -2.7, 2.7); }
  return out;
}

/* ---------- page ---------- */
const NAMES = ['circles', 'squares', 'triangles'], NC = 3, FEATURE = ['feature 1', 'feature 2'];
const BELL = 1.4;            // how tall the tallest bell is drawn, in world units
let X0 = -6.2, Y0 = -4.3;    // the two lines the bell curves stand on: just inside the left and bottom edges of the picture (set when it is drawn)
const SEED = { groups: 3, tilted: 2, crossed: 4, rare: 5 };     // for each data set, a draw that shows its point clearly
const S = { kind: 'groups', seed: SEED.groups, pts: [], q: { x: 0.2, y: 0.2 }, walk: null, place: 'query', regions: true, tilt: false, model: null, ans: null };
const pct = v => (Number.isFinite(v) ? (100 * v).toFixed(1) + '%' : '—');
// A bell height or a product of them: three significant digits, because these are often far smaller than 0.001.
const sig = v => {
  if (!Number.isFinite(v)) return fmt(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  return (a >= 1e-3 && a < 1e4 ? String(Number(v.toPrecision(3))) : v.toExponential(2).replace('e+', 'e')).replace(/-/g, '−');
};
// A coordinate or a mean: always plain decimals (the kit's fmt switches to powers of ten for small numbers, which reads badly for a mean near zero).
const fx = (v, d = 2) => { const t = v.toFixed(d); return (Number(t) === 0 ? (0).toFixed(d) : t).replace('-', '−'); };
const par = (v, d = 2) => { const t = fx(v, d); return t[0] === '−' ? `(${t})` : t; };     // the same, safe to put after a minus sign
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const present = () => (S.model ? S.model.cls.map((c, k) => k).filter(k => S.model.cls[k].n) : []);

// How much of the model is on screen. S.walk is null when all of it is; stepping rebuilds it piece by piece:
// 1 = the priors, then mean and variance for each class and feature, then one product per class, then the shares.
function reveal() {
  const C = present(), w = S.walk === null ? Infinity : S.walk, total = 2 + 3 * C.length;
  let now = null;
  if (S.walk !== null) {
    if (w === 1) now = { kind: 'priors' };
    else if (w <= 1 + 2 * C.length) now = { kind: 'fit', k: C[(w - 2) >> 1], j: (w - 2) & 1 };
    else if (w <= 1 + 3 * C.length) now = { kind: 'score', k: C[w - 2 - 2 * C.length] };
    else now = { kind: 'post' };
  }
  return { C, total, now, priors: w >= 1, fitted: (k, j) => w >= 2 + 2 * C.indexOf(k) + j, model: w >= 1 + 2 * C.length, scored: k => w >= 2 + 2 * C.length + C.indexOf(k), post: w >= total };
}

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'Build the model');
const transport = new Transport(mainCard, { speed: 1.4, onStep: stepOnce, onReset: () => { S.walk = null; show(); } });
const hintEl = document.createElement('div'); hintEl.className = 'lab-field-hint'; hintEl.textContent = 'The finished model is on screen. Step rebuilds it from nothing, one number at a time.'; mainCard.appendChild(hintEl);

const read = ui.readout(ui.card(side, 'Right now'), [['pred', 'the query is called'], ['sure', 'how sure'], ['acc', 'points named right'], ['full', 'if bells could tilt'], ['corr', 'strongest tilt in a class']]);

const dataCard = ui.card(side, 'Data');
const dataSeg = ui.seg(dataCard, { options: [['groups', 'upright groups'], ['tilted', 'tilted'], ['crossed', 'crossed']], value: S.kind, onChange: v => { S.kind = v; S.seed = SEED[v]; newData(); } });
const placeSeg = ui.seg(dataCard, { label: 'a click places', options: [['query', 'the query'], ['0', 'a circle'], ['1', 'a square'], ['2', 'a triangle']], value: S.place, onChange: v => { S.place = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; S.walk = null; changed(); } });
ui.check(dataCard, { label: 'shade the ground by the likeliest class', value: S.regions, onChange: v => { S.regions = v; plot.request(); } });
const tiltCheck = ui.check(dataCard, { label: 'draw each class’s real shape, tilt and all (dashed)', value: S.tilt, onChange: v => { S.tilt = v; plot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Tilted groups', text: 'Two streaks that lean the same way. The model can only draw upright ovals around them.', run: () => {
    load('tilted'); tiltCheck.set(true);
    // stand the query on the circles' own streak, as far out as naive Bayes still gets it wrong
    const m = fit(S.pts, NC), c = m.cls[0], ang = 0.5 * Math.atan2(2 * c.cov, c.v[0] - c.v[1]), long = Math.sqrt((c.v[0] + c.v[1]) / 2 + Math.hypot((c.v[0] - c.v[1]) / 2, c.cov));
    let spot = null;
    for (let t = 2.2; t >= -2.2 && !spot; t -= 0.1) { const x = c.mu[0] + t * long * Math.cos(ang), y = c.mu[1] + t * long * Math.sin(ang); if (posterior(m, x, y).winner !== 0 && tiltedWinner(m, x, y) === 0) spot = { x, y }; }
    S.q = spot || { x: c.mu[0] + 2 * long * Math.cos(ang), y: c.mu[1] + 2 * long * Math.sin(ang) };
    changed();
    const corr = c.cov / Math.sqrt(c.v[0] * c.v[1]), a = S.ans;
    experiment('The features move together, and the model cannot see it', `In each streak, feature 2 rises as feature 1 rises: among the circles their correlation is <b>${fmt(corr, 2)}</b>. Naive Bayes keeps a width and a height for each class and nothing else, so it draws the solid upright ovals, which overlap almost entirely. The dashed ovals are the real shapes. It names <b>${pct(accNaive())}</b> of these points right; the same rule with bells that may tilt names <b>${pct(accTilt())}</b>. The query stands on the circles' streak` + (spot ? `, and is called <b>${NAMES[a.winner]}</b>.` : ` and is called ${NAMES[a.winner]}.`));
  } },
  { title: 'Two groups in a cross', text: 'Any eye can tell these apart. Feature by feature, they are the same.', run: () => {
    load('crossed'); S.q = { x: 1.9, y: 1.25 }; tiltCheck.set(true); changed();
    const a = S.ans;
    experiment('Same centre, same width, same height: nothing to tell apart', `Look at the bell curves along the edges: for both features the two classes have almost the same bell. Everything that separates the circles from the squares is in how the features move together, and that is the one thing naive Bayes ignores. It names <b>${pct(accNaive())}</b> right, close to a coin toss; with bells that may tilt it would be <b>${pct(accTilt())}</b>. The query sits plainly on the circles' arm, yet the model gives circles only <b>${fmt(a.post[0], 3)}</b>.`);
  } },
  { title: 'One far point stretches a bell', text: 'Add a single circle far from the rest and watch the circles’ bell flatten.', run: () => {
    load('groups'); S.q = { x: 0.9, y: -0.7 }; tiltCheck.set(false);
    const before = fit(S.pts, NC), accBefore = accuracy(S.pts, (x, y) => posterior(before, x, y).winner), pBefore = posterior(before, S.q.x, S.q.y).post[0];
    S.pts.push({ x: 4.7, y: -0.5, label: 0 }); changed();
    experiment('A variance is an average of squares, so one far point counts a lot', `One circle was added far to the right. The variance of the circles' feature 1 went from <b>${fmt(before.cls[0].v[0], 2)}</b> to <b>${fmt(S.model.cls[0].v[0], 2)}</b>, so their bell along the bottom is wider and lower, and their oval now reaches into the squares. Points named right: ${pct(accBefore)} before, <b>${pct(accNaive())}</b> now. For the query, the chance of circles went from ${fmt(pBefore, 3)} to <b>${fmt(S.ans.post[0], 3)}</b>. Drag the far point back and the bell tightens again.`);
  } },
  { title: 'A rare class', text: 'Fifty circles, eight squares. Stand exactly between the two centres and ask.', run: () => {
    load('rare'); tiltCheck.set(false);
    const m = fit(S.pts, NC); S.q = { x: (m.cls[0].mu[0] + m.cls[1].mu[0]) / 2, y: (m.cls[0].mu[1] + m.cls[1].mu[1]) / 2 }; changed();
    const a = S.ans;
    experiment('Halfway between, the prior decides', `The query stands midway between the two centres, so where it is says little: the bell heights multiply to ${sig(a.parts[0].l1 * a.parts[0].l2)} for circles and ${sig(a.parts[1].l1 * a.parts[1].l2)} for squares. But circles are <b>${fmt(a.parts[0].prior, 3)}</b> of the points and squares only <b>${fmt(a.parts[1].prior, 3)}</b>, and that factor multiplies in too. The answer is circles, with probability <b>${fmt(a.post[0], 3)}</b>. Drag the query toward the squares and see how far it must go before they win.`);
  } },
]);

/* ---------- the stage: the fitted numbers and the answer, beside the data ---------- */
const modelBox = document.createElement('div'); ui.card('#col', 'The whole model: five numbers per class').appendChild(modelBox);
const postCard = ui.card('#col', 'Prior × bell height × bell height, then shares');
const postBox = document.createElement('div'); postBox.className = 'nb-post'; postCard.appendChild(postBox);
const sayBox = document.createElement('div'); sayBox.className = 'nb-say'; postCard.appendChild(sayBox);

// How many world units one unit of bell height is drawn as, for feature j. The same for every class, so heights compare.
function bellScale(j) {
  let top = 0; for (const k of present()) { const c = S.model.cls[k]; top = Math.max(top, Math.min(pdf(c.mu[j], c.mu[j], c.v[j]), 3.2)); }
  return top ? BELL / top : 0;
}
const plot = new Plot('#plot', {
  x: [-6.7, 5.0], y: [-4.75, 3.05], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'two bell curves per class, and the query',
  draw(p) {
    const m = S.model; if (!m) return;
    X0 = p.view.x[0] + 0.5; Y0 = p.view.y[0] + 0.45;
    const rv = reveal(), v = p.view, faint = theme.c('--ink-faint'), q = S.q, a = S.ans, now = rv.now, sc = [bellScale(0), bellScale(1)];
    const fitting = now && now.kind === 'fit' ? now : null;
    if (S.regions && rv.model && rv.C.length) shade(p);
    // the two lines the bells stand on, and a tick for every point's feature 1 (bottom) and feature 2 (left)
    p.line(v.x[0], Y0, v.x[1], Y0, { color: faint, width: 1 }); p.line(X0, v.y[0], X0, v.y[1], { color: faint, width: 1 });
    for (const pt of S.pts) {
      const col = alpha(theme.series(pt.label), fitting && fitting.k !== pt.label ? 0.25 : 0.8);
      p.line(pt.x, Y0, pt.x, Y0 - 0.17, { color: col, width: 1 }); p.line(X0, pt.y, X0 - 0.17, pt.y, { color: col, width: 1 });
    }
    for (const k of rv.C) {
      const c = m.cls[k], col = theme.series(k);
      for (let j = 0; j < 2; j++) if (rv.fitted(k, j)) {
        const hot = fitting && fitting.k === k && fitting.j === j, pts = [], lo = j ? v.y[0] : v.x[0], hi = j ? v.y[1] : v.x[1];
        for (let i = 0; i <= 220; i++) { const t = lo + (hi - lo) * i / 220, h = Math.min(sc[j] * pdf(t, c.mu[j], c.v[j]), 1.3 * BELL); pts.push(j ? [X0 + h, t] : [t, Y0 + h]); }
        pts.unshift(j ? [X0, lo] : [lo, Y0]); pts.push(j ? [X0, hi] : [hi, Y0]);
        p.path(pts, { fill: alpha(col, hot ? 0.3 : 0.13), color: col, width: hot ? 3 : 1.75 });
        const peak = Math.min(sc[j] * pdf(c.mu[j], c.mu[j], c.v[j]), 1.3 * BELL);     // a thin line at the mean
        if (j) p.line(X0, c.mu[1], X0 + peak, c.mu[1], { color: col, width: 1, dash: [3, 3] }); else p.line(c.mu[0], Y0, c.mu[0], Y0 + peak, { color: col, width: 1, dash: [3, 3] });
      }
      if (rv.fitted(k, 1)) {   // what the model believes the class looks like: an upright oval, one and two standard deviations out
        for (const z of [1, 2]) p.path(oval(c.mu, Math.sqrt(c.v[0]) * z, Math.sqrt(c.v[1]) * z, 0), { close: true, color: col, width: z === 2 ? 2 : 1 });
        if (S.tilt && c.n > 2) {   // what it really looks like: the oval of the full covariance, two standard deviations out
          const mid = (c.v[0] + c.v[1]) / 2, rad = Math.hypot((c.v[0] - c.v[1]) / 2, c.cov), ang = 0.5 * Math.atan2(2 * c.cov, c.v[0] - c.v[1]);
          p.path(oval(c.mu, 2 * Math.sqrt(mid + rad), 2 * Math.sqrt(Math.max(mid - rad, 0)), ang), { close: true, color: theme.c('--ink'), width: 1.5, dash: [5, 4] });
        }
      }
    }
    p.dots(S.pts, { r: 4.5, alpha: pt => (fitting && fitting.k !== pt.label ? 0.25 : 1) });
    // the query: dashed lines to the two rows of bells, and a dot on each bell at the height that gets multiplied
    if (rv.C.length) {
      const gilt = theme.c('--gilt-ink');
      if (rv.model) { p.line(q.x, q.y, q.x, Y0, { color: gilt, width: 1.25, dash: [4, 4] }); p.line(q.x, q.y, X0, q.y, { color: gilt, width: 1.25, dash: [4, 4] }); }
      for (const k of rv.C) if (rv.scored(k)) {
        const c = m.cls[k], hot = now && now.kind === 'score' && now.k === k, o = { color: theme.series(k), r: hot ? 6.5 : 4.5, ringColor: theme.c('--ink') };
        p.dot(q.x, Y0 + Math.min(sc[0] * a.parts[k].l1, 1.3 * BELL), o); p.dot(X0 + Math.min(sc[1] * a.parts[k].l2, 1.3 * BELL), q.y, o);
      }
      p.dot(q.x, q.y, { shape: 'diamond', r: 12.5, fill: false, color: theme.c('--gilt'), width: 2.5 });
      p.dot(q.x, q.y, { shape: 'diamond', r: 8, color: rv.post ? theme.series(a.winner) : theme.c('--ground-raised'), ringColor: theme.c('--ink') });
    }
  },
});
// The outline of an oval centred on c, with half-widths a and b, turned by `ang`.
function oval(c, a, b, ang) {
  const out = [], co = Math.cos(ang), si = Math.sin(ang);
  for (let i = 0; i < 64; i++) { const t = 2 * Math.PI * i / 64, x = a * Math.cos(t), y = b * Math.sin(t); out.push([c[0] + x * co - y * si, c[1] + x * si + y * co]); }
  return out;
}
// The ground, tinted by the likeliest class: strong where the model is sure, faint where the classes are level.
function shade(p) {
  const res = 6, r = p.rect, g = p.g, C = present().length, cols = {};
  for (let py = r.T; py < r.T + r.H; py += res) for (let px = r.L; px < r.L + r.W; px += res) {
    const w = p.world(px + res / 2, py + res / 2);
    if (w.x < X0 || w.y < Y0) continue;                      // the strips where the bells stand are not part of the ground
    const a = posterior(S.model, w.x, w.y), sure = C > 1 ? (a.post[a.winner] - 1 / C) / (1 - 1 / C) : 1, key = a.winner * 16 + Math.round(sure * 10);
    g.fillStyle = cols[key] || (cols[key] = alpha(theme.series(a.winner), 0.04 + 0.2 * Math.round(sure * 10) / 10)); g.fillRect(px, py, res, res);
  }
}
plot.draggable(() => [S.q], { radius: 17, onDrag(q, _, at) { q.x = Math.max(at.x, X0); q.y = Math.max(at.y, Y0); show(); } });
plot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = Math.max(at.x, X0 + 0.3); pt.y = Math.max(at.y, Y0 + 0.3); changed(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); changed(); } },
});
plot.on('click', at => {
  if (at.x < X0 || at.y < Y0) return;      // a click among the bell curves is not a place for a point
  if (S.place === 'query') { S.q = { x: at.x, y: at.y }; show(); }
  else { S.pts.push({ x: at.x, y: at.y, label: +S.place }); changed(); }
});
plot.on('move', at => {
  const rv = reveal();
  if (!rv.C.length || !rv.model || at.x < X0 || at.y < Y0) return plot.tip(null);
  const a = posterior(S.model, at.x, at.y);
  plot.tip(`asked here: ${NAMES[a.winner]}\n${rv.C.map(k => `${NAMES[k]} ${fmt(a.post[k], 3)}`).join(' · ')}`, at.x, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- building the model one number at a time ---------- */
function stepOnce() {
  const rv = reveal();
  if (!rv.C.length) { show(); return true; }
  S.walk = S.walk === null ? 1 : S.walk + 1;
  show();
  return S.walk >= rv.total;
}

/* ---------- words ---------- */
// One class's line of the answer: prior × bell height × bell height = product.
const productLine = (k, q) => `${(NAMES[k] + ':').padEnd(10)} ${fmt(q.prior, 3)} × ${sig(q.l1)} × ${sig(q.l2)} = <em>${sig(q.score)}</em>`;
const bellText = (x, c, j) => `exp(−(${fx(x)} − ${par(c.mu[j], 3)})² ÷ (2 × ${fmt(c.v[j], 3)})) ÷ √(2π × ${fmt(c.v[j], 3)})`;
function shareLine(a) {
  const q = a.parts[a.winner];
  return a.total > 0 ? `sum = ${sig(a.total)}     P(${NAMES[a.winner]}) = ${sig(q.score)} ÷ ${sig(a.total)} = <em>${fmt(a.post[a.winner], 3)}</em>`
    : `these products are too small to write down; compared through their logarithms, P(${NAMES[a.winner]}) = <em>${fmt(a.post[a.winner], 3)}</em>`;
}
const answerMath = () => `class: prior × bell height at feature 1 × bell height at feature 2\n` + present().map(k => productLine(k, S.ans.parts[k])).join('\n') + '\n' + shareLine(S.ans);
function tell() {
  const rv = reveal(), m = S.model, a = S.ans, q = S.q, now = rv.now, n = S.pts.length;
  if (!rv.C.length) return story.set({ step: 'no points', title: 'Nothing to learn from', body: 'There are no labelled points, so there is nothing to count or average. Under <b>a click places</b> choose a shape, then click the picture to add points.' });
  const step = now ? `step ${S.walk} of ${rv.total}` : 'the answer';
  if (now && now.kind === 'priors') return story.set({ step, title: 'First, count each class', body: `Before looking at where a point is, how likely is each class? Simply its share of the ${n} labelled points. That share is the class's <b>prior</b>. Next, each class gets a bell curve for each feature.`,
    math: rv.C.map(k => `${NAMES[k]}: ${m.cls[k].n} of ${n} = <em>${fmt(m.cls[k].prior, 3)}</em>`).join('\n') });
  if (now && now.kind === 'fit') {
    const c = m.cls[now.k], j = now.j, vals = S.pts.filter(p => p.label === now.k).map(p => (j ? p.y : p.x)), raw = variance(vals), few = vals.length > 3;
    const list = f => (few ? `${f(vals[0])} + ${f(vals[1])} + … + ${f(vals.at(-1))}` : vals.map(f).join(' + '));
    return story.set({ step, title: `${NAMES[now.k][0].toUpperCase() + NAMES[now.k].slice(1)}, ${FEATURE[j]}: a centre and a width`, body: `Take only ${FEATURE[j]} of the ${plural(c.n, NAMES[now.k].slice(0, -1))}: the ticks along the ${j ? 'left' : 'bottom'}. Their average is the centre of a bell curve. The average squared distance from that centre, the <b>variance</b>, sets its width` + (raw < 1e-6 ? `; here it is zero, so the bell is a spike that covers only that exact value` : '') + `. Those two numbers are all the model keeps.`,
      math: `mean = (${list(x => par(x))}) ÷ ${c.n} = <em>${fx(c.mu[j], 3)}</em>\nvariance = (${list(x => fmt((x - c.mu[j]) ** 2, 3))}) ÷ ${c.n} = <em>${fmt(c.v[j], 3)}</em>     each term is (value − ${par(c.mu[j], 3)})²\nbell height at x = exp(−(x − ${par(c.mu[j], 3)})² ÷ (2 × ${fmt(c.v[j], 3)})) ÷ √(2π × ${fmt(c.v[j], 3)})` });
  }
  if (now && now.kind === 'score') {
    const c = m.cls[now.k], s = a.parts[now.k];
    return story.set({ step, title: `How well does the query fit the ${NAMES[now.k]}?`, body: `The model is complete; now use it. The query stands at (${fx(q.x)}, ${fx(q.y)}). Read the height of the ${NAMES[now.k]}' ${FEATURE[0]} bell at ${fx(q.x)} and of their ${FEATURE[1]} bell at ${fx(q.y)}: the two large dots. Multiplying the two heights is the <b>naive</b> step, and the prior multiplies in as well.`,
      math: `height at ${FEATURE[0]} = ${bellText(q.x, c, 0)} = <em>${sig(s.l1)}</em>\nheight at ${FEATURE[1]} = ${bellText(q.y, c, 1)} = <em>${sig(s.l2)}</em>\nprior × height × height = ${fmt(s.prior, 3)} × ${sig(s.l1)} × ${sig(s.l2)} = <em>${sig(s.score)}</em>` });
  }
  const one = rv.C.length === 1;
  story.set({ step, title: one ? `Only ${NAMES[a.winner]} to choose from` : `Most likely ${NAMES[a.winner]}: ${pct(a.post[a.winner])}`,
    body: (one ? `There is one class, so every query is called ${NAMES[a.winner]}. Add points of another shape to give the model a choice.` : `The query stands at (${fx(q.x)}, ${fx(q.y)}). Each class multiplies three numbers: its prior, the height of its ${FEATURE[0]} bell at ${fx(q.x)} and the height of its ${FEATURE[1]} bell at ${fx(q.y)}. Dividing each product by their sum turns them into probabilities.`) + (now ? ' That is the whole method: count, average, multiply, share out.' : ' Press <b>step</b> to rebuild the model from nothing.'),
    math: answerMath() });
}
// An experiment was set up from the list at the bottom of the side panel: say what to look at, and bring the picture back into view.
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: answerMath() });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
const accNaive = () => accuracy(S.pts, (x, y) => posterior(S.model, x, y).winner);
const accTilt = () => accuracy(S.pts, (x, y) => tiltedWinner(S.model, x, y));
// Redraw everything from the state. Fitting is one pass over the points, so it is simply done again every time.
function show() {
  S.model = fit(S.pts, NC); S.ans = posterior(S.model, S.q.x, S.q.y);
  const rv = reveal(), a = S.ans, has = rv.C.length > 0;
  let tilt = null; for (const k of rv.C) { const c = S.model.cls[k], r = c.n > 2 ? c.cov / Math.sqrt(c.v[0] * c.v[1]) : 0; if (!tilt || Math.abs(r) > Math.abs(tilt.r)) tilt = { r, k }; }
  read.set('pred', has && rv.post ? NAMES[a.winner] : '—', true);
  read.set('sure', has && rv.post ? pct(a.post[a.winner]) : '—');
  read.set('acc', has && rv.model ? pct(accNaive()) : '—');
  read.set('full', has && rv.model ? pct(accTilt()) : '—');
  read.set('corr', tilt ? `${fx(tilt.r)} ${NAMES[tilt.k]}` : '—');
  paint(); tell(); plot.request();
}
// The two cards beside the picture. Painted again when the theme flips, because the colours change.
function paint() {
  if (!S.model) return;
  const rv = reveal(), m = S.model, a = S.ans, now = rv.now;
  const name = k => `<span class="nb-name"><i class="nb-sw is-${k}" style="color:${theme.series(k)}"></i>${NAMES[k]}</span>`;
  const cell = (on, hot, text) => `<td class="${on ? (hot ? 'is-now' : '') : 'is-wait'}">${on ? text : '·'}</td>`;
  modelBox.innerHTML = !rv.C.length ? '<div class="nb-say">No labelled points yet.</div>' : '<table class="nb-model"><thead><tr><th>class</th><th>prior</th><th>mean 1</th><th>var 1</th><th>mean 2</th><th>var 2</th></tr></thead><tbody>' + rv.C.map(k => {
    const c = m.cls[k], hot = j => !!now && now.kind === 'fit' && now.k === k && now.j === j;
    return `<tr><td>${name(k)}</td>` + cell(rv.priors, !!now && now.kind === 'priors', fmt(c.prior, 3)) + cell(rv.fitted(k, 0), hot(0), fx(c.mu[0])) + cell(rv.fitted(k, 0), hot(0), fmt(c.v[0], 2)) + cell(rv.fitted(k, 1), hot(1), fx(c.mu[1])) + cell(rv.fitted(k, 1), hot(1), fmt(c.v[1], 2)) + '</tr>';
  }).join('') + '</tbody></table>';
  postBox.innerHTML = '<span></span><span></span><span class="nb-h">product</span><span class="nb-h">share</span>' + rv.C.map(k => {
    const sc = rv.scored(k);
    return `${name(k)}<span class="nb-bar"><i style="width:${rv.post ? (100 * a.post[k]).toFixed(1) : 0}%;background:${theme.series(k)}"></i></span><span class="nb-num${sc ? '' : ' is-wait'}">${sc ? sig(a.parts[k].score) : '·'}</span><span class="nb-num${rv.post ? '' : ' is-wait'}">${rv.post ? fmt(a.post[k], 3) : '·'}</span>`;
  }).join('');
  sayBox.innerHTML = !rv.C.length ? '' : rv.post ? `Called <b>${NAMES[a.winner]}</b>, with probability ${fmt(a.post[a.winner], 3)}.` : rv.model ? 'One product per class, then the shares.' : 'The model is not finished yet.';
}
// The labelled points changed. A model that was complete stays complete; a rebuild in progress starts over,
// because the list of steps depends on which classes there are.
function changed() { transport.pause(); S.walk = null; transport.rearm(); show(); }
function load(kind, seed = SEED[kind]) { S.kind = kind; S.seed = seed; dataSeg.set(['groups', 'tilted', 'crossed'].includes(kind) ? kind : null, true); S.pts = makeData(kind, seed); transport.pause(); S.walk = null; transport.rearm(); }
function newData() { S.pts = makeData(S.kind, S.seed); changed(); }
theme.onChange(paint);
newData();

export { S, fit, posterior, tiltedWinner };
