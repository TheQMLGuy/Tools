// TF-IDF search over a small library that can be edited. Weights, lengths and scores come from text.js (checked against
// scikit-learn in qa/aie). Stepping rebuilds the finished ranking: split the question, add one word at a time, then divide
// by the lengths. Every result named in a sentence is read from the search, never assumed.
import { Plot, Transport, ui, theme, esc, alpha } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { STOP, tokens, singular, buildIndex, tfidfSearch, weigh, ranked, level, TF, IDF } from './text.js';
import { askBox, questionChips, stageCard, rankList, noteCard, storyCard, experiments, nearestDot, wordColor, make, fillIn, f2, f3, plural, times, names, plotKeys } from './aie.js';

// walk: null = the finished ranking, a number = that many steps taken. auto: the picture follows the steps.
// picked: the note the visitor chose to read, or null to keep the best note open; open: the note on screen.
const S = { docs: LIBRARY.map(d => ({ ...d })), q: 'how does the moon pull the sea', picked: null, open: 0, walk: null, view: 'rare', auto: true,
  o: { tf: 'count', idf: 'smooth', unit: true }, text: { stop: true, plurals: true }, ix: null, r: null, best: [] };
// For "Let a long note shout": long, about nothing in particular, and it names the sea and the moon only in passing.
const LONG = 'We drove to the sea to watch the sun go down. The children ran along the beach, found a crab, lost a shoe and wanted ice cream. The sea was flat and grey, and too cold to swim. Somebody had brought a guitar, somebody else a football, and my uncle told his story about the train again. We ate bread and cheese, then chocolate. A dog stole one sandwich and ran into the sea with it. The moon came up behind the harbour, a fishing boat came in, and the sea turned silver. On the way back we stopped for petrol, the car smelled of salt and wet dog, the moon kept up with us, and everyone slept except the driver, who sang to stay awake.';
const title = id => S.docs[id].title, rarity = t => IDF[S.o.idf].f(S.ix.df.get(t), S.ix.N);

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'ask the library', value: S.q, placeholder: 'type a question', onInput: v => { S.q = v; S.picked = null; note.editing = false; changed(); } });
const viewSeg = ui.seg('#view', { options: [['rare', 'how rare each word is'], ['length', 'raw sum against length']], value: S.view, onChange: v => { S.view = v; S.auto = false; viewFor(); } });
const rankCard = stageCard('#rank', 'the ranking'), rank = rankList(rankCard.body, { max: 7, onPick: openNote });
const note = noteCard('#note', {
  onText: text => { S.picked = S.open; S.docs[S.open].text = text; changed(); },
  onNew: () => { const n = S.docs.length; S.docs.push({ id: n, title: `Your note ${n - LIBRARY.length + 1}`, topic: 'yours', text: 'The sea looks blue, but sea water in a glass has no colour.' }); S.picked = n; note.editing = true; changed(); },
  // a word pressed in the note joins the question, or leaves it if it was there
  onPress: w => { const have = tokens(S.q).map(t => t.w); S.q = have.includes(w) ? have.filter(t => t !== w).join(' ') : `${S.q.trim()} ${w}`.trim(); ask.set(S.q, true); S.picked = S.open; changed(); },
});
const story = storyCard('#story'), side = document.querySelector('#side');
const runCard = ui.card(side, 'Work it out');
const transport = new Transport(runCard, { speed: 0.7, onStep: stepOnce, onReset: () => { S.walk = null; S.auto = true; show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint'));
runHint.style.minHeight = '48px';                          // three lines: the controls below stay put while the words change
const how = ui.card(side, 'How a word is weighed');
const tfSeg = ui.seg(how, { label: 'in the note (TF)', options: Object.entries(TF).map(([k, v]) => [k, v.label]), value: S.o.tf, onChange: v => { S.o.tf = v; changed(); } });
const idfSeg = ui.seg(how, { label: 'across the library (IDF)', options: Object.entries(IDF).map(([k, v]) => [k, v.label]), value: S.o.idf, onChange: v => { S.o.idf = v; changed(); } });
const unitBox = ui.check(how, { label: 'divide by the lengths (cosine)', value: true, onChange: v => { S.o.unit = v; changed(); } });
const stopBox = ui.check(how, { label: 'drop common words', value: true, onChange: v => { S.text.stop = v; changed(); } });
const plBox = ui.check(how, { label: 'join plurals (tides → tide)', value: true, onChange: v => { S.text.plurals = v; changed(); } });

/* ---------- experiments ---------- */
// Set everything an experiment needs, starting from the library as it opens. `open`: the title of the note to open.
function preset({ q, tf = 'count', idf = 'smooth', unit = true, stop = true, plurals = true, add = [], view = 'rare', open = null }) {
  tfSeg.set(S.o.tf = tf, true); idfSeg.set(S.o.idf = idf, true); unitBox.set(S.o.unit = unit, true); stopBox.set(S.text.stop = stop, true); plBox.set(S.text.plurals = plurals, true);
  S.docs = LIBRARY.map(d => ({ ...d })); add.forEach(d => S.docs.push({ id: S.docs.length, topic: 'yours', ...d }));
  S.q = q; ask.set(q, true); note.editing = false; S.auto = true; S.view = view; viewSeg.set(view, true);
  S.picked = open ? S.docs.find(d => d.title === open).id : null; changed();
}
// Which note would come first if something were different, the settings or the question: so an experiment can say what its fix does.
const winner = (o = {}, q = S.q) => { const b = ranked(tfidfSearch(S.ix, q, { ...S.o, ...o }).docs)[0]; return b ? `<b>${esc(title(b.id))}</b>` : 'none at all'; };
const first = () => `"${esc(title(S.best[0].id))}" comes first`;
const tell = (step, head, body) => story.say({ step, title: head, body, math: workings() });
experiments(ui.card(side, 'Try this'), [
  { title: 'Let every word count the same', text: 'Keep "the" and "is", and switch rarity off.', run: () => {
    preset({ q: 'why is the sky black', idf: 'off', stop: false, unit: false });
    const top = S.best[0], the = top.parts.find(p => p.term === 'the'), worth = t => f2(IDF.smooth.f(S.ix.df.get(t), S.ix.N) ** 2);
    tell('rarity off', first(), `Of its ${f2(top.score)} points, <b>${f2(the.value)}</b> come from "the", which is in ${S.ix.df.get('the')} of the ${S.ix.N} notes and says nothing about any of them. Turn IDF back to <b>smooth</b> and one "sky" is worth ${worth('sky')} points, one "the" only ${worth('the')}. The best note is then ${winner({ idf: 'smooth' })}.`);
  } },
  { title: 'Stuff a note with one word', text: 'Add a note that repeats "coffee" and little else.', run: () => {
    preset({ q: 'coffee and sleep', unit: false, add: [{ title: 'Buy coffee', text: 'Coffee, coffee, coffee! Best coffee, cheap coffee, coffee now.' }] });
    const c = S.ix.tf[S.docs.length - 1].get('coffee');
    tell('word stuffing', first(), `"Buy coffee" says the word ${times(c)}, title included, and with the plain count every repeat is worth as much as the first. Switch TF to <b>1 + ln count</b>, where repeats fade, and the best note is ${winner({ tf: 'log' })}. With <b>there or not</b> it is ${winner({ tf: 'once' })}. BM25 has this fading built in.`);
  } },
  { title: 'Let a long note shout', text: 'Add a long note that mentions a bit of everything, and stop dividing by length.', run: () => {
    preset({ q: 'how does the moon move the sea', unit: false, add: [{ title: 'A long day out', text: LONG }], view: 'length', open: 'A long day out' });
    const L = S.docs.length - 1, c = t => times(S.ix.tf[L].get(t)), place = S.best.findIndex(b => b.id === L), other = S.best[place ? 0 : 1];
    tell('no division by length', first(), `The long note is about a day out. It says "sea" ${c('sea')} and "moon" ${c('moon')} in passing, among ${S.ix.len[L]} counted words, and collects <b>${f2(S.best[place].score)}</b> points; <b>${esc(title(other.id))}</b> has ${f2(other.score)}. In the picture it stands far to the right, because it is long. Tick <b>divide by the lengths</b> and the best note is ${winner({ unit: true })}.`);
  } },
  { title: 'Ask with a word nobody used', text: 'Say "plane" where the library says "aeroplane".', run: () => {
    preset({ q: 'how does a plane stay up', open: 'Aeroplanes' });
    const right = S.r.docs[S.open], found = [...S.r.q.keys()], better = S.q.replace('a plane', 'an aeroplane');
    tell('the method fails', first(), `The answer is in <b>Aeroplanes</b>, open here, and its score is ${f3(right.score)}. The method compares spellings, not meanings: ${names(S.r.missing)} is in no note, so all it has to go on is ${names(found)}, found in ${names(S.best.map(b => title(b.id)))}. Ask "${better}" and the best note is ${winner({}, better)}. Matching by meaning is what <b>embeddings</b> are for.`);
  } },
], { state: S, keep: ['docs', 'q', 'o', 'text', 'view', 'auto', 'picked', 'walk'], redraw: ({ walk: w }) => {
  tfSeg.set(S.o.tf, true); idfSeg.set(S.o.idf, true); unitBox.set(S.o.unit, true); stopBox.set(S.text.stop, true); plBox.set(S.text.plurals, true); viewSeg.set(S.view, true);
  ask.set(S.q, true); note.editing = false; changed(); if (w !== null) { S.walk = w; show(); }
} });
const read = ui.readout(ui.card(side, 'Right now'), [['best', 'best note'], ['score', 'its score'], ['hits', 'notes with a word'], ['vocab', 'different words']]);

/* ---------- the pictures ---------- */
const COL = t => { const i = [...S.r.bag.keys()].indexOf(t); return i < 0 ? theme.c('--ink-faint') : wordColor(i); };
const plot = new Plot('#plot', { avoid: true, x: [0, 10], y: [0, 5], pad: [14, 16, 42, 54], xLabel: ' ', yLabel: ' ', draw(p) { if (S.r) (S.view === 'rare' ? drawRare : drawLength)(p); } });
function viewFor() {
  if (S.view === 'rare') {
    const m = Math.max(1, ...S.ix.df.values()), f = IDF[S.o.idf].f; let top = 1; for (let n = 1; n <= m; n++) top = Math.max(top, f(n, S.ix.N));
    plot.o.xLabel = 'number of notes that use the word'; plot.o.yLabel = 'weight for being rare (IDF)'; plot.setView({ x: [0, Math.max(8, m * 1.1)], y: [0, top * (S.o.idf === 'off' ? 2 : 1.4)] });      // room for the formula above the curve
  } else {
    const L = Math.max(...S.r.docs.map(d => d.norm), 1), R = Math.max(...S.r.docs.map(d => d.sum), 1e-6);
    plot.o.xLabel = 'length of the note'; plot.o.yLabel = 'raw sum'; plot.setView({ x: [0, L * 1.08], y: [0, R * 1.2] });
  }
}
// The counted word found in the most notes: something to compare a rare word with.
const commonest = () => [...S.ix.df].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
function drawRare(p) {
  const f = IDF[S.o.idf].f, N = S.ix.N, m = p.view.x[1], top = p.view.y[1], muted = theme.c('--ink-muted');
  const pts = []; for (let i = 1; i <= Math.min(N, m); i += 0.25) pts.push([i, f(i, N)]);
  p.path(pts, { color: muted, width: 2 });
  for (const n of new Set(S.ix.df.values())) p.dot(n, f(n, N), { r: 3.5, color: theme.c('--ink-faint'), ring: false });
  p.text(m, top, `IDF = ${IDF[S.o.idf].formula}`, { align: 'right', baseline: 'top', dx: -8, dy: 8, size: 12, mono: true, color: muted, avoid: true });      // avoid: the names below step aside for it
  p.text(m, top, `N = ${N} notes, n = notes with the word`, { align: 'right', baseline: 'top', dx: -8, dy: 27, size: 11.5, color: muted, avoid: true });
  // the words of the question sit on the curve, named above it and below it in turn, so that no name covers a dot; words found
  // in the same number of notes share a dot and get their names stacked
  const at = new Map(), w = walk(); w.T.forEach((t, k) => { if (w.words > k) { const n = S.ix.df.get(t); at.set(n, [...(at.get(n) || []), t]); } });
  const spots = [...at].sort((a, b) => a[0] - b[0]);
  for (const [n, ts] of spots) p.dot(n, f(n, N), { r: ts.includes(w.now) ? 9 : 7, color: COL(ts.includes(w.now) ? w.now : ts[0]), ringColor: theme.c('--ink') });
  spots.forEach(([n, ts], k) => ts.forEach((t, i) => { const up = k % 2 === 0; p.text(n, f(n, N), t, { dx: up ? 7 : -7, dy: (up ? -1 : 1) * (18 + i * 17), align: up ? 'left' : 'right', size: 13, weight: w.now === t ? 760 : 660, bg: true }); }));
  const [word, n] = commonest(); if (n && !at.has(n)) p.text(n, f(n, N), word, { dy: -14, align: 'center', size: 12, color: muted, bg: true });
}
function drawLength(p) {
  const w = walk(), op = S.r.docs[S.open], gilt = theme.c('--gilt-ink'), muted = theme.c('--ink-muted'), ds = S.r.docs.filter(d => d.sum > 1e-12), lead = S.best[0], X = p.view.x[1], opened = op.sum > 1e-12;
  const guide = (d, o) => (S.o.unit ? p.line(0, 0, X, d.sum / d.norm * X, o) : p.line(0, d.sum, X, d.sum, o));
  if (lead && (!S.o.unit || w.unit)) guide(lead, { color: gilt, width: 1.75, dash: [5, 4] });
  if (opened && (!lead || op.id !== lead.id)) guide(op, { color: muted, width: 1.25 });
  for (const d of ds) p.dot(d.norm, d.sum, { r: d === op ? 7.5 : 5, color: d === op ? theme.c('--gilt') : muted, ringColor: theme.c('--ink') });
  p.text(0, p.view.y[1], S.o.unit ? 'score = slope ÷ question’s length' : 'score = height', { dx: 8, dy: 8, baseline: 'top', size: 12, color: muted, avoid: true });
  for (const id of new Set([...S.best.slice(0, 2).map(b => b.id), ...(opened ? [op.id] : [])])) { const d = S.r.docs[id], right = d.norm < X * 0.6; p.text(d.norm, d.sum, title(id), { dx: right ? 12 : -12, align: right ? 'left' : 'right', size: 12, bg: true }); }
  if (!ds.length) p.text(X / 2, p.view.y[1] / 2, 'no note shares a word with the question', { align: 'center', color: muted });
}
const dotAt = at => nearestDot(plot, S.r.docs.filter(d => d.sum > 1e-12), d => [d.norm, d.sum], at);
plot.on('move', at => {
  if (S.view === 'rare') {
    const n = Math.round(at.x), ws = [...S.ix.df].filter(([, v]) => v === n).map(([t]) => t), y = IDF[S.o.idf].f(n, S.ix.N);
    return ws.length ? plot.tip(`in ${plural(n, 'note')}: ${plural(ws.length, 'word')}\n${ws.slice(0, 8).join(', ')}${ws.length > 8 ? '…' : ''}\nIDF ${f3(y)}`, n, y) : plot.tip(null);
  }
  const d = dotAt(at); if (d) plot.tip(`${title(d.id)}\nraw sum ${f2(d.sum)}\nlength ${f2(d.norm)}\nscore ${f3(d.score)}`, d.norm, d.sum); else plot.tip(null);
});
plot.on('leave', () => plot.tip(null));
plot.on('click', at => { const d = S.view === 'length' && dotAt(at); if (d) openNote(d.id); });

plotKeys(plot, { label: 'the notes by length and raw sum', items: () => (S.r && S.view === 'length' ? S.r.docs.filter(d => d.sum > 1e-12).sort((a, b) => a.norm - b.norm) : []), spot: d => plot.px(d.norm, d.sum) });
plotKeys(plot, { label: 'the words of the library by how many notes use them', read: true, items: () => (S.r && S.view === 'rare' ? [...new Set(S.ix.df.values())].sort((a, b) => a - b) : []), spot: n => plot.px(n, IDF[S.o.idf].f(n, S.ix.N)) });

/* ---------- stepping ---------- */
// 1 = the question is split, then one step for each word the library knows, then the division by the lengths.
// Gives the words, how many of them count so far, whether the lengths are divided out, and the word in hand.
function walk() {
  const T = S.r ? [...S.r.q.keys()] : [], total = 1 + T.length + (S.o.unit && T.length ? 1 : 0), w = S.walk;
  if (w === null) return { T, total, words: T.length, unit: S.o.unit, now: null, stage: 'all' };
  const dividing = S.o.unit && T.length > 0 && w > 1 + T.length;
  return { T, total, words: Math.min(w - 1, T.length), unit: dividing, now: w > 1 && !dividing ? T[w - 2] : null, stage: w === 1 ? 'split' : dividing ? 'unit' : 'word' };
}
function stepOnce() {
  if (S.walk === null) { S.walk = 0; S.auto = true; }
  S.walk++; note.editing = false; story.hush();
  if (S.auto) { const v = walk().stage === 'unit' ? 'length' : 'rare'; if (v !== S.view) { S.view = v; viewSeg.set(v, true); } }
  show();
  return S.walk >= walk().total;
}

/* ---------- drawing the page ---------- */
function openNote(id) { S.picked = id; note.editing = false; story.hush(); show(); }
// The question, the notes or a setting changed: search again and show the finished ranking.
function changed() {
  S.ix = buildIndex(S.docs, S.text); S.r = tfidfSearch(S.ix, S.q, S.o); S.best = ranked(S.r.docs); S.walk = null;
  story.hush(); transport.pause(); transport.rearm(); show();
}
function show() {
  const w = walk(), r = S.r, top = S.best[0], keep = new Set(w.T.slice(0, w.words)), whole = S.walk === null || S.walk >= w.total;
  S.open = S.picked !== null && S.docs[S.picked] ? S.picked : top ? top.id : 0;
  // while stepping, the bars hold only the words added so far, and the raw sums until the division
  const list = ranked(r.docs.map(d => { const parts = d.parts.filter(p => keep.has(p.term)).map(p => ({ value: w.unit ? p.value : p.raw, color: COL(p.term) })); return { id: d.id, title: title(d.id), parts, score: parts.reduce((s, p) => s + p.value, 0) }; }));
  rank.set(list.map(x => ({ ...x, text: w.unit ? f3(x.score) : f2(x.score) })), { picked: S.open, empty: S.walk === 1 ? 'No word has been looked up yet.' : r.bag.size ? 'No note uses any of these words.' : 'Type a question above.' });
  rankCard.title(w.unit ? 'the ranking, by cosine' : whole ? 'the ranking, by raw sum' : 'the ranking so far, by raw sum');
  questionChips(ask.chips, S.q, S.ix, { color: COL, note: (t, n) => `in ${plural(n, 'note')} · IDF ${f2(rarity(t))}`, shown: t => w.T.indexOf(t) < w.words, now: w.now });
  drawNote(w); viewFor();
  read.set('best', whole ? (top ? title(top.id) : 'none') : '…'); read.set('score', whole ? (top ? (S.o.unit ? f3 : f2)(top.score) : '0') : '…', true);
  read.set('hits', `${S.best.length} of ${S.ix.N}`); read.set('vocab', String(S.ix.vocab.length));
  runHint.innerHTML = S.walk === null ? 'Start here. The finished ranking is on screen; press <b>step</b> to build it again from nothing, one word at a time.'
    : whole ? 'That was the whole method. Press <b>reset</b> to start over, or try an experiment below.' : 'Press <b>step</b> for the next part, or <b>run</b> to go to the end.';
  story.show(words(w));
}
const heaviest = v => [...v].sort((a, b) => (level(a[1], b[1]) ? (a[0] < b[0] ? -1 : 1) : b[1] - a[1]));
function drawNote(w) {
  const d = S.docs[S.open], v = weigh(S.ix, S.ix.tf[S.open], S.o), top = heaviest(v), max = top.length ? Math.max(top[0][1], 1e-12) : 1;
  note.set({ id: S.open, title: d.title, text: d.text, foot: top.length ? 'The heaviest words of this note. The stronger the gold, the heavier the word.' : 'No words left to weigh.',
    bars: top.slice(0, 4).map(([t, x]) => ({ label: t, value: x, text: f2(x), color: S.r.q.has(t) ? COL(t) : '' })),
    mark: t => {
      const term = S.text.plurals ? singular(t.w) : t.w, x = v.get(term); if (x === undefined || (S.text.stop && STOP.has(t.w))) return null;
      return { back: alpha(theme.c('--gilt'), 0.55 * (x / max) ** 2), color: COL(term), hit: S.r.q.has(term) && w.T.indexOf(term) < w.words, title: `${term}: ${TF[S.o.tf].say(S.ix.tf[S.open].get(term))} × ${f2(rarity(term))} = ${f2(x)}` };
    } });
}
theme.onChange(() => show());

/* ---------- the story: the arithmetic of the step on screen ---------- */
// What one word brings to note `id`: (TF × IDF in the note) × (TF × IDF in the question).
const product = (t, id) => { const say = TF[S.o.tf].say, idf = f3(rarity(t)); return `(${say(S.ix.tf[id].get(t))} × ${idf}) × (${say(S.r.bag.get(t))} × ${idf})`; };
// The whole sum behind the open note's score, one line for each word it shares with the question.
function workings() {
  const d = S.r.docs[S.open], L = d.parts.filter(p => p.raw > 0);
  if (!L.length) return `${esc(title(S.open))} shares no word with the question: 0`;
  const wide = Math.max(4, ...L.map(p => p.term.length));
  return `${'word'.padEnd(wide)}  (TF × IDF in the note) × (TF × IDF in the question)\n${L.map(p => `${esc(p.term)}${' '.repeat(wide - p.term.length)}  ${product(p.term, S.open)} = ${f2(p.raw)}`).join('\n')}\n`
    + (S.o.unit ? `sum ${f2(d.sum)} ÷ (note’s length ${f2(d.norm)} × question’s ${f2(S.r.qNorm)}) = <em>${f3(d.score)}</em>` : `sum <em>${f2(d.sum)}</em>, and that is the score`);
}
const GAIN = {
  count: 'Each note that has it gains its count × IDF, times the question’s count × IDF.',
  log: 'Each note that has it gains (1 + ln of its count) × IDF, times the same for the question.',
  once: 'Each note that has it gains IDF × IDF, however often it says the word.',
};
function words(w) {
  const r = S.r, N = S.ix.N, all = tokens(S.q), dropped = S.text.stop ? all.filter(t => STOP.has(t.w)).length : 0, B = t => `<b>${esc(t)}</b>`, sc = S.o.unit ? f3 : f2;
  if (!all.length) return { step: 'waiting', title: 'Ask something', body: 'Type a question, or press a word in the note.' };
  if (w.stage === 'split') return { step: `step 1 of ${w.total}`, title: 'Split the question into words', body: `${plural(all.length, 'word')} came in. ${dropped ? `${B(dropped)} ${dropped === 1 ? 'is a common word and is' : 'are common words and are'} dropped. ` : ''}${r.missing.length ? `${names(r.missing, 9)} ${r.missing.length === 1 ? 'is in no note, so it' : 'are in no note, so they'} cannot help. ` : ''}${w.T.length ? `That leaves ${names(w.T, 9)} to look up.` : 'Nothing is left to look up.'}`, math: `${all.map(t => esc(t.w)).join('  ')}\n→ ${w.T.map(esc).join('  ') || '(nothing)'}` };
  if (w.stage === 'word') {
    const t = w.now, n = S.ix.df.get(t), f = IDF[S.o.idf].f, idf = f(n, N), [cw, cn] = commonest();
    const who = S.docs.filter(d => S.ix.tf[d.id].has(t)), c = Math.max(...who.map(d => S.ix.tf[d.id].get(t))), most = who.filter(d => S.ix.tf[d.id].get(t) === c).map(d => d.title), one = who.find(d => S.ix.tf[d.id].get(t) === c);
    const sub = S.o.idf === 'smooth' ? `ln((1 + ${N}) ÷ (1 + ${n})) + 1` : S.o.idf === 'plain' ? `ln(${N} ÷ ${n})` : '1';
    const rare = S.o.idf === 'off' ? 'Rarity is switched off, so every word weighs the same.' : n < cn ? `The fewer notes have a word, the more it says about them: ${B(t)} weighs ${f2(idf)}, but "${esc(cw)}", in ${cn} notes, only ${f2(f(cn, N))}.` : `No counted word is in more notes, so this one weighs the least: ${f2(idf)}. A word in a single note weighs ${f2(f(1, N))}.`;
    const lead = who.length === 1 ? `Only ${B(one.title)} uses it, ${times(c)}.` : most.length === who.length ? `${names(most)} use it ${times(c)} each.` : `${names(most)} ${most.length === 1 ? 'uses' : 'use'} it most, ${times(c)}${most.length === 1 ? '' : ' each'}.`;
    return { step: `step ${S.walk} of ${w.total}`, title: `Look up "${esc(t)}": in ${n} of ${N} notes`, body: `${rare} ${GAIN[S.o.tf]} ${lead}`,
      math: `IDF(${esc(t)}) = ${sub} = <em>${f3(idf)}</em>\n${esc(one.title)}: ${product(t, one.id)} = <em>${f2(r.docs[one.id].parts.find(p => p.term === t).raw)}</em>` };
  }
  const top = S.best[0];
  if (w.stage === 'unit' && top) {
    const by = ranked(r.docs.map(d => ({ id: d.id, score: d.sum }))), ahead = by.filter(b => level(b.score, by[0].score)).map(b => b.id), a = top.id, d = r.docs[S.open];
    const root = v => { const h = heaviest(v), rest = h.length - 3; return `√(${h.slice(0, 3).map(x => `${f2(x[1])}²`).join(' + ')}${rest > 0 ? ` + … ${rest} more` : ''})`; };
    const moved = ahead.length > 1 ? `${names(ahead.map(title))} were level; now ${B(title(a))} ${S.best[1] && level(S.best[1].score, top.score) ? 'is among the first' : 'leads'}.` : ahead[0] === a ? `${B(title(a))} was ahead and stays ahead.` : `${B(title(ahead[0]))} was ahead, but it is longer (${f2(r.docs[ahead[0]].norm)} against ${f2(r.docs[a].norm)}), so ${B(title(a))} leads now.`;
    return { step: `step ${S.walk} of ${w.total}`, title: 'Divide by the lengths', body: `A long note collects points just by being long, so each sum is divided by the note’s length and the question’s. ${moved} Length is not a word count here: square every weight, add them up, take the square root.`,
      math: `note      ${root(weigh(S.ix, S.ix.tf[S.open], S.o))} = ${f2(d.norm)}\nquestion  ${root(r.q)} = ${f2(r.qNorm)}\n${esc(title(S.open))}: ${f2(d.sum)} ÷ (${f2(d.norm)} × ${f2(r.qNorm)}) = <em>${f3(d.score)}</em>` };
  }
  if (!top) return r.q.size ? { step: 'no score', title: 'These words are in every note', body: 'With plain IDF such a word weighs nothing, so it cannot tell the notes apart.' }
    : r.bag.size ? { step: 'no match', title: 'No note uses any of these words', body: 'TF-IDF can only match words that are there. Try another way to say it, or press a word in the note.' }
      : { step: 'no match', title: 'Only common words', body: 'Every word in the question was dropped. Untick "drop common words", or ask with a word that means something.' };
  const place = S.best.findIndex(b => b.id === S.open) + 1;
  if (S.open !== top.id) return { step: 'open note', title: `${esc(title(S.open))}: ${place ? `place ${place}` : 'no shared word'}`, body: `The arithmetic for this note is below. The best note is ${B(title(top.id))}, with ${sc(top.score)}.`, math: workings() };
  const shared = top.parts.filter(p => p.value > 0), [p1, p2] = [...shared].sort((a, b) => b.value - a.value), second = S.best[1];
  return { step: 'result', title: `Best match: ${esc(title(top.id))}`, body: `It shares ${names(shared.map(p => p.term), 9)} with the question${p2 && !level(p1.value, p2.value) ? `, and ${B(p1.term)} brings the most: ${Math.round(100 * p1.value / top.score)}% of the score` : ''}. ${!second ? 'No other note has any of the words.' : level(second.score, top.score) ? `${B(title(second.id))} has the same score.` : `Next comes ${B(title(second.id))} with ${sc(second.score)}.`} Press <b>step</b> to see it built up one word at a time.`, math: workings() };
}

/* ---------- start ---------- */
// the numbers in the page's own prose, for the library as it opens
const base = buildIndex(LIBRARY), share = t => { const n = base.df.get(t) || 0; return n ? `${n} of the ${base.N} notes` : 'none of the notes'; }, weight = t => f2(IDF.smooth.f(base.df.get(t), base.N));
fillIn({ water: share('water'), salty: share('salty'), vehicle: share('vehicle'), 'idf-water': weight('water'), 'idf-salty': weight('salty') });
changed();
window.__aie = { S, walk, plot };                    // for the page test
