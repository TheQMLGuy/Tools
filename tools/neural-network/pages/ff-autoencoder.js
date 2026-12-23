// An autoencoder: a point goes in, is squeezed down to one number (the code), and is rebuilt from that number alone.
// The network, its loss, its training step and the PCA it is compared with are in ff-labs.js (AutoLab); this file
// draws what the lab holds: every point with its copy, the curve the decoder can draw, and where each point sits in the code.
import { Plot, Chart, ui, theme, rng, fmt, alpha, mix, clamp } from '../../../lab/lab.js';
import { Tensor } from '../../../lab/grad.js';
import { AutoLab, AUTO_DEFAULTS } from './ff-labs.js';
import { SHAPES_1D } from './ff-data.js';
import { NetView, onFrame, tiny, trainCard, netCard, toTop, neuronLine, updateLines, retitle } from './ff-ui.js';

const lab = new AutoLab(rng), S = lab.S;
// what the page is looking at: where the code walker stands (0 = the lowest code any point has, 1 = the highest),
// the spot under the pointer, the point picked when the pointer is elsewhere, the last training step, a note for the story
const V = { walk: [0.5, 0.5], hover: null, pick: 0, last: null, note: '' };
const num = (v, d = 2) => (v < 0 ? `(${fmt(v, d)})` : fmt(v, d));
// round a range out to a step of 1, 2 or 5 times a power of ten, about an eighth of the range
const nice = (a, b) => { const raw = (b - a) / 8, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p, s = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; return [Math.floor(a / s) * s, Math.ceil(b / s) * s]; };

/* ---------- everything the pictures need, worked out once per redraw from the network as it is now ---------- */
function snapshot() {
  const n = lab.pts.length, c = S.code, r = lab.run(), codes = r.codes.d, out = r.out.d, lo = [-1, -1], hi = [1, 1], miss = new Float64Array(n);
  for (let k = 0; k < c; k++) {
    let a = Infinity, b = -Infinity; for (let i = 0; i < n; i++) { const z = codes[i * c + k]; if (z < a) a = z; if (z > b) b = z; }
    if (!(b - a > 1e-9)) { const m = Number.isFinite(a) ? a : 0; a = m - 1; b = m + 1; }      // no points, one point, or no numbers left
    lo[k] = a; hi[k] = b;
  }
  let far = 0; for (let i = 0; i < n; i++) { miss[i] = Math.hypot(out[2 * i] - lab.pts[i].x, out[2 * i + 1] - lab.pts[i].y); if (miss[i] > far) far = miss[i]; }
  return { n, c, codes, out, lo, hi, miss, far, loss: r.loss, pca: n > 1 ? lab.pca() : null };
}
let F = snapshot();
const zWalk = k => F.lo[k] + V.walk[k] * (F.hi[k] - F.lo[k]);
const walkCode = () => (F.c === 1 ? [zWalk(0)] : [zWalk(0), zWalk(1)]);
/** The colour of a code: orange at the lowest code any point has, the ink colour in the middle, blue at the highest. */
function codeColor(z) { const u = 2 * clamp((z - F.lo[0]) / (F.hi[0] - F.lo[0]), 0, 1) - 1, ink = theme.c('--ink'); return u < 0 ? mix(ink, theme.series(1), -u) : mix(ink, theme.series(0), u); }
const probeAt = () => V.hover || lab.pts[Math.min(V.pick, lab.pts.length - 1)] || { x: 0, y: 0 };

/* ---------- the strip above the pictures ---------- */
const bar = document.querySelector('#bar');
const setSeg = ui.seg(bar, { label: 'data', options: Object.entries(SHAPES_1D).map(([k, v]) => [k, v.name]), value: S.set, onChange: v => { S.set = v; freshData(`New data: ${SHAPES_1D[v].name}.`); } });
const sliders = [0, 1].map(k => ui.slider(bar, { label: k ? 'second number' : 'walk the code', min: -0.15, max: 1.15, step: 0.01, value: V.walk[k], format: () => fmt(zWalk(k), 2), onInput: v => { V.walk[k] = v; render(); } }));
sliders.forEach(s => s.el.classList.add('ff-slide'));
const barBtns = ui.row(bar);
ui.button(barBtns, { label: 'new points', onClick: () => { S.dseed++; freshData('New points near the same shape.'); } });
ui.button(barBtns, { label: 'clear', kind: 'ghost', onClick: () => { lab.pts.length = 0; V.pick = 0; dataChanged('No points. Click the picture to add some.'); } });

/* ---------- left: the points, their copies, and what the decoder can draw ---------- */
const plane = new Plot('#plane', {
  x: [-3.9, 3.9], y: [-3.4, 3.4], equal: true, title: 'points, their copies, the decoder\'s curve',
  draw(p) {
    const { c, codes, out, lo, hi } = F, n = Math.min(F.n, lab.pts.length), ink = theme.c('--ink'), muted = theme.c('--ink-muted'), gilt = theme.c('--gilt'), g = p.g;
    if (F.pca) {                      // the best straight line, straight from the data (no training)
      const [mx, my] = F.pca.mean, [ux, uy] = F.pca.dir, s = ux < 0 ? -1 : 1;
      p.abc(-uy, ux, uy * mx - ux * my, { color: muted, width: 1.5, dash: [7, 5] });
    }
    g.lineCap = 'round';
    if (c === 1) {                    // one number in the code: the decoder can only draw a curve. Walk the code along it.
      const m = 150, span = hi[0] - lo[0], a = lo[0] - 0.15 * span, Z = new Tensor(m + 1, 1); for (let i = 0; i <= m; i++) Z.d[i] = a + 1.3 * span * i / m;
      const D = lab.decode(Z).d, at = i => [D[2 * i], D[2 * i + 1]], before = [], after = [];
      for (let i = 0; i <= m; i++) { if (Z.d[i] <= lo[0]) before.push(at(i)); if (Z.d[i] >= hi[0]) after.push(at(i)); }
      p.path(before, { color: muted, width: 1.5, dash: [2, 5] }); p.path(after, { color: muted, width: 1.5, dash: [2, 5] });      // codes no point has
      for (let i = 0; i < m; i++) { const z = (Z.d[i] + Z.d[i + 1]) / 2; if (z > lo[0] && z < hi[0]) p.path([at(i), at(i + 1)], { color: codeColor(z), width: 4 }); }
    } else {                          // two numbers: the decoder can reach an area. Draw the grid of codes as the decoder sends it out.
      const K = 9, m = 26, Z = new Tensor(2 * K * (m + 1), 2), z = (k, t) => lo[k] + (hi[k] - lo[k]) * t; let o = 0;
      for (let a = 0; a < K; a++) for (let i = 0; i <= m; i++) { Z.d[o++] = z(0, i / m); Z.d[o++] = z(1, a / (K - 1)); }
      for (let a = 0; a < K; a++) for (let i = 0; i <= m; i++) { Z.d[o++] = z(0, a / (K - 1)); Z.d[o++] = z(1, i / m); }
      const D = lab.decode(Z).d, at = i => [D[2 * i], D[2 * i + 1]];
      for (let a = 0; a < K; a++) for (let i = 0; i < m; i++) { const k = a * (m + 1) + i; p.path([at(k), at(k + 1)], { color: codeColor(z(0, (i + 0.5) / m)), width: 1.5, alpha: 0.75 }); }
      for (let a = 0; a < K; a++) p.path(Array.from({ length: m + 1 }, (_, i) => at((K + a) * (m + 1) + i)), { color: codeColor(z(0, a / (K - 1))), width: 1.5, alpha: 0.75 });
    }
    g.lineCap = 'butt';
    for (let i = 0; i < n; i++) p.line(lab.pts[i].x, lab.pts[i].y, out[2 * i], out[2 * i + 1], { color: alpha(ink, 0.55), width: 1 });
    for (let i = 0; i < n; i++) p.dot(out[2 * i], out[2 * i + 1], { r: 2.5, color: ink, ring: false });
    p.dots(lab.pts, { r: 4.5, shape: 'circle', color: (q, i) => codeColor(codes[i * c]) });
    if (F.pca) {                      // its label goes on top of everything, at the end of the line nearest the left (or bottom) edge
      const [mx, my] = F.pca.mean, [ux, uy] = F.pca.dir, v = p.view, flat = Math.abs(ux) >= Math.abs(uy);
      const x = flat ? v.x[0] + 0.2 : mx + (v.y[0] + 0.45 - my) * ux / uy, y = flat ? my + (v.x[0] + 0.2 - mx) * uy / ux : v.y[0] + 0.45;
      if (x > v.x[0] - 0.01 && x < v.x[1] && y > v.y[0] && y < v.y[1]) p.text(x, y, 'best straight line (PCA)', { size: 10.5, color: muted, bg: true, align: flat ? 'left' : 'center', dy: flat ? -12 : 0 });
    }
    // the spot being followed through the network: a ring on it, a line to where its copy lands
    const q = probeAt(), cp = lab.probe([q.x, q.y]).acts[4];
    if (n || V.hover) { p.line(q.x, q.y, cp[0], cp[1], { color: gilt, width: 2 }); p.dot(q.x, q.y, { r: 7.5, color: gilt, fill: false, width: 2 }); p.dot(cp[0], cp[1], { r: 3.5, color: gilt, ringColor: ink }); }
    // the walker: what the decoder draws for the code the slider is on
    const w = lab.decode(Tensor.from([walkCode()])).d;
    p.dot(w[0], w[1], { r: 7.5, color: gilt, shape: 'diamond', ringColor: ink });
    p.text(w[0], w[1], 'code ' + walkCode().map(v => fmt(v, 2)).join(', '), { dx: 12, dy: -13, size: 11, mono: true, bg: true });
  },
});
plane.draggable(() => lab.pts, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; V.pick = i; V.hover = null; dataChanged('You moved a point.'); },
  onTap(pt, i, e) { if (e.shiftKey) { lab.pts.splice(i, 1); V.pick = 0; dataChanged('You removed a point.'); } else { V.pick = i; V.hover = null; render(); } },
});
plane.on('click', at => { lab.pts.push({ x: at.x, y: at.y }); V.pick = lab.pts.length - 1; V.hover = null; dataChanged('You added a point.'); });
plane.on('move', at => {
  V.hover = { x: at.x, y: at.y }; const a = lab.probe([at.x, at.y]).acts;
  plane.tip(`(${fmt(at.x, 2)}, ${fmt(at.y, 2)})\ncode ${a[2].map(v => fmt(v, 2)).join(', ')}\ncopy (${fmt(a[4][0], 2)}, ${fmt(a[4][1], 2)})`, at.x, at.y); render();
});
plane.on('leave', () => { V.hover = null; plane.tip(null); render(); });

/* ---------- right, top: the network with the followed spot going through it ---------- */
const NAMES = ['point', 'encoder', 'code', 'decoder', 'copy'];
const nodeName = (l, j) => (l === 0 ? `the point's ${'xy'[j]}` : l === 1 ? `encoder neuron ${j + 1}` : l === 2 ? (S.code === 1 ? 'the code' : `code number ${j + 1}`) : l === 3 ? `decoder neuron ${j + 1}` : `the copy's ${'xy'[j]}`);
function weightName(k, i) {
  const half = lab.enc.params.length, dec = k >= half, q = (dec ? lab.dec : lab.enc).where(dec ? k - half : k, i), base = dec ? 2 : 0;
  return q.bias ? `the bias of ${nodeName(base + q.layer + 1, q.to)}` : `${nodeName(base + q.layer, q.from)} → ${nodeName(base + q.layer + 1, q.to)}`;
}
const netView = new NetView('#net', { title: 'the network, with the ringed point going through' });
function showNet(pr) {
  const st = lab.stack, big = a => Math.max(1e-9, ...a.map(Math.abs));
  const top = pr.acts.map((a, l) => (l === 0 || l === 4 ? 3.2 : l === 2 ? big([...F.lo.slice(0, F.c), ...F.hi.slice(0, F.c)]) : S.act === 'tanh' ? 1 : Math.max(1, big(a))));
  netView.set({
    sizes: st.sizes, weights: st.W.map(W => W.d), names: NAMES,
    value: (l, j) => pr.acts[l][j] / top[l], label: (l, j) => tiny(pr.acts[l][j]),
    tip(l, j) {
      if (l === 0) return `${nodeName(l, j)} = ${fmt(pr.acts[0][j], 2)}`;
      const W = st.W[l - 1], ws = Array.from({ length: W.r }, (_, i) => fmt(W.d[i * W.c + j], 2)).join(', '), act = st.acts[l - 1];
      return `${nodeName(l, j)}\nweights in: ${ws}\nbias: ${fmt(st.b[l - 1].d[j], 2)}\nsum = ${fmt(pr.zs[l][j], 2)}` + (act === 'linear' ? '' : `\n${act}(sum) = ${fmt(pr.acts[l][j], 2)}`);
    },
  });
}

/* ---------- right, bottom: the code itself ---------- */
const codeP = new Plot('#code', {
  x: [-1, 1], y: [0, 1], xLabel: 'code', yLabel: 'how far off', title: 'where each point sits in the code',
  draw(p) {
    const { n, c, codes, miss } = F, v = p.view, gilt = theme.c('--gilt'), ink = theme.c('--ink'), zw = walkCode();
    if (c === 1) { p.line(v.x[0], 0, v.x[1], 0, { color: alpha(ink, 0.3), width: 1 }); p.line(zw[0], v.y[0], zw[0], v.y[1], { color: gilt, width: 1.5, dash: [4, 4] }); }
    for (let i = 0; i < n; i++) p.dot(codes[i * c], c === 1 ? miss[i] : codes[i * c + 1], { r: 4, color: codeColor(codes[i * c]) });
    const q = probeAt(), a = lab.probe([q.x, q.y]).acts;
    if (n || V.hover) p.dot(a[2][0], c === 1 ? Math.min(Math.hypot(a[4][0] - q.x, a[4][1] - q.y), v.y[1]) : a[2][1], { r: 7.5, color: gilt, fill: false, width: 2 });
    p.dot(zw[0], c === 1 ? 0 : zw[1], { r: 7, color: gilt, shape: 'diamond', ringColor: ink });
  },
});
function setWalk(at) { for (let k = 0; k < F.c; k++) V.walk[k] = clamp(((k ? at.y : at.x) - F.lo[k]) / (F.hi[k] - F.lo[k]), -0.15, 1.15); render(); }
codeP.draggable(() => [{ x: zWalk(0), y: F.c === 1 ? 0 : zWalk(1) }], { onDrag(pt, i, at) { setWalk(at); } });
codeP.on('click', setWalk);
let fitKey = '';
function fitCode() {
  const c = F.c, pad = k => 0.18 * (F.hi[k] - F.lo[k]), x = nice(F.lo[0] - pad(0), F.hi[0] + pad(0));
  const y = c === 1 ? [0, nice(0, Math.max(F.far, 0.02) * 1.12)[1]] : nice(F.lo[1] - pad(1), F.hi[1] + pad(1));
  if (c === 1) y[0] = -0.09 * y[1];                                   // room for the walker, which sits on the axis
  codeP.o.xLabel = c === 1 ? 'code' : 'code, first number'; codeP.o.yLabel = c === 1 ? 'how far off' : 'second number';
  retitle(codeP, c === 1 ? 'each point\'s code, and how far off its copy lands' : 'each point\'s two code numbers');
  const key = [x, y, c].join(); if (key !== fitKey) { fitKey = key; codeP.setView({ x, y }); } else codeP.request();
}

/* ---------- the side: training, the network, the numbers, experiments ---------- */
const story = ui.story('#story'), side = document.querySelector('#side');
const T = trainCard(side, {
  S, speed: 220, onStep: stepOnce, onReset: () => { lab.newNet(); restart('Back to the first random weights.'); },
  onLr: v => { lab.opt.lr = v; lab.stop.reset(); transport.rearm(); },
  onOpt: () => { lab.newOpt(); transport.rearm(); render(); },
});
const transport = T.transport;
const rebuild = note => { lab.newNet(); restart(note); };
const N = netCard(side, {
  S, layers: null, maxUnits: 6, unitsLabel: 'neurons on each side', acts: [['tanh', 'tanh'], ['relu', 'relu'], ['linear', 'none']],
  onChange: () => rebuild(S.act === 'linear' ? 'No activation: every layer is a plain sum, so the whole network is one matrix.' : 'A new network, with new random weights.'),
  onNewWeights: () => { S.wseed++; rebuild('New random weights.'); },
});
const codeSeg = ui.seg(N.card, { label: 'numbers in the code', options: [[1, '1'], [2, '2']], value: S.code, onChange: v => { S.code = v; rebuild(v === 1 ? 'One number in the code.' : 'Two numbers in the code: as many as go in.'); } });
codeSeg.el.classList.add('ff-inline'); N.card.prepend(codeSeg.el);
const nowCard = ui.card(side, 'Right now');
const read = ui.readout(nowCard, [['step', 'step'], ['loss', 'loss'], ['pca', 'best line (PCA)']]); read.el.classList.add('ff-read3'); read.el.style.gridTemplateColumns = 'minmax(0, 0.7fr) minmax(0, 1fr) minmax(0, 1.45fr)';   // room for the long label on one line
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart ff-chart'; nowCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'loss' }, { name: 'best straight line (PCA)' }], xLabel: 'step', log: true });
const floor = () => (F.pca && S.code === 1 ? F.pca.floor : NaN);

const setup = (settings, note) => {
  Object.assign(S, AUTO_DEFAULTS, { dseed: S.dseed }, settings);
  setSeg.set(S.set, true); codeSeg.set(S.code, true); N.units.set(S.units, true); N.act.set(S.act, true); T.lr.set(S.lr, true); T.opt.set(S.opt, true);
  V.pick = 0; lab.newData(); restart(note); toTop(); transport.run();
};
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Take the bend away', text: 'With no activation the network can only draw a straight line. Watch its loss land exactly on the dashed PCA line\'s.', run: () => setup({ act: 'linear' }, 'No activation: the whole network is one matrix.') },
  { title: 'A cloud is not a curve', text: 'These points fill an area. One number cannot say where a point is, however the curve twists.', run: () => setup({ set: 'cloud' }, 'A cloud of points, and one number in the code.') },
  { title: 'A code as wide as the input', text: 'Two numbers in, two in the middle. Nothing has to be thrown away, so the network learns to copy and nothing else.', run: () => setup({ code: 2 }, 'Two numbers in the code: as many as go in.') },
  { title: 'A closed loop', text: 'A ring cannot be laid along one number without a cut. Find where the colours jump from orange to blue.', run: () => setup({ set: 'ring', units: 6 }, 'A ring, one number in the code, 6 neurons on each side.') },
]);

/* ---------- one step of training ---------- */
function stepOnce() {
  const r = lab.step();
  if (!r) { V.last = null; render(); return true; }
  V.last = r; V.note = ''; F = snapshot(); chart.push(r.loss, floor()); render();
  return !!r.why;
}

/* ---------- keeping the page in step with the lab ---------- */
const render = onFrame(() => {
  F = snapshot();
  read.set('step', String(lab.steps)); read.set('loss', F.n ? fmt(F.loss, 4) : '—', true); read.set('pca', !F.pca ? '—' : S.code === 1 ? fmt(F.pca.floor, 4) : '0');
  sliders[1].el.style.display = S.code === 2 ? '' : 'none'; sliders.forEach((s, k) => s.set(V.walk[k], true));
  const q = probeAt(), pr = lab.probe([q.x, q.y]);
  showNet(pr); plane.request(); fitCode(); tell(q, pr);
});
const mat = M => `[${fmt(M[0])}, ${fmt(M[1])}; ${fmt(M[2])}, ${fmt(M[3])}]`;
function tell(q, pr) {
  const n = F.n, r = V.last, c = S.code, note = V.note ? V.note + ' ' : '', loss = F.loss, pca = F.pca, linear = S.act === 'linear';
  if (n < 2) { story.set({ step: 'no data', title: 'Nothing to copy yet', body: note + 'Click the picture to add points.' }); return; }
  const cp = pr.acts[4], m2 = (q.x - cp[0]) ** 2 + (q.y - cp[1]) ** 2, both = `<b>${fmt(loss, 4)}</b>`;
  let math = `loss = mean over ${n} points and 2 coordinates of (copy − point)² = <em>${fmt(loss, 4)}</em>` + (r ? `   (before this step: ${fmt(r.before, 4)})` : '') + '\n';
  math += `point (${fmt(q.x, 2)}, ${fmt(q.y, 2)}) → ${c === 1 ? 'code' : 'first code number'} = ${neuronLine(lab.enc, { acts: pr.acts.slice(0, 3), zs: pr.zs.slice(0, 3) }, 2, 0).replace(/^z = /, '')}\n`;
  math += `decoder(${pr.acts[2].map(v => fmt(v, 2)).join(', ')}) = copy (${fmt(cp[0], 2)}, ${fmt(cp[1], 2)})   its miss² = ${num(q.x - cp[0])}² + ${num(q.y - cp[1])}² = <em>${fmt(m2, 4)}</em>\n`;
  if (linear && Number.isFinite(loss)) {
    const [ux, uy] = pca.dir, M = lab.linearMap().M;
    math += c === 1 ? `the whole network is one matrix ${mat(M)}   PCA's projection is ${mat([ux * ux, ux * uy, ux * uy, uy * uy])}   their lines are <em>${fmt(lab.angleToPca(), 2)}°</em> apart\n`
      : `the whole network is one matrix ${mat(M)}   copying exactly would be [1, 0; 0, 1]\n`;
  } else math += c === 1 ? `the best straight line (PCA) leaves a loss of ${fmt(pca.floor, 4)}: half the variance across it. This network: <em>${fmt(loss, 4)}</em>\n` : `with two numbers kept, PCA loses nothing: its loss is 0. This network: <em>${fmt(loss, 4)}</em>\n`;
  if (r) math += updateLines(r.top, lab.opt, weightName(r.top.k, r.top.i));
  const step = r ? `step ${lab.steps}` : lab.steps ? `paused at step ${lab.steps}` : 'ready', rms = Math.sqrt(2 * loss), spread = Math.sqrt(2 * pca.total);
  const squeeze = c === 1 ? 'one number' : 'two numbers';
  if (!r) story.set({ step, title: lab.steps ? 'The points changed' : 'A network with random weights', body: `${note}Each point goes in as two numbers, is squeezed into ${squeeze} (the code), and is rebuilt from the code alone. ${lab.steps ? 'As it stands the' : 'Nothing has been learned yet: the'} loss is ${both}. Press <b>step</b> for one step of training, or <b>run</b>.`, math });
  else if (r.why === 'diverged') story.set({ step, title: 'The loss ran away', body: `Each step overshot by more than the one before, so the weights grew without limit: the loss is now <b>${fmt(loss)}</b>. The rate ${fmt(S.lr, 3)} is too high for this network. Lower it and press <b>reset</b>.`, math });
  else if (r.why && c === 2 && loss < 0.01 * pca.total) story.set({ step, title: 'It learned to copy', body: `Two numbers go in and two are kept in the middle, so nothing has to be thrown away: every copy lands on its point (loss ${both}). The grid is the decoder's reach, and it covers the points. The network has learned nothing about their shape.`, math });
  else if (r.why && c === 1 && linear) story.set({ step, title: 'It found PCA\'s line', body: `With no bend anywhere the network can only draw a straight line, and training has found the best one: its loss is ${both}, PCA's is <b>${fmt(pca.floor, 4)}</b>, and the two lines are ${fmt(lab.angleToPca(), 2)}° apart. PCA gets there with no training at all, from the spread of the points.`, math });
  else if (r.why && c === 1 && loss > 0.9 * pca.floor) story.set({ step, title: 'No better than a straight line', body: `The loss settled at ${both}; the best straight line (PCA) gives <b>${fmt(pca.floor, 4)}</b>. Either the points lie along a line, or the network has too few neurons to bend its curve.`, math });
  else if (r.why && c === 1 && rms > 0.12 * spread) story.set({ step, title: 'One number is not enough', body: `One number can only say how far along a curve a point is, and these points are not on one. The curve twists to pass near as many as it can, yet a copy still lands <b>${fmt(rms, 2)}</b> from its point on average (loss ${both}). Give the code a second number.`, math });
  else if (r.why) story.set({ step, title: c === 1 ? 'The code follows the curve' : 'Settled', body: c === 1 ? `One number is enough to say where a point is: the loss is ${both}, where the best straight line (PCA) leaves ${fmt(pca.floor, 4)}. What remains is how far the points sit off the curve. Drag the gold diamond to walk the code.` : `The loss has stopped falling at ${both}.`, math });
  else story.set({ step, title: r.loss > r.before ? 'A step that made things worse' : 'One step of training', body: `${note}Every point went through the network, each copy's miss was squared and averaged into the loss, and every weight moved a little against its own gradient. The loss is now ${both}.`, math });
}
function restart(note = '') {
  transport.pause(); V.last = null; V.note = note; lab.stop.reset(); chart.clear(); F = snapshot();
  if (F.n) chart.push(F.loss, floor());
  transport.rearm(); render();
}
// F is refreshed at once, not on the next frame: a redraw already waiting must not meet points that are gone
function dataChanged(note = '') { lab.sync(); F = snapshot(); V.note = note; V.last = null; transport.rearm(); render(); }
function freshData(note) { V.pick = 0; lab.newData(); restart(note); }

window.ff = { lab, V, transport, plane, codeP, netView, get F() { return F; } };
restart();
