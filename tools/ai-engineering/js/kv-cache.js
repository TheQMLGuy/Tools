// A text written word by word by two small attention layers, once working everything out again for every word and once with a key-value cache.
// Both ways are really run (kv.js, checked against numpy in qa/aie), every multiplication is counted where it is done, and the results are compared
// number by number. The second view works out how much memory the cache of a model of real size takes. Every number in a sentence is read from the state.
import { Plot, Transport, ui, theme, rng, esc, alpha } from '../../../lab/lab.js';
import * as A from './kv.js';
import { askBox, stageCard, storyCard, experiments, make, plural, times, fillIn, plotKeys } from './aie.js';

const { D, LAYERS, WORDS, DOES, STOP } = A, MOST = 64, START = 'Mia drinks tea. Ben drinks milk. Ann drinks juice. Mia drinks', ALL = Infinity;
// The models to start from, with their published sizes. top: the longest text they were made for, in tokens.
const MODELS = { gpt2: { name: 'GPT-2 small', layers: 12, heads: 12, width: 768, shared: 1, top: 1024 }, gpt3: { name: 'GPT-3', layers: 96, heads: 96, width: 12288, shared: 1, top: 2048 }, llama2: { name: 'Llama 2 7B', layers: 32, heads: 32, width: 4096, shared: 1, top: 4096 }, llama31: { name: 'Llama 3.1 8B', layers: 32, heads: 32, width: 4096, shared: 4, top: 131072 } };
const GB = 2 ** 30, WIDTHS = [256, 512, 768, 1024, 1536, 2048, 3072, 4096, 5120, 6144, 8192, 12288, 16384], HEADS = [1, 2, 4, 8, 12, 16, 32, 64, 96, 128], SLIDES = [ALL, 16384, 4096, 1024, 256];
// text: as typed. ids: the words of it the model knows, strange: the others. C: the cache, W: the same text worked out the plain way. fresh: how many words the cached way had
// to work out just now. work: the multiplications of this moment. keep: how many words the cache holds. layer: the one drawn. wrote: the word added by the last step.
const S = { view: 'write', text: START, ids: [], strange: [], cut: 0, C: A.empty(), W: null, fresh: 0, work: { plain: 0, cached: 0 }, keep: ALL, layer: 1, seed: 1, wrote: null, m: { ...MODELS.llama2, from: 'llama2', bytes: 2, words: 4096, many: 1, slide: ALL, room: 8 } };

const N = n => n.toLocaleString('en-US'), tidy = v => Number(v.toPrecision(10)), pc = p => { const v = tidy(100 * p); return v > 0 && v < 0.05 ? '<0.1%' : p < 1 && v >= 99.95 ? '>99.9%' : v.toFixed(1) + '%'; }, pcs = p => pc(p).replace('>', 'over ').replace('<', 'under '), firsts = k => (k === 1 ? 'the first word' : `the first ${k} words`), up = t => t.replace(/^./, c => c.toUpperCase());
const face = w => (w === STOP ? 'full stop' : w < 8 ? WORDS[w][0].toUpperCase() + WORDS[w].slice(1) : WORDS[w]), Q = w => `“${face(w)}”`, B = w => `<b>${Q(w)}</b>`, put = (e, html) => { if (e.was !== html) { e.was = html; e.innerHTML = html; } };
const size = b => (b >= GB ? `${(b / GB).toFixed(b >= 99.5 * GB ? 0 : b >= 9.995 * GB ? 1 : 2)} GB` : b >= 2 ** 20 ? `${(b / 2 ** 20).toFixed(b >= 99.5 * 2 ** 20 ? 0 : 1)} MB` : `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`), short = n => (n >= 1024 && n % 1024 === 0 ? `${n / 1024}k` : N(n));
const kept = () => (S.keep === ALL ? S.ids.length : Math.min(S.keep, S.ids.length)), best = p => p.indexOf(Math.max(...p)), order = p => p.map((v, w) => [v, w]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);

/* ---------- reading the text ---------- */
/** The text's words; the ones the model has no numbers for are left out. The page stops at 64. */
function parse(text) {
  const all = (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+|\./gu) || []), known = [], strange = []; for (const w of all) { const id = WORDS.indexOf(w); if (id < 0) strange.push(w); else known.push(id); }
  return { ids: known.slice(0, MOST), strange: [...new Set(strange)], cut: Math.max(0, known.length - MOST) };
}
/** Work out the text both ways, counting. The cache goes on from what it already knows. */
function read() {
  Object.assign(S, parse(S.text)); if (S.ids.join() === S.C.ids.join()) return;
  if (!S.ids.length) { S.C = A.empty(S.keep); S.W = null; S.fresh = 0; S.work = { plain: 0, cached: 0 }; return; }
  A.counted.n = 0; S.fresh = A.follow(S.C, S.ids); S.work.cached = A.counted.n; A.counted.n = 0; S.W = A.whole(S.ids); S.work.plain = A.counted.n;
}
/** Start with another cache or another text as if it had been written up to its last word. */
function begin(text = S.text) { S.text = text; S.wrote = null; const { ids } = parse(text); S.C = A.empty(S.keep); ids.slice(0, -1).forEach(id => A.next(S.C, id)); read(); }
const said = C => (C.x && C.x.length ? A.chances(C.x[C.x.length - 1]) : null);
/** The largest difference between the two ways, over every number of the last word and its chances. */
function apart() { if (!S.W) return 0; const a = S.W.x.at(-1), b = S.C.x.at(-1), p = said(S.W), q = said(S.C); return Math.max(...a.map((v, i) => Math.abs(v - b[i])), ...p.map((v, i) => Math.abs(v - q[i]))); }
/** One word more: drawn from what the cached way says, with the unlikely words left out. */
function write() {
  const w = S.ids.length ? A.choose(said(S.C), rng(1000 * S.seed + S.ids.length)()) : 0; S.text = S.text.trimEnd() + (w === STOP ? '.' : (S.ids.length ? ' ' : '') + face(w)); ask.set(S.text, true); ask.input.scrollLeft = 1e5; read(); S.wrote = w;
}

/* ---------- the top line and the controls ---------- */
const view = v => { S.view = v; viewSeg.set(v, true); touched(); show(); }, viewSeg = ui.seg('#views', { options: [['write', 'write a text'], ['count', 'count the memory']], value: S.view, onChange: view });
const ask = askBox('#ask', { label: 'the text so far', value: S.text, placeholder: 'Mia drinks tea.', onInput: v => { S.text = v; S.wrote = null; touched(); read(); show(); } }); ask.input.maxLength = 600;
ask.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const w = +b.dataset.w; touched(); S.text = S.text.trimEnd() + (w === STOP ? '.' : (S.ids.length ? ' ' : '') + face(w)); ask.set(S.text, true); read(); S.wrote = w; show(); });
const models = make('div', 'aie-ask'); document.querySelector('#models').appendChild(models);
models.innerHTML = `<label>the size of</label><div class="aie-chips">${Object.entries(MODELS).map(([k, m]) => `<button type="button" class="aie-chip" data-k="${k}">${m.name}</button>`).join('')}</div><div class="aie-chips" id="shape"></div>`;
models.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { const m = MODELS[b.dataset.k]; Object.assign(S.m, m, { from: b.dataset.k, words: m.top }); touched(); setForm(); show(); } });

const plainCard = stageCard('#plain', 'without a cache'), cachedCard = stageCard('#cached', 'with a cache');
const tables = [plainCard, cachedCard].map((c, side) => { c.el.classList.add('kv-card'); c.sum = c.head.appendChild(make('b')); const box = c.body.appendChild(make('div', 'kv-table')), host = box.appendChild(make('div', 'lab-plot')); c.foot = c.body.appendChild(make('p', 'kv-says'));
  return new Plot(host, { x: [0, 1], y: [0, 1], axes: false, grid: false, draw: p => table(p, side) }).on('move', (at, e) => point(tables[side], side, e)).on('leave', () => tables[side].tip(null)); });
document.querySelector('#key').innerHTML = '<span><i style="background:var(--gilt)"></i>worked out now</span><span><i style="background:var(--s1)"></i>in the cache, read again</span><span><i style="background:color-mix(in srgb, var(--ink-faint) 60%, transparent)"></i>worked out before, not needed again</span><span><i style="background:radial-gradient(circle, var(--ink-faint) 1.3px, transparent 1.6px)"></i>never needed: a word does not look ahead</span>';

const side = document.querySelector('#side'), runCard = ui.card(side, 'Write, word by word'), runTitle = runCard.parentNode.querySelector('.lab-label span');
const transport = new Transport(runCard, { speed: 2.5, onStep: stepOnce, onReset: () => { story.hush(); if (S.view === 'write') { begin(START); ask.set(S.text, true); } else { S.m.words = 0; setForm(); } transport.rearm(); show(); } }), runHint = runCard.appendChild(make('div', 'lab-field-hint'));
const cacheCard = ui.card(side, 'The cache');
const keepSeg = ui.seg(cacheCard, { label: 'keep the keys and values of', options: [[ALL, 'every word'], [16, 'the last 16'], [8, 'the last 8']], value: S.keep, onChange: v => { S.keep = v; touched(); begin(); show(); } });
const layerSeg = ui.seg(cacheCard, { label: 'draw the table of', options: [[0, 'layer 1'], [1, 'layer 2']], value: S.layer, onChange: v => { S.layer = v; show(); } });
const story = storyCard('#story');
function touched() { story.hush(); transport.pause(); transport.rearm(); }

/* ---------- drawing the tables: a row for every word that looks, a column for every word it looks at ---------- */
const GUT = 50, TOP = 60;
function grid(p) { const n = S.ids.length; return { n, cw: Math.min(27, (p.w - GUT - 6) / n), ch: Math.min(15, (p.h - TOP - 4) / n) }; }
function table(p, side) {
  const g = p.g; g.fillStyle = theme.c('--ground-raised'); g.fillRect(0, 0, p.w, p.h); const X = side ? S.C : S.W, L = X && X.layers[S.layer], ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), NOW = theme.c('--gilt'), KEPT = theme.series(0);
  if (!S.ids.length) { g.fillStyle = muted; g.font = `500 13px ${theme.c('--font-sans')}`; g.textAlign = 'center'; g.fillText('Nothing is written yet.', p.w / 2, p.h / 2); return; }
  const { n, cw, ch } = grid(p), gap = Math.min(1.5, cw / 5, ch / 5), fresh = side ? n - S.fresh : 0, sans = theme.c('--font-sans'), nth = Math.ceil(11.5 / ch), newest = n - 1;
  g.textBaseline = 'middle';
  for (let j = 0; j < n; j++) {                                               // the word over each column, its key and its value
    const x = GUT + j * cw, mid = x + cw / 2, gone = side && !L.k[j];
    if (cw >= 12 || j === newest || (cw >= 6 && j % 4 === 0 && j < newest - 1)) { g.save(); g.translate(mid, TOP - 25); g.rotate(-Math.PI / 2); g.textAlign = 'left'; g.font = `${j === newest ? 700 : 500} 11.5px ${sans}`; g.fillStyle = j === newest ? ink : gone ? faint : muted; g.fillText(S.ids[j] === STOP ? '.' : face(S.ids[j]), 0, 0); g.restore(); }
    for (const y of [TOP - 22, TOP - 13]) { if (gone) { g.strokeStyle = alpha(faint, 0.55); g.lineWidth = 1; g.strokeRect(x + gap / 2 + 0.5, y + 0.5, cw - gap - 1, 6); } else { g.fillStyle = j >= fresh ? NOW : KEPT; g.fillRect(x + gap / 2, y, cw - gap, 7); } }
  }
  g.textAlign = 'right'; g.fillStyle = muted; g.font = `500 11px ${sans}`; g.fillText('key', GUT - 6, TOP - 18.5); g.fillText('value', GUT - 6, TOP - 9);
  L.rows.forEach((r, i) => {
    const y = TOP + i * ch, on = i >= fresh;
    if (i === newest || (i % nth === 0 && i < newest - nth / 2)) { g.textAlign = 'right'; g.font = `${i === newest ? 700 : 500} 11.5px ${sans}`; g.fillStyle = i === newest ? ink : on ? muted : faint; g.fillText(S.ids[i] === STOP ? '.' : face(S.ids[i]), GUT - 6, y + ch / 2); }
    for (let j = 0; j < n; j++) { const x = GUT + j * cw;
      if (j > i || j < r.from) { if (ch > 5 && cw > 5) { g.fillStyle = alpha(faint, 0.45); g.fillRect(x + cw / 2 - 1, y + ch / 2 - 1, 1.6, 1.6); } continue; }
      const w = r.weight[j - r.from]; g.fillStyle = alpha(on ? NOW : faint, on ? 0.24 + 0.76 * w : 0.13 + 0.55 * w); g.fillRect(x + gap / 2, y + gap / 2, cw - gap, ch - gap); }
  });
  g.strokeStyle = ink; g.lineWidth = 1.5; g.strokeRect(GUT - 1, TOP + newest * ch - 0.5, n * cw + 2, ch + 1);
}
/** What stands under the pointer: a look, or a key or value. */
function point(p, side, e) {
  if (!S.ids.length) return p.tip(null); const b = p.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, { n, cw, ch } = grid(p), j = Math.floor((x - GUT) / cw), i = Math.floor((y - TOP) / ch), L = (side ? S.C : S.W).layers[S.layer], at = [x / p.w, 1 - y / p.h], fresh = side ? n - S.fresh : 0;
  if (j < 0 || j >= n || i >= n) return p.tip(null);
  if (y < TOP) { if (y < TOP - 24) return p.tip(null); const key = y < TOP - 14, v = (key ? L.k : L.v)[j]; return p.tip(`${key ? 'key' : 'value'} of ${Q(S.ids[j])}\n${v ? `${[...v].slice(0, 4).map(a => a.toFixed(2)).join('  ')} … (${D})\n${j >= fresh ? 'worked out now' : 'read from the cache'}` : 'thrown away'}`, ...at); }
  if (j > i) return p.tip(`${Q(S.ids[i])} does not look ahead`, ...at); const r = L.rows[i]; if (j < r.from) return p.tip(`${Q(S.ids[j])} was gone already`, ...at);
  p.tip(`${Q(S.ids[i])} looks at ${Q(S.ids[j])}\nscore ${r.score[j - r.from].toFixed(2)}, weight ${r.weight[j - r.from].toFixed(3)}\n${i >= fresh ? 'worked out now' : 'worked out before'}`, ...at);
}

// for the keyboard: the keys, the values, and every look of both tables, to read
[0, 1].forEach(side => plotKeys(tables[side], { label: side ? 'the table with a cache' : 'the table without a cache', read: true, items: () => { const n = S.ids.length, out = []; if (S.view !== 'write') return out; for (const i of [-2, -1]) for (let j = 0; j < n; j++) out.push([i, j]); for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) out.push([i, j]); return out; },
  spot: ([i, j]) => { const { cw, ch } = grid(tables[side]); return [GUT + (j + 0.5) * cw, i < 0 ? TOP - (i === -2 ? 19 : 7) : TOP + (i + 0.5) * ch, Math.max(3, Math.min(cw, ch) / 2)]; }, start: () => { const n = S.ids.length; return Math.max(0, 2 * n + n * (n + 1) / 2 - 1); } }));

/* ---------- how the work piles up ---------- */
const lower = document.querySelector('#lower'), pileHost = make('div', 'lab-plot'); pileHost.id = 'pile'; lower.appendChild(pileHost); const PLAIN = () => theme.series(1), CACHED = () => theme.series(0);
const TOTAL = Array.from({ length: MOST + 1 }, (_, n) => A.pile(n)), M6 = 1e6, tops = TOTAL[MOST][0] / M6;
const pile = new Plot(pileHost, { x: [0, MOST], y: [-0.03 * tops, 1.04 * tops], pad: [30, 14, 42, 40], title: 'multiplications in all, in millions', xLabel: 'words written, one after the other', draw(p) {
  const n = S.ids.length, c = m => A.pile(m, S.keep)[1] / M6, line = (f, color) => { const pts = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]); p.path(pts(n, MOST), { color, width: 1.5, dash: [2, 5] }); p.path(pts(0, n), { color, width: 3 }); p.dot(n, f(n), { r: 6, color, ringColor: theme.c('--ink') }); };
  line(m => TOTAL[m][0] / M6, PLAIN()); line(c, CACHED());
} });
ui.legend(pileHost, [['without', PLAIN, 'line'], ['with a cache', CACHED, 'line'], ['dotted: still to come', () => 'transparent', 'line']]).style.cssText = 'position:absolute;left:52px;top:36px;pointer-events:none;flex-direction:column;gap:0;font-size:12.5px';
pile.on('move', at => { const n = Math.max(0, Math.min(MOST, Math.round(at.x))); pile.tip(`${plural(n, 'word')}\nwithout ${N(TOTAL[n][0])}\nwith ${N(A.pile(n, S.keep)[1])}`, n, at.y); }); pile.on('leave', () => pile.tip(null));

/* ---------- the memory of a real model ---------- */
const formCard = stageCard('#form', 'the model'), form = formCard.body; form.className = 'kv-form'; const useCard = stageCard(lower, 'how it is used'), use = useCard.body; use.className = 'kv-form';
const hand = f => v => { f(v); touched(); setForm(); show(); }, own = f => hand(v => { f(v); const m = Object.entries(MODELS).find(([, m]) => ['layers', 'heads', 'width', 'shared', 'top'].every(k => m[k] === S.m[k])); S.m.from = m ? m[0] : null; });
const wide = (host, cls = 'is-wide') => host.appendChild(make('div', cls)), fits = () => HEADS.filter(h => S.m.width % h === 0 && S.m.width / h >= 8);
const fLayers = ui.slider(wide(form), { label: 'layers', min: 1, max: 128, step: 1, value: S.m.layers, format: v => String(v), onInput: own(v => { S.m.layers = v; }) });
const fWidth = ui.select(wide(form, ''), { label: 'width: numbers per word', options: WIDTHS.map(w => [w, N(w)]), value: S.m.width, onChange: own(v => { S.m.width = +v; const f = fits(); if (!f.includes(S.m.heads)) S.m.heads = f.reduce((a, b) => (Math.abs(b - S.m.heads) < Math.abs(a - S.m.heads) ? b : a)); if (S.m.heads % S.m.shared) S.m.shared = 1; }) });
const headHost = wide(form, ''), shareHost = wide(form); let fHeads = null, fShare = null;
const fBytes = ui.seg(wide(form), { label: 'bytes for each number', options: [[4, '4'], [2, '2'], [1, '1'], [0.5, 'half a byte']], value: S.m.bytes, onChange: hand(v => { S.m.bytes = v; }) });
const fWords = ui.slider(wide(use), { label: 'words in the conversation', min: 0, max: 64, step: 1, value: 64, format: () => N(S.m.words), onInput: v => { S.m.words = Math.round(S.m.top * v / 64); touched(); setForm(); show(); } });
const fMany = ui.slider(wide(use, ''), { label: 'conversations at once', min: 1, max: 32, step: 1, value: 1, format: v => String(v), onInput: hand(v => { S.m.many = v; }) }), fRoom = ui.slider(wide(use, ''), { label: 'room for the cache', min: 1, max: 80, step: 1, value: 8, format: v => v + ' GB', onInput: hand(v => { S.m.room = v; }) });
const fSlide = ui.seg(wide(use), { label: 'keep the keys and values of', options: SLIDES.map(k => [k, k === ALL ? 'every word' : `the last ${short(k)}`]), value: ALL, onChange: hand(v => { S.m.slide = v; }) });
let formKey = '';
function setForm() {
  const m = S.m, key = [m.width, m.heads].join(); fLayers.set(m.layers, true); fWidth.set(m.width, true); fBytes.set(m.bytes, true); fWords.set(Math.round(64 * m.words / m.top), true); fMany.set(m.many, true); fRoom.set(m.room, true); fSlide.set(m.slide, true);
  if (key !== formKey) { formKey = key; headHost.innerHTML = shareHost.innerHTML = ''; fHeads = ui.select(headHost, { label: 'heads', options: fits().map(h => [h, N(h)]), value: m.heads, onChange: own(v => { S.m.heads = +v; if (S.m.heads % S.m.shared) S.m.shared = 1; }) });
    fShare = ui.seg(shareHost, { label: 'heads that share one set of keys and values', options: [...new Set([1, 2, 4, 8, m.heads])].filter(s => m.heads % s === 0).sort((a, b) => a - b).map(s => [s, s === 1 ? 'none' : s === m.heads && s > 1 ? `all ${s}` : String(s)]), value: m.shared, onChange: own(v => { S.m.shared = v; }) }); }
  fShare.set(m.shared, true);
}
const sizeNow = (o = {}) => A.cacheSize({ ...S.m, keep: S.m.slide, ...o });
/** The number of words after which the room is full, or Infinity when it never is. */
function fullAt(o = {}) { const z = sizeNow({ ...o, words: 1 }), n = Math.floor(S.m.room * GB / (z.all)); return n >= Math.min(S.m.slide, 1e12) ? ALL : n; }
/** Long texts are drawn in thousands of words. */
const unit = () => (S.m.top > 20000 ? 1000 : 1);
const memory = new Plot('#memory', { x: [0, 1], y: [0, 1], pad: [30, 16, 44, 52], title: 'memory of the cache, in GB', xLabel: 'words in the conversation', draw(p) {
  const m = S.m, U = unit(), gb = (n, o) => sizeNow({ words: n, ...o }).all / GB, [, top] = p.view.y, line = (o, st) => { const k = Math.min(o.keep ?? m.slide, m.top); p.path([[0, 0], [k / U, gb(k, o)], [m.top / U, gb(m.top, o)]], st); }, right = p.view.x[1];
  p.rect2(0, m.room, right, top, { fill: alpha(theme.series(7), 0.16) }); p.line(0, m.room, right, m.room, { color: theme.series(7), width: 2 });
  if (m.shared > 1) line({ shared: 1 }, { color: PLAIN(), width: 1.5, dash: [5, 5] }); if (m.slide < m.top) line({ keep: ALL }, { color: PLAIN(), width: 1.5, dash: [5, 5] }); line({}, { color: CACHED(), width: 3 });
  const n = fullAt(); if (n < m.top) p.line(n / U, 0, n / U, m.room, { color: theme.c('--ink-muted'), width: 1.5, dash: [3, 4] });
  p.dot(m.words / U, gb(m.words), { r: 7, color: CACHED(), ringColor: theme.c('--ink') });
  p.text(0.02 * m.top / U, m.room, `room: ${m.room} GB`, { dy: -11, bg: true, color: theme.c('--ink'), avoid: true });
  if (n < m.top) p.text(n / U, 0.06 * top, `full after ${N(n)}`, { dx: 8, bg: true, avoid: true }); if (m.shared > 1 || m.slide < m.top) { const o = m.shared > 1 ? { shared: 1 } : { keep: ALL }, x = Math.min(m.top, top * 0.86 / gb(1e6, { ...o, keep: ALL }) * 1e6); p.text(x / U, gb(x, o), m.shared > 1 ? 'no sharing' : 'every word kept', { dx: -10, align: 'right', bg: true, avoid: true, color: theme.c('--ink-muted') }); }
} });
const toWords = at => Math.max(0, Math.min(S.m.top, Math.round(S.m.top / 64 * Math.round(64 * at.x * unit() / S.m.top)))), setWords = n => { if (n !== S.m.words) { S.m.words = n; touched(); setForm(); show(); } };
memory.on('move', at => { const n = toWords(at); memory.tip(`${N(n)} words\n${size(sizeNow({ words: n }).all)}`, n / unit(), at.y); }).on('leave', () => memory.tip(null)).on('click', at => setWords(toWords(at)));
memory.draggable(() => Array.from({ length: 9 }, (_, i) => ({ x: S.m.words / unit(), y: memory.view.y[1] * i / 8 })), { radius: 18, onDrag(pt, i, at) { memory.tip(null); setWords(toWords(at)); } });
plotKeys(memory, { label: 'words in the conversation', turn: (dx, dy, far) => setWords(Math.max(0, Math.min(S.m.top, S.m.words + (dx || dy) * S.m.top / 64 * (far ? 8 : 1)))), spot: () => (S.view === 'write' ? null : memory.px(S.m.words / unit(), sizeNow().all / GB)), name: () => `${N(S.m.words)} words, ${size(sizeNow().all)}` });

/* ---------- experiments ---------- */
function preset({ view = 'write', text = START, keep = ALL, layer = 1, m = null }) { S.view = view; viewSeg.set(view, true); S.keep = keep; keepSeg.set(keep, true); S.layer = layer; layerSeg.set(layer, true); if (m) Object.assign(S.m, { many: 1, bytes: 2, slide: ALL, room: 8 }, MODELS[m.from], { words: MODELS[m.from].top }, m); touched(); if (view === 'write') { begin(text); ask.set(text, true); } setForm(); show(); }
const tell = (step, title, body, math) => { story.say({ step, title, body, math }); };
const some = Array.from({ length: 60 }, (_, i) => A.madeUp(rng(700 + i), MOST / 4, 4));
experiments(ui.card(side, 'Try this'), [
  { title: 'Write 64 words', text: 'Let the work pile up.', run: () => {
    preset({}); while (S.ids.length < MOST) write(); show(); const [a, b] = A.pile(MOST);
    tell('64 words', `In all ${times0(a / b)} the work`, `The last word alone cost ${N(S.work.plain)} multiplications without a cache and ${N(S.work.cached)} with it. Over the whole text it is ${N(a)} against ${N(b)}. With a cache, writing a text costs in all what reading it <b>once</b> costs: every row of the table is worked out one time. The price: ${N(A.held(MOST))} numbers to keep.`, sums());
  } },
  { title: 'Change the first word', text: 'What was kept is good for nothing.', run: () => {
    const t = 'Mia drinks tea. Ben drinks milk. Ann drinks juice. Ben drinks'; preset({ text: t }); S.text = t.replace('Mia', 'Zoe'); ask.set(S.text, true); read(); show(); const n = S.ids.length, at = S.ids.indexOf(11);
    tell('Mia became Zoe', `All ${S.fresh} words worked out again`, `In layer 1 every later word had looked at ${B(0)} and taken something from it, so what layer 2 kept of them is wrong now. A cache is good only up to the first change. That is why programs put what never changes, such as the instructions, at the <b>beginning</b>: it is read once and kept. Now change ${B(11)} to ${B(10)} further back, and only ${n - at} are lost.`, sums());
  } },
  { title: 'Forget what is long ago', text: 'Keep only the last 8 words, and ask for Mia’s drink.', run: () => {
    preset({ keep: 8 }); const p = said(S.W), q = said(S.C), a = best(p), b = best(q);
    tell('a window of 8 words', a === b ? 'It found it all the same' : `It knew ${Q(a)}, and now it guesses`, `The memory has stopped growing, but ${B(a)} was said ${S.ids.length - 1 - S.ids.indexOf(a)} words ago, and its key and value are thrown away. Without a cache it is ${pcs(p[a])} sure of ${Q(a)}. With the window it says ${B(b)}, ${pcs(q[b])}: that is what it says of everybody it does not know. Press <b>the last 16</b>, and it remembers.`, `the drink was said ${S.ids.length - 1 - S.ids.indexOf(a)} words ago, the window holds 8\nkept: 2 × ${LAYERS} × 8 × ${D} = ${N(A.held(99, 8))} numbers, instead of ${N(A.held(S.ids.length))}`);
  } },
  { title: 'Ask it hundreds of times', text: 'How much does a window forget?', run: () => {
    preset({ keep: 8 }); const r = [ALL, 16, 8].map(k => [k, A.remembers(some, k)]), [, w8] = r[2], near = [...w8.by].filter(([f]) => f < 8).reduce((s, [, [h, n]]) => [s[0] + h, s[1] + n], [0, 0]), old = [w8.hits - near[0], w8.asked - near[1]];
    tell('sixty made-up texts', `Right ${share(w8)} of the time, instead of ${share(r[0][1])}`, `In ${some.length} texts of ${MOST} words somebody comes back ${w8.asked} times, and the model has to name the same drink again. With a window of 8 it is right ${near[0]} of ${near[1]} times when the drink is still inside, and ${old[0]} of ${old[1]} times when it has slid out. A window loses nothing that is near, and nearly everything that is far.`, r.map(([k, x]) => `${(k === ALL ? 'every word' : `the last ${k}`).padEnd(12)} right ${String(x.hits).padStart(3)} of ${x.asked} = ${share(x)}`).join('\n'));
  } },
  { title: 'Fill the memory', text: 'A model of real size, and four people talking to it.', run: () => {
    preset({ view: 'count', m: { from: 'llama2', many: 4 } }); const z = sizeNow();
    tell('four conversations', `${size(z.all)}: the room is ${z.all >= S.m.room * GB ? 'full' : 'not full yet'}`, `One word costs only ${size(z.perWord * S.m.bytes)}. But it is paid for every word of every conversation, and nobody’s words can be thrown away while they are talking. With ${S.m.room} GB to spare, ${S.m.many} people can use the ${N(S.m.top)} words this model was made for, and a fifth has to wait. Now press <b>8</b> under “heads that share one set”.`, memorySums());
  } },
  { title: 'Share the keys and values', text: 'Four heads, one set: room for a long text.', run: () => {
    preset({ view: 'count', m: { from: 'llama31', room: 16 } }); const z = sizeNow(), full = sizeNow({ shared: 1 });
    tell('shared by four', `${size(z.all)} instead of ${size(full.all)}`, `This model was built with ${z.sets} sets of keys and values for its ${S.m.heads} heads, so each set serves ${S.m.shared}. That way ${N(S.m.top)} words fit into ${S.m.room} GB. What is lost: ${S.m.shared} heads must look through the same keys and take the same values, and only their queries differ. Press <b>none</b> to see the memory without it.`, memorySums());
  } },
], { state: S, keep: ['view', 'text', 'keep', 'layer', 'seed', 'm'], redraw: () => {
  viewSeg.set(S.view, true); keepSeg.set(S.keep, true); layerSeg.set(S.layer, true); ask.set(S.text, true); touched(); begin(); formKey = ''; setForm(); show();
} });
const share = x => `${Math.round(tidy(100 * x.hits / x.asked))}%`;
function times0(v) { return v >= 9.95 ? `${Math.round(v)} times` : `${v.toFixed(1)} times`; }
const now = ui.readout(ui.card(side, 'Right now'), [['words', 'words'], ['ratio', 'this word: less work'], ['plain', 'in all, without'], ['cached', 'in all, with'], ['held', 'numbers kept'], ['apart', 'largest difference']]), nowCount = ui.readout(now.el.parentNode, [['words', 'words'], ['one', 'one conversation'], ['all', 'together'], ['part', 'of the room'], ['held', 'numbers kept'], ['full', 'full after']]);
/* on a phone the buttons stand under the tables, not under everything */
side.prepend(runCard.parentNode);

/* ---------- stepping ---------- */
function stepOnce() {
  story.hush();
  if (S.view === 'write') { if (S.ids.length < MOST) write(); show(); return S.ids.length >= MOST; }
  const m = S.m; m.words = Math.min(m.top, m.words + m.top / 16); setForm(); show(); return m.words >= m.top || sizeNow().all >= m.room * GB;
}
/** The experiments stand far down the side: bring the stage, or on a phone the story, back into view. */

/* ---------- drawing the page ---------- */
function show() {
  const w = S.view === 'write', n = S.ids.length, $ = q => document.querySelector(q); $('#write').hidden = $('#ask').hidden = !w; $('#count').hidden = $('#models').hidden = w; pileHost.style.display = w ? '' : 'none'; useCard.el.style.display = w ? 'none' : ''; cacheCard.parentNode.style.display = now.el.style.display = w ? '' : 'none'; nowCount.el.style.display = w ? 'none' : '';
  runTitle.textContent = w ? 'Write, word by word' : 'Let the conversation go on';
  $('#hint').textContent = w ? 'Each row is one word, looking back at the words of the columns. Point at a cell for its numbers, press a word to go on with it, or type your own.' : 'Drag the dot along the line, or turn any number. In a real model a “word” is a token: often only a piece of a word.';
  if (w) showWrite(n); else showCount(); story.show(w ? words(n) : memoryWords());
}
function showWrite(n) {
  const p = said(S.W ?? {}), q = said(S.C), list = r => { const o = order(r).slice(0, 3); return `next word: <b>${esc(face(o[0][1]))}</b> ${pc(o[0][0])}, ${o.slice(1).map(([v, w]) => `${esc(face(w))} ${pc(v)}`).join(', ')}`; }, d = apart();
  put(ask.chips, `<span>${n >= MOST ? 'the page stops here' : n ? 'go on with' : 'begin with'}</span>${n >= MOST ? '' : (q ? order(q).slice(0, S.strange.length ? 2 : 5) : [0, 1, 2, 3].map(w => [null, w])).map(([v, w]) => `<button type="button" class="aie-chip" data-w="${w}">${esc(face(w))}${v === null ? '' : `<span>${pc(v)}</span>`}</button>`).join('')}${S.strange.slice(0, 2).map(t => `<span class="aie-chip is-unknown" title="not one of the ${WORDS.length} words this small model knows">${esc(t.slice(0, 18))}<span>not known, left out</span></span>`).join('')}${S.cut ? `<span>${plural(S.cut, 'word')} too many</span>` : ''}`);
  plainCard.sum.textContent = n ? `${N(S.work.plain)} multiplications` : ''; cachedCard.sum.textContent = n ? `${N(S.work.cached)} multiplications` : '';
  put(plainCard.foot, n ? list(p) : ''); put(cachedCard.foot, n ? list(q) + (S.keep === ALL ? '' : best(p) === best(q) ? '' : ' (not the same)') : '');
  tables.forEach(t => t.request()); pile.request();
  const [a, b] = A.pile(n, S.keep); now.set('words', String(n)); now.set('ratio', n ? `${(S.work.plain / S.work.cached).toFixed(1)} ×` : '—', true); now.set('plain', N(a)); now.set('cached', N(b)); now.set('held', N(A.held(n, S.keep))); now.set('apart', d === 0 ? '0' : d.toPrecision(2));
  runHint.innerHTML = n >= MOST ? 'Finished: the page stops at 64 words. Press <b>reset</b>.' : n ? S.wrote === null ? 'Start here: press <b>step</b>. The model adds one word, and both sides work out what comes after it.' : 'Press <b>step</b> for the next word, or <b>run</b> to let it write on.' : 'Press <b>step</b> to begin.';
}
function showCount() {
  const m = S.m, z = sizeNow(), top = Math.max(1.3 * m.room, Math.min(1.12 * sizeNow({ words: m.top }).all / GB, 4 * m.room)); for (const b of models.querySelectorAll('button')) b.classList.toggle('is-now', b.dataset.k === m.from);
  put(models.querySelector('#shape'), `<span>${plural(m.layers, 'layer')}, ${plural(m.heads, 'head')}, ${N(m.width)} numbers per word${m.shared > 1 ? `, ${plural(z.sets, 'set')} of keys and values` : ''}, texts of up to ${N(m.top)} words</span>`);
  memory.o.x = [0, 1.025 * m.top / unit()]; memory.o.xLabel = unit() === 1 ? 'words in the conversation' : 'thousands of words in the conversation'; memory.o.y = [0, top]; memory.request();
  const full = fullAt(); nowCount.set('words', N(m.words)); nowCount.set('one', size(z.one)); nowCount.set('all', size(z.all), true); nowCount.set('part', `${Math.round(tidy(100 * z.all / (m.room * GB)))}%`); nowCount.set('held', N(z.perWord * z.kept * m.many)); nowCount.set('full', full === ALL ? 'never' : `${N(full)} words`);
  runHint.innerHTML = m.words >= m.top ? `That is the longest text it was made for. Press <b>reset</b>, then <b>run</b>.` : z.all >= m.room * GB ? 'The room is full. Press <b>reset</b>, or give it more room.' : 'Press <b>run</b>: the conversation grows until the room is full.';
}
theme.onChange(() => show());

/* ---------- the story ---------- */
const pad = (n, k) => N(n).padStart(k);
/** The two counts of this moment, written out. */
function sums() {
  const n = S.ids.length, f = S.fresh, seen = (S.work.cached / LAYERS - f * A.EACH) / A.LOOK, a = N(n).length, b = N(A.looks(n)).length;
  return `without  ${LAYERS} × (${pad(n, a)} × ${N(A.EACH)} + ${pad(A.looks(n), b)} × ${A.LOOK}) = <em>${N(S.work.plain)}</em>\nwith     ${LAYERS} × (${pad(f, a)} × ${N(A.EACH)} + ${pad(seen, b)} × ${A.LOOK}) = <em>${N(S.work.cached)}</em>\na word: 4 × ${D} × ${D} = ${N(A.EACH)}  a look: 2 × ${D} = ${A.LOOK}`;
}
function words(n) {
  if (!n) return { step: 'an empty page', title: 'Nothing to look back at', body: S.strange.length ? `The model knows only ${WORDS.length} words, and none of yours is among them. Begin with a name.` : 'Press a name, or type one. The model knows eight people, eight drinks, “drinks” and the full stop.', math: '' };
  const last = S.ids[n - 1], f = S.fresh, p = said(S.W), q = said(S.C), a = best(p), b = best(q), out = n - kept(), less = times0(S.work.plain / S.work.cached), step = S.wrote !== null ? `word ${n}` : plural(n, 'word');
  if (n >= MOST) return { step, title: `The page is full: ${less} less work`, body: `The last word cost ${N(S.work.plain)} multiplications without a cache and ${N(S.work.cached)} with it. Without a cache every word costs more than the one before it, and the curve of all the work bends upwards. With a cache the price hardly grows. Press <b>reset</b>, or try an experiment.`, math: sums() };
  if (S.keep !== ALL && out > 0) return { step, title: a !== b ? `${Q(a)} or ${Q(b)}? The window has lost something` : `The cache holds ${S.keep} words and no more`, body: `The keys and values of the first ${out === 1 ? 'word' : `${out} words`} are thrown away. ${a !== b ? `Without a cache the model says ${B(a)}, ${pcs(p[a])}. With this one it says ${B(b)}, ${pcs(q[b])}: what it needs has slid out.` : `Both ways still say ${B(a)}, ${pcs(p[a])} and ${pcs(q[a])}: what it needs is inside, or nobody can know it.`} The memory no longer grows, and a new word costs the same from here on.`, math: `${sums().split('\n').slice(0, 2).join('\n')}\nkept: 2 × ${LAYERS} × ${S.keep} × ${D} = ${N(A.held(n, S.keep))} numbers` };
  if (f > 1) return { step: `${f} new words`, title: f === n ? 'Everything worked out again' : `The cache is good for ${plural(n - f, 'word')}`, body: `${f === n ? 'The text differs from its first word on' : `${up(firsts(n - f))} ${n - f === 1 ? 'is' : 'are'} as before, and what was kept can be used`}. From there on everything is worked out anew: ${plural(f, 'word')}, ${f === n ? 'as many as' : `and not all ${n} as`} without a cache. A changed word changes what all the later ones took from it.`, math: sums() };
  if (n === 1) return { step, title: 'One word: nothing to save yet', body: `With one word there is nothing to look back at, so both ways do the same work. What the model would say next: ${B(b)}, ${pcs(q[b])}. Press <b>step</b>: from the second word on, the left side does everything twice.`, math: sums() };
  if (S.wrote !== null) return { step, title: `${Q(last)} is new, the rest is not`, body: `Without a cache: to find out what comes after ${B(last)}, all ${n} words are worked out once more, though nothing about ${firsts(n - 1)} has changed: a word only ever looks back. With a cache: only the row of ${B(last)} is new. It reads the ${plural(n - 1, 'key')} in the cache and adds its own. ${up(less)} less work, and the same answer to the last digit: ${B(b)}.`, math: sums() };
  return { step, title: 'Everything again, or only the newest word', body: `What comes after ${B(last)}? The model holds it against the key of every word so far; the brighter the cell, the more it takes from there. Without a cache the whole table is worked out for that. With one, ${firsts(n - 1)} ${n === 2 ? 'is' : 'are'} in the <b>cache</b>, and only one row is new. Both say ${B(b)}, ${pcs(q[b])}. Press <b>step</b> to write it.`, math: sums() };
}
function memorySums() {
  const m = S.m, z = sizeNow(), one = z.perWord * m.bytes, k = N(z.kept);
  return `a word    2 × ${m.layers} layers × ${z.sets} sets × ${N(z.size)} = ${N(z.perWord)} numbers\nin bytes  ${N(z.perWord)} × ${m.bytes === 0.5 ? '0.5' : m.bytes} = ${N(one)} = ${size(one)}\n${k} words × ${N(one)} bytes = ${size(z.one)}\n${m.many === 1 ? 'one conversation' : `${m.many} conversations × ${size(z.one)}`} = <em>${size(z.all)}</em>`;
}
function memoryWords() {
  const m = S.m, z = sizeNow(), full = fullAt(), over = z.all > m.room * GB * (1 + 1e-12), at = z.all >= m.room * GB, all = N(m.words);
  if (!m.words) return { step: 'before the first word', title: 'The cache is empty', body: `For every word of the conversation this model will keep a key and a value in each of its ${plural(m.layers, 'layer')}: ${N(z.perWord)} numbers, ${size(z.perWord * m.bytes)}. That does not sound like much. Press <b>run</b>.`, math: memorySums().split('\n').slice(0, 2).join('\n') };
  const grows = m.slide < m.words ? `Only the last ${N(m.slide)} words are kept, so the cache has stopped growing. What stood before them is forgotten.` : full === ALL ? `The window of ${N(m.slide)} words is full before the room is: it never gets fuller.` : full >= m.top ? `Even the longest text it was made for, ${N(m.top)} words, fits.` : `The room is full after <b>${N(full)} words</b>${m.many > 1 ? ' in each' : ''}, though the model could take ${N(m.top)}.`;
  return { step: m.from ? MODELS[m.from].name : 'your own model', title: over ? `${size(z.all)} do not fit into ${m.room} GB` : at ? `${size(z.all)}: the room is full` : `${size(z.all)} for ${m.many === 1 ? 'one conversation' : `${m.many} conversations`}`,
    body: `Every word leaves a key and a value behind in each of the ${plural(m.layers, 'layer')}: ${size(z.perWord * m.bytes)}. ${m.shared > 1 ? `(Not shared, it would be ${m.shared} times as much.) ` : ''}After ${all} words that makes ${size(z.one)}${m.many > 1 ? `, and ${m.many} people are talking to it at once` : ''}. ${grows} ${over || at ? 'Keep less, share more, or use fewer bytes.' : ''}`, math: memorySums() };
}

/* ---------- start ---------- */
fillIn({ d: String(D), v: String(WORDS.length), size: N(2 * D * WORDS.length + LAYERS * 4 * D * D + LAYERS) });
setForm(); begin(); show();
window.__aie = { S, A, tables, pile, memory, grid, said, sizeNow, fullAt, apart, some, GUT, TOP };                    // for the page test
