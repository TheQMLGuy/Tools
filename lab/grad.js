/* Reverse-mode automatic differentiation on matrices. No dependencies; runs in the browser and in node.

   Every neural network page on the site trains with this, so the gradients on screen are the real ones.

     const g = new Graph();                              // records each operation as it is computed
     const h = g.tanh(g.addRow(g.matmul(x, W), b));      // forward pass: ordinary-looking code
     const loss = g.mse(h, target);
     g.backward(loss);                                   // walks the record backwards; fills .g on every tensor
     opt.step();                                         // the optimiser moves the parameters against .g

   A Tensor is a matrix: r rows, c columns, values in .d (row-major Float64Array), gradient in .g.
   A Graph made with `new Graph(false)` computes without recording: use it when you only need the output.
   `gradCheck` compares these gradients with finite differences; qa/t-grad.mjs runs it on every operation. */

export class Tensor {
  constructor(r, c, d) { this.r = r; this.c = c; this.d = d || new Float64Array(r * c); this.g = null; }
  get(i, j) { return this.d[i * this.c + j]; }
  set(i, j, v) { this.d[i * this.c + j] = v; return this; }
  /** Row i as a view (no copy). */
  row(i) { return this.d.subarray(i * this.c, (i + 1) * this.c); }
  /** The gradient array, created on first use. */
  grad() { return this.g || (this.g = new Float64Array(this.d.length)); }
  get size() { return this.d.length; }
  /** The single value of a 1×1 tensor. */
  get value() { return this.d[0]; }
  toArray() { const out = []; for (let i = 0; i < this.r; i++) out.push(Array.from(this.row(i))); return out; }
  clone() { return new Tensor(this.r, this.c, Float64Array.from(this.d)); }
  static from(rows) { const r = rows.length, c = rows[0].length, t = new Tensor(r, c); for (let i = 0; i < r; i++) t.d.set(rows[i], i * c); return t; }
  static row(values) { return new Tensor(1, values.length, Float64Array.from(values)); }
  static col(values) { return new Tensor(values.length, 1, Float64Array.from(values)); }
  static zeros(r, c) { return new Tensor(r, c); }
  static fill(r, c, v) { const t = new Tensor(r, c); t.d.fill(v); return t; }
  /** Normal(0, std²) entries from a seeded generator `rand` (any function with .normal(mu, sd), such as lab.js rng). */
  static randn(r, c, std, rand) { const t = new Tensor(r, c); for (let i = 0; i < t.d.length; i++) t.d[i] = rand.normal(0, std); return t; }
  /** Glorot/Xavier: std = sqrt(2 / (rows + cols)). A sound default for tanh and sigmoid layers. */
  static xavier(r, c, rand) { return Tensor.randn(r, c, Math.sqrt(2 / (r + c)), rand); }
  /** He: std = sqrt(2 / fanIn). For ReLU layers. With y = x·W, fanIn is the number of rows of W. */
  static he(r, c, rand) { return Tensor.randn(r, c, Math.sqrt(2 / r), rand); }
}

const same = (A, B, what) => { if (A.r !== B.r || A.c !== B.c) throw new Error(`${what}: shapes differ, ${A.r}×${A.c} and ${B.r}×${B.c}`); };
const GELU_K = Math.sqrt(2 / Math.PI), GELU_A = 0.044715;

export class Graph {
  constructor(record = true) { this.record = record; this.tape = []; }
  /** Register a custom operation: `out` was computed by you; `back()` adds to the inputs' gradients from out.g.
      Use it for operations this file lacks (a convolution, a pooling step). */
  custom(out, back) { if (this.record) this.tape.push(() => { if (out.g) back(out.g); }); return out; }
  /** Fill .g on everything that fed into `loss` (a 1×1 tensor). Gradients add up across calls until zeroed. */
  backward(loss) {
    if (loss.size !== 1) throw new Error('backward needs a 1×1 loss');
    loss.grad()[0] += 1;
    for (let i = this.tape.length - 1; i >= 0; i--) this.tape[i]();
    this.tape.length = 0;
  }

  /* ----- arithmetic ----- */
  add(A, B) { same(A, B, 'add'); const o = new Tensor(A.r, A.c); for (let i = 0; i < o.d.length; i++) o.d[i] = A.d[i] + B.d[i];
    return this.custom(o, g => { const a = A.grad(), b = B.grad(); for (let i = 0; i < g.length; i++) { a[i] += g[i]; b[i] += g[i]; } }); }
  sub(A, B) { same(A, B, 'sub'); const o = new Tensor(A.r, A.c); for (let i = 0; i < o.d.length; i++) o.d[i] = A.d[i] - B.d[i];
    return this.custom(o, g => { const a = A.grad(), b = B.grad(); for (let i = 0; i < g.length; i++) { a[i] += g[i]; b[i] -= g[i]; } }); }
  /** Element by element. */
  mul(A, B) { same(A, B, 'mul'); const o = new Tensor(A.r, A.c); for (let i = 0; i < o.d.length; i++) o.d[i] = A.d[i] * B.d[i];
    return this.custom(o, g => { const a = A.grad(), b = B.grad(); for (let i = 0; i < g.length; i++) { a[i] += g[i] * B.d[i]; b[i] += g[i] * A.d[i]; } }); }
  scale(A, s) { const o = new Tensor(A.r, A.c); for (let i = 0; i < o.d.length; i++) o.d[i] = A.d[i] * s;
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < g.length; i++) a[i] += g[i] * s; }); }
  /** Add the 1×c row b to every row of A (a bias). */
  addRow(A, b) { if (b.r !== 1 || b.c !== A.c) throw new Error(`addRow: bias is ${b.r}×${b.c}, matrix has ${A.c} columns`);
    const o = new Tensor(A.r, A.c), c = A.c; for (let i = 0; i < A.r; i++) for (let j = 0; j < c; j++) o.d[i * c + j] = A.d[i * c + j] + b.d[j];
    return this.custom(o, g => { const a = A.grad(), gb = b.grad(); for (let i = 0; i < A.r; i++) for (let j = 0; j < c; j++) { const v = g[i * c + j]; a[i * c + j] += v; gb[j] += v; } }); }
  /** Matrix product A·B. */
  matmul(A, B) {
    if (A.c !== B.r) throw new Error(`matmul: ${A.r}×${A.c} times ${B.r}×${B.c}`);
    const n = A.r, k = A.c, m = B.c, o = new Tensor(n, m), a = A.d, b = B.d, od = o.d;
    for (let i = 0; i < n; i++) for (let p = 0; p < k; p++) { const v = a[i * k + p]; if (v === 0) continue; const bo = p * m, oo = i * m; for (let j = 0; j < m; j++) od[oo + j] += v * b[bo + j]; }
    return this.custom(o, g => {
      const ga = A.grad(), gb = B.grad();
      for (let i = 0; i < n; i++) for (let p = 0; p < k; p++) {
        const bo = p * m, oo = i * m, v = a[i * k + p]; let s = 0;
        for (let j = 0; j < m; j++) { const gg = g[oo + j]; s += gg * b[bo + j]; gb[bo + j] += v * gg; }
        ga[i * k + p] += s;
      }
    });
  }
  /** A·Bᵀ: every row of A dotted with every row of B. This is how attention scores are made. */
  matmulT(A, B) {
    if (A.c !== B.c) throw new Error(`matmulT: ${A.r}×${A.c} with ${B.r}×${B.c}`);
    const n = A.r, m = B.r, k = A.c, o = new Tensor(n, m), a = A.d, b = B.d;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { let s = 0; const ao = i * k, bo = j * k; for (let p = 0; p < k; p++) s += a[ao + p] * b[bo + p]; o.d[i * m + j] = s; }
    return this.custom(o, g => {
      const ga = A.grad(), gb = B.grad();
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const gg = g[i * m + j]; if (gg === 0) continue; const ao = i * k, bo = j * k; for (let p = 0; p < k; p++) { ga[ao + p] += gg * b[bo + p]; gb[bo + p] += gg * a[ao + p]; } }
    });
  }
  transpose(A) { const o = new Tensor(A.c, A.r); for (let i = 0; i < A.r; i++) for (let j = 0; j < A.c; j++) o.d[j * A.r + i] = A.d[i * A.c + j];
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < A.r; i++) for (let j = 0; j < A.c; j++) a[i * A.c + j] += g[j * A.r + i]; }); }

  /* ----- element-wise functions ----- */
  _map(A, f, df) { const o = new Tensor(A.r, A.c); for (let i = 0; i < o.d.length; i++) o.d[i] = f(A.d[i]);
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < g.length; i++) a[i] += g[i] * df(A.d[i], o.d[i]); }); }
  tanh(A) { return this._map(A, Math.tanh, (x, y) => 1 - y * y); }
  sigmoid(A) { return this._map(A, x => 1 / (1 + Math.exp(-x)), (x, y) => y * (1 - y)); }
  relu(A) { return this._map(A, x => (x > 0 ? x : 0), x => (x > 0 ? 1 : 0)); }
  leakyRelu(A, slope = 0.01) { return this._map(A, x => (x > 0 ? x : slope * x), x => (x > 0 ? 1 : slope)); }
  /** GELU, the smooth ReLU used inside transformers (tanh form, as in GPT-2). */
  gelu(A) {
    return this._map(A, x => 0.5 * x * (1 + Math.tanh(GELU_K * (x + GELU_A * x * x * x))),
      x => { const t = Math.tanh(GELU_K * (x + GELU_A * x * x * x)); return 0.5 * (1 + t) + 0.5 * x * (1 - t * t) * GELU_K * (1 + 3 * GELU_A * x * x); });
  }
  exp(A) { return this._map(A, Math.exp, (x, y) => y); }
  /** Natural log; inputs are floored at 1e-12 so a zero does not become −∞. */
  log(A) { return this._map(A, x => Math.log(Math.max(x, 1e-12)), x => 1 / Math.max(x, 1e-12)); }
  square(A) { return this._map(A, x => x * x, x => 2 * x); }

  /* ----- rows, columns, lookups ----- */
  /** Rows of E picked by index: an embedding lookup. ids is an array of row numbers. */
  gather(E, ids) { const c = E.c, o = new Tensor(ids.length, c); ids.forEach((id, i) => o.d.set(E.row(id), i * c));
    return this.custom(o, g => { const e = E.grad(); ids.forEach((id, i) => { for (let j = 0; j < c; j++) e[id * c + j] += g[i * c + j]; }); }); }
  /** Columns c0 (inclusive) to c1 (exclusive). */
  sliceCols(A, c0, c1) { const w = c1 - c0, o = new Tensor(A.r, w); for (let i = 0; i < A.r; i++) for (let j = 0; j < w; j++) o.d[i * w + j] = A.d[i * A.c + c0 + j];
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < A.r; i++) for (let j = 0; j < w; j++) a[i * A.c + c0 + j] += g[i * w + j]; }); }
  /** Rows r0 (inclusive) to r1 (exclusive). */
  sliceRows(A, r0, r1) { const c = A.c, o = new Tensor(r1 - r0, c); o.d.set(A.d.subarray(r0 * c, r1 * c));
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < g.length; i++) a[r0 * c + i] += g[i]; }); }
  /** Matrices with the same number of rows, side by side. */
  concatCols(list) { const r = list[0].r, c = list.reduce((s, t) => s + t.c, 0), o = new Tensor(r, c); let off = 0;
    const offs = list.map(t => { const at = off; for (let i = 0; i < r; i++) for (let j = 0; j < t.c; j++) o.d[i * c + at + j] = t.d[i * t.c + j]; off += t.c; return at; });
    return this.custom(o, g => { list.forEach((t, k) => { const tg = t.grad(), at = offs[k]; for (let i = 0; i < r; i++) for (let j = 0; j < t.c; j++) tg[i * t.c + j] += g[i * c + at + j]; }); }); }
  /** Matrices with the same number of columns, stacked. */
  concatRows(list) { const c = list[0].c, r = list.reduce((s, t) => s + t.r, 0), o = new Tensor(r, c); let off = 0;
    const offs = list.map(t => { const at = off; o.d.set(t.d, at * c); off += t.r; return at; });
    return this.custom(o, g => { list.forEach((t, k) => { const tg = t.grad(), at = offs[k] * c; for (let i = 0; i < tg.length; i++) tg[i] += g[at + i]; }); }); }

  /* ----- normalising ----- */
  /** Softmax along each row: positive numbers that add to 1. With { causal: true }, row i ignores columns after i
      (their weight is exactly 0): the mask that stops a token looking at the future. */
  softmax(A, { causal = false } = {}) {
    const n = A.r, c = A.c, o = new Tensor(n, c);
    for (let i = 0; i < n; i++) {
      const lim = causal ? Math.min(c, i + 1) : c; let mx = -Infinity;
      for (let j = 0; j < lim; j++) if (A.d[i * c + j] > mx) mx = A.d[i * c + j];
      let s = 0; for (let j = 0; j < lim; j++) { const e = Math.exp(A.d[i * c + j] - mx); o.d[i * c + j] = e; s += e; }
      for (let j = 0; j < lim; j++) o.d[i * c + j] /= s;
    }
    return this.custom(o, g => {
      const a = A.grad();
      for (let i = 0; i < n; i++) { let dot = 0; for (let j = 0; j < c; j++) dot += g[i * c + j] * o.d[i * c + j]; for (let j = 0; j < c; j++) a[i * c + j] += o.d[i * c + j] * (g[i * c + j] - dot); }
    });
  }
  /** Layer norm: each row is shifted to mean 0 and scaled to variance 1, then multiplied by gain and shifted by bias (both 1×c). */
  layerNorm(A, gain, bias, eps = 1e-5) {
    const n = A.r, c = A.c, o = new Tensor(n, c), xh = new Float64Array(n * c), sd = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let mu = 0; for (let j = 0; j < c; j++) mu += A.d[i * c + j]; mu /= c;
      let v = 0; for (let j = 0; j < c; j++) { const t = A.d[i * c + j] - mu; v += t * t; } sd[i] = Math.sqrt(v / c + eps);
      for (let j = 0; j < c; j++) { const h = (A.d[i * c + j] - mu) / sd[i]; xh[i * c + j] = h; o.d[i * c + j] = h * gain.d[j] + bias.d[j]; }
    }
    return this.custom(o, g => {
      const a = A.grad(), gg = gain.grad(), gb = bias.grad();
      for (let i = 0; i < n; i++) {
        let m1 = 0, m2 = 0;
        for (let j = 0; j < c; j++) { const go = g[i * c + j], h = xh[i * c + j]; gg[j] += go * h; gb[j] += go; const gh = go * gain.d[j]; m1 += gh; m2 += gh * h; }
        m1 /= c; m2 /= c;
        for (let j = 0; j < c; j++) a[i * c + j] += (g[i * c + j] * gain.d[j] - m1 - xh[i * c + j] * m2) / sd[i];
      }
    });
  }

  /* ----- reductions and losses (all return a 1×1 tensor) ----- */
  sum(A) { const o = new Tensor(1, 1); let s = 0; for (let i = 0; i < A.d.length; i++) s += A.d[i]; o.d[0] = s;
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < a.length; i++) a[i] += g[0]; }); }
  mean(A) { return this.scale(this.sum(A), 1 / A.d.length); }
  /** Mean squared error between A and a target (a Tensor, or a flat array of the same length). */
  mse(A, target) { const t = target.d || target, n = A.d.length, o = new Tensor(1, 1); let s = 0; for (let i = 0; i < n; i++) { const e = A.d[i] - t[i]; s += e * e; } o.d[0] = s / n;
    return this.custom(o, g => { const a = A.grad(); for (let i = 0; i < n; i++) a[i] += g[0] * 2 * (A.d[i] - t[i]) / n; }); }
  /** Cross-entropy: each row of `logits` is scored against its target class (an index). Returns the mean of −log p(target).
      Rows where count[i] is 0 are left out of the mean. The result also carries .probs (softmax of every row) and .losses (per row). */
  crossEntropy(logits, targets, count = null) {
    const n = logits.r, c = logits.c, probs = new Tensor(n, c), losses = new Float64Array(n), o = new Tensor(1, 1); let used = 0, total = 0;
    for (let i = 0; i < n; i++) {
      let mx = -Infinity; for (let j = 0; j < c; j++) if (logits.d[i * c + j] > mx) mx = logits.d[i * c + j];
      let s = 0; for (let j = 0; j < c; j++) { const e = Math.exp(logits.d[i * c + j] - mx); probs.d[i * c + j] = e; s += e; }
      for (let j = 0; j < c; j++) probs.d[i * c + j] /= s;
      losses[i] = -Math.log(Math.max(probs.d[i * c + targets[i]], 1e-300));
      if (!count || count[i]) { used++; total += losses[i]; }
    }
    o.d[0] = used ? total / used : 0; o.probs = probs; o.losses = losses;
    return this.custom(o, g => {
      if (!used) return; const a = logits.grad(), k = g[0] / used;
      for (let i = 0; i < n; i++) { if (count && !count[i]) continue; for (let j = 0; j < c; j++) a[i * c + j] += k * (probs.d[i * c + j] - (j === targets[i] ? 1 : 0)); }
    });
  }
  /** Binary cross-entropy on raw scores (before the sigmoid), stable for large scores. targets: flat array of 0 or 1 (or anything between). */
  bceLogits(Z, targets) {
    const t = targets.d || targets, n = Z.d.length, o = new Tensor(1, 1); let s = 0;
    for (let i = 0; i < n; i++) { const z = Z.d[i]; s += Math.max(z, 0) - z * t[i] + Math.log1p(Math.exp(-Math.abs(z))); }
    o.d[0] = s / n;
    return this.custom(o, g => { const a = Z.grad(); for (let i = 0; i < n; i++) a[i] += g[0] * (1 / (1 + Math.exp(-Z.d[i])) - t[i]) / n; });
  }
}

/* ---------- optimisers ---------- */
export const zeroGrad = params => { for (const p of params) if (p.g) p.g.fill(0); };
/** Scale all gradients down together if their overall length is above maxNorm. Returns the length before clipping. */
export function clipGrad(params, maxNorm) {
  let s = 0; for (const p of params) if (p.g) for (let i = 0; i < p.g.length; i++) s += p.g[i] * p.g[i];
  const norm = Math.sqrt(s);
  if (norm > maxNorm) { const k = maxNorm / norm; for (const p of params) if (p.g) for (let i = 0; i < p.g.length; i++) p.g[i] *= k; }
  return norm;
}
/** Plain gradient descent, with optional momentum: w ← w − lr · g. */
export class SGD {
  constructor(params, { lr = 0.1, momentum = 0 } = {}) { this.params = params; this.lr = lr; this.momentum = momentum; this.v = momentum ? params.map(p => new Float64Array(p.size)) : null; }
  step() {
    this.params.forEach((p, k) => {
      if (!p.g) return;
      if (this.v) { const v = this.v[k]; for (let i = 0; i < p.size; i++) { v[i] = this.momentum * v[i] + p.g[i]; p.d[i] -= this.lr * v[i]; } }
      else for (let i = 0; i < p.size; i++) p.d[i] -= this.lr * p.g[i];
    });
    zeroGrad(this.params);
  }
}
/** Adam: each weight gets its own step size from the running mean and spread of its gradient. `decay` is decoupled weight decay (AdamW). */
export class Adam {
  constructor(params, { lr = 0.001, b1 = 0.9, b2 = 0.999, eps = 1e-8, decay = 0 } = {}) {
    Object.assign(this, { params, lr, b1, b2, eps, decay, t: 0 });
    this.m = params.map(p => new Float64Array(p.size)); this.v = params.map(p => new Float64Array(p.size));
  }
  step() {
    this.t++; const { b1, b2, eps, lr, decay } = this, c1 = 1 - Math.pow(b1, this.t), c2 = 1 - Math.pow(b2, this.t);
    this.params.forEach((p, k) => {
      if (!p.g) return; const m = this.m[k], v = this.v[k], g = p.g, d = p.d;
      for (let i = 0; i < d.length; i++) {
        m[i] = b1 * m[i] + (1 - b1) * g[i]; v[i] = b2 * v[i] + (1 - b2) * g[i] * g[i];
        d[i] -= lr * (m[i] / c1) / (Math.sqrt(v[i] / c2) + eps) + (decay && !p.noDecay ? lr * decay * d[i] : 0);
      }
    });
    zeroGrad(this.params);
  }
}

/* ---------- checking ---------- */
/** Compare backprop with finite differences. `lossFn(graph)` builds the loss from `params` and returns it (1×1).
      const { maxRelErr } = gradCheck(g => model.loss(g, x, y), model.params);
    Checks up to `samples` entries per parameter. A correct network gives maxRelErr around 1e-6 or smaller. */
export function gradCheck(lossFn, params, { eps = 1e-5, samples = 12, rand = Math.random } = {}) {
  zeroGrad(params);
  const g = new Graph(); g.backward(lossFn(g));
  const analytic = params.map(p => Float64Array.from(p.grad()));
  zeroGrad(params);
  let maxRelErr = 0, worst = null, checked = 0;
  params.forEach((p, k) => {
    const n = Math.min(samples, p.size);
    for (let s = 0; s < n; s++) {
      const i = p.size <= samples ? s : Math.floor(rand() * p.size), keep = p.d[i];
      p.d[i] = keep + eps; const up = lossFn(new Graph(false)).d[0];
      p.d[i] = keep - eps; const dn = lossFn(new Graph(false)).d[0];
      p.d[i] = keep;
      const num = (up - dn) / (2 * eps), ana = analytic[k][i], rel = Math.abs(num - ana) / Math.max(1e-8, Math.abs(num) + Math.abs(ana));
      checked++;
      if (rel > maxRelErr && Math.abs(num - ana) > 1e-9) { maxRelErr = rel; worst = { param: k, index: i, numeric: num, analytic: ana }; }
    }
  });
  return { maxRelErr, worst, checked };
}
