// Speculative decoding: a small model guesses a few words ahead, the large one looks at all of them in one run, and a rule decides which guesses
// stay. The rule is made so that the text has exactly the chances of the large model writing alone. Both models are counting models (ngram.js).
// No page code here, so node can test it (qa/aie/t-speculate.mjs, against exact fractions and plain enumeration in Python).
//
//   a guess w, drawn with the small model's chance q(w), stays with chance  min(1, p(w) ÷ q(w)),  p being the large model's chance
//   the first guess that is refused is replaced by a draw from what is left over:  max(0, p − q), scaled to add up to 1
//   if every guess stays, the large model has looked one place further anyway, and one more word is drawn from its p there
import { chances } from './decode.js';

/** A model as a function from the words before to its chances: { list: [{ w, p }] best first, at: Map(word → chance) }. Lists are remembered. */
export function reader(M, memory, how = 'shorter') {
  const lists = new Map(), maps = new Map(), cut = before => before.slice(Math.max(0, before.length - memory));
  return before => { const b = cut(before), key = b.join(' '); let r = maps.get(key); if (!r) { const list = chances(M, b, memory, how, lists); maps.set(key, r = { list, at: new Map(list.map(g => [g.w, g.p])) }); } return r; };
}
/** The word on which u falls when [{ w, p }] is laid end to end (p adding up to `sum`): { w, p, lo, hi } as shares of 1. */
export function draw(list, u, sum = 1) { let lo = 0, last = null; for (const g of list) { if (!(g.p > 0)) continue; const p = g.p / sum; last = { w: g.w, p, lo, hi: lo + p }; if (u < lo + p) return last; lo += p; } return last; }

/** How often a guess stays at one place: the part both models give to the same words, Σ min(p, q). */
export const agree = (P, Q) => P.list.reduce((s, g) => s + Math.min(g.p, Q.at.get(g.w) || 0), 0);
/** What is left over for a replacement: [{ w, p: p − q where that is above 0 }], and its sum. rule 'whole': the shortcut that draws from the large model's whole list. */
export function leftOver(P, Q, rule = 'left') {
  const list = P.list.map(g => ({ w: g.w, p: rule === 'whole' ? g.p : Math.max(0, g.p - (Q.at.get(g.w) || 0)) })), sum = list.reduce((s, g) => s + g.p, 0); if (rule !== 'whole') list.sort((a, b) => b.p - a.p); return { list, sum };
}

/** One round after the words `before`. small, large: readers. k: how many words are guessed. next(): the next random number.
    Returns { before, guesses: [{ w, q, p, u: the draw, keep: p ÷ q or 1, v: the number held against it, ok }], used: guesses looked at, extra: { w, u, p, lo, hi, why: 'refused' | 'all' }, words }.
    Guesses after the first refusal are never judged (ok: null), for they were made to follow a word that is not there. */
export function round(small, large, before, k, next, rule = 'left') {
  const all = before.slice(), guesses = [];
  for (let i = 0; i < k; i++) { const u = next(), g = draw(small(all).list, u); guesses.push({ w: g.w, q: g.p, u, p: null, keep: null, v: null, ok: null }); all.push(g.w); }
  const words = []; let extra = null, used = 0;
  for (const g of guesses) {
    const here = [...before, ...words], P = large(here), Q = small(here); used++; g.p = P.at.get(g.w) || 0; g.keep = Math.min(1, g.p / g.q); g.v = next(); g.ok = g.v < g.keep;
    if (g.ok) { words.push(g.w); continue; }
    const L = leftOver(P, Q, rule), u = next(), d = draw(L.list, u, L.sum); extra = { ...d, u, why: 'refused' }; words.push(d.w); break;
  }
  if (!extra) { const u = next(), d = draw(large([...before, ...words]).list, u); extra = { ...d, u, why: 'all' }; words.push(d.w); }
  return { before: before.slice(), guesses, used, extra, words };
}
/** Write at least n words after `start`: { rounds, words (all of the last round included), runs of the large model, guessed: runs of the small one }. */
export function together(small, large, start, n, k, next, rule = 'left') {
  const words = [], rounds = []; while (words.length < n) { const r = round(small, large, [...start, ...words], k, next, rule); rounds.push(r); words.push(...r.words); }
  return { rounds, words, runs: rounds.length, guessed: k * rounds.length, kept: rounds.reduce((s, r) => s + r.guesses.filter(g => g.ok).length, 0) };
}
/** The large model alone: n words, one run each. */
export function alone(large, start, n, next) { const words = []; while (words.length < n) words.push(draw(large([...start, ...words]).list, next()).w); return words; }

/** A long text for measuring: at each of its n places the small model guesses the next word and the rule judges it. The word that stands there in the end (the guess, or what
    replaces it) has the large model's chance either way, so one text serves for every k. Returns whether the guess stayed at each place; go on with `state`. */
export function judged(small, large, start, n, next, state = { all: start.slice(), ok: [] }) {
  for (let i = 0; i < n; i++) { const Q = small(state.all), P = large(state.all), g = draw(Q.list, next()), stays = next() < Math.min(1, (P.at.get(g.w) || 0) / g.p), L = stays ? null : leftOver(P, Q); state.ok.push(stays); state.all.push(stays ? g.w : draw(L.list, next(), L.sum).w); if (state.all.length > 8) state.all.shift(); } return state;
}
/** Cut that text into rounds of k guesses: a round goes on to the first guess that did not stay, or one word past k that did. */
export function rounds(ok, k) { let i = 0, runs = 0; while (i < ok.length) { let j = 0; while (j < k && ok[i + j]) j++; i += j + 1; runs++; } return { words: i, runs, guessed: k * runs }; }

/** Time, counted in runs of the large model: one for every round, whatever the number of guesses, and `cost` for every guess of the small one. */
export const time = (runs, guessed, cost) => runs + cost * guessed;

/** The exact chances of all texts of n words after `start` under one model: Map(words joined by a space → chance). */
export function exact(model, start, n) { let now = new Map([['', 1]]); for (let i = 0; i < n; i++) { const out = new Map(); for (const [t, v] of now) { const b = t ? t.split(' ') : []; for (const g of model([...start, ...b]).list) out.set(t ? t + ' ' + g.w : g.w, v * g.p); } now = out; } return now; }
/** How many of k guesses stay on average after `start`, worked out over every way the guesses can go (depth by depth, ways under `least` left out). */
export function expected(small, large, start, k, least = 0) {
  let ways = [[[], 1]], sum = 0; const by = [];
  for (let i = 0; i < k; i++) { const on = new Map(); for (const [b, v] of ways) { const here = [...start, ...b], P = large(here), Q = small(here); for (const g of P.list) { const m = v * Math.min(g.p, Q.at.get(g.w) || 0); if (m > least) { const t = [...b, g.w].slice(-3), key = t.join(' '), o = on.get(key); if (o) o[1] += m; else on.set(key, [t, m]); } } } ways = [...on.values()]; const a = ways.reduce((s, [, v]) => s + v, 0); by.push(a); sum += a; }
  return { by, kept: sum, words: 1 + sum };
}
