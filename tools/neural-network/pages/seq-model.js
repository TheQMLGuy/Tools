// Recurrent networks, one time step at a time: a plain RNN, an LSTM and a GRU, built on lab/grad.js.
// Pure math, no DOM, so it also runs in node: qa/nn-b/t-seq-grad.mjs checks every gradient here against
// finite differences and against a second forward pass written without grad.js.
//
// All three share one shape. At each time step a cell reads the input x (one row per sequence in the batch)
// and the state left by the step before, and produces a new state. A "block" is one weighted sum
//     a = x·Wx + h·Wh + b
// followed by a squashing function. The RNN has one block, the GRU three, the LSTM four.
import { Tensor, Graph, zeroGrad } from '../../../lab/grad.js';

export const KINDS = {
  rnn: { name: 'RNN', state: 'h', blocks: [['h', 'new state']] },
  lstm: { name: 'LSTM', state: 'c', blocks: [['f', 'forget gate'], ['i', 'input gate'], ['g', 'candidate'], ['o', 'output gate']] },
  gru: { name: 'GRU', state: 'h', blocks: [['z', 'update gate'], ['r', 'reset gate'], ['n', 'candidate']] },
};

export class SeqNet {
  /** kind: 'rnn' | 'lstm' | 'gru'. rand: a seeded generator with .normal().
      keepBias: how firmly a gated cell starts out holding on to its state. It is the starting bias of the LSTM's forget gate,
      and minus the starting bias of the GRU's update gate, so both begin by keeping sigmoid(keepBias) of the old state:
      0.5 at 0, 0.73 at 1, 0.88 at 2. The plain RNN has no such gate and ignores it. */
  constructor(kind, { inputs, hidden, outputs, rand, keepBias = 1, init = 'xavier' }) {
    Object.assign(this, { kind, D: inputs, H: hidden, O: outputs, memory: true, keepBias, W: {} });
    const lim = init === 'uniform' ? 1 / Math.sqrt(hidden) : 0, mk = (r, c) => { if (!lim) return Tensor.xavier(r, c, rand); const t = new Tensor(r, c); for (let i = 0; i < t.size; i++) t.d[i] = (2 * rand() - 1) * lim; return t; };
    for (const [k] of KINDS[kind].blocks) this.W[k] = { x: mk(inputs, hidden), h: mk(hidden, hidden), b: Tensor.zeros(1, hidden) };
    if (kind === 'lstm') this.W.f.b.d.fill(keepBias);
    if (kind === 'gru') this.W.z.b.d.fill(-keepBias);
    this.Wy = Tensor.xavier(hidden, outputs, rand); this.by = Tensor.zeros(1, outputs);
    this.params = [...Object.values(this.W).flatMap(w => [w.x, w.h, w.b]), this.Wy, this.by];
  }
  /** Weights in one block, in the whole cell, in the read-out layer, and in total. */
  get blockCount() { return (this.D + this.H) * this.H + this.H; }
  get cellCount() { return KINDS[this.kind].blocks.length * this.blockCount; }
  get outCount() { return this.H * this.O + this.O; }
  get count() { return this.cellCount + this.outCount; }

  zero(B) { return { h: Tensor.zeros(B, this.H), c: Tensor.zeros(B, this.H) }; }

  /** One time step. x is B×D; prev holds the state of the step before (h, and for the LSTM c).
      Returns everything the step computed, each a B×H tensor, so a page can draw it:
        pre[k] = { fx, fh, a }  the two halves of block k's weighted sum and their total with the bias
        rnn:  h = tanh(a)
        lstm: f, i, o = sigmoid(a)   g = tanh(a)   c = f·c_prev + i·g   h = o·tanh(c)
        gru:  z, r = sigmoid(a)      n = tanh(x·Wx + (r·h_prev)·Wh + b)   h = (1 − z)·h_prev + z·n */
  step(g, x, prev) {
    const W = this.W, hp = prev.h, cp = prev.c;
    const pre = (k, hin = hp) => { const fx = g.matmul(x, W[k].x), fh = g.matmul(hin, W[k].h); return { fx, fh, a: g.addRow(g.add(fx, fh), W[k].b) }; };
    if (this.kind === 'rnn') { const p = pre('h'); return { x, hp, pre: { h: p }, h: g.tanh(p.a) }; }
    if (this.kind === 'lstm') {
      const p = { f: pre('f'), i: pre('i'), g: pre('g'), o: pre('o') };
      const f = g.sigmoid(p.f.a), i = g.sigmoid(p.i.a), cand = g.tanh(p.g.a), o = g.sigmoid(p.o.a);
      const kept = g.mul(f, cp), written = g.mul(i, cand), c = g.add(kept, written), tc = g.tanh(c);
      return { x, hp, cp, pre: p, f, i, g: cand, o, kept, written, c, tc, h: g.mul(o, tc) };
    }
    const pz = pre('z'), pr = pre('r'), z = g.sigmoid(pz.a), r = g.sigmoid(pr.a);
    const rh = g.mul(r, hp), pn = pre('n', rh), n = g.tanh(pn.a);
    return { x, hp, pre: { z: pz, r: pr, n: pn }, z, r, rh, n, h: g.add(hp, g.mul(z, g.sub(n, hp))) };   // h_prev + z·(n − h_prev)
  }

  /** Read a batch of sequences: xs is one B×D tensor per time step. Returns one record per step (see step).
      read: 'last' gives only the final given step an output y = h·Wy + by; 'all' gives every step one.
      free: extra steps after the sequence ends, in which the network reads its own last output (needs outputs = inputs).
      With this.memory = false nothing is carried from one step to the next: each step starts from zeros. */
  run(g, xs, { read = 'last', free = 0 } = {}) {
    const B = xs[0].r, T = xs.length, recs = [];
    let prev = this.zero(B);
    for (let t = 0; t < T + free; t++) {
      const rec = this.step(g, t < T ? xs[t] : recs[t - 1].y, this.memory ? prev : this.zero(B));
      if (read === 'all' || t >= T - 1) rec.y = g.addRow(g.matmul(rec.h, this.Wy), this.by);
      recs.push(rec); prev = rec;
    }
    return recs;
  }
}

/* ---------- losses ---------- */
/** The loss a task trains on. 'classify': cross-entropy of the answer at the last step. 'regress': squared error at every step. */
export function trainLoss(g, net, task, batch) {
  const recs = net.run(g, batch.xs, { read: task.read });
  return task.kind === 'classify' ? g.crossEntropy(recs[task.T - 1].y, batch.targets) : g.mse(g.concatRows(recs.map(r => r.y)), batch.flat);
}
/** The loss at the last given step alone: the quantity whose gradient the pages follow back through time. */
export function lastLoss(g, task, recs, batch) {
  const last = recs[task.T - 1].y;
  return task.kind === 'classify' ? g.crossEntropy(last, batch.targets) : g.mse(last, batch.flat.subarray((task.T - 1) * batch.B));
}

/** Loss (and for a classifying task the share of right answers) on a batch, without recording anything. */
export function score(net, task, batch) {
  const g = new Graph(false), recs = net.run(g, batch.xs, { read: task.read });
  if (task.kind !== 'classify') return { loss: g.mse(g.concatRows(recs.map(r => r.y)), batch.flat).value, acc: null };
  const ce = g.crossEntropy(recs[task.T - 1].y, batch.targets), p = ce.probs; let right = 0;
  for (let b = 0; b < batch.B; b++) { let k = 0; for (let j = 1; j < p.c; j++) if (p.d[b * p.c + j] > p.d[b * p.c + k]) k = j; if (k === batch.targets[b]) right++; }
  return { loss: ce.value, acc: right / batch.B };
}

const norm = a => { if (!a) return 0; let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s); };

/** Read `batch` once, take the loss at the last given step, and send its gradient back through time.
    Returns:  recs   every step's tensors, with values in .d and that gradient in .g
              loss   the loss at the last step (for a classifying task .probs holds the class probabilities)
              reach  per given step, the length of the gradient at the state the network carries
                     (h for the RNN and the GRU, the cell state c for the LSTM), and reachH, the same at h
    The parameters' own gradients are cleared again afterwards, so this can run between training steps. */
export function analyse(net, task, batch, { free = 0 } = {}) {
  const g = new Graph(), recs = net.run(g, batch.xs, { read: task.read, free });
  const loss = lastLoss(g, task, recs, batch);
  g.backward(loss); zeroGrad(net.params);
  const key = KINDS[net.kind].state, given = recs.slice(0, task.T);
  return { recs, loss, reach: given.map(r => norm(r[key].g)), reachH: given.map(r => norm(r.h.g)) };
}
