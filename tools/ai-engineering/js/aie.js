// Page parts shared by the AI engineering pages (styles in aie.css): the question box and its word chips, the moving ranking,
// the card with one note open, the story panel, and small helpers for numbers and names. The maths is in text.js.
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

/** The card with one note open: its words marked and pressable, its heaviest words as bars, and an editor behind "edit".
    set({ id, title, text, mark, bars: [{ label, value, text, color }], foot }) draws it (mark: see noteHTML).
    onText(text): the open note is being rewritten. onNew(): "new note" was pressed. onPress(word): a word was pressed.
    Set card.editing to open or close the editor before the next set(). */
export function noteCard(parent, { onText, onNew, onPress } = {}) {
  const card = stageCard(parent, 'the note'), body = make('div'), btns = ui.row(card.head); let now = null;
  card.body.appendChild(body); if (onPress) onWord(body, onPress);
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
    them until hush(), which the page calls whenever something changes. words: { step, title, body, math } as in ui.story. */
export function storyCard(parent) {
  const s = ui.story(parent); let said = null;
  return { el: s.el, show(words) { s.set(said || words); }, say(words) { said = words; s.set(words); }, hush() { said = null; } };
}

/** The dot of a Plot nearest to a place (`at`: what the plot's events give), or null when none is within `reach` pixels. xy(item) → [x, y]. */
export function nearestDot(plot, items, xy, at, reach = 22) {
  const b = plot.px(at.x, at.y); let best = null, far = reach;
  for (const it of items) { const a = plot.px(...xy(it)), d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < far) { far = d; best = it; } }
  return best;
}

/** Colour of the k-th word of a question: the kit's series colours in order. */
export const wordColor = k => theme.series(k % 8);
