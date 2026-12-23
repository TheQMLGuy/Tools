// The plain recurrent network: h(t) = tanh(h(t−1)·Whh + x(t)·Wxh + b). The page itself is seq-page.js, shared with
// the LSTM and GRU pages; this file adds what is the RNN's own: the picture of the inside of its cell, the arithmetic
// of one step forward and one step back, and its experiments.
import { fmt, theme, clamp } from '../../../lab/lab.js';
import { sequencePage, arrives } from './seq-page.js';
import { vstrip } from './seq-canvas.js';

const row = t => Array.from(t.d.subarray(0, t.c));   // the first sequence's row of a tensor
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const slopes = rec => Array.from(rec.h.d, v => 1 - v * v);

/* ---------- inside the cell: five columns of numbers, left to right ---------- */
function drawCell(s, c) {
  const { rec, unit: k, narrow } = c, H = rec.h.c, p = rec.pre.h;
  const muted = theme.c('--ink-muted'), ink = theme.c('--ink'), gilt = theme.c('--gilt');
  const sh = clamp(s.h - 230, 70, H * 24), w = narrow ? 30 : 42, top = 62, cy = top + sh / 2;
  const xs = [0, 1, 2, 3, 4].map(i => (narrow ? 26 : 38) + i * (s.w - (narrow ? 52 : 76)) / 4);
  const names = narrow ? ['h(t−1)', 'memory', 'input', 'sum a', 'h(t)'] : ['h(t−1)', 'from memory', 'from input', 'sum a', 'h(t)'];
  const vals = [row(rec.hp), row(p.fh), row(p.fx), row(p.a), row(rec.h)];
  const big = Math.max(1, ...vals[1].map(Math.abs), ...vals[2].map(Math.abs), ...vals[3].map(Math.abs));
  const boxes = vals.map((v, i) => vstrip(s, xs[i], cy, sh, v, { scale: i === 0 || i === 4 ? 1 : big, unit: k, w, above: names[i], below: true, numbers: !narrow, size: narrow ? 10 : 11 }));
  // the operations between the columns
  const between = (i, text, arrow) => {
    const x1 = boxes[i].right + 5, x2 = boxes[i + 1].left - 5, xm = (x1 + x2) / 2;
    if (arrow) { s.wire([[x1, cy], [x2, cy]], { color: muted, arrow: true, head: 6 }); s.text(text, xm, cy - 10, { size: narrow ? 10 : 11.5, align: 'center', color: ink, weight: 700 }); }
    else s.text(text, xm, cy, { size: 17, align: 'center', color: ink, weight: 700 });
  };
  between(0, '× Whh', true); between(1, '+', false); between(2, narrow ? '+b' : '+ b =', false); between(3, 'tanh', true);
  // what it reads now, coming up into the "from input" column
  const by = boxes[2].bottom + 62, label = c.task.id === 'first' ? c.reads : fmt(rec.x.d[0], 2);
  s.wire([[xs[2], by - 13], [xs[2], boxes[2].bottom + 24]], { color: muted, arrow: true, head: 6 });
  s.text('× Wxh', xs[2] + 8, by - 26, { size: narrow ? 10 : 11.5, color: ink, weight: 700 });
  s.rect(xs[2] - 22, by - 13, 44, 26, { fill: theme.c('--ground-raised'), stroke: muted, radius: 4 });
  s.text(label, xs[2], by + 0.5, { size: 13, weight: 760, align: 'center' });
  s.text(c.t >= c.T ? 'x(t): its own output' : 'x(t): what it reads', xs[2], by + 24, { size: 10.5, color: muted, align: 'center' });
  // the squashing curve, with this unit's point on it
  const pw = Math.min(narrow ? 128 : 170, xs[4] + w / 2 - xs[2] - 60), ph = Math.min(92, s.h - boxes[4].bottom - 44), px = xs[4] + w / 2 - pw, py = s.h - ph - 22;
  if (ph > 44 && pw > 80) {
    const X = a => px + (clamp(a, -3.5, 3.5) + 3.5) / 7 * pw, Y = h => py + ph / 2 - h * (ph / 2 - 5), a = p.a.d[k], h = rec.h.d[k], sl = 1 - h * h;
    s.rect(px, py, pw, ph, { stroke: theme.c('--line') });
    s.line(px, Y(0), px + pw, Y(0), { color: theme.c('--line'), width: 1 }); s.line(X(0), py, X(0), py + ph, { color: theme.c('--line'), width: 1 });
    s.wire(Array.from({ length: 57 }, (_, i) => { const v = -3.5 + i / 8; return [X(v), Y(Math.tanh(v))]; }), { color: muted, width: 1.75 });
    const d = 0.9; s.line(X(a - d), Y(h - sl * d), X(a + d), Y(h + sl * d), { color: gilt, width: 2 });   // the tangent: its tilt is the slope the gradient is multiplied by
    s.circle(X(a), Y(h), 4, { fill: gilt, stroke: theme.c('--plot-ring') });
    s.text(narrow ? `unit ${k + 1} on tanh` : `unit ${k + 1} on the tanh curve`, px, py - 9, { size: 10.5, color: muted, max: pw });
    s.text(`slope 1 − h² = ${fmt(sl, 3)}`, px + pw, py + ph + 11, { size: 11, mono: true, align: 'right', weight: 640 });
  }
}

/* ---------- the arithmetic of the unit being followed ---------- */
function forwardMath(c) {
  const { rec, unit: k } = c, p = rec.pre.h, h = rec.h.d[k];
  return `unit ${k + 1}   from memory   (h(t−1)·Whh) = ${fmt(p.fh.d[k])}\n` +
    `         from input    (x(t)·Wxh)   = ${fmt(p.fx.d[k])}     x(t) = ${c.reads}\n` +
    `         bias                       = ${fmt(c.net.W.h.b.d[k])}\n` +
    `         sum a = ${fmt(p.a.d[k])}      h(t) = tanh(a) = <em>${fmt(h)}</em>      slope 1 − h² = ${fmt(1 - h * h)}`;
}
function backwardMath(c) {
  const { t, T, reach: r, rec, unit: k } = c, sl = slopes(rec);
  const here = `‖∂L/∂h‖ at step ${t + 1} = <em>${fmt(r[t], 4)}</em>` + (t < T - 1 ? `     at step ${t + 2} it was ${fmt(r[t + 1], 4)}: × ${fmt(r[t] / r[t + 1], 3)} in one step back` : '     (it starts here: (p − wanted)·Wyᵀ)');
  return here + `\none step back:  ∂L/∂h(t−1) = ((1 − h(t)²) · ∂L/∂h(t)) · Whhᵀ\nslopes 1 − h² at this step: unit ${k + 1} = ${fmt(sl[k], 3)}, mean of all ${sl.length} = ${fmt(mean(sl), 3)}`;
}

const api = sequencePage({
  kind: 'rnn',
  defaults: { gap: 3 },
  memorySwitch: true,
  strips: [{ label: 'slope 1−h²', short: '1−h²', gate: true, of: slopes }],
  drawCell, forwardMath, backwardMath,
  forwardWords: c => `Every unit adds up what the old state sends it through the weights Whh, what the input sends through Wxh, and its bias, then squashes the sum with <b>tanh</b> so it stays between −1 and 1. Unit ${c.unit + 1}, outlined in gold, is spelled out below; click any cell to follow another unit.`,
  backwardWords: () => 'Each step back multiplies the gradient by every unit\'s slope 1 − h² (never above 1, near 0 when the unit is pushed to its limit) and by the weights Whh. Repeat that once per step and the product usually shrinks towards nothing: the <b>vanishing gradient</b>.',
  solvedWords: c => (c.task.id === 'wave' ? 'A short memory is enough here: the state holds the last few values, which tells rising from falling. This job never needs what was read many steps ago.'
    : `Across a gap of ${c.S.gap}, the gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}: enough for the weights that read the first symbol to learn what to keep.`),
  failedWords: c => (c.task.id === 'wave' ? 'This job needs only a short memory, so it is slow going rather than impossible.' : !c.S.memory ? 'With the connection cut nothing is carried from step to step, so at the question mark the network knows only the question mark. No amount of training can fix that.' : c.S.lr > 0.05 ? `The learning rate is the trouble: each step throws the weights far past where they should go. Units get pushed to the flat ends of tanh, where the slope is near 0, and the gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}.` : c.reach[0] / c.reach[c.T - 1] > 0.01 ? `The gradient does get back to step 1 (${arrives(c.reach[0] / c.reach[c.T - 1])}), so this is not a fading gradient this time. Give it more steps, or new weights.` : `Look at the bars: the gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}, so the weights that read the first symbol learn almost nothing. This is the <b>vanishing gradient</b>; the LSTM and the GRU were built to get round it.`),
  tries: a => [
    { title: 'A longer gap', text: 'Put 12 symbols between the first one and the question. Watch the bars: the gradient dies before it gets back.', run: () => a.setup({ ...a.defaults, gap: 12, speed: 240 }, { run: true, note: 'Twelve symbols now sit between the first symbol and the question.' }) },
    { title: 'Cut the memory', text: 'Stop passing the state from step to step. Each step then sees only its own symbol.', run: () => a.setup({ ...a.defaults, memory: false, speed: 240 }, { run: true, note: 'The connection between steps is cut.' }) },
    { title: 'Continue a wave', text: 'A job that needs only a short memory. After 20 values the network runs on its own output.', run: () => a.setup({ ...a.defaults, task: 'wave', speed: 240 }, { run: true }) },
    { title: 'Too big a learning rate', text: 'At 0.3 every step throws the weights far past where they should go.', run: () => a.setup({ ...a.defaults, lr: 0.3, speed: 240 }, { run: true, note: 'Learning rate 0.3: thirty times the default.' }) },
    { title: 'Follow the gradient back', text: 'Walk one sequence forward step by step, then watch the gradient return, bar by bar.', run: () => a.play() },
  ],
});
