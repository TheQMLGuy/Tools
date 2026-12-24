// Number triangles: grow a triangle entry by entry from its rule, light the entries each one is made from,
// colour it by what its numbers do, and read Pascal's rows as coin-flip chances.
// All numbers come from triangle-engine.js (exact BigInt); every overlay is computed from those numbers here.
import { Plot, Transport, ui, theme, fmt, esc, alpha, clamp, rng } from '../../lab/lab.js';
import { TRIANGLES, IDS, SEQ, build, rowLen, shallow, hockey, choose } from './triangle-engine.js';

export const S = {
  id: 'pascal', rows: 10, placed: 0, last: null, sel: null, hover: null,
  overlay: 'none', mod: 2, mark: null, flips: null, T: [],
};
const START_ROWS = 5;

/* ---------- the cells ---------- */
export const order = () => { const out = []; for (let n = 0; n < S.rows; n++) for (let k = 0; k < rowLen(S.id, n); k++) out.push([n, k]); return out; };
const total = () => order().length;
const firstRows = r => { let c = 0; for (let n = 0; n < Math.min(r, S.rows); n++) c += rowLen(S.id, n); return c; };
const indexOf = (n, k) => { let c = 0; for (let i = 0; i < n; i++) c += rowLen(S.id, i); return c + k; };
export const isPlaced = (n, k) => n >= 0 && n < S.rows && k >= 0 && k < rowLen(S.id, n) && indexOf(n, k) < S.placed;
const rowFull = n => isPlaced(n, rowLen(S.id, n) - 1);
const fullRows = () => { let r = 0; while (r < S.rows && rowFull(r)) r++; return r; };
export const cellXY = (n, k) => ({ x: k - (rowLen(S.id, n) - 1) / 2, y: -n });
const val = (n, k) => S.T[n][k].v;
const sci = (v, d) => Number(v).toExponential(d).replace('e+', 'e');   // rounded, not cut off
/** A whole number for a small box: in full when it fits, else as 1.2e13. */
function short(v, room) { const s = v.toString(); return s.length <= room ? s : sci(v, 1); }
const bigFmt = v => { const s = v.toString(); return s.length > 15 ? `${sci(v, 3)} (${s.length} digits)` : s; };

function rebuild() { S.T = build(S.id, S.rows); }

/* ---------- pictures ---------- */
function triView() {
  const half = (Math.max(...Array.from({ length: S.rows }, (_, n) => rowLen(S.id, n))) - 1) / 2;
  // room for the sums beside the rows: about 88 pixels, however small the boxes are on this screen
  const W = Math.max(200, (tri.rect && tri.rect.W) || 600), room = 88 * (2 * half + 1.2) / (W - 88), left = S.overlay === 'diag' ? room : 0, right = S.overlay === 'sums' ? room : 0;
  return { x: [-half - 0.6 - left, half + 0.6 + right], y: [-(S.rows - 1) - 0.6, 0.6] };
}
const tri = new Plot('#tri', { axes: false, grid: false, x: [-5, 5], y: [-9.6, 0.6], draw: p => drawTri(p) });
const bars = new Plot('#bars', { title: 'row as chances', xLabel: 'k', yTicks: true, grid: true, x: [-0.6, 4.6], y: [0, 0.5], draw: p => drawBars(p) });

function cellFill(n, k) {
  const v = val(n, k);
  if (S.overlay === 'mod') { const r = Number(((v % BigInt(S.mod)) + BigInt(S.mod)) % BigInt(S.mod)); return r === 0 ? null : alpha(theme.series((r - 1) % 8), 0.62); }
  if (S.overlay === 'diag') { const d = n + k; return alpha(theme.series(d % 6), d === hoverDiag() ? 0.75 : 0.32); }
  return null;
}
const hoverDiag = () => { const c = S.hover || S.sel; return c ? c[0] + c[1] : -1; };
const focusCell = () => S.hover || S.sel || S.last;
function stickCells() { if (S.overlay !== 'hockey' || S.id !== 'pascal') return []; const c = S.sel || S.hover || [Math.min(6, S.rows - 1), 2]; return c[1] >= 1 ? hockey(c[0], c[1]) : []; }
export function catalanCells() { const out = []; for (let m = 0; 2 * m < S.rows; m++) { out.push([2 * m, m]); if (m + 1 <= 2 * m) out.push([2 * m, m + 1]); } return out; }

function drawTri(p) {
  if (!S.T.length) return;
  // each number gets the largest mono size (at most 15 px) at which it fits its box; below 7 px it is shortened to 1.2e13
  const cw = p.sx, maxSize = clamp(cw * 0.34, 8, 15), boxW = cw * 0.86;
  const label = v => { let s = v.toString(), size = Math.min(maxSize, boxW / (s.length * 0.62)); if (size < 7) { s = short(v, Math.max(3, Math.floor(boxW / (7 * 0.62)))); size = Math.min(maxSize, boxW / (s.length * 0.62)); } return { s, size }; };
  const fc = focusCell(), parents = fc && isPlaced(...fc) ? S.T[fc[0]][fc[1]].from : [];
  const stick = stickCells(), cat = S.mark === 'catalan' ? catalanCells() : [];
  const inList = (L, n, k) => L.some(([a, b]) => a === n && b === k);
  for (let n = 0; n < S.rows; n++) for (let k = 0; k < rowLen(S.id, n); k++) {
    const { x, y } = cellXY(n, k), on = isPlaced(n, k);
    if (!on) { p.rect2(x - 0.44, y - 0.4, x + 0.44, y + 0.4, { color: theme.c('--ink-faint'), width: 1, alpha: 0.35 }); continue; }
    const lit = inList(parents, n, k), st = inList(stick, n, k), ct = inList(cat, n, k);
    let fill = cellFill(n, k) || alpha(theme.c('--plot-ground'), 1);
    if (st) fill = alpha(theme.series(1), 0.5);
    if (ct) fill = alpha(theme.series(0), k === n / 2 ? 0.6 : 0.3);
    if (lit) fill = alpha(theme.c('--gilt'), 0.42);
    p.rect2(x - 0.46, y - 0.42, x + 0.46, y + 0.42, { fill, color: theme.c('--ink-faint'), width: 1 });
    const isF = fc && fc[0] === n && fc[1] === k;
    if (isF) p.rect2(x - 0.46, y - 0.42, x + 0.46, y + 0.42, { color: theme.c('--gilt'), width: 3 });
    else if (lit) p.rect2(x - 0.46, y - 0.42, x + 0.46, y + 0.42, { color: theme.c('--gilt'), width: 2, dash: [4, 3] });
    const lb = label(val(n, k)); p.text(x, y, lb.s, { align: 'center', size: lb.size, mono: true, weight: isF ? 700 : 500, color: theme.c('--ink') });
  }
  if (fc && isPlaced(...fc)) for (const [a, b] of parents) { const P = cellXY(a, b), Q = cellXY(...fc); p.arrow(P.x + (Q.x - P.x) * 0.25, P.y + (Q.y - P.y) * 0.25, P.x + (Q.x - P.x) * 0.72, P.y + (Q.y - P.y) * 0.72, { color: theme.c('--gilt'), width: 2, head: 7 }); }
  if (S.overlay === 'sums') for (let n = 0; n < S.rows; n++) if (rowFull(n)) { const { x } = cellXY(n, rowLen(S.id, n) - 1); p.text(x + 0.7, -n, '= ' + short(rowSum(n), 9), { size: 12, mono: true, color: theme.c('--ink-muted') }); }
  if (S.overlay === 'diag') for (let d = 0; d < S.rows; d++) { if (!shallow(S.T, d).every(c => isPlaced(...c))) continue; const { x } = cellXY(d, 0); p.text(x - 0.62, -d, short(diagSum(d), 8) + ' =', { size: 12, mono: true, align: 'right', color: d === hoverDiag() ? theme.c('--ink') : theme.c('--ink-muted'), weight: d === hoverDiag() ? 700 : 500 }); }
}
const rowSum = n => S.T[n].reduce((s, e) => s + e.v, 0n);
const diagSum = d => shallow(S.T, d).reduce((s, [a, b]) => s + val(a, b), 0n);

/** The row the bar chart shows: the selected (or pointed-at) entry's row, else the last full row. */
export function barRow() { const c = S.hover || S.sel; if (c && rowFull(c[0])) return c[0]; return Math.max(0, fullRows() - 1); }
export function rowShares(n) { const sum = rowSum(n); return S.T[n].map(e => Number(e.v) / Number(sum)); }
function barsView() {
  const n = barRow(), sh = rowShares(n), fl = S.flips && S.flips.n === n ? S.flips : null;
  let top = Math.max(...sh); if (fl) top = Math.max(top, ...fl.counts.map(c => c / fl.total));
  return { x: [-0.6, sh.length - 0.4], y: [0, top * 1.18 || 1] };
}
function drawBars(p) {
  if (!S.T.length) return;
  const n = barRow(), sh = rowShares(n), fl = S.flips && S.flips.n === n ? S.flips : null;
  sh.forEach((s, k) => p.rect2(k - 0.38, 0, k + 0.38, s, { fill: alpha(theme.series(0), 0.55), color: theme.series(0), width: 1.5 }));
  if (fl) fl.counts.forEach((c, k) => p.dot(k, c / fl.total, { color: theme.c('--gilt'), r: 4.5, shape: 'diamond' }));
  const t = document.querySelector('#bars .lab-plot-title');
  if (t) t.textContent = S.id === 'pascal' ? `row ${n} ÷ 2^${n}: chance of k heads` : `row ${n} as shares of its sum`;
}

/* ---------- side panel ---------- */
const side = document.querySelector('#side');
const story = ui.story('#story');
const tCard = ui.card(side, 'The triangle');
const triSel = ui.select(tCard, { label: 'triangle', options: IDS.map(id => [id, TRIANGLES[id].name]), value: S.id, onChange: v => setTriangle(v) });
const about = document.createElement('div'); about.className = 'ct-about'; tCard.appendChild(about);
const rule = document.createElement('div'); rule.className = 'ct-rule'; rule.id = 'rule'; tCard.appendChild(rule);
const rowsSlider = ui.slider(tCard, { label: 'rows', min: 5, max: 16, step: 1, value: S.rows, format: v => String(Math.round(v)), onInput: v => setRows(Math.round(v)) });

const gCard = ui.card(side, 'Grow it');
const transport = new Transport(gCard, { speed: 12, onStep: placeOne, onReset: () => { S.placed = 1; S.last = [0, 0]; S.sel = null; S.flips = null; entryStory(0, 0, 'reset'); refresh(); } });
const read = ui.readout(gCard, [['placed', 'entries grown'], ['val', 'entry'], ['sum', 'its row sum']]);

const oCard = ui.card(side, 'Colour by');
const overlaySel = ui.select(oCard, { label: 'overlay', options: [['none', 'nothing'], ['mod', 'remainder mod n'], ['sums', 'row sums'], ['diag', 'shallow diagonals'], ['hockey', 'hockey stick (Pascal)']], value: S.overlay, onChange: v => { S.overlay = v; S.mark = null; overlayStory(); refresh(); } });
const modSlider = ui.slider(oCard, { label: 'n', min: 2, max: 9, step: 1, value: S.mod, format: v => String(Math.round(v)), onInput: v => { S.mod = Math.round(v); overlayStory(); refresh(); } });

const bCard = ui.card(side, 'Row as coin flips');
const bText = document.createElement('div'); bText.className = 'lab-field-hint'; bCard.appendChild(bText);
const bRow = ui.row(bCard);
const flipBtn = ui.button(bRow, { label: 'flip 2000 times', kind: 'plain', onClick: () => flip(2000) });

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Pascal mod 2', text: 'Colour the odd entries of 16 rows: a pattern of triangles inside triangles appears.', run: () => { setup('pascal', 16); S.overlay = 'mod'; S.mod = 2; overlaySel.set('mod', true); modSlider.set(2, true); overlayStory(); refresh(); } },
  { title: 'Fibonacci in the shallow diagonals', text: 'Add Pascal’s entries along shallow diagonals.', run: () => { setup('pascal', 12); S.overlay = 'diag'; overlaySel.set('diag', true); overlayStory(); refresh(); } },
  { title: 'Catalan numbers from Pascal', text: 'The middle of every even row minus its neighbour.', run: () => { setup('pascal', 15); S.overlay = 'none'; overlaySel.set('none', true); S.mark = 'catalan'; catalanStory(); refresh(); } },
  { title: 'A row as a coin-flip distribution', text: 'Row 10 ÷ 2¹⁰ against 2000 rounds of 10 flips.', run: () => { setup('pascal', 11); S.sel = [10, 5]; flip(2000); } },
]);

function setup(id, rows) {
  S.id = id; triSel.set(id, true); S.rows = rows; rowsSlider.set(rows, true); rebuild();
  S.placed = total(); S.last = null; S.sel = null; S.hover = null; S.mark = null; S.flips = null; transport.pause(); transport.done = true; transport._sync(); showAbout();
}
function setTriangle(id) {
  S.id = id; rebuild(); S.placed = firstRows(START_ROWS); S.sel = null; S.flips = null; S.mark = null;
  S.last = order()[S.placed - 1]; transport.rearm(); showAbout();
  if (S.overlay === 'hockey' && id !== 'pascal') { S.overlay = 'none'; overlaySel.set('none', true); }
  story.set({ step: 'new triangle', title: TRIANGLES[id].name, body: `${esc(TRIANGLES[id].about)} The first ${START_ROWS} rows are grown; press <b>step</b> to add the next entry, or <b>run</b> to grow the rest.`, math: TRIANGLES[id].rule });
  refresh();
}
function setRows(r) {
  const wasAll = S.placed >= total();
  S.rows = r; rebuild(); S.placed = wasAll ? total() : Math.min(S.placed, total());
  if (S.sel && S.sel[0] >= r) S.sel = null;
  if (S.placed < total()) transport.rearm(); else { transport.done = true; transport._sync(); }
  refresh();
}
function showAbout() { about.textContent = TRIANGLES[S.id].about; rule.textContent = TRIANGLES[S.id].rule; }

function placeOne() {
  if (S.placed >= total()) return true;
  const [n, k] = order()[S.placed]; S.placed++; S.last = [n, k];
  entryStory(n, k, `entry ${S.placed} of ${total()}`);
  refresh();
  return S.placed >= total();
}
function entryStory(n, k, step) {
  if (!isPlaced(n, k)) { story.set({ step, title: `Row ${n}, entry ${k} is not grown yet`, body: 'Press <b>step</b> or <b>run</b> to grow the triangle down to it.' }); return; }
  const e = S.T[n][k], parents = e.from.map(([a, b]) => `(${a}, ${b})`);
  const body = parents.length
    ? `Made from ${parents.length === 1 ? 'the entry' : 'the entries'} ${parents.join(' and ')}, lit in gold. The rule: ${esc(TRIANGLES[S.id].rule)}.`
    : `No parents: ${esc(e.how)}. The rule: ${esc(TRIANGLES[S.id].rule)}.`;
  story.set({ step, title: `Row ${n}, entry ${k}: ${bigFmt(e.v)}`, body, math: `T(${n}, ${k}): ${e.how}` });
}

/* ---------- overlays, all computed from the numbers ---------- */
function seqCheck(key, got) {
  const name = TRIANGLES[S.id][key]; if (!name || !got.length) return '';
  const want = SEQ[name].f(got.length), okk = got.every((v, i) => v === want[i]);
  return okk ? ` These are ${SEQ[name].name}: all ${got.length} match.` : ` They do not match ${SEQ[name].name}.`;
}
function overlayStory() {
  const R = fullRows();
  if (S.overlay === 'none') { story.set({ step: 'overlay', title: 'No overlay', body: 'Plain numbers. Pick an overlay to colour the triangle by what its numbers do.' }); return; }
  if (S.overlay === 'mod') {
    let zero = 0, all = 0; for (let n = 0; n < S.rows; n++) for (let k = 0; k < rowLen(S.id, n); k++) if (isPlaced(n, k)) { all++; if (val(n, k) % BigInt(S.mod) === 0n) zero++; }
    const sier = S.id === 'pascal' && S.mod === 2 ? ' In Pascal’s triangle the odd entries form Sierpiński’s triangle: the pattern of the top 2ʲ rows appears twice more, side by side, in the next 2ʲ rows, with an all-even hole between the two copies.' : '';
    story.set({ step: 'overlay', title: `Coloured by remainder mod ${S.mod}`, body: `Entries divisible by ${S.mod} stay plain; each other remainder has its own colour.${sier}`, math: `${zero} of ${all} grown entries are divisible by ${S.mod}; ${all - zero} are not` });
    return;
  }
  if (S.overlay === 'sums') {
    const got = Array.from({ length: R }, (_, n) => rowSum(n));
    story.set({ step: 'overlay', title: 'Row sums', body: `Each full row added up, shown on its right.${seqCheck('sums', got) || ' No famous name is claimed for this triangle’s row sums.'}`, math: got.slice(0, 10).map((v, n) => `row ${n}: ${short(v, 14)}`).join('   ') });
    return;
  }
  if (S.overlay === 'diag') {
    const got = []; for (let d = 0; d < S.rows; d++) { if (!shallow(S.T, d).every(c => isPlaced(...c))) break; got.push(diagSum(d)); }
    const ex = got.length > 4 ? shallow(S.T, 4).map(([a, b]) => val(a, b).toString()).join(' + ') + ' = ' + got[4] : '';
    story.set({ step: 'overlay', title: 'Shallow diagonals', body: `A shallow diagonal starts at the left end of row d and climbs one row up and one entry right each time; each colour band is one, its sum on the left.${seqCheck('diag', got) || ' No famous name is claimed for this triangle’s diagonals.'}`, math: ex ? `diagonal 4: ${ex}` : '' });
    return;
  }
  if (S.overlay === 'hockey') {
    if (S.id !== 'pascal') { story.set({ step: 'overlay', title: 'The hockey stick is a Pascal fact', body: 'Switch to Pascal’s triangle to see it; the other triangles follow other rules.' }); return; }
    const c = S.sel || S.hover || [Math.min(6, S.rows - 1), 2];
    if (c[1] < 1) { story.set({ step: 'overlay', title: 'Pick an entry off the left edge', body: 'Click any entry except a left-edge 1 to draw its hockey stick.' }); return; }
    const st = hockey(c[0], c[1]), parts = st.map(([a, b]) => val(a, b)), sum = parts.reduce((s, v) => s + v, 0n);
    story.set({ step: 'overlay', title: `Hockey stick for C(${c[0]}, ${c[1]})`, body: `Add the entries running up the diagonal from C(${c[0] - 1}, ${c[1] - 1}) to the edge: they total C(${c[0]}, ${c[1]}), the entry just below and to the right of where you started. Click another entry to move the stick.`, math: `${st.map(([a, b]) => `C(${a}, ${b})`).join(' + ')}\n= ${parts.join(' + ')} = ${sum}   and C(${c[0]}, ${c[1]}) = ${val(c[0], c[1])}` });
  }
}
function catalanStory() {
  const lines = []; for (let m = 0; 2 * m < S.rows; m++) { const a = val(2 * m, m), b = m + 1 <= 2 * m ? val(2 * m, m + 1) : 0n; lines.push(`m=${m}: C(${2 * m}, ${m}) − C(${2 * m}, ${m + 1}) = ${a} − ${b} = ${a - b}`); }
  story.set({ step: 'try this', title: 'Catalan numbers from Pascal’s triangle', body: 'In each even row 2m, the middle entry minus its right neighbour gives 1, 1, 2, 5, 14, 42, …: the Catalan numbers, which count the ways to write m pairs of brackets correctly.', math: lines.map((t, i) => (i % 2 || i === lines.length - 1 ? t : t.padEnd(40))).reduce((s, t, i) => s + (i === 0 ? '' : i % 2 ? '   ' : '\n') + t, '') });
}

/* ---------- coin flips ---------- */
let seed = 7;
export function flip(times) {
  if (S.id !== 'pascal') return;
  const n = barRow(), r = rng(seed++), counts = new Array(n + 1).fill(0);
  for (let t = 0; t < times; t++) { let h = 0; for (let i = 0; i < n; i++) if (r() < 0.5) h++; counts[h]++; }
  S.flips = { n, counts, total: times };
  const pk = counts.indexOf(Math.max(...counts)), sh = rowShares(n);
  let tv = 0; counts.forEach((c, k) => { tv += Math.abs(c / times - sh[k]); }); tv /= 2;
  story.set({ step: 'coin flips', title: `${times} rounds of ${n} fair coin flips`, body: `Gold diamonds: how often each number of heads came up. Bars: row ${n} of Pascal’s triangle divided by 2^${n} = ${2 ** n}, the binomial chances with p = ½. The two agree up to sampling noise, which shrinks like 1/√(rounds).`, math: `most common: ${pk} heads, ${counts[pk]} times (${fmt(counts[pk] / times, 3)}); C(${n}, ${pk})/2^${n} = ${val(n, pk)}/${2 ** n} = ${fmt(sh[pk], 3)}\ntotal variation gap between the flips and the row: ${fmt(tv, 3)}` });
  refresh();
}

/* ---------- pointing ---------- */
export function cellAt(w) {
  const n = Math.round(-w.y); if (n < 0 || n >= S.rows) return null;
  const k = Math.round(w.x + (rowLen(S.id, n) - 1) / 2); if (k < 0 || k >= rowLen(S.id, n)) return null;
  const c = cellXY(n, k); if (Math.abs(c.x - w.x) > 0.48 || Math.abs(c.y - w.y) > 0.45) return null;
  return [n, k];
}
tri.on('move', w => { const c = cellAt(w); const same = c && S.hover && c[0] === S.hover[0] && c[1] === S.hover[1]; if (same || (!c && !S.hover)) return; S.hover = c; if (c) { if (S.overlay === 'hockey') overlayStory(); else entryStory(c[0], c[1], 'pointed at'); } refresh(); });
tri.on('leave', () => { if (S.hover) { S.hover = null; refresh(); } });
tri.on('click', w => { const c = cellAt(w); S.sel = c; if (c) { if (S.overlay === 'hockey') overlayStory(); else entryStory(c[0], c[1], 'selected'); } refresh(); });

function refresh() {
  modSlider.el.hidden = S.overlay !== 'mod';
  const pas = S.id === 'pascal';
  bRow.hidden = !pas;
  bText.textContent = pas ? `Row n of Pascal’s triangle counts the ways to get k heads in n flips. Flip n fair coins 2000 times and compare (n = row ${barRow()}, the selected row).` : 'Only Pascal’s rows count coin flips; for this triangle the chart shows each entry’s share of its row.';
  read.set('placed', `${S.placed} of ${total()}`);
  const c = focusCell();
  if (c && isPlaced(...c)) { read.set('val', `(${c[0]}, ${c[1]}) = ${short(val(...c), 14)}`); read.set('sum', rowFull(c[0]) ? short(rowSum(c[0]), 14) : 'row not full'); }
  else { read.set('val', '—'); read.set('sum', '—'); }
  tri.setView(triView()); bars.setView(barsView());
}
export const geometry = () => ({ tri: { view: tri.view, rect: tri.rect }, bars: { view: bars.view, rect: bars.rect } });

addEventListener('resize', () => requestAnimationFrame(refresh));   // the room for the sums depends on the width

/* ---------- start ---------- */
rebuild(); showAbout();
S.placed = firstRows(START_ROWS); S.last = order()[S.placed - 1];
story.set({ step: 'start', title: "Pascal's triangle, grown to row 4", body: `${esc(TRIANGLES.pascal.about)} Press <b>step</b> to add the next entry and see the two entries it comes from, or <b>run</b> to grow the rest.`, math: TRIANGLES.pascal.rule });
refresh();
