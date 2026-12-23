// The page: pick one of ten algorithms and a table, then walk the algorithm one real step at a time.
// Each algorithm (js/algos/*.js) is a generator that yields its steps, computed from the rows on screen:
// { title, body, math, state, table, result }. This file only shows them: the story, the table, the picture.
import { Plot, Transport, ui, theme, alpha, esc } from '../../../lab/lab.js';
import { DATASETS, copyRows, target } from './datasets.js';
import { val, rng } from './core.js';
import linear from './algos/linear-regression.js';
import logistic from './algos/logistic-regression.js';
import tree from './algos/decision-tree.js';
import forest from './algos/random-forest.js';
import knn from './algos/knn.js';
import bayes from './algos/naive-bayes.js';
import svm from './algos/svm.js';
import kmeans from './algos/kmeans.js';
import dbscan from './algos/dbscan.js';
import pca from './algos/pca.js';

const ALGOS = [linear, logistic, tree, forest, knn, bayes, svm, kmeans, dbscan, pca];
const kit = { theme, alpha };
const $ = id => document.getElementById(id);
const supports = (a, id) => a.datasets[id] === true;
const home = a => Object.keys(a.datasets).find(id => supports(a, id));

const S = {
  algo: tree, ds: DATASETS.tennis,
  rows: Object.fromEntries(Object.values(DATASETS).map(d => [d.id, copyRows(d.rows)])),   // each table keeps its edits
  sets: {},            // settings per algorithm and table
  steps: [], at: 0, handles: [], plot: null, plotKey: '', dataSeed: 1, error: null,
};
const setKey = () => S.algo.id + '|' + S.ds.id;
const set = () => S.sets[setKey()];
const ctx = () => ({ kit, ds: S.ds, rows: S.rows[S.ds.id], set: set() });
const step = () => S.steps[S.at];

/* ---------- side panel ---------- */
const side = $('side');
const pickCard = ui.card(side, 'Algorithm and table');
const algoSel = ui.select(pickCard, { label: 'algorithm', options: ALGOS.map(a => [a.id, a.name]), value: S.algo.id, onChange: id => chooseAlgo(ALGOS.find(a => a.id === id)) });
algoSel.input.id = 'algo';
const dsSeg = ui.seg(pickCard, { label: 'table', options: Object.values(DATASETS).map(d => [d.id, d.name]), value: S.ds.id, onChange: id => chooseData(id) });
const dsAbout = document.createElement('p'); dsAbout.className = 'step-note'; pickCard.appendChild(dsAbout);

const runCard = ui.card(side, 'Step through it');
const transport = new Transport(runCard, { speed: 2, onStep: () => { if (S.at < S.steps.length - 1) show(S.at + 1); return S.at >= S.steps.length - 1; }, onReset: () => show(0) });
const backBtn = ui.button(transport.el, { label: 'back', kind: 'plain', title: 'One step back (←)', onClick: () => { transport.pause(); if (S.at > 0) show(S.at - 1); } });
transport.el.insertBefore(backBtn, transport.el.firstChild);
const endBtn = ui.button(transport.el, { label: 'to the end', kind: 'ghost', title: 'Jump to the last step', onClick: () => { transport.pause(); show(S.steps.length - 1); } });
window.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); transport.pause(); if (S.at > 0) show(S.at - 1); }
});
const counter = document.createElement('p'); counter.className = 'step-note'; counter.id = 'counter'; runCard.appendChild(counter);

const setCard = ui.card(side, 'Settings');
const setBox = setCard;

const dataCard = ui.card(side, 'The table');
const dataRow = ui.row(dataCard);
ui.button(dataRow, { label: 'new data', onClick: newData, title: 'Move every value a little (or change a few cells of the tennis table)' });
ui.button(dataRow, { label: 'add a row', onClick: addRow });
ui.button(dataRow, { label: 'restore', kind: 'ghost', onClick: restore, title: 'Put the table back as it was' });
const dataNote = document.createElement('p'); dataNote.className = 'step-note'; dataCard.appendChild(dataNote);

const tryCard = ui.card(side, 'Try this');
const tryBox = document.createElement('div'); tryCard.appendChild(tryBox);

const story = ui.story('#story');

/* ---------- settings ---------- */
function defaults(a, ds) { return Object.fromEntries(a.settings(ds).map(s => [s.key, s.value])); }
function ensureSet() { if (!S.sets[setKey()]) S.sets[setKey()] = defaults(S.algo, S.ds); }

function buildSettings() {
  setBox.innerHTML = '';
  const cur = set();
  for (const s of S.algo.settings(S.ds)) {
    const change = v => { cur[s.key] = v; changed(); };
    if (s.type === 'select') ui.select(setBox, { label: s.label, options: s.options, value: cur[s.key], onChange: change });
    else if (s.type === 'seg') ui.seg(setBox, { label: s.label, options: s.options, value: cur[s.key], onChange: change });
    else if (s.type === 'check') ui.check(setBox, { label: s.label, value: !!cur[s.key], onChange: change });
    else if (s.type === 'slider') {
      const snap = v => (s.snap ? s.snap(v) : s.log ? v : Math.round(v / s.step) * s.step);
      ui.slider(setBox, { label: s.label, min: s.min, max: s.max, step: s.step || 'any', value: cur[s.key], log: !!s.log, hint: s.hint || '', format: v => s.format(snap(v)), onInput: v => change(+snap(v).toPrecision(10)) });
    } else if (s.type === 'button') {
      const row = setBox.querySelector('.lab-btns') || ui.row(setBox);
      ui.button(row, { label: s.label, onClick: () => { cur[s.key] = (cur[s.key] || 0) + 1; (s.clears || []).forEach(k => { cur[k] = null; }); changed(true); } });
    }
  }
  if (!setBox.children.length) setBox.appendChild(Object.assign(document.createElement('p'), { className: 'step-note', textContent: 'Nothing to set.' }));
}
/** A setting changed: rebuild the picture if its axes changed, recompute, and start again (or stay at the end if that is where we were). */
function changed(fromStart) {
  transport.pause();
  const atEnd = S.at === S.steps.length - 1 && S.at > 0;
  recompute(atEnd && !fromStart ? 'end' : 'start');
  buildPlot();   // after the steps, so a new picture never draws the old algorithm's state
}

/* ---------- choosing ---------- */
function chooseAlgo(a) {
  transport.pause();
  S.algo = a;
  if (!supports(a, S.ds.id)) S.ds = DATASETS[home(a)];
  enter('start');
}
function chooseData(id) {
  transport.pause();
  if (!supports(S.algo, id)) {
    dsSeg.set(S.ds.id, true);
    story.set({ step: 'not this table', title: `${S.algo.name} does not run on the ${DATASETS[id].name} table`, body: esc(S.algo.datasets[id]) + ' Press step to carry on where you were.' });
    return;
  }
  S.ds = DATASETS[id];
  enter('start');
}
/** Show the current algorithm on the current table from scratch: controls, picture, steps. */
function enter(mode) {
  ensureSet();
  algoSel.set(S.algo.id, true);
  dsSeg.set(S.ds.id, true);
  dsSeg.el.querySelectorAll('button').forEach((b, i) => { const id = Object.keys(DATASETS)[i], ok = supports(S.algo, id); b.classList.toggle('is-off', !ok); b.title = ok ? DATASETS[id].about : S.algo.datasets[id]; });
  dsAbout.textContent = S.ds.about;
  transport.speed = S.algo.speed || 2;
  buildSettings();
  buildTries();
  buildNotes();
  S.plotKey = '';
  recompute(mode);
  buildPlot();
}

/* ---------- running the algorithm ---------- */
function recompute(mode = 'keep') {
  const was = S.at;
  try { S.steps = [...S.algo.run({ ds: S.ds, rows: copyRows(S.rows[S.ds.id]), set: set() })]; S.error = null; }
  catch (err) { S.error = err; S.steps = []; }
  if (!S.steps.length) S.steps = [{ title: 'Nothing to show', body: S.error ? 'This table stopped the algorithm: ' + esc(S.error.message) + '. Restore the table.' : 'No steps.', state: null, table: {} }];
  S.at = mode === 'end' ? S.steps.length - 1 : mode === 'start' ? 0 : Math.min(was, S.steps.length - 1);
  show(S.at);
}
function show(i) {
  S.at = Math.max(0, Math.min(i, S.steps.length - 1));
  const st = step(), n = S.steps.length;
  story.set({ step: `step ${S.at + 1} of ${n}`, title: st.title, body: st.body || '', math: st.math || '' });
  counter.textContent = `${S.algo.name} on the ${S.ds.name} table: step ${S.at + 1} of ${n}.` + (S.at === n - 1 ? ' This is the last step.' : '');
  transport.done = S.at >= n - 1; transport._sync();
  backBtn.disabled = S.at === 0; endBtn.disabled = S.at >= n - 1;
  S.handles = st.state && S.algo.handles ? S.algo.handles(st, ctx()) : [];
  renderTable(st.table || {});
  if (S.plot) S.plot.request();
}

/* ---------- the picture ---------- */
function buildPlot() {
  const spec = S.algo.plot(S.ds, set()), key = S.algo.id + '|' + S.ds.id + '|' + spec.key;
  if (key === S.plotKey && S.plot) return;
  S.plotKey = key;
  const box = $('plot-box'); box.innerHTML = '';
  const host = document.createElement('div'); host.className = 'lab-plot'; host.id = 'plot'; box.appendChild(host);
  const plot = new Plot(host, { ...spec.opts, draw: p => { const st = step(); if (st && st.state) S.algo.draw(p, st.state, ctx()); } });
  if (S.algo.click) plot.on('click', at => {
    const patch = S.algo.click(at, ctx());
    if (!patch) return;
    Object.assign(set(), roundSet(patch)); recompute('keep');
  });
  if (S.algo.handles) plot.draggable(() => S.handles, {
    radius: 12,
    onDrag(h, i, at) {
      const res = S.algo.drop(h, at, ctx(), step());
      if (!res) return;
      if (res.row !== undefined) patchRow(res.row, res.patch);
      if (res.set) Object.assign(set(), roundSet(res.set));
      recompute('keep');
    },
  });
  S.plot = plot;
  const hint = typeof S.algo.hint === 'function' ? S.algo.hint(S.ds) : S.algo.hint;
  $('hint').textContent = (hint ? hint + ' ' : S.algo.handles ? 'Drag any dot to change that row. ' : '') + 'Click a cell in the table to change it.';
  buildLegend();
}
/** Points the visitor moves are kept to two decimals, so the arithmetic on screen stays readable. */
function roundSet(patch) {
  const r = v => (typeof v === 'number' ? Math.round(v * 100) / 100 : v && typeof v === 'object' && !Array.isArray(v) && !v.pts ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r(x)])) : v);
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, r(v)]));
}
const SHAPE_SVG = {
  circle: '<circle cx="6" cy="6" r="5"/>', square: '<rect x="1.5" y="1.5" width="9" height="9"/>', triangle: '<path d="M6 0.8 L11.2 10.5 H0.8 Z"/>',
};
function buildLegend() {
  const box = $('legend'), tc = target(S.ds);
  box.innerHTML = '';
  if (tc.type !== 'cat') return;
  const groups = S.algo.id === 'kmeans' || S.algo.id === 'dbscan';
  const shapes = ['circle', 'square', 'triangle'];
  const fill = () => {
    box.innerHTML = (groups ? '<span>shape is the species, colour the group found:</span>' : '') + tc.values.map((v, k) => {
      const kind = S.ds.id === 'tennis' ? 'square' : shapes[k] || 'circle';
      return `<span><svg viewBox="0 0 12 12" aria-hidden="true" fill="${groups ? theme.c('--ink-muted') : theme.series(k)}">${SHAPE_SVG[kind]}</svg>${esc(v)}</span>`;
    }).join('');
  };
  fill();
}
theme.onChange(() => buildLegend());

/* ---------- the table ---------- */
const table = $('table');
function renderTable(spec) {
  const ds = S.ds, rows = S.rows[ds.id], cols = ds.cols, extra = spec.cols || [];
  const hl = new Set(spec.hl || []), dim = new Set(spec.dim || []), dimCols = new Set(spec.dimCols || []);
  const order = spec.order || rows.map((r, i) => i);
  $('table-title').textContent = `${ds.name}: ${rows.length} ${rows.length === 1 ? ds.thing : ds.things}`;
  $('table-sub').textContent = 'click a cell to change it';
  const sw = k => `<i class="sw" style="background:${k < 0 ? theme.c('--ink-faint') : theme.series(k)}"></i>`;
  let h = '<thead><tr><th class="is-text">#</th>' + cols.map(c => `<th class="${c.type === 'cat' ? 'is-text' : ''}${c.key === spec.col ? ' is-col' : ''}${dimCols.has(c.key) ? ' is-dimcol' : ''}" title="${esc(c.label + (c.unit ? ' (' + c.unit + ')' : '') + (c.target ? ', the answer' : ''))}">${esc(c.label)}</th>`).join('')
    + extra.map(e => `<th class="is-extra${typeof e.values.find(v => v !== null && v !== undefined) === 'string' ? ' is-text' : ''}">${esc(e.label)}</th>`).join('') + '</tr></thead><tbody>';
  for (const i of order) {
    const r = rows[i];
    h += `<tr class="${hl.has(i) ? 'is-hl' : ''}${dim.has(i) ? ' is-dim' : ''}" data-row="${i}"><td class="is-text is-num-cell">${i + 1}${rows.length > 3 ? `<button type="button" class="rm" data-rm="${i}" title="remove row ${i + 1}" aria-label="remove row ${i + 1}">×</button>` : ''}</td>`;
    h += cols.map(c => `<td class="is-cell${c.type === 'cat' ? ' is-text' : ''}${c.key === spec.col ? ' is-col' : ''}${dimCols.has(c.key) ? ' is-dimcol' : ''}" data-key="${c.key}">${c.type === 'cat' && c.target ? sw(c.values.indexOf(r[c.key])) : ''}${esc(val(r[c.key]))}</td>`).join('');
    h += extra.map(e => {
      const v = e.values[i];
      if (v === null || v === undefined || v === '') return '<td class="is-extra"></td>';
      const text = e.fmt ? e.fmt(v) : typeof v === 'number' ? val(v) : String(v);
      return `<td class="is-extra${typeof v === 'string' ? ' is-text' : ''}">${e.swatch ? sw(e.swatch[i]) : ''}${esc(text)}</td>`;
    }).join('') + '</tr>';
  }
  table.innerHTML = h + '</tbody>';
  const first = table.querySelector('tr.is-hl');
  if (first) { const wrap = $('table-wrap'), a = first.getBoundingClientRect(), b = wrap.getBoundingClientRect(), head = table.tHead.offsetHeight; if (a.top < b.top + head || a.bottom > b.bottom) wrap.scrollTop += a.top - b.top - head - 4; }
}
table.addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (rm) { removeRow(+rm.dataset.rm); return; }
  const td = e.target.closest('td.is-cell');
  if (!td || td.querySelector('input, select')) return;
  edit(td, +td.parentElement.dataset.row, td.dataset.key);
});
/** Change one cell in place: a dropdown for a word, a number box for a number. */
function edit(td, row, key) {
  transport.pause();
  const c = S.ds.cols.find(col => col.key === key), r = S.rows[S.ds.id][row];
  let input;
  if (c.type === 'cat') {
    input = document.createElement('select');
    c.values.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; input.appendChild(o); });
    input.value = r[key];
  } else {
    input = document.createElement('input'); input.type = 'number'; input.step = c.step; input.min = c.min; input.max = c.max; input.value = r[key];
  }
  input.setAttribute('aria-label', `${c.label} of row ${row + 1}`);
  td.textContent = ''; td.appendChild(input); input.focus();
  let done = false;
  const commit = keep => {
    if (done) return; done = true;
    if (keep) { const v = c.type === 'cat' ? input.value : parseFloat(input.value); if (c.type === 'cat' || Number.isFinite(v)) { patchRow(row, { [key]: v }); recompute('keep'); return; } }
    renderTable(step().table || {});
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') commit(true); else if (e.key === 'Escape') commit(false); });
  input.addEventListener('change', () => commit(true));
  input.addEventListener('blur', () => commit(true));
}
/** Write values into a row, rounded to the column's step and kept inside its range. */
function patchRow(row, patch) {
  const r = S.rows[S.ds.id][row];
  if (!r) return;
  for (const [key, v] of Object.entries(patch)) {
    const c = S.ds.cols.find(col => col.key === key);
    if (!c) continue;
    if (c.type === 'cat') { if (c.values.includes(v)) r[key] = v; continue; }
    r[key] = +(Math.round(Math.min(c.max, Math.max(c.min, v)) / c.step) * c.step).toFixed(4);
  }
}

/* ---------- new data ---------- */
function newData() {
  transport.pause();
  const r = rng(1000 + S.dataSeed++), rows = S.rows[S.ds.id], num = S.ds.cols.filter(c => c.type === 'num');
  if (num.length) {
    rows.forEach((row, i) => { const patch = {}; num.forEach(c => { patch[c.key] = row[c.key] + (r() + r() + r() - 1.5) * 2 * c.step * (c.key === 'beds' ? 0.5 : 2); }); patchRow(i, patch); });
    dataNote.textContent = `Every number in the table moved a little (new data ${S.dataSeed - 1}). “restore” puts it back.`;
  } else {
    const cols = S.ds.cols, changedCells = [];
    for (let k = 0; k < 2; k++) { const i = r.int(rows.length), c = cols[r.int(cols.length)], others = c.values.filter(v => v !== rows[i][c.key]); rows[i][c.key] = others[r.int(others.length)]; changedCells.push(`row ${i + 1} ${c.label} → ${rows[i][c.key]}`); }
    dataNote.textContent = `Two cells changed: ${changedCells.join(', ')}. “restore” puts the table back.`;
  }
  recompute(S.at === S.steps.length - 1 ? 'end' : 'start');
}
function addRow() {
  transport.pause();
  const rows = S.rows[S.ds.id], r = rng(500 + S.dataSeed++), src = rows[r.int(rows.length)] || S.ds.rows[0];
  rows.push({ ...src });
  if (S.ds.cols.some(c => c.type === 'num')) { const patch = {}; S.ds.cols.filter(c => c.type === 'num').forEach(c => { patch[c.key] = src[c.key] + (r() - 0.5) * 6 * c.step; }); patchRow(rows.length - 1, patch); }
  dataNote.textContent = `Row ${rows.length} added, a near copy of an existing row. Click its cells to change them.`;
  recompute(S.at === S.steps.length - 1 ? 'end' : 'start');
  const wrap = $('table-wrap'); wrap.scrollTop = wrap.scrollHeight;
}
function removeRow(i) {
  transport.pause();
  const rows = S.rows[S.ds.id];
  if (rows.length <= 3) return;
  rows.splice(i, 1);
  dataNote.textContent = `Row ${i + 1} removed. The rows after it moved up one.`;
  recompute('keep');
}
function restore() {
  transport.pause();
  S.rows[S.ds.id] = copyRows(S.ds.rows);
  dataNote.textContent = 'The table is back as it was.';
  recompute(S.at === S.steps.length - 1 ? 'end' : 'start');
}

/* ---------- experiments and notes ---------- */
function buildTries() {
  tryBox.innerHTML = '';
  ui.tries(tryBox, S.algo.tries.map(t => ({ title: t.title, text: t.text, run: () => applyTry(t) })));
}
function applyTry(t) {
  transport.pause();
  if (t.ds && supports(S.algo, t.ds)) S.ds = DATASETS[t.ds];
  S.rows[S.ds.id] = copyRows(S.ds.rows);
  if (t.edit) t.edit(S.rows[S.ds.id]);
  ensureSet();
  Object.assign(set(), defaults(S.algo, S.ds), t.set || {});
  dataNote.textContent = t.edit ? 'The table was changed for this experiment. “restore” puts it back.' : 'The table is as it was.';
  enter(t.end ? 'end' : 'start');
  if (t.run) transport.run();
  $('story').scrollIntoView({ block: 'nearest' });
}
function buildNotes() {
  $('notes').innerHTML = S.algo.notes.map(([h, p]) => `<div><h2>${esc(h)}</h2><p>${esc(p)}</p></div>`).join('');
}

enter('start');
window.__step = { S, ALGOS };   // for the page test: read-only access to what the page computed
