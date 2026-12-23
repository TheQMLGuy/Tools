/* A generative adversarial network on points in the plane, without a page. Two networks:
     the generator G turns a noise value z (one or two numbers, each uniform in [−1, 1]) into a point (x, y);
     the discriminator D turns a point into one score s, and sigmoid(s) is its belief that the point is real.
   One step = one real update of D (on real points and freshly made ones) and then one real update of G (through D).
   No DOM here: gan.html draws what this holds, and qa/nn-h/ runs the very same code in node.
   `rng` is the seeded generator factory from lab.js (the node checks pass an identical copy). */
import { MLP, Tensor, Graph, makeOpt, zeroGrad } from './ff-net.js';
import { TARGETS, drawTarget } from './ff-data.js';

export const sigmoid = z => 1 / (1 + Math.exp(-z));

export const GAN_DEFAULTS = {
  target: 'two', dseed: 1, wseed: 1, n: 160,  // real points: which shape, which draw, how many
  noise: 2, gUnits: 12, dUnits: 12,          // noise numbers, neurons per hidden layer (two hidden layers each)
  gLr: 0.003, dLr: 0.03, opt: 'adam',        // learning rates: the discriminator learns ten times faster, so it keeps up
  gLoss: 'fool',                             // 'fool': G lowers −ln D(G(z)).  'minimax': G lowers ln(1 − D(G(z))), the original game
  batch: 64,
};
/** Close enough for a made point to count as covering a real point, and the other way round. */
export const NEAR = 0.3;

export class GanLab {
  constructor(rng, settings = {}) { this.rng = rng; this.S = { ...GAN_DEFAULTS, ...settings }; this.newData(); }
  /** Fresh real points from the chosen shape, and fresh networks. */
  newData() { const r = this.rng(this.S.dseed); this.real = Array.from({ length: this.S.n }, () => { const [x, y] = drawTarget(this.S.target, r); return { x, y }; }); this.newNets(); }
  /** New random weights for both networks (from the weight seed), new optimisers, step 0. */
  newNets() {
    const S = this.S, rand = this.rng(S.wseed);
    this.G = new MLP([S.noise, S.gUnits, S.gUnits, 2], { act: 'tanh', rand });
    this.D = new MLP([2, S.dUnits, S.dUnits, 1], { act: 'tanh', rand });
    this.noiseRand = this.rng(S.wseed + 500);      // the noise drawn for training batches
    this.batchRand = this.rng(S.wseed + 900);      // which real points go in each batch
    // a fixed set of noise values, so the same made points can be followed from step to step: an even grid of z
    const m = S.noise === 1 ? 200 : 15; this.E = new Tensor(S.noise === 1 ? m : m * m, S.noise);
    if (S.noise === 1) for (let i = 0; i < m; i++) this.E.d[i] = -1 + 2 * (i + 0.5) / m;
    else for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) { const o = 2 * (i * m + j); this.E.d[o] = -1 + 2 * (j + 0.5) / m; this.E.d[o + 1] = 1 - 2 * (i + 0.5) / m; }
    this.steps = 0; this.newOpts();
  }
  newOpts() {
    const S = this.S, extra = S.opt === 'adam' ? { b1: 0.5 } : {};
    this.optG = makeOpt(S.opt, this.G.params, S.gLr, extra); this.optD = makeOpt(S.opt, this.D.params, S.dLr, extra);
  }
  get params() { return [...this.G.params, ...this.D.params]; }
  /** k noise values, each number uniform in [−1, 1]. */
  noise(k, r = this.noiseRand) { const Z = new Tensor(k, this.S.noise); for (let i = 0; i < Z.d.length; i++) Z.d[i] = 2 * r() - 1; return Z; }
  /** k real points picked at random (with repeats) from the real set. */
  realBatch(k, r = this.batchRand) { const X = new Tensor(k, 2); for (let i = 0; i < k; i++) { const p = this.real[Math.floor(r() * this.real.length)]; X.d[2 * i] = p.x; X.d[2 * i + 1] = p.y; } return X; }

  /** The discriminator's loss on a batch:  −mean ln D(real) − mean ln(1 − D(fake)).  Both terms are kept for the story. */
  dLoss(g, R, F) {
    const sr = this.D.forward(g, R), sf = this.D.forward(g, F);
    const a = g.bceLogits(sr, new Float64Array(R.r).fill(1)), b = g.bceLogits(sf, new Float64Array(F.r).fill(0));
    const L = g.add(a, b); L.parts = { real: a.d[0], fake: b.d[0], sr, sf }; return L;
  }
  /** The generator's loss for noise Z, through the discriminator. Returns the loss; L.made is the made points (their .g,
      after backward, is how the loss changes as each point moves: the generator pushes each point against it). */
  gLoss(g, Z) {
    const made = this.G.forward(g, Z), s = this.D.forward(g, made);
    const L = this.S.gLoss === 'fool' ? g.bceLogits(s, new Float64Array(Z.r).fill(1)) : g.scale(g.bceLogits(s, new Float64Array(Z.r).fill(0)), -1);
    L.made = made; L.s = s; return L;
  }

  /** One step: one discriminator update, then one generator update. Returns every number the story needs. */
  step() {
    if (this.real.length < 2) return null;
    const B = this.S.batch, R = this.realBatch(B), Zd = this.noise(B);
    // 1. the discriminator: real points should score high, made ones low. The made points are plain numbers here,
    //    so this update cannot touch the generator.
    const F = this.G.out(Zd), gd = new Graph(), Ld = this.dLoss(gd, R, F);
    zeroGrad(this.D.params); gd.backward(Ld);
    const dTop = topOf(this.D.params), dNorm = dTop.norm; this.optD.step(); dTop.after = this.D.params[dTop.k].d[dTop.i];
    const pr = mean(Ld.parts.sr.d, sigmoid), pf = mean(Ld.parts.sf.d, sigmoid);
    // 2. the generator: made points should score high with the discriminator as it is now. The gradient flows back
    //    through D into G; only G's weights are moved, and D's gradients are thrown away.
    const Zg = this.noise(B), gg = new Graph(), Lg = this.gLoss(gg, Zg);
    zeroGrad(this.params); gg.backward(Lg);
    // pull: the average length of the push on one made point, −∂loss/∂point × B (the B undoes the mean over the batch)
    let pull = 0; for (let i = 0; i < B; i++) pull += Math.hypot(Lg.made.g[2 * i], Lg.made.g[2 * i + 1]);
    const gTop = topOf(this.G.params), gNorm = gTop.norm;
    const ex = { z: Array.from(Zg.d.subarray(0, this.S.noise)), at: [Lg.made.d[0], Lg.made.d[1]], s: Lg.s.d[0], grad: [Lg.made.g[0], Lg.made.g[1]] };
    this.optG.step(); zeroGrad(this.D.params); gTop.after = this.G.params[gTop.k].d[gTop.i];
    this.steps++;
    const dl = Ld.d[0], gl = Lg.d[0], ok = Number.isFinite(dl) && Number.isFinite(gl) && Number.isFinite(gTop.after) && Number.isFinite(dTop.after);
    return { d: { loss: dl, real: Ld.parts.real, fake: Ld.parts.fake, pr, pf, top: dTop, norm: dNorm }, g: { loss: gl, pf: mean(Lg.s.d, sigmoid), top: gTop, norm: gNorm, pull }, ex, why: ok ? null : 'diverged' };
  }

  /** k discriminator updates with the generator held still (no generator update, the step count does not move):
      a head start that lets the discriminator learn to reject the made points before the game begins. */
  headStart(k) {
    if (this.real.length < 2) return;
    for (let s = 0; s < k; s++) {
      const R = this.realBatch(this.S.batch), F = this.G.out(this.noise(this.S.batch)), g = new Graph();
      const L = this.dLoss(g, R, F); zeroGrad(this.D.params); g.backward(L); this.optD.step();
    }
    this.headStarted = (this.headStarted || 0) + k;
  }
  /** The made points for the fixed noise grid E (a Tensor, one point per row). */
  made(Z = this.E) { return this.G.out(Z); }
  /** sigmoid(D) at every row of X: the discriminator's belief that each spot is real. */
  belief(X) { const s = this.D.out(X), out = new Float64Array(X.r); for (let i = 0; i < X.r; i++) out[i] = sigmoid(s.d[i]); return out; }
  /** Where the generator would push each made point of the fixed grid right now: minus the gradient of its loss
      with respect to the point, times the number of points (so it does not shrink as the grid grows). */
  pulls(Z = this.E) {
    const g = new Graph(), L = this.gLoss(g, Z); zeroGrad(this.params); g.backward(L);
    const out = Float64Array.from(L.made.g, v => -v * Z.r); zeroGrad(this.params); return { made: L.made.d, pull: out };
  }
  /** How well the made points match the real ones. covered: the share of real points with a made point within NEAR;
      onTarget: the share of made points within NEAR of a real point. Mode collapse: onTarget high, covered low. */
  coverage(F = this.made()) {
    const n = F.r, m = this.real.length, near2 = NEAR * NEAR; if (!n || !m) return { covered: 0, onTarget: 0 };
    const hit = new Uint8Array(m); let on = 0;
    for (let i = 0; i < n; i++) {
      const x = F.d[2 * i], y = F.d[2 * i + 1]; let any = false;
      for (let j = 0; j < m; j++) { const dx = x - this.real[j].x, dy = y - this.real[j].y; if (dx * dx + dy * dy <= near2) { hit[j] = 1; any = true; } }
      if (any) on++;
    }
    let c = 0; for (let j = 0; j < m; j++) c += hit[j];
    return { covered: c / m, onTarget: on / n };
  }
  /** The two losses measured on the whole real set and the fixed noise grid, at the weights as they are now. */
  evaluate() {
    const g = new Graph(false), R = Tensor.from(this.real.length ? this.real.map(p => [p.x, p.y]) : [[0, 0]]), F = this.made();
    const Ld = this.dLoss(g, R, F), Lg = this.gLoss(g, this.E);
    return { d: Ld.d[0], g: Lg.d[0], pr: mean(Ld.parts.sr.d, sigmoid), pf: mean(Ld.parts.sf.d, sigmoid), ...this.coverage(F) };
  }
}

const mean = (a, f) => { let s = 0; for (let i = 0; i < a.length; i++) s += f(a[i]); return a.length ? s / a.length : NaN; };
/** The weight with the largest gradient among params ({ k, i, g, before }) and the length of the whole gradient. */
function topOf(params) {
  let top = { k: 0, i: 0, g: 0, before: params[0].d[0] }, n2 = 0;
  params.forEach((p, k) => { if (!p.g) return; for (let i = 0; i < p.g.length; i++) { const v = p.g[i]; n2 += v * v; if (Math.abs(v) > Math.abs(top.g)) top = { k, i, g: v, before: p.d[i] }; } });
  top.norm = Math.sqrt(n2); return top;
}
export { TARGETS };
