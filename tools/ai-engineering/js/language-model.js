// A language model that only counts, trained in the page on a story the visitor can change. The maths is in ngram.js (checked against
// nltk.lm in qa/aie). Every step lets chance pick one word from the guesses on screen, with a seeded number, so that a text can be written
// again. Every number named in a sentence is read from the counts, the draw or the test, never assumed.
import { Plot, Transport, ui, theme, rng, esc } from '../../../lab/lab.js';
import { LIBRARY } from './library.js';
import { HARBOUR } from './harbour.js';
import { OTHER, read, wordsOf, split, learn, lookUp, guesses, drawNext, write, test, copied, spell, isMark, ends } from './ngram.js';
import { askBox, stageCard, rankList, storyCard, experiments, make, f3, plural, times, names, fillIn, plotKeys, wordKeys } from './aie.js';

const NOTES = [...LIBRARY.filter((d, i) => i % 6 !== 5), ...LIBRARY.filter((d, i) => i % 6 === 5)].map(d => d.text).join('\n');       // the last note of each topic at the end
const TEXTS = { harbour: { label: 'a harbour', text: HARBOUR, start: 'The dog' }, notes: { label: '54 notes', text: NOTES, start: 'The sea' } };
// text: what it learned from ('own' = typed). start: what the visitor wrote, out: what was added since [{ w, p, lo, hi, u, pressed }].
// memory: how many words it looks back; how: what it does about beginnings it never saw. view: the panel; exam: which text is being read
// there; word: the word pressed in it. last: the word added last, whose story is told until something else is touched.
const S = { text: 'harbour', own: '', start: 'The dog', out: [], memory: 1, how: 'counts', view: 'where', exam: 'fresh', word: null, last: null, seed: 1, editing: false, best: null };
const LONG = 60, COPY = 8, WRITERS = 26;                                  // words written in one go; a run this long counts as copied; words of the three writers
const source = () => (S.text === 'own' ? S.own : TEXTS[S.text].text), B = t => `<b>${esc(t)}</b>`, N = n => n.toLocaleString('en-US'), some = (n, w) => plural(n, w).replace(String(n), N(n));
const tidy = v => Number(v.toPrecision(10)), pc = p => { const v = tidy(100 * p); return p === 0 ? '0%' : v < 0.01 ? '<0.01%' : (v < 1 ? v.toFixed(2) : v.toFixed(1)) + '%'; };
const between = v => (v === Infinity ? '∞' : tidy(v) < 99.95 ? tidy(v).toFixed(1) : N(Math.round(v))), share = v => `${Math.round(tidy(100 * v))}%`;
const MARKS = { '.': 'full stop', ',': 'comma', '?': 'question mark', '!': 'exclamation mark', ':': 'colon', ';': 'semicolon' };
const faceOf = w => MARKS[w] ?? K().M.face.get(w) ?? w, Q = w => B(`“${faceOf(w)}”`), quote = ws => (ws.length === 1 ? `“${faceOf(ws[0])}”` : `“${ws.map(w => (isMark(w) ? w : faceOf(w))).join(' ').replace(/ (?=[.,!?;:])/g, '')}”`);
const memo = k => (k === 0 ? 'no memory' : plural(k, 'word')), COL = k => theme.series([2, 0, 1, 6][k]);                                      // a length of memory has the same colour everywhere
const SKIN = { own: () => theme.series(5), fresh: () => theme.series(4) };

/* ---------- what was learned, and how well each memory does: worked out once for each text ---------- */
const known = {};
function K() {
  if (S.text !== 'own' && known[S.text]) return known[S.text]; if (S.text === 'own' && known.own?.text === S.own) return known.own;
  const [a, b] = split(source()), M = learn(a); return known[S.text] = { text: source(), M, own: M.words, fresh: wordsOf(b), rest: b, scores: {} };
}
/** scores()[k] = { own, fresh }: the test with k words of memory, on the text it read and on the text kept aside. */
const scores = (how = S.how, k = K()) => k.scores[how] ??= [0, 1, 2, 3].map(m => ({ own: test(k.M, k.own, m, how), fresh: test(k.M, k.fresh, m, how) }));
const soFar = () => [...wordsOf(S.start), ...S.out.map(g => g.w)];

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'begin with', value: S.start, placeholder: 'type a few words', onInput: v => { S.start = v; S.out = []; touched(); show(); } });
const paper = ask.chips; paper.className = 'lm-paper';
const guessCard = stageCard('#guess', 'its guesses for the next word'), guessList = rankList(guessCard.body, { max: 7, onPick: id => { const g = S.list.find(g => g.w !== OTHER && K().M.id.get(g.w) === id); if (g) press(g); } }), who = guessCard.body.appendChild(make('div', 'lm-who'));
const panelCard = stageCard('#panel', ''), panel = panelCard.body; panel.className = 'lm-panel'; panelCard.head.firstChild.remove();
const viewSeg = ui.seg(panelCard.head, { options: [['where', 'where it stood'], ['writers', 'three writers'], ['exam', 'the test']], value: S.view, onChange: v => { S.view = v; S.editing = false; touched(); show(); } });
const editBtn = ui.button(ui.row(panelCard.head), { label: 'edit', onClick: () => { S.editing = !S.editing; touched(); show(); } });
const examHost = panelCard.head.appendChild(make('div')), examSeg = ui.seg(examHost, { options: [['fresh', 'new text'], ['own', 'its own text']], value: S.exam, onChange: v => { S.exam = v; touched(); show(); } });
const againBtn = ui.button(editBtn.parentNode, { label: 'again', title: 'other random numbers', onClick: () => { S.seed++; dice = rng(S.seed); touched(); show(); } });
const story = storyCard('#story'), side = document.querySelector('#side');
const runCard = ui.card(side, 'Write');
const transport = new Transport(runCard, { speed: 3, onStep: stepOnce, onReset: () => { S.out = []; S.seed++; dice = rng(S.seed); touched(); show(); } });
const runHint = runCard.appendChild(make('div', 'lab-field-hint')); runHint.style.minHeight = '48px';
const memSeg = ui.seg(ui.card(side, 'Words it looks back'), { options: [[0, 'none'], [1, 'one'], [2, 'two'], [3, 'three']], value: S.memory, onChange: v => { S.memory = v; touched(); show(); } });
const howCard = ui.card(side, 'When it never saw this before'), HOWS = { counts: ['it is stuck', 'It only believes what it has seen.'], one: ['add one', 'Every word gets one count more than it had.'], shorter: ['look back less', 'It also asks a shorter memory, down to none.'] };
const howSeg = ui.seg(howCard, { options: Object.entries(HOWS).map(([k, h]) => [k, h[0]]), value: S.how, onChange: v => { S.how = v; touched(); show(); } }), howHint = howCard.appendChild(make('div', 'lab-field-hint'));
const textCard = ui.card(side, 'What it reads'), textSeg = ui.seg(textCard, { options: [...Object.entries(TEXTS).map(([k, t]) => [k, t.label]), ['own', 'your own']], value: S.text, exact: true, onChange: v => pickText(v) }), textHint = textCard.appendChild(make('div', 'lab-field-hint'));
let dice = rng(S.seed), later = 0;
/** Something was changed by hand: an experiment's words and the story of the last draw no longer fit. */
function touched() { S.last = null; S.word = null; story.hush(); transport.pause(); transport.rearm(); }
function pickText(v) {
  if (v === 'own') { S.own ||= source(); S.editing = true; S.view = 'where'; viewSeg.set('where', true); } else { S.editing = false; if (!wordsOf(S.start).length || S.text !== v) begin(TEXTS[v].start); }
  S.text = v; textSeg.set(v, true); touched(); show();
}
function begin(text) { S.start = text; ask.set(text, true); S.out = []; dice = rng(S.seed); }

/* ---------- experiments ---------- */
function preset({ text = 'harbour', start = TEXTS[text].start, memory = 1, how = 'counts', view = 'where', exam = 'fresh', words = 0, seed = 1 }) {
  Object.assign(S, { text, memory, how, view, exam, seed, editing: false }); textSeg.set(text, true); memSeg.set(memory, true); howSeg.set(how, true); viewSeg.set(view, true); begin(start); touched();
  if (words) S.out = write(K().M, soFar(), words, memory, how, dice); show();
}
const tell = (step, title, body, math) => { story.say({ step, title, body, math: math ?? workings() }); };
const seen = (...ws) => K().M.after.get(ws.join(' '))?.n ?? 0, blank = r => r.zero;
experiments(ui.card(side, 'Try this'), [
  { title: 'Take its memory away', text: 'Let it write without looking at what stands before.', run: () => {
    preset({ memory: 0, words: 30 }); const k = K(), n = S.out.filter(g => g.w === 'the').length;
    tell('no memory', 'The right words in no order', `It knows only how common each word is, and draws ${plural(30, 'word')} as if from a bag. “the” is ${N(k.M.after.get('').next.get('the'))} of the ${N(k.M.words.length)} words in the story, so it wrote it ${times(n)}. Nothing fits, because no word depends on the one before. Press <b>one</b> under “Words it looks back”, then <b>run</b>.`);
  } },
  { title: 'Watch three of them write', text: 'The same beginning with one, two and three words of memory.', run: () => {
    preset({ start: 'The old man', memory: 3, view: 'writers', seed: 12 }); const W = writers(), c = W[2].longest, part = copiedShare();
    tell('three writers', 'It reads better and better, because it copies', `With one word of memory every step fits the last word, and the sentence wanders off. With three it reads well, and the colour tells why: <b>${plural(c, 'word')}</b> in a row stand just like that in the story. It is not writing, it is reciting. Press <b>again</b> for other texts.`,
      `copied words in 60 such texts\n${part.map((p, i) => `${['one word ', 'two words', 'three    '][i]}  ${p === part[2] ? `<em>${share(p)}</em>` : share(p)}`).join('\n')}`);
  } },
  { title: 'Say something new', text: 'Begin with "A brown cat".', run: () => {
    preset({ start: 'A brown cat', memory: 2 }); const r = scores()[2].fresh, k = K();
    tell('the method fails', 'It has nothing to say', `It read ${Q('brown')} ${times(seen('brown'))} and ${Q('cat')} ${times(seen('cat'))}, but never one after the other. Nothing was counted, so no word gets a chance. That happens all the time: in the last fifth of the story, which it was not shown, it gives <b>${r.zero} of ${k.fresh.length}</b> words no chance at all. Press the next experiment for the repair.`);
  } },
  { title: 'Let it look back less', text: '"A brown cat" again, but now it may forget a word.', run: () => {
    preset({ start: 'A brown cat', memory: 2, how: 'shorter' }); const L = S.L, was = scores('counts')[2].fresh, r = scores()[2].fresh;
    tell('the repair', `It drops ${'“brown”'} and asks “cat”`, `After ${Q('cat')} it has ${plural(L.levels[0].n, 'place')} to go by. It never quite trusts a count: the more different words have followed, the more of the chance it hands down to a shorter memory. So no word is impossible, and on new text it now hesitates between <b>${between(r.pp)}</b> words. Before, it had no number, for ${was.zero} words had no chance.`);
  } },
  { title: 'Add one to every count', text: 'The simplest repair, and what is wrong with it.', run: () => {
    preset({ memory: 2, how: 'one' }); const L = S.L, k = K(), never = S.list.filter(g => !g.count), lost = never.reduce((s, g) => s + g.p, 0), r = scores()[2].fresh, s = scores('shorter')[2].fresh;
    tell('a poor repair', `${share(lost)} for words it never saw there`, `Now every word may follow, as if it had been seen once more. But ${quote(L.ctx)} was seen only ${times(L.n)}, and there are ${N(k.M.V + 1)} words to give something to, so nearly all it learned is washed out. On new text it hesitates between <b>${between(r.pp)}</b> words; looking back less, between ${between(s.pp)}.`);
  } },
  { title: 'Give it an exam it has seen', text: 'Three words of memory, tested on its own story.', run: () => {
    preset({ memory: 3, how: 'shorter', view: 'exam', exam: 'own' }); const s = scores(), two = s[2].fresh.pp, three = s[3].fresh.pp, sure = r => share(r.ps.filter(p => p >= 0.5).length / r.ps.length);
    tell('learned by heart', `${between(s[3].own.pp)} words on its own story, ${between(three)} on a new one`, `It has read this before: ${sure(s[3].own)} of the words got more than half of the chance. Press <b>new text</b> above: there it is ${sure(s[3].fresh)}. ${three > two ? `The third word of memory even does harm there (with two it is ${between(two)}): it only helps to remember.` : ''} Marks on a text the model has read say nothing.`);
  } },
  { title: 'Let it read 54 notes', text: 'Many subjects, and few words that come back.', run: () => {
    preset({ text: 'notes', how: 'shorter' }); const k = K(), once = [...k.M.after.get('').next.values()].filter(n => n === 1).length, r = scores()[1].fresh, h = known.harbour ? scores('shorter', known.harbour)[1].fresh : null;
    tell('the 54 notes', `${N(k.M.V)} different words, ${N(once)} of them read once`, `The story of the harbour says few things often. These notes say many things once, and from one meeting there is little to learn. On notes it has not read it hesitates between <b>${between(r.pp)}</b> words${h ? `, on the rest of the harbour story between ${between(h.pp)}` : ''}. That is why large models are given trillions of words.`);
  } },
], { state: S, keep: ['text', 'own', 'start', 'out', 'memory', 'how', 'view', 'exam', 'seed', 'word', 'last'], redraw: was => {
  textSeg.set(S.text, true); memSeg.set(S.memory, true); howSeg.set(S.how, true); viewSeg.set(S.view, true); examSeg.set(S.exam, true); ask.set(S.start, true);
  dice = rng(S.seed); for (const g of S.out) if (!g.pressed) dice();                     // the next word is drawn with the number that was due
  S.editing = false; touched(); S.word = was.word; S.last = was.last; show();
} });
/* on a phone the buttons that make it write stand under the guesses, not under everything */
side.prepend(runCard.parentNode);
const now = ui.readout(ui.card(side, 'Right now'), [['read', 'words it read'], ['kinds', 'different words'], ['copy', 'longest copy'], ['fresh', 'hesitates, new text']]);

/* ---------- the curve: how unsure it is with each length of memory ---------- */
const lg = v => Math.log10(v), TICKS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
const curve = new Plot('#curve', { avoid: true, x: [-0.35, 3.35], y: [-0.08, 2], pad: [30, 14, 42, 48], yTicks: false, grid: false, title: 'words it hesitates between', xLabel: 'words it looks back', draw(p) { if (S.L) drawCurve(p); } });
function drawCurve(p) {
  const s = scores(), ink = theme.c('--ink'), top = p.view.y[1];
  p.rect2(S.memory - 0.32, p.view.y[0], S.memory + 0.32, top, { fill: theme.c('--gilt-wash'), color: null });
  for (const t of TICKS) if (lg(t) < top) p.line(p.view.x[0], lg(t), p.view.x[1], lg(t), { color: theme.c('--plot-grid'), width: 1 });
  const rows = ['own', ...(K().fresh.length ? ['fresh'] : [])], at = (k, m) => { const v = s[m][k].pp; return v === Infinity ? top - 0.42 : lg(Math.max(1, v)); };
  for (const k of rows) { const pts = [0, 1, 2, 3].map(m => [m, at(k, m)]), fine = s.every(x => x[k].pp < Infinity); p.path(pts, { color: SKIN[k](), width: 2.25, dash: fine ? null : [2, 6] }); }
  for (const k of rows) for (let m = 0; m < 4; m++) p.dot(m, at(k, m), { r: 5.5, color: SKIN[k](), ringColor: ink, fill: s[m][k].pp < Infinity, width: 2.5 });
  const over = m => rows.length < 2 || at('fresh', m) >= at('own', m);
  for (const k of rows) for (let m = 0; m < 4; m++) { const v = s[m][k].pp, up = (k === 'fresh') === over(m); p.text(m, at(k, m), between(v), { dx: 0, dy: up ? -14 : 15, align: 'center', size: 12.5, mono: true, color: ink, bg: true }); }
}
ui.legend('#curve', [['its own text', SKIN.own, 'dot'], ['new text', SKIN.fresh, 'dot']]).classList.add('lm-legend');
const column = at => Math.max(0, Math.min(3, Math.round(at.x)));
curve.on('move', at => { const m = column(at), s = scores()[m], say = r => (r.pp === Infinity ? `no number: ${plural(blank(r), 'word')} had no chance` : between(r.pp)); curve.tip(`${memo(m)}\nits own text: ${say(s.own)}${K().fresh.length ? `\nnew text: ${say(s.fresh)}` : ''}`, m, at.y); });
curve.on('leave', () => curve.tip(null)); curve.on('click', at => memSeg.set(column(at)));
curve.draggable(() => [{ x: S.memory, y: 0.5 * (curve.view.y[0] + curve.view.y[1]) }], { radius: 34, onDrag(pt, i, at) { curve.tip(null); if (column(at) !== S.memory) memSeg.set(column(at)); }, onTap() {} });
plotKeys(curve, { label: 'the curve: words it looks back', turn: (dx, dy) => { const m = Math.max(0, Math.min(3, S.memory + (dx || dy))); if (m !== S.memory) memSeg.set(m); }, spot: () => [curve.px(S.memory, 0)[0], curve.h / 2, 12], name: () => plural(S.memory, 'word') + ' back' });

/* ---------- writing ---------- */
function press(g) { S.word = null; story.hush(); transport.pause(); S.out.push({ ...g, pressed: true, L: S.L }); S.last = S.out[S.out.length - 1]; transport.rearm(); show(); }
function stepOnce() {
  story.hush(); S.word = null; const g = drawNext(K().M, soFar(), S.memory, S.how, dice);
  if (g) { g.L = S.L; g.list = S.list; S.out.push(g); S.last = g; } else S.last = null;
  show(); return !g || S.L.silent || S.out.length % LONG === 0;
}
/** The same beginning written on with one, two and three words of memory, from the same random numbers. */
function writers() {
  const M = K().M, start = wordsOf(S.start); return [1, 2, 3].map(m => { const out = write(M, start, WRITERS, m, S.how, rng(1000 + S.seed)).map(g => g.w), all = [...start, ...out], run = copied(M, all); return { m, all, run, longest: Math.max(0, ...run), stuck: out.length < WRITERS }; });
}

/** The share of words that stand in a copied run, over 60 texts for each memory. */
function copiedShare() {
  const M = K().M, start = wordsOf(S.start); return [1, 2, 3].map(m => { let c = 0, n = 0; for (let k = 0; k < 60; k++) { const run = copied(M, [...start, ...write(M, start, WRITERS, m, S.how, rng(5000 + k)).map(g => g.w)]); c += run.filter(x => x >= COPY).length; n += run.length; } return c / n; });
}

/* ---------- drawing the page ---------- */
/** The experiments stand far down the side: bring the stage, or on a phone the story, back into view. */
const put = (el, html) => { if (el.was !== html) { el.was = html; el.innerHTML = html; } };                         // a panel is written only when it changed
function show() {
  const k = K(), M = k.M, all = soFar(), L = S.L = lookUp(M, all, S.memory, S.how), list = S.list = guesses(M, L), MAX = 7;
  drawPaper(L);
  // the guesses, each bar cut by who gave what; all that do not fit stand in one row
  const cols = [...L.levels.map(l => COL(l.k)), theme.c('--ink-faint')], one = w => ({ id: M.id.get(w.w), title: faceOf(w.w), text: pc(w.p), parts: w.parts.map((v, i) => ({ value: v, color: cols[i] })) });
  const few = list.length > MAX ? list.slice(0, MAX - 1) : list.filter(g => g.w !== OTHER), rest = list.slice(few.length), sum = i => rest.reduce((s, g) => s + g.parts[i], 0), p = rest.reduce((s, g) => s + g.p, 0);
  const rows = few.map(one); if (rest.length) rows.push({ id: -1, title: `${N(rest.length)} ${rest.length === 1 ? 'other' : 'others'}`, text: pc(p), parts: cols.map((c, i) => ({ value: sum(i), color: c })) });
  const truth = S.word === null ? null : (S.exam === 'own' ? k.own : k.fresh)[S.word];
  guessList.set(rows, { picked: truth !== null && M.id.has(truth) ? M.id.get(truth) : null, top: Math.max(...few.map(g => g.p), p, 1e-9), empty: M.V ? `Nothing: it never saw ${quote(L.ctx)}, so it is stuck.` : 'Give it a text to read.' });
  const many = L.levels.length > 1, key = L.levels.map(l => [COL(l.k), many ? memo(l.k) : l.k ? `after ${esc(quote(l.ctx))}` : 'how common it is', l.share]); if (L.flat) key.push(['var(--ink-faint)', S.how === 'one' ? 'the ones added' : 'evenly', L.flat]);
  put(who, list.length ? key.map(([c, t, v]) => `<span><i style="--c:${c}"></i>${t}${key.length > 1 ? ` ${v < 0.01 ? '<1%' : share(v)}` : ''}</span>`).join('').replace(/ <1%/g, ' &lt;1%') : '');
  // the panel
  editBtn.textContent = S.editing ? 'done' : 'edit'; editBtn.style.display = S.view === 'where' ? '' : 'none'; againBtn.style.display = S.view === 'writers' ? '' : 'none'; examHost.style.display = S.view === 'exam' ? '' : 'none'; examSeg.set(S.exam, true);
  if (S.editing) editor(); else if (S.view === 'where') drawWhere(L); else if (S.view === 'writers') drawWriters(); else drawExam();
  const pps = scores().flatMap(s => [s.own.pp, s.fresh.pp]).filter(v => v > 0); curve.o.pad[0] = innerWidth > 640 ? 30 : 48;
  curve.setView({ x: [-0.35, 3.35], y: [-0.3, lg(Math.max(10, ...pps.filter(v => v < Infinity))) + (pps.includes(Infinity) ? 0.75 : 0.42)] });
  const s = scores()[S.memory], run = copied(M, all);
  now.set('read', N(M.words.length)); now.set('kinds', N(M.V)); now.set('copy', plural(Math.max(0, ...run), 'word')); now.set('fresh', !k.fresh.length ? '—' : s.fresh.pp === Infinity ? 'no number' : plural(0, 'word').replace('0', between(s.fresh.pp)), true);
  howHint.textContent = HOWS[S.how][1]; textHint.textContent = k.fresh.length ? `It reads ${N(M.words.length)} words. The last ${N(k.fresh.length)} are kept aside as a new text.` : `It reads ${some(M.words.length, 'word')}. Too few sentences to keep any aside.`;
  runHint.innerHTML = !M.V ? 'It has read nothing yet.' : L.silent ? 'It is stuck. Change the beginning, or let it <b>look back less</b>.' : !S.out.length ? 'Start here. Press <b>step</b> and chance picks the next word from its guesses, or <b>run</b> and it keeps writing.' : S.out.length % LONG === 0 ? `${S.out.length} words written. Press <b>step</b> to go on, or <b>reset</b> for another text.` : 'Press <b>step</b> for the next word. After <b>reset</b> chance falls differently.';
  story.show(words(L, list));
}
theme.onChange(() => { panel.was = null; S.examKey = null; show(); });

/** The line being written, with a box round the words the program can see. */
function drawPaper(L) {
  const t = read(S.start), its = spell(K().M, soFar()).slice(t.length), n = L.ctx.length, mine = Math.max(0, n - its.length), cut = its.length - Math.min(n, its.length), from = mine ? t[t.length - mine].from : S.start.length;
  const see = (mine ? esc(S.start.slice(from).trimEnd()) : '') + (cut < its.length ? `<span class="is-its">${esc(its.slice(cut).join('').replace(mine ? /^$/ : /^ /, ''))}</span>` : '');
  const lead = !mine && cut < its.length && its[cut].startsWith(' ') ? ' ' : '';
  put(paper, esc(mine ? S.start.slice(0, from) : S.start.trimEnd()) + (cut > 0 ? `<span class="is-its">${esc(its.slice(0, cut).join(''))}</span>` : '') + lead + (n ? `<span class="lm-see" style="--c:${COL(n)}">${see}</span>` : '') + `<span class="lm-gap">${L.silent ? 'stuck' : '?'}</span>`);
  paper.scrollTop = paper.scrollHeight;
}
/** Every place where the words in the box stand in the text it read, one under the other, the likeliest next word first. Four blocks of plain
    text and not one element for every word: pages with many small elements are slow where a screen reader is listening. */
function drawWhere(L) {
  const M = K().M, l = L.how === 'shorter' ? L.levels[0] : L.levels[0] || null, ctx = l ? l.ctx : L.ctx, never = L.ctx.length && !L.n;
  if (!M.V) return put(panel, '<p class="aie-empty">Press edit and type a text.</p>');
  if (!ctx.length || !l) return put(panel, `<p class="lm-title">${never ? `${B(quote(L.ctx))} never stands in the text it read.` : 'Without a memory it does not look at what stands before.'}</p><p class="aie-empty">${never ? (l ? `${L.ctx.length > 1 ? 'Not even its last word does. ' : ''}All that is left is how common each word is.` : 'So there is nothing to count.') : `It only knows how common each word is. The first words of its text: ${esc(M.toks.length ? M.text.slice(0, M.toks[Math.min(M.toks.length, 30) - 1].to).replace(/\s+/g, ' ') : '')} …`}</p>`);
  const rank = new Map([...l.next].sort((a, b) => b[1] - a[1] || M.id.get(a[0]) - M.id.get(b[0])).map(([w], i) => [w, i])), spots = M.places.get(ctx.join(' ')).slice().sort((a, b) => rank.get(M.words[a]) - rank.get(M.words[b]) || a - b), shown = spots.slice(0, 40);
  const flat = (a, b) => M.text.slice(Math.max(0, a), b).replace(/\s+/g, ' '), T = M.toks, first = shown.filter(i => rank.get(M.words[i]) === 0).length;
  const left = shown.map(i => flat(T[i - ctx.length].from - 60, T[i - ctx.length].from).trimEnd()), mid = shown.map(i => flat(T[i - ctx.length].from, T[i - 1].to)), next = shown.map(i => T[i].seen), right = shown.map(i => flat(T[i].to, T[i].to + 60));
  put(panel, `<p class="lm-title">${never ? `${B(quote(L.ctx))} never stands there. ` : ''}${B(quote(ctx))} stands ${times(l.n)} in the text it read, most often before ${Q([...rank.keys()][0])}.${spots.length > shown.length ? ` The first ${shown.length}:` : ''}</p><div class="lm-lines" style="--rows:${first}"><div><pre>${esc(left.join('\n'))}</pre></div><pre class="is-ctx">${esc(mid.join('\n'))}</pre><pre class="is-next">${esc(next.join('\n'))}</pre><pre>${esc(right.join('\n'))}</pre></div>`);
}
function drawWriters() {
  const W = writers(), M = K().M;
  put(panel, W.map(w => { const t = spell(M, w.all); let html = '', on = false; w.all.forEach((_, i) => { const c = w.run[i] >= COPY; if (c !== on) { html += c ? `${t[i].startsWith(' ') ? ' ' : ''}<u>` : '</u>'; on = c; html += esc(c ? t[i].trimStart() : t[i]); } else html += esc(t[i]); }); if (on) html += '</u>';
    return `<button type="button" class="lm-writer" data-m="${w.m}" aria-pressed="${w.m === S.memory}" style="--c:${COL(w.m)}"><small>${memo(w.m)} of memory · longest copy ${plural(w.longest, 'word')}</small><span>${html || '…'}${w.stuck ? ' … stuck' : ' …'}</span></button>`; }).join(''));
}
panel.addEventListener('click', e => { const w = e.target.closest('.lm-writer'), t = e.target.closest('.lm-exam span'); if (w) memSeg.set(+w.dataset.m); else if (t) lookAt(+t.dataset.i); });
wordKeys(panel, 'the words of the text it is tested on', '.lm-exam span');

/* ---------- a text read word by word ---------- */
const GRADE = p => (p === 0 ? 'is-none' : p < 0.02 ? 'is-3' : p < 0.1 ? 'is-2' : p < 0.5 ? 'is-1' : '');
const examWords = () => { const k = K(); return S.exam === 'own' ? k.own.slice(0, 200) : k.fresh.slice(0, 400); };
function drawExam() {
  const k = K(), words = examWords(), key = `${S.text} ${S.exam} ${words.length} ${words[0]}`, r = scores()[S.memory][S.exam];
  if (S.examKey !== key || !panel.querySelector('.lm-exam')) {                    // the words are written once; after that only their colours change
    S.examKey = key; const t = spell(k.M, words); panel.was = null;
    panel.innerHTML = `<div class="lm-key">chance it gave the word: <i>over half</i><i class="is-1">over 10%</i><i class="is-2">over 2%</i><i class="is-3">less</i><i class="is-none">none</i></div>${words.length ? `<div class="lm-exam">${t.map((x, i) => `${x.startsWith(' ') ? ' ' : ''}<span data-i="${i}">${esc(x.trimStart())}</span>`).join('')}${(S.exam === 'own' ? k.own : k.fresh).length > words.length ? ' …' : ''}</div>` : '<p class="aie-empty">The text is too short to keep a part of it aside. Write more than one sentence, or try 54 notes.</p>'}`;
  }
  panel.querySelectorAll('.lm-exam span').forEach((e, i) => { const c = (GRADE(r.ps[i]) + (i === S.word ? ' is-on' : '')).trim(); if (e.className !== c) { e.className = c; e.title = pc(r.ps[i]); } });
}
/** A word of the exam was pressed: put the words before it in the line above, and compare the guesses with what came. */
function lookAt(i) {
  const words = S.exam === 'own' ? K().own : K().fresh, from = Math.max(0, i - 8); touched(); S.out = []; S.start = spell(K().M, words.slice(from, i), !from || ends(words[from - 1])).join('').trimStart(); ask.set(S.start, true); S.word = i; show();
}
function editor() {
  if (panel.querySelector('textarea')) return; panel.innerHTML = ''; panel.was = null; S.examKey = null; const t = make('textarea', 'aie-edit'); t.value = source(); t.maxLength = 20000; t.setAttribute('aria-label', 'the text it reads');
  t.addEventListener('input', () => { S.text = 'own'; S.own = t.value; textSeg.set('own', true); clearTimeout(later); later = setTimeout(() => { touched(); show(); }, 160); }); panel.appendChild(t); t.focus({ preventScroll: true });
}

/* ---------- the story ---------- */
/** The arithmetic behind the best guess, or behind the word w. */
function workings(L = S.L, list = S.list, w = null) {
  const M = K().M, pad = (t, n) => t + ' '.repeat(Math.max(0, n - t.length)), cut = t => (t.length > 21 ? '…' + t.slice(-20) : t); if (!list.length) return '';
  if (L.how === 'counts') { const top = w ? [list.find(g => g.w === w)] : list.slice(0, 3), wide = Math.max(...top.map(g => faceOf(g.w).length)); return top.map(g => `${pad(esc(faceOf(g.w)), wide)}  ${g.count} ÷ ${L.n} = ${g === top[0] ? `<em>${f3(g.p)}</em>` : f3(g.p)}`).join('\n'); }
  const g = w ? list.find(x => x.w === w) : list[0], name = faceOf(g.w);
  if (L.how === 'one') { const none = list.filter(x => !x.count), z = 1 / (L.n + M.V + 1), wide = Math.max(name.length, 9); return `${pad(esc(name), wide)}  (${g.count} + 1) ÷ (${L.n} + ${M.V + 1}) = <em>${f3(g.p)}</em>${none.length ? `\n${pad('never seen', wide)}  (0 + 1) ÷ (${L.n} + ${M.V + 1}) = ${f3(z)}\n${none.length} of these words together: ${f3(none.length * z)}` : ''}`; }
  const rows = L.levels.map(l => [l.k ? `after ${quote(l.ctx)}` : 'how common it is', f3(l.share), f3((l.next.get(g.w) || 0) / l.n), l.share * (l.next.get(g.w) || 0) / l.n]), wide = Math.max(...rows.map(r => cut(r[0]).length), 14);
  return `${pad(esc(quote([g.w])), wide)}  weight  chance\n${rows.map(r => `${pad(esc(cut(r[0])), wide)}  ${r[1]} × ${r[2]} = ${f3(r[3])}`).join('\n')}\n${pad('evenly', wide)}  ${f3(L.flat)} ÷ ${M.V + 1} = ${f3(L.flat / (M.V + 1))}\n${pad('together', wide)}  <em>${f3(g.p)}</em>`;
}
/** The guesses end to end as a strip, and the number that was drawn. */
function strip(g) {
  let lo = 0, html = '', other = 0; const cell = (w, p, hit) => { html += `<i class="${hit ? 'is-hit' : ''}" style="flex:${p.toFixed(5)} 1 0" title="${esc(w ? faceOf(w) : 'the others')}">${p > 0.055 ? esc(w ? faceOf(w) : '…') : ''}</i>`; };
  g.list.forEach((x, i) => { const hit = x.w === g.w; if (i < 9 || hit) { if (other) cell('', other, false); other = 0; cell(x.w, x.p, hit); } else other += x.p; lo += x.p; }); if (other) cell('', other, false);
  return `<div class="lm-strip">${html}<b style="left:${(100 * g.u).toFixed(2)}%"></b></div>`;
}
function words(L, list) {
  const k = K(), M = k.M, s = scores()[S.memory], ctx = quote(L.ctx), top = list[0];
  if (!M.V) return { step: 'waiting', title: 'Nothing to learn from', body: 'Press <b>edit</b> and type a text, or choose one on the right.' };
  if (S.word !== null) {                                                       // a word of the exam
    const w = (S.exam === 'own' ? k.own : k.fresh)[S.word], p = s[S.exam].ps[S.word], first = top && top.w === w;
    return { step: S.exam === 'own' ? 'its own text' : 'a new text', title: `The text goes on with “${esc(faceOf(w))}”`, body: `${p ? `It gave that word a chance of <b>${pc(p)}</b>, as if it hesitated between ${between(1 / p)} words. ${first ? 'It was its first guess.' : `Its first guess was ${Q(top.w)}, ${pc(top.p)}.`}` : `It gave that word <b>no chance</b>. ${M.id.has(w) ? (L.n ? `After ${B(ctx)} it had only seen ${names(list.map(g => faceOf(g.w)), 4)}.` : `It had never seen ${B(ctx)}.`) : 'It had never seen the word.'} One such word, and there is no perplexity to be worked out.`}`, math: p && M.id.has(w) ? workings(L, list, w) : '' };
  }
  if (S.last) {
    const g = S.last, was = g.L, before = was.ctx.length ? `after ${B(quote(was.ctx))}` : 'without looking back';
    if (g.pressed) return { step: 'you chose', title: `“${esc(faceOf(g.w))}”`, body: `It had given this word a chance of <b>${pc(g.p)}</b> ${before}. ${L.silent ? `Now it should go on after ${B(ctx)}, and that never stood in its text. It is stuck.` : `Now ${L.ctx.length ? `${B(ctx)} is all it can see` : 'it guesses again'}, and its first guess is ${Q(top.w)}. Press another, or press <b>step</b> and let chance choose.`}`, math: workings() };
    const at = f3(g.u), rank = g.list.findIndex(x => x.w === g.w) + 1;
    return { step: `word ${S.out.length}`, title: `Chance picks “${esc(faceOf(g.w))}”`, body: `Lay its guesses end to end, each as long as its chance, and draw a number between 0 and 1. It came out as <b>${at}</b>.${strip(g)}That is ${g.list.length === 1 ? 'its only guess' : rank === 1 ? 'its first guess' : rank === g.list.length ? 'its last guess' : `guess number ${rank} of ${g.list.length}`}, ${before}.${L.silent ? ` Now it is stuck: ${B(ctx)} never stood in its text with a word after it.` : ''}`, math: `${esc(faceOf(g.w))}  ${f3(g.lo)} + ${f3(g.p)} = ${f3(g.hi)}\ndrawn  ${at}, between ${f3(g.lo)} and ${f3(g.hi)}` };
  }
  if (S.view === 'writers' && !S.editing) {
    const W = writers(), w = W[Math.max(0, S.memory - 1)], best = W.reduce((a, b) => (b.longest > a.longest ? b : a));
    return { step: 'three writers', title: 'The same beginning, three memories', body: `Each draws from the same random numbers. The colour marks ${COPY} words or more in a row that stand like that in the text it read. The longest copy here is ${plural(best.longest, 'word')}, with ${plural(best.m, 'word')} of memory. ${S.how === 'counts' ? '' : 'They may also use words that never stood there, and it shows. '}Press one to give the program that memory, or <b>again</b> for other texts.` };
  }
  if (S.view === 'exam' && !S.editing) {
    const r = s[S.exam], n = r.ps.length, sure = r.ps.filter(p => p >= 0.5).length, own = S.exam === 'own'; if (!n) return { step: 'waiting', title: 'No new text', body: 'The text is too short to keep a part of it aside.' };
    return { step: own ? 'its own text' : 'a new text', title: r.zero ? `No number: ${plural(r.zero, 'word')} had no chance` : `It hesitates between ${between(r.pp)} words`, body: `${own ? 'This is what it learned from.' : `This is the end of the text, ${plural(n, 'word')} it was not shown.`} It guesses each word from ${S.memory ? `the ${S.memory === 1 ? 'one' : S.memory} before it` : 'nothing at all'}, then sees what came. ${sure ? `${sure === n ? 'All' : sure} of the ${N(n)} had more than half of the chance. ` : ''}${r.zero ? `But it gave ${share(r.zero / n)} of the words no chance at all, and then no average can be taken.${S.how === 'counts' ? ' Let it <b>look back less</b> when it is stuck.' : ''}` : 'Dark words surprised it.'} Press a word to see what it expected there.`, math: r.zero ? '' : `${N(n)} words, average of ln(1 ÷ chance): ${f3(Math.log(r.pp))}\ne to the power of ${f3(Math.log(r.pp))} is <em>${between(r.pp)}</em> words` };
  }
  if (L.silent) return { step: 'stuck', title: `It never saw ${esc(ctx)}`, body: `Nothing was counted after ${L.ctx.length === 1 ? 'that word' : 'those words'}, so no word gets a chance and it cannot go on. Give it a shorter memory, or let it <b>look back less</b>.` };
  const nothing = !L.ctx.length, never = !nothing && !L.n, base = never && L.levels.length ? L.levels[0].ctx : [], head = never && !L.levels.length ? 'Every word has the same chance' : nothing || (never && !base.length) ? `Most common of all: “${esc(faceOf(top.w))}”` : `After ${esc(never ? quote(base) : ctx)}: “${esc(faceOf(top.w))}”`;
  const told = nothing ? `${soFar().length ? 'It has no memory, so it does not look at your words' : 'Nothing stands there yet'}. It can only go by how common each word is: ${Q(top.w)} is ${N(M.after.get('').next.get(top.w))} of the ${N(M.words.length)} words it read.`
    : never ? `${B(ctx)} never stands in its text, ${base.length ? `so it goes by ${B(quote(base))} alone` : S.how === 'one' ? 'so there is nothing to tell the words apart' : `${L.ctx.length > 1 ? 'and neither does its last word, ' : ''}so it goes by how common each word is`}.` : `It has read ${N(M.words.length)} words and only counted. ${B(ctx)} came ${times(L.n)}, and ${L.n === 1 ? `${Q(top.w)} followed` : top.count === L.n ? `${Q(top.w)} followed every time` : `${Q(top.w)} followed ${times(top.count)}`}${S.how === 'counts' ? `: a chance of ${pc(top.p)}` : ''}.`;
  const then = S.how === 'one' && L.n ? ` One is added to every count, so its chance is only ${pc(top.p)}.` : S.how === 'shorter' && L.levels.length > 1 ? ` A part of the chance goes to shorter memories, so that no word is impossible.` : '';
  return { step: S.out.length ? 'so far' : 'its guess', title: head, body: `${told}${then} Press a guess to add it, or press <b>step</b> and let chance pick.`, math: workings() };
}

/* ---------- start ---------- */
{ const k = K(), three = [...k.M.after].filter(([key]) => key.split(' ').length === 3), s = scores('shorter');
  fillIn({ oneway: share(three.filter(([, e]) => e.next.size === 1).length / three.length), own3: `${between(s[3].own.pp)} words`, new2: `${between(s[2].fresh.pp)} words`, new3: between(s[3].fresh.pp) }); }
show();
window.__aie = { S, K, scores, writers, curve, soFar };                    // for the page test
