// Finding texts that are nearly the same, two ways: letter by letter (edit distance) and by fingerprint (MinHash, cut into bands).
// No page code here, so node can test it (qa/aie/t-copies.mjs, against nltk, Python sets and a rewrite with the same hash functions).

/* ---------- letter by letter ---------- */
export const letters = text => Array.from(text);
/** The table of edit distances: at(i, j) = the fewest letters to change, drop or add to turn the first i letters of a into the first j of b. */
export function editTable(a, b) {
  const A = letters(a), B = letters(b), w = B.length + 1, D = new Int32Array((A.length + 1) * w);
  for (let j = 0; j < w; j++) D[j] = j;
  for (let i = 1; i <= A.length; i++) { D[i * w] = i; for (let j = 1; j < w; j++) D[i * w + j] = Math.min(D[(i - 1) * w + j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1), D[(i - 1) * w + j] + 1, D[i * w + j - 1] + 1); }
  return { a: A, b: B, at: (i, j) => D[i * w + j], distance: D[D.length - 1] };
}
/** The ways into one square: { keep (or change), drop, add }, each with what it costs in all; null where there is none. */
export function waysInto(T, i, j) {
  return { same: i > 0 && j > 0 && T.a[i - 1] === T.b[j - 1], across: i && j ? T.at(i - 1, j - 1) + (T.a[i - 1] === T.b[j - 1] ? 0 : 1) : null, drop: i ? T.at(i - 1, j) + 1 : null, add: j ? T.at(i, j - 1) + 1 : null };
}
/** One shortest way through the table, from the first letter to the last: [{ op: 'keep' | 'change' | 'drop' | 'add', i, j, from, to }], (i, j) being the
    square it arrives in. Where several ways are equally short, going back it prefers keeping or changing, then dropping, then adding. */
export function wayBack(T) {
  const out = []; let i = T.a.length, j = T.b.length;
  while (i || j) {
    const w = waysInto(T, i, j), d = T.at(i, j);
    if (w.across === d) { out.push({ op: w.same ? 'keep' : 'change', i, j, from: T.a[i - 1], to: T.b[j - 1] }); i--; j--; } else if (w.drop === d) { out.push({ op: 'drop', i, j, from: T.a[i - 1], to: '' }); i--; } else { out.push({ op: 'add', i, j, from: '', to: T.b[j - 1] }); j--; }
  }
  return out.reverse();
}
/** How many different shortest ways there are through the table. */
export function countWays(T) {
  const w = T.b.length + 1, N = new Float64Array((T.a.length + 1) * w);
  for (let i = 0; i <= T.a.length; i++) for (let j = 0; j < w; j++) { if (!i && !j) { N[0] = 1; continue; } const v = waysInto(T, i, j), d = T.at(i, j); N[i * w + j] = (v.across === d ? N[(i - 1) * w + j - 1] : 0) + (v.drop === d ? N[(i - 1) * w + j] : 0) + (v.add === d ? N[i * w + j - 1] : 0); }
  return N[N.length - 1];
}

/* ---------- pieces ---------- */
const GOOD = /[\p{L}\p{M}\p{N}]/u;
/** Small letters, everything that is no letter or digit turned into one space. Returns { text, at }: at[i] = where letter i of the clean text stands in the original. */
export function clean(text) {
  const out = [], at = []; let n = 0;
  for (const c of text) { if (GOOD.test(c)) for (const l of c.toLowerCase()) { out.push(l); at.push(n); } else if (out.length && out[out.length - 1] !== ' ') { out.push(' '); at.push(n); } n += c.length; }
  if (out[out.length - 1] === ' ') { out.pop(); at.pop(); }
  return { letters: out, at };
}
/** Every run of k letters of the clean text: { set: each different piece once, places: piece at every place }. A text shorter than k is one piece. */
export function pieces(text, k) {
  const c = clean(text), places = []; if (c.letters.length) for (let i = 0; i <= Math.max(0, c.letters.length - k); i++) places.push(c.letters.slice(i, i + k).join(''));
  return { set: new Set(places), places, clean: c, k };
}
/** The true overlap (Jaccard): pieces in both ÷ pieces in either. Two texts without a piece have none. */
export function overlap(A, B) { let both = 0; for (const p of A) if (B.has(p)) both++; const all = A.size + B.size - both; return { both, all, share: all ? both / all : 0 }; }
/** The stretches of a text, as [from, to, shared]: shared letters lie in at least one piece that the other text has too. */
export function stretches(text, P, other) {
  const on = new Uint8Array(text.length).fill(2), { letters: L, at } = P.clean, hit = new Uint8Array(L.length);
  P.places.forEach((p, i) => { if (other.has(p)) for (let j = i; j < Math.min(i + P.k, L.length); j++) hit[j] = 1; });
  L.forEach((c, i) => { if (c !== ' ') on[at[i]] = hit[i]; });
  const out = []; let last = 1; for (let i = 0; i < text.length; i++) { const v = on[i] === 2 ? last : on[i]; if (out.length && out[out.length - 1][2] === !!v) out[out.length - 1][1] = i + 1; else out.push([i, i + 1, !!v]); last = v; }
  return out;
}

/* ---------- tickets and fingerprints ---------- */
const utf8 = new TextEncoder();
/** Stirs a 32-bit number until nothing of its order is left (the last step of MurmurHash3). No two numbers come out the same. */
export function stir(x) { x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return (x ^ (x >>> 16)) >>> 0; }
/** A piece as a 32-bit number (FNV-1a over its bytes, stirred). */
export function numberOf(piece) { let h = 0x811c9dc5; for (const b of utf8.encode(piece)) h = Math.imul(h ^ b, 0x01000193); return stir(h); }
/** One starting number for each of n lotteries. */
export const lotteries = (n, seed = 1) => Uint32Array.from({ length: n }, (_, i) => stir(stir(seed) + Math.imul(i + 1, 0x9e3779b9)));
/** The ticket a piece (as a number) draws in the lottery that starts with s: from 0 to 4,294,967,295. */
export const ticket = (x, s) => stir(stir(x ^ s) + s);
export const TOP = 4294967296, NONE = TOP - 1;
/** For every lottery the lowest ticket any piece of the text draws. */
export function fingerprint(numbers, L) {
  const F = new Uint32Array(L.length).fill(NONE);
  for (let i = 0; i < L.length; i++) { const s = L[i]; let low = NONE; for (let j = 0; j < numbers.length; j++) { const t = ticket(numbers[j], s); if (t < low) low = t; } F[i] = low; }
  return F;
}
export const numbersOf = set => Uint32Array.from(set, numberOf);
/** How many of the first n numbers of two fingerprints are equal. */
export function equal(F, G, n = F.length) { let e = 0; for (let i = 0; i < n; i++) if (F[i] === G[i]) e++; return e; }

/* ---------- bands ---------- */
/** The chance that two texts with this overlap share at least one whole band. */
export const chance = (share, rows, bands) => 1 - (1 - share ** rows) ** bands;
/** The bands in which two fingerprints agree in every number. */
export function sharedBands(F, G, rows, n = F.length) { const out = []; for (let b = 0; (b + 1) * rows <= n; b++) { let i = b * rows; const end = i + rows; while (i < end && F[i] === G[i]) i++; if (i === end) out.push(b); } return out; }
/** The boxes of one band: texts whose numbers in it are all equal lie in the same box. Returns the boxes as lists of texts, in order. */
export function boxes(prints, band, rows) {
  const m = new Map(); prints.forEach((F, t) => { const key = F.subarray(band * rows, (band + 1) * rows).join(); if (m.has(key)) m.get(key).push(t); else m.set(key, [t]); });
  return [...m.values()];
}
/** Every pair of texts that shares a box in some band: Map from pairKey(a, b, count) to the first band that found it. */
export const pairKey = (a, b, count) => a * count + b;
export function candidates(prints, rows, n) {
  const found = new Map(); for (let b = 0; (b + 1) * rows <= n; b++) for (const box of boxes(prints, b, rows)) for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) { const k = pairKey(box[i], box[j], prints.length); if (!found.has(k)) found.set(k, b); }
  return found;
}
/** The true overlap of every pair that shares a piece at all: Map from pairKey to { both, all, share }. Every other pair has 0. */
export function allOverlaps(sets) {
  const at = new Map(), both = new Map(), n = sets.length;
  sets.forEach((set, t) => { for (const p of set) { const l = at.get(p); if (l) { for (const u of l) { const k = pairKey(u, t, n); both.set(k, (both.get(k) || 0) + 1); } l.push(t); } else at.set(p, [t]); } });
  for (const [k, b] of both) { const all = sets[Math.floor(k / n)].size + sets[k % n].size - b; both.set(k, { both: b, all, share: b / all }); }
  return both;
}
