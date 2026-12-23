// The ready-made circuits and the experiments, as plain data. No DOM and no imports: the node tests check every one of them.
// A gate is { type, col, q, q2?, theta?, note? }: col is its column (time runs left to right), q its wire (the control
// for CNOT and CZ), q2 the second wire (the target). `note` is said in the story panel right after that gate is applied.

const PI = Math.PI;
const top = g => (g.q2 === undefined ? g.q : Math.min(g.q, g.q2));
/** Gates in the order they are applied: column by column, top wire first inside a column. */
export const inOrder = gates => [...gates].sort((a, b) => a.col - b.col || top(a) - top(b));

// One Grover step for two qubits with |11⟩ marked, starting at column c.
const groverStep = (c, first) => [
  { type: 'CZ', col: c, q: 0, q2: 1, note: first
    ? 'This CZ is the <b>oracle</b>: it marks |11⟩ by flipping the sign of its amplitude. No probability has changed yet; a measurement now would still be a blind guess.'
    : 'The oracle again: it flips the sign of |11⟩ a second time.' },
  { type: 'H', col: c + 1, q: 0, note: first ? 'This H starts the <b>diffusion</b> step: nine gates (H H, X X, CZ, X X, H H) that together reflect every amplitude about the average of all four.' : '' },
  { type: 'H', col: c + 1, q: 1 },
  { type: 'X', col: c + 2, q: 0 }, { type: 'X', col: c + 2, q: 1 },
  { type: 'CZ', col: c + 3, q: 0, q2: 1 },
  { type: 'X', col: c + 4, q: 0 }, { type: 'X', col: c + 4, q: 1 },
  { type: 'H', col: c + 5, q: 0 },
];

export const PRESETS = [
  {
    id: 'superposition', name: 'superposition', n: 1,
    say: 'One H gate turns a certain 0 into an even chance of 0 and 1.',
    gates: [
      { type: 'H', col: 0, q: 0, note: 'This is a <b>superposition</b>: the qubit is not secretly 0 or 1, it holds an amplitude for each. Measure it and about half the shots give 0, half give 1.' },
    ],
  },
  {
    id: 'bell', name: 'Bell pair', n: 2,
    say: 'H then CNOT ties two qubits together: they always agree, yet neither has a state of its own.',
    gates: [
      { type: 'H', col: 0, q: 0, note: 'So far the two qubits are independent: each arrow still reaches the surface of its sphere.' },
      { type: 'CNOT', col: 1, q: 0, q2: 1, note: 'This is the <b>Bell state</b> (|00⟩ + |11⟩)/√2. Measure it: only 00 and 11 ever come up.' },
    ],
  },
  {
    id: 'ghz', name: 'GHZ', n: 3,
    say: 'Three qubits that all agree: only 000 and 111 are left.',
    gates: [
      { type: 'H', col: 0, q: 0 },
      { type: 'CNOT', col: 1, q: 0, q2: 1 },
      { type: 'CNOT', col: 2, q: 1, q2: 2, note: 'This is the <b>GHZ state</b> (|000⟩ + |111⟩)/√2. All three arrows sit at the centre of their spheres.' },
    ],
  },
  {
    id: 'kickback', name: 'phase kickback', n: 2,
    say: 'A CNOT whose target sits in |−⟩ changes the control instead of the target.',
    gates: [
      { type: 'H', col: 0, q: 0, note: 'The control q0 is in |+⟩ = (|0⟩ + |1⟩)/√2.' },
      { type: 'X', col: 0, q: 1 },
      { type: 'H', col: 1, q: 1, note: 'The target q1 is in |−⟩ = (|0⟩ − |1⟩)/√2, the one state that X only multiplies by −1.' },
      { type: 'CNOT', col: 2, q: 0, q2: 1, note: 'The target did not move. The −1 that X gives |−⟩ landed on the |1⟩ part of the control, so q0 turned from |+⟩ to |−⟩. This is <b>phase kickback</b>, the trick inside Deutsch, Grover and phase estimation.' },
    ],
  },
  {
    id: 'deutsch', name: 'Deutsch', n: 2,
    say: 'One call to a function tells whether it is constant or balanced. Classically that takes two calls.',
    gates: [
      { type: 'X', col: 0, q: 1, note: 'The helper qubit q1 starts at 1.' },
      { type: 'H', col: 1, q: 0, note: 'q0 holds both inputs, 0 and 1, at once.' },
      { type: 'H', col: 1, q: 1, note: 'q1 is in |−⟩, which turns the answer of the function into a sign.' },
      { type: 'CNOT', col: 2, q: 0, q2: 1, note: 'The <b>oracle</b>. This CNOT computes f(x) = x, a balanced function. Kickback writes the sign (−1)^f(x) onto the amplitudes of q0.' },
      { type: 'H', col: 3, q: 0, note: 'The last H turns the sign pattern into a bit: q0 reads 1 for a balanced function and 0 for a constant one. Erase the CNOT (a constant function) and run again.' },
    ],
  },
  {
    id: 'teleport', name: 'teleportation', n: 3,
    say: 'A state moves from q0 to q2 through a shared Bell pair, without q0 and q2 ever meeting.',
    gates: [
      { type: 'RY', col: 0, q: 0, theta: PI / 3, note: 'The message is being written on q0. Any state will do.' },
      { type: 'H', col: 0, q: 1 },
      { type: 'RZ', col: 1, q: 0, theta: PI / 4, note: 'The message is ready. Remember where the arrow of q0 points.' },
      { type: 'CNOT', col: 1, q: 1, q2: 2, note: 'q1 and q2 now share a Bell pair. q2 could be far away.' },
      { type: 'CNOT', col: 2, q: 0, q2: 1, note: 'The sender ties the message to her half of the pair.' },
      { type: 'H', col: 3, q: 0, note: 'Here the sender would measure q0 and q1 and send the two bits to the receiver.' },
      { type: 'CNOT', col: 4, q: 1, q2: 2, note: 'The receiver\'s first fix: flip q2 if q1 is 1. This page uses a controlled gate where the textbook uses a measurement and a phone call; the state of q2 comes out the same.' },
      { type: 'CZ', col: 5, q: 0, q2: 2, note: 'The second fix: flip the sign if q0 is 1. The arrow of q2 now points exactly where the arrow of q0 did, and q0 no longer holds the message.' },
    ],
  },
  {
    id: 'grover', name: 'Grover search', n: 2,
    say: 'One Grover step finds the marked item among four with certainty.',
    gates: [
      { type: 'H', col: 0, q: 0 },
      { type: 'H', col: 0, q: 1, note: 'All four items have the same amplitude, 0.5. A guess now is right one time in four.' },
      ...groverStep(1, true),
      { type: 'H', col: 6, q: 1, note: 'The marked item |11⟩ has probability 1. Its amplitude is −1: the minus is a global sign that no measurement can see.' },
    ],
  },
];

export const EXPERIMENTS = [
  {
    id: 'hzh', n: 1,
    title: 'A phase flip becomes a bit flip',
    text: 'Z alone changes no probability. Put it between two H gates and it flips the bit: H·Z·H = X.',
    gates: [
      { type: 'H', col: 0, q: 0 },
      { type: 'Z', col: 1, q: 0, note: 'Z changed no probability: still 0.5 and 0.5. It turned the phase of |1⟩ by half a turn, which takes |+⟩ to |−⟩.' },
      { type: 'H', col: 2, q: 0, note: 'The second H turns that hidden phase into a certain 1. The three gates together do exactly what one X does.' },
    ],
  },
  {
    id: 'grover2', n: 2,
    title: 'One Grover step too many',
    text: 'Run the search step twice. The marked item drops from probability 1 back to 0.25.',
    gates: [
      { type: 'H', col: 0, q: 0 },
      { type: 'H', col: 0, q: 1 },
      ...groverStep(1, true),
      { type: 'H', col: 6, q: 1, note: 'After one step the marked item |11⟩ has probability 1. Stop here and the search has worked.' },
      ...groverStep(7, false),
      { type: 'H', col: 12, q: 1, note: 'One step too many: the marked item fell from 1 back to 0.25, no better than a guess. Grover\'s search <b>overshoots</b> when it runs too long.' },
    ],
  },
  {
    id: 'noise', n: 2,
    title: 'Twenty shots are not enough',
    text: 'Measure a Bell pair 20 times. The split is rarely 10 and 10. Then try 10,000 shots.',
    gates: [
      { type: 'H', col: 0, q: 0 },
      { type: 'CNOT', col: 1, q: 0, q2: 1 },
    ],
  },
  {
    id: 'dial', n: 1,
    title: 'Turn one qubit by hand',
    text: 'Drag the angle slider. The arrow sweeps from pole to pole and the bars follow cos² and sin² of half the angle.',
    gates: [
      { type: 'RY', col: 0, q: 0, theta: PI / 2 },
    ],
  },
];
