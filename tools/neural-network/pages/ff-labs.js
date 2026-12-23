/* The four experiments, without a page: each "lab" owns its data, its network, its optimiser and one real training
   step. The pages draw what these hold; the node checks in qa/nn-ff/ run the very same code. No DOM here.
   `rng` is the seeded generator factory from lab.js (the checks pass an identical copy). */
import { MLP, Tensor, Graph, makeOpt, trainStep, Stopper, zeroGrad } from './ff-net.js';
import { CLASS_SETS, CURVES, samplePoints, shapePoints } from './ff-data.js';

const sigmoid = z => 1 / (1 + Math.exp(-z));
const hiddenSizes = S => new Array(S.layers).fill(S.units);

/* ================= 1. classification: a point in the plane in, one score out ================= */
export const CLASSIFY_DEFAULTS = { set: 'moons', dseed: 1, wseed: 1, layers: 1, units: 4, act: 'tanh', opt: 'adam', lr: 0.03 };

export class ClassifyLab {
  constructor(rng, settings = {}) { this.rng = rng; this.S = { ...CLASSIFY_DEFAULTS, ...settings }; this.stop = new Stopper({ patience: 500, limit: 4000 }); this.newData(); }
  /** Fresh points of the chosen kind, and a fresh network. */
  newData() { this.pts = CLASS_SETS[this.S.set].make(this.rng(this.S.dseed)); this.sync(); this.newNet(); }
  /** Call after the points change. Blue (label 0) is the class the output should say "yes" to: target 1. Orange: target 0. */
  sync() { this.X = Tensor.from(this.pts.length ? this.pts.map(p => [p.x, p.y]) : [[0, 0]]); if (!this.pts.length) this.X = new Tensor(0, 2); this.T = Float64Array.from(this.pts, p => (p.label === 0 ? 1 : 0)); this.stop.reset(); }
  /** New random weights (from the weight seed) and a new optimiser; training starts again from step 0. */
  newNet() { this.net = new MLP([2, ...hiddenSizes(this.S), 1], { act: this.S.act, rand: this.rng(this.S.wseed) }); this.steps = 0; this.newOpt(); }
  newOpt() { this.opt = makeOpt(this.S.opt, this.net.params, this.S.lr); this.stop.reset(); }
  get params() { return this.net.params; }
  /** The loss: binary cross-entropy, the mean over the points of −ln(probability given to the true class). */
  loss(g, X = this.X, T = this.T) { return g.bceLogits(this.net.forward(g, X), T); }
  /** One step of training on all the points. Returns what happened, or null when there is nothing to train on. */
  step() {
    if (this.pts.length < 2) return null;
    let Z; const res = trainStep(this.params, this.opt, g => { Z = this.net.forward(g, this.X); return g.bceLogits(Z, this.T); });
    this.steps++;
    let ok = 0; for (let i = 0; i < this.T.length; i++) if ((Z.d[i] > 0) === (this.T[i] === 1)) ok++;
    const now = this.evaluate();
    let why = this.stop.push(now.loss);
    if (!why && now.acc === 1 && now.loss < 0.01) why = 'learned';
    return { before: res.loss, accBefore: ok / this.T.length, gradNorm: res.gradNorm, top: res.top, loss: now.loss, acc: now.acc, why };
  }
  /** Where the network stands on the points now: loss, share classified right, and each point's probability of blue. */
  evaluate() {
    const n = this.T.length; if (!n) return { loss: NaN, acc: NaN, p: new Float64Array(0), wrong: 0 };
    const g = new Graph(false), Z = this.net.forward(g, this.X), p = Float64Array.from(Z.d, sigmoid);
    let ok = 0; for (let i = 0; i < n; i++) if ((Z.d[i] > 0) === (this.T[i] === 1)) ok++;
    return { loss: g.bceLogits(Z, this.T).value, acc: ok / n, p, wrong: n - ok };
  }
  /** The value of one neuron at every row of X. layer 0 is the input, the last layer is the output; the output is given
      as 2p − 1 (so −1 is "surely orange", 0 is the boundary, +1 "surely blue"). */
  field(X, layer, j) {
    if (layer === 0) { const out = new Float64Array(X.r); for (let i = 0; i < X.r; i++) out[i] = X.d[2 * i + j]; return out; }
    const trace = []; this.net.forward(new Graph(false), X, trace);
    const a = trace[layer - 1].a, out = new Float64Array(X.r), last = layer === this.net.W.length;
    for (let i = 0; i < X.r; i++) { const v = a.d[i * a.c + j]; out[i] = last ? 2 * sigmoid(v) - 1 : v; }
    return out;
  }
  /** What the output neuron is given: the last hidden layer's values for every row of X (X itself when there is no hidden layer). */
  hidden(X = this.X) { const L = this.net.W.length; if (L === 1) return X; const trace = []; this.net.forward(new Graph(false), X, trace); return trace[L - 2].a; }
}

/* ================= 2. regression: one number in, one number out ================= */
export const REGRESS_DEFAULTS = { set: 'sine', dseed: 1, wseed: 1, layers: 1, units: 6, act: 'tanh', opt: 'adam', lr: 0.03 };
const SPAN = 3.2;   // the inputs lie in [−SPAN, SPAN]

export class RegressLab {
  constructor(rng, settings = {}) { this.rng = rng; this.S = { ...REGRESS_DEFAULTS, ...settings }; this.stop = new Stopper({ patience: 400, tol: 0.01, limit: 6000, huge: 1e6 }); this.newData(); }
  /** Fresh training points round the chosen curve, 60 test points from the same curve that training never sees, and a fresh network. */
  newData() {
    const c = CURVES[this.S.set];
    this.pts = samplePoints(this.rng(this.S.dseed), c.f, { n: c.n, noise: c.noise, lo: -SPAN, hi: SPAN });
    this.test = samplePoints(this.rng(this.S.dseed + 1000), c.f, { n: 60, noise: c.noise, lo: -SPAN, hi: SPAN });
    this.sync(); this.newNet();
  }
  /** Call after the training points change. */
  sync() {
    const col = (a, k) => { const t = new Tensor(a.length, 1); a.forEach((p, i) => { t.d[i] = p[k]; }); return t; };
    this.X = col(this.pts, 'x'); this.Y = col(this.pts, 'y'); this.TX = col(this.test, 'x'); this.TY = col(this.test, 'y'); this.stop.reset();
  }
  newNet() {
    const rand = this.rng(this.S.wseed); this.net = new MLP([1, ...hiddenSizes(this.S), 1], { act: this.S.act, rand });
    // A first-layer neuron bends where its sum w·x + b is zero, at x = −b/w. With every bias at 0 all the bends would start
    // on top of each other at x = 0, so each bias is set to put its neuron's bend at a random place inside the data.
    if (this.S.layers > 0) { const W = this.net.W[0], b = this.net.b[0]; for (let j = 0; j < W.c; j++) b.d[j] = -W.d[j] * (rand() * 2 - 1) * SPAN; }
    this.steps = 0; this.bestTest = { loss: Infinity, step: 0 }; this.newOpt();
  }
  newOpt() { this.opt = makeOpt(this.S.opt, this.net.params, this.S.lr); this.stop.reset(); }
  get params() { return this.net.params; }
  /** The loss: mean squared error, the average of (prediction − y)² over the points. */
  loss(g, X = this.X, Y = this.Y) { return g.mse(this.net.forward(g, X), Y); }
  step() {
    if (this.pts.length < 2) return null;
    const res = trainStep(this.params, this.opt, g => this.loss(g));
    this.steps++;
    const now = this.evaluate(), why = this.stop.push(now.loss);
    if (now.test < this.bestTest.loss) this.bestTest = { loss: now.test, step: this.steps };   // the step at which new points were predicted best
    return { before: res.loss, gradNorm: res.gradNorm, top: res.top, loss: now.loss, test: now.test, why };
  }
  /** Loss on the training points and on the test points, at the weights as they are now. */
  evaluate() {
    const g = new Graph(false);
    return { loss: this.pts.length ? this.loss(g).value : NaN, test: this.test.length ? this.loss(g, this.TX, this.TY).value : NaN };
  }
  /** The curve taken apart, on a list of x values. The output is  bias + Σ_j v_j·h_j(x)  over the last hidden layer:
      { y, bias, pieces[j][i] = v_j·h_j(x_i), acts[l] = the outputs of layer l + 1 (a Tensor, one row per x) }.
      With no hidden layer the one piece is w·x. */
  curves(xs) {
    const trace = [], out = this.net.forward(new Graph(false), Tensor.col(xs), trace), L = this.net.W.length, V = this.net.W[L - 1];
    const H = L > 1 ? trace[L - 2].a : Tensor.col(xs), n = H.c, pieces = [];
    for (let j = 0; j < n; j++) { const p = new Float64Array(xs.length); for (let i = 0; i < xs.length; i++) p[i] = H.d[i * n + j] * V.d[j]; pieces.push(p); }
    return { y: out.d, bias: this.net.b[L - 1].d[0], pieces, acts: trace.map(t => t.a) };
  }
  /** The gradient of the loss for the output weight of last-hidden neuron j, from its formula rather than from backprop:
      ∂L/∂v_j = (2/n)·Σ_i (prediction_i − y_i)·h_j(x_i). Returns { g, terms: the first few (error, h) pairs }. */
  outputGradient(j) {
    const trace = [], out = this.net.forward(new Graph(false), this.X, trace), L = this.net.W.length, H = L > 1 ? trace[L - 2].a : this.X, n = this.X.r;
    let s = 0; const terms = [];
    for (let i = 0; i < n; i++) { const e = out.d[i] - this.Y.d[i], h = H.d[i * H.c + j]; s += e * h; if (i < 3) terms.push({ e, h }); }
    return { g: 2 * s / n, terms, n };
  }
  /** Backprop's gradient of the loss at the weights as they are now, without moving them: one array per entry of params. */
  gradients() { const g = new Graph(); zeroGrad(this.params); g.backward(this.loss(g)); const out = this.params.map(p => Float64Array.from(p.grad())); zeroGrad(this.params); return out; }
}

/* ================= 3. autoencoder: a point in, a few numbers in the middle, the same point out ================= */
export const AUTO_DEFAULTS = { set: 'arc', dseed: 1, wseed: 1, code: 1, units: 4, act: 'tanh', opt: 'adam', lr: 0.03 };

export class AutoLab {
  constructor(rng, settings = {}) { this.rng = rng; this.S = { ...AUTO_DEFAULTS, ...settings }; this.stop = new Stopper({ patience: 400, tol: 0.03, limit: 6000, huge: 1e6 }); this.newData(); }
  newData() { this.pts = shapePoints(this.rng(this.S.dseed), this.S.set); this.sync(); this.newNet(); }
  /** Call after the points change. */
  sync() { this.X = new Tensor(this.pts.length, 2); this.pts.forEach((p, i) => { this.X.d[2 * i] = p.x; this.X.d[2 * i + 1] = p.y; }); this.stop.reset(); }
  /** The encoder squeezes a point (x, y) through `units` neurons down to `code` numbers; the decoder goes back up through
      `units` neurons to a point. The code and the output are plain sums; the hidden neurons use `act`
      ('linear' = no bend at all, which makes the whole network one linear map). */
  newNet() {
    const rand = this.rng(this.S.wseed), { units, code, act } = this.S;
    this.enc = new MLP([2, units, code], { act, rand }); this.dec = new MLP([code, units, 2], { act, rand });
    this.params = [...this.enc.params, ...this.dec.params]; this.steps = 0; this.newOpt();
  }
  newOpt() { this.opt = makeOpt(this.S.opt, this.params, this.S.lr); this.stop.reset(); }
  /** The whole network as one stack, for drawing: sizes, weights and biases, layer by layer. */
  get stack() { return { sizes: [...this.enc.sizes, ...this.dec.sizes.slice(1)], W: [...this.enc.W, ...this.dec.W], b: [...this.enc.b, ...this.dec.b], acts: [this.S.act, 'linear', this.S.act, 'linear'] }; }
  /** The loss: the mean squared difference between each rebuilt coordinate and the original one. */
  loss(g, X = this.X) { return g.mse(this.dec.forward(g, this.enc.forward(g, X)), X); }
  step() {
    if (this.pts.length < 2) return null;
    const res = trainStep(this.params, this.opt, g => this.loss(g));
    this.steps++;
    const loss = this.loss(new Graph(false)).value, why = this.stop.push(loss) || (loss < 1e-4 ? 'learned' : null);   // 'learned': the copies land on the points
    return { before: res.loss, gradNorm: res.gradNorm, top: res.top, loss, why };
  }
  /** Codes (n×code) and rebuilt points (n×2) for every row of X, and the loss. */
  run(X = this.X) { const g = new Graph(false), codes = this.enc.forward(g, X), out = this.dec.forward(g, codes); return { codes, out, loss: X.r ? g.mse(out, X).value : NaN }; }
  /** What the decoder draws for a list of codes (a Tensor, one code per row). */
  decode(Z) { return this.dec.forward(new Graph(false), Z); }
  /** Every neuron's value for one point: acts[0] is the point, acts[2] the code, acts[4] the rebuilt point; zs the sums before the bend. */
  probe(x) { const a = this.enc.probe(x), b = this.dec.probe(a.acts[2]); return { acts: [...a.acts, ...b.acts.slice(1)], zs: [...a.zs, ...b.zs.slice(1)] }; }
  /** Principal component analysis of the points, straight from their covariance matrix (no training): the mean, the
      direction of greatest spread, the two variances, and `floor`: the lowest loss any straight-line code of one
      number can reach, which is half the smaller variance (the loss averages over two coordinates). */
  pca() {
    const n = this.pts.length; let mx = 0, my = 0; for (const p of this.pts) { mx += p.x / n; my += p.y / n; }
    let a = 0, b = 0, c = 0; for (const p of this.pts) { a += (p.x - mx) ** 2 / n; b += (p.x - mx) * (p.y - my) / n; c += (p.y - my) ** 2 / n; }
    const half = (a + c) / 2, d = Math.sqrt(((a - c) / 2) ** 2 + b * b), l1 = half + d, l2 = half - d;
    let ux = b, uy = l1 - a; if (Math.hypot(ux, uy) < 1e-12) { ux = a >= c ? 1 : 0; uy = a >= c ? 0 : 1; }
    const len = Math.hypot(ux, uy);
    return { mean: [mx, my], dir: [ux / len, uy / len], values: [l1, l2], total: (l1 + l2) / 2, floor: l2 / 2 };
  }
  /** With no bend anywhere ('linear') the whole network is one matrix and one shift: rebuilt = point·M + c.
      Read them off the network itself by sending (0, 0), (1, 0) and (0, 1) through it. M is [m11, m12, m21, m22], row = which
      input coordinate, column = which output coordinate. (For any other activation this is only the map's slope at the origin.) */
  linearMap() {
    const o = this.run(Tensor.from([[0, 0], [1, 0], [0, 1]])).out.d;
    return { M: [o[2] - o[0], o[3] - o[1], o[4] - o[0], o[5] - o[1]], c: [o[0], o[1]] };
  }
  /** The angle, in degrees, between the straight line a one-number linear network draws and PCA's direction. */
  angleToPca() {
    const ends = this.decode(Tensor.from([[-1], [1]])).d, dx = ends[2] - ends[0], dy = ends[3] - ends[1], u = this.pca().dir;
    return Math.acos(Math.min(1, Math.abs(dx * u[0] + dy * u[1]) / Math.hypot(dx, dy))) * 180 / Math.PI;
  }
}
