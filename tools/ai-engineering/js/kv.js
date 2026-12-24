// Two small attention layers, run in two ways: the whole text again for every new word, or one word at a time with the keys and values of the
// earlier words kept (a key-value cache). Every multiplication inside the layers is counted where it is done. No page code here, so node can
// test it (qa/aie/t-kv.mjs, against a rewrite in numpy). The learned numbers are in drinks.js.
//
//   for each layer:   q = x·Q,  k = x·K,  v = x·V            what this word looks for, what it can be found by, what it hands over
//                     score(i, j) = q_i · k_j ÷ √D − slope × (i − j)     for every word j up to i
//                     x_i = x_i + (Σ_j softmax(score_i)_j · v_j) · O
//   next word:        softmax(x · U)
import { D, LAYERS, WORDS, E, U, SLOPE, Q, K, V, O } from './drinks.js';
export { D, LAYERS, WORDS, SLOPE };

export const NAMES = WORDS.slice(0, 8), DRINKS = WORDS.slice(8, 16), DOES = 16, STOP = 17;
export const counted = { n: 0 };                                                     // multiplications inside the two layers, counted as they are done
const row = (M, i, w) => M.subarray(i * w, (i + 1) * w);
/** One word's numbers times a table of D by D: D × D multiplications. */
function through(x, M) { const y = new Float64Array(D); for (let a = 0; a < D; a++) for (let b = 0; b < D; b++) y[b] += x[a] * M[a * D + b]; counted.n += D * D; return y; }
/** How well a query fits a key: D multiplications. */
function dot(a, b) { let s = 0; for (let i = 0; i < D; i++) s += a[i] * b[i]; counted.n += D; return s; }
function softmax(s) { let top = -Infinity; for (const v of s) if (v > top) top = v; const e = s.map(v => Math.exp(v - top)), sum = e.reduce((a, v) => a + v, 0); return e.map(v => v / sum); }

/** What word i makes of the words it may look at: its query against their keys, the weights, and the mix of their values. from: the first word it still sees. */
function look(q, i, Ks, Vs, l, from) {
  const score = []; for (let j = from; j <= i; j++) score.push(dot(q, Ks[j]) / Math.sqrt(D) - SLOPE[l] * (i - j));
  const weight = softmax(score), mix = new Float64Array(D);
  weight.forEach((w, c) => { const v = Vs[from + c]; for (let b = 0; b < D; b++) mix[b] += w * v[b]; counted.n += D; });
  return { from, score, weight, out: through(mix, O[l]) };
}
const start = id => Float64Array.from(row(E, id, D)), add = (x, y) => x.map((v, i) => v + y[i]), first = (i, keep) => Math.max(0, i - keep + 1);

/** The plain way: the whole text goes through both layers, every word's q, k and v and the whole table included. Returns { x, layers: [{ q, k, v, rows }] }. */
export function whole(ids, keep = Infinity) {
  let x = ids.map(start); const layers = [];
  for (let l = 0; l < LAYERS; l++) {
    const q = x.map(r => through(r, Q[l])), k = x.map(r => through(r, K[l])), v = x.map(r => through(r, V[l])), rows = q.map((r, i) => look(r, i, k, v, l, first(i, keep)));
    layers.push({ q, k, v, rows }); x = x.map((r, i) => add(r, rows[i].out));
  }
  return { ids: ids.slice(), x, layers };
}

/** An empty cache. ids: the words it knows; for each layer the keys and values of those words; rows and x are remembered for the picture only, nothing reads them. */
export const empty = (keep = Infinity) => ({ keep, ids: [], x: [], layers: Array.from({ length: LAYERS }, () => ({ q: [], k: [], v: [], rows: [] })) });
/** One more word with a cache: its own q, k and v, one row of the table, and its key and value go into the cache. keep: how many words it holds; older ones are thrown away. */
export function next(C, id) {
  let x = start(id); const i = C.ids.length, from = first(i, C.keep); C.ids.push(id);
  C.layers.forEach((L, l) => { const q = through(x, Q[l]); L.k[i] = through(x, K[l]); L.v[i] = through(x, V[l]); L.q[i] = q; if (from) L.k[from - 1] = L.v[from - 1] = null; L.rows[i] = look(q, i, L.k, L.v, l, from); x = add(x, L.rows[i].out); });
  C.x[i] = x; return C;
}
/** Make a cache fit another text: keep what belongs to the words both begin with, and work out the rest. Returns how many words had to be worked out
    (one at least: the last word's result is not in the cache). A cache that has thrown words away can only go on from its end. */
export function follow(C, ids) {
  let same = 0; while (same < C.ids.length && same < ids.length && C.ids[same] === ids[same]) same++;
  same = Math.min(same, ids.length - 1); if (same < C.ids.length && C.ids.length > C.keep) same = 0;
  C.ids.length = C.x.length = Math.max(0, same); for (const L of C.layers) for (const k of ['q', 'k', 'v', 'rows']) L[k].length = Math.max(0, same);
  const fresh = ids.slice(Math.max(0, same)); fresh.forEach(id => next(C, id)); return fresh.length;
}

/** The chance of every word to come next, from the last word's numbers. (Not counted: it is the same work both ways.) */
export function chances(x) { const s = WORDS.map((_, w) => { let t = 0; for (let a = 0; a < D; a++) t += x[a] * U[a * WORDS.length + w]; return t; }); return softmax(s); }
/** Which word a number u between 0 and 1 falls on, after words under a tenth of the best one's chance are left out. */
export function choose(p, u) {
  const top = Math.max(...p), left = p.map((v, w) => [w, v]).filter(([, v]) => v >= top / 10), sum = left.reduce((s, [, v]) => s + v, 0); let run = 0;
  for (const [w, v] of left) { run += v / sum; if (u < run) return w; } return left[left.length - 1][0];
}

/* ---------- the same counts as formulas, for one layer (the page draws its curve with them, and the test holds them against `counted`) ---------- */
export const EACH = 4 * D * D, LOOK = 2 * D;                                          // a word through Q, K, V and O; one look: a score and its share of the mix
export const looks = (n, keep = Infinity) => (n <= keep ? n * (n + 1) / 2 : keep * (keep + 1) / 2 + (n - keep) * keep);   // cells of the table for n words
export const wholeWork = n => LAYERS * (n * EACH + looks(n) * LOOK);                   // the whole text once
export const wordWork = (n, keep = Infinity) => LAYERS * (EACH + Math.min(n, keep) * LOOK);   // the n-th word with a cache
/** Both ways summed over a text written word by word: [without, with]. */
export function pile(n, keep = Infinity) { let a = 0, b = 0; for (let m = 1; m <= n; m++) { a += wholeWork(m); b += wordWork(m, keep); } return [a, b]; }

/** The numbers a cache holds: a key and a value for every word it keeps, in every layer. */
export const held = (n, keep = Infinity) => 2 * LAYERS * Math.min(n, keep) * D;
/** The size in bytes of a real model's cache. shared: how many heads use one set of keys and values; keep: the words it holds at most; many: conversations at once. */
export function cacheSize({ layers, heads, width, shared = 1, words, bytes, many = 1, keep = Infinity }) {
  const sets = heads / shared, size = width / heads, perWord = 2 * layers * sets * size, kept = Math.min(words, keep);
  return { sets, size, perWord, kept, one: perWord * bytes * kept, all: perWord * bytes * kept * many };
}

/* ---------- a made-up text: every person always drinks the same ---------- */
export function madeUp(r, sentences, people = 8) {
  const who = r.shuffle([...NAMES.keys()]).slice(0, people), likes = who.map(() => 8 + r.int(8)), ids = [];
  for (let s = 0; s < sentences; s++) { const p = r.int(people); ids.push(who[p], DOES, likes[p], STOP); } return ids;
}
/** How often the model names the right drink when a person comes back, by how many words ago the drink was last said. keep: the words it still sees.
    Returns { hits, asked, by: Map(distance → [hits, asked]) }. */
export function remembers(texts, keep = Infinity) {
  let hits = 0, asked = 0; const by = new Map();
  for (const ids of texts) { const C = empty(keep); ids.forEach((id, i) => { next(C, id); if (id !== DOES) return; let j = i - 2; while (j >= 0 && ids[j] !== ids[i - 1]) j--; if (j < 0) return; const p = chances(C.x[i]), hit = p.indexOf(Math.max(...p)) === ids[j + 2], far = i - j - 2, b = by.get(far) || by.set(far, [0, 0]).get(far); b[1]++; asked++; if (hit) { b[0]++; hits++; } }); }
  return { hits, asked, by };
}
