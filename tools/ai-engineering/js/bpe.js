// Byte-pair encoding, trained and applied in the page. No page code here, so node can test it (qa/aie/t-bpe.mjs, against the
// Hugging Face `tokenizers` library: the same merges in the same order, the same numbers, the same cuts).

/* ---------- bytes ---------- */
// The first 256 pieces are the single bytes, numbered as GPT-2 numbers them: the ones that print first, then the rest.
const PRINT = b => (b > 32 && b < 127) || (b > 160 && b < 173) || b > 173;
const ORDER = [...Array(256).keys()].filter(PRINT).concat([...Array(256).keys()].filter(b => !PRINT(b))), NUMBER = []; ORDER.forEach((b, id) => { NUMBER[b] = id; });
const utf8 = new TextEncoder(), strict = new TextDecoder('utf-8', { fatal: true });
/** A text as the numbers of its bytes: one for an English letter, two for é, three for a letter of Hindi. */
export const toBytes = text => Array.from(utf8.encode(text), b => NUMBER[b]);

/* ---------- the first cut: words ---------- */
// GPT-2's rule, with one change: accents and vowel signs (\p{M}) stay with their letters, so that words of Hindi stay whole.
// A space belongs to the word after it. Pieces are only ever glued inside one of these chunks.
const CHUNK = /'s|'t|'re|'ve|'m|'ll|'d| ?[\p{L}\p{M}]+| ?\p{N}+| ?[^\s\p{L}\p{M}\p{N}]+|\s+(?!\S)|\s+/gu;
export const chunks = text => text.match(CHUNK) || [];

/* ---------- training ---------- */
const KEY = 1 << 20, key = (a, b) => a * KEY + b;
/** Glue every a, b that stand side by side, from the left. The same array comes back when there is none. */
export function glue(ids, a, b, id) {
  let i = 0; while (i < ids.length - 1 && !(ids[i] === a && ids[i + 1] === b)) i++;
  if (i >= ids.length - 1) return ids;
  const out = ids.slice(0, i); while (i < ids.length) { if (i < ids.length - 1 && ids[i] === a && ids[i + 1] === b) { out.push(id); i += 2; } else out.push(ids[i++]); }
  return out;
}
const count = (map, ids, n) => { for (let i = 0; i < ids.length - 1; i++) { const k = key(ids[i], ids[i + 1]), v = (map.get(k) || 0) + n; if (v) map.set(k, v); else map.delete(k); } };
const sooner = (n, k, best) => !best || n > best.n || (n === best.n && k < best.k);        // more often first; level pairs: the lower numbers first
/** Learn from a text: find the pair that stands together most often, glue it everywhere, and again, until no pair is seen `least`
    times or `max` merges are made. Returns { chunks: [{ text, n }] each different chunk with how often it comes, merges:
    [{ a, b, id, n: times seen, level: other pairs seen as often, size: pieces in the whole text afterwards }], start: pieces before
    the first merge, pieces: every piece as a string of bytes }. */
export function train(text, { max = 2000, least = 2 } = {}) {
  const seen = new Map(); for (const c of chunks(text)) seen.set(c, (seen.get(c) || 0) + 1);
  const T = { chunks: [...seen].map(([text, n]) => ({ text, n })), merges: [], pieces: ORDER.map(b => String.fromCharCode(b)) };
  const words = T.chunks.map(c => toBytes(c.text)), known = new Map(T.pieces.map((p, id) => [p, id])), pairs = new Map();
  let size = words.reduce((s, w, i) => s + w.length * T.chunks[i].n, 0); T.start = size;
  words.forEach((w, i) => count(pairs, w, T.chunks[i].n));
  while (T.merges.length < max) {
    let best = null, level = 0; for (const [k, n] of pairs) if (sooner(n, k, best)) { level = best && best.n === n ? level + 1 : 0; best = { n, k }; } else if (n === best.n) level++;
    if (!best || best.n < least) break;
    const a = Math.floor(best.k / KEY), b = best.k % KEY, piece = T.pieces[a] + T.pieces[b]; let id = known.get(piece);
    if (id === undefined) { id = T.pieces.length; T.pieces.push(piece); known.set(piece, id); }         // the same letters can be reached by two roads: one piece, one number
    words.forEach((w, i) => { const g = glue(w, a, b, id); if (g !== w) { const n = T.chunks[i].n; count(pairs, w, -n); count(pairs, g, n); size -= (w.length - g.length) * n; words[i] = g; } });
    T.merges.push({ a, b, id, n: best.n, level, size });
  }
  return T;
}
/** The chunks of the training text as they stand after n merges: an array of numbers for each entry of T.chunks. Moving forward is quick. */
export function after(T, n) {
  let c = T.now; if (!c || c.n > n) c = T.now = { n: 0, words: T.chunks.map(x => toBytes(x.text)) };
  for (; c.n < n; c.n++) { const m = T.merges[c.n]; c.words = c.words.map(w => glue(w, m.a, m.b, m.id)); }
  return c.words;
}
/** The pairs standing side by side after n merges, the next to be glued first: [{ a, b, n }]. */
export function pairsAfter(T, n, top = Infinity) {
  const m = new Map(); after(T, n).forEach((w, i) => count(m, w, T.chunks[i].n));
  return [...m].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, top).map(([k, n]) => ({ a: Math.floor(k / KEY), b: k % KEY, n }));
}

/* ---------- using what was learned ---------- */
/** Cut a new text with the first n merges: in each chunk, glue the pair that was learned earliest, and again, until none is left.
    Returns one { text, ids } for each chunk. */
export function encode(T, text, n = T.merges.length) {
  if (!T.rank || T.rank.n !== n) { T.rank = new Map(); T.rank.n = n; for (let i = 0; i < n; i++) { const m = T.merges[i]; T.rank.set(key(m.a, m.b), { i, id: m.id }); } }
  return chunks(text).map(c => {
    const ids = toBytes(c);
    for (;;) {
      let at = -1, best = null; for (let i = 0; i < ids.length - 1; i++) { const r = T.rank.get(key(ids[i], ids[i + 1])); if (r && (!best || r.i < best.i)) { best = r; at = i; } }
      if (!best) return { text: c, ids }; ids.splice(at, 2, best.id);
    }
  });
}
/** How many pieces a text takes after 0, 1, 2 … merges. */
export function sizes(T, text) {
  let words = chunks(text).map(toBytes), size = words.reduce((s, w) => s + w.length, 0); const out = [size];
  for (const m of T.merges) { words = words.map(w => { const g = glue(w, m.a, m.b, m.id); size -= w.length - g.length; return g; }); out.push(size); }
  return out;
}
/** The pieces put back together. */
export const decode = (T, ids) => new TextDecoder().decode(Uint8Array.from(ids.map(id => T.pieces[id]).join(''), c => c.charCodeAt(0)));

/** A piece as something to read: { text } when its bytes are whole letters, else { hex }, since half a letter cannot be written. */
export function readable(piece) {
  try { return { text: strict.decode(Uint8Array.from(piece, c => c.charCodeAt(0))) }; } catch { return { hex: Array.from(piece, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ') }; }
}
