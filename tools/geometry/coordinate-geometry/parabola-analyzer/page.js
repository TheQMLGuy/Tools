// The parabola playground: every point as far from a focus F as from a line, the directrix.
// Numbers come from parabola-engine.js (AdvancedParabolaEngine) and conic-core.js (CG); conic-page.js lays the page out.
import { theme, alpha } from '../../../../lab/lab.js';
import { conicPage, nb, num, par, pt, slopeText, eqText, draw, col } from '../conic-page.js';

const core = CG, V = core.V;
const E = new AdvancedParabolaEngine();
const TWALK = 1.9;                     // P walks from t = -TWALK to t = TWALK and back
const Pr = () => E.properties;
const axisName = () => Pr().axisOfSymmetry.equation;

export const page = conicPage({
  name: 'parabola', article: 'a', engine: E,
  presets: PARABOLA_PRESETS,
  defaultEq: 'y² = 8x',
  t0: 1, q0: -1.6, m0: 1,
  slider: { label: 'a: vertex to focus', min: 0.1, max: 6, step: 0.05, format: v => num(v, 2), get: () => E.a, set: v => E.setFromParameter(v, E.angle, E.h, E.k).error },
  defTitle: 'The definition: focus and directrix',
  defRead: [['pf', 'distance PF'], ['pd', 'distance to directrix'], ['t', 'parameter t of P']],
  parts: [['v', 'vertex V'], ['f', 'focus F'], ['a', 'a = VF'], ['dir', 'directrix'], ['axis', 'axis of symmetry'], ['lr', 'latus rectum 4a'], ['xi', 'meets the x-axis'], ['yi', 'meets the y-axis']],
  tools: ['tangent', 'chord', 'line', 'slope', 'point'],
  oneMeet: 'A line parallel to the axis meets a parabola exactly once: there is no second crossing to find.',

  inside: () => Pr().focus,
  // the walk's own reach, not the engine's wider default: P stays in view and the labels have room
  view: () => core.box([Pr().vertex, V.add(Pr().vertex, E.u, -E.a), E.getParametricPoint(TWALK), E.getParametricPoint(-TWALK)], 0.12),
  general: () => Pr().general,
  typed: () => (E.orientation === 'tilted' ? Pr().equations.general : Pr().equations.standard),
  forms: () => [['standard', Pr().equations.standard], ['general', Pr().equations.general], ['parametric', Pr().equations.parametric]],

  pointAt: t => E.getParametricPoint(t),
  next(t, S) { let n = t + 0.08 * S.dir; if (Math.abs(n) > TWALK) { S.dir = -S.dir; n = t + 0.08 * S.dir; } return n; },
  nearest: at => E.getClosestParameter(at.x, at.y),

  handles() {
    const P = Pr(), D = V.add(P.vertex, E.u, -E.a);
    return [
      { x: P.vertex.x, y: P.vertex.y, role: 'V', label: 'V', color: theme.c('--ink'), dx: -10, dy: -12, align: 'right' },
      { x: P.focus.x, y: P.focus.y, role: 'F', label: 'F', color: col.focus() },
      { x: D.x, y: D.y, role: 'D', label: 'D', color: col.directrix(), shape: 'square', dx: -10, align: 'right' },
    ];
  },
  drag(role, at) {
    const P = Pr(), v = P.vertex;
    if (role === 'V') { E.setVertex(at.x, at.y); return null; }
    if (role === 'F' || role === 'D') {
      const f = role === 'F' ? at : V.add(v, V.sub(v, at));          // the focus, or the mirror of the directrix handle
      if (V.dist(f, v) < 0.05) return 'The focus cannot sit on the vertex: the parabola would have no width at all.';
      E.setFromFocus(f.x, f.y, v.x, v.y); return null;
    }
    return null;
  },

  drawParts(p) {
    const P = Pr(), muted = theme.c('--ink-muted');
    p.abc(P.axisOfSymmetry.A, P.axisOfSymmetry.B, P.axisOfSymmetry.C, { color: col.axis(), width: 1.5, dash: [3, 6] });
    p.abc(P.directrix.A, P.directrix.B, P.directrix.C, { color: col.directrix(), width: 2.25 });
    draw.lineLabel(p, P.directrix, V.add(V.add(P.vertex, E.u, -E.a), E.v, -2.6 * E.a), `directrix ${core.lineText(P.directrix)}`, true);
    draw.lineLabel(p, P.axisOfSymmetry, V.add(P.vertex, E.u, 2.6 * E.a + 1.2), `axis ${axisName()}`, false);
    const [l1, l2] = P.latusRectumEndpoints;
    draw.seg(p, l1, l2, alpha(col.focus(), 0.85), null, { width: 1.5, dash: [5, 4] });
    p.text(l2.x, l2.y, `latus rectum ${num(4 * E.a)}`, { bg: true, dx: 8, dy: 14, size: 11.5, color: muted, weight: 680 });
    for (const q of P.xIntercepts.concat(P.yIntercepts)) p.dot(q.x, q.y, { r: 3.5, color: muted });
  },
  drawCurve(p) {
    const v = p.view, R = Math.hypot(v.x[1] - v.x[0], v.y[1] - v.y[0]) + V.dist(Pr().vertex, { x: (v.x[0] + v.x[1]) / 2, y: (v.y[0] + v.y[1]) / 2 });
    const T = Math.sqrt(R / E.a) + 1;
    p.path(E.generatePlotPoints(-T, T, 600), { color: col.curve(), width: 3 });
  },
  drawDefinition(p, P) {
    const Prp = Pr(), F = Prp.focus, D = core.footOnLine(Prp.directrix, P);
    draw.seg(p, P, F, col.focus(), `PF ${num(V.dist(P, F))}`, { width: 3 });
    draw.seg(p, P, D, col.directrix(), `${num(core.distToLine(Prp.directrix, P))}`, { width: 3, side: -1 });
    p.dot(D.x, D.y, { r: 4, color: col.directrix() });
    draw.rightAngle(p, D, E.u, V.dot(V.sub(P, D), E.v) >= 0 ? V.mul(E.v, -1) : E.v);
  },

  definition(P) {
    const Prp = Pr(), pf = V.dist(P, Prp.focus), pd = core.distToLine(Prp.directrix, P);
    return { pf, pd, read: [['pf', num(pf), true], ['pd', num(pd), true], ['t', num(P.t, 2)]] };
  },
  fillParts(read) {
    const P = Pr(), list = a => (a.length ? a.map(q => pt(q)).map(nb).join('  ') : 'none');
    read.set('v', pt(P.vertex)); read.set('f', pt(P.focus)); read.set('a', num(E.a));
    read.set('dir', core.lineText(P.directrix).replace(/-/g, '−')); read.set('axis', axisName().replace(/-/g, '−'));
    read.set('lr', num(P.latusRectumLength));
    read.set('xi', list(P.xIntercepts)); read.set('yi', list(P.yIntercepts));
  },

  storyWalk(P) {
    const Prp = Pr(), F = Prp.focus, pf = V.dist(P, F), pd = core.distToLine(Prp.directrix, P), L = Prp.directrix, n = Math.hypot(L.A, L.B);
    return {
      title: `P is as far from the focus as from the directrix: ${num(pf)}`,
      body: `A <b>parabola</b> is every point as far from a point, the <b>focus</b> F, as from a line, the <b>directrix</b>. Press <b>step</b> or <b>run</b> and P walks along the curve; drag it or click to place it. The orange and magenta distances stay equal everywhere.`,
      math: `P = V + a t² (along the axis) + 2 a t (across) = ${pt(P)}    with a = ${num(E.a)}, t = ${num(P.t)}\n` +
        `PF = √((${num(P.x)} − ${par(F.x)})² + (${num(P.y)} − ${par(F.y)})²) = <em>${num(pf)}</em>\n` +
        `distance to the directrix ${eqText(core.generalText(L))}:  |${num(L.A)} × ${par(P.x)} + ${par(L.B)} × ${par(P.y)} + ${par(L.C)}| ÷ ${num(n)} = <em>${num(pd)}</em>\n` +
        `PF ÷ PD = ${num(pf / pd)}: the eccentricity of every parabola is 1`,
    };
  },
  storyShape() {
    const P = Pr();
    return {
      title: `Vertex ${pt(P.vertex)}, focus ${pt(P.focus)}, opening ${P.orientation === 'tilted' ? 'at ' + num(P.angle) + '°' : P.orientation}`,
      body: `One number, <b>a</b>, the distance from the <b>vertex</b> to the focus, sets the width: the directrix sits the same distance a behind the vertex, and the chord through the focus, the <b>latus rectum</b>, is 4a long. Drag V, F or the directrix handle D, or type an equation.`,
      math: E.getSteps().map(eqText).join('\n') + `\nequation:  ${eqText(P.equations.standard)}`,
    };
  },
  storyDrag(role) {
    const P = Pr();
    if (role === 'V') return { title: `The vertex moved to ${pt(P.vertex)}`, body: 'Moving the vertex slides the whole parabola, focus and directrix with it. a and the direction stay the same.', math: `${eqText(P.equations.standard)}\nfocus ${pt(P.focus)}    directrix ${eqText(P.directrix.equation)}` };
    return {
      title: `a = ${num(E.a)}: the focus is ${num(E.a)} from the vertex`,
      body: `Pulling the focus away from the vertex (or the directrix away on the other side) makes the parabola wider: every point must be as far from F as from the line, so a larger gap opens the curve. Turning F turns the parabola.`,
      math: `a = VF = ${num(E.a)}    latus rectum = 4a = ${num(4 * E.a)}\nopens ${P.orientation === 'tilted' ? 'at ' + num(P.angle) + '°' : P.orientation}\n${eqText(E.orientation === 'tilted' ? P.equations.general : P.equations.standard)}`,
    };
  },

  tangentAt: t => E.getTangentAt(t),
  normalAt: t => E.getNormalAt(t),
  chord: (t1, t2) => E.getChord(t1, t2),
  tangentsBySlope(m) { const L = E.getTangentBySlope(m); return L.error ? L : [L]; },
  fromPoint(Ept) {
    const contact = E.getChordOfContact(Ept.x, Ept.y);
    if (contact.error) return contact;
    const meet = core.meetLine(Pr().general, contact);
    return { contact, points: meet.points, lines: meet.points.map(m => core.lineThroughPoints(Ept, m, { type: 'tangent', point: m })) };
  },
  toolMath(T, S) {
    const P = Pr();
    if (T.tool === 'tangent') {
      const F = P.focus, tu = V.unit({ x: T.tangent.B, y: -T.tangent.A }), toF = V.unit(V.sub(F, T.P));
      const a1 = Math.acos(Math.min(1, Math.abs(V.dot(tu, toF)))) * 180 / Math.PI, a2 = Math.acos(Math.min(1, Math.abs(V.dot(tu, E.u)))) * 180 / Math.PI;
      return {
        titleTail: 'works as a mirror',
        body: 'The tangent makes the same angle with PF as with the line through P parallel to the axis. That is why a parabolic dish sends every ray coming in along the axis to the focus.',
        math: `in the parabola's own axes P = (a t², 2a t); its derivative is (2a t, 2a), so the tangent climbs 1 across for every t along\nangle(tangent, PF) = <em>${num(a1, 2)}°</em>    angle(tangent, axis) = <em>${num(a2, 2)}°</em>` + (Math.abs(T.P.t) > 1e-9 ? `\nthe normal meets the curve again at t = −t − 2/t = ${num(-T.P.t - 2 / T.P.t)}` : ''),
      };
    }
    if (T.tool === 'chord' && !T.chord.error) {
      const [t1, t2] = T.chord.t;
      return {
        title: T.chord.isFocalChord ? `t₁ × t₂ = −1: the chord passes through the focus` : `A chord ${num(T.chord.length)} long`,
        body: 'A chord through the focus is a <b>focal chord</b>. It happens exactly when the two parameters multiply to −1.',
        math: `t₁ = ${num(t1)}, t₂ = ${num(t2)}    t₁ × t₂ = <em>${num(t1 * t2)}</em>`,
      };
    }
    if (T.tool === 'slope') {
      if (!Array.isArray(T.lines)) return { body: 'Lines parallel to the axis cross the parabola once and never touch it.' };
      const d = { x: 1, y: S.m }, du = V.dot(d, E.u), dv = V.dot(d, E.v);
      return { body: 'A parabola has exactly one tangent of each slope, except the slope of its own axis.', math: `along the axis ${num(du)}, across ${num(dv)}: the tangent touches where t = ${num(du)} ÷ ${par(dv)} = <em>${num(du / dv)}</em>` };
    }
    if (T.tool === 'point' && !T.from.error) return { body: 'The dashed line through the two points of contact is the <b>chord of contact</b> of E.', math: `chord of contact:  ${eqText(T.from.contact.equation)}` };
    if (T.tool === 'point') return { body: 'From inside the curve, every line through E crosses the parabola; none can just touch it.' };
    return null;
  },
  toolDefaults(v) {
    const P = Pr(), a = E.a;
    return { E: V.add(V.add(P.vertex, E.u, -1.6 * a), E.v, 2.2 * a), L1: V.add(V.add(P.vertex, E.u, 4 * a), E.v, -4.2 * a), L2: V.add(V.add(P.vertex, E.u, 0.6 * a), E.v, 3 * a) };
  },

  tries: [
    { title: 'A focal chord', text: 'Put Q at t = −1/t. The chord then runs straight through the focus.', run(api) { api.tool('chord'); api.S.t = 1.5; api.S.q = -1 / 1.5; } },
    { title: 'The mirror', text: 'Turn on the tangent and walk P. The tangent splits the angle between PF and the axis direction evenly.', run(api) { api.tool('tangent'); api.S.t = 1.2; } },
    { title: 'A line along the axis', text: 'Place a line parallel to the axis: the quadratic loses its t² term and only one crossing is left.', run(api) {
      api.tool('line'); const P = Pr(), a = E.a; api.S.L1 = V.add(V.add(P.vertex, E.u, -1.5 * a), E.v, 1.4 * a); api.S.L2 = V.add(V.add(P.vertex, E.u, 4 * a), E.v, 1.4 * a);
    } },
    { title: 'A quadratic you know', text: 'y = x² − 4x + 3 is a parabola too: find its focus and directrix.', run(api) { api.setEquation('y = x² - 4x + 3'); } },
    { title: 'Not a parabola', text: 'x² + y² = 4 has two squared directions. See what it is instead.', run(api) { api.setEquation('x² + y² = 4', false); } },
  ],
});
export const S = page.S;
