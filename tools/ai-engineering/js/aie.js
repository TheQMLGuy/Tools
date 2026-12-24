// Page parts shared by the AI engineering pages (styles in aie.css): the question box and its word chips, the moving ranking,
// the card with one note open, the story panel, the experiments, the bar at the bottom of a phone, the groups for
// the keyboard, and small helpers for numbers and
// names. The maths is in text.js.
import { esc, fmt, theme, ui } from '../../../lab/lab.js';
import { STOP, markup, singular, tokens } from './text.js';

const $ = x => (typeof x === 'string' ? document.querySelector(x) : x);
export const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

/* ---------- numbers and names in sentences ---------- */
export const f2 = v => fmt(v, 2), f3 = v => (Number.isFinite(v) ? v.toFixed(3) : '—');
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
/** Names as safe HTML in bold: "A", "A and B", "A, B and C", "A, B and 4 more". */
export function names(list, max = 3) {
  const b = list.map(x => `<b>${esc(x)}</b>`), rest = b.length > max ? b.splice(max - 1) : [];
  if (rest.length) b.push(`${rest.length} more`);
  return b.length < 2 ? b.join('') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
}
/** Numbers inside the page's own prose, so that no sentence states one by hand: <span data-fill="water">11</span> gets fillIn({ water: 11 }). */
export function fillIn(values) { for (const e of document.querySelectorAll('[data-fill]')) if (e.dataset.fill in values) e.textContent = values[e.dataset.fill]; }

/* ---------- asking ---------- */
/** A line to type a question in, with a row for chips under it. onInput(text) runs at every keystroke.
    Returns { el, input, chips, value, set(text, silent) }. */
export function askBox(parent, { label = 'ask', value = '', placeholder = '', onInput }) {
  const box = make('div', 'aie-ask'), lab = make('label'), input = make('input', 'lab-input'), chips = make('div', 'aie-chips'), id = 'ask' + Math.random().toString(36).slice(2, 7);
  lab.textContent = label; lab.htmlFor = id; input.id = id; input.type = 'text'; input.value = value; input.placeholder = placeholder; input.autocomplete = 'off'; input.spellcheck = false; input.maxLength = 200;
  box.append(lab, input, chips); $(parent).appendChild(box);
  input.addEventListener('input', () => onInput && onInput(input.value));
  return { el: box, input, chips, get value() { return input.value; }, set(v, silent) { input.value = v; if (!silent && onInput) onInput(v); } };
}

/** Word chips. items: [{ text, note, color, state: '' | 'off' | 'unknown' | 'wait' | 'now', title }]. `before` is trusted HTML. */
export function setChips(host, items, before = '') {
  host.innerHTML = before + items.map(c => `<span class="aie-chip${c.state ? ' is-' + c.state : ''}"${c.title ? ` title="${esc(c.title)}"` : ''}${c.color ? ` style="--c:${c.color}"` : ''}>${c.color ? '<i></i>' : ''}${esc(c.text)}${c.note ? `<span>${esc(c.note)}</span>` : ''}</span>`).join('');
}

/** The question's words as chips. Common words are struck out, words no note has are dashed, and the rest carry their colour
    and note(term, n), n being the number of notes with the word. shown(term) = false fades a word still to come; `now` is the
    word in hand. The index knows whether common words are dropped and plurals joined. */
export function questionChips(host, question, index, { color = () => '', note = (t, n) => `in ${plural(n, 'note')}`, shown = () => true, now = null } = {}) {
  const seen = new Set(), items = [];
  for (const { w } of tokens(question)) {
    if (index.o.stop && STOP.has(w)) { items.push({ text: w, state: 'off', title: 'a common word, dropped' }); continue; }
    const term = index.o.plurals ? singular(w) : w; if (seen.has(term)) continue; seen.add(term);
    if (!index.df.has(term)) { items.push({ text: term, note: 'in no note', state: 'unknown' }); continue; }
    const on = shown(term);
    items.push({ text: term, color: color(term), note: on ? note(term, index.df.get(term)) : '', state: now === term ? 'now' : on ? '' : 'wait' });
  }
  setChips(host, items, items.length ? '' : 'Type a question to see its words.');
}

/* ---------- the stage ---------- */
/** A card on the stage with a small heading and room for buttons on its right. Returns { el, head, body, title(text) }. */
export function stageCard(parent, title) {
  const el = make('div', 'aie-card'), head = make('div', 'aie-card-head'), lab = make('div', 'lab-label'), body = make('div');
  lab.textContent = title; head.appendChild(lab); el.append(head, body); $(parent).appendChild(el);
  return { el, head, body, title(t) { lab.textContent = t; } };
}

/** The ranking: the best `max` items as rows that slide to their new place when the order changes.
    list.set(rows, { picked, empty, top }): rows, best first: [{ id, title, score, text, parts: [{ value, color }] }].
    All bars share one scale: the longest row, or `top` when given. */
export function rankList(parent, { max = 7, onPick, rowHeight = 34 } = {}) {
  const host = make('div', 'aie-rank'), rows = new Map(); $(parent).appendChild(host); host.style.height = max * rowHeight + 'px';
  let empty = null;
  return { el: host, set(list, { picked = null, empty: emptyText = 'Nothing found.', top = null } = {}) {
    const show = list.slice(0, max), scale = top ?? Math.max(1e-12, ...show.map(r => r.parts.reduce((s, p) => s + Math.max(p.value, 0), 0)));
    if (empty) { empty.remove(); empty = null; }
    if (!show.length) { empty = make('p', 'aie-empty'); empty.textContent = emptyText; host.appendChild(empty); }
    const keep = new Set(show.map(r => r.id));
    for (const [id, el] of rows) if (!keep.has(id)) { el.remove(); rows.delete(id); }
    show.forEach((r, i) => {
      let el = rows.get(r.id);
      if (!el) { el = make('button', 'aie-row', '<b></b><em></em><u></u><s></s>'); el.type = 'button'; el.style.top = max * rowHeight + 'px'; el.addEventListener('click', () => onPick && onPick(r.id)); rows.set(r.id, el); host.appendChild(el); void el.offsetTop; }
      el.dataset.id = r.id; el.style.top = i * rowHeight + 'px'; el.style.order = i; el.setAttribute('aria-pressed', String(r.id === picked));
      el.children[0].textContent = i + 1; el.children[1].textContent = r.title; el.children[1].title = r.title; el.children[3].textContent = r.text;
      const bar = el.children[2]; while (bar.children.length > r.parts.length) bar.lastChild.remove(); while (bar.children.length < r.parts.length) bar.appendChild(make('i'));
      r.parts.forEach((p, k) => { const w = Math.max(0, p.value) / scale * 100, b = bar.children[k]; b.style.width = w + '%'; b.style.background = p.color; b.style.display = w > 0 ? '' : 'none'; });
    });
  } };
}

/** A note's text as HTML in which every word can be pressed. mark(token) → { color, back, hit, title } or null. Listen with onWord. */
export function noteHTML(text, mark) {
  return markup(text, tokens(text), (t, safe) => { const m = mark(t); return `<span class="aie-w${m && m.hit ? ' is-hit' : ''}" data-w="${esc(t.w)}"${m ? ` style="${m.back ? `background:${m.back};` : ''}${m.color ? `--c:${m.color}` : ''}"${m.title ? ` title="${esc(m.title)}"` : ''}` : ''}>${safe}</span>`; });
}
export function onWord(host, fn) { $(host).addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) fn(b.dataset.w, e); }); }

/** The words of a text on a host, made with noteHTML or like it, as one group for the keyboard. */
export const wordKeys = (host, label, pick = '[data-w]') => keyGroup(host, { label, items: () => [...$(host).querySelectorAll(pick)], name: e => (e.title && !e.title.startsWith(e.textContent.trim()) ? `${e.textContent.trim()}, ${e.title}` : e.title || e.textContent.trim()) });

/** The card with one note open: its words marked and pressable, its heaviest words as bars, and an editor behind "edit".
    set({ id, title, text, mark, bars: [{ label, value, text, color }], foot }) draws it (mark: see noteHTML).
    onText(text): the open note is being rewritten. onNew(): "new note" was pressed. onPress(word): a word was pressed.
    Set card.editing to open or close the editor before the next set(). */
export function noteCard(parent, { onText, onNew, onPress } = {}) {
  const card = stageCard(parent, 'the note'), body = make('div'), btns = ui.row(card.head); let now = null;
  card.body.appendChild(body); if (onPress) { onWord(body, onPress); wordKeys(body, 'the words of the note'); }
  const api = { el: card.el, editing: false, set(note) { now = note; draw(); } };
  const bEdit = ui.button(btns, { label: 'edit', onClick: () => { api.editing = !api.editing; draw(); } });
  if (onNew) ui.button(btns, { label: 'new note', onClick: onNew });
  function draw() {
    card.title('note: ' + now.title); bEdit.textContent = api.editing ? 'done' : 'edit';
    const old = body.querySelector('textarea'), under = '<div class="aie-bars"></div><p class="aie-foot"></p>';
    if (!api.editing) body.innerHTML = `<div class="aie-note">${noteHTML(now.text, now.mark || (() => null))}</div>${under}`;
    else if (!old || old.dataset.id !== String(now.id)) {
      body.innerHTML = under; const t = make('textarea', 'aie-edit'); t.value = now.text; t.dataset.id = now.id; t.maxLength = 2000; t.setAttribute('aria-label', 'the text of ' + now.title);
      t.addEventListener('input', () => onText && onText(t.value)); body.prepend(t); t.focus({ preventScroll: true });
    }
    const bars = now.bars || [], max = Math.max(1e-12, ...bars.map(b => b.value));
    body.querySelector('.aie-bars').innerHTML = bars.map(b => `<b>${esc(b.label)}</b><i style="width:${(100 * Math.max(b.value, 0) / max).toFixed(1)}%;${b.color ? `background:${b.color}` : ''}"></i><span>${esc(b.text)}</span>`).join('');
    body.querySelector('.aie-foot').textContent = now.foot || '';
  }
  return api;
}

/** The story panel. show(words) is what the page says about its state; say(words) puts an experiment's own words there and keeps
    them until hush(), which the page calls whenever something changes. words: { step, title, body, math } as in ui.story.
    On a phone the sums are folded at a sensible place: see fold(). */
export function storyCard(parent) {
  const s = ui.story(parent); let said = null, last = {};
  const set = words => {
    last = words; s.set(words); if (past.length) s.el.prepend(bMine); s.el.classList.toggle('has-mine', past.length > 0); told(); if (performance.now() < coming) requestAnimationFrame(() => comeBack());
    if (PHONE.matches) { s.el.querySelectorAll('.lab-math').forEach(fold); s.el.querySelectorAll('[class$="-strip"] i').forEach(bare); }
  };
  PHONE.addEventListener('change', () => set(last));
  return (teller = { el: s.el, show(words) { set(said || words); }, say(words) { said = words; set(words); }, hush() { said = null; } });
}

/** The experiments, in the card "Try this": ui.tries, and after one the page comes back to its story, which may be a screen or two away.
    An experiment sets up the page its own way, so what the visitor had typed and set is kept, and "back to mine" in the story brings it back.
    mine: { state, keep, redraw(was), save() }: the page's state, the names of the parts of it that are the visitor's, what puts those on
    the controls and the page again, and, where the state does not hold everything, something more to keep, handed to redraw as was.more. */
export function experiments(card, items, mine) {
  keeper = mine; bMine = make('button', 'aie-mine q-btn q-btn-plain'); bMine.type = 'button'; bMine.textContent = 'back to mine'; bMine.title = 'What you had typed and set before the experiment'; bMine.addEventListener('click', backToMine);
  return ui.tries(card, items.map(it => ({ ...it, run: () => {
    if (keeper && (own || !past.length)) past.push(keep()); own = false; coming = performance.now() + 5000; it.run(); closeTray(); requestAnimationFrame(() => comeBack());
  } })));
}
// past: what the visitor had, the newest last. own: something was typed, set or pressed since the last experiment, so the page is the visitor's
// again and the next experiment keeps it too. Going back from a page that was changed since keeps that one instead: nothing typed is ever lost.
const past = []; let own = false, keeper = null, bMine = null, teller = null;
const keep = () => { const was = Object.fromEntries(keeper.keep.map(k => [k, structuredClone(keeper.state[k])])); if (keeper.save) was.more = keeper.save(); return was; };
function backToMine() {
  const { more, ...was } = past.pop(), now = own ? keep() : null, focused = document.activeElement === bMine; if (now) past.push(now); own = true; coming = 0;
  teller.hush(); Object.assign(keeper.state, was); keeper.redraw({ ...was, more }); teller.hush();
  if (!past.length) { bMine.remove(); teller.el.classList.remove('has-mine'); if (focused) { teller.el.tabIndex = -1; teller.el.focus({ preventScroll: true }); } } else if (focused) bMine.focus({ preventScroll: true });
}
for (const t of ['input', 'change', 'click']) document.addEventListener(t, e => {
  const on = e.target.closest && e.target.closest('.lab-main') && !e.target.closest('.lab-try, .aie-mine, .aie-tabs, .aie-now, [title="One step (→)"], [title="Run or pause (Space)"], [title="Start over (R)"], a');
  if (on && (t !== 'click' || e.target.closest('button, canvas, svg, [data-w], [role="button"], .aie-card'))) own = true;
}, true);
// Some experiments learn first and speak a second or two later: until then a new story is followed, unless the visitor has gone on.
let coming = 0; for (const t of ['pointerdown', 'wheel', 'touchmove', 'keydown']) addEventListener(t, () => { coming = 0; }, { passive: true, capture: true });

/* ---------- on a phone ---------- */
// Everything stands in one column there, so the side would be two or three screens below what it changes. Instead a bar stays at the
// bottom of the screen: step, run and reset, and two buttons that open a tray over it with the page's dials and its experiments. While
// the story is off the screen the bar says its headline. The order of the pieces above is written in the page's HTML: data-phone="1"
// and so on, with data-loose on the rows and columns around them (aie.css). Every page that loads this file gets the bar by itself.
const PHONE = matchMedia('(max-width: 640px)');
export const onPhone = () => PHONE.matches;
const glide = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
let dock = null, told = () => {}, closeTray = () => {};
const free = () => [56, innerHeight - (dock && PHONE.matches ? dock.offsetHeight : 0)];                      // the part of the screen between the top bar and the dock

/** Bring the story back on the screen if it is not wholly there: on a wide screen by going to the top, where the stage is. */
export function comeBack(el = document.querySelector('#story')) {
  const r = el.getBoundingClientRect(), [hi, lo] = free(); if (r.top >= hi && r.bottom <= lo) return;
  // a story that fits stands just above the dock, so that as much as possible of the picture before it is seen too
  scrollTo({ top: innerWidth > 1020 ? 0 : scrollY + (PHONE.matches && r.height < lo - hi ? r.bottom - lo + 10 : r.top - hi - 8), behavior: glide() });
}

/** A sum too long for a phone goes on in the next line, set in. It breaks before a "=" when that is enough, else before a "+" or "−", and
    only a long term before a "×" or "÷": never between "=" and its result, nor inside a short pair of brackets. */
function fold(pre) {
  const bound = t => t.replace(/(\S) (?=\S)/g, '$1\u00a0'), bare = t => t.replace(/<[^>]*>/g, '').trim();
  const glue = part => part.split(/ (?=[+−] )(?![^(]*\))/).map(t => t.replace(/([=×÷+−→≈]) (?=\S)/g, '$1\u00a0').replace(bare(t).length <= 30 ? />[^<]*<|^[^<]*|[^>]*$/g : /\([^()<>]{1,26}\)/g, bound)).join(' ');
  pre.innerHTML = pre.innerHTML.split('\n').map(line => `<span class="aie-ln">${line.split(/ (?== )/).map(p => `<span>${glue(p)}</span>`).join(' ') || ' '}</span>`).join('');
}

/** A name in the strip of a draw goes when its part is too narrow for it, so that no two names run into each other. */
function bare(e) { const r = document.createRange(); r.selectNodeContents(e); if (r.getBoundingClientRect().width > e.clientWidth - 5) e.textContent = ''; }

// Sort the cards of the side: experiments, cards with something to set, and the rest, which stays under the stage. A page can say it
// itself with data-dock="dials", "tries" or "stay" on a card.
// The card of the run buttons is left empty when they have gone to the bar, unless it has a dial of its own.
const kindOf = card => card.dataset.dock || (card.querySelector('.is-run') && !card.querySelector('input, select, button') ? 'gone' : null) || (card.querySelector('.lab-try') ? 'tries' : card.querySelector('input, select, textarea, button') ? 'dials' : 'stay');
function mountDock() {
  const main = document.querySelector('.lab-main'), side = main && main.querySelector('.lab-side'), story = document.querySelector('#story'); if (!side || !story) return;
  dock = make('section', 'aie-dock', '<div class="aie-tray" id="aie-tray" hidden></div><button type="button" class="aie-now" hidden><b></b><span></span></button><div class="aie-bar"><div class="aie-tabs"></div></div>');
  dock.setAttribute('aria-label', 'step, dials and experiments'); main.append(dock);
  const tray = dock.children[0], line = dock.children[1], bar = dock.children[2], tabs = bar.firstChild, panes = {}, bs = {}, moved = [];
  for (const [k, label] of [['dials', 'dials'], ['tries', 'try this']]) {
    panes[k] = make('div', 'aie-pane'); panes[k].hidden = true; tray.append(panes[k]);
    bs[k] = ui.button(tabs, { label, onClick: () => open(bs[k].getAttribute('aria-expanded') === 'true' ? null : k) }); bs[k].setAttribute('aria-expanded', 'false'); bs[k].setAttribute('aria-controls', 'aie-tray');
  }
  function open(k) {
    for (const i in panes) { panes[i].hidden = i !== k; bs[i].setAttribute('aria-expanded', String(i === k)); }
    tray.hidden = !k; tray.scrollTop = 0; told(); if (k !== 'dials') return;
    // turn a dial and see what it does: unless the picture or the story is in sight above the tray, go to the picture
    const [hi, lo] = free(), seen = e => { const r = e.getBoundingClientRect(); return Math.min(r.bottom, lo) - Math.max(r.top, hi) >= 0.8 * Math.min(r.height, lo - hi); };
    const pic = document.querySelector('[data-answer]') || story; if (!seen(pic) && !seen(story)) scrollTo({ top: scrollY + pic.getBoundingClientRect().top - hi - 6, behavior: glide() });
  }
  closeTray = () => open(null); dock.addEventListener('keydown', e => { if (e.key === 'Escape' && !tray.hidden) { const k = Object.keys(bs).find(i => !panes[i].hidden); open(null); bs[k].focus(); } });
  const put = (node, to, first) => { const mark = document.createComment(''); node.replaceWith(mark); moved.push([node, mark]); first ? to.prepend(node) : to.append(node); };
  function settle() {
    if (!PHONE.matches) { open(null); while (moved.length) { const [node, mark] = moved.pop(); mark.replaceWith(node); } document.body.classList.remove('has-dock'); return; }
    document.body.classList.add('has-dock');
    const row = side.querySelector('.lab-btns:has(> [title="One step (→)"])'); if (row) { row.parentNode.classList.add('is-run'); put(row, bar, true); }
    for (const card of [...side.children]) { const k = kindOf(card); card.classList.toggle('is-gone', k === 'gone'); if (panes[k]) put(card, panes[k]); }
    sort(); told();
  }
  // a page may hide some of its cards; a tray with nothing in it has no button
  function sort() { for (const k in bs) { const none = ![...panes[k].children].some(c => !c.hidden && c.style.display !== 'none'); if (none && !panes[k].hidden) open(null); if (bs[k].hidden !== none) bs[k].hidden = none; } }
  new MutationObserver(sort).observe(tray, { subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
  // the headline, while the story itself cannot be seen
  let due = 0;
  told = () => { if (!due && PHONE.matches) due = requestAnimationFrame(() => {
    due = 0; const r = story.getBoundingClientRect(), [hi, lo] = free(), step = story.querySelector('.lab-story-step'), head = story.querySelector('.lab-story-title'), down = r.top > hi, seen = Math.min(r.bottom, lo) - Math.max(r.top, hi);
    line.hidden = !head || seen >= Math.min(130, 0.6 * r.height); if (line.hidden) return;
    line.firstChild.textContent = step ? step.textContent : 'now'; line.lastChild.textContent = head.textContent; line.dataset.way = down ? '↓' : '↑';
  }); };
  line.addEventListener('click', () => comeBack()); addEventListener('scroll', told, { passive: true }); addEventListener('resize', told);
  PHONE.addEventListener('change', settle); settle();
}
if (document.readyState === 'complete') mountDock(); else document.addEventListener('DOMContentLoaded', mountDock);      // after the page's own script, which fills the side

/* ---------- the keyboard ---------- */
// Words in a text, squares of a table and dots in a picture can be pressed with a pointer. An element of its own for each of them would
// make the page crawl where a program listens to the accessibility events (a word costs a millisecond and more each time it is written),
// and hundreds of tab stops help nobody. So a group of them is ONE tab stop: an empty layer over the group, with a ring that the arrow
// keys move. Two hidden options take turns in saying the name of the thing in the ring, so that a screen reader reads out every move.
const layers = [], number = (() => { let n = 0; return () => ++n; })();
addEventListener('keydown', e => { if (e.key === 'Tab') for (const l of layers) l.sync(); }, true);          // a group that is hidden or empty is no tab stop
/** Make the things on `host` one group for the keyboard.
    label: what the group is. items(): the things in reading order. rect(item): its box on the screen (an element needs none).
    name(item): what it is, in words. press(item): what Enter does. start(): the index to begin at. look(item), leave(): as if a pointer
    stood there, or went. free: all four arrows go to the nearest thing on that side (pictures); without it left and right follow the order
    and up and down change the line (texts). jump(): with Shift, the least distance to go, in pixels.
    turn(dx, dy, far) instead of items: the arrows change something that lies on the picture, a dial; then rect() is where it stands and
    name() what it is set to. read: there is nothing to press, only something to read. */
export function keyGroup(host, { label, items, rect = e => e.getClientRects()[0] || e.getBoundingClientRect(), name = e => e.textContent.trim(), press = e => e.click(), start = () => 0, look = null, leave = null, free: loose = false, jump = null, turn = null, read = false }) {
  host = $(host); const inside = host.classList.contains('lab-plot'), lay = make('div', 'aie-keys', `<i></i>${turn ? '' : `<span role="option" id="ak${number()}"></span><span role="option" id="ak${number()}"></span>`}`), ring = lay.firstChild, says = [...lay.querySelectorAll('span')];
  let at = -1, all = [], timer = 0, said = '', turnOf = 0;
  lay.tabIndex = 0; lay.setAttribute('role', turn ? 'slider' : 'listbox'); lay.setAttribute('aria-label', label); lay.dataset.hint = turn ? 'arrow keys: change' : read ? 'arrow keys: read the numbers' : 'arrow keys: choose · Enter: press'; host.dataset.keys = '';
  if (inside) host.append(lay); else { if (getComputedStyle(host.parentNode).position === 'static') host.parentNode.style.position = 'relative'; host.after(lay); }
  const shown = () => host.getClientRects().length > 0, now = () => (turn ? null : all[at]), box = () => (turn ? rect() : now() === undefined ? null : rect(now()));
  const sync = () => { const on = shown() && (turn ? !!rect() : (all = items()).length > 0); if (lay.hidden !== !on) lay.hidden = !on; return on; };
  /** Lay the layer over the host and the ring round the thing in hand. */
  function place() {
    if (!sync()) return; if (!inside) Object.assign(lay.style, { left: host.offsetLeft + 'px', top: host.offsetTop + 'px', width: host.offsetWidth + 'px', height: host.offsetHeight + 'px' });
    if (!turn) at = Math.max(0, Math.min(at, all.length - 1)); const r = box(), b = host.getBoundingClientRect(), seen = r && r.bottom > b.top && r.top < b.bottom; ring.hidden = !seen; if (!seen) return;
    const L = Math.max(r.left, b.left + 1), T = Math.max(r.top, b.top + 1), R = Math.min(r.right, b.right - 1), D = Math.min(r.bottom, b.bottom - 1), o = lay.getBoundingClientRect(); Object.assign(ring.style, { left: L - o.left - 2 + 'px', top: T - o.top - 2 + 'px', width: Math.max(8, R - L + 4) + 'px', height: Math.max(8, D - T + 4) + 'px' });
  }
  function tell() {
    if (turn) { lay.setAttribute('aria-valuetext', name()); return; } if (now() === undefined) return; const text = name(now()); if (text === said) return; said = text;
    const s = says[turnOf ^= 1]; s.textContent = text; s.setAttribute('aria-posinset', at + 1); s.setAttribute('aria-setsize', all.length); s.setAttribute('aria-selected', 'true'); says[turnOf ^ 1].textContent = ''; says[turnOf ^ 1].removeAttribute('aria-selected'); lay.setAttribute('aria-activedescendant', s.id);
  }
  /** Bring the thing in hand into its box and onto the screen, then ring it and name it. */
  function show() {
    let r = box(); if (!r) return place();
    for (let e = host; e && !e.classList.contains('lab-stage'); e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) { const b = e.getBoundingClientRect(); if (r.top < b.top + 4) e.scrollTop -= b.top + 14 - r.top; else if (r.bottom > b.bottom - 4) e.scrollTop += r.bottom - b.bottom + 14; r = box(); break; }
    const [hi, lo] = free(); if (r.top < hi) scrollBy(0, r.top - hi - 20); else if (r.bottom > lo) scrollBy(0, r.bottom - lo + 20);
    if (look) look(now()); place(); tell();
  }
  const mid = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  function go(key, far) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key]; if (turn) { turn(d[0], -d[1], far); return; }
    if (!loose && d[0]) { at = Math.max(0, Math.min(all.length - 1, at + d[0])); return; }
    const [x, y] = mid(box()), least = far && jump ? jump() : 1, B = all.map(it => { const r = rect(it); return r ? [...mid(r), r.bottom - r.top] : null; }); let best = -1, near = Infinity;
    if (loose) B.forEach((b, i) => { if (!b || i === at) return; const along = (b[0] - x) * d[0] + (b[1] - y) * d[1], off = Math.abs((b[0] - x) * d[1]) + Math.abs((b[1] - y) * d[0]), s = along + 2.2 * off; if (along >= least && s < near) { near = s; best = i; } });
    else { let line = Infinity; for (const b of B) if (b && (b[1] - y) * d[1] > 0.6 * b[2]) line = Math.min(line, (b[1] - y) * d[1]); B.forEach((b, i) => { if (b && Math.abs((b[1] - y) * d[1] - line) < 0.5 * b[2] && Math.abs(b[0] - x) < near) { near = Math.abs(b[0] - x); best = i; } }); }
    if (best >= 0) at = best;
  }
  lay.addEventListener('focus', () => { if (!turn) { all = items(); if (at < 0 || at >= all.length) at = Math.max(0, start()); } said = ''; show(); clearInterval(timer); timer = setInterval(() => { place(); tell(); }, 200); });
  lay.addEventListener('blur', () => { clearInterval(timer); if (leave) leave(); });
  lay.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return; const arrow = /^Arrow/.test(e.key), hit = e.key === 'Enter' || e.key === ' ';
    if (!arrow && !hit && !/^(Home|End|PageUp|PageDown)$/.test(e.key)) return; e.preventDefault(); e.stopPropagation(); if (!sync()) return;
    if (arrow) go(e.key, e.shiftKey); else if (turn) { if (!hit) turn(e.key === 'End' || e.key === 'PageUp' ? 1 : -1, 0, true); } else if (hit) { if (now() !== undefined) press(now()); }
    else at = { Home: 0, End: all.length - 1, PageUp: Math.max(0, at - 1), PageDown: Math.min(all.length - 1, at + 1) }[e.key];
    if (hit || turn) own = true; if (hit) said = ''; if (sync()) show();
  });
  layers.push({ sync }); requestAnimationFrame(sync); return { el: lay, sync };
}
/** The same for a Plot. spot(item) → [x, y, half its size], in pixels on the canvas. Hovering and pressing are the plot's own, as if a
    pointer had done it, and the tip it shows there is the name. */
export function plotKeys(plot, { spot, name, ...o }) {
  const c = plot.canvas, tip = plot.host.querySelector('.lab-tip'), send = (type, it) => { const q = spot(it); if (!q) return; const [x, y] = q, b = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent(type, { clientX: b.left + x, clientY: b.top + y, bubbles: true })); };
  const press = it => { c.setPointerCapture = () => {}; try { send('pointerdown', it); send('pointerup', it); } finally { delete c.setPointerCapture; } };                     // a pointer that does not exist cannot be captured
  return keyGroup(plot.host, { free: true, press, rect: it => { const q = spot(it); if (!q) return null; const [x, y, r = 9] = q, b = c.getBoundingClientRect(); return { left: b.left + x - r, right: b.left + x + r, top: b.top + y - r, bottom: b.top + y + r }; },
    look: o.turn ? null : it => send('pointermove', it), leave: () => plot.tip(null), name: name || (() => (tip.hidden ? '' : tip.textContent.replace(/\n/g, ', '))), ...o });
}

/** The dot of a Plot nearest to a place (`at`: what the plot's events give), or null when none is within `reach` pixels. xy(item) → [x, y]. */
export function nearestDot(plot, items, xy, at, reach = 22) {
  const b = plot.px(at.x, at.y); let best = null, far = reach;
  for (const it of items) { const a = plot.px(...xy(it)), d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < far) { far = d; best = it; } }
  return best;
}

/** Colour of the k-th word of a question: the kit's series colours in order. */
export const wordColor = k => theme.series(k % 8);
