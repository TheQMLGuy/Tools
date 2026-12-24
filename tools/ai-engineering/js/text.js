// Text and retrieval maths shared by the AI engineering pages. No page code here, so node can test it (qa/aie/).
import { la, esc } from '../../../lab/lab.js';

/* ---------- words ---------- */
// The very common words that carry little meaning. Pages offer them as a switch, never silently.
export const STOP = new Set(('a an and any are as at be been but by can could did do does each else every for from had has have he her his how i if in into is it its '
  + 'just like many may me most much my no nor not of off on once one only or other our out own same she should so some such than that the their them then there these they this those '
  + 'through to too until up us very was way we were what when where which while who whose why will with would you your').split(' '));

/** The words of a text, lower case, with where each one sits: [{ w, from, to }]. A word is letters and digits, with an
    apostrophe allowed inside ("camel's"). */
export function tokens(text) {
  const out = [], re = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu; let m;
  while ((m = re.exec(text))) out.push({ w: m[0].toLowerCase().replace(/’/g, "'"), from: m.index, to: m.index + m[0].length });
  return out;
}
export const words = text => tokens(text).map(t => t.w);

/** Join plurals to their singular: Harman's S-stemmer (1991) with one rule added, the second. The first that fits is used.
    -ies → -y (not after a or e), -shes, -ches, -xes, -sses and -zzes lose the -es (Harman leaves "pushe"), other -es → -e (not
    after a, e or o), -s → nothing (not after u or s). */
export function singular(w) {
  if (w.length < 4) return w;                                     // "gas", "bus": too short to be safe
  if (w.endsWith("'s")) return w.slice(0, -2);
  if (w.endsWith('ies')) return /[ae]ies$/.test(w) ? w : w.slice(0, -3) + 'y';
  if (/(?:sh|ch|x|ss|zz)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('es')) return /[aeo]es$/.test(w) ? w : w.slice(0, -1);
  if (w.endsWith('s')) return /[us]s$/.test(w) ? w : w.slice(0, -1);
  return w;
}

/** How a page turns a text into terms: { stop: drop common words, plurals: join plurals }. Returns [{ term, from, to }]. */
export function analyse(text, { stop = true, plurals = true } = {}) {
  const out = [];
  for (const t of tokens(text)) {
    if (stop && STOP.has(t.w)) continue;
    out.push({ term: plurals ? singular(t.w) : t.w, w: t.w, from: t.from, to: t.to });
  }
  return out;
}

/* ---------- the index: which term is where, and how often ---------- */
/** docs: [{ text, title? }]. The title counts as part of the text when `titles` is true.
    index.tf[d] is a Map term → count; index.df a Map term → number of documents holding it. */
export function buildIndex(docs, opts = {}) {
  const o = { stop: true, plurals: true, titles: true, ...opts };
  const tf = [], df = new Map(), len = [];
  for (const d of docs) {
    const m = new Map(), ts = analyse((o.titles && d.title ? d.title + '. ' : '') + d.text, o);
    for (const { term } of ts) m.set(term, (m.get(term) || 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) || 0) + 1);
    tf.push(m); len.push(ts.length);
  }
  const N = docs.length;
  return { docs, o, N, tf, df, len, avgLen: N ? len.reduce((s, v) => s + v, 0) / N : 0, vocab: [...df.keys()].sort() };
}
/** The query's terms with counts, in the order they were typed. */
export function queryTerms(index, q) {
  const m = new Map(); for (const { term } of analyse(q, index.o)) m.set(term, (m.get(term) || 0) + 1);
  return m;
}

/* ---------- TF-IDF ---------- */
export const TF = {
  count: { label: 'count', f: c => c, say: c => `${c}` },
  log: { label: '1 + ln count', f: c => (c > 0 ? 1 + Math.log(c) : 0), say: c => (c === 1 ? '1' : `(1 + ln ${c})`) },
  once: { label: 'there or not', f: c => (c > 0 ? 1 : 0), say: () => '1' },
};
export const IDF = {
  smooth: { label: 'smooth', f: (df, N) => Math.log((1 + N) / (1 + df)) + 1, formula: 'ln((1 + N) ÷ (1 + n)) + 1' },    // scikit-learn's default
  plain: { label: 'plain', f: (df, N) => (df ? Math.log(N / df) : 0), formula: 'ln(N ÷ n)' },                              // the textbook form
  off: { label: 'off', f: () => 1, formula: '1' },
};
/** One TF-IDF vector (Map term → weight) for a bag of terms. */
export function weigh(index, bag, { tf = 'count', idf = 'smooth' } = {}) {
  const v = new Map();
  for (const [t, c] of bag) if (index.df.has(t)) v.set(t, TF[tf].f(c) * IDF[idf].f(index.df.get(t), index.N));
  return v;
}
export const normOf = v => { let s = 0; for (const x of v.values()) s += x * x; return Math.sqrt(s); };
export function dotSparse(a, b) { let s = 0; const [p, q] = a.size < b.size ? [a, b] : [b, a]; for (const [t, x] of p) if (q.has(t)) s += x * q.get(t); return s; }

/** Score every document for a query. `unit: true` is cosine similarity (divide by both lengths); false is the plain sum.
    Returns { bag, q, qNorm, missing, docs: [{ id, score, sum, norm, parts: [{ term, value, raw }] }] }. The parts' values add up
    to `score`, their `raw` to `sum`, the total before the division. Use `sum`: multiplying the score back up brings rounding noise. */
export function tfidfSearch(index, query, o = {}) {
  const { unit = true } = o, bag = queryTerms(index, query), q = weigh(index, bag, o), qNorm = normOf(q);
  const docs = index.tf.map((m, id) => {
    const v = weigh(index, m, o), norm = normOf(v), scale = unit ? (norm && qNorm ? 1 / (norm * qNorm) : 0) : 1;
    const parts = [...q].map(([term, x]) => { const raw = (v.get(term) || 0) * x; return { term, raw, value: raw * scale }; });
    return { id, norm, parts, sum: parts.reduce((s, p) => s + p.raw, 0), score: parts.reduce((s, p) => s + p.value, 0) };
  });
  return { bag, q, qNorm, missing: [...bag.keys()].filter(t => !index.df.has(t)), docs };
}

/* ---------- BM25 (Robertson and Spärck Jones, in the form Lucene uses) ---------- */
export const bm25Idf = (df, N) => Math.log(1 + (N - df + 0.5) / (df + 0.5));
/** What one term adds: idf × tf(k1 + 1) ÷ (tf + k1(1 − b + b × length ÷ average length)). */
export const bm25Term = (tf, idf, len, avg, { k1 = 1.2, b = 0.75 } = {}) => (tf ? idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len / (avg || 1))) : 0);
export function bm25Search(index, query, o = {}) {
  const bag = queryTerms(index, query);
  const docs = index.tf.map((m, id) => {
    const parts = [...bag].map(([term, n]) => ({ term, value: index.df.has(term) ? n * bm25Term(m.get(term) || 0, bm25Idf(index.df.get(term), index.N), index.len[id], index.avgLen, o) : 0 }));
    return { id, parts, score: parts.reduce((s, p) => s + p.value, 0) };
  });
  return { bag, missing: [...bag.keys()].filter(t => !index.df.has(t)), docs };
}

/* ---------- dense vectors: latent semantic analysis ---------- */
/** Embed documents and words in `dims` numbers each, so that texts using related words land near each other even when they
    share none. This is the truncated singular value decomposition of the term-document table (LSA, Deerwester 1990),
    computed through the small documents × documents matrix. weights: 1 + ln count, × idf, each document scaled to length 1. */
export function lsa(index, dims = 16) {
  const w = { tf: 'log', idf: 'smooth' };
  const D = index.tf.map(m => { const v = weigh(index, m, w), n = normOf(v) || 1; for (const [t, x] of v) v.set(t, x / n); return v; });
  const G = D.map(a => D.map(b => dotSparse(a, b)));               // G = AᵀA: how alike each pair of documents is
  const { values, vectors } = la.eigSym(G);
  const k = Math.min(dims, values.filter(v => v > 1e-9).length), s = values.slice(0, k).map(Math.sqrt);
  // A = U S Vᵀ. The documents are the rows of V S; a word's direction is U = A V S⁻¹.
  const docs = D.map((_, d) => s.map((si, j) => vectors[j][d] * si));
  const word = new Map();
  D.forEach((v, d) => { for (const [t, x] of v) { let u = word.get(t); if (!u) word.set(t, u = new Array(k).fill(0)); for (let j = 0; j < k; j++) u[j] += x * vectors[j][d] / s[j]; } });
  /** Any text becomes a vector in the same space: weigh its words, then add up their directions. */
  const embed = text => { const v = weigh(index, queryTerms(index, text), w), n = normOf(v) || 1, out = new Array(k).fill(0); for (const [t, x] of v) { const u = word.get(t); for (let j = 0; j < k; j++) out[j] += x / n * u[j]; } return out; };
  return { dims: k, docs, word, embed, singular: values.map(v => Math.sqrt(Math.max(v, 0))), kept: values.slice(0, k).reduce((a, v) => a + v, 0) / values.reduce((a, v) => a + Math.max(v, 0), 0) };
}
export const cosine = (a, b) => { const n = la.norm(a) * la.norm(b); return n > 1e-12 ? la.dot(a, b) / n : 0; };
export const denseSearch = (vectors, q) => vectors.map((v, id) => ({ id, score: cosine(v, q) }));

/* ---------- ranking ---------- */
/** Two scores that agree to 12 digits are the same score: the rest is rounding noise. */
export const level = (a, b) => +a.toPrecision(12) === +b.toPrecision(12);
/** Best first; level scores keep the lower id first, so a page always shows the same order. Items with score 0 can be dropped. */
export const ranked = (docs, { zeros = false } = {}) => docs.filter(d => zeros || d.score > 1e-12).sort((a, b) => (level(a.score, b.score) ? a.id - b.id : b.score - a.score));

/* ---------- showing text ---------- */
/** The text as safe HTML with each word wrapped by wrap(token, safeText) when it returns something. toks: from analyse(). */
export function markup(text, toks, wrap) {
  let out = '', at = 0;
  for (const t of toks) { const inner = esc(text.slice(t.from, t.to)), w = wrap(t, inner); if (w == null) continue; out += esc(text.slice(at, t.from)) + w; at = t.to; }
  return out + esc(text.slice(at));
}
/** Sentences with where they sit. A sentence ends at . ! or ? followed by a space, or at a line break. */
export function sentences(text) {
  const out = [], re = /[^.!?\n]+(?:[.!?]+(?=\s|$)|[.!?]+(?=\S)[^.!?\n]*)*[.!?]*/g; let m;
  while ((m = re.exec(text))) { const lead = m[0].length - m[0].trimStart().length, s = m[0].trim(); if (s) out.push({ text: s, from: m.index + lead, to: m.index + lead + s.length }); }
  return out;
}
