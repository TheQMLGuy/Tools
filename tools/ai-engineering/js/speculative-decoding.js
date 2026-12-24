// A small model guesses a few words ahead, the large one checks them all in one run, and a rule decides which stay (speculate.js, checked against
// exact fractions and plain enumeration in qa/aie). Both are the counting model of ngram.js, with little memory and with more. Every draw comes from
// seeded numbers, and every number named in a sentence is read from the rounds and lists on screen.
import { Plot, Transport, ui, theme, rng, esc, alpha } from '../../../lab/lab.js';
import { HARBOUR } from './harbour.js';
import { wordsOf, split, learn, spell, isMark } from './ngram.js';
import { reader, agree, leftOver, together, judged, rounds, exact, time } from './speculate.js';
import { askBox, stageCard, storyCard, experiments, make, f3, plural, fillIn, plotKeys, wordKeys } from './aie.js';

const M = learn(split(HARBOUR)[0]), LARGE = 3, LONG = 24, MOST = 12, ROWS = 8, TEXTS = 7, RUNS = 500, ENOUGH = 10000, MEASURED = 5000, OPEN = 'The old man gives the', SEED = 143;
const large = reader(M, LARGE), smalls = [0, 1, 2].map(m => reader(M, m));
// start: the words given. k: how many are guessed. mem: how many words back the small model sees. cost: a guess, as a part of a run of the large model. view: the text or
// the chances. rule: where a replacement comes from. walk: null = finished, a number = how many events of the text have happened (ended: it was watched to the end). look: an event pressed in the text.
// tally: how often each text of two words came. measured: per small model, a long text's judgements, for the curve.
const S = { start: OPEN, k: 4, mem: 1, cost: 0.1, view: 'write', rule: 'left', walk: null, look: null, seed: SEED, ended: false, out: null, events: [], runs: 0, tally: new Map(), exact: null, measured: [null, null, null] };
const N = n => n.toLocaleString('en-US'), tidy = v => Number(v.toPrecision(10)), B = t => `<b>${esc(t)}</b>`, up = t => t.charAt(0).toUpperCase() + t.slice(1);
const pc = p => { const v = tidy(100 * p); return p === 0 ? '0%' : v < 0.1 ? '<0.1%' : v.toFixed(1) + '%'; }, share = v => `${Math.round(tidy(100 * v))}%`, f1 = v => tidy(v).toFixed(1), f2 = v => tidy(v).toFixed(2);
const MARKS = { '.': 'full stop', ',': 'comma', '?': 'question mark', '!': 'exclamation mark', ':': 'colon', ';': 'semicolon' }, faceOf = w => MARKS[w] ?? M.face.get(w) ?? w, q = w => `“${faceOf(w)}”`, Q = w => B(q(w));
const quote = ws => (ws.length === 1 ? q(ws[0]) : `“${ws.map(w => (isMark(w) ? w : faceOf(w))).join(' ').replace(/ (?=[.,!?;:])/g, '')}”`), start = () => wordsOf(S.start), small = () => smalls[S.mem];
const BACK = ['no word at all', 'one word back', 'two words back'], LARGEC = () => theme.series(0), SMALLC = () => theme.series(1);

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'begin with', value: S.start, placeholder: 'type a few words', onInput: v => { S.start = v; fresh(); } });
ask.chips.innerHTML = '<span>or try</span>' + ['Every morning the old man', 'The girl', 'In the evening the', 'There is'].map(t => `<button type="button" class="aie-chip">${t}</button>`).join(''); ask.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.start = b.textContent; ask.set(S.start, true); fresh(); } });
const listCard = stageCard('#list', 'the next word, by both'), panelCard = stageCard('#panel', ''), panel = panelCard.body; panel.className = 'sp-panel'; panelCard.head.firstChild.remove();
const viewSeg = ui.seg(panelCard.head, { options: [['write', 'write a text'], ['same', 'the same chances?']], value: S.view, onChange: v => { S.view = v; S.walk = null; touched(); show(); } });
const againHost = ui.row(panelCard.head), againBtn = ui.button(againHost, { label: 'other numbers', title: 'another text', onClick: () => { S.seed++; S.walk = null; touched(); write(); show(); } });
const ruleHost = panelCard.head.appendChild(make('div')), ruleSeg = ui.seg(ruleHost, { options: [['left', 'the rule'], ['whole', 'a shortcut']], value: S.rule, onChange: v => { S.rule = v; touched(); forget(); show(); } });
const story = storyCard('#story'), side = document.querySelector('#side'), dialCard = ui.card(side, 'The guesser');
const kDial = ui.slider(dialCard, { label: 'words guessed ahead', min: 1, max: MOST, step: 1, value: S.k, format: v => String(v), onInput: v => { S.k = v; turned(); } });
const memSeg = ui.seg(dialCard, { label: 'the small model looks back', options: [[0, 'not at all'], [1, 'one word'], [2, 'two']], value: S.mem, onChange: v => { S.mem = v; turned(); } });
const costDial = ui.slider(dialCard, { label: 'one guess costs', min: 0, max: 100, step: 5, value: 100 * S.cost, format: v => `${v}% of a large run`, onInput: v => { S.cost = v / 100; story.hush(); show(); } });
const dialHint = dialCard.appendChild(make('div', 'lab-field-hint'));
const runCard = ui.card(side, 'Watch it'), transport = new Transport(runCard, { speed: 1.6, onStep: stepOnce, onReset: () => { S.walk = null; touched(); if (S.view === 'same') forget(); show(); } }), runHint = runCard.appendChild(make('div', 'lab-field-hint'));
function touched() { S.look = null; S.ended = false; story.hush(); transport.pause(); transport.rearm(); }
function fresh() { S.walk = null; touched(); write(); forget(); S.exact = null; show(); }
function turned() { S.walk = null; touched(); write(); forget(); show(); }

/* ---------- the text, and the events that made it ---------- */
function write() {
  S.out = together(small(), large, start(), LONG, S.k, rng(1000 * S.seed + 7)); S.events = [];
  S.out.rounds.forEach((r, i) => { S.events.push({ r: i, what: 'guess' }); for (let j = 0; j < r.used; j++) S.events.push({ r: i, what: 'check', j }); S.events.push({ r: i, what: 'add' }); });
}
/** What has happened up to now: whole rounds, words written, guesses made, runs of the large model. */
function sofar(n = S.walk ?? S.events.length) {
  let words = 0, guessed = 0, runs = 0, kept = 0, judged = 0; for (const e of S.events.slice(0, n)) { const r = S.out.rounds[e.r]; if (e.what === 'guess') guessed += S.k; else if (e.what === 'check') { if (!e.j) runs++; judged++; if (r.guesses[e.j].ok) { words++; kept++; } } else words++; }
  return { words, guessed, runs, kept, judged, time: time(runs, guessed, S.cost) };
}
/** The place an event is about: the words before it, and what both models say there. */
function place(e) { const r = S.out.rounds[e.r], n = e.what === 'guess' ? 0 : e.what === 'check' ? e.j : r.words.length - 1, before = [...r.before, ...r.words.slice(0, n)]; return { r, before, P: large(before), Q: small()(before) }; }

/* ---------- does it pay? one long text for each small model, judged word by word and remembered; it serves for every k ---------- */
/** What k guesses ahead come to in the long text: { words, runs, guessed }. */
function long(m, k) { if (!S.measured[m]) S.measured[m] = judged(smalls[m], large, ['the', 'old', 'man'], MEASURED, rng(31 + m)).ok; return rounds(S.measured[m], k); }
function measure() { const m = [0, 1, 2].find(m => !S.measured[m]); if (m === undefined) return; setTimeout(() => { long(m, 1); show(); measure(); }, 60); }
const speed = o => o.words / time(o.runs, o.guessed, S.cost), curveOf = m => (S.measured[m] ? [[0, 1], ...Array.from({ length: MOST }, (_, i) => [i + 1, speed(long(m, i + 1))])] : [[0, 1]]);
const curve = new Plot('#curve', { x: [0, MOST + 0.3], y: [0, 3], pad: [30, 14, 42, 34], title: 'times as fast as the large model alone', xLabel: 'words guessed ahead', draw(p) {
  p.line(0, 1, MOST + 0.3, 1, { color: theme.c('--ink-muted'), width: 1.5, dash: [5, 4] }); p.text(MOST, 1, 'alone', { align: 'right', dy: 10, color: theme.c('--ink-muted'), bg: true, avoid: true });
  const names = []; for (const m of [0, 1, 2]) if (m !== S.mem) { const c = curveOf(m); if (c.length > MOST) { p.path(c, { color: theme.c('--ink-faint'), width: 1.5 }); names.push([c[MOST - 1], BACK[m]]); } }
  const c = curveOf(S.mem); if (c.length <= MOST) return p.text(MOST / 2, 0.5 * p.view.y[1], 'measuring …', { align: 'center', color: theme.c('--ink-muted') });
  p.path(c, { color: SMALLC(), width: 3 }); p.dot(S.k, c[S.k][1], { r: 7, color: SMALLC(), ringColor: theme.c('--ink') }); p.text(S.k, c[S.k][1], f1(c[S.k][1]), { dy: -16, align: 'center', bg: true, weight: 700, avoid: true });
  names.push([c[MOST - 1], BACK[S.mem]]); names.sort((a, b) => b[0][1] - a[0][1]).forEach(([[x, y], t]) => p.text(x, y, t, { align: 'right', dy: -10, dx: 6, size: 11.5, bg: true, avoid: true, color: t === BACK[S.mem] ? theme.c('--ink') : theme.c('--ink-muted') }));
} });
const toK = at => Math.max(1, Math.min(MOST, Math.round(at.x))), setK = k => { if (k !== S.k) { S.k = k; kDial.set(k, true); turned(); } };
curve.on('move', at => { const k = toK(at), o = long(S.mem, k); curve.tip(`${k} ahead: ${f2(speed(o))} times\n${f2(o.words / o.runs)} words a run`, k, at.y); }).on('leave', () => curve.tip(null)).on('click', at => setK(toK(at)));
plotKeys(curve, { label: 'the curve: words guessed ahead', turn: (dx, dy) => setK(Math.max(1, Math.min(MOST, S.k + (dx || dy)))), spot: () => [curve.px(S.k, 0)[0], curve.h / 2, 12], name: () => `${plural(S.k, 'word')} ahead` });

/* ---------- the list: both models at one place; rows made once, then only filled ---------- */
listCard.body.innerHTML = '<div class="sp-heads"><span></span><span></span><span>small</span><span>large</span></div>';
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; }, put = (e, html) => { if (e.was !== html) { e.was = html; e.innerHTML = html; } };
const rows = Array.from({ length: ROWS + 1 }, () => { const r = make('div', 'sp-row', '<em></em><u><i class="is-small"></i><i class="is-large"></i></u><s></s><s></s>'); listCard.body.appendChild(r); return r; }), foot = listCard.body.appendChild(make('p', 'sp-foot'));
function drawList(e) {
  const { before, P, Q, r } = place(e), all = P.list.map(g => ({ w: g.w, p: g.p, q: Q.at.get(g.w) || 0 })).sort((a, b) => Math.max(b.p, b.q) - Math.max(a.p, a.q) || b.p - a.p), few = all.slice(0, ROWS), rest = all.slice(ROWS), sum = k => rest.reduce((s, g) => s + g[k], 0), live = S.view === 'write' && (S.walk !== null || S.look !== null), g = live && e.what !== 'add' ? r.guesses[e.j ?? 0].w : null, add = live && e.what === 'add' ? r.extra.w : null, most = Math.max(...few.map(g => Math.max(g.p, g.q)), sum('p'), sum('q'));
  listCard.title(before.length ? `after ${quote(before.slice(-LARGE))}` : 'for a first word');
  rows.forEach((el, i) => { const o = i < ROWS ? few[i] : { w: null, p: sum('p'), q: sum('q') }, [em, u, a, b] = el.children, hidden = w => w !== null && i === ROWS && rest.some(x => x.w === w), here = w => w !== null && (o.w === w || hidden(w)); text(em, o.w === null ? (hidden(g ?? add) ? `${faceOf(g ?? add)}, and ${rest.length - 1}` : `${rest.length} others`) : faceOf(o.w)); text(a, pc(o.q)); text(b, pc(o.p)); u.children[0].style.width = 100 * o.q / most + '%'; u.children[1].style.width = 100 * o.p / most + '%'; const cls = `sp-row${here(g) ? (e.what === 'check' && !r.guesses[e.j].ok ? ' is-no' : ' is-guess') : here(add) ? ' is-add' : ''}`; if (el.className !== cls) el.className = cls; });
  text(foot, `They agree on ${share(agree(P, Q))} of the chance: so often a guess stays here.`);
}

/* ---------- the text with its history, and the time it took ---------- */
const textHost = make('div', 'sp-text'), raceHost = make('div', 'sp-race', '<b>alone</b><div><i></i><span></span></div><b>together</b><div><i></i><span></span></div><p>time: a blue block is a run of the large model, an orange line a guess</p>'), key = make('div', 'sp-key', '<span><u class="is-kept">guess that stayed</u></span><span><u class="is-gone">guess refused</u></span><span><u class="is-own">put by the large model</u></span>'), table = make('div', 'sp-table'); panel.append(key, textHost, raceHost, table);
/** Two bars on one scale. Every round looks the same, so a bar is one tile (its guesses, then the run of the large model), repeated and cut where the time stands now. */
function drawRace() {
  const end = sofar(S.events.length), now = sofar(), most = Math.max(end.words, end.time), one = 1 + S.k * S.cost, at = (a, b, color) => `${color} ${(100 * a / one).toFixed(2)}% ${(100 * b / one).toFixed(2)}%`, stops = Array.from({ length: S.cost ? S.k : 0 }, (_, i) => `${at(i * S.cost, (i + 0.72) * S.cost, 'var(--s2)')}, ${at((i + 0.72) * S.cost, (i + 1) * S.cost, 'transparent')}`), run = `${at(S.k * S.cost, one - 0.07, 'var(--s1)')}, ${at(one - 0.07, one, 'transparent')}`;
  const bar = (row, total, tile, image) => { const [i, n] = row.children; i.style.flexBasis = `calc(${(total / most).toFixed(5)} * (100% - 44px))`; i.style.backgroundImage = `linear-gradient(90deg, ${image})`; i.style.backgroundSize = total ? `${(100 * tile / total).toFixed(3)}% 100%` : '0 0'; text(n, f1(total)); };
  bar(raceHost.children[1], now.words, 1, 'var(--s1) 0% 93%, transparent 93% 100%'); bar(raceHost.children[3], now.time, one, [...stops, run].join(', '));
}
/** The text in stretches: given, guesses that stayed, the guess that was refused, the large model's own word, and guesses still to be judged. */
function drawText() {
  const done = S.walk ?? S.events.length, bits = [], s0 = start(); s0.forEach(w => bits.push([w, 'given', null])); const flow = s0.slice();
  S.events.slice(0, done).forEach((e, i) => { const r = S.out.rounds[e.r];
    if (e.what === 'guess') { const later = S.events.slice(i + 1, done).filter(x => x.r === e.r); if (!later.some(x => x.what === 'add')) r.guesses.forEach((g, j) => { if (!later.some(x => x.j === j)) bits.push([g.w, 'wait', i, e.r, j]); }); }
    else if (e.what === 'check') { const g = r.guesses[e.j], at = bits.findIndex(b => b[1] === 'wait'); bits.splice(at < 0 ? bits.length : at, 0, [g.w, g.ok ? 'kept' : 'gone', i]); if (g.ok) flow.push(g.w); }
    else { bits.push([r.extra.w, 'own', i]); flow.push(r.extra.w); } });
  const real = bits.filter(b => b[1] !== 'gone' && b[1] !== 'wait'), faces = spell(M, real.map(b => b[0])); real.forEach((b, i) => { b.face = faces[i]; });
  put(textHost, bits.map(b => { const t = b.face ?? (isMark(b[0]) ? b[0] : ' ' + (M.face.get(b[0]) ?? b[0])), lead = t.startsWith(' ') || b[1] === 'gone' ? ' ' : '', on = b[2] !== null && (S.look ?? (S.walk === null ? -1 : S.walk - 1)) === b[2] && b[1] !== 'wait'; return `${lead}<u class="is-${b[1]}${on ? ' is-on' : ''}"${b[2] === null ? '' : ` data-e="${b[2]}"`}>${esc(t.trim())}</u>`; }).join(''));
}
textHost.addEventListener('click', e => { const u = e.target.closest('[data-e]'); if (!u || u.classList.contains('is-wait')) return; const i = +u.dataset.e; story.hush(); transport.pause(); S.look = S.look === i ? null : i; show(); });
wordKeys(textHost, 'the words of the text, and the guesses', '[data-e]:not(.is-wait)');

/* ---------- the same chances? two words, thousands of times ---------- */
function forget() { S.runs = 0; S.tally = new Map(); }
/** n more texts of two words, by the rule that is set. */
function tryOut(n) { const s = start(), r = rng(50000 + S.runs + 7 * S.k + S.mem); for (let i = 0; i < n; i++) { const t = together(small(), large, s, 2, S.k, r, S.rule).words.slice(0, 2).join(' '); S.tally.set(t, (S.tally.get(t) || 0) + 1); } S.runs += n; }
function likely() {
  const s = start(), id = s.slice(-LARGE).join(' ') + '|' + S.mem; if (S.exact?.id !== id) { const P = exact(large, s, 2), Q = exact(small(), s, 2), list = [...P].map(([t, p]) => ({ t, p, q: Q.get(t) || 0 })).sort((a, b) => b.p - a.p); S.exact = { id, list, few: list.slice(0, TEXTS) }; } const n = t => S.tally.get(t) || 0, few = S.exact.few.map(x => ({ ...x, n: n(x.t) }));
  const left = { t: null, p: 1 - few.reduce((a, x) => a + x.p, 0), q: 1 - few.reduce((a, x) => a + x.q, 0), n: S.runs - few.reduce((a, x) => a + x.n, 0) }; return [...few, left].map(x => ({ ...x, off: S.runs ? (x.n - S.runs * x.p) / Math.sqrt(S.runs * x.p * (1 - x.p)) : 0 }));
}
table.innerHTML = '<div class="sp-heads is-texts"><span>the next two words</span><span></span><span>large, alone</span><span>together</span></div>'; const lines = Array.from({ length: TEXTS + 1 }, () => { const r = make('div', 'sp-row is-text', '<em></em><u><i class="is-exact"></i><i class="is-seen"></i><i class="is-tick"></i></u><s></s><s></s>'); table.appendChild(r); return r; }), tableFoot = table.appendChild(make('p', 'sp-foot'));
function drawTable() {
  const L = likely(), most = Math.max(...L.map(x => Math.max(x.p, x.q, S.runs ? x.n / S.runs : 0))); S.rows = L; lines.forEach((el, i) => { const x = L[i], [em, u, a, b] = el.children; text(em, x.t === null ? 'all others' : quote(x.t.split(' ')).slice(1, -1)); text(a, pc(x.p)); text(b, S.runs ? pc(x.n / S.runs) : '—'); u.children[0].style.width = 100 * x.p / most + '%'; u.children[1].style.width = (S.runs ? 100 * x.n / S.runs / most : 0) + '%'; u.children[2].style.left = 100 * x.q / most + '%'; });
  put(tableFoot, `${S.runs ? `${N(S.runs)} texts written.` : 'Nothing written yet.'} Outline: the large model alone, worked out exactly. Blue: written together. <span class="sp-tick"></span> the small model alone.`);
}

/* ---------- experiments ---------- */
function preset({ start: s = OPEN, k = 4, mem = 1, cost = 0.1, view = 'write', rule = 'left', seed = SEED }) { Object.assign(S, { start: s, k, mem, cost, view, rule, seed, walk: null }); ask.set(s, true); kDial.set(k, true); memSeg.set(mem, true); costDial.set(100 * cost, true); viewSeg.set(view, true); ruleSeg.set(rule, true); S.exact = null; touched(); write(); forget(); show(); }
const tell = (step, title, body, math) => { story.say({ step, title, body, math: math ?? '' }); };
const price = o => `${N(o.words)} words ÷ (${N(o.runs)} runs + ${N(o.guessed)} × ${f2(S.cost)}) = <em>${f2(speed(o))}</em>`;
experiments(ui.card(side, 'Try this'), [
  { title: 'Watch a refusal', text: 'What the large model puts in its place.', run: () => { preset({}); S.walk = S.events.findIndex(e => e.what === 'add' && S.out.rounds[e.r].extra.why === 'refused') + 1; show(); } },
  { title: 'Is it really the same?', text: `${N(ENOUGH)} texts of two words, against the exact chances.`, run: () => {
    preset({ view: 'same' }); while (S.runs < ENOUGH) tryOut(RUNS); show(); tell(`${N(S.runs)} texts`, 'Nobody could tell them apart', `${sameWords()} The small model alone would write quite different things (the orange marks). It only makes guesses, and what it gets wrong is made good by the replacements: see the sum for ${Q(first().w)}. Now press <b>a shortcut</b>.`, proof());
  } },
  { title: 'Take a shortcut', text: 'Draw the replacement from the whole list.', run: () => {
    preset({ view: 'same', rule: 'whole' }); while (S.runs < ENOUGH) tryOut(RUNS); show(); const w = [...S.rows].sort((a, b) => Math.abs(b.off) - Math.abs(a.off))[0];
    tell('a shortcut', 'Now it is another writer', `It sounds harmless: after a refusal, simply draw from the large model’s whole list. But the guesses that stay lean towards what the small model likes, and only the leftover makes up for that. Without it ${w.t === null ? 'all other texts together' : B(quote(w.t.split(' ')))}, which should come about ${N(Math.round(S.runs * w.p))} times, came ${N(w.n)} times: ${Math.round(Math.abs(w.off))} times further off than chance usually is. Press <b>the rule</b> to go back.`, proof());
  } },
  { title: 'A guesser without a memory', text: 'It only knows which words are common.', run: () => {
    preset({ mem: 0 }); const o = long(0, 4), s = speed(o); show();
    tell('a poor guesser', s < 1 ? 'Slower than the large model alone' : 'Hardly any faster', `The small model does not look at the text at all, so it says “the” and full stops wherever it is. In a long text the large model runs ${N(o.runs)} times for ${N(o.words)} words, and the time spent on ${N(o.guessed)} guesses is more than what they save. The text is still as good as before. Only the time is lost.`, price(o));
  } },
  { title: `Guess ${MOST} words ahead`, text: 'More guesses, more words for free?', run: () => {
    preset({ k: MOST }); const a = long(1, MOST), b = long(1, 4), j = sofar(); show();
    tell('too far ahead', `On average ${f2(speed(a))} times as fast, with 4 guesses ${f2(speed(b))}`, `The first refusal throws away everything behind it, and a long row of guesses hardly ever stays whole. Of the ${j.guessed} guesses for this text only ${j.kept} stayed, and ${j.guessed - j.judged} were not even looked at. ${j.words < j.time ? 'It took longer than the large model alone would have. ' : ''}Over ${N(a.words)} words a run brings ${f1(a.words / a.runs)} words instead of ${f1(b.words / b.runs)}, but every round now costs ${f1(1 + MOST * S.cost)} instead of ${f1(1 + 4 * S.cost)}.`, price(a));
  } },
  { title: 'A better guesser', text: 'Two words of memory. What may it cost?', run: () => {
    preset({ mem: 2, k: 6 }); const o = long(2, 6), dear = o.words / time(o.runs, o.guessed, 0.5), even = (o.words - o.runs) / o.guessed; show();
    tell('nearly as good', `On average ${f2(speed(o))} times as fast`, `It agrees with the large model much more often, and a run brings ${f1(o.words / o.runs)} words. But a better guesser is usually a bigger one. If a guess cost half a run, it would be ${f2(dear)} times as fast; from ${share(even)} of a run on, nothing would be gained. Try it: turn <b>one guess costs</b>.`, price(o));
  } },
], { state: S, keep: ['start', 'k', 'mem', 'cost', 'view', 'rule', 'seed', 'walk', 'look'], redraw: was => { preset(was); S.walk = was.walk; S.look = was.look; show(); } });
side.prepend(dialCard.parentNode, runCard.parentNode);
const now = ui.readout(ui.card(side, 'Right now'), [['words', 'words written'], ['runs', 'runs of the large model'], ['kept', 'guesses that stayed'], ['waste', 'guesses in all'], ['time', 'time, together'], ['speed', 'times as fast']]);

/* ---------- stepping ---------- */
function stepOnce() {
  story.hush(); S.look = null;
  if (S.view === 'same') { transport.speed = 6; tryOut(RUNS); show(); return S.runs >= ENOUGH; }
  transport.speed = 1.6; S.walk = (S.walk ?? 0) + 1; const done = S.walk >= S.events.length; if (done) { S.walk = null; S.ended = true; } show(); return done;
}
/** The experiments stand far down the side: bring the stage, or on a phone the story, back into view. */

/* ---------- drawing the page ---------- */
function show() {
  const same = S.view === 'same', at = S.look ?? (S.walk === null ? null : S.walk - 1), e = same || at === null ? S.events[1] : S.events[at], c = sofar(); againHost.style.display = same ? 'none' : ''; ruleHost.style.display = same ? '' : 'none'; for (const el of [key, textHost, raceHost]) el.style.display = same ? 'none' : ''; table.style.display = same ? '' : 'none';
  drawList(e); if (same) drawTable(); else { drawText(); drawRace(); }
  const most = Math.max(1.6, ...[0, 1, 2].flatMap(m => curveOf(m).map(p => p[1]))); curve.o.y = [0, 1.24 * most]; curve.request();
  now.set('words', String(c.words)); now.set('runs', String(c.runs)); now.set('kept', c.judged ? `${c.kept} of ${c.judged}` : '—'); now.set('waste', String(c.guessed)); now.set('time', f1(c.time)); now.set('speed', c.words && c.time ? f2(c.words / c.time) : '—', true);
  dialHint.innerHTML = `The large model looks back ${LARGE} words. What a guess costs is <b>your assumption</b>, not a measurement.`;
  runHint.innerHTML = same ? (S.runs >= ENOUGH ? 'Enough. Press <b>reset</b> to begin again.' : `Press <b>run</b>: ${N(RUNS)} texts at a time, up to ${N(ENOUGH)}.`) : S.ended ? 'That was the whole text. Press <b>reset</b> to watch it again, or turn a dial.' : S.walk === null ? 'Start here: press <b>step</b> to see the text written again, one decision at a time.' : 'Press <b>step</b> for the next decision, <b>reset</b> for the whole text.';
  story.show(same ? sameStory() : at === null ? whole() : eventStory(e));
}
theme.onChange(() => show());

/* ---------- the story ---------- */
const first = () => { const { P, Q } = place(S.events[1]), g = P.list[0]; return { w: g.w, p: g.p, q: Q.at.get(g.w) || 0 }; };
function whole() {
  const c = sofar(), s = c.words / c.time;
  return { step: 'the whole text', title: `${c.words} words, and the large model ran ${plural(c.runs, 'time')}`, body: `Alone it must run once for every word. Here a small model, which looks ${S.mem ? BACK[S.mem] : 'at no word at all'}, guesses ${plural(S.k, 'word')} ahead, and the large one, which looks back ${LARGE}, checks ${S.k === 1 ? 'it' : 'them all'} in one run. ${c.kept} of ${c.judged} judged guesses stayed. ${s > 1.005 ? 'The text has the same chances as if it had written alone.' : 'Here that does not pay: the guesses cost more time than they save.'} Press <b>step</b> to watch, or press a word.`,
    math: `alone     ${c.words} × 1 = ${f1(c.words)}\ntogether  ${c.runs} × 1 + ${c.guessed} × ${f2(S.cost)} = ${f1(c.time)}\n${f1(c.words)} ÷ ${f1(c.time)} = <em>${f2(s)}</em> times as fast` };
}
const strip = (cells, at) => `<div class="dc-strip">${cells.map(([t, p, hit]) => `<i class="${hit ? 'is-hit' : ''}" style="flex:${p.toFixed(5)} 1 0">${p > 0.09 ? esc(t) : ''}</i>`).join('')}<b style="left:${(100 * at).toFixed(2)}%"></b></div>`;
function eventStory(e) {
  const { r, before, P, Q: R } = place(e), n = `round ${e.r + 1}`, k = S.k, seen = S.mem ? `the last ${S.mem === 1 ? 'word' : 'two words'}, ${B(quote(before.slice(-S.mem)))},` : 'nothing of the text';
  if (e.what === 'guess') return { step: `${n}: guess`, title: k === 1 ? 'The small model guesses a word' : `The small model guesses ${k} words`, body: `It looks at ${before.length || !S.mem ? seen : 'an empty page'} and writes on by itself: ${B(quote(r.guesses.map(g => g.w)))}. That is quick, and nothing is decided yet. Next the large model reads all of it <b>in one run</b> and gives its own chances at every place at once.`, math: `${plural(k, 'guess').replace('guesss', 'guesses')} × ${f2(S.cost)} = ${f2(k * S.cost)} of a run` };
  if (e.what === 'check') {
    const g = r.guesses[e.j], sure = g.keep >= 1, more = r.guesses.length - e.j - 1;
    return { step: `${n}: guess ${e.j + 1} of ${k}`, title: `${esc(q(g.w))} ${g.ok ? 'stays' : 'is refused'}`, body: `The small model had given it ${pc(g.q)}, the large one gives it ${pc(g.p)}. ${sure ? 'That is no less, so the guess stays for certain.' : `That is less, so it may stay only with the chance ${pc(g.p)} ÷ ${pc(g.q)}. The number drawn is <b>${f3(g.v)}</b>: ${g.ok ? 'it stays' : 'it goes'}.${strip([['stays', g.keep, true], ['goes', 1 - g.keep, false]], g.v)}`}${!g.ok && more ? `The ${more === 1 ? 'guess' : `${more} guesses`} behind it ${more === 1 ? 'goes' : 'go'} too: ${more === 1 ? 'it was' : 'they were'} made to follow ${Q(g.w)}.` : ''}`,
      math: sure ? `${f3(g.p)} is not less than ${f3(g.q)}: it stays` : `may stay: ${num(g.p)} ÷ ${num(g.q)} = <em>${f3(g.keep)}</em>\ndrawn ${f3(g.v)}: ${g.ok ? 'under' : 'not under'} ${f3(g.keep)}` };
  }
  const x = r.extra;
  if (x.why === 'all') return { step: `${n}: one more`, title: k === 1 ? 'The guess stayed, and one word comes free' : `All ${k} stayed, and one word comes free`, body: `The large model has read up to the last guess, so it already knows its chances for the word after it. It draws there without another run: ${Q(x.w)}, which had ${pc(x.p)}. One run has brought <b>${r.words.length} words</b>.`, math: `drawn ${f3(x.u)}: between ${f3(x.lo)} and ${f3(x.hi)}, ${esc(q(x.w))}` };
  const L = leftOver(P, R), p = P.at.get(x.w), qq = R.at.get(x.w) || 0, cells = [], shown = L.list.filter(g => g.p > 0); let other = 0; shown.forEach((g, i) => { const part = g.p / L.sum; if (g.w === x.w || i < 8) { if (other) cells.push(['', other, false]); other = 0; cells.push([faceOf(g.w), part, g.w === x.w]); } else other += part; }); if (other) cells.push(['', other, false]);
  return { step: `${n}: replacement`, title: `The large model puts ${esc(q(x.w))} there`, body: `It does not draw from its whole list. It draws from what is <b>left over</b>: from every word that it likes better than the small one does, the difference.${strip(cells, x.u)}The guesses had given those words too little, and this makes up for it exactly. The round has brought ${plural(r.words.length, 'word')} for one run.`,
    math: `${esc(q(x.w))}  ${num(p)} − ${num(qq)} = ${num(p - qq)}\nleft over in all: ${f3(L.sum)}\n${num(p - qq)} ÷ ${f3(L.sum)} = <em>${f3((p - qq) / L.sum)}</em>` };
}
/** A chance with enough digits that a quotient of two printed ones comes out right. */
function num(v) { return v === 0 ? '0' : v >= 0.1 ? v.toFixed(3) : v >= 0.01 ? v.toFixed(4) : v >= 0.001 ? v.toFixed(5) : v.toFixed(6); }
/** Why the chances are the same: one word, as a guess and as a replacement. */
function proof() {
  const { P, Q: R } = place(S.events[1]), f = first(), a = agree(P, R), kept = Math.min(f.p, f.q), w = esc(q(f.w)); if (S.rule === 'whole') return `${w} guessed and kept: ${num(kept)}\nput after a refusal: (1 − ${num(a)}) × ${num(f.p)} = ${num((1 - a) * f.p)}\ntogether <em>${num(kept + (1 - a) * f.p)}</em>, but the large model gives ${num(f.p)}`;
  return `${w} guessed and kept: ${num(kept)}\nput after a refusal: ${num(f.p)} − ${num(kept)} = ${num(f.p - kept)}\ntogether <em>${num(f.p)}</em>, as the large model alone`;
}
function sameWords() { const w = S.rows[0]; return `${B(quote(w.t.split(' ')))} should come ${N(Math.round(S.runs * w.p))} times and came ${N(w.n)} times. Chance alone usually puts it about ${N(Math.round(Math.sqrt(S.runs * w.p * (1 - w.p))))} off.`; }
function sameStory() {
  const f = first(); if (!S.runs) return { step: 'a test', title: 'Does the small model spoil the text?', body: `One might think so, for it puts words of its own into the text. The table lists the likeliest next two words with the chance the <b>large model alone</b> gives them, worked out exactly. Press <b>run</b>, and thousands of texts are written by both together and counted.`, math: proof() };
  const far = Math.max(...S.rows.map(x => Math.abs(x.off))), wrong = S.rule === 'whole';
  return { step: `${N(S.runs)} texts`, title: wrong ? (far > 4 ? 'With the shortcut it is another writer' : 'The shortcut: not enough texts to tell yet') : 'The same chances', body: `${sameWords()} ${wrong ? `The replacement is drawn from the whole list here, and nothing makes up for what the small model likes too much. ${far > 4 ? `One line is ${Math.round(far)} times further off than chance usually is.` : 'Let it run on.'}` : `Every line comes as close as that: the furthest is ${f1(far)} times as far off as usual. A word that the small model likes too much is refused, and one it likes too little is put after a refusal.`}`, math: proof() };
}

/* ---------- start ---------- */
{ const o = long(1, 4); fillIn({ some: f1(o.words / o.runs), read: N(M.words.length) }); }
long(S.mem, S.k); write(); show(); measure();
window.__aie = { S, M, curve, large, smalls, sofar, place, speed, likely, long };                    // for the page test
