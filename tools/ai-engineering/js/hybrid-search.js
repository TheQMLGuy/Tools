// One question, two searches, one joined list, and a second look at its first few. The maths is in hybrid.js and text.js (checked
// against SQLite, scikit-learn and a Python version in qa/aie). Every note, place and number a sentence names is read from the result.
import { Transport, ui, theme, esc } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { ASKED } from './asked.js';
import { EVERYDAY } from './everyday.js';
import { STOP, analyse, buildIndex, bm25Search, ranked, singular, level } from './text.js';
import { NEAR, learn, embedNotes, meaningSearch, join, lookAgain, placeOfAnswer, readTogether } from './hybrid.js';
import { askBox, stageCard, rankList, noteCard, storyCard, experiments, make, fillIn, f3, plural, times, names } from './aie.js';

const ROWS = 8, HIGH = 27, TOTAL = 4, KS = [0, 1, 2, 3, 4, 5, 7, 10, 20, 40, 60, 100], USUAL = { k: 60, depth: 5, by: 'places', n: 5 };
// The question the page opens with is not one of the thirty: it was looked for, because it shows both searches wrong and the joined
// list right. 88 more were tried to find it (qa/aie/tried.mjs), so 118 in all.
const TRIED = 118, FIRST = { short: 'helmet', q: 'does a helmet help in an accident', marks: new Map([[LIBRARY.find(d => d.title === 'Bicycles').id, 2]]) }, PREPARED = [FIRST, ...ASKED];
const model = learn(EVERYDAY);
// walk: null = finished, a number = that many steps taken. look: the second look is on. picked: the note the visitor chose, null to
// follow the page. word: the question word whose reading is open. touch: the dial moved last. A, B: the two rankings; J joined; L after the look.
const S = { docs: LIBRARY.map(d => ({ ...d })), q: FIRST.q, marks: FIRST.marks, o: { ...USUAL }, look: false, picked: null, open: 0, word: null, walk: null, touch: null, ix: null, vec: null, A: [], B: [], J: [], L: [], thirty: null, shared: 0 };

const f2 = v => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2).replace('-', '−')), title = id => S.docs[id].title, B = t => `<b>${esc(t)}</b>`, f4 = v => v.toFixed(4), cap = s => s[0].toUpperCase() + s.slice(1), quoted = l => l.map(t => `"${t}"`);
const placeOf = (list, id) => list.findIndex(d => d.id === id) + 1, inPlace = p => (p ? `in place ${p}` : 'nowhere on the list'), handed = p => (p && p <= S.o.depth ? p : 0);
const terms = () => [...new Set(analyse(S.q).map(t => t.term))], right = () => { for (const [id, m] of S.marks || []) if (m === 2) return id; return null; };
const blue = () => theme.series(0), orange = () => theme.series(1);

/* ---------- searching ---------- */
const byWords = q => ranked(bm25Search(S.ix, q).docs), byMeaning = q => ranked(meaningSearch(model, S.vec, S.ix, q).docs);
let bench = [];                                      // the thirty questions, searched both ways; joined again whenever a dial moves
function grade() {
  const P = bench.map(({ a, A, B }) => { const J = join([A, B], S.o); return [A, B, J, lookAgain(model, a.q, S.docs, J, S.o.n)].map(l => placeOfAnswer(l, a.marks)); });
  S.shared = bench.filter(({ a, A, B }) => { const J = join([A, B], S.o), top = J.filter(d => level(d.score, J[0].score)); return top.length > 1 && top.some(d => a.marks.get(d.id) === 2); }).length;
  S.thirty = [0, 1, 2, 3].map(i => ({ first: P.filter(p => p[i] === 1).length, five: P.filter(p => p[i] && p[i] <= 5).length }));
}
/** The notes changed: index and vectors again. The words' directions stay as they were learned. */
function reindex() { S.ix = buildIndex(S.docs); S.vec = embedNotes(model, S.docs); bench = ASKED.map(a => ({ a, A: byWords(a.q), B: byMeaning(a.q) })); grade(); }
function search() {
  S.A = byWords(S.q); S.B = byMeaning(S.q); S.J = join([S.A, S.B], S.o); S.L = lookAgain(model, S.q, S.docs, S.J, S.o.n);
  S.walk = null; story.hush(); transport.pause(); transport.rearm();
}

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'ask the library', value: S.q, placeholder: 'type a question', onInput: v => { S.q = v; const p = PREPARED.find(x => x.q === v.trim()); S.marks = p ? p.marks : null; pick.value = p ? p.q : ''; fresh(); } });
ask.el.classList.add('hy-ask');
const pick = make('select', 'lab-select'); pick.setAttribute('aria-label', 'pick a prepared question');
pick.innerHTML = '<option value="">prepared questions</option>' + [['both searches wrong', [FIRST]], ['asked with a name', ASKED.slice(0, 8)], ['asked in other words', ASKED.slice(8)]].map(([l, qs]) => `<optgroup label="${l}">${qs.map(x => `<option>${esc(x.q)}</option>`).join('')}</optgroup>`).join('');
ask.input.after(pick); pick.addEventListener('change', () => { if (pick.value) askNow(pick.value); });
function askNow(q) { const p = PREPARED.find(x => x.q === q); S.q = q; S.marks = p ? p.marks : null; ask.set(q, true); pick.value = p ? q : ''; fresh(); }
/** A new question: follow it from the start again. */
function fresh() { S.picked = null; S.word = null; S.touch = null; S.look = false; note.editing = false; changed(); }

const three = make('div', 'aie-card hy-three'); document.querySelector('#three').appendChild(three);
const column = cls => { const c = three.appendChild(make('div', cls)), head = c.appendChild(make('div', 'hy-head')); return { el: c, head, list: rankList(c, { max: ROWS, rowHeight: HIGH, onPick: openNote }) }; };
const lines = cls => { const g = three.appendChild(make('div', cls)); g.innerHTML = `<svg viewBox="0 0 46 ${ROWS * HIGH}" height="${ROWS * HIGH}" preserveAspectRatio="none" aria-hidden="true"></svg>`; return g.firstChild; };
const colA = column('hy-w'), linA = lines('hy-l'), colJ = column('hy-j'), linB = lines('hy-r'), colB = column('hy-m');
const bLook = ui.button(colJ.el, { label: 'look again', kind: 'act', onClick: () => { S.look = !S.look; S.walk = null; S.touch = null; S.picked = null; story.hush(); transport.pause(); transport.rearm(); show(); } });
const note = noteCard('#note', {
  onText: text => { S.picked = S.open; S.docs[S.open].text = text; reindex(); changed(); },
  onNew: () => { const n = S.docs.length; S.docs.push({ id: n, title: `Your note ${n - LIBRARY.length + 1}`, topic: 'yours', text: 'Always wear a helmet. If you have an accident it can save your life.' }); S.picked = n; S.word = null; note.editing = true; reindex(); changed(); },
});
const sees = note.el.appendChild(make('div', 'hy-sees')), wordCard = stageCard('#note', 'a word'); ui.button(ui.row(wordCard.head), { label: 'back to the note', onClick: () => { S.word = null; show(); } });
ask.chips.addEventListener('click', e => { const b = e.target.closest('button[data-t]'); if (!b) return; const t = b.dataset.t; S.word = S.word === t ? null : t; note.editing = false; show(); [...ask.chips.querySelectorAll('button')].find(x => x.dataset.t === t)?.focus({ preventScroll: true }); });
const story = storyCard('#story'), side = document.querySelector('#side');

const runCard = ui.card(side, 'Follow the question');
const transport = new Transport(runCard, { speed: 0.6, onStep: stepOnce, onReset: () => { S.walk = null; S.look = false; S.touch = null; S.picked = null; S.word = null; story.hush(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '36px';
const dials = ui.card(side, 'How they are joined');
const bySeg = ui.seg(dials, { options: [['places', 'by place'], ['scores', 'by raw score']], value: S.o.by, onChange: v => { S.o.by = v; touched('by'); } });
const kDial = ui.slider(dials, { label: 'k', min: 0, max: KS.length - 1, step: 1, value: KS.indexOf(S.o.k), format: v => String(KS[v]), onInput: v => { S.o.k = KS[v]; S.o.by = 'places'; bySeg.set('places', true); touched('k'); }, hint: '0: a first place is worth most. 60: being on both lists is.' });
const depthDial = ui.slider(dials, { label: 'notes from each list', min: 1, max: ROWS, step: 1, value: S.o.depth, format: v => String(v), onInput: v => { S.o.depth = v; touched('depth'); } });
const nDial = ui.slider(dials, { label: 'look again at the first', min: 2, max: 10, step: 1, value: S.o.n, format: v => String(v), onInput: v => { S.o.n = v; touched('n'); S.look = true; show(); } });
function touched(what) { grade(); S.touch = what; S.picked = null; S.word = null; note.editing = false; changed(); }
function setDials(o) { S.o = { ...USUAL, ...o }; bySeg.set(S.o.by, true); kDial.set(KS.indexOf(S.o.k), true); depthDial.set(S.o.depth, true); nDial.set(S.o.n, true); grade(); }
const thirtyCard = ui.card(side, 'All thirty questions'), thirty = ui.table(thirtyCard, [{ key: 'name', label: 'right note', text: true }, { key: 'first', label: 'first', format: v => String(v) }, { key: 'five', label: 'in the first 5', format: v => String(v) }], []);
const thirtyHint = thirtyCard.appendChild(make('div', 'lab-field-hint'));

/* ---------- experiments ---------- */
function preset({ q, look = false, ...o }) { setDials(o); S.docs = LIBRARY.map(d => ({ ...d })); reindex(); askNow(q); S.look = look; if (look) show(); }
/** Where a note stands on the joined list, and the notes it is level with there. */
function standing(id) { const p = placeOf(S.J, id), even = p ? S.J.filter(d => d.id !== id && level(d.score, S.J[p - 1].score)) : []; return even.length ? `in place ${p}, level with ${names(even.map(d => title(d.id)))}` : inPlace(p); }
const tell = (step, head, body, math) => story.say({ step, title: head, body, math });
/** The question's words that these notes have, in the question's order. */
const shared = ds => terms().filter(t => ds.some(d => S.ix.tf[d.id].has(t)));
experiments(ui.card(side, 'Try this'), [
  { title: 'Ask for a name', text: 'One search has never read "Cristofori".', run: () => {
    preset({ q: 'what did Cristofori build' }); const r = right(), b = S.B[0], blind = terms().filter(t => !model.knows(t)), left = terms().filter(t => model.knows(t)), n = S.ix.df.get(blind[0]) || 0;
    tell('a name', S.A[0].id === r ? 'Names are for the search by words' : 'Even the words miss it', `"${esc(cap(blind[0]))}" is in ${plural(n, 'note')}, and the search by words puts ${B(title(S.A[0].id))} first. The search by meaning has never read the name. It is left with ${names(quoted(left))} and answers ${B(title(b.id))}; it has the right note ${inPlace(placeOf(S.B, r))}. Joined, the right note is ${standing(r)}.`, sums());
  } },
  { title: 'Ask in other words', text: 'No note says "message", "travel" or "wifi".', run: () => {
    preset({ q: 'how does a message travel over wifi' }); const r = right(), b = S.B[0], T = terms(), like = T.map(t => [t, nearestIn(r, t)]).filter(x => x[1]).sort((x, y) => y[1].like - x[1].like)[0];
    tell('other words', S.A.length ? 'The words mislead' : 'The words find nothing at all', `${S.A.length ? '' : `Not one of ${names(quoted(T))} is in any note. `}The search by meaning puts ${B(title(b.id))} first with ${f2(b.score)}${like ? `. It has read "${esc(like[0])}" in the same company as "${esc(like[1].w)}", and that word is in the right note` : ''}. ${b.id === r ? 'That is the note that answers.' : `The right one is ${inPlace(placeOf(S.B, r))}.`} Press ${B(T[0])} above to see what it has read.`, sums());
  } },
  { title: 'Watch joining make it worse', text: 'One search is right, and the other one spoils it.', run: () => {
    preset({ q: 'can I drink an espresso before bed' }); const r = right(), j = placeOf(S.J, r), b = placeOf(S.B, r), over = S.J.slice(0, j - 1).filter(d => d.places[0] && d.places[1]).map(d => title(d.id)), l = placeOf(S.L, r);
    tell('it can fail', b === 1 && j > 1 ? 'Joining made it worse' : `The right note is in place ${j}`, `By meaning ${B(title(r))} comes ${b === 1 ? 'first, and that is right' : inPlace(b)}. By words it is ${inPlace(placeOf(S.A, r))}: the notes there only share ${names(quoted(shared(S.A)))}. ${over.length ? `${names(over)} ${over.length === 1 ? 'is' : 'are'} on both lists, and two middling places add up to more than one first place. ` : ''}Joined, the right note is only number ${j}. ${l < j ? 'Now press <b>look again</b>.' : ''}`, sums());
  } },
  { title: 'Add the raw scores', text: 'Points by words plus points by meaning.', run: () => {
    const q = 'why do cars get stuck for no reason'; preset({ q }); const p = placeOf(S.J, right()), was = S.thirty[2]; preset({ q, by: 'scores' }); const r = right(), a = S.J[0], hi = S.A[0].score, hb = S.B[0].score;
    tell('raw scores', a.id === r ? 'It works this time' : 'The louder search decides', `Here the words pay up to ${f2(hi)} and the meaning up to ${f2(hb)}, so the sum mostly follows the words. ${B(title(a.id))} comes first, and the right note, ${B(title(r))}, is ${inPlace(placeOf(S.J, r))}. Joined by place it was ${inPlace(p)}. Over all thirty questions it is among the first five ${S.thirty[2].five} times by raw score and ${was.five} times by place.`, sums());
  } },
  { title: 'Fool the second look', text: '"Crash" means two things.', run: () => {
    preset({ q: 'what do I do when my code crashes', look: true }); const r = right(), a = S.L[0], j = placeOf(S.J, r), l = placeOf(S.L, r), hit = a.look.parts.filter(p => p.value === 1).map(p => p.word), mine = S.L.find(d => d.id === r).look;
    tell('it can fail', l > j ? 'The second look makes it worse' : 'The second look holds', `Joined, ${B(title(r))} was ${standing(r)}. Now ${B(title(a.id))} leads with ${f2(a.look.mark)} because of ${names(quoted(hit))}: "${esc(a.look.text)}" The rule takes the same word for the same thing. The right note gets ${f2(mine.mark)} and drops to place ${l}. A trained model weighs the words around it too, and is harder to fool.`, lookSums());
  } },
], { state: S, keep: ['docs', 'q', 'marks', 'o', 'look', 'picked', 'word', 'walk', 'touch'], redraw: was => {
  setDials(S.o); reindex(); ask.set(S.q, true); pick.value = PREPARED.some(x => x.q === S.q) ? S.q : ''; note.editing = false; changed(); S.walk = was.walk; S.touch = was.touch; show();
} });

/* ---------- stepping ---------- */
// 1 = search by words, 2 = search by meaning, 3 = join, 4 = look again.
function walk() { const all = S.walk === null, at = all ? TOTAL : S.walk; return { at, all, words: at > 0, mean: at > 1, join: at > 2, look: all ? S.look : at > 3 }; }
function stepOnce() { S.walk = (S.walk ?? 0) + 1; S.touch = null; S.picked = null; S.word = null; note.editing = false; story.hush(); S.look = S.walk >= TOTAL; show(); return S.walk >= TOTAL; }

/* ---------- drawing the page ---------- */
function openNote(id) { S.picked = id; S.word = null; note.editing = false; S.touch = null; story.hush(); show(); }
function changed() { search(); show(); }
/** The word of a note nearest to a question word: { w, like }, or null when the word has no direction. */
function nearestIn(id, t) { if (!model.knows(t)) return null; let best = null; for (const w of S.ix.tf[id].keys()) { const l = model.like(t, w); if (!best || l > best.like) best = { w, like: l }; } return best; }
function dress(col, r, cut) { for (const el of col.list.el.querySelectorAll('.aie-row')) { const id = +el.dataset.id; el.classList.toggle('is-right', id === r); el.classList.toggle('is-cut', cut(id)); } }
function show() {
  const w = walk(), r = right(), M = w.look ? S.L : S.J, now = w.at === 1 ? S.A : w.at === 2 ? S.B : M;
  S.open = S.picked !== null && S.docs[S.picked] ? S.picked : (now[0] || S.J[0] || { id: 0 }).id;
  drawChips();
  const where = list => (r === null ? '' : `<small><b>✓</b> right note: ${placeOf(list, r) ? `place ${placeOf(list, r)}` : 'not found'}</small>`), wait = '<small>not yet</small>';
  colA.head.innerHTML = `<i style="--c:${blue()}"></i>by words <span>BM25</span>${w.words ? where(S.A) : wait}`; colB.head.innerHTML = `<i style="--c:${orange()}"></i>by meaning <span>cosine</span>${w.mean ? where(S.B) : wait}`;
  colJ.head.innerHTML = `${w.look ? 'second look <span>share covered</span>' : `joined <span>${S.o.by === 'places' ? `1 ÷ (${S.o.k} + place)` : 'raw scores added'}</span>`}${w.join ? where(M) : wait}`;
  const plain = (list, color) => list.map(d => ({ id: d.id, title: title(d.id), text: f2(d.score), parts: [{ value: d.score, color }] })), fm = S.o.by === 'places' ? f4 : f2;
  const move = d => { const by = d.was - placeOf(S.L, d.id); return by > 0 ? ` ▲${by}` : by < 0 ? ` ▼${-by}` : ''; };
  const rowJ = M.map(d => (!w.look ? { id: d.id, title: title(d.id), text: fm(d.score), parts: [{ value: d.parts[0], color: blue() }, { value: d.parts[1], color: orange() }] }
    : d.look ? { id: d.id, title: title(d.id) + move(d), text: f2(d.look.mark), parts: [{ value: d.look.mark, color: theme.c('--gilt') }] } : { id: d.id, title: title(d.id), text: '–', parts: [] }));
  const picked = S.open, none = terms().length ? null : 'Ask something above.', far = list => id => w.join && placeOf(list, id) > S.o.depth;
  colA.list.set(w.words ? plain(S.A, blue()) : [], { picked, empty: !w.words ? 'Press step.' : none || 'No note uses any of these words.' }); colB.list.set(w.mean ? plain(S.B, orange()) : [], { picked, empty: !w.mean ? 'Not asked yet.' : none || 'It has never read any of these words.' });
  colJ.list.set(w.join ? rowJ : [], { picked, top: w.look ? 1 : null, empty: !w.join ? 'Not joined yet.' : none || 'Neither search found anything.' });
  dress(colA, r, far(S.A)); dress(colB, r, far(S.B)); dress(colJ, r, id => w.look && !S.L.find(d => d.id === id).look);
  drawLines(linA, w.join ? M : [], S.A, true); drawLines(linB, w.join ? M : [], S.B, false);
  bLook.textContent = w.look ? 'undo the look' : 'look again'; bLook.disabled = !S.J.length;
  drawNote(w); drawWord();
  thirty.set(['by words', 'by meaning', S.o.by === 'places' ? 'joined' : 'joined, raw', 'second look'].map((name, i) => ({ name, ...S.thirty[i] })), { hl: (x, i) => i === (w.look ? 3 : 2), follow: false });
  thirtyHint.textContent = `Questions and right notes were written down before any search was run.${S.shared ? ` Joined, ${S.shared} right notes share the first place; then the one that comes earlier in the library goes first.` : ''}`;
  runHint.innerHTML = w.all ? (S.look ? 'Pick another question, or try an experiment below.' : 'Start here. Press <b>step</b> to see each list being made.') : w.look ? 'That was the whole chain. Press <b>reset</b>, or pick another question.' : 'Press <b>step</b> for the next stage, or <b>run</b> to go on.';
  story.show(words(w));
}
// From each place on a list to the place on the joined one. The open note and the right one are drawn strong.
function drawLines(svg, M, list, leftSide) {
  svg.innerHTML = M.slice(0, ROWS).map((d, j) => {
    const i = handed(placeOf(list, d.id)) - 1; if (i < 0) return '';
    const a = (i + 0.5) * HIGH, b = (j + 0.5) * HIGH, [y1, y2] = leftSide ? [a, b] : [b, a], strong = d.id === S.open || d.id === right();
    return `<path d="M2 ${y1} C 24 ${y1}, 22 ${y2}, 44 ${y2}" stroke="${leftSide ? blue() : orange()}" stroke-width="${strong ? 3 : 1.5}" opacity="${strong ? 1 : 0.45}"/>`;
  }).join('');
}
// The question's words: what each of the two searches can do with them. Blue square: in the notes. Orange square: it has a direction.
function drawChips() {
  const seen = new Set(), out = [];
  for (const { w: raw } of analyse(S.q, { stop: false, plurals: false })) {
    if (STOP.has(raw)) { out.push(`<span class="aie-chip is-off" title="a common word, dropped">${esc(raw)}</span>`); continue; }
    const t = singular(raw); if (seen.has(t)) continue; seen.add(t); const n = S.ix.df.get(t) || 0, met = model.met.get(t) || 0, k = model.knows(t);
    out.push(`<button type="button" class="aie-chip${!n && !k ? ' is-unknown' : ''}" data-t="${esc(t)}" aria-pressed="${S.word === t}"><i style="--c:${blue()}${n ? '' : ';opacity:.15'}"></i>${esc(t)}<span>${n ? `in ${plural(n, 'note')}` : 'in no note'}, ${k ? `read ${times(met)}` : met ? 'read once: too few' : 'never read'}</span><i style="--c:${orange()}${k ? '' : ';opacity:.15'}"></i></button>`);
  }
  ask.chips.innerHTML = out.join('') || 'Type a question to see its words.';
}
function drawNote(w) {
  const id = S.open, d = S.docs[id], T = terms(), a = S.A.find(x => x.id === id), m = meaningSearch(model, S.vec, S.ix, S.q).docs[id], look = w.look ? S.L.find(x => x.id === id)?.look : null, from = look && look.mark > 0 ? d.text.indexOf(look.text) : -1;
  note.el.hidden = S.word !== null; wordCard.el.hidden = S.word === null;
  note.set({ id, title: d.title, text: d.text, mark: t => {
    const term = singular(t.w), back = from >= 0 && t.from >= from && t.to <= from + look.text.length ? 'var(--gilt-wash)' : ''; if (STOP.has(t.w)) return back ? { back } : null;
    if (T.includes(term)) return { back, hit: true, color: blue(), title: 'the same word' };
    const near = T.map(q => [q, model.like(q, term)]).filter(x => x[1] >= NEAR).sort((x, y) => y[1] - x[1])[0]; return near ? { back, hit: true, color: orange(), title: `near "${near[0]}": ${f2(near[1])}` } : back ? { back } : null;
  } });
  const cell = (c, x) => `<span class="${c}">${x}</span>`, of = (parts, t) => (parts ? parts.find(p => p.term === t).value : 0);
  sees.innerHTML = T.length && !note.editing ? cell('is-head is-name', 'what each search sees') + cell('is-head', 'by words') + cell('is-head', 'by meaning') + T.map(t => cell('is-name', esc(t)) + cell('', w.words && of(a?.parts, t) ? f2(of(a.parts, t)) : w.words ? '0' : '…') + cell('', !w.mean ? '…' : model.knows(t) ? f2(of(m.parts, t)) : 'blind')).join('')
    + cell('is-name is-sum', 'score') + cell('is-sum', w.words ? f2(a ? a.score : 0) : '…') + cell('is-sum', w.mean ? f2(m.score) : '…') : '';
}
function drawWord() {
  const t = S.word; if (t === null) return;
  const met = model.met.get(t) || 0, n = S.ix.df.get(t) || 0, has = EVERYDAY.filter(l => analyse(l).some(x => x.term === t)), near = model.nearest(t, 7);
  wordCard.title(`the word: ${t}`);
  wordCard.body.innerHTML = `<p class="hy-say">${n ? `By words: found in ${names(S.docs.filter((d, i) => S.ix.tf[i].has(t)).map(d => d.title), 4)}.` : 'By words: in no note, so it brings nothing.'}<br>${model.knows(t) ? `By meaning: read ${times(met)} in ${EVERYDAY.length} sentences. Nearest to it:` : met ? 'By meaning: read once. A word needs two readings to get a direction, so this search ignores it.' : 'By meaning: never read, so this search is blind to it.'}</p>`
    + (near.length ? `<div class="hy-near">${near.map(x => `<span class="aie-chip">${esc(x.w)}<span>${f2(x.like)}</span></span>`).join('')}</div>` : '')
    + (has.length ? `<div class="hy-read">${has.slice(0, 5).map(l => bold(l, t)).join('\n')}${has.length > 5 ? `\n… and ${plural(has.length - 5, 'more sentence')}` : ''}</div>` : '');
}
/** A sentence it has read, with the word in bold. */
function bold(line, t) { let out = '', at = 0; for (const x of analyse(line)) if (x.term === t) { out += esc(line.slice(at, x.from)) + `<b>${esc(line.slice(x.from, x.to))}</b>`; at = x.to; } return out + esc(line.slice(at)); }
theme.onChange(() => show());

/* ---------- the story: the arithmetic of what is on screen ---------- */
const table = rows => { const wide = Math.max(...rows.map(r => r[0].length)); return rows.map(([a, b]) => `${esc(a)}${' '.repeat(wide - a.length)}  ${b}`).join('\n'); };
/** The joining sums of the notes that matter: the first, the right one, and the leaders of the two lists. */
function sums(ids = [...new Set([S.J[0]?.id, right(), S.A[0]?.id, S.B[0]?.id])].filter(id => id !== undefined && id !== null)) {
  if (!S.J.length) return '';
  const f = S.o.by === 'places' ? f4 : f2, got = S.J.filter(d => ids.includes(d.id)), part = (d, i) => (!d.places[i] ? '0' : S.o.by === 'places' ? `1 ÷ (${S.o.k} + ${d.places[i]})` : f2(d.parts[i])), wide = Math.max(5, ...got.map(d => part(d, 0).length));
  return table([['', `${'words'.padEnd(wide)}   meaning`], ...got.map(d => [title(d.id), `${part(d, 0).padEnd(wide)} + ${part(d, 1)} = <em>${f(d.score)}</em>`]), ...ids.filter(id => !placeOf(S.J, id)).map(id => [title(id), 'on neither list'])]);
}
const share = p => (p.value === 0 ? '0' : p.value === 1 ? '1' : f3(p.value));
function lookSums() {
  const got = S.L.filter((d, i) => d.look && (i < 3 || d.id === right()));
  return `best sentence, asked for ${esc(terms().join(', '))}\n${table(got.map(d => [title(d.id), `(${d.look.parts.map(share).join(' + ')}) ÷ ${d.look.parts.length} = <em>${f3(d.look.mark)}</em>`]))}`;
}
/** "help 3.62 + helmet 3.62 = 7.24": the words that brought a score, with what each brought. */
const sumOf = d => { const P = d.parts.filter(p => Math.abs(p.value) >= 0.005); return `${P.map((p, i) => `${i ? (p.value < 0 ? ' − ' : ' + ') : p.value < 0 ? '−' : ''}${esc(p.term)} ${f2(Math.abs(p.value))}`).join('')} = <em>${f2(d.score)}</em>`; }, scoreSums = list => table(list.slice(0, 3).map(d => [title(d.id), sumOf(d)]));

/** What the best sentence covers: 'it has "bed", and "coffee" for "espresso"'. */
function covers(look) {
  const own = look.parts.filter(p => p.value === 1).map(p => `"${esc(p.word)}"`), near = look.parts.filter(p => p.value > 0 && p.value < 1).map(p => `"${esc(p.word)}" for "${esc(p.term)}"`), and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
  return `it has ${[own.length ? and(own) : '', near.length ? and(near) : ''].filter(Boolean).join(', and ')}`;
}
function cost() {
  const seen = S.L.filter(d => d.look), few = seen.reduce((s, d) => s + d.look.pairs, 0), all = S.docs.reduce((s, d) => s + readTogether(model, S.q, d).pairs, 0), n = v => v.toLocaleString('en');
  return `Reading ${plural(seen.length, 'note')} beside the question took ${n(few)} comparisons of two words; all ${S.docs.length} would take ${n(all)}.`;
}
function leads() {      // who leads each list, and why the first by words does
  const a = S.A[0], b = S.B[0];
  return [a ? `By words ${B(title(a.id))} comes first, because it says ${names(quoted(shared([a])))}.` : 'By words nothing is found: no note uses any of these words.',
    b ? `By meaning ${a && a.id === b.id ? 'it does too' : `${B(title(b.id))} does`}.` : 'The search by meaning has not read any of these words twice, and finds nothing.'];
}
function joinedWords() {
  const r = right(), j = S.J[0], both = j.places[0] && j.places[1], tie = S.J.filter(d => level(d.score, j.score)), [wa, wb] = leads(), usual = S.o.by === 'places', others = names(tie.slice(1).map(d => title(d.id)));
  if (r === null) return { title: tie.length > 1 ? `${tie.length} notes share the first place` : `Joined, ${esc(title(j.id))} comes first`,
    body: `${wa} ${wb} ${tie.length > 1 ? `${names(tie.map(d => title(d.id)))} have the same sum.` : both && usual && !(j.places[0] === 1 && j.places[1] === 1) ? `${B(title(j.id))} is on both lists, in places ${j.places[0]} and ${j.places[1]}, and that adds up to the most.` : both ? 'So joining keeps it first.' : ''}` };
  const a = handed(placeOf(S.A, r)), b = handed(placeOf(S.B, r)), p = placeOf(S.J, r), R = B(title(r)), over = S.J.slice(0, Math.max(0, p - 1)).filter(d => d.places[0] && d.places[1]).map(d => title(d.id));
  if (!p) return { title: 'The right note got lost', body: `${wa} ${wb} The right note is ${R}, and neither list hands it over. No second look can bring it back, because it sees only what was found. Take more notes from each list.` };
  if (p === 1) {
    const even = tie.length > 1 ? ` It shares the first place with ${others}, and is shown first only because it comes earlier in the library.` : '';
    if (a !== 1 && b !== 1) return { title: 'Each alone is wrong, together they are right', body: `${wa} ${wb} The right note is ${R}, ${a === b ? `in place ${a} on both lists` : `${a ? `in place ${a}` : 'not found'} by words and ${b ? `in place ${b}` : 'not found'} by meaning`}. ${both && usual ? `${a === 2 && b === 2 ? 'Two second places' : 'Its two places'} add up to more than one first place.` : ''}${even}` };
    if (a === 1 && b === 1) return { title: 'Both searches agree', body: `${wa} ${wb} It is the right note, and joining keeps it first. Pick a question where they disagree.` };
    return { title: a === 1 ? 'The words knew, the meaning did not' : 'The meaning knew, the words did not', body: `${wa} ${wb} The right note is ${R}. ${a && b ? `The other list has it in place ${a === 1 ? b : a}, and together that keeps it first.` : 'The other list does not hand it over, and it still comes first.'}${even}` };
  }
  const worse = a === 1 || b === 1;
  return { title: worse ? 'Joining made it worse' : `The right note is only number ${p}`, body: `${wa} ${wb} The right note is ${R}${worse ? `, first ${a === 1 ? 'by words' : 'by meaning'}` : ''}. ${over.length && usual ? `${over.length > 1 ? `${names(over)} are` : `${B(over[0])} is`} on both lists, which counts for more than ${worse ? 'its first place' : 'its places'} here. Joined,` : 'Joined,'} it is number ${p}.${S.look ? '' : ' Press <b>look again</b>.'}` };
}
function lookWords() {
  const r = right(), top = S.L[0], j = r === null ? 0 : placeOf(S.J, r), l = r === null ? 0 : placeOf(S.L, r), tie = S.L.filter(d => d.look && Math.abs(d.look.mark - top.look.mark) < 1e-9), pc = v => `${Math.round(100 * v)}%`, mark = top.look.mark;
  const why = mark ? `The best sentence of ${B(title(top.id))} covers ${pc(mark)} of the question: "${esc(top.look.text)}" (${covers(top.look)}).` : 'No sentence of these notes covers any of the question, so the order stays.', even = tie.length > 1 && mark ? ` ${names(tie.slice(1).map(d => title(d.id)))} cover${tie.length === 2 ? 's' : ''} as much, and equal marks keep their order.` : '';
  const head = r === null ? `Read closely, ${esc(title(top.id))} comes first` : !j ? 'It cannot find what is not there' : l === 1 ? (j === 1 ? 'The second look keeps it first' : `The second look lifts it from ${j} to 1`) : l > j ? 'The second look makes it worse' : l < j ? `Better: from place ${j} to ${l}` : `The right note stays in place ${l}`;
  const mine = l > 1 ? ` The right note, ${B(title(r))}, ${S.L[l - 1].look ? `covers ${pc(S.L[l - 1].look.mark)}` : 'was not among the ones looked at'}.` : '';
  return { title: head, body: `${why}${even}${mine} ${cost()}` };
}
function words(w) {
  const all = analyse(S.q, { stop: false }), T = terms(), step = `step ${w.at} of ${TOTAL}`, r = right(), o = S.o;
  if (!all.length) return { step: 'waiting', title: 'Ask something', body: 'Type a question, or pick a prepared one beside the box.' };
  if (!T.length) return { step: 'no match', title: 'Only common words', body: 'Very common words such as "the" and "how" are dropped by both searches, and nothing else is left.' };
  const said = list => (r === null ? '' : ` The right note, ${B(title(r))}, is ${inPlace(placeOf(list, r))}.`);
  if (!w.all && w.at === 1) return { step, title: 'Search by words', body: S.A.length ? `A note gets points for every question word it has, more for a word few notes have. ${B(title(S.A[0].id))} leads with ${f2(S.A[0].score)}: it says ${names(quoted(shared([S.A[0]])))}.${S.A[1] && level(S.A[0].score, S.A[1].score) ? ` ${names(S.A.filter((d, i) => i && level(d.score, S.A[0].score)).map(d => title(d.id)))} ${S.A[2] && level(S.A[2].score, S.A[0].score) ? 'have' : 'has'} just as much.` : ''}${said(S.A)}` : 'No note uses any of these words, so this search finds nothing at all.', math: S.A.length ? scoreSums(S.A) : undefined };
  if (!w.all && w.at === 2) return { step, title: 'Search by meaning', body: S.B.length ? `Every word it has read is a direction, and words used alike point the same way. The question’s words add up to one direction, and the note that points most nearly the same way comes first: 1 would be exactly the same way. ${B(title(S.B[0].id))} leads.${said(S.B)}` : 'It has not read any of these words twice, so the question has no direction and nothing is found.', math: S.B.length ? scoreSums(S.B) : undefined };
  if (!S.J.length) return { step: w.all ? 'no match' : step, title: 'Neither search finds anything', body: 'No note has these words, and the search by meaning has not read them. Joining two empty lists gives an empty one.' };
  if (!w.all && w.at === 3) return { step, title: 'Join the lists by place', body: `The two scores are in different units, so only the places count. ${o.by === 'places' ? `Each list hands over its first ${o.depth} and pays each of them 1 ÷ (${o.k} + its place).` : 'Here the raw scores are added all the same.'} ${B(title(S.J[0].id))} comes first${S.J[0].places[0] && S.J[0].places[1] ? ': it is on both lists' : ''}.${said(S.J)}`, math: sums() };
  if (!w.all) return { step, title: `Look again at the first ${Math.min(o.n, S.J.length)}`, body: lookWords().body, math: lookSums() };
  if (S.picked !== null) return opened(S.picked, w);
  if ((S.touch === 'k' || S.touch === 'depth') && !w.look) {
    const one = 1 / (o.k + 1), two = 2 / (o.k + o.depth), p = r === null ? 0 : placeOf(S.J, r), same = Math.abs(two - one) < 1e-12;
    return { step: S.touch === 'k' ? `k = ${o.k}` : `${o.depth} from each`, title: two > one && !same ? 'Being on both lists always wins' : same ? 'A first place equals the last on both' : 'A first place can win on its own',
      body: `First on one list brings ${f4(one)}. ${o.depth > 1 ? `Place ${o.depth}, the last handed over, on both lists` : 'First on both lists'} brings ${f4(two)}, ${same ? 'which is the same.' : two > one ? 'which is more. So a note that both searches hand over beats every note that only one does.' : 'which is less. The top of one list can beat a note that is on both.'}${r === null ? '' : ` Here the right note, ${B(title(r))}, is ${p ? standing(r) : 'on neither list'}.`} The table on the side counts all thirty questions again.`,
      math: table([['first on one', `1 ÷ (${o.k} + 1) = <em>${f4(one)}</em>`], [`place ${o.depth} on both`, `1 ÷ (${o.k} + ${o.depth}) + 1 ÷ (${o.k} + ${o.depth}) = <em>${f4(two)}</em>`]]) };
  }
  if (w.look) { const x = lookWords(); return { step: 'second look', title: x.title, body: x.body, math: lookSums() }; }
  const x = joinedWords(); return { step: o.by === 'places' ? 'result' : 'raw scores', title: x.title, body: `${x.body}${o.by === 'scores' ? ' The raw scores are added here, and points by words are the larger ones.' : ''}${S.q === FIRST.q && S.touch === null ? ' Press <b>step</b> to see how.' : ''}`, math: sums() };
}
/** A note the visitor pressed: its place on every list, and the sums behind them. */
function opened(id, w) {
  const at = list => list.find(d => d.id === id), a = at(S.A), b = at(S.B), j = at(S.J), l = w.look ? at(S.L)?.look : null, rows = [], pj = placeOf(w.look ? S.L : S.J, id), far = [a && !handed(placeOf(S.A, id)) ? 'by words' : '', b && !handed(placeOf(S.B, id)) ? 'by meaning' : ''].filter(Boolean);
  if (a) rows.push(['by words', sumOf(a)]); if (b) rows.push(['by meaning', sumOf(b)]);
  if (j) rows.push(['joined', S.o.by === 'places' ? `${j.places.map(p => (p ? `1 ÷ (${S.o.k} + ${p})` : '0')).join(' + ')} = <em>${f4(j.score)}</em>` : `${j.parts.map(f2).join(' + ')} = <em>${f2(j.score)}</em>`]); if (l) rows.push(['second look', `(${l.parts.map(share).join(' + ')}) ÷ ${l.parts.length} = <em>${f3(l.mark)}</em>`]);
  return { step: 'open note', title: `${esc(title(id))}: ${pj ? `place ${pj}` : 'not on the joined list'}`, body: `By words it is ${inPlace(placeOf(S.A, id))}, by meaning ${inPlace(placeOf(S.B, id))}.${far.length ? ` Each list hands over only its first ${S.o.depth}, so its place ${far.join(' and ')} brings nothing.` : ''}${l && l.mark ? ` In its best sentence ${covers(l)}.` : ''}${!S.marks || !S.marks.get(id) ? '' : S.marks.get(id) === 2 ? ' This is the right note.' : ' It helps, but does not answer the question alone.'}`, math: rows.length ? table(rows) : 'no word in common, and no likeness above zero' };
}

/* ---------- start ---------- */
reindex(); pick.value = S.q; changed();
{   // what the page's own prose states
  const t = S.thirty, near = model.nearest('espresso', 4).map(x => `${x.w} (${f2(x.like)})`);
  fillIn({ lines: String(EVERYDAY.length), near: String(NEAR), tried: String(TRIED), w5: String(t[0].five), m5: String(t[1].five), j5: String(t[2].five), j1: String(t[2].first), m1: String(t[1].first), company: `The words nearest to "espresso" are ${near.slice(0, 3).join(', ')} and ${near[3]}.` });
}
window.__aie = { S, walk, model };                   // for the page test
