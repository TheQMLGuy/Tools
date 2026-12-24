// Near-duplicates, three views on one stage: two short lines letter by letter (the edit table), two texts by fingerprint (lotteries, bands and the
// S-shaped chance of being caught), and a pile of texts in which only pairs that share a band are compared. The maths is in copies.js (checked
// against nltk, Python sets and counted frequencies in qa/aie), the texts in pile.js. Every number in a sentence is read from the state.
import { Plot, Transport, ui, theme, rng, esc, alpha, clamp } from '../../../lab/lab.js';
import { editTable, waysInto, wayBack, countWays, pieces, overlap, stretches, stir, lotteries, ticket, TOP, fingerprint, numberOf, numbersOf, equal, chance, sharedBands, boxes, candidates, allOverlaps, pairKey } from './copies.js';
import { makePile, SPOIL, REWORDED, EDITED, noteOf } from './pile.js';
import { stageCard, storyCard, experiments, make, nearestDot, plural, f3, fillIn, plotKeys } from './aie.js';

const LINES = { slip: ['The grey cat sat down', 'A gray cat sits down'], one: ['nearly the same', 'nearly the sane'], swap: ['salt and pepper', 'pepper and salt'] }, MOST = 256, LENGTHS = [16, 32, 64, 128, 256], CUTS = [1, 2, 4, 8, 16];
// view: letters, print or pile. walk: null = finished, a number = that many steps taken. a, b: the two lines; at: the square pressed in the table. one, two: the two texts;
// n numbers in a fingerprint, cut into bands of `rows`; k: letters in a piece; seed: which lotteries; look: the lottery on show; was: the curve before the last turn of a dial.
// size, stock: how many texts lie in the pile, and which; line: the overlap from which a pair counts as a copy; pick: the pair pressed.
const S = { view: 'letters', walk: null, a: LINES.slip[0], b: LINES.slip[1], at: null, one: '', two: '', n: 64, rows: 4, k: 5, seed: 1, look: 0, was: null, size: 240, stock: 3, line: 0.5, pick: null };
const N = v => Math.round(v).toLocaleString('en-US'), tidy = v => Number(v.toPrecision(10)), B = t => `<b>${esc(t)}</b>`, sup = n => String(n).replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]), f4 = v => tidy(v).toFixed(4), r3 = v => f3(tidy(v));
const pc = v => (v > 0 && v < 0.0005 ? '<0.1%' : v < 1 && v >= 0.9995 ? '>99.9%' : `${tidy(100 * v).toFixed(1)}%`), pcs = v => pc(v).replace('<', '&lt;').replace('>', '&gt;'), whole = v => `${Math.round(tidy(100 * v))}%`, seen = t => t.replace(/ /g, '␣'), Q = t => `“${esc(seen(t))}”`;
const BLUE = () => theme.series(0), ORANGE = () => theme.series(1), VIOLET = () => theme.series(6), GOLD = () => theme.c('--gilt'), bands = () => S.n / S.rows, $ = s => document.querySelector(s);
const HOW = { change: ['changed', VIOLET, 7], drop: ['dropped', BLUE, 1], add: ['added', ORANGE, 2] };

/* ---------- controls ---------- */
const VIEWS = [['letters', 'letter by letter'], ['print', 'by fingerprint'], ['pile', 'a whole pile']];
const viewSeg = ui.seg('#view', { options: VIEWS, value: S.view, onChange: v => { S.view = v; S.walk = null; touched(); show(); } });
const tools = Object.fromEntries(VIEWS.map(([v]) => [v, ui.row('#tools')])), side = $('#side');
for (const [k, label] of [['one', 'one slip'], ['slip', 'six edits'], ['swap', 'changed places']]) ui.button(tools.letters, { label, onClick: () => lines(...LINES[k]) });
let turn = 0; const spoil = (label, fn) => ui.button(tools.print, { label, onClick: () => { S.two = fn(S.two).text; changedText(); } });
spoil('a typo', t => SPOIL.typos(t, rng(900 + turn++), 1)); spoil('cut a sentence', t => SPOIL.shorter(t, rng(900 + turn++))); spoil('add an advert', t => SPOIL.advert(t)); spoil('turn it round', t => SPOIL.turned(t)); spoil('start again', () => ({ text: S.one }));
ui.button(tools.pile, { label: 'other texts', onClick: () => { S.stock++; S.pick = null; settled(); } });
const lineBox = (key, label) => {
  const b = $('#pair').appendChild(make('div', 'aie-ask')), l = b.appendChild(make('label')), i = b.appendChild(make('input', 'lab-input')); l.textContent = label; l.htmlFor = i.id = 'nd-' + key; i.type = 'text'; i.maxLength = 48; i.autocomplete = 'off'; i.spellcheck = false; i.value = S[key];
  i.addEventListener('input', () => { S[key] = i.value; S.at = null; S.walk = null; touched(); show(); }); return i;
};
const line = { a: lineBox('a', 'original'), b: lineBox('b', 'copy') }, box = {};
for (const [key, title, what, color] of [['one', 'the original', 'not in the copy', 1], ['two', 'the copy', 'not in the original', 2]]) {
  const c = stageCard('#texts', title), host = c.body.appendChild(make('div', 'nd-text', '<div aria-hidden="true"></div>')), t = host.appendChild(make('textarea')); t.maxLength = 900; t.spellcheck = false; t.setAttribute('aria-label', title);
  const key_ = c.head.appendChild(make('span', 'nd-key', `<i></i>${what}`)); key_.style.setProperty('--c', `var(--s${color})`); host.style.setProperty('--c', `var(--s${color})`);
  t.addEventListener('input', () => { S[key] = t.value; changedText(); }); box[key] = t; t.under = host.firstChild;
}
const runCard = ui.card(side, 'Step by step');
const transport = new Transport(runCard, { speed: 6, onStep: () => { S.walk = (S.walk ?? 0) + 1; S.at = null; S.pick = null; story.hush(); if (S.view === 'print' && S.walk > 1 && S.walk <= S.n + 1) S.look = S.walk - 2; show(); return S.walk >= total(); }, onReset: () => { S.walk = null; touched(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const dials = ui.card(side, 'The fingerprint'), dialCard = dials.parentElement;
const nSeg = ui.seg(dials, { label: 'numbers in a fingerprint', options: LENGTHS.map(n => [n, String(n)]), value: S.n, onChange: n => turned(() => { S.n = n; }) });
const rowSeg = ui.seg(dials, { label: 'numbers in a band', options: CUTS.map(n => [n, String(n)]), value: S.rows, onChange: r => turned(() => { S.rows = r; }) });
const cutHint = dials.appendChild(make('div', 'lab-field-hint'));
const triesCard = ui.card(side, 'Try this');
const pileCard = ui.card(side, 'The pile'), sizeSeg = ui.seg(pileCard, { label: 'texts', options: [[60, '60'], [120, '120'], [240, '240']], value: S.size, onChange: v => { S.size = v; S.pick = null; settled(); } });
const lineDial = ui.slider(pileCard, { label: 'a copy shares at least', min: 20, max: 90, step: 5, value: 100 * S.line, format: v => `${v}%`, onInput: v => { S.line = v / 100; touched(); show(); }, hint: 'Pairs with less in common are not worth comparing.' });
const moreCard = ui.card(side, 'Pieces and lotteries'), kDial = ui.slider(moreCard, { label: 'letters in a piece', min: 2, max: 12, step: 1, value: S.k, format: v => String(v), onInput: v => { S.k = v; settled(); } });
ui.button(ui.row(moreCard), { label: 'draw all lots again', title: 'the same texts, other tickets', onClick: () => { S.seed++; settled(); } });
const cardL = stageCard('#card', 'from the original to the copy'), edits = cardL.body.appendChild(make('p', 'nd-edits')), footL = cardL.body.appendChild(make('p', 'nd-foot'));
const cardP = stageCard('#card', 'how much the two share'), verdict = cardP.head.appendChild(make('span', 'nd-verdict')), bars = cardP.body.appendChild(make('div', 'nd-bars')), footP = cardP.body.appendChild(make('p', 'nd-foot'));
const cardW = stageCard('#card', ''), ways = cardW.body.appendChild(make('div')), wayBtns = ui.row(cardW.head);
ui.button(wayBtns, { label: 'open these two', title: 'look at both under “by fingerprint”', onClick: () => { const [i, j] = both(S.pick); S.one = pile.texts[i].text; S.two = pile.texts[j].text; S.view = 'print'; viewSeg.set('print', true); S.walk = null; S.pick = null; touched(); show(); } });
ui.button(wayBtns, { label: 'close', onClick: () => { S.pick = null; story.hush(); show(); } });
const queueCard = stageCard('#queue', ''), queue = queueCard.body; queue.className = 'nd-queue'; ui.button(ui.row(queueCard.head), { label: 'other lotteries', title: 'the same texts, other tickets', onClick: () => { S.seed++; settled(); } });
const story = storyCard('#story');

function touched() { story.hush(); transport.pause(); transport.rearm(); }
function changedText() { S.walk = null; touched(); show(); }
function lines(a, b) { S.a = line.a.value = a; S.b = line.b.value = b; S.at = null; S.walk = null; touched(); show(); }
/** A dial of the fingerprint was turned: remember the curve as it was, to show how it shifts. */
function turned(fn) { const was = { rows: S.rows, bands: bands() }; fn(); if (S.rows > S.n) S.rows = S.n; if (was.rows !== S.rows || was.bands !== bands()) S.was = was; settled(); }
function settled() { S.walk = null; S.look = Math.min(S.look, S.n - 1); touched(); show(); }

/* ---------- what is worked out, each thing once until its settings change ---------- */
const memo = {}, kept = (name, key, work) => { const m = memo[name]; if (m && m.key === key) return m.value; const value = work(); memo[name] = { key, value }; return value; };
const table = () => kept('table', S.a + '\n' + S.b, () => { const T = editTable(S.a, S.b), way = wayBack(T); return { T, way, m: T.a.length, n: T.b.length, ways: countWays(T), tally: Object.fromEntries(['keep', 'change', 'drop', 'add'].map(o => [o, way.filter(s => s.op === o).length])) }; });
/** Both texts of the second view: pieces, overlap, fingerprints. */
const two = () => kept('two', [S.k, S.seed, S.one, S.two].join('\u0000'), () => {
  const A = pieces(S.one, S.k), Z = pieces(S.two, S.k), L = lotteries(MOST, S.seed), all = [...new Set([...A.set, ...Z.set])].map(p => ({ p, x: numberOf(p), who: A.set.has(p) ? (Z.set.has(p) ? 'both' : 'one') : 'two' }));
  return { A, B: Z, L, all, o: overlap(A.set, Z.set), F: fingerprint(numbersOf(A.set), L), G: fingerprint(numbersOf(Z.set), L), edits: editTable(S.one, S.two).distance, long: Math.max(Array.from(S.one).length, Array.from(S.two).length), ready: A.set.size > 0 && Z.set.size > 0 };
});
/** Lottery i: all pieces of both texts by their tickets, lowest first. */
const lottery = i => { const t = two(); return t.all.map(q => ({ ...q, t: ticket(q.x, t.L[i]) })).sort((x, y) => x.t - y.t); };
const caught = () => (two().ready ? sharedBands(two().F, two().G, S.rows, S.n) : []), same = (n = S.n) => (two().ready ? equal(two().F, two().G, n) : 0);
let pile = null; const texts = () => kept('texts', S.size + '|' + S.stock, () => makePile(S.size, rng(S.stock)));
/** The pile with its fingerprints and every true overlap. */
const needPile = () => kept('pile', [S.size, S.stock, S.k, S.seed].join('|'), () => { const T = texts(), sets = T.map(t => pieces(t.text, S.k).set), L = lotteries(MOST, S.seed); return { texts: T, sets, prints: sets.map(s => fingerprint(numbersOf(s), L)), truth: allOverlaps(sets), found: new Map() }; });
const both = key => [Math.floor(key / S.size), key % S.size], shareOf = key => (pile.truth.get(key) || { share: 0 }).share, allPairs = n => n * (n - 1) / 2;
const met = rows => { const key = S.n + '|' + rows; if (!pile.found.has(key)) pile.found.set(key, candidates(pile.prints, rows, S.n)); return pile.found.get(key); };
/** What one way of cutting comes to, after the first `upto` bands: pairs compared, copies found and missed, pairs compared for nothing. */
function result(rows = S.rows, upto = Infinity) {
  let compared = 0, found = 0, copies = 0; for (const [k, b] of met(rows)) if (b < upto) { compared++; if (shareOf(k) >= S.line) found++; } for (const o of pile.truth.values()) if (o.share >= S.line) copies++;
  return { compared, found, copies, missed: copies - found, idle: compared - found, all: allPairs(S.size) };
}
const turning = (rows, b) => (1 - 0.5 ** (1 / b)) ** (1 / rows);                                  // the overlap with an even chance of being caught
const total = () => (S.view === 'letters' ? table().m * table().n + 2 : S.view === 'print' ? S.n + 2 : bands() + 1);
/** The edit table as far as the walk has filled it. */
function filled() { const { m, n } = table(), w = S.walk; if (w === null || w >= m * n + 2) return { i: m, j: n, all: true, way: true }; if (w <= 1) return { i: 0, j: n, all: m * n === 0, way: false }; return { i: Math.floor((w - 2) / n) + 1, j: (w - 2) % n + 1, all: false, way: false }; }

/* ---------- picture 1: the edit table ---------- */
let geo = null; const plotT = new Plot('#table', { axes: false, grid: false, draw: p => { if (S.view === 'letters') drawTable(p); } });
function drawTable(p) {
  const { T, way, m, n } = table(), f = filled(), g = p.g, s = Math.min(38, Math.floor(Math.min((p.w - 12) / (n + 2), (p.h - 12) / (m + 2)))), X0 = Math.round((p.w - s * (n + 2)) / 2), Y0 = Math.round((p.h - s * (m + 2)) / 2), top = Math.max(1, m, n), ink = theme.c('--ink'), muted = theme.c('--ink-muted'), onWay = new Map(way.map(w => [w.i * 1000 + w.j, w]));
  geo = { s, X0, Y0, m, n }; const X = j => X0 + (j + 1) * s, Y = i => Y0 + (i + 1) * s, font = (z, w = 600) => { g.font = `${w} ${Math.round(z)}px ${theme.c('--font-mono')}`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
  const hand = S.at ?? (S.walk !== null && S.walk > 1 && !f.way ? { i: f.i, j: f.j } : null), done = (i, j) => f.all || i < f.i || (i === f.i && j <= f.j) || !j || !i;
  font(Math.min(17, s * 0.62), 700);
  for (let i = 1; i <= m; i++) { g.fillStyle = hand && hand.i === i ? ink : muted; g.fillText(seen(T.a[i - 1]), X0 + s / 2, Y(i) + s / 2); }
  for (let j = 1; j <= n; j++) { g.fillStyle = hand && hand.j === j ? ink : muted; g.fillText(seen(T.b[j - 1]), X(j) + s / 2, Y0 + s / 2); }
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) {
    if (!done(i, j)) { g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.strokeRect(X(j) + 0.5, Y(i) + 0.5, s - 1, s - 1); continue; }
    const v = T.at(i, j), w = f.way ? onWay.get(i * 1000 + j) || (!i && !j ? { op: 'keep' } : null) : null;
    g.fillStyle = !w ? alpha(muted, 0.05 + 0.4 * v / top) : w.op === 'keep' ? GOLD() : HOW[w.op][1](); g.globalAlpha = w && w.op !== 'keep' ? 0.62 : 1; g.fillRect(X(j) + 0.5, Y(i) + 0.5, s - 1, s - 1); g.globalAlpha = 1;
    if (s >= 13) { font(Math.min(15, s * 0.52), w ? 760 : 560); g.fillStyle = w && w.op === 'keep' ? theme.c('--on-gilt') : ink; g.fillText(v, X(j) + s / 2, Y(i) + s / 2 + 0.5); }
  }
  if (!hand) return;
  const frame = (i, j, color, width) => { g.strokeStyle = color; g.lineWidth = width; g.strokeRect(X(j) + width / 2, Y(i) + width / 2, s - width, s - width); }, w = waysInto(T, hand.i, hand.j), d = T.at(hand.i, hand.j);
  for (const [k, di, dj] of [['across', 1, 1], ['drop', 1, 0], ['add', 0, 1]]) if (w[k] !== null) frame(hand.i - di, hand.j - dj, w[k] === d ? GOLD() : muted, w[k] === d ? 3 : 1.5);
  frame(hand.i, hand.j, ink, 3);
}
const squareAt = at => { const [x, y] = plotT.px(at.x, at.y), j = Math.floor((x - geo.X0) / geo.s) - 1, i = Math.floor((y - geo.Y0) / geo.s) - 1; return i >= 0 && j >= 0 && i <= geo.m && j <= geo.n ? { i, j } : null; };
plotT.on('click', at => { const q = squareAt(at), f = filled(); if (!q || !(f.all || q.i < f.i || (q.i === f.i && q.j <= f.j) || !q.i || !q.j)) return; S.at = S.at && S.at.i === q.i && S.at.j === q.j ? null : q; transport.pause(); story.hush(); show(); });
plotKeys(plotT, { label: 'the table of edits', items: () => { if (S.view !== 'letters' || !geo) return []; const f = filled(), out = []; for (let i = 0; i <= geo.m; i++) for (let j = 0; j <= geo.n; j++) if (f.all || i < f.i || (i === f.i && j <= f.j) || !i || !j) out.push({ i, j }); return out; },
  spot: q => [geo.X0 + (q.j + 1.5) * geo.s, geo.Y0 + (q.i + 1.5) * geo.s, geo.s / 2], start: () => (S.at ? S.at.i * (geo.n + 1) + S.at.j : 0),
  name: q => { const A = Array.from(S.a), Z = Array.from(S.b); return `row ${q.i}${q.i ? `, ${A[q.i - 1] === ' ' ? 'space' : A[q.i - 1]}` : ''}, column ${q.j}${q.j ? `, ${Z[q.j - 1] === ' ' ? 'space' : Z[q.j - 1]}` : ''}: ${plural(table().T.at(q.i, q.j), 'edit')}`; } });

/* ---------- picture 2: the fingerprint, cut into bands ---------- */
let cells = []; const plotC = new Plot('#cells', { axes: false, grid: false, title: 'gold: the same number in both', draw: p => { cells = []; if (S.view === 'print') drawCells(p); } });
/** How many numbers of the fingerprints are drawn so far. */
const drawn = () => (S.walk === null ? S.n : clamp(S.walk - 1, 0, S.n));
function drawCells(p) {
  const g = p.g, t = two(), T0 = 30, W = p.w - 20, H = p.h - T0 - 8, r = S.rows, nb = bands(), gap = r === 1 ? 2 : 8; let s = 30, per = 1;
  for (; s > 4; s--) { per = Math.floor((W + gap) / (r * s + gap)); if (per >= 1 && Math.ceil(nb / per) * (s + 6) - 6 <= H) break; }
  per = clamp(per, 1, nb); const rows = Math.ceil(nb / per), X0 = Math.round((p.w - per * (r * s + gap) + gap) / 2), Y0 = Math.round(T0 + (H - rows * (s + 6) + 6) / 2), n = drawn(), hits = new Set(S.walk === null || S.walk > S.n + 1 ? caught() : []);
  for (let i = 0; i < S.n; i++) {
    const b = Math.floor(i / r), x = X0 + (b % per) * (r * s + gap) + (i % r) * s, y = Y0 + Math.floor(b / per) * (s + 6), on = i < n && t.ready && t.F[i] === t.G[i]; cells.push([x, y, s]);
    if (i < n) { g.fillStyle = on ? GOLD() : alpha(theme.c('--ink-faint'), 0.28); g.fillRect(x + 1, y + 1, s - 2, s - 2); }
    g.strokeStyle = theme.c('--line'); g.lineWidth = 1; g.strokeRect(x + 1.5, y + 1.5, s - 3, s - 3);
  }
  for (let b = 0; b < nb; b++) { const [x, y] = cells[b * r], hit = hits.has(b); if (!hit && r === 1) continue; g.strokeStyle = hit ? theme.c('--ink') : alpha(theme.c('--ink-muted'), 0.55); g.lineWidth = hit ? 2.5 : 1; g.strokeRect(x - 1, y - 1, r * s + 2, s + 2); }
  if (n && t.ready) { const [x, y] = cells[S.look]; g.fillStyle = theme.c('--ink'); g.beginPath(); g.arc(x + s / 2, y + s / 2, Math.max(2, s * 0.17), 0, 7); g.fill(); }
}
const cellAt = at => { const [x, y] = plotC.px(at.x, at.y), i = cells.findIndex(c => x >= c[0] && x < c[0] + c[2] && y >= c[1] && y < c[1] + c[2]); return i >= 0 && i < drawn() ? i : null; };
plotC.on('click', at => { const i = cellAt(at); if (i === null || !two().ready) return; S.look = i; transport.pause(); story.say({ step: `number ${i + 1} of ${S.n}`, ...drawWords(i) }); show(); });
plotKeys(plotC, { label: 'the numbers of the two fingerprints', items: () => (S.view === 'print' && two().ready ? cells.slice(0, drawn()).map((_, i) => i) : []), spot: i => { const [x, y, s] = cells[i] || [0, 0, 0]; return [x + s / 2, y + s / 2, s / 2]; }, start: () => S.look });
plotC.on('move', at => { const i = cellAt(at), t = two(); if (i === null || !t.ready) return plotC.tip(null); plotC.tip(`number ${i + 1}, band ${Math.floor(i / S.rows) + 1}\noriginal ${N(t.F[i])}\ncopy     ${N(t.G[i])}`, at.x, at.y); });
plotC.on('leave', () => plotC.tip(null));

/* ---------- picture 3: the chance of being caught, and the pairs along it ---------- */
const curvePts = (rows, b) => Array.from({ length: 201 }, (_, i) => [i / 200, chance(i / 200, rows, b)]);
function drawCurve(p) { if (S.was) p.path(curvePts(S.was.rows, S.was.bands), { color: theme.c('--ink-muted'), width: 1.5, dash: [5, 4] }); p.path(curvePts(S.rows, bands()), { color: BLUE(), width: 2.75 }); }
/** The names of the curves, set down where each is steep. */
function nameCurves(p) {
  const name = (rows, b, y, text, o) => { const u = Math.min(turning(rows, b), 0.97), left = u > 0.6; p.text((1 - (1 - y) ** (1 / b)) ** (1 / rows), y, text, { dx: left ? -13 : 14, align: left ? 'right' : 'left', bg: true, ...o }); };
  name(S.rows, bands(), 0.5, `${plural(bands(), 'band')} of ${S.rows}`, { size: 13, weight: 700 }); if (S.was) name(S.was.rows, S.was.bands, 0.3, `before: ${S.was.bands} of ${S.was.rows}`, { size: 12, color: theme.c('--ink-muted') });
}
const plotS = new Plot('#curve', { avoid: true, x: [0, 1], y: [0, 1.06], pad: [12, 16, 42, 56], xLabel: 'true overlap', yLabel: 'chance of being caught', draw(p) {
  if (S.view !== 'print') return; const t = two(), j = t.o.share, c = chance(j, S.rows, bands()), muted = theme.c('--ink-muted'); drawCurve(p); if (!t.ready) return nameCurves(p);
  p.line(j, 0, j, c, { color: muted, width: 1.5 }); p.line(0, c, j, c, { color: muted, width: 1.5 }); p.dot(j, c, { r: 8, color: GOLD(), ringColor: theme.c('--ink') });
  p.text(j, c, 'these two', { dx: j > 0.75 ? -14 : 13, dy: c > 0.6 ? 17 : -15, align: j > 0.75 ? 'right' : 'left', bg: true, size: 13, weight: 720 }); nameCurves(p);
} });
let dots = []; const plotP = new Plot('#pairs', { avoid: true, x: [0, 1.02], y: [-0.34, 1.34], yTicks: false, grid: false, pad: [8, 14, 42, 48], xLabel: 'true overlap of the pair', draw: p => { dots = []; if (S.view === 'pile' && pile) drawPairs(p); } });
const kindOf = (key, on) => (shareOf(key) >= S.line ? (on ? 'found' : 'missed') : on ? 'idle' : 'skipped'), COLOR = { found: GOLD, idle: BLUE, missed: ORANGE, skipped: () => theme.c('--ink-faint') };
/** The bands sorted so far, and whether the check against every pair has been made. */
const sorted = () => (S.walk === null ? { b: bands(), checked: true } : { b: Math.min(S.walk, bands()), checked: S.walk > bands() });
function drawPairs(p) {
  const g = p.g, r = p.rect, ink = theme.c('--ink'), muted = theme.c('--ink-muted'), M = met(S.rows), { b, checked } = sorted(), small = { bg: true, size: 12.5, color: muted };
  // the y axis has numbers only where there are chances, so they are written here, outside the frame
  g.restore(); g.fillStyle = theme.c('--plot-axis'); g.font = `500 11px ${theme.c('--font-mono')}`; g.textAlign = 'right'; g.textBaseline = 'middle'; for (const y of [0, 0.5, 1]) g.fillText(whole(y), r.L - 6, p.px(0, y)[1]); g.save(); g.beginPath(); g.rect(r.L, r.T, r.W, r.H); g.clip();
  for (const y of [0, 0.5, 1]) p.line(0, y, 1, y, { color: theme.c('--plot-grid'), width: 1 });
  p.line(S.line, -0.34, S.line, 1.34, { color: muted, width: 1.25, dash: [4, 4] }); drawCurve(p);
  for (const key of pile.truth.keys()) { const at = M.get(key), on = at !== undefined && at < b, u = stir(key + 7) / TOP; dots.push({ key, on, kind: !on && !checked ? 'skipped' : kindOf(key, on), x: shareOf(key), y: on ? 1.07 + 0.22 * u : -0.07 - 0.22 * u }); }
  g.fillStyle = COLOR.skipped(); g.globalAlpha = 0.5; for (const d of dots) if (d.kind === 'skipped') { const [X, Y] = p.px(d.x, d.y); g.fillRect(X - 1, Y - 1, 2, 2); } g.globalAlpha = 1;
  for (const kind of ['idle', 'found', 'missed']) for (const d of dots) if (d.kind === kind) p.dot(d.x, d.y, { r: kind === 'idle' ? 2.5 : 4.5, color: COLOR[kind](), ring: kind !== 'idle', ringColor: ink });
  const d = dots.find(d => d.key === S.pick); if (d) { p.dot(d.x, d.y, { r: 7, color: COLOR[d.kind](), ringColor: ink }); p.dot(d.x, d.y, { r: 11, fill: false, color: ink }); }
  p.text(0, 1, 'compared', { dx: 8, dy: 13, ...small }); p.text(0, 0, 'never looked at', { dx: 8, dy: -13, ...small }); nameCurves(p); p.text(S.line, 0.86, `a copy: ${whole(S.line)} or more`, { dx: 9, ...small });
}
const pairAt = at => nearestDot(plotP, dots, d => [d.x, d.y], at, 12);
plotP.on('click', at => { const d = pairAt(at); S.pick = d ? d.key : null; transport.pause(); story.hush(); show(); });
plotKeys(plotP, { label: 'the pairs of the pile', items: () => (S.view === 'pile' ? dots : []), spot: d => plotP.px(d.x, d.y) });
plotP.on('move', at => { const d = pairAt(at); if (!d) return plotP.tip(null); const [i, j] = both(d.key); plotP.tip(`text ${i + 1} and text ${j + 1}\noverlap ${pc(shareOf(d.key))}`, d.x, d.y); });
plotP.on('leave', () => plotP.tip(null));

/* ---------- drawing the page ---------- */
const put = (host, html) => { if (host.last !== html) { host.last = html; host.innerHTML = html; } };                                           // written only when it changed
const RUN = { letters: ['Start here: type in either line. Or press <b>run</b> to see the table fill up.', 'Every square needs only its three neighbours. Press one to see its sum.'], print: ['Start here: change a word in the copy and watch the bars. Or press <b>step</b> to make the fingerprints.', 'Press <b>step</b> for the next part, or <b>run</b> to go to the end.'], pile: ['Start here: press the rows of the table, one after the other. Or press <b>step</b> to sort the texts band by band.', 'Press <b>step</b> for the next band, or <b>run</b> to go to the end.'] };
const HINT = { letters: 'Type in either line, 48 letters at most. Press a square of the table to see how its number came about.', print: 'Type in either text. Press a square of the fingerprint to see who drew its lowest ticket.', pile: 'Press a dot to read its two texts. Each dot is a pair; the curve is the chance of being compared.' };
function show() {
  const v = S.view; if (v === 'pile') pile = needPile(); for (const [k, r] of Object.entries(tools)) r.hidden = k !== v;
  for (const [sel, on] of [['#pair', 'letters'], ['#table', 'letters'], ['#texts', 'print'], ['#queue', 'print'], ['#cells', 'print'], ['#curve', 'print'], ['#work', 'pile'], ['#pairs', 'pile']]) $(sel).hidden = v !== on;
  cardL.el.hidden = v !== 'letters'; cardP.el.hidden = v !== 'print'; cardW.el.hidden = v !== 'pile'; dialCard.hidden = moreCard.parentElement.hidden = v === 'letters'; pileCard.parentElement.hidden = v !== 'pile';
  nSeg.set(S.n, true); rowSeg.set(S.rows, true); cutHint.textContent = `${plural(bands(), 'band')} of ${S.rows}: from an overlap of ${whole(turning(S.rows, bands()))} on, a pair is more likely caught than not.`;
  transport.speed = v === 'letters' ? Math.max(4, total() / 9) : v === 'print' ? Math.max(1, S.n / 9) : Math.max(1, bands() / 9);
  put(runHint, S.walk === null ? RUN[v][0] : S.walk >= total() ? 'That was the last step. Press <b>reset</b>, or try an experiment below.' : RUN[v][1]); $('#hint').textContent = HINT[v];
  DRAW[v](); story.show(WORDS[v]()); for (const p of [plotT, plotC, plotS, plotP]) p.request();
}
const marked = (t, runs) => runs.map(([a, b, on]) => { const s = esc(t.slice(a, b)); return on ? s : `<mark>${s}</mark>`; }).join('') + ' ';
const DRAW = {
  letters() {
    const { way, tally, m, n, T } = table(), f = filled(); let html = '', run = null;
    const flush = () => { if (!run) return; const [op, from, to] = run, c = op === 'keep' ? '' : ` style="--c:var(--s${HOW[op][2]})"`; html += op === 'keep' ? esc(to) : (from ? `<s${c}>${esc(seen(from))}</s>` : '') + (to ? `<i${c}>${esc(seen(to))}</i>` : ''); run = null; };
    for (const w of way) { if (!run || run[0] !== w.op) { flush(); run = [w.op, '', '']; } run[1] += w.from; run[2] += w.to; } flush();
    put(edits, f.way ? html : '…'); put(footL, f.way ? ['change', 'drop', 'add'].map(o => `<small><i style="--c:var(--s${HOW[o][2]})"></i>${tally[o]} ${HOW[o][0]}</small> `).join('') + `<small>${plural(T.distance, 'edit')} in all</small>` : `${N(f.all ? m * n : f.i ? (f.i - 1) * n + f.j : 0)} of ${N(m * n)} squares filled`);
  },
  print() {
    const t = two(), w = S.walk, n = drawn(), c = caught(), done = w === null || w > S.n + 1, j = t.o.share, e = same(n), p = chance(j, S.rows, bands());
    for (const [key, P, o] of [['one', t.A, t.B], ['two', t.B, t.A]]) { if (box[key].value !== S[key]) box[key].value = S[key]; put(box[key].under, marked(S[key], stretches(S[key], P, o.set))); }
    const row = (label, v, color, text) => `<b>${label}</b><u><i style="--c:${color};width:${(100 * v).toFixed(2)}%"></i></u><span>${text}</span>`;
    put(bars, row('true overlap', j, 'var(--s1)', pcs(j)) + row(n === S.n ? 'by fingerprint' : `by ${n} of ${S.n} numbers`, n && t.ready ? e / n : 0, 'var(--gilt)', n && t.ready ? pcs(e / n) : '…') + row('chance of being caught', done && t.ready ? p : 0, 'var(--s3)', done && t.ready ? pcs(p) : '…'));
    put(verdict, !done || !t.ready ? '' : c.length ? `<i style="--c:var(--gilt)"></i>caught, by ${c.length} of ${plural(bands(), 'band')}` : '<i style="--c:var(--s2)"></i>missed: no band is equal');
    put(footP, t.ready ? `${N(t.o.both)} pieces in both, ${N(t.o.all)} in all. Letter by letter: ${plural(t.edits, 'edit')} on ${N(t.long)} letters.` : 'There is nothing to compare yet.');
    const none = !t.ready || w === 1; queueCard.title(none ? 'no lottery yet' : `lottery ${S.look + 1}: ${plural(t.all.length, 'piece')}, the lowest ticket wins`); put(queue, none ? '' : lottery(S.look).slice(0, 9).map(q => `<span style="--c:var(--${{ both: 'gilt', one: 's1', two: 's2' }[q.who]})">${esc(seen(q.p))}</span>`).join(''));
  },
  pile() {
    const { b, checked } = sorted(), r = result(S.rows, b), bar = (label, v, c) => `<b>${label}</b><u><i style="--c:${c};width:${(100 * v / r.all).toFixed(3)}%"></i></u><span>${N(v)}</span>`, key = (c, v, text) => `<small><i style="--c:${c}"></i>${N(v)} ${text}</small> `;
    put($('#work'), bar('every pair', r.all, 'var(--ink-faint)') + bar('pairs that share a band', r.compared, 'var(--gilt)') + `<p>${key('var(--gilt)', r.found, 'copies found')}${key('var(--s1)', r.idle, 'compared for nothing')}${checked ? key('var(--s2)', r.missed, 'copies missed') : ''}</p>`);
    wayBtns.hidden = S.pick === null;
    if (S.pick !== null) {
      const [i, j] = both(S.pick), t = [i, j].map(x => pile.texts[x].text), P = t.map(x => pieces(x, S.k)); cardW.title(`text ${i + 1} and text ${j + 1}`);
      put(ways, `<div class="nd-two">${[0, 1].map(x => `<div style="--c:var(--s${x + 1})">${marked(t[x], stretches(t[x], P[x], P[1 - x].set))}</div>`).join('')}</div>`); return;
    }
    cardW.title(`every way to cut ${S.n} numbers`);
    put(ways, `<table class="nd-ways"><thead><tr><th>cut into</th><th>compared</th><th>for nothing</th><th>copies missed</th></tr></thead><tbody>${CUTS.map(c => { const q = result(c); return `<tr data-r="${c}" class="${c === S.rows ? 'is-on' : ''}"><td><button type="button">${plural(S.n / c, 'band')} of ${c}</button></td><td>${N(q.compared)}</td><td>${N(q.idle)}</td><td>${q.missed} of ${q.copies}</td></tr>`; }).join('')}</tbody></table>`);
  },
};
ways.addEventListener('click', e => { const r = e.target.closest('tr[data-r]'); if (r) turned(() => { S.rows = +r.dataset.r; }); });
theme.onChange(() => show());

/* ---------- the story: the arithmetic of what is on screen ---------- */
const WORDS = { letters: wordsLetters, print: wordsPrint, pile: wordsPile };
const start = (L, n) => (n ? `“${esc(L.slice(0, n).join(''))}”` : 'nothing');
/** The three ways into a square, added up. */
function squareSum({ i, j }) {
  const { T } = table(), w = waysInto(T, i, j), a = T.a[i - 1], b = T.b[j - 1], pad = s => s.padEnd(17), out = [];
  if (w.across !== null) out.push(`${pad('from the corner:')}${T.at(i - 1, j - 1)} + ${w.same ? 0 : 1} = ${w.across}   ${w.same ? `${Q(a)} stays` : `${Q(a)} becomes ${Q(b)}`}`);
  if (w.drop !== null) out.push(`${pad('from above:')}${T.at(i - 1, j)} + 1 = ${w.drop}   drop ${Q(a)}`); if (w.add !== null) out.push(`${pad('from the left:')}${T.at(i, j - 1)} + 1 = ${w.add}   add ${Q(b)}`);
  return `${out.join('\n')}\n${pad('the smallest:')}<em>${T.at(i, j)}</em>`;
}
function wordsLetters() {
  const { T, tally, m, n, ways } = table(), f = filled(), d = T.distance, long = Math.max(m, n), parts = `edits:    ${tally.change} changed + ${tally.drop} dropped + ${tally.add} added = <em>${d}</em>\nshare:    ${d} ÷ ${long} letters = <em>${long ? f3(d / long) : '0'}</em>\nsquares:  ${m} × ${n} = ${N(m * n)}`;
  if (S.at || (S.walk !== null && S.walk > 1 && !f.way)) {
    const q = S.at || { i: f.i, j: f.j }, w = waysInto(T, q.i, q.j), a = T.a[q.i - 1], b = T.b[q.j - 1], edge = !q.i || !q.j;
    return { step: S.at ? 'one square' : `square ${N(S.walk - 1)} of ${N(m * n)}`, title: `${start(T.a, q.i)} into ${start(T.b, q.j)}: ${plural(T.at(q.i, q.j), 'edit')}`, body: edge ? (q.i + q.j ? `On the edge there is no choice: ${q.i ? `${plural(q.i, 'letter')} must be dropped` : `${plural(q.j, 'letter')} must be added`}.` : 'Nothing into nothing costs nothing. All other squares build on this one.') : `The last letters are ${B(seen(a))} and ${B(seen(b))}${w.same ? ': the same, so coming from the corner, above and to the left, costs nothing' : ', so coming from the corner, above and to the left, costs one change'}. The other ways in are from above, dropping a letter, and from the left, adding one, for 1 each. The cheapest wins.`, math: q.i + q.j ? squareSum(q) : '' };
  }
  if (!m && !n) return { step: 'empty', title: 'Two empty lines', body: 'Type something in either line.', math: '' };
  if (S.walk === 1) { const x = Math.min(m, 3), y = Math.min(n, 3); return { step: `step 1 of ${N(total())}`, title: 'The edges are easy', body: 'Each square will hold the fewest edits that turn the beginning of the original, down to its row, into the beginning of the copy, up to its column. Along the top the original has given nothing yet, so every letter must be added: 1, 2, 3 and so on. Down the side every letter must be dropped.', math: `nothing into ${start(T.b, y)}:  ${plural(y, 'edit')}\n${start(T.a, x)} into nothing:  ${plural(x, 'edit')}` }; }
  if (S.walk !== null) {
    const P = texts(), len = P.map(t => Array.from(t.text).length), sum = len.reduce((s, x) => s + x, 0), sq = len.reduce((s, x) => s + x * x, 0);
    return { step: `step ${N(total())} of ${N(total())}`, title: `The way back: ${plural(d, 'edit')}`, body: `The last square holds the answer, <b>${d}</b>. Going back from it, always to a square its number came from, gives the edits themselves: gold where a letter stays. That is exact, but every pair of texts needs its own table. The ${P.length} texts of “a whole pile” make ${N(allPairs(P.length))} pairs, and ${N((sum * sum - sq) / 2)} squares to fill.`, math: parts };
  }
  return { step: 'result', title: d ? `${plural(d, 'edit')} turn${d === 1 ? 's' : ''} one into the other` : 'Not a letter differs', body: d ? `This is the <b>edit distance</b>: the fewest letters to change, drop or add. The last square of the table holds it, and the coloured way through the table is ${ways === 1 ? 'the only way to do it in so few' : ways > 1e6 ? 'one of more than a million that are equally short' : `one of ${N(ways)} that are equally short`}. Going down drops a letter, going right adds one, and going down and right at once keeps or changes one.` : 'The gold way runs straight down the middle: every letter stays. Change one of the lines.', math: parts };
}
/** What happened in lottery i. */
function drawWords(i) {
  const t = two(), L = lottery(i), first = L[0], hit = first.who === 'both', other = hit ? null : L.find(q => q.who !== first.who), n = Math.max(drawn(), i + 1), e = same(n);
  return { title: hit ? `${Q(first.p)} wins in both texts: equal` : `${Q(first.p)} is only in the ${first.who === 'one' ? 'original' : 'copy'}: not equal`, body: `Every piece draws a ticket, worked out from its letters, and each text writes down its lowest. ${hit ? 'The lowest of all belongs to a piece that both texts have, so both write the same number.' : `The lowest of all belongs to a piece the other text has not got. That one writes a higher number, the ticket of ${Q(other.p)}.`} Any of the ${N(t.o.all)} pieces was as likely to win, and ${N(t.o.both)} are in both.`, math: `original:   ${N(t.F[i]).padStart(13)}\ncopy:       ${N(t.G[i]).padStart(13)}\nequal so far:  ${e} ÷ ${n} = <em>${r3(e / n)}</em>\ntrue overlap:  ${t.o.both} ÷ ${t.o.all} = ${r3(t.o.share)}` };
}
function printSums() {
  const t = two(), j = t.o.share, one = j ** S.rows, e = same();
  return `overlap:  ${t.o.both} ÷ ${t.o.all} = <em>${f4(j)}</em>\nequal:    ${e} ÷ ${S.n} = <em>${f4(e / S.n)}</em>\na band:   ${f4(j)}${sup(S.rows)} = ${f4(one)}\ncaught:   1 − (1 − ${f4(one)})${sup(bands())} = <em>${r3(chance(j, S.rows, bands()))}</em>`;
}
function wordsPrint() {
  const t = two(), w = S.walk, j = t.o.share, c = caught(), e = same(), T = total(), nb = plural(bands(), 'band');
  if (!t.ready) return { step: 'empty', title: 'Two texts are needed', body: 'Type something in both boxes. Capitals and signs do not count, only letters and digits.', math: '' };
  if (w === 1) return { step: `step 1 of ${T}`, title: `Cut both into pieces of ${S.k} letters`, body: 'The pieces overlap: each starts one letter after the last. Capitals and signs are left out, and a piece counts once however often it comes. Of all the different pieces, the share that both texts have is their <b>overlap</b>. The marked letters lie in no shared piece.', math: `${t.A.places.slice(0, 5).map(Q).join(' ')} …\nonly in the original:  ${t.A.set.size - t.o.both}\nonly in the copy:      ${t.B.set.size - t.o.both}\noverlap:  ${t.o.both} in both ÷ ${t.o.all} in all = <em>${r3(j)}</em>` };
  if (w !== null && w <= S.n + 1) return { step: `lottery ${S.look + 1} of ${S.n}`, ...drawWords(S.look) };
  if (w !== null) return { step: `step ${T} of ${T}`, title: c.length ? `${c.length === 1 ? 'One band is' : `${c.length} bands are`} equal: caught` : 'No band is equal: missed', body: `The numbers are cut into ${nb} of ${S.rows}. A pair becomes a suspect when one whole band is equal. Two texts with this overlap agree in one number with a chance of ${pcs(j)}, in ${S.rows === 1 ? 'a band' : `all ${S.rows} of a band`} with ${pcs(j ** S.rows)}, and in at least one of ${nb} with ${pcs(chance(j, S.rows, bands()))}.`, math: printSums() };
  if (j === 1) return { step: 'result', title: S.one === S.two ? 'An exact copy' : 'The same pieces', body: 'Every piece is in both texts, so every lottery has the same winner and all numbers are equal. <b>Change a word in the copy</b>, or press “a typo” a few times, and watch the three bars.', math: printSums() };
  return { step: c.length ? 'caught' : 'missed', title: `${pcs(j)} shared, and the fingerprints say ${pcs(e / S.n)}`, body: `Each text is boiled down to ${S.n} numbers without a look at the other, and ${e} of the ${S.n} are equal. ${c.length ? `${c.length === 1 ? 'One whole band is' : `${c.length} whole bands are`} equal, so this pair would be compared.` : 'No band is equal throughout, so nobody would compare this pair.'} <b>Change words in the copy</b> and see the three bars and the dot on the curve move together.`, math: printSums() };
}
/** What two texts of the pile have to do with each other, by the way they were made. */
function kinship(i, j) {
  const T = pile.texts, root = x => T[x].of ?? x, made = x => `Text ${x + 1} was made here from text ${T[x].of + 1}: ${T[x].note}.`;
  if (root(i) !== root(j)) return 'Neither was made from the other.'; if (T[j].of === i) return made(j); if (T[i].of === j) return made(i); return `Both were made here from text ${root(i) + 1}. The first: ${T[i].note}. The second: ${T[j].note}.`;
}
const pileSums = r => `every pair:  ${S.size} × ${S.size - 1} ÷ 2 = ${N(r.all)}\ncompared:    ${N(r.found)} copies + ${N(r.idle)} others = <em>${N(r.compared)}</em>\nmissed:      ${r.copies} copies − ${r.found} found = <em>${r.missed}</em>`;
/** The overlap of each text that was written again in other words with its original. */
const reworded = () => pile.texts.flatMap((t, i) => (t.reworded ? [shareOf(pairKey(t.of, i, S.size))] : []));
function wordsPile() {
  const w = S.walk, nb = bands(), T = total(), r = result();
  if (S.pick !== null) {
    const [i, j] = both(S.pick), o = pile.truth.get(S.pick), F = pile.prints[i], G = pile.prints[j], c = sharedBands(F, G, S.rows, S.n), e = equal(F, G, S.n), copy = o.share >= S.line, p = chance(o.share, S.rows, nb);
    return { step: 'one pair', title: copy ? (c.length ? 'A copy, and it was found' : 'A copy, and it was missed') : c.length ? 'Compared for nothing' : 'Skipped, and rightly', body: `${kinship(i, j)} They share ${pcs(o.share)} of their pieces, ${copy ? 'enough' : 'too little'} to count as a copy here. ${c.length ? `${c.length === 1 ? 'One band is' : `${c.length} bands are`} equal, so they lay in the same box.` : 'No band is equal, so they never met.'} The chance of ${c.length ? 'meeting' : 'that'} was ${pcs(c.length ? p : 1 - p)}.`, math: `overlap:  ${o.both} ÷ ${o.all} = <em>${f4(o.share)}</em>\nequal:    ${e} ÷ ${S.n} = <em>${f4(e / S.n)}</em>\ncaught:   1 − (1 − ${f4(o.share ** S.rows)})${sup(nb)} = <em>${r3(p)}</em>` };
  }
  if (w !== null && w <= nb) {
    const all = boxes(pile.prints, w - 1, S.rows), full = all.filter(b => b.length > 1).sort((a, b) => b.length - a.length), pairs = full.reduce((s, b) => s + allPairs(b.length), 0), now = result(S.rows, w).compared, before = w > 1 ? result(S.rows, w - 1).compared : 0, big = full[0], from = (w - 1) * S.rows, own = S.rows === 1;
    return { step: `band ${w} of ${nb}`, title: `${own ? `Number ${from + 1}` : `Numbers ${from + 1} to ${from + S.rows}`} of every fingerprint`, body: `Texts in which ${own ? 'this number is' : `all ${S.rows} numbers are`} the same go into one box. That makes ${N(all.length)} boxes for ${S.size} texts, and ${full.length === 1 ? 'one of them holds' : `${full.length} of them hold`} more than one text. ${pairs ? `Only pairs inside a box are compared: ${N(pairs)} here, ${N(now - before)} of them new.` : 'So nothing is compared this time.'} This needs one look at each text, not at each pair.`, math: `${big ? `fullest box:  texts ${big.slice(0, 5).map(x => x + 1).join(', ')}${big.length > 5 ? ' …' : ''}\nits number${own ? ': ' : 's:'}  ${N(pile.prints[big[0]][from])}${own ? '' : ` and ${S.rows - 1} more`}\n` : ''}compared so far:  ${N(before)} + ${N(now - before)} = <em>${N(now)}</em>` };
  }
  if (w !== null) { const q = reworded(); return { step: `step ${T} of ${T}`, title: r.missed ? `The check: ${r.missed} of ${r.copies} copies missed` : `The check: all ${r.copies} copies found`, body: `To know what was missed, all ${N(r.all)} pairs were worked out exactly after all. In real use nobody does that. And ${q.length} texts of this pile say the same as another one in other words. They do not even count as copies here: none of them shares more than ${pcs(Math.max(...q))} with its original.`, math: pileSums(r) }; }
  return { step: 'result', title: `${N(r.compared)} comparisons, not ${N(r.all)}: ${r.missed ? `${r.missed} of ${r.copies} copies missed` : `all ${r.copies} copies found`}`, body: `Every dot is a pair of texts. The ones at the top share a band and were compared, the ones at the bottom were never looked at. ${r.missed ? 'The orange dots are copies that slipped through.' : 'No copy slipped through.'} ${r.idle ? 'The blue ones were compared for nothing.' : 'Nothing was compared for nothing.'} <b>Press the rows of the table</b>: the same ${S.n} numbers, cut another way.`, math: pileSums(r) };
}

/* ---------- experiments ---------- */
const MOON = noteOf('The Moon'), tell = (step, title, body, math) => { story.say({ step, title, body, math }); };
function preset(o) { Object.assign(S, { walk: null, at: null, pick: null, look: 0, n: 64, rows: 4, k: 5, seed: 1, was: null, size: 240, stock: 3, line: 0.5 }, o); line.a.value = S.a; line.b.value = S.b; kDial.set(S.k, true); sizeSeg.set(S.size, true); lineDial.set(100 * S.line, true); viewSeg.set(S.view, true); touched(); show(); }
/** The lowest and highest estimate over many other sets of lotteries, and how far off they are typically. */
function swing(n, runs = 300) { const t = two(), A = numbersOf(t.A.set), Z = numbersOf(t.B.set), e = []; for (let s = 1; s <= runs; s++) { const L = lotteries(n, 5000 + s); e.push(equal(fingerprint(A, L), fingerprint(Z, L)) / n); } return { low: Math.min(...e), high: Math.max(...e), off: Math.sqrt(e.reduce((s, v) => s + (v - t.o.share) ** 2, 0) / runs), runs }; }
experiments(triesCard, [
  { title: 'Two words change places', text: 'All the same words, and yet a long way off.', run: () => {
    preset({ view: 'letters', a: LINES.swap[0], b: LINES.swap[1] }); const { T, m, n } = table(), long = Math.max(m, n);
    tell('order counts', `${T.distance} edits for the same three words`, `Not one word is new. But the way through the table only goes forward in both lines, so it cannot carry ${B('salt')} from the front to the back: it has to be taken apart there and spelled out again. Paragraphs that change places look like a new text to this count. The next experiment shows who does not mind.`, `edits:    <em>${T.distance}</em>\nshare:    ${T.distance} ÷ ${long} letters = ${f3(T.distance / long)}`);
  } },
  { title: 'The first sentence moves to the end', text: 'Hopeless for the edits, easy for the pieces.', run: () => {
    preset({ view: 'print', one: MOON, two: SPOIL.turned(MOON).text }); const t = two();
    tell('order hardly counts', `${pcs(t.o.share)} of the pieces are shared`, `Letter by letter this copy is <b>${t.edits} edits</b> away from an original of ${N(Array.from(S.one).length)} letters. The pieces do not say where they stood, so only the few across the joints are lost: ${t.o.both} of ${t.o.all} are in both. ${caught().length} of ${bands()} bands are equal.`, printSums());
  } },
  { title: 'Say it in other words', text: 'The same facts, and nobody notices.', run: () => {
    preset({ view: 'print', one: MOON, two: REWORDED['The Moon'] }); const t = two(), c = caught();
    tell(c.length ? 'caught by luck' : 'missed', 'The same facts, but no copy to a program', `Read both: they say the same. Yet they share only ${t.o.both} of ${t.o.all} pieces, and most lotteries have a winner that only one text has. The chance of being caught is ${pcs(chance(t.o.share, S.rows, bands()))}. Both methods look at letters, not at what they mean, and no dial changes that.`, printSums());
  } },
  { title: 'One wrong letter in a short line', text: 'A slip that a page would shrug off.', run: () => {
    preset({ view: 'print', one: 'Bread rises.', two: 'Bread rices.' }); const t = two(), long = overlap(pieces(MOON, 5).set, pieces(MOON.replace('always', 'alwoys'), 5).set);
    tell('short texts', `One letter, and only ${pcs(t.o.share)} is left`, `This line has only ${t.A.set.size} pieces, and one wrong letter spoils ${t.A.set.size - t.o.both} of them. One in the note about the Moon leaves ${pcs(long.share)}. So the chance of being caught falls to ${pcs(chance(t.o.share, S.rows, bands()))}. The estimate is not to blame: the overlap itself is gone. The count of edits, ${t.edits} here, suits short lines better.`, printSums());
  } },
  { title: 'Only 16 numbers', text: 'Then press “other lotteries” a few times.', run: () => {
    preset({ view: 'print', n: 16, one: MOON, two: SPOIL.advert(SPOIL.typos(MOON, rng(4), 5).text).text }); const t = two(), a = swing(16), b = swing(256);
    tell('a rough guess', `The overlap is ${pcs(t.o.share)}, the guess ${pcs(same() / 16)}`, `With 16 numbers, one lottery more or less is worth ${pcs(1 / 16)}. Over ${a.runs} other sets of lotteries the guess for these two texts ran from <b>${pcs(a.low)}</b> to <b>${pcs(a.high)}</b>. With 256 numbers it stayed between ${pcs(b.low)} and ${pcs(b.high)}. Press ${B('other lotteries')} to draw again.`, `16 numbers:   typically off by <em>${r3(a.off)}</em>\n256 numbers:  typically off by <em>${r3(b.off)}</em>`);
  } },
  { title: 'Bands of one number', text: 'Nothing slips through. Look at the bill.', run: () => {
    preset({ view: 'pile', rows: 1, was: { rows: 4, bands: 16 } }); const r = result(), the = pile.sets.filter(s => s.has(' the ')).length;
    tell('false alarms', `${N(r.compared)} comparisons for ${r.copies} copies`, `Now one equal number out of ${S.n} is enough, and ${whole(r.compared / r.all)} of all pairs have one: unrelated texts share common pieces too, and ${Q(' the ')} alone is in ${the} of the ${S.size}. ${r.missed ? `${r.missed} copies are missed` : 'No copy is missed'}, but ${N(r.idle)} pairs are compared for nothing. The curve now rises at once.`, pileSums(r));
  } },
  { title: 'Bands of sixteen', text: 'Hardly any work, and most copies gone.', run: () => {
    preset({ view: 'pile', rows: 16, was: { rows: 4, bands: 16 } }); const r = result();
    tell('copies slip through', `${r.missed} of ${r.copies} copies missed`, `Sixteen numbers in a row must be equal now, and there are only ${bands()} tries. Exact copies still pass. A pair that shares 80% of its pieces is caught with a chance of ${pcs(chance(0.8, 16, bands()))}; with bands of 4 it was ${pcs(chance(0.8, 4, 16))}. And in real use nobody is told what was missed.`, pileSums(r));
  } },
  { title: 'Twice as many texts', text: 'From 120 texts to 240.', run: () => {
    preset({ view: 'pile', size: 120 }); const a = result(); preset({ view: 'pile', size: 240 }); const b = result(), x = (p, q) => tidy(p / q).toFixed(1);
    tell('a bigger pile', `${x(b.all, a.all)} times the pairs, ${x(b.compared, a.compared)} times the comparisons`, `Every new text would have to be compared with all the others, so twice the texts make about four times the pairs. The pairs that share a band went from ${a.compared} to ${b.compared}, and the pile now holds ${b.copies} copies instead of ${a.copies}. A million texts would make ${N(allPairs(1e6))} pairs.`, `120 texts:  ${N(a.all)} pairs, ${a.compared} compared\n240 texts:  ${N(b.all)} pairs, ${b.compared} compared`);
  } },
], { state: S, keep: ['view', 'walk', 'a', 'b', 'at', 'one', 'two', 'n', 'rows', 'k', 'seed', 'look', 'was', 'size', 'stock', 'line', 'pick'], redraw: was => preset(was) });

/* ---------- start ---------- */
S.one = MOON; S.two = EDITED;
fillIn({ off64: Math.round(100 * Math.sqrt(0.25 / 64)), off256: Math.round(100 * Math.sqrt(0.25 / 256)) });
show();
window.__aie = { S, table, two, filled, result, drawn, caught, lottery, pile: () => pile, geo: () => geo, cells: () => cells, dots: () => dots, plotT, plotC, plotS, plotP };      // for the page test
