// LoRA, seen on the small network that draws the alphabet (letters.js): it is taught new shapes, either by a thin correction beside it or by
// moving all its numbers. The learning and the taking apart are in adapt.js (checked in qa/aie against finite differences and numpy). Both
// ways are really learned here, a few steps in each frame; every result named in a sentence is read from them.
import { Plot, Transport, ui, theme, rng, esc, alpha, mix, diverge, clamp } from '../../../lab/lab.js';
import { LESSON, STEPS, draw, fresh, learner } from './letters.js';
import { ABC, HIDDEN, HIGH, LESSONS, LESSON_STEPS, OLD, PIXELS, WIDE, changedIn, copy, drawWith, errorOver, goalOf, join, leastError, minus, rightOnes, takeApart, thin, thinTeacher, wholeTeacher } from './adapt.js';
import { storyCard, experiments, make, plural, plotKeys } from './aie.js';

const ALL = ABC.map((c, i) => i), TABLE = HIDDEN * PIXELS, WHOLE = ABC.length * HIDDEN + TABLE, BOTH = HIDDEN + PIXELS, RANKS = [1, 2, 3, 4, 5, 6, 8, 14, 26], MOST = 32, PART = 20, TAUGHT = ['signs', 'line', 'mirror', 'small', 'own'];
// lesson, goal: what is wanted; painted: the pixels the visitor turned over; only: practise on the changed letters only; way: which of the two
// ways is looked at; on: the correction is switched on; walk: null = learned to the end, else the run that is being stepped through.
const S = { seed: 1, lesson: 'signs', rank: 2, only: false, way: 'thin', on: true, view: 'letters', letter: 4, painted: new Set(), walk: null, ready: false, held: false, taught: 0, net: null, base: null, goal: null, changed: [], need: null, next: null };
const N = n => Math.round(n).toLocaleString('en-US'), B = t => `<b>${esc(t)}</b>`, sign = t => String(t).replace('-', '−'), f3 = v => sign((Math.abs(v) < 0.0005 ? 0 : v).toFixed(3)), f2 = v => sign((Math.abs(v) < 0.005 ? 0 : v).toFixed(2)), Up = t => t[0].toUpperCase() + t.slice(1);
const listed = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), BLUE = () => theme.series(0), ORANGE = () => theme.series(1), numbers = r => r * BOTH;

/* ---------- controls ---------- */
const $ = s => document.querySelector(s), side = $('#side'), waysHost = $('#ways'), lettersHost = $('#letters'), ranksHost = $('#ranks');
const lessonSeg = ui.seg('#lesson', { options: TAUGHT.map(k => [k, LESSONS[k].name]), value: S.lesson, onChange: k => { S.lesson = k; S.painted.clear(); S.on = true; S.letter = k === 'signs' ? 4 : S.letter; aim(); } }); lessonSeg.el.querySelector('.lab-seg').setAttribute('aria-label', 'what it is taught');
const rankSeg = ui.seg('#rank', { options: RANKS.map(r => [r, String(r)]), value: S.rank, onChange: r => setRank(r) }); rankSeg.el.querySelector('.lab-seg').setAttribute('aria-label', 'rank of the correction');
const viewSeg = ui.seg('#view', { options: [['letters', 'the letters'], ['ranks', 'every rank']], value: S.view, onChange: v => { S.view = v; story.hush(); show(); kick(); } });
const onSeg = ui.seg('#view', { options: [[true, 'correction on'], [false, 'switched off']], value: true, onChange: v => { story.hush(); toLetters(); S.on = v || S.way === 'whole'; if (S.on !== v) { onSeg.set(true, true); if (S.ready) story.say(nothingOff()); } show(); } }); onSeg.el.querySelector('.lab-seg').setAttribute('aria-label', 'the correction');
const made = $('#made'), sumHost = made.appendChild(make('div', 'lab-plot')), needHost = made.appendChild(make('div', 'lab-plot')); sumHost.id = 'sum'; needHost.id = 'need';
const story = storyCard('#story');
const walkCard = ui.card(side, 'Watch it learn');
const transport = new Transport(walkCard, { speed: 6, onStep: () => { if (!S.ready) return false; if (!S.walk) S.walk = startRun(S.way); for (let i = 0; i < PART && S.walk.n < LESSON_STEPS; i++) advance(S.walk); S.on = true; onSeg.set(true, true); toLetters(); story.hush(); show(); return S.walk.n >= LESSON_STEPS; }, onReset: () => { story.hush(); if (!S.ready) return; S.walk = startRun(S.way); S.on = true; onSeg.set(true, true); toLetters(); show(); } });
const walkHint = walkCard.appendChild(make('div', 'lab-field-hint')); walkHint.style.minHeight = '48px';
const howCard = ui.card(side, 'The lesson');
const rankBox = ui.slider(howCard, { label: 'rank', min: 1, max: MOST, step: 1, value: S.rank, format: v => `${v}: ${N(numbers(v))} numbers`, onInput: v => setRank(v) });
const onlySeg = ui.seg(howCard, { label: 'it practises on', options: [[false, 'all letters'], [true, 'only the changed']], value: S.only, onChange: v => { S.only = v; aim(); } });
const undo = ui.button(ui.row(howCard), { label: 'take back my pixels', onClick: () => { S.painted.clear(); aim(); } });
const triesCard = ui.card(side, 'Try this');
const netCard = ui.card(side, 'The network');
netCard.appendChild(make('div', 'lab-field-hint', `Each letter picks a row of ${HIDDEN} numbers in a first table; a second table of ${HIDDEN} by ${PIXELS} turns them into ${PIXELS} pixels. It learned the alphabet here in your browser, in ${STEPS} steps. It is the network of the <a href="quantization.html">quantization</a> page.`));
const netBtns = ui.row(netCard); ui.button(netBtns, { label: 'new network', onClick: () => learn(S.seed + 1) });
const pauseBtn = ui.button(netBtns, { label: 'pause', onClick: () => { S.held = !S.held; pauseBtn.textContent = S.held ? 'go on' : 'pause'; if (!S.held) { if (S.ready) kick(); else requestAnimationFrame(lesson); } show(); } });
const toLetters = () => { if (S.view !== 'letters') { S.view = 'letters'; viewSeg.set('letters', true); } };
function setRank(r) { if (S.lesson === 'both') { S.lesson = 'signs'; } S.rank = r; S.way = 'thin'; S.on = true; aim(); }

/* ---------- the alphabet is learned first, a few steps in each frame ---------- */
let teacher = null, turn = 0;
function learn(seed) {
  transport.pause(); runs.clear(); Object.assign(S, { seed, ready: false, held: false, taught: 0, walk: null, net: fresh(rng(seed)) }); S.painted.clear(); story.hush(); toLetters();
  teacher = learner(S.net, OLD, LESSON); pauseBtn.disabled = false; pauseBtn.textContent = 'pause'; show(); requestAnimationFrame(lesson);
}
function lesson(now) {
  if (S.ready || S.held || now === turn) return; turn = now; const stop = performance.now() + 14; let n = 0; while (S.taught < STEPS && n++ < 12 && performance.now() < stop) { teacher.step(); S.taught++; }
  if (S.taught < STEPS) { letters.request(); requestAnimationFrame(lesson); return; }
  for (const T of [S.net.first, S.net.second]) T.d.set(T.d.map(Math.fround)); S.base = draw(S.net); S.ready = true; aim(); if (S.next) { const go = S.next; S.next = null; go(); }
}

/* ---------- the runs: every correction learned so far, by what it was asked to do ---------- */
const runs = new Map(), goalKey = () => `${S.lesson}:${[...S.painted].sort((a, b) => a - b).join()}`, done = r => r.n >= LESSON_STEPS;
/** The letters it practises on. */
const shown = () => (S.only && S.changed.length ? S.changed : ALL);
function startRun(way, rank = S.rank) {
  const r = { way, rank, n: 0, goal: S.goal, ids: shown(), changed: S.changed };
  if (way === 'thin') { r.c = thin(rank, rng(100 + S.seed)); r.t = thinTeacher(S.net, S.goal, r.ids, r.c); } else { r.net = copy(S.net); r.t = wholeTeacher(r.net, S.goal, r.ids); } return r;
}
const advance = r => { r.t.step(); r.n++; r.seen = null; };
function runOf(way, rank = S.rank) {
  const key = `${way}|${way === 'thin' ? rank : ''}|${goalKey()}|${S.only}`; if (S.lesson === 'both' && way === 'thin' && rank === S.rank) return joined();
  if (!runs.has(key)) { if (runs.size > 80) runs.clear(); runs.set(key, startRun(way, rank)); } return runs.get(key);
}
/** Two corrections, learned one without the other, on the network at once. */
function joined() {
  const part = (id, rank) => { const key = `thin|${rank}|${id}:|false`; if (!runs.has(key)) { const goal = goalOf(id), r = { way: 'thin', rank, n: 0, goal, ids: ALL, changed: changedIn(goal), c: thin(rank, rng(100 + S.seed)) }; r.t = thinTeacher(S.net, goal, ALL, r.c); runs.set(key, r); } return runs.get(key); };
  const a = part('signs', 5), b = part('line', 1); if (!done(a) || !done(b)) return { way: 'thin', rank: 6, n: 0, parts: [a, b], goal: S.goal, ids: ALL, changed: S.changed, c: join(a.c, b.c) };
  const key = 'joined'; if (!runs.has(key)) runs.set(key, { way: 'thin', rank: 6, n: LESSON_STEPS, parts: [a, b], goal: S.goal, ids: ALL, changed: S.changed, c: join(a.c, b.c) }); return runs.get(key);
}
/** What a run has come to: its drawing, which letters are right, and the errors. */
function outcome(r) {
  if (r.seen) return r.seen; const pixels = r.way === 'thin' ? drawWith(S.net, [r.c]) : draw(r.net), right = rightOnes(pixels, r.goal), rest = ALL.filter(i => !r.changed.includes(i)), count = ids => ids.filter(i => right[i]).length;
  return r.seen = { pixels, right, rest, changedRight: count(r.changed), restRight: count(rest), error: errorOver(pixels, r.goal, r.ids), restError: errorOver(pixels, r.goal, rest), made: takeApart(minus(pixels, S.base, ALL)) };
}
/** The run on show. */
const now = () => (S.walk && S.walk.way === S.way ? S.walk : runOf(S.way)), off = () => !S.on && S.way === 'thin';
let working = false; const kick = () => { if (!working && S.ready && !S.held) { working = true; requestAnimationFrame(work); } };
/** What is still to be learned, the most wanted first. */
const wanted = () => { const t = runOf('thin'), w = runOf('whole'), a = t.parts || [t]; return [...(S.way === 'thin' ? [...a, w] : [w, ...a]), ...(S.view === 'ranks' ? [...new Set([...RANKS, 10, 18, 22, MOST])].map(r => runOf('thin', r)) : [])]; };
function work() {
  if (S.held || !S.ready) { working = false; return; } const stop = performance.now() + 14; let arrived = false, left = false;
  for (const r of wanted()) { if (done(r)) continue; while (!done(r) && performance.now() < stop) advance(r); if (!done(r)) { left = true; break; } arrived = true; }
  if (arrived || !left) show(); else { letters.request(); sum.request(); } if (left) requestAnimationFrame(work); else { working = false; if (S.then) { const go = S.then; S.then = null; go(); } }
}
/** The aim or the way there was changed: learn again, and show the finished result. */
function aim() {
  if (!S.ready) return; S.goal = goalOf(S.lesson); for (const k of S.painted) S.goal.d[k] = 1 - S.goal.d[k]; S.changed = changedIn(S.goal); S.need = takeApart(minus(S.goal, OLD, ALL)); S.left = takeApart(minus(S.goal, S.base, shown()));
  S.walk = null; S.then = null; story.hush(); transport.pause(); transport.rearm(); lessonSeg.set(S.lesson, true); rankSeg.set(S.rank, true); rankBox.set(S.rank, true); onlySeg.set(S.only, true); onSeg.set(S.on, true); show(); kick();
}
const settled = () => S.ready && !working && !S.walk;

/* ---------- experiments ---------- */
const whenReady = go => () => { if (S.held) pauseBtn.click(); if (S.ready) go(); else S.next = go; };
/** Set everything, let it learn, then speak. */
function preset({ lesson = 'signs', rank = 5, only = false, way = 'thin', view = 'letters', on = true, letter = 4 }, speak) { Object.assign(S, { lesson, rank, only, way, view, on, letter }); S.painted.clear(); viewSeg.set(view, true); aim(); S.then = () => { if (speak) speak(); }; kick(); }
const tell = (step, title, body, math = sums()) => { story.say({ step, title, body, math }); show(); };
experiments(triesCard, [
  { title: 'One pattern for all', text: 'Every letter changes, and the thinnest correction does it.', run: whenReady(() => preset({ lesson: 'line', rank: 1 }, () => {
    const r = outcome(now()); tell('rank 1', `${N(numbers(1))} numbers, and ${r.changedRight} of 26 letters are right`, `All ${S.changed.length} letters are changed, five pixels in each, and yet rank 1 will do. The change is the same for every letter: <b>one pattern</b>, a line at the bottom, and each letter takes the same amount of it. So it goes in ${S.need.count === 1 ? 'one direction' : plural(S.need.count, 'direction')} only. What a thin correction can learn does not depend on how much changes, but on how many different changes there are.`);
  })) },
  { title: 'Too many directions', text: 'Small letters, with eight patterns to mix them from.', run: whenReady(() => preset({ lesson: 'small', rank: 8 }, () => {
    const r = outcome(now()); tell('rank 8', `With eight patterns ${r.changedRight} of 26 can be read`, `Every capital must change in a way of its own: ${S.need.count} directions. The correction has room for 8, so the 8 strongest are carried, and each small letter is mixed from the same 8 patterns. What you see is as good as it gets: the pixels are off by ${f3(r.error)}, and ${f3(leastError(S.left.sizes, 8, ALL.length))} is the least that rank 8 can reach. Press <b>14</b>, then <b>26</b>.`);
  })) },
  { title: 'Thin no longer', text: 'Rank 26 learns the small letters. Is it worth it?', run: whenReady(() => preset({ lesson: 'small', rank: 26 }, () => {
    const r = outcome(now()); tell('rank 26', `${r.changedRight === 26 ? 'Every small letter is right' : `${r.changedRight} of 26 can be read`}, with ${N(numbers(26))} numbers`, `Now all ${S.need.count} directions fit. But the two “thin” tables hold ${N(numbers(26))} numbers, and the table they correct has only ${N(TABLE)}. Nothing is saved. From rank ${Math.floor(TABLE / BOTH) + 1} on it would be cheaper to learn a whole new table. LoRA pays when the change is <b>simple</b> compared with the network.`);
  })) },
  { title: 'Show it only what is new', text: 'It practises on five letters. What becomes of the others?', run: whenReady(() => preset({ rank: 5, only: true, letter: 1 }, () => {
    const a = outcome(runOf('thin')), b = outcome(runOf('whole')); tell('only the new', 'The new letters are right, the others get dirty', `${a.changedRight} of the 5 new signs are right. But nobody showed it the other ${a.rest.length} letters, so nothing held them in place: their pixels are off by ${f3(a.restError)} now, and by ${f3(b.restError)} when every number was moved. This is called <b>forgetting</b>. The difference comes after: press <b>switched off</b>, and the correction’s damage is gone. The other network has no way back.`);
  })) },
  { title: 'Two corrections at once', text: 'New signs and a line below, learned apart, then added.', run: whenReady(() => preset({ lesson: 'both', rank: 6, letter: 4 }, () => {
    const r = outcome(now()); tell('5 + 1', `Nobody taught it this, and ${r.right.filter(x => x).length} of 26 are right`, `One correction, of rank 5, learned the new signs. Another, of rank 1, learned the line. Neither has met the other. Both are added to the same old network, and what they do adds up: a ${B('3')} with a line below it. Together they hold ${N(numbers(6))} numbers. It works here because they change different pixels; two corrections that want <b>different things from the same pixels</b> get in each other’s way.`);
  })) },
  { title: 'Draw your own', text: 'You say what the letters should look like.', run: whenReady(() => preset({ lesson: 'own', rank: 1 }, null)) },
], { state: S, keep: ['lesson', 'rank', 'only', 'way', 'view', 'on', 'letter', 'painted'], redraw: () => whenReady(() => { viewSeg.set(S.view, true); aim(); })() });

/* ---------- the letters ---------- */
const COLS = 7, LINES = 4, put = (p, X, Y, str, o) => { const w = p.world(X, Y); p.text(w.x, w.y, str, { avoid: false, ...o }); };
/** One sign of 40 pixels. paint(v) gives the colour. */
function glyph(g, d, X, Y, s, paint) { for (let k = 0; k < PIXELS; k++) { g.fillStyle = paint(d[k]); g.fillRect(X + (k % WIDE) * s, Y + Math.floor(k / WIDE) * s, s - 0.6, s - 0.6); } }
const inkOf = () => { const paper = theme.c('--plot-ground'), ink = theme.c('--ink'); return v => mix(paper, ink, clamp(v, 0, 1)); }, seen = () => (!S.ready ? draw(S.net) : off() ? S.base : outcome(now()).pixels);
const letters = new Plot('#letters', { axes: false, grid: false, x: [0, 1], y: [0, 1], draw(p) { if (S.net) drawLetters(p); } });
const place = (p, i) => { const w = p.w / COLS, h = p.h / LINES, s = Math.floor(Math.min((w - 12) / WIDE, (h - 30) / HIGH)), x = (i % COLS) * w, y = Math.floor(i / COLS) * h; return { x, y, w, h, s, X: Math.round(x + (w - s * WIDE) / 2), Y: Math.round(y + (h - s * HIGH - 18) / 2 + 4) }; };
const caption = i => (['signs', 'both'].includes(S.lesson) && S.changed.includes(i) && { A: '4', E: '3', O: '0', S: '5', T: '7' }[ABC[i]] ? `${ABC[i]} → ${{ A: '4', E: '3', O: '0', S: '5', T: '7' }[ABC[i]]}` : S.lesson === 'small' ? `${ABC[i]} → ${ABC[i].toLowerCase()}` : ABC[i]);
function drawLetters(p) {
  const g = p.g, y = seen(), paint = inkOf(), small = p.w < 420, right = S.ready && !off() ? outcome(now()).right : null, ink = theme.c('--ink'), muted = theme.c('--ink-muted');
  ABC.forEach((c, i) => {
    const q = place(p, i), mine = S.ready && i === S.letter, wrong = right && !right[i]; glyph(g, y.row(i), q.X, q.Y, q.s, paint);
    if (right) { g.fillStyle = ORANGE(); const a = y.row(i), b = S.goal.row(i); for (let k = 0; k < PIXELS; k++) if (Math.abs(clamp(a[k], 0, 1) - b[k]) > 0.25) { g.beginPath(); g.arc(q.X + (k % WIDE + 0.5) * q.s, q.Y + (Math.floor(k / WIDE) + 0.5) * q.s, small ? 1.6 : 2.4, 0, 7); g.fill(); } }
    if (mine) { g.lineWidth = 2; g.strokeStyle = theme.c('--gilt'); g.strokeRect(q.x + 2, q.y + 2, q.w - 4, q.h - 4); } if (wrong) { g.lineWidth = 2.5; g.strokeStyle = ORANGE(); g.strokeRect(q.X - 4, q.Y - 4, WIDE * q.s + 8, HIGH * q.s + 7); }
    put(p, q.x + q.w / 2, q.Y + HIGH * q.s + (small ? 12 : 13), S.ready && !off() ? caption(i) : c, { align: 'center', size: small ? 11.5 : 13, weight: wrong || mine ? 720 : 560, color: wrong || mine ? ink : muted });
  });
}
const hitLetter = to => { const [X, Y] = letters.px(to.x, to.y), i = Math.floor(Y / (letters.h / LINES)) * COLS + Math.floor(X / (letters.w / COLS)); if (i < 0 || i >= ABC.length) return null; const q = place(letters, i), x = Math.floor((X - q.X) / q.s), y = Math.floor((Y - q.Y) / q.s); return { i, k: x >= 0 && y >= 0 && x < WIDE && y < HIGH ? y * WIDE + x : null }; };
letters.on('click', to => {
  const h = S.ready && hitLetter(to); if (!h) return; S.letter = h.i; if (h.k === null) { story.hush(); return show(); }
  if (S.lesson === 'both') { S.lesson = 'signs'; S.rank = 5; } const k = h.i * PIXELS + h.k; if (!S.painted.delete(k)) S.painted.add(k); S.on = true; aim();
});
letters.on('move', to => { const h = S.ready && hitLetter(to); if (!h || h.k === null) return letters.tip(null); letters.tip(`letter ${ABC[h.i]}, one pixel\ndrawn ${f3(seen().row(h.i)[h.k])}, before ${f3(S.base.row(h.i)[h.k])}\nwanted ${S.goal.row(h.i)[h.k]}: press to change`, to.x, to.y); });
letters.on('leave', () => letters.tip(null));
// for the keyboard: every pixel, and under each letter its name; with Shift from letter to letter
plotKeys(letters, { label: 'the pixels and the names of the letters, with Shift from letter to letter', items: () => (S.ready && S.view === 'letters' ? ABC.flatMap((_, i) => [...Array.from({ length: PIXELS }, (_, k) => ({ i, k })), { i, k: null }]) : []),
  spot: ({ i, k }) => { const q = place(letters, i); return k === null ? [q.x + q.w / 2, q.Y + HIGH * q.s + 12, 8] : [q.X + (k % WIDE + 0.5) * q.s, q.Y + (Math.floor(k / WIDE) + 0.5) * q.s, q.s / 2]; }, start: () => S.letter * (PIXELS + 1) + PIXELS, jump: () => place(letters, 0).w * 0.75,
  name: ({ i, k }) => (k === null ? `letter ${ABC[i]}: take it apart` : `letter ${ABC[i]}, row ${Math.floor(k / WIDE) + 1}, pixel ${k % WIDE + 1}: ${S.goal.row(i)[k] ? 'ink' : 'paper'} is wanted`) });

/* ---------- one letter taken apart: the old drawing, and so much of each pattern ---------- */
const sum = new Plot(sumHost, { axes: false, grid: false, x: [0, 1], y: [0, 1], draw(p) { if (S.ready) drawSum(p); } });
/** The patterns of a correction, strongest first, with the amount this letter takes of each. A pattern is scaled so that its strongest pixel is
    1 or −1, and turned so that the letters together take more of it than minus it. */
function mixture(r, i) { return outcome(r).made.directions.map(d => { let m = 0; for (const v of d.pattern) m = Math.max(m, Math.abs(v)); if (d.amounts.reduce((s, v) => s + v, 0) < 0) m = -m; return { pattern: d.pattern.map(v => v / m), amount: d.size * d.amounts[i] * m }; }); }
function drawSum(p) {
  const g = p.g, i = S.letter, r = now(), y = seen().row(i), paint = inkOf(), small = p.w < 420, s = small ? 5 : 7, muted = theme.c('--ink-muted'), gap = small ? 21 : 24, slot = s * WIDE + gap, top = 31, foot = top + s * HIGH + 13, room = Math.floor((p.w - 8 + gap) / slot) - 3, items = [{ d: S.base.row(i), cap: 'before' }];
  if (S.way === 'whole') items.push({ d: y.map((v, k) => v - S.base.row(i)[k]), cap: 'its own', change: true, op: '+' });
  else if (off()) items.push({ d: new Float64Array(PIXELS), cap: 'nothing', change: true, op: '+' });
  else { const all = mixture(r, i), fit = all.length > room ? room - 1 : all.length; all.slice(0, fit).forEach(m => items.push({ d: m.pattern, cap: `${small ? '' : '× '}${f2(m.amount)}`, change: true, op: '+' })); if (!all.length) items.push({ d: new Float64Array(PIXELS), cap: 'nothing', change: true, op: '+' }); if (all.length > fit) items.push({ more: all.length - fit, op: '+' }); }
  items.push({ d: y, cap: 'now', op: '=' }, { d: S.goal.row(i), cap: 'wanted' });
  let x = Math.max(4, (p.w - items.length * slot + gap) / 2);
  put(p, p.w / 2, 14, S.way === 'whole' ? `letter ${ABC[i]}: ${small ? 'its change can be anything' : 'every number may move, so its change can be anything'}` : off() ? `letter ${ABC[i]}: the correction is off, nothing is added` : small ? `letter ${ABC[i]}: blue adds ink, orange takes it` : `letter ${ABC[i]}, corrected: blue adds ink, orange takes it away`, { align: 'center', size: 12.5, color: muted });
  for (const it of items) {
    if (it.op) put(p, x - gap / 2, top + s * HIGH / 2, it.op, { align: 'center', size: 15, weight: 700 });
    if (it.more) { put(p, x + s * WIDE / 2, top + s * HIGH / 2 - 8, String(it.more), { align: 'center', size: 15, weight: 700 }); put(p, x + s * WIDE / 2, top + s * HIGH / 2 + 9, 'more', { align: 'center', size: 12, color: muted }); }
    else { glyph(g, it.d, x, top, s, it.change ? v => diverge(clamp(v, -1, 1)) : paint); g.strokeStyle = alpha(muted, 0.5); g.lineWidth = 1; g.strokeRect(x - 1.5, top - 1.5, s * WIDE + 2.4, s * HIGH + 2.4); put(p, x + s * WIDE / 2, foot, it.cap, { align: 'center', size: small ? 11 : 12.5, weight: 640, color: it.change ? theme.c('--ink') : muted }); }
    x += slot;
  }
}

/* ---------- what the change needs, and the sizes of the tables ---------- */
const need = new Plot(needHost, { axes: false, grid: false, x: [0, 1], y: [0, 1], draw(p) { if (S.ready) drawNeed(p); } }), slots = () => Math.max(8, S.need.count, Math.min(S.rank, ABC.length)), barArea = p => ({ x: 8, w: Math.max(120, p.w - 200), top: 24, low: p.h - 17 });
function drawNeed(p) {
  const g = p.g, { sizes, count } = S.need, a = barArea(p), n = slots(), w = a.w / n, gilt = theme.c('--gilt'), muted = theme.c('--ink-muted'), ink = theme.c('--ink'), thinWay = S.way === 'thin', rank = thinWay ? S.rank : ABC.length;
  put(p, a.x, 11, count ? `the change goes in ${plural(count, 'direction')}` : 'nothing is to change', { size: 12.5, weight: 700 });
  for (let k = 0; k < n; k++) {
    const x = a.x + k * w, h = k < count ? Math.max(3, (a.low - a.top) * sizes[k] / sizes[0]) : 0, b = Math.max(2, w - (w > 12 ? 5 : 2));
    if (h) { if (k < rank) { g.fillStyle = gilt; g.fillRect(x, a.low - h, b, h); } else { g.fillStyle = alpha(ORANGE(), 0.25); g.fillRect(x, a.low - h, b, h); g.strokeStyle = ORANGE(); g.lineWidth = 1.5; g.strokeRect(x + 0.75, a.low - h + 0.75, b - 1.5, h - 1.5); } } else { g.fillStyle = theme.c('--line'); g.fillRect(x, a.low - 2, b, 2); }
    if (w > 17 || k % 5 === 4 || !k) put(p, x + b / 2, a.low + 9, String(k + 1), { align: 'center', size: 11, weight: 560, color: muted });
  }
  if (thinWay && S.rank < n) { const x = a.x + S.rank * w - (w > 12 ? 2.5 : 1), right = x < a.x + a.w * 0.62; g.strokeStyle = ink; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x, a.top - 2); g.lineTo(x, a.low + 3); g.stroke(); g.setLineDash([]); if (count > S.rank) put(p, right ? x + 6 : a.x + a.w, 27, 'left out', { size: 12, bg: true, align: right ? 'left' : 'right', color: muted }); }
  // the tables, to scale: the one that is corrected, and the two thin ones
  const u = 1.5, X = a.x + a.w + 14, Y = 32, H = HIDDEN * u, W = PIXELS * u; if (p.w > 420) put(p, X, 11, 'the tables, to scale', { size: 12, color: muted }); g.fillStyle = theme.c('--ink-faint'); g.fillRect(X, Y, W, H); put(p, X + W / 2, Y + H + 11, N(TABLE), { align: 'center', size: 12, weight: 640, color: muted });
  if (thinWay) { const t = S.rank * u, x = X + W + 16; put(p, X + W + 8, Y + H / 2, '+', { align: 'center', size: 14, weight: 700 }); g.fillStyle = gilt; g.fillRect(x, Y, t, H); g.fillRect(x + t + 3, Y, W, t); put(p, x + (t + 3 + W) / 2, Y + H + 11, N(numbers(S.rank)), { align: 'center', size: 12, weight: 700 }); }
}
needHost.style.cursor = 'pointer';
need.on('click', to => { if (!S.ready) return; const [X] = need.px(to.x, to.y), a = barArea(need), k = Math.floor((X - a.x) / (a.w / slots())); if (k >= 0 && k < slots()) setRank(k + 1); });
need.on('move', to => { if (!S.ready) return; const [X] = need.px(to.x, to.y), a = barArea(need), k = Math.floor((X - a.x) / (a.w / slots())); if (k < 0 || k >= S.need.count) return need.tip(null); need.tip(`direction ${k + 1}, size ${f2(S.need.sizes[k])}\n${S.way === 'thin' && k >= S.rank ? 'left out' : 'carried'}; press for rank ${k + 1}`, to.x, 0.5); });
need.on('leave', () => need.tip(null));
plotKeys(need, { label: 'the directions of the change: the rank', turn: (dx, dy) => setRank(clamp(S.rank + (dx || dy), 1, slots())), spot: () => { if (!S.ready || !S.need) return null; const a = barArea(need); return [a.x + (S.rank - 0.5) * a.w / slots(), need.h / 2, 8]; }, name: () => `rank ${S.rank}` });

/* ---------- every rank ---------- */
const ranks = new Plot('#ranks', { avoid: true, x: [0, MOST + 1], y: [0, 0.66], pad: [16, 16, 44, 58], xLabel: 'rank of the correction', yLabel: 'error of a pixel', draw(p) { if (S.ready && S.view === 'ranks') drawRanks(p); } });
const learnedHere = () => { const tail = `|${goalKey()}|${S.only}`, out = []; for (const [k, r] of runs) if (r.way === 'thin' && done(r) && k.endsWith(tail)) out.push({ rank: r.rank, error: outcome(r).error }); return out.sort((a, b) => a.rank - b.rank); };
const bestLine = (sizes, n) => Array.from({ length: MOST + 1 }, (_, r) => [r, leastError(sizes, r, n)]); let others = null;
function drawRanks(p) {
  const g = p.g, muted = theme.c('--ink-muted'), ink = theme.c('--ink'), at = TABLE / BOTH, n = shown().length, mine = bestLine(S.left.sizes, n); others ??= TAUGHT.slice(0, 4).map((id, k) => ({ id, k, line: bestLine(takeApart(minus(goalOf(id), OLD, ALL)).sizes, ALL.length) }));
  const X = p.w - 26, edge = p.px(at, 0)[0] + 7; p.line(at, 0, at, 1, { color: muted, width: 1.5, dash: [5, 4] }); put(p, edge, 150, 'from here on, more', { size: 12, color: muted }); put(p, edge, 166, 'numbers than the', { size: 12, color: muted }); put(p, edge, 182, 'table itself has', { size: 12, color: muted });
  let row = 0; const entry = (name, color, thick) => { const y = 30 + 20 * row++; put(p, X - 24, y, name, { align: 'right', size: 12.5, weight: thick ? 700 : 600 }); g.fillStyle = color; g.fillRect(X - 18, y - (thick ? 2 : 1), 18, thick ? 4 : 2); }; entry(LESSONS[S.lesson].name, BLUE(), true);
  for (const o of others) if (o.id !== S.lesson) { const c = theme.series([1, 2, 3, 4][o.k]); p.path(o.line, { color: c, width: 1.5 }); entry(LESSONS[o.id].name, c, false); }
  p.path(mine, { color: BLUE(), width: 3 }); for (const d of learnedHere()) p.dot(d.rank, d.error, { r: 4.5, color: BLUE() });
  const r = runOf('thin'); if (done(r) && S.way === 'thin') { const e = outcome(r).error; p.dot(S.rank, e, { r: 9, color: theme.c('--gilt'), ringColor: ink }); p.text(S.rank, e, `rank ${S.rank}: ${f3(e)}`, { dx: 14, dy: -14, bg: true, size: 13.5, weight: 700 }); }
}
ranks.on('click', to => { if (S.ready) setRank(clamp(Math.round(to.x), 1, MOST)); });
ranks.on('move', to => { if (!S.ready) return; const r = clamp(Math.round(to.x), 1, MOST), d = learnedHere().find(x => x.rank === r); ranks.tip(`rank ${r}, ${N(numbers(r))} numbers\nleast possible ${f3(leastError(S.left.sizes, r, shown().length))}${d ? `\nlearned ${f3(d.error)}` : ''}`, r, clamp(to.y, 0.05, 0.6)); });
ranks.on('leave', () => ranks.tip(null));
plotKeys(ranks, { label: 'the curve: the rank', turn: (dx, dy) => setRank(clamp(S.rank + (dx || dy), 1, MOST)), spot: () => (S.ready && S.view === 'ranks' ? [ranks.px(S.rank, 0)[0], ranks.h / 2, 10] : null), name: () => `rank ${S.rank}` });

/* ---------- drawing the page ---------- */
const text = (e, t) => { if (e.textContent !== t) e.textContent = t; }, html = (e, t) => { if (e.dataset.was !== t) { e.dataset.was = t; e.innerHTML = t; } };       // written only when changed: writing is slow with a screen reader
function buildWays() {
  waysHost.innerHTML = `<small></small><small></small><small>numbers learned</small><small>letters to change</small><small>the other letters</small><small>the old alphabet</small>${['thin', 'whole'].map(w => `<button type="button" data-way="${w}"></button><u${w === 'whole' ? ' class="is-all"' : ''}><i></i></u><span class="is-n"></span><span class="is-cell" data-what="letters to change"></span><span class="is-cell" data-what="the other letters"></span><span class="is-cell is-last" data-what="the old alphabet"></span>`).join('')}`;
  waysHost.addEventListener('click', e => { const b = e.target.closest('[data-way]'); if (!b || !S.ready) return; S.way = b.dataset.way; if (S.walk && S.walk.way !== S.way) { S.walk = null; transport.pause(); transport.rearm(); } story.hush(); show(); kick(); });
}
function show() {
  lettersHost.hidden = S.view !== 'letters'; ranksHost.hidden = S.view !== 'ranks'; letters.request(); undo.style.display = S.painted.size ? '' : 'none'; pauseBtn.disabled = S.ready && !working && !S.held;
  if (!S.ready) return story.show({ step: S.held ? 'paused' : 'first', title: 'The network learns the alphabet', body: `It began with random numbers. In each step all ${N(WHOLE)} of them move a little, so that the drawings come nearer to the letters. ${S.held ? `It stands at step ${S.taught} of ${STEPS}, until you press <b>go on</b>.` : 'This takes a moment.'}` });
  sum.request(); need.request(); ranks.request(); if (!waysHost.children.length) buildWays();
  const cells = [...waysHost.children]; ['thin', 'whole'].forEach((w, k) => {
    const [name, bar, num, a, b, c] = cells.slice(6 + 6 * k, 12 + 6 * k), r = S.walk && S.walk.way === w ? S.walk : runOf(w), o = done(r) || r === S.walk ? outcome(r) : null, n = S.changed.length, size = w === 'thin' ? numbers(S.rank) : WHOLE;
    text(name, w === 'whole' ? 'every number moved' : S.lesson === 'both' ? 'two corrections, rank 5 and 1' : `a thin correction, rank ${S.rank}`); name.setAttribute('aria-pressed', String(S.way === w)); bar.firstChild.style.width = `${(100 * Math.min(1, size / WHOLE)).toFixed(2)}%`; text(num, N(size));
    text(a, !n ? 'none yet' : o ? `${o.changedRight} of ${n} readable` : '…'); text(b, n === ABC.length ? 'there are none' : o ? `${o.restRight} of ${ABC.length - n} readable, off by ${f3(o.restError)}` : '…'); text(c, w === 'thin' ? 'back when switched off' : 'overwritten');
  });
  onSeg.el.style.display = S.view === 'letters' ? '' : 'none';
  html(walkHint, S.walk ? (done(S.walk) ? 'It has learned all it can. Try another <b>rank</b>, or an experiment below.' : `Each press is ${PART} steps of learning. Press <b>run</b> to go to the end.`) : S.way === 'thin' && S.rank < S.need.count ? 'Start here: raise the <b>rank</b> at the top until the orange dots are gone. Or press <b>run</b> to watch it learn.' : 'Try another <b>rank</b> or lesson at the top, or press <b>run</b> to watch it learn.');
  const r = now(); if (S.walk && S.walk === r) story.show(walkWords(r)); else if (done(r)) story.show(S.view === 'ranks' ? rankWords() : off() ? offWords() : result(r));
}
theme.onChange(() => S.net && show());

/* ---------- the story ---------- */
const what = () => {
  const n = S.changed.length, names = S.changed.map(i => ABC[i]), t = { signs: 'A, E, O, S and T are to become 4, 3, 0, 5 and 7', line: 'Every letter is to get a line below it', mirror: `The letters are to be turned round as in a mirror, which changes ${n} of them`, small: 'Every capital is to become its small letter', both: 'Five letters are to become signs, and all are to get a line below', own: `${n > 5 ? `${n} letters are` : n === 1 ? `${names[0]} is` : `${listed(names)} are`} to look as you drew ${n === 1 ? 'it' : 'them'}` }[S.lesson];
  return S.painted.size && S.lesson !== 'own' ? `${t}, with ${plural(S.painted.size, 'pixel')} changed by you` : t;
};
/** The numbers learned and the errors; for a correction that is too thin also the sizes of what is left out. */
function sums() {
  const r = now(), o = outcome(r); if (r.way === 'whole') return `numbers:  ${ABC.length} × ${HIDDEN} + ${HIDDEN} × ${PIXELS} = <em>${WHOLE}</em>\npixels:   off by ${f3(o.error)}`;
  const left = S.left.sizes.slice(r.rank).filter(s => s > 0.02), n = shown().length, best = leastError(S.left.sizes, r.rank, n), first = `numbers:   ${r.rank} × (${HIDDEN} + ${PIXELS}) = <em>${numbers(r.rank)}</em>`;
  return !left.length ? `${first}\nlearned:   off by ${f3(o.error)}` : left.length > 4 ? `${first}\npossible:  off by ${f3(best)} at least\nlearned:   off by <em>${f3(o.error)}</em>` : `${first}\npossible:  √(${left.map(s => `${s.toFixed(2)}²`).join(' + ')}) ÷ √${n * PIXELS} = <em>${f3(best)}</em>\nlearned:   off by <em>${f3(o.error)}</em>`;
}
function result(r) {
  const o = outcome(r), n = S.changed.length, d = S.need.count, k = S.rank, all = o.changedRight === n, math = sums();
  if (!n) return { step: 'your own', title: 'Press a pixel to change a letter', body: 'Nothing is to change yet, so there is nothing to learn. Press a pixel of any letter: ink becomes paper, paper becomes ink. Then make <b>the same change</b> to another letter: it still needs one direction. Make a different change to a third, and it needs two.' };
  const spoilt = S.only && o.rest.length ? ` It practised on ${n === 1 ? 'this one' : `these ${n}`} only, so nothing held the other letters in place: they are off by ${f3(o.restError)}.` : '';
  if (r.way === 'whole') { let moved = 0; for (const t of ['first', 'second']) r.net[t].d.forEach((v, i) => { if (v !== S.net[t].d[i]) moved++; }); return { step: 'every number moved', title: `${all ? `All ${n}` : `${o.changedRight} of ${n}`} changed letters are right`, body: `${what()}. All ${N(WHOLE)} numbers were free to move, and ${moved === WHOLE ? 'every one has' : `${N(moved)} have`}. No rank stands in the way: each letter can get a change of its own.${spoilt} But the old numbers are overwritten. For the old alphabet you must have kept a copy of all ${N(WHOLE)}, and every further lesson needs as many again. A correction of rank ${d} has ${N(numbers(d))}.`, math }; }
  const goes = `${what()}. That change goes in <b>${plural(d, 'direction')}</b>`;
  if (k >= d) return { step: `rank ${k}`, title: `${Up(k === 1 ? 'one pattern is' : `${k} patterns are`)} enough: ${all ? (n === 1 ? 'the letter is right' : `all ${n} are right`) : `${o.changedRight} of ${n} are right`}`, body: `${goes}, and the correction has room for ${k === d ? 'just as many' : `${k}; rank ${d} would do`}.${spoilt} ${numbers(k) > TABLE ? `But its ${N(numbers(k))} numbers are more than the ${N(TABLE)} of the table it corrects, so nothing is saved.` : `It holds ${N(numbers(k))} numbers. The ${N(WHOLE)} of the network have not moved: press <b>switched off</b>, and the old alphabet is there.`}`, math };
  return { step: `rank ${k}`, title: all ? `Readable, but ${d - k} of ${d} directions ${d - k === 1 ? 'is' : 'are'} left out` : `Too thin: ${o.changedRight ? `${o.changedRight} of the ${n}` : `none of the ${n}`} changed letters can be read`, body: `${goes}, but rank ${k} has room for ${k === 1 ? 'one pattern: each letter can only take more or less of it' : `${k} patterns: every letter must be mixed from the same ${k}`}. ${k === 1 ? 'The strongest is' : 'The strongest are'} carried, the ${d - k === 1 ? 'other is' : 'others are'} left out. Learning longer does not help: ${f3(leastError(S.left.sizes, k, shown().length))} is the least rank ${k} can reach.${spoilt} Raise the <b>rank</b>, up to ${d}.`, math };
}
function offWords() {
  const right = rightOnes(S.base, OLD).filter(x => x).length;
  return { step: 'switched off', title: `The old alphabet is back: ${right === ABC.length ? `all ${right} letters` : `${right} of ${ABC.length} letters`}`, body: `Nothing had to be learned again. The correction was only added on top. Without it the network is what it was, number for number. Switch it <b>on</b> again, or <b>teach it</b> something else at the top: the network stays, and another correction takes the place of this one.`, math: `numbers changed in the network:  0 of ${WHOLE}` };
}
const nothingOff = () => ({ step: 'every number moved', title: 'There is nothing to switch off', body: `The new shapes were not added to the network, they were written over it. Its old numbers are nowhere any more, unless somebody kept a copy of all ${N(WHOLE)}. Choose <b>a thin correction</b> above and press the switch again.` });
function walkWords(r) {
  const o = outcome(r), start = errorOver(S.base, S.goal, r.ids), best = leastError(S.left.sizes, r.rank, r.ids.length), step = `step ${r.n} of ${LESSON_STEPS}`, isThin = r.way === 'thin';
  if (!r.n) return isThin ? { step, title: 'The correction begins as nothing', body: `The wide table is all zeros, so tall times wide is zero too, and the network draws as before. The tall table holds small random numbers: if both were zero, neither could ever begin to move. The orange dots show what is wanted. Press <b>step</b> or <b>run</b>.`, math: `pixels:  off by ${f3(o.error)}` }
    : { step, title: 'A copy of the whole network', body: `It still draws the old alphabet. The orange dots show what is wanted. Every one of its ${N(WHOLE)} numbers may move now. Press <b>step</b> or <b>run</b>.`, math: `pixels:  off by ${f3(o.error)}` };
  const n = S.changed.length, end = done(r) ? (isThin && r.rank < S.need.count ? ` That is all rank ${r.rank} can do: ${f3(best)} is the least it can reach.` : ' It has arrived.') : '';
  return { step, title: `${o.changedRight} of ${n} changed ${n === 1 ? 'letter' : 'letters'} can be read`, body: `In each step the ${r.ids.length === ABC.length ? 'letters' : `${r.ids.length} changed letters`} are drawn, compared with what is wanted, and ${isThin ? `the ${N(numbers(r.rank))} numbers of the correction` : `all ${N(WHOLE)} numbers`} move a little to where the difference is smaller. ${isThin ? `The network’s own ${N(WHOLE)} numbers are used, but not moved.` : 'What the network knew before is overwritten little by little.'}${end}`, math: `at the start:  off by ${f3(start)}\nnow:           off by <em>${f3(o.error)}</em>${isThin ? `\nrank ${`${r.rank}:`.padEnd(9)} at least ${f3(best)}` : ''}` };
}
function rankWords() {
  const d = S.need.count, L = learnedHere(), worst = L.reduce((m, x) => Math.max(m, x.error - leastError(S.left.sizes, x.rank, shown().length)), 0), half = L.find(x => x.rank === S.rank), at = r => `rank ${`${r}:`.padEnd(4)} off by ${f3(leastError(S.left.sizes, r, shown().length))} at least`;
  if (!d) return { step: 'every rank', title: 'Nothing is to change yet', body: 'Choose something to teach, or go back to the letters and press some pixels.' };
  return { step: 'every rank', title: `At rank ${d} the error is gone`, body: `The thick line is the least error each rank can reach, worked out from the change itself, before any learning. The dots are corrections that were really learned: they land on the line${worst < 0.0025 ? '' : ' or close to it'}. This change goes in <b>${plural(d, 'direction')}</b>; the thin lines are the other lessons. ${numbers(d) > TABLE ? `At rank ${d} the correction holds ${N(numbers(d))} numbers, more than the table’s ${N(TABLE)}.` : `At rank ${d} the correction holds ${N(numbers(d))} numbers; the table has ${N(TABLE)}.`} Press anywhere to choose a rank.`, math: [...new Set([Math.max(1, Math.floor(d / 3)), Math.max(1, Math.floor(2 * d / 3)), d])].map(at).join('\n') };
}

/* ---------- start ---------- */
learn(1);
window.__aie = { S, letters, sum, need, ranks, runs, runOf, outcome, mixture, now, settled, learnedHere, bars: () => ({ ...barArea(need), n: slots() }), place: i => place(letters, i) };                    // for the page test
