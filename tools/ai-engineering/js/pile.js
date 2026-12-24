// The pile of collected texts for the page about near-duplicates: the 54 notes of the library, short texts made of three everyday sentences each,
// and copies of some of them, spoiled by the rules below. Everything random comes from a seed. No page code here.
import { LIBRARY } from './library.js';
import { EVERYDAY } from './everyday.js';

const lines = EVERYDAY, noteOf = title => LIBRARY.find(n => n.title === title).text;
/** The texts nobody has copied yet. */
export const PLAIN = [...LIBRARY.map(n => ({ title: n.title, text: n.text })), ...Array.from({ length: Math.floor(lines.length / 3) }, (_, i) => ({ title: 'everyday ' + (i + 1), text: lines.slice(3 * i, 3 * i + 3).join(' ') }))];
export const ADVERT = 'Subscribe to our newsletter and never miss a story again.';
/** The same facts in other words, written by hand. */
export const REWORDED = {
  'The Moon': 'Our planet’s only natural satellite needs nearly four weeks for one lap. Without an atmosphere there is nothing up there to scatter sunlight, and at noon you would still look up into darkness. It spins exactly as fast as it circles us, which is why nobody on the ground ever sees its far half.',
  Sleep: 'Grown-ups should spend no less than a third of the day in bed, or close to it. During the night our heads file away what happened and flush out rubbish. Avoid strong lamps and espresso before bedtime, or you will lie awake.',
  Bread: 'Dough grows in the bowl since tiny fungi feed on sugars and release gas. Working it by hand forms elastic strands that hold this gas in. Baking makes the shape permanent.',
  Trains: 'The first railway open to the public with locomotives driven by steam was British, and it opened almost two hundred years ago. Hardly any energy is lost where metal rolls over metal, which lets a single locomotive haul enormous loads. Record holders of our day hover over their line, held up by magnetism.',
};

/** The note about the Moon as somebody else might have copied it. */
export const EDITED = 'The Moon goes round the Earth in about four weeks. It has no air, so its sky is black even at noon. The same side always faces us, because the Moon turns once in the same time it takes to go around.';

const small = 'abcdefghijklmnopqrstuvwxyz', sentences = t => t.match(/[^.!?]+[.!?]+\s*/g) || [t];
/** Ways to spoil a copy. Each takes the text and an rng and returns { text, note }: the copy, and in words what was done to it. */
export const SPOIL = {
  /** Change this many letters into others. */
  typos: (text, r, n) => { const L = Array.from(text), at = r.shuffle(L.map((c, i) => i).filter(i => /[a-z]/i.test(L[i]))).slice(0, n); for (const i of at) { let c; do c = r.pick([...small]); while (c === L[i].toLowerCase()); L[i] = L[i] === L[i].toLowerCase() ? c : c.toUpperCase(); } return { text: L.join(''), note: `${at.length} letter${at.length === 1 ? '' : 's'} changed` }; },
  /** Leave one sentence out. */
  shorter: (text, r) => { const S = sentences(text), i = r.int(S.length); return S.length < 2 ? { text, note: 'nothing changed' } : { text: S.filter((_, j) => j !== i).join('').trim(), note: 'one sentence left out' }; },
  /** Put an advert under it. */
  advert: text => ({ text: `${text.trim()} ${ADVERT}`, note: 'an advert added' }),
  /** Move the first sentence to the end. */
  turned: text => { const S = sentences(text); return { text: [...S.slice(1), S[0]].map(s => s.trim()).join(' '), note: 'its first sentence moved to the end' }; },
};
/** A pile of n texts: [{ title, text, of, note }]. `of` is the number of the text a copy was made from (null for the others). */
export function makePile(n, r) {
  const titles = Object.keys(REWORDED), nCopies = Math.round(n * 0.2), nPlain = n - nCopies - titles.length, first = PLAIN.filter(t => titles.includes(t.title));
  const base = r.shuffle([...first, ...r.shuffle(PLAIN.filter(t => !titles.includes(t.title))).slice(0, nPlain - first.length)]), out = base.map(t => ({ ...t, of: null, note: '' }));
  for (const t of titles) { const of = base.findIndex(b => b.title === t); out.push({ title: t, text: REWORDED[t], of, note: 'the same in other words', reworded: true }); }
  const kinds = ['same', 'typos', 'shorter', 'advert', 'typos', 'turned', 'both', 'typos'];
  for (let i = 0; i < nCopies; i++) {
    const of = r.int(base.length), kind = kinds[i % kinds.length], t = base[of].text, long = Array.from(t).length; let c;
    if (kind === 'same') c = { text: t, note: 'nothing changed' };
    else if (kind === 'typos') c = SPOIL.typos(t, r, Math.max(1, Math.round(long * r.range(0.004, 0.09))));
    else if (kind === 'both') { const a = SPOIL.typos(t, r, Math.max(1, Math.round(long * r.range(0.01, 0.05)))), b = SPOIL.shorter(a.text, r); c = { text: b.text, note: `${a.note}, ${b.note}` }; }
    else c = SPOIL[kind](t, r);
    out.push({ title: base[of].title, text: c.text, of, note: c.note });
  }
  return out;
}
export { noteOf };
