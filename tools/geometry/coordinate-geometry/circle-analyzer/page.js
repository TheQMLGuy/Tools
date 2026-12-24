// The circle playground: every point at one distance r from a centre C.
// Numbers come from circle-engine.js (AdvancedCircleEngine) and conic-core.js (CG); conic-page.js lays the page out.
import { theme, alpha } from '../../../../lab/lab.js';
import { conicPage, nb, num, par, pt, slopeText, eqText, draw, col } from '../conic-page.js';

const core = CG, V = core.V;
const E = new AdvancedCircleEngine();
const R = Math.PI / 180;
const degText = t => { let d = ((t / R) % 360 + 360) % 360; if (d > 359.9995) d = 0; return num(d, 1) + '°'; };
const S0 = { rAng: -35 * R };      // where the radius handle sits on the rim

const P_ = () => E.properties;

export const page = conicPage({
  name: 'circle', article: 'a', engine: E,
  presets: CIRCLE_PRESETS,
  defaultEq: 'x² + y² - 4x + 6y - 12 = 0',
  t0: 50 * R, q0: 200 * R, m0: 0.5,
  slider: { label: 'radius r', min: 0.2, max: 10, step: 0.05, format: v => num(v, 2), get: () => E.r, set: v => { const r = E.setRadius(v); return r.error; } },
  defTitle: 'The definition: distance to the centre',
  defRead: [['cp', 'distance CP'], ['r', 'radius r'], ['th', 'angle θ of P']],
  parts: [['c', 'centre C'], ['r', 'radius'], ['d', 'diameter'], ['area', 'area πr²'], ['circ', 'circumference 2πr'], ['xi', 'meets the x-axis'], ['yi', 'meets the y-axis']],
  tools: ['tangent', 'chord', 'line', 'slope', 'point'],

  inside: () => P_().center,
  view: () => E.getViewBounds(),
  general: () => P_().general,
  typed: () => P_().equations.standard,
  forms: () => [['standard', P_().equations.standard], ['general', P_().equations.general], ['parametric', P_().equations.parametric]],

  pointAt: t => E.getParametricPoint(t),
  next: t => t + 4 * R,
  nearest: at => E.getAngleFromPoint(at.x, at.y),

  handles() {
    const C = P_().center, rim = E.getParametricPoint(S0.rAng);
    return [
      { x: C.x, y: C.y, role: 'C', label: 'C', color: theme.c('--ink'), dx: -12, dy: -12, align: 'right' },
      { x: rim.x, y: rim.y, role: 'R', label: 'resize', color: col.curve(), shape: 'square' },
    ];
  },
  drag(role, at) {
    if (role === 'C') { E.setCenter(at.x, at.y); return null; }
    if (role === 'R') {
      const C = P_().center, r = V.dist(at, C);
      if (r < 0.05) return 'The radius cannot shrink to nothing: a circle of radius 0 is a single point.';
      S0.rAng = Math.atan2(at.y - C.y, at.x - C.x); E.setRadius(r); return null;
    }
    return null;
  },

  drawParts(p) {
    const Pr = P_(), C = Pr.center, r = Pr.radius;
    p.circle(C.x, C.y, r, { fill: alpha(col.curve(), 0.07), color: null });           // the area
    const rim = E.getParametricPoint(S0.rAng);
    draw.seg(p, C, rim, col.curve(), `r = ${num(r)}`, { width: 2, dash: [6, 4] });
    for (const q of Pr.xIntercepts) draw.point(p, q, pt(q), { r: 4, dy: 13, color: theme.c('--ink-muted') });
    for (const q of Pr.yIntercepts) draw.point(p, q, pt(q), { r: 4, dx: -9, align: 'right', color: theme.c('--ink-muted') });
  },
  drawCurve(p) { p.path(E.generatePlotPoints(240), { color: col.curve(), width: 3 }); },
  drawDefinition(p, P) {
    const C = P_().center;
    draw.seg(p, C, P, col.focus(), `CP = ${num(V.dist(C, P))}`, { width: 3, side: -1 });
  },

  definition(P) {
    const C = P_().center, d = V.dist(C, P);
    return { cp: d, read: [['cp', num(d), true], ['r', num(E.r)], ['th', degText(P.theta)]] };
  },
  fillParts(read) {
    const Pr = P_(), list = a => (a.length === 1 ? pt(a[0]) + ', touching' : a.length ? a.map(q => pt(q)).map(nb).join('  ') : 'none');
    read.set('c', pt(Pr.center)); read.set('r', num(Pr.radius)); read.set('d', num(Pr.diameter));
    read.set('area', num(Pr.area)); read.set('circ', num(Pr.circumference));
    read.set('xi', list(Pr.xIntercepts)); read.set('yi', list(Pr.yIntercepts));
  },

  storyWalk(P) {
    const C = P_().center, r = E.r, dx = P.x - C.x, dy = P.y - C.y, d = V.dist(C, P);
    return {
      title: `P is always ${num(r)} from the centre`,
      body: `A <b>circle</b> is every point at one fixed distance, the <b>radius</b>, from a centre. P walks round the circle as you press <b>step</b> or <b>run</b>; drag it, or click anywhere to send it there. The orange line is its distance to C, and it never changes.`,
      math: `P = (h + r cos θ, k + r sin θ) = (${num(C.x)} + ${num(r)} × cos ${degText(P.theta)}, ${num(C.y)} + ${num(r)} × sin ${degText(P.theta)}) = ${pt(P)}\n` +
        `CP = √((${num(P.x)} − ${par(C.x)})² + (${num(P.y)} − ${par(C.y)})²) = √(${num(dx * dx)} + ${num(dy * dy)}) = <em>${num(d)}</em> = r`,
    };
  },
  storyShape() {
    const Pr = P_(), steps = E.getSteps();
    return {
      title: `Centre ${pt(Pr.center)}, radius ${num(Pr.radius)}`,
      body: `Every circle can be written x² + y² + Dx + Ey + F = 0. <b>Completing the square</b> turns it into (x − h)² + (y − k)² = r², which reads off the centre (h, k) and the radius r. Type any equation above, or drag C and the square handle on the rim.`,
      math: steps.map(eqText).join('\n') + `\narea = π r² = π × ${num(Pr.radius)}² = <em>${num(Pr.area)}</em>      circumference = 2π r = <em>${num(Pr.circumference)}</em>`,
    };
  },
  storyDrag(role) {
    const Pr = P_();
    if (role === 'C') return {
      title: `The centre moved to ${pt(Pr.center)}`,
      body: 'Moving the centre slides the circle without changing its size: h and k change, r does not. Watch the equation and where the circle cuts the axes.',
      math: `standard:  ${eqText(Pr.equations.standard)}\ngeneral:   ${eqText(Pr.equations.general)}\nD = −2h = ${num(Pr.general.D)}   E = −2k = ${num(Pr.general.E)}   F = h² + k² − r² = ${num(Pr.general.F)}`,
    };
    return {
      title: `Radius ${num(Pr.radius)}: area ${num(Pr.area)}`,
      body: 'Double the radius and the circumference doubles, but the area grows four times: area goes with r².',
      math: `area = π r² = π × ${num(Pr.radius)}² = <em>${num(Pr.area)}</em>\ncircumference = 2π r = 2π × ${num(Pr.radius)} = <em>${num(Pr.circumference)}</em>\n${eqText(Pr.equations.standard)}`,
    };
  },

  tangentAt: t => E.getTangentAt(t),
  normalAt(t) { const P = E.getParametricPoint(t); return core.lineThroughPoints(P, P_().center, { type: 'normal', point: P }); },
  chord: (t1, t2) => E.getChord(t1, t2),
  tangentsBySlope: m => E.getTangentBySlope(m),
  fromPoint(Ept) {
    const res = E.getTangentsFromPoint(Ept.x, Ept.y);
    if (res.error) return res;
    return { lines: res, points: res.map(L => L.point) };
  },
  toolMath(T, S) {
    const C = P_().center, r = E.r;
    if (T.tool === 'tangent') {
      const rs = core.lineThroughPoints(C, T.P);
      return {
        titleTail: 'at right angles to the radius',
        body: 'For a circle the normal is the radius itself, so the tangent stands at right angles to the radius CP.',
        math: `radius CP slope = (${num(T.P.y)} − ${par(C.y)}) ÷ (${num(T.P.x)} − ${par(C.x)}) = ${slopeText(rs)}\ntangent: (x − h) cos θ + (y − k) sin θ = r   with θ = ${degText(T.P.theta)}`,
      };
    }
    if (T.tool === 'chord' && !T.chord.error) {
      const dist = core.distToLine(T.chord, C), half = Math.sqrt(Math.max(0, r * r - dist * dist));
      return {
        title: T.chord.isDiameter ? `PQ runs through the centre: a diameter, ${num(2 * r)} long` : `A chord ${num(T.chord.length)} long`,
        body: 'The perpendicular from the centre cuts every chord in half, so the chord is 2√(r² − d²) long, where d is the centre\'s distance to it.',
        math: `d = distance from C to PQ = ${num(dist)}\n2√(r² − d²) = 2√(${num(r * r)} − ${num(dist * dist)}) = <em>${num(2 * half)}</em>`,
      };
    }
    if (T.tool === 'slope' && Array.isArray(T.lines)) {
      const w = Math.sqrt(1 + S.m * S.m);
      return { body: 'Every slope has exactly two tangents to a circle, one on each side.', math: `y = m x + c  with  c = k − m h ± r √(1 + m²) = ${num(C.y)} − ${par(S.m)} × ${par(C.x)} ± ${num(r)} × ${num(w)} = ${num(C.y - S.m * C.x + r * w)} or ${num(C.y - S.m * C.x - r * w)}` };
    }
    if (T.tool === 'point') {
      const pw = E.getPowerOfPoint(S.Ept.x, S.Ept.y), d = V.dist(S.Ept, C);
      return {
        body: pw < 0 ? 'E is inside the circle: its <b>power</b> CE² − r² is negative.' : 'The <b>power</b> of E is CE² − r². Both tangents from E have length √power.',
        math: `CE = ${num(d)}    power = CE² − r² = ${num(d * d)} − ${num(r * r)} = <em>${num(pw)}</em>` + (pw >= 0 ? `\ntangent length = √${num(pw)} = <em>${num(Math.sqrt(pw))}</em>` : ''),
      };
    }
    return null;
  },
  toolDefaults(v) {
    const C = P_().center, r = E.r;
    return { E: { x: C.x + 1.45 * r, y: C.y + 1.1 * r }, L1: { x: C.x - 1.25 * r, y: C.y - 0.55 * r }, L2: { x: C.x + 1.2 * r, y: C.y + 0.25 * r } };
  },

  tries: [
    { title: 'Tangent meets radius square on', text: 'Turn on the tangent and walk P round. The tangent always stands at 90° to CP.', run(api) {
      api.tool('tangent'); api.S.t = 120 * R;
    } },
    { title: 'A chord through the centre', text: 'Put Q opposite P. The chord becomes a diameter, 2r long: the longest chord there is.', run(api) {
      api.tool('chord'); api.S.q = api.S.t + Math.PI;
    } },
    { title: 'From inside, no tangent', text: 'Put the outside point E inside the circle and see why no tangent can pass through it.', run(api) {
      const C = P_().center; api.tool('point'); api.S.Ept = { x: C.x + 0.35 * E.r, y: C.y + 0.2 * E.r };
    } },
    { title: 'Shrink the radius to 0', text: 'Type a circle with r² = 0. Only one point fits: the centre.', run(api) { api.setEquation('(x - 2)² + (y + 3)² = 0', false); } },
    { title: 'Not a circle at all', text: 'x² + 2y² = 8 has unequal x² and y² coefficients. See what it is instead.', run(api) { api.setEquation('x² + 2y² = 8', false); } },
  ],
});
export const S = page.S;
