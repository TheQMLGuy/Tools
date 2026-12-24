// Cutting a long text into pieces, finding the piece a question asks for, and marking the result. No page code here, so node can
// test it (qa/aie/t-chunk.mjs, against a separate implementation in Python). Everything is counted in words: a word is a run of
// characters without a space, and a piece is a range of words [a, b), b not included.
import { buildIndex, bm25Search, ranked } from './text.js';

/** The handbook as one text, the way a file holds it: each page's title on a line of its own that starts with "# ". */
export const asOneText = pages => pages.map(p => `# ${p.title}\n\n${p.text}`).join('\n\n');

/** Read a text once: { text, words: [{ from, to, head }], sentences: [[a, b]], pages: [{ a, b, title }] }.
    A line starting with "#" is a heading (its "#" belongs to the first word). A sentence ends at a word ending in . ! or ?
    (a closing quote or bracket may follow), or at the end of a line. A page runs from one heading to the next; what stands before the first heading is a page without a title. */
export function readText(text) {
  const words = [], sentences = [], pages = []; let start = 0;
  for (const m of text.matchAll(/[^\n]+/g)) {
    const line = m[0], head = /^\s*#+\s*\S/.test(line), first = words.length;
    for (const w of line.matchAll(head ? /#+\s*\S+|\S+/g : /\S+/g)) {
      words.push({ from: m.index + w.index, to: m.index + w.index + w[0].length, head });
      if (/[.!?]["'’”)\]]*$/.test(w[0]) && !head) { sentences.push([start, words.length]); start = words.length; }
    }
    if (words.length > start) { sentences.push([start, words.length]); start = words.length; }
    if (words.length > first && (head || !pages.length)) { if (pages.length) pages[pages.length - 1].b = first; pages.push({ a: first, b: 0, title: head ? line.replace(/^\s*#+\s*/, '').trim() : '' }); }
  }
  if (pages.length) pages[pages.length - 1].b = words.length;
  return { text, words, sentences, pages };
}
/** The text of a range of words, exactly as it stands. */
export const textOf = (doc, [a, b]) => (b > a ? doc.text.slice(doc.words[a].from, doc.words[b - 1].to) : '');

/** Cut the text. how:
    'size'      every `size` words, wherever that falls; each piece starts `overlap` words before the last one ended
    'sentence'  whole sentences, as many as fit in `size` words (a longer sentence is a piece of its own); a piece starts with the
                last sentences of the piece before it, as long as they make no more than `overlap` words and leave room for a new one
    'heading'   one piece for each page
    'hand'      at the word numbers in `cuts` */
export function cutText(doc, { how = 'size', size = 40, overlap = 0, cuts = [] }) {
  const N = doc.words.length, out = []; if (!N) return out;
  if (how === 'heading') return doc.pages.map(p => [p.a, p.b]);
  if (how === 'hand') { const at = [0, ...[...cuts].filter(c => c > 0 && c < N).sort((x, y) => x - y), N]; return at.slice(1).map((b, i) => [at[i], b]); }
  if (how === 'size') { const step = Math.max(1, size - overlap); for (let a = 0; ; a += step) { out.push([a, Math.min(N, a + size)]); if (a + size >= N) return out; } }
  const S = doc.sentences, long = (i, j) => S[j - 1][1] - S[i][0];                 // the words of sentences i up to j, j not included
  for (let i = 0; ;) {
    let j = i + 1; while (j < S.length && long(i, j + 1) <= size) j++;
    out.push([S[i][0], S[j - 1][1]]); if (j >= S.length) return out;
    let k = j; while (k - 1 > i && long(k - 1, j) <= overlap && long(k - 1, j + 1) <= size) k--;
    i = k;
  }
}

/** Where an answer stands: the range of words it touches, or null. It is looked for on the page with this title first, then anywhere;
    whole words only, so that "at 4" is not found in "at 40". */
export function locate(doc, answer, title = null) {
  const page = doc.pages.find(p => p.title === title), hit = (from, to) => {
    for (let i = doc.text.indexOf(answer, from); i >= 0 && i + answer.length <= to; i = doc.text.indexOf(answer, i + 1)) {
      if (/[\p{L}\p{N}]/u.test(doc.text[i - 1] || ' ') || /[\p{L}\p{N}]/u.test(doc.text[i + answer.length] || ' ')) continue;
      const end = i + answer.length; return [doc.words.findIndex(w => w.to > i), doc.words.findIndex(w => w.to >= end) + 1];
    }
    return null;
  };
  return (page && hit(doc.words[page.a].from, doc.words[page.b - 1].to)) || hit(0, doc.text.length);
}
export const holds = (piece, span) => piece[0] <= span[0] && piece[1] >= span[1];

/** The pieces, ready to be searched. Only their own words count: a piece does not know its heading unless it contains it. */
export const indexPieces = (doc, pieces) => buildIndex(pieces.map(p => ({ text: textOf(doc, p) })), { titles: false });
/** Ask one question. BM25 (k1 1.2, b 0.75) puts the pieces in order, best first; the first is the one that comes back. With `span`, the words of
    the answer, the result is marked: 'found' (the first piece holds all of it), 'wrong' (another piece holds it), 'cut' (no piece holds
    all of it) or 'none' (nothing came back though a piece holds it). place: how far down the first piece holding the answer came, 0 if it never did. */
export function askPieces(index, pieces, question, span = null) {
  const r = bm25Search(index, question), order = ranked(r.docs), top = order.length ? order[0].id : null;
  const row = { bag: r.bag, order, top, sent: top === null ? 0 : pieces[top][1] - pieces[top][0], holders: [], place: 0, state: null };
  if (!span) return row;
  row.holders = pieces.map((p, i) => (holds(p, span) ? i : -1)).filter(i => i >= 0); row.place = order.findIndex(d => row.holders.includes(d.id)) + 1;
  row.state = !row.holders.length ? 'cut' : top === null ? 'none' : row.place === 1 ? 'found' : 'wrong';
  return row;
}
/** All the questions at once. qa: [{ q, span }]; a question whose answer is not in the text (span null) is left out of the mark. */
export function gradePieces(doc, pieces, qa) {
  const index = indexPieces(doc, pieces), rows = qa.map(x => askPieces(index, pieces, x.q, x.span)), judged = rows.filter(r => r.state);
  return { index, rows, asked: judged.length, found: judged.filter(r => r.state === 'found').length, sent: judged.length ? judged.reduce((s, r) => s + r.sent, 0) / judged.length : 0 };
}
/** A sum as it is printed, { parts, total }: with two decimals, or with more where the parts would not add up to the printed total. */
export function printed(values, total) { let d = 2; while (d < 6 && values.reduce((s, v) => s + +v.toFixed(d), 0).toFixed(d) !== total.toFixed(d)) d++; return { parts: values.map(v => v.toFixed(d)), total: total.toFixed(d) }; }
