// Probability distributions as a playground: the formula's curve, draws from a seeded generator piling up under it,
// an interval you drag whose probability is read two ways, averages becoming a bell, and the binomial's two limits.
// All the maths is in distributions.js; this file only draws it and keeps the page in step.
import { Plot, Chart, Transport, ui, theme, rng, fmt, alpha, clamp } from '../../lab/lab.js';
import { DISTS, ORDER, defaults, meanVar, ksContinuous, ksDiscrete, areaUnder, support, normCdf, binomVsPoisson, binomVsNormal } from './distributions.js';

const NMAX = 20000, MMAX = 4000;
const SCHEDULE = [2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const ML = {
  normal: 'The weights of a new network are often drawn from a normal with a small σ (Xavier or He initialisation). Minimising squared error is the same as assuming <b>normal noise</b> around each prediction. Diffusion models add normal noise step by step and learn to take it away, and a VAE pulls its codes toward a standard normal.',
  binomial: 'Test a model on n examples, each right with chance p, and the number right is binomial. That is why an accuracy measured on 100 examples is only good to roughly ±2√(p(1−p)/n). <b>Dropout</b> keeps each of n units with chance p, so the number kept is binomial too.',
  poisson: 'Counts of rare events in a fixed window: requests per second reaching a model server, how often a word turns up in a document. <b>Poisson regression</b>, and PyTorch’s PoissonNLLLoss, fit a rate λ to counts like these.',
  exponential: 'The waiting time between events that arrive at a steady random rate, such as requests to a server; estimates of how much inference capacity is needed start here. It is the only <b>memoryless</b> waiting time: having waited already says nothing about how much longer it will be.',
  uniform: 'Every random draw in a computer starts as a uniform number in [0, 1) and is reshaped, as the story shows for each draw. PyTorch’s default <b>initialisation</b> for a linear layer draws weights uniformly from ±1/√(inputs), and random hyperparameter search draws settings uniformly from a range.',
  beta: 'A belief about a probability, such as a click rate. <b>Thompson sampling</b> for bandits keeps one beta per arm, adds successes to α and failures to β, and draws from each to choose what to try. <b>Mixup</b> augmentation blends two training examples with a weight drawn from Beta(α, α).',
};

export const S = {
  dist: 'normal', P: Object.fromEntries(ORDER.map(id => [id, defaults(id)])),
  mode: 'samples', seed: 1, r: null,
  samples: [], sorted: null, last: null,
  cltN: 5, avgs: [], lastDraws: [],
  limit: 'poisson', limLam: 3, limP: 0.3, idx: -1, gaps: [],
  a: -1, b: 1,
};
const D = () => DISTS[S.dist], Pm = () => S.P[S.dist];
const sd = () => Math.sqrt(D().variance(Pm()));

/* ---------- side panel ---------- */
const side = document.querySelector('#side');
const story = ui.story('#story');

const distCard = ui.card(side, 'Distribution');
const distSeg = ui.seg(distCard, { exact: true, options: ORDER.map(id => [id, DISTS[id].name]), value: S.dist, onChange: v => { S.dist = v; buildParams(); defaultInterval(); newShape(`Now drawing from the ${DISTS[v].name} distribution.`); } });
const paramBox = document.createElement('div'); paramBox.className = 'lab-stack'; distCard.appendChild(paramBox);
const formula = document.createElement('div'); formula.className = 'pb-formula'; distCard.appendChild(formula);
const sliders = {};
function buildParams() {
  paramBox.innerHTML = ''; for (const k in sliders) delete sliders[k];
  for (const q of D().params) {
    sliders[q.key] = ui.slider(paramBox, {
      label: q.label, min: q.min, max: q.max, step: q.step, value: Pm()[q.key], format: v => (q.step >= 1 ? String(Math.round(v)) : fmt(v, 2)),
      onInput: v => {
        const P = Pm(); P[q.key] = q.step >= 1 ? Math.round(v) : v;
        if (S.dist === 'uniform') {   // keep a < b
          if (P.b <= P.a + 0.1) { if (q.key === 'a') { P.b = +(P.a + 0.2).toFixed(2); sliders.b.set(P.b, true); } else { P.a = +(P.b - 0.2).toFixed(2); sliders.a.set(P.a, true); } }
        }
        if (D().discrete) { S.a = clamp(S.a, viewX()[0] + 0.5, viewX()[1] - 0.5); S.b = clamp(S.b, S.a, viewX()[1] - 0.5); }
        newShape(`${q.label} is now ${fmt(P[q.key], 2)}.`);
      },
    });
  }
  formula.textContent = D().formula;
  mlText.innerHTML = ML[S.dist];
}

const expCard = ui.card(side, 'Experiment');
const modeSeg = ui.seg(expCard, { options: [['samples', 'draw samples'], ['clt', 'average n draws'], ['limits', 'limits']], value: S.mode, onChange: v => { S.mode = v; modeChanged(); } });
const cltBox = document.createElement('div'); cltBox.className = 'lab-stack'; expCard.appendChild(cltBox);
const cltSlider = ui.slider(cltBox, { label: 'n, draws per average', min: 1, max: 50, step: 1, value: S.cltN, format: v => String(Math.round(v)), hint: 'each average is of n fresh draws', onInput: v => { S.cltN = Math.round(v); restart(`Each average is now of ${S.cltN} draw${S.cltN > 1 ? 's' : ''}.`); } });
const limBox = document.createElement('div'); limBox.className = 'lab-stack'; expCard.appendChild(limBox);
const limSeg = ui.seg(limBox, { exact: true, options: [['poisson', 'binomial → Poisson'], ['normal', 'binomial → normal']], value: S.limit, onChange: v => { S.limit = v; showLimitControls(); restart(); } });
const lamSlider = ui.slider(limBox, { label: 'λ = np, held fixed', min: 0.5, max: 10, step: 0.5, value: S.limLam, format: v => fmt(v, 1), onInput: v => { S.limLam = v; restart(); } });
const pSlider = ui.slider(limBox, { label: 'p, held fixed', min: 0.02, max: 0.98, step: 0.01, value: S.limP, format: v => fmt(v, 2), onInput: v => { S.limP = v; restart(); } });
const transport = new Transport(expCard, { speed: 20, onStep: stepOnce, onReset: () => restart('Started again with the same seed, so the same draws will come.') });
const seedRow = ui.row(expCard);
ui.button(seedRow, { label: 'new seed', onClick: () => { S.seed++; restart(`New seed ${S.seed}: a different run of random numbers.`); } });
const read = ui.readout(expCard, [['n', 'draws'], ['mean', 'mean of draws'], ['fmean', 'formula mean'], ['var', 'variance of draws'], ['fvar', 'formula variance'], ['gap', 'largest gap']]);

const intCard = ui.card(side, 'Interval');
const iread = ui.readout(intCard, [['ab', 'from a to b'], ['area', 'shaded area'], ['cdf', 'F(b) − F(a)'], ['frac', 'draws inside']]);
const chartCard = ui.card(side, 'Gap as n grows');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'gap measured' }, { name: 'proven bound', dash: [5, 4] }], xLabel: 'step', log: true });
const mlCard = ui.card(side, 'Where it turns up in machine learning');
const mlText = document.createElement('p'); mlText.className = 'pb-ml'; mlCard.appendChild(mlText);

ui.tries(ui.card(side, 'Try this'), [
  { title: 'The 68–95–99.7 rule', text: 'Put the interval at two spreads either side of the mean of a normal. About 95% of the area is inside.', run: () => { setDist('normal', { mu: 0, sigma: 1 }); setMode('samples'); S.a = -2; S.b = 2; restart(); transport.run(); } },
  { title: 'A bell out of a lopsided shape', text: 'Average 30 exponential draws, many times. The averages are not lopsided any more.', run: () => { setDist('exponential', { lam: 1 }); cltSlider.set(30, true); S.cltN = 30; setMode('clt'); restart(); transport.run(); } },
  { title: 'Rare events become Poisson', text: 'Hold the expected count at 3 and split it over more and more trials.', run: () => { setMode('limits'); limSeg.set('poisson', true); S.limit = 'poisson'; lamSlider.set(3, true); S.limLam = 3; showLimitControls(); restart(); transport.run(); } },
  { title: 'When the bell is a poor stand-in', text: 'With p = 0.02 the binomial is lopsided, and the normal needs many more trials to fit it.', run: () => { setMode('limits'); limSeg.set('normal', true); S.limit = 'normal'; pSlider.set(0.02, true); S.limP = 0.02; showLimitControls(); restart(); transport.run(); } },
]);
const legendHost = document.querySelector('#legend');
function legend() {
  legendHost.innerHTML = '';
  const items = S.mode === 'samples' ? [['draws (bars)', () => theme.series(0), 'square'], ['the formula', () => theme.series(1), 'line'], ['interval', () => theme.c('--gilt'), 'square']]
    : S.mode === 'clt' ? [['averages (bars)', () => theme.series(0), 'square'], ['normal bell', () => theme.series(1), 'line']]
    : [['binomial', () => theme.series(0), 'square'], [S.limit === 'poisson' ? 'Poisson' : 'normal', () => theme.series(1), S.limit === 'poisson' ? 'dot' : 'line']];
  ui.legend(legendHost, items);
}

function setDist(id, params) { S.dist = id; Object.assign(S.P[id], params); distSeg.set(id, true); buildParams(); defaultInterval(); }
function setMode(m) { S.mode = m; modeSeg.set(m, true); showModeControls(); }

/* ---------- what is on screen ---------- */
function viewX() {
  const d = D(), p = Pm();
  if (S.mode === 'clt') { const h = 4.5 * sd() / Math.sqrt(S.cltN); return [d.mean(p) - h, d.mean(p) + h]; }
  if (S.mode === 'limits') return limitView();
  if (S.dist === 'poisson') return [-0.5, Math.max(10, Math.ceil((p.lam + 5 * Math.sqrt(p.lam) + 3) / 5) * 5) + 0.5];
  return d.view(p);
}
function limitView() {
  const n = limN();
  if (S.limit === 'poisson') { const L = S.limLam; return [-0.5, Math.ceil(L + 5 * Math.sqrt(L) + 3) + 0.5]; }
  const mu = n * S.limP, s = Math.sqrt(n * S.limP * (1 - S.limP)), h = Math.max(4.5 * s, 3);
  return [Math.max(-0.5, mu - h), Math.min(n + 0.5, mu + h)];
}
const limN = () => { const list = schedule(); return list[clamp(S.idx, 0, list.length - 1)]; };
const schedule = () => (S.limit === 'poisson' ? SCHEDULE.filter(n => n > S.limLam) : SCHEDULE);

// Histogram bins for continuous draws: 40 across the bulk of the distribution (for averages: lattice-aligned for counts).
function bins() {
  const d = D(), p = Pm();
  if (S.mode === 'clt') {
    const n = S.cltN, h = 4.5 * sd() / Math.sqrt(n), mu = d.mean(p);
    let w = 2 * h / 40;
    if (d.discrete) { w = Math.max(1, Math.round(w * n)) / n; const c0 = Math.round(mu / w) * w; return { lo: c0 - Math.ceil(h / w) * w - w / 2, w, k: 2 * Math.ceil(h / w) + 1 }; }
    return { lo: mu - h, w, k: 40 };
  }
  const [lo, hi] = d.bulk(p); return { lo, w: (hi - lo) / 40, k: 40 };
}
function histogram(xs) {
  const d = D();
  if (d.discrete && S.mode === 'samples') { const m = new Map(); xs.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return { discrete: true, m, n: xs.length }; }
  const B = bins(), c = new Array(B.k).fill(0);
  xs.forEach(x => { const i = Math.floor((x - B.lo) / B.w + 1e-9); if (i >= 0 && i < B.k) c[i]++; });
  return { discrete: false, B, c, n: xs.length };
}
function yTop() {
  const d = D(), p = Pm(), [x0, x1] = viewX(); let m = 0;
  if (S.mode === 'limits') {
    const n = limN();
    if (S.limit === 'poisson') for (let k = 0; k <= Math.min(n, 60); k++) m = Math.max(m, DISTS.binomial.pdf(k, { n, p: S.limLam / n }), DISTS.poisson.pdf(k, { lam: S.limLam }));
    else { const s = Math.sqrt(n * S.limP * (1 - S.limP)); m = Math.max(DISTS.binomial.pdf(Math.floor(n * S.limP), { n, p: S.limP }), DISTS.binomial.pdf(Math.ceil(n * S.limP), { n, p: S.limP }), 1 / (s * Math.sqrt(2 * Math.PI))); }
    return m * 1.15;
  }
  if (S.mode === 'clt') m = 1 / (sd() / Math.sqrt(S.cltN) * Math.sqrt(2 * Math.PI));
  else if (d.discrete) for (let k = Math.ceil(x0); k <= x1; k++) m = Math.max(m, d.pdf(k, p));
  else { const [lo, hi] = d.bulk(p), pad = (hi - lo) * 0.02; for (let i = 0; i <= 300; i++) m = Math.max(m, d.pdf(lo + pad + (hi - lo - 2 * pad) * i / 300, p)); for (const e of [lo, hi]) { const v = d.pdf(e, p); if (Number.isFinite(v)) m = Math.max(m, v); } }
  const h = histogram(S.mode === 'clt' ? S.avgs : S.samples);
  if (h.n > 30) { if (h.discrete) h.m.forEach(c => { m = Math.max(m, c / h.n); }); else h.c.forEach(c => { m = Math.max(m, c / (h.n * h.B.w)); }); }
  return m * 1.15;
}

/* ---------- the interval ---------- */
function defaultInterval() {
  const d = D(), p = Pm(), mu = d.mean(p), s = sd(), [x0, x1] = viewX();
  if (d.discrete) { S.a = clamp(Math.round(mu - s), Math.ceil(x0), Math.floor(x1)); S.b = clamp(Math.round(mu + s), S.a, Math.floor(x1)); }
  else { S.a = clamp(+(mu - s).toFixed(2), x0, x1); S.b = clamp(+(mu + s).toFixed(2), S.a, x1); }
}
export function intervalProb() {
  const d = D(), p = Pm();
  if (d.discrete) { let sum = 0; for (let k = S.a; k <= S.b; k++) sum += d.pdf(k, p); return { area: sum, cdf: d.cdf(S.b, p) - d.cdf(S.a - 1, p) }; }
  // the area is added up numerically, strip by strip, over the part where the density lives; the cumulative difference is the closed form
  const [s0, s1] = support(S.dist, p), lo = Math.max(S.a, s0), hi = Math.min(S.b, s1);
  return { area: hi > lo ? areaUnder((x, left) => (S.dist === 'beta' && hi === 1 ? d.pdf(x, p, left) : d.pdf(x, p)), lo, hi) : 0, cdf: d.cdf(S.b, p) - d.cdf(S.a, p) };
}
const handles = () => [{ x: S.a, y: 0 }, { x: S.b, y: 0 }];
function moveHandle(i, x) {
  const d = D(), [x0, x1] = viewX();
  x = clamp(x, x0, x1); if (d.discrete) x = clamp(Math.round(x), Math.ceil(x0), Math.floor(x1)); else x = +x.toFixed(2);
  if (i === 0) S.a = Math.min(x, S.b); else S.b = Math.max(x, S.a);
  intervalStory(); refresh();
}

/* ---------- the left picture ---------- */
const plot = new Plot('#plot', {
  x: [-8, 8], y: [0, 1], xLabel: 'x', yLabel: 'density', title: 'the shape, and the draws',
  draw(p) {
    if (S.mode === 'limits') return drawLimit(p);
    const d = D(), P = Pm(), cBar = theme.series(0), cF = theme.series(1), gilt = theme.c('--gilt');
    const xs = S.mode === 'clt' ? S.avgs : S.samples, h = histogram(xs);
    if (S.mode === 'samples') {   // the interval, shaded under the curve
      if (d.discrete) { for (let k = S.a; k <= S.b; k++) p.rect2(k - 0.42, 0, k + 0.42, d.pdf(k, P), { fill: alpha(gilt, 0.4) }); }
      else { const pts = [[S.a, 0]]; for (let i = 0; i <= 120; i++) { const x = S.a + (S.b - S.a) * i / 120; pts.push([x, Math.min(d.pdf(x, P), p.view.y[1] * 2)]); } pts.push([S.b, 0]); p.path(pts, { fill: alpha(gilt, 0.35), color: null }); }
    }
    if (h.n) {
      if (h.discrete) h.m.forEach((c, k) => p.rect2(k - 0.3, 0, k + 0.3, c / h.n, { fill: alpha(cBar, 0.55), color: cBar, width: 1 }));
      else h.c.forEach((c, i) => { if (c) p.rect2(h.B.lo + i * h.B.w, 0, h.B.lo + (i + 1) * h.B.w, c / (h.n * h.B.w), { fill: alpha(cBar, 0.42), color: alpha(cBar, 0.85), width: 1 }); });
    }
    if (S.mode === 'clt') {
      const mu = d.mean(P), s = sd() / Math.sqrt(S.cltN);
      p.fn(x => Math.exp(-0.5 * ((x - mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI)), { color: cF, width: 2.5 });
    } else if (d.discrete) {
      const [x0, x1] = p.view.x;
      for (let k = Math.ceil(x0); k <= x1; k++) { const q = d.pdf(k, P); p.line(k, 0, k, q, { color: cF, width: 1.5 }); p.dot(k, q, { color: cF, r: 3.5, ring: false }); }
    } else p.fn(x => d.pdf(x, P), { color: cF, width: 2.5, samples: 600 });
    p.line(p.view.x[0], 0, p.view.x[1], 0, { color: theme.c('--ink-faint'), width: 1 });
    if (S.last !== null && S.mode === 'samples') p.dot(S.last, 0, { color: cBar, r: 5, shape: 'down' });
    if (S.mode === 'samples') for (const hd of handles()) { p.line(hd.x, 0, hd.x, p.view.y[1], { color: alpha(gilt, 0.7), width: 1, dash: [4, 4] }); p.dot(hd.x, 0, { color: gilt, r: 7, ringColor: theme.c('--ink') }); }
    if (S.mode === 'clt') p.text(p.view.x[0], p.view.y[1], `averages of ${S.cltN}`, { dx: 8, dy: 30, size: 12, color: theme.c('--ink-muted'), bg: true });
  },
});
function drawLimit(p) {
  const n = limN(), cBar = theme.series(0), cF = theme.series(1);
  const pp = S.limit === 'poisson' ? S.limLam / n : S.limP, [x0, x1] = p.view.x, B = { n, p: pp };
  const wid = Math.min(0.32, Math.max(0.05, 0.3 * 600 / ((x1 - x0) * 40)));
  for (let k = Math.max(0, Math.ceil(x0)); k <= Math.min(n, x1); k++) p.rect2(k - wid, 0, k + wid, DISTS.binomial.pdf(k, B), { fill: alpha(cBar, 0.55), color: cBar, width: 1 });
  if (S.limit === 'poisson') for (let k = 0; k <= x1; k++) { const q = DISTS.poisson.pdf(k, { lam: S.limLam }); p.dot(k, q, { color: cF, r: 4.5, ring: false, shape: 'diamond' }); }
  else { const mu = n * pp, s = Math.sqrt(n * pp * (1 - pp)); p.fn(x => Math.exp(-0.5 * ((x - mu) / s) ** 2) / (s * Math.sqrt(2 * Math.PI)), { color: cF, width: 2.5 }); }
  p.line(x0, 0, x1, 0, { color: theme.c('--ink-faint'), width: 1 });
  p.text(x0, p.view.y[1], `binomial n = ${n}, p = ${fmt(pp, 4)}`, { dx: 8, dy: 30, size: 12, color: theme.c('--ink-muted'), bg: true });
}
plot.draggable(() => (S.mode === 'samples' ? handles() : []), { radius: 16, onDrag: (_, i, at) => moveHandle(i, at.x) });
plot.on('click', at => { if (S.mode !== 'samples') return; moveHandle(Math.abs(at.x - S.a) <= Math.abs(at.x - S.b) ? 0 : 1, at.x); });
plot.on('move', at => {
  if (S.mode !== 'samples') { plot.tip(null); return; }
  const d = D(), P = Pm();
  if (d.discrete) { const k = Math.round(at.x); plot.tip(`k ${k}\nP(X = ${k}) ${fmt(d.pdf(k, P), 4)}\nF(${k}) ${fmt(d.cdf(k, P), 4)}`, at.x, at.y); }
  else plot.tip(`x ${fmt(at.x, 2)}\nf(x) ${fmt(d.pdf(at.x, P), 4)}\nF(x) ${fmt(d.cdf(at.x, P), 4)}`, at.x, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- the right picture: cumulative ---------- */
const cdfPlot = new Plot('#cdf', {
  x: [-8, 8], y: [-0.04, 1.06], xLabel: 'x', yLabel: 'F(x) = P(X ≤ x)', title: 'cumulative',
  draw(p) {
    const cBar = theme.series(0), cF = theme.series(1), gilt = theme.c('--gilt'), [x0, x1] = p.view.x;
    const stepF = (F, color, width, dash) => { const pts = []; let prev = F(Math.floor(x0)); pts.push([x0, prev]); for (let k = Math.ceil(x0); k <= x1; k++) { const v = F(k); pts.push([k, prev], [k, v]); prev = v; } pts.push([x1, prev]); p.path(pts, { color, width, dash }); };
    if (S.mode === 'limits') {
      const n = limN(), pp = S.limit === 'poisson' ? S.limLam / n : S.limP;
      if (S.limit === 'poisson') stepF(k => DISTS.poisson.cdf(k, { lam: S.limLam }), cF, 2.5); else p.fn(x => normCdf((x - n * pp) / Math.sqrt(n * pp * (1 - pp))), { color: cF, width: 2.5 });
      stepF(k => DISTS.binomial.cdf(k, { n, p: pp }), cBar, 2, [5, 3]);
      return;
    }
    const d = D(), P = Pm();
    if (S.mode === 'clt') { const mu = d.mean(P), s = sd() / Math.sqrt(S.cltN); p.fn(x => normCdf((x - mu) / s), { color: cF, width: 2.5 }); }
    else if (d.discrete) stepF(k => d.cdf(k, P), cF, 2.5); else p.fn(x => d.cdf(x, P), { color: cF, width: 2.5, samples: 500 });
    const xs = S.mode === 'clt' ? S.avgs : S.samples;
    if (xs.length) {   // the draws' own cumulative curve
      const s = sortedDraws(xs), n = s.length, pts = [[x0, 0]]; let i = 0;
      const stride = Math.max(1, Math.floor(n / 1500));
      while (i < n) { let j = i; while (j + 1 < n && s[j + 1] === s[i]) j++; const nxt = Math.min(n - 1, Math.max(j, i + stride - 1)); pts.push([s[i], i / n], [s[i], (nxt + 1) / n]); i = nxt + 1; }
      pts.push([x1, 1]); p.path(pts, { color: cBar, width: 1.8 });
    }
    if (S.mode === 'samples') {
      const Fa = d.discrete ? d.cdf(S.a - 1, P) : d.cdf(S.a, P), Fb = d.cdf(S.b, P), xa = d.discrete ? S.a - 0.5 : S.a, xb = d.discrete ? S.b + 0.5 : S.b;
      p.rect2(x0, Fa, x1, Fb, { fill: alpha(gilt, 0.16) });
      p.line(xa, 0, xa, Fa, { color: gilt, width: 1.2, dash: [4, 4] }); p.line(xb, 0, xb, Fb, { color: gilt, width: 1.2, dash: [4, 4] });
      p.line(x0, Fa, xa, Fa, { color: gilt, width: 1.2, dash: [4, 4] }); p.line(x0, Fb, xb, Fb, { color: gilt, width: 1.2, dash: [4, 4] });
      const xm = x0 + (x1 - x0) * 0.06;
      p.arrow(xm, Fa, xm, Fb, { color: theme.c('--gilt-ink'), width: 2, head: 7 }); p.arrow(xm, Fb, xm, Fa, { color: theme.c('--gilt-ink'), width: 2, head: 7 });
      p.text(xm, (Fa + Fb) / 2, fmt(Fb - Fa, 3), { dx: 8, size: 12, color: theme.c('--ink'), bg: true, mono: true });
    }
  },
});
let sortCache = { arr: null, len: -1, s: [] };
function sortedDraws(xs) { if (sortCache.arr !== xs || sortCache.len !== xs.length) sortCache = { arr: xs, len: xs.length, s: xs.slice().sort((a, b) => a - b) }; return sortCache.s; }

/* ---------- one step ---------- */
function stepOnce() {
  if (S.mode === 'samples') return stepSamples();
  if (S.mode === 'clt') return stepClt();
  return stepLimit();
}
function stepSamples() {
  const d = D(), P = Pm(), batch = transport.running ? clamp(Math.floor(S.samples.length / 12), 1, 1500) : 1;
  let one = null; const before = meanVar(S.samples).mean;
  for (let i = 0; i < batch && S.samples.length < NMAX; i++) { one = d.sample(S.r, P); S.samples.push(one.x); }
  S.last = one.x;
  const N = S.samples.length, mv = meanVar(S.samples), g = gap();
  if (batch === 1) {
    story.set({ step: `draw ${N}`, title: `Drew ${fmt(one.x, d.discrete ? 0 : 3)}`, body: `A uniform random number becomes a ${d.name} value; the arrow under the axis marks it. The mean of the draws moves a little toward it: each new draw counts 1/${N} of the mean.`,
      math: `${one.how}\nmean ← ${N > 1 ? fmt(before) : '—'} + (${fmt(one.x)} − ${N > 1 ? fmt(before) : fmt(one.x)}) / ${N} = <em>${fmt(mv.mean)}</em>    (formula: ${fmt(d.mean(P))})` });
  } else {
    story.set({ step: `${N} draws`, title: g.D < 0.02 ? 'The bars have settled onto the curve' : 'The bars are closing in on the curve', body: `The largest gap between the two cumulative curves is now <b>${fmt(g.D, 4)}</b>; ${d.discrete ? 'for a smooth curve and this many draws' : 'typical for this many draws is'} about 0.87/√N = ${fmt(0.87 / Math.sqrt(N), 4)}${d.discrete ? ' would be typical; for counts it is usually smaller' : ''}.`,
      math: `mean of draws     = <em>${fmt(mv.mean)}</em>   formula ${fmt(d.mean(P))}\nvariance of draws = <em>${fmt(mv.variance)}</em>   formula ${fmt(d.variance(P))}\nlargest |F_draws − F| = <em>${fmt(g.D, 4)}</em> at x = ${fmt(g.at, d.discrete ? 0 : 3)}` });
  }
  refresh();
  return N >= NMAX;
}
function stepClt() {
  const d = D(), P = Pm(), n = S.cltN, batch = transport.running ? clamp(Math.floor(S.avgs.length / 12), 1, 400) : 1;
  let draws = [];
  for (let i = 0; i < batch && S.avgs.length < MMAX; i++) { draws = []; for (let j = 0; j < n; j++) draws.push(d.sample(S.r, P).x); S.avgs.push(draws.reduce((a, b) => a + b, 0) / n); }
  S.lastDraws = draws;
  const M = S.avgs.length, mv = meanVar(S.avgs), g = gap(), se = sd() / Math.sqrt(n);
  const shown = draws.slice(0, 10).map(x => fmt(x, d.discrete ? 0 : 2)).join(' + ') + (n > 10 ? ' + …' : '');
  story.set({ step: `${M} average${M > 1 ? 's' : ''}`, title: batch === 1 ? `One average of ${n}: ${fmt(S.avgs[M - 1])}` : (g.D < 0.02 ? 'The averages make a bell' : 'The averages are piling up'),
    body: `Each bar counts averages of ${n}, not single draws. They centre on the mean <b>${fmt(d.mean(P))}</b> and spread only σ/√n = <b>${fmt(se)}</b>, so the axis is zoomed in. Orange is the normal bell the central limit theorem predicts.${S.dist === 'normal' || S.dist === 'uniform' ? '' : ' A lopsided start stays a little lopsided; that shrinks like 1/√n.'}`,
    math: `average = (${shown}) / ${n} = <em>${fmt(S.avgs[M - 1])}</em>\nspread of the averages = <em>${fmt(Math.sqrt(mv.variance))}</em>   predicted σ/√n = ${fmt(se)}\nlargest |F_averages − Φ| = <em>${fmt(g.D, 4)}</em>` });
  refresh();
  return M >= MMAX;
}
function stepLimit() {
  const list = schedule();
  S.idx = Math.min(S.idx + 1, list.length - 1);
  const n = list[S.idx];
  if (S.limit === 'poisson') {
    const res = binomVsPoisson(n, S.limLam); S.gaps.push(res); chart.push(res.tv, res.bound);
    const b = DISTS.binomial.pdf(res.at, { n, p: res.p }), q = DISTS.poisson.pdf(res.at, { lam: S.limLam });
    story.set({ step: `n = ${n}`, title: `${n} trials with chance ${fmt(res.p, 4)} each`, body: `λ = np stays <b>${fmt(S.limLam, 1)}</b> while the trials multiply and each gets rarer; the bars (binomial) close in on the diamonds (Poisson). The <b>total variation distance</b>, the most any event’s probability can differ, is <b>${fmt(res.tv, 4)}</b>; Barbour and Hall proved it is at most (1 − e^(−λ))·p = <b>${fmt(res.bound, 4)}</b>.`,
      math: `biggest single difference at k = ${res.at}: binomial ${fmt(b, 4)}, Poisson ${fmt(q, 4)}\nTV = ½ Σ |binomial(k) − Poisson(k)| = <em>${fmt(res.tv, 5)}</em>\nbound (1 − e^(−${fmt(S.limLam, 1)}))·${fmt(res.p, 4)} = <em>${fmt(res.bound, 5)}</em>` });
  } else {
    const res = binomVsNormal(n, S.limP); S.gaps.push(res); chart.push(res.D, res.bound);
    story.set({ step: `n = ${n}`, title: `${n} trials with chance ${fmt(S.limP, 2)} each`, body: `The curve is the normal with the binomial’s mean np = <b>${fmt(res.mu, 2)}</b> and spread √(npq) = <b>${fmt(res.sd, 3)}</b>. Their cumulative curves differ by at most <b>${fmt(res.D, 4)}</b>; the Berry–Esseen theorem promises at most <b>${fmt(res.bound, 4)}</b>. Compared half-way between whole numbers (the continuity correction) the gap is only ${fmt(res.Dc, 4)}.`,
      math: `largest |F_binomial − Φ| = <em>${fmt(res.D, 5)}</em> near k = ${res.at}\nBerry–Esseen 0.4748·(p² + q²)/√(npq) = <em>${fmt(res.bound, 5)}</em>\nwith the half-step correction: ${fmt(res.Dc, 5)} at k = ${res.atc}` });
  }
  refresh();
  return S.idx >= list.length - 1;
}
export function gap() {
  const d = D(), P = Pm();
  if (S.mode === 'clt') { const mu = d.mean(P), s = sd() / Math.sqrt(S.cltN); return S.avgs.length ? ksContinuous(S.avgs, x => normCdf((x - mu) / s)) : { D: NaN, at: NaN }; }
  if (!S.samples.length) return { D: NaN, at: NaN };
  return d.discrete ? ksDiscrete(S.samples, k => d.cdf(k, P), 0, Math.max(...S.samples)) : ksContinuous(S.samples, x => d.cdf(x, P));
}

/* ---------- keeping the page in step ---------- */
function refresh() {
  const d = D(), P = Pm();
  if (S.mode === 'samples') { const [x0, x1] = viewX(); if (S.a < x0 || S.b > x1 || S.a > x1 || S.b < x0) defaultInterval(); }
  plot.setView({ x: viewX(), y: [-0.07 * yTop(), yTop()] }); cdfPlot.setView({ x: viewX() });
  const dts = read.el.querySelectorAll('dt'), lim = S.mode === 'limits';
  dts[0].textContent = lim ? 'trials n' : S.mode === 'clt' ? 'averages' : 'draws';
  dts[1].textContent = S.mode === 'clt' ? 'mean of averages' : 'mean of draws'; dts[3].textContent = S.mode === 'clt' ? 'variance of averages' : 'variance of draws';
  dts[1].parentElement.hidden = lim; dts[3].parentElement.hidden = lim;
  if (lim) {
    const n = limN(), r = S.gaps[S.gaps.length - 1];
    read.set('n', String(n)); read.set('mean', '—'); read.set('fmean', fmt(S.limit === 'poisson' ? S.limLam : n * S.limP)); read.set('var', '—');
    read.set('fvar', fmt(S.limit === 'poisson' ? S.limLam * (1 - S.limLam / n) : n * S.limP * (1 - S.limP))); read.set('gap', r ? fmt(S.limit === 'poisson' ? r.tv : r.D, 4) : '—', true);
  } else {
    const xs = S.mode === 'clt' ? S.avgs : S.samples, mv = meanVar(xs), g = gap(), n = S.mode === 'clt' ? S.cltN : 1;
    read.set('n', String(xs.length)); read.set('mean', xs.length ? fmt(mv.mean) : '—'); read.set('fmean', fmt(d.mean(P)));
    read.set('var', xs.length > 1 ? fmt(mv.variance) : '—'); read.set('fvar', fmt(d.variance(P) / n)); read.set('gap', xs.length ? fmt(g.D, 4) : '—', true);
  }
  if (S.mode === 'samples') {
    const ip = intervalProb(), inside = S.samples.filter(x => x >= S.a && x <= S.b).length;
    iread.set('ab', d.discrete ? `${S.a} to ${S.b}` : `${fmt(S.a, 2)} to ${fmt(S.b, 2)}`); iread.set('area', fmt(ip.area, 4), true); iread.set('cdf', fmt(ip.cdf, 4));
    iread.set('frac', S.samples.length ? fmt(inside / S.samples.length, 4) : '—');
  }
  plot.request(); cdfPlot.request();
}
function intervalStory() {
  const d = D(), P = Pm(), ip = intervalProb();
  const Fa = d.discrete ? d.cdf(S.a - 1, P) : d.cdf(S.a, P), Fb = d.cdf(S.b, P);
  story.set({ step: 'interval', title: `P(${d.discrete ? `${S.a} ≤ X ≤ ${S.b}` : `${fmt(S.a, 2)} ≤ X ≤ ${fmt(S.b, 2)}`}) = ${fmt(ip.cdf, 4)}`,
    body: d.discrete ? `For a count the chance of the interval is the sum of its bars. The cumulative curve has already added them up: it climbs from F(${S.a - 1}) to F(${S.b}).`
      : `The shaded area, added up strip by strip, and the climb of the cumulative curve from F(a) to F(b) are the same number: the cumulative curve <b>is</b> the running area.`,
    math: d.discrete ? `sum of bars ${S.a}…${S.b} = <em>${fmt(ip.area, 6)}</em>\nF(${S.b}) − F(${S.a - 1}) = ${fmt(Fb, 6)} − ${fmt(Fa, 6)} = <em>${fmt(ip.cdf, 6)}</em>`
      : `area added up strip by strip = <em>${fmt(ip.area, 6)}</em>\nF(${fmt(S.b, 2)}) − F(${fmt(S.a, 2)}) = ${fmt(Fb, 6)} − ${fmt(Fa, 6)} = <em>${fmt(ip.cdf, 6)}</em>` });
}
function restart(note) {
  transport.pause(); S.r = rng(S.seed); S.samples = []; S.avgs = []; S.last = null; S.lastDraws = []; S.idx = -1; S.gaps = []; chart.clear();
  transport.rearm();
  const d = D(), P = Pm();
  if (S.mode === 'samples') story.set({ step: 'ready', title: `The ${d.name} distribution`, body: `${note ? note + ' ' : ''}The orange ${d.discrete ? 'stems are the chance of each count' : 'curve is the density'}, from the formula. Press <b>step</b> to draw one value and see how it was made, or <b>run</b> to draw thousands and watch the bars settle onto the curve.`, math: `${d.formula}\nmean ${fmt(d.mean(P))}, variance ${fmt(d.variance(P))}, values: ${d.support}` });
  else if (S.mode === 'clt') story.set({ step: 'ready', title: `Averages of ${S.cltN} ${d.name} draws`, body: `${note ? note + ' ' : ''}Each step draws ${S.cltN} values and keeps only their average. Press <b>run</b> to collect thousands of averages; whatever the starting shape, they pile up into the orange bell, a normal with mean ${fmt(d.mean(P))} and spread σ/√n = ${fmt(sd() / Math.sqrt(S.cltN))}.` });
  else { stepLimit(); transport.rearm(); return; }
  refresh();
}
function newShape(note) { restart(note); }
function showLimitControls() { mlText.innerHTML = ML[S.mode !== 'limits' ? S.dist : S.limit === 'poisson' ? 'poisson' : 'binomial']; lamSlider.el.hidden = S.limit !== 'poisson'; pSlider.el.hidden = S.limit !== 'normal'; legend(); }
function showModeControls() {
  cltBox.hidden = S.mode !== 'clt'; limBox.hidden = S.mode !== 'limits'; showLimitControls();
  intCard.parentElement.hidden = S.mode !== 'samples'; chartCard.parentElement.hidden = S.mode !== 'limits';
  distCard.parentElement.hidden = S.mode === 'limits'; seedRow.hidden = S.mode === 'limits';
  document.querySelector('#hint').textContent = S.mode === 'samples' ? 'Drag the gold handles (or click near one) to set an interval: its probability is the shaded area, and the climb on the right.'
    : S.mode === 'clt' ? 'Bars: averages of n draws. Orange: the normal bell the central limit theorem predicts. Right: their cumulative curves.' : 'Bars: the binomial. Orange: the distribution it is heading toward. Each step multiplies the number of trials.';
}
function modeChanged() { showModeControls(); restart(); }

buildParams();
showModeControls();
defaultInterval();
restart();
/** For the page test: where the left picture's axes are right now (canvas pixels). */
export const geometry = () => ({ view: plot.view, rect: plot.rect });
