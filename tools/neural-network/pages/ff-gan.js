// A generative adversarial network on points in the plane. The two networks, their losses and the step are in
// ff-gan-lab.js (GanLab); this file draws what the lab holds: the real points, the made points with the push the
// generator puts on each, the discriminator's opinion over the whole plane, and where each noise value lands.
import { Plot, Chart, Transport, ui, theme, rng, fmt, alpha, mix, clamp } from '../../../lab/lab.js';
import { Tensor } from '../../../lab/grad.js';
import { GanLab, GAN_DEFAULTS, TARGETS, NEAR, sigmoid } from './ff-gan-lab.js';
import { onFrame, toTop, retitle, palette, putSigned, gridFor, paintPlane, gridContour, updateLines, weightName } from './ff-ui.js';

const lab = new GanLab(rng), S = lab.S;
// what the page is looking at: the noise value under the pointer (an index into the fixed noise grid), the spot under
// the pointer, the last step, a note for the story, and the centre of the made points over the last steps
const V = { hz: null, hover: null, last: null, note: '', centres: [], passed: 0 };
const pct = v => `${Math.round(100 * v)}%`;
const num = (v, d = 2) => (v < 0 ? `(${fmt(v, d)})` : fmt(v, d));
const ARROW = 0.35;      // world units of arrow per unit of push: fixed, so a vanishing push shows as a vanishing arrow

/* ---------- everything the pictures need, worked out once per redraw ---------- */
function snapshot() {
  const P = lab.pulls(), ev = lab.evaluate(), n = P.made.length / 2;
  let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += P.made[2 * i] / n; cy += P.made[2 * i + 1] / n; }
  return { made: P.made, pull: P.pull, n, ev, centre: [cx, cy] };
}
let F = snapshot();
const zOf = i => Array.from(lab.E.d.subarray(i * S.noise, (i + 1) * S.noise));
/** The colour of a noise value (its first number): magenta at −1 shading to aqua at +1. Blue and orange are kept for the
    discriminator's shading, and ink for the real points. */
function noiseColor(z) { return mix(theme.series(4), theme.series(2), clamp((z + 1) / 2, 0, 1)); }
/** How far the centre of the made points moved per step, on average, over the last 20 steps. */
function jump() { const c = V.centres; if (c.length < 21) return 0; let s = 0; for (let i = c.length - 20; i < c.length; i++) s += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return s / 20; }

/* ---------- the strip above the pictures ---------- */
const bar = document.querySelector('#bar');
const targetSeg = ui.seg(bar, { label: 'real points', options: Object.entries(TARGETS).map(([k, v]) => [k, v.name]), value: S.target, onChange: v => { S.target = v; freshData(`New real points: ${TARGETS[v].name}.`); } });
const barBtns = ui.row(bar);
ui.button(barBtns, { label: 'new points', onClick: () => { S.dseed++; freshData('New real points from the same shape.'); } });
ui.button(barBtns, { label: 'clear', kind: 'ghost', onClick: () => { lab.real.length = 0; dataChanged('No real points. Click the picture to add some.'); } });

/* ---------- left: the plane ---------- */
const hold = {};
const plane = new Plot('#plane', {
  x: [-4, 4], y: [-3.4, 3.4], equal: true, title: 'real, made, and the discriminator\'s view',
  draw(p) {
    const ink = theme.c('--ink'), gilt = theme.c('--gilt'), pal = palette(), grid = gridFor(p, hold, 6), bel = lab.belief(grid.X);
    paintPlane(p, grid, (k, buf, o) => putSigned(buf, o, pal, 2 * bel[k] - 1, 0.55));
    gridContour(p, grid, k => bel[k], 0.5, { color: alpha(ink, 0.45), width: 1.25, dash: [5, 4] });
    const { made, pull, n } = F, m = S.noise === 1 ? n : Math.round(Math.sqrt(n)), at = i => [made[2 * i], made[2 * i + 1]];
    // where the noise lands: the noise line (one number) or the noise square's grid (two numbers), as the generator bends it
    p.g.lineCap = 'round';
    if (S.noise === 1) for (let i = 0; i + 1 < n; i++) p.path([at(i), at(i + 1)], { color: noiseColor(lab.E.d[i]), width: 1.5, alpha: 0.6 });
    else for (let a = 0; a < m; a++) for (let b = 0; b + 1 < m; b++) {
      p.path([at(a * m + b), at(a * m + b + 1)], { color: noiseColor(lab.E.d[2 * (a * m + b)]), width: 1, alpha: 0.4 });
      p.path([at(b * m + a), at((b + 1) * m + a)], { color: noiseColor(lab.E.d[2 * (b * m + a)]), width: 1, alpha: 0.4 });
    }
    p.g.lineCap = 'butt';
    p.dots(lab.real, { r: 3, color: alpha(ink, 0.85), shape: 'circle', ring: false });
    const every = S.noise === 1 ? 6 : 3;
    for (let i = 0; i < n; i += every) {     // the push on a made point: which way the generator's loss falls fastest
      const [x, y] = at(i), dx = pull[2 * i] * ARROW, dy = pull[2 * i + 1] * ARROW, L = Math.hypot(dx, dy), k = L > 1.2 ? 1.2 / L : 1;
      p.arrow(x, y, x + dx * k, y + dy * k, { color: gilt, width: 1.5, head: 6 });
    }
    for (let i = 0; i < n; i += S.noise === 1 ? 2 : 1) p.dot(made[2 * i], made[2 * i + 1], { r: 3.6, color: noiseColor(lab.E.d[i * S.noise]), ringColor: alpha(ink, 0.6) });
    if (V.hz !== null && V.hz < n) { const [x, y] = at(V.hz); p.dot(x, y, { r: 8, color: gilt, fill: false, width: 2.5 }); }
  },
});
plane.draggable(() => lab.real, {
  onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; dataChanged('You moved a real point.'); },
  onTap(pt, i, e) { if (e.shiftKey) { lab.real.splice(i, 1); dataChanged('You removed a real point.'); } },
});
plane.on('click', at => { lab.real.push({ x: at.x, y: at.y }); dataChanged('You added a real point.'); });
plane.on('move', at => {
  const b = lab.belief(Tensor.row([at.x, at.y]))[0];
  let best = -1, bd = 0.25 * 0.25; for (let i = 0; i < F.n; i++) { const d = (F.made[2 * i] - at.x) ** 2 + (F.made[2 * i + 1] - at.y) ** 2; if (d < bd) { bd = d; best = i; } }
  V.hz = best >= 0 ? best : null;
  plane.tip(`(${fmt(at.x, 2)}, ${fmt(at.y, 2)})\nD says real: ${fmt(b, 3)}` + (best >= 0 ? `\nmade from noise (${zOf(best).map(v => fmt(v, 2)).join(', ')})` : ''), at.x, at.y);
  render();
});
plane.on('leave', () => { V.hz = null; plane.tip(null); render(); });

/* ---------- right, top: the noise the generator starts from ---------- */
const noiseP = new Plot('#noise', {
  x: [-1.15, 1.15], y: [-1.15, 1.15], xLabel: 'noise 1', yLabel: 'noise 2', title: 'the noise, before the generator',
  draw(p) {
    const ink = theme.c('--ink'), gilt = theme.c('--gilt'), n = F.n, one = S.noise === 1;
    p.rect2(-1, one ? -0.08 : -1, 1, one ? 0.08 : 1, { color: alpha(ink, 0.35), width: 1 });
    for (let i = 0; i < n; i += one ? 2 : 1) { const z = zOf(i); p.dot(z[0], one ? 0 : z[1], { r: one ? 3 : 3.2, color: noiseColor(z[0]), ringColor: alpha(ink, 0.5) }); }
    if (V.hz !== null && V.hz < n) { const z = zOf(V.hz); p.dot(z[0], one ? 0 : z[1], { r: 8, color: gilt, fill: false, width: 2.5 }); }
  },
});
noiseP.on('move', at => {
  let best = -1, bd = Infinity; for (let i = 0; i < F.n; i++) { const z = zOf(i), d = (z[0] - at.x) ** 2 + (S.noise === 1 ? 0 : (z[1] - at.y) ** 2); if (d < bd) { bd = d; best = i; } }
  V.hz = best; const z = zOf(best), q = [F.made[2 * best], F.made[2 * best + 1]];
  noiseP.tip(`noise (${z.map(v => fmt(v, 2)).join(', ')})\nlands at (${fmt(q[0], 2)}, ${fmt(q[1], 2)})`, at.x, at.y); render();
});
noiseP.on('leave', () => { V.hz = null; noiseP.tip(null); render(); });
const chart = new Chart('#losses', { series: [{ name: 'discriminator loss' }, { name: 'generator loss' }], xLabel: 'step' });

/* ---------- the side: training, the game, the numbers, experiments ---------- */
const story = ui.story('#story'), side = document.querySelector('#side');
const tc = ui.card(side, 'Training');
const transport = new Transport(tc, { speed: 120, onStep: stepOnce, onReset: () => { lab.newNets(); restart('Back to the first random weights.'); } });
const rateOpts = (label, key, opt) => ui.slider(tc, { label, min: 0.0003, max: 0.3, value: S[key], log: true, format: v => fmt(v, 4), onInput: v => { S[key] = v; lab[opt].lr = v; transport.rearm(); render(); } });
const dRate = rateOpts('discriminator rate', 'dLr', 'optD'), gRate = rateOpts('generator rate', 'gLr', 'optG');
const optSeg = ui.seg(tc, { label: 'optimiser', options: [['gd', 'gradient descent'], ['adam', 'adam']], value: S.opt, onChange: v => { S.opt = v; lab.newOpts(); transport.rearm(); render(); } });
optSeg.el.classList.add('ff-inline');

const gc = ui.card(side, 'The game');
const lossSeg = ui.seg(gc, { label: 'generator loss', options: [['fool', 'fool it'], ['minimax', 'minimax']], value: S.gLoss, onChange: v => { S.gLoss = v; V.note = v === 'fool' ? 'The generator now lowers −ln D(made).' : 'The generator now lowers ln(1 − D(made)), the original game.'; transport.rearm(); render(); } });
const noiseSeg = ui.seg(gc, { label: 'noise numbers', options: [[1, '1'], [2, '2']], value: S.noise, onChange: v => { S.noise = v; rebuild(v === 1 ? 'One noise number: the generator can only draw a curve.' : 'Two noise numbers: the generator bends a square.'); } });
[lossSeg, noiseSeg].forEach(s => s.el.classList.add('ff-inline'));
const units = (label, key) => ui.slider(gc, { label, min: 2, max: 24, step: 1, value: S[key], format: v => String(Math.round(v)), onInput: v => { S[key] = Math.round(v); rebuild('New networks, with new random weights.'); } });
const gUnits = units('generator neurons per layer', 'gUnits'), dUnits = units('discriminator neurons per layer', 'dUnits');
const gBtns = ui.row(gc); gBtns.classList.add('ff-side-btns');
ui.button(gBtns, { label: 'new weights', onClick: () => { S.wseed++; rebuild('New random weights for both networks.'); } });
ui.button(gBtns, { label: 'train D alone', title: '100 discriminator updates with the generator held still', onClick: () => { lab.headStart(100); V.last = null; V.note = 'The discriminator trained alone for 100 updates; the generator did not move.'; transport.rearm(); render(); } });

const nowCard = ui.card(side, 'Right now');
const read = ui.readout(nowCard, [['step', 'step'], ['dl', 'D loss'], ['gl', 'G loss'], ['cov', 'covered'], ['on', 'on target'], ['dm', 'D(made)']]); read.el.classList.add('ff-read3');

const setup = (settings, note, head = 0) => {
  Object.assign(S, GAN_DEFAULTS, { dseed: S.dseed }, settings);
  targetSeg.set(S.target, true); dRate.set(S.dLr, true); gRate.set(S.gLr, true); optSeg.set(S.opt, true); lossSeg.set(S.gLoss, true); noiseSeg.set(S.noise, true); gUnits.set(S.gUnits, true); dUnits.set(S.dUnits, true);
  lab.newData(); if (head) lab.headStart(head); restart(note); toTop(); transport.run();
};
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Five blobs', text: 'Watch the coverage. Most made points land on a blob, yet some blobs get none: mode collapse.', run: () => setup({ target: 'five' }, 'Five blobs, everything else at the defaults.') },
  { title: 'The discriminator wins too hard', text: 'It trains alone first and learns fast; the generator plays the original minimax game. Its arrows vanish. Then switch the loss to fool it.', run: () => setup({ target: 'two', dLr: 0.1, gLr: 0.001, dUnits: 24, gLoss: 'minimax', wseed: 2 }, 'The discriminator (24 neurons a layer, rate 0.1) trained alone for 200 updates first. The generator plays minimax.', 200) },
  { title: 'Rates too high', text: 'Both rates at 0.05. Each network overshoots the other\'s last move, and the made points chase the real ones round the plane.', run: () => setup({ gLr: 0.05, dLr: 0.05 }, 'Both learning rates at 0.05.') },
  { title: 'One noise number', text: 'A generator fed one number can only draw a curve. It cannot fill a blob, and it has to cross the gap between the two.', run: () => setup({ noise: 1 }, 'One noise number.') },
]);

/* ---------- one step: one discriminator update, one generator update ---------- */
// The transport may ask for many steps in one frame when the machine falls behind. Spend at most ~25 ms of a frame on
// training and skip the rest, so the page keeps answering clicks on a slow machine (the steps per second drop instead).
const budget = { start: 0, last: 0 };
function stepOnce() {
  const t = performance.now(); if (t - budget.last > 8) budget.start = t; budget.last = t;
  if (t - budget.start > 25) return false;
  const r = lab.step();
  if (!r) { V.last = null; render(); return true; }
  V.last = r; V.note = '';
  const M = lab.made(); let cx = 0, cy = 0; for (let i = 0; i < M.r; i++) { cx += M.d[2 * i] / M.r; cy += M.d[2 * i + 1] / M.r; }
  V.centres.push([cx, cy]); if (V.centres.length > 40) V.centres.shift();
  chart.push(r.d.loss, r.g.loss); render();
  if (r.why === 'diverged' || lab.steps >= 5000) return true;
  // the first time the made points pass, stop and say so; run again to keep watching the game (it does not stop twice)
  // (passing at two checks in a row, 25 steps apart, while the made points are not racing about)
  if (!V.passed && lab.steps % 25 === 0) { const c = lab.coverage(M), ok = c.covered >= 0.9 && c.onTarget >= 0.9 && jump() < 0.05; if (ok && V.passing) { V.passed = lab.steps; setTimeout(() => transport.rearm()); return true; } V.passing = ok; }
  return false;
}

/* ---------- keeping the page in step with the lab ---------- */
const render = onFrame(() => {
  F = snapshot(); const e = F.ev, has = lab.real.length > 0;
  read.set('step', String(lab.steps)); read.set('dl', has ? fmt(e.d, 3) : '—'); read.set('gl', fmt(e.g, 3));
  read.set('cov', has ? pct(e.covered) : '—', true); read.set('on', has ? pct(e.onTarget) : '—'); read.set('dm', fmt(e.pf, 3));
  retitle(noiseP, S.noise === 1 ? 'the noise: one number, before the generator' : 'the noise: two numbers, before the generator');
  noiseP.o.yLabel = S.noise === 1 ? '' : 'noise 2';
  plane.request(); noiseP.request(); tell();
});
const inD = j => (j ? 'y' : 'x'), outD = () => 'the score', inG = j => 'noise ' + (j + 1), outG = j => `the point's ${j ? 'y' : 'x'}`;
function tell() {
  const r = V.last, e = F.ev, note = V.note ? V.note + ' ' : '', fool = S.gLoss === 'fool', B = S.batch;
  if (lab.real.length < 2) { story.set({ step: 'no data', title: 'No real points', body: note + 'Click the picture to add real points for the generator to copy.' }); return; }
  const cov = `covered: ${pct(e.covered)} of the real points have a made point within ${NEAR}; on target: ${pct(e.onTarget)} of the made points are within ${NEAR} of a real one`;
  const step = r ? `step ${lab.steps}` : lab.steps ? `paused at step ${lab.steps}` : 'ready';
  if (!r) {
    const math = `discriminator loss on all ${lab.real.length} real points and the ${F.n} made ones = <em>${fmt(e.d, 4)}</em>   (mean D(real) = ${fmt(e.pr, 3)}, mean D(made) = ${fmt(e.pf, 3)})\n${cov}`;
    story.set({ step, title: lab.steps ? 'Paused' : 'Two networks with random weights', body: `${note}The generator turns each noise value into a point; so far it makes a small cloud that looks nothing like the real points. The discriminator has not learned anything either. Press <b>step</b> for one discriminator update and one generator update, or <b>run</b>.`, math });
    return;
  }
  const { d, g, ex } = r, D = sigmoid(ex.s), dLds = fool ? (D - 1) / B : -D / B, push = [-ex.grad[0] * B, -ex.grad[1] * B];
  let math = `1. discriminator, ${B} real + ${B} made: loss = −mean ln D(real) − mean ln(1 − D(made)) = ${fmt(d.real, 3)} + ${fmt(d.fake, 3)} = <em>${fmt(d.loss, 4)}</em>\n   mean D(real) = ${fmt(d.pr, 3)}, mean D(made) = ${fmt(d.pf, 3)}\n`;
  math += updateLines(d.top, lab.optD, 'D: ' + weightName(lab.D, d.top.k, d.top.i, inD, outD)) + '\n';
  math += `2. generator, on ${B} new made points: loss = ${fool ? '−mean ln D(made)' : 'mean ln(1 − D(made))'} = <em>${fmt(g.loss, 4)}</em>\n`;
  math += `   one of them: noise (${ex.z.map(v => fmt(v, 2)).join(', ')}) → G → (${fmt(ex.at[0], 2)}, ${fmt(ex.at[1], 2)}) → score s = ${fmt(ex.s, 3)}, D = σ(s) = ${fmt(D, 4)}   ∂loss/∂s = ${fool ? `−(1 − D)/${B}` : `−D/${B}`} = <em>${fmt(dLds, 5)}</em>   push on the point = (${num(push[0], 3)}, ${num(push[1], 3)})\n`;
  math += updateLines(g.top, lab.optG, 'G: ' + weightName(lab.G, g.top.k, g.top.i, inG, outG));
  const j = jump(), both = `D loss <b>${fmt(d.loss, 3)}</b>, G loss <b>${fmt(g.loss, 3)}</b>`;
  let title, body;
  if (r.why === 'diverged') { title = 'The numbers ran away'; body = 'A weight is no longer a number: the steps were far too large. Lower the rates and press <b>reset</b>.'; }
  else if (d.pf < 0.02 && !fool) { title = 'The discriminator wins too hard'; body = `${note}It is sure every made point is fake: mean D(made) = <b>${fmt(d.pf, 4)}</b>. In the minimax game the generator's gradient is proportional to D itself, so it is almost nothing: the average push on a made point is <b>${fmt(g.pull, 5)}</b>, and the arrows have vanished. Switch the generator loss to <b>fool it</b>, whose gradient is proportional to 1 − D instead.`; }
  else if (j > 0.05) { title = 'They are chasing each other'; body = `${note}The centre of the made points moves <b>${fmt(j, 3)}</b> per step on average. Each network takes a big step against what the other just did, overshoots, and the other answers. Neither loss is a fixed hill to go down. Lower both rates.`; }
  else if (d.pf < 0.02) { title = 'The discriminator is winning'; body = `${note}It is sure every made point is fake (mean D(made) = <b>${fmt(d.pf, 4)}</b>). With the "fool it" loss the generator still gets a strong gradient, proportional to 1 − D: the average push on a made point is <b>${fmt(g.pull, 3)}</b>, so it can climb out.`; }
  else if (lab.steps > 300 && S.noise === 1 && e.onTarget > 0.8 && e.covered < 0.8) { title = 'A curve cannot fill a blob'; body = `${note}With one noise number the generator draws a line through the plane: ${pct(e.onTarget)} of the made points sit among real ones, but only ${pct(e.covered)} of the real points have one near them, and the line has to cross the gap somewhere. Give it two noise numbers.`; }
  else if (lab.steps > 300 && e.onTarget > 0.8 && e.covered < 0.6) { title = 'Mode collapse'; body = `${note}${pct(e.onTarget)} of the made points land on real ones, so the discriminator has little to complain about, yet only ${pct(e.covered)} of the real points have a made point near them. The discriminator punishes points that look fake, never points that are missing, so nothing pushes the generator towards the empty places.`; }
  else if (e.covered > 0.85 && e.onTarget > 0.85) { title = 'The made points pass'; body = `${note}${V.passed === lab.steps ? 'Training stopped here; press <b>run</b> to keep watching the game. ' : ''}${pct(e.covered)} of the real points have a made point near them and ${pct(e.onTarget)} of the made points sit among real ones. The discriminator says about one half for both (${fmt(d.pr, 2)} and ${fmt(d.pf, 2)}): it can no longer tell.`; }
  else { title = 'One step: two updates'; body = `${note}The discriminator moved its weights to score the real points higher and the made ones lower; then the generator moved its weights so that its points score higher with the discriminator as it now is. The arrows show where each made point is being pushed. ${both}.`; }
  story.set({ step, title, body, math });
}
function restart(note = '') {
  transport.pause(); V.last = null; V.note = note; V.centres = []; V.passed = 0; V.passing = false; chart.clear(); F = snapshot();
  transport.rearm(); render();
}
function rebuild(note) { lab.newNets(); restart(note); }
// F is refreshed at once: a redraw already waiting must not meet points that are gone
function dataChanged(note = '') { F = snapshot(); V.note = note; V.last = null; transport.rearm(); render(); }
function freshData(note) { lab.newData(); restart(note); }

window.ff = { lab, V, transport, plane, noiseP, chart, get F() { return F; }, jump };
restart();
