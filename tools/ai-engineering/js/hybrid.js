// A search by meaning, the joining of two searches, and a second look at the few best notes. No page code here, so node can test it
// (qa/aie/t-hybrid-maths.mjs checks it against scikit-learn, numpy, SQLite and a second version written in Python).
import { analyse, queryTerms, ranked, sentences } from './text.js';
import { company, worth, eigen, unit, dot, size } from './vectors.js';

/** How the word vectors are made: numbers kept for each word, and how often a word must have been read to get any. */
export const LEARN = { dims: 32, least: 2 };
/** From which likeness on the second look takes two words to be nearly the same. */
export const NEAR = 0.8;

/** The k eigenvalues of largest size of a symmetric n × n matrix, with their vectors, largest first: Lanczos' method, every new
    direction cleaned of the ones before it. It takes `steps` products with the matrix where the full solution would need n. */
export function largest(M, n, k, steps = Math.min(n, 5 * k + 30)) {
  const rows = Array.from({ length: n }, (_, i) => { const r = []; for (let j = 0; j < n; j++) if (M[i * n + j]) r.push(j); return r; });
  const Q = [], a = [], b = []; let q = Float64Array.from({ length: n }, (_, i) => 1 + (i * 7919 % 101) / 101), l = Math.sqrt(q.reduce((s, x) => s + x * x, 0));
  for (let s = 0; s < steps; s++) {
    q = q.map(x => x / l); Q.push(q); const v = new Float64Array(n);
    for (let i = 0; i < n; i++) { let t = 0; for (const j of rows[i]) t += M[i * n + j] * q[j]; v[i] = t; }
    a.push(dot(v, q)); for (let turn = 0; turn < 2; turn++) for (const p of Q) { const c = dot(v, p); for (let i = 0; i < n; i++) v[i] -= c * p[i]; }
    l = Math.sqrt(dot(v, v)); if (l < 1e-9) break; b.push(l); q = v;
  }
  const m = a.length, T = new Float64Array(m * m); for (let i = 0; i < m; i++) { T[i * m + i] = a[i]; if (i + 1 < m) T[i * m + i + 1] = T[(i + 1) * m + i] = b[i]; }
  const { values, vectors } = eigen(T, m), order = Array.from(values, (_, j) => j).sort((x, y) => Math.abs(values[y]) - Math.abs(values[x])).slice(0, k);
  return order.map(j => { const v = new Float64Array(n); for (let s = 0; s < m; s++) { const c = vectors[j * m + s], p = Q[s]; for (let i = 0; i < n; i++) v[i] += c * p[i]; } return { value: values[j], vector: v }; });
}

/** Learn a vector for every word of a text, given as an array of sentences: count which words share a sentence, turn the counts into
    surprise (PPMI), keep `dims` numbers of its singular value decomposition, and scale each word to length 1.
    Returns { at: Map word → row, met: Map word → times read, lines, U, knows(term), weight(term), like(a, b), embed(terms) }. */
export function learn(lines, { dims = LEARN.dims, least = LEARN.least } = {}) {
  const t = company(lines.map(l => ({ terms: analyse(l) })), { window: 1e9, least }), top = largest(worth(t), t.n, dims).filter(e => Math.abs(e.value) > 1e-9);
  const U = t.vocab.map((_, i) => unit(top.map(e => e.vector[i] * Math.abs(e.value)))), { at, met } = t;
  const knows = w => at.has(w), weight = w => (knows(w) ? Math.log(lines.length / met.get(w)) : 0);      // a word read in few sentences says more
  return { at, met, lines, U, dims: top.length, knows, weight, like: (a, b) => (a === b ? 1 : knows(a) && knows(b) ? dot(U[at.get(a)], U[at.get(b)]) : 0),
    /** A text as one direction: its words' vectors added up, each times its weight. Words never read are left out. All zeros if none is known. */
    embed(terms) { const v = new Array(top.length).fill(0); for (const w of terms) if (knows(w)) { const u = U[at.get(w)], g = weight(w); for (let k = 0; k < v.length; k++) v[k] += g * u[k]; } return unit(v); },
    /** The words nearest to one word: [{ w, like }], nearest first. */
    nearest(w, n = 6) { return knows(w) ? t.vocab.filter(x => x !== w).map(x => ({ w: x, like: dot(U[at.get(w)], U[at.get(x)]) })).sort((a, b) => b.like - a.like).slice(0, n) : []; } };
}

export const noteText = d => (d.title ? d.title + '. ' : '') + d.text;
export const embedNotes = (model, docs) => docs.map(d => model.embed(analyse(noteText(d)).map(t => t.term)));
/** Search by meaning: the cosine between the question's vector and each note's. The score is a sum over the question's words, given in
    parts: [{ term, value }]. */
export function meaningSearch(model, vectors, index, question) {
  const bag = queryTerms(index, question), raw = new Array(model.dims).fill(0);
  for (const [w, n] of bag) if (model.knows(w)) model.U[model.at.get(w)].forEach((x, k) => { raw[k] += n * model.weight(w) * x; });
  const l = size(raw) || 1;
  return { bag, docs: vectors.map((v, id) => { const parts = [...bag].map(([term, n]) => ({ term, value: model.knows(term) ? n * model.weight(term) * dot(model.U[model.at.get(term)], v) / l : 0 })); return { id, parts, score: parts.reduce((s, p) => s + p.value, 0) }; }) };
}

/** Join rankings. Each list hands over its first `depth` notes. by 'places' is reciprocal rank fusion (Cormack, Clarke and Büttcher
    2009): a note gets 1 ÷ (k + its place) from every list it is on. by 'scores' adds up the raw scores instead.
    Returns [{ id, score, places: [place or 0], parts: [what each list gave] }], best first. */
export function join(lists, { k = 60, depth = 5, by = 'places' } = {}) {
  const got = new Map();
  lists.forEach((list, n) => list.slice(0, depth).forEach((d, i) => {
    if (!got.has(d.id)) got.set(d.id, { id: d.id, places: lists.map(() => 0), parts: lists.map(() => 0) });
    const g = got.get(d.id); g.places[n] = i + 1; g.parts[n] = by === 'scores' ? d.score : 1 / (k + i + 1);
  }));
  return ranked([...got.values()].map(g => ({ ...g, score: g.parts.reduce((s, x) => s + x, 0) })));
}

/** The second look: one question and one note read together. Every sentence of the note, with the title in front of it, is asked how
    much of the question it covers: a question word counts 1 if the sentence has it, its likeness to the nearest word there if that is
    NEAR or more, and 0 otherwise. The note's mark is the share covered by its best sentence.
    Returns { mark, text, parts: [{ term, value, word }], pairs }, pairs being how many pairs of words were compared. */
export function readTogether(model, question, note) {
  const Q = [...new Set(analyse(question).map(t => t.term))], head = analyse(note.title || '').map(t => t.term); let best = null, pairs = 0;
  for (const s of sentences(note.text).concat(sentences(note.text).length ? [] : [{ text: '' }])) {
    const S = [...head, ...analyse(s.text).map(t => t.term)], parts = Q.map(term => { let value = 0, word = null; for (const w of S) { pairs++; const l = model.like(term, w); if ((l === 1 || l >= NEAR) && l > value) { value = l; word = w; } } return { term, value, word }; });
    const mark = Q.length ? parts.reduce((a, p) => a + p.value, 0) / Q.length : 0; if (!best || mark > best.mark + 1e-12) best = { mark, parts, text: s.text };
  }
  return { ...best, pairs };
}
/** Put the first `n` of a joined list in the order of the second look; equal marks keep the order they had. The rest stay behind them.
    Returns the list with { look, was } added to the notes looked at, was being the place before. */
export function lookAgain(model, question, docs, joined, n) {
  const top = joined.slice(0, n).map((d, i) => ({ ...d, was: i + 1, look: readTogether(model, question, docs[d.id]) }));
  return [...top.sort((a, b) => (Math.abs(a.look.mark - b.look.mark) < 1e-9 ? a.was - b.was : b.look.mark - a.look.mark)), ...joined.slice(n)];
}

/** Where the first note marked as an answer stands in a list, 0 if it is not there. */
export const placeOfAnswer = (list, marks) => list.findIndex(d => marks.get(d.id) === 2) + 1;
