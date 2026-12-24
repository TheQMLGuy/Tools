// Self-training. A few points carry a label, most do not. Fit a classifier (a logistic regression, by Newton / IRLS) on the
// labelled points, let it score every unlabelled point, adopt the ones it is confident about as if they were labelled,
// and fit again. Repeat until nothing is confident enough. A mistake adopted early is trained on, and stays.
import { Plot, Chart, Transport, ui, theme, rng, la, fmt, alpha, mix, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const LAM = 0.1, CAP = 200;          // L2 penalty on the two slopes (not on the intercept); at most CAP rounds (never reached)
const sig = z => 1 / (1 + Math.exp(-z));
const logit = p => Math.log(p / (1 - p));
// Logistic regression  p = σ(w₁x + w₂y + b)  by Newton's method (iteratively reweighted least squares):
// minimise  Σ −[y log p + (1−y) log(1−p)] + ½ λ (w₁² + w₂²).  Gradient g = Σ (p − y) x + λ w,  Hessian H = Σ p(1−p) x xᵀ + λ I.
function fit(pts, ys) {
  const w = [0, 0, 0]; let iters = 0, grad = 0;
  for (; iters < 60; iters++) {
    const g = [LAM * w[0], LAM * w[1], 0], H = [[LAM, 0, 0], [0, LAM, 0], [0, 0, 1e-6]];
    for (let i = 0; i < pts.length; i++) {
      const x = [pts[i].x, pts[i].y, 1], q = sig(w[0] * x[0] + w[1] * x[1] + w[2]), r = q * (1 - q);
      for (let a = 0; a < 3; a++) { g[a] += (q - ys[i]) * x[a]; for (let b = 0; b < 3; b++) H[a][b] += r * x[a] * x[b]; }
    }
    grad = Math.hypot(g[0], g[1], g[2]);
    const d = la.solve(H, g); if (!d) break;
    let m = 0; for (let a = 0; a < 3; a++) { w[a] -= d[a]; m = Math.max(m, Math.abs(d[a])); }
    if (m < 1e-12) { iters++; break; }
  }
  return { w, iters, grad };
}
const score = (m, p) => m.w[0] * p.x + m.w[1] * p.y + m.w[2];
// L[i] = 0 or 1 for a labelled point (given or adopted), -1 for an unlabelled one.
function fitOn(pts, L) { const idx = []; L.forEach((l, i) => { if (l >= 0) idx.push(i); }); return fit(idx.map(i => pts[i]), idx.map(i => L[i])); }
function startRun(pts, lab) {
  const L = lab.slice(), m = fitOn(pts, L);
  return { L, given: lab.slice(), model: m, step: 0, newly: [], cands: [], done: false, adopted: 0 };
}
// One round: the current model scores every unlabelled point; those with confidence max(p, 1−p) ≥ tau are adopted
// with the class it favours (all at once, from the same model), then the model is fitted again on the enlarged set.
function stepRun(run, pts, tau) {
  const add = [];
  for (let i = 0; i < pts.length; i++) {
    if (run.L[i] >= 0) continue;
    const q = sig(score(run.model, pts[i]));
    if (Math.max(q, 1 - q) >= tau) add.push({ i, q, c: q >= 0.5 ? 1 : 0 });
  }
  run.cands = add;
  if (!add.length || run.step >= CAP) { run.done = true; run.newly = []; return run; }
  for (const a of add) run.L[a.i] = a.c;
  run.newly = add.map(a => a.i); run.adopted += add.length; run.step++;
  run.model = fitOn(pts, run.L);
  return run;
}
const classOf = (m, p) => (sig(score(m, p)) >= 0.5 ? 1 : 0);
function accuracy(m, pts) { const t = pts.filter(p => p.truth !== null); return t.length ? t.filter(p => classOf(m, p) === p.truth).length / t.length : NaN; }
function wrongAdopted(run, pts) { let w = 0; run.L.forEach((l, i) => { if (l >= 0 && run.given[i] < 0 && pts[i].truth !== null && l !== pts[i].truth) w++; }); return w; }
function makeData(kind, seed) {
  const r = rng(seed), spec = kind === 'bars' ? { c: [[0, 0.95], [0, -0.95]], sx: 1.9, sy: 0.4 } : kind === 'groups' ? { c: [[-1.8, -0.7], [1.8, 0.7]], sx: 0.9, sy: 0.8 } : { c: [[-1, -0.4], [1, 0.4]], sx: 1.05, sy: 1 }, out = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < 35; i++) out.push({ x: clamp(r.normal(spec.c[k][0], spec.sx), -4.8, 4.8), y: clamp(r.normal(spec.c[k][1], spec.sy), -3.4, 3.4), truth: k });
  return out;
}
// Two given labels per class. For the two long bars they sit at opposite ends (a trap); otherwise they are random.
function pickLabels(pts, kind, seed) {
  const lab = new Array(pts.length).fill(-1);
  for (const c of [0, 1]) {
    const idx = pts.map((p, i) => i).filter(i => pts[i].truth === c);
    if (kind === 'bars') idx.sort((a, b) => (c === 0 ? pts[a].x - pts[b].x : pts[b].x - pts[a].x)).slice(0, 2).forEach(i => { lab[i] = c; });
    else { const r = rng(seed * 7 + c); idx.map(i => [r(), i]).sort((a, b) => a[0] - b[0]).slice(0, 2).forEach(([, i]) => { lab[i] = c; }); }
  }
  return lab;
}

/* ---------- page ---------- */
const NAME = ['circle', 'square'];
const S = { kind: 'groups', seed: 12, tau: 0.9, place: '0', pts: [], lab: [], run: null, a0: NaN, hover: -1, ver: 0, quiet: false };
const f3 = (x, d = 3) => { if (!Number.isFinite(x)) return '—'; const s = x.toFixed(d); return (Number(s) === 0 ? (0).toFixed(d) : s).replace('-', '−'); };
const pc = x => (Number.isFinite(x) ? Math.round(100 * x) + '%' : '—');
const pm = v => { const s = f3(v); return s.startsWith('−') ? '− ' + s.slice(1) : '+ ' + s; };   // a term in a sum: "− 1.511", not "+ −1.511"
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'The loop');
const transport = new Transport(mainCard, { speed: 1.2, onStep: stepOnce, onReset: () => restart(false) });
const tauSlider = ui.slider(mainCard, { label: 'confidence needed to adopt', min: 0.55, max: 0.99, step: 0.01, value: S.tau, format: v => (+v).toFixed(2), onInput: v => { S.tau = +(+v).toFixed(2); changed(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['step', 'rounds so far'], ['given', 'given labels'], ['adopted', 'adopted so far'], ['wrong', 'adopted wrongly'], ['left', 'still unlabelled'], ['acc', 'accuracy now'], ['acc0', 'accuracy before round 1']]);

const dataCard = ui.card(side, 'Data and labels');
const dataSel = ui.select(dataCard, { label: 'data set', options: [['groups', 'two groups'], ['overlap', 'two overlapping groups'], ['bars', 'two long bars, labels at the ends']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
const placeSeg = ui.seg(dataCard, { label: 'a click on empty ground adds', options: [['0', 'a circle'], ['1', 'a square'], ['u', 'an unlabelled point']], value: S.place, onChange: v => { S.place = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'reset labels', kind: 'ghost', onClick: () => { S.lab = pickLabels(S.pts, S.kind, S.seed); changed(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Confidence spreads outward', text: 'Four labels, many points. Each round the line is fitted again, and more points qualify.', run() {
    setup('groups', 12, 0.9); changed(); const r = solveFor('groups', 12, 0.9);
    experiment('Easy points first', `Four given labels give a line that is <b>${pc(r.a0)}</b> right. The confident points are adopted, the line is fitted again on them, and after <b>${r.steps}</b> rounds it is <b>${pc(r.a1)}</b> right, with <b>${r.wrong}</b> of the <b>${r.adopted}</b> adopted points wrong. Press <b>reset</b> and <b>step</b> to watch the line move.`);
  } },
  { title: 'A high bar waits', text: 'Ask for 99% confidence and very little is adopted.', run() {
    setup('groups', 12, 0.99); changed(); const r = solveFor('groups', 12, 0.99), base = solveFor('groups', 12, 0.9);
    experiment('Safe, and slow', `At 0.99 only <b>${r.adopted}</b> points are ever adopted, and <b>${r.left}</b> are left unlabelled; at 0.90 the same data adopts <b>${base.adopted}</b> and leaves <b>${base.left}</b>. The final line is <b>${pc(r.a1)}</b> right against <b>${pc(base.a1)}</b>.`);
  } },
  { title: 'A low bar snowballs', text: 'Two long bars, labelled at opposite ends. The first line cuts across them, and every round believes it more.', run() {
    setup('bars', 5, 0.6); changed(); const r = solveFor('bars', 5, 0.6);
    experiment('Confidence is not correctness', `The ends make the first line separate left from right, not top from bottom: <b>${pc(r.a0)}</b> right. At 0.60 almost every point is adopted at once with that line's opinion, <b>${r.wrong}</b> of the <b>${r.adopted}</b> adopted are wrong, and the final line is <b>${pc(r.a1)}</b> right. Nothing in the loop can take a label back.`);
  } },
  { title: 'Overlap keeps its mistakes', text: 'Where the groups overlap, some confident points are on the wrong side. They stay adopted.', run() {
    setup('overlap', 5, 0.9); changed(); const r = solveFor('overlap', 5, 0.9);
    experiment('Wrong, adopted, and trained on', `The groups overlap, so even a 0.90 bar adopts mistakes: <b>${r.wrong}</b> of <b>${r.adopted}</b> adopted points disagree with the hidden truth (drawn with a cross). The line goes from <b>${pc(r.a0)}</b> to <b>${pc(r.a1)}</b> right. Once adopted, a wrong label is trained on like any other.`);
  } },
  { title: 'One wrong given label', text: 'Flip one of the four given labels to the wrong class and run the same loop.', run() {
    setup('groups', 12, 0.9); const i = S.lab.findIndex(l => l === 0); S.lab[i] = 1; changed();
    const r = solveFor('groups', 12, 0.9), s = S.run;
    experiment('A given label is never doubted', `The given circle <b>#${i + 1}</b> was relabelled as a square. The loop treats it like any other label: it ends <b>${pc(accuracy(s.model, S.pts))}</b> right, against <b>${pc(r.a1)}</b> with the true labels, and <b>${wrongAdopted(s, S.pts)}</b> adopted points are wrong against <b>${r.wrong}</b>.`);
  } },
]);

/* ---------- the stage: accuracy, and what was adopted ---------- */
const accCard = ui.card('#col', 'Accuracy against the hidden truth');
const accHost = document.createElement('div'); accHost.className = 'lab-chart'; accCard.appendChild(accHost);
const accChart = new Chart(accHost, { series: [{ name: 'points the line gets right', get color() { return theme.c('--gilt-ink'); } }], yMin: 0, yMax: 1, xLabel: 'round' });
const adCard = ui.card('#col', 'Labels adopted');
const adHost = document.createElement('div'); adHost.className = 'lab-chart'; adCard.appendChild(adHost);
const adChart = new Chart(adHost, { series: [{ name: 'adopted so far', get color() { return theme.c('--ink-muted'); }, dash: [4, 3] }, { name: 'of them wrong', get color() { return theme.c('--gilt-ink'); } }], yMin: 0, xLabel: 'round' });

const plot = new Plot('#plot', {
  x: [-5.2, 5.2], y: [-3.7, 3.7], equal: true, xLabel: 'feature 1', yLabel: 'feature 2', title: 'points, the line and the confidence bar',
  draw(p) {
    const run = S.run; if (!run) return;
    const m = run.model, ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), th = logit(clamp(S.tau, 0.501, 0.9999));
    const z = (x, y) => m.w[0] * x + m.w[1] * y + m.w[2];
    const c0 = [alpha(theme.series(0), 0.07), alpha(theme.series(0), 0.2)], c1 = [alpha(theme.series(1), 0.07), alpha(theme.series(1), 0.2)];
    p.heat((x, y) => { const v = z(x, y); return v > 0 ? c1[v >= th ? 1 : 0] : c0[v <= -th ? 1 : 0]; }, { res: 6 });
    p.abc(m.w[0], m.w[1], m.w[2] - th, { color: muted, width: 1.5, dash: [6, 5] });
    p.abc(m.w[0], m.w[1], m.w[2] + th, { color: muted, width: 1.5, dash: [6, 5] });
    p.abc(m.w[0], m.w[1], m.w[2], { color: ink, width: 2.5 });
    const fresh = new Set(run.newly);
    S.pts.forEach((pt, i) => {
      const g = run.given[i], l = run.L[i];
      if (g >= 0) { p.dot(pt.x, pt.y, { fill: false, color: theme.c('--gilt'), r: 11.5, width: 2.5 }); p.dot(pt.x, pt.y, { color: theme.series(g), shape: ['circle', 'square'][g], r: 7.5, ringColor: ink }); return; }
      if (l < 0) { p.dot(pt.x, pt.y, { fill: false, color: faint, r: 5.5, width: 2 }); return; }
      p.dot(pt.x, pt.y, { color: theme.series(l), shape: ['circle', 'square'][l], r: 5.5 });
      if (fresh.has(i)) p.dot(pt.x, pt.y, { fill: false, color: ink, r: 10, width: 2 });
      if (pt.truth !== null && pt.truth !== l) { const d = 0.11; p.line(pt.x - d, pt.y - d, pt.x + d, pt.y + d, { color: ink, width: 2 }); p.line(pt.x - d, pt.y + d, pt.x + d, pt.y - d, { color: ink, width: 2 }); }
    });
    if (S.hover >= 0 && S.pts[S.hover]) { const pt = S.pts[S.hover]; p.dot(pt.x, pt.y, { fill: false, color: ink, r: 15, width: 2 }); }
  },
});
plot.draggable(() => S.pts, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; restart(true); },
  onTap(pt, i, e) {
    if (e.shiftKey) { S.pts.splice(i, 1); S.lab.splice(i, 1); changed(); return; }
    S.lab[i] = S.lab[i] === 0 ? 1 : S.lab[i] === 1 ? -1 : 0;       // a tap turns a point: unlabelled, circle, square, unlabelled
    if (S.pts[i].truth === null && S.lab[i] >= 0) S.pts[i].truth = S.lab[i];
    changed();
  },
});
plot.on('click', at => {
  const u = S.place === 'u';
  S.pts.push({ x: at.x, y: at.y, truth: u ? null : +S.place }); S.lab.push(u ? -1 : +S.place); changed();
});
plot.on('move', at => {
  const here = plot.px(at.x, at.y); let near = -1, best = 15;
  S.pts.forEach((p, i) => { const q = plot.px(p.x, p.y), d = Math.hypot(q[0] - here[0], q[1] - here[1]); if (d < best) { best = d; near = i; } });
  if (near !== S.hover) { S.hover = near; tell(); plot.request(); }
  if (near >= 0) {
    const p = S.pts[near], q = sig(score(S.run.model, p)), l = S.run.L[near];
    plot.tip(`point #${near + 1}, ${S.run.given[near] >= 0 ? 'given ' + NAME[S.run.given[near]] : l >= 0 ? 'adopted ' + NAME[l] : 'unlabelled'}\np(square) = ${f3(q)}`, p.x, p.y);
  } else plot.tip(null);
});
plot.on('leave', () => { plot.tip(null); if (S.hover !== -1) { S.hover = -1; tell(); plot.request(); } });

/* ---------- the run, one round at a time ---------- */
function stats() {
  const run = S.run, n = S.pts.length, given = run.given.filter(l => l >= 0).length, left = run.L.filter(l => l < 0).length;
  return { n, given, left, adopted: run.adopted, wrong: wrongAdopted(run, S.pts), acc: accuracy(run.model, S.pts) };
}
function record() { const s = stats(); accChart.push(s.acc); adChart.push(s.adopted, s.wrong); }
function stepOnce() {
  const r = S.run; if (r.done || !S.pts.length) { show(); return true; }
  stepRun(r, S.pts, S.tau); if (!r.done) record();
  if (!S.quiet) show();
  return r.done;
}
function restart(solveNow) {
  transport.pause();
  S.run = startRun(S.pts, S.lab); S.a0 = accuracy(S.run.model, S.pts); S.hover = -1;
  accChart.clear(); adChart.clear(); record();
  transport.rearm();
  if (solveNow) finish(); else show();
}
function finish() {
  S.quiet = true; let g = 0;
  while (!S.run.done && !transport.step() && g++ < CAP + 5);
  S.quiet = false; transport.done = true; transport._sync(); show();
}
// The labels, the threshold or the data changed: run to the end at once. `reset` goes back to the first fit to watch it.
function changed() { S.ver++; restart(true); }

/* ---------- words ---------- */
function solveFor(kind, seed, tau) {
  const pts = makeData(kind, seed), lab = pickLabels(pts, kind, seed), run = startRun(pts, lab), a0 = accuracy(run.model, pts);
  while (!run.done) stepRun(run, pts, tau);
  return { a0, a1: accuracy(run.model, pts), steps: run.step, adopted: run.adopted, wrong: wrongAdopted(run, pts), left: run.L.filter(l => l < 0).length };
}
// Arithmetic for one unlabelled point: its score under the current line, the probability, and whether it clears the bar.
function pointMath(i) {
  const m = S.run.model, p = S.pts[i], zz = score(m, p), q = sig(zz), conf = Math.max(q, 1 - q);
  return `#${i + 1} at (${f3(p.x, 2)}, ${f3(p.y, 2)}): z = ${f3(m.w[0])}·x ${pm(m.w[1])}·y ${pm(m.w[2])} = ${f3(zz)}\np(square) = σ(z) = ${f3(q)}, confidence ${f3(conf)} ${conf >= S.tau ? '≥' : '<'} ${f3(S.tau, 2)}: ${conf >= S.tau ? 'adopted as a ' + NAME[q >= 0.5 ? 1 : 0] : 'not yet'}`;
}
function model(m) { return `line: z = ${f3(m.w[0])}·x ${pm(m.w[1])}·y ${pm(m.w[2])}   (Newton: ${m.iters} iterations, gradient ${m.grad.toExponential(1)})`; }
function tell() {
  const n = S.pts.length, r = S.run, s = n ? stats() : null;
  if (!n) return story.set({ step: 'no points', title: 'Nothing to train on', body: 'There are no points. Under <b>a click on empty ground adds</b> choose a kind, then click the picture to add points.' });
  const classes = [0, 1].map(c => r.given.filter(l => l === c).length);
  if (!classes[0] && !classes[1]) return story.set({ step: 'no labels', title: 'Nothing to learn from', body: `None of the ${n} points is labelled, so there is nothing to fit. Tap a point to label it: a tap turns it circle, square, then back to unlabelled.` });
  const hov = S.hover >= 0 && r.L[S.hover] < 0 ? S.hover : -1, note = hov >= 0 ? '\n' + pointMath(hov) : '';
  if (r.step === 0 && !r.done) return story.set({ step: 'start', title: 'A line from the given labels',
    body: `The <b>${s.given}</b> given labels (gold rings) are fitted with a logistic regression: the solid line is where it is 50/50, the dashes are where it is ${f3(S.tau, 2)} sure. It is <b>${pc(s.acc)}</b> right on all the points. Each round, every unlabelled point outside the dashes is adopted with the line's guess, and the line is fitted again.${classes[0] && classes[1] ? '' : ' With labels of only one class every point looks like that class.'}`,
    math: model(r.model) + note });
  if (r.done) {
    const first = Number.isFinite(S.a0) ? pc(S.a0) : '—';
    return story.set({ step: `finished after ${r.step} ${r.step === 1 ? 'round' : 'rounds'}`, title: 'Nobody is confident enough any more',
      body: `The line went from <b>${first}</b> to <b>${pc(s.acc)}</b> right. <b>${s.adopted}</b> points were adopted${s.adopted ? `, <b>${s.wrong}</b> wrongly (crosses)` : ''}, and <b>${s.left}</b> stay unlabelled because they are too close to the line for a ${f3(S.tau, 2)} bar.`,
      math: model(r.model) + `\nadopted ${s.adopted}, wrong ${s.wrong}, left ${s.left}` + note });
  }
  const top = r.cands.slice().sort((a, b) => Math.abs(b.q - 0.5) - Math.abs(a.q - 0.5)).slice(0, 3).map(a => `#${a.i + 1} p = ${f3(a.q)} → ${NAME[a.c]}`);
  story.set({ step: `round ${r.step}`, title: `${plural(r.newly.length, 'point')} confident enough`,
    body: `The previous line scored every unlabelled point. <b>${r.newly.length}</b> had confidence ≥ ${f3(S.tau, 2)}, and were adopted with its guess (ringed). The line was then fitted on <b>${s.given + s.adopted}</b> points and is <b>${pc(s.acc)}</b> right. <b>${s.left}</b> unlabelled remain.`,
    math: `most confident: ${top.join(';  ')}\n` + model(r.model) + `\nadopted so far ${s.adopted}, of them wrong ${s.wrong}` + note });
}
function experiment(title, body) {
  story.set({ step: 'experiment', title, body, math: `rounds ${S.run.step}    given ${stats().given}    adopted ${stats().adopted}    wrong ${stats().wrong}    left ${stats().left}` });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/* ---------- keeping the page in step with the state ---------- */
function show() {
  const n = S.pts.length;
  if (n && S.run) {
    const s = stats();
    read.set('step', String(S.run.step)); read.set('given', `${s.given} of ${s.n}`); read.set('adopted', String(s.adopted)); read.set('wrong', String(s.wrong), s.wrong > 0);
    read.set('left', String(s.left)); read.set('acc', pc(s.acc)); read.set('acc0', pc(S.a0));
  } else for (const k of ['step', 'given', 'adopted', 'wrong', 'left', 'acc', 'acc0']) read.set(k, '—');
  tell(); plot.request();
}
function setup(kind, seed, tau) {
  S.kind = kind; S.seed = seed; dataSel.set(kind, true); S.pts = makeData(kind, seed); S.lab = pickLabels(S.pts, kind, seed);
  S.tau = tau; tauSlider.set(tau, true);
}
function newData() { S.pts = makeData(S.kind, S.seed); S.lab = pickLabels(S.pts, S.kind, S.seed); changed(); }
theme.onChange(() => { plot.request(); });
newData();

export { S, LAM, fit, fitOn, score, sig, startRun, stepRun, makeData, pickLabels, stats, accuracy };
