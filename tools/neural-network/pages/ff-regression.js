// A network that fits a curve. The network, its loss and its training step are in ff-labs.js (RegressLab); this file
// draws what the lab holds: the points, the network's curve, the piece each hidden neuron adds to it, and the network
// itself with its real weights.
import { Plot, Chart, ui, theme, rng, fmt, alpha, clamp } from '../../../lab/lab.js';
import { RegressLab, REGRESS_DEFAULTS } from './ff-labs.js';
import { CURVES } from './ff-data.js';
import { NetView, onFrame, tiny, layerNames, trainCard, netCard, toTop, neuronLine, neuronName, weightName, updateLines } from './ff-ui.js';

const lab = new RegressLab(rng), S = lab.S;
// what the page is looking at: the chosen neuron (null = the first of the last hidden layer), the x being probed, what to draw
const V = { sel: null, x: 1.2, pieces: true, test: true, last: null, note: '' };
const inName = () => 'x', outName = () => 'the output';
const outLayer = () => lab.net.W.length;
const sel = () => (S.layers === 0 ? null : V.sel && V.sel.l >= 1 && V.sel.l < outLayer() && V.sel.j < S.units ? V.sel : { l: outLayer() - 1, j: 0 });
const pieceColor = j => theme.series(1 + j % 7);
const num = v => (v < 0 ? `(${fmt(v, 2)})` : fmt(v, 2));

/* ---------- the strip above the pictures ---------- */
const bar = document.querySelector('#bar');
const setSeg = ui.seg(bar, { label: 'data', options: Object.entries(CURVES).map(([k, v]) => [k, v.name]), value: S.set, onChange: v => { S.set = v; freshData(`New data: ${CURVES[v].name}.`); } });
ui.check(bar, { label: 'draw each neuron\'s piece', value: V.pieces, onChange: v => { V.pieces = v; plot.request(); } });
ui.check(bar, { label: 'show the test points', value: V.test, onChange: v => { V.test = v; plot.request(); } });
const barBtns = ui.row(bar);
ui.button(barBtns, { label: 'new points', onClick: () => { S.dseed++; freshData('New points round the same curve.'); } });
ui.button(barBtns, { label: 'clear', kind: 'ghost', onClick: () => { lab.pts.length = 0; lab.test.length = 0; dataChanged('No points. Click the picture to add some. The test points went too, so there is no test loss.'); } });

/* ---------- left: the points, the network's curve, and the pieces it is the sum of ---------- */
const plot = new Plot('#curve', {
  x: [-3.7, 3.7], y: [-3.1, 3.1], xLabel: 'x', yLabel: 'y', title: 'the points and the network\'s curve',
  draw(p) {
    const v = p.view, n = 240, xs = Float64Array.from({ length: n + 1 }, (_, i) => v.x[0] + (v.x[1] - v.x[0]) * i / n), c = lab.curves(xs);
    const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), s = sel(), L = outLayer();
    const line = (ys, o) => { let run = []; const flush = () => { if (run.length > 1) p.path(run, o); run = []; }; for (let i = 0; i <= n; i++) { if (Number.isFinite(ys[i])) run.push([xs[i], clamp(ys[i], -60, 60)]); else flush(); } flush(); };
    p.line(v.x[0], 0, v.x[1], 0, { color: alpha(ink, 0.22), width: 1 });
    if (V.pieces) {
      c.pieces.forEach((ys, j) => { const on = s && s.l === L - 1 && s.j === j; line(ys, { color: pieceColor(j), width: on ? 3 : 1.5, alpha: on ? 1 : 0.85 }); });
      p.line(v.x[0], c.bias, v.x[1], c.bias, { color: muted, width: 1.25, dash: [2, 5] });
      p.text(v.x[1], c.bias, 'bias', { align: 'right', dx: -6, dy: -9, size: 10.5, color: muted });
    }
    if (s && !(s.l === L - 1 && V.pieces)) line(Float64Array.from({ length: n + 1 }, (_, i) => c.acts[s.l - 1].d[i * S.units + s.j]), { color: theme.c('--gilt-ink'), width: 2, dash: [6, 4] });
    if (S.layers > 0) {                    // where each first-layer neuron bends: its sum w·x + b is zero at x = −b/w
      const W = lab.net.W[0], b = lab.net.b[0];
      for (let j = 0; j < W.c; j++) { const at = -b.d[j] / W.d[j]; if (!(at > v.x[0] && at < v.x[1])) continue; const on = s && s.l === 1 && s.j === j; p.line(at, v.y[0], at, v.y[0] + (v.y[1] - v.y[0]) * (on ? 1 : 0.045), { color: L === 2 ? pieceColor(j) : muted, width: on ? 1.5 : 3, dash: on ? [3, 4] : [] }); }
    }
    if (V.test) p.dots(lab.test, { r: 3, fill: false, color: theme.c('--ink-faint'), shape: 'circle' });
    line(c.y, { color: ink, width: 3.25 });
    p.dots(lab.pts, { r: 5, color: theme.series(0), shape: 'circle' });
    // the probe: a guide at x, a mark on every piece, and on the curve where they add up
    const pr = lab.net.probe([V.x]), y = pr.acts[L][0];
    p.line(V.x, v.y[0], V.x, v.y[1], { color: alpha(ink, 0.4), width: 1, dash: [4, 4] });
    if (V.pieces && L > 1) pr.acts[L - 1].forEach((h, j) => p.dot(V.x, clamp(h * lab.net.W[L - 1].d[j], -60, 60), { color: pieceColor(j), r: 3.5, ring: false }));
    if (Number.isFinite(y)) p.dot(V.x, clamp(y, -60, 60), { color: theme.c('--gilt'), r: 6.5, ringColor: ink });
  },
});
plot.draggable(() => lab.pts, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; V.x = at.x; dataChanged('You moved a point.'); },
  onTap(pt, i, e) { if (e.shiftKey) { lab.pts.splice(i, 1); dataChanged('You removed a point.'); } },
});
plot.on('click', at => { lab.pts.push({ x: at.x, y: at.y }); V.x = at.x; dataChanged('You added a point.'); });
plot.on('move', at => { V.x = at.x; const y = lab.net.probe([at.x]).acts[outLayer()][0]; plot.tip(`x ${fmt(at.x, 2)}\nnetwork says ${fmt(y, 2)}`, at.x, at.y); render(); });
plot.on('leave', () => plot.tip(null));

/* ---------- right: the network itself ---------- */
const netView = new NetView('#net', { title: 'the network', onPick: n => { V.sel = n && n.l >= 1 && n.l < outLayer() ? n : null; render(); } });
function showNet() {
  const net = lab.net, L = outLayer(), pr = net.probe([V.x]);
  const top = pr.acts.map((a, l) => (l > 0 && l < L && S.act !== 'tanh' ? Math.max(1, ...a.map(Math.abs)) : 1));
  netView.set({
    sizes: net.sizes, weights: net.W.map(W => W.d), names: layerNames(net.sizes), sel: sel(),
    value: (l, j) => (l === 0 ? V.x / 3.2 : l === L ? pr.acts[l][j] / 2.5 : pr.acts[l][j] / top[l]),
    label: (l, j) => (l === 0 ? 'x' : tiny(pr.acts[l][j])),
    tip(l, j) {
      if (l === 0) return `input x = ${fmt(V.x, 2)}`;
      const W = net.W[l - 1], ws = Array.from({ length: W.r }, (_, i) => fmt(W.d[i * W.c + j], 2)).join(', ');
      return `${l === L ? 'the output' : neuronName(net, l, j)}\nweights in: ${ws}\nbias: ${fmt(net.b[l - 1].d[j], 2)}\nsum z = ${fmt(pr.zs[l][j], 2)}` + (l === L ? '' : `\n${S.act}(z) = ${fmt(pr.acts[l][j], 2)}\nweight out: ${l === L - 1 ? fmt(net.W[l].d[j], 2) : '(to the next layer)'}`);
    },
  });
  return pr;
}

/* ---------- the side: training, the network, the numbers, experiments ---------- */
const story = ui.story('#story'), side = document.querySelector('#side');
const T = trainCard(side, {
  S, speed: 200, onStep: stepOnce, onReset: () => { lab.newNet(); restart('Back to the first random weights.'); },
  onLr: v => { lab.opt.lr = v; lab.stop.reset(); transport.rearm(); },
  onOpt: () => { lab.newOpt(); transport.rearm(); render(); },
});
const transport = T.transport;
const N = netCard(side, { S, layers: [0, 1, 2], maxUnits: 8, onChange: () => { V.sel = null; lab.newNet(); restart('A new network, with new random weights.'); }, onNewWeights: () => { S.wseed++; lab.newNet(); restart('New random weights.'); } });
const nowCard = ui.card(side, 'Right now');
const read = ui.readout(nowCard, [['step', 'step'], ['loss', 'train loss'], ['test', 'test loss']]); read.el.classList.add('ff-read3');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart ff-chart'; nowCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'train loss' }, { name: 'test loss' }], xLabel: 'step', log: true });

const setup = (settings, note) => {
  Object.assign(S, REGRESS_DEFAULTS, { dseed: S.dseed }, settings);
  setSeg.set(S.set, true); N.layers.set(S.layers, true); N.units.set(S.units, true); N.act.set(S.act, true); T.lr.set(S.lr, true); T.opt.set(S.opt, true);
  V.sel = null; lab.newData(); restart(note); toTop(); transport.run();
};
ui.tries(ui.card(side, 'Try this'), [
  { title: 'A learning rate that is too high', text: 'Plain gradient descent at a rate of 1. Every step overshoots by more than the last, and the loss runs away.', run: () => setup({ opt: 'gd', lr: 1 }, 'Plain gradient descent, learning rate 1.') },
  { title: 'Too few neurons', text: 'One neuron is one bend. A wave needs at least three. Raise the slider one at a time and watch the loss it can reach.', run: () => setup({ units: 1 }, 'One hidden neuron, on the wave.') },
  { title: 'Too many neurons, too little data', text: 'Fourteen noisy points and two layers of eight. The train loss keeps falling; watch what the test loss does.', run: () => setup({ set: 'noisy', layers: 2, units: 8 }, 'Two hidden layers of 8 neurons, on 14 noisy points.') },
  { title: 'Corners in place of curves', text: 'A ReLU neuron is flat, then a straight ramp. Their sum is a curve made of straight pieces.', run: () => setup({ act: 'relu' }, 'ReLU neurons: each piece is a ramp.') },
]);

/* ---------- one step of training ---------- */
function stepOnce() {
  const r = lab.step();
  if (!r) { V.last = null; render(); return true; }
  V.last = r; V.note = ''; chart.push(r.loss, r.test); render();
  return !!r.why;
}

/* ---------- keeping the page in step with the lab ---------- */
const render = onFrame(() => {
  const ev = V.ev = lab.evaluate(), n = lab.pts.length;
  read.set('step', String(lab.steps)); read.set('loss', n ? fmt(ev.loss, 4) : '—', true); read.set('test', lab.test.length ? fmt(ev.test, 4) : '—');
  const pr = showNet(); plot.request(); tell(ev, pr);
});
function tell(ev, pr) {
  const n = lab.pts.length, r = V.last, net = lab.net, L = outLayer(), s = sel(), note = V.note ? V.note + ' ' : '';
  if (n < 2) { story.set({ step: 'no data', title: 'Nothing to fit yet', body: note + 'Click the picture to add points.' }); return; }
  let math = `loss = mean over ${n} points of (network − y)² = <em>${fmt(ev.loss, 4)}</em>` + (r ? `   (before this step: ${fmt(r.before, 4)})` : '') + '\n';
  if (s) {
    const terms = pr.acts[L - 1].map((h, j) => num(h * net.W[L - 1].d[j]));
    math += `at x = ${fmt(V.x, 2)}, ${neuronName(net, s.l, s.j)}: ${neuronLine(net, pr, s.l, s.j)}` + (s.l === L - 1 ? `   its piece: ${num(net.W[L - 1].d[s.j])} × ${num(pr.acts[s.l][s.j])} = <em>${fmt(net.W[L - 1].d[s.j] * pr.acts[s.l][s.j])}</em>` : '') + '\n';
    math += `network = bias + the pieces = ${num(net.b[L - 1].d[0])} + ${terms.join(' + ')} = <em>${fmt(pr.acts[L][0])}</em>\n`;
    if (Number.isFinite(ev.loss)) {         // one gradient written out: the output weight of a last-layer neuron, by its formula and by backprop
      const j = s.l === L - 1 ? s.j : 0, byHand = lab.outputGradient(j), k = 2 * (L - 1), back = lab.gradients()[k][j];
      math += `∂loss/∂(output weight of neuron ${j + 1}) = (2/${n}) × Σ (network − y) × neuron = <em>${fmt(byHand.g, 4)}</em>   backprop says ${fmt(back, 4)}\n`;
    }
  } else math += `at x = ${fmt(V.x, 2)}: network = ${neuronLine(net, pr, 1, 0)}\n`;
  if (r) math += updateLines(r.top, lab.opt, weightName(net, r.top.k, r.top.i, inName, outName));
  const step = r ? `step ${lab.steps}` : lab.steps ? `paused at step ${lab.steps}` : 'ready', both = `the train loss is <b>${fmt(ev.loss, 4)}</b>` + (lab.test.length ? ` and the test loss <b>${fmt(ev.test, 4)}</b>` : '');
  const over = lab.test.length && ev.test > 1.5 * lab.bestTest.loss && lab.steps > lab.bestTest.step + 50;
  if (!r) story.set({ step, title: lab.steps ? 'The points changed' : 'A network with random weights', body: `${note}${lab.steps ? 'As it stands' : 'Nothing has been learned yet'}: ${both}. Press <b>step</b> for one step of training, or <b>run</b>. ${S.layers ? 'The thin coloured curves are what each neuron adds; the thick curve is their sum.' : ''}`, math });
  else if (r.why === 'diverged') story.set({ step, title: 'The loss ran away', body: `Each step overshot by more than the one before, so the weights grew without limit: the loss is now <b>${fmt(ev.loss)}</b>. The rate ${fmt(S.lr, 3)} is too high for ${S.opt === 'gd' ? 'plain gradient descent on' : ''} this network. Lower it and press <b>reset</b>.`, math });
  else if (over) story.set({ step, title: r.why ? 'Stopped: it has memorised its points' : 'Overfitting', body: `New points were predicted best at step ${lab.bestTest.step}, with a test loss of ${fmt(lab.bestTest.loss, 4)}. Since then ${both}. The curve is bending to pass through its own noisy points, which makes it worse everywhere else.`, math });
  else if (r.why) story.set({ step, title: 'Settled', body: `${r.why === 'flat' ? 'The loss has stopped falling' : 'Stopped after ' + lab.steps + ' steps'}: ${both}. ` + (S.layers === 0 ? 'With no hidden layer the network can only draw a straight line.' : `The curve is the sum of ${S.units} piece${S.units > 1 ? 's' : ''} and a bias. If it cannot follow the points, it needs more pieces.`), math });
  else story.set({ step, title: r.loss > r.before ? 'A step that made things worse' : 'One step of training', body: `${note}Every point went through the network, the squared misses were averaged into the loss, and each weight moved a little against its own gradient. Now ${both}.`, math });
}
function restart(note = '') {
  transport.pause(); V.last = null; V.note = note; lab.stop.reset(); chart.clear();
  const ev = lab.evaluate(); if (lab.pts.length) chart.push(ev.loss, ev.test);
  transport.rearm(); render();
}
function dataChanged(note = '') { lab.sync(); V.note = note; V.last = null; transport.rearm(); render(); }
function freshData(note) { lab.newData(); restart(note); }

window.ff = { lab, V, transport, plot, netView };
restart();
