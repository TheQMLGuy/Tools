// Picking words from the chances of the counting model (ngram.js): temperature, top-k, top-p and beam search (decode.js, checked against numpy
// and plain enumeration in qa/aie). Four texts are written with the same seeded numbers whatever the dials say, so that turning a dial shows
// what the dial does and not what chance does. Every number named in a sentence is read from the lists and texts on screen.
import { Plot, Transport, ui, theme, rng, esc, alpha } from '../../../lab/lab.js';
import { HARBOUR } from './harbour.js';
import { read, wordsOf, split, learn, spell, isMark } from './ngram.js';
import { chances, reshape, pick, writeWith, beam, likeliest, judge } from './decode.js';
import { askBox, stageCard, storyCard, experiments, make, f3, plural, times, names, fillIn, plotKeys, keyGroup } from './aie.js';

const M = learn(split(HARBOUR)[0]), CACHE = new Map(), HOW = { memory: 2, how: 'shorter', cache: CACHE }, ALLK = 50, N_TEXTS = 4, LONG = 22, AHEAD = 3, RUN = 4, ROWS = 8;
// start: the words given. T, k, P: the dials (k = ALLK and P = 1 cut nothing). view: four texts or the tree. walk: null = finished, a number = words written, or
// words looked ahead. look: the word whose list is shown { t: text, i: word }. width: how many beginnings the beam keeps. tally: counts of 1,000 draws.
const S = { start: 'The old man', T: 1, k: ALLK, P: 1, view: 'texts', walk: null, look: null, width: 2, seed: 1, texts: [], curve: null, tally: null };
const dials = (o = {}) => { const d = { T: S.T, k: S.k, P: S.P, ...o }; return { T: d.T, k: d.k >= ALLK ? Infinity : d.k, P: d.P }; };
const B = t => `<b>${esc(t)}</b>`, N = n => n.toLocaleString('en-US'), tidy = v => Number(v.toPrecision(10)), pc = p => { const v = tidy(100 * p); return p === 0 ? '0%' : v < 0.01 ? '<0.01%' : (v < 1 ? v.toFixed(2) : v.toFixed(1)) + '%'; }, share = v => `${Math.round(tidy(100 * v))}%`;
const MARKS = { '.': 'full stop', ',': 'comma', '?': 'question mark', '!': 'exclamation mark', ':': 'colon', ';': 'semicolon' }, faceOf = w => MARKS[w] ?? M.face.get(w) ?? w, Q = w => B(`“${faceOf(w)}”`);
const quote = ws => (ws.length === 1 ? `“${faceOf(ws[0])}”` : `“${ws.map(w => (isMark(w) ? w : faceOf(w))).join(' ').replace(/ (?=[.,!?;:])/g, '')}”`), start = () => wordsOf(S.start), sees = before => before.slice(-HOW.memory);
const listOf = before => chances(M, before, HOW.memory, HOW.how, CACHE), long = () => (S.walk === null ? LONG : S.walk), sig = v => (v >= 0.1 ? v.toFixed(3) : Number(v.toPrecision(3)).toString()), sig4 = v => Number(v.toPrecision(4)).toString();

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'begin with', value: S.start, placeholder: 'type a few words', onInput: v => { S.start = v; fresh(); } });
ask.chips.innerHTML = '<span>or try</span>' + ['The girl', 'Every morning', 'The dog looks at the', 'In the evening the'].map(t => `<button type="button" class="aie-chip">${t}</button>`).join(''); ask.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.start = b.textContent; ask.set(S.start, true); fresh(); } });
const listCard = stageCard('#list', 'the list'), panelCard = stageCard('#panel', ''), panel = panelCard.body; panel.className = 'dc-panel'; panelCard.head.firstChild.remove();
const viewSeg = ui.seg(panelCard.head, { options: [['texts', 'four texts'], ['tree', 'looking ahead']], value: S.view, onChange: v => { S.view = v; S.walk = null; touched(); show(); } });
const againBtn = ui.button(ui.row(panelCard.head), { label: 'other numbers', title: 'four other texts', onClick: () => { S.seed++; touched(); write(); show(); } });
const keepHost = panelCard.head.appendChild(make('div')), keepSeg = ui.seg(keepHost, { options: [[1, 'keep 1'], [2, '2'], [3, '3'], [5, '5']], value: S.width, onChange: v => { S.width = v; S.walk = null; touched(); show(); } });
const story = storyCard('#story'), side = document.querySelector('#side'), dialCard = ui.card(side, 'The dials');
const tDial = ui.slider(dialCard, { label: 'temperature', min: 0, max: 2, step: 0.1, value: S.T, format: v => (v === 0 ? '0, the first word' : v.toFixed(1)), onInput: v => { S.T = tidy(v); turned(); } });
const kDial = ui.slider(dialCard, { label: 'top-k: keep the first', min: 1, max: ALLK, step: 1, value: S.k, format: v => (v >= ALLK ? 'all' : plural(v, 'word')), onInput: v => { S.k = v; turned(true); } });
const pDial = ui.slider(dialCard, { label: 'top-p: keep until', min: 0.05, max: 1, step: 0.05, value: S.P, format: v => (v >= 1 ? 'all' : share(v)), onInput: v => { S.P = tidy(v); turned(true); } });
const dialHint = dialCard.appendChild(make('div', 'lab-field-hint'));
const runCard = ui.card(side, 'Write, word by word'), transport = new Transport(runCard, { speed: 2, onStep: stepOnce, onReset: () => { S.walk = null; touched(); show(); } }), runHint = runCard.appendChild(make('div', 'lab-field-hint'));
/** Something was changed by hand: an experiment's words, the word looked at and the tally no longer fit. */
function touched() { S.look = null; S.tally = null; story.hush(); transport.pause(); transport.rearm(); }
function fresh() { S.walk = null; touched(); write(); trade(); show(); }
function turned(cut = false) { if (S.view === 'tree') { S.view = 'texts'; viewSeg.set('texts', true); } S.walk = null; touched(); write(); if (cut) trade(); show(); }
function setDials() { tDial.set(S.T, true); kDial.set(S.k, true); pDial.set(S.P, true); }

/* ---------- the four texts, and how the trade looks at every temperature ---------- */
function texts(d, seed = S.seed, count = N_TEXTS) {
  const s = start(); return Array.from({ length: count }, (_, t) => { const out = writeWith(M, s, LONG, d, rng(1000 * seed + t), HOW), all = [...s, ...out.map(g => g.w)]; return { out, all, ...judge(M, all, s.length, RUN) }; });
}
function write() { S.texts = texts(dials()); }
const count = (list, key, n = LONG) => list.reduce((s, x) => s + x[key].slice(start().length, start().length + n).filter(Boolean).length, 0);
/** For temperatures 0, 0.1 … 2: of 100 words, how many repeat the text itself, and how many stand beside a word they never followed in the story. Twenty texts each,
    worked out a few at a time so that the dials stay quick. The curve does not depend on the temperature that is set. */
const TS = Array.from({ length: 21 }, (_, i) => i / 10), MANY = 20; let job = 0;
function trade() {
  const mine = ++job, d = dials(), pts = []; S.curve = null;
  const go = () => { if (mine !== job) return; const stop = performance.now() + 14; while (pts.length < TS.length && performance.now() < stop) { const T = TS[pts.length], list = texts({ ...d, T }, 77, MANY), n = 100 / (MANY * LONG); pts.push({ T, again: count(list, 'again') * n, odd: count(list, 'odd') * n }); } if (pts.length < TS.length) setTimeout(go, 0); else { S.curve = pts; curve.request(); } };
  setTimeout(go, 60);
}

/* ---------- experiments ---------- */
function preset({ start: s = 'The old man', T = 1, k = ALLK, P = 1, view = 'texts', width = 2, seed = 1 }) {
  Object.assign(S, { start: s, T, k, P, view, width, seed, walk: null }); ask.set(s, true); setDials(); viewSeg.set(view, true); keepSeg.set(width, true); touched(); write(); trade(); show();
}
const tell = (step, title, body, math) => { story.say({ step, title, body, math: math ?? workings() }); };
const say = (words, n = 99) => spell(M, words, false).slice(0, n).join('').trim();
experiments(ui.card(side, 'Try this'), [
  { title: 'Always take the first', text: 'Temperature 0: no chance at all.', run: () => {
    preset({ T: 0 }); const x = S.texts[0], n = count([x], 'again');
    tell('dull', 'It goes round in circles', `Every time the likeliest word is taken, so the four texts are the same. Each single step is the best one, and yet ${n} of the ${LONG} words only say again what the text had said before: once it is back where it was, it must take the same way again. Now turn <b>temperature</b> up a little.`);
  } },
  { title: 'Turn the heat up', text: 'Temperature 2: unlikely words catch up.', run: () => {
    preset({ T: 2 }); const n = count(S.texts, 'odd'), a = S.shaped[0], was = count(texts(dials({ T: 1 })), 'odd');
    tell('nonsense', 'Now it says anything', `${Q(a.w)} fell from ${pc(a.p)} to ${pc(a.q)}, and all the hopeless words gained. ${n} of the ${N_TEXTS * LONG} words are out of place: in the story they never follow the word before. With the same random numbers at temperature 1 it was ${was}. Now turn <b>top-p</b> down to 50% and see whether that saves it.`);
  } },
  { title: 'Cut off the tail', text: 'Temperature 1, but only the first 90% of the chance.', run: () => {
    preset({ P: 0.9 }); const cut = S.shaped.filter(g => g.cut), lost = cut.reduce((s, g) => s + g.p, 0), full = texts(dials({ P: 1 })), before = count(full, 'odd'), now = count(S.texts, 'odd');
    tell('the usual repair', `${cut.length} words go, and only ${share(lost)} of the chance`, `One by one they are hopeless: the last of them had ${pc(cut[cut.length - 1].p)}. Together they come up again and again. If ${share(lost)} is wasted like that at every word, a text of ${LONG} words stays clean with a chance of only ${share((1 - lost) ** LONG)}. In the four texts ${now || 'none'} of the ${N_TEXTS * LONG} words ${now === 1 ? 'is' : 'are'} out of place now; without the cut it was ${before}.`,
      `${f3(1 - lost)} to the power of ${LONG} = <em>${f3((1 - lost) ** LONG)}</em>`);
  } },
  { title: 'Five is too many, and too few', text: 'A fixed number of words, when the model is sure and when it is not.', run: () => {
    preset({ start: 'The girl looks at the red', k: 5 }); const sure = S.shaped, open = reshape(listOf(['at', 'the']), dials()), lose = open.filter(g => g.cut && M.after.get('at the').next.has(g.w)), p1 = reshape(listOf(['the', 'red']), dials({ k: ALLK, P: 0.9 })).filter(g => !g.cut).length, p2 = reshape(listOf(['at', 'the']), dials({ k: ALLK, P: 0.9 })).filter(g => !g.cut).length;
    tell('top-k has a weak spot', 'The same five, whatever the list looks like', `After ${B('“the red”')} the model is sure: ${Q(sure[0].w)} has ${pc(sure[0].p)}. Top-k still lets in four more, and ${sure.slice(1, 5).some(g => M.after.get('the red').next.has(g.w)) ? 'they hardly ever stood there' : 'none of them ever stood there'}. After ${B('“at the”')} many words are good, and five is too few: it throws out ${lose.length} that did stand there in the story. Top-p at 90% would keep ${plural(p1, 'word')} in the first place and ${p2} in the second.`);
  } },
  { title: 'Look three words ahead', text: 'The best first word is not the start of the best three.', run: () => {
    preset({ start: 'In the evening the', view: 'tree', width: 2 }); const t = S.tree;
    tell('looking ahead', `${esc(quote(t.best.words))} beats ${esc(quote(t.greedy.words))}`, `Greedy takes ${Q(t.greedy.words[0])}, for it has the most chance. But from there the chance scatters over many words. ${Q(t.won.words[0])} is a little worse now and leads to a place where the model is sure. By keeping two beginnings alive the beam finds it: <b>${(t.won.total / t.greedy.total).toFixed(1)} times</b> as likely. Press <b>keep 1</b>, and it is greedy again.`, treeMath());
  } },
  { title: 'Ask for the likeliest text', text: `A beam of five, looking for the best ${LONG} words.`, run: () => {
    preset({ T: 0 }); const end = beam(M, start(), LONG, 5, HOW)[LONG][0], g = S.texts[0].out.reduce((s, x) => s * x.p, 1), all = [...start(), ...end.words], j = judge(M, all, start().length, RUN), n = j.again.filter(Boolean).length;
    tell('likely is not good', `${(end.total / g) >= 10 ? Math.round(end.total / g) : (end.total / g).toFixed(1)} times as likely, and no better`, `A beam looks for the likeliest ${LONG} words after ${B(quote(start()))} and finds: “${esc(say(end.words))}” The chance is higher than that of the greedy text above, and still ${n} of the ${LONG} words repeat. What people write is not the likeliest thing they could write. That is why a chat lets chance choose.`, '');
  } },
  { title: 'Draw 1,000 times', text: 'Does chance keep to the list?', run: () => {
    preset({ T: 1, P: 0.9 }); const r = rng(4), t = new Map(), kept = S.shaped.filter(g => !g.cut); for (let i = 0; i < 1000; i++) { const g = pick(S.shaped, r()); t.set(g.w, (t.get(g.w) || 0) + 1); } S.tally = t; show();
    tell('1,000 draws', `${Q(kept[0].w).replace(/<\/?b>/g, '')} came ${times(t.get(kept[0].w) || 0)}`, `The list said ${pc(kept[0].q)}, so about ${Math.round(1000 * kept[0].q)} times was to be expected. The blue marks show how often each word really came. No word that was cut came even once. Nobody can say what the next draw will be, but a thousand of them keep to the list.`,
      kept.slice(0, 3).map(g => `${esc(faceOf(g.w)).padEnd(9)}  expected ${String(Math.round(1000 * g.q)).padStart(3)}, came ${String(t.get(g.w) || 0).padStart(3)}`).join('\n'));
  } },
], { state: S, keep: ['start', 'T', 'k', 'P', 'view', 'width', 'seed', 'walk', 'look'], redraw: was => { preset(was); S.walk = was.walk; S.look = was.look; show(); } });
/* on a phone the dials stand between the list and the texts, not under everything */
side.prepend(dialCard.parentNode);
const now = ui.readout(ui.card(side, 'Right now'), [['left', 'words left'], ['gone', 'chance cut off'], ['again', 'said again'], ['odd', 'out of place']]);

/* ---------- the curve ---------- */
const AGAIN = () => theme.series(0), ODD = () => theme.series(4);
const curve = new Plot('#curve', { x: [-0.04, 2.04], y: [-4, 100], pad: [30, 14, 42, 46], title: 'of 100 words', xLabel: 'temperature', draw(p) {
  p.line(S.T, 0, S.T, p.view.y[1], { color: theme.c('--gilt-ink'), width: 2 }); if (!S.curve) return p.text(1, 0.5 * p.view.y[1], 'writing …', { align: 'center', color: theme.c('--ink-muted') });
  p.path(S.curve.map(c => [c.T, c.again]), { color: AGAIN(), width: 2.5 }); p.path(S.curve.map(c => [c.T, c.odd]), { color: ODD(), width: 2.5 });
  const c = S.curve[Math.round(S.T * 10)]; p.dot(S.T, c.again, { r: 6, color: AGAIN(), ringColor: theme.c('--ink') }); p.dot(S.T, c.odd, { r: 6, color: ODD(), ringColor: theme.c('--ink') });
} });
ui.legend('#curve', [['said again', AGAIN, 'line'], ['out of place', ODD, 'line']]).classList.add('dc-legend');
const heat = at => Math.max(0, Math.min(20, Math.round(at.x * 10))) / 10, setT = v => { if (v !== S.T) { S.T = v; tDial.set(v, true); turned(); } };
curve.on('move', at => { const T = heat(at); if (S.curve) { const c = S.curve[Math.round(T * 10)]; curve.tip(`temperature ${T.toFixed(1)}\n${c.again.toFixed(0)} said again\n${c.odd.toFixed(0)} out of place`, T, at.y); } }); curve.on('leave', () => curve.tip(null)); curve.on('click', at => setT(heat(at)));
curve.draggable(() => Array.from({ length: 9 }, (_, i) => ({ x: S.T, y: curve.view.y[1] * i / 8 })), { radius: 16, onDrag(pt, i, at) { curve.tip(null); setT(heat(at)); } });
plotKeys(curve, { label: 'the curve: temperature', turn: (dx, dy, far) => setT(Math.max(0, Math.min(20, Math.round(10 * S.T) + (dx || dy) * (far ? 5 : 1))) / 10), spot: () => [curve.px(S.T, 0)[0], curve.h / 2, 12], name: () => `temperature ${S.T.toFixed(1)}` });

/* ---------- the list: rows made once, then only filled ---------- */
listCard.body.innerHTML = `<div class="dc-heads"><span></span><span></span><span></span><span>model</span><span>now</span></div>`;
const rows = Array.from({ length: ROWS + 1 }, (_, i) => { const r = make('button', 'dc-row', '<b></b><em></em><u><i class="is-was"></i><i class="is-now"></i><i class="is-seen"></i></u><s></s><s></s>'); r.type = 'button'; r.addEventListener('click', () => { if (i < ROWS && S.shaped[i]) { S.k = i + 1; setDials(); const look = S.look; turned(true); if (look) { S.look = look; show(); } } }); listCard.body.appendChild(r); return r; });
const foot = listCard.body.appendChild(make('p', 'dc-foot')), text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
function drawList(before, picked) {
  const L = S.shaped = reshape(listOf(before), dials()), few = L.slice(0, ROWS), rest = L.slice(ROWS), sum = (l, f) => l.reduce((s, g) => s + f(g), 0), restP = sum(rest, g => g.p), restQ = sum(rest, g => g.q), top = Math.max(1e-9, restP, restQ, ...few.map(g => Math.max(g.p, g.q)));
  const deep = picked && !few.some(g => g.w === picked.w), hits = S.tally ? sum(rest, g => S.tally.get(g.w) || 0) : 0;
  listCard.title(before.length ? `the list after ${quote(sees(before))}` : 'the list for a first word');
  rows.forEach((r, i) => { const g = i < ROWS ? few[i] : rest.length ? { w: null, p: restP, q: restQ } : null; r.style.visibility = g ? '' : 'hidden'; if (!g) return; const [b, em, u, was, is] = r.children, n = g.w === null ? hits : S.tally ? S.tally.get(g.w) || 0 : 0;
    text(b, g.w === null ? '' : String(i + 1)); text(em, g.w === null ? (deep ? `${faceOf(picked.w)}, and ${rest.length - 1}` : `${rest.length} others`) : faceOf(g.w)); text(was, pc(g.p)); text(is, pc(g.q));
    u.children[0].style.width = 100 * g.p / top + '%'; u.children[1].style.width = 100 * g.q / top + '%'; u.children[2].style.display = S.tally ? '' : 'none'; u.children[2].style.left = 100 * n / 1000 / top + '%';
    const cls = `dc-row${g.w !== null ? (g.cut || !g.q ? ' is-cut' : '') : restQ ? '' : ' is-cut'}${picked && (g.w === picked.w || (g.w === null && deep)) ? ' is-pick' : ''}`; if (r.className !== cls) r.className = cls; });
  const cut = L.filter(g => g.cut), left = L.filter(g => g.q > 0).length, lost = sum(cut, g => g.t);
  text(foot, S.T === 0 ? `Temperature 0: only the first word is left.` : cut.length ? `${cut.length} of ${L.length} words are cut; they had ${pc(lost)} of the chance.` : `All ${L.length} words may be drawn.`);
  now.set('left', S.T === 0 ? '1' : N(left)); now.set('gone', S.T === 0 ? '—' : pc(lost)); return L;
}

/* ---------- the four texts ---------- */
const put = (el, html) => { if (el.was !== html) { el.was = html; el.innerHTML = html; return true; } };
/** Each text is written in runs (given, plain, said before, never side by side, the word looked at) and not word by word: see chunk-view.js for the reason. */
function drawTexts() {
  const s0 = start().length, n = long(); S.lines = S.texts.map(x => spell(M, x.all.slice(0, s0 + n)));
  const kind = (x, t, i) => (S.look && S.look.t === t && S.look.i === i - s0 ? 'b' : i < s0 ? 'small' : x.odd[i] ? 'odd' : x.again[i] ? 'again' : '');
  const html = S.lines.map((line, t) => { const x = S.texts[t]; let h = '', i = 0; while (i < line.length) { const k = kind(x, t, i); let j = i + 1; while (j < line.length && k !== 'b' && kind(x, t, j) === k) j++; const str = esc(line.slice(i, j).join('')), lead = str.startsWith(' ') ? ' ' : '', body = str.slice(lead.length); h += lead + (k === 'b' ? `<b>${body}</b>` : k === 'small' ? `<small>${body}</small>` : k ? `<u class="is-${k}">${body}</u>` : body); i = j; }
    return `<div class="dc-text${S.look && S.look.t === t ? ' is-on' : ''}" data-t="${t}">${h || '…'}</div>`; }).join('');
  put(panel, `<div class="dc-key"><span><u class="is-again">&nbsp;said again&nbsp;</u></span><span><u class="is-odd">&nbsp;out of place&nbsp;</u> in the story it never follows the word before</span></div>${html}`);
}
panel.addEventListener('click', e => {
  const row = e.target.closest('.dc-text'); if (!row) return; const c = document.caretPositionFromPoint ? document.caretPositionFromPoint(e.clientX, e.clientY) : null, r = c ? [c.offsetNode, c.offset] : document.caretRangeFromPoint ? (q => [q.startContainer, q.startOffset])(document.caretRangeFromPoint(e.clientX, e.clientY)) : null; if (!r || !row.contains(r[0])) return;
  const range = document.createRange(); range.setStart(row, 0); range.setEnd(r[0], r[1]); const at = range.toString().length, t = +row.dataset.t, line = S.lines[t]; let i = 0, sum = 0; while (i < line.length && sum + line[i].length < at) sum += line[i++].length;
  lookAt(t, i - start().length);
});
function lookAt(t, i) { story.hush(); S.tally = null; transport.pause(); S.look = i < 0 || (S.look && S.look.t === t && S.look.i === i) ? null : { t, i: Math.min(i, long() - 1) }; show(); }
/** The place of a written word in the panel: its letters are counted off, for a text is written in runs and not word by word. */
function boxOf({ t, i }) {
  const row = panel.querySelector(`.dc-text[data-t="${t}"]`), line = S.lines[t], k = i + start().length; if (!row || !line || line[k] === undefined) return null; const lead = line[k].length - line[k].trimStart().length; let a = line.slice(0, k).join('').trimStart().length + lead, b = a + line[k].length - lead; if (!line.slice(0, k).join('').trim()) { a = 0; b = line[k].trim().length; }
  const r = document.createRange(), walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT); let open = false; for (let n; (n = walk.nextNode());) { if (!open && a < n.length) { r.setStart(n, a); open = true; } if (open && b <= n.length) { r.setEnd(n, b); return r.getClientRects()[0]; } a -= n.length; b -= n.length; } return null;
}
keyGroup(panel, { label: 'the words of the four texts', items: () => (S.view === 'texts' && S.lines ? S.lines.flatMap((l, t) => l.slice(start().length).map((w, i) => ({ t, i }))) : []), rect: boxOf, name: ({ t, i }) => `text ${t + 1}, word ${i + 1}: ${S.lines[t][i + start().length].trim()}`, press: ({ t, i }) => lookAt(t, i) });

/* ---------- the tree ---------- */
const treeHost = make('div', 'lab-plot'); let treePlot = null;
function grow() {
  const s = start(), levels = beam(M, s, AHEAD, S.width, HOW), greedy = beam(M, s, AHEAD, 1, HOW), best = S.best?.key === s.join(' ') ? S.best : { key: s.join(' '), ...likeliest(M, s, AHEAD, HOW) }; S.best = best;
  S.tree = { levels, path: greedy.map(l => l[0]), greedy: greedy[AHEAD][0], won: levels[AHEAD][0], best };
}
/** The beginnings to draw: those the beam keeps, the next best it dropped, and the greedy ones, each beside its parent. */
function nodes() {
  const { levels, path, won } = S.tree, d = S.walk === null ? AHEAD : S.walk, cols = [[{ ...levels[0][0], key: '', row: 0 }]], on = (words, of) => words.every((w, i) => of[i] === w);
  for (let k = 1; k <= d; k++) { const few = levels[k].slice(0, Math.max(5, S.width + 1)).map(x => ({ ...x })), g = path[k]; if (!few.some(x => x.words.join(' ') === g.words.join(' '))) few.push({ ...g, keep: false });
    const up = new Map(cols[k - 1].map((x, i) => [x.key, i])); few.forEach(x => { x.key = x.words.join(' '); x.up = up.get(x.words.slice(0, -1).join(' ')); x.greedy = on(x.words, path[AHEAD].words); x.won = d === AHEAD && on(x.words, won.words); }); few.sort((a, b) => a.up - b.up || b.total - a.total); cols.push(few); }
  return cols;
}
function drawTree(p) {
  if (!S.tree || S.view !== 'tree') return; const g = p.g, W = p.w, H = p.h, cols = nodes(), small = W < 420, first = small ? 40 : 62, gap = small ? 13 : 30, wide = (W - first - 8 - AHEAD * gap) / AHEAD, x = k => (k ? first + 4 + gap + (k - 1) * (wide + gap) : 4), h = 24, y = (k, i) => H * (i + 0.5) / cols[k].length; S.places = [];
  const ink = theme.c('--ink'), faint = theme.c('--ink-faint'), GREEDY = theme.series(1), WON = theme.series(0); g.textBaseline = 'middle'; g.lineCap = 'round';
  cols.forEach((col, k) => { if (k) [...col].map((n, i) => [n, i]).sort((a, b) => (a[0].keep + a[0].greedy + a[0].won) - (b[0].keep + b[0].greedy + b[0].won)).forEach(([n, i]) => { const x1 = x(k - 1) + (k === 1 ? first : wide), y1 = y(k - 1, n.up), x2 = x(k), y2 = y(k, i), line = (color, w, dash = []) => { g.beginPath(); g.moveTo(x1, y1); g.bezierCurveTo(x1 + gap / 2, y1, x2 - gap / 2, y2, x2, y2); g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash); g.stroke(); g.setLineDash([]); };
    line(n.keep ? ink : faint, n.keep ? 1.5 : 1); if (n.won) line(WON, 4); if (n.greedy) line(GREEDY, 2.5, [5, 5]); }); });
  cols.forEach((col, k) => col.forEach((n, i) => { const X = x(k), Y = y(k, i) - h / 2, w = k ? wide : first; g.beginPath(); g.roundRect(X, Y, w, h, 4); g.fillStyle = theme.c(n.won ? '--gilt-wash' : '--ground-raised'); g.globalAlpha = 1; g.fill(); g.strokeStyle = n.won ? WON : n.keep ? theme.c('--gilt') : n.greedy ? GREEDY : alpha(faint, 0.5); g.lineWidth = n.won || n.keep || n.greedy ? 2 : 1; g.stroke();
    g.fillStyle = n.keep || n.greedy ? ink : faint; g.font = `${n.keep ? 680 : 520} ${small ? 11.5 : 13}px ${theme.c('--font-sans')}`; g.textAlign = 'left'; let t = k ? faceOf(n.w) : start().length ? (small ? '' : '… ') + faceOf(start().at(-1)) : '…'; const room = w - (k ? (small ? 42 : 54) : 12); while (g.measureText(t).width > room && t.length > 2) t = t.slice(0, -2) + '…'; g.fillText(t, X + 6, Y + h / 2 + 0.5);
    if (k) { g.textAlign = 'right'; g.font = `${n.keep ? 640 : 500} ${small ? 10.5 : 12}px ${theme.c('--font-mono')}`; g.fillText(f3(n.total), X + w - 5, Y + h / 2 + 0.5); S.places.push({ x: X, y: Y, w, h, n }); } }));
}
function showTree() {
  if (!panel.contains(treeHost)) { panel.innerHTML = '<div class="dc-key"></div>'; panel.was = null; panel.appendChild(treeHost); treePlot ??= new Plot(treeHost, { x: [0, 1], y: [0, 1], axes: false, grid: false, draw: drawTree }).on('move', (at, e) => { const b = treePlot.canvas.getBoundingClientRect(), X = e.clientX - b.left, Y = e.clientY - b.top, hit = (S.places || []).find(q => X >= q.x && X <= q.x + q.w && Y >= q.y && Y <= q.y + q.h); if (hit) treePlot.tip(`${quote(hit.n.words)}\n${f3(hit.n.total / hit.n.p)} × ${f3(hit.n.p)} = ${f3(hit.n.total)}\n${hit.n.keep ? 'kept' : 'dropped'}`, at.x, at.y); else treePlot.tip(null); }).on('leave', () => treePlot.tip(null)); }
  put(panel.querySelector('.dc-key'), `<span style="border-bottom:2px solid var(--gilt)">kept</span><span>grey: dropped</span><span style="border-bottom:3px dashed var(--s2)">greedy</span>${S.walk === null ? '<span style="border-bottom:3px solid var(--s1)">the beam’s choice</span>' : ''}<span>number: chance so far</span>`); treePlot.request();
}
const line = (label, n) => { const c = []; let ps = []; n.words.forEach((w, i) => { const b = [...start(), ...n.words.slice(0, i)]; ps.push(listOf(b).find(g => g.w === w).p); }); return `${label.padEnd(8)}${ps.map(f3).join(' × ')} = ${f3(n.total)}`; };
const treeMath = () => { const t = S.tree, same = t.won.words.join() === t.greedy.words.join(); return `${line('greedy', t.greedy)}\n${line('beam', t.won).replace(/= ([\d.]+)$/, '= <em>$1</em>')}\nthe best of all ${N(M.V ** AHEAD)} ways: ${f3(t.best.total)}${same ? '' : ''}`; };

/* ---------- stepping ---------- */
function stepOnce() {
  story.hush(); S.tally = null; const end = S.view === 'tree' ? AHEAD : LONG; if (S.walk === null) S.walk = 0; S.walk++; transport.speed = S.view === 'tree' ? 0.6 : 2;
  if (S.view === 'texts') S.look = { t: 0, i: S.walk - 1 }; if (S.walk >= end) S.walk = S.view === 'tree' ? null : end; const done = S.walk === null || S.walk >= end; show(); return done;
}
/** The experiments stand far down the side: bring the stage, or on a phone the story, back into view. */

/* ---------- drawing the page ---------- */
function show() {
  const x = S.look && S.view === 'texts' ? S.texts[S.look.t] : null, g = x ? x.out[S.look.i] : null, before = g ? x.all.slice(0, start().length + S.look.i) : start(); if (x && !g) S.look = null;
  drawList(before, g); againBtn.style.display = S.view === 'texts' ? '' : 'none'; keepHost.style.display = S.view === 'tree' ? '' : 'none';
  if (S.view === 'texts') drawTexts(); else { grow(); showTree(); }
  curve.o.pad[0] = innerWidth > 640 ? 30 : 48; curve.request();
  const n = long() * N_TEXTS, a = count(S.texts, 'again', long()), o = count(S.texts, 'odd', long()); now.set('again', `${a} of ${n}`); now.set('odd', `${o} of ${n}`, true);
  dialHint.textContent = S.view === 'tree' ? 'Looking ahead uses the model’s own chances. Turn a dial to go back to the four texts.' : S.T === 1 && S.k >= ALLK && S.P >= 1 ? 'Start here: turn the temperature down, then up, and watch the texts.' : 'Temperature first, then top-k, then top-p.';
  runHint.innerHTML = S.view === 'tree' ? (S.walk === null ? 'Press <b>step</b> to grow the tree again, one word at a time.' : 'Press <b>step</b> for the next word.') : S.walk === null ? 'Press <b>step</b> to write the four texts again, one word at a time, and see each draw of the first.' : S.walk < LONG ? 'Press <b>step</b> for the next word, <b>reset</b> for the whole texts.' : 'Finished. Press <b>reset</b>, then turn a dial.';
  story.show(words(before, g));
}
theme.onChange(() => show());

/* ---------- the story ---------- */
/** What the dials did to one word of the list on screen. */
function workings(g = S.shaped.find(x => x.q > 0)) {
  if (!g || !S.shaped.length) return ''; if (S.T === 0) return `${esc(faceOf(g.w))} ${f3(g.p)}, the most of ${S.shaped.length} words\ntaken every time`;
  const sum = S.shaped.reduce((s, x) => s + x.p ** (1 / S.T), 0), kept = S.shaped.reduce((s, x) => s + (x.cut ? 0 : x.t), 0), raw = g.p ** (1 / S.T);
  return `${esc(faceOf(g.w))}: the model gave it ${sig(g.p)}\n${S.T === 1 ? 'temperature 1 changes nothing' : `temperature   ${sig4(g.p)}^(1 ÷ ${S.T.toFixed(1)}) = ${sig(raw)}\nshare of all  ${sig(raw)} ÷ ${sig(sum)} = ${kept < 1 - 1e-9 ? sig(g.t) : `<em>${sig(g.t)}</em>`}`}${kept < 1 - 1e-9 ? `\nafter the cut ${sig(g.t)} ÷ ${sig(kept)} = <em>${f3(g.q)}</em>` : ''}`;
}
function strip(g) {
  let html = '', other = 0; const cell = (w, p, hit) => { html += `<i class="${hit ? 'is-hit' : ''}" style="flex:${p.toFixed(5)} 1 0">${p > 0.055 ? esc(w ? faceOf(w) : '…') : ''}</i>`; };
  S.shaped.forEach((x, i) => { if (!x.q) return; const hit = x.w === g.w; if (i < 9 || hit) { if (other) cell('', other, false); other = 0; cell(x.w, x.q, hit); } else other += x.q; }); if (other) cell('', other, false); return `<div class="dc-strip">${html}<b style="left:${(100 * g.u).toFixed(2)}%"></b></div>`;
}
function words(before, g) {
  const L = S.shaped, ctx = B(quote(sees(before))), given = !start().length;
  if (S.view === 'tree') return treeWords();
  if (g) {                                                                   // one word of one text, and the list it was picked from
    const rank = L.findIndex(x => x.w === g.w) + 1, i = start().length + S.look.i, x = S.texts[S.look.t], odd = x.odd[i], again = x.again[i];
    return { step: `text ${S.look.t + 1}, word ${S.look.i + 1}`, title: S.T === 0 ? `The first word is taken: “${esc(faceOf(g.w))}”` : `Chance picks “${esc(faceOf(g.w))}”`, body: S.T === 0 ? `After ${ctx} it is the likeliest, with ${pc(g.p)}. At temperature 0 nothing else can happen.${again ? ' The text has been here before.' : ''}`
      : `What is left of the list lies end to end, and the number drawn is <b>${f3(g.u)}</b>.${strip(g)}The model gave ${Q(g.w)} ${pc(g.p)}, number ${rank} of ${L.length}${Math.abs(g.q - g.p) > 5e-4 ? `; the dials made it ${pc(g.q)}` : ''}.${odd ? ` It is out of place: in the story it never follows ${Q(before.at(-1) ?? g.w)}.` : ''}`, math: S.T === 0 ? '' : `${esc(faceOf(g.w))}  ${f3(g.lo)} + ${f3(g.q)} = ${f3(g.hi)}\ndrawn  ${f3(g.u)}, between ${f3(g.lo)} and ${f3(g.hi)}` };
  }
  const all = N_TEXTS * LONG, a = count(S.texts, 'again'), o = count(S.texts, 'odd'), one = new Set(S.texts.map(x => x.all.join(' '))).size === 1, first = L.find(x => x.q > 0), left = L.filter(x => x.q > 0).length;
  const where = given ? 'For a first word' : `After ${ctx}`, plain = S.T === 1 && S.k >= ALLK && S.P >= 1;
  return { step: 'four texts', title: one ? 'Four times the same text' : plain ? 'Four texts from one list of chances' : a > o ? `They repeat themselves: ${a} of ${all} words` : o ? `They go astray: ${o} of ${all} words` : 'Nothing repeated, nothing out of place',
    body: `${where} the model gives ${Q(first.w)} ${pc(first.p)}${S.T === 0 ? ', the most of all, so it is always taken.' : plain ? `, and ${L.length - 1} other words something too. It does not say which to take. Here chance decides, so the texts differ.` : ` and the dials make it ${pc(first.q)}, with ${plural(left, 'word')} left to choose from.`} ${one && S.T !== 0 ? 'With one word left there is nothing to choose.' : ''} ${a ? `${a} of the ${all} words repeat what their text has said.` : 'Nothing is repeated.'} ${o ? `${o === 1 ? 'One is' : `${o} are`} out of place.` : 'No word is out of place.'} ${plain ? 'Turn <b>temperature</b> down, and then up.' : ''}`, math: workings() };
}
function treeWords() {
  const t = S.tree, w = S.width, d = S.walk, from = B(quote(sees(start())));
  if (d !== null) {
    const kept = t.levels[d].filter(x => x.keep), prod = x => `${x.words.map(faceOf).join(' ').padEnd(16)}  ${d > 1 ? `${f3(x.total / x.p)} × ${f3(x.p)} = ` : ''}${f3(x.total)}`;
    return { step: `word ${d} of ${AHEAD}`, title: `Keep ${kept.length === 1 ? 'the best beginning' : `the best ${kept.length} beginnings`}`, body: `${d === 1 ? `After ${from} each of the ${N(t.levels[1].length)} words is weighed.` : `Every beginning still alive is tried with every word: ${N(t.levels[d].length)} in all. The chance of a beginning is the product of the chances along it.`} ${names(kept.map(x => quote(x.words)), 5)} ${kept.length === 1 ? 'goes' : 'go'} on, and all others are dropped for good.`, math: t.levels[d].slice(0, Math.min(5, w + 1)).map((x, i) => `${esc(prod(x))}${x.keep ? '' : '  dropped'}`).join('\n') };
  }
  const same = t.won.words.join() === t.greedy.words.join(), top = Math.abs(t.won.total - t.best.total) < 1e-12;
  return { step: w === 1 ? 'greedy' : `a beam of ${w}`, title: same ? (w === 1 ? `Greedy goes to ${esc(quote(t.won.words))}` : `Here greedy finds it too: ${esc(quote(t.won.words))}`) : `${esc(quote(t.won.words))} beats ${esc(quote(t.greedy.words))}`,
    body: `${w === 1 ? `After ${from} it takes the best word, then the best word after that, and never looks back.` : same ? `Keeping ${w} beginnings alive after ${from} leads to the same ${AHEAD} words as always taking the best one.` : `Taking the best word each time starts with ${Q(t.greedy.words[0])}. Keeping ${w} beginnings alive finds ${AHEAD} words that are <b>${(t.won.total / t.greedy.total).toFixed(1)} times</b> as likely.`} ${top ? `No other ${AHEAD} words are likelier.` : `It still misses the likeliest, ${B(quote(t.best.words))}, because the way there looked bad at first. ${w < 5 ? 'Keep more.' : 'A wider beam misses less, but there is no guarantee.'}`}`, math: treeMath() };
}

/* ---------- start ---------- */
{ const L = reshape(listOf(['old', 'man']), { P: 0.9 }), gone = L.filter(g => g.cut); fillIn({ after: 'the old man', few: `${L.length - gone.length} words`, tail: share(gone.reduce((s, g) => s + g.p, 0)) }); }
write(); trade(); show();
window.__aie = { S, M, curve, texts, dials, listOf, count, get treePlot() { return treePlot; } };                    // for the page test
