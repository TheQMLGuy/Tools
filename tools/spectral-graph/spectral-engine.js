// The maths of the spectral graph page, no drawing: matrices of a graph, the eigen-decomposition of its Laplacian,
// cuts, and power iteration. Graphs are undirected and unweighted: n nodes and a list of edges [i, j] with i < j.
import { la } from '../../lab/lab.js';

export const ZERO = 1e-9;
export function adjacency(n, E) { const A = la.zeros(n, n); for (const [i, j] of E) { A[i][j] = 1; A[j][i] = 1; } return A; }
export const degrees = A => A.map(r => r.reduce((s, v) => s + v, 0));
export const degreeMatrix = A => { const d = degrees(A); return A.map((r, i) => r.map((_, j) => (i === j ? d[i] : 0))); };
export const laplacian = A => { const d = degrees(A); return A.map((r, i) => r.map((v, j) => (i === j ? d[i] : 0) - v)); };
// eigenvalues smallest first, each eigenvector of unit length with its first clearly non-zero entry positive
export function spectrum(L) {
  const n = L.length; if (!n) return { values: [], vectors: [] };
  const e = la.eigSym(L), order = e.values.map((_, k) => k).reverse();
  const values = order.map(k => (Math.abs(e.values[k]) < ZERO ? 0 : e.values[k]));
  const vectors = order.map(k => { const v = e.vectors[k], nr = Math.hypot(...v) || 1, f = v.find(x => Math.abs(x) > 1e-6) || 1; return v.map(x => (x / nr) * Math.sign(f)); });
  return { values, vectors };
}
// connected parts by a breadth-first search
export function parts(n, E) {
  const A = adjacency(n, E), id = new Array(n).fill(-1); let c = 0;
  for (let s = 0; s < n; s++) { if (id[s] >= 0) continue; const q = [s]; id[s] = c; while (q.length) { const u = q.shift(); for (let v = 0; v < n; v++) if (A[u][v] && id[v] < 0) { id[v] = c; q.push(v); } } c++; }
  return { id, count: c };
}
export const quad = (L, x) => x.reduce((s, xi, i) => s + xi * L[i].reduce((t, v, j) => t + v * x[j], 0), 0);
// a split into side (true) and the rest: how many edges cross, and the ratio cut = cut·(1/|S| + 1/|rest|)
export function cutOf(n, E, side) {
  const cut = E.filter(([i, j]) => side[i] !== side[j]).length, a = side.filter(Boolean).length, b = n - a;
  return { cut, a, b, ratio: a && b ? cut * (1 / a + 1 / b) : Infinity };
}
export const signSplit = v => v.map(x => x >= -1e-9);
// every split into two non-empty sides (node 0 always on the first side), keeping the smallest ratio cut
export function bestCut(n, E) {
  if (n < 2 || n > 18) return null;
  let best = null; const side = new Array(n).fill(false);
  for (let m = 0; m < 1 << (n - 1); m++) {
    side[0] = true; for (let i = 1; i < n; i++) side[i] = !((m >> (i - 1)) & 1);
    const c = cutOf(n, E, side); if (c.a === n) continue;
    if (!best || c.ratio < best.ratio - 1e-12 || (Math.abs(c.ratio - best.ratio) < 1e-12 && c.cut < best.cut)) best = { ...c, side: side.slice() };
  }
  return best;
}
// power iteration for the Fiedler vector: multiply by M = cI − L (c = 2·max degree, so every c − λ ≥ 0), take away the
// constant part (the eigenvector of λ = 0), rescale to length 1. The largest c − λ left is c − λ₂.
export function powerInit(L, seed = 3) {
  const n = L.length, d = L.map((r, i) => r[i]), c = 2 * Math.max(1, ...d);
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  let x = Array.from({ length: n }, rnd); x = center(x); x = unit(x);
  return { c, x, prev: x.slice(), y: x.slice(), step: 0, rq: quad(L, x), res: residual(L, x), done: n < 2 };
}
export const center = x => { const m = x.reduce((a, v) => a + v, 0) / x.length; return x.map(v => v - m); };
export const unit = x => { const r = Math.hypot(...x) || 1; return x.map(v => v / r); };
export function residual(L, x) { const r = quad(L, x), Lx = L.map(row => row.reduce((t, v, j) => t + v * x[j], 0)); return Math.hypot(...Lx.map((v, i) => v - r * x[i])); }
export function powerStep(L, p, tol = 1e-6, cap = 2000) {
  const y = L.map((row, i) => p.c * p.x[i] - row.reduce((t, v, j) => t + v * p.x[j], 0));
  p.prev = p.x; p.y = y; p.x = unit(center(y)); p.step++; p.rq = quad(L, p.x); p.res = residual(L, p.x);
  p.done = p.res < tol || p.step >= cap; return p;
}
// the graphs to start from
export function preset(name) {
  const ring = (k, r = 1, cx = 0, cy = 0, rot = Math.PI / 2) => Array.from({ length: k }, (_, i) => ({ x: cx + r * Math.cos(rot + 2 * Math.PI * i / k), y: cy + r * Math.sin(rot + 2 * Math.PI * i / k) }));
  if (name === 'path') return { pos: Array.from({ length: 6 }, (_, i) => ({ x: -1.2 + 0.48 * i, y: 0.25 * Math.sin(i * 1.4) })), E: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] };
  if (name === 'cycle') return { pos: ring(6), E: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [0, 5]] };
  if (name === 'complete') { const E = []; for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) E.push([i, j]); return { pos: ring(5), E }; }
  if (name === 'grid') { const pos = [], E = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { pos.push({ x: -0.9 + 0.6 * c, y: 0.6 - 0.6 * r }); const k = r * 4 + c; if (c < 3) E.push([k, k + 1]); if (r < 2) E.push([k, k + 4]); } return { pos, E }; }
  // two clusters of five joined by one bridge
  const pos = [...ring(5, 0.5, -0.8, 0, 0), ...ring(5, 0.5, 0.8, 0, Math.PI)], E = [];
  const dense = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [1, 4]];
  for (const off of [0, 5]) for (const [i, j] of dense) E.push([i + off, j + off]);
  E.push([0, 5]);
  return { pos, E };
}
