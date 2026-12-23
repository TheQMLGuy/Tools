// The convolutional network page. A real ConvNet (pages/cnn-model.js, on lab/grad.js) learns to tell four kinds of line
// apart in 12×12 images made in the page. Left: the image, which you can draw on. Right: the network on that image:
// each learned filter, the feature map it leaves, the pooled map, and the four class probabilities. Everything drawn is
// computed from the current weights.
import { Chart, Transport, ui, theme, rng, fmt, alpha, ramp, clamp } from '../../../lab/lab.js';
import { Graph, Adam } from '../../../lab/grad.js';
import { ConvNet, CLASSES, SIZE, K, makeSet, pick, drawLine, one } from './cnn-model.js';
import { Sketch, signed, inkOn } from './seq-canvas.js';

const START = { filters: 6, pool: true, lr: 0.02, noise: 0.15, seed: 1, batch: 16, budget: 600, speed: 20 };
const S = Object.assign({}, START, { step: 0, mode: 'ready', note: '', milestone: '', solved: 0, pen: 1, pin: null, focusF: 0, imgN: 0, label: 0 });
const pct = v => Math.round(v * 100) + '%';
let net, opt, trainSet, testSet, dataRand, img, look, evTest, evTrain, lastLoss = NaN, gnorm = { conv: 0, dense: 0 }, pending = 0;

/* ---------- controls ---------- */
const story = ui.story('#story'), side = document.querySelector('#side');
const trainCard = ui.card(side, 'Train it');
const transport = new Transport(trainCard, { speed: S.speed, onStep: trainStep, onReset: () => build('Fresh random filters: everything it had learned is gone.') });
const speedSeg = ui.seg(trainCard, { label: 'speed', options: [[4, 'slow'], [20, 'normal'], [120, 'fast']], value: S.speed, onChange: v => { S.speed = v; transport.speed = v; } });
const lrSlider = ui.slider(trainCard, { label: 'learning rate', min: 0.001, max: 1, value: S.lr, log: true, format: v => fmt(v, 3), hint: 'how far one training step moves each weight', onInput: v => { S.lr = v; opt.lr = v; } });

const imgCard = ui.card(side, 'The image');
const classSeg = ui.seg(imgCard, { label: 'a new example of', options: CLASSES.map((c, k) => [k, `${c.sym} ${c.name}`]), value: 0, onChange: k => { S.label = k; newImage(k); } });
const penSeg = ui.seg(imgCard, { label: 'drawing with the pointer', options: [[1, 'pen'], [0, 'eraser']], value: 1, onChange: v => { S.pen = v; } });
const imgRow = ui.row(imgCard);
ui.button(imgRow, { label: 'clear', kind: 'ghost', onClick: () => { img.fill(0); S.label = -1; changed('You cleared the image.'); } });
for (const [d, t] of [[[0, -1], '←'], [[0, 1], '→'], [[-1, 0], '↑'], [[1, 0], '↓']]) ui.button(imgRow, { label: t, title: 'Move the image one pixel', onClick: () => shift(d) });

const netCard = ui.card(side, 'The network');
const filSeg = ui.seg(netCard, { label: 'filters', options: [1, 2, 4, 6, 8].map(n => [n, String(n)]), value: S.filters, onChange: v => { S.filters = v; build(); } });
const poolCheck = ui.check(netCard, { label: 'max-pool 2×2 after the filters', value: S.pool, onChange: v => { S.pool = v; build(); } });
const noiseSlider = ui.slider(netCard, { label: 'noise in the images', min: 0, max: 0.6, step: 0.05, value: S.noise, format: v => fmt(v, 2), hint: 'spread of the random speckle added to every pixel', onInput: v => { S.noise = Math.round(v * 100) / 100; build(); } });
ui.button(ui.row(netCard), { label: 'new weights', onClick: () => { S.seed++; build('A different random start.'); } });

const scoreCard = ui.card(side, 'Right now');
const read = ui.readout(scoreCard, [['step', 'training steps'], ['loss', 'loss (unseen)'], ['test', 'unseen right'], ['train', 'training right']]);
const countBox = document.createElement('pre'); countBox.className = 'lab-math'; countBox.style.marginTop = '0'; scoreCard.appendChild(countBox);
const chartCard = ui.card(side, 'Loss');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'this batch' }, { name: '120 unseen images' }], xLabel: 'training step', log: true });

/* ---------- the network and the data ---------- */
function build(note = '') {
  transport.pause();
  net = new ConvNet({ filters: S.filters, pool: S.pool, rand: rng(S.seed * 10 + 1) });
  opt = new Adam(net.params, { lr: S.lr });
  trainSet = makeSet(240, rng(S.seed * 10 + 2), S.noise); testSet = makeSet(120, rng(777), S.noise); dataRand = rng(S.seed * 10 + 3);
  Object.assign(S, { step: 0, mode: 'ready', note, milestone: '', solved: 0, pin: null, focusF: Math.min(S.focusF, S.filters - 1) });
  if (!img) newImage(S.label, true);
  chart.clear(); lastLoss = NaN; evaluate(); transport.rearm();
  const o = net.o, q = net.q;
  countBox.innerHTML = `filters: ${net.F} × (3×3 + 1 bias) = ${net.F * 10}\ndense: ${net.F}×${q}×${q} = ${net.F * q * q} inputs × 4 classes + 4 = ${net.Wd.size + 4}\nin all <em>${net.count}</em> weights`;
  refresh();
}
function evaluate() { evTest = net.score(testSet); evTrain = net.score(trainSet); see(); }
/** The network on the image on screen. */
function see() { look = net.score(one(img, Math.max(0, S.label))); }
function newImage(k, quiet) { img = drawLine(k, rng(9000 + S.imgN++), S.noise); S.label = k; S.pin = null; if (!quiet) { see(); changed(`A new ${CLASSES[k].name} line.`); } }
function shift([dr, dc]) {
  const out = new Float64Array(SIZE * SIZE);
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) { const rr = r - dr, cc = c - dc; if (rr >= 0 && rr < SIZE && cc >= 0 && cc < SIZE) out[r * SIZE + c] = img[rr * SIZE + cc]; }
  img = out; changed(`You moved the image one pixel ${dc < 0 ? 'left' : dc > 0 ? 'right' : dr < 0 ? 'up' : 'down'}.`);
}
function changed(note) { transport.pause(); see(); S.mode = 'image'; S.note = note; refresh(); }

// One training step: a batch of 16 training images, forward, cross-entropy, backward through the dense layer, the
// pooling and the convolution, then Adam.
function trainStep() {
  const g = new Graph(), loss = net.loss(g, pick(trainSet, S.batch, dataRand));
  g.backward(loss);
  const len = t => Math.sqrt(t.g.reduce((s, v) => s + v * v, 0));
  gnorm = { conv: Math.hypot(len(net.W), len(net.b)), dense: Math.hypot(len(net.Wd), len(net.bd)) };
  opt.lr = S.lr; opt.step();
  S.step++; lastLoss = loss.value;
  const fresh = !transport.running || S.step % 5 === 0;
  if (fresh) evaluate(); else see();
  chart.push(lastLoss, evTest.loss);
  S.mode = 'train'; S.milestone = '';
  let done = false;
  if (!Number.isFinite(lastLoss)) { S.milestone = 'ran'; done = true; }
  else if (fresh && !S.solved && evTest.acc >= 0.95) { S.solved = S.step; S.milestone = 'solved'; transport.pause(); }
  else if (S.step % S.budget === 0) { if (!fresh) evaluate(); S.milestone = S.solved ? 'pause' : 'budget'; transport.pause(); }
  if (S.milestone || !transport.running) refresh(); else refreshSoon();
  if (S.milestone === 'solved' && S.then) { const f = S.then; S.then = null; f(); }   // an experiment waiting for a trained network
  return done;
}

/* ---------- left: the image ---------- */
const imgView = new Sketch('#image', { title: 'the image: draw on it', draw: drawImage });
let IL = null;
function drawImage(s) {
  if (!look) return;
  const top = 34, room = Math.min(s.w - 24, s.h - top - 40), cell = Math.floor(room / SIZE), x0 = Math.round((s.w - cell * SIZE) / 2), y0 = top + 4;
  IL = { x0, y0, cell };
  const ink = theme.c('--ink'), line = theme.c('--line');
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const v = img[r * SIZE + c];
    s.rect(x0 + c * cell, y0 + r * cell, cell, cell, { fill: ramp(clamp(v, 0, 1), ink), stroke: line, width: 0.5 });
    s.zone(x0 + c * cell, y0 + r * cell, cell, cell, { px: r * SIZE + c, r, c });
  }
  s.rect(x0 - 0.5, y0 - 0.5, cell * SIZE + 1, cell * SIZE + 1, { stroke: theme.c('--ink-muted') });
  // the window the pinned (or hovered) feature-map cell looks at
  const at = S.pin || hover;
  if (at) {
    const k = at.pool ? null : at;
    if (k) s.rect(x0 + k.c * cell - 1, y0 + k.r * cell - 1, cell * K + 2, cell * K + 2, { stroke: theme.c('--gilt'), width: 2.5 });
  }
  const p = look.probs.d, best = look.pred[0], by = y0 + cell * SIZE + 20;
  s.text(`it says ${CLASSES[best].sym} ${CLASSES[best].name}, ${pct(p[best])} sure`, s.w / 2, by, { size: 13, weight: 700, align: 'center', max: s.w - 16 });
}
let painting = false, hover = null;
const paint = z => { if (!z || z.px === undefined) return; if (img[z.px] !== S.pen) { img[z.px] = S.pen; see(); S.mode = 'image'; S.note = S.pen ? 'You drew on the image.' : 'You erased part of the image.'; refreshSoon(); } };
imgView.on('down', (z, X, Y, e) => { transport.pause(); painting = true; if (e && (e.shiftKey || e.button === 2)) penSeg.set(0); paint(z); });
imgView.on('drag', z => { if (painting) paint(z); });
imgView.on('up', () => { painting = false; });
imgView.on('move', (z, X, Y) => imgView.tip(z && z.px !== undefined ? `pixel (${z.r + 1}, ${z.c + 1}): ${fmt(img[z.px], 2)}` : null, X, Y));
imgView.on('leave', () => imgView.tip(null));

/* ---------- right: inside the network ---------- */
const netView = new Sketch('#net', { title: 'the network on this image', scroll: true, draw: drawNet });
function drawNet(s) {
  if (!look) return;
  const F = net.F, st = look.st, o = net.o, q = net.q, narrow = s.w < 470;
  const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt'), blue = theme.series(0);
  const top = 50, rowH = (s.h - top - 10) / F, side = clamp(rowH - 8, 18, 120);
  const fc = Math.min(Math.floor(side / K), narrow ? 9 : 14), mc = Math.max(2, Math.floor(side / o)), pc = Math.max(3, Math.floor(side / q));
  const colF = narrow ? 8 : 16, colM = colF + fc * K + (narrow ? 18 : 34), colP = colM + mc * o + (narrow ? 16 : 30), colY = colP + pc * q + (narrow ? 18 : 36);
  s.text('filter', colF, top - 12, { size: 11, color: muted, weight: 700 });
  const room = (net.pool ? colP : colY) - colM - 6, long = 'feature map, ReLU', mid = 'ReLU map';
  s.text(s.measure(long, { size: 11, weight: 700 }) <= room ? long : s.measure(mid, { size: 11, weight: 700 }) <= room ? mid : 'map', colM, top - 12, { size: 11, color: muted, weight: 700 });
  if (net.pool) s.text(narrow ? 'pool' : 'max-pool', colP, top - 12, { size: 11, color: muted, weight: 700 });
  const wmax = Math.max(1e-9, ...net.W.d.map(Math.abs)), amax = Math.max(1e-9, ...st.act.d), pmax = Math.max(1e-9, ...st.pooled.d);
  for (let f = 0; f < F; f++) {
    const y = top + f * rowH + (rowH - side) / 2, cy = top + f * rowH + rowH / 2, sel = f === S.focusF;
    // the filter: 3×3 signed weights
    const fy = cy - fc * K / 2;
    for (let u = 0; u < K; u++) for (let v = 0; v < K; v++) s.rect(colF + v * fc, fy + u * fc, fc, fc, { fill: signed(net.W.d[f * 9 + u * 3 + v], wmax), stroke: theme.c('--line'), width: 0.5 });
    s.rect(colF - 1, fy - 1, fc * K + 2, fc * K + 2, { stroke: sel ? gilt : muted, width: sel ? 2 : 1 });
    s.zone(colF - 2, fy - 2, fc * K + 4, fc * K + 4, { filter: f });
    s.wire([[colF + fc * K + 4, cy], [colM - 5, cy]], { color: faint, arrow: true, head: 5 });
    // the feature map after ReLU
    const my = cy - mc * o / 2;
    for (let r = 0; r < o; r++) for (let c = 0; c < o; c++) {
      const v = st.act.d[f * o * o + r * o + c];
      s.rect(colM + c * mc, my + r * mc, mc, mc, { fill: ramp(v / amax, blue) });
      s.zone(colM + c * mc, my + r * mc, mc, mc, { f, r, c });
    }
    s.rect(colM - 0.5, my - 0.5, mc * o + 1, mc * o + 1, { stroke: sel ? gilt : muted, width: sel ? 2 : 1 });
    // the pooled map
    if (net.pool) {
      s.wire([[colM + mc * o + 4, cy], [colP - 5, cy]], { color: faint, arrow: true, head: 5 });
      const py = cy - pc * q / 2;
      for (let r = 0; r < q; r++) for (let c = 0; c < q; c++) {
        const v = st.pooled.d[f * q * q + r * q + c];
        s.rect(colP + c * pc, py + r * pc, pc, pc, { fill: ramp(v / pmax, blue), stroke: theme.c('--line'), width: 0.5 });
        s.zone(colP + c * pc, py + r * pc, pc, pc, { f, r, c, pool: true });
      }
      s.rect(colP - 0.5, py - 0.5, pc * q + 1, pc * q + 1, { stroke: muted });
    }
    const end = net.pool ? colP + pc * q : colM + mc * o;
    s.wire([[end + 4, cy], [colY - 8, top + (s.h - top) / 2]], { color: alpha(faint, 0.6), width: 1 });
  }
  // the pinned cell
  const pin = S.pin;
  if (pin) {
    const cy = top + pin.f * rowH + rowH / 2;
    if (pin.pool) { const py = cy - pc * q / 2; s.rect(colP + pin.c * pc - 1, py + pin.r * pc - 1, pc + 2, pc + 2, { stroke: gilt, width: 2 }); }
    else { const my = cy - mc * o / 2; s.rect(colM + pin.c * mc - 1, my + pin.r * mc - 1, mc + 2, mc + 2, { stroke: gilt, width: 2 }); }
  }
  // the dense layer's answer: four probabilities
  const p = look.probs.d, best = look.pred[0], bw = s.w - colY - (narrow ? 8 : 16), bh = Math.min(34, (s.h - top) / 6), y0 = top + (s.h - top) / 2 - 2 * bh;
  s.text(narrow ? 'says' : 'dense layer, softmax', colY, top - 12, { size: 11, color: muted, weight: 700 });
  CLASSES.forEach((cl, k) => {
    const y = y0 + k * bh, lab = narrow ? cl.sym : `${cl.sym} ${cl.name}`, lw = narrow ? 16 : 84;
    s.text(lab, colY, y + bh / 2, { size: 12, weight: k === best ? 760 : 600, color: k === best ? ink : muted, max: lw });
    s.rect(colY + lw, y + 5, Math.max(0, bw - lw) * p[k], bh - 10, { fill: theme.series(k), radius: 2 });
    s.rect(colY + lw, y + 5, Math.max(0, bw - lw), bh - 10, { stroke: theme.c('--line'), radius: 2 });
    const t = pct(p[k]), inside = (bw - lw) * p[k] > 40;
    s.text(t, inside ? colY + lw + 6 : colY + lw + (bw - lw) * p[k] + 6, y + bh / 2, { size: 11, mono: true, weight: 700, color: inside ? inkOn(1) : ink });
  });
}
const cellText = z => {
  const o = net.o, q = net.q, st = look.st;
  if (z.pool) return `filter ${z.f + 1}, pooled (${z.r + 1}, ${z.c + 1}): ${fmt(st.pooled.d[z.f * q * q + z.r * q + z.c], 3)}\nthe largest of its 2×2 block`;
  return `filter ${z.f + 1}, map (${z.r + 1}, ${z.c + 1})\nbefore ReLU ${fmt(st.conv.d[z.f * o * o + z.r * o + z.c], 3)}, after ${fmt(st.act.d[z.f * o * o + z.r * o + z.c], 3)}`;
};
netView.on('move', (z, X, Y) => {
  const was = hover; hover = z && z.f !== undefined && !z.pool ? z : null;
  if (was !== hover) imgView.request();
  netView.tip(z && z.f !== undefined ? cellText(z) : z && z.filter !== undefined ? `filter ${z.filter + 1}: click to read it` : null, X, Y);
});
netView.on('leave', () => { hover = null; imgView.request(); netView.tip(null); });
netView.on('click', z => {
  if (!z) return;
  if (z.filter !== undefined) { S.focusF = z.filter; S.pin = null; S.mode = 'filter'; }
  else if (z.f !== undefined) { S.focusF = z.f; S.pin = z.pool ? { ...z, ...winner(z) } : { f: z.f, r: z.r, c: z.c }; S.mode = 'cell'; }
  transport.pause(); refresh();
});
// which map cell won a pooling block
function winner(z) { const o = net.o, q = net.q, j = z.f * q * q + z.r * q + z.c, i = look.st.pooled.from[j] - 0, local = i % (net.F * o * o) - z.f * o * o; return { wr: Math.floor(local / o), wc: local % o }; }

/* ---------- words ---------- */
function tell() {
  const p = look.probs.d, best = look.pred[0], says = `It says <b>${CLASSES[best].sym} ${CLASSES[best].name}</b>, ${pct(p[best])} sure.`;
  const probsLine = `p = softmax(dense · pooled maps) = ${CLASSES.map((c, k) => `${c.sym} ${fmt(p[k], 3)}`).join('   ')}`;
  if (S.mode === 'ready') return story.set({ step: 'ready', title: 'An untrained convolutional network', body: (S.note ? S.note + ' ' : '') + `It looks at a 12×12 image through <b>${net.F} filter${net.F > 1 ? 's' : ''}</b>, small 3×3 grids of weights that slide over every position. Each leaves a <b>feature map</b>: how strongly that pattern appears at each place. ${net.pool ? 'Max-pooling keeps the strongest response in each 2×2 block, and a' : 'A'} dense layer turns the maps into a score for each of four kinds of line. The filters are random, so the maps are noise and the answer is a guess. ${says} Press <b>run</b> to train it on 240 images.`, math: probsLine });
  if (S.mode === 'train') {
    let title = transport.running ? 'Training' : 'One training step';
    let body = `${S.batch} training images went forward through the filters, the pooling and the dense layer; the error was sent back the same way, and every weight moved a little against its gradient. It gets <b>${pct(evTest.acc)}</b> of 120 images it has never seen right (guessing gets 25%).`;
    if (S.milestone === 'solved') { title = `Learned in ${S.step} steps`; body = `It now gets <b>${pct(evTest.acc)}</b> of 120 unseen images right. Look at the filters: each has turned into a small line detector, and its map lights up where that kind of line is. Draw on the image to test it. Press <b>run</b> to keep training.`; }
    else if (S.milestone === 'budget') { title = `Not learned after ${S.step} steps`; body = `It gets ${pct(evTest.acc)} of unseen images right (${pct(evTrain.acc)} of the training images). ` + why(); }
    else if (S.milestone === 'pause') title = `Paused at step ${S.step}`;
    else if (S.milestone === 'ran') { title = 'The numbers ran away'; body = 'The loss is no longer a number. Lower the learning rate and press <b>reset</b>.'; }
    const math = `loss on this batch    −mean log p(right class) = <em>${fmt(lastLoss, 4)}</em>     (guessing: ln 4 = ${fmt(Math.log(4), 4)})\n` +
      `on 120 unseen images  loss ${fmt(evTest.loss, 4)}, ${pct(evTest.acc)} right      on the 240 training images ${pct(evTrain.acc)} right\n` +
      `gradient length       filters ${fmt(gnorm.conv, 4)}     dense layer ${fmt(gnorm.dense, 4)}`;
    return story.set({ step: `training step ${S.step}`, title, body, math });
  }
  if (S.mode === 'image') {
    return story.set({ step: 'your image', title: 'You changed the image', body: `${S.note} Every feature map and the answer were computed again from it. ${says}` + (S.label >= 0 && /new/.test(S.note) ? ` It is meant to be ${CLASSES[S.label].sym} ${CLASSES[S.label].name}.` : ''), math: probsLine });
  }
  if (S.mode === 'filter') {
    const f = S.focusF, w = Array.from(net.W.d.subarray(f * 9, f * 9 + 9)), o = net.o, a = look.st.act.d.subarray(f * o * o, (f + 1) * o * o);
    let mx = 0, at = 0; a.forEach((v, i) => { if (v > mx) { mx = v; at = i; } });
    const rows = [0, 1, 2].map(u => w.slice(u * 3, u * 3 + 3).map(v => fmt(v, 2).padStart(6)).join(' '));
    return story.set({ step: `filter ${f + 1} of ${net.F}`, title: `Filter ${f + 1}`, body: `These nine weights slide over the image. Where the pixels under them match their pattern (bright where the weights are blue, dark where they are orange) the sum is large and the map is bright. On this image it answers most strongly at row ${Math.floor(at / o) + 1}, column ${at % o + 1}. Click a cell of its map to see the sum worked out.`, math: `weights   ${rows[0]}\n          ${rows[1]}\n          ${rows[2]}      bias ${fmt(net.b.d[f], 3)}\nstrongest response on this image: ${fmt(mx, 3)}` });
  }
  if (S.mode === 'cell') {
    const z = S.pin, o = net.o;
    if (z.pool) {
      const q = net.q, v = look.st.pooled.d[z.f * q * q + z.r * q + z.c], vals = [0, 1].flatMap(u => [0, 1].map(w => look.st.act.d[z.f * o * o + (2 * z.r + u) * o + 2 * z.c + w]));
      return story.set({ step: `filter ${z.f + 1}, pooled cell`, title: 'Max-pooling keeps the strongest', body: `This cell looks at a 2×2 block of filter ${z.f + 1}'s map and keeps only the largest value. Moving the line by one pixel often leaves the winner inside the same block, which is why pooling helps the network not care exactly where the line is. During training only the winner is told how to change.`, math: `max(${vals.map(v => fmt(v, 3)).join(', ')}) = <em>${fmt(v, 3)}</em>     won by map cell (${z.wr + 1}, ${z.wc + 1})` });
    }
    const f = z.f, terms = [], wsum = [];
    for (let u = 0; u < K; u++) for (let v = 0; v < K; v++) { const w = net.W.d[f * 9 + u * 3 + v], x = img[(z.r + u) * SIZE + z.c + v]; terms.push(`${fmt(w, 2)}·${fmt(x, 2)}`); wsum.push(w * x); }
    const pre = look.st.conv.d[f * o * o + z.r * o + z.c], post = look.st.act.d[f * o * o + z.r * o + z.c];
    return story.set({ step: `filter ${f + 1}, map cell (${z.r + 1}, ${z.c + 1})`, title: 'One step of the convolution', body: `This cell of filter ${f + 1}'s map is the filter laid over the 3×3 window outlined on the image: each weight times the pixel under it, all nine added up, plus the bias. Then <b>ReLU</b> keeps the result if it is positive and makes it 0 if not. The same nine weights are used at every one of the ${o * o} positions.`, math: `${terms.slice(0, 3).join(' + ')}\n+ ${terms.slice(3, 6).join(' + ')}\n+ ${terms.slice(6).join(' + ')}\n+ bias ${fmt(net.b.d[f], 3)} = <em>${fmt(pre, 3)}</em>     ReLU → <em>${fmt(post, 3)}</em>` });
  }
}
function why() {
  if (S.lr > 0.2) return 'The learning rate is too big: each step throws the weights far past where they should go, so the loss jumps about instead of settling.';
  if (net.F === 1) return 'One filter can only look for one pattern, but four kinds of line need telling apart. Give it more filters.';
  if (!net.pool) return `Without pooling the dense layer sees every position separately (${net.Wd.size} weights) and learns where the lines in the training images happened to be, not what they look like: it gets ${pct(evTrain.acc)} of them right and only ${pct(evTest.acc)} of new ones.`;
  if (S.noise > 0.3) return `So much speckle hides the lines. It learns the noise of its 240 training images (${pct(evTrain.acc)} right) instead of the lines, and does worse on new ones.`;
  return 'Press <b>run</b> to keep trying, or press <b>new weights</b>.';
}

/* ---------- keeping the page in step ---------- */
function refresh() {
  read.set('step', String(S.step)); read.set('loss', fmt(evTest.loss, 3), true); read.set('test', pct(evTest.acc)); read.set('train', pct(evTrain.acc));
  netView.setTitle(`the network on this image · ${net.F} filter${net.F > 1 ? 's' : ''}`);
  imgView.request(); netView.request(); tell();
}
function refreshSoon() { if (!pending) pending = requestAnimationFrame(() => { pending = 0; refresh(); }); }

/* ---------- experiments ---------- */
function setup(o, { run = true, note = '' } = {}) {
  Object.assign(S, START, o);
  filSeg.set(S.filters, true); poolCheck.set(S.pool, true); noiseSlider.set(S.noise, true); lrSlider.set(S.lr, true); speedSeg.set(S.speed, true); transport.speed = S.speed;
  build(note); if (run) transport.run();
}
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Move the line', text: 'Train it (if it is not yet), then shift a line a few pixels. The maps move with the line; the answer stays.', run: () => { const move = () => { newImage(0); shift([0, 3]); shift([2, 0]); S.note = 'A new horizontal line, then moved 3 pixels right and 2 down.'; refresh(); }; if (S.solved) move(); else { setup({ speed: 120 }); S.then = move; } } },
  { title: 'Only one filter', text: 'One filter can look for one pattern only. Four kinds of line are too many for it.', run: () => setup({ filters: 1, speed: 120 }, { note: 'One filter.' }) },
  { title: 'No pooling', text: 'Feed the maps straight to the dense layer. It learns where the training lines were, not what they look like.', run: () => setup({ pool: false, speed: 120 }, { note: 'Pooling is off.' }) },
  { title: 'Too much noise', text: 'Speckle of spread 0.45 on every pixel. It memorises its training images and fails on new ones.', run: () => setup({ noise: 0.45, speed: 120 }, { note: 'Noise 0.45.' }) },
  { title: 'Too big a learning rate', text: 'At 0.5 every step overshoots.', run: () => setup({ lr: 0.5, speed: 120 }, { note: 'Learning rate 0.5.' }) },
]);
build();
window.cnn = { S, transport, setup, get net() { return net; }, get img() { return img; }, set img(v) { img = v; see(); refresh(); }, get look() { return look; }, get ev() { return { test: evTest, train: evTrain }; }, imgView, netView, get IL() { return IL; } };
