// A network that separates two classes of points. The network, its loss and its training step are in ff-labs.js
// (ClassifyLab); this file draws what the lab holds: the plane coloured by any neuron's output, each first-layer
// neuron's own line, the network with its real weights, and the points as the output neuron sees them.
import { Plot, Chart, ui, theme, rng, fmt, alpha, la } from '../../../lab/lab.js';
import { Tensor } from '../../../lab/grad.js';
import { ClassifyLab, CLASSIFY_DEFAULTS } from './ff-labs.js';
import { CLASS_SETS } from './ff-data.js';
import { NetView, onFrame, retitle, gridFor, paintPlane, gridContour, palette, putSigned, tiny, layerNames, trainCard, netCard, toTop, neuronLine, neuronName, weightName, updateLines } from './ff-ui.js';

const lab = new ClassifyLab(rng), S = lab.S;
// what the page is looking at: the chosen neuron (null = the output), the spot being probed, the class a click adds
const V = { sel: null, probe: null, addAs: 0, lines: true, last: null, note: '', pc: null, hid: null };
const CLASS = ['blue', 'orange'], inName = i => 'xy'[i], outName = () => 'the output';
const sigmoid = z => 1 / (1 + Math.exp(-z));
const pct = p => (p > 0.995 && p < 1 ? '>99%' : p < 0.005 && p > 0 ? '<1%' : Math.round(p * 100) + '%');
const outLayer = () => lab.net.W.length;                      // the output's layer number (inputs are layer 0)
const sel = () => (V.sel && V.sel.l <= outLayer() && V.sel.j < lab.net.sizes[V.sel.l] ? V.sel : { l: outLayer(), j: 0 });
const isOut = n => n.l === outLayer();

/* ---------- the strip above the pictures ---------- */
const bar = document.querySelector('#bar');
const setSeg = ui.seg(bar, { label: 'data', options: Object.entries(CLASS_SETS).map(([k, v]) => [k, v.name]), value: S.set, onChange: v => { S.set = v; freshData(`New data: ${CLASS_SETS[v].name}.`); } });
ui.seg(bar, { label: 'a click adds', options: [[0, 'blue'], [1, 'orange']], value: 0, onChange: v => { V.addAs = v; } });
const barBtns = ui.row(bar);
ui.button(barBtns, { label: 'new points', onClick: () => { S.dseed++; freshData('New points of the same kind.'); } });
ui.button(barBtns, { label: 'clear', kind: 'ghost', onClick: () => { lab.pts.length = 0; V.probe = null; dataChanged('No points. Click the left picture to add some.'); } });

/* ---------- left: the plane, coloured by what the chosen neuron says about every spot ---------- */
const hold = {};   // keeps the sampling grid between redraws
const plane = new Plot('#plane', {
  x: [-3.9, 3.9], y: [-3.9, 3.9], equal: true, title: 'the network\'s answer',
  draw(p) {
    const n = sel(), grid = gridFor(p, hold), f = lab.field(grid.X, n.l, n.j), pal = palette(), ink = theme.c('--ink'), gilt = theme.c('--gilt');
    let scale = n.l === 0 ? 3.5 : 1; if (n.l > 0 && !isOut(n) && S.act !== 'tanh') { for (let k = 0; k < f.length; k++) if (Math.abs(f[k]) > scale) scale = Math.abs(f[k]); }
    paintPlane(p, grid, (k, buf, o) => putSigned(buf, o, pal, f[k] / scale));
    gridContour(p, grid, k => f[k], n.l > 0 && !isOut(n) && S.act === 'relu' ? 1e-9 : 0, { color: ink, width: isOut(n) ? 2.5 : 1.5 });
    if (V.lines && S.layers > 0) {             // each first-layer neuron is one straight line: where its sum w₁x + w₂y + b is zero
      const W = lab.net.W[0], b = lab.net.b[0], c = W.c;
      for (let j = 0; j < c; j++) {
        const a1 = W.d[j], a2 = W.d[c + j], a0 = b.d[j], len = Math.hypot(a1, a2), on = n.l === 1 && n.j === j; if (!(len > 1e-9)) continue;
        p.abc(a1, a2, a0, { color: on ? gilt : alpha(ink, 0.6), width: on ? 3 : 1.25, dash: on ? [] : [5, 4] });
        // a number on the line, and a short arrow to the side where the sum is positive
        const t = (j - (c - 1) / 2) * 0.8, x0 = -a1 * a0 / (len * len) - a2 / len * t, y0 = -a2 * a0 / (len * len) + a1 / len * t, v = p.view;
        if (x0 < v.x[0] + 0.2 || x0 > v.x[1] - 0.2 || y0 < v.y[0] + 0.2 || y0 > v.y[1] - 0.2) continue;
        p.arrow(x0, y0, x0 + a1 / len * 0.42, y0 + a2 / len * 0.42, { color: on ? gilt : alpha(ink, 0.75), width: 1.5, head: 6 });
        p.text(x0, y0, String(j + 1), { align: 'center', size: 11, weight: 760, bg: true, dx: -a1 / len * 10, dy: a2 / len * 10 });
      }
    }
    p.dots(lab.pts, { r: 5 });
    if (V.ev) lab.pts.forEach((q, i) => { if ((V.ev.p[i] > 0.5) !== (q.label === 0)) p.dot(q.x, q.y, { fill: false, color: gilt, r: 9, width: 2 }); });
    if (V.probe) p.dot(V.probe.x, V.probe.y, { fill: false, color: ink, r: 8, width: 1.5 });
  },
});
const nearest = (at, reach = 0.22) => { let best = null, bd = reach; for (const q of lab.pts) { const d = Math.hypot(q.x - at.x, q.y - at.y); if (d < bd) { bd = d; best = q; } } return best; };
plane.draggable(() => lab.pts, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; V.probe = pt; dataChanged('You moved a point.'); },
  onTap(pt, i, e) { if (e.shiftKey) { lab.pts.splice(i, 1); V.probe = null; dataChanged('You removed a point.'); } else { V.probe = pt; render(); } },
});
plane.on('click', at => { const q = { x: at.x, y: at.y, label: V.addAs }; lab.pts.push(q); V.probe = q; dataChanged(`You added a ${CLASS[V.addAs]} point.`); });
plane.on('move', at => {
  V.probe = nearest(at) || { x: at.x, y: at.y };
  const pr = lab.net.probe([V.probe.x, V.probe.y]), z = pr.acts[outLayer()][0];
  plane.tip(`(${fmt(V.probe.x, 2)}, ${fmt(V.probe.y, 2)})\nscore ${fmt(z, 2)}\nblue ${pct(sigmoid(z))}`, at.x, at.y);
  render();
});
plane.on('leave', () => plane.tip(null));

/* ---------- right, top: the network itself ---------- */
const netView = new NetView('#net', { title: 'the network', onPick: n => { V.sel = n; render(); } });
function showNet() {
  const net = lab.net, L = outLayer(), at = V.probe || { x: 0, y: 0 }, pr = lab.net.probe([at.x, at.y]);
  const top = pr.acts.map((a, l) => (l > 0 && l < L && S.act !== 'tanh' ? Math.max(1, ...a.map(Math.abs)) : 1));
  netView.set({
    sizes: net.sizes, weights: net.W.map(W => W.d), names: layerNames(net.sizes), sel: sel(),
    value: (l, j) => (l === 0 ? pr.acts[0][j] / 3.5 : l === L ? 2 * sigmoid(pr.acts[l][j]) - 1 : pr.acts[l][j] / top[l]),
    label: (l, j) => (l === 0 ? 'xy'[j] : l === L ? tiny(sigmoid(pr.acts[l][j])) : tiny(pr.acts[l][j])),
    tip(l, j) {
      if (l === 0) return `input ${'xy'[j]} = ${fmt(pr.acts[0][j], 2)}\nclick: colour the plane by it`;
      const W = net.W[l - 1], ws = Array.from({ length: W.r }, (_, i) => fmt(W.d[i * W.c + j], 2)).join(', ');
      return `${l === L ? 'the output' : neuronName(net, l, j)}\nweights in: ${ws}\nbias: ${fmt(net.b[l - 1].d[j], 2)}\nsum z = ${fmt(pr.zs[l][j], 2)}\n` + (l === L ? `blue = ${pct(sigmoid(pr.acts[l][j]))}` : `${S.act}(z) = ${fmt(pr.acts[l][j], 2)}`);
    },
  });
  return pr;
}

/* ---------- right, bottom: the points as the output neuron sees them ---------- */
// The output adds up the last hidden layer's values with its own weights v: score = h·v + c. Along the direction of v
// the classes must end up on opposite sides of one cut, because that is all a single neuron can do. Across: how far each
// point lies along v. Up: the direction in which the points spread most after that one is taken away.
function hiddenView() {
  const net = lab.net, L = outLayer(), Vw = net.W[L - 1].d, c0 = net.b[L - 1].d[0], H = lab.hidden(), n = H.r, d = H.c;
  const len = Math.hypot(...Vw), u = Array.from(Vw, v => (len > 1e-9 ? v / len : 0)); if (!(len > 1e-9)) u[0] = 1;
  const along = new Float64Array(n), rest = [], mean = new Array(d).fill(0);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < d; k++) s += H.d[i * d + k] * u[k]; along[i] = s; const r = Array.from({ length: d }, (_, k) => H.d[i * d + k] - s * u[k]); rest.push(r); r.forEach((v, k) => { mean[k] += v / n; }); }
  let w = new Array(d).fill(0);
  if (d > 1 && n > 1) {
    const C = la.zeros(d, d); for (const r of rest) for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) C[a][b] += (r[a] - mean[a]) * (r[b] - mean[b]) / n;
    w = la.eigSym(C).vectors[0];
    if (V.pc && V.pc.length === d && la.dot(V.pc, w) < 0) w = w.map(v => -v);   // keep the picture from flipping between steps
    V.pc = w;
  }
  const side = r => r.reduce((s, v, k) => s + (v - mean[k]) * w[k], 0);
  const pts = lab.pts.map((q, i) => ({ x: along[i], y: side(rest[i]), label: q.label }));
  let probe = null;
  if (V.probe) { const h = Array.from(lab.hidden(Tensor.row([V.probe.x, V.probe.y])).d), s = la.dot(h, u); probe = { x: s, y: side(h.map((v, k) => v - s * u[k])) }; }
  return { pts, probe, cut: len > 1e-9 ? -c0 / len : NaN, layer: L - 1 };
}
const hid = new Plot('#hidden', {
  x: [-2, 2], y: [-2, 2], title: 'the points as the output sees them', xLabel: 'along the output neuron\'s weights', yLabel: 'widest other way',
  draw(p) {
    const h = V.hid; if (!h) return;
    const v = p.view, ink = theme.c('--ink');
    if (Number.isFinite(h.cut)) {
      p.rect2(v.x[0], v.y[0], h.cut, v.y[1], { fill: alpha(theme.series(1), 0.13) }); p.rect2(h.cut, v.y[0], v.x[1], v.y[1], { fill: alpha(theme.series(0), 0.13) });
      p.line(h.cut, v.y[0], h.cut, v.y[1], { color: ink, width: 2.5 });
    }
    p.dots(h.pts, { r: 4 });
    if (h.probe) p.dot(h.probe.x, h.probe.y, { fill: false, color: ink, r: 7, width: 1.5 });
  },
});
function fitHidden() {
  const h = V.hid = hiddenView(); if (!h.pts.length) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of h.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  const span = Math.max(x1 - x0, 0.5);
  if (Number.isFinite(h.cut) && h.cut > x0 - span && h.cut < x1 + span) { x0 = Math.min(x0, h.cut); x1 = Math.max(x1, h.cut); }
  const px = Math.max(0.12 * (x1 - x0), 0.15), py = Math.max(0.12 * (y1 - y0), 0.15);
  hid.setView({ x: [x0 - px, x1 + px], y: [y0 - py, y1 + py] });
  retitle(hid, h.layer === 0 ? 'no hidden layer: the output sees the points as they are' : 'the points as the output sees them');
}

/* ---------- the side: training, the network, the numbers, experiments ---------- */
const story = ui.story('#story'), side = document.querySelector('#side');
const T = trainCard(side, {
  S, speed: 150, onStep: stepOnce, onReset: () => { lab.newNet(); restart('Back to the first random weights.'); },
  onLr: v => { lab.opt.lr = v; lab.stop.reset(); transport.rearm(); },
  onOpt: () => { lab.newOpt(); transport.rearm(); render(); },
});
const transport = T.transport;
const N = netCard(side, { S, maxUnits: 6, onChange: () => { V.sel = null; V.pc = null; lab.newNet(); restart('A new network, with new random weights.'); }, onNewWeights: () => { S.wseed++; lab.newNet(); restart('New random weights.'); } });
ui.check(N.card, { label: 'draw each first-layer neuron\'s line', value: V.lines, onChange: v => { V.lines = v; plane.request(); } });
const nowCard = ui.card(side, 'Right now');
const read = ui.readout(nowCard, [['step', 'step'], ['loss', 'loss'], ['acc', 'accuracy']]); read.el.classList.add('ff-read3');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart ff-chart'; nowCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'loss' }, { name: 'accuracy' }], xLabel: 'step' });

const setup = ({ sel: pick = null, ...settings }, note, run = true) => {
  Object.assign(S, CLASSIFY_DEFAULTS, { dseed: S.dseed }, settings);
  setSeg.set(S.set, true); N.layers.set(S.layers, true); N.units.set(S.units, true); N.act.set(S.act, true); T.lr.set(S.lr, true); T.opt.set(S.opt, true);
  V.sel = pick; V.pc = null; V.probe = null; lab.newData(); restart(note); toTop(); if (run) transport.run();
};
ui.tries(ui.card(side, 'Try this'), [
  { title: 'One line cannot do xor', text: 'With no hidden layer the network is a single straight cut. Blue sits in two opposite corners: no cut gets them all.', run: () => setup({ set: 'xor', layers: 0 }, 'No hidden layer: the output is one straight line.') },
  { title: 'Two neurons cannot close a ring', text: 'Two lines leave the middle open on two sides. Then move the slider to 3 and watch a triangle close round the blue points.', run: () => setup({ set: 'circles', units: 2 }, 'One hidden layer of 2 neurons, on the ring.') },
  { title: 'A spiral needs more', text: 'Two hidden layers of six neurons: the second layer bends what the first layer cut.', run: () => setup({ set: 'spiral', layers: 2, units: 6 }, 'Two hidden layers of 6 neurons, on the spiral.') },
  { title: 'A learning rate that is too high', text: 'The same spiral network at a rate of 1. Every step throws the weights past where they should stop, and the loss never settles.', run: () => setup({ set: 'spiral', layers: 2, units: 6, lr: 1 }, 'Learning rate 1: thirty times the default.') },
  { title: 'Look through one neuron', text: 'Colour the plane by neuron 1 alone. It knows one thing: which side of its line a point is on.', run: () => setup({ sel: { l: 1, j: 0 } }, 'The plane now shows what neuron 1 says, not the whole network.', false) },
]);

/* ---------- one step of training ---------- */
function stepOnce() {
  const r = lab.step();
  if (!r) { V.last = null; render(); return true; }
  V.last = r; V.note = ''; chart.push(r.loss, r.acc); render();
  return !!r.why;
}

/* ---------- keeping the page in step with the lab ---------- */
const render = onFrame(() => {
  const ev = V.ev = lab.evaluate(), n = lab.pts.length;
  read.set('step', String(lab.steps)); read.set('loss', n ? fmt(ev.loss) : '—', true); read.set('acc', n ? Math.round(ev.acc * 100) + '%' : '—');
  const s = sel(); retitle(plane, isOut(s) ? 'the network\'s answer: blue or orange' : s.l === 0 ? `the input ${'xy'[s.j]} alone` : `what ${neuronName(lab.net, s.l, s.j)} says`);
  const pr = showNet(); fitHidden(); plane.request(); hid.request(); tell(ev, pr);
});
function tell(ev, pr) {
  const n = lab.pts.length, r = V.last, net = lab.net, L = outLayer(), s = sel(), note = V.note ? V.note + ' ' : '';
  if (n < 2) { story.set({ step: 'no data', title: 'Nothing to learn from yet', body: note + 'Click the left picture to add points. Pick the colour a click adds in the strip above it.' }); return; }
  const right = `<b>${n - ev.wrong} of ${n}</b> points are on the right side`;
  // the arithmetic for the spot being probed: the chosen neuron's sum, then the output
  let math = `loss = mean over ${n} points of −ln p(true colour) = <em>${fmt(ev.loss)}</em>` + (r ? `   (before this step: ${fmt(r.before)})` : '') + '\n';
  if (V.probe) {
    const q = V.probe, z = pr.acts[L][0], pb = sigmoid(z), known = q.label !== undefined;
    const where = `${known ? 'the ' + CLASS[q.label] + ' point' : 'the spot'} (${fmt(q.x, 2)}, ${fmt(q.y, 2)})`;
    if (s.l > 0 && !isOut(s)) math += `${where} → ${neuronName(net, s.l, s.j)}: ${neuronLine(net, pr, s.l, s.j)}\n  → the output: z = ${fmt(z)}`;
    else math += `${where} → the output: ${neuronLine(net, pr, L, 0)}\n `;
    math += `  p(blue) = 1 / (1 + e^−z) = <em>${fmt(pb)}</em>` + (known ? `   its loss −ln(${fmt(q.label === 0 ? pb : 1 - pb)}) = ${fmt(-Math.log(Math.max(q.label === 0 ? pb : 1 - pb, 1e-300)))}` : '') + '\n';
  }
  if (r) math += updateLines(r.top, lab.opt, weightName(net, r.top.k, r.top.i, inName, outName));
  const step = r ? `step ${lab.steps}` : 'ready';
  if (!r && lab.steps) story.set({ step: `paused at step ${lab.steps}`, title: 'The points changed', body: `${note}The network has not seen this yet. As it stands, ${right} and the loss is <b>${fmt(ev.loss)}</b>. Press <b>run</b> to go on training from here.`, math });
  else if (!r) story.set({ step, title: 'A network with random weights', body: `${note}Nothing has been learned yet: ${right}, and the loss is <b>${fmt(ev.loss)}</b>. Press <b>step</b> for one step of training, or <b>run</b>. Point at any spot to see the numbers the network makes of it.`, math });
  else if (r.why === 'diverged') story.set({ step, title: 'The loss is no longer a number', body: 'The steps were so large that the weights blew up. Lower the learning rate and press <b>reset</b>.', math });
  else if (r.why === 'learned') story.set({ step, title: 'Learned', body: `Every point is on the right side and the network is sure of it: ${right}, loss below 0.01. ${S.layers === 1 ? 'Look at the dashed lines: the boundary is pieced together from them.' : S.layers ? 'The dashed lines are only the first layer\'s cuts; the layers after it bend what they cut.' : ''}`, math });
  else if (r.why === 'flat' || r.why === 'limit') story.set({ step, title: ev.wrong ? 'Stuck' : 'As good as it gets', body: `${r.why === 'flat' ? 'The loss has stopped falling' : 'Stopped after ' + lab.steps + ' steps'}: ${right}. ` + (ev.wrong ? (S.layers === 0 ? 'With no hidden layer the network is one straight line, and no straight line separates these points.' : `This network cannot bend its boundary far enough${S.lr >= 0.3 ? ', or the learning rate is too high for it to settle' : ''}. Give it more neurons or another layer, or try new weights.`) : 'The points are separated; pushing the loss lower would only make the network more sure.'), math });
  else story.set({ step, title: r.loss > r.before ? 'A step that made things worse' : 'One step of training', body: `${note}Every point went through the network, the loss was measured, and each weight moved a little against its own gradient. Now ${right}.`, math });
}
function restart(note = '') {
  transport.pause(); V.last = null; V.note = note; lab.stop.reset(); chart.clear(); if (!V.probe || !lab.pts.includes(V.probe)) V.probe = lab.pts[0] || null;
  const ev = lab.evaluate(); if (lab.pts.length) chart.push(ev.loss, ev.acc);
  transport.rearm(); render();
}
function dataChanged(note = '') { lab.sync(); V.note = note; V.last = null; transport.rearm(); render(); }
function freshData(note) { V.probe = null; V.pc = null; lab.newData(); restart(note); }

window.ff = { lab, V, transport, plane, netView };
restart();
