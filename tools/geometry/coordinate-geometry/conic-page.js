// The page layer shared by the four conic playgrounds (circle, parabola, ellipse, hyperbola), on the lab kit.
// Every number comes from the curve's engine or from conic-core.js (the global CG): this file only lays the page out,
// draws, and turns pointer moves into engine calls.
//
//   conicPage(spec) builds: the plot (curve, named parts, handles), the equation box and presets, a shape slider,
//   the definition walk (a point P that moves along the curve with its defining distances, on step / run / reset),
//   the parts read-out, the equation forms, the line tools (tangent and normal at P, a chord, a line you place,
//   tangents with a slope, tangents from an outside point), the story panel and the "Try this" list.
//   The spec (one per curve) says how to draw the curve and its parts, which handles exist and what dragging them does,
//   how P moves, and writes the story's words.
import { Plot, Transport, ui, theme, fmt, esc, alpha, clamp } from '../../../lab/lab.js';

const core = CG;            // conic-core.js, loaded as a classic script before this module
const V = core.V;

/* ---------- numbers as the page shows them ---------- */
/** A number: up to 3 decimals, trailing zeros dropped, a real minus sign. */
export const num = (v, d = 3) => {
  if (v === Infinity || v === -Infinity) return v > 0 ? '∞' : '−∞';
  if (typeof v !== 'number' || Number.isNaN(v)) return '—';
  return core.fmt(v, d).replace(/^-/, '−');
};
/** A number that follows an operator: negative numbers get brackets. */
export const par = (v, d = 3) => { const s = num(v, d); return s[0] === '−' ? `(${s})` : s; };
export const pt = (p, d = 3) => (p ? `(${num(p.x, d)}, ${num(p.y, d)})` : '—');
/** A line's slope as text: "∞ (vertical)" for a vertical line. */
/** One readout item that must not wrap inside itself; lines may break only between items. */
export const nb = text => String(text).replace(/ /g, '\u00a0');
export const slopeText = L => (L.isVertical || !Number.isFinite(L.slope) ? 'vertical' : num(L.slope));
/** An equation string from the engine, with real minus signs. */
export const eqText = s => esc(String(s)).replace(/(^|[\s(=])-(?=[\d.a-zθ√(])/g, '$1−').replace(/ - /g, ' − ');
const deg = r => r * 180 / Math.PI;

/* ---------- drawing helpers ---------- */
export const draw = {
  /** On a phone the plot is too narrow for "directrix x = −6.25": the name alone goes on the line, the equation is in the readouts. */
  lineName: (p, name, L) => (p.rect.W < 420 ? name : `${name} ${core.lineText(L)}`),
  /** A named point with a label. */
  point(p, at, label, o = {}) {
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return;
    p.dot(at.x, at.y, { r: o.r || 4.5, color: o.color || theme.c('--ink'), shape: o.shape });
    if (label) p.text(at.x, at.y, label, { dx: o.dx ?? 9, dy: o.dy ?? -11, bg: true, color: theme.c('--ink'), size: o.size || 12, weight: 680, align: o.align });
  },
  /** A segment with its length written at the middle. */
  seg(p, A, B, color, label, o = {}) {
    p.line(A.x, A.y, B.x, B.y, { color, width: o.width || 2.5, dash: o.dash });
    if (label) {
      const m = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, d = V.unit(V.sub(B, A)), side = o.side || 1;
      p.text(m.x, m.y, label, { bg: true, color: theme.c('--ink'), dx: -d.y * 14 * side * (o.flipX ? -1 : 1), dy: -d.x * 14 * side, align: 'center', weight: 700, mono: true, size: 12 });
    }
  },
  /** The little square that marks a right angle at `at`, between directions u and w (unit vectors in world units). */
  rightAngle(p, at, u, w, color) {
    const s = 10 / p.sx, a = V.add(at, u, s), b = V.add(V.add(at, u, s), w, s), c = V.add(at, w, s);
    p.path([a, b, c], { color: color || theme.c('--ink-muted'), width: 1.5 });
  },
  /** A label on a line, at the place in view where the line is nearest to `near`; no label when the line is out of view. */
  lineLabel(p, L, near, text, color) {
    const f = core.footOnLine(L, near), v = p.view, m = 0.06 * (v.x[1] - v.x[0]), d = V.unit({ x: L.B, y: -L.A });
    let lo = -Infinity, hi = Infinity;             // the stretch f + t d that lies inside the frame, a little in from its edges
    for (const [at, dir, [a, b], in_] of [[f.x, d.x, v.x, m], [f.y, d.y, v.y, m * 0.6]]) {
      if (Math.abs(dir) < 1e-9) { if (at < a || at > b) return; continue; }      // parallel to this pair of edges
      const s = (a + in_ - at) / dir, e = (b - in_ - at) / dir; lo = Math.max(lo, Math.min(s, e)); hi = Math.min(hi, Math.max(s, e));
    }
    if (!(lo <= hi)) return;
    const g = V.add(f, d, clamp(0, lo, hi));
    p.text(g.x, g.y, text.replace(/-/g, '−'), { bg: true, color: color ? theme.c('--ink') : theme.c('--ink-muted'), size: 11.5, weight: 700, dy: -9, ...(g.x + (6 + 6.5 * text.length) / p.sx > v.x[1] ? { dx: -6, align: 'right' } : { dx: 6 }) });
  },
};

/** Colours: the curve, the foci and focal distances, the directrix and the distance to it, and the line tools. */
export const col = {
  curve: () => theme.series(0), focus: () => theme.series(1), directrix: () => theme.series(4), tangent: () => theme.series(2),
  normal: () => theme.series(6), chord: () => theme.series(3), line: () => theme.series(5), axis: () => theme.c('--ink-faint'),
  gilt: () => theme.c('--gilt'), ink: () => theme.c('--ink'),
};

const TOOL_NAMES = { tangent: 'tangent & normal', chord: 'chord', line: 'a line', slope: 'slope', point: 'outside point' };

/* ---------- the page ---------- */
export function conicPage(spec) {
  const E = spec.engine;
  const S = {
    t: spec.t0, dir: 1, q: spec.q0, tool: 'tangent', topic: 'shape', m: spec.m0 ?? 1, steps: 0,
    Ept: { x: 0, y: 0 }, L1: { x: 0, y: 0 }, L2: { x: 0, y: 0 }, tryStory: null, error: null, now: {},
  };
  const side = document.querySelector('#side');
  const story = ui.story('#story');

  /* the equation */
  const eqBody = ui.card(side, 'The equation');
  const input = document.createElement('input');
  input.className = 'lab-input is-mono'; input.type = 'text'; input.spellcheck = false; input.autocomplete = 'off';
  input.setAttribute('aria-label', `equation of the ${spec.name}`); input.id = 'cg-eq';
  eqBody.appendChild(input);
  const msg = document.createElement('p'); msg.className = 'cg-msg'; msg.hidden = true; eqBody.appendChild(msg);
  const presetSel = ui.select(eqBody, {
    label: 'presets', value: '',
    options: [['', 'pick one…'], ...spec.presets.map((p, i) => [String(i), `${p.equation}   (${p.name.toLowerCase()})`])],
    onChange: v => { if (v !== '') { setEquation(spec.presets[+v].equation, true); presetSel.input.value = ''; } },
  });
  let slider = null;
  if (spec.slider) {
    slider = ui.slider(eqBody, { ...spec.slider, value: E.properties ? spec.slider.get() : spec.slider.min, onInput: v => { const err = spec.slider.set(v); if (err) return fail(err); S.keepText = false; S.topic = spec.slider.topic || 'shape'; S.tryStory = null; refresh(); } });
  }

  /* the definition walk */
  const defBody = ui.card(side, spec.defTitle || 'The definition, point by point');
  const transport = new Transport(defBody, {
    speed: 8,
    onStep() { S.t = spec.next(S.t, S); S.steps++; S.topic = 'walk'; S.tryStory = null; refresh(); return false; },
    onReset() { S.t = spec.t0; S.dir = 1; S.steps = 0; S.topic = 'walk'; S.tryStory = null; refresh(); },
  });
  const defRead = ui.readout(defBody, spec.defRead);

  /* the parts */
  const partsRead = ui.readout(ui.card(side, spec.partsTitle || 'Its parts'), spec.parts);

  /* the line tools */
  const toolBody = ui.card(side, 'Lines and the curve');
  const toolSeg = ui.seg(toolBody, { options: spec.tools.map(t => [t, TOOL_NAMES[t]]), value: S.tool, onChange: v => { S.tool = v; S.topic = 'tool'; S.tryStory = null; slopeSlider.el.hidden = v !== 'slope'; refresh(); } });
  const slopeSlider = ui.slider(toolBody, { label: 'slope m of the tangents', min: -4, max: 4, step: 0.05, value: S.m, format: v => num(v, 2), onInput: v => { S.m = v; S.topic = 'tool'; S.tryStory = null; refresh(); } });
  slopeSlider.el.hidden = true;
  const toolRead = ui.readout(toolBody, [['a', ''], ['b', ''], ['c', '']]);
  const toolLabels = [...toolRead.el.querySelectorAll('dt')];

  /* the equation forms */
  const formsBody = ui.card(side, 'The same curve, written three ways');
  const forms = document.createElement('dl'); forms.className = 'cg-forms'; formsBody.appendChild(forms);

  /* try this */
  ui.tries(ui.card(side, 'Try this'), spec.tries.map(tr => ({ title: tr.title, text: tr.text, run: () => { transport.pause(); const out = tr.run(api); if (out) { S.tryStory = out; S.topic = 'try'; } refresh(); document.querySelector('#plot').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } })), 'show me');

  /* ---------- the plot ---------- */
  const handleList = () => {
    const hs = spec.handles().map(h => ({ ...h }));
    const P = spec.pointAt(S.t); if (P) hs.push({ x: P.x, y: P.y, role: 'P' });
    if (S.tool === 'chord') { const Q = spec.pointAt(S.q); if (Q) hs.push({ x: Q.x, y: Q.y, role: 'Q' }); }
    if (S.tool === 'line') hs.push({ x: S.L1.x, y: S.L1.y, role: 'L1' }, { x: S.L2.x, y: S.L2.y, role: 'L2' });
    if (S.tool === 'point') hs.push({ x: S.Ept.x, y: S.Ept.y, role: 'E' });
    return hs;
  };
  const plot = new Plot('#plot', { avoid: true,
    x: [-5, 5], y: [-5, 5], equal: true, xLabel: 'x', yLabel: 'y',
    draw(p) {
      if (!E.properties || !S.now.tool) return;      // nothing to draw until the first equation is read
      const v = p.view;            // the axes through the origin
      p.line(v.x[0], 0, v.x[1], 0, { color: theme.c('--plot-axis'), width: 1.25 });
      p.line(0, v.y[0], 0, v.y[1], { color: theme.c('--plot-axis'), width: 1.25 });
      spec.drawParts(p, S);
      spec.drawCurve(p, S);
      drawTool(p);
      const P = spec.pointAt(S.t);
      if (P) spec.drawDefinition(p, P, S);
      for (const h of spec.handles()) handleMark(p, h);
      if (P) {
        p.dot(P.x, P.y, { r: 11, color: alpha(theme.c('--gilt'), 0.28), ring: false });
        p.dot(P.x, P.y, { r: 6.5, color: theme.c('--gilt'), ringColor: theme.c('--ink') });
        p.text(P.x, P.y, 'P', { dx: 10, dy: 12, bg: true, weight: 760, color: theme.c('--ink') });
      }
    },
  });
  function handleMark(p, h) {
    const c = h.color || theme.c('--ink');
    p.dot(h.x, h.y, { r: 11, color: alpha(c, 0.18), ring: false });
    p.dot(h.x, h.y, { r: 6, color: c, ringColor: theme.c('--plot-ground'), shape: h.shape });
    if (h.label) p.text(h.x, h.y, h.label, { dx: h.dx ?? 11, dy: h.dy ?? -12, bg: true, weight: 720, color: theme.c('--ink'), align: h.align });
  }
  plot.draggable(handleList, {
    radius: 15,
    onDrag(h, i, at) {
      transport.pause();
      if (h.role === 'P') { S.t = spec.nearest(at, S.t); S.topic = 'walk'; }
      else if (h.role === 'Q') { S.q = spec.nearest(at, S.q); S.topic = 'tool'; }
      else if (h.role === 'E') { S.Ept = { x: at.x, y: at.y }; S.topic = 'tool'; }
      else if (h.role === 'L1' || h.role === 'L2') { if (V.dist(at, S[h.role === 'L1' ? 'L2' : 'L1']) > 1e-6) S[h.role] = { x: at.x, y: at.y }; S.topic = 'tool'; }
      else { const err = spec.drag(h.role, at, S); S.error = err || null; S.keepText = false; S.topic = 'drag:' + h.role; }
      S.tryStory = null;
      refresh(true);
    },
    onEnd(h) { if (!['P', 'Q', 'E', 'L1', 'L2'].includes(h.role)) keepInView(); },
  });
  plot.on('click', at => { transport.pause(); S.t = spec.nearest(at, S.t); S.topic = 'walk'; S.tryStory = null; refresh(); });
  plot.on('move', at => plot.tip(`x ${num(at.x, 2)}\ny ${num(at.y, 2)}`, at.x, at.y));
  plot.on('leave', () => plot.tip(null));

  /* ---------- the line tools ---------- */
  function computeTool() {
    const P = spec.pointAt(S.t), out = { tool: S.tool, P };
    if (S.tool === 'tangent') { out.tangent = spec.tangentAt(S.t); out.normal = spec.normalAt(S.t); }
    else if (S.tool === 'chord') { out.Q = spec.pointAt(S.q); out.chord = spec.chord(S.t, S.q); }
    else if (S.tool === 'line') { out.line = core.lineThroughPoints(S.L1, S.L2); out.meet = core.meetLine(spec.general(), out.line); }
    else if (S.tool === 'slope') { out.lines = spec.tangentsBySlope(S.m); }
    else if (S.tool === 'point') { out.from = spec.fromPoint(S.Ept); }
    return out;
  }
  function drawTool(p) {
    const T = S.now.tool; if (!T) return;
    const ink = theme.c('--ink');
    if (T.tool === 'tangent' && T.tangent && !T.tangent.error) {
      p.abc(T.tangent.A, T.tangent.B, T.tangent.C, { color: col.tangent(), width: 2.25 });
      if (T.normal && !T.normal.error) p.abc(T.normal.A, T.normal.B, T.normal.C, { color: col.normal(), width: 2, dash: [8, 5] });
      let tu = V.unit({ x: T.tangent.B, y: -T.tangent.A }), nu = V.rot90(tu);
      const inside = spec.inside();                 // the normal's label goes outside the curve, the tangent's to the right
      if (V.dot(nu, V.sub(T.P, inside)) < 0) nu = V.mul(nu, -1);
      if (tu.x < 0) tu = V.mul(tu, -1);
      if (T.normal && !T.normal.error) draw.rightAngle(p, T.P, tu, nu, ink);
      draw.lineLabel(p, T.tangent, V.add(T.P, tu, 95 / p.sx), 'tangent', true);
      if (T.normal && !T.normal.error) draw.lineLabel(p, T.normal, V.add(T.P, nu, 75 / p.sx), 'normal', true);
    }
    if (T.tool === 'chord' && T.chord && !T.chord.error) {
      const [A, B] = T.chord.points || [T.P, T.Q];
      p.abc(T.chord.A, T.chord.B, T.chord.C, { color: col.chord(), width: 1.25, alpha: 0.55, dash: [3, 5] });
      draw.seg(p, A, B, col.chord(), num(T.chord.length), { width: 3 });
      p.dot(T.Q.x, T.Q.y, { r: 11, color: alpha(col.chord(), 0.25), ring: false });
      p.dot(T.Q.x, T.Q.y, { r: 6, color: col.chord(), ringColor: ink });
      p.text(T.Q.x, T.Q.y, 'Q', { dx: 10, dy: 12, bg: true, weight: 760, color: ink });
    }
    if (T.tool === 'line') {
      p.abc(T.line.A, T.line.B, T.line.C, { color: col.line(), width: 2.25 });
      for (const [k, h] of [['L1', S.L1], ['L2', S.L2]]) { p.dot(h.x, h.y, { r: 10, color: alpha(col.line(), 0.25), ring: false }); p.dot(h.x, h.y, { r: 5.5, color: col.line(), ringColor: ink, shape: 'square' }); }
      T.meet.points.forEach((m, i) => { p.dot(m.x, m.y, { r: 5.5, color: ink, ringColor: theme.c('--plot-ground') }); p.text(m.x, m.y, T.meet.points.length > 1 ? `M${i + 1}` : 'M', { dx: 9, dy: 13, bg: true, weight: 720 }); });
    }
    if (T.tool === 'slope' && Array.isArray(T.lines)) {
      T.lines.forEach((L, i) => { p.abc(L.A, L.B, L.C, { color: col.tangent(), width: 2.25 }); p.dot(L.point.x, L.point.y, { r: 5, color: ink }); p.text(L.point.x, L.point.y, `T${i + 1}`, { dx: 9, dy: 13, bg: true, weight: 720 }); });
    }
    if (T.tool === 'point') {
      const F = T.from;
      if (F && !F.error) {
        F.lines.forEach(L => p.abc(L.A, L.B, L.C, { color: col.tangent(), width: 2.25 }));
        if (F.contact) p.abc(F.contact.A, F.contact.B, F.contact.C, { color: col.chord(), width: 2, dash: [7, 5] });
        F.points.forEach((m, i) => { p.line(S.Ept.x, S.Ept.y, m.x, m.y, { color: col.tangent(), width: 3.5, alpha: 0.5 }); p.dot(m.x, m.y, { r: 5, color: ink }); p.text(m.x, m.y, `T${i + 1}`, { dx: 9, dy: 13, bg: true, weight: 720 }); });
      }
      p.dot(S.Ept.x, S.Ept.y, { r: 11, color: alpha(col.tangent(), 0.25), ring: false });
      p.dot(S.Ept.x, S.Ept.y, { r: 6, color: col.tangent(), ringColor: ink, shape: 'diamond' });
      p.text(S.Ept.x, S.Ept.y, 'E', { dx: 10, dy: -12, bg: true, weight: 760 });
    }
  }
  function fillTool(T) {
    const set = (rows) => { rows = rows.concat([['', ''], ['', ''], ['', '']]).slice(0, 3); rows.forEach(([k, v], i) => { toolLabels[i].textContent = k; toolRead.set('abc'[i], v); toolLabels[i].parentElement.hidden = !k; }); };
    if (T.tool === 'tangent') set([['tangent slope', T.tangent.error ? '—' : slopeText(T.tangent)], ['normal slope', T.normal.error ? '—' : slopeText(T.normal)], ['at P', pt(T.P)]]);
    else if (T.tool === 'chord') set(T.chord.error ? [['chord', 'none']] : [['chord length', num(T.chord.length)], ['chord slope', slopeText(T.chord)], ['Q', pt(T.Q)]]);
    else if (T.tool === 'line') set([['meets the curve', T.meet.kind === 'two' ? 'twice' : T.meet.kind === 'none' ? 'never' : T.meet.kind === 'on' ? 'everywhere' : 'once'], ['b² − 4ac', T.meet.kind === 'one' || T.meet.kind === 'on' ? '—' : num(T.meet.disc)], ['line slope', slopeText(T.line)]]);
    else if (T.tool === 'slope') set(Array.isArray(T.lines) ? [['tangents', String(T.lines.length)], ...T.lines.map((L, i) => [`T${i + 1} touches at`, pt(L.point)])] : [['tangents', 'none']]);
    else if (T.tool === 'point') set(T.from.error ? [['tangents from E', 'none'], ['E', pt(S.Ept)]] : [['tangents from E', String(T.from.lines.length)], ...T.from.points.map((m, i) => [`T${i + 1}`, pt(m)])]);
  }

  /* ---------- the generic tool story; the spec adds its own lines ---------- */
  function toolStory(T) {
    const extra = spec.toolMath ? spec.toolMath(T, S) : null;
    if (T.tool === 'tangent') {
      const L = T.tangent, N = T.normal, q = spec.general(), P = T.P;
      // the slope straight from the equation: differentiate A x² + B xy + C y² + D x + E y + F = 0 with y a function of x
      const Fx = 2 * q.A * P.x + q.B * P.y + q.D, Fy = q.B * P.x + 2 * q.C * P.y + q.E;
      const implicit = `from the equation: dy/dx = −(2Ax + By + D) ÷ (Bx + 2Cy + E) = −(${num(Fx)}) ÷ (${num(Fy)}) = ${Math.abs(Fy) < 1e-12 * Math.max(1, Math.abs(Fx)) ? 'vertical' : num(-Fx / Fy)}`;
      return {
        title: `The tangent at P ${extra && extra.titleTail ? extra.titleTail : 'just touches the curve'}`,
        body: `The <b>tangent</b> at a point is the straight line that grazes the curve there, running the way the curve runs. The <b>normal</b> stands at right angles to it. Drag P, or press step, and both lines turn with it. ${extra && extra.body ? extra.body : ''}`,
        math: `P = ${pt(T.P)}\ntangent:  ${eqText(L.equation)}        slope = <em>${slopeText(L)}</em>\n${implicit}\nnormal:   ${eqText(N.equation)}        slope = <em>${slopeText(N)}</em>` + (Number.isFinite(L.slope) && Number.isFinite(N.slope) && Math.abs(L.slope) > 1e-12 ? `\ntangent slope × normal slope = ${par(L.slope)} × ${par(N.slope)} = ${num(L.slope * N.slope)}` : '') + (extra && extra.math ? '\n' + extra.math : ''),
      };
    }
    if (T.tool === 'chord') {
      if (T.chord.error) return { title: 'A chord needs two different points', body: esc(T.chord.error) + ' Drag Q away from P.', math: '' };
      const C = T.chord;
      return {
        title: extra && extra.title ? extra.title : `A chord ${num(C.length)} long`,
        body: `A <b>chord</b> joins two points of the curve. Drag P and Q along the curve. ${extra && extra.body ? extra.body : ''}`,
        math: `P = ${pt(T.P)}    Q = ${pt(T.Q)}\nlength = √((${num(T.Q.x)} − ${par(T.P.x)})² + (${num(T.Q.y)} − ${par(T.P.y)})²) = <em>${num(C.length)}</em>\nthe line PQ:  ${eqText(C.equation)}` + (extra && extra.math ? '\n' + extra.math : ''),
      };
    }
    if (T.tool === 'line') {
      const M = T.meet, q = spec.general();
      const kinds = { two: 'The line cuts the curve twice', touch: 'The line only touches: it is a tangent', none: 'The line misses the curve', one: 'The line meets the curve only once', on: 'The whole line lies on the curve' };
      const what = { two: 'two real roots: two crossing points.', touch: 'b² − 4ac is zero, so the two roots are one: the line touches the curve.', none: 'b² − 4ac is negative, so no real t works: the line passes the curve by.', one: `there is no t² term at all (a = 0), so there is one root. ${spec.oneMeet || ''}`, on: 'every t works.' };
      return {
        title: kinds[M.kind],
        body: `Drag the two green squares to place a line. Walk along it, x = x₀ + t·dx and y = y₀ + t·dy, put that into the curve's equation and it becomes a quadratic in t: ${what[M.kind]}`,
        math: `curve:  ${eqText(core.polyText(q))}\nline:   ${eqText(T.line.equation)}    walk: (x, y) = ${pt(M.p0)} + t × (${num(M.d.x)}, ${num(M.d.y)})\n` +
          `${num(M.a)} t² + ${par(M.b)} t + ${par(M.c)} = 0      b² − 4ac = ${par(M.b)}² − 4 × ${par(M.a)} × ${par(M.c)} = <em>${num(M.disc)}</em>` +
          (M.points.length ? '\n' + M.points.map((m, i) => `t${M.points.length > 1 ? i + 1 : ''} = ${num(m.t)}  →  M${M.points.length > 1 ? i + 1 : ''} = <em>${pt(m)}</em>`).join('\n') : ''),
      };
    }
    if (T.tool === 'slope') {
      if (!Array.isArray(T.lines)) return { title: `No tangent has slope ${num(S.m, 2)}`, body: esc(T.lines.error) + (extra && extra.body ? ' ' + extra.body : ''), math: extra && extra.math ? extra.math : '' };
      return {
        title: T.lines.length === 1 ? `One tangent has slope ${num(S.m, 2)}` : `${T.lines.length === 2 ? 'Two tangents have' : T.lines.length + ' tangents have'} slope ${num(S.m, 2)}`,
        body: `Slide the slope. Lines of that slope that touch the curve are drawn, with the points where they touch. ${extra && extra.body ? extra.body : ''}`,
        math: T.lines.map((L, i) => `T${i + 1}:  ${eqText(L.equation)}    touches at <em>${pt(L.point)}</em>`).join('\n') + (extra && extra.math ? '\n' + extra.math : ''),
      };
    }
    if (T.tool === 'point') {
      if (T.from.error) return { title: 'No tangent passes through E', body: esc(T.from.error) + ' Drag the diamond E further out.' + (extra && extra.body ? ' ' + extra.body : ''), math: extra && extra.math ? extra.math : '' };
      return {
        title: `${T.from.lines.length === 1 ? 'One tangent' : 'Two tangents'} from E`,
        body: `Drag the diamond E. From a point outside the curve, two tangents can be drawn to it. ${extra && extra.body ? extra.body : ''}`,
        math: T.from.lines.map((L, i) => `T${i + 1}:  ${eqText(L.equation)}    touches at <em>${pt(T.from.points[i])}</em>`).join('\n') + (extra && extra.math ? '\n' + extra.math : ''),
      };
    }
    return { title: '', body: '', math: '' };
  }

  /* ---------- state changes ---------- */
  function describeOther(q) {
    const red = core.reduceConic(q), bits = [];
    if (red.centre) bits.push(`centre ${pt(red.centre)}`);
    if (red.type === 'circle') bits.push(`radius ${num(red.a)}`);
    if (red.type === 'ellipse') bits.push(`semi-axes a = ${num(red.a)}, b = ${num(red.b)}`);
    if (red.type === 'hyperbola') bits.push(`a = ${num(red.a)}, b = ${num(red.b)}`);
    if (red.type === 'parabola') bits.push(`vertex ${pt(red.vertex)}, a = ${num(red.a)}`);
    if ((red.type === 'lines' || red.type === 'line') && red.lines) bits.push(red.lines.map(l => eqText(l.equation)).join(' and '));
    return { red, text: `It is ${core.conicName(red)}${bits.length ? ': ' + bits.join(', ') : ''}.` };
  }
  function fail(text, q) {
    msg.textContent = text; msg.hidden = false; msg.classList.add('is-bad');
    S.error = { text, other: q ? describeOther(q) : null, qq: q || null };
    S.topic = 'error'; S.tryStory = null;
    story.set(errorStory());
  }
  function errorStory() {
    const e = S.error;
    return { step: 'not this curve', title: `That equation is not ${spec.article} ${spec.name}`, body: esc(e.text) + (e.other ? ` ${e.other.text}` : '') + ` The picture still shows the last ${spec.name} that worked.`, math: e.qq ? `the equation reads:  ${eqText(core.polyText(e.qq))}` : '' };
  }
  /** Read an equation. fresh: also fit the view and put the tools back. Returns true if it was this curve. */
  function setEquation(text, fresh = true) {
    const q = core.parseEquation(text), res = E.setFromEquation(text);
    if (res && res.error) {
      input.value = text;
      fail(res.error, q.error ? null : q);
      return false;
    }
    input.value = text; S.keepText = true;
    msg.hidden = true; S.error = null; S.topic = 'shape'; S.tryStory = null;
    if (fresh) { fit(); placeTools(); }
    refresh();
    return true;
  }
  input.addEventListener('input', () => {
    const text = input.value, q = core.parseEquation(text), res = q.error ? q : E.setFromEquation(text);
    if (res.error) { msg.textContent = res.error; msg.hidden = false; msg.classList.add('is-bad'); return; }
    msg.hidden = true; S.error = null; S.keepText = true; S.topic = 'shape'; S.tryStory = null; fit(); placeTools(); refresh();
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setEquation(input.value); } });
  input.addEventListener('change', () => { if (!msg.hidden) setEquation(input.value); });

  function fit() {
    const b = spec.view();
    plot.setView({ x: [b.minX, b.maxX], y: [b.minY, b.maxY] });
    plot.draw();
  }
  function keepInView() {
    const b = spec.view(), v = plot.view;
    if (b.minX < v.x[0] || b.maxX > v.x[1] || b.minY < v.y[0] || b.maxY > v.y[1]) fit();
    const w = (b.maxX - b.minX) * (b.maxY - b.minY), vw = (v.x[1] - v.x[0]) * (v.y[1] - v.y[0]);
    if (w < vw / 12) fit();      // the curve shrank to a speck: come closer
    refresh();
  }
  function placeTools() {
    plot.draw();
    const v = plot.view, w = v.x[1] - v.x[0], h = v.y[1] - v.y[0];
    const d = spec.toolDefaults ? spec.toolDefaults(v) : null;
    S.Ept = d && d.E ? d.E : { x: v.x[1] - 0.1 * w, y: v.y[1] - 0.1 * h };
    S.L1 = d && d.L1 ? d.L1 : { x: v.x[0] + 0.12 * w, y: v.y[0] + 0.3 * h };
    S.L2 = d && d.L2 ? d.L2 : { x: v.x[1] - 0.12 * w, y: v.y[0] + 0.62 * h };
  }

  function refresh(fromDrag) {
    const P = spec.pointAt(S.t);
    S.now = { P, tool: computeTool(), def: spec.definition(P, S) };
    spec.fillParts(partsRead, S);
    defRead.el.querySelectorAll('dd').forEach(dd => dd.classList.remove('is-gilt'));
    for (const [k, v, g] of S.now.def.read) defRead.set(k, v, g);
    fillTool(S.now.tool);
    const F = spec.forms();
    forms.innerHTML = F.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${eqText(v)}</dd></div>`).join('');
    if (document.activeElement !== input && S.topic !== 'error') { if (!S.keepText) input.value = spec.typed(); msg.hidden = true; }
    if (slider && document.activeElement !== slider.input) slider.set(spec.slider.get(), true);
    toolSeg.set(S.tool, true); slopeSlider.el.hidden = S.tool !== 'slope';
    let st;
    if (S.topic === 'error' && S.error && S.error.text) st = errorStory();
    else if (S.topic === 'try' && S.tryStory) st = { step: 'try this', ...S.tryStory };
    else if (S.topic === 'walk') st = { step: S.steps ? `step ${S.steps}` : 'the definition', ...spec.storyWalk(P, S) };
    else if (S.topic === 'tool') st = { step: TOOL_NAMES[S.tool], ...toolStory(S.now.tool) };
    else if (S.topic.startsWith('drag:')) st = { step: 'you moved it', ...(S.error ? { title: 'That move is not allowed', body: esc(S.error), math: '' } : spec.storyDrag(S.topic.slice(5), S)) };
    else st = { step: 'the shape', ...spec.storyShape(S) };
    story.set(st);
    plot.request();
  }

  const api = {
    S, plot, transport, refresh, fit, setEquation, placeTools, engine: E,
    tool(name) { S.tool = name; S.topic = 'tool'; S.tryStory = null; },
    /** After a "Try this" changed the engine directly: show the new shape whole, tools back in place. */
    reshaped() { S.keepText = false; S.error = null; S.topic = 'shape'; fit(); placeTools(); },
    setSlope(m) { S.m = m; slopeSlider.set(m, true); },
    get toolNow() { return S.now.tool; },
  };
  window.cgPage = api;          // for the page tests: read the state the page is showing

  setEquation(spec.defaultEq);
  S.topic = 'walk'; refresh();
  return api;
}
