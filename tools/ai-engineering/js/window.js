// What goes into a model's window, and what has to stay outside. Everything is counted in the pieces of the byte-pair tokenizer (bpe.js). No page
// code here, so node can test it (qa/aie/t-window.mjs, against a rewrite in Python that counts with the Hugging Face `tokenizers` library).
import { train, encode } from './bpe.js';
import { buildIndex, bm25Search, ranked, sentences } from './text.js';

/** A counter that learned its pieces from `text`. count(t) = how many pieces t takes. */
export function counter(text) { const T = train(text, { max: 3000 }), known = new Map(); return { T, cut: t => encode(T, t).flatMap(c => c.ids), count(t) { let n = known.get(t); if (n === undefined) known.set(t, n = encode(T, t).reduce((s, c) => s + c.ids.length, 0)); return n; } }; }

/* ---------- looking up ---------- */
/** The handbook as pieces of one paragraph each, ready to be searched. */
export function shelf(pages) { const P = pages.flatMap(p => p.text.split('\n\n').map(text => ({ title: p.title, text }))); return { pieces: P, index: buildIndex(P) }; }
/** The numbers of the pieces that fit the question, best first (BM25). Pieces without a word of the question are left out. */
export const lookUp = (S, question, m) => ranked(bm25Search(S.index, question).docs).slice(0, m).map(d => d.id);

/* ---------- the parts as they are written into the window ---------- */
export const WHO = { visitor: 'Visitor', helper: 'Helper' };
export const written = { rules: t => t, turn: (who, t) => `${WHO[who]}: ${t}`, page: p => `From the handbook, ${p.title}: ${p.text}`, question: t => `${WHO.visitor}: ${t}` };
/** A turn made short: its first sentence. */
export const shorten = t => (sentences(t)[0] || { text: t.trim() }).text;

/* ---------- packing ---------- */
export const WAYS = ['front', 'keep', 'short'], RECENT = 2;
/** Fill a window of `size` pieces, `room` of them kept free for the answer. parts: { rules, turns: [{ who, text }], pages: [{ title, text }] best first,
    question }. way:
      front  everything in one line, and the oldest goes first until the rest fits, whatever it is
      keep   the instructions stay; of the turns only the newest that fit
      short  the instructions stay; as many of the newest turns as possible stay whole and every older one is cut to its first sentence; if even that is
             too much with only the last RECENT turns whole, the oldest of the short ones go
    In the last two ways a looked-up piece goes first when not even the fixed parts fit, the worst match before the others.
    Returns { parts: [{ kind, i, text, n, state: 'whole' | 'short' | 'gone' }] in the order they are written, used, budget, need: pieces of everything
    in full, refused }. refused: not even the question fits, so nothing can be sent. */
export function pack(count, { rules, turns, pages, question }, { size, room, way }) {
  const part = (kind, i, text) => ({ kind, i, text, n: count(text), state: 'whole' }), budget = size - room, sum = L => L.reduce((s, p) => s + p.n, 0);
  const R = part('rules', 0, written.rules(rules)), T = turns.map((t, i) => part('turn', i, written.turn(t.who, t.text))), P = pages.map((p, i) => part('page', i, written.page(p))), Q = part('question', 0, written.question(question)), all = [R, ...T, ...P, Q], need = sum(all);
  const done = refused => { if (refused) for (const p of all) p.state = 'gone'; const parts = all; return { parts, used: sum(parts.filter(p => p.state !== 'gone')), budget, need, refused, size, room }; };
  if (Q.n > budget) return done(true);
  let left = need; if (left <= budget) return done(false);
  if (way === 'front') { for (const p of all) { if (left <= budget) break; p.state = 'gone'; left -= p.n; } return done(false); }
  let fixed = R.n + sum(P) + Q.n; for (let i = P.length - 1; i >= 0 && fixed > budget; i--) { P[i].state = 'gone'; fixed -= P[i].n; }
  if (fixed > budget) return done(true);
  if (way === 'keep') { let i = T.length - 1; while (i >= 0 && fixed + T[i].n <= budget) fixed += T[i--].n; for (; i >= 0; i--) T[i].state = 'gone'; return done(false); }
  const short = turns.map((t, i) => part('turn', i, written.turn(t.who, shorten(t.text)))), full = r => fixed + sum(short.slice(0, T.length - r)) + sum(T.slice(T.length - r)); let r = T.length; while (r > RECENT && full(r) > budget) r--; r = Math.min(r, T.length);
  let cut = 0, total = full(r); while (total > budget && cut < T.length) { total -= cut < T.length - r ? short[cut].n : T[cut].n; cut++; }
  T.forEach((p, i) => { if (i < cut) p.state = 'gone'; else if (i < T.length - r && short[i].text !== p.text) { p.full = p.text; p.text = short[i].text; p.n = short[i].n; p.state = 'short'; } });
  return done(false);
}
/** The text of the window: its parts, one after the other. */
export const windowText = W => W.parts.filter(p => p.state !== 'gone').map(p => p.text).join('\n\n');
/** Is this still in the window? 'in', 'old' (only what was said before and is no longer true), or 'gone'. */
export const holds = (text, f) => (text.includes(f.a) ? 'in' : f.was && text.includes(f.was) ? 'old' : 'gone');
/** What the program sends for each message of a conversation. asks: the visitor's messages, answers: the helper's; the last ask has no answer yet.
    Returns for each message { sent, all, said }: pieces sent, sent up to now, and what the conversation itself takes with this message. */
export function bill(count, { rules, asks, answers, find }, o) {
  let all = 0, said = 0; const out = [];
  asks.forEach((question, k) => { const turns = asks.slice(0, k).flatMap((t, i) => [{ who: 'visitor', text: t }, { who: 'helper', text: answers[i] }]), W = pack(count, { rules, turns, pages: find(question), question }, o); said += count(written.question(question)); all += W.used; out.push({ sent: W.used, all, said, refused: W.refused }); if (k < answers.length) said += count(written.turn('helper', answers[k])); });
  return out;
}
