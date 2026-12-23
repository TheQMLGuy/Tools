// A small convolutional network, trained in the page on images made in the page. Pure math, no DOM, so it also runs
// in node: qa/nn-g/t-cnn-grad.mjs checks the convolution and the pooling against finite differences and against a
// second forward pass written with plain loops.
//
//   image 12×12 ─ convolution: F filters of 3×3, plus a bias each ─ ReLU ─ max-pool 2×2 ─ one dense layer ─ 4 classes
//
// Tensors follow lab/grad.js: one example per row. An image is a row of 144 values (row by row), a stack of F feature
// maps is a row of F·h·w values (map by map, each row by row), a filter is a row of 9 weights.
import { Tensor, Graph } from '../../../lab/grad.js';

export const SIZE = 12, K = 3;
export const CLASSES = [
  { id: 'h', name: 'horizontal', sym: '—' }, { id: 'v', name: 'vertical', sym: '|' },
  { id: 'u', name: 'rising', sym: '/' }, { id: 'd', name: 'falling', sym: '\\' },
];

/* ---------- the two operations grad.js lacks ---------- */
/** Valid convolution (no padding, stride 1) of every image in X (B × S·S) with every filter in W (F × k·k), plus bias b (1 × F).
    Strictly this is cross-correlation, as in every deep learning library: the filter is not flipped. Returns B × F·o·o, o = S − k + 1. */
export function conv2d(g, X, W, b, S = SIZE, k = K) {
  const B = X.r, F = W.r, o = S - k + 1, oo = o * o, out = new Tensor(B, F * oo), x = X.d, w = W.d, y = out.d;
  for (let n = 0; n < B; n++) for (let f = 0; f < F; f++) for (let r = 0; r < o; r++) for (let c = 0; c < o; c++) {
    let s = b.d[f];
    for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) s += w[f * k * k + u * k + v] * x[n * S * S + (r + u) * S + c + v];
    y[n * F * oo + f * oo + r * o + c] = s;
  }
  return g.custom(out, gy => {
    const gx = X.grad(), gw = W.grad(), gb = b.grad();
    for (let n = 0; n < B; n++) for (let f = 0; f < F; f++) for (let r = 0; r < o; r++) for (let c = 0; c < o; c++) {
      const d = gy[n * F * oo + f * oo + r * o + c]; if (d === 0) continue;
      gb[f] += d;
      for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) {
        const xi = n * S * S + (r + u) * S + c + v, wi = f * k * k + u * k + v;
        gw[wi] += d * x[xi]; gx[xi] += d * w[wi];
      }
    }
  });
}
/** Max-pooling over p×p blocks of each of the F maps (each m×m) in A (B × F·m·m). The gradient goes only to the winner of each block.
    Returns B × F·q·q, q = m / p; out.from holds, for each output, the index in A of the value that won. */
export function maxPool(g, A, F, m, p = 2) {
  const B = A.r, q = Math.floor(m / p), qq = q * q, out = new Tensor(B, F * qq), from = new Int32Array(B * F * qq), a = A.d;
  for (let n = 0; n < B; n++) for (let f = 0; f < F; f++) for (let r = 0; r < q; r++) for (let c = 0; c < q; c++) {
    let best = -Infinity, at = 0;
    for (let u = 0; u < p; u++) for (let v = 0; v < p; v++) { const i = n * F * m * m + f * m * m + (r * p + u) * m + c * p + v; if (a[i] > best) { best = a[i]; at = i; } }
    const j = n * F * qq + f * qq + r * q + c; out.d[j] = best; from[j] = at;
  }
  out.from = from;
  return g.custom(out, gy => { const ga = A.grad(); for (let j = 0; j < gy.length; j++) ga[from[j]] += gy[j]; });
}

/* ---------- the network ---------- */
export class ConvNet {
  /** filters: how many 3×3 filters. pool: max-pool 2×2 after the ReLU, or feed the maps to the dense layer as they are. */
  constructor({ filters = 4, pool = true, rand }) {
    Object.assign(this, { F: filters, pool, o: SIZE - K + 1 });
    this.q = pool ? this.o / 2 : this.o;
    this.W = Tensor.randn(filters, K * K, Math.sqrt(2 / (K * K)), rand);   // He start: each filter sees 9 inputs
    this.b = Tensor.zeros(1, filters);
    this.Wd = Tensor.xavier(filters * this.q * this.q, CLASSES.length, rand); this.bd = Tensor.zeros(1, CLASSES.length);
    this.params = [this.W, this.b, this.Wd, this.bd];
  }
  get count() { return this.params.reduce((s, p) => s + p.size, 0); }
  /** Every stage for a batch of images X (B × 144): conv (before ReLU), act (after), pooled, logits. */
  forward(g, X) {
    const conv = conv2d(g, X, this.W, this.b), act = g.relu(conv);
    const pooled = this.pool ? maxPool(g, act, this.F, this.o) : act;
    return { X, conv, act, pooled, logits: g.addRow(g.matmul(pooled, this.Wd), this.bd) };
  }
  loss(g, batch) { return g.crossEntropy(this.forward(g, batch.X).logits, batch.y); }
  /** Loss, share right, and every stage, for a set of images, without recording. */
  score(set) {
    const g = new Graph(false), st = this.forward(g, set.X), ce = g.crossEntropy(st.logits, set.y), p = ce.probs, C = p.c;
    let right = 0; const pred = [];
    for (let n = 0; n < set.X.r; n++) { let k = 0; for (let j = 1; j < C; j++) if (p.d[n * C + j] > p.d[n * C + k]) k = j; pred.push(k); if (k === set.y[n]) right++; }
    return { loss: ce.value, acc: right / set.X.r, probs: p, pred, st };
  }
}

/* ---------- the images ---------- */
/** One image of class k: a line 5 to 9 pixels long somewhere in the 12×12 square, plus noise of spread `noise`, kept in 0..1. */
export function drawLine(k, rand, noise = 0.15) {
  const img = new Float64Array(SIZE * SIZE), len = 5 + rand.int(5), dir = [[0, 1], [1, 0], [-1, 1], [1, 1]][k];   // [row step, column step]
  const span = len - 1, r0min = dir[0] < 0 ? span : 0, r0max = SIZE - 1 - (dir[0] > 0 ? span : 0), c0max = SIZE - 1 - (dir[1] > 0 ? span : 0);
  const r0 = r0min + rand.int(r0max - r0min + 1), c0 = rand.int(c0max + 1);
  for (let i = 0; i < len; i++) img[(r0 + dir[0] * i) * SIZE + c0 + dir[1] * i] = 1;
  if (noise > 0) for (let i = 0; i < img.length; i++) img[i] = Math.min(1, Math.max(0, img[i] + rand.normal(0, noise)));
  return img;
}
/** n images, classes in turn, as { X: n × 144 tensor, y: class indices, imgs }. */
export function makeSet(n, rand, noise = 0.15) {
  const X = new Tensor(n, SIZE * SIZE), y = [];
  for (let i = 0; i < n; i++) { const k = i % CLASSES.length; X.d.set(drawLine(k, rand, noise), i * SIZE * SIZE); y.push(k); }
  return { X, y };
}
/** B rows picked at random from a set. */
export function pick(set, B, rand) {
  const X = new Tensor(B, SIZE * SIZE), y = [];
  for (let i = 0; i < B; i++) { const j = rand.int(set.y.length); X.d.set(set.X.row(j), i * SIZE * SIZE); y.push(set.y[j]); }
  return { X, y };
}
/** One image as a 1-row set. */
export const one = (img, k = 0) => ({ X: new Tensor(1, SIZE * SIZE, Float64Array.from(img)), y: [k] });
