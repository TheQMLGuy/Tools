// Rule books for writing in an exact form. A rule book is asked before every pick: which pieces may come now? All others are crossed out, and the chances of
// the rest are raised until they add up to 1. No page code here (tested in qa/aie/t-form.mjs against Python's json module and against a list of every record the form allows).
import { PIECES, END, LAST, chancesOf } from './orders.js';

export const LONG = 40;                                                      // a text is cut off after this many pieces
/* A form is a list of fields: { name, kind: 'one' (of a few choices) | 'number' (from lo to hi) | 'yesno' | 'word' (any word in quotes), of: ['tea', …, null], lo, hi }. */

/** Which text stands behind each piece. Field names and choices that the model never read get one of its spare places. text[i] is null for a spare place not in use;
    `lost` holds the words for which no place was left. */
export function dictionary(form) {
  const text = PIECES.map(p => (p.charCodeAt(0) === 1 ? null : p === END ? '' : p)), at = new Map(text.map((t, i) => [t, i])), lost = []; at.delete(null); at.delete('');
  const add = t => { if (at.has(t)) return; const i = text.indexOf(null); if (i < 0) { lost.push(t); return; } text[i] = t; at.set(t, i); };
  for (const f of form) add(keyOf(f.name)); for (const f of form) if (f.kind === 'one') f.of.forEach(v => add(valueOf(v)));
  const kind = text.map((t, i) => (t === null ? null : PIECES[i] === END ? 'end' : t === '{' ? 'open' : t === '}' ? 'close' : t === ',' ? 'comma' : /^\d$/.test(t) ? 'digit' : t === 'true' || t === 'false' || t === 'null' ? 'const' : t[0] === '"' ? (t.endsWith('":') ? 'key' : 'word') : 'bare'));
  return { text, kind, at, lost, end: PIECES.indexOf(END) };
}
const keyOf = name => JSON.stringify(name) + ':', valueOf = v => (v === null ? 'null' : JSON.stringify(v));

/** The pieces written one after another, with the spaces a person would put: none after {, none before } and the comma, none inside a number. One string per piece. */
export function spellOut(D, ids) {
  return ids.map((id, i) => { const t = D.text[id], b = i ? D.kind[ids[i - 1]] : null, k = D.kind[id]; return (b === null || b === 'open' || k === 'close' || k === 'comma' || k === 'end' || (k === 'digit' && b === 'digit') ? '' : ' ') + t; });
}

/* ---------- the rule books ---------- */
// A book has a `start` state and two questions: why(state, piece) gives '' when the piece may come, or the reason why not; next(state, piece) is the state after it.
// It crosses out every piece after which the text can no longer be finished with the pieces there are.

/** Anything goes. */
export const noBook = () => ({ name: 'none', start: { key: '' }, why: () => '', next: s => s });

/** Valid JSON of any shape: fields in any number, records inside records. It has to remember how many records are still open. */
export function jsonBook(D) {
  const st = (phase, depth, zero = false) => ({ key: `${phase}${depth}${zero}`, phase, depth, zero });
  const why = (s, i) => {
    const k = D.kind[i]; if (k === 'bare') return 'not JSON';
    if (s.phase === 'value') return k === 'open' || k === 'word' || k === 'digit' || k === 'const' ? '' : k === 'end' ? 'not finished' : 'a value is due';
    if (s.phase === 'first') return k === 'key' || k === 'close' ? '' : k === 'end' ? 'not finished' : 'a field name is due';
    if (s.phase === 'name') return k === 'key' ? '' : k === 'end' ? 'not finished' : 'a field name is due';
    if (s.phase === 'number' && k === 'digit') return s.zero ? 'no digit after a 0' : '';
    if (s.depth) return k === 'comma' || k === 'close' ? '' : k === 'end' ? 'not finished' : 'a comma or } is due';
    return k === 'end' ? '' : 'the text is complete';
  };
  const next = (s, i) => { const k = D.kind[i];
    return k === 'open' ? st('first', s.depth + 1) : k === 'key' ? st('value', s.depth) : k === 'comma' ? st('name', s.depth) : k === 'close' ? st('after', s.depth - 1) : k === 'digit' ? st('number', s.depth, s.phase === 'value' ? D.text[i] === '0' : s.zero) : k === 'end' ? st('done', 0) : st('after', s.depth); };
  return { name: 'json', start: st('value', 0), why, next };
}

/** Exactly the form: one record, every field once, in any order, each value of its kind. It remembers which fields are written and the digits of a number begun. */
export function formBook(D, form) {
  const st = (phase, have, field = null, digits = '') => ({ key: [phase, form.map((f, i) => (have.has(i) ? 1 : 0)).join(''), field, digits].join('|'), phase, have, field, digits });
  const keys = new Map(form.map((f, i) => [D.at.get(keyOf(f.name)), i])), lists = form.map(f => (f.kind === 'one' ? new Set(f.of.map(v => D.at.get(valueOf(v)))) : null));
  const fits = (f, d) => { for (let n = f.lo; n <= f.hi; n++) if (String(n).startsWith(d)) return true; return false; }, whole = (f, d) => d !== '' && !(d.length > 1 && d[0] === '0') && +d >= f.lo && +d <= f.hi;
  const left = s => form.filter((f, i) => !s.have.has(i)).map(f => f.name), after = (s, k) => { const m = left(s); if (k === 'comma') return m.length ? '' : 'nothing is missing'; if (k === 'close') return !m.length ? '' : m.length === 1 ? `${m[0]} is missing` : `${m.length} fields missing`; return null; };
  const why = (s, i) => {
    const k = D.kind[i], t = D.text[i]; if (k === 'end') return s.phase === 'closed' ? '' : 'not finished';
    if (s.phase === 'open') return k === 'open' ? '' : '{ must come first';
    if (s.phase === 'closed') return 'the record is closed';
    if (s.phase === 'name') { if (k === 'close') return form.length ? after(s, k) : ''; if (k !== 'key') return 'a field name is due'; const f = keys.get(i); return f === undefined ? 'no such field' : s.have.has(f) ? `${form[f].name} is written` : ''; }
    if (s.phase === 'value') { const f = form[s.field];
      if (f.kind === 'one') return lists[s.field].has(i) ? '' : 'not on the list'; if (f.kind === 'yesno') return t === 'true' || t === 'false' ? '' : 'not true or false'; if (f.kind === 'word') return k === 'word' ? '' : 'not in quotes';
      return k !== 'digit' ? 'not a number' : fits(f, t) ? '' : `not from ${f.lo} to ${f.hi}`; }
    if (s.phase === 'number') { const f = form[s.field]; if (k === 'digit') return fits(f, s.digits + t) ? '' : `not from ${f.lo} to ${f.hi}`; if (!whole(f, s.digits)) return `not from ${f.lo} to ${f.hi}`; }
    return after(s, k) ?? 'a comma or } is due';
  };
  const next = (s, i) => { const k = D.kind[i];
    if (k === 'open') return st('name', new Set()); if (k === 'key') { const f = keys.get(i); return st('value', new Set([...s.have, f]), f); } if (k === 'comma') return st('name', s.have); if (k === 'close') return st('closed', s.have); if (k === 'end') return st('done', s.have);
    return k === 'digit' && form[s.field].kind === 'number' ? st('number', s.have, s.field, s.digits + D.text[i]) : st('after', s.have, s.field); };
  return { name: 'form', start: st('open', new Set()), why, next, left };
}

/* ---------- writing ---------- */
/** A writer for one customer (`words`) and one rule book. guess(before, state) gives the list of guesses at a place, best first: [{ id, p: the model's chance, q: after the
    crossing out, why }], and `kept`, the chance the allowed pieces had together. write(next) writes one text; next() gives the random numbers, or null takes the likeliest
    allowed piece every time. Lists already worked out are remembered. */
export function writer(M, D, words, book) {
  const lists = new Map(), use = D.text.map((t, i) => i).filter(i => D.text[i] !== null);
  const guess = (before, state) => {
    const key = before.slice(-LAST).join(',') + '#' + state.key; let L = lists.get(key); if (L) return L;
    const p = chancesOf(M, words, before.slice(-LAST).map(i => PIECES[i])), sum = use.reduce((s, i) => s + p[i], 0), rows = use.map(i => ({ id: i, p: p[i] / sum, q: 0, why: book.why(state, i) }));
    const kept = rows.reduce((s, g) => s + (g.why ? 0 : g.p), 0); for (const g of rows) g.q = g.why ? 0 : g.p / kept; rows.sort((a, b) => b.p - a.p || a.id - b.id); lists.set(key, L = { rows, kept, open: rows.filter(g => !g.why).length }); return L;
  };
  const write = next => {
    const ids = [], steps = []; let s = book.start;
    while (ids.length < LONG) { const L = guess(ids, s), u = next ? next() : null; let lo = 0, g = null; for (const x of L.rows) { if (x.why) continue; g = x; if (u === null || u < lo + x.q) break; lo += x.q; } if (u !== null && lo + g.q <= u) lo = 1 - g.q;
      steps.push({ ...g, u, lo, hi: lo + g.q, kept: L.kept, open: L.open, state: s }); s = book.next(s, g.id); ids.push(g.id); if (g.id === D.end) break; }
    return { ids, steps, whole: ids[ids.length - 1] === D.end };
  };
  return { guess, write };
}

/* ---------- what the program that waits for the record says ---------- */
/** Read a finished text the way a program does: { text, read: could JSON.parse read it, error, value, fits: does it have the form, wrong: the first thing that does not fit }. */
export function receive(D, form, out) {
  const text = spellOut(D, out.ids).join(''); let value; try { value = JSON.parse(text); } catch (e) { return { text, read: false, error: String(e.message), fits: false, wrong: '' }; }
  const wrong = misfit(form, value, out.ids.filter(i => D.kind[i] === 'key').map(i => JSON.parse(D.text[i].slice(0, -1)))); return { text, read: true, error: '', value, fits: !wrong, wrong };
}
/** The first way in which a value fails the form, or ''. `names`: the field names in the order written, to find one written twice. */
export function misfit(form, value, names) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'it is not a record';
  const twice = names.find((n, i) => names.indexOf(n) !== i); if (twice !== undefined) return `${twice} is written twice`;
  for (const f of form) if (!Object.hasOwn(value, f.name)) return `${f.name} is missing`;
  for (const n of Object.keys(value)) if (!form.some(f => f.name === n)) return `${n} is not in the form`;
  for (const f of form) { const v = value[f.name], good = f.kind === 'one' ? f.of.includes(v) : f.kind === 'yesno' ? typeof v === 'boolean' : f.kind === 'word' ? typeof v === 'string' : Number.isInteger(v) && v >= f.lo && v <= f.hi; if (!good) return `${f.name} is ${JSON.stringify(v)}`; }
  return '';
}
/** Does the record say what was ordered? Only fields that the form has and the order names count. */
export const asOrdered = (form, value, want) => form.every(f => !Object.hasOwn(want, f.name) || value[f.name] === want[f.name]);

/** The place where a text first leaves a rule book: the number of the piece, and the reason. null: it never does (a text that was cut off leaves it at its end). */
export function breaksAt(book, out) {
  let s = book.start; for (let i = 0; i < out.ids.length; i++) { const why = book.why(s, out.ids[i]); if (why) return { i, why }; s = book.next(s, out.ids[i]); } return out.whole ? null : { i: out.ids.length, why: 'cut off' };
}
