// The whole RAG chain on one screen: cut, index, fetch, prompt, answer. The chain is in chain.js and the cutting in chunk.js (both
// checked against Python in qa/aie). There is no language model here: the reader is the rule described in chain.js, and the page says so.
// Fourteen questions run through the chain at every change, and each is marked with the stage that lost its answer.
import { Transport, ui, theme, esc } from '../../../lab/lab.js';
import { HANDBOOK, HANDBOOK_QA } from './library.js';
import { STOP, tokens, singular, markup } from './text.js';
import { asOneText, readText, cutText, locate, holds, printed } from './chunk.js';
import { REFUSAL, build, runChain, promptLines, countWords, follow } from './chain.js';
import { cutHTML, pieceHTML, flatText, bareText, put, centre } from './chunk-view.js';
import { askBox, stageCard, rankList, storyCard, experiments, wordColor, make, f2, plural, times } from './aie.js';

const NAMES = ['cut', 'index', 'fetch', 'prompt', 'answer'], WAYS = { size: 'every n words', sentence: 'whole sentences', heading: 'at headings' };
const SHORT = ['price', 'power tool', 'late fee', 'Saturday', 'printer', 'how many', 'battery', 'new card', 'cancel', 'chainsaw', 'dog', 'parking', 'founder', 'phone'];
// Questions the handbook does not answer. key: the word that would have to turn up in it before they could be answered.
const NOT_THERE = [['Can I bring my dog?', 'dogs?'], ['How much does parking cost?', 'parking'], ['Who founded the library?', 'founded'], ['What is the phone number?', 'phone number']];
const USUAL = { how: 'sentence', size: 40, share: 0.25, fetch: 2, room: 100, need: 0.5, auto: true }, ORIGINAL = asOneText(HANDBOOK), WAS = readText(ORIGINAL);
const QA = [...HANDBOOK_QA.map(x => ({ q: x.q, title: HANDBOOK[x.doc].title, span: locate(WAS, x.answer, HANDBOOK[x.doc].title) })), ...NOT_THERE.map(([q, key]) => ({ q, key: new RegExp(`(^|[^\\p{L}])${key}($|[^\\p{L}])`, 'iu') }))];
// text, doc: the handbook as it stands. built: what the index was made from ({ doc, pieces, index }); it is older than doc when the
// handbook was edited and the index was not rebuilt. qi: the test question that is open, null for the visitor's own. open: the stage
// that is open, null for the page's choice. walk: null = the whole chain has run, a number = that many stages. all: the 14 results.
const S = { ...USUAL, text: ORIGINAL, doc: WAS, built: null, q: QA[0].q, qi: 0, open: null, walk: null, pick: null, all: [], now: null, editing: false };

const B = t => `<b>${esc(t)}</b>`, Q = t => `"${esc(t)}"`, piece = i => `piece ${i + 1}`, cap = t => t[0].toUpperCase() + t.slice(1), pct = v => `${Math.round(100 * v)}%`, len = r => r[1] - r[0];
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'), listed = (list, and = 'and') => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${and} ${list[list.length - 1]}`);
const some = (ids, max = 4) => `${ids.length === 1 ? 'piece' : 'pieces'} ${ids.length > max ? ids.slice(0, max).map(i => i + 1).join(', ') + ' …' : listed(ids.map(i => i + 1))}`;
const overlapOf = (size, share = S.share) => Math.floor(size * share + 1e-9), way = () => ({ how: S.how, size: S.size, overlap: overlapOf(S.size) }), dials = () => S.how !== 'heading';
const GOOD = () => theme.series(5), BAD = () => theme.series(7), stale = () => S.built.doc.text !== S.doc.text;

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'ask the handbook', value: S.q, placeholder: 'type a question', onInput: v => { stop(); const i = QA.findIndex(x => x.q === v.trim()); S.q = v; S.qi = i < 0 ? null : i; S.open = S.pick = null; story.hush(); answer(); show(); } });
ask.el.classList.add('ck-ask');
ask.chips.addEventListener('click', e => { const b = e.target.closest('.ck-q'); if (b) { stop(); openQuestion(+b.dataset.i); show(); } });
const flow = document.querySelector('#flow'); flow.addEventListener('click', e => { const b = e.target.closest('.rg-stage'); if (b) { const n = +b.dataset.n; if (S.walk !== null && n > S.walk) return; openStage(n); show(); } });
const card = stageCard('#open', 'the open stage'), body = card.body, btns = ui.row(card.head);
const editBtn = ui.button(btns, { label: 'edit', onClick: () => { S.editing = !S.editing; story.hush(); show(); } });
const restoreBtn = ui.button(btns, { label: 'restore', onClick: () => { S.editing = false; setText(ORIGINAL); if (!S.auto) rebuild(); changed(); } });
const copyBtn = ui.button(btns, { label: 'copy', title: 'Copy the prompt, to give it to a real language model', onClick: async () => { let done = true; try { await navigator.clipboard.writeText(prompt().map(l => l.text).join('\n')); } catch { done = false; } copyBtn.textContent = done ? 'copied' : 'not allowed'; setTimeout(() => { copyBtn.textContent = 'copy'; }, 1500); } });
const reply = stageCard('#reply', 'answer by a simple rule, not a language model'), verdict = reply.head.appendChild(make('div', 'rg-verdict')), story = storyCard('#story'), side = document.querySelector('#side');
body.addEventListener('click', e => {
  if (e.target.closest('.rg-rebuild')) { rebuild(); changed(); }
});
const runCard = ui.card(side, 'Follow the question');
const transport = new Transport(runCard, { speed: 0.5, onStep: () => { S.walk = Math.min(5, (S.walk ?? 0) + 1); S.open = S.walk; S.pick = null; S.editing = false; story.hush(); show(); return S.walk >= 5; }, onReset: () => { S.walk = S.open = S.pick = null; story.hush(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '32px';
const set = ui.card(side, 'The five stages'); set.className = 'rg-set';
/** A dial changed: turn to its stage and run everything again. */
const turned = (n, change) => v => { change(v); openStage(n); if (n === 1) rebuild(); changed(); };
const waySeg = ui.seg(set, { label: '1 cut', options: Object.entries(WAYS), value: S.how, exact: true, onChange: turned(1, v => { S.how = v; }) });
const sizeDial = ui.slider(set, { label: 'size of a piece', min: 5, max: 200, value: S.size, log: true, format: v => `${Math.round(v)} words`, onInput: turned(1, v => { S.size = Math.round(v); }) });
const shareDial = ui.slider(set, { label: 'overlap', min: 0, max: 0.5, step: 0.05, value: S.share, format: v => (overlapOf(S.size, v) ? plural(overlapOf(S.size, v), 'word') : 'none'), onInput: turned(1, v => { S.share = +v.toFixed(2); }) });
const autoCheck = ui.check(set, { label: '2 index: rebuild it after an edit', value: S.auto, onChange: v => { S.auto = v; if (v) rebuild(); openStage(2); changed(); } });
const fetchDial = ui.slider(set, { label: '3 fetch: how many pieces', min: 1, max: 6, step: 1, value: S.fetch, format: String, onInput: turned(3, v => { S.fetch = v; }) });
const roomDial = ui.slider(set, { label: '4 prompt: room for the handbook', min: 10, max: 300, step: 10, value: S.room, format: v => `${v} words`, onInput: turned(4, v => { S.room = v; }) });
const needDial = ui.slider(set, { label: '5 answer: must cover', min: 0, max: 1, step: 0.05, value: S.need, format: v => (v ? `${pct(v)}` : 'never refuse'), onInput: turned(5, v => { S.need = +v.toFixed(2); }) });

function setDials(o) { Object.assign(S, o); waySeg.set(S.how, true); sizeDial.set(S.size, true); shareDial.set(S.share, true); autoCheck.set(S.auto, true); fetchDial.set(S.fetch, true); roomDial.set(S.room, true); needDial.set(S.need, true); }
function openStage(n) { S.open = n; S.pick = null; S.editing = false; story.hush(); }
function openQuestion(i) { S.qi = i; S.q = QA[i].q; ask.set(S.q, true); S.open = S.pick = null; story.hush(); answer(); }
function setText(t) { S.text = t; S.doc = readText(t); }
function rebuild() { S.built = build(S.doc, way()); }
function stop() { S.walk = null; transport.pause(); transport.rearm(); }

/* ---------- working it out ---------- */
/** Where the answer to a test question stands in a text: a range of words, or null. For a question the handbook does not answer: the first
    sentence with its key word, once somebody has written one. */
function answerIn(doc, x) {
  if (!x.key) return follow(WAS, x.span, doc, x.title);
  return doc.sentences.find(s => !doc.words[s[0]].head && x.key.test(flatText(doc, s))) || null;
}
/** One question through the chain, marked: { …runChain, old, want }. want: the answer as the handbook now gives it, old: true when the
    index was built from a text with another answer, lost: the stage that lost it, 0 if none, null if the page cannot judge. */
function ask1(q, x) {
  const o = { fetch: S.fetch, room: S.room, need: S.need }, then = x && answerIn(S.built.doc, x), now = x && (stale() ? answerIn(S.doc, x) : then), want = now ? bareText(S.doc, now) : null;
  const r = { ...runChain(S.built, q, o, then || null, !!x && (!!then || !!x.key)), want, old: false }; if (!x) return r;
  if (!x.key && !now) return { ...r, kept: null, lost: null };                                               // the answer was taken out of the text: nothing to judge by
  if ((then ? bareText(S.built.doc, then) : null) !== want) { r.old = true; r.kept = [true, false, false, false, false]; r.lost = want && r.reader.text.includes(want) ? 0 : 2; }
  return r;
}
function answer() { S.now = ask1(S.q, S.qi === null ? null : QA[S.qi]); }
function changed() { stop(); story.hush(); if (S.auto && stale()) rebuild(); S.all = QA.map(x => ask1(x.q, x)); answer(); show(); }
const prompt = () => promptLines(S.built, S.now.prompt, S.q, S.need > 0);

/* ---------- experiments ---------- */
function preset({ qi = 0, text = ORIGINAL, open = null, ...o }) {
  setDials({ ...USUAL, ...o }); S.editing = false; setText(ORIGINAL); rebuild(); setText(text); S.qi = qi; S.q = QA[qi].q; ask.set(S.q, true); S.pick = null; changed(); S.open = open; show();
}
const tell = (step, title, body, n = S.open || 5) => story.say({ step, title, body, math: sums(n) }), said = () => Q(S.now.reader.text.replace(/\s+/g, ' ')), right = () => S.all.filter(r => r.lost === 0).length, whoHolds = () => { const r = S.now.found, d = r.order.find(o => r.holders.includes(o.id)); return d ? d.id : r.holders[0]; };
experiments(ui.card(side, 'Try this'), [
  { title: 'Cut the answer in two', text: 'Every 20 words, no overlap.', run: () => { preset({ how: 'size', size: 20, share: 0, open: 1 }); tell('stage 1 breaks', `Lost at stage ${S.now.lost}: ${NAMES[S.now.lost - 1]}`, `A cut runs through ${B(S.now.want)}. The reader copies the best sentence it was given, ${said()}, and it cannot know that the end is missing. No later stage can repair this.`, 1); } },
  { title: 'Fetch only one piece', text: 'The piece with the answer comes second.', run: () => { preset({ qi: 8, fetch: 1, open: 3 }); const h = whoHolds(); tell('stage 3 breaks', `Lost at stage ${S.now.lost}: ${NAMES[S.now.lost - 1]}`, `The answer, ${B(S.now.want)}, is in ${piece(h)}, which came ${nth(S.now.found.place)}, and only ${plural(S.fetch, 'piece')} ${S.fetch === 1 ? 'was' : 'were'} fetched. ${S.now.reader.pick ? `So the reader answers with something else: ${said()} ` : ''}Turn "how many pieces" to ${S.now.found.place}.`, 3); } },
  { title: 'Run out of room', text: 'The right piece is fetched, and then it does not fit.', run: () => { preset({ qi: 8, room: 50, open: 4 }); const b = S.now.prompt.blocks.find(b => S.now.found.holders.includes(b.id)); tell('stage 4 breaks', `Lost at stage ${S.now.lost}: ${NAMES[S.now.lost - 1]}`, `${cap(piece(b.id))} has the answer and was fetched, but the piece before it took ${len(S.now.prompt.blocks[0].range)} of the ${S.room} words. Only ${len(b.range)} of its ${len(S.built.pieces[b.id])} words fit, and ${B(S.now.want)} was cut off. Give it more room, or cut smaller pieces.`, 4); } },
  { title: 'Ask what it cannot know', text: 'The handbook says nothing about parking.', run: () => { preset({ qi: 11 }); const b = S.now.reader.best; tell('no answer', S.now.reader.pick ? 'It made something up' : 'It says that it does not know', `The search fetched ${plural(S.now.ids.length, 'piece')} all the same: it always brings the nearest ones. The best sentence in them, ${Q(b.text)}, says "${b.terms.map(esc).join('" and "')}" and nothing about parking. That covers ${pct(b.share)} of the question, and the reader needs ${pct(S.need)}.`, 5); } },
  { title: 'Never let it refuse', text: 'The same question, with the way out taken away.', run: () => { preset({ qi: 11, need: 0, open: 5 }); tell('a made-up answer', S.now.reader.pick ? 'Now it makes something up' : 'It still refuses', `Asked what parking costs, it answers ${said()} That is the price of something else, and nothing in the answer warns you. The line that allowed a refusal is gone from the prompt too: open stage 4. Of the ${S.all.length} questions, ${right()} now end well.`, 5); } },
  { title: 'Change the price', text: 'Membership goes from 20 pounds to 35.', run: () => { preset({ text: ORIGINAL.replace('20 pounds a year', '35 pounds a year') }); tell('a new handbook', S.now.lost === 0 ? 'The answer changed with the page' : 'The new price did not arrive', `One number in the handbook was edited. The pieces were cut and indexed again, and the answer is now ${said()} Nothing had to be learned. Open stage 1 and press <b>edit</b> to change it yourself.`, 5); } },
  { title: 'Forget to rebuild the index', text: 'The same edit, but the index still holds the old text.', run: () => { preset({ text: ORIGINAL.replace('20 pounds a year', '35 pounds a year'), auto: false, open: 2 }); tell('stage 2 breaks', `Lost at stage ${S.now.lost}: ${NAMES[S.now.lost - 1]}`, `The handbook says ${B(S.now.want)}. The index was built before the edit, and everything after it reads the index, not the handbook. So the answer is the old one: ${said()} Press <b>rebuild the index</b>, in the open stage.`, 2); } },
  { title: 'Teach it something new', text: 'Add a page about parking, then ask again.', run: () => { preset({ qi: 11, text: ORIGINAL + '\n\n# Parking\n\nThe yard behind the library has room for ten cars. Parking costs 2 pounds a day.' }); tell('one page more', S.now.lost === 0 ? 'Now it knows' : 'It still does not find it', `Two sentences were added at the end of the handbook. The question it had to refuse before is answered: ${said()} It was copied from ${S.now.reader.pick ? `${piece(S.now.reader.pick.id)} of ${S.built.pieces.length}` : 'nowhere'}.`, 5); } },
], { state: S, keep: ['how', 'size', 'share', 'auto', 'fetch', 'room', 'need', 'text', 'q', 'qi', 'open', 'pick', 'walk'], save: () => S.built.doc.text, redraw: was => {
  setDials({}); S.editing = false; setText(was.more); rebuild(); setText(was.text); ask.set(S.q, true); changed(); S.open = was.open; S.pick = was.pick; S.walk = was.walk; show();
} });

/* ---------- the five stages, in one line each ---------- */
const COL = t => { const i = [...S.now.found.bag.keys()].indexOf(t); return i < 0 ? '' : wordColor(i); }, known = () => [...S.now.found.bag.keys()].filter(t => S.built.index.df.has(t));
/** What stage n did, and what became of the answer there: { fact, line }. */
function gist(n) {
  const r = S.now, f = r.found, P = S.built.pieces, bag = [...f.bag.keys()], h = f.holders.length ? whoHolds() : null, kept = r.kept && r.kept[n - 1], span = r.span;
  if (n === 1) return { fact: plural(P.length, 'piece'), line: r.old ? 'the answer is in the text' : !r.kept ? (r.lost === null ? 'the text in pieces' : 'no piece has an answer') : kept ? `the answer is whole in ${some(f.holders, 2)}` : 'the answer is cut apart' };
  if (n === 2) return { fact: plural(S.built.index.df.size, 'word'), brief: kept ? `${piece(h)} has ${bag.filter(t => S.built.index.tf[h].has(t)).length} of your ${plural(bag.length, 'word')}` : '', line: r.old ? 'still holds the old text' : r.kept && !kept ? (f.holders.length ? `${piece(h)} has none of your words` : 'nothing whole to list') : r.kept ? `finds ${piece(h)} by ${listed(bag.filter(t => S.built.index.tf[h].has(t)).slice(0, 2).map(t => `"${esc(t)}"`))}` : bag.length ? `lists ${known().length} of your ${plural(bag.length, 'word')}` : 'none of your words' };
  if (n === 3) return { fact: r.ids.length ? some(r.ids, 3) : 'nothing', line: r.old ? 'brings old pieces' : r.kept ? (kept ? 'the answer is among them' : f.place ? `${piece(h)} came ${nth(f.place)}: not fetched` : 'the answer is not in them') : r.ids.length ? 'the nearest it has' : 'no piece matches' };
  if (n === 4) return { fact: `${r.prompt.used} of ${S.room} words`, line: r.old ? 'the old text goes in' : r.kept ? (kept ? 'the answer is in the prompt' : r.kept[2] ? 'no room: the answer is cut off' : 'the answer is not in it') : r.prompt.blocks.some(b => b.off) ? 'full: the rest is left out' : 'all of it fits' };
  const p = r.reader.pick; return { fact: r.reader.best ? `covers ${pct(r.reader.best.share)}` : 'nothing to read', line: !p ? (r.lost === 0 ? 'rightly says: not there' : 'says: not in the handbook') : r.old ? 'answers from the old text' : r.lost === null ? `copies from ${piece(p.id)}` : r.lost === 0 ? `right, from ${piece(p.id)}` : !span ? 'makes something up' : r.lost < 5 ? 'makes do with what came' : 'copies another sentence' };
}
function drawFlow(shownStage) {
  const r = S.now, lostAt = r.lost, w = S.walk, losses = NAMES.map((x, i) => S.all.filter(a => a.lost === i + 1).length);
  put(flow, NAMES.map((name, i) => {
    const n = i + 1, wait = w !== null && n > w, lost = lostAt === n, after = lostAt && n > lostAt, g = wait ? { fact: '…', line: '' } : gist(n), sign = wait || lostAt === null || after ? '' : lost ? '✗' : '✓';
    return `<button type="button" class="rg-stage${wait ? ' is-wait' : lost ? ' is-lost' : after ? ' is-after' : ''}" data-n="${n}" aria-pressed="${n === shownStage}" title="stage ${n} loses the answer to ${losses[i]} of the ${S.all.length} test questions"><b>${n} ${name}<i style="--c:${lost ? BAD() : GOOD()}">${sign}</i></b><em>${g.fact}</em><span>${g.line}</span></button>`;
  }).join(''));
}
function drawMarks() {
  const chip = i => { const r = S.all[i], st = r.lost; return `<button type="button" class="ck-q${st === null ? ' is-wait' : ''}" data-i="${i}" aria-pressed="${S.qi === i}" title="${esc(QA[i].q)}${st === null ? ': cannot be judged any more' : st ? `: lost at stage ${st}, ${NAMES[st - 1]}` : ': ends well'}" style="--c:${st ? BAD() : GOOD()}"><i>${st === null ? '?' : st ? `✗${st}` : '✓'}</i>${SHORT[i]}</button>`; };
  const judged = S.all.filter(r => r.lost !== null).length;
  put(ask.chips, QA.slice(0, 10).map((x, i) => chip(i)).join('') + `<span class="rg-break"></span><span class="rg-no">not in the handbook:</span>` + QA.slice(10).map((x, i) => chip(i + 10)).join('') + `<span class="rg-tally"><b>${right()} of ${judged}</b> end well${judged > right() ? '. ✗ and a number: the stage that lost it' : ''}</span>`);
}

/* ---------- the open stage ---------- */
let list = null;
const terms = t => markup(t, tokens(t), (w, safe) => { const c = !STOP.has(w.w) && COL(singular(w.w)); return c ? `<span class="aie-w is-hit" style="--c:${c}">${safe}</span>` : null; });
function drawOpen(n) {
  const r = S.now, P = S.built.pieces, doc = S.built.doc, span = r.old ? null : r.span;
  editBtn.style.display = restoreBtn.style.display = n === 1 ? '' : 'none'; copyBtn.style.display = n === 4 ? '' : 'none'; editBtn.textContent = S.editing ? 'done' : 'edit';
  if (body._n !== n) { body._n = n; body._was = null; body.className = 'rg-panel' + (n === 1 ? ' is-text' : ''); body.innerHTML = ''; list = null; }
  if (n === 1) {
    const fresh = stale() ? cutText(S.doc, way()) : P, now = S.qi === null ? null : answerIn(S.doc, QA[S.qi]); card.title(S.editing ? 'the handbook: write in it' : `the handbook, in ${plural(fresh.length, 'piece')}`);
    let bar = body.querySelector('.rg-stale'); if (!stale() && bar) { bar.remove(); bar = null; } else if (stale() && !bar) { bar = make('div', 'rg-stale', 'The index was built before this edit. <button type="button" class="q-btn q-btn-act rg-rebuild">rebuild the index</button>'); body.prepend(bar); }
    let t = body.querySelector('textarea'), box = body.querySelector('.ck-text');
    if (S.editing) { if (box) box.remove(); if (!t) { t = make('textarea', 'aie-edit ck-edit'); t.value = S.text; t.maxLength = 9000; t.setAttribute('aria-label', 'the text of the handbook'); t.addEventListener('input', () => { setText(t.value); changed(); }); body.appendChild(t); t.focus({ preventScroll: true }); } return; }
    if (t) t.remove(); if (!box) box = body.appendChild(make('div', 'ck-text'));
    const torn = !!now && !fresh.some(p => holds(p, now));
    if (put(box, cutHTML(S.doc, fresh, { on: stale() ? [] : r.ids, span: now, torn }) || 'The handbook is empty. Press edit and write something.')) centre(box, box.querySelector('.is-ans') || box.querySelector('.is-top')); return;
  }
  if (n === 2) {
    const X = S.built.index, bag = [...r.found.bag.keys()], where = t => X.tf.map((m, i) => (m.has(t) ? i : -1)).filter(i => i >= 0), ids = w => w.map(i => `<i class="${r.found.holders.includes(i) && span ? 'is-ans' : ''}">${i + 1}</i>`).join(''); card.title('the index: which pieces say which word');
    put(body, (stale() ? '<div class="rg-stale">This index was built before the last edit. <button type="button" class="q-btn q-btn-act rg-rebuild">rebuild the index</button></div>' : '')
      + (bag.length ? `<div class="rg-index"><span>your words</span><span>rarity</span><span>are in these pieces${span ? ' (gold: has the answer)' : ''}</span>${bag.map(t => { const w = where(t); return `<b style="--c:${COL(t)}"><i></i>${esc(t)}</b><span class="num">${f2(r.reader.weight.get(t))}</span><span class="rg-ids">${w.length ? ids(w) : 'none of them'}</span>`; }).join('')}</div>` : '')
      + `<p class="rg-note">The rest of the index, from A to Z. Every word is kept with the numbers of its pieces, so a search never has to read the text. Very common words such as "the" are left out, and "tools" is filed under "tool".</p><div class="rg-words">${esc(X.vocab.filter(t => !bag.includes(t)).map(t => `${t}:\u00a0${where(t).map(i => i + 1).join(',\u00a0')}`).join('   '))}</div>`); return;
  }
  if (n === 3) {
    card.title(!r.ids.length ? 'the search: nothing matches' : `the search: ${r.found.order.length} of ${P.length} pieces match, the best ${r.ids.length === 1 ? 'one is' : `${r.ids.length} are`} fetched`);
    if (!list) { const host = body.appendChild(make('div')); list = rankList(host, { max: 8, onPick: id => { S.pick = S.pick === id ? null : id; story.hush(); show(); } }); list.line = list.el.appendChild(make('div', 'rg-line')); list.text = body.appendChild(make('div', 'rg-piece')); }
    const at = S.pick !== null && P[S.pick] ? S.pick : r.kept && r.found.holders.length && !r.old ? whoHolds() : r.found.top;
    list.set(r.found.order.map(d => ({ id: d.id, title: `${piece(d.id)}: ${S.built.titles[d.id].join(', ') || 'no heading'}`, score: d.score, text: f2(d.score), parts: d.parts.map(p => ({ value: p.value, color: COL(p.term) })) })), { picked: at, empty: 'No piece uses any of these words.' });
    for (const el of list.el.querySelectorAll('.aie-row')) el.classList.toggle('is-out', !r.ids.includes(+el.dataset.id));
    const shownRows = Math.min(8, r.found.order.length), k = r.ids.length; list.line.style.display = k && shownRows ? '' : 'none'; list.line.style.top = Math.min(k, shownRows) * 34 - 1 + 'px'; list.el.style.height = Math.max(1, shownRows) * 34 + 4 + 'px';
    list.text.style.display = at === null ? 'none' : ''; if (at !== null) { put(list.text, `<b>${cap(piece(at))}</b> ${pieceHTML(doc, P[at], { span, color: COL })}`); centre(list.text, list.text.querySelector('.is-ans')); } return;
  }
  if (n === 4) {
    const L = prompt(), blocks = r.prompt.blocks, off = blocks.filter(b => b.off); card.title(`the finished prompt: ${plural(countWords(L), 'word')}`);
    let k = 0; const line = l => (l.kind === 'text' ? `<span class="is-text">${esc(l.text) === '' ? '' : promptText(blocks.filter(b => len(b.range))[k++].range, span)}</span>` : `<span class="is-${l.kind}">${esc(l.text)}</span>`);
    if (put(body, `<div class="rg-prompt">${L.map(line).join('\n')}</div>${off.length ? `<p class="rg-off"><b>Left out, no room: ${plural(off.reduce((s, b) => s + len(b.off), 0), 'word')}.</b> ${off.map(b => `<s>${pieceHTML(doc, b.off, { span })}</s>`).join(' ')}</p>` : ''}`)) centre(body, body.querySelector('.rg-off .is-ans')); return;
  }
  const R = r.reader, order = [...R.list].sort((a, b) => a.skipped - b.skipped || b.share - a.share); card.title(`the reader: ${plural(R.list.length, 'sentence')} in the prompt`);
  put(body, `<p class="rg-note">A rule, not a language model: copy the sentence that covers <b>most of the question</b>, counted in rarity${S.need > 0 ? `, if that is at least <b>${pct(S.need)}</b>. Otherwise say "${REFUSAL}"` : '. It has to answer, however little it finds'}${R.byNumber ? `${S.need > 0 ? '' : '.'} The question asks for a number, so sentences without one are skipped.` : S.need > 0 ? '' : '.'}</p>`
    + order.map(s => { const pick = s === R.pick, w = R.total || 1, whole = span && holds(s.range, span), y = span && s.range[0] < span[1] && s.range[1] > span[0]; return `<div class="rg-sent${pick ? ' is-pick' : ''}${s.skipped ? ' is-skip' : ''}"><div>${y ? pieceHTML(doc, s.range, { span, color: COL }) : terms(s.text.replace(/\s+/g, ' '))}${whole || !y ? '' : ' <em>(cut off)</em>'}</div>${s.skipped ? '<span></span><em title="skipped: no number in it">skip</em>' : `<u>${s.terms.map(t => `<i style="width:${(100 * R.weight.get(t) / w).toFixed(1)}%;background:${COL(t)}"></i>`).join('')}${S.need > 0 ? `<s style="left:${100 * S.need}%"></s>` : ''}</u><em>${pct(s.share)}</em>`}</div>`; }).join('') || '');
}
/** A block of the prompt: exactly its text, with the answer marked. */
function promptText(range, span) { const doc = S.built.doc, cut = r => (r[1] > r[0] ? esc(doc.text.slice(doc.words[r[0]].from, doc.words[r[1] - 1].to).replace(/\n{2,}/g, '\n')) : ''); if (!span || span[1] <= range[0] || span[0] >= range[1]) return cut(range); const x = Math.max(range[0], span[0]), y = Math.min(range[1], span[1]), gap = i => doc.text.slice(doc.words[i - 1].to, doc.words[i].from).replace(/\n{2,}/g, '\n'); return cut([range[0], x]) + (x > range[0] ? gap(x) : '') + `<span class="is-ans">${cut([x, y])}</span>` + (y < range[1] ? gap(y) : '') + cut([y, range[1]]); }

/* ---------- the answer ---------- */
const pageOf = i => S.built.doc.pages.find(p => i < p.b).title;                      // the page a word of the indexed text is on
function drawReply() {
  const r = S.now, p = r.reader.pick, wait = S.walk !== null && S.walk < 5; 
  put(reply.body, wait ? '<p class="rg-say">…</p><p class="rg-from">Not there yet. Press step.</p>' : `<p class="rg-say">${esc(r.reader.text.replace(/\s+/g, ' '))}</p><p class="rg-from">${p ? `Copied from ${piece(p.id)}${pageOf(p.range[0]) ? `, page ${Q(pageOf(p.range[0]))}` : ''}.` : r.reader.list.length ? 'No sentence in the prompt covers enough of the question.' : 'There was nothing in the prompt to read.'}</p>`);
  const v = wait ? '' : r.lost === null ? 'you be the judge' : r.lost ? `<i>✗</i> ${r.old ? 'out of date' : !r.want ? 'made up' : p ? 'wrong' : 'it is in the handbook'}` : `<i>✓</i> ${r.want ? 'right' : 'rightly refused'}`; put(verdict, v); verdict.style.setProperty('--c', r.lost ? BAD() : GOOD());
}

function show() {
  const w = S.walk, n = S.open ?? (S.now.lost || 4); drawMarks(); drawFlow(n); drawOpen(n); drawReply();
  sizeDial.input.disabled = shareDial.input.disabled = !dials(); sizeDial.set(S.size, true); shareDial.set(S.share, true);
  put(runHint, w === null ? 'Start here: press <b>step</b> and follow the question from the handbook to the answer.' : w >= 5 ? 'That was the whole chain. Press another question, or break a stage below.' : `Stage ${w} of 5. Press <b>step</b> for the next one.`);
  story.show(words());
}
theme.onChange(() => { for (const e of [ask.chips, flow, body, verdict]) e._was = null; if (body._n === 1) { const t = body.querySelector('.ck-text'); if (t) t._was = null; } if (list) list.text._was = null; show(); });

/* ---------- the story: each stage in words, with its sums ---------- */
/** The arithmetic of stage n for the question that is open. */
function sums(n) {
  const r = S.now, f = r.found, P = S.built.pieces, X = S.built.index, bag = [...f.bag.keys()], wide = Math.max(8, piece(P.length - 1).length), pad = t => t.padEnd(wide), h = r.kept && f.holders.length ? whoHolds() : null;
  if (n === 1) {
    const lines = [`${pad('text')}  ${S.doc.words.length} words`, `${pad('pieces')}  ${P.length}, with ${P.reduce((s, p) => s + len(p), 0)} words in all`]; if (!r.span || r.old) return lines.join('\n');
    lines.push(`${pad('answer')}  words ${r.span[0] + 1} to ${r.span[1]}`); for (const i of f.holders.length ? f.holders.slice(0, 2) : P.map((p, i) => i).filter(i => P[i][0] < r.span[1] && P[i][1] > r.span[0]).slice(0, 3)) { const a = Math.max(P[i][0], r.span[0]), b = Math.min(P[i][1], r.span[1]); lines.push(`${pad(piece(i))}  words ${P[i][0] + 1} to ${P[i][1]}: ${b - a === len(r.span) ? `all ${b - a}` : `${b - a} of the ${len(r.span)}`} inside`); } return lines.join('\n');
  }
  if (n === 2) return bag.slice(0, 5).map(t => { const k = X.df.get(t) || 0; return `${esc(t.padEnd(Math.max(...bag.map(x => x.length))))}  ln(1 + (${X.N} − ${k} + 0.5) ÷ (${k} + 0.5)) = <em>${r.reader.weight.get(t).toFixed(3)}</em>`; }).join('\n');
  if (n === 3) { const ids = [...r.ids.slice(0, 4), ...(h !== null && !r.ids.slice(0, 4).includes(h) && f.place ? [h] : [])]; return ids.map(id => { const d = f.order.find(o => o.id === id), L = d.parts.filter(p => p.value > 0), v = printed(L.map(p => p.value), d.score); return `${pad(piece(id))}  ${L.map((p, i) => `${esc(p.term)} ${v.parts[i]}`).join(' + ')} = <em>${v.total}</em>`; }).join('\n'); }
  if (n === 4) { const L = prompt(), of = k => countWords(L.filter(k)), text = of(l => l.kind === 'text'), src = of(l => l.kind === 'source' || l.kind === 'mark'), q = of(l => l.kind === 'question'), o = of(l => l.kind === 'order'); return r.prompt.blocks.map(b => `${pad(piece(b.id))}  ${len(b.range)} of its ${len(P[b.id])} words fit`).join('\n') + `\norders ${o} + handbook ${text} + labels ${src} + question ${q} = <em>${countWords(L)}</em>`; }
  const R = r.reader, b = R.best; if (!b) return ''; const v = printed(b.terms.map(t => R.weight.get(t)), b.score), all = printed(R.bag.map(t => R.weight.get(t)), R.total);
  return `the question is worth\n  ${R.bag.map((t, i) => `${esc(t)} ${all.parts[i]}`).join(' + ')} = <em>${all.total}</em>\nthe best sentence has\n  ${b.terms.length ? `${b.terms.map((t, i) => `${esc(t)} ${v.parts[i]}`).join(' + ')} = <em>${v.total}</em>` : 'none of the words: <em>0</em>'}\nshare   ${b.score.toFixed(3)} ÷ ${R.total.toFixed(3)} = <em>${b.share.toFixed(3)}</em>\nneeded  ${S.need.toFixed(3)}`;
}
/** The whole chain in five lines. */
const chain = () => { const end = S.now.lost || 5; return NAMES.slice(0, end).map((x, i) => { const g = gist(i + 1); return `${i + 1} ${x.padEnd(7)} ${S.now.lost === i + 1 ? '✗ ' : ''}${g.brief || g.line}`; }).join('\n'); };
function words() {
  const r = S.now, f = r.found, w = S.walk, n = S.open, X = S.built.index, P = S.built.pieces, R = r.reader, bag = [...f.bag.keys()], unknown = bag.filter(t => !X.df.has(t)), want = r.want && B(r.want), h = r.kept && f.holders.length ? whoHolds() : null;
  const step = w !== null ? `step ${w} of 5` : n ? `stage ${n}: ${NAMES[n - 1]}` : r.lost ? `lost at stage ${r.lost}` : S.qi === null ? 'your question' : 'result';
  if (!P.length || !S.doc.words.length) return { step: 'waiting', title: 'The handbook is empty', body: 'Write something in stage 1, or press <b>restore</b>.' };
  if (!bag.length) return { step: 'waiting', title: tokens(S.q).length ? 'Only common words' : 'Ask something', body: 'Type a question with a word that means something, or press one of those under the box.' };
  const inside = !want || r.old ? '' : r.kept[0] ? ` The answer, ${want}, is whole in ${some(f.holders)}.` : ` The answer, ${want}, is cut apart: no piece holds all of it.`;
  if (n === 1) return { step, title: `${cap(plural(P.length, 'piece'))}${f.holders.length || !r.kept || r.old ? '' : ', and a cut through the answer'}`, body: `The handbook is cut ${S.how === 'heading' ? 'at its headings, one piece for each page' : S.how === 'size' ? `every ${S.size} words` : `into groups of whole sentences, up to ${S.size} words each`}${dials() && overlapOf(S.size) ? `, and each piece may start with up to ${plural(overlapOf(S.size), 'word')} of the one before` : ''}. This is done once, before anybody asks anything.${stale() ? ' The text was edited after that.' : ''}${inside}${!r.kept && r.lost !== null ? ' Nothing in it answers this question.' : ''}`, math: sums(1) };
  if (n === 2) return { step, title: r.old ? 'The index is out of date' : 'Every word gets its list of pieces', body: `${r.old ? `The handbook now says ${want || 'nothing about this'}, but the index was built before the edit, and the later stages only see the index. ` : ''}Each word is filed with the pieces that say it, and gets a <b>rarity</b>: the fewer pieces have it, the more a match is worth. ${unknown.length ? `${cap(listed(unknown.map(Q)))} ${unknown.length === 1 ? 'is' : 'are'} in no piece at all.` : `Your question has ${plural(bag.length, 'word')} that ${bag.length === 1 ? 'counts' : 'count'}.`}`, math: sums(2) };
  if (n === 3) return { step, title: !r.ids.length ? 'Nothing matches' : r.kept && !r.old && !r.kept[2] && r.kept[1] ? 'The right piece was not fetched' : `${cap(some(r.ids))} ${r.ids.length === 1 ? 'is' : 'are'} fetched`, body: !r.ids.length ? 'No piece uses any of your words, so there is nothing to paste into the prompt.' : `BM25 scores every piece, and the best ${S.fetch === 1 ? 'one goes' : `${r.ids.length} go`} on to the prompt.${r.old ? '' : r.kept ? (r.kept[2] ? ` ${cap(some(r.ids.filter(i => f.holders.includes(i))))} ${r.ids.filter(i => f.holders.includes(i)).length === 1 ? 'has' : 'have'} the answer.` : r.kept[1] ? ` The answer is in ${piece(h)}, which came ${nth(f.place)}.` : ' The answer is in none of them.') : r.lost !== null ? ' None of them has an answer. A search does not know that: it always brings the nearest it has.' : ''}`, math: sums(3) };
  if (n === 4) { const off = r.prompt.blocks.reduce((s, b) => s + (b.off ? len(b.off) : 0), 0); return { step, title: r.kept && !r.old && r.kept[2] && !r.kept[3] ? 'The answer did not fit' : 'This is all the reader gets', body: `Orders first, then the fetched pieces, best first, then the question. ${off ? `There was room for ${S.room} words of the handbook, so <b>${plural(off, 'word')}</b> had to be left out.` : 'Everything that was fetched fits.'}${r.kept && !r.old ? (r.kept[3] ? ' The answer is in it.' : r.kept[2] ? ' The answer was among them.' : '') : ''} A language model would receive this very text: press <b>copy</b> and try it on one.`, math: sums(4) }; }
  const p = R.pick, best = R.best;
  if (n === 5) return { step, title: !p ? (r.lost === 0 ? 'It says that it does not know' : r.lost === null ? 'It refuses' : 'It refuses, though the answer is there') : r.lost === 0 ? 'The right sentence' : r.lost === null ? 'It copies this sentence' : r.want ? 'The wrong sentence' : 'It made something up', body: `The reader is a rule, not a language model. ${!best ? 'It found no sentence to weigh.' : `The best sentence covers <b>${pct(best.share)}</b> of the question, ${S.need > 0 ? `and it needs ${pct(S.need)}` : 'and it is never allowed to refuse'}.`} ${verdictWords()}`, math: sums(5) };
  const start = w === null ? ' Press <b>step</b> to follow the question through the stages.' : '';
  if (r.lost === null) return { step, title: p ? 'It copied a sentence' : 'Not in the handbook, it says', body: `${S.qi === null ? 'This is your own question, so the page cannot say whether the answer is right. Read the sentence and the prompt, and judge.' : 'The answer this question was marked by is no longer in the handbook, so the page cannot judge it.'}${start}`, math: chain() };
  if (r.lost === 0) return r.want ? { step, title: 'Right, and you can look it up', body: `The reader never learned the handbook. The search found ${plural(r.ids.length, 'piece')}, they were pasted into the prompt, which is open here, and the answer was copied from there.${start}`, math: chain() } : { step, title: 'It says that it does not know', body: `The handbook does not answer this. ${best ? `The nearest sentence, ${Q(best.text.replace(/\s+/g, ' '))}, covers only ${pct(best.share)} of the question.` : ''} Saying so is the right answer.${start}`, math: chain() };
  return { step, title: { 1: 'The answer was cut apart', 2: r.old ? 'The index is out of date' : 'The index cannot find it', 3: 'The right piece was not fetched', 4: 'The answer did not fit in the prompt', 5: r.want ? (p ? 'The reader copied the wrong sentence' : 'The answer was there, and the reader missed it') : 'It made something up' }[r.lost], body: `${want ? `The handbook says ${want}. ` : ''}${verdictWords()}`, math: chain() };
}
/** What the reader's answer is worth, and why it went wrong. */
function verdictWords() {
  const r = S.now, R = r.reader, p = R.pick, span = r.span; if (r.lost === null) return '';
  if (r.lost === 0) return r.want ? '' : 'The handbook does not answer this question, so refusing is right.';
  if (r.old) return `${p ? 'The reader answered' : 'The reader refused'} from the old text, because the index was not rebuilt after the edit.`;
  if (!r.want) return `The handbook does not answer this question. The sentence it copied is about something else, and nothing in the answer says so.`;
  if (r.lost < 5) return { 1: 'No piece holds all of it, so whatever is fetched, part of the answer is missing.', 2: 'The piece that holds it has none of the words you asked with.', 3: `It is in ${piece(whoHolds())}, which came ${nth(r.found.place)}, and ${S.fetch === 1 ? 'only one piece was' : `only ${S.fetch} were`} fetched.`, 4: 'The piece that holds it was fetched, but the room ran out before the answer.' }[r.lost] + (p ? ' The reader answers with the best of what it got, and does not know better.' : ' With what was left, the reader refused.');
  const mine = R.list.find(s => holds(s.range, span)), lacks = R.bag.filter(t => !mine.terms.includes(t));
  if (mine.skipped) return 'It was in the prompt, but the sentence has no number in it, and the question sounds as if it asks for one.';
  return `It was in the prompt, in a sentence that ${mine.terms.length ? `never says ${listed(lacks.map(Q), 'or')}` : 'has none of your words'}: it covers ${pct(mine.share)} of the question. ${p ? 'Another sentence says more of your words and answers something else.' : ''} A language model would very likely have understood it. This rule only counts words.`;
}

rebuild(); changed();
window.__aie = { S, QA, prompt, chain };
