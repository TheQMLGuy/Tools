// Nearest neighbours by cells, on a map that can be touched. The index and the search are in ann.js (checked against scikit-learn in
// qa/aie), which counts every comparison. Stepping goes through one search: the centres, the cells one by one, then the check against
// everything. Every result named in a sentence is read from the search, never assumed.
import { Plot, Transport, ui, theme, rng, esc, alpha, clamp } from '../../../lab/lab.js';
import { nearestOf, far, seeds, cut, searchCells, recall, tradeOff, borders, library } from './ann.js';
import { stageCard, storyCard, experiments, make, nearestDot, plural, f3, plotKeys } from './aie.js';

const TESTS = 200, HOME = [-2.8, 1.3], SIZES = { 200: 14, 600: 24, 2000: 45, 6000: 77 };                 // cells for each size: about its square root
// walk: null = the finished search, a number = that many steps taken: the centres, one for each opened cell, the check.
// lib: the dots; ix: the cells; curve: recall and work for every setting of the dial; extra: a second curve to set beside it.
const S = { n: 600, cells: 24, k: 5, probe: 2, shape: 'clumps', seed: 5, q: { x: HOME[0], y: HOME[1] }, walk: null, view: 'map', lib: null, ix: null, polys: [], tests: [], curve: [], extra: null, r: null, truth: [], took: 0 };
const B = t => `<b>${esc(t)}</b>`, N = n => Math.round(n).toLocaleString('en-US'), n2 = v => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2).replace('-', '−')), n3 = v => f3(Math.abs(v) < 0.0005 ? 0 : v).replace('-', '−'), pct = v => `${+(+(100 * v).toPrecision(10)).toFixed(1)}%`;
const dot = id => `dot ${id + 1}`, Dot = id => `Dot ${id + 1}`, cellName = c => `cell ${c + 1}`, at = () => [S.q.x, S.q.y], cellOf = id => S.ix.cell[id], BLUE = () => theme.series(0), ORANGE = () => theme.series(1);
const list = (a, max = 3) => { const b = a.length > max ? [...a.slice(0, max - 1), `${a.length - max + 1} more`] : a; return b.length < 2 ? b.join('') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`; };
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');

/* ---------- controls ---------- */
const work = document.querySelector('#work'), viewBar = document.querySelector('#view'), mapHost = document.querySelector('#plot'), curveHost = document.querySelector('#curve'), side = document.querySelector('#side');
const viewSeg = ui.seg(viewBar, { options: [['map', 'the map'], ['curve', 'recall against work']], value: S.view, onChange: v => { S.view = v; story.hush(); show(); } });
let turn = 0; ui.button(ui.row(viewBar), { label: 'another question', onClick: () => { const [x, y] = S.tests[turn++ % TESTS]; S.q = { x, y }; toMap(); asked(); } });
const found = stageCard('#list', 'the nearest'), rows = found.body.appendChild(make('div', 'vs-list')), foot = found.body.appendChild(make('p', 'vs-foot'));
const story = storyCard('#story');
const runCard = ui.card(side, 'Search');
const transport = new Transport(runCard, { speed: 0.8, onStep: () => { S.walk = (S.walk ?? 0) + 1; story.hush(); toMap(); sweep(); show(); return S.walk >= S.probe + 2; }, onReset: () => { S.walk = null; story.hush(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const dial = ui.slider(runCard, { label: 'cells to open', min: 1, max: 24, step: 1, value: S.probe, format: v => `${v} of ${S.cells}`, onInput: v => { S.probe = v; asked(); }, hint: 'More cells: more work, fewer misses.' });
const triesCard = ui.card(side, 'Try this');
const libCard = ui.card(side, 'The library');
const sizeSeg = ui.seg(libCard, { label: 'dots', options: Object.keys(SIZES).map(n => [+n, N(+n)]), value: S.n, onChange: n => { S.n = n; S.cells = SIZES[n]; cellBox.set(S.cells, true); S.probe = Math.min(S.probe, S.cells); build(); } });
const cellBox = ui.slider(libCard, { label: 'cells', min: 2, max: 150, step: 1, value: S.cells, format: v => String(v), onInput: v => { S.cells = v; S.probe = Math.min(S.probe, v); soon(); } });
const kBox = ui.slider(libCard, { label: 'neighbours wanted', min: 1, max: 10, step: 1, value: S.k, format: v => String(v), onInput: v => { S.k = v; measured(); } });
const shapeSeg = ui.seg(libCard, { label: 'how the dots lie', options: [['clumps', 'in clumps'], ['even', 'evenly']], value: S.shape, onChange: v => { S.shape = v; build(); } });
ui.button(ui.row(libCard), { label: 'new dots', onClick: () => { S.seed++; build(); } });
const read = ui.readout(ui.card(side, 'Right now'), [['work', 'comparisons'], ['share', 'of looking at all'], ['here', 'found here'], ['mean', 'found on average']]);
const toMap = () => { if (S.view !== 'map') { S.view = 'map'; viewSeg.set('map', true); } };

/* ---------- the library and its cells ---------- */
/** Dots, their cells, and test questions from the same mould. */
function mould(n, cells, shape, seed, dims = 2) {
  const lib = library(rng(seed), { n, shape, dims }), tests = lib.ask(TESTS); return { lib, tests, ix: cut(lib.points, seeds(lib.points, cells, rng(seed + 100))) };
}
let later = 0; const soon = () => { clearTimeout(later); story.hush(); if (S.took > 60) later = setTimeout(build, 140); else build(); };
function build() {
  clearTimeout(later); const t0 = performance.now(), m = mould(S.n, S.cells, S.shape, S.seed); S.lib = m.lib; S.ix = m.ix; S.tests = m.tests; S.polys = borders(m.ix.centres, [-4.7, 4.7], [-4.7, 4.7]);
  dial.input.max = S.cells; dial.set(S.probe, true); measured(); S.took = performance.now() - t0;
}
/** Ask the test questions with every setting of the dial. */
function measured() { S.curve = tradeOff(S.ix, S.lib.points, S.tests, S.k); S.extra = null; asked(); }
/** The question or the dial changed: search again and show the finished search. */
function asked() {
  S.r = searchCells(S.ix, S.lib.points, at(), S.k, S.probe); S.truth = nearestOf(S.lib.points, at(), S.k); S.walk = null;
  story.hush(); transport.pause(); transport.rearm(); show();
}
const missed = () => S.truth.filter(t => !S.r.found.some(f => f.id === t.id)), placeOf = c => S.r.order.findIndex(o => o.id === c) + 1;
const mean = (p = S.probe, T = S.curve) => T[p - 1], enough = (r, T = S.curve) => T.find(t => t.recall >= r - 1e-12);

/* ---------- experiments ---------- */
function preset({ n = 600, cells = SIZES[n], k = 5, probe = 2, shape = 'clumps', view = 'map', q = HOME }) {
  Object.assign(S, { n, cells, k, probe, shape, view, seed: 5, q: { x: q[0], y: q[1] } }); sizeSeg.set(n, true); cellBox.set(cells, true); kBox.set(k, true); shapeSeg.set(shape, true); viewSeg.set(view, true); build();
}
const tell = (step, head, body, math = sums()) => story.say({ step, title: head, body, math });
const usual = () => { const m = mould(600, SIZES[600], 'clumps', 5); return tradeOff(m.ix, m.lib.points, m.tests, 5)[1]; };                 // the library the page opens with, 2 cells open
/** The place on the map where opening one cell loses the most: the nearest dot is just over the border, the best one seen is far away. */
function worstPlace() {
  let best = null;
  for (let x = -36; x <= 36; x++) for (let y = -36; y <= 36; y++) { const q = [x / 10, y / 10], t = nearestOf(S.lib.points, q, 1)[0], f = searchCells(S.ix, S.lib.points, q, 1, 1).found[0]; if (f && f.id !== t.id && (!best || f.d - t.d > best.gap)) best = { gap: f.d - t.d, q }; }
  return best.q;
}
experiments(triesCard, [
  { title: 'Ask at a border', text: 'One cell open, and the nearest dot is next door.', run: () => {
    preset({ k: 1, probe: 1 }); const q = worstPlace(); S.q = { x: q[0], y: q[1] }; asked(); const t = S.truth[0], f = S.r.found[0], r = placeOf(cellOf(t.id));
    tell('the search misses', 'The nearest dot is next door', `The star lies in ${cellName(S.r.opened[0])}, so that cell is opened, and the best dot in it is ${f3(f.d)} away. ${B(Dot(t.id))} is only ${f3(t.d)} away, but it lies over the border in ${cellName(cellOf(t.id))}, and nobody looked there. The search cannot know. Open <b>${plural(r, 'cell')}</b> and it is found, for ${searchCells(S.ix, S.lib.points, at(), 1, r).work} comparisons instead of ${S.r.work}.`);
  } },
  { title: 'Open every cell', text: 'Nothing can be missed now. What does it cost?', run: () => {
    preset({ probe: SIZES[600] }); const e = enough(1);
    tell('exact again', `${N(S.r.work)} comparisons, more than ${N(S.n)}`, `With all ${S.cells} cells open nothing is missed, but every dot is looked at, and the ${S.cells} centres come on top. The saving comes only from the cells that stay shut. Of ${TESTS} test questions, none lost a neighbour with ${e.probe} cells open, for ${N(e.work)} comparisons on average.`);
  } },
  { title: 'Cut it too fine', text: '150 cells for 600 dots.', run: () => {
    const U = usual(); preset({ cells: 150, probe: 1 }); const m = mean();
    tell('too many cells', `${S.cells} comparisons before the first dot`, `A cell now holds ${n2(S.n / S.cells)} dots on average, so the five nearest are rarely in one. And every question must first be compared with all ${S.cells} centres. On average this finds ${pct(m.recall)} for ${N(m.work)} comparisons; 24 cells with 2 open find ${pct(U.recall)} for ${N(U.work)}. A common rule of thumb is about √n cells for n dots.`);
  } },
  { title: 'Make the library ten times bigger', text: '6,000 dots instead of 600.', run: () => {
    const U = usual(); preset({ n: 6000 }); const m = mean();
    tell('6,000 dots', `${N(m.work)} comparisons on average, not ${N(S.n)}`, `Looking at everything is ten times the work it was for 600 dots. The search with 2 cells open went from ${N(U.work)} comparisons to ${N(m.work)}, only <b>${(m.work / U.work).toFixed(1)}</b> times as many, and it finds ${pct(m.recall)} on average. The bigger the library, the more an index saves.`);
  } },
  { title: 'Give every dot 32 numbers', text: 'More than a map can show, so look at the curve.', run: () => {
    preset({ shape: 'even', view: 'curve' }); const m = mould(600, SIZES[600], 'even', 5, 32), T = tradeOff(m.ix, m.lib.points, m.tests, 5), e = enough(0.95, T), f = enough(0.95); S.extra = { label: '32 numbers', T }; show();
    tell('the map is too kind', 'The same search, in 32 directions', `Both libraries hold 600 dots spread evenly. With 2 numbers each, 2 open cells find ${pct(mean().recall)}; with 32 numbers, ${pct(T[1].recall)}. In 32 directions a cell has borders on every side, and the nearest dots lie scattered over many cells: for 95% you must open ${e.probe}, not ${f.probe}. Real vectors have hundreds of numbers, but they come in clumps, and that helps.`, `2 numbers:   95% found with ${N(f.work)} comparisons\n32 numbers:  95% found with ${N(e.work)} comparisons\neverything:  ${N(S.n)}`);
  } },
], { state: S, keep: ['n', 'cells', 'k', 'probe', 'shape', 'seed', 'view', 'q'], redraw: () => {
  sizeSeg.set(S.n, true); cellBox.set(S.cells, true); kBox.set(S.k, true); shapeSeg.set(S.shape, true); viewSeg.set(S.view, true); build();
} });

/* ---------- the map ---------- */
const plot = new Plot('#plot', { avoid: true, axes: false, grid: false, equal: true, x: [-4.3, 4.3], y: [-4.3, 4.3], draw(p) { if (S.r) drawMap(p); } });
let swept = 1; const still = matchMedia('(prefers-reduced-motion: reduce)').matches;                    // how much of the present step’s comparisons is drawn
function sweep() { if (still) return; swept = 0; const t0 = performance.now(), go = now => { swept = clamp((now - t0) / 650, 0, 1); plot.request(); if (swept < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); }
/** What the steps so far have done: which cells are open, and whether the answer has been checked against everything. */
function walk() {
  const w = S.walk, total = S.probe + 2; if (w === null) return { stage: 'all', total, open: S.probe, checked: true };
  return { stage: w <= 1 ? 'centres' : w <= S.probe + 1 ? 'cell' : 'check', total, open: clamp(w - 1, 0, S.probe), checked: w > S.probe + 1 };
}
/** The best so far, with the first `open` cells looked into, and the comparisons spent. */
const soFar = open => (open ? nearestOf(S.lib.points, at(), S.k, S.r.opened.slice(0, open).flatMap(c => S.ix.cells[c])) : []);
const spent = open => S.cells + S.r.opened.slice(0, open).reduce((s, c) => s + S.ix.cells[c].length, 0);
function star(p, x, y, r) { const g = p.g, [X, Y] = p.px(x, y); g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; g.lineTo(X + q * Math.cos(a), Y + q * Math.sin(a)); } g.closePath(); g.fillStyle = theme.c('--gilt'); g.fill(); g.lineWidth = 2; g.strokeStyle = theme.c('--ink'); g.stroke(); }
function drawMap(p) {
  const w = walk(), P = S.lib.points, g = p.g, q = at(), ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt'), open = new Set(S.r.opened.slice(0, w.open)), miss = w.checked ? missed() : [], shut = [...new Set(miss.map(m => cellOf(m.id)))];
  const trace = poly => { g.beginPath(); poly.forEach((v, i) => { const [X, Y] = p.px(v[0], v[1]); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); };
  S.polys.forEach((poly, c) => { if (!poly.length) return; trace(poly); if (open.has(c) || shut.includes(c)) { g.fillStyle = open.has(c) ? alpha(gilt, 0.16) : alpha(ORANGE(), 0.13); g.fill(); } g.lineWidth = 1; g.strokeStyle = alpha(muted, S.cells > 60 ? 0.35 : 0.5); g.stroke(); });
  // the comparisons of the step in hand, one line each
  const lines = w.stage === 'centres' ? S.r.order.map(o => S.ix.centres[o.id]) : w.stage === 'cell' ? S.ix.cells[S.r.opened[w.open - 1]].map(i => P[i]) : [];
  lines.slice(0, Math.ceil(lines.length * swept)).forEach(b => p.line(q[0], q[1], b[0], b[1], { color: w.stage === 'centres' ? BLUE() : gilt, width: 1, alpha: 0.55 }));
  const small = S.n > 3000 ? 1.5 : S.n > 1000 ? 2 : 2.8;
  for (const lit of [false, true]) { g.fillStyle = lit ? gilt : faint; g.globalAlpha = lit ? 1 : 0.75; g.beginPath(); P.forEach((v, i) => { if (open.has(cellOf(i)) !== lit) return; const [X, Y] = p.px(v[0], v[1]), r = lit ? small + 0.4 : small; g.moveTo(X + r, Y); g.arc(X, Y, r, 0, 7); }); g.fill(); g.globalAlpha = 1; }
  if (S.cells <= 100 || w.stage === 'centres') S.ix.centres.forEach((c, i) => { const on = open.has(i) || w.stage === 'centres'; p.dot(c[0], c[1], { shape: 'diamond', r: w.stage === 'centres' ? 6 : 4.5, color: BLUE(), alpha: on ? 1 : 0.6, ringColor: theme.c('--plot-ground') }); });
  for (const f of w.checked ? S.r.found : soFar(w.open)) { const v = P[f.id]; p.line(q[0], q[1], v[0], v[1], { color: ink, width: 1.25, alpha: 0.7 }); p.dot(v[0], v[1], { r: 6, color: gilt, ringColor: ink }); }
  for (const m of miss) { const v = P[m.id]; p.line(q[0], q[1], v[0], v[1], { color: ORANGE(), width: 2, dash: [5, 4] }); p.dot(v[0], v[1], { r: 7, color: ORANGE(), ringColor: ink }); }
  star(p, q[0], q[1], 11);
  const [sx, sy] = p.px(q[0], q[1]); p._boxes.push([sx - 11, sy - 11, 22, 22]);                                      // names keep off the star
  if (miss.length) p.text(P[miss[0].id][0], P[miss[0].id][1], miss.length > 1 ? `${miss.length} missed` : 'missed', { dx: 12, dy: -14, bg: true, size: 13.5, weight: 720 });
  for (const c of [...open].slice(0, 6).concat(shut)) p.text(S.ix.centres[c][0], S.ix.centres[c][1], cellName(c), { dx: 9, dy: 13, bg: true, size: 12.5, weight: 620, color: muted });
}
plot.draggable(() => [S.q], { radius: 22, onDrag: (pt, i, to) => { S.q = { x: clamp(to.x, -4.2, 4.2), y: clamp(to.y, -4.2, 4.2) }; asked(); } });
plot.on('click', to => { S.q = { x: to.x, y: to.y }; asked(); });
plotKeys(plot, { label: 'the question on the map', turn: (dx, dy, far) => { const by = far ? 0.8 : 0.12; S.q = { x: clamp(S.q.x + dx * by, -4.2, 4.2), y: clamp(S.q.y + dy * by, -4.2, 4.2) }; asked(); }, spot: () => (S.lib && S.view === 'map' ? [...plot.px(S.q.x, S.q.y), 14] : null), name: () => `${S.q.x.toFixed(1).replace('-', '−')} across, ${S.q.y.toFixed(1).replace('-', '−')} up, in ${cellName(S.r.opened[0])}` });
plot.on('move', to => { const i = nearestDot(plot, S.lib.points.map((v, i) => i), i => S.lib.points[i], to, 9); if (i === null) return plot.tip(null); plot.tip(`${dot(i)}, in ${cellName(cellOf(i))}\n${f3(far(S.lib.points[i], at()))} from the question${S.r.opened.includes(cellOf(i)) ? '' : '\nskipped'}`, ...S.lib.points[i]); });
plot.on('leave', () => plot.tip(null));

/* ---------- recall against work ---------- */
const chart = new Plot('#curve', { avoid: true, x: [0, 640], y: [0, 1.05], pad: [16, 18, 44, 58], xLabel: 'comparisons for each question, on average', yLabel: 'share of the true nearest found', draw(p) { if (S.curve.length) drawCurve(p); } });
function drawCurve(p) {
  const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), gilt = theme.c('--gilt'), y0 = p.view.y[0], draw = (T, color) => { p.path(T.map(t => [t.work, t.recall]), { color, width: 2 }); for (const t of T) p.dot(t.work, t.recall, { r: T.length > 40 ? 2.5 : 4, color, ring: T.length <= 40 }); };
  p.line(S.n, y0, S.n, p.view.y[1], { color: muted, width: 1.5, dash: [5, 4] }); p.text(S.n, y0, `everything: ${N(S.n)}`, { dx: -7, dy: -12, align: 'right', size: 12.5, color: muted, bg: true });
  if (S.extra) draw(S.extra.T, ORANGE()); draw(S.curve, BLUE());
  const m = mean(); p.dot(m.work, m.recall, { r: 9, color: gilt, ringColor: ink }); p.text(m.work, m.recall, `${plural(m.probe, 'cell')} open: ${pct(m.recall)}`, { dx: 14, dy: 18, bg: true, size: 13.5, weight: 700 });
  if (S.extra) {
    const e = mean(S.probe, S.extra.T), u = S.extra.T[Math.min(9, S.extra.T.length - 1)]; p.dot(e.work, e.recall, { r: 7, color: ORANGE(), ringColor: ink }); p.text(e.work, e.recall, `the same with ${S.extra.label}: ${pct(e.recall)}`, { dx: 13, dy: 14, bg: true, size: 13.5, weight: 700 });
    p.text(u.work, u.recall, `${S.extra.label} for each dot`, { dx: 12, dy: 16, bg: true, size: 12.5, color: muted }); p.text(S.curve[9].work, S.curve[9].recall, '2 numbers for each dot', { dy: 16, align: 'center', bg: true, size: 12.5, color: muted });
  } else for (const n of [1, 2, 3, 5, 10]) { const t = S.curve[n - 1]; if (t && n !== m.probe) p.text(t.work, t.recall, plural(n, 'cell'), { dx: 10, dy: 15, bg: true, size: 12, color: muted }); }
}
const onCurve = to => nearestDot(chart, S.curve, t => [t.work, t.recall], to, 16);
chart.on('move', to => { const t = onCurve(to); if (t) chart.tip(`${plural(t.probe, 'cell')} open\n${pct(t.recall)} found\n${N(t.work)} comparisons`, t.work, t.recall); else chart.tip(null); });
chart.on('leave', () => chart.tip(null));
chart.on('click', to => { const t = onCurve(to); if (t) { S.probe = t.probe; dial.set(t.probe, true); asked(); } });
plotKeys(chart, { label: 'recall against work, for every number of open cells', items: () => (S.view === 'curve' ? S.curve : []), spot: t => chart.px(t.work, t.recall), start: () => S.curve.findIndex(t => t.probe === S.probe) });

/* ---------- drawing the page ---------- */
function show() {
  const w = walk(), whole = S.walk === null, big = S.n + S.cells, dots = spent(w.open) - S.cells, grey = theme.c('--ink-faint'), gilt = theme.c('--gilt');
  if (!work.children.length) work.innerHTML = '<b>look at everything</b><u><i></i></u><span></span><b></b><u><i></i><i></i></u><span></span><p></p>';      // kept between redraws, so that the bars glide
  const [, b0, n0, l1, b1, n1, note] = work.children, set = (i, v, c) => { i.style.width = `${(100 * v / big).toFixed(3)}%`; i.style.setProperty('--c', c); };
  set(b0.firstChild, S.n, grey); n0.textContent = N(S.n); l1.textContent = `open ${plural(S.probe, 'cell')}`; set(b1.children[0], S.cells, BLUE()); set(b1.children[1], dots, gilt); n1.textContent = N(S.cells + dots);
  note.innerHTML = `<i style="--c:${BLUE()}"></i><em>${N(S.cells)} comparisons with centres</em> <i style="--c:${gilt}"></i><em>${N(dots)} with dots</em> <i style="--c:${grey}"></i><em>${N(S.n - dots)} dots skipped</em>`;
  mapHost.hidden = S.view !== 'map'; curveHost.hidden = S.view !== 'curve'; plot.request();
  const low = Math.min(...S.curve.concat(S.extra ? S.extra.T : []).map(t => t.recall)); chart.setView({ x: [0, big * 1.03], y: [Math.max(0, Math.floor(low * 10 - 0.5) / 10), 1 + (1 - low) * 0.075 + 0.003] });
  drawList(w);
  read.set('work', N(S.cells + dots), true); read.set('share', `${Math.round(100 * (S.cells + dots) / S.n)}%`); read.set('here', w.checked ? `${S.truth.length - missed().length} of ${S.truth.length}` : '…', true); read.set('mean', pct(mean().recall));
  runHint.innerHTML = whole ? 'Start here: drag the star over the map until something is missed. Or press <b>step</b> to follow one search.' : S.walk >= S.probe + 2 ? 'That was the whole search. Press <b>reset</b>, or try an experiment below.' : 'Press <b>step</b> for the next part, or <b>run</b> to go to the end.';
  story.show(words(w));
}
function drawList(w) {
  const head = (a, b) => `<span class="is-head"></span><span class="is-head">${a}</span><span class="is-head">distance</span><span class="is-head">lies in</span><span class="is-head">${b}</span>`, line = (t, i, end) => `<span class="is-n is-muted">${i + 1}</span><b>${dot(t.id)}</b><span class="is-n">${f3(t.d)}</span><span class="is-muted">${cellName(cellOf(t.id))}</span>${end}`;
  if (w.checked) {
    const miss = missed(), wrong = S.r.found.filter(f => !S.truth.some(t => t.id === f.id)); found.title(S.truth.length === 1 ? 'the nearest dot' : `the ${S.truth.length} nearest dots`);
    rows.innerHTML = head('in truth', 'this search') + S.truth.map((t, i) => line(t, i, miss.includes(t) ? `<span class="is-miss" style="--c:${ORANGE()}"><i></i>missed</span>` : '<span class="is-muted">found</span>')).join('');
    foot.textContent = wrong.length ? `Returned instead: ${list(wrong.map(f => `${dot(f.id)} at ${f3(f.d)}`))}.` : miss.length ? 'It returned fewer dots than were wanted: the open cells hold no more.' : S.truth.length === 1 ? 'The search returned this one.' : 'The search returned exactly these.'; return;
  }
  const b = soFar(w.open), was = soFar(w.open - 1); found.title('the best so far');
  rows.innerHTML = b.length ? head('seen so far', '') + b.map((t, i) => line(t, i, `<span class="is-muted">${w.open > 1 && !was.some(x => x.id === t.id) ? 'new' : ''}</span>`)).join('') : ''; foot.textContent = b.length ? 'Whether these are really the nearest is not known yet.' : 'No dot has been looked at yet.';
}
theme.onChange(() => S.r && show());

/* ---------- the story: the arithmetic of the step on screen ---------- */
/** The distance from the question to a place, written out. */
const root = (a, d) => { const q = at(), t = i => `(${n3(q[i])} ${a[i] < 0 ? '+' : '−'} ${f3(Math.abs(a[i]))})²`; return `√(${t(0)} + ${t(1)}) = <em>${f3(d)}</em>`; };
function sums() {
  const parts = S.r.opened.map(c => S.ix.cells[c].length), got = S.truth.length - missed().length;
  return `everything:   ${S.n} dots\nthis search:  ${S.cells} centres + ${parts.length > 4 ? S.r.points : parts.join(' + ')} dots = <em>${S.r.work}</em>\nrecall:       ${got} found ÷ ${S.truth.length} wanted = <em>${n2(recall(S.r.found, S.truth))}</em>`;
}
/** Why these were missed: which cells they lie in, and how many would have to be opened. */
function why(miss) {
  const cells = [...new Set(miss.map(x => cellOf(x.id)))], need = Math.max(...cells.map(placeOf));
  return `${miss.length === 1 ? `${B(Dot(miss[0].id))} lies` : `Dots ${list(miss.map(x => B(String(x.id + 1))))} lie`} in ${cells.length === 1 ? `${cellName(cells[0])}, the ${nth(placeOf(cells[0]))} nearest cell` : `${list(cells.map(cellName))}`}, and only ${S.probe === 1 ? 'one was' : `${S.probe} were`} opened. The search goes by the distance to the centres, and a dot can be near when its centre is not. With <b>${need}</b> cells open nothing would be missed here.`;
}
function words(w) {
  const miss = missed(), m = mean(), avg = `Over ${TESTS} test questions this setting finds ${pct(m.recall)}.`;
  if (S.view === 'curve') {
    const line = r => { const t = enough(r); return `${`${100 * r}%`.padEnd(4)} found:  ${plural(t.probe, 'cell')} open, ${N(t.work)} comparisons`; };
    return { step: `${TESTS} test questions`, title: `${pct(m.recall)} found, for ${N(m.work)} comparisons`, body: `Each dot on the curve is one setting of the dial, tried on ${TESTS} other questions. With ${plural(S.probe, 'cell')} open the search finds ${pct(m.recall)} of the ${S.k === 1 ? 'nearest dots' : `${S.k} nearest`} on average, for ${pct(m.work / S.n)} of the work of looking at everything. Press a dot on the curve to choose it. Which one is right depends on what a miss costs you.`, math: [0.9, 0.99, 1].map(line).join('\n') };
  }
  if (w.stage === 'centres') { const first = S.r.order[0]; return { step: `step 1 of ${w.total}`, title: `Compare the question with the ${S.cells} centres`, body: `No dot has been looked at yet. The diamonds are the centres of the cells, worked out beforehand. Nearest are ${S.r.order.slice(0, clamp(S.probe, 2, 3)).map(o => `${B(cellName(o.id))} (${f3(o.d)})`).join(', ')}. ${S.probe === 1 ? 'The first will be opened' : `The first ${S.probe} will be opened`}, the rest stay shut.`, math: `distance to ${cellName(first.id)}:\n${root(S.ix.centres[first.id], first.d)}\ncomparisons so far: <em>${S.cells}</em>` }; }
  if (w.stage === 'cell') {
    const c = S.r.opened[w.open - 1], now = soFar(w.open), was = soFar(w.open - 1), fresh = now.filter(x => !was.some(y => y.id === x.id)), parts = S.r.opened.slice(0, w.open).map(c => S.ix.cells[c].length), size = parts[parts.length - 1];
    const news = !size ? 'It is empty.' : !was.length ? `The best of them is ${B(dot(now[0].id))}, ${f3(now[0].d)} away.` : fresh.length ? `${fresh.length === 1 ? 'One of them is' : `${fresh.length} of them are`} among the best ${S.k} now: ${list(fresh.map(x => B(dot(x.id))))}.` : 'None of them is nearer than what was already found.';
    return { step: `step ${S.walk} of ${w.total}`, title: `Open ${cellName(c)}: ${plural(size, 'dot')}`, body: `Its dots are compared one by one; each line on the map is one comparison. ${news} ${w.open < S.probe ? 'Next comes the cell with the next nearest centre.' : 'That was the last cell to open. A search in real use stops here and returns what it has.'}`, math: `${now.length ? `distance to ${dot(now[0].id)}:\n${root(S.lib.points[now[0].id], now[0].d)}\n` : ''}so far: ${S.cells} + ${parts.length > 5 ? parts.reduce((a, b) => a + b, 0) : parts.join(' + ')} = <em>${spent(w.open)}</em>` };
  }
  if (w.stage === 'check') return { step: `step ${S.walk} of ${w.total}`, title: miss.length ? `The check: ${miss.length} of ${S.truth.length} missed` : 'The check: nothing missed', body: `There is only one way to know what was missed: compare the question with all ${N(S.n)} dots. A search in real use does not do that, so it never knows. ${miss.length ? why(miss) : `This time the quick answer is the right one. ${avg}`}`, math: sums() };
  if (miss.length) return { step: 'something is missed', title: miss.length < S.truth.length ? `${miss.length} of the ${S.truth.length} nearest ${miss.length === 1 ? 'is' : 'are'} missed` : miss.length === 1 ? 'The nearest dot is missed' : `All ${miss.length} nearest are missed`, body: `${why(miss)} ${avg}`, math: sums() };
  return { step: 'result', title: `${S.truth.length === 1 ? 'The nearest is found' : `All ${S.truth.length} are found`}, with ${N(S.r.work)} comparisons, not ${N(S.n)}`, body: `The star is the question. It was compared with the ${S.cells} centres, then with the dots in the ${S.probe === 1 ? 'nearest cell' : `${S.probe} nearest cells`}. ${S.r.points < S.n ? `The other ${N(S.n - S.r.points)} dots were never looked at. ` : ''}${avg} <b>Drag the star</b> towards a border, or open fewer cells, until something is missed.`, math: sums() };
}

/* ---------- start ---------- */
build();
window.__aie = { S, plot, chart, walk, missed, mean };                    // for the page test
