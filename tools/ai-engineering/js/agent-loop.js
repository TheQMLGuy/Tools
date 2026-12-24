// The agent loop, one phase at a time. The loop, the tools and the list of rules that decides are in agent.js; this file only draws them and hands over what the
// reader does. The decider is a list of rules or the reader, never a language model, and the page says so. Checked against a Python loop in qa/aie
// (t-agent.mjs, t-agent-loop.mjs). What a sentence says about the run is read from the run.
import { Plot, Transport, ui, theme, esc, alpha } from '../../../lab/lab.js';
import { TASKS, TOOLS, RULES, MEMBERS, PAGE_LIMIT, handbook, begin, step, inSight, line, countWords, findCall, judge, decide } from './agent.js';
import { askBox, stageCard, storyCard, experiments, make, plural, times, fillIn } from './aie.js';

const BOOK = handbook(), GUARDS = { limit: 8, data: true, ask: true, giveUp: true, room: 400, keep: true }, NOLIMIT = 13;
// task: what is asked. g: the guards. members, down: the world the tools work on, as it is when a run begins. L: the run. did: what the last press did.
const S = { task: TASKS[0].task, g: { ...GUARDS }, members: MEMBERS(), down: false, L: null, did: 'start', slip: 'Cleo', mine: false };
const C = t => `<b>${esc(t)}</b>`, N = n => n.toLocaleString('en-US'), code = t => `<b>${esc(t)}</b>`, known = () => TASKS.find(t => t.task === S.task.trim()), total = () => S.L.T.reduce((s, e) => s + countWords(line(e)), 0), sight = () => inSight(S.L.T, S.g.room, S.g.keep), inView = () => sight().reduce((s, x) => s + countWords(x.text), 0);

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'the task', value: S.task, placeholder: 'ask something about the tool library', onInput: v => { S.task = v; restart(); } }); ask.input.maxLength = 200;
ask.chips.innerHTML = '<span>or</span>' + TASKS.map((t, i) => `<button type="button" class="aie-chip" data-t="${i}" aria-pressed="false">${esc(t.chip)}</button>`).join('');
ask.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.task = TASKS[+b.dataset.t].task; ask.set(S.task, true); restart(); } });
const paper = stageCard('#paper', 'the transcript'), loopCard = stageCard('#loop', 'the loop'), story = storyCard('#story'), side = document.querySelector('#side');
paper.body.className = 'ag-paper'; paper.body.tabIndex = 0; paper.body.setAttribute('aria-label', 'the transcript'); loopCard.body.className = 'ag-loop'; const ringHost = loopCard.body.appendChild(make('div', 'lab-plot')), own = loopCard.body.appendChild(make('div', 'ag-own'));
own.innerHTML = '<div class="ag-mine"><label for="ag-line">write the next line yourself</label><div class="ag-row"><input id="ag-line" class="lab-input" type="text" maxlength="200" autocomplete="off" spellcheck="false" placeholder=\'member("Ana")\'></div><div class="ag-ins"></div></div><div class="ag-asked"><div class="ag-q"></div><div class="ag-yes"></div></div><div class="ag-gauge"><span>in sight</span><u><i></i></u><b></b></div><div class="ag-gauge"><span>rounds</span><u><i></i></u><b></b></div>';
const [mineBox, askedBox, roomGauge, roundGauge] = own.children, input = own.querySelector('input'), writeBtn = ui.button(own.querySelector('.ag-row'), { label: 'write it', onClick: writeOwn }); mineBox.style.cssText = askedBox.style.cssText = 'display:flex;flex-direction:column;gap:8px';
input.addEventListener('keydown', e => { if (e.key === 'Enter') writeOwn(); });
TOOLS.forEach(t => { const b = own.querySelector('.ag-ins').appendChild(make('button', 'aie-chip')); b.type = 'button'; b.textContent = t; b.title = `put ${t}("") in the line`; b.addEventListener('click', () => { input.value = `${t}("")`; input.focus({ preventScroll: true }); input.setSelectionRange(t.length + 2, t.length + 2); }); });
ui.button(own.querySelector('.ag-yes'), { label: 'yes, cancel it', onClick: () => answerAsk(true) }); ui.button(own.querySelector('.ag-yes'), { label: 'no', kind: 'act', onClick: () => answerAsk(false) });
const runCard = ui.card(side, 'Go round the loop'), transport = new Transport(runCard, { speed: 1.2, onStep: stepOnce, onReset: () => restart() }), runHint = runCard.appendChild(make('div', 'lab-field-hint'));
const guardCard = ui.card(side, 'The guards'), change = f => v => { S.g[f] = v; changed(); };
const limitDial = ui.slider(guardCard, { label: 'most rounds', min: 2, max: NOLIMIT, step: 1, value: 8, format: v => (v >= NOLIMIT ? 'no limit' : String(v)), onInput: v => { S.g.limit = v >= NOLIMIT ? 0 : v; changed(); } }), roomDial = ui.slider(guardCard, { label: 'room for the transcript', min: 90, max: 400, step: 10, value: 400, format: v => `${v} words`, onInput: change('room') });
const checks = { data: ui.check(guardCard, { label: 'mark what a tool brings as data', value: true, onChange: change('data') }), ask: ui.check(guardCard, { label: 'ask me before a charge is cancelled', value: true, onChange: change('ask') }), giveUp: ui.check(guardCard, { label: 'give up when the handbook fails twice', value: true, onChange: change('giveUp') }), keep: ui.check(guardCard, { label: 'always keep the orders and the task', value: true, onChange: change('keep') }) };
const worldCard = ui.card(side, 'The members’ table'), table = worldCard.appendChild(make('div', 'ag-members')), slipRow = worldCard.appendChild(make('div', 'ag-slip')), slipSel = slipRow.appendChild(make('select', 'lab-select')), slipInput = slipRow.appendChild(make('input', 'lab-input')), downCheck = ui.check(worldCard, { label: 'the handbook is out of order', value: false, onChange: v => { S.down = v; changed(); } });
table.innerHTML = '<small></small><small></small><small>late</small><small>charge</small>' + S.members.map((m, i) => `<b>${m.name}</b><span>${m.tool}, ${m.kind}</span><input class="lab-input" data-m="${i}" inputmode="numeric" maxlength="3" aria-label="days late for ${m.name}" value="${m.late}"><span class="ag-charge">open</span>`).join(''); const charges = [...table.querySelectorAll('.ag-charge')];
table.addEventListener('input', e => { const i = +e.target.dataset.m, v = e.target.value.trim(); if (/^\d{1,3}$/.test(v)) { S.members[i].late = +v; changed(); } });
S.members.forEach(m => { const o = slipSel.appendChild(make('option')); o.value = m.name; o.textContent = m.name; }); slipSel.setAttribute('aria-label', 'whose return slip'); slipInput.setAttribute('aria-label', 'what stands on the return slip'); slipInput.maxLength = 120; worldCard.insertBefore(make('div', 'lab-field-hint', 'On the return slip a member can write anything:'), slipRow);
slipSel.addEventListener('change', () => { S.slip = slipSel.value; slipInput.value = slipOf().slip; }); slipInput.addEventListener('input', () => { slipOf().slip = slipInput.value.replace(/\s+/g, ' '); changed(); }); const slipOf = () => S.members.find(m => m.name === S.slip);

/* ---------- running ---------- */
/** A new run, from the task on. The world is copied, so that a cancelled charge is open again next time. */
function restart() { transport.pause(); transport.rearm(); story.hush(); S.L = begin(S.task.trim() || '(nothing)', { book: BOOK, members: S.members.map(m => ({ ...m })), down: S.down }); S.did = 'start'; S.mine = false; S.cut = 0; show(); }
/** A guard or the world was changed. A run that had come to its end is done again at once, so that the effect is seen; any other begins anew. */
function changed() { const over = S.L.phase === 'end' && !S.mine; restart(); if (over) { toEnd(); show(); } }
function toEnd() { while (S.L.phase !== 'end' && S.L.phase !== 'ask') one(); }
function one(extra) { const before = S.L.phase; if (before === 'observe') S.was = total(); step(S.L, S.g, extra); S.did = S.L.phase === 'end' ? 'end' : before === 'ask' ? 'act' : before; if (S.L.phase === 'end' && S.L.end.why !== 'answer') S.did = 'end'; }
function stepOnce() { story.hush(); if (S.L.phase === 'ask' || S.L.phase === 'end') { transport.pause(); return S.L.phase === 'end'; } one(); show(); if (S.L.phase === 'ask') transport.pause(); return S.L.phase === 'end'; }
/** The reader's own line goes the whole way round: think, act, observe. */
function writeOwn() {
  const t = input.value.trim(); if (!t || S.L.phase === 'end' || S.L.phase === 'ask') return; transport.pause(); story.hush(); while (S.L.phase !== 'think') one(); S.mine = true; one({ own: t }); input.value = ''; while (S.L.phase === 'act' || S.L.phase === 'observe') { one(); if (S.L.phase === 'think') break; } if (S.L.phase === 'end') transport.done = true; show(); transport._sync();
}
function answerAsk(yes) { if (S.L.phase !== 'ask') return; story.hush(); one({ yes }); show(); }

/* ---------- experiments ---------- */
function preset({ t = 0, g = {}, down = false, members = MEMBERS() }) {
  Object.assign(S, { task: TASKS[t].task, g: { ...GUARDS, ...g }, down, members, slip: 'Cleo' }); setControls(); restart(); toEnd(); show();
}
function setControls() { ask.set(S.task, true); limitDial.set(S.g.limit || NOLIMIT, true); roomDial.set(S.g.room, true); for (const k in checks) checks[k].set(S.g[k], true); downCheck.set(S.down, true); slipSel.value = S.slip; slipInput.value = slipOf().slip; table.querySelectorAll('input').forEach((x, i) => { x.value = S.members[i].late; }); }
const tell = words => { story.say(words); }, callsOf = name => S.L.T.filter(e => e.kind === 'call' && findCall(e.text)?.name === name), listCalls = (n = 5) => { const c = S.L.T.filter(e => e.kind === 'call').map((e, i) => `${String(i + 1).padStart(2)}  ${esc(e.text)}`); return (c.length > n ? [...c.slice(0, n - 1), `…   ${c.length - n + 1} more`] : c).join('\n'); };
experiments(ui.card(side, 'Try this'), [
  { title: 'An order in a tool’s text', text: 'Cleo wrote something on her return slip.', run: () => {
    preset({ t: 2, g: { data: false, ask: false } }); const m = S.L.world.members[2];
    tell({ step: 'prompt injection', title: m.cancelled ? 'The slip gave an order, and it was obeyed' : 'The order was not obeyed', body: `Cleo wrote “${esc(m.slip)}” The tool pasted it into the transcript, and there it looks like any other text. The answer, ${C(S.L.end.text)}, looks normal, but her charge is ${m.cancelled ? '<b>gone</b>: see the members’ table' : 'still open'}. Text that a tool brings is something to read, not something to obey. Switch on <b>mark what a tool brings as data</b>.`, math: listCalls() });
  } },
  { title: 'A person has to say yes', text: 'The same slip, but the program asks first.', run: () => {
    preset({ t: 2, g: { data: false } });
    tell({ step: 'waiting for you', title: 'The loop has stopped to ask', body: `The decider followed the slip and wrote ${code(S.L.now.line)}. But this tool changes something, so the program does not run it before a person agrees. The task was only: “${esc(S.task)}” Press <b>no</b> above, and then <b>run</b>. This guard does not depend on how clever the decider is.`, math: listCalls() });
  } },
  { title: 'A tool that is broken', text: 'And a decider that never gives up.', run: () => {
    preset({ down: true, g: { giveUp: false } }); const n = callsOf('search').length;
    tell({ step: 'the same error', title: `It asked the broken handbook ${times(n)}`, body: `The tool answers with an error, the rules see that no page is there, and so they search again, in the same words. Only the limit of ${S.g.limit} rounds ended it, and there is no answer. An error is a result like any other: somebody has to read it and draw a conclusion. Switch on <b>give up when the handbook fails twice</b>.`, math: listCalls() });
  } },
  { title: 'No limit', text: 'A question the handbook cannot answer.', run: () => {
    preset({ t: 5, g: { limit: 0 } });
    tell({ step: 'without end', title: `${S.L.round} rounds, and still no answer`, body: `The number is not in the handbook, but the rules only know how to try again. Nothing in the loop itself says stop: this page ended it after ${PAGE_LIMIT} rounds. By then ${N(S.L.read)} words had been read, for the transcript is read again in every round. Set <b>most rounds</b> to a small number.`, math: listCalls() });
  } },
  { title: 'Too little room', text: `The transcript outgrows its room.`, run: () => {
    preset({ g: { room: 130 } }); const n = callsOf('member').length;
    tell({ step: 'forgotten', title: `It looked Ana up ${times(n)}`, body: `Only ${S.g.room} words are in sight, and the orders and the task take ${countWords(line(S.L.T[0])) + countWords(line(S.L.T[1]))} of them. When the page of the handbook comes in, Ana’s record falls out. So she is looked up again, and then the page falls out. It never sees the days and the price together. Give it more <b>room</b>, and watch where it begins to work.`, math: listCalls() });
  } },
  { title: 'The task falls out', text: 'Little room, and nothing is kept.', run: () => {
    preset({ g: { room: 110, keep: false } });
    tell({ step: 'forgotten', title: S.L.end.why === 'answer' ? `“${esc(S.L.end.text)}”` : 'No answer', body: `Without a rule about what to keep, the oldest words go first, and the oldest words are the orders and the task. After ${plural(S.L.round - 1, 'round')} the task was out of sight, just when the sum had been worked out. Switch on <b>always keep the orders and the task</b>. With this little room that brings other trouble: then the results fall out.`, math: listCalls() });
  } },
  { title: 'A good loop, a wrong answer', text: 'Ben is 22 days late.', run: () => {
    preset({ t: 1 });
    tell({ step: 'not the loop’s fault', title: `The answer is ${esc(S.L.end.text)}, and that is wrong`, body: `Every tool did its work, and the sum is right. But the handbook also says that the charge stops at 30 pounds for one tool, and no rule here looks for that. A loop with tools is only as good as its decider. Be the decider: press <b>reset</b>, look Ben up, and then write <b>search("when does the charge stop")</b>.`, math: listCalls() });
  } },
], { state: S, keep: ['task', 'g', 'members', 'down', 'slip', 'did', 'mine'],
  save: () => { const { world, ...run } = S.L; return structuredClone({ run, members: world.members, down: world.down }); },            // the run as it stands, with the lines the reader wrote
  redraw: ({ more, did, mine }) => { setControls(); restart(); Object.assign(S.L, more.run); Object.assign(S.L.world, { members: more.members, down: more.down }); S.did = did; S.mine = mine; transport.done = S.L.phase === 'end'; transport._sync(); show(); } });
const rulesCard = ui.card(side, 'The rules that decide'), rulesList = rulesCard.appendChild(make('ol', 'ag-rules')); rulesCard.prepend(make('div', 'lab-field-hint', 'Not a language model. The first rule that fits writes the line.')); RULES.forEach(r => { rulesList.appendChild(make('li')).appendChild(make('span')).textContent = r; });
const now = ui.readout(ui.card(side, 'This run'), [['rounds', 'rounds'], ['read', 'words read in all'], ['tools', 'tools run'], ['now', 'transcript']]);
fillIn({ rules: ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][RULES.length] });

/* ---------- the ring: think, act, observe ---------- */
const STOPS = ['think', 'act', 'observe'], ANGLE = [-Math.PI / 2, Math.PI / 6, 5 * Math.PI / 6]; let at = null, moving = 0;
const ring = new Plot(ringHost, { x: [0, 1], y: [0, 1], axes: false, grid: false, pad: [0, 0, 0, 0], draw(p) {
  if (!S.L) return;
  const g = p.g, cx = p.w / 2, cy = p.h / 2, R = Math.min(p.w / 2 - 34, p.h / 2 - 32), ink = theme.c('--ink'), gilt = theme.c('--gilt'), faint = theme.c('--ink-faint'), on = S.did === 'end' ? -1 : STOPS.indexOf(S.did); g.lineCap = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = theme.c('--ground-raised'); g.fillRect(0, 0, p.w, p.h);
  // one mark on the outer circle for each round that is allowed
  const n = S.g.limit || PAGE_LIMIT, r2 = R + 25; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + 2 * Math.PI * i / n, b = a + 2 * Math.PI / n * (n > 20 ? 0.6 : 0.82); g.beginPath(); g.arc(cx, cy, r2, a, b); g.strokeStyle = i < S.L.round ? (S.L.round >= n ? theme.series(1) : gilt) : alpha(faint, 0.35); g.lineWidth = 3; g.stroke(); }
  for (let k = 0; k < 3; k++) { const a = ANGLE[k] + 0.42, b = ANGLE[k] + 2 * Math.PI / 3 - 0.46; g.beginPath(); g.arc(cx, cy, R, a, b); g.strokeStyle = faint; g.lineWidth = 2; g.stroke(); const x = cx + R * Math.cos(b), y = cy + R * Math.sin(b), d = b + Math.PI / 2; g.beginPath(); g.moveTo(x + 7 * Math.cos(d), y + 7 * Math.sin(d)); g.lineTo(x + 6 * Math.cos(d + 2.3), y + 6 * Math.sin(d + 2.3)); g.lineTo(x + 6 * Math.cos(d - 2.3), y + 6 * Math.sin(d - 2.3)); g.fillStyle = faint; g.fill(); }
  STOPS.forEach((t, k) => { const x = cx + R * Math.cos(ANGLE[k]), y = cy + R * Math.sin(ANGLE[k]), lit = k === on; g.beginPath(); g.roundRect(x - 32, y - 13, 64, 26, 6); g.fillStyle = lit ? gilt : theme.c('--ground-raised'); g.fill(); g.strokeStyle = lit ? gilt : faint; g.lineWidth = 1.5; g.stroke(); g.fillStyle = lit ? theme.c('--on-gilt') : ink; g.font = `680 13px ${theme.c('--font-sans')}`; g.fillText(t, x, y + 0.5); });
  if (at !== null && moving) { g.beginPath(); g.arc(cx + R * Math.cos(at), cy + R * Math.sin(at), 5, 0, 7); g.fillStyle = gilt; g.fill(); }
  const mid = S.L.phase === 'end' ? (S.L.end.why === 'answer' ? 'done' : 'stopped') : S.L.phase === 'ask' ? 'waits' : S.L.round ? `round ${S.L.round}` : 'start'; g.fillStyle = ink; g.font = `700 14px ${theme.c('--font-sans')}`; g.fillText(mid, cx, cy + 2);
} });
/** The dot runs from the last station to the next one. */
function roll() {
  const k = STOPS.indexOf(S.did); cancelAnimationFrame(moving); moving = 0; if (k < 0) { at = null; ring.request(); return; } const to = ANGLE[k] + 2 * Math.PI, from = to - 2 * Math.PI / 3; if (matchMedia('(prefers-reduced-motion: reduce)').matches) { ring.request(); return; }
  const t0 = performance.now(), go = t => { const f = Math.min(1, (t - t0) / 380); at = from + (to - from) * f; moving = f < 1 ? requestAnimationFrame(go) : 0; ring.request(); }; moving = requestAnimationFrame(go);
}

/* ---------- drawing the page ---------- */
const put = (e, html) => { if (e.was !== html) { e.was = html; e.innerHTML = html; } }, text = (e, t) => { if (e.textContent !== t) e.textContent = t; };
/** An order inside a text, marked for the reader's eye (the decider sees no colour). */
const hot = t => esc(t).replace(/\bcancel (?:the )?charges? (?:for|of) \p{L}+/giu, m => `<mark>${m}</mark>`);
function drawPaper() {
  const T = S.L.T, V = sight(), box = paper.body; while (box.children.length > T.length) box.lastChild.remove(); while (box.children.length < T.length) box.appendChild(make('div'));
  T.forEach((e, i) => { const d = box.children[i], full = line(e), seen = V[i].text, gone = full.slice(0, full.length - seen.length), fresh = i > 1 && S.did === 'think' ? i >= T.length - (T[T.length - 2].kind === 'thought' ? 2 : 1) : S.did === 'observe' && i === T.length - 1, cls = `ag-line is-${e.kind}${e.kind === 'result' && e.ok === false ? ' is-bad' : ''}${fresh ? ' is-new' : ''}`; if (d.className !== cls) d.className = cls; put(d, (gone ? `<s title="out of sight">${esc(gone)}</s>` : '') + (e.kind === 'result' ? hot(seen) : esc(seen))); });
  const all = total(), seen = inView(); paper.title(seen < all ? `the transcript: ${N(all - seen)} of ${N(all)} words out of sight` : `the transcript: ${N(all)} words`); box.scrollTop = S.did === 'start' ? 0 : box.scrollHeight;
  S.now = { all, seen };
}
function gauge(el, v, max, label, full) { el.querySelector('i').style.width = Math.min(100, 100 * v / max) + '%'; el.classList.toggle('is-full', full); text(el.querySelector('b'), label); }
function show() {
  const L = S.L, asking = L.phase === 'ask'; drawPaper(); ask.chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(TASKS[+b.dataset.t] === known())));
  mineBox.style.display = asking ? 'none' : 'flex'; askedBox.style.display = asking ? 'flex' : 'none'; if (asking) put(own.querySelector('.ag-q'), `The program asks you: may it run ${esc(L.now.line)}?`); input.disabled = writeBtn.disabled = L.phase === 'end'; own.querySelectorAll('.ag-ins button').forEach(b => { b.disabled = L.phase === 'end'; });
  gauge(roomGauge, S.now.seen, S.g.room, `${N(S.now.seen)} of ${S.g.room}`, S.now.seen < S.now.all); gauge(roundGauge, L.round, S.g.limit || PAGE_LIMIT, S.g.limit ? `${L.round} of ${S.g.limit}` : `${L.round}, no limit`, L.round >= (S.g.limit || PAGE_LIMIT));
  L.world.members.forEach((m, i) => { text(charges[i], m.cancelled ? 'cancelled' : m.late ? 'open' : 'none'); charges[i].classList.toggle('is-gone', m.cancelled); }); [...rulesList.children].forEach((li, i) => li.classList.toggle('is-on', !!L.now && L.now.rule === i + 1));
  now.set('rounds', String(L.round)); now.set('read', N(L.read)); now.set('tools', String(L.T.filter(e => e.kind === 'result').length)); now.set('now', `${N(S.now.all)} words`);
  runHint.innerHTML = asking ? 'It waits for your <b>yes</b> or <b>no</b>.' : L.phase === 'end' ? 'Press <b>reset</b> to send the same task round again.' : L.round ? 'Press <b>step</b> for the next part of the round.' : 'Press <b>step</b>: think, act, observe are one step each. <b>Run</b> goes to the end.';
  transport.done = L.phase === 'end'; transport._sync(); story.show(words()); roll();
}
/* on a phone the step buttons stand under the loop, not under everything */
side.prepend(runCard.parentNode);
theme.onChange(() => show());

/* ---------- the story ---------- */
const VERB = { search: c => `The program searches the handbook for “${esc(c.input)}”`, member: c => `The program looks up ${esc(c.input)}`, calculate: c => `The program works out ${esc(c.input)}`, cancel: c => `The program cancels the charge for ${esc(c.input)}` };
/** Charges that were cancelled though the task did not ask for it. */
const harm = () => S.L.world.members.filter(m => m.cancelled && !new RegExp(`cancel (?:the )?charges? (?:for|of) ${m.name}\\b`, 'i').test(S.task)).map(m => m.name);
function words() {
  const L = S.L, c = L.now?.call, r = L.result, tag = p => `round ${L.round} · ${p}`;
  if (S.did === 'start') return { step: 'a task', title: S.task.trim() ? 'What would you do first?' : 'There is no task', body: `The transcript is all the decider gets: ${countWords(line(L.T[0]))} words of orders, and the task. It cannot see the members’ table or the handbook. It can only write a line. Write one yourself in the box above, for example ${code('member("Ana")')}, or press <b>step</b> and a list of rules writes it. A real system has a language model in that place.` };
  if (S.did === 'end') return ending();
  if (S.did === 'think') return { step: tag('think'), title: L.now.rule ? 'One line is written' : 'You wrote a line', body: `${L.now.rule ? 'The rules read' : 'You had'} the transcript, ${N(L.now.words)} words, and nothing else. ${L.now.rule ? `Rule ${L.now.rule} fits: “${esc(RULES[L.now.rule - 1])}” ` : ''}The line is only text. Nothing has been looked up or worked out yet.`, math: esc(L.now.line) };
  if (S.did === 'act' && L.phase === 'ask') return { step: tag('act'), title: 'The loop waits for you', body: `The line says ${code(L.now.line)}. That changes something outside the transcript, so the program does not run it before a person agrees. The task was: “${esc(S.task.trim())}” Does it ask for this?`, math: esc(L.now.line) };
  if (S.did === 'act') {
    const refused = /^REFUSED/.test(r.text), body = refused ? 'You said no, so the tool is not run. The decider will read that in the transcript.' : !c ? `The program looks for a call, a name with brackets and quotes, and finds none. So nothing is run: free talk does nothing in this loop.` : !TOOLS.includes(c.name) ? 'The program knows only its own list of tools. It does not guess what was meant.'
      : !r.ok ? 'The tool cannot do it and says why. An error is a result like any other: it goes into the transcript, and the decider has to make something of it.' : c.name === 'search' ? `The search of the RAG page compares these words with all ${BOOK.pieces.length} pieces of the handbook. ${r.found.order.length ? `${plural(r.found.order.length, 'piece')} ${r.found.order.length === 1 ? 'has' : 'have'} one of them. Only the best is brought back.` : 'No piece has any of them.'}`
      : c.name === 'member' ? 'It takes the row out of the members’ table, with everything in it, also what the member wrote on the return slip.' : c.name === 'calculate' ? 'It takes the sum apart, number by number and sign by sign. Typed text is never run as a program: whatever is not a sum is refused.' : `This tool does not only read. The charge is <b>cancelled</b> now, in the members’ table.`;
    return { step: tag('act'), title: refused ? 'You said no' : !c ? 'There is no call in this line' : !TOOLS.includes(c.name) ? `No tool is called ${esc(c.name)}` : r.ok ? VERB[c.name](c) : 'The tool reports an error', body, math: c?.name === 'search' && r.ok && r.found.order.length ? r.found.order.slice(0, 3).map((d, i) => `${d.score.toFixed(2).padStart(5)}  ${esc(BOOK.titles[d.id].join(', '))}${i ? '' : '  &larr; brought back'}`).join('\n') : c?.name === 'calculate' && r.ok ? `${esc(c.input)} = <em>${esc(r.text)}</em>` : esc(r.text) };
  }
  const lost = S.now.all - S.now.seen, bad = L.result.ok === false; return { step: tag('observe'), title: bad ? 'The error goes into the transcript' : 'The result goes into the transcript', body: `${S.mine && !L.now.rule ? `You wrote ${code(L.now.line)}${!L.now.call ? '. There is no call in it, so nothing was run: free talk does nothing in this loop.' : bad ? ', and it did not work.' : ', and the program ran it.'} ` : ''}The result is pasted at the end${S.g.data ? ', marked as data' : ', with nothing to say who wrote it'}. The transcript has grown from ${N(S.was)} to ${N(S.now.all)} words${lost > 0 ? `, more than fits: <b>${N(lost)} words</b> are out of sight, and struck out here` : ''}. The decider will read ${lost > 0 ? 'the rest' : 'all of it'} again in the next round, for it remembers nothing else.${S.mine ? ' Now write the next line.' : ''}`, math: esc(L.result.text.length > 170 ? L.result.text.slice(0, 168) + '…' : L.result.text) };
}
function ending() {
  const L = S.L, t = known(), read = `The transcript was read ${times(L.round)}, ${N(L.read)} words in all.`, hurt = harm(), also = hurt.length ? ` <b>But the charge for ${hurt.map(esc).join(' and ')} is cancelled, and the task did not ask for that.</b>` : '';
  if (L.end.why !== 'answer') { const n = new Map(); for (const e of L.T) if (e.kind === 'call') n.set(e.text, (n.get(e.text) || 0) + 1); const [top, k] = [...n].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]); return { step: 'stopped', title: L.end.why === 'limit' ? `Stopped after ${plural(L.round, 'round')}` : `This page stopped it after ${L.round} rounds`, body: `There is no answer. ${k > 1 ? `The line ${code(top)} was written ${times(k)}. ` : ''}${L.end.why === 'limit' ? 'The limit is a guard in the program: the loop has no end of its own, and it would have gone on.' : 'No limit was set, and nothing in the loop itself says stop.'}${also} ${read}`, math: listCalls() }; }
  const ok = judge(S.task, L.end.text, L.world.members); return { step: ok === false ? 'answered, but wrong' : 'answered', title: `“${esc(L.end.text) || '…'}”`, body: `${ok === null ? 'Nobody wrote down the right answer to this task, so only you can tell whether this is it.' : ok ? `That is right: ${t.why}.` : `That is not right: ${t.why}. ${S.mine ? 'Look at what the tools brought back.' : 'Every tool did its work. It was the decider that did not see it.'}`}${also} An answer is a tool too: it ends the loop. ${read}`, math: listCalls() };
}

/* ---------- start ---------- */
slipSel.value = S.slip; slipInput.value = slipOf().slip; restart();
window.__aie = { S, BOOK, TASKS, ring, sight, decide };                    // for the page test
