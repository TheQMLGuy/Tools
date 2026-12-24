// A small model (orders.js) writes a customer's order as a record for a till, and a rule book (form.js) crosses out every piece that would break the form.
// The text on screen is always one of the 200 texts that the count is made of, written with the same random numbers whatever the rules are.
// Every number and name in a sentence is read from the state. Checked against Python in qa/aie (t-form.mjs, t-structured-output.mjs).
import { Transport, ui, rng, esc } from '../../../lab/lab.js';
import { ORDERS, manyOrders, learner, wordsOf } from './orders.js';
import { LONG, dictionary, noBook, jsonBook, formBook, writer, spellOut, receive, asOrdered, breaksAt } from './form.js';
import { askBox, stageCard, storyCard, make, f3, plural, names, fillIn } from './aie.js';

const RUNS = 200, ROWS = 8, PUSHED = 0.1, MAXFIELDS = 7;
// what the customers want was written down by hand; null: the customer did not say
const CUSTOMERS = [
  { say: 'Two large teas with milk, please.', chip: 'two large teas', want: { drink: 'tea', size: 'large', cups: 2, milk: true } },
  { say: 'A small coffee, no milk.', chip: 'a small coffee', want: { drink: 'coffee', size: 'small', cups: 1, milk: false } },
  { say: 'Could I have a cocoa?', chip: 'a cocoa, no size', want: { drink: 'cocoa', size: null, cups: 1, milk: false } },
  { say: 'No tea today, just one large coffee.', chip: 'no tea, a coffee', want: { drink: 'coffee', size: 'large', cups: 1, milk: false } },
  { say: 'Four small chais with milk.', chip: 'four chais', want: { drink: 'chai', size: 'small', cups: 4, milk: true } }];
const FORM = () => [{ name: 'drink', kind: 'one', of: ['tea', 'coffee', 'cocoa', 'chai'] }, { name: 'size', kind: 'one', of: ['small', 'large'] }, { name: 'cups', kind: 'number', lo: 1, hi: 12 }, { name: 'milk', kind: 'yesno' }];
const BOOKS = { none: 'no rules', json: 'valid JSON', form: 'the form' }, M = learner(manyOrders(rng(7)));
// say: the customer's sentence. rules: none, json or form. pick: 'chance' or 'top'. run: which of the 200 texts is shown. walk: null = the whole text, a number = pieces
// written so far. look: the piece whose guesses are shown (null: the page chooses). tally: how the 200 texts of each rule book came out.
const S = { say: CUSTOMERS[0].say, form: FORM(), rules: 'none', pick: 'chance', run: 0, walk: null, look: null, tally: null, out: null };
let D, books, writers;

const tidy = v => Number(v.toPrecision(10)), pc = p => { const v = tidy(100 * p); return p === 0 ? '0%' : p > 1 - 1e-12 ? '100%' : v < 0.01 ? '<0.01%' : v > 99.95 && p < 1 ? '>99.9%' : (v < 1 ? v.toFixed(2) : v.toFixed(1)) + '%'; }, sig = v => (v >= 0.1 ? v.toFixed(3) : Number(v.toPrecision(4)).toString()), share = n => `${Number((100 * n / RUNS).toFixed(1))}%`;
const face = id => (id === D.end ? 'the end' : D.text[id]), C = t => `<b>${esc(t)}</b>`, spoken = id => (D.kind[id] === 'comma' ? 'a comma' : face(id)), P = id => C(spoken(id)), either = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`), customer = () => CUSTOMERS.find(c => c.say === S.say.trim()) || null, big = v => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US'));

/* ---------- controls ---------- */
const ask = askBox('#ask', { label: 'the customer says', value: S.say, placeholder: 'type an order', onInput: v => { S.say = v; fresh(); } }); ask.input.maxLength = 200;
ask.chips.innerHTML = '<span>or</span>' + CUSTOMERS.map((c, i) => `<button type="button" class="aie-chip" data-c="${i}" aria-pressed="false">${esc(c.chip)}</button>`).join('');
ask.chips.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.say = CUSTOMERS[+b.dataset.c].say; ask.set(S.say, true); fresh(); } });
const listCard = stageCard('#list', 'the guesses'), countCard = stageCard('#count', `${RUNS} texts for this customer`), paper = stageCard('#paper', 'the text'), paperBtns = ui.row(paper.head), story = storyCard('#story'), side = document.querySelector('#side');
const nextBtn = ui.button(paperBtns, { label: 'next text', title: 'the next of the 200 texts', onClick: () => { S.run = (S.run + 1) % RUNS; touched(); write(); show(); } });
const failBtn = ui.button(paperBtns, { label: 'one that fails', title: 'the next text that is not what the till needs', onClick: () => { const n = nextFail(); if (n >= 0) { S.run = n; touched(); write(); show(); } } });
const runCard = ui.card(side, 'Write, piece by piece'), transport = new Transport(runCard, { speed: 1.6, onStep: stepOnce, onReset: () => { touched(); show(); } }), runHint = runCard.appendChild(make('div', 'lab-field-hint'));
const ruleCard = ui.card(side, 'The rules'), ruleSeg = ui.seg(ruleCard, { options: Object.entries(BOOKS), value: S.rules, exact: true, onChange: setRules }), pickSeg = ui.seg(ruleCard, { label: 'which of the allowed pieces', options: [['chance', 'by chance'], ['top', 'the likeliest']], value: S.pick, onChange: v => { S.pick = v; again(); } });
const formCard = ui.card(side, 'The form'), fieldsHost = formCard.appendChild(make('div', 'lab-stack')), addRow = formCard.appendChild(make('div', 'so-add')), addName = addRow.appendChild(make('input', 'lab-input')), formHint = formCard.appendChild(make('div', 'lab-field-hint'));
Object.assign(addName, { placeholder: 'a new field', maxLength: 14 }); addName.setAttribute('aria-label', 'name of a new field'); ui.button(addRow, { label: 'add', onClick: addField }); addName.addEventListener('keydown', e => { if (e.key === 'Enter') addField(); });

/** Something was changed by hand: an experiment's words and the piece looked at no longer fit. */
function touched() { S.walk = null; S.look = null; story.hush(); transport.pause(); transport.rearm(); }
function setRules(v) { S.rules = v; ruleSeg.set(v, true); touched(); write(); show(); }
/** A new customer or a new form: new guesses, a new text, a new count. */
function fresh(keepRun) { if (!keepRun) S.run = 0; touched(); setUp(); write(); count(); show(); }
function again() { touched(); write(); count(); show(); }
function setUp() { D = dictionary(S.form); books = { none: noBook(), json: jsonBook(D), form: formBook(D, S.form) }; const ws = wordsOf(S.say).map(t => t.w); writers = Object.fromEntries(Object.entries(books).map(([k, b]) => [k, writer(M, D, ws, b)])); }

/* ---------- the form in the side panel ---------- */
const KINDS = [['one', 'one of'], ['number', 'a number'], ['yesno', 'yes or no'], ['word', 'any word']], listOf = v => [...new Set(v.split(',').map(t => t.trim().slice(0, 16)).filter(Boolean))].slice(0, 8).map(t => (t === 'null' ? null : t)), shown = of => of.map(v => (v === null ? 'null' : v)).join(', ');
/** Take a new form if the model has room for its words (it has six places for words it never read); otherwise say so and keep the old one. */
function tryForm(form, redraw) {
  const { lost } = dictionary(form); if (lost.length) { formHint.innerHTML = `No room for ${lost.map(C).join(', ')}: the model has only six places for words it never read.`; return false; }
  S.form = form; hintForm(); if (redraw) drawForm(); fresh(true); return true;
}
function hintForm() { formHint.innerHTML = S.form.some(f => f.kind === 'one') ? 'Write the choices with commas between them. <b>null</b> means: nothing here.' : 'Each field must stand in the record once.'; }
function edit(i, change, redraw) { return tryForm(S.form.map((f, j) => (j === i ? { ...f, ...change } : f)), redraw); }
function addField() {
  const name = addName.value.trim(); if (!name) return; if (S.form.some(f => f.name === name)) { formHint.innerHTML = `${C(name)} is there already.`; return; } if (S.form.length >= MAXFIELDS) { formHint.textContent = `${MAXFIELDS} fields are enough for this page.`; return; }
  if (tryForm([...S.form, { name, kind: 'word' }], true)) addName.value = '';
}
function drawForm() {
  fieldsHost.innerHTML = ''; S.form.forEach((f, i) => {
    const box = fieldsHost.appendChild(make('div', 'so-field')), head = box.appendChild(make('div', 'so-fhead')), b = head.appendChild(make('b')), sel = head.appendChild(make('select', 'lab-select')), x = head.appendChild(make('button')); b.textContent = f.name; b.title = f.name; x.type = 'button'; x.textContent = '×'; x.title = 'take this field away'; x.setAttribute('aria-label', `take ${f.name} away`); sel.setAttribute('aria-label', `kind of ${f.name}`);
    KINDS.forEach(([v, t]) => { const o = sel.appendChild(make('option')); o.value = v; o.textContent = t; }); sel.value = f.kind; sel.addEventListener('change', () => edit(i, { kind: sel.value, of: f.of ?? ['tea', 'coffee'], lo: f.lo ?? 1, hi: f.hi ?? 12 }, true)); x.addEventListener('click', () => tryForm(S.form.filter((_, j) => j !== i), true));
    const input = (value, label, on) => { const t = make('input', 'lab-input'); t.value = value; t.setAttribute('aria-label', label); t.addEventListener('input', () => on(t)); return t; };
    if (f.kind === 'one') box.appendChild(input(shown(f.of), `choices for ${f.name}`, t => { const of = listOf(t.value); if (!of.length) formHint.textContent = 'At least one choice, please.'; else if (shown(of) !== shown(S.form[i].of)) edit(i, { of }); else hintForm(); }));
    if (f.kind === 'number') { const row = box.appendChild(make('div', 'so-range')), both = () => { const [lo, hi] = [...row.querySelectorAll('input')].map(t => (/^\d{1,2}$/.test(t.value.trim()) ? +t.value : NaN)); if (!(lo <= hi)) formHint.textContent = 'Two whole numbers from 0 to 99, the smaller one first.'; else if (lo !== S.form[i].lo || hi !== S.form[i].hi) edit(i, { lo, hi }); else hintForm(); }; row.append('from', input(f.lo, `smallest ${f.name}`, both), 'to', input(f.hi, `largest ${f.name}`, both)); }
  });
}

/* ---------- writing the text on screen, and the count of 200 ---------- */
const numbers = run => (S.pick === 'top' ? null : rng(1000 + run)), one = (rules, run) => writers[rules].write(numbers(run));
/** How a finished text fares: 0 the till cannot read it, 1 it can, 2 it also has the form, 3 it also says what was ordered. */
const grade = (r, want) => (!r.read ? 0 : !r.fits ? 1 : want && asOrdered(S.form, r.value, want) ? 3 : 2);
function write() { S.out = one(S.rules, S.run); S.got = receive(D, S.form, S.out); S.breaks = { json: breaksAt(books.json, S.out), form: breaksAt(books.form, S.out) }; S.texts = spellOut(D, S.out.ids); }
let job = 0;
function count() {
  const mine = ++job, t = { none: [], json: [], form: [] }, want = customer()?.want, todo = Object.keys(t); S.tally = null;
  const go = () => { if (mine !== job) return; const stop = performance.now() + 14; while (todo.length && performance.now() < stop) { const k = todo[0]; if (t[k].push(grade(receive(D, S.form, one(k, t[k].length)), want)) >= RUNS) todo.shift(); } if (todo.length) setTimeout(go, 0); else { S.tally = t; show(); } };
  setTimeout(go, 30);
}
const atLeast = (k, g) => S.tally[k].filter(x => x >= g).length, goal = () => (customer() ? 3 : 2);
/** The next text after this one that falls short, under the rules that are set. */
function nextFail() { if (!S.tally) return -1; const t = S.tally[S.rules]; for (let i = 1; i <= RUNS; i++) if (t[(S.run + i) % RUNS] < goal()) return (S.run + i) % RUNS; return -1; }

/* ---------- experiments ---------- */
function preset({ c = 0, rules = 'form', form = FORM(), pick = 'chance' }) { Object.assign(S, { say: CUSTOMERS[c].say, form, rules, pick, run: 0 }); ask.set(S.say, true); ruleSeg.set(rules, true); pickSeg.set(pick, true); hintForm(); drawForm(); fresh(); }
/** Set a text aside for the story: the first of the 200 for which ok(text, grade) holds. Then count, and speak when the count is done. */
function find(ok) { const want = customer()?.want; for (let i = 0; i < RUNS; i++) { S.run = i; write(); if (ok(S.out, S.got, grade(S.got, want))) return true; } S.run = 0; write(); return false; }
let waiting = null;
function tell(words) { waiting = words; if (S.tally) speak(); requestAnimationFrame(comeBack); }
function speak() { const w = waiting; waiting = null; if (w) { story.say(w()); } }
const stepOf = field => S.out.steps.findIndex(s => s.state.phase === 'value' && S.form[s.state.field]?.name === field), withField = (name, change) => FORM().map(f => (f.name === name ? { ...f, ...change } : f));
const listAt = i => writers[S.rules].guess(S.out.ids.slice(0, i), S.out.steps[i].state);
ui.tries(ui.card(side, 'Try this'), [
  { title: 'JSON is not enough', text: 'It can be read, and is still no use.', run: () => {
    preset({ rules: 'json' }); find((o, r, g) => g === 1); show();
    tell(() => ({ step: 'readable, but wrong', title: `It can be read, but ${esc(S.got.wrong)}`, body: `With the rules for valid JSON ${share(atLeast('json', 1))} of the texts can be read, against ${share(atLeast('none', 1))} without rules. But the till wants its fields, each once and each of the right kind, and only ${share(atLeast('json', 2))} of the texts have that. The rule book must know <b>your form</b>, not only the language it is written in. Set the rules to <b>the form</b>.`, math: whole() }));
  } },
  { title: 'A size nobody named', text: 'The form demands it, so it is made up.', run: () => {
    preset({ c: 2 }); S.look = stepOf('size'); show(); const L = listAt(S.look), g = S.out.steps[S.look];
    tell(() => ({ step: 'made up', title: `The customer never said ${esc(D.text[g.id].replace(/"/g, ''))}`, body: `At this place the allowed pieces had only ${pc(L.kept)} of the chance together: the model would have written ${P(L.rows[0].id)}. The rules raise what is left ${big(1 / L.kept)} times, and a size comes out. ${share(atLeast('form', 2))} of the texts have the form, and ${share(atLeast('form', 3))} say what was ordered. Now give the form a way out: in the form on the right, add <b>null</b> to the choices for <b>size</b>.`, math: ratio(g) }));
  } },
  { title: 'Let it leave the size open', text: 'The same customer, and null is on the list.', run: () => {
    preset({ c: 2, form: withField('size', { of: ['small', 'large', null] }) }); find((o, r, g) => g === 3); S.look = stepOf('size'); show(); const L = listAt(S.look), g = S.out.steps[S.look];
    tell(() => ({ step: 'a way out', title: 'Now it can say: not known', body: `<b>null</b> is JSON’s word for “nothing here”. With it on the list the allowed pieces have ${pc(L.kept)} of the chance, so hardly anything is forced, and ${P(g.id)} comes with ${pc(g.q)}. Without it none of the texts said what was ordered; now ${share(atLeast('form', 3))} do. Whatever a form demands, it will get, so let it take “not known” for an answer.`, math: ratio(g) }));
  } },
  { title: 'Not on the list', text: 'Chai is ordered, but the form knows only tea and coffee.', run: () => {
    preset({ c: 4, form: withField('drink', { of: ['tea', 'coffee'] }) }); S.look = stepOf('drink'); show(); const L = listAt(S.look), g = S.out.steps[S.look];
    tell(() => ({ step: 'pushed', title: `Asked for ${esc(customer().want.drink)}, wrote ${esc(D.text[g.id].replace(/"/g, ''))}`, body: `The model gave ${P(L.rows[0].id)} ${pc(L.rows[0].p)}. It is not on the list, and is crossed out. ${either(S.form[0].of.map(v => C(JSON.stringify(v))))} had ${pc(L.kept)} together and are raised ${big(1 / L.kept)} times. The record is perfect in form, and ${atLeast('form', 3) ? `only ${share(atLeast('form', 3))}` : 'none'} of the ${RUNS} is right. Nothing in it shows that the model was pushed: only the chance that was left tells.`, math: ratio(g) }));
  } },
  { title: 'No tea today', text: 'A perfect form with the wrong drink in it.', run: () => {
    preset({ c: 3 }); find((o, r) => r.fits && r.value.drink === 'tea'); S.look = stepOf('drink'); show(); const g = S.out.steps[S.look], teas = countOf(v => v.drink === 'tea'), other = S.form[0].of.indexOf('coffee') >= 0 ? listAt(S.look).rows.find(x => D.text[x.id] === '"coffee"') : null;
    tell(() => ({ step: 'right form, wrong order', title: 'The till is happy, the customer is not', body: `All ${RUNS} texts have the form, and ${teas} of them order tea. This model sees which words were said, not in what order: “no tea” holds a tea. It gave ${P(g.id)} ${pc(g.p)} and ${P(other.id)} ${pc(other.p)}. No rule book can catch this, for both are on the list. A better model errs less often, but the form will never show you when it does.`, math: whole() }));
  } },
  { title: 'A field it never read', text: 'Add a name to the form.', run: () => {
    preset({ form: [...FORM(), { name: 'name', kind: 'word' }] }); const at = S.out.ids.findIndex(i => D.text[i] === '"name":'), g = S.out.steps[at]; S.look = at + 1; show(); const v = S.out.steps[at + 1];
    tell(() => ({ step: 'never seen before', title: `The name is ${esc(D.text[v.id])}`, body: `No order it learned from had a name in it. Without rules ${atLeast('none', 2) ? share(atLeast('none', 2)) : 'none'} of the texts have the new form, with the rules ${share(atLeast('form', 2))}. The rules had to push: the model gave ${P(g.id)} ${pc(g.p)}, and it became ${pc(g.q)}. What stands behind it is a word in quotes, as you asked, and it means nothing.`, math: `${ratio(g)}\n${ratio(v)}` }));
  } },
  { title: 'Always take the likeliest', text: 'No rules, and no chance either.', run: () => {
    preset({ c: 2, rules: 'none', pick: 'top' });
    tell(() => ({ step: 'the same every time', title: S.got.fits ? 'It has the form' : `Always the same, and always wrong: ${esc(S.got.read ? S.got.wrong : 'it cannot be read')}`, body: `Without chance all ${RUNS} texts are the same. That is not a cure: the likeliest text for this customer ${S.got.fits ? 'happens to fit the form' : 'does not fit the form, and so none of them does'}. For another customer it may fit. Set the rules to <b>the form</b> and it fits every time. Whether it is also true is another matter.`, math: whole() }));
  } },
]);
/** How many of the 200 texts under the rules that are set satisfy a question about their record. */
function countOf(ok) { let n = 0; for (let i = 0; i < RUNS; i++) { const r = receive(D, S.form, one(S.rules, i)); if (r.read && ok(r.value)) n++; } return n; }
const phone = matchMedia('(max-width: 640px)'), settle = () => { const cols = document.querySelector('.so-cols'); runCard.parentNode.classList.add('is-run'); if (phone.matches) cols.append(ruleCard.parentNode, runCard.parentNode); else side.prepend(runCard.parentNode, ruleCard.parentNode); }; phone.addEventListener('change', settle); settle();

/* ---------- the guesses: rows made once, then only filled ---------- */
listCard.body.innerHTML = '<div class="so-heads"><span></span><span></span><span></span><span>model</span><span></span></div>';
const rows = Array.from({ length: ROWS + 1 }, () => listCard.body.appendChild(make('div', 'so-row', '<b></b><em></em><u><i class="is-was"></i><i class="is-now"></i></u><s></s><s></s>'))), foot = listCard.body.appendChild(make('p', 'so-foot')), text = (e, t) => { if (e.textContent !== t) e.textContent = t; }, put = (e, html) => { if (e.was !== html) { e.was = html; e.innerHTML = html; } };
function drawList(at, picked) {
  const before = S.out.ids.slice(0, at), L = S.list = listAt(at), all = L.rows, must = [...all.filter(g => !g.why).slice(0, 3), ...(picked ? all.filter(g => g.id === picked.id) : [])], few = all.slice(0, ROWS);
  for (const g of must) if (!few.includes(g)) { const out = few.findLastIndex(x => !must.includes(x)); few.splice(out, 1); few.push(g); } few.sort((a, b) => all.indexOf(a) - all.indexOf(b));      // the likeliest, and always some that may come
  const rest = all.filter(g => !few.includes(g)), sum = f => rest.reduce((s, g) => s + f(g), 0), last = { p: sum(g => g.p), q: sum(g => g.q) }, top = Math.max(1e-9, last.p, last.q, ...few.map(g => Math.max(g.p, g.q)));
  const tail = spellOut(D, before).slice(D.kind[before[at - 1]] === 'comma' ? -2 : -1).join('').trim(); listCard.title(before.length ? `the guesses after ${tail}` : 'the guesses for the first piece'); listCard.head.firstChild.style.textTransform = 'none'; rows[0].parentNode.firstChild.lastChild.textContent = S.rules === 'none' ? 'now' : 'after the rules';
  rows.forEach((r, i) => { const g = i < ROWS ? few[i] : rest.length ? last : null; r.style.visibility = g ? '' : 'hidden'; if (!g) return; const [b, em, u, was, is] = r.children, other = g === last, cut = other ? !g.q : !!g.why;
    text(b, other ? '' : String(all.indexOf(g) + 1)); text(em, other ? `${rest.length} others` : face(g.id)); text(was, pc(g.p)); text(is, cut ? (other ? 'all crossed out' : g.why) : pc(g.q)); is.title = cut && !other ? g.why : ''; u.children[0].style.width = 100 * g.p / top + '%'; u.children[1].style.width = 100 * g.q / top + '%';
    const cls = `so-row${cut ? ' is-cut' : ''}${picked && g.id === picked.id ? ' is-pick' : ''}`; if (r.className !== cls) r.className = cls; });
  const cut = all.length - L.open; text(foot, S.rules === 'none' ? `Any of the ${all.length} pieces may come.` : cut ? `${cut} of ${all.length} pieces are crossed out; they had ${pc(1 - L.kept)} of the chance.` : 'Nothing is crossed out here.');
}

/* ---------- the text, the verdict, the place in the rule book ---------- */
paper.body.innerHTML = '<div class="so-text"></div><div class="so-says"></div><div class="so-book"></div>'; const [textBox, says, bookBox] = paper.body.children;
textBox.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i; story.hush(); transport.pause(); S.look = S.look === i ? null : i; show(); });
const wrongAt = () => (S.breaks.json ? S.breaks.json.i : S.breaks.form ? S.breaks.form.i : -1);
function drawText(at) {
  const n = S.walk ?? S.out.ids.length, bad = wrongAt(); paper.title(S.walk === null ? `text ${S.run + 1} of ${RUNS}` : `text ${S.run + 1}, piece by piece`);
  const html = S.out.ids.slice(0, n).map((id, i) => { const t = S.texts[i], end = id === D.end, lead = t.startsWith(' ') ? ' ' : '', st = S.out.steps[i]; return `${lead}<button type="button" data-i="${i}" title="${end ? 'the end of the text' : 'see the guesses it was picked from'}" class="${i === bad ? 'is-wrong ' : ''}${S.rules !== 'none' && st.kept < PUSHED ? 'is-pushed ' : ''}${i === at ? 'is-at' : ''}">${end ? '<small>&thinsp;end&thinsp;</small>' : esc(t.slice(lead.length))}</button>`; }).join('');
  put(textBox, html || '<small>Nothing is written yet.</small>');
  const done = S.walk === null, c = customer(), r = S.got, line = (state, words) => `<span class="${state === null ? 'is-open' : state ? 'is-yes' : 'is-no'}">${state === null ? '' : `<i>${state ? '✓' : '✗'}</i>`}${words}</span>`;
  put(says, !done ? line(null, 'The till waits for the end of the text.') : [line(r.read, r.read ? 'can be read' : 'cannot be read'), line(r.fits, r.fits ? 'has the form' : r.read ? esc(r.wrong) : 'no record'), !c ? line(null, 'right? only you can tell') : line(r.fits && asOrdered(S.form, r.value, c.want), r.fits && !asOrdered(S.form, r.value, c.want) ? 'not what was ordered' : r.fits ? 'what was ordered' : 'nothing to sell')].join(''));
  drawBook(S.out.steps[at].state, at);
}
/** Where the rule book stands before the piece that is looked at. Without rules nobody keeps a book. */
function drawBook(s, at) {
  const stage = S.rules === 'none' ? -1 : s.phase === 'open' || (s.phase === 'value' && s.depth === 0) ? 0 : s.phase === 'first' || s.phase === 'name' ? 1 : s.phase === 'value' ? 2 : s.phase === 'number' || (s.phase === 'after' && s.depth !== 0) ? 3 : 4;
  const flow = ['{', 'a field name', 'a value', 'a comma or }', 'the end'].map((t, i) => `<i class="${i === stage ? 'is-on' : ''}">${t}</i>`).join('<span>→</span>');
  const second = S.rules === 'none' ? '<span>No rule book: nobody checks what comes.</span>' : S.rules === 'json' ? `<span>The book for JSON remembers: ${s.depth ? plural(s.depth, 'record') + ' open' : 'no record open'}${s.phase === 'number' ? ', a number begun' : ''}.</span>`
    : '<span>fields:</span>' + S.form.map((f, i) => { const now = s.field === i && (s.phase === 'value' || s.phase === 'number'); return `<b class="${now ? 'is-due' : s.have.has(i) ? 'is-in' : ''}">${esc(f.name)}${s.phase === 'number' && now ? ` ${s.digits}` : ''}</b>`; }).join('');
  put(bookBox, `<div class="so-flow"><span>${S.rules === 'none' ? 'usually:' : 'due now:'}</span>${flow}</div><div class="so-flow">${second}</div>`);
}

/* ---------- the count ---------- */
const QUESTIONS = [[1, 'can be read'], [2, 'has the form'], [3, 'is what was ordered']];
countCard.body.innerHTML = `<div class="so-count"><span></span>${Object.entries(BOOKS).map(([k, t]) => `<button type="button" data-r="${k}">${t}</button>`).join('')}${QUESTIONS.map(([g, q]) => `<span>${q}</span>${Object.keys(BOOKS).map(k => `<div class="so-cell" data-k="${k}" data-g="${g}"><i></i><b></b></div>`).join('')}`).join('')}</div>`;
countCard.body.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRules(b.dataset.r); });
const heads = [...countCard.body.querySelectorAll('button')], cells = [...countCard.body.querySelectorAll('.so-cell')];
function drawCount() {
  heads.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.r === S.rules)));
  cells.forEach(c => { const g = +c.dataset.g, n = S.tally && !(g === 3 && !customer()) ? atLeast(c.dataset.k, g) : null; c.classList.toggle('is-now', c.dataset.k === S.rules); c.children[0].style.width = n === null ? 0 : 100 * n / RUNS + '%'; text(c.children[1], n === null ? (S.tally ? '?' : '…') : share(n)); });
}

/* ---------- stepping ---------- */
/** One piece more; after the last one the text goes to the till. */
function stepOnce() {
  story.hush(); if (S.walk === null) S.walk = 0; if (S.walk >= S.out.ids.length) { S.walk = null; S.look = null; transport.pause(); } else { S.walk++; S.look = S.walk - 1; } show(); return false;
}
function comeBack() { const r = story.el.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight) scrollTo({ top: innerWidth > 1020 ? 0 : r.top + scrollY - 70, behavior: 'smooth' }); }

/* ---------- drawing the page ---------- */
/** Without a piece pressed: the place where the text goes wrong, else where the rules pushed hardest, else the first value. */
function place() {
  const st = S.out.steps, bad = wrongAt(); if (S.look !== null) return Math.min(S.look, st.length - 1); if (bad >= 0) return Math.min(bad, st.length - 1);
  if (S.rules !== 'none') { const low = st.reduce((b, s, i) => (s.kept < st[b].kept ? i : b), 0); if (st[low].kept < PUSHED) return low; } return Math.min(2, st.length - 1);
}
function show() {
  if (!M.ready) return; if (S.tally && waiting) speak(); const at = place(), picked = S.out.steps[at]; drawList(at, picked); drawText(at); drawCount();
  ask.chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(CUSTOMERS[+b.dataset.c] === customer())));
  failBtn.disabled = nextFail() < 0; nextBtn.disabled = S.pick === 'top';
  runHint.innerHTML = S.walk === null ? 'Press <b>step</b> to write this text again, one piece at a time.' : S.walk >= S.out.ids.length ? 'One more <b>step</b> hands it to the till.' : 'Press <b>step</b> for the next piece, <b>reset</b> for the whole text.';
  story.show(S.walk !== null || S.look !== null ? stepWords(at, picked) : words(at));
}

/* ---------- the story ---------- */
const ratio = g => (S.rules === 'none' ? `${esc(face(g.id))}  the model gave it ${sig(g.p)}` : `${esc(face(g.id))}  ${sig(g.p)} ÷ ${sig(g.kept)} = <em>${sig(g.p / g.kept)}</em>`), unknown = () => { const w = [...new Set(wordsOf(S.say).map(t => t.w))].filter(x => !M.word.has(x)); return w.length ? ` It never met ${names(w, 3)}, so ${w.length === 1 ? 'that word' : 'those words'} cannot help it.` : ''; };
const DUE = s => { const f = S.form[s.field]; return S.rules === 'json' ? { value: s.depth ? 'a value' : 'a record or a value', first: 'a field name or }', name: 'a field name', number: s.depth ? 'another digit, a comma or }' : 'another digit or the end', after: s.depth ? 'a comma or }' : 'the end' }[s.phase]
  : { open: 'a {', name: S.form.length ? `a field that is not written yet, ${either(books.form.left(s).map(C))}` : 'a }', value: f && `a value for ${C(f.name)}: ${f.kind === 'one' ? either(f.of.map(v => C(v === null ? 'null' : JSON.stringify(v)))) : f.kind === 'number' ? `a number from ${f.lo} to ${f.hi}` : f.kind === 'yesno' ? '<b>true</b> or <b>false</b>' : 'any word in quotes'}`, number: `${S.list.rows.some(g => !g.why && D.kind[g.id] === 'digit') ? 'another digit, or ' : ''}${books.form.left(s).length ? 'a comma, for a field is missing' : 'a }, for nothing is missing'}`, after: books.form.left(s).length ? 'a comma, for a field is missing' : 'a }, for nothing is missing', closed: 'the end' }[s.phase]; };
function strip(L, g) {
  let html = '', other = 0; const open = L.rows.filter(x => !x.why), cell = (t, p, hit) => { html += `<i class="${hit ? 'is-hit' : ''}" style="flex:${p.toFixed(5)} 1 0">${p > 0.02 + 0.017 * t.length ? esc(t) : ''}</i>`; };
  open.forEach((x, i) => { const hit = x.id === g.id; if (i < 9 || hit) { if (other) cell('…', other, false); other = 0; cell(face(x.id), x.q, hit); } else other += x.q; }); if (other) cell('…', other, false); return `<div class="so-strip">${html}<b style="left:${(100 * g.u).toFixed(2)}%"></b></div>`;
}
/** One piece of the text, and the list it was picked from. */
function stepWords(at, g) {
  const L = S.list, none = S.rules === 'none', here = Math.max(0, L.rows.findIndex(x => x.id === g.id)), best = L.rows[0], cut = L.rows.length - L.open, only = L.open === 1, why = [S.breaks.json, S.breaks.form], broke = why[0]?.i === at ? `Here it stops being JSON: ${slip(why[0], g)}.` : !why[0] && why[1]?.i === at ? `Here it leaves the form: ${esc(why[1].why)}.` : '';
  const draw = S.pick === 'top' ? `The likeliest ${none ? '' : 'allowed '}piece is taken: ${P(g.id)}.` : `What ${none ? 'the model gives' : 'is left'} lies end to end, and the number drawn is <b>${f3(g.u)}</b>.${strip(L, g)}`;
  const body = none ? `${draw} The model gave ${P(g.id)} ${pc(g.p)}, number ${here + 1} of its ${L.rows.length} guesses. Nobody checks whether it fits. ${broke}`
    : only ? `The rule book wants ${DUE(g.state)}. Only ${P(g.id)} is left, so there is nothing to choose. The model gave it ${pc(g.p)}${g.p < PUSHED ? `, and would rather have written ${P(best.id)}` : ''}. ${broke}`
    : `The rule book wants ${DUE(g.state)}. ${plural(cut, 'piece')} ${cut === 1 ? 'is' : 'are'} crossed out, with ${pc(1 - L.kept)} of the chance. ${draw} ${L.kept < PUSHED ? `The model would rather have written ${P(best.id)}.` : `${P(g.id)} rose from ${pc(g.p)} to ${pc(g.q)}.`} ${broke}`;
  return { step: `piece ${at + 1}${none ? '' : ` · ${BOOKS[S.rules]}`}`, title: g.id === D.end ? 'The text ends here' : only && !none ? `Only ${esc(spoken(g.id))} may come` : `${S.pick === 'top' ? 'The likeliest is' : 'Chance picks'} ${esc(spoken(g.id))}`, body, math: `${none ? '' : `share kept by the rules  ${sig(L.kept)}\n`}${ratio(g)}${S.pick === 'top' ? '' : `\ndrawn ${f3(g.u)}, between ${f3(g.lo)} and ${f3(g.hi)}`}` };
}
/** The chance of getting exactly the text on screen, by the model alone and with the rules: the product of the chances of its pieces. */
function whole() {
  const all = f => S.out.steps.reduce((c, s) => c * f(s), 1), p = all(s => s.p), kept = all(s => s.kept); if (S.pick === 'top') return 'without chance exactly this text comes every time';
  return S.rules === 'none' ? `just this text, no rules  ${sig(p)}` : `just this text, no rules  ${sig(p)}\nleft by the rules in all  ${sig(kept)}\nwith the rules  ${sig(p)} ÷ ${sig(kept)} = <em>${sig(p / kept)}</em>`;
}
/** What is wrong with a piece where the text stops being JSON. */
const slip = (b, g) => (D.kind[g.id] === 'bare' ? `${P(g.id)} stands there without quotes, and JSON has no such word` : `${P(g.id)} came, but ${esc(b.why)}`);
/** The whole text, and what the till makes of it. */
function words(at) {
  const r = S.got, c = customer(), none = S.rules === 'none', t = S.tally, of = (k, g) => (t ? share(atLeast(k, g)) : '…'), g = S.out.steps[at], long = !S.out.whole, low = S.out.steps.reduce((b, s) => (s.kept < b.kept ? s : b), S.out.steps[0]);
  const head = `Of the ${RUNS} texts for this customer ${of(S.rules, 1)} can be read and ${of(S.rules, 2)} have the form.`, turnOn = S.rules === 'form' ? '' : ' Now set the rules to <b>the form</b>.', start = none && S.run === openRun ? ' Press <b>step</b> to watch it write.' : '';
  if (!r.read) return { step: 'no use to the till', title: 'The till cannot read this', body: long ? `The text was cut off after ${LONG} pieces, with a record still open. ${head}${turnOn}` : `It goes wrong at piece ${at + 1}: ${slip(S.breaks.json, g)}. The model gave it ${pc(g.p)}${D.kind[g.id] === 'bare' ? ', for some of the orders it learned from were untidy' : ''}. ${head}${turnOn}${start}`, math: esc(r.error) };
  if (!r.fits) return { step: 'no use to the till', title: `It can be read, but ${esc(r.wrong)}`, body: `${S.breaks.form && S.breaks.form.i < S.out.ids.length ? `It leaves the form at piece ${S.breaks.form.i + 1}, ${P(S.out.ids[S.breaks.form.i])}. ` : ''}${/twice|missing/.test(r.wrong) ? 'The model remembers only the last three pieces it wrote, so it cannot know which fields it has written. ' : ''}${head}${turnOn}`, math: whole() };
  const pushed = S.rules !== 'none' && low.kept < PUSHED ? ` At ${P(low.id)} the allowed pieces had only ${pc(low.kept)} of the chance: there the rules decided, not the model.` : '';
  if (c && !asOrdered(S.form, r.value, c.want)) { const f = S.form.find(x => x.name in c.want && r.value[x.name] !== c.want[x.name]), w = c.want[f.name]; return { step: 'perfect form, wrong order', title: `${w === null ? `Nobody named a ${esc(f.name)}` : `${esc(f.name)} should be ${esc(JSON.stringify(w))}`}, and it says ${esc(JSON.stringify(r.value[f.name]))}`, body: `The till takes it without a word, for the form is right.${pushed} ${none ? head : `All of it was allowed.`} ${of(S.rules, 3)} of the texts say what was ordered. A rule book cannot see this mistake.${turnOn}`, math: whole() }; }
  return { step: c ? 'served' : 'the till takes it', title: c ? 'The form is right, and so is the order' : 'The form is right', body: `${none ? 'It went well this time, by luck.' : S.rules === 'json' ? 'It went well this time; the rules only promised that it can be read.' : 'It had to go well: every piece that breaks the form was crossed out before the pick.'} ${head}${c ? ` ${of(S.rules, 3)} also say what was ordered.` : ` ${S.say.trim() ? `Whether it is what the customer wants, no program can tell here: nobody wrote down the right answer to your sentence.${unknown()}` : 'Nobody has said a word, and still an order comes out: the form demands one.'}`}${pushed} ${S.rules === 'form' ? 'Now change <b>the form</b> on the right, or press <b>one that fails</b>.' : turnOn}`, math: whole() };
}

/* ---------- start: learn, then open with the first text that the till cannot read ---------- */
let openRun = 0;
drawForm(); hintForm(); fillIn({ orders: String(ORDERS) }); story.show({ step: 'learning', title: `The model is reading ${ORDERS} orders`, body: 'It takes a moment.' });
function begin() {
  const stop = performance.now() + 20; let done = false; while (!done && performance.now() < stop) done = M.round(); if (!done) { story.show({ step: 'learning', title: `The model is reading ${ORDERS} orders`, body: `Round ${M.rounds} of ${M.of}: after each round its guesses fit them a little better.` }); setTimeout(begin, 0); return; }
  M.ready = true; story.hush(); waiting = null; setUp(); for (let i = 0; i < RUNS && !(S.got && !S.got.read); i++) { S.run = i; write(); } openRun = S.run; count(); show(); const w = writers.none; fillIn({ pieces: String(w.guess([], books.none.start).rows.length) }); let n = 0; for (let i = 0; i < RUNS; i++) n += receive(D, S.form, one('none', i)).fits; fillIn({ again: big(RUNS / n) });
}
begin();
window.__aie = { S, M, CUSTOMERS, one, listAt, place, grade, get D() { return D; }, get books() { return books; }, get writers() { return writers; } };                    // for the page test
