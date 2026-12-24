// Cut the handbook of a tool library into pieces, ask it ten questions, and see which piece comes back and whether it holds the whole
// answer. Cutting, searching and marking are in chunk.js (checked against Python and SQLite in qa/aie). Every result named in a
// sentence is read from the marked questions, never assumed.
import { Plot, Transport, ui, theme, esc } from '../../../lab/lab.js';
import { HANDBOOK, HANDBOOK_QA } from './library.js';
import { tokens, singular, level } from './text.js';
import { asOneText, readText, textOf, cutText, locate, askPieces, gradePieces, printed } from './chunk.js';
import { cutHTML, pieceHTML, flatText, bareText, put, centre, wordAt, wordRange, wordsIn } from './chunk-view.js';
import { askBox, stageCard, storyCard, experiments, nearestDot, wordColor, make, fillIn, f2, plural, times, names, keyGroup, plotKeys } from './aie.js';

const SHORT = ['membership', 'power tool', 'late fee', 'Saturday', '3D printer', 'how many', 'battery', 'new card', 'who cancels', 'chainsaw'];
const WAYS = { size: 'every n words', sentence: 'whole sentences', heading: 'at headings', hand: 'by hand' };
const BIG = 700, SIZES = [5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 300, 400, BIG];
// text: the handbook as it stands, doc: the same text read into words. how, size, share (the part of a piece that is repeated in the
// next), cuts (word numbers, for "by hand"): the way it is cut. qi: which test question is open, null for a question of the visitor's
// own; own: the words the visitor marked as its answer. pick: the piece being looked at, null for the one that came back.
// walk: null = all marked, a number = that many questions asked. G: the ten questions marked, row: the open question.
const S = { text: asOneText(HANDBOOK), doc: null, how: 'size', size: 20, share: 0, cuts: new Set(), q: HANDBOOK_QA[0].q, qi: 0, own: null, pick: null, walk: null, pieces: [], qa: [], G: null, row: null, sweep: null, editing: false, still: false };

const B = t => `<b>${esc(t)}</b>`, Q = t => `"${esc(t)}"`, N = () => S.doc.words.length, len = p => p[1] - p[0], flat = r => flatText(S.doc, r), bare = r => bareText(S.doc, r);
const wayOf = d => (d.how === 'heading' ? 'one piece for each page' : d.size >= N() ? 'no cut at all' : d.how === 'size' ? `every ${d.size} words` : `sentences, up to ${d.size} words`);      // a way of cutting, in words
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'), cap = t => t[0].toUpperCase() + t.slice(1), piece = i => `piece ${i + 1}`;
const pct = v => (v < 0.1 ? (v * 100).toFixed(1) : (v * 100).toFixed(0)) + '%', stored = ps => ps.reduce((s, p) => s + len(p), 0);
const overlapOf = (size, share = S.share) => Math.floor(size * share + 1e-9), dials = () => S.how === 'size' || S.how === 'sentence';
const span = () => (S.qi === null ? S.own : S.qa[S.qi].span), inText = () => S.qa.map((x, i) => i).filter(i => S.qa[i].span);
const MARK = {
  found: { sign: '✓', color: () => theme.series(5), text: 'found' }, cut: { sign: '✂', color: () => theme.series(1), text: 'cut apart' },
  wrong: { sign: '✗', color: () => theme.series(7), text: 'wrong piece' }, none: { sign: '✗', color: () => theme.series(7), text: 'nothing came back' },
};

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'ask the handbook', value: S.q, placeholder: 'type a question', onInput: v => { stop(); const i = S.qa.findIndex(x => x.q === v.trim()); S.q = v; S.qi = i < 0 ? null : i; S.own = null; S.pick = null; story.hush(); answer(); show(); } });
ask.el.classList.add('ck-ask'); const tally = make('div', 'ck-tally'); ask.input.after(tally);
ask.chips.addEventListener('click', e => { const b = e.target.closest('.ck-q'); if (b) { stop(); openQuestion(+b.dataset.i); } });
const textCard = stageCard('#text', 'the handbook'), textBody = textCard.body, textBtns = ui.row(textCard.head);
const editBtn = ui.button(textBtns, { label: 'edit', onClick: () => { S.editing = !S.editing; show(); } });
ui.button(textBtns, { label: 'restore', onClick: () => { S.editing = false; S.text = asOneText(HANDBOOK); read(); if (S.how === 'hand') S.cuts = pageCuts(); if (S.qi === null) S.own = null; changed(); } });
const backCard = stageCard('#back', 'what comes back'), backBody = backCard.body, story = storyCard('#story'), side = document.querySelector('#side');
backBody.addEventListener('click', e => { const b = e.target.closest('.ck-row'); if (b) { const i = +b.dataset.p; S.pick = S.pick === i || i === S.row.top ? null : i; story.hush(); show(); } });

const cutCard = ui.card(side, 'Cut the handbook');
const waySeg = ui.seg(cutCard, { options: Object.entries(WAYS), value: S.how, exact: true, onChange: v => { setWay(v); changed(); } });
const sizeDial = ui.slider(cutCard, { label: 'size of a piece', min: 5, max: BIG, value: S.size, log: true, format: v => (S.doc && Math.round(v) >= N() ? 'no cut at all' : `${Math.round(v)} words`), onInput: v => { S.size = Math.round(v); changed(); } });
const shareDial = ui.slider(cutCard, { label: 'overlap', min: 0, max: 0.5, step: 0.05, value: S.share, format: v => (overlapOf(S.size, v) ? `${plural(overlapOf(S.size, v), 'word')}, ${Math.round(v * 100)}%` : 'none'), onInput: v => { S.share = +v.toFixed(2); changed(); }, hint: 'The end of each piece is said again at the start of the next. Those words have the stronger colour.' });
const cutHint = cutCard.appendChild(make('div', 'lab-field-hint')); cutHint.style.minHeight = '32px';
const runCard = ui.card(side, 'Ask the ten questions');
const transport = new Transport(runCard, { speed: 0.8, onStep: stepOnce, onReset: () => { S.walk = null; openQuestion(0); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '32px';

const pageCuts = () => new Set(S.doc.pages.slice(1).map(p => p.a));
function setWay(how) {
  if (how === 'hand' && S.how !== 'hand') S.cuts = new Set(S.pieces.map(p => p[0]).filter(a => a > 0));       // go on from the cuts on screen
  S.how = how; waySeg.set(how, true);
}
function openQuestion(i) { S.qi = i; S.q = S.qa[i].q; ask.set(S.q, true); S.own = null; S.pick = null; story.hush(); answer(); show(); }

/* ---------- pressing and marking words ---------- */
let marked = false;                                                              // a drag across words also ends in a click: this keeps it from cutting
textBody.addEventListener('mouseup', () => {
  const s = getSelection(); marked = false; if (S.editing || s.isCollapsed || !s.rangeCount || !s.toString().trim()) return;
  const on = wordsIn(textBody, s.getRangeAt(0)); if (!on) return;
  marked = true; s.removeAllRanges(); stop(); S.qi = null; S.own = on; S.pick = null; S.still = true; story.hush(); answer(); show(); S.still = false;
});
textBody.addEventListener('click', e => {
  if (marked) { marked = false; return; }
  const i = S.editing ? null : wordAt(textBody, e.clientX, e.clientY); if (i) cutAt(i);                         // no cut in front of the first word
});
function cutAt(i) { setWay('hand'); if (S.cuts.has(i)) S.cuts.delete(i); else S.cuts.add(i); S.still = true; changed(); S.still = false; }
keyGroup(textBody, { label: 'the words of the handbook, to cut in front of', items: () => (S.editing || !S.doc ? [] : Array.from({ length: Math.max(0, N() - 1) }, (_, i) => i + 1)), rect: i => { const r = wordRange(textBody, i); return r ? r.getClientRects()[0] : null; },
  name: i => { const w = S.doc.words[i], cut = S.pieces.some(p => p[0] === i); return `${S.text.slice(w.from, w.to)}, ${cut ? 'a piece begins here' : 'no cut here'}`; }, press: cutAt });
// a gold bar stands where a press would cut
const bar = make('i', 'ck-bar'); bar.hidden = true;
textBody.addEventListener('pointermove', e => {
  const i = S.editing || e.buttons ? null : wordAt(textBody, e.clientX, e.clientY), r = i ? wordRange(textBody, i).getClientRects()[0] : null, b = textBody.getBoundingClientRect(); if (!r) { bar.hidden = true; return; }
  if (bar.parentNode !== textBody) textBody.appendChild(bar);
  bar.hidden = false; bar.style.left = r.left - b.left - 3 + 'px'; bar.style.top = r.top - b.top + textBody.scrollTop + 'px'; bar.style.height = r.height + 'px';
});
textBody.addEventListener('pointerleave', () => { bar.hidden = true; });

/* ---------- experiments ---------- */
/** Set everything an experiment needs, starting from the page as it opens. */
function preset({ how = 'size', size = 20, share = 0, qi = 0 }) {
  S.editing = false; S.text = asOneText(HANDBOOK); read(); S.how = how; waySeg.set(how, true); S.size = size; S.share = share; if (how === 'hand') S.cuts = pageCuts();
  S.qi = qi; S.q = S.qa[qi].q; ask.set(S.q, true); S.own = null; changed();
}
const tell = (step, title, body) => story.say({ step, title, body, math: workings() });
/** The mark for another way of cutting this text: { pieces, found, sent, … }. */
const gradeOf = o => { const pieces = cutText(S.doc, { ...o, overlap: overlapOf(o.size || 0, o.share || 0) }); return { pieces, ...gradePieces(S.doc, pieces, S.qa) }; };
const holder = () => { const r = S.row, d = r.order.find(o => r.holders.includes(o.id)); return d ? d.id : r.holders[0]; };            // the best placed piece with the whole answer
experiments(ui.card(side, 'Try this'), [
  { title: 'Cut an answer in two', text: 'Every 20 words, with no overlap.', run: () => { preset({}); const w = words(); tell('20 words', w.title, w.body); } },
  { title: 'Say the ends twice', text: 'The same size, but a quarter of each piece is repeated in the next.', run: () => {
    preset({ share: 0.25 }); const was = gradeOf({ how: 'size', size: 20 }), now = S.G;
    tell('overlap', `${now.found} found instead of ${was.found}`, `Each piece now starts with the last ${overlapOf(20)} words of the piece before it. ${S.row.state === 'found' ? `The answer that was cut apart stands whole in ${piece(S.row.top)}. ` : ''}The price is more to store and search: ${now.asked && S.pieces.length} pieces with ${stored(S.pieces)} words in all, where there were ${was.pieces.length} with ${N()}.`);
  } },
  { title: 'One sentence each', text: 'No answer can be cut apart now. Something else goes wrong.', run: () => {
    preset({ how: 'sentence', size: 5, qi: 5 }); const h = holder(), lost = [...S.row.bag.keys()].filter(t => !S.G.index.tf[h].has(t));
    tell('too small', head(), `The sentence with the answer is ${Q(flat(S.pieces[h]))} ${lost.length ? `It never says ${lost.map(Q).join(' or ')}, so ${S.row.place ? `it came only ${nth(S.row.place)}` : 'the search passes it by'}. ` : ''}A sentence on its own often does not say what it is about. This way of cutting finds <b>${S.G.found} of ${S.G.asked}</b>.`);
  } },
  { title: 'Make the pieces large', text: 'Every 200 words: each piece runs over several pages.', run: () => {
    preset({ size: 200, qi: 1 }); const r = S.row, h = holder(), on = i => S.doc.pages.filter(p => p.a < S.pieces[i][1] && p.b > S.pieces[i][0]).map(p => p.title);
    tell('too large', head(), `${r.state === 'wrong' ? `${cap(piece(r.top))} runs over ${names(on(r.top), 5)}, so there is always something in it that matches. ${why(r.top, h)} The answer is in ${piece(h)}. ` : ''}Even when the right piece comes, only ${len(span())} of its ${len(S.pieces[h])} words are the answer. This way of cutting finds <b>${S.G.found} of ${S.G.asked}</b>.`);
  } },
  { title: 'Cut nothing', text: 'The whole handbook as one piece.', run: () => {
    preset({ size: BIG, qi: 7 }); tell('a perfect mark', `${S.G.found} of ${S.G.asked} found, without searching`, `There is only one piece, so it always comes back, and every answer is in it. But each question now sends all <b>${N()}</b> words to the reader, and ${len(span())} of them are the answer. The number found means nothing without the number sent.`);
  } },
  { title: 'Cut it yourself', text: 'Start from one piece for each page, and beat the machine.', run: () => {
    preset({ how: 'hand', qi: 5 }); S.sweep ||= sweep(); const b = bestOf(S.sweep);
    tell('your turn', `Find all ${S.G.asked}, and send fewer words`, `One piece for each page finds ${S.G.found} and sends ${S.G.sent.toFixed(0)} words each time. Press words in the handbook to add or remove cuts. The best automatic cut in the picture, ${wayOf(b)}, finds ${b.found} and sends <b>${b.sent.toFixed(0)}</b>.`);
  } },
], { state: S, keep: ['text', 'how', 'size', 'share', 'cuts', 'q', 'qi', 'own', 'pick', 'walk'], redraw: was => {
  S.editing = false; read(); waySeg.set(S.how, true); ask.set(S.q, true); changed(); S.pick = was.pick; S.walk = was.walk; show();
} });
const readout = ui.readout(ui.card(side, 'Right now'), [['n', 'pieces'], ['mean', 'words in a piece'], ['found', 'answers found'], ['sent', 'words sent, each time'], ['stored', 'words stored'], ['text', 'words in the text']]);

/* ---------- the picture: what every size finds, and what it costs ---------- */
// Across: words sent for each question, each line of the grid twice the one before. Up: answers found. One line for each way of cutting.
const plot = new Plot('#plot', { avoid: true, axes: false, grid: false, draw: p => { if (S.G) drawAll(p); } });
const X = v => Math.log2(Math.max(v, 2.5) / 5), at = d => [X(d.sent), d.found];
const LINES = { size: { color: () => theme.series(0), name: 'every n words' }, sentence: { color: () => theme.series(2), name: 'whole sentences' } }, HEAD = { color: () => theme.series(4), name: 'at headings', shape: 'square' };
/** Mark every size, for both ways of cutting, with the overlap that is set. */
function sweep() {
  const out = []; for (const how of ['size', 'sentence']) for (const size of SIZES) { if (size > N() * 1.5 && size !== BIG) continue; const g = gradeOf({ how, size, share: S.share }); out.push({ how, size, found: g.found, sent: g.sent }); }
  const h = gradeOf({ how: 'heading' }); out.push({ how: 'heading', size: null, found: h.found, sent: h.sent }); return out;
}
/** The cut that finds most, and among those the one that sends least. */
const bestOf = list => list.reduce((a, b) => (b.found > a.found || (b.found === a.found && b.sent < a.sent - 1e-9) ? b : a));
function drawAll(p) {
  const top = Math.max(1, S.G.asked), hi = X(Math.max(N(), 40)), muted = theme.c('--ink-muted'), axis = theme.c('--plot-axis'), grid = theme.c('--plot-grid'), gilt = theme.c('--gilt'), g = p.g;
  for (let n = 5, i = 0; X(n) <= hi + 0.05; n *= 2, i++) { p.line(i, 0, i, top * 1.05, { color: grid, width: 1 }); p.text(i, 0, String(n), { align: 'center', dy: 12, size: 11, mono: true, weight: 500, color: axis }); }
  for (const n of new Set([0, Math.round(top / 2), top])) { p.line(-0.1, n, hi + 0.2, n, { color: n ? grid : axis, width: 1 }); p.text(-0.1, n, String(n), { align: 'right', dx: -7, size: 11, mono: true, weight: 500, color: axis }); }
  p.text(hi / 2, 0, 'words sent to the reader for each question', { align: 'center', dy: 30, size: 12, color: muted });
  g.save(); g.translate(12, p.px(0, top / 2)[1]); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 12px ' + theme.c('--font-sans'); g.fillStyle = muted; g.fillText('answers found', 0, 0); g.restore();
  for (const [how, l] of Object.entries(LINES)) {
    const D = (S.sweep || []).filter(d => d.how === how), on = S.how === how;
    p.path(D.map(at), { color: l.color(), width: on ? 2.25 : 1.25, alpha: on ? 1 : 0.55 }); for (const d of D) p.dot(...at(d), { r: on ? 4 : 3, color: l.color(), alpha: on ? 1 : 0.7 });
  }
  const h = (S.sweep || []).find(d => d.how === 'heading'); if (h) p.dot(...at(h), { r: 6, shape: 'square', color: HEAD.color() });
  // the key sits low on the right, where few answers for many words would be
  const kx = hi + 0.2 - 128 / p.sx; [...Object.values(LINES), HEAD].forEach((l, i) => { const y = top * (0.37 - i * 0.12); p.dot(kx, y, { r: 4.5, color: l.color(), shape: l.shape }); p.text(kx, y, l.name, { dx: 11, size: 12, color: muted }); });
  if (S.G.asked) { const x = X(S.G.sent), y = S.G.found; p.dot(x, y, { r: 9, color: gilt, ringColor: theme.c('--ink') }); p.text(x, y, `now: ${y} found, ${S.G.sent.toFixed(0)} sent`, { dx: x > hi * 0.5 ? -12 : 12, dy: 20, align: x > hi * 0.5 ? 'right' : 'left', size: 12.5, weight: 700, bg: true }); }
}
/** The view leaves room for the names of the axes inside the frame, whatever its size. */
function fit() { const w = Math.max(200, plot.host.clientWidth), h = Math.max(150, plot.host.clientHeight), top = Math.max(1, S.G.asked), hi = X(Math.max(N(), 40)), sx = (w - 62) / (hi + 0.35), sy = (h - 58) / (top * 1.04); plot.setView({ x: [-48 / sx, hi + 14 / sx + 0.05], y: [-44 / sy, top + 14 / sy] }); }
new ResizeObserver(() => { if (S.G) fit(); }).observe(plot.host);
const dotAt = p => nearestDot(plot, S.sweep || [], at, p, 14);
plot.on('move', p => { const d = dotAt(p); if (d) plot.tip(`${wayOf(d)}\nfinds ${d.found} of ${S.G.asked}\nsends ${d.sent.toFixed(1)} words`, ...at(d)); else plot.tip(null); });
plot.on('leave', () => plot.tip(null));
plot.on('click', p => { const d = dotAt(p); if (!d) return; plot.tip(null); setWay(d.how); if (d.size) S.size = d.size; changed(); });
plotKeys(plot, { label: 'every way of cutting: answers found, and words sent', items: () => S.sweep || [], spot: d => plot.px(...at(d)) });

/* ---------- stepping: the ten questions, one at a time ---------- */
function stepOnce() {
  const all = inText(); if (S.walk === null) S.walk = 0; if (S.walk >= all.length) return true;
  S.walk++; openQuestion(all[S.walk - 1]); return S.walk >= all.length;
}
function stop() { S.walk = null; transport.pause(); transport.rearm(); }

/* ---------- working it out ---------- */
function read() { S.doc = readText(S.text); S.qa = HANDBOOK_QA.map(x => ({ ...x, span: locate(S.doc, x.answer, HANDBOOK[x.doc].title) })); }
function answer() { S.row = askPieces(S.G.index, S.pieces, S.q, span()); }
let later = 0, swept = '';
/** The text or the way of cutting changed: cut again and ask everything again. The picture's lines need every size, so they follow a moment later. */
function changed() {
  stop(); story.hush(); S.pick = null;
  S.pieces = cutText(S.doc, { how: S.how, size: S.size, overlap: overlapOf(S.size), cuts: S.cuts }); S.G = gradePieces(S.doc, S.pieces, S.qa); answer();
  const key = S.share + '|' + S.text; if (key !== swept) { swept = key; S.sweep = null; clearTimeout(later); later = setTimeout(() => { S.sweep = sweep(); plot.request(); }, 140); }
  fit(); show();
}

/* ---------- drawing the page ---------- */
const COL = t => { const i = [...S.row.bag.keys()].indexOf(t); return i < 0 ? '' : wordColor(i); };
const open = () => (S.pick !== null && S.pieces[S.pick] ? S.pick : S.row.top);

function drawText() {
  const P = S.pieces, on = open(), ans = span();
  editBtn.textContent = S.editing ? 'done' : 'edit'; textCard.title(`the handbook, ${P.length === 1 ? 'in one piece' : `cut into ${P.length} pieces`}`);
  if (S.editing) {
    if (textBody.querySelector('textarea')) return;
    const t = make('textarea', 'aie-edit ck-edit'); t.value = S.text; t.maxLength = 9000; t.setAttribute('aria-label', 'the text of the handbook');
    t.addEventListener('input', () => { S.text = t.value; S.own = null; read(); S.cuts = new Set([...S.cuts].filter(i => i < N())); changed(); });
    textBody._was = null; textBody.className = ''; textBody.replaceChildren(t); t.focus({ preventScroll: true }); return;
  }
  textBody.className = 'ck-text';
  const torn = S.row.state === 'cut', html = cutHTML(S.doc, P, { on: on === null ? [] : [on], span: ans, torn });
  const box = textBody; if (put(box, html || 'The handbook is empty. Press edit and write something.') && !S.still) centre(box, (torn && S.pick === null && box.querySelector('.is-ans')) || box.querySelector('.is-top'));
}
function drawBack() {
  const r = S.row, on = open(), P = S.pieces, ans = span();
  if (on === null) { backCard.title('what comes back: nothing'); put(backBody, `<p class="aie-empty">${r.bag.size ? 'No piece uses any of these words.' : 'Type a question above, or press one of the ten.'}</p>`); return; }
  const p = P[on], place = r.order.findIndex(d => d.id === on) + 1, x = ans ? Math.max(p[0], ans[0]) : 0, y = ans ? Math.min(p[1], ans[1]) : 0, part = Math.max(0, y - x), n = len(p);
  backCard.title(place === 1 ? `what comes back: ${piece(on)}` : place ? `${piece(on)}, which came ${nth(place)}` : `${piece(on)}, not found by the search`);
  const has = !ans ? 'Drag across the answer in the handbook to have this checked.' : part === len(ans) ? `The answer is <b>${part} of its ${plural(n, 'word')}</b>, ${pct(part / n)}.` : part ? `It holds <b>${part} of the ${len(ans)} words</b> of the answer.` : '<b>The answer is not in it.</b>';
  const list = r.order.slice(0, 4).map(d => d.id), h = r.holders.length ? holder() : null; if (h !== null && !list.includes(h)) list.splice(3, 1, h);
  const row = id => { const k = r.order.findIndex(o => o.id === id); return `<button type="button" class="ck-row" data-p="${id}" aria-pressed="${id === on}"><i>${k < 0 ? '–' : k + 1 + '.'}</i><b>${piece(id)}</b><span>${esc(flat(P[id]))}</span><em>${r.holders.includes(id) ? 'has the answer' : ''}</em><s>${k < 0 ? '0' : f2(r.order[k].score)}</s></button>`; };
  const bar = part ? `<i style="left:${(100 * (x - p[0]) / n).toFixed(2)}%;width:${(100 * part / n).toFixed(2)}%"></i>` : '';
  if (put(backBody, `<div class="ck-back">${pieceHTML(S.doc, p, { span: ans, color: COL })}</div><div class="ck-share" title="the piece from its first word to its last, the answer in gold">${bar}</div><p class="ck-say">${has}</p><div class="ck-rows">${list.map(row).join('')}</div>`)) { const box = backBody.querySelector('.ck-back'); centre(box, box.querySelector('.is-ans') || box.querySelector('.is-hit')); }
}
function drawMarks() {
  const asked = new Set(S.walk === null ? inText() : inText().slice(0, S.walk)), count = { found: 0, cut: 0, wrong: 0 };
  put(ask.chips, S.qa.map((x, i) => {
    const st = S.G.rows[i].state, m = asked.has(i) && MARK[st]; if (m) count[st === 'none' ? 'wrong' : st]++;
    return `<button type="button" class="ck-q${m ? '' : ' is-wait'}" data-i="${i}" aria-pressed="${S.qi === i}" title="${esc(x.q)}${m ? `: ${m.text}` : st ? '' : ': its answer is not in the text any more'}"${m ? ` style="--c:${m.color()}"` : ''}><i>${m ? m.sign : st ? '·' : '?'}</i>${SHORT[i]}</button>`;
  }).join(''));
  put(tally, ['found', 'cut', 'wrong'].map(k => `<span style="--c:${MARK[k].color()}"><i>${MARK[k].sign}</i> <b>${count[k]}</b> ${MARK[k].text}</span>`).join(''));
}
function show() {
  drawMarks(); drawText(); drawBack(); plot.request();
  sizeDial.input.disabled = shareDial.input.disabled = !dials(); sizeDial.set(S.size, true); shareDial.set(S.share, true);
  put(cutHint, { size: 'Start here: drag the size, and watch the ten marks above change.', sentence: 'Whole sentences, as many as fit in the size. A longer sentence is a piece of its own.', heading: 'One piece for each page, whatever its length. The two dials are not used.', hand: 'Press a word in the handbook to cut there, or to join. The two dials are not used.' }[S.how]);
  const n = S.G.asked, w = S.walk, all = stored(S.pieces); put(runHint, w === null ? 'Press <b>step</b> to go through the questions one by one.' : w >= n ? 'That was the last one. Change the cutting and ask again.' : `${n - w} to go. Press <b>step</b> for the next question.`);
  readout.set('n', String(S.pieces.length)); readout.set('mean', S.pieces.length ? (all / S.pieces.length).toFixed(1) : '0'); readout.set('found', `${S.G.found} of ${n}`, true); readout.set('sent', S.G.sent.toFixed(1)); readout.set('stored', String(all)); readout.set('text', String(N()));
  story.show(words());
}
theme.onChange(() => { for (const e of [ask.chips, tally, textBody, backBody]) e._was = null; show(); });

/* ---------- the story: what happened to this question, and the sums ---------- */
/** The answer as it lies in the pieces that hold parts of it, in order: [{ piece, text }]. */
function parts() {
  const ans = span(), out = [];
  for (let i = ans[0]; i < ans[1];) { let k = -1; S.pieces.forEach((p, j) => { if (p[0] <= i && p[1] > i && (k < 0 || p[1] > S.pieces[k][1])) k = j; }); const to = Math.min(ans[1], S.pieces[k][1]); out.push({ piece: k, text: bare([i, to]) }); i = to; }
  return out;
}
/** The search's sum for the piece that won and for the piece with the answer, and the check whether the one holds the other. */
function workings() {
  const r = S.row, ans = span(); if (r.top === null) return '';
  const wide = Math.max(8, piece(S.pieces.length - 1).length), label = t => t.padEnd(wide), sum = id => { const d = r.order.find(o => o.id === id), L = d ? d.parts.filter(p => p.value > 0) : []; const v = printed(L.map(p => p.value), d ? d.score : 0); return L.length ? L.map((p, i) => `${esc(p.term)} ${v.parts[i]}`).join(' + ') + ` = <em>${v.total}</em>` : 'none of the words: <em>0</em>'; };
  const two = new Set([r.top]); if (S.pick !== null) two.add(S.pick); else if (r.holders.length) two.add(holder()); if (two.size < 2 && r.order[1]) two.add(r.order[1].id);
  const lines = [...two].map(id => `${label(piece(id))}  ${sum(id)}`);
  if (ans) {
    lines.push(`${label('answer')}  words ${ans[0] + 1} to ${ans[1]} of the text`);
    for (const i of r.state === 'cut' ? parts().slice(0, 3).map(p => p.piece) : [r.top]) { const [a, b] = S.pieces[i], n = Math.max(0, Math.min(b, ans[1]) - Math.max(a, ans[0])); lines.push(`${label(piece(i))}  words ${a + 1} to ${b}: ${n === len(ans) ? `all ${n}` : n ? `${n} of the ${len(ans)}` : 'none'} inside`); }
  }
  return lines.join('\n');
}
const head = () => ({ found: `${cap(piece(S.row.top))} holds the whole answer`, cut: `The answer is cut ${parts().length > 2 ? `into ${parts().length} parts` : 'in two'}`, wrong: 'The wrong piece came back', none: 'Nothing came back' })[S.row.state];
/** Where a piece says a word, with the words on both sides: ', in "the long ladder"'. */
function around(i, term) {
  const [a, b] = S.pieces[i]; let k = -1; for (let j = a; j < b && k < 0; j++) if (tokens(textOf(S.doc, [j, j + 1])).some(t => singular(t.w) === term)) k = j;
  const r = [Math.max(a, k - 1), Math.min(b, k + 2)]; return k < 0 || r[1] - r[0] < 2 ? '' : `, in ${Q(bare(r))}`;
}
/** What put piece a ahead of piece b: the word that brought it most more, and why that word did. */
function why(a, b) {
  const part = i => (S.row.order.find(d => d.id === i) || { parts: [] }).parts, A = part(a), sum = i => part(i).reduce((s, p) => s + p.value, 0), more = (p, k) => p.value - (part(b)[k] ? part(b)[k].value : 0);
  if (level(sum(a), sum(b))) return 'The two score the same, and the earlier one is taken.';
  const t = A.reduce((x, p, k) => (more(p, k) > more(A[x], x) ? k : x), 0), w = A[t].term, n = i => S.G.index.tf[i].get(w) || 0;
  return !n(b) ? `${cap(piece(a))} says ${Q(w)}${around(a, w)}, and ${piece(b)} never does.` : n(a) > n(b) ? `${cap(piece(a))} says ${Q(w)} ${times(n(a))}, ${piece(b)} only ${times(n(b))}.` : `${cap(piece(a))} is shorter, so ${Q(w)} makes up more of it.`;
}
function words() {
  const r = S.row, ans = span(), P = S.pieces, w = S.walk, G = S.G, last = w !== null && w >= G.asked, step = w !== null ? `question ${w} of ${G.asked}` : S.qi === null ? 'your question' : r.state ? MARK[r.state].text : 'not in the text';
  if (!P.length) return { step: 'waiting', title: 'The handbook is empty', body: 'Write something in it, or press <b>restore</b>.' };
  if (!r.bag.size) return { step: 'waiting', title: tokens(S.q).length ? 'Only common words' : 'Ask something', body: 'Type a question with a word that means something, or press one of the ten under the box.' };
  if (S.qi !== null && !ans) return { step, title: 'The answer is gone from the text', body: `This question is marked by the words ${Q(HANDBOOK_QA[S.qi].answer)}, and the text no longer says them. It is left out of the count.`, math: workings() };
  if (!ans) return { step, title: r.top === null ? 'Nothing came back' : `${cap(piece(r.top))} came back`, body: r.top === null ? 'No piece uses any of these words, and this search only matches words.' : 'Is the answer in it? The page cannot know: this is your question. <b>Drag across the words of the answer</b> in the handbook, and this will be checked for every way of cutting you try.', math: workings() };
  const total = last ? ` That makes <b>${G.found} of ${G.asked}</b> found, with ${G.sent.toFixed(0)} words sent each time.` : w === null && S.qi !== null ? ` This way of cutting finds <b>${G.found} of ${G.asked}</b>.` : '';
  let body = '';
  if (r.state === 'cut') { const p = parts(); body = `${p.length === 2 ? `${cap(piece(p[0].piece))} ends with ${Q(p[0].text)}, and ${piece(p[1].piece)} goes on with ${Q(p[1].text)}` : `Its words are spread over ${plural(p.length, 'piece')}`}. No piece holds all of it, so no search, however good, can bring it back.`; }
  else if (r.state === 'found') { const n = len(P[r.top]) - len(ans); body = `The answer is ${B(bare(ans))}. ${n ? `It arrives with ${plural(n, 'word')} around it.${n >= 60 ? ' The reader has to find it among them, and every one of them is paid for.' : ''}` : 'Nothing else comes with it, not even what it is the answer to.'}`; }
  else if (r.state === 'none') body = `The answer, ${B(bare(ans))}, is in ${piece(holder())}, but that piece has none of the words you asked with.`;
  else { const h = holder(); body = `The answer, ${B(bare(ans))}, is in ${piece(h)}, which ${r.place ? `came ${nth(r.place)}` : 'the search did not find at all'}. ${why(r.top, h)}`; }
  return { step, title: head(), body: body + total, math: workings() };
}

read(); changed(); fillIn({ words: String(N()), f10: String(gradeOf({ how: 'size', size: 10 }).found) });
window.__aie = { S, plot, word: i => { const r = wordRange(textBody, i); textBody.scrollTop += r.getClientRects()[0].top - textBody.getBoundingClientRect().top - 100; const b = r.getClientRects()[0]; return { x: b.x, y: b.y, w: b.width, h: b.height }; }, sweepNow: () => (S.sweep ||= sweep()), toDot: (how, size) => at(S.sweep.find(d => d.how === how && d.size === size)) };
