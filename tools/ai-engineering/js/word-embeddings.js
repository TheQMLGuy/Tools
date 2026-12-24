// Word vectors learned in the page from a text the visitor can edit. The method is in vectors.js (checked against numpy and
// scikit-learn in qa/aie): count the company of every word, weigh it against chance, keep a few numbers per word. Stepping reads one
// sentence at a time and learns everything again from what has been read. Every result named in a sentence is read from the vectors.
import { Plot, Transport, ui, theme, esc, alpha, mix, clamp } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { TOWN } from './town.js';
import { STOP, tokens, singular, markup, level } from './text.js';
import { lines, company, byChance, worth, squeeze, unit, cos, dot, size, degrees, apart, spread, flatten } from './vectors.js';
import { askBox, setChips, stageCard, rankList, storyCard, experiments, make, fillIn, f3, plural, times, names, plotKeys, keyGroup, wordKeys } from './aie.js';

const TEXTS = {
  town: { label: 'a small town', text: TOWN, window: 2, dims: 12, q: 'coffee', tries: ['cat', 'bus', 'king', 'hot', 'king − man + woman'] },
  notes: { label: '54 notes', text: LIBRARY.map(d => d.text).join('\n'), window: 10, dims: 16, q: 'doctor', tries: ['sea', 'moon', 'string', 'virus', 'plane'] },
};
// text: what is read ('own' = edited). walk: null = everything read, a number = that many sentences. other: the word compared with the
// one asked about, or null for the nearest. full: the model of the whole text; now: the model on screen. z, c: how the map is zoomed.
const S = { text: 'town', own: '', q: 'coffee', other: null, walk: null, view: 'map', editing: false, o: { window: 2, dims: 12, how: 'surprise', stop: true }, read: [], full: null, now: null, was: null, z: 1, c: [0, 0], pos: new Map() };
const source = () => (S.text === 'own' ? S.own : TEXTS[S.text].text), B = t => `<b>${esc(t)}</b>`, Q = t => `"${esc(t)}"`, n2 = v => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2).replace('-', '−')), n3 = v => f3(Math.abs(v) < 0.0005 ? 0 : v).replace('-', '−');

/* ---------- the model ---------- */
function learn(read, o, upTo = read.length) {
  const t = company(read, { window: o.window, upTo }), M = worth(t, o.how), { X, k, s } = squeeze(M, t.n, o.dims);
  return { t, M, X, k, s, U: X.map(unit), D: null, P: null, read: read.slice(0, upTo) };
}
const learnText = (text, o = S.o) => learn(lines(text, { stop: o.stop }), o);
/** The flat map. The map of a text half read starts from the places the words have in the finished one, so that it never turns round. */
function mapOf(m, like = null) {
  m.D = apart(m.U); m.P = flatten(m.D, like ? m.t.vocab.map(w => like.P[like.t.at.get(w)]) : spread(m.U), like ? 120 : 300).P;
  return m;
}
const known = (w, m = S.now) => m.t.at.has(w), vec = (w, m = S.now) => m.U[m.t.at.get(w)];
const between = (a, b, m = S.now) => cos(vec(a, m), vec(b, m));
/** Every word with its cosine to a direction, nearest first; words that are level keep the order in which they were met. */
const nearest = (v, m = S.now, not = null) => m.t.vocab.map((w, id) => ({ id, w, score: cos(m.U[id], v) })).filter(x => x.w !== not).sort((a, b) => (level(a.score, b.score) ? a.id - b.id : b.score - a.score));
/** The company a word keeps: [{ w, count, chance, weight }], weightiest first. */
function companyOf(w, m = S.now) {
  const i = m.t.at.get(w); if (i === undefined) return [];
  return m.t.vocab.map((x, j) => ({ w: x, j, count: m.t.C[i * m.t.n + j], chance: byChance(m.t, i, j), weight: m.M[i * m.t.n + j] })).filter(x => x.count).sort((a, b) => (level(a.weight, b.weight) ? b.count - a.count || a.j - b.j : b.weight - a.weight));
}
/** The company two words share, what both weigh most first. */
function shared(a, b, m = S.now) {
  const other = new Map(companyOf(b, m).map(x => [x.w, x])), out = companyOf(a, m).filter(x => x.weight > 0 && other.has(x.w) && other.get(x.w).weight > 0);
  return out.map(x => ({ w: x.w, j: x.j, both: x.weight * other.get(x.w).weight })).sort((p, q) => (level(p.both, q.both) ? p.j - q.j : q.both - p.both)).map(x => x.w);
}
const holds = (s, w) => s.terms.some(t => t.term === w), together = (a, b, m = S.now) => m.read.filter(s => holds(s, a) && holds(s, b)).length;

/** What was typed: words with a sign in front of each, "king − man + woman". */
function asked() {
  const out = [], re = /([+\-−–]?)\s*([\p{L}\p{N}]+(?:['’][\p{L}]+)*)/gu; let m;
  while ((m = re.exec(S.q))) {
    const w = m[2].toLowerCase().replace(/’/g, "'"), term = singular(w), sign = m[1] && m[1] !== '+' ? -1 : 1, met = S.now.t.met.get(term) || 0;
    out.push({ w, term, sign, met, state: known(term) ? 'known' : S.o.stop && STOP.has(w) ? 'common' : met ? 'once' : S.full.t.met.has(term) ? 'later' : 'never' });
  }
  return out;
}
/** The question as a direction. one: the only word asked about, else null; sum: the arrows of length 1 added up. */
function target() {
  const all = asked(), use = all.filter(a => a.state === 'known'), bad = all.filter(a => a.state !== 'known' && a.state !== 'common');
  if (!use.length || (bad.length && use.length + bad.length > 1)) return { all, use, bad, one: null, v: null, list: [], other: null };
  const one = use.length === 1 && use[0].sign === 1 ? use[0].term : null, v = new Array(S.now.k).fill(0);
  use.forEach(a => vec(a.term).forEach((x, i) => { v[i] += a.sign * x; }));
  const list = size(v) > 1e-9 ? nearest(v, S.now, one) : [], first = list[0] ? list[0].w : null;
  return { all, use, bad, one, v, list, len: size(v), first, other: S.other && known(S.other) && S.other !== one ? S.other : first };
}

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'look up a word', value: S.q, placeholder: 'type a word, or a sum: king − man + woman', onInput: v => lookUp(v, true) });
const viewBar = document.querySelector('#view'), viewSeg = ui.seg(viewBar, { options: [['map', 'the map'], ['company', 'the company'], ['angle', 'the angle']], value: S.view, onChange: v => { S.view = v; story.hush(); show(); } });
const zoomRow = ui.row(viewBar);
for (const [label, by, title] of [['−', 1 / 1.6, 'show more of the map'], ['+', 1.6, 'come closer'], ['all', 0, 'the whole map']]) ui.button(zoomRow, { label, title, onClick: () => zoom(by) });
const rankCard = stageCard('#rank', 'nearest words'), rank = rankList(rankCard.body, { max: 7, onPick: w => { S.other = w; story.hush(); show(); } });
const textCard = stageCard('#text', 'the text'), textBody = textCard.body; textBody.className = 'we-text';
const editBtn = ui.button(ui.row(textCard.head), { label: 'edit', onClick: () => { S.editing = !S.editing; show(); } });
const story = storyCard('#story'), side = document.querySelector('#side'), table = document.querySelector('#table'), plotHost = document.querySelector('#plot');
const runCard = ui.card(side, 'Learn');
const transport = new Transport(runCard, { speed: 2.5, onStep: () => { S.walk = (S.walk ?? 0) + 1; S.editing = false; story.hush(); reread(); return S.walk >= S.read.length; }, onReset: () => { S.walk = null; story.hush(); reread(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const dial = ui.slider(runCard, { label: 'sentences read', min: 0, max: 1, step: 1, value: 0, format: v => `${v} of ${S.read.length}`, onInput: v => { S.walk = v; story.hush(); transport.pause(); transport.rearm(); reread(); } });
const textBox = ui.card(side, 'What it reads'), textSeg = ui.seg(textBox, { options: [...Object.entries(TEXTS).map(([k, t]) => [k, t.label]), ['own', 'your own']], value: S.text, exact: true, onChange: useText });
const textHint = textBox.appendChild(make('div', 'lab-field-hint')); textHint.style.minHeight = '32px';
const triesCard = ui.card(side, 'Try this');
const how = ui.card(side, 'How it learns');
const winBox = ui.slider(how, { label: 'company: words on each side', min: 1, max: 10, step: 1, value: S.o.window, format: v => String(v), onInput: v => { S.o.window = v; soon(); } });
const dimBox = ui.slider(how, { label: 'numbers kept for each word', min: 2, max: 30, step: 1, value: S.o.dims, format: v => String(v), onInput: v => { S.o.dims = v; soon(); }, hint: 'With very few, all words begin to look alike.' });
const howSeg = ui.seg(how, { label: 'what a pair is worth', options: [['surprise', 'count against chance'], ['count', 'plain count']], value: S.o.how, onChange: v => { S.o.how = v; soon(); } });
const stopBox = ui.check(how, { label: 'leave out common words (the, is, of)', value: true, onChange: v => { S.o.stop = v; soon(); } });
const read = ui.readout(ui.card(side, 'Right now'), [['known', 'words known'], ['pairs', 'pairs counted'], ['angle', 'the angle'], ['cos', 'its cosine']]);

/** Ask about a word, or a sum of words. */
function lookUp(q, typed = false) { S.q = q; if (!typed) ask.set(q, true); S.other = null; story.hush(); show(); }
function setOptions({ window, dims, how = 'surprise', stop = true }) { S.o = { window, dims, how, stop }; winBox.set(window, true); dimBox.set(dims, true); howSeg.set(how, true); stopBox.set(stop, true); }
function useText(name) {
  if (name === 'own') { S.own ||= source(); S.editing = true; } else { S.editing = false; setOptions(TEXTS[name]); S.q = TEXTS[name].q; ask.set(S.q, true); }
  S.text = name; S.other = null; changed();
}
let later = 0;                                                            // a pause before learning again, when that takes long
function soon() { clearTimeout(later); story.hush(); transport.pause(); if (S.full && S.full.ms > 60) later = setTimeout(changed, 140); else changed(); }

/* ---------- experiments ---------- */
function preset({ text = 'town', own = '', q, other = null, view = 'map' }) {
  clearTimeout(later); setOptions(TEXTS[text === 'own' ? 'town' : text]); S.text = text; textSeg.set(text, true); if (own) S.own = own;
  S.q = q; ask.set(q, true); S.other = other; S.view = view; viewSeg.set(view, true); S.editing = false; S.z = 1; S.c = [0, 0]; changed();
}
const tell = (step, head, body) => story.say({ step, title: head, body, math: workings(target(), true) });
const WUG = ['The wug sleeps on the sofa.', 'Feed the wug in the morning.', 'The wug has soft fur.'], WUG2 = ['The wug stops at the station.', 'She takes the wug to work.', 'The wug is late again.'];
const VERB = ['Train the dog in the garden.', 'Train the horse in the field.', 'Train the cat in the morning.'];
const near = (w, m, k) => nearest(vec(w, m), m, w).slice(0, k), scored = list => { const b = list.map(x => `${B(x.w)} (${f3(x.score)})`); return b.length < 2 ? b.join('') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`; };
experiments(triesCard, [
  { title: 'Teach it a made-up word', text: 'Add three sentences about a "wug".', run: () => {
    preset({ text: 'own', own: [...WUG, TOWN].join('\n'), q: 'wug' }); const T = target(), other = learnText([...WUG2, TOWN].join('\n'));
    tell('a new word', `"wug" lands beside ${Q(T.first)}`, `Three sentences were added to the text it reads. Nobody said what a wug is, but its company puts it nearest to ${scored(T.list.slice(0, 3))}. Press <b>edit</b> and write instead: "${esc(WUG2.join(' '))}" Then the nearest word is ${scored(near('wug', other, 1))}.`);
  } },
  { title: 'Look for opposites', text: 'Which word is nearest to "hot"?', run: () => {
    preset({ q: 'hot', view: 'company' }); const T = target(), both = shared('hot', T.first);
    tell('close is not the same', `Nearest to "hot": ${Q(T.first)}`, `The table shows why: both stand near ${names(both, 5)}. The numbers say which words can take each other’s place in a sentence, not which mean the same. Vectors learned from billions of words do this too, so a search by meaning can bring back the opposite of what was asked.`);
  } },
  { title: 'Use one word in two ways', text: 'Add three sentences where "train" is something you do to a dog.', run: () => {
    preset({ text: 'own', own: [...VERB, TOWN].join('\n'), q: 'train', other: 'feed' }); const m0 = learnText(TOWN), go = (a, b) => `${n3(between(a, b, m0))} to ${n3(between(a, b))}`;
    tell('the method fails', 'One list for two meanings', `Three sentences were added to the text it reads. The program sees one spelling, so "train" has one list of numbers for both uses, somewhere in between: its cosine with ${B('bus')} goes from ${go('train', 'bus')}, with ${B('feed')} from ${go('train', 'feed')}. Language models get round this by working out new numbers for a word in every sentence.`);
  } },
  { title: 'Ask for a word it never read', text: 'Read the 54 notes and look up "plane".', run: () => {
    preset({ text: 'notes', q: 'plane' }); const c = S.now.t.met.get('aeroplane') || 0, d = near('doctor', S.now, 1);
    tell('the method fails', 'No numbers for "plane"', `The notes say "aeroplane" ${times(c)} and "plane" never. A word that was not read has no company, so it has no numbers and no place on the map${c < 2 ? ', and a word read once is left out as well' : ''}. What the notes do repeat, it learns: nearest to "doctor" is ${scored(d)}. Real systems read far more, and cut rare words into pieces they know.`);
  } },
  { title: 'Catch the map out', text: 'Two words that look like neighbours and are not.', run: () => {
    preset({ q: TEXTS.town.q }); const { a, b, flat, real } = mapLie(S.now), right = mapRight(S.now); S.q = a; ask.set(a, true); S.other = b; show();
    tell('the map misleads', `${Q(a)} and ${Q(b)} are not close`, `On the map they stand ${f3(flat)} apart. Between the tips of the real arrows it is ${f3(real)}, and the angle is ${Math.round(degrees(between(a, b)))}°, near a right angle. ${S.now.k} numbers do not fit into two. The map does show the true nearest word for ${right} of the ${S.now.t.n} words, but for distances trust the ranking, which uses all the numbers.`);
  } },
  { title: 'Do sums with words', text: 'The famous one: king − man + woman.', run: () => {
    preset({ q: 'king − man + woman' }); const T = target(), at = w => T.list.find(x => x.w === w).score, before = near('king', S.now, 1)[0], place = T.list.findIndex(x => x.w === 'queen') + 1;
    tell('adding arrows', `Nearest to the sum: ${Q(T.first)}`, `Take the arrow of "king", take away "man" and add "woman". The sum has a cosine of ${f3(at('queen'))} with ${B('queen')}${place > 1 ? `, in place ${place},` : ''} and ${f3(at('king'))} with ${B('king')} itself. It looks like reasoning, but ${B(before.w)} was the nearest word to "king" before any sum, with ${f3(before.score)}. Try "coffee − hot + cold" and judge for yourself.`);
  } },
], { state: S, keep: ['text', 'own', 'q', 'other', 'view', 'o', 'z', 'c', 'walk'], redraw: ({ walk: w }) => {
  clearTimeout(later); setOptions(S.o); textSeg.set(S.text, true); ask.set(S.q, true); viewSeg.set(S.view, true); S.editing = false; changed(); if (w !== null) { S.walk = w; reread(); }
} });
/** The pair the flat map gets most wrong: near on the page, far apart in truth. */
function mapLie(m) {
  let best = null; const n = m.t.n;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const flat = Math.hypot(m.P[i][0] - m.P[j][0], m.P[i][1] - m.P[j][1]), real = m.D[i * n + j]; if (!best || real - flat > best.real - best.flat) best = { a: m.t.vocab[j], b: m.t.vocab[i], flat, real }; }
  return best;
}
/** For how many words the nearest word on the map is also the nearest in truth. */
function mapRight(m) {
  const n = m.t.n; let right = 0;
  for (let i = 0; i < n; i++) { let a = Infinity, at = -1, real = Infinity; for (let j = 0; j < n; j++) if (j !== i) { const d = Math.hypot(m.P[i][0] - m.P[j][0], m.P[i][1] - m.P[j][1]); if (d < a) { a = d; at = j; } real = Math.min(real, m.D[i * n + j]); } if (at >= 0 && m.D[i * n + at] <= real + 1e-9) right++; }
  return right;
}

/* ---------- the pictures ---------- */
const BLUE = () => theme.series(0), ORANGE = () => theme.series(1), GREEN = () => theme.series(2);
const plot = new Plot('#plot', { avoid: true, axes: false, grid: false, equal: true, x: [-1, 1], y: [-1, 1], draw(p) { if (S.now) (S.view === 'angle' ? drawAngle : drawMap)(p); } });
/** The colour of a word: blue if it was asked about, orange if it is the one compared, else nothing. */
const colorOf = (w, T) => { const k = T.use.findIndex(a => a.term === w); return k >= 0 ? (k ? theme.series(k + 1) : BLUE()) : w === T.other ? (T.use.length > 1 ? theme.series(T.use.length + 1) : ORANGE()) : ''; };
let radius = 1, T0 = null;                                                 // the size of the whole map; the question as last shown
function frame() {
  if (S.view === 'angle') { plot.o.x = [-0.5, 1.35]; plot.o.y = [-0.13, 1.14]; return; }
  const r = radius * 1.12 / S.z; plot.o.x = [S.c[0] - r, S.c[0] + r]; plot.o.y = [S.c[1] - r, S.c[1] + r];
}
function zoom(by) { if (!by) { S.z = 1; S.c = [0, 0]; } else { S.z = clamp(S.z * by, 1, 12); if (S.z === 1) S.c = [0, 0]; else if (by > 1 && S.z / by < 1.01 && T0 && T0.use[0]) S.c = S.pos.get(T0.use[0].term).slice(); } frame(); plot.request(); }
/** Names for as many words as fit, the important ones first: [{ w, x, y, r, must, size, weight, color }]. The rest stay dots until the map is closer;
    a `shy` name also gives way to dots. */
function label(p, items) {
  const g = p.g, box = [], R = p.rect, over = (x, y, w, h, b) => Math.max(0, Math.min(x + w, b[0] + b[2]) - Math.max(x, b[0])) * Math.max(0, Math.min(y + h, b[1] + b[3]) - Math.max(y, b[1]));
  const spot = items.map(it => { const q = p.px(it.x, it.y), r = it.r - 0.5; return [q[0] - r, q[1] - r, 2 * r, 2 * r]; });         // no name on another word's dot if there is a free side
  for (const it of items) {
    const q = p.px(it.x, it.y); if (q[0] < R.L || q[0] > R.L + R.W || q[1] < R.T || q[1] > R.T + R.H) continue;
    const z = it.size || 12.5; g.font = `${it.weight || 600} ${z}px ${theme.c('--font-sans')}`; const w = g.measureText(it.w).width + 6, h = z + 5, d = it.r + 4;
    const spots = [[d, -h / 2], [-d - w, -h / 2], [-w / 2, -d - h + 2], [-w / 2, d - 2], [d - 3, -h - 1], [d - 3, 1], [-d - w + 3, -h - 1], [-d - w + 3, 1], ...(it.must ? [[d, h / 2 + 2], [d, -1.5 * h - 2], [-d - w, h / 2 + 2], [-d - w, -1.5 * h - 2], [d, 1.5 * h + 2], [d, -2.5 * h - 2]] : [])];
    let best = null;
    for (const [dx, dy] of spots) {
      const x = q[0] + dx, y = q[1] + dy; if (x < R.L + 2 || x + w > R.L + R.W - 2 || y < R.T + 2 || y + h > R.T + R.H - 2) continue;
      let name = 0, dot = 0; for (const b of box) name += over(x, y, w, h, b); for (const b of spot) dot += over(x, y, w, h, b); const hit = 20 * name + dot;
      if (!best || hit < best.hit) best = { hit, name, x, y }; if (!hit) break;
    }
    if (!best || (best.name > 0 && !it.must) || (best.hit > 0 && it.shy)) continue;
    box.push([best.x, best.y, w, h]); g.textAlign = 'left'; g.textBaseline = 'middle';
    if (it.must) { g.fillStyle = alpha(theme.c('--plot-ground'), 0.82); g.fillRect(best.x, best.y, w, h); }
    g.fillStyle = it.color || theme.c('--ink'); g.fillText(it.w, best.x + 3, best.y + h / 2);
  }
}
const placed = w => S.pos.get(w) || [0, 0];
function drawMap(p) {
  const T = T0, m = S.now, muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt');
  if (!T || !m.t.n) { p.text(S.c[0], S.c[1], 'no word has been met twice yet', { align: 'center', color: muted }); return; }
  const c = T.v ? m.U.map(u => Math.max(0, cos(u, T.v))) : m.U.map(() => 0), top = T.list.slice(0, 6).map(x => x.w);
  if (T.one) for (const w of [...top, ...(T.other && !top.includes(T.other) ? [T.other] : [])]) { const a = placed(T.one), b = placed(w), k = between(T.one, w); if (k > 0.3 || w === T.other) p.line(a[0], a[1], b[0], b[1], { color: w === T.other ? ORANGE() : gilt, width: w === T.other ? 2 : 1.25, alpha: w === T.other ? 0.9 : 0.25 + 0.5 * k * k }); }
  const items = m.t.vocab.map((w, i) => { const own = colorOf(w, T), [x, y] = placed(w); return { w, x, y, r: own ? 8 : 3.5 + 2.5 * c[i], own, c: c[i], must: !!own || top.slice(0, 3).includes(w), rank: own ? 9 : c[i] > 0.3 ? 2 + c[i] : m.t.met.get(w) / 1e3 }; }).sort((a, b) => a.rank - b.rank);
  for (const it of items) p.dot(it.x, it.y, { r: it.r, color: it.own || mix(faint, gilt, it.c ** 1.5), ring: !!it.own || it.c > 0.5, ringColor: it.own ? theme.c('--ink') : theme.c('--plot-ground') });
  label(p, items.reverse().map(it => ({ ...it, size: it.own ? 14 : 12.5, weight: it.own ? 760 : it.c > 0.5 ? 680 : 560, color: it.own || it.c > 0.5 ? theme.c('--ink') : muted })));
}
function drawAngle(p) {
  const T = T0, m = S.now, muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt'), at = (d, r = 1) => [r * Math.cos(d * Math.PI / 180), r * Math.sin(d * Math.PI / 180)];
  const arc = (r, a, b, o) => { const pts = []; for (let i = 0; i <= 60; i++) pts.push(at(a + (b - a) * i / 60, r)); p.path(pts, o); };
  if (!T || !T.v || !T.list.length) { p.text(0.42, 0.5, T && T.all.length ? 'nothing to compare: no numbers for this word' : 'type a word to see its angles', { align: 'center', color: muted }); return; }
  arc(1, 0, 120, { color: faint, width: 1.25 }); p.line(-0.5, 0, 1.2, 0, { color: faint, width: 1 }); p.line(0, 0, 0, 1, { color: faint, width: 1, dash: [3, 4] }); ['a right angle:', 'cosine 0, nothing', 'in common'].forEach((t, i) => p.text(0, 0.62, t, { dx: -8, dy: 16 * i, size: 11.5, color: muted, align: 'right' }));
  const it = T.list.map(x => ({ w: x.w, c: x.score, d: degrees(x.score) })), o = it.find(x => x.w === T.other), top = it.slice(0, 5);
  for (const x of it.slice().reverse()) { const [a, b] = at(x.d); if (x !== o) p.dot(a, b, { r: 3.5 + 2 * Math.max(0, x.c), color: mix(faint, gilt, Math.max(0, x.c) ** 1.5), ring: false }); }
  const name = T.one || 'the sum', [ox, oy] = at(o.d);
  p.line(0, 0, o.c, 0, { color: gilt, width: 7, alpha: 0.75 }); p.line(ox, oy, ox, 0, { color: gilt, width: 1.5, dash: [4, 4] });
  p.arrow(0, 0, 1, 0, { color: BLUE(), width: 3 }); p.arrow(0, 0, ox, oy, { color: colorOf(o.w, T) || ORANGE(), width: 3 });
  if (o.d > 1.5) { arc(0.3, 0, o.d, { color: theme.c('--ink'), width: 1.5 }); }
  const mid = at(o.d / 2, 0.36); p.text(mid[0], mid[1], `${Math.round(o.d)}°`, { size: 14, weight: 720, dy: o.d < 25 ? -14 : 0, align: 'left' });
  p.text(o.c / 2, 0, `cosine ${n3(o.c)}: the shadow of ${Q(o.w)} on ${T.one ? Q(name) : name}`.replace(/&#39;/g, "'"), { dy: 16, size: 12.5, color: theme.c('--gilt-ink'), align: o.c > 0.25 ? 'center' : 'left' });
  label(p, [{ w: name, x: 1, y: 0, r: 7, must: true, size: 14, weight: 760 }, { w: o.w, x: ox, y: oy, r: 7, must: true, size: 14, weight: 760 }, ...top.filter(x => x !== o).map(x => ({ w: x.w, x: at(x.d)[0], y: at(x.d)[1], r: 5, must: true })), ...it.filter(x => x !== o && !top.includes(x)).map(x => ({ w: x.w, x: at(x.d)[0], y: at(x.d)[1], r: 4, color: muted, weight: 540, shy: true }))]);
}
// the pointer: words can be pressed on the map, the map can be dragged when it is zoomed in, and the second arrow follows the pointer
const spotAt = at => { if (!T0) return null; const q = plot.px(at.x, at.y); let best = null, far = 20; for (const w of S.now.t.vocab) { const a = plot.px(...placed(w)), d = Math.hypot(a[0] - q[0], a[1] - q[1]); if (d < far) { far = d; best = w; } } return best; };
const byAngle = at => { const d = Math.atan2(Math.max(at.y, 0), at.x) * 180 / Math.PI; return T0.list.reduce((a, b) => (Math.abs(degrees(b.score) - d) < Math.abs(degrees(a.score) - d) ? b : a)).w; };
plot.on('move', at => {
  if (S.view === 'angle' || (held && held.moved)) return plot.tip(null);
  const w = spotAt(at); plotHost.classList.toggle('is-pointer', !!w); if (!w) return plot.tip(null);
  const c = T0.one && T0.one !== w ? `\ncosine with "${T0.one}" ${n3(between(T0.one, w))}` : ''; plot.tip(`${w}\nmet ${times(S.now.t.met.get(w))}${c}`, ...placed(w));
});
plot.on('leave', () => plot.tip(null));
plot.on('click', at => { if (S.view === 'angle') return; const w = spotAt(at); if (w) lookUp(w); });
let held = null; const point = e => { const b = plot.canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
const turn = e => { const w = T0 && T0.list.length ? byAngle(plot.world(...point(e))) : null; if (w && w !== T0.other) { S.other = w; story.hush(); show(); } };
plot.canvas.addEventListener('pointerdown', e => { held = { at: point(e), c: S.c.slice(), moved: false }; if (S.view === 'angle') turn(e); });
plot.canvas.addEventListener('pointermove', e => {
  if (!held) return; const q = point(e); if (Math.hypot(q[0] - held.at[0], q[1] - held.at[1]) > 4) held.moved = true;
  if (S.view === 'angle') turn(e); else if (held.moved && S.z > 1) { const lim = radius; S.c = [clamp(held.c[0] - (q[0] - held.at[0]) / plot.sx, -lim, lim), clamp(held.c[1] + (q[1] - held.at[1]) / plot.sy, -lim, lim)]; frame(); plot.request(); }
});
for (const t of ['pointerup', 'pointercancel']) plot.canvas.addEventListener(t, () => { held = null; });
// and the keyboard: the words of the map, the second arrow, the counts of the table, the words of the text
plotKeys(plot, { label: 'the words on the map', items: () => (T0 && S.view === 'map' ? S.now.t.vocab : []), spot: w => plot.px(...placed(w)), press: w => lookUp(w), start: () => (T0.one ? S.now.t.vocab.indexOf(T0.one) : 0) });
plotKeys(plot, { label: 'the angle between two words', turn: (dx, dy) => { const by = [...T0.list].sort((a, b) => b.score - a.score), i = by.findIndex(x => x.w === T0.other), n = by[clamp(i + (dx || -dy), 0, by.length - 1)]; if (n && n.w !== T0.other) { S.other = n.w; story.hush(); show(); } },
  spot: () => { const x = T0 && S.view === 'angle' && T0.other && T0.list.find(y => y.w === T0.other); if (!x) return null; const a = degrees(x.score) * Math.PI / 180; return plot.px(0.9 * Math.cos(a), 0.9 * Math.sin(a)); }, name: () => { const x = T0.list.find(y => y.w === T0.other); return x ? `${T0.other}, ${Math.round(degrees(x.score))} degrees` : ''; } });

/** Move the words from where they are to where the new map puts them; a new word starts where it belongs. */
let glide = 0; const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
function moveTo(m) {
  const to = new Map(m.t.vocab.map((w, i) => [w, m.P[i]])), from = new Map([...to].map(([w, p]) => [w, S.pos.get(w) || p])), t0 = performance.now(); cancelAnimationFrame(glide);
  radius = Math.max(0.6, ...S.full.P.map(p => Math.hypot(...p)));
  const go = now => { const u = still ? 1 : clamp((now - t0) / 320, 0, 1), e = u * (2 - u); S.pos = new Map([...to].map(([w, p]) => { const f = from.get(w); return [w, [f[0] + (p[0] - f[0]) * e, f[1] + (p[1] - f[1]) * e]]; })); plot.request(); if (u < 1) glide = requestAnimationFrame(go); };
  S.pos = from; go(t0);
}

/* ---------- the company, as a table ---------- */
function drawTable(T) {
  const m = S.now; let words = T.one ? [T.one, ...(T.other ? [T.other] : []), ...T.list.map(x => x.w).filter(w => w !== T.other)] : T.use.map(a => a.term).concat(T.list.map(x => x.w).filter(w => !T.use.some(a => a.term === w)));
  words = [...new Set(words)].slice(0, 5); table.style.setProperty('--n', Math.max(1, words.length));
  if (!words.length) { table.innerHTML = '<span></span><span>no word to show</span>'; return; }
  const own = new Map(words.map(w => [w, new Map(companyOf(w).map(x => [x.w, x]))])), first = words.slice(0, 2), sum = new Map();
  for (const w of first) for (const [x, v] of own.get(w)) sum.set(x, (sum.get(x) || 0) + v.weight + 1e-3 * v.count + (first.every(f => own.get(f).has(x)) ? 100 : 0));
  const rows = [...sum].sort((a, b) => (level(a[1], b[1]) ? 0 : b[1] - a[1])).map(x => x[0]), show = rows.slice(0, 10), big = Math.max(1e-9, ...words.flatMap(w => show.map(r => (own.get(w).get(r) || { weight: 0 }).weight)));
  table.innerHTML = `<span class="is-side" title="how often each word stands near the word at the top">near</span>${words.map(w => `<button type="button" data-w="${esc(w)}" style="--c:${colorOf(w, T) || 'transparent'}">${esc(w)}</button>`).join('')}`
    + show.map(r => `<span class="is-side">${esc(r)}</span>${words.map(w => { const x = own.get(w).get(r); return x ? `<span class="is-cell" style="--b:${alpha(theme.c('--gilt'), 0.08 + 0.6 * x.weight / big)}" title="${esc(r)} near ${esc(w)}: ${times(x.count)}, by chance ${n2(x.chance)}, weight ${n2(x.weight)}">${x.count}</span>` : '<span class="is-cell is-none">·</span>'; }).join('')}`).join('')
    + (T.one ? `<span class="is-side">cosine</span>${words.map(w => `<span class="is-cos">${w === T.one ? '1' : n2(between(T.one, w))}</span>`).join('')}` : '');
}
table.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) lookUp(b.dataset.w); });
keyGroup(table, { label: 'how often the words stand together', items: () => [...table.querySelectorAll('.is-cell[title]')], name: e => e.title, press: () => {}, free: true, read: true });

/* ---------- the text ---------- */
/** A sentence with its words pressable; mark(term, k) gives a class and a colour to the k-th counted word. */
function sentence(s, cls = '', mark = () => null) {
  const at = new Map(s.terms.map((t, k) => [t.from - s.from, { term: t.term, k }]));
  return `<div class="we-s${cls}">${markup(s.text, tokens(s.text), (t, safe) => { const x = at.get(t.from), m = x && mark(x.term, x.k); return `<span class="aie-w${m ? ' ' + m.cls : ''}" data-w="${esc(singular(t.w))}"${m && m.c ? ` style="--c:${m.c}"` : ''}>${safe}</span>`; })}</div>`;
}
/** Which words of a sentence stand near `w`, as places in s.terms (words without numbers leave no gap). */
function around(s, w) {
  const row = s.terms.map((t, k) => ({ t: t.term, k })).filter(x => known(x.t)), out = new Set();
  row.forEach((x, a) => { if (x.t === w) for (let b = Math.max(0, a - S.o.window); b <= Math.min(row.length - 1, a + S.o.window); b++) if (b !== a) out.add(row[b].k); });
  return out;
}
function drawText(T) {
  editBtn.textContent = S.editing ? 'done' : 'edit';
  if (S.editing) {
    textCard.title('the text it reads: change it'); if (textBody.querySelector('textarea')) return;
    textBody.innerHTML = ''; textBody.classList.remove('is-two'); const t = make('textarea', 'aie-edit'); t.value = source(); t.maxLength = 12000; t.setAttribute('aria-label', 'the text the program reads'); textBody.appendChild(t);
    t.addEventListener('input', () => { S.own = t.value; if (S.text !== 'own') { S.text = 'own'; textSeg.set('own', true); } soon(); }); t.focus({ preventScroll: true }); t.setSelectionRange(0, 0); return;
  }
  const mine = T.use.length ? T.use.map(a => a.term) : T.all.filter(a => a.state !== 'never').map(a => a.term), both = T.one && T.other ? new Set(shared(T.one, T.other)) : new Set(), tint = w => colorOf(w, T) || BLUE();
  if (S.walk !== null && S.walk < S.read.length) {
    const now = S.walk - 1; textCard.title(S.walk ? `reading sentence ${S.walk} of ${S.read.length}` : 'nothing read yet'); const from = clamp(now - 2, 0, Math.max(0, S.read.length - 7));
    textBody.classList.remove('is-two'); textBody.innerHTML = S.read.slice(from, from + 7).map((s, k) => sentence(s, from + k === now ? ' is-now' : from + k > now ? ' is-later' : '', w => (mine.includes(w) || w === T.other ? { cls: 'is-me', c: tint(w) } : null))).join(''); textBody.scrollTop = 0; return;
  }
  const show = [...new Set([...mine, ...(T.one && T.other ? [T.other] : [])])].slice(0, 4); textCard.title(show.length ? 'where the words stand' : 'the text it reads');
  textBody.classList.toggle('is-two', show.length === 2);
  textBody.innerHTML = show.length ? show.map(w => { const at = S.now.read.filter(s => holds(s, w)); return `<div><div class="we-who" style="--c:${tint(w)}"><i></i>${esc(w)}, in ${plural(at.length, 'sentence')}</div>` + at.map(s => { const a = around(s, w); return sentence(s, '', (x, k) => (x === w ? { cls: 'is-me', c: tint(w) } : a.has(k) ? { cls: both.has(x) ? 'is-both' : 'is-one' } : null)); }).join('') + '</div>'; }).join('') : S.now.read.slice(0, 60).map(s => sentence(s)).join('');
  textBody.scrollTop = 0;
}
textBody.addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) lookUp(b.dataset.w); });
wordKeys(textBody, 'the words of the text');

/* ---------- drawing the page ---------- */
/** The text or a setting changed: learn from all of it and show the result. */
function changed() {
  clearTimeout(later); const t0 = performance.now(); S.read = lines(source(), { stop: S.o.stop }); S.walk = null; S.full = mapOf(learn(S.read, S.o)); S.full.ms = performance.now() - t0;
  story.hush(); transport.pause(); transport.rearm(); dial.input.max = Math.max(1, S.read.length); reread();
}
/** Learn from the sentences read so far. */
function reread() {
  const at = S.walk === null ? S.read.length : S.walk, whole = at >= S.read.length;
  S.was = S.walk > 0 ? learn(S.read, S.o, at - 1) : null; S.now = whole ? S.full : mapOf(learn(S.read, S.o, at), S.full);
  moveTo(S.now); dial.set(at, true); show();
}
function show() {
  const T = T0 = target(), m = S.now, whole = S.walk === null;
  rank.set(T.list.map(x => ({ id: x.w, title: x.w, score: x.score, text: n3(x.score), parts: [{ value: Math.max(0, x.score), color: colorOf(x.w, T) || theme.c('--gilt') }] })), { picked: T.other, top: 1, empty: !T.all.length ? 'Type a word above.' : T.v ? 'No other word is known yet.' : 'No numbers for this word, so nothing to compare.' });
  rankCard.title(T.one ? `nearest to ${T.one}, by cosine` : T.v ? 'nearest to the sum, by cosine' : 'nearest words');
  chips(T); drawText(T); plotHost.hidden = S.view === 'company'; table.hidden = S.view !== 'company'; zoomRow.style.visibility = S.view === 'map' ? '' : 'hidden'; if (S.view === 'company') drawTable(T);
  plot.host.classList.toggle('is-pointer', S.view === 'angle'); frame(); plot.request();
  read.set('known', String(m.t.n)); read.set('pairs', String(m.t.total / 2)); const c = T.v && T.other ? T.list.find(x => x.w === T.other).score : null; read.set('angle', c === null ? '—' : Math.round(degrees(c)) + '°', true); read.set('cos', c === null ? '—' : n3(c), true);
  runHint.innerHTML = whole ? 'Start here. The whole text has been read; press <b>step</b> to begin again and read one sentence at a time.' : S.walk >= S.read.length ? 'That was the whole text. Press <b>reset</b>, or try an experiment below.' : 'Press <b>step</b> for the next sentence, or <b>run</b> to go on reading.';
  textHint.textContent = `${plural(S.read.length, 'sentence')}, ${plural(S.full.t.n, 'word')} met twice or more.${S.text === 'town' ? ' Coffee and tea never meet in them.' : S.text === 'own' ? ' Press edit under the map to change it.' : ''}`;
  story.show(words(T));
}
function chips(T) {
  const say = { common: ['off', ''], once: ['unknown', 'met once: too little'], later: ['unknown', 'not met yet'], never: ['unknown', 'never read'] };
  setChips(ask.chips, T.all.map(a => ({ text: (T.all.length > 1 ? (a.sign < 0 ? '− ' : '+ ') : '') + a.term, color: a.state === 'known' ? colorOf(a.term, T) : '', note: a.state === 'known' ? `met ${times(a.met)}` : say[a.state][1], state: a.state === 'known' ? '' : say[a.state][0] })));
  const more = (TEXTS[S.text] || TEXTS.town).tries.filter(w => w !== S.q && (S.text !== 'own' || tokens(w).every(t => S.full.t.met.has(t.w)))); if (!more.length) return;
  const lead = make('span', 'we-or'); lead.textContent = T.all.length ? 'or try' : 'try'; ask.chips.appendChild(lead);
  for (const w of more) { const b = make('button', 'aie-chip'); b.type = 'button'; b.textContent = w; b.addEventListener('click', () => lookUp(w)); ask.chips.appendChild(b); }
}
theme.onChange(() => S.now && show());

/* ---------- the story: the arithmetic behind the picture ---------- */
const phone = matchMedia('(max-width: 640px)'), firstNumbers = v => { const n = phone.matches ? 2 : 4; return `(${v.slice(0, n).map(n2).join(', ')}${v.length > n ? ', …' : ''})`; };
/** short: only the last lines, for a story that needs the room. */
function workings(T, short = false) {
  if (!T.v || !T.other) return '';
  const m = S.now, o = T.other, pad = (w, n) => esc(w) + ' '.repeat(Math.max(0, n - w.length));
  if (!T.one) {                                                            // the sum: its cosine is made of the cosines of its parts
    const row = w => `${pad(w + ':', wide)} (${T.use.map((a, i) => `${a.sign < 0 ? (i ? '− ' : '−') : i ? '+ ' : ''}${n3(between(a.term, w))}`).join(' ')}) ÷ ${f3(T.len)} = <em>${n3(T.list.find(x => x.w === w).score)}</em>`, show = [...new Set([T.first, o, ...T.use.filter(a => a.sign > 0).map(a => a.term)])].slice(0, 3), wide = Math.max(...show.map(w => w.length)) + 1;
    return `cosine of a word with ${T.use.map((a, i) => (a.sign < 0 ? '− ' : i ? '+ ' : '') + esc(a.term)).join(' ')},\neach arrow at length 1, their sum ${f3(T.len)} long:\n${show.map(row).join('\n')}`;
  }
  if (S.view === 'company') {
    const L = companyOf(T.one).slice(0, short ? 2 : 4), w = Math.max(...L.map(x => x.w.length)); if (!L.length) return '';
    return S.o.how === 'count' ? `near ${esc(T.one)}: how often\n${L.map(x => `${pad(x.w, w)}  ${x.count}`).join('\n')}` : `near ${esc(T.one)}: ln(counted ÷ by chance)\n${L.map(x => `${pad(x.w, w)}  ${x.weight ? `ln(${x.count} ÷ ${n3(x.chance)}) = <em>${n3(x.weight)}</em>` : `${x.count} against ${n3(x.chance)}: no more than chance, <em>0</em>`}`).join('\n')}`;
  }
  const a = m.X[m.t.at.get(T.one)], b = m.X[m.t.at.get(o)], w = Math.max(T.one.length, o.length), c = between(T.one, o);
  const end = `cosine: ${n3(dot(a, b))} ÷ (${f3(size(a))} × ${f3(size(b))}) = <em>${n3(c)}</em>\nangle:  ${Math.round(degrees(c))}°, from ${plural(m.k, 'number')} for each word`;
  return short ? end : `${pad(T.one, w)}  ${firstNumbers(a)}  length ${f3(size(a))}\n${pad(o, w)}  ${firstNumbers(b)}  length ${f3(size(b))}\nmultiplied in pairs and added: ${n3(dot(a, b))}\n${end}`;
}
/** What two words have to do with each other, in a sentence or two. */
function relation(a, b) {
  const n = together(a, b), both = shared(a, b), c = between(a, b), way = c > 0.85 ? 'almost the same way' : c > 0.6 ? 'much the same way' : c > 0.3 ? 'partly the same way' : 'quite different ways';
  const meet = n ? `They stand in the same sentence ${times(n)}` : 'They never stand in the same sentence';
  if (both.length) return `${meet}${n ? ', and' : ', but'} both keep company with ${names(both, 5)}. Their lists of numbers point ${way === 'quite different ways' ? `in ${way} all the same, because the rest of their company differs` : way}.`;
  return `${meet}, and no word that counts stands near both. ${c > 0.3 ? `It is the squeeze to ${plural(S.now.k, 'number')} that brings them this close: their companions are alike.` : 'Their lists of numbers point in quite different ways.'}`;
}
function missing(T) {
  const x = T.bad[0]; if (!x) return { step: 'no numbers', title: 'Only common words', body: 'These words are left out, because they stand near everything. Untick "leave out common words", or ask for another word.' };
  if (x.state === 'later') return { title: `${Q(x.term)} has not come up yet`, body: 'A word gets its numbers when it has been met twice.' };
  if (x.state === 'once') return { step: 'no numbers', title: `${Q(x.term)} was met only once`, body: `One meeting is too little to learn from, so the word has no numbers and no place on the map. Press <b>edit</b> and write another sentence with it.` };
  return { step: 'no numbers', title: `${Q(x.term)} was never read`, body: `A word that is not in the text has no company, so there is nothing to learn from. Press <b>edit</b> and write two sentences with it, then see where it lands.` };
}
function words(T) {
  const m = S.now, N = S.read.length;
  if (!N) return { step: 'waiting', title: 'Nothing to read', body: 'Press <b>edit</b> and write a few sentences, or choose another text.' };
  if (S.walk !== null) return reading(T);
  if (!T.all.length) return { step: 'waiting', title: 'Look up a word', body: 'Type a word, press one on the map, or press one in the text.' };
  if (!T.v) return missing(T);
  if (!T.other) return { step: 'result', title: 'Nothing to compare it with', body: 'The text has only one word that was met twice.' };
  if (!T.one) return { step: 'a sum of arrows', title: `Nearest to the sum: ${Q(T.first)}`, body: `Every word is an arrow, and arrows can be added and taken away. The words of the sum stay in the ranking, because they are often the nearest themselves.`, math: workings(T) };
  const c = between(T.one, T.other), best = T.other === T.first;
  if (S.view === 'company') return { step: 'the company', title: `Who stands near ${Q(T.one)} and ${Q(T.other)}`, body: `Each column is a word, each row a word found near it. ${relation(T.one, T.other)} The stronger the gold, the more a count beats chance.`, math: workings(T) };
  if (S.view === 'angle') return { step: 'the angle', title: `${Q(T.one)} and ${Q(T.other)}: ${Math.round(degrees(c))}°`, body: `Each word stands at its true angle to ${Q(T.one)}: two arrows always lie in one flat plane, however many numbers they have. Drag round the arc to walk from the nearest word to the farthest. The gold bar is the <b>cosine</b>, the shadow of one arrow on the other.`, math: workings(T) };
  return { step: best ? 'result' : 'comparing', title: best ? `Nearest to ${Q(T.one)}: ${Q(T.other)}` : `${Q(T.one)} and ${Q(T.other)}: cosine ${n3(c)}`, body: `${relation(T.one, T.other)}${best ? ' Nobody told the program what either word means. Press <b>step</b> to watch it learn, one sentence at a time.' : ` The nearest word to ${Q(T.one)} is ${B(T.first)}, with ${n3(T.list[0].score)}.`}`, math: workings(T) };
}
/** A step of the reading: what the new sentence added, and what it changed for the word asked about. */
function reading(T) {
  const N = S.read.length, m = S.now, s = S.read[S.walk - 1], done = S.walk >= N;
  if (!s) return { step: `0 of ${N} read`, title: 'Nothing read yet', body: 'The program knows no word at all. Press <b>step</b> to give it the first sentence.' };
  const terms = [...new Set(s.terms.map(t => t.term))], fresh = m.t.vocab.filter(w => !S.was.t.at.has(w)), once = terms.filter(w => m.t.met.get(w) === 1), seen = new Map(), row = s.terms.map(t => t.term).filter(w => known(w));
  row.forEach((a, i) => row.slice(i + 1, i + 1 + S.o.window).forEach(b => seen.set(a + ' + ' + b, (seen.get(a + ' + ' + b) || 0) + 1)));
  let me = '';
  if (T.one) {
    const before = S.was.t.at.has(T.one) ? nearest(vec(T.one, S.was), S.was, T.one)[0] : null, now = T.list[0];
    me = !now ? '' : before && before.w !== now.w ? ` That changes what is nearest to ${Q(T.one)}: it was ${B(before.w)}, now it is ${B(now.w)} with ${n3(now.score)}.` : ` Nearest to ${Q(T.one)} ${before ? 'is still' : 'is'} ${B(now.w)}, with ${n3(now.score)}${before && !level(before.score, now.score) ? ` (before: ${n3(before.score)})` : ''}.`;
  } else if (T.bad.length) me = ` ${Q(T.bad[0].term)} has been met ${T.bad[0].met ? times(T.bad[0].met) : 'not at all'} so far${T.bad[0].met ? ', and it takes two meetings' : ''}.`;
  const pairs = [...seen.keys()], body = `${fresh.length ? `${names(fresh, 5)} ${fresh.length === 1 ? 'has' : 'have'} now been met twice, so ${fresh.length === 1 ? 'it gets its' : 'they get their'} numbers; the company of the first meeting counts too. ` : ''}${once.length ? `${names(once, 4)} ${once.length === 1 ? 'is' : 'are'} new and must wait for a second meeting. ` : ''}${!fresh.length && !once.length ? 'Every word in it is known; their counts go up. ' : ''}${me}`.trim();
  return { step: `sentence ${S.walk} of ${N}`, title: Q(s.text.length > 90 ? s.text.slice(0, 88) + '…' : s.text), body: done ? `${body} The whole text has been read.` : body,
    math: `pairs here: ${pairs.length ? pairs.slice(0, 3).map(esc).join(', ') + (pairs.length > 3 ? `, … ${pairs.length - 3} more` : '') : 'none yet'}\ntable: ${m.t.n} × ${m.t.n} words, ${plural(m.t.total / 2, 'pair')}${T.one && T.other ? `\n${workings({ ...T, other: T.first }, true)}` : ''}` };
}

/* ---------- start ---------- */
changed();
{ // the numbers in the page's own prose, for the text as it opens
  const x = companyOf('coffee', S.full).find(x => x.w === 'hot'); fillIn({ count: times(x.count), chance: n2(x.chance), weight: n2(x.weight), words: S.full.t.n });
}
window.__aie = { S, plot, target, between, near, learnText, mapLie, mapRight };        // for the page test
