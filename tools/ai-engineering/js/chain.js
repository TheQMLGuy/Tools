// Retrieval-augmented generation without a language model: cut, index, fetch, build the prompt, and let a simple rule pick the answer
// out of the prompt. Every stage keeps what it did, so that the page can show it and say which stage lost the answer. No page code
// here, so node can test it (qa/aie/t-rag-maths.mjs, against a separate implementation in Python).
import { analyse, queryTerms, bm25Idf } from './text.js';
import { cutText, indexPieces, askPieces, locate, holds, textOf } from './chunk.js';

export const REFUSAL = 'Not in the handbook.';
/** What the prompt says before the handbook's text. The last line is there only when the reader may refuse. */
export const ORDERS = mayRefuse => ['Answer the question with one sentence copied from the text below.', ...(mayRefuse ? [`If the answer is not in the text, say: ${REFUSAL}`] : [])];

/* ---------- 1 cut, 2 index ---------- */
/** Cut a text (see cutText) and index its pieces. This is all that is kept: later stages never look at the handbook itself. titles: the pages
    each piece has words from. */
export function build(doc, way) { const pieces = cutText(doc, way); return { doc, pieces, index: indexPieces(doc, pieces), titles: pieces.map(p => doc.pages.filter(q => q.a < p[1] && q.b > p[0] && q.title).map(q => q.title)) }; }

/* ---------- 3 fetch, 4 prompt ---------- */
/** Put the fetched pieces into the prompt, best first, while there is room, counted in words. The piece that does not fit is cut off
    where the room ends, and what comes after it is left out. Returns { blocks: [{ id, range, off }], used, words }; off: the range of
    words that did not fit, or null. */
export function fill(built, ids, room) {
  const blocks = []; let left = room;
  for (const id of ids) { const [a, b] = built.pieces[id], end = Math.min(b, a + Math.max(0, left)); blocks.push({ id, range: [a, end], off: end < b ? [end, b] : null }); left -= end - a; }
  return { blocks, used: room - Math.max(0, left) };
}
/** The finished prompt as the lines a model would receive. kind: 'order', 'mark', 'source', 'text', 'question'. */
export function promptLines(built, prompt, question, mayRefuse) {
  const out = ORDERS(mayRefuse).map(text => ({ kind: 'order', text })); out.push({ kind: 'mark', text: '---' });
  for (const [i, b] of prompt.blocks.filter(b => b.range[1] > b.range[0]).entries()) out.push({ kind: 'source', text: `[${i + 1}]${built.titles[b.id].length ? ` from ${built.titles[b.id].map(t => `"${t}"`).join(', ')}` : ''}`, id: b.id }, { kind: 'text', text: textOf(built.doc, b.range).replace(/\n{2,}/g, '\n'), id: b.id });
  out.push({ kind: 'mark', text: '---' }, { kind: 'question', text: `Question: ${question.trim()}` }, { kind: 'question', text: 'Answer:' }); return out;
}
// as everywhere, the "#" of a heading belongs to its first word
export const countWords = lines => lines.reduce((s, l) => s + (l.text.match(/#+[ \t]*\S+|\S+/g) || []).length, 0);

/* ---------- 5 answer: the reader ---------- */
// The reader is a rule, not a language model:
//   1. It takes the handbook sentences that are in the prompt, one by one (a sentence that was cut off counts as far as it goes). If the
//      question asks how much, how many, how long, how often or when, it skips sentences without a number.
//   2. A sentence gets the rarity of every word of the question that it says. A word no piece has is the rarest of all.
//   3. It copies the sentence with the highest total. If that is less than `need` of what all the question's words are worth, it refuses.
const NUMBERS = new Set('one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty sixty seventy eighty ninety hundred thousand half once twice'.split(' '));
export const asksNumber = q => /\bhow (?:much|many|long|often)\b|\bwhen\b/i.test(q);
export const hasNumber = t => /\d/.test(t) || (t.toLowerCase().match(/\p{L}+/gu) || []).some(w => NUMBERS.has(w));
export function read(built, prompt, question, need = 0.5) {
  const { doc, index } = built, bag = [...queryTerms(index, question).keys()], weight = new Map(bag.map(t => [t, bm25Idf(index.df.get(t) || 0, index.N)])), total = [...weight.values()].reduce((s, v) => s + v, 0), byNumber = asksNumber(question), list = [];
  for (const b of prompt.blocks) for (const s of doc.sentences) {
    const range = [Math.max(b.range[0], s[0]), Math.min(b.range[1], s[1])]; if (range[1] <= range[0] || doc.words[s[0]].head) continue;
    const text = textOf(doc, range), has = new Set(analyse(text, index.o).map(t => t.term)), terms = bag.filter(t => has.has(t)), score = terms.reduce((s, t) => s + weight.get(t), 0);
    list.push({ id: b.id, range, text, terms, score, share: total ? score / total : 0, skipped: byNumber && !hasNumber(text) });
  }
  const best = list.reduce((a, s) => (!s.skipped && (!a || s.score > a.score + 1e-9) ? s : a), null), pick = best && (need <= 0 || best.share >= need - 1e-12) ? best : null;
  return { bag, weight, total, byNumber, list, best, pick, text: pick ? pick.text : REFUSAL };
}

/* ---------- the whole chain, and where the answer got lost ---------- */
/** Ask one question. o: { fetch: how many pieces, room: words of handbook text, need: 0 to 1 }. span: the words that are the answer, or null
    when the text has none. When there is one, `kept` says for each stage whether the answer was still whole after it: some piece holds it,
    a piece holding it can be found, one was fetched, one is whole in the prompt, the reader's sentence has it. lost: the first stage
    (1 to 5) that lost it, 0 when it arrived. When there is none, refusing is right: lost is 5 if the reader answered all the same. */
export function runChain(built, question, o, span = null, judged = true) {
  const found = askPieces(built.index, built.pieces, question, span), ids = found.order.slice(0, o.fetch).map(d => d.id), prompt = fill(built, ids, o.room), reader = read(built, prompt, question, o.need), r = { question, found, ids, prompt, reader, span, kept: null, lost: null };
  if (!judged) return r;
  if (!span) { r.lost = reader.pick ? 5 : 0; return r; }
  r.kept = [found.holders.length > 0, found.place > 0, ids.some(i => found.holders.includes(i)), prompt.blocks.some(b => holds(b.range, span)), !!reader.pick && holds(reader.pick.range, span)];
  r.lost = r.kept.indexOf(false) + 1; return r;
}

/* ---------- a handbook that is edited ---------- */
/** Where the answer stands in an edited text. If its words are gone, whatever now stands between the two words before it and the two after it
    is taken to be the new answer ("20 pounds a year" became "35 pounds a year"), up to 12 words; otherwise null. */
export function follow(was, span, now, title) {
  const same = locate(now, textOf(was, span).replace(/[.,;:!?]+$/, ''), title); if (same) return same;
  const w = (d, i) => (d.words[i] ? d.text.slice(d.words[i].from, d.words[i].to) : null), before = [w(was, span[0] - 2), w(was, span[0] - 1)], after = [w(was, span[1]), w(was, span[1] + 1)];
  for (let i = 1; i < now.words.length; i++) {
    if (w(now, i - 1) !== before[0] || w(now, i) !== before[1]) continue;
    for (let j = i + 2; j <= i + 13; j++) if (w(now, j) === after[0] && w(now, j + 1) === after[1]) return [i + 1, j];
  }
  return null;
}
