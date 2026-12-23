// Logistic regression by gradient descent. The model is p = σ(w₁·x₁ + w₂·x₂ + b), the probability that a point is orange (label 1);
// the loss is the mean log loss. Everything on screen is computed from the points on screen: the gradient, the update,
// the lowest loss any line can reach (Newton's method) and a learning rate below which descent can never overshoot.
import { Plot, Chart, Transport, ui, theme, rng, data, la, fmt, alpha } from '../../../lab/lab.js';

const START = { w1: -0.5, w2: 0.9, b: 1.2 };
const NAMES = ['blue', 'orange'];
const MAX_STEPS = 5000;
const S = { seed: 5, kind: 'overlap', pts: [], w1: START.w1, w2: START.w2, b: START.b, lr: 0.5, step: 0, ups: 0, cls: 1, best: false, state: 'ready', worst: -1, fit: null };

/* ---------- the math ---------- */
const sig = z => 1 / (1 + Math.exp(-z));
const zOf = (q, m = S) => m.w1 * q.x + m.w2 * q.y + m.b;
// The log loss of one point is −ln(probability given to its true label) = ln(1 + eᶻ) − y·z, written so it stays finite for huge z.
const softplus = z => (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z)));
const lossAt = (q, m = S) => softplus(zOf(q, m)) - q.label * zOf(q, m);
const lossOf = (m = S, pts = S.pts) => pts.reduce((s, q) => s + lossAt(q, m), 0) / pts.length;
// ∂L/∂w₁ = mean((p − y)·x₁), ∂L/∂w₂ = mean((p − y)·x₂), ∂L/∂b = mean(p − y)
function grad(m = S, pts = S.pts) {
  let g1 = 0, g2 = 0, gb = 0;
  for (const q of pts) { const e = sig(zOf(q, m)) - q.label; g1 += e * q.x; g2 += e * q.y; gb += e; }
  return { g1: g1 / pts.length, g2: g2 / pts.length, gb: gb / pts.length };
}
const rightCount = (m = S, pts = S.pts) => pts.filter(q => (zOf(q, m) > 0 ? 1 : 0) === q.label).length;
const usable = (pts = S.pts) => pts.some(q => q.label === 0) && pts.some(q => q.label === 1);
// The lowest loss any line can reach, found by Newton's method: a different road to the same bottom, used here only as a yardstick.
// When some line splits the two classes perfectly there is no bottom: the loss keeps falling towards 0 as the weights grow.
function bestFit(pts = S.pts) {
  if (!usable(pts)) return null;
  const split = m => pts.every(q => (q.label ? 1 : -1) * zOf(q, m) > 0);
  let m = { w1: 0, w2: 0, b: 0 };
  for (let it = 0; it < 80 && !split(m); it++) {
    const g = [0, 0, 0], Hs = la.zeros(3, 3);
    for (const q of pts) {
      const p = sig(zOf(q, m)), v = [q.x, q.y, 1];
      for (let a = 0; a < 3; a++) { g[a] += (p - q.label) * v[a]; for (let c = 0; c < 3; c++) Hs[a][c] += p * (1 - p) * v[a] * v[c]; }
    }
    if (Math.hypot(...g) / pts.length < 1e-12) break;
    for (let a = 0; a < 3; a++) Hs[a][a] += 1e-9;                     // so the solve never meets an exactly flat direction
    const d = la.solve(Hs, g); if (!d) break;
    const L0 = lossOf(m, pts); let t = 1, next;                      // take the Newton step, halving it while it fails to lower the loss
    do { next = { w1: m.w1 - t * d[0], w2: m.w2 - t * d[1], b: m.b - t * d[2] }; t /= 2; } while (lossOf(next, pts) > L0 && t > 1e-6);
    m = next;
  }
  return split(m) ? { separable: true } : { ...m, loss: lossOf(m, pts), separable: false };
}
// The loss never curves more sharply than ¼·mean(x̃x̃ᵀ), with x̃ = (x₁, x₂, 1). Below 2 / (that curvature) a step can never overshoot.
function safeRate(pts = S.pts) {
  const M = la.zeros(3, 3);
  for (const q of pts) { const v = [q.x, q.y, 1]; for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) M[a][c] += v[a] * v[c] / pts.length; }
  return 8 / la.eigSym(M).values[0];
}

/* ---------- page ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');

const transport = new Transport(ui.card(side, 'Gradient descent'), {
  speed: 10,
  onStep: stepOnce,
  onReset: () => { Object.assign(S, START); restart('Back to the starting line.'); },
});
const lrSlider = ui.slider(transport.el.parentElement, {
  label: 'learning rate', min: 0.01, max: 200, value: S.lr, log: true, format: v => fmt(v, v < 1 ? 3 : 2),
  hint: 'how far each step goes',
  onInput: v => { S.lr = v; if (S.state !== 'ready') { S.state = 'ready'; transport.rearm(); } refresh(); },
});

const read = ui.readout(ui.card(side, 'The model right now'), [['w1', 'w₁'], ['w2', 'w₂'], ['b', 'b'], ['norm', 'size of w'], ['loss', 'loss'], ['best', 'lowest possible'], ['acc', 'points right'], ['safe', 'always safe below']]);

const chartCard = ui.card(side, 'Loss after each step');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'loss' }], xLabel: 'step', log: true });

const dataCard = ui.card(side, 'Data');
const kindSeg = ui.seg(dataCard, { label: 'shape', options: [['overlap', 'overlapping'], ['apart', 'far apart'], ['xor', 'four corners']], value: S.kind, onChange: v => { S.kind = v; newData(); } });
ui.seg(dataCard, { label: 'a click adds', options: [[0, 'blue'], [1, 'orange']], value: S.cls, onChange: v => { S.cls = v; } });
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; restart(); } });
const bestCheck = ui.check(dataCard, { label: 'show the best possible line', value: S.best, onChange: v => { S.best = v; dataPlot.request(); } });
ui.legend(dataCard, [['blue, label 0', () => theme.series(0), 'dot'], ['orange, label 1', () => theme.series(1), 'square'], ['hardest point (ringed)', () => theme.c('--gilt-ink'), 'dot']]);

// The experiments sit below the fold on a small screen, so each one brings the pictures back into view.
const showStage = () => window.scrollTo({ top: innerWidth > 1020 ? 0 : document.querySelector('.lab-stage').getBoundingClientRect().top + scrollY - 64, behavior: 'smooth' });
ui.tries(ui.card(side, 'Try this'), [
  { title: 'A shape no line can split', text: 'Blue in two opposite corners, orange in the other two. Watch the loss stall at 0.693, the price of answering 0.5 to everything.', run: () => { setup('xor', 1); transport.run(); } },
  { title: 'Points a line splits perfectly', text: 'Nothing is wrong, so nothing stops it: the weights keep growing to squeeze out a little more certainty.', run: () => { setup('apart', 2); transport.run(); } },
  { title: 'A step that is too big', text: 'At a rate of 100 the first step jumps clear across the valley. The loss slides back, then jumps again: a sawtooth, not a descent.', run: () => { setup('overlap', 100); transport.run(); } },
  { title: 'Do it by hand', text: 'Drag the gold handles and try to beat the lowest possible loss. You cannot.', run: byHand },
].map(t => ({ ...t, run: () => { t.run(); showStage(); } })));
function setup(kind, lr) {
  S.kind = kind; kindSeg.set(kind, true); lrSlider.set(lr, true); S.lr = lr; newData();
}
function byHand() {
  if (S.kind !== 'overlap') setup('overlap', 0.5); else { transport.pause(); Object.assign(S, START); restart(); }
  S.best = false; bestCheck.set(false, true);
  story.set({ step: 'your turn', title: 'Fit the line yourself', body: `Drag the two round handles to move and turn the line. Drag the diamond towards the line to make the model surer of itself, away to make it more cautious. The lowest loss any line can reach on these points is <b>${S.fit && !S.fit.separable ? fmt(S.fit.loss) : '0'}</b>.` });
  dataPlot.request();
}

/* ---------- the line as something you can hold ---------- */
// Two round handles sit on the boundary. The diamond sits on the line where p = 0.88 (z = 2): its distance from the boundary is 2 / ‖w‖.
const H = [{ x: 0, y: 0 }, { x: 0, y: 0 }], band = { x: 0, y: 0 };
const norm = () => Math.hypot(S.w1, S.w2);
const hasLine = () => norm() > 1e-9;
function placeBand() {
  const n2 = S.w1 * S.w1 + S.w2 * S.w2;
  band.x = (H[0].x + H[1].x) / 2 + 2 * S.w1 / n2; band.y = (H[0].y + H[1].y) / 2 + 2 * S.w2 / n2;
}
function placeHandles() {
  if (!hasLine()) return;
  const n = norm(), ux = S.w1 / n, uy = S.w2 / n, fx = -S.b * ux / n, fy = -S.b * uy / n;   // the point of the boundary nearest the middle
  H[0].x = fx - 2.4 * uy; H[0].y = fy + 2.4 * ux; H[1].x = fx + 2.4 * uy; H[1].y = fy - 2.4 * ux;
  placeBand();
}

/* ---------- left: the points, the line, and how sure the model is everywhere ---------- */
const dataPlot = new Plot('#data-plot', {
  x: [-4.2, 4.2], y: [-4.2, 4.2], equal: true, xLabel: 'x₁', yLabel: 'x₂', title: 'the points and the line',
  draw(p) {
    const ink = theme.c('--ink'), shades = [[], []];
    // colour = which class the model leans to, strength = how far p is from 0.5
    p.heat((x, y) => {
      const pr = sig(S.w1 * x + S.w2 * y + S.b), k = pr > 0.5 ? 1 : 0, a = Math.round(Math.abs(2 * pr - 1) * 20);
      return a ? (shades[k][a] || (shades[k][a] = alpha(theme.series(k), a / 20 * 0.42))) : null;
    }, { res: 6 });
    if (S.best && S.fit && !S.fit.separable) p.abc(S.fit.w1, S.fit.w2, S.fit.b, { color: theme.c('--ink-muted'), width: 1.5, dash: [5, 5] });
    if (hasLine()) {
      p.abc(S.w1, S.w2, S.b - 2, { color: alpha(ink, 0.45), width: 1.2, dash: [3, 5] });   // z = +2, p = 0.88
      p.abc(S.w1, S.w2, S.b + 2, { color: alpha(ink, 0.45), width: 1.2, dash: [3, 5] });   // z = −2, p = 0.12
      p.abc(S.w1, S.w2, S.b, { color: ink, width: 3 });
    }
    p.dots(S.pts, { r: 5.5 });
    if (S.worst >= 0 && S.pts[S.worst]) p.dot(S.pts[S.worst].x, S.pts[S.worst].y, { fill: false, color: theme.c('--gilt-ink'), r: 11, width: 2.5 });
    if (hasLine()) {
      const lab = { size: 11, color: theme.c('--ink-muted'), bg: true, mono: true, align: 'center' };
      p.text(band.x, band.y, 'p = 0.88', { ...lab, dy: -17 });
      p.text(2 * (H[0].x + H[1].x) / 2 - band.x, 2 * (H[0].y + H[1].y) / 2 - band.y, 'p = 0.12', lab);
      for (const h of H) p.dot(h.x, h.y, { color: theme.c('--gilt'), r: 7, ringColor: ink });
      p.dot(band.x, band.y, { color: theme.c('--gilt'), r: 7, shape: 'diamond', ringColor: ink });
    }
  },
});
// handles first, so that a handle under a point still grabs the line
dataPlot.draggable(() => (hasLine() ? H : []), {
  radius: 16,
  onDrag(_, i, at) {
    const o = H[1 - i], tx = at.x - o.x, ty = at.y - o.y, len = Math.hypot(tx, ty);
    if (len < 0.3) return;
    const n = norm(); let ux = -ty / len, uy = tx / len;             // the new line runs through both handles; its normal is (ux, uy)
    if (ux * S.w1 + uy * S.w2 < 0) { ux = -ux; uy = -uy; }           // keep orange on the side it was on
    S.w1 = ux * n; S.w2 = uy * n; S.b = -(S.w1 * at.x + S.w2 * at.y);
    H[i].x = at.x; H[i].y = at.y; placeBand();
    restart('You moved the line.', true);
  },
});
dataPlot.draggable(() => (hasLine() ? [band] : []), {
  radius: 16,
  onDrag(_, __, at) {
    const n = norm(), ux = S.w1 / n, uy = S.w2 / n, mx = (H[0].x + H[1].x) / 2, my = (H[0].y + H[1].y) / 2;
    const d = Math.max(0.05, (at.x - mx) * ux + (at.y - my) * uy);   // how far the p = 0.88 line now is from the boundary
    S.w1 = ux * 2 / d; S.w2 = uy * 2 / d; S.b = -(S.w1 * mx + S.w2 * my); placeBand();
    restart('You changed how sure the line is of itself.', true);
  },
});
dataPlot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; dataChanged(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); dataChanged(); } },
});
dataPlot.on('click', at => { S.pts.push({ x: at.x, y: at.y, label: S.cls }); dataChanged(); });
dataPlot.on('move', at => { const z = zOf(at); dataPlot.tip(`x₁ ${fmt(at.x, 2)}  x₂ ${fmt(at.y, 2)}\nz ${fmt(z, 2)}  p(orange) ${fmt(sig(z), 3)}`, at.x, at.y); });
dataPlot.on('leave', () => dataPlot.tip(null));

/* ---------- right: the sigmoid, with every point at its own z ---------- */
const sigPlot = new Plot('#sig-plot', {
  x: [-6, 6], y: [-0.14, 1.14], xLabel: 'z = w₁·x₁ + w₂·x₂ + b', yLabel: 'p(orange)', title: 'the sigmoid',
  draw(p) {
    const v = p.view, faint = { color: theme.c('--ink-faint'), width: 1, dash: [3, 4] };
    p.line(v.x[0], 0.5, v.x[1], 0.5, faint); p.line(0, v.y[0], 0, v.y[1], faint);
    for (const q of S.pts) { const z = zOf(q); p.line(z, q.label, z, sig(z), { color: alpha(theme.series(q.label), 0.5), width: 1.2 }); }   // the miss, |p − y|
    p.fn(sig, { color: theme.c('--ink'), width: 2.5 });
    p.dots(S.pts.map(q => ({ x: zOf(q), y: q.label, label: q.label })), { r: 4 });
    const w = S.pts[S.worst];
    if (S.worst >= 0 && w) { p.dot(zOf(w), w.label, { fill: false, color: theme.c('--gilt-ink'), r: 9, width: 2.5 }); p.dot(zOf(w), sig(zOf(w)), { color: theme.c('--gilt'), r: 4, ringColor: theme.c('--ink') }); }
    const lab = { size: 11, color: theme.c('--ink-muted'), bg: true };
    p.text(v.x[0], 1, 'orange points sit up here', { ...lab, dx: 8, dy: -13 });
    p.text(v.x[1], 0, 'blue points sit down here', { ...lab, dx: -8, dy: 13, align: 'right' });
  },
});
sigPlot.on('move', at => sigPlot.tip(`z ${fmt(at.x, 2)}\np = 1 / (1 + e^−z) = ${fmt(sig(at.x), 3)}`, at.x, sig(at.x)));
sigPlot.on('leave', () => sigPlot.tip(null));

/* ---------- one step of gradient descent ---------- */
function hardest() { let k = -1, top = -1; S.pts.forEach((q, i) => { const l = lossAt(q); if (l > top) { top = l; k = i; } }); return k; }
function stepOnce() {
  if (!usable()) { story.set({ title: 'Nothing to separate yet', body: 'The model needs at least one blue point and one orange point. Click the left picture to add them.' }); return true; }
  const before = lossOf(), { g1, g2, gb } = grad(), m0 = { w1: S.w1, w2: S.w2, b: S.b };
  S.w1 = m0.w1 - S.lr * g1; S.w2 = m0.w2 - S.lr * g2; S.b = m0.b - S.lr * gb; S.step++;
  const after = lossOf(), n = S.pts.length, right = rightCount();
  chart.push(after); S.worst = hardest(); placeHandles(); if (after > before) S.ups++;
  const h = S.pts[S.worst], hz = zOf(h), hp = sig(hz), given = h.label ? hp : 1 - hp;
  const math =
    `∂L/∂w₁ = mean((p − y)·x₁) = <em>${fmt(g1)}</em>\n` +
    `∂L/∂w₂ = mean((p − y)·x₂) = <em>${fmt(g2)}</em>\n` +
    `∂L/∂b  = mean(p − y)      = <em>${fmt(gb)}</em>\n` +
    `w₁ ← ${fmt(m0.w1)} − ${fmt(S.lr)} × ${fmt(g1)} = <em>${fmt(S.w1)}</em>\n` +
    `w₂ ← ${fmt(m0.w2)} − ${fmt(S.lr)} × ${fmt(g2)} = <em>${fmt(S.w2)}</em>\n` +
    `b  ← ${fmt(m0.b)} − ${fmt(S.lr)} × ${fmt(gb)} = <em>${fmt(S.b)}</em>\n` +
    `loss ${fmt(before)} → <em>${fmt(after)}</em>\n` +
    `hardest point (${fmt(h.x, 2)}, ${fmt(h.y, 2)}), ${NAMES[h.label]}: z = ${fmt(hz)}, p = ${fmt(hp)}, loss = −ln(${fmt(given)}) = <em>${fmt(lossAt(h))}</em>`;
  const gnorm = Math.hypot(g1, g2, gb), sep = S.fit && S.fit.separable;
  let done = false, title, body;
  if (!Number.isFinite(after)) {
    S.state = 'diverged'; done = true; title = 'The numbers ran away';
    body = 'The weights grew so large that the loss can no longer be computed. Lower the learning rate and reset.';
  } else if (gnorm < 1e-4 && !sep) {
    S.state = 'done'; done = true; title = after > 0.6 ? 'Settled, having learned almost nothing' : 'Settled at the bottom';
    body = `The loss is now flat in every direction, so there is nowhere lower to go. Gradient descent stopped at <b>w₁ = ${fmt(S.w1)}</b>, <b>w₂ = ${fmt(S.w2)}</b>, <b>b = ${fmt(S.b)}</b>, with ${right} of ${n} points on the right side.` +
      (S.fit && !sep ? ` Newton's method, a different way to the same bottom, gives w₁ = ${fmt(S.fit.w1)}, w₂ = ${fmt(S.fit.w2)}, b = ${fmt(S.fit.b)}.` : '') +
      (after > 0.6 ? ' A loss of 0.693 is what answering 0.5 for every point costs. No straight line does much better on this shape.' : '');
  } else if (S.step >= MAX_STEPS) {
    S.state = 'done'; done = true; title = `Stopped after ${MAX_STEPS.toLocaleString('en')} steps, still moving`;
    body = sep ? `A line splits these points perfectly, so the loss has no lowest point. The size of w reached <b>${fmt(norm())}</b> and was still growing; the loss reached <b>${fmt(after)}</b> and was still falling. It would go on for ever.`
      : S.ups ? `The loss went up on <b>${S.ups.toLocaleString('en')}</b> of those steps. A step this long keeps jumping over the bottom and can never come to rest there. Lower the learning rate and reset.`
      : `The loss is <b>${fmt(after)}</b> and still creeping down. A larger learning rate would get there sooner.`;
  } else {
    S.state = 'running';
    if (after > before) { title = 'Overshot: the loss went up'; body = `The step was long enough to jump past the bottom of the valley and land higher on the other side. With these points a rate below <b>${fmt(safeRate(), 2)}</b> can never do that; yours is <b>${fmt(S.lr, 2)}</b>.`; }
    else if (sep && right === n) { title = 'Right about everything, and still pushing'; body = `All ${n} points are on the correct side. The only way left to lower the loss is to be surer: grow the weights so every probability moves closer to 0 or 1. The size of w is <b>${fmt(norm())}</b> and rising, and there is no value at which this stops.`; }
    else { title = 'One step downhill'; body = `Each point pulls on the weights by its miss, p − y, times its own coordinates. Points the model already gets right with confidence barely pull. The ringed point pulls hardest: it is ${NAMES[h.label]} and the model gave that only <b>${fmt(given)}</b>.`; }
  }
  story.set({ step: `step ${S.step}`, title, body, math });
  transport.speed = S.step < 20 ? 10 : S.step < 150 ? 60 : 400;      // watch the first steps one at a time, then hurry
  refresh();
  return done;
}

/* ---------- keeping the page in step with the state ---------- */
function refresh() {
  const ok = usable(), n = S.pts.length;
  read.set('w1', fmt(S.w1)); read.set('w2', fmt(S.w2)); read.set('b', fmt(S.b)); read.set('norm', fmt(norm()));
  read.set('loss', ok ? fmt(lossOf()) : '—', true);
  read.set('best', !S.fit ? '—' : S.fit.separable ? '0, never reached' : fmt(S.fit.loss));
  read.set('acc', n ? `${rightCount()} of ${n}` : '—');
  read.set('safe', ok ? fmt(safeRate(), 2) : '—', ok && S.lr > safeRate());
  // keep every point inside the sigmoid picture as the weights grow
  const far = S.pts.reduce((m, q) => Math.max(m, Math.abs(zOf(q))), 0), half = Math.max(6, 2 * Math.ceil((far + 0.4) / 2));
  if (Number.isFinite(half) && sigPlot.o.x[1] !== half) sigPlot.setView({ x: [-half, half] });
  dataPlot.request(); sigPlot.request();
}
// Begin a fresh descent from the current line.
function restart(note, keepHandles) {
  transport.pause(); S.step = 0; S.ups = 0; S.state = 'ready'; S.worst = -1; transport.speed = 10;
  S.fit = bestFit();
  chart.clear(); if (usable()) chart.push(lossOf());
  transport.rearm(); if (!keepHandles) placeHandles();
  const n = S.pts.length;
  story.set({ step: 'ready', title: 'A line that misses', body: (note ? note + ' ' : '') + (usable()
    ? `The shading shows how sure the model is on each side of its line. Right now it gets <b>${rightCount()} of ${n}</b> points right, with a loss of <b>${fmt(lossOf())}</b>. Press <b>step</b> to take one step of gradient descent, or <b>run</b> to keep going.`
    : 'Add at least one blue point and one orange point.') });
  refresh();
}
function dataChanged() { restart('The points changed.'); }
function newData() {
  const r = rng(S.seed);
  S.pts = S.kind === 'xor' ? data.xor(r, { n: 60, noise: 0.5 }) : S.kind === 'apart' ? data.split(r, { n: 40, gap: 1.9, spread: 0.55 }) : data.split(r, { n: 50, gap: 1.0, spread: 1.0 });
  Object.assign(S, START); restart();
}
newData();

window.__lab = { S, dataPlot, sigPlot, handles: () => ({ H, band }) };   // read by the tests, used by nothing on the page
