// Byte-pair encoding, trained in the page on a text the visitor can edit, and used to cut a sentence the visitor types. The method is
// in bpe.js (checked against the Hugging Face tokenizers library in qa/aie). Stepping starts from single letters and makes one merge
// at a time. Every number named in a sentence is read from the training or from the cut, never assumed.
import { Plot, Transport, ui, theme, esc } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { chunks, train, after, pairsAfter, encode, sizes, readable } from './bpe.js';
import { askBox, stageCard, rankList, storyCard, experiments, make, f2, plural, times, names, plotKeys } from './aie.js';

const TEXTS = {
  shore: { label: 'tongue twister', text: 'She sells sea shells by the sea shore. The shells she sells are sea shells for sure. If she sells sea shells by the shore, the shells are from the shore.' },
  notes: { label: '54 notes', text: LIBRARY.map(d => d.text).join('\n') },
  hindi: { label: 'a little Hindi', text: 'समुद्र बहुत बड़ा है। समुद्र का पानी खारा है। नदी का पानी मीठा है। नदी समुद्र में नमक लाती है। पानी उड़ जाता है और नमक समुद्र में रह जाता है। इसलिए समुद्र खारा है और नदी खारी नहीं है।' },
};
const SALTY = 'The sea is salty because rivers carry salt', RIVER = { hi: 'नदी का पानी खारा नहीं है।', en: 'The water of the river is not salty.' };
// text: which text it learns from ('own' = typed), T: what was learned from it. walk: null = finished, a number = that many merges made.
// face: the sentence as letters or as numbers. pick: the pair the visitor pressed. cut: the sentence as it is cut now.
const S = { text: 'shore', own: '', q: 'the shore sells seashells', T: null, walk: null, face: 'letters', view: 'learned', pick: null, editing: false, cut: [], curve: null };
const source = () => (S.text === 'own' ? S.own : TEXTS[S.text].text), M = () => S.T.merges.length, now = () => (S.walk === null ? M() : S.walk);
const learnt = {}, learn = name => (name === 'own' ? train(S.own, { max: 3000 }) : learnt[name] ??= train(TEXTS[name].text, { max: 3000 }));      // the page's own texts are learned once
const total = cut => cut.reduce((s, c) => s + c.ids.length, 0), real = list => list.filter(c => (c.text ?? c).trim()), B = t => `<b>${esc(t)}</b>`;
const N = n => n.toLocaleString('en-US'), some = (n, w) => plural(n, w).replace(String(n), N(n));                      // 11,523 in sentences
const what = list => (real(list).every(c => /[\p{L}\p{N}]/u.test(c.text ?? c)) ? 'word' : 'word or mark'), many = list => { const n = real(list).length; return what(list) === 'word' ? some(n, 'word') : `${N(n)} words and marks`; };

/* ---------- a piece on the screen ---------- */
const seen = t => t.replace(/ /g, '·').replace(/\n/g, '⏎').replace(/\t/g, '⇥');
const plain = (id, T = S.T) => { const r = readable(T.pieces[id]); return r.hex ? r.hex.replace(/ /g, ' ') : seen(r.text); };
const COL = id => (id < 256 ? '' : theme.series((id - 256) % 8));                                            // a glued piece has the same colour wherever it stands
function pieceHTML(id, { cls = '', number = false } = {}) {
  const r = readable(S.T.pieces[id]), m = id < 256 ? null : S.T.merges.findIndex(m => m.id === id), say = `piece ${id}${m === null ? ', a single byte' : `, made by merge ${m + 1}`}`;
  return `<span class="tk-p${id < 256 ? '' : ' is-glued'}${r.hex && !number ? ' is-hex' : ''}${cls}"${id < 256 ? '' : ` style="--c:${COL(id)}"`} title="${say}">${number ? id : r.hex ? r.hex : esc(seen(r.text)).replace(/[·⏎⇥]/g, x => `<i>${x}</i>`)}</span>`;
}
/** A word cut into its pieces. fresh: the piece made last; mark: a pair to underline where it stands. */
function wordHTML(ids, { fresh = null, mark = null, number = false } = {}) {
  const on = new Set(); if (mark) for (let i = 0; i < ids.length - 1; i++) if (ids[i] === mark.a && ids[i + 1] === mark.b) { on.add(i); on.add(i + 1); }
  return `<span class="tk-word">${ids.map((id, i) => pieceHTML(id, { number, cls: (id === fresh ? ' is-new' : '') + (on.has(i) ? ' is-next' : '') })).join('')}</span>`;
}

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'cut this up', value: S.q, placeholder: 'type any sentence', onInput: v => { S.q = v; story.hush(); measured(); show(); } });
ask.el.classList.add('tk-ask'); const faceHost = make('div'); ask.input.after(faceHost);
const faceSeg = ui.seg(faceHost, { options: [['letters', 'letters'], ['numbers', 'numbers']], value: S.face, onChange: v => { S.face = v; show(); } });
const pairCard = stageCard('#pairs', 'the pairs seen most often'), pairList = rankList(pairCard.body, { max: 6, onPick: id => { if (S.walk === null) return goTo(S.T.merges.findIndex(m => pairKey(m) === id) + 1); S.pick = S.pick === id ? null : id; story.hush(); transport.pause(); show(); } });
const textCard = stageCard('#text', 'the text it learns from'), textBody = textCard.body.appendChild(make('div', 'tk-text')), textFoot = textCard.body.appendChild(make('p', 'tk-foot'));
const editBtn = ui.button(ui.row(textCard.head), { label: 'edit', onClick: () => { S.editing = !S.editing; show(); } });
const viewSeg = ui.seg('#view', { options: [['learned', 'pieces learned'], ['curve', 'how short it gets']], value: S.view, onChange: v => { S.view = v; show(); } });
const learnedCard = stageCard('#learned', 'newest first'), learnedHost = document.querySelector('#learned'), plotHost = document.querySelector('#plot'), list = learnedCard.body; list.className = 'tk-list';
const story = storyCard('#story'), side = document.querySelector('#side');
const runCard = ui.card(side, 'Learn');
const transport = new Transport(runCard, { speed: 1.5, onStep: stepOnce, onReset: () => { S.walk = null; S.pick = null; story.hush(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const dial = ui.slider(runCard, { label: 'merges made', min: 0, max: 1, step: 1, value: 0, format: v => `${v} of ${S.T ? M() : 0}`, onInput: v => goTo(v) });
const textSeg = ui.seg(ui.card(side, 'What it learns from'), { options: [...Object.entries(TEXTS).map(([k, t]) => [k, t.label]), ['own', 'your own']], value: S.text, exact: true, onChange: v => { if (v === 'own') { S.own ||= source(); S.editing = true; } else S.editing = false; S.text = v; changed(); } });
let later = 0;                                                          // the pause before learning from what is being typed
/** Show the state after n merges, as if they had just been made. */
function goTo(n) { S.walk = Math.max(0, Math.min(M(), n)); S.pick = null; story.hush(); transport.pause(); transport.rearm(); show(); }

/* ---------- experiments ---------- */
function preset({ text = 'notes', q, face = 'letters', view = 'learned' }) {
  S.text = text; textSeg.set(text, true); S.editing = false; S.q = q; ask.set(q, true); S.face = face; faceSeg.set(face, true); S.view = view; viewSeg.set(view, true); changed();
}
const tell = (step, head, body) => story.say({ step, title: head, body, math: workings() });
const costIn = (T, q) => total(encode(T, q)), wordCut = w => S.cut.find(c => c.text.trim() === w), spelled = c => c.ids.map(id => plain(id)).join(' + '), said = w => S.T.chunks.filter(c => c.text.trim() === w).reduce((s, c) => s + c.n, 0);
experiments(ui.card(side, 'Try this'), [
  { title: 'Teach it 54 notes', text: 'Learn from the notes of the search pages: more words, more merges.', run: () => {
    preset({ q: SALTY, view: 'curve' }); const c = chunks(source()), whole = S.cut.filter(x => x.ids.length === 1).map(x => x.text.trim()), dear = S.cut.reduce((a, b) => (b.ids.length > a.ids.length ? b : a));
    tell('a longer text', `${N(M())} merges, ${N(S.T.pieces.length)} pieces`, `The notes hold ${many(c)}: ${N(S.T.start)} letters, spaces and marks at first, ${N(S.T.merges[M() - 1].size)} pieces at the end. In your sentence ${names(whole, 6)} ${whole.length === 1 ? 'is' : 'are'} one piece each. ${dear.ids.length > 1 ? `The costliest is ${B(dear.text.trim())}, ${dear.ids.length} pieces, because the notes say it only ${times(said(dear.text.trim()))}.` : ''}`);
  } },
  { title: 'Use a rare word', text: 'A telescope against a zebra.', run: () => {
    preset({ q: 'a telescope for a zebra' }); const [t, z] = ['telescope', 'zebra'].map(w => ({ w, c: wordCut(w).ids.length, n: said(w) })), line = x => `${B(x.w)} has ${x.w.length} letters and costs ${plural(x.c, 'piece')}: the notes ${x.n ? `say it ${times(x.n)}` : 'never say it'}.`;
    tell('the 54 notes', `Length is not what you pay for`, `${line(t)} ${line(z)} What counts is how often the tokenizer saw a word while learning. A typo is a rare word too: try <b>telesocpe</b>.`);
  } },
  { title: 'Write it in capitals', text: 'The sentence about the salty sea, shouted.', run: () => {
    preset({ q: SALTY.toUpperCase() }); const low = costIn(S.T, SALTY), up = total(S.cut);
    tell('the method fails', `From ${low} pieces to ${up}`, `The words are the same, but to the tokenizer s and S are two different letters, and the notes hardly ever put capitals side by side. The numbers differ too, so a model has to learn separately that both spellings mean the same.`);
  } },
  { title: 'Say it in Hindi', text: `Hindi for "${RIVER.en}"`, run: () => {
    preset({ q: RIVER.hi }); const en = costIn(S.T, RIVER.en), hi = total(S.cut), glued = S.cut.some(c => c.ids.some(id => id >= 256));
    tell('the 54 notes', `${en} pieces in English, ${hi} in Hindi`, `Both say the same. Each letter and sign of Hindi is stored as three bytes, and the notes are all in English, so ${glued ? 'little' : 'none of it'} was ever glued. You see the codes of the bytes, because a third of a letter cannot be written. Paid by the piece, this message costs <b>${f2(hi / en)}</b> times as much.`);
  } },
  { title: 'Now teach it Hindi', text: 'The same sentence, after learning from a few lines of Hindi.', run: () => {
    preset({ text: 'hindi', q: RIVER.hi }); const was = costIn(learn('notes'), RIVER.hi), en = encode(S.T, RIVER.en), bare = en.every(c => c.ids.every(id => id < 256));
    tell('a little Hindi', `From ${was} pieces to ${total(S.cut)}`, `A text of ${many(chunks(source()))} was enough to bring it down. The English sentence now takes ${total(en)}${bare ? ', every letter on its own' : ''}. Neither language is harder to cut: a tokenizer is cheap for what it was taught and costly for the rest.`);
  } },
  { title: 'Count the letters', text: 'Ask how many e are in "between", and look at what the model gets.', run: () => {
    preset({ q: 'how many letters e are in between', face: 'numbers' }); const c = wordCut('between'), one = c.ids.length === 1;
    tell('the method fails', `All the model gets: ${total(S.cut)} numbers`, `The word "between" ${one ? `is one piece, number ${B(String(c.ids[0]))}` : `is ${c.ids.length} pieces`}. It has ${'between'.split('e').length - 1} e’s, and nothing in ${one ? 'that number' : 'those numbers'} says so. A model can only know it from other texts that tell how the word is spelt. That is why counting letters is hard for it. Press <b>letters</b> to see the pieces again.`);
  } },
], { state: S, keep: ['text', 'own', 'q', 'face', 'view', 'pick', 'walk'], redraw: ({ walk: w, pick: p }) => {
  textSeg.set(S.text, true); S.editing = false; ask.set(S.q, true); faceSeg.set(S.face, true); viewSeg.set(S.view, true); changed(); if (w !== null) goTo(w); S.pick = p; show();
} });
const read = ui.readout(ui.card(side, 'Right now'), [['known', 'pieces known'], ['text', 'the text'], ['mine', 'your sentence'], ['per', 'pieces per word']]);

/* ---------- how short it gets ---------- */
const plot = new Plot('#plot', { avoid: true, x: [0, 1], y: [0, 5], pad: [14, 16, 42, 54], xLabel: 'merges made', yLabel: 'pieces for each word or mark', draw(p) { if (S.T && S.curve) drawCurve(p); } });
const COLS = { text: () => theme.series(0), mine: () => theme.series(1) };
function drawCurve(p) {
  const m = M(), n = now(), ink = theme.c('--ink'), muted = theme.c('--ink-muted'), C = S.curve;
  p.line(0, 1, p.view.x[1], 1, { color: muted, width: 1.25, dash: [5, 4] }); p.text(0, 1, 'one piece for every word', { dx: 8, dy: 12, size: 12, color: muted, avoid: true });
  p.line(n, 0, n, p.view.y[1], { color: theme.c('--gilt-ink'), width: 1.25 });
  for (const k of ['text', 'mine']) if (C[k].length) p.path(C[k].map((y, x) => [x, y]), { color: COLS[k](), width: 2.25 });
  for (const [k, name] of [['mine', 'your sentence'], ['text', 'the text it learns from']]) if (C[k].length) { const x = Math.round(m * (k === 'mine' ? 0.42 : 0.2)); p.text(x, C[k][x], name, { dx: 8, dy: C.mine[x] >= C.text[x] === (k === 'mine') ? -13 : 14, size: 12.5, bg: true }); }
  for (const k of ['text', 'mine']) if (C[k].length) p.dot(n, C[k][n], { r: 7, color: COLS[k](), ringColor: ink });
}
const nearest = at => Math.max(0, Math.min(M(), Math.round(at.x)));
plot.on('move', at => { const n = nearest(at), C = S.curve; if (C.text.length) plot.tip(`after ${plural(n, 'merge')}\nthe text: ${f2(C.text[n])}\nyour sentence: ${C.mine.length ? f2(C.mine[n]) : '—'}`, n, Math.min(plot.view.y[1], Math.max(C.text[n], C.mine[n] ?? 0))); });
plot.on('leave', () => plot.tip(null)); plot.on('click', at => goTo(nearest(at)));
plot.draggable(() => (S.curve ? ['text', 'mine'].filter(k => S.curve[k].length).map(k => ({ x: now(), y: S.curve[k][now()] })) : []), { onDrag(pt, i, at) { plot.tip(null); goTo(nearest(at)); } });
plotKeys(plot, { label: 'the curve: how many merges are made', turn: (dx, dy, far) => goTo(now() + (dx || dy) * (far ? 10 : 1)), spot: () => (S.curve && S.curve.text.length ? plot.px(now(), S.curve.text[now()]) : null), name: () => `${plural(now(), 'merge')} made` });

/* ---------- learning, step by step ---------- */
function stepOnce() {
  if (S.walk === null) S.walk = 0; else if (S.walk < M()) S.walk++;
  S.pick = null; story.hush(); transport.speed = Math.min(60, 1.5 * 1.1 ** S.walk);                              // slow at first, then faster and faster
  if (transport.running && transport.speed > 15) soon(); else show();
  return S.walk >= M();
}
let waiting = false; function soon() { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; show(); }); } }        // at speed, draw once a frame

/* ---------- drawing the page ---------- */
// The text changed: learn again, and show the finished result.
function changed() { S.T = learn(S.text); S.walk = null; S.pick = null; dial.input.max = Math.max(1, M()); dial.input.disabled = !M(); story.hush(); transport.pause(); transport.rearm(); measured(); show(); }
/** Pieces for each word after every number of merges, for the text and for the sentence. */
function measured() {
  const w = real(chunks(source())).length, q = real(chunks(S.q)).length;
  S.curve = { text: w ? [S.T.start, ...S.T.merges.map(m => m.size)].map(v => v / w) : [], mine: q ? sizes(S.T, S.q).map(v => v / q) : [] };
}
/** Write a panel only when it changed: the text and the list of pieces stay as they are while a sentence is typed. */
const put = (el, html) => { if (el.was !== html) { el.was = html; el.innerHTML = html; } };
const pairKey = p => p.a * 4194304 + p.b, pairOf = k => ({ a: Math.floor(k / 4194304), b: k % 4194304 });
function show() {
  const T = S.T, n = now(), m = n ? T.merges[n - 1] : null, fresh = S.walk === null || !m ? null : m.id, all = chunks(source()), SHOWN = 120;
  S.cut = encode(T, S.q, n);
  const top = pairsAfter(T, n).filter(p => p.n > 1), next = top[0] || null, mark = S.pick !== null ? pairOf(S.pick) : S.walk === null ? null : next;
  // while learning: the pairs standing there now, the next to be glued on top; when it is finished: the merges it made first
  const done = S.walk === null && M() > 0; pairCard.title(done ? 'the first merges it made' : 'the pairs seen most often');
  pairList.set((done ? T.merges.slice(0, 6) : top).map((p, i) => ({ id: pairKey(p), title: `${plain(p.a)}  +  ${plain(p.b)}`, text: String(p.n), parts: [{ value: p.n, color: theme.c(i && !done ? '--ink-faint' : '--gilt') }] })), { picked: S.pick ?? (next && pairKey(next)), empty: all.length ? 'No pair is left that stands together twice, so it stops here.' : 'Give it a text to learn from.' });
  ask.chips.innerHTML = S.cut.length ? S.cut.map(c => wordHTML(c.ids, { fresh, mark, number: S.face === 'numbers' })).join('') + `<span class="tk-sum">${plural(total(S.cut), 'piece')} for ${many(S.cut)}</span>` : 'Type a sentence to see it cut.';
  // the text in its pieces, or the box to write it in
  editBtn.textContent = S.editing ? 'done' : 'edit';
  if (S.editing) { if (!textBody.querySelector('textarea')) { textBody.innerHTML = ''; textBody.was = null; const t = make('textarea', 'aie-edit'); t.value = source(); t.maxLength = 20000; t.setAttribute('aria-label', 'the text it learns from'); t.addEventListener('input', () => { S.text = 'own'; S.own = t.value; textSeg.set('own', true); clearTimeout(later); later = setTimeout(changed, 160); }); textBody.appendChild(t); t.focus({ preventScroll: true }); } }
  else { const state = after(T, n), at = T.place ??= new Map(T.chunks.map((c, i) => [c.text, i])); put(textBody, all.slice(0, SHOWN).map(c => wordHTML(state[at.get(c)], { fresh, mark })).join('')); }
  textFoot.textContent = `${many(all)}${all.length > SHOWN && !S.editing ? `, the first ${SHOWN} shown` : ''}. ${n ? `${N(T.start)} pieces at first, ${N(m.size)} now.` : `${N(T.start)} pieces.`}`;
  // the pieces learned so far, newest first, or the curve
  learnedHost.hidden = S.view !== 'learned'; plotHost.hidden = S.view !== 'curve';
  if (S.view === 'learned') { const MANY = 90; put(list, n ? T.merges.slice(Math.max(0, n - MANY), n).reverse().map(x => `<span title="${esc(plain(x.a))} + ${esc(plain(x.b))}">${pieceHTML(x.id, { cls: x.id === fresh ? ' is-new' : '' })}${x.id}</span>`).join('') + (n > MANY ? `<span>and ${n - MANY} more</span>` : '') : '<span>Nothing yet: only the 256 single bytes, numbers 0 to 255.</span>'); }
  else { const C = S.curve; plot.setView({ x: [0, Math.max(1, M()) * 1.03], y: [0, 1.12 * Math.max(1, C.text[0] ?? 0, C.mine[0] ?? 0)] }); }
  dial.set(n, true); const q = real(S.cut).length;
  read.set('known', N(n ? Math.max(...T.merges.slice(0, n).map(x => x.id)) + 1 : 256)); read.set('text', some(n ? m.size : T.start, 'piece')); read.set('mine', plural(total(S.cut), 'piece')); read.set('per', q ? f2(total(S.cut) / q) : '—', true);
  runHint.innerHTML = S.walk === null ? 'Start here. Learning is finished; press <b>step</b> to begin again from single letters and make one merge at a time.'
    : n < M() ? 'Press <b>step</b> for the next merge, <b>run</b> to watch, or drag the slider.' : 'That was the last merge. Press <b>reset</b>, type another sentence, or try an experiment below.';
  story.show(words(n, m, next));
}
theme.onChange(() => show());

/* ---------- the story: what was glued, and what your sentence costs now ---------- */
const cutShort = (t, n) => (Array.from(t).length > n ? Array.from(t).slice(0, n - 1).join('') + '…' : t);
/** Your sentence word by word: its pieces, and how many. The costliest four when there are many words. */
function workings() {
  const w = real(S.cut), few = w.length > 5 ? [...w].sort((a, b) => b.ids.length - a.ids.length).slice(0, 4) : w, k = total(S.cut); if (!w.length) return '';
  const wide = Math.min(12, Math.max(...few.map(c => c.text.trim().length)));
  return few.map(c => { const t = cutShort(c.text.trim(), 12), codes = c.ids.length > 1 && c.ids.every(id => id === 220 || (id < 256 && readable(S.T.pieces[id]).hex));       // 220: a space
    return `${esc(t)}${' '.repeat(Math.max(0, wide - t.length))}  ${codes ? 'single bytes' : esc(cutShort(c.ids.map(id => plain(id)).join(' '), 33))} → ${c.ids.length}`; }).join('\n')
    + `${few.length < w.length ? `\n… and ${w.length - few.length} more` : ''}\n${plural(k, 'piece')} ÷ ${many(S.cut)} = <em>${+(k / w.length).toFixed(3)}</em>`;
}
function words(n, m, next) {
  const T = S.T, all = chunks(source()), mine = S.curve.mine.length > 0, P = id => B(plain(id)), marks = 'letters, spaces and marks';
  if (!all.length) return { step: 'waiting', title: 'Nothing to learn from', body: 'Press <b>edit</b> and type a text, or choose one on the right.' };
  if (S.pick !== null) {
    const p = pairOf(S.pick), seenNow = pairsAfter(T, n).find(x => x.a === p.a && x.b === p.b)?.n ?? 0, k = T.merges.findIndex((x, i) => i >= n && x.a === p.a && x.b === p.b);
    return { step: 'a pair', title: `${esc(plain(p.a))} + ${esc(plain(p.b))}: together ${times(seenNow)}`, body: `It is underlined in the text. ${k >= 0 ? (k === n ? 'It is seen most often, so it is glued next.' : `It is glued in merge ${k + 1}; ${k - n === 1 ? 'one pair comes' : `${k - n} pairs come`} before it.`) : 'It is never glued: other merges use up its letters first, until it no longer stands together twice.'} Press <b>step</b> to go on.` };
  }
  if (S.walk === null) {
    if (!mine) return { step: 'waiting', title: 'Type a sentence', body: `${plural(M(), 'merge')} learned. Type something above to see it cut into pieces.` };
    const w = real(S.cut), known = [...new Set(w.filter(c => c.ids.length === 1 && c.text.trim().length > 1).map(c => c.text.trim()))], dear = w.reduce((a, b) => (b.ids.length > a.ids.length ? b : a)), t = dear.text.trim(), k = said(t);
    return { step: 'learned', title: `Your sentence: ${plural(total(S.cut), 'piece')} for ${many(S.cut)}`, body: `${some(M(), 'merge')} were learned from the text above. ${known.length ? `${names(known, 4)} ${known.length === 1 ? 'was glued into one piece' : 'were each glued into one piece'}, because the text says ${known.length === 1 ? 'it' : 'them'} often. ` : ''}${dear.ids.length > 1 ? `${B(t)} ${k ? `comes ${times(k)}` : 'is not in the text'}, so it is put together from ${dear.ids.length} pieces. ` : ''}Press <b>step</b> to watch the pieces being learned.`, math: workings() };
  }
  const level = next ? pairsAfter(T, n).filter(p => p.n === next.n).length : 0, nextLine = next ? `next      ${esc(plain(next.a))} + ${esc(plain(next.b))}, ${next.n} times` : 'next      no pair stands together twice: finished';
  const q0 = mine ? Math.round(S.curve.mine[Math.max(0, n - 1)] * real(S.cut).length) : 0, q1 = total(S.cut);
  if (!n) return { step: 'the start', title: 'Cut everything into single letters', body: `Before it learns anything, all ${marks} are pieces of their own${T.start === source().length ? '' : ' (some letters take several bytes, and each byte is a piece)'}. ${next ? `Now look for the two neighbours that stand together most often: ${P(next.a)} and ${P(next.b)}, ${times(next.n)}${level > 1 ? `, as often as ${level - 1 === 1 ? 'one other pair' : `${level - 1} other pairs`}` : ''}. They are underlined in the text.` : ''}`, math: `text      ${T.start} pieces\n${mine ? `sentence  ${q1} pieces\n` : ''}${nextLine}` };
  const before = n > 1 ? T.merges[n - 2].size : T.start, less = before - m.size, text = readable(T.pieces[m.id]).text, whole = text !== undefined && text.trim().length > 1 && T.chunks.some(c => c.text === text);
  return { step: `merge ${n} of ${M()}`, title: `Glue ${esc(plain(m.a))} and ${esc(plain(m.b))}`,
    body: `They stood side by side <b>${times(m.n)}</b>, ${m.level ? `as often as ${m.level === 1 ? 'one other pair' : `${m.level} other pairs`}; of level pairs the one with the lower numbers goes first` : 'more often than any other pair'}. From now on they are one piece, ${P(m.id)}, number ${m.id}.${whole ? ` That is the whole word ${B(text.trim())}.` : ''}${less !== m.n ? ` Some of those places overlap, so ${less} could be glued.` : ''} ${!mine ? '' : q0 === q1 ? 'Your sentence does not have the pair.' : `Your sentence has it ${times(q0 - q1)}.`}`,
    math: `text      ${before} − ${less} = ${m.size} pieces\n${mine ? `sentence  ${q0} − ${q0 - q1} = ${q1} pieces\n` : ''}${nextLine}` };
}

/* ---------- start ---------- */
changed();
window.__aie = { S, plot, now };                    // for the page test
