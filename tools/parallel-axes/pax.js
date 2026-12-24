// Parallel axes: a function as a fan of lines from an x axis to a y axis standing beside it, linked to its ordinary graph.
// Formulas go through expression-parser.js (loaded before this file as window.ExpressionParser): a parser that builds a
// tree and evaluates it with closures. Nothing a visitor types is ever run as code.
import { Plot, Transport, ui, theme, fmt, esc, alpha, mix, clamp, ticks } from '../../lab/lab.js';

const EP = window.ExpressionParser;
const PRESETS = [
  ['linear', 'straight line mx + b'], ['x^2', 'x²'], ['x^3 - 3x', 'x³ − 3x'], ['sin(x)', 'sin(x)'], ['exp(x)', 'eˣ'],
  ['1/x', '1/x'], ['|x|', '|x|'], ['tanh(2x)', 'tanh(2x)'], ['custom', 'type your own'],
];

export const S = {
  preset: 'linear', m: -0.5, b: 1, src: 'x^2', half: 3, n: 21,
  read: 'fwd', y0: 1, comp: false, gsrc: '0.5x + 1',
  probe: 1, hover: null, swept: 0,
  f: null, df: null, g: null, text: '', gtext: '', err: '', gerr: '',
};

/* ---------- the function ---------- */
export function sourceOf() { return S.preset === 'linear' ? `${S.m}*x + ${S.b}` : S.preset === 'custom' ? S.src : S.preset; }
function compileF() {
  const r = EP.parse(sourceOf());
  if (!r.ok) { S.err = r.error; return false; }
  S.err = ''; S.node = r.node; S.f = r.f; S.df = EP.derivative(r.node).f;
  S.text = S.preset === 'linear' ? EP.tidy(r.node).text : r.text;
  return true;
}
function compileG() {
  const r = EP.parse(S.gsrc);
  if (!r.ok) { S.gerr = r.error; return false; }
  S.gerr = ''; S.g = r.f; S.gtext = r.text.replace(/x/g, 'y');
  return true;
}
export const xs = () => Array.from({ length: S.n }, (_, i) => -S.half + 2 * S.half * i / (S.n - 1));
/** Is f a straight line on the range? Returns { m, b } read from two points and checked at nine more, else null. */
export function affine(f) {
  const a = -S.half, c = S.half, fa = f(a), fc = f(c);
  if (!Number.isFinite(fa) || !Number.isFinite(fc)) return null;
  const m = (fc - fa) / (c - a), b = fa - m * a;
  for (let i = 1; i <= 9; i++) { const x = a + (c - a) * i / 10, y = f(x); if (!Number.isFinite(y) || Math.abs(y - (m * x + b)) > 1e-9 * (1 + Math.abs(y))) return null; }
  return { m: Math.abs(m) < 1e-12 ? 0 : m, b: Math.abs(b) < 1e-12 ? 0 : b };
}
/** Where all the lines of x → mx + b meet, with the two axes d apart: u = d/(1 − m), height b/(1 − m). */
export function meetPoint(m, b, d = 1) { if (Math.abs(1 - m) < 1e-12) return null; return { u: d / (1 - m), v: b / (1 - m) }; }
/** Every x in the range with f(x) = y: a fine scan for sign changes, then bisection; jumps across a pole are thrown out.
    A curve that only touches the height y (sin x = 1) has no sign change, so near-touches are narrowed down separately.
    A whole stretch at height y comes back in .runs as [from, to] instead of as thousands of points. */
export function solve(f, y) {
  const out = [], runs = [], N = 2400, a = -S.half, c = S.half, X = i => a + (c - a) * i / N, g = x => f(x) - y;
  const V = Array.from({ length: N + 1 }, (_, i) => g(X(i))), near = (x, tol) => Math.abs(g(x)) < tol * (1 + Math.abs(y));
  for (let i = 0; i <= N; i++) {
    if (V[i] === 0) {
      let j = i; while (j < N && V[j + 1] === 0) j++;
      if (j - i >= 2) runs.push([X(i), X(j)]); else for (let k = i; k <= j; k++) out.push(X(k));
      i = j; continue;
    }
    if (i === N || !Number.isFinite(V[i]) || !Number.isFinite(V[i + 1]) || V[i + 1] === 0) continue;
    if ((V[i] > 0) !== (V[i + 1] > 0)) {
      let lo = X(i), hi = X(i + 1);
      for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2, m = g(mid); if (!Number.isFinite(m)) break; if ((m > 0) === (V[i] > 0)) lo = mid; else hi = mid; }
      const r = (lo + hi) / 2; if (near(r, 1e-7)) out.push(r);
    } else if (i > 0 && V[i - 1] * V[i] > 0 && Math.abs(V[i]) <= Math.abs(V[i - 1]) && Math.abs(V[i]) <= Math.abs(V[i + 1])) {
      let lo = X(i - 1), hi = X(i + 1);                 // the closest approach: does it reach y?
      for (let k = 0; k < 100; k++) { const p = lo + (hi - lo) / 3, q = hi - (hi - lo) / 3; if (Math.abs(g(p)) <= Math.abs(g(q))) hi = q; else lo = p; }
      const r = (lo + hi) / 2; if (near(r, 1e-13)) out.push(r);
    }
  }
  const pts = out.sort((p, q) => p - q).filter((x, i, L) => i === 0 || x - L[i - 1] > 1e-6);
  pts.runs = runs; return pts;
}
// The common vertical scale: the x range and every finite value, with poles capped so the picture stays readable.
function vRange() {
  let lo = -S.half, hi = S.half;
  const vals = [];
  for (let i = 0; i <= 200; i++) { const x = -S.half + 2 * S.half * i / 200, y = S.f(x); if (Number.isFinite(y)) vals.push(y); if (S.comp && S.g && Number.isFinite(y)) { const z = S.g(y); if (Number.isFinite(z)) vals.push(z); } }
  vals.sort((p, q) => p - q);
  if (vals.length) { const q = k => vals[Math.floor(k * (vals.length - 1))]; lo = Math.min(lo, q(0.02)); hi = Math.max(hi, q(0.98)); }
  const cap = 6 * S.half; lo = Math.max(lo, -cap); hi = Math.min(hi, cap);
  const pad = (hi - lo) * 0.06 || 1;
  return [lo - pad, hi + pad];
}
const colourOf = x => mix(theme.series(0), theme.series(1), (x + S.half) / (2 * S.half));

/* ---------- side panel ---------- */
const side = document.querySelector('#side');
const story = ui.story('#story');
const fCard = ui.card(side, 'The function');
const presetSel = ui.select(fCard, { label: 'f(x)', options: PRESETS, value: S.preset, onChange: v => { S.preset = v; showF(); changed(); } });
const linBox = document.createElement('div'); linBox.className = 'lab-stack'; fCard.appendChild(linBox);
const mSlider = ui.slider(linBox, { label: 'slope m', min: -3, max: 3, step: 0.1, value: S.m, format: v => fmt(v, 1), onInput: v => { S.m = Math.round(v * 10) / 10; changed(); } });
const bSlider = ui.slider(linBox, { label: 'intercept b', min: -3, max: 3, step: 0.1, value: S.b, format: v => fmt(v, 1), onInput: v => { S.b = Math.round(v * 10) / 10; changed(); } });
const typeBox = document.createElement('div'); typeBox.className = 'lab-stack'; fCard.appendChild(typeBox);
const typeRow = document.createElement('div'); typeRow.className = 'px-type'; typeBox.appendChild(typeRow);
const fInput = document.createElement('input'); fInput.className = 'lab-input is-mono'; fInput.id = 'f-input'; fInput.value = S.src; fInput.setAttribute('aria-label', 'f(x) ='); fInput.spellcheck = false; typeRow.appendChild(fInput);
ui.button(typeRow, { label: 'draw', kind: 'plain', onClick: () => applyTyped() });
fInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyTyped(); });
const fErr = document.createElement('div'); fErr.className = 'px-err'; fErr.id = 'f-err'; fErr.hidden = true; typeBox.appendChild(fErr);
const fShow = document.createElement('div'); fShow.className = 'px-formula'; fShow.id = 'f-show'; fCard.appendChild(fShow);
ui.slider(fCard, { label: 'x from −r to r', min: 1, max: 8, step: 0.5, value: S.half, format: v => '±' + fmt(v, 1), onInput: v => { S.half = v; changed(); } });
ui.slider(fCard, { label: 'lines', min: 5, max: 61, step: 2, value: S.n, format: v => String(Math.round(v)), onInput: v => { S.n = Math.round(v); changed(); } });

const rCard = ui.card(side, 'Read it');
const readSeg = ui.seg(rCard, { options: [['fwd', 'x → y'], ['inv', 'y → x (inverse)']], value: S.read, onChange: v => { S.read = v; if (v === 'inv') inverseStory(); else probeStory(); draw(); } });
const compCheck = ui.check(rCard, { label: 'add a third axis z = g(y)', value: S.comp, onChange: v => { S.comp = v; showG(); changed(); } });
const gBox = document.createElement('div'); gBox.className = 'lab-stack'; rCard.appendChild(gBox);
const gRow = document.createElement('div'); gRow.className = 'px-type'; gBox.appendChild(gRow);
const gInput = document.createElement('input'); gInput.className = 'lab-input is-mono'; gInput.id = 'g-input'; gInput.value = S.gsrc; gInput.setAttribute('aria-label', 'g, written in x'); gInput.spellcheck = false; gRow.appendChild(gInput);
ui.button(gRow, { label: 'use g', kind: 'plain', onClick: () => applyG() });
gInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyG(); });
const gErr = document.createElement('div'); gErr.className = 'px-err'; gErr.id = 'g-err'; gErr.hidden = true; gBox.appendChild(gErr);
const gHint = document.createElement('div'); gHint.className = 'lab-field-hint'; gHint.textContent = 'type g with x as its input; it is applied to y'; gBox.appendChild(gHint);

const tCard = ui.card(side, 'Draw the lines one by one');
const transport = new Transport(tCard, { speed: 5, onStep: stepOnce, onReset: () => { S.swept = 0; story.set({ step: 'ready', title: 'All lines faint again', body: 'Press <b>step</b> to draw the lines one at a time, left to right, with the spacing of each against the one before.' }); draw(); } });
const read = ui.readout(tCard, [['x', 'x'], ['fx', 'f(x)'], ['d', 'f′(x)'], ['pt', 'meeting point']]);

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Find the meeting point', text: 'y = −2x + 3: every line passes through one point. Where?', run: () => { setLinear(-2, 3); story.set({ step: 'try this', title: 'Every line through one point', body: 'Follow the lines: they all cross at a single point between the axes. The readout gives it; the story below shows the arithmetic.', math: pointMath() }); } },
  { title: 'Slope 1: no meeting point', text: 'y = x + 1 shifts everything up by 1. Parallel lines never meet.', run: () => { setLinear(1, 1); story.set({ step: 'try this', title: 'Parallel lines', body: 'With slope 1 every x moves by the same amount, so every line is parallel and there is no meeting point: u = 1/(1 − m) would divide by zero.' }); } },
  { title: 'See the derivative', text: 'x³ − 3x: lines bunch where it is flat and cross where it falls.', run: () => { setPreset('x^3 - 3x'); S.probe = 1; transport.reset(); transport.run(); } },
  { title: 'Inverse: one y, two x', text: 'Read x² backwards from y = 4.', run: () => { setPreset('x^2'); S.y0 = 4; readSeg.set('inv'); } },
]);

function setLinear(m, b) { S.preset = 'linear'; presetSel.set('linear', true); S.m = m; S.b = b; mSlider.set(m, true); bSlider.set(b, true); showF(); changed(); }
function setPreset(p) { S.preset = p; presetSel.set(p, true); showF(); changed(); }
function applyTyped() {
  const r = EP.parse(fInput.value);
  if (!r.ok) { fErr.textContent = r.error; fErr.hidden = false; story.set({ step: 'not drawn', title: 'That formula could not be read', body: esc(r.error) }); return; }
  fErr.hidden = true; S.src = fInput.value; S.preset = 'custom'; presetSel.set('custom', true); showF(); changed();
}
function applyG() {
  const old = S.gsrc; S.gsrc = gInput.value;
  if (!compileG()) { gErr.textContent = S.gerr; gErr.hidden = false; S.gsrc = old; compileG(); return; }
  gErr.hidden = true; changed();
}
function showF() { linBox.hidden = S.preset !== 'linear'; typeBox.hidden = S.preset !== 'custom'; }
function showG() { gBox.hidden = !S.comp; }

/* ---------- the parallel axes ---------- */
const NAMES = 0.07;      // the share of the picture's height kept for the axis names
const uRange = () => (S.comp ? [-0.25, 2.25] : [-0.3, 1.3]);
const pax = new Plot('#pax', {
  x: [-0.3, 1.3], y: [-3, 3], axes: false, grid: false, title: 'parallel axes', pad: [28, 10, 10, 10],
  draw(p) {
    if (!S.f) return;
    const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), gilt = theme.c('--gilt');
    const [base, v1] = p.view.y, v0 = base + NAMES * (v1 - base), X = xs(), lin = affine(S.f);   // the axes stop above a strip that holds their names
    // the axes and their ticks
    const axesU = S.comp ? [0, 1, 2] : [0, 1];
    for (const u of axesU) { p.line(u, v0, u, v1, { color: muted, width: 2 }); }
    for (const t of ticks(v0, v1, 8)) for (const u of axesU) { p.line(u - 0.012, t, u + 0.012, t, { color: muted, width: 1.2 }); p.text(u, t, String(+t.toPrecision(4)), { dx: u === 0 ? -8 : 8, align: u === 0 ? 'right' : 'left', size: 10.5, color: faint, mono: true }); }
    ['x', 'y = f(x)', 'z = g(y)'].slice(0, axesU.length).forEach((t, i) => p.text(i, base, t, { dy: -5, align: 'center', size: 12.5, color: ink, baseline: 'bottom', bg: true }));
    // straight line: extend every line faintly so the meeting point shows, even outside the axes
    if (lin && S.read === 'fwd' && !S.comp) {
      const [u0, u1] = p.view.x;
      for (const x of X) { const y = lin.m * x + lin.b; p.line(u0, x + u0 * (y - x), u1, x + u1 * (y - x), { color: colourOf(x), alpha: 0.25, width: 1 }); }
    }
    // the lines x → f(x) (and f(x) → g(f(x)))
    X.forEach((x, i) => {
      const y = S.f(x), solid = i < S.swept, c = colourOf(x);
      if (!Number.isFinite(y)) { p.dot(0, x, { color: faint, r: 3, shape: 'cross', ring: false }); return; }
      const a = solid || S.swept === 0 ? 1 : 0.28, w = S.hover === i ? 3.2 : solid ? 2 : 1.6;
      p.line(0, x, 1, y, { color: c, width: w, alpha: S.swept === 0 ? 0.75 : a });
      if (S.comp && S.g) { const z = S.g(y); if (Number.isFinite(z)) p.line(1, y, 2, z, { color: c, width: w, alpha: S.swept === 0 ? 0.75 : a, dash: [6, 3] }); }
    });
    // the meeting point(s)
    if (lin && S.read === 'fwd') {
      const mp = meetPoint(lin.m, lin.b);
      if (mp) {
        const [u0, u1] = p.view.x, inside = mp.u >= u0 && mp.u <= u1 && mp.v >= v0 && mp.v <= v1;
        if (inside) { p.dot(mp.u, mp.v, { color: gilt, r: 7, ringColor: ink }); p.text(mp.u, mp.v, `(${fmt(mp.u, 2)}, ${fmt(mp.v, 2)})`, { dx: 10, dy: -12, size: 12, color: ink, bg: true, mono: true }); }
        else { const eu = clamp(mp.u, u0 + 0.02, u1 - 0.02), ev = clamp(mp.v, v0 + (v1 - v0) * 0.04, v1 - (v1 - v0) * 0.04); p.dot(eu, ev, { color: gilt, r: 6, shape: mp.u > u1 ? 'triangle' : 'down', ringColor: ink }); p.text(eu, ev, `meets off screen at u = ${fmt(mp.u, 2)}`, { dx: mp.u > u1 ? -10 : 10, dy: -14, align: mp.u > u1 ? 'right' : 'left', size: 11.5, color: ink, bg: true }); }
      }
      if (S.comp && S.g) { const lg = affine(S.g); if (lg) { const mg = meetPoint(lg.m, lg.b); if (mg && 1 + mg.u > p.view.x[0] && 1 + mg.u < p.view.x[1] && mg.v > v0 && mg.v < v1) p.dot(1 + mg.u, mg.v, { color: gilt, r: 6, shape: 'diamond', ringColor: ink }); } }
    }
    // the probe x (forward) or the chosen y (inverse)
    if (S.read === 'fwd') {
      const y = S.f(S.probe);
      if (Number.isFinite(y)) { p.line(0, S.probe, 1, y, { color: ink, width: 2.6 }); p.dot(1, y, { color: ink, r: 4, ring: false }); if (S.comp && S.g && Number.isFinite(S.g(y))) { p.line(1, y, 2, S.g(y), { color: ink, width: 2.6, dash: [6, 3] }); p.dot(2, S.g(y), { color: ink, r: 4, ring: false }); } }
      p.dot(0, S.probe, { color: gilt, r: 7, ringColor: ink });
    } else {
      const sol = solve(S.f, S.y0);
      for (const [r0, r1] of sol.runs) { p.line(0, r0, 0, r1, { color: gilt, width: 6 }); for (const x of [r0, (r0 + r1) / 2, r1]) p.arrow(1, S.y0, 0, x, { color: gilt, width: 2.4, head: 10 }); }
      for (const x of sol) p.arrow(1, S.y0, 0, x, { color: gilt, width: 2.4, head: 10 });
      p.dot(1, S.y0, { color: gilt, r: 7, ringColor: ink });
      if (!sol.length && !sol.runs.length) p.text(1, S.y0, 'no x lands here', { dx: -12, align: 'right', size: 12, color: ink, bg: true });
    }
  },
});
pax.draggable(() => (S.read === 'fwd' ? [{ x: 0, y: S.probe }] : [{ x: 1, y: S.y0 }]), {
  radius: 18,
  onDrag: (_, __, at) => { if (S.read === 'fwd') { S.probe = clamp(+at.y.toFixed(2), -S.half, S.half); probeStory(); } else { S.y0 = +at.y.toFixed(2); inverseStory(); } draw(); },
});
pax.on('move', at => { const i = nearestLine(at); if (i !== S.hover) { S.hover = i; draw(); if (i !== null && S.read === 'fwd') hoverRead(xs()[i]); } });
pax.on('leave', () => { if (S.hover !== null) { S.hover = null; draw(); } });
pax.on('click', at => { const i = nearestLine(at); if (i !== null && S.read === 'fwd') { S.probe = xs()[i]; probeStory(); draw(); } });
// The line nearest the pointer (in pixels), if it is within 10 px.
function nearestLine(at) {
  if (at.x < -0.02 || at.x > 1.02) return null;
  const P = pax.px(at.x, at.y); let best = null, bd = 10;
  xs().forEach((x, i) => {
    const y = S.f(x); if (!Number.isFinite(y)) return;
    const A = pax.px(0, x), B = pax.px(1, y), dx = B[0] - A[0], dy = B[1] - A[1], t = clamp(((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / (dx * dx + dy * dy), 0, 1);
    const d = Math.hypot(A[0] + t * dx - P[0], A[1] + t * dy - P[1]); if (d < bd) { bd = d; best = i; }
  });
  return best;
}

/* ---------- the ordinary graph ---------- */
const graph = new Plot('#graph', {
  x: [-3, 3], y: [-3, 3], xLabel: 'x', yLabel: 'y', title: 'the ordinary graph',
  draw(p) {
    if (!S.f) return;
    const ink = theme.c('--ink'), gilt = theme.c('--gilt'), faint = theme.c('--ink-faint');
    p.line(p.view.x[0], 0, p.view.x[1], 0, { color: faint, width: 1 }); p.line(0, p.view.y[0], 0, p.view.y[1], { color: faint, width: 1 });
    p.fn(x => (Math.abs(x) <= S.half + 1e-9 ? S.f(x) : NaN), { color: ink, width: 2.2, samples: 800 });
    xs().forEach((x, i) => { const y = S.f(x); if (Number.isFinite(y)) p.dot(x, y, { color: colourOf(x), r: S.hover === i ? 6.5 : 4, alpha: i < S.swept || S.swept === 0 ? 1 : 0.4 }); });
    if (S.read === 'fwd') {
      const y = S.f(S.probe);
      if (Number.isFinite(y)) {
        p.line(S.probe, 0, S.probe, y, { color: gilt, width: 1.4, dash: [4, 4] }); p.line(S.probe, y, p.view.x[0], y, { color: gilt, width: 1.4, dash: [4, 4] });
        const d = S.df(S.probe); if (Number.isFinite(d)) { const h = S.half * 0.25; p.line(S.probe - h, y - d * h, S.probe + h, y + d * h, { color: alpha(gilt, 0.9), width: 2 }); }
      }
      p.dot(S.probe, Number.isFinite(y) ? y : 0, { color: gilt, r: 7, ringColor: ink });
    } else {
      p.line(p.view.x[0], S.y0, p.view.x[1], S.y0, { color: gilt, width: 1.6, dash: [6, 4] });
      const back = solve(S.f, S.y0);
      for (const [r0, r1] of back.runs) p.line(r0, S.y0, r1, S.y0, { color: gilt, width: 5 });
      for (const x of back) { p.line(x, S.y0, x, 0, { color: gilt, width: 1.2, dash: [3, 3] }); p.dot(x, S.y0, { color: gilt, r: 6, ringColor: ink }); }
    }
  },
});
graph.draggable(() => (S.read === 'fwd' ? [{ x: S.probe, y: Number.isFinite(S.f(S.probe)) ? S.f(S.probe) : 0 }] : []), { radius: 18, onDrag: (_, __, at) => { S.probe = clamp(+at.x.toFixed(2), -S.half, S.half); probeStory(); draw(); } });
graph.on('move', at => {
  const X = xs(), step = 2 * S.half / (S.n - 1), i = Math.round((at.x + S.half) / step), ok = i >= 0 && i < X.length && Math.abs(X[i] - at.x) < step / 2;
  const ni = ok ? i : null; if (ni !== S.hover) { S.hover = ni; draw(); }
  graph.tip(`x ${fmt(at.x, 2)}\nf(x) ${fmt(S.f(at.x), 3)}`, at.x, at.y);
});
graph.on('leave', () => { graph.tip(null); if (S.hover !== null) { S.hover = null; draw(); } });
graph.on('click', at => { if (S.read === 'fwd') { S.probe = clamp(+at.x.toFixed(2), -S.half, S.half); probeStory(); draw(); } else { S.y0 = +at.y.toFixed(2); inverseStory(); draw(); } });

/* ---------- stories ---------- */
const plus = (v, d) => (v < 0 ? `− ${fmt(-v, d)}` : `+ ${fmt(v, d)}`);   // a term in a sum: "− 1.50", not "+ −1.50"
function pointMath() {
  const lin = affine(S.f); if (!lin) return '';
  const { m, b } = lin, mp = meetPoint(m, b), q = v => (v < 0 ? `(${fmt(v, 2)})` : fmt(v, 2));
  if (!mp) return `f(x) = ${fmt(m, 2)}x ${plus(b, 2)}: slope 1, so 1 − m = 0 and the lines are parallel`;
  return `a fraction u of the way across, the line from x is at height x + u·((m − 1)x + b)\nthe x drops out when 1 + u(m − 1) = 0, so u = 1/(1 − m) = 1/(1 − ${q(m)}) = <em>${fmt(mp.u, 3)}</em>\nheight there: u·b = b/(1 − m) = ${fmt(b, 2)}/${fmt(1 - m, 2)} = <em>${fmt(mp.v, 3)}</em>`;
}
function hoverRead(x) {
  const y = S.f(x), d = S.df(x);
  read.set('x', fmt(x, 2)); read.set('fx', Number.isFinite(y) ? fmt(y) : 'none'); read.set('d', Number.isFinite(d) ? fmt(d) : 'none');
}
const isOne = v => Math.abs(Math.abs(v) - 1) < 1e-9;
function probeStory() {
  const x = S.probe, y = S.f(x), d = S.df(x), lin = affine(S.f);
  hoverRead(x);
  if (!Number.isFinite(y)) { story.set({ step: `x = ${fmt(x, 2)}`, title: `f has no value at x = ${fmt(x, 2)}`, body: 'No line leaves this point of the x axis: the formula has no real value here (dividing by zero, a root of a negative number, a log of zero or less).' }); return; }
  let body = `The gold marker is x = <b>${fmt(x, 2)}</b>; its line lands at f(x) = <b>${fmt(y)}</b>. `;
  if (lin) body += lin.m === 1 ? 'Slope 1: every line is parallel to this one.' : 'This is a straight line, so every line, this one included, passes through the gold meeting point.';
  else if (isOne(d)) body += 'Here |f′(x)| = 1: neighbouring lines land <b>as far apart</b> as they started. ';
  else if (Number.isFinite(d)) body += Math.abs(d) < 1 ? `Here |f′(x)| = ${fmt(Math.abs(d))} < 1: neighbouring lines land <b>closer together</b> than they started. ` : `Here |f′(x)| = ${fmt(Math.abs(d))} > 1: neighbouring lines land <b>further apart</b> than they started. `;
  if (!lin && d < 0) body += 'And f′ is negative, so neighbours <b>cross</b> on the way over.';
  if (S.comp && S.g) { const z = S.g(y); body += Number.isFinite(z) ? ` The third axis carries it on to g(${fmt(y)}) = <b>${fmt(z)}</b>.` : ' g has no value there, so the line stops at the y axis.'; }
  const step = 2 * S.half / (S.n - 1);
  const math = lin ? pointMath() : `f(${fmt(x, 2)}) = <em>${fmt(y)}</em>,  f′(${fmt(x, 2)}) = ${S.df && Number.isFinite(d) ? fmt(d) : 'none'}\nlines ${fmt(step, 3)} apart on the x axis land about f′·${fmt(step, 3)} = <em>${Number.isFinite(d) ? fmt(d * step) : '—'}</em> apart`;
  story.set({ step: `x = ${fmt(x, 2)}`, title: `${fmt(x, 2)} goes to ${fmt(y)}`, body, math });
}
function inverseStory() {
  const sol = solve(S.f, S.y0);
  const list = [...sol.runs.map(([p, q]) => `every x from ${fmt(p, 2)} to ${fmt(q, 2)}`), ...sol.map(x => fmt(x, 3))].join(', ');
  const title = sol.runs.length ? `${sol.runs.length > 1 || sol.length ? 'Many' : `Every x from ${fmt(sol.runs[0][0], 2)} to ${fmt(sol.runs[0][1], 2)}`} give${sol.runs.length > 1 || sol.length ? '' : 's'} y = ${fmt(S.y0, 2)}` : !sol.length ? `No x gives y = ${fmt(S.y0, 2)}` : sol.length === 1 ? `Only x = ${fmt(sol[0], 3)} gives y = ${fmt(S.y0, 2)}` : `${sol.length} values of x give y = ${fmt(S.y0, 2)}`;
  const body = sol.runs.length ? 'A whole stretch of the x axis lands on this one height, so reading backwards cannot say which x it was: f has no inverse here.' : !sol.length ? 'Read from the right-hand axis back to the left: no line arrives at this height, so the inverse has no answer here.'
    : sol.length === 1 ? 'Read backwards, exactly one line arrives here, so going from y back to x has a single answer. If that is true at every height, f has an <b>inverse</b>: the same lines, read right to left.'
      : 'Several lines arrive at the same height, so reading backwards has more than one answer and f has no inverse on this range. Restrict x to a part where the lines never land on top of each other and it does.';
  const lin = affine(S.f); let math = `x with f(x) = ${fmt(S.y0, 2)}: ${list || 'none'}`;
  if (lin && lin.m !== 0) { const mi = 1 / lin.m, bi = -lin.b / lin.m, mp = meetPoint(mi, bi); math += `\ninverse: x = (y − b)/m = ${fmt(mi, 3)}·y ${plus(bi, 3)}${mp ? `\nits lines meet at u = ${fmt(mp.u, 3)} (= 1 − ${fmt(meetPoint(lin.m, lin.b)?.u ?? NaN, 3)}), height ${fmt(mp.v, 3)}: the same point, mirrored` : ''}`; }
  story.set({ step: 'reading backwards', title, body, math });
  const d = sol.length === 1 && !sol.runs.length ? S.df(sol[0]) : NaN;      // one x: its slope; several, or a stretch: no single slope to show
  read.set('x', sol.runs.length ? 'many' : list || 'none'); read.set('fx', fmt(S.y0, 2)); read.set('d', Number.isFinite(d) ? fmt(d) : '—');
}
function stepOnce() {
  const X = xs();
  if (S.swept >= X.length) return true;
  const i = S.swept++, x = X[i], y = S.f(x);
  S.probe = x; hoverRead(x);
  if (i === 0 || !Number.isFinite(y) || !Number.isFinite(S.f(X[i - 1]))) {
    story.set({ step: `line ${i + 1} of ${X.length}`, title: Number.isFinite(y) ? `x = ${fmt(x, 2)} goes to ${fmt(y)}` : `x = ${fmt(x, 2)} has no value`, body: Number.isFinite(y) ? 'The first line of a run. From the next one on, compare how far apart neighbouring lines start and land.' : 'The formula has no real value here, so no line is drawn.' });
  } else {
    const dx = x - X[i - 1], dy = y - S.f(X[i - 1]), r = dy / dx, d = S.df((x + X[i - 1]) / 2);
    const word = r < 0 ? 'crossed the line before it' : isOne(r) ? 'landed as far from the line before it as it started' : Math.abs(r) < 1 ? 'landed closer to the line before it' : 'landed further from the line before it';
    story.set({ step: `line ${i + 1} of ${X.length}`, title: `x = ${fmt(x, 2)} goes to ${fmt(y)}: it ${word}`, body: `The gap on the right axis divided by the gap on the left is the slope of the chord between the two points; it is close to f′ half-way between them.`,
      math: `gap on x axis: ${fmt(x)} − ${fmt(X[i - 1])} = ${fmt(dx)}\ngap on y axis: ${fmt(y)} − ${fmt(S.f(X[i - 1]))} = ${fmt(dy)}\nratio = <em>${fmt(r)}</em>    f′(${fmt((x + X[i - 1]) / 2, 2)}) = <em>${Number.isFinite(d) ? fmt(d) : 'none'}</em>` });
  }
  draw();
  return S.swept >= X.length;
}

/* ---------- keeping the page in step ---------- */
function draw() {
  const lin = affine(S.f), mp = lin && meetPoint(lin.m, lin.b);
  read.set('pt', lin ? (mp ? `(${fmt(mp.u, 2)}, ${fmt(mp.v, 2)})` : 'parallel') : 'not a line', !!mp);
  pax.request(); graph.request();
}
function changed() {
  if (!compileF()) { fErr.textContent = S.err; fErr.hidden = false; return; }
  if (S.comp) compileG();
  fShow.innerHTML = `f(x) = ${esc(S.text)}` + (S.comp && S.g ? `<br>g(y) = ${esc(S.gtext)}` : '');
  const vr = vRange();
  pax.setView({ x: uRange(), y: [vr[0] - (vr[1] - vr[0]) * NAMES / (1 - NAMES), vr[1]] }); graph.setView({ x: [-S.half * 1.04, S.half * 1.04], y: vr });
  S.probe = clamp(S.probe, -S.half, S.half); S.swept = 0; S.hover = null; transport.rearm();
  if (S.read === 'inv') inverseStory(); else probeStory();
  draw();
}

showF(); showG();
compileG();
changed();
/** For the page test: the two pictures' axes right now (canvas pixels). */
export const geometry = () => ({ pax: { view: pax.view, rect: pax.rect }, graph: { view: graph.view, rect: graph.rect } });
