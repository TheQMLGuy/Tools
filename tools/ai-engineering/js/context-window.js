// The context window: instructions, a talk, looked-up passages and a question, counted in tokens and packed into a window by one of three rules
// (window.js, checked in qa/aie against a rewrite in Python that counts with the Hugging Face tokenizers library). The page only asks whether the
// words that hold an answer are still in the text that would be sent; no model runs. Every number in a sentence is read from the state.
import { Plot, Transport, ui, theme, esc } from '../../../lab/lab.js';
import { LIBRARY, HANDBOOK } from './library.js';
import { RULES, TALK, ASK, FACTS } from './talk.js';
import { counter, shelf, lookUp, written, pack, windowText, holds, bill, WAYS } from './window.js';
import { readable } from './bpe.js';
import { stageCard, storyCard, experiments, make, plural, fillIn } from './aie.js';

const C = counter([...LIBRARY.map(n => n.text), ...HANDBOOK.map(h => h.text)].join('\n')), SHELF = shelf(HANDBOOK), NOTED = 'Noted. I will keep that in mind.', MORE = 8, KEY_LINE = 'Please never forget: the spare key is under the green pot.';
// view: the window or the bill. way: front, keep or short. size: tokens in the window; room: kept free for the answer; m: passages looked up. ask: the last question.
// first: a message said before all others; extra: messages the visitor added at the end. walk: null = the last question, a number = that message of the talk.
// open: the part shown token by token (its place in the list); find: words to look for in the window.
const S = { view: 'window', way: 'front', size: 1000, room: 150, m: 3, ask: ASK, first: '', extra: [], walk: null, open: null, find: '' };
const N = v => Math.round(v).toLocaleString('en-US'), tidy = v => Number(v.toPrecision(10)), f1 = v => tidy(v).toFixed(1), B = t => `<b>${esc(t)}</b>`, $ = s => document.querySelector(s), tokens = n => `${N(n)} token${n === 1 ? '' : 's'}`;
const NAME = { front: 'cut off the front', keep: 'keep the instructions', short: 'shorten old turns' }, COLUMN = { front: 'cut the front', keep: 'keep instructions', short: 'shorten turns' }, COLOR = { rules: 7, turn: 1, short: 4, page: 3, question: 2 };
const listed = (a, max = 4) => { const b = a.length > max ? [...a.slice(0, max - 1), `${a.length - max + 1} more`] : a; return b.length < 2 ? b.join('') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`; };

/* ---------- controls ---------- */
const viewSeg = ui.seg('#view', { options: [['window', 'the window'], ['bill', 'the bill']], value: S.view, onChange: v => { S.view = v; touched(); show(); } });
$('#ways').appendChild(make('span', '', 'what to give up:')); const waySeg = ui.seg('#ways', { options: WAYS.map(w => [w, NAME[w]]), value: S.way, onChange: v => { S.way = v; touched(); show(); } });
const side = $('#side'), runCard = ui.card(side, 'From the first message');
const transport = new Transport(runCard, { speed: 0.9, onStep: () => { S.walk = Math.min((S.walk ?? 0) + 1, total()); S.open = null; story.hush(); show(); return S.walk >= total(); }, onReset: () => { S.walk = null; S.open = null; touched(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const dials = ui.card(side, 'The window');
const sizeDial = ui.slider(dials, { label: 'the window holds', min: 300, max: 2500, step: 50, value: S.size, format: tokens, onInput: v => { S.size = v; touched(); show(); } });
const roomDial = ui.slider(dials, { label: 'kept free for the answer', min: 0, max: 800, step: 50, value: S.room, format: tokens, onInput: v => { S.room = v; touched(); show(); } });
const pageDial = ui.slider(dials, { label: 'passages looked up', min: 0, max: 6, step: 1, value: S.m, format: v => String(v), onInput: v => { S.m = v; touched(); show(); }, hint: 'Paragraphs of the handbook that fit the question best.' });
const triesCard = ui.card(side, 'Try this');
const talkCard = ui.card(side, 'Your own words'), field = (label, tag) => { const f = talkCard.appendChild(make('div', 'lab-field')), l = f.appendChild(make('label', 'lab-field-head')); l.textContent = label; const row = f.appendChild(make('div', 'cw-say')), i = row.appendChild(make(tag, 'lab-input')); i.id = 'cw-' + tag; l.htmlFor = i.id; i.spellcheck = false; i.autocomplete = 'off'; return { row, i }; };
const askBox = field('the last question', 'textarea'); askBox.i.rows = 2; askBox.i.maxLength = 9000; askBox.i.value = S.ask; askBox.row.style.gridTemplateColumns = 'minmax(0, 1fr)'; askBox.i.addEventListener('input', () => { S.ask = askBox.i.value; S.walk = null; touched(); show(); });
const sayBox = field('say something before it', 'input'); sayBox.i.maxLength = 400; sayBox.i.placeholder = 'a message'; const sayBtn = ui.button(sayBox.row, { label: 'say it', onClick: say }); sayBox.i.addEventListener('keydown', e => { if (e.key === 'Enter') say(); });
const talkBtns = ui.row(talkCard); ui.button(talkBtns, { label: 'the talk as it was', kind: 'ghost', onClick: () => { S.first = ''; S.extra = []; S.ask = askBox.i.value = ASK; S.walk = null; touched(); show(); } });
const card = stageCard('#card', ''), factBox = card.body.appendChild(make('div')), tokenBox = card.body.appendChild(make('p', 'cw-tokens')), billBox = card.body.appendChild(make('div', 'cw-billbox')), foot = card.body.appendChild(make('p', 'cw-foot', 'Each patch of colour is one token.'));
const closeBtn = ui.button(ui.row(card.head), { label: 'close', onClick: () => { S.open = null; story.hush(); show(); } }), story = storyCard('#story');

function touched() { story.hush(); transport.pause(); transport.rearm(); if (S.walk !== null && S.walk > total()) S.walk = null; if (S.walk !== null && S.walk >= total()) { transport.done = true; transport._sync(); } }
function say() { const t = sayBox.i.value.trim(); if (!t || S.extra.length >= MORE) return; S.extra.push(t); sayBox.i.value = ''; S.walk = null; S.open = null; touched(); show(); }

/* ---------- the talk, and what is sent for each message ---------- */
/** The visitor's messages before the last question, with the helper's answers. */
const exchanges = () => [...(S.first ? [[S.first, NOTED]] : []), ...TALK, ...S.extra.map(t => [t, NOTED])], total = () => exchanges().length + 1;
const find = q => lookUp(SHELF, q, S.m).map(i => SHELF.pieces[i]), message = (E, k) => (k <= E.length ? E[k - 1][0] : S.ask);
/** What the program sends for message k, packed in one of the ways. */
function request(k, way = S.way, o = S) { const E = exchanges(), question = message(E, k); return pack(C.count, { rules: RULES, turns: E.slice(0, k - 1).flatMap(([a, b]) => [{ who: 'visitor', text: a }, { who: 'helper', text: b }]), pages: find(question), question }, { size: o.size, room: o.room, way }); }
const now = () => S.walk ?? total(), group = (W, kind) => W.parts.filter(p => p.kind === kind && p.state !== 'gone').reduce((s, p) => s + p.n, 0), left = (W, kind = 'turn') => W.parts.filter(p => p.kind === kind && p.state !== 'gone');
/** What became of a fact in the request for message k: in, old, gone, or 'wait' when nobody has said it yet (or, for the handbook, asked for it). */
function fate(f, W, k = now()) { const full = [RULES, ...exchanges().slice(0, k - 1).flat(), message(exchanges(), k)].join('\n'), v = holds(windowText(W), f); return v === 'in' || full.includes(f.a) || (f.at === 'handbook' && k === total()) ? v : 'wait'; }
const kept = (W, k = now()) => FACTS.filter(f => fate(f, W, k) === 'in').length, missing = (W, k = now()) => FACTS.filter(f => ['gone', 'old'].includes(fate(f, W, k)));
/** Where a fact was said: the message it stands in. */
function place(f) { if (f.at) return f.at; const E = exchanges().flat(), i = E.findIndex(t => t.includes(f.a)); return i < 0 ? '' : `turn ${i + 1}`; }
const bills = o => bill(C.count, { rules: RULES, asks: [...exchanges().map(e => e[0]), S.ask], answers: exchanges().map(e => e[1]), find }, o), HUGE = { size: 1e9, room: 0, way: 'keep' };

/* ---------- drawing ---------- */
const put = (e, html) => { if (e.last !== html) { e.last = html; e.innerHTML = html; } }, say_ = (e, text) => { if (e.said !== text) { e.said = text; e.textContent = text; } }, colour = p => `var(--s${COLOR[p.state === 'short' ? 'short' : p.kind]})`;
/** The tracks are one element each: their blocks are a gradient, so that nothing but a style changes. */
const track = (blocks, scale) => { let at = 0; const stops = []; for (const [n, c] of blocks) { const a = 100 * at / scale, b = 100 * (at + n) / scale, gap = Math.min(0.14, (b - a) / 3); stops.push(`${c} ${a.toFixed(3)}%`, `${c} ${(b - gap).toFixed(3)}%`, `transparent ${(b - gap).toFixed(3)}%`, `transparent ${b.toFixed(3)}%`); at += n; } return stops.length ? `linear-gradient(to right, ${stops.join(', ')})` : 'none'; };
const FREE = 'transparent', HATCH = 'repeating-linear-gradient(135deg, var(--ink-muted) 0 2px, transparent 2px 6px)';
$('#tracks').innerHTML = '<b>everything</b><u></u><span></span><b>sent</b><u></u><span></span>'; const [, t0, n0, , t1, n1] = $('#tracks').children;
function drawFit(W) {
  const scale = Math.max(W.need + S.room, S.size) * 1.005, pct = v => `${(100 * v / scale).toFixed(3)}%`, sent = W.parts.filter(p => p.state !== 'gone'), whole = request(now(), 'keep', { size: 1e9, room: 0 });
  t0.style.background = track(whole.parts.map(p => [p.n, colour(p)]), scale); say_(n0, N(W.need));
  t1.style.background = `${HATCH} ${pct(S.size - S.room)} 0 / ${pct(S.room)} 100% no-repeat, ${track(sent.map(p => [p.n, colour(p)]), scale)}`; t1.style.backgroundPositionX = `${(100 * (S.size - S.room) / Math.max(1e-9, scale - S.room)).toFixed(3)}%, 0`; say_(n1, N(W.used));
  const box = $('#fit').getBoundingClientRect(), r = t1.getBoundingClientRect(); $('#edge').style.left = `${r.left - box.left + r.width * S.size / scale - 1}px`;
  const c = (k, text, v) => (v ? `<span><i style="--c:var(--s${COLOR[k]})"></i>${text} ${N(v)}</span>` : ''), shorts = left(W).filter(p => p.state === 'short').reduce((s, p) => s + p.n, 0);
  put($('#key'), c('rules', 'instructions', group(W, 'rules')) + c('turn', 'the talk', group(W, 'turn') - shorts) + c('short', 'shortened', shorts) + c('page', 'passages', group(W, 'page')) + c('question', 'question', group(W, 'question')) + (S.room ? `<span><i class="is-room"></i>free for the answer ${N(S.room)}</span>` : '') + `<span><i class="is-edge"></i>the window ends at ${N(S.size)}</span>`);
}
const LABEL = { rules: () => 'instructions', turn: p => `${p.i + 1} ${p.i % 2 ? 'helper' : 'visitor'}`, page: () => 'passage', question: () => 'question' }, bare = p => p.text.replace(/^(Visitor|Helper): /, '').replace(/^From the handbook, /, '');
const rows = [], list = $('#list');
/** The parts, one line each. Only what changed in a line is written. */
function drawList(W) {
  const parts = W.parts, wanted = parts.length + 1; while (rows.length < wanted) { const r = make('button', 'cw-row', '<i></i><b></b><em></em><u></u><s></s><q></q>'), at = rows.length; r.type = 'button'; r.addEventListener('click', () => { if (r.classList.contains('is-room')) return; S.open = S.open === at ? null : at; transport.pause(); story.hush(); show(); }); rows.push(r); list.appendChild(r); }
  rows.forEach((r, i) => {
    r.hidden = i >= wanted; if (i >= wanted) return; const p = parts[i], [c, b, e, u, s, q] = r.children, room = !p, cls = `cw-row${room ? ' is-room' : p.state === 'gone' ? ' is-gone' : ''}`; if (r.className !== cls) r.className = cls; const on = String(S.open === i); if (r.getAttribute('aria-pressed') !== on) r.setAttribute('aria-pressed', on);
    c.style.setProperty('--c', room ? 'none' : colour(p)); say_(b, room ? 'free' : LABEL[p.kind](p)); say_(e, room ? 'room for the answer' : bare(p)); say_(s, N(room ? S.room : p.n)); say_(q, room || p.state === 'whole' ? '' : p.state); say_(u, !room && FACTS.some(f => (p.full || p.text).includes(f.a)) ? '★' : '');
  });
}
factBox.innerHTML = `<table class="cw-facts"><thead><tr><th>still in the window?</th><th>said in</th>${WAYS.map(w => `<th>${COLUMN[w]}</th>`).join('')}</tr></thead><tbody>${FACTS.map(f => `<tr><td>${esc(f.q)}</td><td></td>${WAYS.map(() => '<td></td>').join('')}</tr>`).join('')}<tr><td colspan="2"><label class="cw-find">look for <input id="cw-find" type="text" maxlength="60" placeholder="words from the talk"></label></td>${WAYS.map(() => '<td></td>').join('')}</tr></tbody><tfoot><tr><td colspan="2">answers still in the window</td>${WAYS.map(() => '<td></td>').join('')}</tr></tfoot></table>`; factBox.className = 'cw-factbox';
const findBox = $('#cw-find'), SIGN = { in: '✓', gone: 'gone', old: 'old', wait: '·', none: '' }; findBox.autocomplete = 'off'; findBox.spellcheck = false; findBox.addEventListener('input', () => { S.find = findBox.value; show(); });
const sign = (td, v) => { if (td.dataset.v !== v) { td.dataset.v = v; td.textContent = SIGN[v]; } }, mark = (td, w) => td.classList.toggle('is-on', w === S.way);
function drawFacts(Ws) {
  const T = factBox.firstChild; WAYS.forEach((w, j) => mark(T.tHead.rows[0].cells[2 + j], w));
  FACTS.forEach((f, i) => { const r = T.tBodies[0].rows[i]; say_(r.cells[1], place(f)); WAYS.forEach((w, j) => { sign(r.cells[2 + j], fate(f, Ws[w])); mark(r.cells[2 + j], w); }); });
  const r = T.tBodies[0].rows[FACTS.length], t = S.find.trim(); WAYS.forEach((w, j) => { sign(r.cells[1 + j], !t ? 'none' : windowText(Ws[w]).toLowerCase().includes(t.toLowerCase()) ? 'in' : 'gone'); mark(r.cells[1 + j], w); say_(T.tFoot.rows[0].cells[1 + j], `${kept(Ws[w])}/${FACTS.length}`); mark(T.tFoot.rows[0].cells[1 + j], w); });
}
function drawTokens(W) { const p = W.parts[S.open]; card.title(`${LABEL[p.kind](p)}: ${tokens(p.n)}${p.state === 'whole' ? '' : `, ${p.state}`}`); put(tokenBox, C.cut(p.text).map(id => { const r = readable(C.T.pieces[id]); return `<span>${esc(r.text ?? `[${r.hex}]`)}</span>`; }).join('')); }

/* ---------- the bill ---------- */
let sums = null; const chart = new Plot('#chart', { avoid: true, x: [0.4, 11.6], y: [0, 9000], pad: [14, 16, 44, 62], xLabel: 'message', yLabel: 'tokens', draw: p => { if (S.view === 'bill' && sums) drawBill(p); } });
function drawBill(p) {
  const { mine, all } = sums, k = now(), n = mine.length, muted = theme.c('--ink-muted'), blue = theme.series(0), orange = theme.series(1), pts = (b, key) => b.map((x, i) => [i + 1, x[key]]), end = (b, key) => [b.length, b[b.length - 1][key]];
  mine.slice(0, k).forEach((x, i) => p.rect2(i + 0.7, 0, i + 1.3, x.sent, { fill: theme.series(3) }));
  p.path(pts(all, 'all'), { color: muted, width: 1.75, dash: [6, 4] }); p.path(pts(mine.slice(0, k), 'all'), { color: blue, width: 2.75 }); mine.slice(0, k).forEach((x, i) => p.dot(i + 1, x.all, { r: 4.5, color: blue })); p.path(pts(mine.slice(0, k), 'said'), { color: orange, width: 2.75 }); mine.slice(0, k).forEach((x, i) => p.dot(i + 1, x.said, { r: 3.5, color: orange, shape: 'diamond' }));
  const e = end(all, 'all'), q = mine[k - 1], same = Math.abs(all[n - 1].all - mine[n - 1].all) < 1; if (!same) p.text(n - 0.6, all[n - 2].all, `everything, every time: ${N(e[1])}`, { dx: -12, dy: -14, align: 'right', bg: true, size: 13, color: muted });
  p.text(k, q.all, `sent in all: ${N(q.all)}`, { dx: k > 4 ? -36 : 12, dy: same ? -6 : k > 4 ? 0 : 18, align: k > 4 ? 'right' : 'left', bg: true, size: 13.5, weight: 720 }); p.text(k, q.said, `the talk itself: ${N(q.said)}`, { dx: k > 4 ? -10 : 12, dy: -16, align: k > 4 ? 'right' : 'left', bg: true, size: 13, weight: 640 });
}
chart.on('move', at => { const i = Math.round(at.x), x = sums && sums.mine[i - 1]; if (!x || i > now()) return chart.tip(null); chart.tip(`message ${i}\nsent now    ${N(x.sent)}\nsent in all ${N(x.all)}\nthe talk    ${N(x.said)}`, i, x.all); }); chart.on('leave', () => chart.tip(null));
function drawBillCard() {
  const { mine } = sums, k = now(), n = mine.length; card.title(`the bill, in tokens: ${NAME[S.way]}`); chart.setView({ x: [0.4, n + 0.6], y: [0, Math.max(...sums.all.map(x => x.all), ...mine.map(x => x.all)) * 1.09] });
  put(billBox, `<table class="cw-bill"><thead><tr><th>message</th><th>sent for it</th><th>sent in all</th><th>the talk itself</th></tr></thead><tbody>${mine.slice(0, k).map((x, i) => `<tr class="${i === k - 1 ? 'is-hl' : ''}"><td>${i + 1}</td><td>${x.refused ? 'refused' : N(x.sent)}</td><td>${N(x.all)}</td><td>${N(x.said)}</td></tr>`).join('')}</tbody></table>`); billBox.scrollTop = billBox.scrollHeight;
}

/* ---------- the page ---------- */
const HINT = { window: 'A tick: the words of the answer are in the text that is sent. Whether a model would find and use them is not tested. Press a line to see its tokens.', bill: 'Yellow: what was sent for each message. Blue: added up. Orange: the talk itself.' };
function show() {
  const k = now(), Ws = Object.fromEntries(WAYS.map(w => [w, request(k, w)])), W = Ws[S.way], v = S.view; if (S.open !== null && (S.open >= W.parts.length || v === 'bill')) S.open = null;
  drawFit(W); list.hidden = v !== 'window'; $('#chart').hidden = v !== 'bill'; const open = S.open !== null; factBox.hidden = v !== 'window' || open; tokenBox.hidden = !open; billBox.hidden = v !== 'bill'; closeBtn.hidden = !open; foot.hidden = !open; card.head.hidden = v === 'window' && !open;
  if (v === 'window') { drawList(W); if (open) drawTokens(W); else drawFacts(Ws); } else { sums = { mine: bills(S), all: bills(HUGE) }; drawBillCard(); chart.request(); }
  put(runHint, S.walk === null ? 'Start here: press another way to give things up, above, and watch the table. Or press <b>step</b> to follow the talk from its first message.' : S.walk >= total() ? 'That was the last question. Press <b>reset</b>, or try an experiment below.' : 'Press <b>step</b> for the next message, or <b>run</b> to go to the end.');
  say_($('#hint'), HINT[v]); sayBtn.disabled = S.extra.length >= MORE; story.show(open ? wordsPart(W) : v === 'bill' ? wordsBill() : words(W, k));
}
addEventListener('resize', () => drawFit(request(now())));
theme.onChange(() => show());

/* ---------- the story ---------- */
const clip = (t, n) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')} …`), four = W => [group(W, 'rules'), group(W, 'turn'), group(W, 'page'), group(W, 'question')];
/** The three sums of a request: the room there is, what is sent, what is left out. */
const adding = W => (W.refused ? `room:      ${N(S.size)} − ${N(S.room)} for the answer = <em>${N(W.budget)}</em>\nneeded:    <em>${N(W.need)}</em>, and nothing fits` : `room:      ${N(S.size)} − ${N(S.room)} for the answer = <em>${N(W.budget)}</em>\nsent:      ${four(W).map(N).join(' + ')} = <em>${N(W.used)}</em>\nleft out:  ${N(W.need)} − ${N(W.used)} = <em>${N(W.need - W.used)}</em>`);
const turnNames = L => (L.length > 1 && L.every((p, i) => !i || p.i === L[i - 1].i + 1) ? `turns ${L[0].i + 1} to ${L[L.length - 1].i + 1}` : `turn${L.length === 1 ? '' : 's'} ${listed(L.map(p => String(p.i + 1)))}`);
/** What this way did, in words. */
function did(W) {
  const T = W.parts.filter(p => p.kind === 'turn'), gone = T.filter(p => p.state === 'gone'), short = T.filter(p => p.state === 'short'), pagesGone = W.parts.filter(p => p.kind === 'page' && p.state === 'gone').length, extra = pagesGone ? ` ${pagesGone === 1 ? 'One passage' : `${pagesGone} passages`} had to go as well.` : '';
  if (S.way === 'front') return `The program cut from the front until the rest fitted. The front is where the <b>instructions</b> stand, so they went first${gone.length ? `, then ${turnNames(gone)}` : ''}.${extra}`;
  if (S.way === 'keep') return `The instructions stay. ${gone.length === T.length ? 'No turn of the talk fits beside them.' : gone.length ? `Beside them and the rest there is room for the newest ${T.length - gone.length} of ${T.length} turns, so ${turnNames(gone)} ${gone.length === 1 ? 'is' : 'are'} left out.` : 'All turns fit.'}${extra}`;
  return `The instructions stay, and the newest turns stay whole. ${short.length ? `${short.length === 1 ? 'One older turn is' : `${short.length} older turns are`} cut to the first sentence` : 'No older turn had to be cut'}${gone.length ? `, and ${turnNames(gone)} ${gone.length === 1 ? 'is' : 'are'} gone altogether` : ''}.${extra}`;
}
function words(W, k) {
  const n = total(), x = kept(W, k), q = message(exchanges(), k), last = k === n, out = missing(W, k), old = out.filter(f => fate(f, W, k) === 'old');
  if (W.refused) return { step: 'refused', title: 'Nothing can be sent', body: `The question ${S.way === 'front' ? '' : 'and the instructions '}must fit beside the room for the answer, and ${S.way === 'front' ? `the question alone takes ${tokens(C.count(written.question(q)))}` : `they do not`}. A program has to stop here, or cut the question itself. Make the window larger, or keep less room for the answer.`, math: adding(W) };
  const oldies = old.map(f => ` It still says “${esc(f.was)}”, which was put right later: the correction is gone.`).join('');
  if (S.walk !== null) {
    const before = k > 1 ? request(k - 1) : null, was = new Set(before ? before.parts.filter(p => p.state === 'gone').map(p => p.kind + p.i) : []), fell = W.parts.filter(p => p.state === 'gone' && (p.kind === 'rules' || p.kind === 'turn') && !was.has(p.kind + p.i)), first = W.need > W.budget && (!before || before.need <= before.budget);
    const lost = before ? FACTS.filter(f => f.at !== 'handbook' && fate(f, before, k - 1) === 'in' && fate(f, W, k) !== 'in') : [], back = before ? FACTS.filter(f => f.at !== 'handbook' && ['gone', 'old'].includes(fate(f, before, k - 1)) && fate(f, W, k) === 'in') : [], turns = fell.filter(p => p.kind === 'turn');
    const sum = W.need <= W.budget ? `That makes ${tokens(W.need)}, and there is room for ${N(W.budget)}.` : `${first ? '<b>From here on not everything fits:</b> it' : 'It'} would take ${N(W.need)} tokens, and there is room for ${N(W.budget)}.`;
    return { step: last ? `message ${k}: the last question` : `message ${k} of ${n}`, title: `“${esc(clip(q, 44))}”`, body: `${k === 1 ? 'The first message. With it go the instructions, and the passages that fit it best.' : `For this message the ${k === 2 ? 'exchange' : `${k - 1} exchanges`} before it must be sent again, with the instructions.`} ${sum}${fell.length ? ` Left out for the first time: ${listed([...(fell.length > turns.length ? ['the instructions'] : []), ...(turns.length ? [turnNames(turns)] : [])])}.` : ''}${lost.length ? ` Lost with this message: ${listed(lost.map(f => B(f.n)), 3)}.` : ''}${back.length ? ` There again: ${listed(back.map(f => B(f.n)), 2)}, because the other parts take less room this time.` : ''}`, math: adding(W) };
  }
  if (W.need <= W.budget) return { step: 'it fits', title: `All ${tokens(W.need)} fit`, body: `The window has room for ${N(W.budget)}, so nothing has to be given up, and all three ways send the same. ${x === FACTS.length ? `All ${FACTS.length} answers are in the window.` : `${x} of the ${FACTS.length} answers are in the window${out.length ? `; missing: ${listed(out.map(f => B(f.n)), 2)}` : ''}.`} The talk goes on, though. Say something more, or make the window smaller.`, math: adding(W) };
  return { step: NAME[S.way], title: `${N(W.need)} tokens, and room for ${N(W.budget)}`, body: `${did(W)} <b>${x} of the ${FACTS.length} answers</b> are still in the window.${oldies}`, math: adding(W) };
}
function wordsPart(W) {
  const p = W.parts[S.open], f = FACTS.filter(f => (p.full || p.text).includes(f.a)), what = { rules: 'The instructions', turn: `Turn ${p.i + 1}, the ${p.i % 2 ? 'helper' : 'visitor'}`, page: `Passage ${p.i + 1}: how well it fits decides its place`, question: 'The question' }[p.kind], state = { whole: 'It is in the window as it was written.', short: `It was cut to its first sentence. In full it takes ${tokens(C.count(p.full || ''))}.`, gone: 'It is not in the window, so the model would never see it.' }[p.state];
  return { step: 'one part', title: what, body: `${state} ${f.length ? f.map(f => `It holds the answer to ${B(f.q)}: “${esc(f.a)}”${p.state === 'short' && !p.text.includes(f.a) ? ', which went with the rest' : ''}.`).join(' ') : 'It holds none of the ten answers.'}`, math: `letters:  ${N(Array.from(p.text).length)}\ntokens:   <em>${N(p.n)}</em>\nshare:    ${N(p.n)} ÷ ${N(S.size)} of the window = ${tidy(p.n / S.size).toFixed(3)}` };
}
function wordsBill() {
  const { mine, all } = sums, k = now(), L = mine.slice(0, k), e = L[k - 1], sent = L.map(x => N(x.sent)), cut = sent.length > 6 ? `${sent.slice(0, 3).join(' + ')} + … + ${sent.slice(-2).join(' + ')}` : sent.join(' + '), capped = mine[k - 1].all < all[k - 1].all;
  return { step: 'the bill', title: `${N(e.all)} tokens sent for a talk of ${N(e.said)}`, body: `Every message sends the talk before it once more, so what is sent adds up much faster than what is said: after ${plural(k, 'message')} it is <b>${f1(e.all / e.said)} times</b> the talk itself. ${capped ? `The window puts a lid on each single request, at ${N(S.size - S.room)}. With everything sent every time it would be ${N(all[k - 1].all)}.` : 'Nothing was left out so far, so every request is larger than the talk before it.'} The answers the model writes come on top.`, math: `sent:     ${cut} = <em>${N(e.all)}</em>\nthe talk: <em>${N(e.said)}</em>\nratio:    ${N(e.all)} ÷ ${N(e.said)} = ${f1(e.all / e.said)}` };
}

/* ---------- experiments ---------- */
function preset(o) { Object.assign(S, { view: 'window', way: 'keep', size: 1000, room: 150, m: 3, ask: ASK, first: '', extra: [], walk: null, open: null, find: '' }, o); viewSeg.set(S.view, true); waySeg.set(S.way, true); sizeDial.set(S.size, true); roomDial.set(S.room, true); pageDial.set(S.m, true); askBox.i.value = S.ask; findBox.value = S.find; touched(); show(); return request(now()); }
const tell = (step, title, body, math) => { story.say({ step, title, body, math }); }, how = f => ({ in: 'still there', gone: 'gone', old: 'gone' })[f];
experiments(triesCard, [
  { title: 'Shorten the old turns', text: 'Little is thrown away. Except the details.', run: () => {
    const W = preset({ way: 'short' }), K = request(total(), 'keep'), T = W.parts.filter(p => p.state === 'short'), before = T.reduce((s, p) => s + C.count(p.full), 0), after = T.reduce((s, p) => s + p.n, 0), f = FACTS.find(f => f.was), v = fate(f, W), a = kept(W), b = kept(K), same = FACTS.every(f => (fate(f, W) === 'in') === (fate(f, K) === 'in'));
    tell('a summary by rule', `${T.length} turns in ${N(after)} tokens, not ${N(before)}`, `Only the first sentence of each old turn stays. ${a} answers survive, ${a === b ? 'as many as' : `not ${b} as`} when old turns are dropped${same ? '' : ', but not the same ones'}. ${v === 'old' ? `Look at the width of the shelf. It was put right in a second sentence, so the window now holds the wrong number, “${esc(f.was)}”, and not the right one.` : `The width of the shelf is ${how(v)}.`}`, adding(W));
  } },
  { title: '“Please never forget”', text: 'Said first of all, and promised.', run: () => {
    const W = preset({ first: KEY_LINE, find: 'green pot' }), at = Object.fromEntries(WAYS.map(w => [w, windowText(request(total(), w)).includes('green pot')])), T = W.parts.filter(p => p.kind === 'turn' && p.state === 'gone');
    tell('it was promised', at.keep ? 'It is still in the window' : 'The promise went out with the words', `The very first message was “${esc(KEY_LINE)}” The helper promised. ${at.keep ? 'It is still in the window.' : `By now ${turnNames(T)} are left out, this one too.`} Shortening old turns ${at.short ? 'keeps it, because it is one sentence' : 'does not save it either'}. What must never be lost has to be saved outside the talk.`, adding(W));
  } },
  { title: 'Six passages, or one', text: 'What is looked up takes room from the talk.', run: () => {
    const six = preset({ m: 6 }), a = kept(six), one = preset({ m: 1 }), b = kept(one), cost = FACTS.find(f => f.at === 'handbook'), v = fate(cost, one), ids = lookUp(SHELF, S.ask, 6), place = ids.findIndex(i => SHELF.pieces[i].text.includes(cost.a)) + 1;
    tell('fetch fewer', `${N(group(six, 'page') - group(one, 'page'))} tokens given back to the talk`, `With six passages ${left(six).length} of ${TALK.length * 2} turns had room, now ${left(one).length} have, and ${b} answers are in the window instead of ${a}. The price of a late drill is <b>${how(v)}</b>: the search put that passage in place ${place}. ${v === 'in' ? 'Fetching fewer is only safe when the search ranks well.' : 'With two passages it would be back. Fetching fewer is only safe when the search ranks well.'}`, `six:  ${four(six).map(N).join(' + ')} = ${N(six.used)}\none:  ${four(one).map(N).join(' + ')} = <em>${N(one.used)}</em>`);
  } },
  { title: 'Room for a long answer', text: 'The answer is written into the same window.', run: () => {
    const a = preset({}), W = preset({ room: 500 });
    tell('a long answer', `${N(S.room)} tokens kept free, ${left(W).length} turns left`, `What the model writes counts towards the window too, so the room has to be kept free beforehand. With 150 free, ${left(a).length} turns had room and ${kept(a)} answers were there. With ${S.room} free it is ${plural(left(W).length, 'turn')} and ${kept(W)}. Keep too little free, and a long answer breaks off in the middle.`, adding(W));
  } },
  { title: 'Paste the whole handbook', text: 'As the question itself.', run: () => {
    const W = preset({ ask: HANDBOOK.map(h => h.text.replace(/\n+/g, ' ')).join(' ') + ' What does all this mean for me?' }), n = C.count(written.question(S.ask));
    tell(W.refused ? 'refused' : 'it fits', W.refused ? 'No way to make it fit' : 'Even that fits', `The question alone takes <b>${tokens(n)}</b>, and there is room for ${N(W.budget)}. None of the three ways helps, because none of them may cut the question. ${W.refused ? 'Nothing is sent.' : ''} This is why long papers are cut into pieces and only the fitting ones are looked up. A larger window would do as well: ${N(Math.ceil((n + C.count(RULES) + S.room) / 50) * 50)} would hold it with the instructions.`, adding(W));
  } },
  { title: 'A window twice as large', text: 'Nothing is lost. For now.', run: () => {
    const W = preset({ size: 2000 }), E = exchanges(), each = E.reduce((s, [a, b]) => s + C.count(written.turn('visitor', a)) + C.count(written.turn('helper', b)), 0) / E.length, more = Math.floor((W.budget - W.need) / each);
    tell('it fits', `All ${tokens(W.need)} fit, and all ${kept(W)} answers`, `All three ways are the same when nothing has to go. But an exchange of this talk takes ${f1(each)} tokens on average, so there is room for about <b>${more} more</b>, and then the same question comes back. A larger window puts it off. And everything in it is sent again with every message: look at the bill.`, `free:  ${N(W.budget)} − ${N(W.need)} = ${N(W.budget - W.need)}\nlasts: ${N(W.budget - W.need)} ÷ ${f1(each)} = <em>${f1((W.budget - W.need) / each)}</em> exchanges`);
  } },
  { title: 'A hundred messages', text: 'If the talk went on like this.', run: () => {
    preset({ view: 'bill', size: 2000 }); const E = exchanges(), b = bills(HUGE), n = b.length, each = E.reduce((s, [a, z]) => s + C.count(written.turn('visitor', a)) + C.count(written.turn('helper', z)), 0) / E.length, base = b.reduce((s, x, k) => s + x.sent - E.slice(0, k).reduce((q, [a, z]) => q + C.count(written.turn('visitor', a)) + C.count(written.turn('helper', z)), 0), 0) / n, whole = Math.round(base) * 100 + Math.round(each) * 4950, talk = Math.round(each) * 100;
    tell('the bill grows', `${N(whole)} tokens for a hundred messages`, `Suppose every exchange adds ${Math.round(each)} tokens, as here on average, and the rest of a request takes ${Math.round(base)}. Message 100 then sends 99 exchanges again, and 0 + 1 + 2 + … + 99 makes 4,950 of them. That is <b>${f1(100 / n)} times the messages and ${f1(whole / b[n - 1].all)} times the tokens</b>, unless a window or a summary puts a lid on it.`, `100 × ${Math.round(base)} + 4,950 × ${Math.round(each)} = <em>${N(whole)}</em>\nthe talk: 100 × ${Math.round(each)} = ${N(talk)}`);
  } },
], { state: S, keep: ['view', 'way', 'size', 'room', 'm', 'ask', 'first', 'extra', 'walk', 'open', 'find'], redraw: was => preset(was) });

/* ---------- start ---------- */
fillIn({ notes: LIBRARY.length, merges: N(C.T.merges.length) });
show();
window.__aie = { S, C, SHELF, exchanges, total, now, request, fate, kept, find, bills, HUGE, chart, sums: () => sums };                    // for the page test
