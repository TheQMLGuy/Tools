// LoRA on the network that draws letters (letters.js): a thin correction, two narrow tables multiplied together, added to the second table.
//   drawing = tanh(first) · (second + tall · wide),   tall: 32 rows of `rank`, wide: `rank` rows of 40.
// The numbers of the network itself are never touched. No page code, so node can test it (qa/aie/t-adapt.mjs, against finite
// differences and numpy's singular values).
import { la } from '../../../lab/lab.js';
import { Adam, Graph, Tensor } from '../../../lab/grad.js';
import { ABC, HIDDEN, HIGH, PIXELS, WIDE, draw, shape, sheet } from './letters.js';

/** What can be taught: for every letter the shape it is to have. */
const SIGNS = { A: '4', E: '3', O: '0', S: '5', T: '7' };
export const LESSONS = {
  signs: { name: 'new signs', want: c => shape(SIGNS[c] || c) },
  line: { name: 'a line below', want: c => shape(c).map((v, i) => (i >= PIXELS - WIDE ? 1 : v)) },
  mirror: { name: 'mirrored', want: c => { const p = shape(c); return p.map((v, i) => p[Math.floor(i / WIDE) * WIDE + WIDE - 1 - i % WIDE]); } },
  small: { name: 'small letters', want: c => shape(c.toLowerCase()) },
  own: { name: 'your own', want: c => shape(c) },
  both: { name: 'new signs with a line below', want: c => shape(SIGNS[c] || c).map((v, i) => (i >= PIXELS - WIDE ? 1 : v)) },
};
export const OLD = sheet(ABC), goalOf = id => sheet(ABC.map(LESSONS[id].want));
/** The letters whose shape is to change. */
export const changedIn = goal => ABC.map((c, i) => i).filter(i => goal.row(i).some((v, k) => v !== OLD.row(i)[k]));

/** A table taken apart into directions: M = Σ size[k] · amounts[k] ⊗ pattern[k], strongest first. Each direction is one pattern of 40 pixels
    and an amount of it for every letter. `count` is how many there are at all (the rank). */
export function takeApart(M) {
  const n = M.r, G = la.zeros(n, n); for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = 0; const a = M.row(i), b = M.row(j); for (let k = 0; k < M.c; k++) s += a[k] * b[k]; G[i][j] = G[j][i] = s; }
  const { values, vectors } = la.eigSym(G), sizes = values.map(v => Math.sqrt(Math.max(v, 0))), count = sizes.filter(s => s > 1e-4).length;
  const directions = sizes.slice(0, count).map((s, k) => { const pattern = new Float64Array(M.c), u = vectors[k]; for (let i = 0; i < n; i++) { const a = M.row(i); for (let j = 0; j < M.c; j++) pattern[j] += u[i] * a[j] / s; } return { size: s, amounts: u, pattern }; });
  return { sizes, count, directions };
}
/** The difference of two sheets, for some of the letters. */
export function minus(X, Y, ids) { const o = new Tensor(ids.length, PIXELS); ids.forEach((i, k) => { const a = X.row(i), b = Y.row(i); for (let j = 0; j < PIXELS; j++) o.d[k * PIXELS + j] = a[j] - b[j]; }); return o; }
/** The error of a pixel (root of the mean square) between two sheets, over some letters. */
export function errorOver(X, Y, ids) { if (!ids.length) return 0; let s = 0; for (const i of ids) { const a = X.row(i), b = Y.row(i); for (let j = 0; j < PIXELS; j++) s += (a[j] - b[j]) ** 2; } return Math.sqrt(s / (ids.length * PIXELS)); }
/** What is left when the first `rank` directions are carried and the others are not: no table of that rank comes nearer (Eckart and Young). */
export const leastError = (sizes, rank, letters) => Math.sqrt(sizes.slice(rank).reduce((s, v) => s + v * v, 0) / (letters * PIXELS));

/* ---------- learning ---------- */
export const LESSON_STEPS = 400, RATE = 0.02;
/** The rate falls towards the end, so that the numbers come to rest. */
const rateAt = n => RATE * (n < 0.6 * LESSON_STEPS ? 1 : Math.max(0.03, (LESSON_STEPS - n) / (0.4 * LESSON_STEPS)));
const pick = (T, ids) => { const o = new Tensor(ids.length, T.c); ids.forEach((i, k) => o.d.set(T.row(i), k * T.c)); return o; };
/** A thin correction before any learning: the tall table small and random, the wide one zero, so that together they change nothing. */
export const thin = (rank, r) => ({ rank, tall: Tensor.randn(HIDDEN, rank, 0.1, r), wide: Tensor.zeros(rank, PIXELS) });
/** What the hidden numbers of the network are for each letter: the input of the second table. */
export const hidden = net => new Graph(false).tanh(net.first);
/** The network's drawing with corrections on it: 26 rows of 40 pixels. */
export function drawWith(net, corrections) {
  const g = new Graph(false), h = hidden(net); let y = draw(net); for (const c of corrections) y = g.add(y, g.matmul(g.matmul(h, c.tall), c.wide)); return y;
}
/** Teach a thin correction: only its own numbers move. */
export function thinTeacher(net, goal, ids, c) {
  const h = pick(hidden(net), ids), y0 = pick(draw(net), ids), want = pick(goal, ids), opt = new Adam([c.tall, c.wide], { lr: RATE });
  return { params: [c.tall, c.wide], n: 0, loss(g) { return g.mse(g.add(y0, g.matmul(g.matmul(h, c.tall), c.wide)), want); }, step() { opt.lr = rateAt(this.n++); const g = new Graph(), l = this.loss(g); g.backward(l); opt.step(); } };
}
/** Teach the whole network: every number may move. `net` is changed, so hand over a copy. */
export function wholeTeacher(net, goal, ids) {
  const want = pick(goal, ids), opt = new Adam([net.first, net.second], { lr: RATE });
  return { params: [net.first, net.second], n: 0, loss(g) { return g.mse(draw(net, ids, g), want); }, step() { opt.lr = rateAt(this.n++); const g = new Graph(), l = this.loss(g); g.backward(l); opt.step(); } };
}
export const copy = net => ({ first: net.first.clone(), second: net.second.clone() });
/** Two corrections as one: their columns and rows side by side. The result is the sum of the two. */
export function join(a, b) {
  const rank = a.rank + b.rank, tall = new Tensor(HIDDEN, rank), wide = new Tensor(rank, PIXELS);
  for (let i = 0; i < HIDDEN; i++) { tall.d.set(a.tall.row(i), i * rank); tall.d.set(b.tall.row(i), i * rank + a.rank); } wide.d.set(a.wide.d); wide.d.set(b.wide.d, a.wide.size); return { rank, tall, wide };
}

/** Which letters have come out right: nearer to the shape they are to have than to any other shape, old or new, and than to empty paper. */
export function rightOnes(pixels, goal) {
  return ABC.map((c, i) => {
    const y = pixels.row(i), far = s => { let d = 0; for (let k = 0; k < PIXELS; k++) d += (y[k] - s[k]) ** 2; return d; }, own = far(goal.row(i)); let ink = 0; for (const v of y) ink += v * v; if (own >= ink - 1e-9) return false;
    for (const T of [goal, OLD]) for (let j = 0; j < ABC.length; j++) if (far(T.row(j)) < own - 1e-9) return false; return true;
  });
}
export { ABC, HIDDEN, HIGH, PIXELS, WIDE };
