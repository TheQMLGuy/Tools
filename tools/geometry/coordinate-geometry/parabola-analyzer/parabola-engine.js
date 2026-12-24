/**
 * Parabola engine.
 *
 * - Reads any parabola equation: y² = 4ax, x² = -4ay, (y-k)² = 4a(x-h), y = ax² + bx + c, or tilted (with an xy term)
 * - Or define it by focus and vertex, by directrix and vertex, or by the length of the latus rectum
 * - Parametric point (at², 2at), tangent, normal and chord at parameters, tangent with a given slope
 * - Focal chord, normal chord, chord of contact, diameter
 *
 * The parabola is stored as its vertex (h, k), a (vertex to focus), and u, the unit vector from the vertex
 * towards the focus. v is at right angles to u. A point is  vertex + a t² u + 2 a t v.
 * Lines come back in general form Ax + By + C = 0 (see conic-core.js).
 */
var CGcore = typeof CG !== 'undefined' ? CG : require('../conic-core.js');

const PARABOLA_DIRECTIONS = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, up: { x: 0, y: 1 }, down: { x: 0, y: -1 } };

class AdvancedParabolaEngine {
    constructor() { this.reset(); }

    reset() {
        this.a = 1;                    // distance from vertex to focus
        this.h = 0; this.k = 0;        // vertex
        this.u = { x: 1, y: 0 };       // direction the parabola opens in
        this.properties = null;
        this.currentT = 1;
    }

    /** 'right', 'left', 'up', 'down', or 'tilted' when the axis is not parallel to x or y. */
    get orientation() {
        for (const name in PARABOLA_DIRECTIONS) { const d = PARABOLA_DIRECTIONS[name]; if (d.x === this.u.x && d.y === this.u.y) return name; }
        return 'tilted';
    }
    set orientation(name) { this.setOrientation(name); }
    /** Direction the parabola opens in, in degrees from the positive x direction. */
    get angle() { return CGcore.degOf(this.u); }
    /** The direction across the axis. Chosen to point up (or right), which gives the textbook forms (2at, at²) and (-at², 2at). */
    get v() { const w = CGcore.V.rot90(this.u); return w.y < 0 || (w.y === 0 && w.x < 0) ? { x: -w.x, y: -w.y } : w; }

    setOrientation(o) {
        if (PARABOLA_DIRECTIONS[o]) this.u = { ...PARABOLA_DIRECTIONS[o] };
        else if (isFinite(Number(o))) this.u = CGcore.unitAt(Number(o));
        return this;
    }

    // ----------------------------------------------------- ways to define the parabola

    setFromEquation(equation) {
        const q = CGcore.parseEquation(equation);
        if (q.error) return { error: q.error };
        const red = CGcore.reduceConic(q);
        if (red.type !== 'parabola') {
            if (red.type === 'nothing') return { error: red.note };
            return { error: `That is ${CGcore.conicName(red)}, not a parabola. A parabola has exactly one squared direction (B² - 4AC = 0) and a first-degree term along the other.` };
        }
        this.a = red.a; this.h = red.vertex.x; this.k = red.vertex.y; this.u = red.u;
        return this.calculate();
    }

    /** Focus and vertex fix everything: a is the distance between them and the parabola opens from the vertex towards the focus. */
    setFromFocus(fx, fy, vertexX = null, vertexY = null) {
        const vx = vertexX === null ? 0 : vertexX, vy = vertexY === null ? 0 : vertexY, d = Math.hypot(fx - vx, fy - vy);
        if (!(d > 1e-12)) return { error: 'The focus cannot sit on the vertex.' };
        this.h = vx; this.k = vy; this.a = d; this.u = CGcore.snap({ x: fx - vx, y: fy - vy });
        return this.calculate();
    }

    /** Directrix (any line, such as "x = -2" or "x + y = 1") and vertex: a is the distance from the vertex to the line. */
    setFromDirectrix(directrixEq, vertexX = null, vertexY = null) {
        const q = CGcore.parseEquation(directrixEq);
        if (q.error) return { error: q.error };
        if (q.A || q.B || q.C || (!q.D && !q.E)) return { error: 'The directrix must be a straight line, such as x = -2 or y = 3.' };
        const L = CGcore.line(q.D, q.E, q.F), vertex = { x: vertexX === null ? 0 : vertexX, y: vertexY === null ? 0 : vertexY };
        const foot = CGcore.footOnLine(L, vertex), d = CGcore.V.dist(foot, vertex);
        if (!(d > 1e-12)) return { error: 'The vertex cannot lie on the directrix.' };
        this.h = vertex.x; this.k = vertex.y; this.a = d; this.u = CGcore.snap(CGcore.V.sub(vertex, foot));
        return this.calculate();
    }

    /** The latus rectum (the chord through the focus, across the axis) is 4a long. */
    setFromLatusRectum(length, orientation = 'right', h = 0, k = 0) {
        if (!(length > 0)) return { error: 'The latus rectum must have a positive length.' };
        this.a = length / 4; this.h = h; this.k = k; this.setOrientation(orientation);
        return this.calculate();
    }

    setFromParameter(a, orientation = 'right', h = 0, k = 0) {
        if (!(Math.abs(a) > 0)) return { error: 'a must not be zero.' };
        this.a = Math.abs(a); this.h = h; this.k = k; this.setOrientation(orientation);
        return this.calculate();
    }

    setVertex(h, k) { this.h = h; this.k = k; return this.calculate(); }

    // ----------------------------------------------------- everything about the parabola

    calculate() {
        const { a, h, k, u } = this, V = CGcore.V, v = this.v;
        if (!(a > 0) || !isFinite(a)) return { error: 'a must be positive.' };
        const vertex = { x: h, y: k }, focus = V.add(vertex, u, a);
        // directrix: the line across the axis, a behind the vertex.  u·(P - vertex) = -a
        const directrix = CGcore.line(u.x, u.y, -(V.dot(u, vertex) - a), { type: 'directrix' });
        directrix.value = directrix.isVertical ? -directrix.C / directrix.A : directrix.isHorizontal ? -directrix.C / directrix.B : null;
        const axisOfSymmetry = CGcore.lineThrough(vertex, u, { type: 'axis' });
        const A = v.x * v.x, B = 2 * v.x * v.y, C = v.y * v.y;        // (v·(P - vertex))² = 4a u·(P - vertex)
        const general = { A, B, C, D: -2 * A * h - B * k - 4 * a * u.x, E: -2 * C * k - B * h - 4 * a * u.y, F: A * h * h + B * h * k + C * k * k + 4 * a * (u.x * h + u.y * k) };
        const cuts = CGcore.axisIntercepts(general);
        this.properties = {
            parameter: a, vertex, focus, directrix, axisOfSymmetry,
            latusRectumLength: 4 * a,
            latusRectumEndpoints: [V.add(focus, v, 2 * a), V.add(focus, v, -2 * a)],
            eccentricity: 1,
            orientation: this.orientation, angle: this.angle,
            xIntercepts: cuts.x, yIntercepts: cuts.y,
            general,
        };
        this.properties.equations = this._getEquationForms();
        return this.properties;
    }

    _getEquationForms() {
        const { a, h, k } = this, f = n => CGcore.fmt(n), o = this.orientation;
        const sq = (s, c) => (f(c) === '0' ? `${s}²` : `(${s} ${c > 0 ? '-' : '+'} ${f(Math.abs(c))})²`);
        const lin = (s, c, coef) => (f(c) === '0' ? `${coef}${s}` : `${coef}(${s} ${c > 0 ? '-' : '+'} ${f(Math.abs(c))})`);
        const shift = (c, body) => (f(c) === '0' ? body : `${f(c)} ${body.startsWith('-') ? '-' : '+'} ${body.replace(/^-/, '')}`);
        const co = (n, body) => (f(n) === '1' ? body : f(n) + body);
        const general = CGcore.polyText(this.properties.general);
        if (o === 'right' || o === 'left') {
            const s = o === 'right' ? '' : '-';
            return { standard: `${sq('y', k)} = ${lin('x', h, s + f(4 * a))}`, parametric: `x = ${shift(h, s + co(a, 't²'))},  y = ${shift(k, co(2 * a, 't'))}`, general };
        }
        if (o === 'up' || o === 'down') {
            const s = o === 'up' ? '' : '-';
            return { standard: `${sq('x', h)} = ${lin('y', k, s + f(4 * a))}`, parametric: `x = ${shift(h, co(2 * a, 't'))},  y = ${shift(k, s + co(a, 't²'))}`, general };
        }
        return {
            standard: `Y² = ${f(4 * a)}X,  in axes turned ${f(this.angle)}° about the vertex (${f(h)}, ${f(k)})`,
            parametric: `X = ${co(a, 't²')},  Y = ${co(2 * a, 't')}  (same turned axes)`,
            general,
        };
    }

    /** The arithmetic behind the main numbers. */
    getSteps() {
        const { a } = this, P = this.properties, f = n => CGcore.fmt(n);
        return [
            `4a = ${f(4 * a)}, so a = ${f(a)}: the distance from the vertex to the focus`,
            `Focus = vertex + a along the axis = ${CGcore.pt(P.focus)}`,
            `Directrix = the line a behind the vertex, across the axis: ${P.directrix.equation}`,
            `Latus rectum = 4a = ${f(4 * a)}   (the chord through the focus, across the axis)`,
            'Eccentricity = 1: every point is exactly as far from the focus as from the directrix',
        ];
    }

    // ----------------------------------------------------- points on the parabola

    /** The point with parameter t. For y² = 4ax this is (at², 2at). */
    getParametricPoint(t) {
        const { a, h, k, u } = this, v = this.v;
        return { x: h + a * t * t * u.x + 2 * a * t * v.x, y: k + a * t * t * u.y + 2 * a * t * v.y, t };
    }

    /** Parameter of the point on the curve level with (x, y), measured across the axis. */
    getParameterFromPoint(x, y) { return CGcore.V.dot(this.v, { x: x - this.h, y: y - this.k }) / (2 * this.a); }

    /** Parameter of the point on the curve nearest to (px, py). */
    getClosestParameter(px, py) {
        const { a } = this, d = { x: px - this.h, y: py - this.k }, X = CGcore.V.dot(d, this.u), Y = CGcore.V.dot(d, this.v);
        // minimise (at² - X)² + (2at - Y)²: its derivative is 4a·(a t³ + (2a - X) t - Y)
        const dist = t => Math.hypot(a * t * t - X, 2 * a * t - Y);
        let best = Y / (2 * a);
        for (let t of [Y / (2 * a), Math.sqrt(Math.max(X, 0) / a), -Math.sqrt(Math.max(X, 0) / a)]) {
            for (let i = 0; i < 40; i++) {
                const slope = 3 * a * t * t + (2 * a - X);
                if (Math.abs(slope) < 1e-12) break;
                const step = (a * t * t * t + (2 * a - X) * t - Y) / slope;
                t -= step;
                if (Math.abs(step) < 1e-13) break;
            }
            if (isFinite(t) && dist(t) < dist(best)) best = t;
        }
        return best;
    }

    // ----------------------------------------------------- tangent, normal, chord

    /** Direction of the curve at t: the derivative (2at, 2a), that is t·u + v. */
    _tangentDir(t) { const v = this.v; return { x: t * this.u.x + v.x, y: t * this.u.y + v.y }; }

    /** Tangent at t. For y² = 4ax it is  t y = x + a t². */
    getTangentAt(t) {
        const point = this.getParametricPoint(t);
        return CGcore.lineThrough(point, this._tangentDir(t), { type: 'tangent', point, t });
    }

    /** The tangent with slope m. For y² = 4ax it is  y = mx + a/m. No tangent runs parallel to the axis. */
    getTangentBySlope(m) {
        const d = { x: 1, y: m }, du = CGcore.V.dot(d, this.u), dv = CGcore.V.dot(d, this.v);
        if (Math.abs(dv) < 1e-12) return { error: 'No tangent has this slope: it is parallel to the axis of the parabola.' };
        const t = du / dv, point = this.getParametricPoint(t);
        return CGcore.lineThrough(point, d, { type: 'tangent', point, t });
    }

    /** Normal at t: through the point, at right angles to the tangent. For y² = 4ax it is  y + t x = 2at + at³. */
    getNormalAt(t) {
        const point = this.getParametricPoint(t);
        return CGcore.lineThrough(point, CGcore.V.rot90(this._tangentDir(t)), { type: 'normal', point, t });
    }

    /** The chord joining the points t1 and t2. It passes through the focus exactly when t1·t2 = -1. */
    getChord(t1, t2) {
        const p1 = this.getParametricPoint(t1), p2 = this.getParametricPoint(t2);
        if (Math.abs(t1 - t2) < 1e-12) return { error: 'The two ends are the same point.' };
        return CGcore.lineThroughPoints(p1, p2, { type: 'chord', points: [p1, p2], t: [t1, t2], length: CGcore.V.dist(p1, p2), isFocalChord: this._isFocalChord(t1, t2) });
    }

    _isFocalChord(t1, t2) { return Math.abs(t1 * t2 + 1) < 1e-6; }

    /** The focal chord from t: its other end is at -1/t. */
    getFocalChord(t) {
        if (Math.abs(t) < 1e-12) return { error: 'The focal chord from the vertex is the axis itself, which meets the curve only once.' };
        return this.getChord(t, -1 / t);
    }

    /** The normal at t meets the curve again at -t - 2/t. */
    getNormalChord(t) {
        if (Math.abs(t) < 1e-12) return { error: 'The normal at the vertex is the axis, which does not meet the curve again.' };
        return this.getChord(t, -t - 2 / t);
    }

    // ----------------------------------------------------- further constructions

    /** Chord of contact of the two tangents from an outside point. For y² = 4ax it is  y y₁ = 2a(x + x₁). */
    getChordOfContact(x1, y1) {
        const { a, u } = this, v = this.v, vertex = { x: this.h, y: this.k }, d = { x: x1 - this.h, y: y1 - this.k };
        const X1 = CGcore.V.dot(d, u), Y1 = CGcore.V.dot(d, v);
        if (Y1 * Y1 <= 4 * a * X1) return { error: 'The point is not outside the parabola, so no two tangents pass through it.' };
        const n = { x: -2 * a * u.x + Y1 * v.x, y: -2 * a * u.y + Y1 * v.y };        // -2aX + Y₁Y - 2aX₁ = 0 in the parabola's own axes
        return CGcore.line(n.x, n.y, -(CGcore.V.dot(n, vertex) + 2 * a * X1), { type: 'chord of contact', externalPoint: { x: x1, y: y1 } });
    }

    /** Diameter: the line through the midpoints of all chords of slope m. It is parallel to the axis. For y² = 4ax: y = 2a/m. */
    getDiameter(m) {
        const d = { x: 1, y: m }, du = CGcore.V.dot(d, this.u), dv = CGcore.V.dot(d, this.v), v = this.v;
        if (Math.abs(dv) < 1e-12) return { error: 'Chords parallel to the axis meet the curve only once, so they have no midpoints.' };
        const L = CGcore.line(v.x, v.y, -(CGcore.V.dot(v, { x: this.h, y: this.k }) + 2 * this.a * du / dv), { type: 'diameter', slopeOfChords: m });
        L.value = L.isHorizontal ? -L.C / L.B : L.isVertical ? -L.C / L.A : null;
        return L;
    }

    /** Tangents at right angles to each other meet on the directrix. */
    getDirectorCircle() {
        return { type: 'director_locus', description: 'For a parabola, tangents at right angles meet on the directrix', locus: this.properties ? this.properties.directrix : null };
    }

    // ----------------------------------------------------- plotting

    generatePlotPoints(tMin = -5, tMax = 5, steps = 200) {
        const points = [];
        for (let i = 0; i <= steps; i++) points.push(this.getParametricPoint(tMin + (i * (tMax - tMin)) / steps));
        return points;
    }

    getViewBounds(padding = 1) {
        const P = this.properties, V = CGcore.V;
        return CGcore.box([P.vertex, V.add(P.vertex, this.u, -this.a), this.getParametricPoint(2.4), this.getParametricPoint(-2.4)], 0.18 * padding);
    }
}

const PARABOLA_PRESETS = [
    { id: 'standard', name: 'Opens right', equation: 'y² = 8x', description: 'a = 2, focus (2, 0), directrix x = -2' },
    { id: 'left', name: 'Opens left', equation: 'y² = -4x', description: 'a = 1, focus (-1, 0)' },
    { id: 'up', name: 'Opens up', equation: 'x² = 4y', description: 'a = 1, focus (0, 1)' },
    { id: 'down', name: 'Opens down', equation: 'x² = -6y', description: 'a = 1.5, focus (0, -1.5)' },
    { id: 'quadratic', name: 'Quadratic', equation: 'y = x² - 4x + 3', description: 'Vertex (2, -1), a = 0.25' },
    { id: 'shifted', name: 'Shifted', equation: '(y - 2)² = 8(x - 1)', description: 'Vertex (1, 2), a = 2' },
    { id: 'tilted', name: 'Tilted', equation: 'x² - 2xy + y² - 8x - 8y = 0', description: 'Axis along y = x, a = √2' },
];

if (typeof module !== 'undefined' && module.exports) module.exports = { AdvancedParabolaEngine, PARABOLA_PRESETS };
