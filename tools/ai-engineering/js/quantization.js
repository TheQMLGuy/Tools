// Quantization, seen on a small network that draws the alphabet. The network is in letters.js and learns when the page opens; the rounding
// is in quant.js (both checked in qa/aie, against finite differences and numpy). Every result named in a sentence is read from the state.
import { Plot, Transport, ui, theme, rng, esc, alpha, mix, clamp } from '../../../lab/lab.js';
import { ABC, HIDDEN, HIGH, LESSON, PIXELS, STEPS, WIDE, draw, fresh, learner, sheet } from './letters.js';
import { FULL, bestCut, flatten, judge, pattern, rebuild, roundLine, rowsOf } from './quant.js';
import { stageCard, storyCard, experiments, make, plural, plotKeys } from './aie.js';

const BITS = [32, 8, 6, 5, 4, 3, 2, 1], FAR = 10, STRAY = 8, SHAPES = sheet(ABC), WALK = 5;
// line: all numbers of the trained network; at: the largest of them; loose: what the visitor made of it (null = as learned); num: the number
// in hand; walk: null = the finished rounding, a number = that many steps shown; q: the rounding; job, full: the drawings after it and before.
const S = { seed: 1, bits: 4, per: 'all', cut: 1, loose: null, num: 7, view: 'letters', walk: null, ready: false, held: false, at: 0, taught: 0, net: null, line: null, rows: null, now: null, q: null, job: null, full: null, curve: null, next: null };
const N = n => Math.round(n).toLocaleString('en-US'), B = t => `<b>${esc(t)}</b>`, minus = t => String(t).replace('-', '−'), f3 = v => minus((Math.abs(v) < 0.0005 ? 0 : v).toFixed(3)), sig = v => minus(+v.toPrecision(4)), f1 = v => (+v.toPrecision(12)).toFixed(1);
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'), listed = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`), BLUE = () => theme.series(0), ORANGE = () => theme.series(1), AQUA = () => theme.series(2);
const FIRST = ABC.length * HIDDEN, rowOf = i => (i < FIRST ? Math.floor(i / HIDDEN) : ABC.length + Math.floor((i - FIRST) / PIXELS)), colOf = i => (i < FIRST ? i % HIDDEN : (i - FIRST) % PIXELS);
const rowName = g => (g < ABC.length ? `letter ${ABC[g]}` : `row ${g - ABC.length + 1} of the second table`), numName = i => (i < FIRST ? `letter ${ABC[rowOf(i)]}’s ${nth(colOf(i) + 1)} number` : `the ${nth(colOf(i) + 1)} number in ${rowName(rowOf(i))}`), Up = t => t[0].toUpperCase() + t.slice(1);
const net = line => rebuild(line, S.net), rulerNow = () => (S.bits === FULL ? null : S.q.rulers[S.q.of[S.num]]), marksOf = R => (R.signs ? 2 : 2 * R.top + 1), rulers = () => (S.per === 'row' ? S.rows.length : 1);

/* ---------- controls ---------- */
const side = document.querySelector('#side'), sizeHost = document.querySelector('#size'), viewBar = document.querySelector('#view'), lettersHost = document.querySelector('#letters'), sizesHost = document.querySelector('#sizes');
const dial = ui.seg('#dial', { options: BITS.map(b => [b, String(b)]), value: S.bits, onChange: b => { S.bits = b; changed(); } }); dial.el.querySelector('.lab-seg').setAttribute('aria-label', 'bits for each number');
const cost = ui.readout('#cost', [['less', 'times smaller'], ['good', 'letters readable'], ['num', 'error of a number'], ['dirt', 'error of a pixel']]);
const viewSeg = ui.seg(viewBar, { options: [['letters', 'the letters'], ['sizes', 'every size']], value: S.view, onChange: v => { S.view = v; S.walk = null; story.hush(); transport.pause(); transport.rearm(); show(); } });
const rulerCard = stageCard('#ruler', 'the ruler'), rowBtns = rulerCard.head.appendChild(make('div', 'qz-rows')), rulerHost = rulerCard.body.appendChild(make('div', 'lab-plot'));
const turnRow = d => { if (!S.rows) return; const n = S.rows.length, [a, b] = S.rows[(rowOf(S.num) + d + n) % n]; S.num = a + Math.min(colOf(S.num), b - a - 1); story.hush(); show(); };
const key = ui.legend(rulerCard.head, [['first table', BLUE], ['second table', AQUA], ['letter in hand', () => theme.c('--gilt')]]); key.classList.add('qz-key');
ui.button(rowBtns, { label: 'row before', onClick: () => turnRow(-1) }); ui.button(rowBtns, { label: 'next row', onClick: () => turnRow(1) });
const story = storyCard('#story');
const walkCard = ui.card(side, 'Follow the rounding');
const transport = new Transport(walkCard, { speed: 0.5, onStep: () => {
  if (!S.ready) return false; if (S.bits === FULL) { S.bits = 4; dial.set(4, true); refresh(); }
  S.walk = (S.walk ?? 0) + 1; story.hush(); toLetters(); if (S.walk === 3) glide(); show(); return S.walk >= WALK;
}, onReset: () => { S.walk = null; story.hush(); if (S.ready) show(); } });
const walkHint = walkCard.appendChild(make('div', 'lab-field-hint')); walkHint.style.minHeight = '48px';
const rulerSide = ui.card(side, 'The ruler');
const perSeg = ui.seg(rulerSide, { label: 'how many rulers', options: [['all', 'one for all'], ['row', 'one for each row']], value: S.per, onChange: v => { S.per = v; changed(); } });
const cutBox = ui.slider(rulerSide, { label: 'it ends at', min: 1, max: 100, step: 1, value: 100, format: v => `${v}% of the largest`, onInput: v => { S.cut = v / 100; changed(); } });
const looseBox = ui.slider(rulerSide, { label: 'the largest number', min: 1, max: FAR, step: 0.01, value: 1, format: v => f3(S.now ? Math.abs(S.now[S.at]) : v), onInput: v => { S.loose = v <= +looseBox.input.min + 0.005 ? null : v; changed(); } });
const bests = ui.row(rulerSide);
ui.button(bests, { label: 'at the least error', onClick: () => { if (S.ready) { S.cut = bestCut(S.now, S.rows, S); cutBox.set(100 * S.cut, true); changed(); } } });
ui.button(bests, { label: 'as learned', kind: 'ghost', onClick: () => { S.loose = null; S.cut = 1; cutBox.set(100, true); changed(); } });
const triesCard = ui.card(side, 'Try this');
const netCard = ui.card(side, 'The network');
netCard.appendChild(make('div', 'lab-field-hint', `Each letter has a row of ${HIDDEN} numbers in a first table. A second table turns those ${HIDDEN} into ${PIXELS} pixels. Both are learned here in your browser, in ${STEPS} steps. A pixel that comes out below 0 is shown as paper, one above 1 as ink. The <a href="lora.html">LoRA</a> page teaches this network new letters.`));
const netBtns = ui.row(netCard); ui.button(netBtns, { label: 'new network', onClick: () => learn(S.seed + 1) });
const pauseBtn = ui.button(netBtns, { label: 'pause', onClick: () => { S.held = !S.held; pauseBtn.textContent = S.held ? 'go on' : 'pause'; if (!S.held) requestAnimationFrame(lesson); show(); } });
const toLetters = () => { if (S.view !== 'letters') { S.view = 'letters'; viewSeg.set('letters', true); } };

/* ---------- learning, a few steps in each frame ---------- */
let teacher = null, turn = 0;
function learn(seed) {
  transport.reset(); Object.assign(S, { seed, ready: false, held: false, taught: 0, net: fresh(rng(seed)), loose: null, walk: null, curve: null }); toLetters(); story.hush();
  teacher = learner(S.net, SHAPES, LESSON); pauseBtn.disabled = false; pauseBtn.textContent = 'pause'; show(); requestAnimationFrame(lesson);
}
function lesson(now) {
  if (S.ready || S.held || now === turn) return; turn = now;                                          // one turn in a frame, also when “go on” is pressed twice
  const stop = performance.now() + 14; let n = 0; while (S.taught < STEPS && n++ < 12 && performance.now() < stop) { teacher.step(); S.taught++; }
  if (S.taught < STEPS) { letters.request(); requestAnimationFrame(lesson); return; }
  S.ready = true; pauseBtn.disabled = true; S.line = flatten(S.net); S.rows = rowsOf(S.net); S.at = 0; for (let i = 0; i < FIRST; i++) if (Math.abs(S.line[i]) > Math.abs(S.line[S.at])) S.at = i;
  looseBox.input.min = Math.abs(S.line[S.at]).toFixed(2); changed(); if (S.next) { const go = S.next; S.next = null; go(); }
}
/** Something was changed: round again and show the finished result. */
function changed() { if (!S.ready) return; S.walk = null; story.hush(); transport.pause(); transport.rearm(); refresh(); show(); }
function refresh() {
  S.now = S.line.slice(); if (S.loose !== null) S.now[S.at] = Math.fround(Math.sign(S.line[S.at]) * S.loose); looseBox.set(Math.abs(S.now[S.at]), true);
  S.q = roundLine(S.now, S.rows, S); S.full = judge(net(S.now), SHAPES); S.job = S.bits === FULL ? S.full : judge(net(S.q.out), SHAPES); S.curve = null;
}
const works = (line, o) => { const q = roundLine(line, S.rows, o), j = judge(net(q.out), SHAPES); return { q, good: j.good, dirt: j.dirt, bits: o.bits }; }, every = o => [1, 2, 3, 4, 5, 6, 7, 8].map(b => works(S.now, o(b)));
/** Every size from 1 bit to 8: for one ruler, for one ruler that ends at the least error, and for a ruler to each row. */
function curves() { return S.curve ??= { all: every(b => ({ bits: b, per: 'all', cut: 1 })), best: every(b => ({ bits: b, per: 'all', cut: bestCut(S.now, S.rows, { bits: b, per: 'all' }) })), row: every(b => ({ bits: b, per: 'row', cut: 1 })) }; }
/** The fewest bits down to which every letter can be read (9: not even with 8). */
const least = c => { let b = 9; while (b > 1 && c[b - 2].good === ABC.length) b--; return b; };

/* ---------- experiments ---------- */
function preset({ bits = 4, per = 'all', cut = 1, loose = null, view = 'letters', num = S.num }) {
  Object.assign(S, { bits, per, loose, view, num, walk: null, cut: 1 }); refresh(); S.cut = cut === 'best' ? bestCut(S.now, S.rows, S) : cut;
  dial.set(bits, true); perSeg.set(per, true); cutBox.set(100 * S.cut, true); viewSeg.set(view, true); changed();
}
const whenReady = go => () => { if (S.ready) go(); else { S.next = go; if (S.held) pauseBtn.click(); } }, tell = (step, title, body, math = sums()) => { story.say({ step, title, body, math }); show(); };
const readable = n => (n === ABC.length ? `all ${ABC.length} letters` : n ? `${n} of the ${ABC.length} letters` : 'not one letter'), owner = () => ABC[rowOf(S.at)], lostOnes = () => ABC.filter((c, i) => S.job.read[i] !== i);
experiments(triesCard, [
  { title: 'One number out of line', text: 'A single number, far too large for the rest.', run: whenReady(() => {
    preset({ num: S.at }); const was = S.q, before = S.job.good; preset({ loose: STRAY, num: S.at });
    tell('the stretched ruler', `One number, and ${S.job.good ? `only ${readable(S.job.good)}` : 'not one letter'} can be read`, `${B(Up(numName(S.at)))} was the largest, ${f3(S.line[S.at])}. Now it is ${f3(S.now[S.at])}. With 32 bits that would hurt nobody: ${readable(S.full.good)} could be read. But the ruler must reach it, so the step grew from ${sig(was.rulers[0].step)} to ${sig(S.q.rulers[0].step)}, and ${N(S.q.zeros)} of the ${N(S.now.length)} numbers land on zero. ${before === ABC.length ? 'All' : 'The other'} letters pay for one number of ${B(owner())}. The next two experiments repair it.`);
  }) },
  { title: 'A ruler for each row', text: 'The same stray number, but it has a ruler to itself.', run: whenReady(() => {
    preset({ loose: STRAY, num: S.at }); const bad = S.job.good; preset({ loose: STRAY, per: 'row', num: S.at }); const lost = lostOnes();
    tell('repair one', `${Up(readable(S.job.good))} can be read again`, `With one ruler for all it was ${bad ? readable(bad) : 'none'}. Now each of the ${S.rows.length} rows has its own ruler, just long enough for its own largest number. The stray number still spoils a row, the ${HIDDEN} numbers of ${B('letter ' + owner())}${lost.length === 1 && lost[0] === owner() ? ', and that letter is lost' : ', and no other'}. The price is ${S.rows.length} rulers of 4 bytes each. With rows as short as here that is much; in a large model a row holds thousands of numbers.`);
  }) },
  { title: 'End the ruler sooner', text: 'The same stray number, but the ruler does not go to meet it.', run: whenReady(() => {
    preset({ loose: STRAY, num: S.at }); const wide = S.q.rulers[0].step; preset({ loose: STRAY, cut: 'best', num: S.at }); const R = S.q.rulers[0], short = works(S.now, { bits: 4, per: 'all', cut: 0.03 });
    tell('repair two', `Cut off at ${Math.round(100 * S.cut)}%, and ${readable(S.job.good)} can be read`, `The ruler now ends at ${f3(R.end)}, and what lies beyond is put down to its last mark: ${plural(S.q.beyond, 'number')}. ${B(Up(numName(S.at)))} is written as ${f3(S.q.out[S.at])} instead of ${f3(S.now[S.at])}, and the others have finer steps again, ${sig(R.step)} and not ${sig(wide)}. Do not overdo it: <b>at 3%</b> the ruler cuts off ${N(short.q.beyond)} numbers, and ${short.good === ABC.length ? 'the pixels are twice as dirty' : `${short.good ? `only ${readable(short.good)}` : 'not one letter'} can be read`}.`);
  }) },
  { title: 'How low can it go?', text: 'Every size from 8 bits to 1, on one curve.', run: whenReady(() => { preset({ bits: 4, view: 'sizes' }); }) },
  { title: 'Rescue two bits', text: 'Three marks only. It depends on where they lie.', run: whenReady(() => {
    preset({ bits: 2 }); const bad = S.job.good, z = S.q.zeros, step = S.q.rulers[0].step, empty = S.job.pixels.d.every(v => Math.abs(v) < 0.05); preset({ bits: 2, cut: 'best' });
    tell('three marks', `The same 2 bits: ${bad ? readable(bad) : 'none'} readable before, ${S.job.good} now`, `Two bits give three marks: minus, zero and plus. With the outer two at the largest number, ${sig(step)}, every number below half of that went to zero: ${N(z)} of ${N(S.now.length)}. ${empty ? 'The sheet was empty.' : bad ? 'Most letters were lost.' : 'No letter was left.'} Now they lie at ${f3(S.q.rulers[0].end)}, nearer to where the numbers are, and ${readable(S.job.good)} can be read, in a list <b>${f1(4 * S.now.length / S.q.bytes)} times</b> smaller. The bits did not change; the ruler did.`);
  }) },
  { title: 'Only plus and minus', text: 'One bit for each number: nothing but its sign.', run: whenReady(() => {
    preset({ bits: 1 }); const a = S.q.rulers[0].step;
    tell('one bit', `${f1(4 * S.now.length / S.q.bytes)} times smaller, ${S.job.good} of ${ABC.length} letters readable`, `All that is left of a number is whether it was above or below zero. Every plus is taken as ${f3(a)} and every minus as ${f3(-a)}, the average size of the numbers. ${S.job.good >= 5 ? 'That any letter can still be read shows how much of what the network knows lies in the signs.' : 'That is too coarse for this network.'} Models meant for this are <b>trained with it</b> from the start, so that they learn to live with it.`);
  }) },
], { state: S, keep: ['bits', 'per', 'cut', 'loose', 'num', 'view'], redraw: () => whenReady(() => {
  dial.set(S.bits, true); perSeg.set(S.per, true); cutBox.set(100 * S.cut, true); viewSeg.set(S.view, true); changed();
})() });

/* ---------- the letters ---------- */
const COLS = 7, LINES = 4, cell = p => ({ w: p.w / COLS, h: p.h / LINES }), at = (p, X, Y, str, o) => { const w = p.world(X, Y); p.text(w.x, w.y, str, { avoid: false, ...o }); };
const letters = new Plot('#letters', { axes: false, grid: false, x: [0, 1], y: [0, 1], draw(p) { if (S.net) drawLetters(p); } });
/** The drawing on show: while learning the network as it is, during the first steps of the walk the one before rounding. */
const seen = () => (!S.ready ? { pixels: draw(S.net) } : S.walk !== null && S.walk < WALK ? S.full : S.job);
const place = (p, i) => { const c = cell(p), s = Math.floor(Math.min((c.w - 12) / WIDE, (c.h - 30) / HIGH)), x = (i % COLS) * c.w, y = Math.floor(i / COLS) * c.h; return { x, y, w: c.w, h: c.h, s, X: Math.round(x + (c.w - s * WIDE) / 2), Y: Math.round(y + (c.h - s * HIGH - 18) / 2 + 4) }; };
function drawLetters(p) {
  const { pixels, read } = seen(), g = p.g, ink = theme.c('--ink'), paper = theme.c('--plot-ground'), muted = theme.c('--ink-muted'), mine = S.ready ? rowOf(S.num) : -1, small = p.w < 420;
  ABC.forEach((c, i) => {
    const q = place(p, i), wrong = read && read[i] !== i;
    for (let k = 0; k < PIXELS; k++) { g.fillStyle = mix(paper, ink, clamp(pixels.d[i * PIXELS + k], 0, 1)); g.fillRect(q.X + (k % WIDE) * q.s, q.Y + Math.floor(k / WIDE) * q.s, q.s - 0.6, q.s - 0.6); }
    if (i === mine) { g.lineWidth = 2; g.strokeStyle = theme.c('--gilt'); g.strokeRect(q.x + 2, q.y + 2, q.w - 4, q.h - 4); }
    if (wrong) { g.lineWidth = 2.5; g.strokeStyle = ORANGE(); g.strokeRect(q.X - 4, q.Y - 4, WIDE * q.s + 8, HIGH * q.s + 7); }
    at(p, q.x + q.w / 2, q.Y + HIGH * q.s + (small ? 12 : 13), wrong ? (read[i] < 0 ? `${c}: lost` : `${c} → ${ABC[read[i]]}`) : c, { align: 'center', size: small ? 11.5 : 13, weight: wrong || i === mine ? 720 : 560, color: wrong || i === mine ? ink : muted });
  });
}
const letterAt = to => { const [X, Y] = letters.px(to.x, to.y), c = cell(letters), i = Math.floor(Y / c.h) * COLS + Math.floor(X / c.w); return i >= 0 && i < ABC.length ? { i, X, Y } : null; };
letters.on('click', to => { const h = letterAt(to); if (!h || !S.ready) return; S.num = h.i * HIDDEN + (S.num < FIRST ? colOf(S.num) : 0); story.hush(); show(); });
plotKeys(letters, { label: 'the letters', items: () => (S.ready && S.view === 'letters' ? ABC.map((_, i) => i) : []), spot: i => { const q = place(letters, i); return [q.x + q.w / 2, q.y + q.h / 2, Math.min(q.w, q.h) / 2 - 3]; }, start: () => Math.floor(S.num / HIDDEN) % ABC.length, name: i => `letter ${ABC[i]}` });
letters.on('move', to => {
  const h = letterAt(to); if (!h || !S.ready) return letters.tip(null); const q = place(letters, h.i), x = Math.floor((h.X - q.X) / q.s), y = Math.floor((h.Y - q.Y) / q.s); if (x < 0 || y < 0 || x >= WIDE || y >= HIGH) return letters.tip(null);
  const k = h.i * PIXELS + y * WIDE + x; letters.tip(`letter ${ABC[h.i]}, one pixel\ndrawn ${f3(seen().pixels.d[k])}\nshould be ${SHAPES.d[k]}`, to.x, to.y);
});
letters.on('leave', () => letters.tip(null));

/* ---------- the ruler ---------- */
const BASE = 0.60, LINE = 0.735, still = matchMedia('(prefers-reduced-motion: reduce)').matches; let moved = 1;                 // moved: how far the numbers have gone to their marks, 0 to 1
function glide() { if (still) return; moved = 0; const t0 = performance.now(), go = now => { moved = clamp((now - t0) / 700, 0, 1); ruler.request(); if (moved < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); }
/** The numbers on show: all of them, or the row in hand when every row has its own ruler. */
const onShow = () => (S.per === 'row' ? S.rows[rowOf(S.num)] : [0, S.now.length]), biggest = ([a, b]) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(S.now[i])); return m; };
const ruler = new Plot(rulerHost, { axes: false, grid: false, x: [-1, 1], y: [0, 1], draw(p) { if (S.ready) drawRuler(p); } });
function drawRuler(p) {
  const g = p.g, [a, b] = onShow(), R = rulerNow(), w = S.walk ?? 9, ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt');
  const base = Math.round(p.h * BASE), line = Math.round(p.h * LINE), X = v => p.px(v, 0)[0], few = b - a < 100, wide = few ? 8 : 4, mine = rowOf(S.num), small = p.w < 420, t = w === 3 ? moved : 1;
  // the numbers, heaped up where several lie at one place: the row in hand lowest
  const heaps = new Map(); for (let i = a; i < b; i++) { const k = Math.round(X(S.now[i]) / wide); if (!heaps.has(k)) heaps.set(k, []); heaps.get(k).push(i); }
  const high = Math.max(...[...heaps.values()].map(h => h.length)), up = Math.min(few ? 8 : 3.6, (base - 34) / high), r = few ? 3.6 : 1.7, kind = i => (!few && rowOf(i) === mine ? 2 : i < FIRST ? 1 : 0), past = i => R && !R.signs && w >= 1 && Math.abs(S.now[i]) > R.end;
  if (R && w >= 1 && !R.signs && R.end < biggest([a, b])) { g.fillStyle = alpha(ORANGE(), 0.13); g.fillRect(0, 0, X(-R.end), line); g.fillRect(X(R.end), 0, p.w, line); }
  if (R && w >= 3) { g.lineWidth = 1; g.strokeStyle = alpha(muted, few ? 0.7 : 0.4); g.beginPath(); for (const h of heaps.values()) for (const k of new Set(h.map(i => S.q.marks[i]))) { const x0 = X(S.now[h[0]]), x1 = X(k * R.step); g.moveTo(x0, base + 3); g.lineTo(x0 + (x1 - x0) * t, base + 3 + (line - 6 - base) * t); } g.stroke(); }
  for (const h of heaps.values()) { h.sort((i, j) => kind(j) - kind(i)); h.forEach((i, n) => { const k = kind(i); g.fillStyle = k === 2 ? gilt : past(i) ? ORANGE() : k ? BLUE() : AQUA(); g.beginPath(); g.arc(X(S.now[i]), base - 3 - n * up, r, 0, 7); g.fill(); }); }
  // the ruler: its line, its marks, and how many numbers each has
  const [e0, e1] = R && w >= 1 ? [X(-R.end), X(R.end)] : [0, p.w]; g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.moveTo(e0, line); g.lineTo(e1, line); if (R && w >= 1) for (const e of [e0, e1]) { g.moveTo(e, line - 8); g.lineTo(e, line + 8); } g.stroke();
  if (R && w >= 2) {
    const gap = Math.abs(X(R.step) - X(0)), ks = []; for (let k = -R.top; k <= R.top; k++) if (k || !R.signs) ks.push(k);
    if (gap >= 3.5) { g.lineWidth = gap < 8 ? 1 : 2; g.beginPath(); for (const k of ks) { g.moveTo(X(k * R.step), line - 6); g.lineTo(X(k * R.step), line + 6); } g.stroke(); } else { g.fillStyle = alpha(ink, 0.45); g.fillRect(e0, line - 5, e1 - e0, 10); }
    if (w === 2) at(p, p.w / 2, line + 24, R.signs ? 'two marks: minus and plus' : `${marksOf(R)} marks${gap < 3.5 ? ', too close to draw one by one' : ''}`, { align: 'center', size: 12.5, color: muted });
    else {
      const n = new Map(); for (let i = a; i < b; i++) n.set(S.q.marks[i], (n.get(S.q.marks[i]) || 0) + 1); const top = Math.max(...n.values()), room = p.h - line - 26, v = clamp(gap * 0.55, 1, 22);
      for (const [k, c] of n) { const x = X(k * R.step); g.fillStyle = faint; g.fillRect(x - v / 2, line + 9, v, Math.max(1.5, room * c / top)); if (gap >= 27) at(p, x, line + 17 + room * c / top, String(c), { align: 'center', size: 11.5, weight: 600, color: muted, mono: true }); }
    }
  } else if (!R) at(p, p.w / 2, line + 20, 'written with 32 bits, no number moves', { align: 'center', size: 12.5, color: muted });
  // the largest number of the first table, which can be pulled, and the number in hand
  const top = base - 3; if (S.at >= a && S.at < b) { const v = S.now[S.at], x = X(v), right = x > p.w / 2; p.dot(v, 1 - top / p.h, { shape: 'diamond', r: 7, color: gilt, ringColor: ink }); at(p, x, top - 18, small ? f3(v) : `the largest: ${f3(v)}`, { align: right ? 'right' : 'left', dx: right ? 10 : -10, bg: true, size: 12.5, weight: 700 }); }
  if (S.num >= a && S.num < b && S.num !== S.at) {
    const v = S.now[S.num], x = X(v); if (R && w >= 3) { const x1 = X(S.q.out[S.num]); g.strokeStyle = ink; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x, top); g.lineTo(x + (x1 - x) * t, top + (line - 5 - top) * t); g.stroke(); }
    g.strokeStyle = alpha(ink, 0.45); g.lineWidth = 1; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x, 22); g.lineTo(x, top - 7); g.stroke(); g.setLineDash([]);
    p.dot(v, 1 - top / p.h, { r: 5.5, color: gilt, ringColor: ink }); at(p, x, 13, R && w >= 3 ? `${f3(v)} becomes ${f3(S.q.out[S.num])}` : f3(v), { align: x > p.w * 0.7 ? 'right' : x < p.w * 0.3 ? 'left' : 'center', bg: true, size: 12.5, weight: 700 });
  }
}
const grip = () => (S.ready && S.at >= onShow()[0] && S.at < onShow()[1] ? [{ x: S.now[S.at], y: 1 - (Math.round(ruler.h * BASE) - 3) / ruler.h }] : []);
ruler.draggable(grip, { radius: 16, onTap: () => pickNumber(S.at), onDrag: (pt, i, to) => { const lo = +looseBox.input.min, v = clamp(to.x * Math.sign(S.line[S.at]), lo, FAR); S.loose = v <= lo + 0.005 ? null : v; changed(); } });
/** The number nearest to a place on the picture (across only); of several the one of the row in hand. */
const numberAt = to => { const [a, b] = onShow(), x = ruler.px(to.x, 0)[0]; let best = null, far = 9; for (let i = a; i < b; i++) { const d = Math.abs(ruler.px(S.now[i], 0)[0] - x) - (rowOf(i) === rowOf(S.num) ? 0.5 : 0); if (d < far) { far = d; best = i; } } return best; };
function pickNumber(i) { if (i === null) return; S.num = i; if (S.walk === null && S.bits !== FULL) story.say({ step: 'one number', ...oneNumber(i) }); else story.hush(); show(); }
ruler.on('click', to => S.ready && pickNumber(numberAt(to)));
ruler.on('move', to => { if (!S.ready) return; const i = numberAt(to); if (i === null) return ruler.tip(null); ruler.tip(`${numName(i)}\n${f3(S.now[i])}${S.bits === FULL ? '' : ` → ${f3(S.q.out[i])}`}`, S.now[i], 0.62); });
ruler.on('leave', () => ruler.tip(null));
plotKeys(ruler, { label: 'the numbers of the row in hand, by size', free: false, items: () => { if (!S.ready) return []; const [a, b] = S.rows[rowOf(S.num)]; return Array.from({ length: b - a }, (_, k) => a + k).sort((x, y) => S.now[x] - S.now[y]); }, spot: i => [ruler.px(S.now[i], 0)[0], ruler.h * BASE - 7, 6], start: () => { const [a, b] = S.rows[rowOf(S.num)]; return Array.from({ length: b - a }, (_, k) => a + k).sort((x, y) => S.now[x] - S.now[y]).indexOf(S.num); }, look: null, name: i => `${numName(i)}, ${f3(S.now[i])}${S.bits === FULL ? '' : ` becomes ${f3(S.q.out[i])}`}`, press: pickNumber });

/* ---------- every size ---------- */
const sizes = new Plot('#sizes', { avoid: true, x: [0.5, 8.5], y: [0, 0.7], pad: [16, 16, 44, 58], xLabel: 'bits for each number', yLabel: 'error of a pixel', draw(p) { if (S.ready && S.view === 'sizes') drawSizes(p); } });
const WAYS = { all: ['one ruler, to the largest number', ORANGE], best: ['one ruler, ended at the least error', AQUA], row: ['a ruler for each row', BLUE] }, wayNow = () => (S.per === 'row' ? 'row' : S.cut < 1 ? 'best' : 'all');
function drawSizes(p) {
  const C = curves(), muted = theme.c('--ink-muted'), T = C[wayNow()], X = p.w - 26;
  for (const [k, [, color]] of Object.entries(WAYS)) { p.path(C[k].map(t => [t.bits, t.dirt]), { color: color(), width: k === wayNow() ? 4 : 2 }); for (const t of C[k]) p.dot(t.bits, t.dirt, { r: 4, color: color() }); }
  if (S.bits <= 8) p.dot(S.bits, S.job.dirt, { r: 9, color: theme.c('--gilt'), ringColor: theme.c('--ink') });
  for (const t of T) p.text(t.bits, t.dirt, String(t.good), { dy: -18, align: 'center', bg: true, size: 13, weight: 720 });
  Object.values(WAYS).forEach(([name, color], i) => { const y = 30 + 20 * i; at(p, X - 24, y, name, { align: 'right', size: 12.5 }); p.g.fillStyle = color(); p.g.fillRect(X - 18, y - 2, 18, 4); });
  at(p, X, 96, 'the numbers on the thick line:', { align: 'right', size: 12.5, color: muted }); at(p, X, 113, `how many of ${ABC.length} letters can be read`, { align: 'right', size: 12.5, color: muted });
}
const sizeAt = to => { const C = curves(), [X, Y] = sizes.px(to.x, to.y); let best = null, far = 18; for (const k of Object.keys(WAYS)) for (const t of C[k]) { const [x, y] = sizes.px(t.bits, t.dirt), d = Math.hypot(x - X, y - Y); if (d < far) { far = d; best = { k, t }; } } return best; };
sizes.on('move', to => { const h = S.ready && sizeAt(to); if (h) sizes.tip(`${plural(h.t.bits, 'bit')}, ${WAYS[h.k][0]}\npixel error ${f3(h.t.dirt)}\n${h.t.good} of ${ABC.length} letters\n${N(h.t.q.bytes)} bytes`, h.t.bits, h.t.dirt); else sizes.tip(null); });
sizes.on('leave', () => sizes.tip(null));

/* ---------- drawing the page ---------- */
const put = (e, html) => { if (e.dataset.was !== html) { e.dataset.was = html; e.innerHTML = html; } }, text = (e, t) => { if (e.textContent !== t) e.textContent = t; };       // written only when changed: writing is slow with a screen reader
function show() {
  lettersHost.hidden = S.view !== 'letters'; sizesHost.hidden = S.view !== 'sizes'; letters.request();
  if (!S.ready) return story.show({ step: S.held ? 'paused' : 'learning', title: 'The network is learning to draw', body: `It began with random numbers. In each step all ${N(FIRST + HIDDEN * PIXELS)} of them move a little, so that the drawings come nearer to the letters. ${S.held ? `It stands at step ${S.taught} of ${STEPS}, until you press <b>go on</b>.` : 'This takes a moment.'}` });
  const c = 4 * S.now.length, q = S.q, w = S.walk ?? 9, [a, b] = onShow(), X = Math.max(biggest([a, b]), S.bits === FULL ? 0 : rulerNow().end) * 1.07, R = 4 * q.rulers.length, wide = v => `${(100 * v / c).toFixed(2)}%`; ruler.setView({ x: [-X, X] }); sizes.setView({ y: [0, innerWidth < 640 ? 1 : 0.7] });                      // on a phone the legend needs room above the curves
  if (!sizeHost.children.length) sizeHost.innerHTML = '<b>as learned, 32 bits</b><u><i></i></u><span></span><b></b><u><i></i><i></i></u><span></span>';                      // kept between redraws, so that the bars glide
  const [, b0, n0, l1, b1, n1] = sizeHost.children, bar = (i, v, color) => { i.style.width = wide(v); i.style.setProperty('--c', color); };
  bar(b0.firstChild, c, theme.c('--ink-faint')); bar(b1.children[0], q.bytes - R, theme.c('--gilt')); bar(b1.children[1], R, BLUE()); text(n0, `${N(c)} bytes`); text(l1, S.bits === FULL ? 'now the same' : `now, ${plural(S.bits, 'bit')}`); text(n1, `${N(q.bytes)} bytes`);
  cost.set('less', f1(c / q.bytes), true); cost.set('good', `${S.job.good} of ${ABC.length}`, true); cost.set('num', f3(q.error.all)); cost.set('dirt', f3(S.job.dirt));
  rulerCard.title(S.per === 'row' ? `the ruler of ${rowName(rowOf(S.num))}, ${b - a} numbers` : 'one ruler, all numbers'); rowBtns.style.display = S.per === 'row' ? '' : 'none'; key.style.display = S.per === 'row' ? 'none' : '';
  cutBox.input.disabled = bests.firstChild.disabled = S.bits === FULL || S.bits === 1;
  put(walkHint, S.walk === null ? `Start here: ${S.bits > 3 ? 'take bits away with the buttons at the top.' : 'press other bits at the top, or change the ruler below.'} Or press <b>step</b> to follow one number.` : w >= WALK ? 'That was all of it. Press <b>reset</b>, or try an experiment below.' : 'Press <b>step</b> for the next part, or <b>run</b> to go to the end.');
  story.show(S.walk !== null ? walkWords(w) : S.view === 'sizes' ? sizeWords() : result());
}
theme.onChange(() => S.net && show());

/* ---------- the story ---------- */
function sums() {
  const n = S.now.length, q = S.q; if (S.bits === FULL) return `size:  ${n} numbers × 32 bits ÷ 8 = <em>${q.bytes}</em> bytes`;
  const R = rulerNow();
  return `size:   ${n} × ${S.bits} ÷ 8 + ${q.rulers.length} × 4 = <em>${q.bytes}</em> bytes\n${R.signs ? `marks:  plus and minus ${f3(R.step)}, the average size` : `step:   ${f3(R.end)} ÷ ${R.top} = <em>${sig(R.step)}</em>${S.per === 'row' ? `, for ${rowName(rowOf(S.num))}` : ''}`}\nerror:  ${f3(q.error.all)} a number, ${f3(S.job.dirt)} a pixel`;
}
const nextUp = () => { if (S.per === 'all' && S.cut === 1 && S.job.good < 20 && S.bits > 1) return ' Now give each row <b>its own ruler</b>, or let the ruler <b>end sooner</b>.'; const k = BITS.indexOf(S.bits); return k < BITS.length - 1 ? ` Now press <b>${BITS[k + 1]}</b>.` : ' Go back up, and try <b>one for each row</b>.'; };
function result() {
  const n = S.now.length, job = S.job, all = ABC.length, lost = lostOnes(), blank = lost.filter(c => job.read[ABC.indexOf(c)] < 0).length;
  if (S.bits === FULL) return { step: 'as learned', title: job.good === all ? 'Every letter is sharp' : `${Up(readable(job.good))} can be read`, body: `The network holds ${N(n)} numbers, each written with 32 bits, ${N(4 * n)} bytes in all. Does it need them? Press <b>8</b> at the top, then <b>4</b>, <b>3</b> and <b>2</b>. Watch the letters, and the numbers on their ruler.`, math: sums() };
  const R = rulerNow(), less = f1(4 * n / S.q.bytes), gone = lost.length > 4 ? `${lost.length} letters are lost` : `${listed(lost)} ${lost.length === 1 ? 'is' : 'are'} lost`, title = job.good === all ? `${less} times smaller, and every letter can be read` : job.good ? `${less} times smaller, but ${gone}` : `${less} times smaller, and nothing left to read`;
  const how = R.signs ? 'Only the sign of each number is kept.' : `Every number has moved to the nearest of ${marksOf(R)} marks${S.per === 'row' ? ' on the ruler of its row' : ''}.`;
  const dirt = S.q.zeros > 0.8 * n ? `${S.per === 'row' ? '' : `The marks lie ${sig(R.step)} apart, and what is smaller than half of that falls to zero: `}${N(S.q.zeros)} of the ${N(n)} numbers${S.per === 'row' ? ' are zero now' : ''}. What is not there cannot draw.`
    : job.dirt < 0.03 ? `A pixel, 0 for paper and 1 for ink, is typically off by ${f3(job.dirt)}: too little to see.` : `The small errors add up in every pixel and show as grey dirt: from 0 for paper to 1 for ink, a pixel is typically off by ${f3(job.dirt)}.`;
  const why = job.good && lost.length ? ` ${lost.length > 4 ? `${lost.length} drawings are` : lost.length === 1 ? `The drawing of ${lost[0]} is` : `The drawings of ${listed(lost)} are`} now nearer to ${blank === lost.length ? 'empty paper than to the letter' : blank ? 'another letter, or to empty paper' : 'another letter'}.` : S.q.beyond && !R.signs ? ` ${Up(plural(S.q.beyond, 'number'))} beyond the end of the ruler ${S.q.beyond === 1 ? 'was' : 'were'} put down to the last mark.` : '';
  return { step: 'result', title, body: `${how} ${dirt}${why}${nextUp()}`, math: sums() };
}
/** One number’s way to its mark, written out. */
function oneNumber(i) {
  const v = S.now[i], R = S.q.rulers[S.q.of[i]], k = S.q.marks[i], o = S.q.out[i], off = `${f3(v)} ${o < 0 ? '+' : '−'} ${f3(Math.abs(o))} = <em>${f3(+f3(v).replace('−', '-') - +f3(o).replace('−', '-'))}</em>`;
  if (R.signs) return { title: `${Up(numName(i))} keeps its sign`, body: `It was ${B(f3(v))}. All that is kept is that it lies ${v < 0 ? 'below' : 'above'} zero, in one bit: <b>${pattern(k, 1)}</b>. When the network is used, it is taken as ${B(f3(o))}, the average size with that sign.`, math: `off by:  ${off}` };
  return { title: `${Up(numName(i))}: ${f3(v)} becomes ${f3(o)}`, body: Math.abs(v) > R.end ? `It lies beyond the end of the ruler, so it is put down to the last mark, number ${minus(k)}. That is written as <b>${pattern(k, S.bits)}</b>, ${S.bits} bits.` : `Measured in steps it is ${minus((v / R.step).toFixed(2))}, and the nearest mark is number ${minus(k)}. Only that is written down, as <b>${pattern(k, S.bits)}</b>, ${S.bits} bits. When the network is used, ${minus(k)} is multiplied by the step again.`,
    math: `in steps:  ${f3(v)} ÷ ${sig(R.step)} = <em>${minus((v / R.step).toFixed(2))}</em>\nback:      ${minus(k)} × ${sig(R.step)} = <em>${f3(o)}</em>\noff by:    ${off}` };
}
function walkWords(w) {
  const R = rulerNow(), step = `step ${w} of ${WALK}`, n = S.now.length, [a, b] = onShow(), whose = S.per === 'row' ? `the ${b - a} numbers of ${rowName(rowOf(S.num))}` : `all ${N(n)} numbers`, bits = plural(S.bits, 'bit'), k = S.q.marks[S.num];
  if (w === 1) return R.signs ? { step, title: 'Find the average size', body: `With one bit there is room for a sign and nothing else. So the two marks are laid at the average size of ${whose}, one with a plus and one with a minus. The letters in the picture are still the ones the network drew before.`, math: `average size:  <em>${f3(R.step)}</em>` }
    : { step, title: S.cut < 1 ? 'Decide where the ruler ends' : 'Find the largest number', body: `${S.cut < 1 ? `The largest of ${whose} is ${f3(R.largest)}, but the ruler is told to end at ${Math.round(100 * S.cut)}% of it.` : `The ruler must reach every one of ${whose}, so the largest decides how long it is, whatever its sign.`} It reaches equally far to both sides of zero. The letters in the picture are still the ones the network drew before.`, math: S.cut < 1 ? `end:  ${f3(R.largest)} × ${S.cut.toFixed(2)} = <em>${f3(R.end)}</em>` : `largest:  <em>${f3(R.largest)}</em>\nruler:    from ${f3(-R.end)} to ${f3(R.end)}` };
  if (w === 2) return R.signs ? { step, title: 'Lay two marks', body: 'One bit can be 0 or 1, so there are two marks and no more: 0 stands for minus, 1 for plus. There is no mark for zero.', math: `marks:  ${f3(-R.step)} and ${f3(R.step)}` }
    : { step, title: `Lay ${marksOf(R)} marks on it`, body: `${Up(bits)} can be filled with 0 and 1 in ${N(2 ** S.bits)} ways, and each way can stand for one mark. One is left out, so that there ${R.top === 1 ? 'is 1' : `are ${R.top}`} on each side and one at zero. The distance between two marks is the <b>step</b>. Nothing in between can be written.`, math: `ways:   ${Array(S.bits).fill(2).join(' × ')} = ${2 ** S.bits}\nmarks:  ${2 ** S.bits} − 1 = <em>${marksOf(R)}</em>\nstep:   ${f3(R.end)} ÷ ${R.top} = <em>${sig(R.step)}</em>` };
  if (w === 3) { let zero = 0; for (let i = a; i < b; i++) if (!S.q.marks[i]) zero++; return { step, title: 'Move every number to its nearest mark', body: `Take the one in hand, ${B(numName(S.num))}. ${R.signs ? `It is ${f3(S.now[S.num])}, so it goes to the ${S.now[S.num] < 0 ? 'minus' : 'plus'} mark.` : `It is ${f3(S.now[S.num])}, and becomes ${f3(S.q.out[S.num])}.`} The bars under the ruler show how many numbers have come to each mark${R.signs ? '' : `; ${N(zero)} ${zero === 1 ? 'is' : 'are'} now exactly zero`}.`, math: oneNumber(S.num).math }; }
  if (w === 4) return { step, title: 'Keep only the number of the mark', body: `For the one in hand that is ${R.signs ? `the sign, <b>${pattern(k, 1)}</b>` : `mark ${minus(k)}, written <b>${pattern(k, S.bits)}</b>`}: ${bits} where there were 32. The step itself is kept once for each ruler, with 32 bits. Eight bits make one byte.`, math: `numbers:  ${n} × ${S.bits} ÷ 8 = ${n * S.bits / 8}\nrulers:   ${rulers()} × 4 = ${4 * rulers()}\nbytes:    ${n * S.bits / 8} + ${4 * rulers()} = <em>${S.q.bytes}</em>, before ${4 * n}` };
  const g = rowOf(S.num) < ABC.length ? rowOf(S.num) : 0, ink = (j, i) => clamp(j.pixels.d[g * PIXELS + i], 0, 1), off = i => Math.abs(ink(S.job, i) - ink(S.full, i)); let bad = 0; for (let i = 0; i < PIXELS; i++) if (off(i) > off(bad)) bad = i;
  return { step, title: 'Draw with the rounded numbers', body: `Every mark is multiplied by the step again, and the network draws as before. Each pixel is a sum of ${HIDDEN} products, and a small error went into each of them. The pixel of ${B(ABC[g])} that changed most was ${f3(ink(S.full, bad))} and is now ${f3(ink(S.job, bad))}. ${Up(readable(S.job.good))} can still be read.`, math: sums() };
}
function sizeWords() {
  const C = curves(), T = C[wayNow()], low = least(T), say = b => (b > 8 ? 'more than 8 bits' : plural(b, 'bit')), ratio = b => `from ${b + 1} to ${b} bits:  ${T[b - 1].dirt.toFixed(4)} ÷ ${T[b].dirt.toFixed(4)} = <em>${(T[b - 1].dirt / T[b].dirt).toFixed(2)}</em>`;
  return { step: 'every size', title: `Every letter can be read down to ${say(low)}`, body: `Each bit taken away lays the marks about twice as far apart, and the error of a pixel about doubles. For a while nobody sees it; then the letters go. ${C.row.every((t, i) => i < 2 || t.dirt < C.all[i].dirt) ? 'From 3 bits up, a <b>ruler for each row</b> is always better than one for all.' : 'A <b>ruler for each row</b> is mostly better than one for all.'} With 2 bits the best is ${best2(C)}. The large dot is what you have chosen at the top.`, math: [6, 5, 4].map(ratio).join('\n') };
}
const best2 = C => { const k = Object.keys(WAYS).sort((a, b) => C[b][1].good - C[a][1].good || C[a][1].dirt - C[b][1].dirt)[0]; return `${WAYS[k][0]}: ${C[k][1].good} of ${ABC.length}`; };

/* ---------- start ---------- */
learn(1);
window.__aie = { S, letters, ruler, sizes, curves, place: i => place(letters, i) };                    // for the page test
