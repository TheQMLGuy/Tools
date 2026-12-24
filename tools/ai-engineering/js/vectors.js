// Word vectors by counting: which words stand near each other, how surprising each pair is, and the few numbers per word that keep
// most of it. No page code here, so node can test it (qa/aie/t-vectors.mjs checks it against numpy and scikit-learn).
import { analyse, sentences } from './text.js';

/** A text as its sentences: [{ text, from, to, terms: [{ term, w, from, to }] }], places counted from the start of the whole text. */
export function lines(text, o = {}) {
  return sentences(text).map(s => ({ ...s, terms: analyse(s.text, o).map(t => ({ ...t, from: t.from + s.from, to: t.to + s.from })) })).filter(s => s.terms.length);
}

/** Read `upTo` sentences and count, for every word, the words that stand at most `window` places from it in the same sentence.
    Words met fewer than `least` times are taken out first and leave no gap, as word2vec does.
    Returns { vocab, at: Map word → row, met: Map word → times read (all words), n, C, r, total }: C[i * n + j] is how often
    words i and j stand near each other, r the row sums, total the sum of the whole table. */
export function company(read, { window = 2, least = 2, upTo = read.length } = {}) {
  const seen = read.slice(0, upTo), met = new Map();
  for (const s of seen) for (const { term } of s.terms) met.set(term, (met.get(term) || 0) + 1);
  const vocab = [...met.keys()].filter(w => met.get(w) >= least), at = new Map(vocab.map((w, i) => [w, i])), n = vocab.length, C = new Float64Array(n * n), r = new Float64Array(n);
  for (const s of seen) {
    const row = s.terms.map(t => at.get(t.term)).filter(i => i !== undefined);
    row.forEach((i, a) => { for (let b = Math.max(0, a - window); b <= Math.min(row.length - 1, a + window); b++) if (b !== a) C[i * n + row[b]]++; });
  }
  let total = 0; for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) r[i] += C[i * n + j]; total += r[i]; }
  return { vocab, at, met, n, C, r, total };
}

/** How often chance alone would put words i and j near each other, if every word kept its share of the company. */
export const byChance = (t, i, j) => (t.total ? t.r[i] * t.r[j] / t.total : 0);
/** What each count is worth. 'surprise': ln(count ÷ chance), never below 0, known as positive pointwise mutual information (PPMI).
    'count': the count itself. */
export function worth(t, how = 'surprise') {
  if (how === 'count') return t.C.slice();
  const M = new Float64Array(t.n * t.n);
  for (let i = 0; i < t.n; i++) for (let j = 0; j < t.n; j++) { const c = t.C[i * t.n + j]; if (c) M[i * t.n + j] = Math.max(0, Math.log(c / byChance(t, i, j))); }
  return M;
}

/** Every eigenvalue and eigenvector of a symmetric n × n matrix: Householder's reduction to three diagonals, then QL steps with
    implicit shifts (the EISPACK pair tred2 and tql2). values[j] goes with the j-th run of n numbers in vectors: vectors[j * n + i]. */
export function eigen(A, n) {
  const V = Float64Array.from(A), d = new Float64Array(n), e = new Float64Array(n), at = (i, j) => j * n + i;      // columns lie together in memory, which is several times faster
  if (!n) return { values: d, vectors: V };
  for (let j = 0; j < n; j++) d[j] = V[at(n - 1, j)];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0; for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) { e[i] = d[i - 1]; for (let j = 0; j < i; j++) { d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0; V[at(j, i)] = 0; } }
    else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1], g = Math.sqrt(h); if (f > 0) g = -g;
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g; for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) { f = d[j]; V[at(j, i)] = f; g = e[j] + V[at(j, j)] * f; for (let k = j + 1; k < i; k++) { g += V[at(k, j)] * d[k]; e[k] += V[at(k, j)] * f; } e[j] = g; }
      f = 0; for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h); for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) { f = d[j]; g = e[j]; for (let k = j; k < i; k++) V[at(k, j)] -= f * e[k] + g * d[k]; d[j] = V[at(i - 1, j)]; V[at(i, j)] = 0; }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[at(n - 1, i)] = V[at(i, i)]; V[at(i, i)] = 1; const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[at(k, i + 1)] / h;
      for (let j = 0; j <= i; j++) { let g = 0; for (let k = 0; k <= i; k++) g += V[at(k, i + 1)] * V[at(k, j)]; for (let k = 0; k <= i; k++) V[at(k, j)] -= g * d[k]; }
    }
    for (let k = 0; k <= i; k++) V[at(k, i + 1)] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[at(n - 1, j)]; V[at(n - 1, j)] = 0; }
  V[at(n - 1, n - 1)] = 1; e[0] = 0;
  for (let i = 1; i < n; i++) e[i - 1] = e[i]; e[n - 1] = 0;
  let f = 0, big = 0; const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    big = Math.max(big, Math.abs(d[l]) + Math.abs(e[l])); let m = l; while (m < n - 1 && Math.abs(e[m]) > eps * big) m++;
    if (m > l) for (let turn = 0; turn < 60; turn++) {
      let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1); if (p < 0) r = -r;
      d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r); const dl1 = d[l + 1]; let h = g - d[l]; for (let i = l + 2; i < n; i++) d[i] -= h; f += h;
      p = d[m]; let c = 1, c2 = 1, c3 = 1, s = 0, s2 = 0; const el1 = e[l + 1];
      for (let i = m - 1; i >= l; i--) {
        c3 = c2; c2 = c; s2 = s; g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]); e[i + 1] = s * r; s = e[i] / r; c = p / r; p = c * d[i] - s * g; d[i + 1] = h + s * (c * g + s * d[i]);
        for (let k = 0; k < n; k++) { h = V[at(k, i + 1)]; V[at(k, i + 1)] = s * V[at(k, i)] + c * h; V[at(k, i)] = c * V[at(k, i)] - s * h; }
      }
      p = -s * s2 * c3 * el1 * e[l] / dl1; e[l] = s * p; d[l] = c * p;
      if (Math.abs(e[l]) <= eps * big) break;
    }
    d[l] += f; e[l] = 0;
  }
  return { values: d, vectors: V };
}

/** `dims` numbers for every word: the truncated singular value decomposition of the table, U times S. The table is symmetric, so its
    singular values are its eigenvalues without their signs, and U holds the eigenvectors. With all the numbers kept, the angle between
    two words is exactly the angle between their rows of the table.
    Returns { X: one array per word, k: numbers kept, s: every singular value, largest first }. */
export function squeeze(M, n, dims) {
  const { values, vectors } = eigen(M, n), order = Array.from(values, (_, j) => j).sort((a, b) => Math.abs(values[b]) - Math.abs(values[a])), s = order.map(j => Math.abs(values[j]));
  const k = Math.min(dims, s.filter(v => v > 1e-9).length), keep = order.slice(0, k);
  // the sign of a column is free: turn each one so that its largest number is positive
  const sign = keep.map(j => { let m = 0; for (let i = 0; i < n; i++) if (Math.abs(vectors[j * n + i]) > Math.abs(m) + 1e-9) m = vectors[j * n + i]; return m < 0 ? -1 : 1; });
  return { k, s, X: Array.from({ length: n }, (_, i) => keep.map((j, q) => sign[q] * vectors[j * n + i] * s[q])) };
}

export const size = v => { let s = 0; for (const x of v) s += x * x; return Math.sqrt(s); };
export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** The vector at length 1: only its direction is left. */
export const unit = v => { const l = size(v); return l > 1e-9 ? v.map(x => x / l) : v.map(() => 0); };
export const cos = (a, b) => { const l = size(a) * size(b); return l > 1e-12 ? Math.max(-1, Math.min(1, dot(a, b) / l)) : 0; };
export const degrees = c => Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;

/** How far apart two directions are: the straight line between the tips of two arrows of length 1, for every pair (n × n). */
export function apart(U) {
  const n = U.length, D = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) D[i * n + j] = D[j * n + i] = Math.sqrt(Math.max(0, 2 - 2 * dot(U[i], U[j])));
  return D;
}
/** Where a map starts: the two directions along which the points spread most (principal components). */
export function spread(U) {
  const n = U.length; if (!n) return [];
  const mean = U[0].map((_, k) => U.reduce((s, u) => s + u[k], 0) / n), Z = U.map(u => u.map((x, k) => x - mean[k])), G = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) G[i * n + j] = G[j * n + i] = dot(Z[i], Z[j]);
  const { values, vectors } = eigen(G, n), order = Array.from(values, (_, j) => j).sort((a, b) => values[b] - values[a]);
  const col = j => { if (j === undefined || values[j] < 1e-9) return () => 0; let m = 0; for (let i = 0; i < n; i++) if (Math.abs(vectors[j * n + i]) > Math.abs(m) + 1e-9) m = vectors[j * n + i]; const f = Math.sqrt(values[j]) * (m < 0 ? -1 : 1); return i => f * vectors[j * n + i]; };
  const a = col(order[0]), b = col(order[1]); return U.map((_, i) => [a(i), b(i)]);
}
/** A flat map: move the points so that their distances on the page come as near as they can to the real ones D. Each round of SMACOF
    (de Leeuw 1977) puts every point where the others, each pulling or pushing it to the right distance, want it on average.
    Returns { P: [[x, y]], stress: the squared errors of all pairs, added up }. */
export function flatten(D, start, rounds = 300) {
  const n = start.length; let x = Float64Array.from(start, p => p[0]), y = Float64Array.from(start, p => p[1]);
  for (let r = 0; r < rounds && n > 1; r++) {
    const X = new Float64Array(n), Y = new Float64Array(n); let moved = 0;
    for (let i = 0; i < n; i++) {
      let sum = 0, a = 0, b = 0;
      for (let j = 0; j < n; j++) if (j !== i) { const q = D[i * n + j] / (Math.hypot(x[i] - x[j], y[i] - y[j]) || 1e-5); sum += q; a -= q * x[j]; b -= q * y[j]; }
      X[i] = (a + sum * x[i]) / n; Y[i] = (b + sum * y[i]) / n; moved = Math.max(moved, Math.abs(X[i] - x[i]), Math.abs(Y[i] - y[i]));
    }
    x = X; y = Y; if (moved < 1e-7) break;
  }
  let stress = 0; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) stress += (Math.hypot(x[i] - x[j], y[i] - y[j]) - D[i * n + j]) ** 2;
  return { P: Array.from({ length: n }, (_, i) => [x[i], y[i]]), stress };
}
