// A small GPT: a decoder-only transformer that reads characters and predicts the next one.
// The same forward() is used to train and to draw, so every picture on the page is the model's real arithmetic.
//
//   x = token_embedding[ids] + position_embedding[0..T-1]            the residual stream starts here
//   for each layer:
//       x = x + attention(layer_norm(x))                             tokens read from earlier tokens
//       x = x + mlp(layer_norm(x))                                   each token thinks on its own
//   logits = layer_norm(x) · W_unembed + b                           one score per character in the vocabulary
//
// No DOM here: qa/t-transformer.mjs imports this file in node and checks its gradients and that it learns.
import { Tensor, Graph, Adam, clipGrad } from '../../../lab/grad.js';

const range = n => Array.from({ length: n }, (_, i) => i);

export class GPT {
  /** cfg: { vocab, ctx, d, heads, layers, mlp, pos, mask }. rand: a seeded generator with .normal(mu, sd). */
  constructor(cfg, rand, { lr = 0.003 } = {}) {
    if (cfg.d % cfg.heads) throw new Error('width must divide evenly among the heads');
    this.cfg = { mlpMult: 4, mlp: true, pos: true, mask: true, ...cfg };
    const { vocab, ctx, d, layers, mlpMult } = this.cfg, w = (r, c) => Tensor.randn(r, c, 1 / Math.sqrt(r), rand), ones = n => Tensor.fill(1, n, 1), zeros = n => Tensor.zeros(1, n);
    this.tok = Tensor.randn(vocab, d, 0.5, rand);
    this.pos = Tensor.randn(ctx, d, 0.5, rand);
    this.blocks = range(layers).map(() => ({
      g1: ones(d), b1: zeros(d), Wq: w(d, d), Wk: w(d, d), Wv: w(d, d), Wo: w(d, d), bo: zeros(d),
      g2: ones(d), b2: zeros(d), W1: w(d, d * mlpMult), c1: zeros(d * mlpMult), W2: w(d * mlpMult, d), c2: zeros(d),
    }));
    this.gf = ones(d); this.bf = zeros(d);
    this.Wu = w(d, vocab); this.bu = zeros(vocab);
    this.params = [this.tok];
    if (this.cfg.pos) this.params.push(this.pos);
    for (const b of this.blocks) { this.params.push(b.g1, b.b1, b.Wq, b.Wk, b.Wv, b.Wo, b.bo); if (this.cfg.mlp) this.params.push(b.g2, b.b2, b.W1, b.c1, b.W2, b.c2); }
    this.params.push(this.gf, this.bf, this.Wu, this.bu);
    for (const p of this.params) if (p.r === 1) p.noDecay = true;      // gains and biases are not decayed
    this.opt = new Adam(this.params, { lr, decay: 0.01 });
    this.steps = 0;
  }
  get paramCount() { return this.params.reduce((s, p) => s + p.size, 0); }

  /** Run the model on token ids.
      opts.g        a Graph; pass a recording one to train, omit to just compute
      opts.targets  the true next token at each position: adds the loss
      opts.count    0/1 per position: which positions the loss counts (default all)
      opts.mute     { heads: Set of 'layer.head', mlp: Set of layer }: silence parts, to see what they were doing
      opts.keep     keep every intermediate value for drawing (returned as .trace) */
  forward(ids, { g = new Graph(false), targets = null, count = null, mute = null, keep = false } = {}) {
    const { d, heads, mlp, pos, mask } = this.cfg, T = ids.length, dh = d / heads;
    if (T > this.cfg.ctx) throw new Error(`sequence of ${T} is longer than the context of ${this.cfg.ctx}`);
    const te = g.gather(this.tok, ids), pe = pos ? g.gather(this.pos, range(T)) : null;
    let x = pe ? g.add(te, pe) : te;
    const trace = keep ? { te, pe, layers: [], stream: [{ name: 'embedding', x }] } : null;
    this.blocks.forEach((B, l) => {
      const xn = g.layerNorm(x, B.g1, B.b1);
      const Q = g.matmul(xn, B.Wq), K = g.matmul(xn, B.Wk), V = g.matmul(xn, B.Wv);
      const headOut = [], hs = [];
      for (let h = 0; h < heads; h++) {
        const q = g.sliceCols(Q, h * dh, (h + 1) * dh), k = g.sliceCols(K, h * dh, (h + 1) * dh), v = g.sliceCols(V, h * dh, (h + 1) * dh);
        const scores = g.scale(g.matmulT(q, k), 1 / Math.sqrt(dh));      // how well each query matches each key
        const att = g.softmax(scores, { causal: mask });                 // each row: weights over earlier tokens, adding to 1
        let out = g.matmul(att, v);                                      // the weighted mix of their values
        const muted = !!(mute && mute.heads && mute.heads.has(l + '.' + h));
        if (muted) out = g.scale(out, 0);
        headOut.push(out); if (keep) hs.push({ q, k, v, scores, att, out, muted });
      }
      const attnOut = g.addRow(g.matmul(heads === 1 ? headOut[0] : g.concatCols(headOut), B.Wo), B.bo);
      x = g.add(x, attnOut);
      const rec = keep ? { xn, heads: hs, attnOut, afterAttn: x } : null;
      if (keep) trace.stream.push({ name: `layer ${l + 1} attention`, x });
      if (mlp) {
        const xn2 = g.layerNorm(x, B.g2, B.b2), pre = g.addRow(g.matmul(xn2, B.W1), B.c1), act = g.gelu(pre);
        let mo = g.addRow(g.matmul(act, B.W2), B.c2);
        const muted = !!(mute && mute.mlp && mute.mlp.has(l));
        if (muted) mo = g.scale(mo, 0);
        x = g.add(x, mo);
        if (keep) { Object.assign(rec, { xn2, pre, act, mlpOut: mo, mlpMuted: muted }); trace.stream.push({ name: `layer ${l + 1} MLP`, x }); }
      }
      if (keep) trace.layers.push(rec);
    });
    const logits = this.unembed(x, g);
    const loss = targets ? g.crossEntropy(logits, targets, count) : null;
    if (keep) trace.final = x;
    return { logits, loss, trace };
  }
  /** Stream vectors to vocabulary scores. Applied to a mid-stream vector it answers: "what would you say if you had to stop here?" */
  unembed(x, g = new Graph(false)) { return g.addRow(g.matmul(g.layerNorm(x, this.gf, this.bf), this.Wu), this.bu); }

  /** One step of training on a batch of { ids, targets, count }. Returns the mean loss before the step. */
  trainBatch(batch) {
    let total = 0;
    for (const ex of batch) {
      const g = new Graph(), { loss } = this.forward(ex.ids, { g, targets: ex.targets, count: ex.count });
      total += loss.value; g.backward(g.scale(loss, 1 / batch.length));
    }
    const gradNorm = clipGrad(this.params, 1);
    this.opt.step(); this.steps++;
    return { loss: total / batch.length, gradNorm };
  }
}

/** Probabilities from one row of scores, at a temperature. Low temperature sharpens, high flattens. */
export function softmaxRow(scores, temp = 1) {
  let mx = -Infinity; for (const v of scores) if (v > mx) mx = v;
  const e = Array.from(scores, v => Math.exp((v - mx) / temp)), s = e.reduce((a, v) => a + v, 0);
  return e.map(v => v / s);
}
/** Draw an index from probabilities with a uniform random number u in [0, 1). */
export function sampleIndex(probs, u) { let acc = 0; for (let i = 0; i < probs.length; i++) { acc += probs[i]; if (u < acc) return i; } return probs.length - 1; }
