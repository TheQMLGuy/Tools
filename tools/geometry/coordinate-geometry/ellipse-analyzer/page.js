// The ellipse playground: every point whose distances to two foci add up to the same number, 2a.
// Numbers come from ellipse-engine.js (AdvancedEllipseEngine) and conic-core.js (CG); conic-page.js lays the page out.
import { theme, alpha } from '../../../../lab/lab.js';
import { conicPage, nb, num, par, pt, eqText, draw, col } from '../conic-page.js';

const core = CG, V = core.V;
const E = new AdvancedEllipseEngine();
const R = Math.PI / 180;
const Pr = () => E.properties;
const degText = t => { let d = ((t / R) % 360 + 360) % 360; if (d > 359.9995) d = 0; return num(d, 1) + '°'; };
const vAxis = () => V.rot90(E.u);
/** Same a, new eccentricity: b = a √(1 − e²). */
const withE = e => E.setFromParameters(E.a, E.a * Math.sqrt(1 - e * e), E.h, E.k, E.tilt);

export const page = conicPage({
  name: 'ellipse', article: 'an', engine: E,
  presets: ELLIPSE_PRESETS,
  defaultEq: 'x²/25 + y²/9 = 1',
  t0: 60 * R, q0: 200 * R, m0: -0.5,
  slider: { label: 'eccentricity e (a stays)', min: 0, max: 0.98, step: 0.01, format: v => num(v, 2), get: () => Pr().eccentricity, set: v => withE(v).error },
  defTitle: 'The definition: two distances, one sum',
  defRead: [['p1', 'PF₁'], ['p2', 'PF₂'], ['sum', 'PF₁ + PF₂']],
  parts: [['c', 'centre'], ['a', 'a (semi-major)'], ['b', 'b (semi-minor)'], ['e', 'eccentricity c/a'], ['f', 'foci'], ['v', 'vertices'], ['d', 'directrices'], ['lr', 'latus rectum 2b²/a'], ['area', 'area πab']],
  tools: ['tangent', 'chord', 'line', 'slope'],

  inside: () => Pr().center,
  view: () => E.getViewBounds(),
  general: () => Pr().general,
  typed: () => ((E.isHorizontal || E.isVertical) ? Pr().equations.standard : Pr().equations.general),
  forms: () => [['standard', Pr().equations.standard], ['general', Pr().equations.general], ['parametric', Pr().equations.parametric]],

  pointAt: t => E.getParametricPoint(t),
  next: t => t + 4 * R,
  nearest: at => E.getAngleFromPoint(at.x, at.y),

  handles() {
    const P = Pr(), [f1, f2] = P.foci, v2 = P.vertices[1], b2 = P.coVertices[1];
    const hs = [
      { x: P.center.x, y: P.center.y, role: 'C', label: 'C', color: theme.c('--ink'), dx: -10, dy: 14, align: 'right' },
      { x: v2.x, y: v2.y, role: 'V', label: 'V₂', color: col.curve(), shape: 'square', dy: 14 },
      { x: b2.x, y: b2.y, role: 'B', label: 'B₂', color: col.curve(), shape: 'square' },
    ];
    if (!P.isCircle) hs.push({ x: f1.x, y: f1.y, role: 'F1', label: 'F₁', color: col.focus(), dy: 15 }, { x: f2.x, y: f2.y, role: 'F2', label: 'F₂', color: col.focus(), dy: 15 });
    return hs;
  },
  drag(role, at) {
    const P = Pr(), C = P.center;
    if (role === 'C') { E.setCenter(at.x, at.y); return null; }
    if (role === 'F1' || role === 'F2') {
      const other = P.foci[role === 'F1' ? 1 : 0], c = V.dist(at, other) / 2;
      if (c >= E.a * 0.995) return `The foci cannot be ${num(2 * c)} apart: the string is only 2a = ${num(2 * E.a)} long, and it must reach from one focus to the curve and back to the other.`;
      E.setFromFoci(at, other, 2 * E.a); return null;
    }
    if (role === 'V') {
      const a = V.dist(at, C); if (a < 0.05) return 'The vertex cannot sit on the centre.';
      E.setFromParameters(a, E.b, C.x, C.y, Math.atan2(at.y - C.y, at.x - C.x) / R); return null;
    }
    if (role === 'B') {
      const b = V.dist(at, C); if (b < 0.05) return 'The ellipse cannot be squashed flat: b must stay above 0.';
      E.setFromParameters(E.a, b, C.x, C.y, E.tilt); return null;
    }
    return null;
  },

  drawParts(p) {
    const P = Pr(), muted = theme.c('--ink-muted');
    const [v1, v2] = P.vertices, [b1, b2] = P.coVertices;
    draw.seg(p, v1, v2, col.axis(), null, { width: 1.5, dash: [3, 6] });
    draw.seg(p, b1, b2, col.axis(), null, { width: 1.5, dash: [3, 6] });
    p.text(v1.x, v1.y, 'V₁', { dx: -10, dy: 14, align: 'right', bg: true, weight: 700 });
    p.text(b1.x, b1.y, 'B₁', { dx: 9, dy: 14, bg: true, weight: 700 });
    p.dot(v1.x, v1.y, { r: 4.5, color: col.curve() }); p.dot(b1.x, b1.y, { r: 4.5, color: col.curve() });
    const mid = V.add(P.center, E.u, -0.5 * E.a);
    p.text(mid.x, mid.y, `2a = ${num(2 * E.a)}`, { dy: -11, align: 'center', bg: true, color: muted, size: 11.5, weight: 680 });
    const midb = V.add(P.center, vAxis(), -0.5 * E.b);
    p.text(midb.x, midb.y, `2b = ${num(2 * E.b)}`, { dx: 8, bg: true, color: muted, size: 11.5, weight: 680 });
    P.directrices.lines.forEach((L, i) => {
      p.abc(L.A, L.B, L.C, { color: col.directrix(), width: 2, dash: [9, 5] });
      draw.lineLabel(p, L, V.add(V.add(P.center, E.u, (i ? 1 : -1) * P.directrices.distance), vAxis(), (p.rect.W < 420 ? -1.9 : 0.8) * E.b), draw.lineName(p, 'directrix', L), true);
    });
    if (P.isCircle) p.text(P.center.x, P.center.y, 'both foci at the centre', { dx: 12, dy: -14, bg: true, color: muted, size: 11.5 });
  },
  drawCurve(p) { p.path(E.generatePlotPoints(240), { color: col.curve(), width: 3 }); },
  drawDefinition(p, P) {
    const [f1, f2] = Pr().foci;
    draw.seg(p, P, f1, col.focus(), `${num(V.dist(P, f1))}`, { width: 3 });
    draw.seg(p, P, f2, col.focus(), `${num(V.dist(P, f2))}`, { width: 3, side: -1, dash: [8, 4] });
  },

  definition(P) {
    const [f1, f2] = Pr().foci, d1 = V.dist(P, f1), d2 = V.dist(P, f2);
    return { d1, d2, read: [['p1', num(d1)], ['p2', num(d2)], ['sum', num(d1 + d2), true]] };
  },
  fillParts(read) {
    const P = Pr();
    read.set('c', pt(P.center)); read.set('a', num(E.a)); read.set('b', num(E.b)); read.set('e', num(P.eccentricity));
    read.set('f', P.foci.map(q => pt(q)).map(nb).join('  ')); read.set('v', P.vertices.map(q => pt(q)).map(nb).join('  '));
    read.set('d', P.directrices.lines.length ? P.directrices.lines.map(L => core.lineText(L).replace(/-/g, '−')).map(nb).join('  ') : 'none (a circle)');
    read.set('lr', num(P.latusRectum)); read.set('area', num(P.area));
  },

  storyWalk(P) {
    const Prp = Pr(), [f1, f2] = Prp.foci, d1 = V.dist(P, f1), d2 = V.dist(P, f2);
    const L = Prp.directrices.lines[1], pd = L ? core.distToLine(L, P) : null;
    return {
      title: `PF₁ + PF₂ = ${num(d1 + d2)}, wherever P is`,
      body: `Tie a loop of string round two pins, the <b>foci</b>, pull it tight with a pencil and draw: that is an <b>ellipse</b>. The two distances change as P moves, but their sum is the string's length, <b>2a</b>. Press <b>step</b> or <b>run</b>, or drag P.`,
      math: `P = ${pt(P)}    (eccentric angle ${degText(P.theta)})\n` +
        `PF₁ = √((${num(P.x)} − ${par(f1.x)})² + (${num(P.y)} − ${par(f1.y)})²) = ${num(d1)}\n` +
        `PF₂ = √((${num(P.x)} − ${par(f2.x)})² + (${num(P.y)} − ${par(f2.y)})²) = ${num(d2)}\n` +
        `PF₁ + PF₂ = ${num(d1)} + ${num(d2)} = <em>${num(d1 + d2)}</em> = 2a` +
        (L ? `\nand PF₂ ÷ (distance to the directrix ${core.lineText(L)}) = ${num(d2)} ÷ ${num(pd)} = <em>${num(d2 / pd)}</em> = e` : '\nA circle has no directrix: its two foci sit together at the centre.'),
    };
  },
  storyShape() {
    const P = Pr();
    return {
      title: P.isCircle ? `a = b = ${num(E.a)}: a circle, e = 0` : `a = ${num(E.a)}, b = ${num(E.b)}, e = ${num(P.eccentricity)}`,
      body: `The <b>semi-major axis</b> a is the half-width the long way, the <b>semi-minor axis</b> b the short way. The foci sit c = √(a² − b²) from the centre, and the <b>eccentricity</b> e = c / a says how stretched it is: 0 is a circle, close to 1 is a long thin oval. Drag C, the foci, V₂ or B₂, slide e, or type an equation.`,
      math: E.getSteps().map(eqText).join('\n') + `\narea = π a b = <em>${num(P.area)}</em>`,
    };
  },
  storyDrag(role) {
    const P = Pr();
    if (role === 'C') return { title: `The centre moved to ${pt(P.center)}`, body: 'Moving the centre carries the foci, vertices and directrices with it; a, b and e stay.', math: `${eqText(P.equations.standard)}\nfoci ${P.foci.map(q => pt(q)).join(' and ')}` };
    if (role === 'F1' || role === 'F2') return {
      title: `Foci ${num(2 * P.c)} apart, same string 2a = ${num(2 * E.a)}`,
      body: 'Moving a focus with the string length kept: the further apart the pins, the thinner the ellipse, because less string is left for the width. Bring them together and it rounds into a circle.',
      math: `c = half the distance between the foci = ${num(P.c)}\nb = √(a² − c²) = √(${num(E.a * E.a)} − ${num(P.c * P.c)}) = <em>${num(E.b)}</em>\ne = c / a = ${num(P.c)} / ${num(E.a)} = <em>${num(P.eccentricity)}</em>`,
    };
    return {
      title: `a = ${num(E.a)}, b = ${num(E.b)}`,
      body: role === 'V' ? 'Dragging V₂ stretches the long axis and can turn the whole ellipse. If a becomes shorter than b, the long and short axes swap names.' : 'Dragging B₂ changes the short axis. Make it longer than a and it becomes the long axis.',
      math: `c = √(a² − b²) = √(${num(E.a * E.a)} − ${num(E.b * E.b)}) = ${num(P.c)}    e = c / a = <em>${num(P.eccentricity)}</em>\n${eqText(E.isHorizontal || E.isVertical ? P.equations.standard : P.equations.general)}`,
    };
  },

  tangentAt: t => E.getTangentAt(t),
  normalAt: t => E.getNormalAt(t),
  chord(t1, t2) {
    const p1 = E.getParametricPoint(t1), p2 = E.getParametricPoint(t2), len = V.dist(p1, p2);
    if (len < 1e-9) return { error: 'The two ends are the same point.' };
    return core.lineThroughPoints(p1, p2, { type: 'chord', points: [p1, p2], length: len });
  },
  tangentsBySlope: m => E.getTangentBySlope(m),
  toolMath(T, S) {
    const P = Pr();
    if (T.tool === 'tangent') {
      const [f1, f2] = P.foci, tu = V.unit({ x: T.tangent.B, y: -T.tangent.A });
      const ang = f => (V.dist(f, T.P) < 1e-12 ? 90 : Math.acos(Math.min(1, Math.abs(V.dot(tu, V.unit(V.sub(f, T.P)))))) / R);
      return {
        titleTail: 'bounces F₁ into F₂',
        body: 'The tangent makes equal angles with PF₁ and PF₂. A sound made at one focus of an elliptical room bounces off the wall straight to the other focus: a whispering gallery.',
        math: `angle(tangent, PF₁) = <em>${num(ang(f1), 2)}°</em>    angle(tangent, PF₂) = <em>${num(ang(f2), 2)}°</em>`,
      };
    }
    if (T.tool === 'chord' && !T.chord.error) {
      const m = { x: (T.chord.points[0].x + T.chord.points[1].x) / 2, y: (T.chord.points[0].y + T.chord.points[1].y) / 2 };
      return { body: 'The arithmetic below gives its midpoint.', math: `midpoint of PQ = ${pt(m)}` };
    }
    if (T.tool === 'slope') {
      const n = Array.isArray(T.lines) ? T.lines.length : 0;
      return { body: n === 2 ? 'An ellipse is closed and curved all round, so every slope has two tangents, one on each side.' : '' };
    }
    return null;
  },
  toolDefaults() {
    const P = Pr(), C = P.center, u = E.u, v = vAxis();
    return { L1: V.add(V.add(C, u, -1.3 * E.a), v, -0.5 * E.b), L2: V.add(V.add(C, u, 1.2 * E.a), v, 0.9 * E.b) };
  },

  tries: [
    { title: 'Pins and string', text: 'Run the walk. The two orange lengths trade off against each other; their sum never moves.', run(api) { api.setEquation('x²/25 + y²/9 = 1'); api.S.topic = 'walk'; api.transport.run(); return null; } },
    { title: 'Eccentricity toward 0', text: 'Slide e down to 0.05. The foci crowd into the centre, the directrices fly away, and it is nearly a circle.', run(api) { withE(0.05); api.reshaped(); return {
      title: `e = 0.05: almost a circle`, body: `With the foci only ${num(2 * Pr().c)} apart the string pulls nearly the same length everywhere, so a and b are almost equal (b = ${num(E.b)}). The directrices sit a / e = ${num(Pr().directrices.distance)} from the centre, far outside the picture: at e = 0 they are gone and the curve is a circle.`, math: E.getSteps().map(eqText).join('\n') }; } },
    { title: 'Eccentricity toward 1', text: 'Slide e up to 0.98. The foci run out toward the vertices and the ellipse flattens into a stick.', run(api) { withE(0.98); api.reshaped(); return {
      title: 'e = 0.98: nearly a line segment', body: `The foci are ${num(2 * Pr().c)} apart out of a string 2a = ${num(2 * E.a)} long, so almost no string is left for the width: b = ${num(E.b)}. At e = 1 the ellipse would collapse into the segment between the foci; push past it and the curve opens into a hyperbola.`, math: E.getSteps().map(eqText).join('\n') }; } },
    { title: 'The whispering gallery', text: 'Turn on the tangent. It makes equal angles with the two focal lines at every point.', run(api) { api.tool('tangent'); api.S.t = 130 * R; } },
    { title: 'Not an ellipse', text: 'x² − y² = 1 has squares of opposite sign. See what it is instead.', run(api) { api.setEquation('x² - y² = 1', false); } },
  ],
});
export const S = page.S;
