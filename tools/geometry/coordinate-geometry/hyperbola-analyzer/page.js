// The hyperbola playground: every point whose distances to two foci differ by the same amount, 2a.
// Numbers come from hyperbola-engine.js (AdvancedHyperbolaEngine) and conic-core.js (CG); conic-page.js lays the page out.
import { theme, alpha } from '../../../../lab/lab.js';
import { conicPage, nb, num, par, pt, eqText, draw, col } from '../conic-page.js';

const core = CG, V = core.V;
const E = new AdvancedHyperbolaEngine();
const R = Math.PI / 180;
const Pr = () => E.properties;
const vAxis = () => V.rot90(E.u);
// P's place: t in [-L, L] is the branch through V₂ (s = t), t in [10 - L, 10 + L] the branch through V₁ (s = t - 10).
// On a branch, the point is (±a cosh s, b sinh s) in the hyperbola's own axes; the engine's angle θ has sec θ = ±cosh s.
const L = 2, OTHER = 10;
const split = t => (t > OTHER / 2 ? { br: -1, s: t - OTHER } : { br: 1, s: t });
const thetaOf = t => { const { br, s } = split(t); return br > 0 ? Math.atan(Math.sinh(s)) : Math.PI + Math.atan(Math.sinh(s)); };
function ptAt(t) { const p = E.getParametricPoint(thetaOf(t)), sp = split(t); p.s = sp.s; p.branch = sp.br; return p; }
let curT = 0.7;        // P's place, kept here so inside() can be asked before the page object exists
const withE = e => E.setFromParameters(E.a, E.a * Math.sqrt(e * e - 1), E.h, E.k, E.tilt);

export const page = conicPage({
  name: 'hyperbola', article: 'a', engine: E,
  presets: HYPERBOLA_PRESETS,
  defaultEq: 'x²/16 - y²/9 = 1',
  t0: 0.7, q0: OTHER - 0.6, m0: 1.5,
  slider: { label: 'eccentricity e (a stays)', min: 1.02, max: 4, step: 0.01, format: v => num(v, 2), get: () => Pr().eccentricity, set: v => withE(v).error },
  defTitle: 'The definition: two distances, one difference',
  defRead: [['p1', 'PF₁'], ['p2', 'PF₂'], ['diff', '|PF₁ − PF₂|']],
  parts: [['c', 'centre'], ['a', 'a'], ['b', 'b'], ['e', 'eccentricity c/a'], ['f', 'foci'], ['v', 'vertices'], ['as', 'asymptotes'], ['d', 'directrices']],
  tools: ['tangent', 'chord', 'line', 'slope'],
  oneMeet: 'A line parallel to an asymptote meets a hyperbola only once: it heads off alongside one branch for ever.',

  inside: () => { const P = ptAt(curT); return Pr().foci[V.dist(P, Pr().foci[0]) < V.dist(P, Pr().foci[1]) ? 0 : 1]; },
  view: () => E.getViewBounds(),
  general: () => Pr().general,
  typed: () => ((E.isHorizontal || E.isVertical) ? Pr().equations.standard : Pr().equations.general),
  forms: () => [['standard', Pr().equations.standard], ['general', Pr().equations.general], ['parametric', Pr().equations.parametric]],

  pointAt: t => ptAt(t),
  next(t) { const { br, s } = split(t), n = s + 0.06; if (n <= L) return br > 0 ? n : OTHER + n; return br > 0 ? OTHER - L : -L; },
  nearest(at) {
    const l = E.frame.local(at), along = E.onX ? l.X : l.Y, across = E.onX ? l.Y : l.X;
    const s = Math.max(-1.5 * L, Math.min(1.5 * L, Math.asinh(across / E.b)));
    return along >= 0 ? s : OTHER + s;
  },

  handles() {
    const P = Pr(), [f1, f2] = P.foci, v2 = P.vertices[1], b2 = P.coVertices[1];
    return [
      { x: P.center.x, y: P.center.y, role: 'C', label: 'C', color: theme.c('--ink'), dx: -10, dy: 14, align: 'right' },
      { x: v2.x, y: v2.y, role: 'V', label: 'V₂', color: col.curve(), shape: 'square', dx: -10, align: 'right' },
      { x: b2.x, y: b2.y, role: 'B', label: 'B₂', color: col.curve(), shape: 'square' },
      { x: f1.x, y: f1.y, role: 'F1', label: 'F₁', color: col.focus(), dy: 15 },
      { x: f2.x, y: f2.y, role: 'F2', label: 'F₂', color: col.focus(), dy: 15 },
    ];
  },
  drag(role, at) {
    const P = Pr(), C = P.center;
    if (role === 'C') { E.setCenter(at.x, at.y); return null; }
    if (role === 'F1' || role === 'F2') {
      const other = P.foci[role === 'F1' ? 1 : 0], c = V.dist(at, other) / 2;
      if (c <= E.a * 1.005) return `The foci must be more than 2a = ${num(2 * E.a)} apart: two points closer than that cannot differ in distance by 2a.`;
      const mid = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }, dir = role === 'F2' ? V.sub(at, other) : V.sub(other, at);
      E.setFromParameters(E.a, Math.sqrt(c * c - E.a * E.a), mid.x, mid.y, Math.atan2(dir.y, dir.x) / R); return null;
    }
    if (role === 'V') {
      const a = V.dist(at, C); if (a < 0.05) return 'The vertex cannot sit on the centre.';
      E.setFromParameters(a, E.b, C.x, C.y, Math.atan2(at.y - C.y, at.x - C.x) / R); return null;
    }
    if (role === 'B') {
      const b = V.dist(at, C); if (b < 0.05) return 'b must stay above 0, or the branches close up onto the axis.';
      E.setFromParameters(E.a, b, C.x, C.y, E.tilt); return null;
    }
    return null;
  },

  drawParts(p) {
    const P = Pr(), muted = theme.c('--ink-muted'), C = P.center, u = E.u, v = vAxis(), a = E.a, b = E.b;
    const box = [V.add(V.add(C, u, a), v, b), V.add(V.add(C, u, -a), v, b), V.add(V.add(C, u, -a), v, -b), V.add(V.add(C, u, a), v, -b)];
    p.path(box, { close: true, color: col.axis(), width: 1.25, dash: [4, 5], fill: alpha(col.curve(), 0.05) });
    P.asymptotes.forEach((A, i) => {
      p.abc(A.A, A.B, A.C, { color: theme.c('--ink-faint'), width: 1.75, dash: [10, 6] });
      draw.lineLabel(p, A, V.add(V.add(C, u, 1.9 * a), v, (i ? -1 : 1) * 1.9 * b), draw.lineName(p, 'asymptote', A), false);
    });
    p.abc(...(() => { const T = core.lineThrough(C, u); return [T.A, T.B, T.C]; })(), { color: col.axis(), width: 1.25, dash: [3, 6] });
    P.directrices.lines.forEach((Ld, i) => {
      p.abc(Ld.A, Ld.B, Ld.C, { color: col.directrix(), width: 2, dash: [9, 5] });
      draw.lineLabel(p, Ld, V.add(V.add(C, u, (i ? 1 : -1) * P.directrices.distance), v, -1.8 * b), draw.lineName(p, 'directrix', Ld), true);
    });
    const v1 = P.vertices[0], b1 = P.coVertices[0];
    p.dot(v1.x, v1.y, { r: 4.5, color: col.curve() }); p.text(v1.x, v1.y, 'V₁', { dx: 10, dy: -12, bg: true, weight: 700 });
    p.dot(b1.x, b1.y, { r: 3.5, color: muted }); p.text(b1.x, b1.y, 'B₁', { dx: 9, dy: 13, bg: true, weight: 700, color: muted });
    p.text(C.x, C.y, `2a = ${num(2 * a)}`, { dy: 16, dx: 10, bg: true, color: muted, size: 11.5, weight: 680 });
  },
  drawCurve(p) {
    const v = p.view, reach = Math.hypot(v.x[1] - v.x[0], v.y[1] - v.y[0]) + V.dist(Pr().center, { x: (v.x[0] + v.x[1]) / 2, y: (v.y[0] + v.y[1]) / 2 });
    for (const br of [1, -1]) p.path(E.generatePlotPoints(320, br, reach), { color: col.curve(), width: 3 });
  },
  drawDefinition(p, P) {
    const [f1, f2] = Pr().foci;
    draw.seg(p, P, f1, col.focus(), `${num(V.dist(P, f1))}`, { width: 3 });
    draw.seg(p, P, f2, col.focus(), `${num(V.dist(P, f2))}`, { width: 3, side: -1, dash: [8, 4] });
  },

  definition(P, S) {
    curT = S.t;
    const [f1, f2] = Pr().foci, d1 = V.dist(P, f1), d2 = V.dist(P, f2);
    return { d1, d2, read: [['p1', num(d1)], ['p2', num(d2)], ['diff', num(Math.abs(d1 - d2)), true]] };
  },
  fillParts(read) {
    const P = Pr(), lt = Lx => core.lineText(Lx).replace(/-/g, '−');
    read.set('c', pt(P.center)); read.set('a', num(E.a)); read.set('b', num(E.b)); read.set('e', num(P.eccentricity));
    read.set('f', P.foci.map(q => pt(q)).map(nb).join('  ')); read.set('v', P.vertices.map(q => pt(q)).map(nb).join('  '));
    read.set('as', P.asymptotes.map(lt).map(nb).join('  ')); read.set('d', P.directrices.lines.map(lt).map(nb).join('  '));
  },

  storyWalk(P) {
    const Prp = Pr(), [f1, f2] = Prp.foci, d1 = V.dist(P, f1), d2 = V.dist(P, f2), near2 = d2 < d1;
    const Ld = Prp.directrices.lines[near2 ? 1 : 0], f = near2 ? f2 : f1, df = near2 ? d2 : d1, pd = core.distToLine(Ld, P);
    return {
      title: `|PF₁ − PF₂| = ${num(Math.abs(d1 - d2))}, on both branches`,
      body: `A <b>hyperbola</b> is every point whose distances to two <b>foci</b> differ by the same amount, <b>2a</b>. On the branch round F₂, PF₁ is the longer; on the other branch PF₂ is. Press <b>run</b> and P runs out along one branch and comes back on the other. Drag P or click to place it.`,
      math: `P = ${pt(P)}    (branch through ${P.branch > 0 ? 'V₂' : 'V₁'})\n` +
        `PF₁ = √((${num(P.x)} − ${par(f1.x)})² + (${num(P.y)} − ${par(f1.y)})²) = ${num(d1)}\n` +
        `PF₂ = √((${num(P.x)} − ${par(f2.x)})² + (${num(P.y)} − ${par(f2.y)})²) = ${num(d2)}\n` +
        `|PF₁ − PF₂| = |${num(d1)} − ${num(d2)}| = <em>${num(Math.abs(d1 - d2))}</em> = 2a\n` +
        `PF${near2 ? '₂' : '₁'} ÷ (distance to its directrix ${core.lineText(Ld)}) = ${num(df)} ÷ ${num(pd)} = <em>${num(df / pd)}</em> = e`,
    };
  },
  storyShape() {
    const P = Pr();
    return {
      title: `a = ${num(E.a)}, b = ${num(E.b)}, e = ${num(P.eccentricity)}${P.isRectangular ? ': rectangular' : ''}`,
      body: `a runs from the centre to a <b>vertex</b>, b across, and the foci sit c = √(a² + b²) out. The branches hug the <b>asymptotes</b>, the diagonals of the dashed 2a by 2b box. The <b>eccentricity</b> e = c / a is always above 1. Drag C, a focus, V₂ or B₂, slide e, or type an equation.`,
      math: E.getSteps().map(eqText).join('\n'),
    };
  },
  storyDrag(role) {
    const P = Pr();
    if (role === 'C') return { title: `The centre moved to ${pt(P.center)}`, body: 'Moving the centre carries foci, vertices, asymptotes and directrices with it; a, b and e stay.', math: `${eqText(P.equations.standard)}\nasymptotes ${P.asymptotes.map(A => eqText(A.equation)).join(' and ')}` };
    if (role === 'F1' || role === 'F2') return {
      title: `Foci ${num(2 * P.c)} apart, same 2a = ${num(2 * E.a)}`,
      body: 'Moving a focus with a kept: the further apart the foci, the wider the branches open, because b = √(c² − a²) grows.',
      math: `c = ${num(P.c)}    b = √(c² − a²) = √(${num(P.c * P.c)} − ${num(E.a * E.a)}) = <em>${num(E.b)}</em>    e = c / a = <em>${num(P.eccentricity)}</em>`,
    };
    return {
      title: `a = ${num(E.a)}, b = ${num(E.b)}`,
      body: role === 'V' ? 'Dragging V₂ changes a and can turn the hyperbola.' : 'Dragging B₂ changes b: the asymptotes swing and the branches open or close.',
      math: `c = √(a² + b²) = ${num(P.c)}    e = <em>${num(P.eccentricity)}</em>    asymptote slopes ±b/a = ±${num(E.b / E.a)} from the transverse axis\n${eqText(E.isHorizontal || E.isVertical ? P.equations.standard : P.equations.general)}`,
    };
  },

  tangentAt: t => E.getTangentAt(thetaOf(t)),
  normalAt: t => E.getNormalAt(thetaOf(t)),
  chord(t1, t2) {
    const p1 = ptAt(t1), p2 = ptAt(t2), len = V.dist(p1, p2);
    if (len < 1e-9) return { error: 'The two ends are the same point.' };
    return core.lineThroughPoints(p1, p2, { type: 'chord', points: [p1, p2], length: len });
  },
  tangentsBySlope: m => E.getTangentBySlope(m),
  toolMath(T, S) {
    const P = Pr();
    if (T.tool === 'tangent') {
      const [f1, f2] = P.foci, tu = V.unit({ x: T.tangent.B, y: -T.tangent.A });
      const ang = f => Math.acos(Math.min(1, Math.abs(V.dot(tu, V.unit(V.sub(f, T.P)))))) / R;
      return { titleTail: 'halves the angle F₁PF₂', body: 'The tangent at P splits the angle between PF₁ and PF₂ exactly in two.', math: `angle(tangent, PF₁) = <em>${num(ang(f1), 2)}°</em>    angle(tangent, PF₂) = <em>${num(ang(f2), 2)}°</em>` };
    }
    if (T.tool === 'slope') {
      const ba = E.b / E.a;
      return { body: Array.isArray(T.lines) ? 'Slopes steeper than the asymptotes have two tangents.' : '', math: E.isHorizontal ? `needs a²m² > b²:  ${num(E.a * E.a)} × ${num(S.m * S.m, 4)} = ${num(E.a * E.a * S.m * S.m)} against b² = ${num(E.b * E.b)}` : `asymptote slopes ±b/a = ±${num(ba)} measured from the transverse axis` };
    }
    return null;
  },
  toolDefaults() {
    const P = Pr(), C = P.center, u = E.u, v = vAxis();
    return { L1: V.add(V.add(C, u, -2.2 * E.a), v, -1.2 * E.b), L2: V.add(V.add(C, u, 2.4 * E.a), v, 0.6 * E.b) };
  },

  tries: [
    { title: 'A rectangular hyperbola', text: 'x² − y² = 4: a = b, the asymptotes cross at right angles and e = √2.', run(api) { api.setEquation('x² - y² = 4'); } },
    { title: 'Eccentricity toward 1', text: 'Slide e down to 1.05. The branches fold into sharp hooks round the foci.', run(api) { withE(1.05); api.reshaped(); return {
      title: 'e = 1.05: hooks round the foci', body: `The foci sit just beyond the vertices (c = ${num(Pr().c)} against a = ${num(E.a)}), so b = ${num(E.b)} is tiny and the asymptotes almost lie on the axis. At e = 1 the hyperbola would stop being one: that is the parabola's value.`, math: E.getSteps().map(eqText).join('\n') }; } },
    { title: 'Eccentricity large', text: 'Slide e up to 4. The branches open out until they are almost straight lines.', run(api) { withE(4); api.reshaped(); return {
      title: 'e = 4: nearly two straight lines', body: `b = ${num(E.b)} is ${num(E.b / E.a)} times a, so the asymptotes are steep and each branch is barely bent: far from the vertices it is indistinguishable from its asymptote.`, math: E.getSteps().map(eqText).join('\n') }; } },
    { title: 'A line along an asymptote', text: 'Place a line parallel to an asymptote: the t² term vanishes and it meets the curve once.', run(api) {
      api.setEquation('x²/16 - y²/9 = 1'); api.tool('line'); api.S.L1 = { x: -6, y: -3 }; api.S.L2 = { x: 6, y: 6 }; } },
    { title: 'Collapse onto the asymptotes', text: 'x²/16 − y²/9 = 0 has 0 on the right. See what is left.', run(api) { api.setEquation('x²/16 - y²/9 = 0', false); } },
  ],
});
export const S = page.S;
