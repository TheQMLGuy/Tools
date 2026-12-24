// BM25 beside plain counting, over the same small library, which can be edited. Scores come from text.js (checked against numpy
// and against SQLite's own bm25() in qa/aie). Stepping builds the ranking out of plain counting: rarity, then counts, then the
// fading of repeats (k1), then the length (b). Every result named in a sentence is read from a search, never assumed.
import { Plot, Transport, ui, theme, esc } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { STOP, tokens, singular, buildIndex, bm25Search, bm25Idf, bm25Term, queryTerms, ranked, level } from './text.js';
import { askBox, questionChips, stageCard, rankList, noteCard, storyCard, experiments, nearestDot, wordColor, make, fillIn, f2, f3, plural, times, names, plotKeys } from './aie.js';

const USUAL = { k1: 1.2, b: 0.75 }, TOTAL = 4, MOST = 30;
// One note was added to the library for this page: an advert, stuffed with one word. It comes right after the library's own notes.
const ADVERT = { title: 'Buy coffee', topic: 'advert', text: 'Coffee, coffee, coffee! Best coffee, cheap coffee, coffee now.' }, AD = LIBRARY.length;
const opening = (add = []) => [...LIBRARY, ADVERT, ...add].map((d, id) => ({ topic: 'yours', ...d, id }));
// walk: null = finished, a number = that many steps taken. picked: the note the visitor chose, null to follow the leading one.
// best, faded, plain: the ranking by BM25, by BM25 with b = 0, and by plain counting. touch: what the visitor last did to a word
// of the open note, { id, term, from, to, plain, bm, place, plainPlace }, the last four as they were before.
const S = { docs: opening(), q: 'coffee and sleep', picked: null, open: 0, walk: null, view: 'again', auto: true, o: { ...USUAL }, ix: null, r: null, best: [], faded: [], plain: [], touch: null, dragging: false };

const title = id => S.docs[id].title, B = t => `<b>${esc(t)}</b>`;
const idfOf = t => (S.ix.df.has(t) ? bm25Idf(S.ix.df.get(t), S.ix.N) : 0), countIn = (t, id = S.open) => S.ix.tf[id].get(t) || 0, lengthOf = id => S.ix.len[id];
/** How many times its rarity a word brings when a note of `len` words says it c times; and K, the count that brings half the most. */
const pays = (c, len, o = S.o) => bm25Term(c, 1, len, S.ix.avgLen, o), halfway = (len, o = S.o) => o.k1 * (1 - o.b + o.b * len / S.ix.avgLen);
/** BM25 with one or both dials changed, best first. */
const search = (o = {}) => ranked(bm25Search(S.ix, S.q, { ...S.o, ...o }).docs);
/** Plain counting: count × rarity for every word of the question, and nothing else. */
function plainSearch(ix, q) {
  const bag = queryTerms(ix, q);
  return ranked(ix.tf.map((m, id) => { const parts = [...bag].map(([term, n]) => ({ term, value: ix.df.has(term) ? n * (m.get(term) || 0) * bm25Idf(ix.df.get(term), ix.N) : 0 })); return { id, parts, score: parts.reduce((s, p) => s + p.value, 0) }; }));
}
const entry = (list, id) => list.find(x => x.id === id), scoreOf = (list, id) => { const d = entry(list, id); return d ? d.score : 0; }, placeOf = (list, id) => list.findIndex(x => x.id === id) + 1;
const partOf = (list, id, term) => { const d = entry(list, id); return d ? d.parts.find(p => p.term === term).value : 0; }, heaviest = d => d.parts.reduce((a, b) => (b.value > a.value ? b : a)).term;

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'ask the library', value: S.q, placeholder: 'type a question', onInput: v => { S.q = v; S.picked = null; note.editing = false; changed(); } });
const viewSeg = ui.seg('#view', { options: [['again', 'say it again'], ['length', 'long or short']], value: S.view, onChange: v => { S.view = v; S.auto = false; viewFor(); } });
const two = stageCard('#rank', 'the same notes, ranked twice').body; two.className = 'bm-two';
const column = () => { const c = make('div'), head = c.appendChild(make('div', 'bm-head')); two.appendChild(c); return { head, list: rankList(c, { max: 6, onPick: openNote }) }; };
const left = column(), right = column(); right.head.innerHTML = 'plain counting<small>TF-IDF: count × rarity</small>';
const note = noteCard('#note', {
  onText: text => { S.picked = S.open; S.docs[S.open].text = text; changed(); },
  onNew: () => { const n = S.docs.length; S.docs.push({ id: n, title: `Your note ${n - AD}`, topic: 'yours', text: 'Strong coffee, and no sleep at all.' }); S.picked = n; note.editing = true; changed(); },
  // a word pressed in the note joins the question, or leaves it if it was there
  onPress: w => { const have = tokens(S.q).map(t => t.w); S.q = have.includes(w) ? have.filter(t => t !== w).join(' ') : `${S.q.trim()} ${w}`.trim(); ask.set(S.q, true); S.picked = S.open; changed(); },
});
const counts = note.el.appendChild(make('div', 'bm-count'));
counts.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const { t, d } = b.dataset; setCount(t, countIn(t) + +d); [...counts.querySelectorAll('button')].find(x => x.dataset.t === t && x.dataset.d === d && !x.disabled)?.focus({ preventScroll: true }); });
const story = storyCard('#story'), side = document.querySelector('#side');
const runCard = ui.card(side, 'Work it out');
const transport = new Transport(runCard, { speed: 0.6, onStep: stepOnce, onReset: () => { S.walk = null; S.auto = true; S.touch = null; show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';       // the dials below stay put while the words change
const dials = ui.card(side, 'The two dials');
const k1Dial = ui.slider(dials, { label: 'k₁: how slowly repeats fade', min: 0, max: 10, step: 0.1, value: S.o.k1, format: v => v.toFixed(1), onInput: v => { S.o.k1 = +v.toFixed(1); look('again'); changed(); }, hint: '0: only whether the word is there. 10: repeats keep paying for long.' });
const bDial = ui.slider(dials, { label: 'b: how much length matters', min: 0, max: 1, step: 0.05, value: S.o.b, format: v => v.toFixed(2), onInput: v => { S.o.b = +v.toFixed(2); look('length'); changed(); }, hint: '0: not at all. 1: only the word’s share of the note counts.' });
const back = ui.row(dials);
ui.button(back, { label: 'usual dials', onClick: () => { setDials(USUAL); changed(); } });
ui.button(back, { label: 'restore the notes', onClick: () => { S.docs = opening(); S.picked = null; note.editing = false; changed(); } });
function setDials(o) { S.o = { ...USUAL, ...o }; k1Dial.set(S.o.k1, true); bDial.set(S.o.b, true); }
/** Turn to the picture that shows what is being changed. */
function look(v) { if (v !== S.view) { S.view = v; viewSeg.set(v, true); } }

/* ---------- making a note say a word more often, or less ---------- */
// The text itself changes: a repeat is written at its end, and taking one away removes the last place the word stands. The title's
// own mentions stay. While a dot is dragged, "before" is where the drag began.
const inTitle = t => tokens(title(S.open)).filter(x => !STOP.has(x.w) && singular(x.w) === t).length;
function setCount(term, want) {
  const id = S.open, d = S.docs[id], from = countIn(term), to = Math.max(inTitle(term), Math.min(MOST, want)); if (to === from) return;
  const T = S.touch, was = S.dragging && T && T.term === term && T.id === id ? T : { id, term, from, plain: partOf(S.plain, id, term), bm: partOf(S.best, id, term), place: placeOf(S.best, id), plainPlace: placeOf(S.plain, id) };
  for (let n = from; n < to; n++) d.text = `${d.text.trimEnd()} ${term}`;
  for (let n = from; n > to; n--) { const at = tokens(d.text).filter(x => singular(x.w) === term).pop(); d.text = (d.text.slice(0, at.from).trimEnd() + d.text.slice(at.to)).trim(); }
  S.picked = id; note.editing = false; look('again'); search2(); S.touch = { ...was, to }; show();
}

/* ---------- experiments ---------- */
// Set everything an experiment needs, starting from the page as it opens. `open`: the title of the note to open.
function preset({ q, k1 = USUAL.k1, b = USUAL.b, add = [], view = 'again', open = null }) {
  setDials({ k1, b }); S.docs = opening(add); S.q = q; ask.set(q, true); note.editing = false; S.auto = true; look(view);
  S.picked = open ? S.docs.findIndex(d => d.title === open) : null; changed();
}
const tell = (step, head, body) => story.say({ step, title: head, body, math: workings() }), first = () => `"${esc(title(S.best[0].id))}" comes first`;
/** Turn one dial down from where it stands, by its own steps, until a different note leads: { v, id }, or null. */
function takesOver(dial, stepBy) {
  const lead = S.best[0].id;
  for (let n = Math.round(S.o[dial] / stepBy) - 1; n >= 0; n--) { const v = n * stepBy, r = search({ [dial]: v }); if (r[0].id !== lead && !level(r[0].score, scoreOf(r, lead))) return { v, id: r[0].id }; }
  return null;
}
experiments(ui.card(side, 'Try this'), [
  { title: 'Pay every repeat', text: 'Turn k₁ up to 10 and b down to 0.', run: () => {
    preset({ q: 'coffee and sleep', k1: 10, b: 0 }); const [a, z] = S.best, t = takesOver('k1', 0.1);
    tell('k₁ = 10, b = 0', first(), `The curve now runs much closer to the straight line of plain counting, so saying "coffee" ${times(countIn('coffee', a.id))} pays off: ${f2(a.score)} against ${f2(z.score)} for ${B(title(z.id))}. ${t ? `Slide k₁ down slowly: at <b>${t.v.toFixed(1)}</b>, ${B(title(t.id))} takes over.` : ''}`);
  } },
  { title: 'Pay a word once only', text: 'Turn k₁ down to 0.', run: () => {
    preset({ q: 'coffee and sleep', k1: 0, open: ADVERT.title }); const mine = scoreOf(S.best, AD), same = S.best.filter(x => x.id !== AD && level(x.score, mine));
    tell('k₁ = 0', 'There, or not there', `The advert says "coffee" ${times(countIn('coffee', AD))} and gets ${f2(mine)}. ${same.length ? `${names(same.map(x => title(x.id)))} ${same.length === 1 ? 'says' : 'say'} it ${times(countIn('coffee', same[0].id))} and ${same.length === 1 ? 'gets' : 'get'} exactly the same. ` : ''}Repeats are worth nothing now. K is 0 whatever the length, so moving b changes no score either: try it.`);
  } },
  { title: 'Ask for two things', text: 'Ask for "steel strings". No note was added for this one.', run: () => {
    preset({ q: 'steel strings' }); const a = S.best[0], p = S.plain[0], word = heaviest(p), T = [...S.r.bag.keys()], lacks = T.filter(t => !countIn(t, p.id));
    tell('the usual dials', `BM25: ${esc(title(a.id))}. Counting: ${esc(title(p.id))}`, `${B(title(p.id))} says "${esc(word)}" ${times(countIn(word, p.id))}${lacks.length ? ` and "${esc(lacks[0])}" never` : ''}, and plain counting puts it first. ${B(title(a.id))} says ${T.map(t => `"${esc(t)}" ${times(countIn(t, a.id))}`).join(' and ')}. A first mention pays more than any repeat, so BM25 leans towards notes that have <b>all</b> the words you asked for.`);
  } },
  { title: 'Paste a note twice', text: 'Add a copy of "Salt water" that says everything twice, and set b to 0.', run: () => {
    const s = LIBRARY.find(d => d.title === 'Salt water'); preset({ q: 'why is sea water salty', b: 0, view: 'length', add: [{ title: `${s.title}, ${s.title}`, text: `${s.text} ${s.text}` }] });
    const at = v => { const r = search({ b: v }); return [scoreOf(r, S.docs.length - 1), scoreOf(r, s.id)]; }, [d0, s0] = at(0), [d1, s1] = at(1), [du, su] = at(USUAL.b);
    tell('b = 0', first(), `The copy says nothing new. With the length ignored it gets <b>${f2(d0)}</b>, and the note itself ${f2(s0)}. Slide b to 1 and ${level(d1, s1) ? `both get exactly ${f2(s1)}` : `it is ${f2(d1)} against ${f2(s1)}`}: twice the mentions in twice the words is the same share. At the usual 0.75 the copy ${du > su ? 'keeps a small lead' : 'falls behind'}, ${f2(du)} to ${f2(su)}.`);
  } },
  { title: 'Win by saying almost nothing', text: 'Add a note that says only "Need sleep."', run: () => {
    preset({ q: 'how much sleep do we need', view: 'length', add: [{ title: 'To do', text: 'Need sleep.' }] }); const k = S.docs.length - 1, z = S.best.find(d => d.id !== k), t = takesOver('b', 0.05);
    tell('the method fails', first(), `${B(title(k))} has ${plural(lengthOf(k), 'counted word')} and answers nothing. It is so short that one mention pays ${f2(pays(1, lengthOf(k)))} times the word’s rarity, and it beats ${B(title(z.id))}, which has the answer, by ${f2(scoreOf(S.best, k))} to ${f2(z.score)}. ${S.plain[0].id === z.id ? 'Plain counting gets this one right. ' : ''}${t ? `With b at <b>${t.v.toFixed(2)}</b> or less ${B(title(t.id))} leads, but that goes easier on long notes too.` : ''}`);
  } },
], { state: S, keep: ['docs', 'q', 'o', 'view', 'auto', 'picked', 'walk', 'touch'], redraw: ({ walk: w, touch }) => {
  setDials(S.o); viewSeg.set(S.view, true); ask.set(S.q, true); note.editing = false; changed(); S.walk = w; S.touch = touch; show();
} });
const read = ui.readout(ui.card(side, 'Right now'), [['bm', 'best by BM25'], ['pl', 'best by counting'], ['len', 'open note'], ['avg', 'average note'], ['K', 'K of the open note'], ['most', 'most a word brings']]);

/* ---------- the pictures ---------- */
const COL = t => { const i = [...S.r.bag.keys()].indexOf(t); return i < 0 ? theme.c('--ink-faint') : wordColor(i); };
const plot = new Plot('#plot', { avoid: true, x: [0, 10], y: [0, 4], pad: [14, 16, 42, 54], xLabel: ' ', yLabel: ' ', draw(p) { if (S.r) (S.view === 'again' ? drawAgain : drawLength)(p); } });
/** What the picture draws right now: plain counting until step 3, then the fading alone, then both dials. */
const pay = n => { const w = walk(); return w.fade ? pays(n, lengthOf(S.open), w.len ? S.o : { ...S.o, b: 0 }) : n; };
const inHand = () => [...S.r.bag.keys()].map(term => ({ term, x: countIn(term), y: pay(countIn(term)) })), found = () => S.r.docs.filter(d => d.score > 1e-12);
function viewFor() {
  if (S.view === 'again') {
    const D = inHand(), most = Math.max(0, ...D.map(d => d.x)), hi = Math.max(4, 1.15 * Math.max(0, ...D.map(d => d.y))), wide = Math.max(10.8, most + 1.2);
    plot.o.xLabel = 'times the open note says the word'; plot.o.yLabel = 'pay, × the word’s rarity'; plot.setView({ x: [-0.45, S.dragging ? Math.max(plot.o.x[1], wide) : wide], y: [-0.045 * hi, hi] });
  } else {
    const hi = Math.max(2.4, 1.12 * Math.max(0, ...found().map(d => pays(1, lengthOf(d.id)))));
    plot.o.xLabel = 'length of the note, in counted words'; plot.o.yLabel = 'pay for one mention, × rarity'; plot.setView({ x: [0, Math.max(...S.ix.len) * 1.08], y: [0, hi] });
  }
}
// What the open note is paid for saying a word 1, 2, 3 … times: the curve, and under it one gold riser for each mention: what that mention adds.
function drawAgain(p) {
  const w = walk(), X = p.view.x[1], Y = p.view.y[1], muted = theme.c('--ink-muted'), gilt = theme.c('--gilt-ink'), ink = theme.c('--ink'), most = S.o.k1 + 1, narrow = p.rect.W < 330, add = n => pay(n) - pay(n - 1);
  p.line(0, 0, X, X, { color: muted, width: 1.75, dash: w.fade ? [5, 4] : [] });
  ['plain counting', '+ 1 each time'].forEach((t, i) => p.text(Y * 0.93, Y * 0.93, t, { align: 'right', dx: -13 - i * 15 * p.sx / p.sy, dy: 6 + i * 15, size: narrow ? 11 : 12, color: muted }));      // left of the line, where nothing else is ever drawn
  if (w.fade) {
    if (most < Y * 0.98) { p.line(0, most, X, most, { color: gilt, width: 1.25, dash: [2, 4] }); p.text(X, most, `never above k₁ + 1 = ${most.toFixed(1)}`, { align: 'right', dx: -8, dy: -12, size: 12, color: gilt, avoid: true }); }
    for (let n = 1; n <= X; n++) { p.line(n - 1, pay(n - 1), n, pay(n - 1), { color: muted, width: 1, alpha: 0.55 }); p.line(n, pay(n - 1), n, pay(n), { color: gilt, width: 4.5, alpha: 0.9 }); }
    if (S.o.k1 > 0.04) { const pts = [[0, 0]]; for (let n = 0.1; n <= X; n += 0.1) pts.push([n, pay(n)]); p.path(pts, { color: ink, width: 1.75, alpha: 0.8 }); }
  }
  const at = new Map(); inHand().forEach(d => at.set(d.x, [...(at.get(d.x) || []), d]));                     // words said equally often share a dot, their names stacked
  for (const ds of at.values()) p.dot(ds[0].x, ds[0].y, { r: 9, color: COL(ds[0].term), ringColor: ink });
  // what a mention adds stands under its riser, the names above the dots (on the bare line below them), so the two never meet
  if (w.fade) for (const n of narrow ? (at.has(0) ? [1, 5, 10] : [1, 2, 5, 10]) : [1, 2, 3, 4, 10]) if (n < X) p.text(n, n === 1 ? 0 : pay(n - 1), '+' + add(n).toFixed(2), { align: n === 1 ? 'left' : 'center', dx: n === 1 ? 6 : 0, dy: n === 1 ? -4 : 13, size: 11, mono: true, color: gilt });
  for (const ds of at.values()) ds.forEach((d, i) => p.text(d.x, d.y, d.term, { dx: 9, dy: (!d.x ? -25 : w.fade ? -20 : 20) + i * (w.fade || !d.x ? -17 : 17), size: 13, weight: 700, bg: true }));
}
// What one mention pays in notes of every length. At the average it is always 1, wherever the dials stand.
function drawLength(p) {
  const X = p.view.x[1], Y = p.view.y[1], avg = S.ix.avgLen, muted = theme.c('--ink-muted'), gilt = theme.c('--gilt-ink'), ink = theme.c('--ink'), f = L => pays(1, L), ds = found();
  p.line(avg, 0, avg, Y, { color: muted, width: 1.25, dash: [5, 4] }); p.text(avg, 0, `average: ${avg.toFixed(1)}`, { dx: 7, dy: -11, size: 12, color: muted, avoid: true });
  p.line(0, 1, X, 1, { color: muted, width: 1.5, dash: [5, 4] }); p.text(0, 1, 'plain counting: always 1', { dx: 8, dy: 13, size: 12, color: muted, avoid: true });
  p.fn(L => (L < 0.3 ? NaN : f(L)), { color: ink, width: 2 });
  for (const d of ds) if (d.id !== S.open) p.dot(lengthOf(d.id), f(lengthOf(d.id)), { r: 5, color: muted, ringColor: ink });
  p.dot(lengthOf(S.open), f(lengthOf(S.open)), { r: 8.5, color: theme.c('--gilt'), ringColor: ink });
  const by = ds.map(d => d.id).sort((a, b) => lengthOf(a) - lengthOf(b));
  for (const id of new Set([S.open, by[0], by[by.length - 1]].filter(id => id !== undefined))) { const L = lengthOf(id), end = L > X * 0.55; p.text(L, f(L), title(id), { dx: end ? -9 : 11, dy: -17, align: end ? 'right' : 'left', size: 12, bg: true, color: id === S.open ? gilt : ink }); }
}
const dotAt = at => nearestDot(plot, found(), d => [lengthOf(d.id), pays(1, lengthOf(d.id))], at);
plot.on('move', at => {
  if (S.view === 'again') { const n = Math.round(at.x); return n < 1 || !walk().fade ? plot.tip(null) : plot.tip(`mention ${n} adds ${f3(pay(n) - pay(n - 1))}\nall ${n} together: ${f3(pay(n))}\nplain counting: ${n}`, n, Math.min(pay(n), plot.view.y[1])); }
  const d = dotAt(at), L = d && lengthOf(d.id); if (d) plot.tip(`${title(d.id)}\n${plural(L, 'counted word')}\none mention pays ${f3(pays(1, L))}\nK = ${f3(halfway(L))}`, L, pays(1, L)); else plot.tip(null);
});
plot.on('leave', () => plot.tip(null));
plot.on('click', at => { const d = S.view === 'length' && dotAt(at); if (d) openNote(d.id); });
plot.draggable(() => (S.view === 'again' && S.r ? inHand() : []), { radius: 18,
  onDrag(pt, i, at) { plot.tip(null); if (!S.dragging) { S.dragging = true; S.touch = null; } setCount(pt.term, Math.round(at.x)); },
  onEnd() { S.dragging = false; viewFor(); } });

// for the keyboard: on the curve the arrows say a word more or less often, up and down change the word; in the other view they go from note to note
let inKey = 0; const keyed = () => (S.view === 'again' && S.r ? inHand()[Math.min(inKey, inHand().length - 1)] : null);
plotKeys(plot, { label: 'the curve: how often the open note says a word', turn: (dx, dy) => { if (dy) inKey = (inKey + 1) % Math.max(1, inHand().length); else setCount(keyed().term, keyed().x + dx); }, spot: () => { const d = keyed(); return d ? [...plot.px(d.x, d.y), 13] : null; }, name: () => { const d = keyed(); return d ? `${d.term}, said ${times(d.x)}` : ''; } });
plotKeys(plot, { label: 'the notes by their length', items: () => (S.view === 'length' && S.r ? found().sort((a, b) => lengthOf(a.id) - lengthOf(b.id)) : []), spot: d => plot.px(lengthOf(d.id), pays(1, lengthOf(d.id))) });

/* ---------- stepping ---------- */
// 1 = weigh the words by rarity, 2 = count them, 3 = let repeats fade (k1), 4 = judge the length (b).
function walk() { const at = S.walk === null ? TOTAL : S.walk; return { at, all: S.walk === null, counted: at > 1, fade: at > 2, len: at > 3 }; }
function stepOnce() {
  if (S.walk === null) { S.walk = 0; S.auto = true; S.picked = null; }
  S.walk++; S.touch = null; note.editing = false; story.hush();
  if (S.auto) look(S.walk === TOTAL ? 'length' : 'again');
  show(); return S.walk >= TOTAL || !S.plain.length;
}
const stage = at => (at < 2 ? [] : at === 2 ? S.plain : at === 3 ? S.faded : S.best);
/** The note that loses most when repeats fade: { id, was, now }. */
const loser = () => S.plain.map(d => ({ id: d.id, was: d.score, now: scoreOf(S.faded, d.id) })).reduce((a, b) => (b.was - b.now > a.was - a.now + 1e-12 ? b : a));

/* ---------- drawing the page ---------- */
function openNote(id) { S.picked = id; note.editing = false; S.touch = null; story.hush(); show(); }
function search2() {
  S.ix = buildIndex(S.docs); S.r = bm25Search(S.ix, S.q, S.o); S.best = ranked(S.r.docs); S.faded = search({ b: 0 }); S.plain = plainSearch(S.ix, S.q);
  S.walk = null; S.touch = null; story.hush(); transport.pause(); transport.rearm();
}
// The question, the notes or a dial changed: search again and show the finished rankings.
function changed() { search2(); show(); }
function show() {
  const w = walk(), now = stage(w.at), lead = w.at === 3 && S.plain.length ? loser() : now[0] || S.best[0], none = S.r.bag.size ? 'No note uses any of these words.' : 'Type a question above.';
  S.open = S.picked !== null && S.docs[S.picked] ? S.picked : lead ? lead.id : 0;
  const rows = list => list.map(d => ({ id: d.id, title: title(d.id), score: d.score, text: f2(d.score), parts: d.parts.map(p => ({ value: p.value, color: COL(p.term) })) }));
  left.head.innerHTML = w.len ? `BM25<small>k₁ = ${S.o.k1.toFixed(1)}, b = ${S.o.b.toFixed(2)}</small>` : `BM25 so far<small>${['', 'nothing counted yet', 'count × rarity', `and repeats fade: k₁ = ${S.o.k1.toFixed(1)}`][w.at]}</small>`;
  left.list.set(rows(now), { picked: S.open, empty: w.at === 1 ? 'No word has been counted yet.' : none }); right.list.set(rows(S.plain), { picked: S.open, empty: none });
  questionChips(ask.chips, S.q, S.ix, { color: COL, note: (t, n) => `in ${plural(n, 'note')} · rarity ${f2(idfOf(t))}`, shown: () => true });
  drawNote(w, now); viewFor();
  read.set('bm', S.best[0] ? title(S.best[0].id) : 'none'); read.set('pl', S.plain[0] ? title(S.plain[0].id) : 'none');
  read.set('len', plural(lengthOf(S.open), 'word')); read.set('avg', S.ix.avgLen.toFixed(1)); read.set('K', f3(halfway(lengthOf(S.open)))); read.set('most', `${(S.o.k1 + 1).toFixed(1)} × rarity`);
  runHint.innerHTML = w.all ? 'Start here. Press <b>step</b> to build BM25 out of plain counting, one change at a time. Then turn the dials.'
    : w.len ? 'That was the whole method. Press <b>reset</b> to start over, turn a dial, or try an experiment below.' : 'Press <b>step</b> for the next change, or <b>run</b> to go to the end.';
  story.show(words(w));
}
function drawNote(w, now) {
  const d = S.docs[S.open], val = (list, t) => { const v = partOf(list, S.open, t); return v ? f2(v) : '0'; };
  note.set({ id: S.open, title: d.title, text: d.text, mark: t => { const term = singular(t.w); return !STOP.has(t.w) && S.r.bag.has(term) ? { color: COL(term), hit: true, title: `${term}: ${times(countIn(term))} in this note` } : null; } });
  counts.innerHTML = S.r.bag.size ? `<span>${plural(lengthOf(S.open), 'counted word')}, average ${S.ix.avgLen.toFixed(1)}</span><span>says it</span><span class="is-num is-head">BM25</span><span class="is-num is-head">counting</span>` + [...S.r.bag.keys()].map(t => {
    const c = countIn(t), e = esc(t), b = (d, sign, say, off) => `<button type="button" data-t="${e}" data-d="${d}" aria-label="say ${e} once ${say}"${off ? ' disabled' : ''}>${sign}</button>`;
    return `<b><i style="background:${COL(t)}"></i><em>${e}</em></b><span class="bm-step">${b(-1, '−', 'less', c <= inTitle(t))}<b>${c}</b>${b(1, '+', 'more', c >= MOST)}</span><span class="is-num">${w.counted ? val(now, t) : '…'}</span><span class="is-num">${val(S.plain, t)}</span>`;
  }).join('') : '';
}
theme.onChange(() => show());

/* ---------- the story: the arithmetic of what is on screen ---------- */
const table = (rows, head) => { const wide = Math.max(4, ...rows.map(r => r[0].length)), line = ([w, rest]) => `${esc(w)}${' '.repeat(wide - w.length)}  ${rest}`; return [line(['word', head]), ...rows.map(line)].join('\n'); };
const twice = t => { const n = S.r.bag.get(t); return n > 1 ? `${n} × ` : ''; };                          // a word asked for twice counts twice
/** The sum behind a note's score, one line for each word it shares with the question. o: the dials; without K for the fading alone. */
function workings(id = S.open, o = S.o, withK = true) {
  const d = bm25Search(S.ix, S.q, o).docs[id], L = d.parts.filter(p => p.value > 0), K = withK ? f3(halfway(lengthOf(id), o)) : o.k1.toFixed(1); if (!L.length) return `${esc(title(id))} has none of the words: 0`;
  return (withK ? `K = ${o.k1.toFixed(1)} × (1 − ${o.b} + ${o.b} × ${lengthOf(id)} ÷ ${f2(S.ix.avgLen)}) = ${K}\n` : `${esc(title(id))}\n`)
    + table(L.map(p => { const c = countIn(p.term, id); return [p.term, `${twice(p.term)}${f3(idfOf(p.term))} × ${c} × ${(o.k1 + 1).toFixed(1)} ÷ (${c} + ${K}) = <em>${f2(p.value)}</em>`]; }), `rarity × count × (k₁ + 1) ÷ (count + ${withK ? 'K' : 'k₁'})`)
    + (L.length > 1 ? `\nsum <em>${f2(d.score)}</em>` : '');
}
/** Why BM25 and plain counting disagree about the first place: the fading alone does it, or only the length does. */
function because() {
  const a = S.plain[0], z = S.best[0];
  if (level(scoreOf(S.plain, z.id), a.score)) return `Plain counting has it level with ${B(title(a.id))}.`;
  if (S.faded[0].id !== z.id) return `Plain counting prefers ${B(title(a.id))}. Here the length decides: ${B(title(S.faded[0].id))} has ${lengthOf(S.faded[0].id)} counted words, ${B(title(z.id))} has ${lengthOf(z.id)}, and the average is ${S.ix.avgLen.toFixed(1)}.`;
  const f = entry(S.faded, a.id), t = a.parts.map((p, i) => [p.term, p.value - f.parts[i].value]).reduce((x, y) => (y[1] > x[1] ? y : x))[0], c = times(countIn(t, a.id));
  return `Plain counting prefers ${B(title(a.id))}, ${a.id === AD ? 'an advert' : 'a note'} that says "${esc(t)}" ${c} and is paid in full each time. BM25 pays most for the first mention and less for every repeat, so ${B(title(z.id))} wins, ${f2(z.score)} to ${f2(scoreOf(S.best, a.id))}.`;
}
function words(w) {
  const bag = [...S.r.bag.keys()], known = bag.filter(t => S.ix.df.has(t)), all = tokens(S.q), N = S.ix.N, top = S.best[0], o = S.o, step = `step ${w.at} of ${TOTAL}`;
  if (!all.length) return { step: 'waiting', title: 'Ask something', body: 'Type a question, or press a word in the note.' };
  if (!bag.length) return { step: 'no match', title: 'Only common words', body: 'Very common words such as "the" and "how" are dropped, and nothing else is left. Ask with a word that means something.' };
  if (!known.length) return { step: 'no match', title: 'No note uses any of these words', body: `BM25 can only match words that are there. Press + beside ${B(bag[0])} to make the open note say it.` };
  if (S.touch) return touched(S.touch);
  if (w.at === 1) {
    const by = [...known].sort((a, b) => idfOf(b) - idfOf(a)), rare = by[0], common = by[by.length - 1], n = t => S.ix.df.get(t), dropped = all.filter(t => STOP.has(t.w)).length;
    return { step, title: 'Weigh each word by its rarity', body: `${dropped ? `${plural(dropped, 'common word')} dropped. ` : ''}A word found in few notes tells you more. ${known.length === 1 ? `${B(rare)} is in ${n(rare)} of the ${N}.` : level(idfOf(rare), idfOf(common)) ? `${names(known)} weigh the same here.` : `${B(rare)} is in ${plural(n(rare), 'note')} and weighs more than ${B(common)}, which is in ${n(common)}.`} This part is as in TF-IDF, and both rankings here use the same rarity.`,
      math: `rarity (IDF) = ln(1 + (N − n + 0.5) ÷ (n + 0.5)),  N = ${N}\n${table(known.map(t => [t, `ln(1 + (${N} − ${n(t)} + 0.5) ÷ (${n(t)} + 0.5)) = <em>${f3(idfOf(t))}</em>`]), 'n = notes that have it')}` };
  }
  if (w.at === 2) {
    const d = S.plain[0], t = heaviest(d), c = countIn(t, d.id);
    return { step, title: 'Count the words', body: `Each note gets count × rarity for every word of the question. So far this is plain counting, and the two lists agree. ${B(title(d.id))} leads${c > 1 ? `. It says "${esc(t)}" ${times(c)}, and the last of them pays as much as the first` : ''}.`,
      math: `${esc(title(S.open))}\n${table(entry(S.plain, S.open)?.parts.filter(p => p.value > 0).map(p => [p.term, `${twice(p.term)}${countIn(p.term)} × ${f3(idfOf(p.term))} = <em>${f2(p.value)}</em>`]) ?? [], 'count × rarity')}` };
  }
  if (w.at === 3) {
    const d = loser(), a = S.plain[0], z = S.faded[0], avg = S.ix.avgLen, g = n => f2(bm25Term(n, 1, avg, avg, o) - bm25Term(n - 1, 1, avg, avg, o));
    return { step, title: `Let repeats fade: k₁ = ${o.k1.toFixed(1)}`, body: `The first mention pays ${g(1)} × rarity, the second adds ${g(2)}, the third ${g(3)}, the tenth ${g(10)}: the gold bars in the picture. ${d.was - d.now > 1e-9 ? `${B(title(d.id))} drops from ${f2(d.was)} to ${f2(d.now)}` : 'No note repeats a word, so nothing changes'}${a.id !== z.id ? `, and ${B(title(z.id))} takes the lead with ${f2(z.score)}` : `, and ${B(title(z.id))} still leads`}.`, math: workings(S.open, { k1: o.k1, b: 0 }, false) };
  }
  if (!w.all) {
    const diff = S.best.map(d => ({ id: d.id, by: d.score - scoreOf(S.faded, d.id) })), up = diff.reduce((a, b) => (b.by > a.by ? b : a)), down = diff.reduce((a, b) => (b.by < a.by ? b : a)), a = S.faded[0], line = (x, verb) => `${B(title(x.id))} (${plural(lengthOf(x.id), 'word')}) ${verb} ${f2(Math.abs(x.by))}`;
    return { step, title: `Judge the length: b = ${o.b.toFixed(2)}`, body: `K, the count that earns half of the most, grows with the length: a note longer than the average of ${S.ix.avgLen.toFixed(1)} counted words must say a word more often for the same pay. ${up.by > 0.005 ? line(up, 'gains') : 'No note gains'}${down.by < -0.005 ? ` and ${line(down, 'loses')}` : ''}. ${a.id === top.id ? `${B(title(top.id))} stays first.` : `${B(title(top.id))} takes the lead from ${B(title(a.id))}.`}`, math: workings() };
  }
  const place = placeOf(S.best, S.open), second = S.best[1];
  if (S.open !== top.id) return { step: 'open note', title: `${esc(title(S.open))}: ${place ? `place ${place}` : 'none of the words'}`, body: `${place ? `Plain counting has it at place ${placeOf(S.plain, S.open)}. ` : ''}The best note by BM25 is ${B(title(top.id))}, with ${f2(top.score)}.${place ? '' : ' Press + beside a word to make this note say it.'}`, math: workings() };
  return { step: 'result', title: `BM25 puts ${esc(title(top.id))} first`, body: `${S.plain[0].id !== top.id ? because() : `So does plain counting. ${!second ? 'No other note has any of the words.' : level(second.score, top.score) ? `${B(title(second.id))} has the same score.` : `Next comes ${B(title(second.id))} with ${f2(second.score)}.`}`} Press <b>step</b> to see it built up, or + to say a word again.`, math: workings() };
}
// The visitor made the open note say a word more often, or less: what each way of counting pays for that.
function touched({ id, term, from, to, plain, bm, place, plainPlace }) {
  const up = to > from, n = Math.abs(to - from), now = partOf(S.best, id, term), all = (S.o.k1 + 1) * idfOf(term) * S.r.bag.get(term), pay = up ? 'pays' : 'takes back', where = (a, b) => (!b ? 'off the list' : a === b ? `still at place ${b}` : a ? `from place ${a} to ${b}` : `at place ${b}`);
  if (!n) return { step: 'back again', title: `"${esc(term)}": ${times(to)}, as before`, body: 'Nothing has changed since you began to drag.', math: workings() };
  return { step: up ? 'said again' : 'said less', title: up && n === 1 ? `Mention ${to} of "${esc(term)}"` : `"${esc(term)}": from ${from} to ${to}`,
    body: `Plain counting ${pay} <b>${f2(Math.abs(partOf(S.plain, id, term) - plain))}</b> for ${n === 1 ? 'it' : `the ${n} mentions`}, BM25 <b>${f2(Math.abs(now - bm))}</b>. ${up ? (S.o.k1 < 0.05 ? 'With k₁ at 0 only being there counts. ' : `The word now brings ${Math.round(100 * now / all)}% of the ${f2(all)} it could ever bring. `) : ''}The note is ${where(place, placeOf(S.best, id))} in BM25, ${where(plainPlace, placeOf(S.plain, id))} in plain counting.${up && to < 10 ? ' Say it again.' : ''}`, math: workings() };
}

/* ---------- start ---------- */
changed();
// the numbers in the page's own prose: a note of average length with the usual dials
const paid = n => bm25Term(n, 1, 1, 1, USUAL), extra = (n, d) => (paid(n) - paid(n - 1)).toFixed(d);
fillIn({ m1: String(+paid(1).toFixed(6)), m2: extra(2, 2), m3: extra(3, 2), m10: `only ${extra(10, 3)}`, most: `${(USUAL.k1 + 1).toFixed(1)} times the rarity` });
window.__aie = { S, walk, plot };                    // for the page test
