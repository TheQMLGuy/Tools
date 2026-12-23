// The LSTM: a cell state c that runs from step to step with only a multiply and an add on it, and three gates that
// decide what to forget, what to write and what to show. The page is seq-page.js (shared with the RNN and GRU pages);
// a plain RNN learns the same job from the same batches beside it. This file adds the LSTM's own pictures and words.
import { fmt } from '../../../lab/lab.js';
import { sequencePage, arrives } from './seq-page.js';
import { drawBands } from './seq-bands.js';

const row = t => Array.from(t.d.subarray(0, t.c));   // the sequence on screen is row 0 of every tensor
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const big = (...vs) => Math.max(1, ...vs.flat().map(Math.abs));

function drawCell(s, c) {
  const r = c.rec, cs = big(row(r.cp), row(r.c), row(r.kept), row(r.written)), n = c.narrow;
  drawBands(s, [
    { title: 'the cell state c: the long-term memory', ops: ['→ × f', '+', '='], cols: [
      { v: row(r.cp), name: 'c(t−1)', scale: cs }, { v: row(r.kept), name: n ? 'kept' : 'kept f·c', scale: cs },
      { v: row(r.written), name: n ? 'new' : 'new i·g', scale: cs }, { v: row(r.c), name: 'c(t)', scale: cs }] },
    { title: `the gates, worked out from h(t−1) and x(t) = ${c.reads}`, ops: ['', '', ''], cols: [
      { v: row(r.f), name: n ? 'f' : 'forget f', gate: true }, { v: row(r.i), name: n ? 'i' : 'input i', gate: true },
      { v: row(r.g), name: n ? 'g' : 'candidate g' }, { v: row(r.o), name: n ? 'o' : 'output o', gate: true }] },
    { title: 'what it shows: h(t), the short-term state', ops: ['→ tanh', '×', '='], cols: [
      { v: row(r.c), name: 'c(t)', scale: cs }, { v: row(r.tc), name: 'tanh c' }, { v: row(r.o), name: n ? 'o' : 'output o', gate: true }, { v: row(r.h), name: 'h(t)' }] },
  ], { unit: c.unit, narrow: n });
}

function forwardMath(c) {
  const r = c.rec, k = c.unit, v = x => (x.d[k] < 0 ? `(${fmt(x.d[k])})` : fmt(x.d[k])), w = x => fmt(x.d[k]), p = r.pre;   // a negative factor in brackets
  return `unit ${k + 1}   forget  f = σ(${w(p.f.a)}) = ${w(r.f)}      input  i = σ(${w(p.i.a)}) = ${w(r.i)}\n` +
    `         candidate g = tanh(${w(p.g.a)}) = ${w(r.g)}    output o = σ(${w(p.o.a)}) = ${w(r.o)}\n` +
    `         c(t) = f·c(t−1) + i·g = ${v(r.f)}·${v(r.cp)} + ${v(r.i)}·${v(r.g)} = <em>${w(r.c)}</em>\n` +
    `         h(t) = o·tanh(c(t)) = ${w(r.o)}·${v(r.tc)} = <em>${w(r.h)}</em>`;
}
function backwardMath(c) {
  const { t, T, reach: rc, recs, unit: k } = c;
  let m = `‖∂L/∂c‖ at step ${t + 1} = <em>${fmt(rc[t], 4)}</em>` + (t < T - 1 ? `     at step ${t + 2} it was ${fmt(rc[t + 1], 4)}: × ${fmt(rc[t] / rc[t + 1], 3)} in one step back` : '     (it starts here, through h = o·tanh(c))');
  m += '\nalong the cell state:  ∂c(t+1)/∂c(t) = f(t+1), the forget gate of the next step, and nothing else';
  if (t < T - 1) { const f = row(recs[t + 1].f); m += `\nforget gate at step ${t + 2}: unit ${k + 1} = ${fmt(f[k], 3)}, mean of all ${f.length} = ${fmt(mean(f), 3)}`; }
  return m;
}

// The unit with the largest cell state at the question mark: after training, that is where the first symbol is kept.
function memoryUnit(a) {
  const recs = a.traces.lstm.recs, T = a.task.T, c = row(recs[T - 1].c);
  let k = 0; c.forEach((v, j) => { if (Math.abs(v) > Math.abs(c[k])) k = j; }); return k;
}

sequencePage({
  kind: 'lstm', rivals: ['rnn'],
  defaults: { gap: 12 },
  keep: { label: 'how much it keeps at first', hint: 'the forget gate\'s starting bias: sigmoid of it is the share of c kept each step' },
  strips: [
    { label: 'forget f', short: 'f', gate: true, of: r => r.f.d },
    { label: 'input i', short: 'i', gate: true, of: r => r.i.d },
    { label: 'output o', short: 'o', gate: true, of: r => r.o.d },
    { label: 'cell c', short: 'c', of: r => r.c.d },
  ],
  readyTitle: 'An untrained LSTM, and a plain RNN beside it',
  readyExtra: () => 'A plain RNN with the same number of units learns the same job from the same batches beside it; the table and the chart show both.',
  drawCell, forwardMath, backwardMath,
  forwardWords: c => `Three <b>gates</b>, valves between 0 and 1, are worked out from h(t−1) and the input: the <b>forget gate</b> f (how much of the cell state c to keep), the <b>input gate</b> i (how much of the <b>candidate</b> g to write) and the <b>output gate</b> o (how much of c to show as h). Unit ${c.unit + 1} is in gold.`,
  backwardWords: () => 'On its way back along the cell state the gradient is multiplied only by the forget gate of each step. Where the network keeps a memory, f is close to 1 and the gradient passes almost untouched: no squashing slope and no weight matrix in the way. That is how an LSTM learns across a long gap.',
  solvedWords: c => `At the cell state, the gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}. Press <b>next</b> to watch a unit hold the first symbol in c.`,
  failedWords: c => (c.S.keep < 0 ? `It started with its forget gate nearly shut (it kept ${fmt(1 / (1 + Math.exp(-c.S.keep)), 2)} of c each step), so at first it forgot as fast as a plain RNN and the gradient faded the same way. It has to learn to open the gate before it can learn anything else.` : `At the cell state, the gradient that gets back to step 1 is ${arrives(c.reach[0] / c.reach[c.T - 1])}.`),
  tries: a => [
    { title: 'An even longer gap', text: 'Twenty symbols between the first one and the question. The plain RNN stays at chance; the LSTM still finds the first symbol.', run: () => a.setup({ ...a.defaults, gap: 20, speed: 240 }, { run: true, note: 'Twenty symbols now sit between the first symbol and the question.' }) },
    { title: 'A short gap is a draw', text: 'With only 3 symbols in between, the plain RNN learns the job too. The gates matter when the gap is long.', run: () => a.setup({ ...a.defaults, gap: 3, speed: 240 }, { run: true, note: 'A gap of 3: short enough for a plain RNN.' }) },
    { title: 'Start with the forget gate shut', text: 'Begin by keeping only 12% of the cell state each step. Now the LSTM forgets as fast as a plain RNN, and 500 steps are not enough to recover.', run: () => a.setup({ ...a.defaults, keep: -2, speed: 240, budget: 500 }, { run: true, note: 'The forget gate starts nearly shut: it keeps 12% of c each step.' }) },
    { title: 'Watch a memory cell', text: 'After training, follow the unit that holds the first symbol and walk one string through.', run: () => { a.S.unit = memoryUnit(a); a.play(); } },
  ],
});
