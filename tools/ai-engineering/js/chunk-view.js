// Showing a cut text: shared by the pages about chunking and RAG (styles in chunk.css). The cutting itself is in chunk.js.
import { esc } from '../../../lab/lab.js';
import { STOP, tokens, singular, markup } from './text.js';
import { textOf } from './chunk.js';

const tidy = t => t.replace(/(^|\n)[ \t]*#+[ \t]*/g, '$1').replace(/\n{2,}/g, '\n');
/** A range of words on one line, without the "#" of a heading. bareText also drops the full stop or comma at its ends. */
export const flatText = (doc, r) => textOf(doc, r).replace(/(^|\n)\s*#+\s*/g, '$1').replace(/\s+/g, ' ');
export const bareText = (doc, r) => flatText(doc, r).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/** The whole text as HTML with its cuts: pieces on two grounds by turns, words that are in two pieces in a stronger colour, a number where each piece
    starts. on: the pieces to mark in gold; span: the words of the answer; torn: true to show scissors where a cut runs through them.
    The text comes in stretches, <u data-i="number of its first word">, and wordAt() finds the word inside one: an element for every word
    made each change take seconds in a browser that a screen reader (or any other helper program) is listening to. An empty text gives ''. */
export function cutHTML(doc, pieces, { on = [], span = null, torn = false } = {}) {
  const W = doc.words, P = pieces, N = W.length, starts = new Map(P.map((p, i) => [p[0], i])), ends = new Set(P.map(p => p[1])), inside = i => span && i >= span[0] && i < span[1];
  const gap = i => (i >= N ? '' : !doc.text.slice(W[i - 1].to, W[i].from).includes('\n') ? ' ' : W[i].head && !W[i - 1].head ? '\n\n' : '\n'), breaks = i => i === N || starts.has(i) || ends.has(i) || W[i].head !== W[i - 1].head || inside(i) !== inside(i - 1);
  let html = '', first = 0;                                                      // first: the first piece that has not ended yet
  for (let a = 0, b; a < N; a = b) {
    b = a + 1; while (!breaks(b)) b++;
    while (P[first] && P[first][1] <= a) first++;
    if (torn && a && inside(a) && inside(a - 1)) html += '<span class="ck-n is-snip">✂</span>';
    if (starts.has(a)) html += `<span class="ck-n">${starts.get(a) + 1}</span>`;
    let text = ''; for (let i = a; i < b; i++) text += doc.text.slice(W[i].from, W[i].to).replace(/^#+\s*/, '') + (i < b - 1 ? gap(i + 1) : '');
    const c = ['ck-r', P[first + 1] && P[first + 1][0] <= a ? 'is-both' : first % 2 ? 'is-b' : 'is-a', on.some(k => P[k] && a >= P[k][0] && a < P[k][1]) && 'is-top', W[a].head && 'is-head', inside(a) && 'is-ans'].filter(Boolean).join(' ');
    html += `<u class="${c}" data-i="${a}">${esc(text)}${inside(a) ? '' : gap(b)}</u>${inside(a) ? gap(b) : ''}`;
  }
  return html;
}
/* Which word is where, in a box filled by cutHTML. */
const stretches = box => [...box.querySelectorAll('u[data-i]')].map(u => ({ node: u.firstChild, first: +u.dataset.i, words: [...u.textContent.matchAll(/\S+/g)].map(m => [m.index, m.index + m[0].length]) }));
/** The number of the word at a point of the window, or null. */
export function wordAt(box, x, y) {
  const c = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : null, r = c ? { node: c.offsetNode, at: c.offset } : document.caretRangeFromPoint ? (q => q && { node: q.startContainer, at: q.startOffset })(document.caretRangeFromPoint(x, y)) : null;
  const s = r && r.node && box.contains(r.node) && stretches(box).find(s => s.node === r.node); if (!s) return null;
  const k = s.words.findIndex(w => r.at <= w[1]); return k < 0 ? null : s.first + k;
}
/** The word with this number as a Range, to ask where it stands on the screen. */
export function wordRange(box, i) { const s = stretches(box).filter(s => s.first <= i).pop(), w = s && s.words[i - s.first]; if (!w) return null; const r = document.createRange(); r.setStart(s.node, w[0]); r.setEnd(s.node, w[1]); return r; }
/** The words a selection touches: [first, last + 1], or null. */
export function wordsIn(box, range) { const on = []; for (const s of stretches(box)) if (range.intersectsNode(s.node)) s.words.forEach(([a, b], k) => { for (let c = a; c < b; c++) if (range.comparePoint(s.node, c) === 0 && range.comparePoint(s.node, c + 1) === 0) { on.push(s.first + k); break; } }); return on.length ? [on[0], on[on.length - 1] + 1] : null; }

/** A range of the text as HTML, the question's words underlined in their colours (color(term) gives '' for the others) and the answer in gold. */
export function pieceHTML(doc, [a, b], { span = null, color = () => '' } = {}) {
  const gap = i => tidy(doc.text.slice(doc.words[i - 1].to, doc.words[i].from));
  const part = r => { if (r[1] <= r[0]) return ''; const t = tidy(textOf(doc, r)); return markup(t, tokens(t), (w, safe) => { const c = !STOP.has(w.w) && color(singular(w.w)); return c ? `<span class="aie-w is-hit" style="--c:${c}">${safe}</span>` : null; }); };
  if (!span || span[1] <= a || span[0] >= b) return part([a, b]);
  const x = Math.max(a, span[0]), y = Math.min(b, span[1]); return part([a, x]) + (x > a ? gap(x) : '') + `<span class="is-ans">${part([x, y])}</span>` + (y < b ? gap(y) : '') + part([y, b]);
}
/** Write HTML into an element only when it changed: these texts are long. Forget what was written with el._was = null. */
export const put = (el, html) => { if (el._was === html) return false; el._was = html; el.innerHTML = html; return true; };
/** Scroll one of the page's own boxes, never the page, so that an element is in its middle. */
export const centre = (box, el) => { if (!el) return; const b = box.getBoundingClientRect(), e = el.getBoundingClientRect(); box.scrollTop += e.top - b.top - (b.height - Math.min(e.height, b.height)) / 2; };
