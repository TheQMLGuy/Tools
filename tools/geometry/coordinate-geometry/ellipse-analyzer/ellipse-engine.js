/**
 * Ellipse engine.
 *
 * - Reads any ellipse equation: x²/a² + y²/b² = 1, shifted, expanded (4x² + 9y² - 8x = 32), or tilted (with an xy term)
 * - Centre, semi-axes a ≥ b, foci, vertices, eccentricity, directrices, latus rectum, area, perimeter
 * - Parametric point, tangent and normal at a point, tangents with a given slope, director circle
 *
 * The ellipse is stored as its centre (h, k), its semi-axes a ≥ b, and u, the unit vector along the major axis.
 * Every line is returned in general form Ax + By + C = 0 (see conic-core.js).
 */
var CGcore = typeof CG !== 'undefined' ? CG : require('../conic-core.js');

class AdvancedEllipseEngine {
    constructor() { this.reset(); }

    reset() {
        this.h = 0; this.k = 0;        // centre
        this.a = 5; this.b = 3;        // semi-major and semi-minor axis
        this.u = { x: 1, y: 0 };       // direction of the major axis
        this.properties = null;
        this.currentTheta = Math.PI / 3;
    }

    /** Angle of the major axis in degrees: 0 lies along x, 90 stands upright. */
    get tilt() { return CGcore.degOf(this.u); }
    get isHorizontal() { return this.u.y === 0; }
    get isVertical() { return this.u.x === 0; }

    // ----------------------------------------------------- ways to define the ellipse

    setFromEquation(equation) {
        const q = CGcore.parseEquation(equation);
        if (q.error) return { error: q.error };
        const red = CGcore.reduceConic(q);
        if (red.type === 'circle') { this.h = red.centre.x; this.k = red.centre.y; this.a = this.b = red.a; this.u = { x: 1, y: 0 }; return this.calculate(); }
        if (red.type !== 'ellipse') {
            if (red.type === 'nothing') return { error: red.note };
            return { error: `That is ${CGcore.conicName(red)}, not an ellipse. An ellipse has x² and y² terms of the same sign (B² - 4AC < 0).` };
        }
        this.h = red.centre.x; this.k = red.centre.y; this.a = red.a; this.b = red.b; this.u = red.u;
        return this.calculate();
    }

    /** orientation: true or 'horizontal' (major axis along x), false or 'vertical' (along y), or an angle in degrees. */
    setFromParameters(a, b, h = 0, k = 0, orientation = true) {
        if (!(a > 0) || !(b > 0)) return { error: 'Both semi-axes must be positive.' };
        let deg = orientation === true || orientation === 'horizontal' ? 0 : orientation === false || orientation === 'vertical' ? 90 : Number(orientation);
        if (!isFinite(deg)) deg = 0;
        if (a < b) { [a, b] = [b, a]; deg += 90; }            // the longer one is the major axis
        deg = ((deg % 180) + 180) % 180; if (deg > 90) deg -= 180;
        this.a = a; this.b = b; this.h = h; this.k = k; this.u = CGcore.unitAt(deg);
        return this.calculate();
    }

    /** Two foci and the constant sum of distances 2a define an ellipse. */
    setFromFoci(f1, f2, sum) {
        const c = Math.hypot(f2.x - f1.x, f2.y - f1.y) / 2, a = (sum === undefined ? 3 * c : sum) / 2;
        if (!(a > c)) return { error: 'The sum of the two distances must be more than the distance between the foci.' };
        let u = c < 1e-12 ? { x: 1, y: 0 } : CGcore.snap({ x: f2.x - f1.x, y: f2.y - f1.y });
        if (u.x < 0 || (u.x === 0 && u.y < 0)) u = { x: -u.x, y: -u.y };
        this.h = (f1.x + f2.x) / 2; this.k = (f1.y + f2.y) / 2; this.a = a; this.b = Math.sqrt(a * a - c * c); this.u = u;
        return this.calculate();
    }

    setCenter(h, k) { this.h = h; this.k = k; return this.calculate(); }

    // ----------------------------------------------------- everything about the ellipse

    calculate() {
        const { h, k, a, b, u } = this, V = CGcore.V;
        if (!(a > 0) || !(b > 0)) return { error: 'Both semi-axes must be positive.' };
        if (a < b) return { error: 'a is the semi-major axis, so it cannot be shorter than b.' };
        const center = { x: h, y: k }, v = V.rot90(u);
        const c = Math.sqrt(Math.max(0, a * a - b * b)), e = c / a;
        this.frame = CGcore.Central.fromAxis(center, u, a, b, +1);
        this.p = 1 / Math.sqrt(this.frame.s1); this.q = 1 / Math.sqrt(this.frame.s2);     // semi-axes along the frame's X and Y

        const foci = [V.add(center, u, -c), V.add(center, u, c)];
        const along = V.dot(u, center);
        const directrixLines = e > 1e-9 ? [-1, 1].map(sg => CGcore.line(u.x, u.y, -(along + sg * a / e), { type: 'directrix' })) : [];
        const half = b * b / a;                                                            // half the latus rectum
        const raw = this.frame.coefficients(), scale = a * a * b * b;
        const general = { A: raw.A * scale, B: raw.B * scale, C: raw.C * scale, D: raw.D * scale, E: raw.E * scale, F: raw.F * scale };
        const cuts = CGcore.axisIntercepts(general);

        this.properties = {
            center, semiMajor: a, semiMinor: b, c, eccentricity: e, tilt: this.tilt,
            isHorizontal: this.isHorizontal, isVertical: this.isVertical, isCircle: e < 1e-9,
            foci,
            vertices: [V.add(center, u, -a), V.add(center, u, a)],
            coVertices: [V.add(center, v, -b), V.add(center, v, b)],
            directrices: {
                lines: directrixLines, distance: e > 1e-9 ? a / e : Infinity,
                type: this.isHorizontal ? 'vertical' : this.isVertical ? 'horizontal' : 'tilted',
                values: e > 1e-9 ? [-1, 1].map(sg => (this.isVertical ? k : h) + sg * a / e) : [],
            },
            latusRectum: 2 * half,
            latusRectumEnds: foci.map(f => [V.add(f, v, -half), V.add(f, v, half)]),
            area: Math.PI * a * b,
            perimeter: Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))),     // Ramanujan's approximation
            xIntercepts: cuts.x, yIntercepts: cuts.y,
            general,
            directorCircle: { center, radius: Math.sqrt(a * a + b * b) },
        };
        this.properties.equations = this._getEquationForms();
        return this.properties;
    }

    _getEquationForms() {
        const { h, k, p, q } = this, f = n => CGcore.fmt(n);
        const sq = (v, c) => (f(c) === '0' ? `${v}²` : `(${v} ${c > 0 ? '-' : '+'} ${f(Math.abs(c))})²`);
        const shift = (c, body) => (f(c) === '0' ? body : `${f(c)} + ${body}`);
        const general = CGcore.polyText(this.properties.general);
        if (this.isHorizontal || this.isVertical) {
            return {
                standard: `${sq('x', h)}/${f(p * p)} + ${sq('y', k)}/${f(q * q)} = 1`,
                parametric: `x = ${shift(h, f(p) + ' cos θ')},  y = ${shift(k, f(q) + ' sin θ')}`,
                general,
            };
        }
        const turn = f(CGcore.degOf(this.frame.e1));
        return {
            standard: `X²/${f(p * p)} + Y²/${f(q * q)} = 1,  in axes turned ${turn}° about (${f(h)}, ${f(k)})`,
            parametric: `X = ${f(p)} cos θ,  Y = ${f(q)} sin θ  (same turned axes)`,
            general,
        };
    }

    /** The arithmetic behind the main numbers. */
    getSteps() {
        const { a, b } = this, P = this.properties, f = n => CGcore.fmt(n);
        const steps = [
            `a² = ${f(a * a)}, b² = ${f(b * b)}  (the larger one belongs to the major axis)`,
            `c = √(a² - b²) = √(${f(a * a)} - ${f(b * b)}) = ${f(P.c)}   (centre to each focus)`,
            `e = c / a = ${f(P.c)} / ${f(a)} = ${f(P.eccentricity)}`,
        ];
        if (!P.isCircle) steps.push(`Directrices sit a / e = ${f(a)} / ${f(P.eccentricity)} = ${f(a / P.eccentricity)} from the centre`);
        steps.push(`Latus rectum = 2b² / a = ${f(P.latusRectum)}`);
        if (!this.isHorizontal && !this.isVertical) steps.push(`The xy term turns the axes: the major axis points ${f(this.tilt)}° from x`);
        return steps;
    }

    // ----------------------------------------------------- points on the ellipse

    /** The point at eccentric angle θ. For an upright or level ellipse this is the textbook (h + p cos θ, k + q sin θ). */
    getParametricPoint(theta) { const w = this.frame.world(this.p * Math.cos(theta), this.q * Math.sin(theta)); w.theta = theta; return w; }

    getAngleFromPoint(x, y) { const l = this.frame.local({ x, y }); return Math.atan2(l.Y / this.q, l.X / this.p); }

    // ----------------------------------------------------- tangent and normal

    /** Tangent at θ: it runs along the derivative (-p sin θ, q cos θ) of the parametric point. */
    getTangentAt(theta) {
        const point = this.getParametricPoint(theta);
        return CGcore.lineThrough(point, this.frame.dir(-this.p * Math.sin(theta), this.q * Math.cos(theta)), { type: 'tangent', point, theta });
    }

    /** Normal at θ: through the same point, at right angles to the tangent. */
    getNormalAt(theta) {
        const point = this.getParametricPoint(theta);
        return CGcore.lineThrough(point, CGcore.V.rot90(this.frame.dir(-this.p * Math.sin(theta), this.q * Math.cos(theta))), { type: 'normal', point, theta });
    }

    /** The two tangents with slope m. For x²/a² + y²/b² = 1 these are y = mx ± √(a²m² + b²). */
    getTangentBySlope(m) { return this.frame.tangentsAlong({ x: 1, y: m }); }

    /** 'inside', 'on' or 'outside'. */
    getPointPosition(px, py) {
        const l = this.frame.local({ x: px, y: py }), value = this.frame.s1 * l.X * l.X + this.frame.s2 * l.Y * l.Y;
        return Math.abs(value - 1) < 1e-9 ? 'on' : value < 1 ? 'inside' : 'outside';
    }

    // ----------------------------------------------------- plotting

    generatePlotPoints(steps = 180) {
        const points = [];
        for (let i = 0; i <= steps; i++) points.push(this.getParametricPoint(i * 2 * Math.PI / steps));
        return points;
    }

    getViewBounds(padding = 1) {
        const { h, k, a, b, u } = this;
        const wx = Math.sqrt(a * a * u.x * u.x + b * b * u.y * u.y), wy = Math.sqrt(a * a * u.y * u.y + b * b * u.x * u.x);
        return CGcore.box([{ x: h - wx, y: k - wy }, { x: h + wx, y: k + wy }], 0.25 * padding);
    }
}

const ELLIPSE_PRESETS = [
    { name: 'Level', equation: 'x²/25 + y²/9 = 1', description: 'a = 5, b = 3, foci (±4, 0), e = 0.8' },
    { name: 'Upright', equation: 'x²/4 + y²/9 = 1', description: 'a = 3 along y, b = 2' },
    { name: 'Shifted', equation: '(x - 2)²/9 + (y - 1)²/4 = 1', description: 'Centre (2, 1)' },
    { name: 'Expanded', equation: '4x² + 9y² - 16x + 18y = 11', description: 'Complete the square: centre (2, -1), a = 3, b = 2' },
    { name: 'Tilted', equation: '5x² + 4xy + 8y² = 36', description: 'An xy term turns the axes; a = 3, b = 2' },
    { name: 'Nearly round', equation: 'x²/4 + y²/3 = 1', description: 'e = 0.5' },
];

if (typeof module !== 'undefined' && module.exports) module.exports = { AdvancedEllipseEngine, ELLIPSE_PRESETS };
