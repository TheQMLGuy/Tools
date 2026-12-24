// Twenty-two number triangles, each built entry by entry from its own rule, in exact whole numbers (BigInt).
// Every entry records the entries it was made from and the arithmetic, so the page can light the parents and say how.
// No page code in here: node imports this file to check it.

const B = v => BigInt(v);
const fibs = n => { const f = [0n, 1n]; for (let i = 2; i <= n + 2; i++) f.push(f[i - 1] + f[i - 2]); return f; };
const choose = (n, k) => { if (k < 0 || k > n) return 0n; let r = 1n; for (let i = 0; i < k; i++) r = r * B(n - i) / B(i + 1); return r; };
const fact = n => { let r = 1n; for (let i = 2; i <= n; i++) r *= B(i); return r; };

/** One entry: its value, the entries it came from ([n, k] pairs), and the arithmetic in words and numbers. */
const E = (v, from = [], how = '') => ({ v, from, how });
// A sum of parents with coefficients: terms = [[coef, n, k], …] (coef a number), shown as "2·5 + 3".
function lin(T, terms, label = '') {
  let v = 0n; const parts = [], from = [];
  for (const [c, n, k] of terms) {
    if (!T[n] || !T[n][k] || c === 0) continue; // a parent outside the triangle counts as 0 and is not lit
    const x = get(T, n, k); v += B(c) * x; from.push([n, k]);
    parts.push((c === 1 ? '' : `${c}·`) + x);
  }
  if (!parts.length) return E(0n, [], 'nothing to add: 0');
  return E(v, from, (label ? label + ': ' : '') + (parts.length > 1 || parts[0].includes('·') ? parts.join(' + ') + ' = ' + v : 'copy ' + parts[0]));
}
const get = (T, n, k) => (T[n] && T[n][k] ? T[n][k].v : 0n);

/* ---------- the triangles ----------
   rule: the rule in symbols. about: what the numbers count, in plain words. len(n): entries in row n (default n + 1).
   make(T, n, k): the entry, from entries already made (rows above, and entries to its left in its own row).
   sums / diag: keys into SEQ when the row sums / shallow diagonals are a famous sequence (the page checks it on the numbers). */
export const TRIANGLES = {
  pascal: {
    name: "Pascal's triangle", rule: 'C(n, k) = C(n−1, k−1) + C(n−1, k), with 1 down both edges',
    about: 'C(n, k) is the number of ways to choose k things from n, and the chance-weight of k heads in n coin flips.',
    make: (T, n, k) => (k === 0 || k === n ? E(1n, [], 'an edge: 1') : lin(T, [[1, n - 1, k - 1], [1, n - 1, k]])),
    sums: 'pow2', diag: 'fib',
  },
  fibonomial: {
    name: 'Fibonomial triangle', rule: '[n k] = F(k+1)·[n−1 k] + F(n−k−1)·[n−1 k−1], F the Fibonacci numbers',
    about: 'Pascal’s triangle with every whole number replaced by a Fibonacci number: [n k] = F(n)F(n−1)…F(n−k+1) / (F(k)F(k−1)…F(1)), and it is always whole.',
    make(T, n, k) {
      if (k === 0 || k === n) return E(1n, [], 'an edge: 1');
      const F = fibs(n), a = F[k + 1], b = F[n - k - 1], x = get(T, n - 1, k), y = get(T, n - 1, k - 1), v = a * x + b * y;
      return E(v, [[n - 1, k], [n - 1, k - 1]], `F(${k + 1})·${x} + F(${n - k - 1})·${y} = ${a}·${x} + ${b}·${y} = ${v}`);
    },
  },
  floyd: {
    name: "Floyd's triangle", rule: 'the counting numbers 1, 2, 3, … written row after row',
    about: 'Just counting, laid out in rows of 1, 2, 3, … The last number of row n is the triangular number (n+1)(n+2)/2.',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'start at 1') : k === 0 ? E(get(T, n - 1, n - 1) + 1n, [[n - 1, n - 1]], `${get(T, n - 1, n - 1)} + 1 = ${get(T, n - 1, n - 1) + 1n}`) : E(get(T, n, k - 1) + 1n, [[n, k - 1]], `${get(T, n, k - 1)} + 1 = ${get(T, n, k - 1) + 1n}`)),
  },
  lucas: {
    name: 'Lucas triangle', rule: 'L(n, k) = L(n−1, k−1) + L(n−1, k), with 1 down the left edge and 2 down the right',
    about: 'Pascal’s rule started from 2 instead of 1 on one side: L(n, k) = C(n, k) + C(n−1, k−1). Its shallow diagonals give the Lucas numbers.',
    make: (T, n, k) => (n === 0 ? E(2n, [], 'the top: 2') : k === 0 ? E(1n, [], 'left edge: 1') : k === n ? E(2n, [], 'right edge: 2') : lin(T, [[1, n - 1, k - 1], [1, n - 1, k]])),
    sums: 'lucasSum', diag: 'lucas',
  },
  bell: {
    name: 'Bell triangle', rule: 'each row starts with the last entry of the row above; then each entry = its left neighbour + the entry above that neighbour',
    about: 'Aitken’s array. Both edges carry the Bell numbers 1, 1, 2, 5, 15, 52, …: the number of ways to split a set of n things into groups.',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : k === 0 ? E(get(T, n - 1, n - 1), [[n - 1, n - 1]], `copy the last entry of the row above: ${get(T, n - 1, n - 1)}`) : lin(T, [[1, n, k - 1], [1, n - 1, k - 1]])),
  },
  stirling1: {
    name: 'Stirling numbers, first kind', rule: 'c(n, k) = (n−1)·c(n−1, k) + c(n−1, k−1)',
    about: 'c(n, k) counts the ways to arrange n people around k round tables (permutations of n with k cycles).',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : k === 0 ? E(0n, [], 'no tables for n > 0 people: 0') : lin(T, [[n - 1, n - 1, k], [1, n - 1, k - 1]])),
    sums: 'fact',
  },
  stirling2: {
    name: 'Stirling numbers, second kind', rule: 'S(n, k) = k·S(n−1, k) + S(n−1, k−1)',
    about: 'S(n, k) counts the ways to split n things into k non-empty groups (clustering n points into exactly k unlabelled clusters).',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : k === 0 ? E(0n, [], 'no groups for n > 0 things: 0') : lin(T, [[k, n - 1, k], [1, n - 1, k - 1]])),
    sums: 'bell',
  },
  lah: {
    name: 'Lah numbers', rule: 'L(n, k) = (n−1+k)·L(n−1, k) + L(n−1, k−1)',
    about: 'L(n, k) counts the ways to split n things into k non-empty ordered lists; L(n, k) = C(n−1, k−1)·n!/k!.',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : k === 0 ? E(0n, [], 'no lists for n > 0 things: 0') : lin(T, [[n - 1 + k, n - 1, k], [1, n - 1, k - 1]])),
  },
  catalan: {
    name: "Catalan's triangle", rule: 'T(n, k) = T(n, k−1) + T(n−1, k), with 1 down the left edge',
    about: 'T(n, k) counts the ways to count n votes for A and k for B so that A is never behind. The right edge is the Catalan numbers 1, 1, 2, 5, 14, 42, …',
    make: (T, n, k) => (k === 0 ? E(1n, [], 'left edge: 1') : k === n ? lin(T, [[1, n, k - 1]], 'only the left neighbour') : lin(T, [[1, n, k - 1], [1, n - 1, k]])),
  },
  narayana: {
    name: 'Narayana numbers', rule: 'N(n, k) = C(n+1, k)·C(n+1, k+1) / (n+1)',
    about: 'N(n, k) counts the ways to write n+1 pairs of brackets correctly with exactly k+1 innermost pairs "()". Each row adds up to a Catalan number.',
    make(T, n, k) { const a = choose(n + 1, k), b = choose(n + 1, k + 1), v = a * b / B(n + 1); return E(v, [], `C(${n + 1}, ${k})·C(${n + 1}, ${k + 1}) / ${n + 1} = ${a}·${b} / ${n + 1} = ${v}`); },
    sums: 'catalan',
  },
  motzkin: {
    name: 'Motzkin triangle', rule: 'M(n, k) = M(n−1, k−1) + M(n−1, k) + M(n−1, k+1)',
    about: 'M(n, k) counts paths of n steps up, down or flat that never go below 0 and end at height k. The left edge is the Motzkin numbers 1, 1, 2, 4, 9, 21, …',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : lin(T, [[1, n - 1, k - 1], [1, n - 1, k], [1, n - 1, k + 1]].filter(([, a, b]) => b >= 0 && b <= a))),
  },
  delannoy: {
    name: 'Delannoy triangle', rule: 'D(n, k) = D(n−1, k−1) + D(n−1, k) + D(n−2, k−1), with 1 down both edges',
    about: 'D(n, k) counts the routes from one corner of a (n−k) by k grid to the other using steps east, north and north-east.',
    make: (T, n, k) => (k === 0 || k === n ? E(1n, [], 'an edge: 1') : lin(T, [[1, n - 1, k - 1], [1, n - 1, k], [1, n - 2, k - 1]])),
    sums: 'pell',
  },
  eulerian: {
    name: 'Eulerian numbers', rule: 'A(n, k) = (k+1)·A(n−1, k) + (n−k)·A(n−1, k−1)', len: n => Math.max(1, n),
    about: 'A(n, k) counts the orderings of 1…n with exactly k places where the next number is bigger (ascents).',
    make: (T, n, k) => (n <= 1 ? E(1n, [], 'the top: 1') : lin(T, [[k + 1, n - 1, k], [n - k, n - 1, k - 1]].filter(([, a, b]) => b >= 0 && b < Math.max(1, a)))),
    sums: 'fact',
  },
  leibniz: {
    name: 'Leibniz harmonic triangle', rule: '1/L(n, k) = 1/L(n−1, k−1) − 1/L(n, k−1), with n+1 down the left edge (entries are the denominators)',
    about: 'Each fraction 1/L is the sum of the two fractions below it, the mirror image of Pascal’s rule; L(n, k) = (n+1)·C(n, k).',
    make(T, n, k) {
      if (k === 0) return E(B(n + 1), [], `left edge: 1/${n + 1}`);
      const a = get(T, n - 1, k - 1), b = get(T, n, k - 1), v = a * b / (b - a);
      return E(v, [[n - 1, k - 1], [n, k - 1]], `1/${a} − 1/${b} = 1/${v}`);
    },
  },
  secondOrder: {
    name: 'Second-order Eulerian numbers', rule: '⟨⟨n, k⟩⟩ = (k+1)·⟨⟨n−1, k⟩⟩ + (2n−1−k)·⟨⟨n−1, k−1⟩⟩', len: n => Math.max(1, n),
    about: 'They count arrangements of 1, 1, 2, 2, …, n, n in which everything between the two copies of m is bigger than m, by their ascents. Row n adds up to 1·3·5·…·(2n−1).',
    make: (T, n, k) => (n <= 1 ? E(1n, [], 'the top: 1') : lin(T, [[k + 1, n - 1, k], [2 * n - 1 - k, n - 1, k - 1]].filter(([, a, b]) => b >= 0 && b < Math.max(1, a)))),
    sums: 'dfact',
  },
  worpitzky: {
    name: 'Worpitzky triangle', rule: 'W(n, k) = (k+1)·W(n−1, k) + k·W(n−1, k−1)',
    about: 'W(n, k) = k!·S(n+1, k+1): the ways to split n+1 things into k+1 groups and then place the groups round a circle.',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : lin(T, [[k + 1, n - 1, k], [k, n - 1, k - 1]].filter(([c, a, b]) => c !== 0 && b >= 0 && b <= a))),
  },
  hosoya: {
    name: "Hosoya's triangle", rule: 'H(n, k) = H(n−1, k) + H(n−2, k), or along the other side H(n−1, k−1) + H(n−2, k−2)',
    about: 'H(n, k) = F(k+1)·F(n−k+1), a product of two Fibonacci numbers: the ways to tile a strip of length n with squares and dominoes that has a seam at position k.',
    make(T, n, k) {
      if (n < 2) return E(1n, [], 'the top rows: 1');
      if (k <= n - 2) return lin(T, [[1, n - 1, k], [1, n - 2, k]]);
      if (k >= 2) return lin(T, [[1, n - 1, k - 1], [1, n - 2, k - 2]]);
      return E(1n, [], 'F(2)·F(2) = 1');
    },
  },
  tribonacci: {
    name: 'Tribonacci triangle', rule: 'T(n, k) = T(n−1, k−1) + T(n−2, k−1) + T(n−3, k−1)',
    about: 'T(n, k) counts the ways to write n as an ordered sum of k parts, each 1, 2 or 3. Each row adds up to a tribonacci number 1, 1, 2, 4, 7, 13, 24, …',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1 (the empty sum)') : k === 0 ? E(0n, [], 'n > 0 needs at least one part: 0') : lin(T, [[1, n - 1, k - 1], [1, n - 2, k - 1], [1, n - 3, k - 1]].filter(([, a, b]) => a >= 0 && b <= a))),
    sums: 'trib',
  },
  pell: {
    name: 'Pell triangle', rule: 'P(n, k) = 2·P(n−1, k) + P(n−1, k−1), with 1 at the top',
    about: 'The coefficients of (2 + x)ⁿ: P(n, k) = C(n, k)·2ⁿ⁻ᵏ. Rows add up to 3ⁿ and the shallow diagonals give the Pell numbers 1, 2, 5, 12, 29, …',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : lin(T, [[2, n - 1, k], [1, n - 1, k - 1]].filter(([, a, b]) => b >= 0 && b <= a))),
    sums: 'pow3', diag: 'pell',
  },
  lozanic: {
    name: "Lozanić's triangle", rule: 'T(n, k) = (C(n, k) + p(n, k)) / 2, where p counts the palindromes',
    about: 'T(n, k) counts strings of n beads with k black ones when a string and its reverse count once. Lozanić met it counting molecules (paraffins).',
    make(T, n, k) {
      const c = choose(n, k), p = n % 2 === 0 && k % 2 === 1 ? 0n : choose(Math.floor(n / 2), Math.floor(k / 2)), v = (c + p) / 2n;
      return E(v, [], `(C(${n}, ${k}) + palindromes) / 2 = (${c} + ${p}) / 2 = ${v}`);
    },
  },
  walks: {
    name: 'Random-walk triangle', rule: 'W(n, k) = W(n−1, k−1) + W(n−1, k+1), counting k = −1 as k = 1',
    about: 'W(n, k) counts the walks of n steps of +1 or −1 that end at height k: C(n, (n+k)/2), and 0 when n and k differ in parity. Divide by 2ⁿ for the chance a random walk ends there.',
    make(T, n, k) {
      if (n === 0) return E(k === 0 ? 1n : 0n, [], k === 0 ? 'the top: 1' : '0');
      if (k === 0 && n === 1) return E(0n, [], 'one step cannot end at 0: 0');
      if (k === 0) { const x = get(T, n - 1, 1); return E(2n * x, [[n - 1, 1]], `from −1 or from +1: ${x} + ${x} = ${2n * x}`); }
      return lin(T, [[1, n - 1, k - 1], [1, n - 1, k + 1]].filter(([, a, b]) => b <= a));
    },
  },
  entringer: {
    name: 'Entringer numbers', rule: 'each row starts with the last entry of the row above; then E(n, k) = E(n, k−1) + E(n−1, n−k)',
    about: 'The boustrophedon (ox-plough) array: read each row the opposite way to the last. Entry (n, k) counts the zigzag orderings of 1…n+3 (down, up, down, …) that start with k+2; the right edge gives the Euler zigzag numbers 1, 2, 5, 16, 61, …',
    make: (T, n, k) => (n === 0 ? E(1n, [], 'the top: 1') : k === 0 ? E(get(T, n - 1, n - 1), [[n - 1, n - 1]], `copy the last entry of the row above: ${get(T, n - 1, n - 1)}`) : lin(T, [[1, n, k - 1], [1, n - 1, n - k]])),
  },
};
export const IDS = Object.keys(TRIANGLES);

/** Famous sequences, each from its own formula or recurrence (not from any triangle), first N terms as BigInt. */
const rec = (N, init, step) => { const a = init.slice(0, N); while (a.length < N) a.push(step(a)); return a; };
export const SEQ = {
  pow2: { name: 'the powers of 2, 2ⁿ', f: N => Array.from({ length: N }, (_, n) => 2n ** B(n)) },
  pow3: { name: 'the powers of 3, 3ⁿ', f: N => Array.from({ length: N }, (_, n) => 3n ** B(n)) },
  fib: { name: 'the Fibonacci numbers 1, 1, 2, 3, 5, …', f: N => rec(N, [1n, 1n], a => a[a.length - 1] + a[a.length - 2]) },
  lucas: { name: 'the Lucas numbers 2, 1, 3, 4, 7, …', f: N => rec(N, [2n, 1n], a => a[a.length - 1] + a[a.length - 2]) },
  lucasSum: { name: '2, then 3·2ⁿ⁻¹', f: N => Array.from({ length: N }, (_, n) => (n === 0 ? 2n : 3n * 2n ** B(n - 1))) },
  fact: { name: 'the factorials n!', f: N => Array.from({ length: N }, (_, n) => fact(n)) },
  dfact: { name: 'the double factorials 1·3·5·…·(2n−1)', f: N => Array.from({ length: N }, (_, n) => { let p = 1n; for (let i = 1; i < 2 * n; i += 2) p *= B(i); return p; }) },
  catalan: { name: 'the Catalan numbers 1, 2, 5, 14, 42, …', f: N => Array.from({ length: N }, (_, n) => choose(2 * n + 2, n + 1) / B(n + 2)) },
  pell: { name: 'the Pell numbers 1, 2, 5, 12, 29, …', f: N => rec(N, [1n, 2n], a => 2n * a[a.length - 1] + a[a.length - 2]) },
  trib: { name: 'the tribonacci numbers 1, 1, 2, 4, 7, …', f: N => rec(N, [1n, 1n, 2n], a => a[a.length - 1] + a[a.length - 2] + a[a.length - 3]) },
  bell: { name: 'the Bell numbers 1, 1, 2, 5, 15, …', f: N => { const out = [1n]; let row = [1n]; while (out.length < N) { const nx = [row[row.length - 1]]; for (const v of row) nx.push(nx[nx.length - 1] + v); row = nx; out.push(row[0]); } return out; } },
};
export const rowLen = (id, n) => (TRIANGLES[id].len ? TRIANGLES[id].len(n) : n + 1);

/** Build rows 0 … rows−1. Returns T[n][k] = { v (BigInt), from: [[n, k]…], how }. */
export function build(id, rows) {
  const t = TRIANGLES[id], T = [];
  for (let n = 0; n < rows; n++) { T.push([]); for (let k = 0; k < rowLen(id, n); k++) T[n].push(t.make(T, n, k)); }
  return T;
}
export const values = (id, rows) => build(id, rows).map(r => r.map(e => e.v));
export const rowSums = T => T.map(r => r.reduce((s, e) => s + e.v, 0n));
/** Shallow diagonal d: entries (d, 0), (d−1, 1), (d−2, 2), … while they exist. */
export function shallow(T, d) { const out = []; for (let k = 0; d - k >= 0; k++) { const r = T[d - k]; if (r && k < r.length) out.push([d - k, k]); } return out; }
/** Pascal's hockey stick: C(n, k) = C(k−1, k−1) + C(k, k−1) + … + C(n−1, k−1). Returns the cells of the stick. */
export const hockey = (n, k) => (k < 1 || k > n ? [] : Array.from({ length: n - k + 1 }, (_, i) => [k - 1 + i, k - 1]));
export { choose, fact, fibs };
