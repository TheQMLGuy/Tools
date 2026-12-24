// A language model that only counts: for every word, and every two or three words in a row, which words came next and how often.
// No page code here, so node can test it (qa/aie/t-ngram.mjs, against nltk.lm). Used by language-model.js and decoding.js.
// A text is one stream of words in small letters; a full stop, comma, question or exclamation mark, colon or semicolon counts as a word too.

export const MAX = 3;                                   // the longest memory, in words
export const OTHER = '\u0000';                          // stands for any word the model never read
const WORD = /[\p{L}\p{M}\p{N}]+(?:[.,](?=\p{N})[\p{N}]+)*(?:['’-][\p{L}\p{M}\p{N}]+)*|[.,!?;:]/gu;
export const isMark = w => /^[.,!?;:]$/.test(w), ends = w => /^[.!?]$/.test(w);

/** The words of a text: [{ w: in small letters, seen: as it is written, from, to }]. */
export const read = text => [...text.matchAll(WORD)].map(m => ({ w: m[0].toLowerCase(), seen: m[0], from: m.index, to: m.index + m[0].length }));
export const wordsOf = text => read(text).map(t => t.w);

/** Cut a text in two: what the model reads, and the last fifth, kept aside to test it. The cut stands where a sentence begins; a text of one sentence is not cut. */
export function split(text) {
  const t = read(text), at = t.findIndex((x, i) => i >= 0.8 * t.length && i > 0 && ends(t[i - 1].w));
  return at < 0 ? [text, ''] : [text.slice(0, t[at].from), text.slice(t[at].from)];
}

/** Learn from a text by counting. Returns { words, vocab: [word], id: Map(word → its number, by first appearance), V,
    after: Map(words so far, joined by a space → { n, next: Map(word → times) }) for 0 to MAX words, places: the same key → where its next words stand }. */
export function learn(text) {
  const toks = read(text), words = toks.map(t => t.w), id = new Map(), after = new Map(), places = new Map();
  for (const w of words) if (!id.has(w)) id.set(w, id.size);
  for (let i = 0; i < words.length; i++) for (let k = 0; k <= MAX && k <= i; k++) {
    const key = words.slice(i - k, i).join(' '); let e = after.get(key);
    if (!e) { after.set(key, e = { n: 0, next: new Map() }); places.set(key, []); }
    e.n++; e.next.set(words[i], (e.next.get(words[i]) || 0) + 1); if (k) places.get(key).push(i);
  }
  if (!after.size) after.set('', { n: 0, next: new Map() });
  return { text, toks, words, vocab: [...id.keys()], id, V: id.size, after, places, face: faces(toks) };
}
/** How to write each word: its commonest spelling away from the start of a sentence ("Moon", "Karl"); small letters if it only stands at the start. */
function faces(toks) {
  const n = new Map(); toks.forEach((t, i) => { if (!i || ends(toks[i - 1].w)) return; const m = n.get(t.w) || n.set(t.w, new Map()).get(t.w); m.set(t.seen, (m.get(t.seen) || 0) + 1); });
  return new Map([...n].map(([w, m]) => [w, [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0]]));
}

/** What the model uses to guess the word after `before` (an array of words). how: 'counts' (only what it saw), 'one' (one added to every count)
    or 'shorter' (part of the belief goes to a shorter memory: Witten and Bell's rule, a share of kinds ÷ (times + kinds) at each length).
    Returns { ctx, n, kinds, levels: [{ k, ctx, n, kinds, next, share }], flat, silent }. share: the part of the belief that this length decides;
    flat: the part spread evenly over the V known words and "any other word". silent: it never saw ctx and has nothing to say. */
export function lookUp(M, before, memory, how) {
  const ctx = before.slice(Math.max(0, before.length - memory)), top = M.after.get(ctx.join(' ')), n = top ? top.n : 0, kinds = top ? top.next.size : 0;
  if (how === 'counts') return { how, ctx, n, kinds, levels: n ? [{ k: ctx.length, ctx, n, kinds, next: top.next, share: 1 }] : [], flat: 0, silent: !n };
  if (how === 'one') return { how, ctx, n, kinds, levels: n ? [{ k: ctx.length, ctx, n, kinds, next: top.next, share: n / (n + M.V + 1) }] : [], flat: (M.V + 1) / (n + M.V + 1), silent: !M.V };
  const levels = []; let left = 1;
  for (let k = ctx.length; k >= 0; k--) {
    const c = ctx.slice(ctx.length - k), e = M.after.get(c.join(' ')); if (!e || !e.n) continue;
    levels.push({ k, ctx: c, n: e.n, kinds: e.next.size, next: e.next, share: left * e.n / (e.n + e.next.size) }); left *= e.next.size / (e.n + e.next.size);
  }
  return { how, ctx, n, kinds, levels, flat: left, silent: !M.V };
}
/** The chance a look-up gives to one word, as its parts: one for each length of memory in L.levels, and the even part last. */
export const partsOf = (M, L, w) => [...L.levels.map(l => l.share * (l.next.get(w) || 0) / l.n), L.flat / (M.V + 1)];
export const chance = (M, L, w) => partsOf(M, L, M.id.has(w) ? w : OTHER).reduce((s, x) => s + x, 0);

/** Every word with a chance above 0, best first: [{ w, p, parts, count }] (count: how often it followed the whole memory). Level words keep the
    order in which the text first used them. The word OTHER, when it has a chance, stands last. */
export function guesses(M, L) {
  if (L.silent) return [];
  const of = w => { const parts = partsOf(M, L, w); return { w, p: parts.reduce((s, x) => s + x, 0), parts, count: L.n && L.levels[0].ctx.length === L.ctx.length ? L.levels[0].next.get(w) || 0 : 0 }; };
  const known = L.flat ? M.vocab : [...L.levels[0].next.keys()], list = known.map(of).sort((a, b) => (Math.abs(b.p - a.p) > 1e-12 * b.p ? b.p - a.p : M.id.get(a.w) - M.id.get(b.w)));
  return L.flat ? [...list, of(OTHER)] : list;
}

/** Where a number between 0 and 1 falls when the guesses are laid end to end: { ...guess, lo, hi }. */
export function fallsOn(list, u) { let lo = 0; for (const g of list) { if (u < lo + g.p) return { ...g, lo, hi: lo + g.p }; lo += g.p; } const g = list[list.length - 1]; return { ...g, lo: 1 - g.p, hi: 1 }; }
/** Let chance pick the next word. next(): the next random number. A word the model does not know cannot be written, so it draws again. null: silent. */
export function drawNext(M, before, memory, how, next) {
  const L = lookUp(M, before, memory, how), list = guesses(M, L); if (!list.length || list[0].w === OTHER) return null;
  for (;;) { const u = next(), g = fallsOn(list, u); if (g.w !== OTHER) return { ...g, u }; }
}
/** Write n words after `start`, one draw at a time; stops early when the model falls silent. */
export function write(M, start, n, memory, how, next) {
  const all = start.slice(), out = []; while (out.length < n) { const g = drawNext(M, all, memory, how, next); if (!g) break; out.push(g); all.push(g.w); } return out;
}

/** Read a text and note the chance the model gave to each word that really came: { ps, pp, zero }. pp is the perplexity: the number of equally
    likely words it would have to hesitate between to be this unsure, on average. zero: how many words it gave no chance at all (pp is then endless). */
export function test(M, words, memory, how) {
  const ps = words.map((w, i) => { const L = lookUp(M, words.slice(Math.max(0, i - memory), i), memory, how); return L.silent ? 0 : chance(M, L, w); }), zero = ps.filter(p => p === 0).length;
  return { ps, zero, pp: !ps.length ? NaN : zero ? Infinity : Math.exp(-ps.reduce((s, p) => s + Math.log(p), 0) / ps.length) };
}

/** For every word of `words`: the length of the longest run of words around it that stands word for word in what the model read. */
export function copied(M, words) {
  const T = M.words, run1 = new Int32Array(T.length + 1);                          // run1[j + 1]: how many words up to the one in hand equal those up to the j-th it read
  const end = words.map(w => { let best = 0; for (let j = T.length - 1; j >= 0; j--) best = Math.max(best, run1[j + 1] = T[j] === w ? run1[j] + 1 : 0); return best; });
  const run = words.map(() => 0); end.forEach((n, i) => { for (let k = 0; k < n; k++) run[i - k] = Math.max(run[i - k], n); });
  return run;
}

/** Words as a sentence: no space before a mark, a capital after a full stop. `begin`: true when the first word starts a sentence.
    Returns one string per word, with its space in front, so that a page can mark single words. */
export function spell(M, words, begin = true) {
  let start = begin; return words.map((w, i) => { let t = M.face.get(w) || w; if (start) t = t.charAt(0).toUpperCase() + t.slice(1); start = ends(w); return (i && !isMark(w) ? ' ' : '') + t; });
}
