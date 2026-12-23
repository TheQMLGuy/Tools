// The GRU: one state h, two gates. The update gate z decides, unit by unit, how much of the old state to replace with a
// new candidate n; the reset gate r decides how much of the old state the candidate may look at. The page is seq-page.js
// (shared with the RNN and LSTM pages); an LSTM learns the same job from the same batches beside it, for comparison.
import { fmt } from '../../../lab/lab.js';
import { sequencePage, arrives } from './seq-page.js';
import { drawBands } from './seq-bands.js';

const row = t => Array.from(t.d.subarray(0, t.c));   // the sequence on screen is row 0 of every tensor
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const kept = r => row(r.hp).map((v, k) => (1 - r.z.d[k]) * v);     // (1 − z)·h(t−1)
const fresh = r => row(r.n).map((v, k) => r.z.d[k] * v);            // z·n

function drawCell(s, c) {
  const r = c.rec, n = c.narrow;
  drawBands(s, [
    { title: 'the state h: each unit keeps its old value or takes the new one', ops: ['→ × (1−z)', '+', '='], cols: [
      { v: row(r.hp), name: 'h(t−1)' }, { v: kept(r), name: n ? 'kept' : 'kept (1−z)·h' }, { v: fresh(r), name: n ? 'new' : 'new z·n' }, { v: row(r.h), name: 'h(t)' }] },
    { title: `the gates and the candidate, from h(t−1) and x(t) = ${c.reads}`, ops: ['', '→ × h(t−1)', '→ tanh'], cols: [
      { v: row(r.z), name: n ? 'z' : 'update z', gate: true }, { v: row(r.r), name: n ? 'r' : 'reset r', gate: true },
      { v: row(r.rh), name: n ? 'r·h' : 'r·h(t−1)' }, { v: row(r.n), name: n ? 'n' : 'candidate n' }] },
  ], { unit: c.unit, narrow: n });
}

function forwardMath(c) {
  const r = c.rec, k = c.unit, v = x => (x.d[k] < 0 ? `(${fmt(x.d[k])})` : fmt(x.d[k])), w = x => fmt(x.d[k]), p = r.pre;   // a negative factor in brackets
  return `unit ${k + 1}   update  z = σ(${w(p.z.a)}) = ${w(r.z)}      reset  r = σ(${w(p.r.a)}) = ${w(r.r)}\n` +
    `         candidate n = tanh(x·Wx + (r·h(t−1))·Wh + b) = tanh(${w(p.n.a)}) = ${w(r.n)}\n` +
    `         h(t) = (1 − z)·h(t−1) + z·n = (1 − ${v(r.z)})·${v(r.hp)} + ${v(r.z)}·${v(r.n)} = <em>${w(r.h)}</em>`;
}
function backwardMath(c) {
  const { t, T, reach: rc, recs, unit: k } = c;
  let m = `‖∂L/∂h‖ at step ${t + 1} = <em>${fmt(rc[t], 4)}</em>` + (t < T - 1 ? `     at step ${t + 2} it was ${fmt(rc[t + 1], 4)}: × ${fmt(rc[t] / rc[t + 1], 3)} in one step back` : '     (it starts here: (p − wanted)·Wyᵀ)');
  m += '\nthe direct path back:  ∂h(t+1)/∂h(t) contains 1 − z(t+1), with no weight matrix and no slope on it';
  if (t < T - 1) { const keep = row(recs[t + 1].z).map(z => 1 - z); m += `\n1 − z at step ${t + 2}: unit ${k + 1} = ${fmt(keep[k], 3)}, mean of all ${keep.length} = ${fmt(mean(keep), 3)}`; }
  return m;
}

// The unit that changed least on its way across the gap: the smallest mean z between the first symbol and the question.
function holdingUnit(a) {
  const recs = a.traces.gru.recs.slice(1, a.task.T - 1), H = a.S.hidden; let best = 0, low = Infinity;
  for (let k = 0; k < H; k++) { const z = mean(recs.map(r => r.z.d[k])); if (z < low) { low = z; best = k; } }
  return best;
}
const count = n => n.net.count;

sequencePage({
  kind: 'gru', rivals: ['lstm'],
  defaults: { gap: 12 },
  keep: { label: 'how much it keeps at first', hint: 'minus the update gate\'s starting bias: sigmoid of it is the share of h kept each step' },
  strips: [
    { label: 'update z', short: 'z', gate: true, of: r => r.z.d },
    { label: 'reset r', short: 'r', gate: true, of: r => r.r.d },
    { label: 'candidate', short: 'n', of: r => r.n.d },
  ],
  readyTitle: 'An untrained GRU, and an LSTM beside it',
  readyExtra: () => 'An LSTM with the same number of units learns the same job from the same batches beside it.',
  countExtra: nets => `GRU ${count(nets.gru)} weights, LSTM ${count(nets.lstm)}: the GRU has ${Math.round(count(nets.gru) / count(nets.lstm) * 100)}% of them`,
  drawCell, forwardMath, backwardMath,
  forwardWords: c => `Two <b>gates</b>, valves between 0 and 1, are worked out from h(t−1) and the input. The <b>update gate</b> z says how much of each unit to replace with the <b>candidate</b> n; the <b>reset gate</b> r says how much of the old state the candidate may use. Unit ${c.unit + 1} is in gold.`,
  backwardWords: () => 'Going back one step, part of the gradient passes straight through h(t+1) = (1 − z)·h(t) + …, multiplied only by 1 − z. Where a unit holds its value, z is near 0 and the gradient gets through almost whole, as along the LSTM\'s cell state.',
  solvedWords: c => { const l = c.nets.lstm.solvedAt; return `The gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}. ${l ? `The LSTM got there at step ${l}` : 'The LSTM has not got there yet'}, with ${count(c.nets.lstm)} weights to the GRU's ${count(c.nets.gru)}.`; },
  failedWords: c => (c.S.keep < 0 ? `It started by replacing most of its state every step (it kept ${fmt(1 / (1 + Math.exp(-c.S.keep)), 2)}), so it forgot as fast as a plain RNN and the gradient faded the same way.` : `The gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}.`),
  tries: a => [
    { title: 'An even longer gap', text: 'Twenty symbols in between. Both gated cells still learn it; see which gets there first.', run: () => a.setup({ ...a.defaults, gap: 20, speed: 240 }, { run: true, note: 'Twenty symbols now sit between the first symbol and the question.' }) },
    { title: 'Continue a wave', text: 'A job that needs only a short memory. After 20 values each network runs on its own output.', run: () => a.setup({ ...a.defaults, task: 'wave', speed: 240 }, { run: true }) },
    { title: 'Start by replacing everything', text: 'Begin with the update gate open: it keeps only 12% of h each step, and 500 steps are not enough to recover.', run: () => a.setup({ ...a.defaults, keep: -2, speed: 240, budget: 500 }, { run: true, note: 'The update gate starts open: the GRU keeps 12% of h each step.' }) },
    { title: 'Watch a unit hold on', text: 'After training, follow the unit whose update gate stays most shut across the gap, and walk one string through.', run: () => { a.S.unit = holdingUnit(a); a.play(); } },
  ],
});
