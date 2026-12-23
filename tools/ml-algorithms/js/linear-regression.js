// Linear regression by gradient descent. The model is y = w·x + b; the loss is the mean squared error.
// Everything on screen is computed from the points on screen: the gradient, the update, the loss bowl,
// the exact optimum (normal equations) and the largest learning rate that still converges.
import { Plot, Chart, Transport, ui, theme, rng, data, fmt, alpha, ramp, clamp } from '../../../lab/lab.js';

const START = { w: -0.6, b: 2.2 };
const S = { seed: 3, pts: [], w: START.w, b: START.b, lr: 0.05, step: 0, path: [], squares: true, best: false, state: 'ready' };

/* ---------- the math ---------- */
// Means of x, y, x², xy, y²: the loss of any line follows from these five numbers.
function stats() {
  const n = S.pts.length; let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (const p of S.pts) { sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y; }
  return { n, mx: sx / n, my: sy / n, mxx: sxx / n, mxy: sxy / n, myy: syy / n };
}
// L(w, b) = mean((w·x + b − y)²), expanded so it costs the same for 5 points or 5,000.
const loss = (w, b, t = stats()) => w * w * t.mxx + 2 * w * b * t.mx + b * b - 2 * w * t.mxy - 2 * b * t.my + t.myy;
// ∂L/∂w = 2·mean((ŷ − y)·x), ∂L/∂b = 2·mean(ŷ − y)
const grad = (w, b, t = stats()) => ({ gw: 2 * (w * t.mxx + b * t.mx - t.mxy), gb: 2 * (w * t.mx + b - t.my) });
// The bottom of the bowl, solved exactly.
function optimum(t = stats()) {
  const varx = t.mxx - t.mx * t.mx;
  if (t.n < 2 || varx < 1e-12) return { w: 0, b: t.n ? t.my : 0, ok: false };
  const w = (t.mxy - t.mx * t.my) / varx;
  return { w, b: t.my - w * t.mx, ok: true };
}
// Gradient descent on a bowl converges only while lr < 2 / (largest curvature). The curvature matrix is 2·[[mean x², mean x], [mean x, 1]].
function lrLimit(t = stats()) {
  const a = t.mxx, c = 1, b = t.mx, lam = (a + c) / 2 + Math.sqrt(((a - c) / 2) ** 2 + b * b);
  return 1 / lam;   // 2 / (2·λmax)
}
const r2 = (w, b, t = stats()) => { const v = t.myy - t.my * t.my; return v < 1e-12 ? NaN : 1 - loss(w, b, t) / v; };

/* ---------- page ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');

const transport = new Transport(ui.card(side, 'Gradient descent'), {
  speed: 12,
  onStep: stepOnce,
  onReset: () => { S.w = START.w; S.b = START.b; restart('Back to the starting line.'); },
});
const lrSlider = ui.slider(transport.el.parentElement, {
  label: 'learning rate', min: 0.001, max: 1, value: S.lr, log: true, format: v => fmt(v, 3),
  hint: 'how far each step goes',
  onInput: v => { S.lr = v; if (S.state !== 'ready') { S.state = 'ready'; transport.rearm(); } refresh(); },
});

const read = ui.readout(ui.card(side, 'The line right now'), [['w', 'slope w'], ['b', 'height b'], ['loss', 'loss'], ['best', 'lowest possible'], ['r2', 'R²'], ['limit', 'largest safe rate']]);

const chartCard = ui.card(side, 'Loss after each step');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'loss' }], xLabel: 'step', log: true });

const dataCard = ui.card(side, 'Data');
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new points', onClick: () => { S.seed++; newData(); } });
ui.button(dataRow, { label: 'clear', kind: 'ghost', onClick: () => { S.pts = []; restart('No points. Click the left picture to add some.'); } });
ui.check(dataCard, { label: 'draw the squared errors as squares', value: S.squares, onChange: v => { S.squares = v; dataPlot.request(); } });
ui.check(dataCard, { label: 'show the best possible line', value: S.best, onChange: v => { S.best = v; dataPlot.request(); lossPlot.request(); } });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'A step that is too big', text: 'Set the rate just past the safe limit and run. Each step overshoots the valley and lands higher.', run: () => { S.w = START.w; S.b = START.b; lrSlider.set(clamp(lrLimit() * 1.06, 0.001, 1), true); S.lr = lrSlider.value; restart(); transport.run(); } },
  { title: 'A step that is too small', text: 'At 0.002 the line barely moves. Count how many steps it needs.', run: () => { S.w = START.w; S.b = START.b; lrSlider.set(0.002, true); S.lr = 0.002; restart(); transport.run(); } },
  { title: 'One point far away', text: 'Add a single outlier and watch how hard the squares pull the line toward it.', run: () => { S.pts.push({ x: 3.2, y: -3.6 }); lrSlider.set(0.05, true); S.lr = 0.05; restart('One point was added far below the rest.'); transport.run(); } },
  { title: 'Do it by hand', text: 'Drag the gold handles and try to beat the lowest possible loss. You cannot.', run: () => { transport.pause(); S.best = false; S.squares = true; story.set({ step: 'your turn', title: 'Fit the line yourself', body: 'Drag the two gold handles on the line. The loss in the panel is the average area of the squares. The lowest it can go is <b>' + fmt(loss(optimum().w, optimum().b)) + '</b>.' }); dataPlot.request(); } },
]);

/* ---------- left: the data and the line ---------- */
const handleX = [-3.4, 3.4];
const handles = () => handleX.map(x => ({ x, y: S.w * x + S.b }));
const dataPlot = new Plot('#data-plot', {
  x: [-4.2, 4.2], y: [-4.2, 4.2], equal: true, xLabel: 'x', yLabel: 'y', title: 'the data and the line',
  draw(p) {
    const cErr = theme.series(1), cPt = theme.series(0);
    if (S.squares) for (const q of S.pts) {
      const yh = S.w * q.x + S.b, e = q.y - yh;                      // the miss, and the square built on it
      p.rect2(q.x, yh, q.x + Math.abs(e) * (q.x > 0 ? -1 : 1), q.y, { fill: alpha(cErr, 0.09), color: alpha(cErr, 0.4), width: 1 });
    }
    for (const q of S.pts) p.line(q.x, q.y, q.x, S.w * q.x + S.b, { color: cErr, width: 1.5 });
    if (S.best && S.pts.length > 1) { const o = optimum(); p.fn(x => o.w * x + o.b, { color: theme.c('--ink-muted'), width: 1.5, dash: [5, 5] }); }
    p.fn(x => S.w * x + S.b, { color: theme.c('--ink'), width: 3 });
    p.dots(S.pts.map(q => ({ x: q.x, y: q.y, label: 0 })), { r: 5.5, color: cPt });
    for (const h of handles()) p.dot(h.x, h.y, { color: theme.c('--gilt'), r: 7, ringColor: theme.c('--ink') });
  },
});
// handles first, so that a handle under a point still grabs the line
dataPlot.draggable(handles, {
  radius: 16,
  onDrag(_, i, at) {
    const other = handles()[1 - i], mine = { x: handleX[i], y: at.y };
    S.w = (mine.y - other.y) / (mine.x - other.x); S.b = mine.y - S.w * mine.x;
    manual('You moved the line.');
  },
});
dataPlot.draggable(() => S.pts, {
  onDrag(pt, _, at) { pt.x = at.x; pt.y = at.y; dataChanged(); },
  onTap(pt, i, e) { if (e.shiftKey) { S.pts.splice(i, 1); dataChanged(); } },
});
dataPlot.on('click', at => { S.pts.push({ x: at.x, y: at.y }); dataChanged(); });

/* ---------- right: every possible line, coloured by its loss ---------- */
const lossPlot = new Plot('#loss-plot', {
  x: [-3, 3], y: [-4, 4], xLabel: 'slope w', yLabel: 'height b', title: 'the loss of every line',
  draw(p) {
    if (S.pts.length < 2) { p.text(0, 0, 'needs two points', { align: 'center', color: theme.c('--ink-muted') }); return; }
    const t = stats(), o = optimum(t), lo = loss(o.w, o.b, t);
    const v = p.view, hi = Math.max(loss(v.x[0], v.y[0], t), loss(v.x[1], v.y[1], t), loss(v.x[0], v.y[1], t), loss(v.x[1], v.y[0], t));
    const span = Math.log(hi - lo + 1);
    const col = theme.series(0);
    p.heat((w, b) => ramp(0.75 * Math.log(loss(w, b, t) - lo + 1) / span, col), { res: 6 });
    for (let k = 1; k <= 6; k++) p.contour((w, b) => loss(w, b, t), lo + (hi - lo) * Math.pow(k / 7, 2.6), { color: alpha(theme.c('--ink'), 0.22), width: 1, res: 10 });
    if (S.path.length > 1) p.path(S.path.map(q => [q.w, q.b]), { color: theme.c('--gilt-ink'), width: 2 });
    S.path.forEach((q, i) => { if (i < S.path.length - 1) p.dot(q.w, q.b, { color: theme.c('--gilt-ink'), r: 2.5, ring: false }); });
    if (S.best || S.state === 'done') { p.dot(o.w, o.b, { color: theme.c('--ink'), r: 5, shape: 'cross', ring: false }); p.text(o.w, o.b, 'lowest', { dx: 9, dy: -9, size: 11, color: theme.c('--ink-muted'), bg: true }); }
    p.dot(S.w, S.b, { color: theme.c('--gilt'), r: 7, ringColor: theme.c('--ink') });
  },
});
lossPlot.on('click', at => { S.w = at.x; S.b = at.y; manual('You dropped the line at a new slope and height.'); });
lossPlot.on('move', at => { if (S.pts.length > 1) lossPlot.tip(`w ${fmt(at.x, 2)}  b ${fmt(at.y, 2)}\nloss ${fmt(loss(at.x, at.y))}`, at.x, at.y); });
lossPlot.on('leave', () => lossPlot.tip(null));

/* ---------- one step of gradient descent ---------- */
function stepOnce() {
  if (S.pts.length < 2) { story.set({ title: 'Nothing to fit yet', body: 'A line needs at least two points. Click the left picture to add them.' }); return true; }
  const t = stats(), before = loss(S.w, S.b, t), { gw, gb } = grad(S.w, S.b, t), w0 = S.w, b0 = S.b;
  S.w = w0 - S.lr * gw; S.b = b0 - S.lr * gb; S.step++;
  const after = loss(S.w, S.b, t);
  S.path.push({ w: S.w, b: S.b }); chart.push(after);
  const math =
    `∂L/∂w = 2·mean((ŷ − y)·x) = <em>${fmt(gw)}</em>\n` +
    `∂L/∂b = 2·mean(ŷ − y)     = <em>${fmt(gb)}</em>\n` +
    `w ← ${fmt(w0)} − ${fmt(S.lr)} × ${fmt(gw)} = <em>${fmt(S.w)}</em>\n` +
    `b ← ${fmt(b0)} − ${fmt(S.lr)} × ${fmt(gb)} = <em>${fmt(S.b)}</em>\n` +
    `loss ${fmt(before)} → <em>${fmt(after)}</em>`;
  let done = false;
  if (!Number.isFinite(after) || after > 1e9) {
    S.state = 'diverged'; done = true;
    story.set({ step: `step ${S.step}`, title: 'The loss ran away', body: `Every step jumped clear across the valley and landed higher than it started. With these points the largest rate that still settles is <b>${fmt(lrLimit(t), 3)}</b>; yours is <b>${fmt(S.lr, 3)}</b>. Lower it and reset.`, math });
  } else if (Math.hypot(gw, gb) < 1e-4) {
    S.state = 'done'; done = true;
    story.set({ step: `step ${S.step}`, title: 'Settled at the bottom', body: `The slope of the loss is now flat in both directions, so there is nowhere lower to go. Gradient descent reached <b>w = ${fmt(S.w)}</b>, <b>b = ${fmt(S.b)}</b>; solving the equations exactly gives w = ${fmt(optimum(t).w)}, b = ${fmt(optimum(t).b)}.`, math });
  } else {
    S.state = 'running';
    const dir = (g, up, down) => (Math.abs(g) < 1e-3 ? 'leave it' : g < 0 ? up : down);
    story.set({ step: `step ${S.step}`, title: after > before ? 'Overshot: the loss went up' : 'One step downhill', body: `The gradient says how the loss changes if each number grows. So: slope, <b>${dir(gw, 'raise it', 'lower it')}</b>; height, <b>${dir(gb, 'raise it', 'lower it')}</b>. Each moves by the rate times its gradient.`, math });
  }
  refresh();
  return done;
}

/* ---------- keeping the page in step with the state ---------- */
function refresh() {
  const t = stats(), has = S.pts.length > 1, o = optimum(t);
  read.set('w', fmt(S.w)); read.set('b', fmt(S.b));
  read.set('loss', has ? fmt(loss(S.w, S.b, t)) : '—', true);
  read.set('best', has ? fmt(loss(o.w, o.b, t)) : '—');
  read.set('r2', has ? fmt(r2(S.w, S.b, t), 3) : '—');
  read.set('limit', has ? fmt(lrLimit(t), 3) : '—', has && S.lr > lrLimit(t));
  dataPlot.request(); lossPlot.request();
}
// Begin a fresh descent from the current line.
function restart(note) {
  transport.pause(); S.step = 0; S.state = 'ready'; S.path = [{ w: S.w, b: S.b }];
  chart.clear(); if (S.pts.length > 1) chart.push(loss(S.w, S.b));
  transport.rearm(); fitLossView();
  story.set({ step: 'ready', title: 'A line that misses', body: (note ? note + ' ' : '') + (S.pts.length > 1 ? `This line has a loss of <b>${fmt(loss(S.w, S.b))}</b>. Press <b>step</b> to take one step of gradient descent, or <b>run</b> to keep going.` : 'Add at least two points.') });
  refresh();
}
function manual(note) { restart(note); }
function dataChanged() { restart('The points changed, so the bowl on the right changed with them.'); }
// Frame the loss picture around the bottom of the bowl, wide enough to hold the current line.
function fitLossView() {
  if (S.pts.length < 2) return;
  const o = optimum();
  const hw = Math.max(2.4, Math.abs(S.w - o.w) * 1.25), hb = Math.max(3.2, Math.abs(S.b - o.b) * 1.25);
  lossPlot.setView({ x: [o.w - hw, o.w + hw], y: [o.b - hb, o.b + hb] });
}
function newData() {
  const r = rng(S.seed);
  S.pts = data.line(r, { n: 22, slope: r.range(0.4, 1.0), intercept: r.range(-0.8, 0.8), noise: 0.55, x: [-3.4, 3.4] });
  S.w = START.w; S.b = START.b; restart();
}
newData();
