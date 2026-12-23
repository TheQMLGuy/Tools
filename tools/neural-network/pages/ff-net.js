/* The multilayer perceptron behind the four feed-forward pages, and one training step.
   Only math here, no DOM, so node can import this file and check every gradient (qa/nn-ff/).
   Everything is built from lab/grad.js: the forward pass is recorded, backward() fills the gradients,
   and an optimiser moves the weights. Nothing on the pages is computed any other way. */
import { Tensor, Graph, Adam, SGD, zeroGrad } from '../../../lab/grad.js';
export { Tensor, Graph, Adam, SGD, zeroGrad };

/* ---------- activations ---------- */
export const ACT = {
  tanh:    { f: (g, z) => g.tanh(z), he: false, text: 'tanh' },
  relu:    { f: (g, z) => g.relu(z), he: true, text: 'relu' },
  leaky:   { f: (g, z) => g.leakyRelu(z, 0.2), he: true, text: 'leaky relu' },
  linear:  { f: (g, z) => z, he: false, text: '' },
};
/** The activation as a plain function of one number, for spelling out a neuron's arithmetic on the page. */
export const actFn = { tanh: Math.tanh, relu: z => (z > 0 ? z : 0), leaky: z => (z > 0 ? z : 0.2 * z), linear: z => z };

/* ---------- a stack of fully connected layers ---------- */
export class MLP {
  /** sizes: [inputs, hidden…, outputs]. Hidden layers use `act`; the last layer uses `outAct` (linear unless told otherwise).
      rand: a seeded generator with .normal(mu, sd). Weights: He for ReLU layers, Xavier otherwise; biases start at 0. */
  constructor(sizes, { act = 'tanh', outAct = 'linear', rand } = {}) {
    this.sizes = sizes.slice(); this.act = act; this.outAct = outAct; this.W = []; this.b = [];
    for (let l = 0; l + 1 < sizes.length; l++) {
      const a = l === sizes.length - 2 ? outAct : act;
      this.W.push(ACT[a].he ? Tensor.he(sizes[l], sizes[l + 1], rand) : Tensor.xavier(sizes[l], sizes[l + 1], rand));
      this.b.push(Tensor.zeros(1, sizes[l + 1]));
    }
    this.params = this.W.flatMap((W, l) => [W, this.b[l]]);
  }
  /** How many numbers the network holds. */
  get count() { return this.params.reduce((s, p) => s + p.size, 0); }
  actOf(l) { return l === this.W.length - 1 ? this.outAct : this.act; }
  /** Forward pass; X has one example per row. If `trace` is an array it receives { z, a } for every layer:
      z = input·W + b (before the activation) and a = act(z). After backward() both carry their gradient in .g. */
  forward(g, X, trace = null) {
    let h = X;
    for (let l = 0; l < this.W.length; l++) {
      const z = g.addRow(g.matmul(h, this.W[l]), this.b[l]), a = ACT[this.actOf(l)].f(g, z);
      if (trace) trace.push({ z, a });
      h = a;
    }
    return h;
  }
  /** The output for X without recording anything. */
  out(X) { return this.forward(new Graph(false), X); }
  /** Every neuron's value for ONE input (an array): acts[0] is the input, acts[l] the output of layer l; zs[l] its sums before the activation. */
  probe(x) {
    const trace = []; this.forward(new Graph(false), Tensor.row(x), trace);
    return { acts: [Array.from(x), ...trace.map(t => Array.from(t.a.d))], zs: [null, ...trace.map(t => Array.from(t.z.d))] };
  }
  /** Which weight is entry i of params[k]? → { bias, layer, from, to }: layer l connects layer l to layer l + 1 (inputs are layer 0). */
  where(k, i) {
    const l = k >> 1, bias = (k & 1) === 1, c = this.sizes[l + 1];
    return bias ? { bias, layer: l, from: -1, to: i } : { bias, layer: l, from: Math.floor(i / c), to: i % c };
  }
}

/* ---------- training ---------- */
/** 'gd' is plain gradient descent, w ← w − rate·gradient. 'adam' gives each weight its own step size. */
export const makeOpt = (kind, params, lr, extra = {}) => (kind === 'adam' ? new Adam(params, { lr, ...extra }) : new SGD(params, { lr, ...extra }));

/** One training step: forward, backward, move the weights.
    Returns the loss before the step, the length of the whole gradient, and `top`: the single weight the loss was most
    sensitive to ({ k, i, g, before, after }), so a page can show one real update with its numbers. */
export function trainStep(params, opt, lossFn) {
  const g = new Graph(), L = lossFn(g);
  zeroGrad(params);
  g.backward(L);
  let top = { k: 0, i: 0, g: 0, before: params[0].d[0] }, n2 = 0;
  params.forEach((p, k) => {
    if (!p.g) return;
    for (let i = 0; i < p.g.length; i++) { const v = p.g[i]; n2 += v * v; if (Math.abs(v) > Math.abs(top.g)) top = { k, i, g: v, before: p.d[i] }; }
  });
  opt.step();
  top.after = params[top.k].d[top.i];
  return { loss: L.value, gradNorm: Math.sqrt(n2), top, out: L };
}

/** When to stop a run by itself. Feed it the loss after every step; `.why` becomes 'diverged' (not a number, or huge),
    'flat' (the best loss has not improved by `tol`, relative, for `patience` steps) or 'limit' (step limit reached). */
export class Stopper {
  constructor({ patience = 400, tol = 2e-3, limit = 4000, huge = 1e9 } = {}) { Object.assign(this, { patience, tol, limit, huge }); this.reset(); }
  reset() { this.n = 0; this.best = Infinity; this.bestAt = 0; this.why = null; }
  push(loss) {
    this.n++;
    if (!Number.isFinite(loss) || loss > this.huge) this.why = 'diverged';
    else {
      if (loss < this.best * (1 - this.tol)) { this.best = loss; this.bestAt = this.n; }
      this.why = this.n >= this.limit ? 'limit' : this.n - this.bestAt >= this.patience ? 'flat' : null;
    }
    return this.why;
  }
}
