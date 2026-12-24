/**
 * Hyperbola engine.
 *
 * - Reads any hyperbola equation: x²/a² - y²/b² = 1, y²/a² - x²/b² = 1, shifted, expanded, or turned (xy = 4)
 * - Centre, a, b, foci, vertices, eccentricity, directrices, asymptotes, latus rectum, conjugate hyperbola
 * - Parametric point (a sec θ, b tan θ), tangent and normal at a point, tangents with a given slope
 *
 * The hyperbola is stored as its centre (h, k), a (centre to vertex), b, and u, the unit vector along the
 * transverse axis (the one through the vertices and foci). Lines come back in general form Ax + By + C = 0.
 */
var CGcore = typeof CG !== 'undefined' ? CG : require('../conic-core.js');

class AdvancedHyperbolaEngine {
    constructor() { this.reset(); }

    reset() {
        this.h = 0; this.k = 0;
        this.a = 4; this.b = 3;
        this.u = { x: 1, y: 0 };
        this.properties = null;
        this.currentTheta = Math.PI / 4;
    }

    /** Angle of the transverse axis in degrees: 0 opens left and right, 90 opens up and down. */
    get tilt() { return CGcore.degOf(this.u); }
    get isHorizontal() { return this.u.y === 0; }
    get isVertical() { return this.u.x === 0; }

    // ----------------------------------------------------- ways to define the hyperbola

    setFromEquation(equation) {
        const q = CGcore.parseEquation(equation);
        if (q.error) return { error: q.error };
        const red = CGcore.reduceConic(q);
        if (red.type !== 'hyperbola') {
            if (red.type === 'nothing') return { error: red.note };
            if (red.type === 'lines' && !red.parallel) return { error: `The right side works out to 0, so the hyperbola collapses onto its two asymptotes: ${red.lines.map(l => l.equation).join(' and ')}.` };
            return { error: `That is ${CGcore.conicName(red)}, not a hyperbola. A hyperbola has x² and y² terms of opposite sign, or an xy term (B² - 4AC > 0).` };
        }
        this.h = red.centre.x; this.k = red.centre.y; this.a = red.a; this.b = red.b; this.u = red.u;
        return this.calculate();
    }

    /** orientation: true or 'horizontal' (opens left and right), false or 'vertical' (up and down), or an angle in degrees. */
    setFromParameters(a, b, h = 0, k = 0, orientation = true) {
        if (!(a > 0) || !(b > 0)) return { error: 'a and b must both be positive.' };
        let deg = orientation === true || orientation === 'horizontal' ? 0 : orientation === false || orientation === 'vertical' ? 90 : Number(orientation);
        if (!isFinite(deg)) deg = 0;
        deg = ((deg % 180) + 180) % 180; if (deg > 90) deg -= 180;
        this.a = a; this.b = b; this.h = h; this.k = k; this.u = CGcore.unitAt(deg);
        return this.calculate();
    }

    setCenter(h, k) { this.h = h; this.k = k; return this.calculate(); }

    // ----------------------------------------------------- everything about the hyperbola

    calculate() {
        const { h, k, a, b, u } = this, V = CGcore.V;
        if (!(a > 0) || !(b > 0)) return { error: 'a and b must both be positive.' };
        const center = { x: h, y: k }, v = V.rot90(u);
        const c = Math.sqrt(a * a + b * b), e = c / a;
        this.frame = CGcore.Central.fromAxis(center, u, a, b, -1);
        this.onX = this.frame.s1 > 0;                 // the transverse axis is the frame's X axis

        const foci = [V.add(center, u, -c), V.add(center, u, c)];
        const along = V.dot(u, center);
        const half = b * b / a;
        const raw = this.frame.coefficients(), scale = a * a * b * b;
        const general = { A: raw.A * scale, B: raw.B * scale, C: raw.C * scale, D: raw.D * scale, E: raw.E * scale, F: raw.F * scale };
        const cuts = CGcore.axisIntercepts(general);
        // An asymptote runs through the centre along a·u ± b·v.
        const asymptotes = [1, -1].map(sg => {
            const L = CGcore.lineThrough(center, V.add(V.mul(u, a), v, sg * b), { type: 'asymptote' });
            L.intercept = L.isVertical ? null : -L.C / L.B;
            return L;
        });

        this.properties = {
            center, transverseAxis: a, conjugateAxis: b, c, eccentricity: e, tilt: this.tilt,
            isHorizontal: this.isHorizontal, isVertical: this.isVertical, isRectangular: Math.abs(a - b) < 1e-9 * Math.max(a, b),
            foci,
            vertices: [V.add(center, u, -a), V.add(center, u, a)],
            coVertices: [V.add(center, v, -b), V.add(center, v, b)],
            directrices: {
                lines: [-1, 1].map(sg => CGcore.line(u.x, u.y, -(along + sg * a / e), { type: 'directrix' })), distance: a / e,
                type: this.isHorizontal ? 'vertical' : this.isVertical ? 'horizontal' : 'tilted',
                values: [-1, 1].map(sg => (this.isVertical ? k : h) + sg * a / e),
            },
            asymptotes,
            latusRectum: 2 * half,
            latusRectumEnds: foci.map(f => [V.add(f, v, -half), V.add(f, v, half)]),
            xIntercepts: cuts.x, yIntercepts: cuts.y,
            general,
            directorCircle: a > b ? { center, radius: Math.sqrt(a * a - b * b) } : null,
        };
        const eq = this._getEquationForms();
        this.properties.equations = eq;
        this.properties.conjugate = eq.conjugate;
        return this.properties;
    }

    _getEquationForms() {
        const { h, k, a, b, onX } = this, f = n => CGcore.fmt(n), P = this.properties;
        const sq = (v, c) => (f(c) === '0' ? `${v}²` : `(${v} ${c > 0 ? '-' : '+'} ${f(Math.abs(c))})²`);
        const shift = (c, body) => (f(c) === '0' ? body : `${f(c)} + ${body}`);
        const out = { general: CGcore.polyText(P.general), asymptote1: P.asymptotes[0].equation, asymptote2: P.asymptotes[1].equation };
        const X = this.isHorizontal || this.isVertical ? sq('x', h) : 'X²', Y = this.isHorizontal || this.isVertical ? sq('y', k) : 'Y²';
        const first = onX ? X : Y, second = onX ? Y : X;
        out.standard = `${first}/${f(a * a)} - ${second}/${f(b * b)} = 1`;
        out.conjugate = `${second}/${f(b * b)} - ${first}/${f(a * a)} = 1`;
        if (this.isHorizontal || this.isVertical) {
            out.parametric = onX ? `x = ${shift(h, f(a) + ' sec θ')},  y = ${shift(k, f(b) + ' tan θ')}` : `x = ${shift(h, f(b) + ' tan θ')},  y = ${shift(k, f(a) + ' sec θ')}`;
        } else {
            const where = `,  in axes turned ${f(CGcore.degOf(this.frame.e1))}° about (${f(h)}, ${f(k)})`;
            out.standard += where; out.conjugate += '  (same turned axes)';
            out.parametric = (onX ? `X = ${f(a)} sec θ,  Y = ${f(b)} tan θ` : `X = ${f(b)} tan θ,  Y = ${f(a)} sec θ`) + '  (same turned axes)';
        }
        return out;
    }

    /** The arithmetic behind the main numbers. */
    getSteps() {
        const { a, b } = this, P = this.properties, f = n => CGcore.fmt(n);
        const steps = [
            `a² = ${f(a * a)} is under the positive term, b² = ${f(b * b)} under the negative one`,
            `c = √(a² + b²) = √(${f(a * a)} + ${f(b * b)}) = ${f(P.c)}   (centre to each focus)`,
            `e = c / a = ${f(P.c)} / ${f(a)} = ${f(P.eccentricity)}   (always more than 1)`,
            `Asymptotes leave the centre with slope ±b/a = ±${f(b / a)} measured from the transverse axis`,
            `Directrices sit a / e = ${f(a / P.eccentricity)} from the centre`,
            `Latus rectum = 2b² / a = ${f(P.latusRectum)}`,
        ];
        if (!this.isHorizontal && !this.isVertical) steps.push(`The xy term turns the axes: the transverse axis points ${f(this.tilt)}° from x`);
        return steps;
    }

    // ----------------------------------------------------- points on the hyperbola

    /** The point at θ: (a sec θ, b tan θ) along the transverse and conjugate axes. cos θ > 0 is one branch, cos θ < 0 the other. */
    getParametricPoint(theta) {
        const sec = 1 / Math.cos(theta), tan = Math.tan(theta);
        const w = this.onX ? this.frame.world(this.a * sec, this.b * tan) : this.frame.world(this.b * tan, this.a * sec);
        w.theta = theta;
        return w;
    }

    getPointBranch(theta) { return Math.cos(theta) >= 0 ? 1 : -1; }

    // ----------------------------------------------------- tangent and normal

    _tangentDir(theta) {
        // derivative of (a sec θ, b tan θ) is (a sec θ tan θ, b sec² θ); times cos² θ it is (a sin θ, b), which never vanishes
        const s = Math.sin(theta);
        return this.onX ? this.frame.dir(this.a * s, this.b) : this.frame.dir(this.b, this.a * s);
    }

    /** Tangent at θ. For x²/a² - y²/b² = 1 this is (x sec θ)/a - (y tan θ)/b = 1. */
    getTangentAt(theta) {
        const point = this.getParametricPoint(theta);
        return CGcore.lineThrough(point, this._tangentDir(theta), { type: 'tangent', point, theta });
    }

    getNormalAt(theta) {
        const point = this.getParametricPoint(theta);
        return CGcore.lineThrough(point, CGcore.V.rot90(this._tangentDir(theta)), { type: 'normal', point, theta });
    }

    /** The two tangents with slope m:  y = mx ± √(a²m² - b²). Slopes flatter than the asymptotes have none. */
    getTangentBySlope(m) {
        const lines = this.frame.tangentsAlong({ x: 1, y: m });
        return lines.length ? lines : { error: 'No tangent has this slope: it is flatter than the asymptotes (it needs a²m² > b²).' };
    }

    /** 'on', 'inside' (in the cup of a branch, around a focus) or 'outside' (between the branches). */
    getPointPosition(px, py) {
        const l = this.frame.local({ x: px, y: py }), value = this.frame.s1 * l.X * l.X + this.frame.s2 * l.Y * l.Y;
        return Math.abs(value - 1) < 1e-9 ? 'on' : value > 1 ? 'inside' : 'outside';
    }

    // ----------------------------------------------------- plotting

    /** One branch (branch = 1 or -1), drawn out to about `reach` units from the centre. */
    generatePlotPoints(steps = 160, branch = 1, reach = null) {
        const { a, b } = this, points = [];
        const tMax = reach ? Math.min(14, Math.asinh(reach / Math.min(a, b)) + 0.3) : 1.6;
        for (let i = 0; i <= steps; i++) {
            const t = -tMax + (2 * tMax * i) / steps, along = branch * a * Math.cosh(t), across = b * Math.sinh(t);
            points.push(this.onX ? this.frame.world(along, across) : this.frame.world(across, along));
        }
        return points;
    }

    getViewBounds(padding = 1) {
        const P = this.properties, V = CGcore.V, v = V.rot90(this.u), r = 1.5 * this.b;
        const pts = [];
        P.foci.forEach(f => { pts.push(V.add(f, v, r), V.add(f, v, -r)); });
        return CGcore.box(pts, 0.2 * padding);
    }
}

const HYPERBOLA_PRESETS = [
    { name: 'Left and right', equation: 'x²/16 - y²/9 = 1', description: 'a = 4, b = 3, foci (±5, 0), e = 1.25' },
    { name: 'Up and down', equation: 'y²/4 - x² = 1', description: 'a = 2 along y, b = 1' },
    { name: 'Rectangular', equation: 'x² - y² = 4', description: 'a = b = 2, e = √2, asymptotes at right angles' },
    { name: 'Shifted', equation: '(x - 1)²/4 - (y - 2)² = 1', description: 'Centre (1, 2)' },
    { name: 'Expanded', equation: '9x² - 16y² - 18x - 64y = 199', description: 'Complete the square: centre (1, -2), a = 4, b = 3' },
    { name: 'xy = 4', equation: 'xy = 4', description: 'Turned 45°: the x and y axes are its asymptotes' },
];

if (typeof module !== 'undefined' && module.exports) module.exports = { AdvancedHyperbolaEngine, HYPERBOLA_PRESETS };
