/**
 * Circle engine.
 *
 * - Reads any circle equation: (x-h)² + (y-k)² = r², x² + y² + Dx + Ey + F = 0, 2x² + 2y² = 8 …
 * - Or define it by centre and radius, three points, or the two ends of a diameter
 * - Parametric point (h + r cos θ, k + r sin θ)
 * - Tangent at a point, tangents with a given slope, tangents from an outside point, chords
 * - Power of a point and tangent length
 *
 * Every line it returns is in general form Ax + By + C = 0 (see conic-core.js), so vertical lines need no special case.
 */
var CGcore = typeof CG !== 'undefined' ? CG : require('../conic-core.js');

class AdvancedCircleEngine {
    constructor() { this.reset(); }

    reset() {
        this.h = 0;          // centre x
        this.k = 0;          // centre y
        this.r = 1;          // radius
        this.properties = null;
        this.currentTheta = Math.PI / 4;   // angle of the moving point, in radians
        this.source = null;  // the coefficients last read from an equation
    }

    // ----------------------------------------------------- ways to define the circle

    /** Read an equation. Returns the properties, or { error } saying what the equation is instead. */
    setFromEquation(equation) {
        const q = CGcore.parseEquation(equation);
        if (q.error) return { error: q.error };
        const red = CGcore.reduceConic(q);
        if (red.type !== 'circle') {
            if (red.type === 'point') return { error: `That is a circle of radius 0: only the point ${CGcore.pt(red.centre)} fits.` };
            if (red.type === 'nothing') return { error: 'r² comes out negative, so no real point fits this equation.' };
            return { error: `That is ${CGcore.conicName(red)}, not a circle. A circle needs x² and y² with the same coefficient and no xy term.` };
        }
        this.h = red.centre.x; this.k = red.centre.y; this.r = red.a; this.source = q;
        return this.calculate();
    }

    setFromCenterRadius(h, k, r) { this.h = h; this.k = k; this.r = Math.abs(r); this.source = null; return this.calculate(); }

    /** The circle through three points (its centre is where the perpendicular bisectors meet). */
    setFromThreePoints(p1, p2, p3) {
        const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
        const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
        if (Math.abs(d) < 1e-9) return { error: 'The three points are on one line, so no circle passes through them.' };
        const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
        const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
        return this.setFromCenterRadius(ux, uy, Math.hypot(ax - ux, ay - uy));
    }

    setFromDiameter(p1, p2) { return this.setFromCenterRadius((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, Math.hypot(p2.x - p1.x, p2.y - p1.y) / 2); }
    setCenter(h, k) { this.h = h; this.k = k; this.source = null; return this.calculate(); }
    setRadius(r) { this.r = Math.abs(r); this.source = null; return this.calculate(); }

    // ----------------------------------------------------- everything about the circle

    calculate() {
        const { h, k, r } = this;
        if (!(r > 0) || !isFinite(r) || !isFinite(h) || !isFinite(k)) return { error: 'The radius must be a positive number.' };
        const general = { A: 1, B: 0, C: 1, D: -2 * h, E: -2 * k, F: h * h + k * k - r * r };
        const cuts = CGcore.axisIntercepts(general);
        this.properties = {
            center: { x: h, y: k },
            radius: r,
            diameter: 2 * r,
            area: Math.PI * r * r,
            circumference: 2 * Math.PI * r,
            cardinalPoints: { top: { x: h, y: k + r }, bottom: { x: h, y: k - r }, left: { x: h - r, y: k }, right: { x: h + r, y: k } },
            xIntercepts: cuts.x,
            yIntercepts: cuts.y,
            general,
            equations: this._getEquationForms(general),
        };
        return this.properties;
    }

    _getEquationForms(general) {
        const { h, k, r } = this, f = n => CGcore.fmt(n);
        const sq = (v, c) => (f(c) === '0' ? `${v}²` : `(${v} ${c > 0 ? '-' : '+'} ${f(Math.abs(c))})²`);
        const shift = (c, body) => (f(c) === '0' ? body : `${f(c)} + ${body}`);
        return {
            standard: `${sq('x', h)} + ${sq('y', k)} = ${f(r * r)}`,
            general: CGcore.polyText(general),
            parametric: `x = ${shift(h, f(r) + ' cos θ')},  y = ${shift(k, f(r) + ' sin θ')}`,
        };
    }

    /** How the centre and radius come out of the general form, with the real numbers: completing the square. */
    getSteps() {
        const f = n => CGcore.fmt(n), sgn = (c, body) => `${c < 0 ? '-' : '+'} ${f(Math.abs(c))}${body}`;
        const q = this.source || this.properties.general;
        const D = q.D / q.A, E = q.E / q.A, F = q.F / q.A;
        const steps = [];
        if (Math.abs(q.A - 1) > 1e-12) steps.push(`Divide everything by ${f(q.A)}:  x² + y² ${sgn(D, 'x')} ${sgn(E, 'y')} ${sgn(F, '')} = 0`);
        steps.push(`Centre = (-D/2, -E/2) = (${f(-D / 2)}, ${f(-E / 2)})   with D = ${f(D)}, E = ${f(E)}`);
        steps.push(`r² = (D/2)² + (E/2)² - F = ${f(D * D / 4)} + ${f(E * E / 4)} - (${f(F)}) = ${f(D * D / 4 + E * E / 4 - F)}`);
        steps.push(`r = √${f(D * D / 4 + E * E / 4 - F)} = ${f(this.r)}`);
        return steps;
    }

    // ----------------------------------------------------- points on the circle

    /** The point at angle θ (radians), measured from the positive x direction. */
    getParametricPoint(theta) { return { x: this.h + this.r * Math.cos(theta), y: this.k + this.r * Math.sin(theta), theta }; }
    getAngleFromPoint(x, y) { return Math.atan2(y - this.k, x - this.h); }

    // ----------------------------------------------------- tangents and chords

    /** Tangent at angle θ. The radius to the point is its normal, so the line is (x-h) cos θ + (y-k) sin θ = r. */
    getTangentAt(theta) {
        const point = this.getParametricPoint(theta), c = Math.cos(theta), s = Math.sin(theta);
        return CGcore.line(c, s, -(c * this.h + s * this.k + this.r), { type: 'tangent', point, theta });
    }

    /** The two tangents with slope m:  y = mx + c  with  c = k - mh ± r√(1 + m²). */
    getTangentBySlope(m) {
        const { h, k, r } = this, w = Math.sqrt(1 + m * m);
        return [1, -1].map(sg => {
            const point = { x: h - sg * m * r / w, y: k + sg * r / w };
            return CGcore.lineThrough(point, { x: 1, y: m }, { type: 'tangent', point });
        });
    }

    /** Tangents from a point: two when it is outside, one when it is on the circle, an error when it is inside. */
    getTangentsFromPoint(x1, y1) {
        const { h, k, r } = this, d = Math.hypot(x1 - h, y1 - k);
        if (d < r - 1e-9) return { error: 'The point is inside the circle, so no tangent passes through it.' };
        const toPoint = Math.atan2(y1 - k, x1 - h);
        if (d - r < 1e-9) return [this.getTangentAt(toPoint)];
        const spread = Math.acos(r / d);          // angle at the centre between the point and each point of contact
        return [this.getTangentAt(toPoint + spread), this.getTangentAt(toPoint - spread)];
    }

    /** The chord joining the points at angles θ1 and θ2. */
    getChord(theta1, theta2) {
        const p1 = this.getParametricPoint(theta1), p2 = this.getParametricPoint(theta2);
        const length = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (length < 1e-9) return { error: 'The two ends are the same point.' };
        return CGcore.lineThroughPoints(p1, p2, { type: 'chord', points: [p1, p2], theta: [theta1, theta2], length, isDiameter: this._isDiameter(theta1, theta2) });
    }

    _isDiameter(theta1, theta2) {
        const diff = Math.abs(((theta1 - theta2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
        return diff < 1e-6;
    }

    // ----------------------------------------------------- power of a point

    /** d² - r²: negative inside, zero on the circle, positive outside. */
    getPowerOfPoint(px, py) { return (px - this.h) ** 2 + (py - this.k) ** 2 - this.r * this.r; }

    /** Length of a tangent from an outside point = √power. */
    getTangentLength(px, py) {
        const power = this.getPowerOfPoint(px, py);
        if (power < 0) return { error: 'The point is inside the circle.' };
        return Math.sqrt(power);
    }

    getPointPosition(px, py) {
        const p = this.getPowerOfPoint(px, py);
        return Math.abs(p) < 1e-9 * Math.max(1, this.r * this.r) ? 'on' : p < 0 ? 'inside' : 'outside';
    }

    // ----------------------------------------------------- plotting

    generatePlotPoints(steps = 100) {
        const points = [];
        for (let i = 0; i <= steps; i++) points.push(this.getParametricPoint(i * 2 * Math.PI / steps));
        return points;
    }

    getViewBounds(padding = 1) {
        const { h, k, r } = this;
        return CGcore.box([{ x: h - r, y: k - r }, { x: h + r, y: k + r }], 0.22 * padding);
    }
}

const CIRCLE_PRESETS = [
    { id: 'unit', name: 'Unit circle', equation: 'x² + y² = 1', description: 'Centre (0, 0), r = 1' },
    { id: 'shifted', name: 'Shifted centre', equation: '(x - 2)² + (y - 3)² = 9', description: 'Centre (2, 3), r = 3' },
    { id: 'general', name: 'General form', equation: 'x² + y² - 4x + 6y - 12 = 0', description: 'Centre (2, -3), r = 5' },
    { id: 'general2', name: 'General form', equation: 'x² + y² + 6x - 4y - 3 = 0', description: 'Centre (-3, 2), r = 4' },
    { id: 'scaled', name: 'Scaled', equation: '2x² + 2y² = 8', description: 'Centre (0, 0), r = 2' },
    { id: 'large', name: 'Large', equation: 'x² + y² = 25', description: 'Centre (0, 0), r = 5' },
];

if (typeof module !== 'undefined' && module.exports) module.exports = { AdvancedCircleEngine, CIRCLE_PRESETS };
