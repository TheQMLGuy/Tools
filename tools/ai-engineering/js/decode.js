// Choosing the next word from a list of chances: temperature, top-k and top-p, writing with them, and looking ahead with a beam. The chances
// come from the counting model in ngram.js. No page code here (tested in qa/aie/t-decode.mjs against numpy and plain enumeration).
import { OTHER, lookUp, guesses } from './ngram.js';

/** The chances of every word it can write after `before`, best first, adding up to 1: [{ w, p }]. The share of "any other word" is spread over the rest.
    cache: a Map that remembers lists already worked out, one for each beginning. */
export function chances(M, before, memory, how, cache = null) {
  const key = before.slice(Math.max(0, before.length - memory)).join(' '); let list = cache && cache.get(key); if (list) return list;
  const all = guesses(M, lookUp(M, before, memory, how)).filter(g => g.w !== OTHER), sum = all.reduce((s, g) => s + g.p, 0);
  list = all.map(g => ({ w: g.w, p: g.p / sum })); if (cache) cache.set(key, list); return list;
}

/** Turn the three dials, in this order: temperature, then top-k, then top-p. list: [{ w, p }], best first.
    Each chance p becomes p to the power 1/T, and all are scaled to add up to 1 again (T = 0: everything on the first word). top-k keeps the first k words;
    top-p keeps words from the top until their chances reach P. What is left is scaled up to 1.
    Returns [{ w, p: before, t: after the temperature, q: in the end, cut: '' | 'k' | 'p' }]. */
export function reshape(list, { T = 1, k = Infinity, P = 1 } = {}) {
  if (!list.length) return [];
  const top = list[0].p, raw = list.map((g, i) => (T === 0 ? (i ? 0 : 1) : Math.exp(Math.log(g.p / top) / T))), sum = raw.reduce((s, v) => s + v, 0), out = list.map((g, i) => ({ w: g.w, p: g.p, t: raw[i] / sum, q: 0, cut: i >= k ? 'k' : '' }));
  const inK = out.reduce((s, g) => s + (g.cut ? 0 : g.t), 0); let run = 0; for (const g of out) if (!g.cut) { if (run / inK >= P - 1e-12) g.cut = 'p'; run += g.t; }
  const kept = out.reduce((s, g) => s + (g.cut ? 0 : g.t), 0); for (const g of out) g.q = g.cut ? 0 : g.t / kept; return out;
}
/** Which word a number u between 0 and 1 falls on, when the final chances are laid end to end. Returns { ...word, lo, hi }. */
export function pick(shaped, u) { let lo = 0, last = null; for (const g of shaped) { if (!g.q) continue; last = { ...g, lo, hi: lo + g.q }; if (u < lo + g.q) return last; lo += g.q; } return last; }
/** Write n words after `start`. next(): the next random number. Returns [{ w, p, q, u, lo, hi, kept }] (kept: how many words were left to choose from). */
export function writeWith(M, start, n, dials, next, { memory = 2, how = 'shorter', cache = null } = {}) {
  const all = start.slice(), out = []; for (let i = 0; i < n; i++) { const s = reshape(chances(M, all, memory, how, cache), dials); if (!s.length) break; const u = next(), g = pick(s, u); out.push({ ...g, u, kept: s.filter(x => !x.cut && x.q > 0).length }); all.push(g.w); } return out;
}

/** Look `depth` words ahead and keep only the `width` best beginnings after every word (width 1 is the greedy choice).
    Returns the levels: [[{ words, w, p: chance of the last word, total: chance of all of them, from: index in the level before, keep }]], every beginning that
    was weighed, best first, those with keep going on. */
export function beam(M, start, depth, width, { memory = 2, how = 'shorter', cache = null } = {}) {
  const levels = [[{ words: [], w: null, p: 1, total: 1, from: -1, keep: true }]];
  for (let d = 0; d < depth; d++) {
    const now = []; levels[d].forEach((b, i) => { if (b.keep) chances(M, [...start, ...b.words], memory, how, cache).forEach(g => now.push({ words: [...b.words, g.w], w: g.w, p: g.p, total: b.total * g.p, from: i, keep: false })); });
    now.sort((a, b) => b.total - a.total); now.forEach((x, i) => { x.keep = i < width; }); levels.push(now);
  }
  return levels;
}
/** The likeliest `depth` words of all, found by going through every beginning that can still win: { words, total }. */
export function likeliest(M, start, depth, { memory = 2, how = 'shorter', cache = null } = {}) {
  let best = { words: [], total: 0 };
  const go = (words, total) => { if (words.length === depth) { if (total > best.total) best = { words, total }; return; } for (const g of chances(M, [...start, ...words], memory, how, cache)) { if (total * g.p <= best.total) break; go([...words, g.w], total * g.p); } };
  go([], 1); return best;
}

/** Which words of a text stand in a stretch of `run` words or more that the text itself had already said, and which stand beside a word they never stood beside in
    what the model read: { again: [bool], odd: [bool] }. `from`: the first word that counts (the ones before were given). */
export function judge(M, words, from, run = 4) {
  const again = words.map(() => false), odd = words.map((w, i) => i >= from && i > 0 && !(M.after.get(words[i - 1])?.next.has(w))), said = new Set();
  for (let i = run - 1; i < words.length; i++) { const key = words.slice(i - run + 1, i + 1).join(' '); if (said.has(key)) for (let k = i - run + 1; k <= i; k++) again[k] = k >= from; said.add(key); }
  return { again, odd };
}
