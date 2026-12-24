// Two rankings of the same notes that can be dragged, four grades for each, and the four searches of this section graded on forty
// questions. The grades are in grade.js (checked against scikit-learn in qa/aie), the searches in hybrid.js and text.js. Whatever a
// sentence says about a list or a grade is read from the lists on screen.
import { Transport, ui, theme, esc, ramp } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { ASKED, MANY } from './asked.js';
import { EVERYDAY } from './everyday.js';
import { STOP, buildIndex, bm25Search, ranked, singular } from './text.js';
import { learn, embedNotes, meaningSearch, join, lookAgain } from './hybrid.js';
import { KEYS, MEASURES, grade, mean, isRight, rightOnes, firstRight, worthOf, dcg, bestDcg, ideal } from './grade.js';
import { askBox, stageCard, storyCard, experiments, noteHTML, make, fillIn, f3, plural, names, keyGroup } from './aie.js';

const TEN = 10, TOTAL = 5, SEARCHES = [['words', 'by words'], ['meaning', 'by meaning'], ['joined', 'joined'], ['look', 'second look']], SIDES = ['A', 'B'];
const QUESTIONS = [...MANY, ...ASKED], index = buildIndex(LIBRARY), model = learn(EVERYDAY), vectors = embedNotes(model, LIBRARY);
/** The first ten notes of each of the four searches, as ids. */
function searchAll(q) { const A = ranked(bm25Search(index, q).docs), B = ranked(meaningSearch(model, vectors, index, q).docs), J = join([A, B]), L = lookAgain(model, q, LIBRARY, J, 5); return Object.fromEntries([A, B, J, L].map((l, i) => [SEARCHES[i][0], l.slice(0, TEN).map(d => d.id)])); }
const bench = QUESTIONS.map(a => ({ ...a, lists: searchAll(a.q), given: a.marks, marks: new Map(a.marks) }));
// at: the question among the prepared ones, -1 for a typed one. A, B: { src: which search, or 'own', list: ids }. m: the measure in hand, or
// null. walk: null = finished, a number = that many steps taken. touch: what the visitor did last. note: the note being read.
const S = { q: '', at: -1, marks: new Map(), found: null, A: { src: 'words', list: [] }, B: { src: 'meaning', list: [] }, k: 5, m: null, walk: null, touch: null, note: null, over: null };

const title = id => LIBRARY[id].title, B = t => `<b>${esc(t)}</b>`, f2 = v => v.toFixed(2), cap = s => s[0].toUpperCase() + s.slice(1), level = (a, b) => Math.abs(a - b) < 1e-9, and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const color = s => theme.series(s === 'A' ? 0 : 1), grades = (s, k = S.k) => grade(S[s].list, S.marks, k), called = (m, k = S.k) => (MEASURES[m].at ? `${MEASURES[m].name} at ${k}` : MEASURES[m].name), nameOf = src => (SEARCHES.find(x => x[0] === src) || [0, 'your own order'])[1];
const hits = (s, k = S.k) => S[s].list.slice(0, k).filter(id => isRight(S.marks, id)).length, rights = () => rightOnes(S.marks).length;
/** One measure for every question, by one search. */
const column = (src, m, k = S.k) => bench.map(x => MEASURES[m].of(x.lists[src], x.marks, k)), blind = src => bench.filter(x => !firstRight(x.lists[src], x.marks)).length;

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'the question', placeholder: 'type a question', onInput: v => { const i = bench.findIndex(x => x.q === v.trim()); load(i, v); pick.value = i < 0 ? '' : i; } });
ask.el.classList.add('gr-ask');
const pick = make('select', 'lab-select'); pick.setAttribute('aria-label', 'pick a prepared question');
pick.innerHTML = '<option value="">prepared questions</option>' + [['several right notes', 0, MANY.length], ['one right note', MANY.length, bench.length]].map(([l, a, b]) => `<optgroup label="${l}">${bench.slice(a, b).map((x, i) => `<option value="${a + i}">${esc(x.q)}</option>`).join('')}</optgroup>`).join('');
ask.input.after(pick); pick.addEventListener('change', () => { if (pick.value !== '') { load(+pick.value); ask.set(S.q, true); } });
ask.chips.innerHTML = '<span class="gr-key"><i class="is-2">✓</i>right, counts 2</span><span class="gr-key"><i class="is-1">½</i>helps, counts 1</span><span class="gr-key"><i></i>neither</span>';
const bMarks = ui.button(ask.chips, { label: 'restore the marks', kind: 'ghost', onClick: () => { restore(); S.touch = null; changed(); } });

/** Open a question, prepared (its number) or typed, with the lists of the two searches chosen last. */
function load(at, q = '') {
  S.at = at; S.q = at < 0 ? q : bench[at].q; S.found = at < 0 ? searchAll(q) : bench[at].lists; S.marks = at < 0 ? new Map() : bench[at].marks;
  for (const s of SIDES) { if (S[s].src === 'own') S[s].src = s === 'A' ? 'words' : 'meaning'; S[s].list = [...S.found[S[s].src]]; }
  S.touch = null; S.note = null; changed();
}
function restore() { for (const x of bench) x.marks = new Map(x.given); S.marks = S.at < 0 ? new Map() : bench[S.at].marks; }

/* ---------- the two rankings ---------- */
const three = document.querySelector('#three'); three.classList.add('gr-three');
const lists = { A: rankingOf('A') }, board = three.appendChild(make('div', 'gr-board')); lists.B = rankingOf('B');
/** Ten fixed places and the notes that slide over them. Any part of a note can be dragged with a mouse, its grip with a finger; on the
    grip the up and down keys move it as well. */
function rankingOf(side) {
  const el = three.appendChild(make('div')), head = el.appendChild(make('div', 'gr-head', `<b>${side}</b>`)), src = make('select', 'lab-select'), host = el.appendChild(make('div', 'gr-list')), miss = el.appendChild(make('p', 'gr-miss')), rows = new Map(); let hold = null;
  src.setAttribute('aria-label', `ranking ${side} comes from`); src.innerHTML = SEARCHES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '<option value="own" disabled>your own order</option>'; head.appendChild(src);
  src.addEventListener('change', () => { S[side] = { src: src.value, list: [...S.found[src.value]] }; S.touch = null; changed(); });
  const slots = Array.from({ length: TEN }, (_, i) => host.appendChild(make('div', 'gr-slot', `<b>${i + 1}</b><span></span><i style="width:${(100 * worthOf(i + 1)).toFixed(1)}%" title="place ${i + 1} is worth ${f3(worthOf(i + 1))}"></i>`))), cut = host.appendChild(make('div', 'gr-cut'));
  const high = () => slots[0].offsetHeight || 25, before = () => ({ side, was: { A: grades('A'), B: grades('B') } });
  const move = (id, to) => { const l = S[side].list, from = l.indexOf(id); if (to === from || to < 0 || to >= l.length) return false; l.splice(to, 0, l.splice(from, 1)[0]); S[side].src = 'own'; return true; };
  function row(id) {
    const r = make('div', 'gr-row', '<button type="button" class="gr-grip"></button><button type="button" class="gr-name"></button><button type="button" class="gr-mark"></button>'), [grip, name, mark] = r.children;
    grip.textContent = '⠿'; grip.setAttribute('aria-label', `move ${title(id)} with the up and down keys`); name.textContent = title(id); r.dataset.id = id; r.style.top = `${high() * TEN}px`;
    grip.addEventListener('keydown', e => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (!d) return; e.preventDefault(); const T = { ...before(), id, from: S[side].list.indexOf(id) }; if (move(id, T.from + d)) { S.touch = { ...T, to: T.from + d }; changed(); } });
    name.addEventListener('click', () => { if (!hold?.moved) { S.note = id; show(); } });
    mark.addEventListener('click', () => setMark(id, { 0: 2, 2: 1, 1: 0 }[S.marks.get(id) || 0]));
    r.addEventListener('pointerdown', e => {
      hold = null; if (e.button || e.target === mark || (e.pointerType !== 'mouse' && e.target !== grip)) return;
      const H = hold = { ...before(), id, y: e.clientY, top: r.offsetTop, from: S[side].list.indexOf(id), moved: false }, only = f => ev => { if (ev.pointerId === e.pointerId) f(ev); };
      // the whole page listens while a note is held: a quick hand leaves the row before the first move is told
      const pull = only(ev => {
        const dy = ev.clientY - H.y; if (!H.moved) { if (Math.abs(dy) < 4) return; H.moved = true; r.classList.add('is-drag'); }
        const h = high(), y = Math.max(0, Math.min((S[side].list.length - 1) * h, H.top + dy)), to = Math.round(y / h); r.style.top = `${y}px`;
        if (move(id, to)) { S.touch = to === H.from ? null : { side, was: H.was, id, from: H.from, to }; changed(); }
      }), drop = only(() => { for (const [n, f] of [['pointermove', pull], ['pointerup', drop], ['pointercancel', drop]]) document.removeEventListener(n, f); r.classList.remove('is-drag'); if (H.moved) draw(); setTimeout(() => { if (hold === H) hold = null; }, 0); });
      for (const [n, f] of [['pointermove', pull], ['pointerup', drop], ['pointercancel', drop]]) document.addEventListener(n, f);
    });
    host.insertBefore(r, cut); void r.offsetTop; return r;
  }
  function draw() {
    const { list } = S[side], h = high(), c = color(side); el.style.setProperty('--c', c); src.value = S[side].src; host.style.height = `${h * TEN}px`;
    for (const [id, r] of rows) if (!list.includes(id)) { r.remove(); rows.delete(id); }
    list.forEach((id, i) => {
      if (!rows.has(id)) rows.set(id, row(id)); const r = rows.get(id), m = S.marks.get(id) || 0, mark = r.lastChild;
      if (!r.classList.contains('is-drag')) r.style.top = `${i * h + 1}px`; r.classList.toggle('is-out', i >= S.k); r.classList.toggle('is-open', S.note === id);
      mark.className = `gr-mark is-${m}`; mark.textContent = ['', '½', '✓'][m]; mark.setAttribute('aria-label', `${title(id)}: ${['not marked', 'helps', 'right'][m]}. Press to change`);
    });
    slots.forEach((s, i) => { s.style.top = `${i * h}px`; s.classList.toggle('is-out', i >= S.k); s.children[1].textContent = i < list.length ? '' : i < S.k ? 'empty' : ''; s.children[2].style.setProperty('--full', `${50 * (S.marks.get(list[i]) || 0)}%`); });
    cut.style.top = `${S.k * h}px`; const gone = [...S.marks].filter(([id, m]) => m && !list.includes(id)).sort((a, b) => b[1] - a[1]);
    miss.innerHTML = !gone.length ? '' : `Not in the first ten: ${gone.map(([id, m]) => `${m === 2 ? '✓' : '½'} ${B(title(id))}`).join(', ')}`;
  }
  return { draw, el };
}
function setMark(id, m) { const T = { mark: m, id, was: { A: grades('A'), B: grades('B') } }; if (m) S.marks.set(id, m); else S.marks.delete(id); S.touch = T; changed(); }

/* ---------- the board of grades ---------- */
const cells = {}; for (const m of KEYS) { const b = board.appendChild(make('button', 'gr-m', `<em></em><b></b><u><i></i></u><u><i></i></u><b></b>`)); b.type = 'button'; b.addEventListener('click', () => { S.m = S.m === m && S.walk === null ? null : m; S.walk = null; S.touch = null; S.note = null; story.hush(); transport.rearm(); show(); }); cells[m] = b; }
const boardSay = board.appendChild(make('p')); boardSay.textContent = 'Press a grade to see how it is worked out.';
function drawBoard() {
  const g = { A: grades('A'), B: grades('B') };
  for (const m of KEYS) {
    const [em, a, ua, ub, b] = cells[m].children, d = level(g.A[m], g.B[m]) ? 0 : g.A[m] - g.B[m]; em.innerHTML = `${MEASURES[m].name}${MEASURES[m].at ? ` <small>at ${S.k}</small>` : ''}`;
    a.textContent = f2(g.A[m]); b.textContent = f2(g.B[m]); a.className = d > 0 ? 'is-best' : ''; b.className = d < 0 ? 'is-best' : ''; b.style.textAlign = 'right'; a.style.textAlign = 'left';
    ua.firstChild.style.width = `${100 * g.A[m]}%`; ub.firstChild.style.width = `${100 * g.B[m]}%`; ua.style.setProperty('--c', color('A')); ub.style.setProperty('--c', color('B')); cells[m].setAttribute('aria-pressed', String(shown() === m));
  }
}
/** The measure in hand: the one of the step, or the one pressed. */
const shown = () => (S.walk !== null && S.walk <= KEYS.length ? KEYS[S.walk - 1] : S.m);

/* ---------- all questions at once ---------- */
const strip = stageCard('#left', ''), svgBox = strip.body.appendChild(make('div', 'gr-strip')), stripSay = strip.body.appendChild(make('p', 'gr-say')), noteCard = stageCard('#left', 'a note');
const WIDE = 440, GAP = 8, cellW = (WIDE - GAP) / QUESTIONS.length, xOf = i => i * cellW + (i >= MANY.length ? GAP : 0), stripMeasure = () => shown() || 'ndcg';
function drawStrip() {
  const m = stripMeasure(), best = Math.max(...SEARCHES.map(([s]) => mean(column(s, m)))), green = theme.series(2), red = theme.series(7), ink = theme.c('--ink');
  strip.title(`all ${bench.length} questions, by ${called(m)}`);
  svgBox.innerHTML = SEARCHES.map(([src, name]) => {
    const v = column(src, m), avg = mean(v), none = v.filter(x => x === 0).length, w = (cellW - 1.4).toFixed(2);
    return `<div>${name}<span${level(avg, best) ? ' class="is-best"' : ''}>${none ? `${none} at 0 · ` : ''}mean ${f3(avg)}</span></div><svg viewBox="0 0 ${WIDE} 18" preserveAspectRatio="none" aria-hidden="true">`
      + v.map((x, i) => `<rect x="${xOf(i).toFixed(2)}" y="0" width="${w}" height="18" fill="${x === 0 ? red : ramp(0.18 + 0.82 * x, green)}"${i === S.at ? ` stroke="${ink}" stroke-width="2.5"` : ''}/>`).join('') + '</svg>';
  }).join('');
  sayStrip();
}
function sayStrip() {
  const i = S.over ?? S.at, m = stripMeasure(); if (i < 0) { stripSay.textContent = 'A cell is a question, a band is a search. Red: a grade of 0. Press a cell to open its question.'; return; }
  stripSay.innerHTML = `${S.over === null ? 'Open: ' : ''}${B(bench[i].q)}: ${SEARCHES.map(([s, n]) => `${n} ${f2(MEASURES[m].of(bench[i].lists[s], bench[i].marks, S.k))}`).join(', ')}.${S.over === null ? ' Red: a grade of 0.' : ' Press to open it.'}`;
}
const over = e => { const b = svgBox.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * WIDE, i = QUESTIONS.findIndex((_, j) => x >= xOf(j) && x < xOf(j) + cellW); return i < 0 ? null : i; };
svgBox.addEventListener('pointermove', e => { const i = over(e); if (i !== S.over) { S.over = i; sayStrip(); } }); svgBox.addEventListener('pointerleave', () => { S.over = null; sayStrip(); });
const openCell = i => { S.over = null; const m = shown(); load(i); S.m = m; pick.value = i; ask.set(S.q, true); show(); };
svgBox.addEventListener('click', e => { const i = over(e); if (i !== null) openCell(i); });
keyGroup(svgBox, { label: 'all questions, a column each', items: () => QUESTIONS.map((_, i) => i), rect: i => { const b = svgBox.getBoundingClientRect(), w = b.width / WIDE; return { left: b.left + xOf(i) * w, right: b.left + (xOf(i) + cellW) * w, top: b.top + 16, bottom: b.bottom }; }, start: () => S.at, look: i => { S.over = i; sayStrip(); }, leave: () => { S.over = null; sayStrip(); }, name: () => stripSay.textContent, press: openCell });

/* ---------- a note to read and mark ---------- */
const btns = ui.row(noteCard.head), markBtns = [[2, 'right'], [1, 'helps'], [0, 'neither']].map(([m, label]) => [m, ui.button(btns, { label, onClick: () => setMark(S.note, m) })]); ui.button(btns, { label: 'close', onClick: () => { S.note = null; show(); } });
const noteBody = noteCard.body.appendChild(make('div', 'aie-note')), noteFoot = noteCard.body.appendChild(make('p', 'aie-foot'));
function drawNote() {
  strip.el.hidden = S.note !== null; noteCard.el.hidden = S.note === null; if (S.note === null) return;
  const d = LIBRARY[S.note], words = new Set((S.q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !STOP.has(w)).map(singular)), m = S.marks.get(S.note) || 0;
  noteCard.title(d.title); noteBody.innerHTML = noteHTML(d.text, t => (words.has(singular(t.w)) ? { hit: true, color: theme.series(0) } : null));
  for (const [v, b] of markBtns) { b.setAttribute('aria-pressed', String(v === m)); b.style.background = v === m ? 'var(--gilt)' : ''; b.style.color = v === m ? 'var(--on-gilt)' : ''; }
  const at = s => { const p = S[s].list.indexOf(S.note) + 1; return p ? `place ${p}` : 'not on the list'; }; noteFoot.textContent = `Does it answer "${S.q}"? You are the judge. In A: ${at('A')}. In B: ${at('B')}.`;
}

/* ---------- the side ---------- */
const story = storyCard('#story'), side = document.querySelector('#side'), runCard = ui.card(side, 'Work the grades out');
const transport = new Transport(runCard, { speed: 0.6, onStep: stepOnce, onReset: () => { S.walk = null; S.m = null; S.touch = null; S.note = null; story.hush(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '36px';
const kDial = ui.slider(ui.card(side, 'How far down people look'), { label: 'k, the places that count', min: 1, max: TEN, step: 1, value: S.k, format: String, onInput: v => { S.k = v; S.touch = null; changed(true); }, hint: 'The dashed line. Reciprocal rank does not use it.' });
const allCard = ui.card(side, `Mean over all ${bench.length} questions`), means = ui.table(allCard, [{ key: 'name', label: '', text: true }, ...KEYS.map(m => ({ key: m, label: { precision: 'prec.', recall: 'recall', reciprocal: 'rec. rank', ndcg: 'nDCG' }[m], format: (v, r) => (r.best[m] ? `<b>${f3(v)}</b>` : f3(v)) }))], []);
allCard.appendChild(make('div', 'lab-field-hint', 'The four searches of the page on <a href="hybrid-search.html">hybrid search</a>, as they stand there. Gold: the best of its column.'));
function drawMeans() { const rows = SEARCHES.map(([src, name]) => ({ name, ...Object.fromEntries(KEYS.map(m => [m, mean(column(src, m))])) })); for (const r of rows) r.best = Object.fromEntries(KEYS.map(m => [m, rows.every(x => x[m] < r[m] + 1e-9)])); means.set(rows); return rows; }

/* ---------- experiments ---------- */
const id = t => LIBRARY.findIndex(d => d.title === t);
/** Open a prepared question with everything else as the page starts; lists may be given as titles. */
function preset({ q, A = 'words', B: b = 'meaning', k = 5, m = null }) {
  restore(); S.k = k; kDial.set(k, true); S.m = null; const at = bench.findIndex(x => x.q === q);
  for (const [s, x] of [['A', A], ['B', b]]) S[s].src = Array.isArray(x) ? 'words' : x; load(at); pick.value = at; ask.set(S.q, true);
  for (const [s, x] of [['A', A], ['B', b]]) if (Array.isArray(x)) S[s] = { src: 'own', list: x.map(id) }; S.m = m; show();
}
const tell = (step, head, body, math = both()) => story.say({ step, title: head, body, math });
/** The measures that prefer A, prefer B, and see no difference, by name. */
function sides(k = S.k) { const g = { A: grades('A', k), B: grades('B', k) }, by = t => KEYS.filter(m => (level(g.A[m], g.B[m]) ? 0 : Math.sign(g.A[m] - g.B[m])) === t).map(m => MEASURES[m].name); return { A: by(1), B: by(-1), level: by(0) }; }
const prefer = (l, s) => (l.length ? `${cap(and(l))} prefer${l.length === 1 ? 's' : ''} ${s}. ` : '');
experiments(ui.card(side, 'Try this'), [
  { title: 'Keep the notes, change the order', text: 'The same ten notes, with the right ones lower in B.', run: () => {
    const q = 'which instruments have strings', wrong = ['Black holes', 'Boiling an egg', 'What sound is', 'Databases', 'Rhythm', 'Snow', 'The Moon']; preset({ q, A: ['The guitar', 'The violin', 'The piano', ...wrong], B: ['Black holes', 'Boiling an egg', 'The guitar', 'The violin', 'The piano', ...wrong.slice(2)] }); const s = sides();
    tell('order', s.level.length === 2 ? 'Two of the four see no difference' : `${s.level.length} of the four see no difference`, `Both lists have the same ${hits('A')} right notes in the first ${S.k}. In A they come first, in B last. ${cap(and(s.level))} give the same grade, because they only count. ${prefer(s.A, B('A'))}Now drag a right note in B to the top, and watch which bars move.`);
  } },
  { title: 'One at the top, or three below', text: 'Two rankings for the same question.', run: () => {
    preset({ q: 'which instruments have strings', A: ['The guitar', 'Black holes', 'Snow', 'Boiling an egg', 'The Moon', 'Databases'], B: ['Black holes', 'The violin', 'The guitar', 'The piano', 'Snow', 'Databases'] }); const s = sides();
    tell('they disagree', 'It depends on the reader', `A opens with a right note and has no other. B opens with a wrong one and then has all ${hits('B')}. ${prefer(s.A, B('A'))}${prefer(s.B, B('B'))}Somebody who opens the first result only is better off with A. Somebody who wants the whole answer is better off with B. No grade can settle that for you.`);
  } },
  { title: 'Look further down', text: 'k goes from 5 to 10.', run: () => {
    const q = 'what is made of steel'; preset({ q, A: 'joined', B: 'words' }); const was = grades('A'); preset({ q, A: 'joined', B: 'words', k: 10 }); const g = grades('A'), p = firstRight(S.A.list.slice(5), S.marks) + 5;
    tell('k = 10', g.recall > was.recall && g.precision < was.precision ? 'Recall up, precision down' : 'More places count', `In A the third right note, ${B(title(S.A.list[p - 1]))}, stands in place ${p}. With k at 5 it did not count. Now recall goes from ${f2(was.recall)} to <b>${f2(g.recall)}</b> and precision from ${f2(was.precision)} to <b>${f2(g.precision)}</b>. Further down recall can only grow, and precision mostly falls, because more there is wrong.`);
  } },
  { title: 'Change the judge', text: 'Is a piano "made of steel"? Somebody else says: only its strings.', run: () => {
    preset({ q: 'what is made of steel' }); const was = sides(); S.marks.set(id('The piano'), 1); drawAll(); const now = sides(), g = grades('B');
    tell('another judge', !now.A.length && was.A.length ? 'Same lists, other marks, other verdict' : 'The grades have changed', `No note has moved. ${B('The piano')} is now marked ½. Before, ${and(was.A)} preferred A. ${now.A.length ? prefer(now.A, B('A')) : 'Now no grade prefers A. '}${prefer(now.B, B('B'))}Recall of B rose to ${f2(g.recall)}, though B found nothing new. A grade is only as good as the marks behind it.`);
  } },
  { title: 'What the mean hides', text: 'Two searches with nearly the same mean.', run: () => {
    preset({ q: 'what happened to the Harvard Mark II', A: 'meaning', B: 'joined', m: 'reciprocal' }); const a = mean(column('meaning', 'reciprocal')), b = mean(column('joined', 'reciprocal')), pa = mean(column('meaning', 'precision', 1)), pb = mean(column('joined', 'precision', 1)), za = blind('meaning'), zb = blind('joined');
    tell('the mean', `One of them is blind ${za} times`, `Mean reciprocal rank: ${f3(a)} by meaning, ${f3(b)} joined, not far apart. ${pa > pb ? `By precision at 1 the meaning even wins, ${f3(pa)} to ${f3(pb)}. ` : ''}But look at the red cells: for ${za} of ${bench.length} questions, this one among them, the search by meaning has <b>no right note in its first ten</b>. ${zb ? `The joined one: ${zb}.` : 'The joined one always has one.'} Whoever asks such a question does not care about the mean.`, meanLines('reciprocal'));
  } },
], { state: S, keep: ['q', 'at', 'marks', 'A', 'B', 'k', 'm', 'note', 'walk', 'touch'], save: () => bench.map(x => new Map(x.marks)), redraw: was => {
  bench.forEach((x, i) => { x.marks = was.more[i]; }); S.found = S.at < 0 ? searchAll(S.q) : bench[S.at].lists; if (S.at >= 0) S.marks = bench[S.at].marks;
  kDial.set(S.k, true); pick.value = S.at < 0 ? '' : S.at; ask.set(S.q, true); changed(true); S.walk = was.walk; show();
} });

/* ---------- stepping ---------- */
// 1 to 4: the four measures; 5: all questions.
function stepOnce() { S.walk = (S.walk ?? 0) + 1; S.touch = null; S.note = null; S.m = null; story.hush(); show(); return S.walk >= TOTAL; }

/* ---------- drawing the page ---------- */
// `keep`: stay with the measure in hand. A new question, a move or a mark goes back to all four.
function changed(keep) { S.walk = null; if (!keep) S.m = null; story.hush(); transport.pause(); transport.rearm(); show(); }
function drawAll() { lists.A.draw(); lists.B.draw(); drawBoard(); drawStrip(); drawMeans(); drawNote(); }
function show() {
  drawAll(); bMarks.style.display = bench.some(x => x.marks.size !== x.given.size || [...x.given].some(([i, m]) => x.marks.get(i) !== m)) || (S.at < 0 && S.marks.size) ? '' : 'none';
  runHint.innerHTML = S.walk === null ? 'Start here. Press <b>step</b> to work out one grade after the other.' : S.walk < TOTAL ? 'Press <b>step</b> for the next one, or <b>run</b> to go on.' : 'That was all. Press <b>reset</b>, drag a note, or try an experiment.';
  story.show(words());
}
theme.onChange(() => show());
matchMedia('(max-width: 640px)').addEventListener('change', () => show());      // the sums stand under each other on a phone

/* ---------- the story: the sums of what is on screen ---------- */
const sumOf = { precision: s => `${hits(s)} ÷ ${S.k}`, recall: s => (rights() ? `${hits(s)} ÷ ${rights()}` : 'none marked'), reciprocal: s => { const p = firstRight(S[s].list, S.marks); return p ? `1 ÷ ${p}` : 'none found'; }, ndcg: s => (S.marks.size ? `${f3(dcg(S[s].list, S.marks, S.k))} ÷ ${f3(bestDcg(S.marks, S.k))}` : 'none marked') };
/** All four sums for both lists, one measure a line; on a phone B stands under A. */
function both() {
  const g = { A: grades('A'), B: grades('B') }, cell = (s, m) => `${sumOf[m](s)} = ${f2(g[s][m])}`, wide = Math.max(...KEYS.map(m => cell('A', m).length));
  if (matchMedia('(max-width: 640px)').matches) return KEYS.map(m => SIDES.map((s, i) => `${(i ? '' : MEASURES[m].name).padEnd(15)}  ${s}  ${mark(cell(s, m))}`).join('\n')).join('\n');
  return [`${' '.repeat(15)}  ${'A'.padEnd(wide)}  B`, ...KEYS.map(m => `${MEASURES[m].name.padEnd(15)}  ${mark(cell('A', m))}${' '.repeat(wide - cell('A', m).length)}  ${mark(cell('B', m))}`)].join('\n');
}
const mark = s => s.replace(/= (.*)$/, '= <em>$1</em>');
const placesRight = s => S[s].list.slice(0, S.k).map((x, i) => [x, i + 1]).filter(([x]) => isRight(S.marks, x)).map(([, p]) => p), places = l => (!l.length ? 'no place' : l.length === 1 ? `place ${l[0]}` : `places ${and(l)}`);
/** nDCG for both lists: mark × worth for every marked note, then divided by the best order. */
function ndcgLines() {
  const line = s => S[s].list.slice(0, S.k).map((x, i) => [S.marks.get(x) || 0, i + 1]).filter(([m]) => m).map(([m, p]) => `${m} × ${f3(worthOf(p))}`).join(' + ') || '0', best = bestDcg(S.marks, S.k), one = s => dcg(S[s].list, S.marks, S.k);
  return [`A           ${line('A')} = ${f3(one('A'))}`, `B           ${line('B')} = ${f3(one('B'))}`, `best order  ${ideal(S.marks).slice(0, S.k).map((m, i) => `${m} × ${f3(worthOf(i + 1))}`).join(' + ')} = ${f3(best)}`, ...SIDES.map(s => `nDCG of ${s}   ${f3(one(s))} ÷ ${f3(best)} = <em>${f2(best ? one(s) / best : 0)}</em>`)].join('\n');
}
function meanLines(m) { return SEARCHES.map(([src, name]) => { const v = column(src, m); return `${name.padEnd(12)}  ${f3(v.reduce((s, x) => s + x, 0))} ÷ ${v.length} = <em>${f3(mean(v))}</em>   ${v.filter(x => x === 0).length} at 0`; }).join('\n'); }
/** What a reader of one list gets: how many right notes, and where the first one is. */
function found(s) { const n = hits(s), p = firstRight(S[s].list, S.marks); return !p ? `${B(s)} has no right note at all` : !n ? `${B(s)} has none of the ${rights()} in its first ${plural(S.k, 'place')}` : `${B(s)} has ${n} of the ${rights()} right note${rights() === 1 ? '' : 's'} in its first ${plural(S.k, 'place')}, the first in place ${p}`; }
const wins = m => { const a = grades('A')[m], b = grades('B')[m]; return level(a, b) ? 'It gives A and B the same grade.' : `It prefers ${B(a > b ? 'A' : 'B')}.`; };
function words() {
  if (!S.q.trim()) return { step: 'waiting', title: 'Ask something', body: 'Type a question, or pick a prepared one beside the box.' };
  if (!S.A.list.length && !S.B.list.length) return { step: 'nothing found', title: 'Neither search finds a note', body: 'There is nothing to grade. Ask in other words, or pick a prepared question.' };
  if (S.touch) return S.touch.mark !== undefined ? marked(S.touch) : moved(S.touch);
  if (S.walk === TOTAL) return allOf();
  if (!rights()) return { step: 'your turn', title: S.marks.size ? 'No note is marked right yet' : 'Which notes are right?', body: 'Nobody has judged this question yet, so there is nothing to grade by. Press a name to read the note, then the box at its end: once for right, twice for helps. Recall can only count the right notes you have marked.', math: both() };
  const m = shown(), g = { A: grades('A'), B: grades('B') }, step = S.walk === null ? 'a closer look' : `step ${S.walk} of ${TOTAL}`, R = rights();
  if (m === 'precision') return { step, title: `Precision at ${S.k}: how much of it is right?`, body: `Count the right notes in the first ${plural(S.k, 'place')} and divide by ${S.k}. ${wins(m)} It does not ask where in the first ${S.k} they are${R < S.k ? `. And as only ${R === 1 ? '1 note is' : `${R} notes are`} right here, no ranking can get more than ${f2(R / S.k)}` : ''}.`, math: SIDES.map(s => `${s}  right in ${places(placesRight(s))}:  ${hits(s)} ÷ ${S.k} = <em>${f2(g[s][m])}</em>`).join('\n') };
  if (m === 'recall') return { step, title: `Recall at ${S.k}: how much of the right is here?`, body: `${R === 1 ? 'One note is' : `${R} notes are`} right for this question, wherever the searches put them. Divide the ones found in the first ${plural(S.k, 'place')} by all of them. ${wins(m)} A right note that is missing pulls it down.`, math: SIDES.map(s => `${s}  found ${hits(s)} of the ${R}:  ${hits(s)} ÷ ${R} = <em>${f2(g[s][m])}</em>`).join('\n') };
  if (m === 'reciprocal') return { step, title: 'Reciprocal rank: how soon is the first one?', body: `Go down the list to the first right note and divide 1 by its place: 1, 0.5, 0.33 and so on. ${wins(m)} Everything after that first right note is ignored, and so is k. Drag the notes below it as you like: the grade does not move.`, math: SIDES.map(s => { const p = firstRight(S[s].list, S.marks); return p ? `${s}  first right note in place ${p}:  1 ÷ ${p} = <em>${f2(1 / p)}</em>` : `${s}  no right note in the first ten: <em>0.00</em>`; }).join('\n') };
  if (m === 'ndcg') return { step, title: `nDCG at ${S.k}: every place, but higher ones more`, body: `Place 1 is worth 1, place 2 is worth ${f3(worthOf(2))}, place 3 ${f3(worthOf(3))}: the bars beside the lists. Each note brings its mark times the worth of its place. Divide by what the best order would bring, and 1 means perfect. ${wins(m)}`, math: ndcgLines() };
  return { step: 'which is better?', ...verdict(), math: both() };
}
function verdict() {
  const s = sides(), split = s.A.length && s.B.length, one = s.A.length ? 'A' : 'B';
  return { title: split ? 'The four grades disagree' : s.level.length === KEYS.length ? 'All four see no difference' : s.level.length ? `${one} is better, by the grades that see a difference` : `${one} is better by all four`,
    body: `${found('A')}. ${found('B')}. ${prefer(s.A, B('A'))}${prefer(s.B, B('B'))}${s.level.length && s.level.length < KEYS.length ? `${cap(and(s.level))} see${s.level.length === 1 ? 's' : ''} no difference. ` : ''}${split ? 'Neither is wrong: they ask different things. ' : ''}Press <b>step</b> to work each one out, or drag a note.` };
}
/** Which grades of one list changed since `was`, as "recall 0.67 → 1.00". */
function diff(s, was) { const g = grades(s), c = KEYS.filter(m => !level(g[m], was[m])); return { n: c.length, up: c.filter(m => g[m] > was[m]).length, moved: c.map(m => `${MEASURES[m].name} ${f2(was[m])} → <b>${f2(g[m])}</b>`), still: KEYS.filter(m => !c.includes(m)).map(m => MEASURES[m].name) }; }
const COUNT = ['None', 'One', 'Two', 'Three'];
function moved({ side: s, id: x, from, to, was }) {
  const d = diff(s, was[s]), m = S.marks.get(x) || 0, inside = from < S.k && to < S.k;
  return { step: 'moved', title: d.n === KEYS.length ? 'All four grades noticed' : `${COUNT[d.n]} of the four grades noticed`, body: `In ${B(s)}, ${B(title(x))}${m === 2 ? ', a right note,' : m === 1 ? ', which helps,' : ''} went from place ${from + 1} to ${to + 1}. ${d.n ? `${cap(and(d.moved))}. ` : ''}${d.still.length && d.n ? `${cap(and(d.still))} stay${d.still.length === 1 ? 's' : ''} as before. ` : ''}${!d.n ? (S.marks.size ? 'For all four the list is as good as it was. ' : 'No note is marked, so there is nothing to grade. ') : inside && d.still.includes('precision') ? `It moved within the first ${S.k}, and precision and recall only count what is there. ` : ''}`, math: both() };
}
function marked({ id: x, mark: m, was }) {
  const a = diff('A', was.A), b = diff('B', was.B), say = (s, d) => (d.n ? `${B(s)}: ${d.moved.join(', ')}. ` : `${B(s)}: nothing changes. `);
  return { step: 'your judgement', title: `${esc(title(x))}: ${['neither', 'helps', 'right'][m]}`, body: `${rights() ? `${plural(rights(), 'note')} now count${rights() === 1 ? 's' : ''} as right. ` : 'No note counts as right now. '}${say('A', a)}${say('B', b)}${m === 1 ? 'Only nDCG gives anything for a note that helps. ' : ''}No search did anything: only the marks changed.`, math: both() };
}
/** The end of the walk: the four searches of this section on all questions. */
function allOf() {
  const rows = drawMeans(), top = m => rows.filter(r => r.best[m]).map(r => r.name), all = KEYS.every(m => rows[3].best[m]), z = blind('words'), zm = blind('meaning'), zj = blind('joined'), same = ['precision', 'recall'].filter(m => level(rows[2][m], rows[3][m])).map(m => MEASURES[m].name);
  return { step: `step ${TOTAL} of ${TOTAL}`, title: `Now all ${bench.length} questions`, body: `Every cell in the bands is a question; red is a grade of 0. ${all ? 'The second look is best or level best on every grade.' : `Best: ${KEYS.map(m => `${and(top(m))} on ${MEASURES[m].name}`).join('; ')}.`} ${same.length ? `${cap(and(same))} at ${S.k} ${same.length === 1 ? 'is' : 'are'} the same without it, as it only reorders what the joined list found. ` : ''}No right note in the first ten: ${z} by words, ${zm} by meaning, ${zj} joined.`, math: meanLines('ndcg') };
}

/* ---------- start ---------- */
pick.value = QUESTIONS.findIndex(x => x.q === 'what is made of steel'); load(+pick.value); ask.set(S.q, true);
fillIn({ n: String(bench.length), one: String(1 / bench.length) });
new ResizeObserver(() => { lists.A.draw(); lists.B.draw(); }).observe(three);
window.__aie = { S, bench, grades };                 // for the page test
