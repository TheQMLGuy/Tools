// Straight lines: one line through two points you drag, two lines and where they meet, a triangle and its four centres,
// and families of lines. Every number comes from straight-lines-engine.js (Line, StraightLinesEngine, TwoLineOperations,
// TriangleOperations, PairOfLines) and conic-core.js (CG). This file lays the page out and draws.
import { Plot, Transport, ui, theme, alpha, esc } from '../../../../lab/lab.js';
import { num, par, pt, eqText, draw } from '../conic-page.js';

const core = CG, V = core.V;
const SLE = StraightLinesEngine, TWO = TwoLineOperations;
const R = Math.PI / 180;

export const S = {
  mode: 'one',
  A: { x: -3, y: -1 }, B: { x: 2, y: 2.5 },          // line 1
  C: { x: -4, y: 3 }, D: { x: 4, y: -1.5 },          // line 2
  T: [{ x: -5, y: -3 }, { x: 6, y: -2 }, { x: -3, y: 3 }],      // triangle: lopsided on purpose, so the four centres spread out
  fam: 'point', K: { x: 1, y: 1 }, famSlope: 0.5,    // family: through the meeting point, or with one slope
  walk: 0, steps: 0, reveal: 0, famN: 3, topic: 'shape', tryStory: null, error: null, keepText: false,
};
const col = { l1: () => theme.series(0), l2: () => theme.series(1), tri: () => theme.series(2), G: () => theme.series(3), O: () => theme.series(4), I: () => theme.series(5), H: () => theme.series(6), fam: () => theme.series(0), bis: () => theme.c('--ink-faint') };
const MODES = [['one', 'one line'], ['two', 'two lines'], ['triangle', 'triangle'], ['family', 'family']];
const CENTRES = ['centroid', 'circumcentre', 'incentre', 'orthocentre', 'Euler line'];

/* ---------- what the engine says about the current picture ---------- */
const line1 = () => SLE.fromTwoPoints(S.A.x, S.A.y, S.B.x, S.B.y);
const line2 = () => SLE.fromTwoPoints(S.C.x, S.C.y, S.D.x, S.D.y);
const tri = () => new TriangleOperations(...S.T);
const famLines = () => {
  const out = [];
  if (S.fam === 'point') { const L1 = line1(), L2 = line2(); for (let i = 0; i < S.famN; i++) { const k = FAM_K[i % FAM_K.length]; out.push(TWO.getFamilyLine(L1, L2, k)); } }
  else for (let i = 0; i < S.famN; i++) out.push(SLE.fromSlopeIntercept(S.famSlope, FAM_C[i % FAM_C.length]));
  return out;
};
const FAM_K = [0, 1, -1, 2, -2, 0.5, -0.5, 3, -3, 0.25, -0.25, 5, -5];
const FAM_C = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5];
const slope = L => (L.isVertical ? 'none (vertical)' : num(L.m));
const lt = s => eqText(s);

/* ---------- layout ---------- */
const side = document.querySelector('#side');
const story = ui.story('#story');
const modeBody = ui.card(side, 'What to look at');
const modeSeg = ui.seg(modeBody, { options: MODES, value: S.mode, onChange: v => { S.mode = v; S.topic = 'shape'; S.tryStory = null; S.reveal = 0; transport.rearm(); refresh(); } });
const eqBody = ui.card(side, 'Type a line');
const mkInput = (label, id) => { const i = document.createElement('input'); i.className = 'lab-input is-mono'; i.id = id; i.spellcheck = false; i.autocomplete = 'off'; i.setAttribute('aria-label', label); eqBody.appendChild(i); return i; };
const in1 = mkInput('equation of line 1', 'sl-eq1'), in2 = mkInput('equation of line 2', 'sl-eq2');
const msg = document.createElement('p'); msg.className = 'cg-msg'; msg.hidden = true; eqBody.appendChild(msg);
ui.select(eqBody, { label: 'presets', value: '', options: [['', 'pick one…'], ...STRAIGHT_LINE_PRESETS.map((p, i) => [String(i), `${p.equation}   (${p.name.toLowerCase()})`])], onChange(v) { if (v === '') return; readEq(STRAIGHT_LINE_PRESETS[+v].equation, 1, true); document.querySelector('#side select').value = ''; } });
const famSlope = ui.slider(eqBody, { label: 'common slope of the family', min: -3, max: 3, step: 0.05, value: S.famSlope, format: v => num(v, 2), onInput: v => { S.famSlope = v; S.topic = 'family'; S.tryStory = null; refresh(); } });
const famSeg = ui.seg(eqBody, { label: 'family', options: [['point', 'through a point'], ['slope', 'same slope']], value: S.fam, onChange: v => { S.fam = v; S.famN = 3; S.topic = 'family'; S.tryStory = null; refresh(); } });

const tBody = ui.card(side, 'Step through it');
const transport = new Transport(tBody, { speed: 5, onStep: stepOnce, onReset: resetSteps });
const read = ui.readout(ui.card(side, 'The numbers'), [['a', ''], ['b', ''], ['c', ''], ['d', ''], ['e', ''], ['f', '']]);
const readLabels = [...read.el.querySelectorAll('dt')];
const formsBody = ui.card(side, 'Written every way');
const forms = document.createElement('dl'); forms.className = 'cg-forms'; formsBody.appendChild(forms);

/* ---------- the plot ---------- */
const plot = new Plot('#plot', { avoid: true,
  x: [-7, 7], y: [-5, 5], equal: true, xLabel: 'x', yLabel: 'y',
  draw(p) {
    const v = p.view, ink = theme.c('--ink');
    p.line(v.x[0], 0, v.x[1], 0, { color: theme.c('--plot-axis'), width: 1.25 });
    p.line(0, v.y[0], 0, v.y[1], { color: theme.c('--plot-axis'), width: 1.25 });
    if (S.mode === 'one') drawOne(p);
    else if (S.mode === 'two') drawTwo(p);
    else if (S.mode === 'triangle') drawTri(p);
    else drawFamily(p);
    for (const h of handles()) {
      p.dot(h.x, h.y, { r: 11, color: alpha(h.color, 0.2), ring: false });
      p.dot(h.x, h.y, { r: 6, color: h.color, ringColor: theme.c('--plot-ground'), shape: h.shape });
      p.text(h.x, h.y, h.label, { dx: 11, dy: -12, bg: true, weight: 740, color: ink });
    }
  },
});
function handles() {
  if (S.mode === 'one') return [{ ...S.A, k: 'A', label: 'A', color: col.l1() }, { ...S.B, k: 'B', label: 'B', color: col.l1() }];
  if (S.mode === 'two') return [{ ...S.A, k: 'A', label: 'A', color: col.l1() }, { ...S.B, k: 'B', label: 'B', color: col.l1() }, { ...S.C, k: 'C', label: 'C', color: col.l2(), shape: 'square' }, { ...S.D, k: 'D', label: 'D', color: col.l2(), shape: 'square' }];
  if (S.mode === 'triangle') return S.T.map((q, i) => ({ ...q, k: 'T' + i, label: 'ABC'[i], color: col.tri(), shape: 'triangle' }));
  return S.fam === 'point' ? [{ ...S.A, k: 'A', label: 'A', color: col.l1() }, { ...S.B, k: 'B', label: 'B', color: col.l1() }, { ...S.C, k: 'C', label: 'C', color: col.l2(), shape: 'square' }, { ...S.D, k: 'D', label: 'D', color: col.l2(), shape: 'square' }] : [];
}
plot.draggable(handles, {
  radius: 15,
  onDrag(h, i, at) {
    transport.pause();
    const k = h.k, other = { A: 'B', B: 'A', C: 'D', D: 'C' }[k];
    if (other && V.dist(at, S[other]) < 0.05) return;            // two points on top of each other fix no line
    if (k.startsWith('T')) S.T[+k[1]] = { x: at.x, y: at.y }; else S[k] = { x: at.x, y: at.y };
    S.topic = 'shape'; S.tryStory = null; S.keepText = false; S.error = null; refresh();
  },
});
plot.on('move', at => plot.tip(`x ${num(at.x, 2)}\ny ${num(at.y, 2)}`, at.x, at.y));
plot.on('leave', () => plot.tip(null));

const segText = (p, A, B, text, color) => draw.seg(p, A, B, color, text, { width: 2 });
function walkPoint() { const d = V.unit(V.sub(S.B, S.A)); return V.add(S.A, d, S.walk); }
function drawOne(p) {
  const L = line1(), ink = theme.c('--ink'), muted = theme.c('--ink-muted');
  p.abc(L.A, L.B, L.C, { color: col.l1(), width: 3 });
  // rise over run, drawn as a right triangle from A to B
  const corner = { x: S.B.x, y: S.A.y };
  p.line(S.A.x, S.A.y, corner.x, corner.y, { color: muted, width: 1.5, dash: [5, 4] });
  p.line(corner.x, corner.y, S.B.x, S.B.y, { color: muted, width: 1.5, dash: [5, 4] });
  p.text((S.A.x + corner.x) / 2, corner.y, `run ${num(S.B.x - S.A.x)}`, { align: 'center', dy: 13, bg: true, color: ink, size: 11.5 });
  p.text(corner.x, (corner.y + S.B.y) / 2, `rise ${num(S.B.y - S.A.y)}`, { dx: 8, bg: true, color: ink, size: 11.5 });
  if (L.xInt !== null && Number.isFinite(L.xInt)) draw.point(p, { x: L.xInt, y: 0 }, `x-intercept ${num(L.xInt)}`, { dy: 14, r: 4 });
  if (L.yInt !== null && Number.isFinite(L.yInt)) draw.point(p, { x: 0, y: L.yInt }, `y-intercept ${num(L.yInt)}`, { r: 4 });
  const foot = core.footOnLine(L, { x: 0, y: 0 });
  p.line(0, 0, foot.x, foot.y, { color: muted, width: 1.25, dash: [2, 4] });
  if (S.steps) { const P = walkPoint(); p.line(S.A.x, S.A.y, P.x, S.A.y, { color: theme.c('--gilt-ink'), width: 1.5 }); p.line(P.x, S.A.y, P.x, P.y, { color: theme.c('--gilt-ink'), width: 1.5 }); p.dot(P.x, P.y, { r: 6.5, color: theme.c('--gilt'), ringColor: ink }); p.text(P.x, P.y, 'P', { dx: 10, dy: 12, bg: true, weight: 760 }); }
}
function drawTwo(p) {
  const L1 = line1(), L2 = line2(), X = TWO.getIntersection(L1, L2);
  if (X && !TWO.areParallel(L1, L2)) for (const b of TWO.getAngleBisectors(L1, L2)) p.abc(b.A, b.B, b.C, { color: col.bis(), width: 1.25, dash: [3, 5] });
  p.abc(L1.A, L1.B, L1.C, { color: col.l1(), width: 3 });
  p.abc(L2.A, L2.B, L2.C, { color: col.l2(), width: 3 });
  if (X) {
    // the acute angle, as an arc: from line 1's direction to whichever way along line 2 is less than 90° from it
    const ang = TWO.angleBetween(L1, L2), d1 = V.unit(V.sub(S.B, S.A)); let d2 = V.unit(V.sub(S.D, S.C));
    if (V.dot(d1, d2) < 0) d2 = V.mul(d2, -1);
    const s0 = -Math.atan2(d1.y, d1.x), s1 = -Math.atan2(d2.y, d2.x), turn = Math.atan2(Math.sin(s1 - s0), Math.cos(s1 - s0));
    const g = p.g, q = p.px(X.x, X.y); g.beginPath(); g.arc(q[0], q[1], 26, s0, s0 + turn, turn < 0); g.strokeStyle = theme.c('--gilt-ink'); g.lineWidth = 2; g.setLineDash([]); g.stroke();
    draw.point(p, X, `meet ${pt(X)}`, { r: 5.5 });
    p.text(X.x, X.y, `${num(ang / R, 2)}°`, { dx: 30, dy: 18, bg: true, weight: 720, color: theme.c('--ink') });
  } else if (TWO.areParallel(L1, L2) && !TWO.areCoincident(L1, L2)) {
    const f1 = core.footOnLine(L1, { x: 0, y: 0 }), f2 = core.footOnLine(L2, f1);
    segText(p, f1, f2, `gap ${num(TWO.distanceBetweenParallel(L1, L2))}`, theme.c('--gilt-ink'));
  }
}
function drawTri(p) {
  const t = tri(), [A, B, C] = S.T, ink = theme.c('--ink');
  p.path([A, B, C], { close: true, color: col.tri(), width: 3, fill: alpha(col.tri(), 0.08) });
  if (t.isDegenerate()) return;
  const show = k => S.reveal === 0 || S.reveal > k;
  const G = t.getCentroid(), O = t.getCircumcentre(), I = t.getIncentre(), H = t.getOrthocentre();
  if (S.reveal === 1) for (const m of t.getMedians()) p.line(m.from.x, m.from.y, m.to.x, m.to.y, { color: col.G(), width: 1.5, dash: [5, 4] });
  if (S.reveal === 2) { p.circle(O.x, O.y, t.getCircumradius(), { color: col.O(), width: 1.5, dash: [5, 4] }); for (const [P, Q] of [[B, C], [A, C], [A, B]]) {
    const m = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 }, along = V.unit(V.sub(Q, P)); let across = V.rot90(along);
    if (V.dot(across, V.sub(O, m)) < 0) across = V.mul(across, -1);
    p.line(m.x, m.y, O.x, O.y, { color: col.O(), width: 1.5, dash: [5, 4] }); draw.rightAngle(p, m, along, across);
  } }
  if (S.reveal === 3) { p.circle(I.x, I.y, t.getInradius(), { color: col.I(), width: 1.5, dash: [5, 4] }); for (const b of t.getAngleBisectors()) p.line(b.from.x, b.from.y, b.to.x, b.to.y, { color: col.I(), width: 1.5, dash: [5, 4] }); }
  if (S.reveal === 4) for (const a of t.getAltitudes()) { p.line(a.from.x, a.from.y, a.foot.x, a.foot.y, { color: col.H(), width: 1.5, dash: [5, 4] }); p.abc(a.side.A, a.side.B, a.side.C, { color: theme.c('--ink-faint'), width: 1, alpha: 0.6 }); }
  const euler = t.getEulerLine();
  if (euler && (S.reveal === 0 || S.reveal >= 5)) p.abc(euler.A, euler.B, euler.C, { color: theme.c('--ink-muted'), width: 1.5, dash: [10, 5] });
  const mark = (P, name, c, k, dy) => { if (P && show(k)) { p.dot(P.x, P.y, { r: 6, color: c(), ringColor: ink, shape: 'diamond' }); p.text(P.x, P.y, name, { dx: 10, dy, bg: true, weight: 740, color: ink }); } };
  mark(G, 'G', col.G, 0, -12); mark(O, 'O', col.O, 1, 14); mark(I, 'I', col.I, 2, -12); mark(H, 'H', col.H, 3, 14);
}
function drawFamily(p) {
  const L = famLines();
  L.forEach((m, i) => p.abc(m.A, m.B, m.C, { color: theme.series(i % 8), width: i === L.length - 1 ? 3 : 2, alpha: i === L.length - 1 ? 1 : 0.7 }));
  if (S.fam === 'point') {
    const X = TWO.getIntersection(line1(), line2());
    const L1 = line1(), L2 = line2();
    p.abc(L1.A, L1.B, L1.C, { color: theme.c('--ink'), width: 1.25, dash: [6, 4] }); p.abc(L2.A, L2.B, L2.C, { color: theme.c('--ink'), width: 1.25, dash: [6, 4] });
    if (X) draw.point(p, X, `every member passes ${pt(X)}`, { r: 6 });
  }
}

/* ---------- step / run / reset ---------- */
function stepOnce() {
  S.steps++; S.tryStory = null;
  if (S.mode === 'triangle') { S.reveal = Math.min(5, S.reveal + 1); S.topic = 'centre'; refresh(); return S.reveal >= 5; }
  if (S.mode === 'family') { S.famN = Math.min(FAM_K.length, S.famN + 1); S.topic = 'family'; refresh(); return S.famN >= (S.fam === 'point' ? FAM_K.length : FAM_C.length); }
  S.walk += 0.4; if (S.walk > 9) S.walk = -5; S.topic = 'walk'; refresh(); return false;
}
function resetSteps() { S.steps = 0; S.walk = 0; S.reveal = 0; S.famN = 3; S.topic = S.mode === 'triangle' ? 'centre' : S.mode === 'family' ? 'family' : 'walk'; S.tryStory = null; refresh(); }

/* ---------- typing a line ---------- */
function placeOn(L, P1, P2) {
  // two handles on the line, either side of the point of it nearest the origin
  const f = core.footOnLine(L, { x: 0, y: 0 }), d = V.unit({ x: L.B, y: -L.A }), s = d.x < 0 || (d.x === 0 && d.y < 0) ? -1 : 1;
  S[P1] = V.add(f, d, -2.5 * s); S[P2] = V.add(f, d, 2.5 * s);
}
function readEq(text, which, fresh) {
  const L = SLE.parseEquation(text);
  if (L.error) {
    if (L.secondDegree) {
      const pair = PairOfLines.fromCoefficients(L.secondDegree);
      if (!pair.error) { placeOn(pair.line1, 'A', 'B'); placeOn(pair.line2, 'C', 'D'); S.mode = 'two'; S.topic = 'pair'; S.pair = { text, pair }; S.keepText = false; msg.hidden = true; S.error = null; refresh(); return true; }
      return fail(pair.error, text);
    }
    return fail(L.error, text);
  }
  placeOn(L, which === 1 ? 'A' : 'C', which === 1 ? 'B' : 'D');
  if (which === 2 && S.mode === 'one') S.mode = 'two';
  if (which === 1 && S.mode !== 'two' && S.mode !== 'family') S.mode = 'one';
  (which === 1 ? in1 : in2).value = text; S.keepText = true; msg.hidden = true; S.error = null; S.topic = 'shape'; S.tryStory = null;
  refresh(); return true;
}
function fail(text, typed) { msg.textContent = text; msg.hidden = false; S.error = { text, typed }; S.topic = 'error'; refresh(); return false; }
for (const [inp, w] of [[in1, 1], [in2, 2]]) {
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); readEq(inp.value, w); } });
  inp.addEventListener('input', () => { const L = SLE.parseEquation(inp.value); if (L.error) { msg.textContent = L.error; msg.hidden = false; return; } placeOn(L, w === 1 ? 'A' : 'C', w === 1 ? 'B' : 'D'); if (w === 2 && S.mode === 'one') S.mode = 'two'; msg.hidden = true; S.keepText = true; S.topic = 'shape'; S.tryStory = null; refresh(); });
}

/* ---------- the numbers and the words ---------- */
function setRead(rows) { rows = rows.concat(Array(6).fill(['', ''])).slice(0, 6); rows.forEach(([k, v, g], i) => { readLabels[i].textContent = k; read.set('abcdef'[i], v, g); readLabels[i].parentElement.hidden = !k; }); }
function formsOf(L) {
  const e = L.getEquations(), out = [];
  if (e.slopeIntercept) out.push(['slope-intercept  y = mx + c', e.slopeIntercept]);
  out.push(['general  Ax + By + C = 0', e.general]);
  if (!L.isVertical) out.push(['point-slope  y − y₁ = m(x − x₁)', `y − ${par(S.A.y)} = ${num(L.m)}(x − ${par(S.A.x)})`]);
  out.push(['two-point', `(y − ${par(S.A.y)})(${num(S.B.x)} − ${par(S.A.x)}) = (x − ${par(S.A.x)})(${num(S.B.y)} − ${par(S.A.y)})`]);
  if (e.intercept) out.push(['intercept  x/a + y/b = 1', e.intercept.replace(/-/g, '−')]);
  out.push(['normal  x cos α + y sin α = p', e.normal]);
  return out;
}
function storyOne(L) {
  const dx = S.B.x - S.A.x, dy = S.B.y - S.A.y, n = Math.hypot(L.A, L.B);
  return {
    title: L.isVertical ? `A vertical line: x = ${num(S.A.x)}, no slope` : `Slope ${num(L.m)}: up ${num(Math.abs(L.m))} for every 1 across${L.m < 0 ? ' (down, since it is negative)' : ''}`,
    body: `Two points fix a line. Its <b>slope</b> is rise over run between them, the same between any two of its points. Where it crosses the axes are its <b>intercepts</b>. Drag A and B, or type an equation. ${L.isVertical ? 'Here the run is 0, and dividing by 0 gives no number: a vertical line has no slope.' : ''}`,
    math: `A = ${pt(S.A)}    B = ${pt(S.B)}\nslope m = (y₂ − y₁) ÷ (x₂ − x₁) = (${num(S.B.y)} − ${par(S.A.y)}) ÷ (${num(S.B.x)} − ${par(S.A.x)}) = ${num(dy)} ÷ ${num(dx)} = <em>${slope(L)}</em>` +
      (L.isVertical ? '' : `\nangle with the x-axis = arctan ${par(L.m)} = <em>${num(L.inclination, 2)}°</em>\ny-intercept c = y₁ − m x₁ = ${num(S.A.y)} − ${par(L.m)} × ${par(S.A.x)} = <em>${num(L.yInt)}</em>`) +
      (L.xInt !== null ? `\nx-intercept: set y = 0 → x = <em>${num(L.xInt)}</em>` : '') +
      `\ndistance from the origin = |C| ÷ √(A² + B²) = ${num(Math.abs(L.C))} ÷ ${num(n)} = <em>${num(Math.abs(L.C) / n)}</em>`,
  };
}
function storyWalk(L) {
  const P = walkPoint(), run = P.x - S.A.x, rise = P.y - S.A.y;
  return {
    title: L.isVertical ? 'P climbs straight up: the run stays 0' : `From A to P: rise ÷ run = ${Math.abs(run) < 1e-9 ? '—' : num(rise / run)} again`,
    body: 'P walks along the line, a step at a time. Whatever point you stop at, rise over run back to A comes out the same number: that is what being a straight line means.',
    math: `P = ${pt(P)}\nrise ÷ run = (${num(P.y)} − ${par(S.A.y)}) ÷ (${num(P.x)} − ${par(S.A.x)}) = ${num(rise)} ÷ ${num(run)} = <em>${Math.abs(run) < 1e-9 ? 'undefined' : num(rise / run)}</em>    slope of the line = ${slope(L)}`,
  };
}
function storyTwo(L1, L2) {
  const X = TWO.getIntersection(L1, L2), det = L1.A * L2.B - L2.A * L1.B;
  if (TWO.areCoincident(L1, L2)) return { title: 'The two lines are the same line', body: 'Every point of one is on the other: infinitely many common points.', math: `${lt(L1.equation)}  and  ${lt(L2.equation)}` };
  if (!X) return {
    title: `Parallel: they never meet, ${num(TWO.distanceBetweenParallel(L1, L2))} apart`,
    body: 'Equal slopes mean the lines run side by side for ever. Solving the two equations together fails: the determinant is 0.',
    math: `line 1: ${lt(L1.equation)}    line 2: ${lt(L2.equation)}\ndeterminant A₁B₂ − A₂B₁ = ${num(L1.A)} × ${par(L2.B)} − ${par(L2.A)} × ${par(L1.B)} = <em>${num(det)}</em>\ngap = <em>${num(TWO.distanceBetweenParallel(L1, L2))}</em>`,
  };
  const ang = TWO.angleBetween(L1, L2) / R, perp = TWO.arePerpendicular(L1, L2);
  const tanLine = !L1.isVertical && !L2.isVertical && Math.abs(1 + L1.m * L2.m) > 1e-12 ? `\ntan θ = |(m₁ − m₂) ÷ (1 + m₁m₂)| = |(${num(L1.m)} − ${par(L2.m)}) ÷ (1 + ${par(L1.m)} × ${par(L2.m)})| = ${num(Math.abs((L1.m - L2.m) / (1 + L1.m * L2.m)))}  →  θ = <em>${num(ang, 2)}°</em>` : (perp && !L1.isVertical && !L2.isVertical ? `\nm₁ × m₂ = ${num(L1.m)} × ${par(L2.m)} = <em>${num(L1.m * L2.m)}</em>: at right angles` : '');
  return {
    title: perp ? `At right angles, meeting at ${pt(X)}` : `They meet at ${pt(X)}, at ${num(ang, 2)}°`,
    body: 'The meeting point is the one (x, y) that satisfies both equations at once. The dashed lines are the two <b>angle bisectors</b>: every point on them is equally far from both lines.',
    math: `line 1: ${lt(core.generalText(L1))}    line 2: ${lt(core.generalText(L2))}\nCramer: det = A₁B₂ − A₂B₁ = ${num(det)}\nx = (B₁C₂ − B₂C₁) ÷ det = <em>${num(X.x)}</em>    y = (A₂C₁ − A₁C₂) ÷ det = <em>${num(X.y)}</em>` + tanLine,
  };
}
function storyTri(t) {
  const [A, B, C] = S.T, s = t.sides;
  if (t.isDegenerate()) return { title: 'The three corners are on one line', body: 'A flat triangle has no area, and its circumcentre and orthocentre run off to infinity. Drag a corner off the line.', math: `area = ${num(t.getArea())}` };
  const G = t.getCentroid(), O = t.getCircumcentre(), I = t.getIncentre(), H = t.getOrthocentre();
  const k = S.reveal;
  const all = `G = ${pt(G)}   O = ${pt(O)}   I = ${pt(I)}   H = ${pt(H)}`;
  if (k === 1) return { title: `The centroid G = ${pt(G)}: where the medians meet`, body: 'A <b>median</b> joins a corner to the middle of the opposite side. All three meet at the <b>centroid</b>, the balance point, two thirds of the way down each median.', math: `G = ((x_A + x_B + x_C) ÷ 3, (y_A + y_B + y_C) ÷ 3) = ((${num(A.x)} + ${par(B.x)} + ${par(C.x)}) ÷ 3, (${num(A.y)} + ${par(B.y)} + ${par(C.y)}) ÷ 3) = <em>${pt(G)}</em>` };
  if (k === 2) return { title: `The circumcentre O = ${pt(O)}: as far from all three corners`, body: 'The <b>perpendicular bisectors</b> of the sides meet at the <b>circumcentre</b>, the centre of the circle through all three corners.', math: `OA = ${num(V.dist(O, A))}   OB = ${num(V.dist(O, B))}   OC = ${num(V.dist(O, C))}\nR = abc ÷ (4 × area) = ${num(s.a)} × ${num(s.b)} × ${num(s.c)} ÷ (4 × ${num(t.getArea())}) = <em>${num(t.getCircumradius())}</em>` };
  if (k === 3) return { title: `The incentre I = ${pt(I)}: as far from all three sides`, body: 'The <b>angle bisectors</b> meet at the <b>incentre</b>, the centre of the circle that touches all three sides from inside. Its formula weights each corner by the side opposite it.', math: `I = (a·A + b·B + c·C) ÷ (a + b + c)   with a = ${num(s.a)}, b = ${num(s.b)}, c = ${num(s.c)}\n  = <em>${pt(I)}</em>\nr = area ÷ half the perimeter = ${num(t.getArea())} ÷ ${num(t.getPerimeter() / 2)} = <em>${num(t.getInradius())}</em>` };
  if (k === 4) return { title: `The orthocentre H = ${pt(H)}: where the altitudes meet`, body: 'An <b>altitude</b> drops from a corner at right angles onto the opposite side, extended if need be. The three altitudes meet at the <b>orthocentre</b>, which leaves the triangle when an angle is obtuse.', math: t.getAltitudes().map(a => `${a.name}: ${lt(a.line.equation)}`).join('\n') + `\nH = <em>${pt(H)}</em>` };
  if (k === 5) {
    const OG = V.sub(G, O), OH = V.sub(H, O), cross = OG.x * OH.y - OG.y * OH.x;
    return { title: 'O, G and H lie on one line: the Euler line', body: 'For every triangle the circumcentre, centroid and orthocentre line up, and G sits a third of the way from O to H. The incentre joins them only when the triangle has two equal sides.', math: `OG = ${pt(OG)}   OH = ${pt(OH)}   OH ÷ OG = ${num(V.len(OH) / Math.max(1e-12, V.len(OG)))}\ncross product OG × OH = <em>${num(cross)}</em> (0 means in line)\n${t.getEulerLine() ? 'Euler line: ' + lt(t.getEulerLine().equation) : 'equilateral: all the centres are one point'}` };
  }
  const ang = t.getAngles();
  return { title: `Area ${num(t.getArea())}, four centres`, body: 'Drag the corners. Press <b>step</b> to build the centres one at a time: <span style="white-space:nowrap">G centroid,</span> O circumcentre, I incentre, H orthocentre.', math: `area = |x_A(y_B − y_C) + x_B(y_C − y_A) + x_C(y_A − y_B)| ÷ 2 = <em>${num(t.getArea())}</em>\nsides a = ${num(s.a)}, b = ${num(s.b)}, c = ${num(s.c)}   angles ${num(ang.A, 1)}°, ${num(ang.B, 1)}°, ${num(ang.C, 1)}° (sum ${num(ang.A + ang.B + ang.C, 1)}°)\n${all}` };
}
function storyFamily() {
  const L = famLines(), last = L[L.length - 1];
  if (S.fam === 'point') {
    const L1 = line1(), L2 = line2(), X = TWO.getIntersection(L1, L2);
    return { title: X ? `Every line L₁ + λL₂ = 0 passes through ${pt(X)}` : 'L₁ and L₂ are parallel: the family is parallel too', body: 'Add any multiple λ of one line\'s equation to the other\'s. The result is a line, and at the meeting point both equations are 0, so the sum is 0 there too. Press <b>step</b> for the next λ.', math: `L₁: ${lt(core.generalText(L1))}    L₂: ${lt(core.generalText(L2))}\nλ = ${num(last.lambda)}:  ${lt(core.generalText(last))}` + (X ? `\ncheck at ${pt(X)}: ${num(last.A)} × ${par(X.x)} + ${par(last.B)} × ${par(X.y)} + ${par(last.C)} = <em>${num(last.A * X.x + last.B * X.y + last.C)}</em>` : '') };
  }
  return { title: `${L.length} lines with slope ${num(S.famSlope, 2)}: all parallel`, body: 'Keep m and change c in y = mx + c: the line slides up and down without turning. Press <b>step</b> for the next c; slide the slope to turn the whole family.', math: L.map(m => lt(m.equation)).join('\n') };
}

function refresh() {
  modeSeg.set(S.mode, true); famSeg.set(S.fam, true);
  famSlope.el.hidden = !(S.mode === 'family' && S.fam === 'slope'); famSeg.el.hidden = S.mode !== 'family';
  in2.hidden = S.mode === 'one' || S.mode === 'triangle'; in1.hidden = S.mode === 'triangle';
  eqBody.parentElement.hidden = S.mode === 'triangle';
  const L1 = line1(), L2 = line2();
  if (!S.keepText && document.activeElement !== in1 && S.topic !== 'error') in1.value = L1.equation;
  if (!S.keepText && document.activeElement !== in2 && S.topic !== 'error') in2.value = L2.equation;
  if (S.topic !== 'error') msg.hidden = true;
  let F = [];
  if (S.mode === 'one') {
    setRead([['slope m', slope(L1), true], ['angle with x-axis', num(L1.inclination, 2) + '°'], ['x-intercept', L1.xInt === null ? 'none' : num(L1.xInt)], ['y-intercept', L1.yInt === null ? 'none' : num(L1.yInt)], ['from the origin', num(Math.abs(L1.C) / Math.hypot(L1.A, L1.B))], ['A to B', num(V.dist(S.A, S.B))]]);
    F = formsOf(L1);
  } else if (S.mode === 'two') {
    const X = TWO.getIntersection(L1, L2);
    setRead([['line 1 slope', slope(L1)], ['line 2 slope', slope(L2)], ['meet at', X ? pt(X) : TWO.areCoincident(L1, L2) ? 'everywhere' : 'never', true], ['angle', X ? num(TWO.angleBetween(L1, L2) / R, 2) + '°' : '0°'], ['relation', TWO.areCoincident(L1, L2) ? 'the same line' : TWO.areParallel(L1, L2) ? 'parallel' : TWO.arePerpendicular(L1, L2) ? 'perpendicular' : 'crossing'], ['gap', TWO.areParallel(L1, L2) ? num(TWO.distanceBetweenParallel(L1, L2)) : '—']]);
    F = [['line 1', core.generalText(L1)], ['line 2', core.generalText(L2)], ...(TWO.getIntersection(L1, L2) ? TWO.getAngleBisectors(L1, L2).map(b => [`bisector of the ${b.bisects} angle`, core.generalText(b)]) : [])];
  } else if (S.mode === 'triangle') {
    const t = tri(), deg = t.isDegenerate(), c = f => (f ? pt(f) : 'none');
    setRead([['area', num(t.getArea()), true], ['centroid G', pt(t.getCentroid())], ['circumcentre O', c(t.getCircumcentre())], ['incentre I', pt(t.getIncentre())], ['orthocentre H', c(t.getOrthocentre())], ['R and r', deg ? '—' : `${num(t.getCircumradius())}, ${num(t.getInradius())}`]]);
    const e = deg ? null : t.getEulerLine();
    F = [['side BC', SLE.fromTwoPoints(S.T[1].x, S.T[1].y, S.T[2].x, S.T[2].y).equation], ['side CA', SLE.fromTwoPoints(S.T[2].x, S.T[2].y, S.T[0].x, S.T[0].y).equation], ['side AB', SLE.fromTwoPoints(S.T[0].x, S.T[0].y, S.T[1].x, S.T[1].y).equation], ['Euler line', e ? e.equation : 'none (equilateral, or flat)']];
  } else {
    const L = famLines();
    setRead([['members drawn', String(L.length)], [S.fam === 'point' ? 'newest λ' : 'newest c', S.fam === 'point' ? num(L[L.length - 1].lambda) : num(L[L.length - 1].c)], ['newest slope', slope(L[L.length - 1])]]);
    F = L.slice(-4).map(m => [S.fam === 'point' ? `λ = ${num(m.lambda)}` : `c = ${num(m.c)}`, m.equation]);
  }
  forms.innerHTML = F.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${eqText(v)}</dd></div>`).join('');
  let st;
  if (S.topic === 'error' && S.error) st = { step: 'not a line', title: 'That is not a straight line', body: esc(S.error.text) + ' The picture keeps the last line that worked.', math: `you typed:  ${esc(S.error.typed)}` };
  else if (S.tryStory) st = { step: 'try this', ...S.tryStory };
  else if (S.topic === 'pair') { const pr = S.pair.pair; st = { step: 'a pair of lines', title: `${esc(S.pair.text)} is two straight lines`, body: 'A second-degree equation whose left side factors into two first-degree pieces is a <b>pair of straight lines</b>: a point is on it when either piece is 0.', math: `line 1: ${lt(pr.line1.equation)}\nline 2: ${lt(pr.line2.equation)}\n${pr.parallel ? 'parallel' : `they meet at ${pt(pr.intersection)}, at ${num(pr.angle / R, 2)}°`}` }; }
  else if (S.mode === 'one') st = S.topic === 'walk' && S.steps ? { step: `step ${S.steps}`, ...storyWalk(L1) } : { step: 'one line', ...storyOne(L1) };
  else if (S.mode === 'two') st = { step: 'two lines', ...storyTwo(L1, L2) };
  else if (S.mode === 'triangle') st = { step: S.reveal ? `step ${S.reveal} of 5: ${CENTRES[S.reveal - 1]}` : 'triangle', ...storyTri(tri()) };
  else st = { step: 'family', ...storyFamily() };
  story.set(st);
  plot.request();
}

/* ---------- try this ---------- */
const setPts = o => Object.assign(S, o);
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Parallel lines never meet', text: 'Give both lines slope 1/2. The meeting point disappears and the gap between them is measured instead.', run: () => { setPts({ mode: 'two', A: { x: -4, y: -2 }, B: { x: 2, y: 1 }, C: { x: -3, y: 1.5 }, D: { x: 3, y: 4.5 } }); } },
  { title: 'Square on', text: 'Slopes 2 and −1/2 multiply to −1: the lines cross at exactly 90°.', run: () => { setPts({ mode: 'two', A: { x: -2, y: -3 }, B: { x: 1, y: 3 }, C: { x: -4, y: 2 }, D: { x: 4, y: -2 } }); } },
  { title: 'A vertical line', text: 'Line up A and B one above the other. The run is 0 and the slope does not exist.', run: () => { setPts({ mode: 'one', A: { x: 2, y: -2 }, B: { x: 2, y: 3 } }); } },
  { title: 'Centres in a row', text: 'An isosceles triangle: G, O, H and now I too all sit on its line of symmetry.', run: () => { setPts({ mode: 'triangle', T: [{ x: -3, y: -2 }, { x: 3, y: -2 }, { x: 0, y: 4 }], reveal: 0 }); return { title: 'Isosceles: all four centres on one line', body: 'Two equal sides make the triangle symmetric about the line through the top corner, x = 0. Each centre is defined symmetrically, so each must sit on that line: the incentre joins the Euler line. Drag a bottom corner and I steps off it at once.', math: `G = ${pt(tri().getCentroid())}   O = ${pt(tri().getCircumcentre())}   I = ${pt(tri().getIncentre())}   H = ${pt(tri().getOrthocentre())}` }; } },
  { title: 'Equilateral: one centre', text: 'Make all three sides equal. The four centres collapse into one point and the Euler line is gone.', run: () => { const r = 3.5; setPts({ mode: 'triangle', reveal: 0, T: [0, 1, 2].map(i => ({ x: r * Math.cos((90 + 120 * i) * R), y: r * Math.sin((90 + 120 * i) * R) - 0.5 })) }); } },
  { title: 'Lines through one point', text: 'Add multiples of one line to another: every result passes through the same point.', run: () => { setPts({ mode: 'family', fam: 'point', famN: 6 }); } },
  { title: 'A pair hidden in x² − 5xy + 6y² = 0', text: 'A second-degree equation that is really two lines.', run: () => { readEq('x² - 5xy + 6y² = 0', 1, true); } },
].map(it => ({ ...it, run: () => { transport.pause(); S.error = null; S.keepText = false; S.steps = 0; S.walk = 0; S.topic = 'shape'; S.tryStory = null; const out = it.run(); if (out) S.tryStory = out; transport.rearm(); refresh(); document.querySelector('#plot').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } })), 'show me');

window.slPage = { S, plot, line1, line2, tri, famLines, refresh, transport };
refresh();
