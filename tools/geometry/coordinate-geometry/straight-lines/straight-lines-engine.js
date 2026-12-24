/**
 * Straight lines engine.
 *
 * - A line from any of its forms: slope-intercept, point-slope, two points, intercepts, normal form, general form,
 *   or typed as an equation ("y - 2 = 3(x - 1)", "x/3 + y/4 = 1", "3x = 6")
 * - Two lines: where they meet, the angle between them, parallel / perpendicular, distance apart, angle bisectors
 * - The family L1 + λL2 = 0 of lines through the meeting point
 * - Triangle: area, centroid, incentre, circumcentre, orthocentre, medians, altitudes, angle bisectors, Euler line
 * - A second-degree equation that splits into a pair of straight lines
 *
 * Every line is stored in general form Ax + By + C = 0, so a vertical line is no special case.
 */
var CGcore = typeof CG !== 'undefined' ? CG : require('../conic-core.js');

// =====================================================
// ONE LINE
// =====================================================

class Line {
    /** new Line(A, B, C, extra)  or  new Line({ type: 'slope-intercept', m, c }) and the other forms used below. */
    constructor(A, B, C, extra) {
        if (typeof A === 'object' && A !== null) {
            const p = A;
            if (p.A !== undefined && p.B !== undefined) { A = p.A; B = p.B; C = p.C || 0; }
            else if (p.type === 'vertical') { A = 1; B = 0; C = -p.x; }
            else if (p.type === 'horizontal') { A = 0; B = 1; C = -p.y; }
            else { A = p.m; B = -1; C = p.c; }                      // y = mx + c  →  mx - y + c = 0
            extra = p;
        }
        Object.assign(this, extra || {});
        this.A = A; this.B = B; this.C = C;
        this._normalize();
    }

    _normalize() {
        const { A, B, C } = this, n = Math.hypot(A, B);
        this.valid = n > 0 && isFinite(n) && isFinite(C);
        const vertical = Math.abs(B) < 1e-12 * n, level = Math.abs(A) < 1e-12 * n;
        this.isVertical = vertical; this.isHorizontal = level;
        this.m = vertical ? Infinity : level ? 0 : -A / B;         // slope
        this.c = vertical ? null : -C / B;                         // y-intercept
        this.xInt = level ? null : -C / A;
        this.yInt = vertical ? null : -C / B;
        this.inclination = vertical ? 90 : ((Math.atan(this.m) * 180 / Math.PI) + 180) % 180;      // angle with the x direction, 0 to 180
        this.equation = CGcore.lineText(this);
        if (!this.type) this.type = 'general';
    }

    getY(x) { return this.isVertical ? null : (-this.C - this.A * x) / this.B; }
    getX(y) { return this.isHorizontal ? null : (-this.C - this.B * y) / this.A; }
    containsPoint(x, y) { return this.distanceFromPoint(x, y) < 1e-9; }
    /** |Ax + By + C| / √(A² + B²) */
    distanceFromPoint(x, y) { return Math.abs(this.A * x + this.B * y + this.C) / Math.hypot(this.A, this.B); }
    /** Foot of the perpendicular dropped from a point onto this line. */
    getPerpendicularFoot(px, py) { return CGcore.footOnLine(this, { x: px, y: py }); }
    /** Same direction, through the point: Ax + By = A·px + B·py. */
    getParallelThrough(px, py) { return new Line(this.A, this.B, -(this.A * px + this.B * py), { type: 'parallel' }); }
    /** At right angles, through the point: Bx - Ay = B·px - A·py. */
    getPerpendicularThrough(px, py) { return new Line(this.B, -this.A, -(this.B * px - this.A * py), { type: 'perpendicular' }); }

    /** The same line written in each form that exists for it. */
    getEquations() {
        const f = n => CGcore.fmt(n), out = {};
        if (!this.isVertical) out.slopeIntercept = this.equation;
        const g = Line.tidy(this.A, this.B, this.C);
        out.general = CGcore.generalText(g);
        if (this.xInt !== null && this.yInt !== null && Math.abs(this.xInt) > 1e-9 && Math.abs(this.yInt) > 1e-9) { const under = v => (v < 0 ? `(${f(v)})` : f(v)); out.intercept = `x/${under(this.xInt)} + y/${under(this.yInt)} = 1`; }
        // normal form x cos α + y sin α = p: p is the distance from the origin, α the direction of the perpendicular from the origin
        const n = Math.hypot(this.A, this.B), sign = this.C > 0 ? -1 : 1, p = Math.abs(this.C) / n;
        const alpha = ((Math.atan2(sign * this.B, sign * this.A) * 180 / Math.PI) + 360) % 360;
        out.normal = `x cos ${f(alpha)}° + y sin ${f(alpha)}° = ${f(p)}`;
        return out;
    }

    /** Multiply through so the coefficients are whole numbers when that is possible: x/3 + y/4 = 1 → 4x + 3y - 12 = 0. */
    static tidy(A, B, C) {
        for (let k = 1; k <= 360; k++) {
            const v = [A * k, B * k, C * k];
            if (v.every(x => Math.abs(x - Math.round(x)) < 1e-9)) {
                const r = v.map(Math.round), gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a)), d = gcd(gcd(r[0], r[1]), r[2]) || 1;
                return { A: r[0] / d, B: r[1] / d, C: r[2] / d };
            }
        }
        return { A, B, C };
    }
}

// =====================================================
// MAKING LINES
// =====================================================

class StraightLinesEngine {
    constructor() { this.lines = []; this.points = []; this.activeLine = null; }

    /** y = mx + c */
    static fromSlopeIntercept(m, c) {
        if (!isFinite(m) || !isFinite(c)) return { error: 'The slope and the intercept must be numbers.' };
        return new Line(m, -1, c, { type: 'slope-intercept' });
    }
    /** y - y1 = m(x - x1) */
    static fromPointSlope(x1, y1, m) {
        if (![x1, y1, m].every(isFinite)) return { error: 'The point and the slope must be numbers.' };
        return new Line(m, -1, y1 - m * x1, { type: 'point-slope', point: { x: x1, y: y1 } });
    }
    /** Through (x1, y1) and (x2, y2): (y2 - y1)x - (x2 - x1)y + (x2 y1 - x1 y2) = 0 */
    static fromTwoPoints(x1, y1, x2, y2) {
        if (![x1, y1, x2, y2].every(isFinite)) return { error: 'The points must be numbers.' };
        if (Math.hypot(x2 - x1, y2 - y1) < 1e-12) return { error: 'The two points are the same, so they do not fix a line.' };
        return new Line(y2 - y1, -(x2 - x1), x2 * y1 - x1 * y2, { type: 'two-point', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] });
    }
    /** x/a + y/b = 1 */
    static fromIntercepts(a, b) {
        if (!isFinite(a) || !isFinite(b) || Math.abs(a) < 1e-12 || Math.abs(b) < 1e-12) return { error: 'Neither intercept can be zero in this form.' };
        return new Line(b, a, -a * b, { type: 'intercept' });
    }
    /** x cos α + y sin α = p, with α in radians */
    static fromNormalForm(alpha, p) {
        if (!isFinite(alpha) || !isFinite(p)) return { error: 'The angle and the distance must be numbers.' };
        const c = Math.cos(alpha), s = Math.sin(alpha);
        return new Line(Math.abs(c) < 1e-12 ? 0 : c, Math.abs(s) < 1e-12 ? 0 : s, -p, { type: 'normal', alpha, p });
    }
    /** Ax + By + C = 0 */
    static fromGeneral(A, B, C) {
        if (![A, B, C].every(isFinite) || (Math.abs(A) < 1e-12 && Math.abs(B) < 1e-12)) return { error: 'A and B cannot both be zero.' };
        return new Line(A, B, C, { type: 'general' });
    }

    /** Read a typed equation of a line. */
    static parseEquation(equation) {
        const q = CGcore.parseEquation(equation);
        if (q.error) return { error: q.error };
        if (q.A || q.B || q.C) return { error: 'That has x², y² or xy in it, so it is not a single straight line.', secondDegree: q };
        if (!q.D && !q.E) return { error: 'There is no x or y left in that equation.' };
        return new Line(q.D, q.E, q.F, { type: 'general' });
    }
}

// =====================================================
// TWO LINES
// =====================================================

class TwoLineOperations {
    /** The acute angle between the lines, in radians (0 to π/2). cos θ = |A1A2 + B1B2| / (|n1||n2|). */
    static angleBetween(line1, line2) {
        const cos = Math.abs(line1.A * line2.A + line1.B * line2.B) / (Math.hypot(line1.A, line1.B) * Math.hypot(line2.A, line2.B));
        return Math.acos(Math.min(1, cos));
    }
    static areParallel(line1, line2) {
        return Math.abs(line1.A * line2.B - line2.A * line1.B) < 1e-9 * Math.hypot(line1.A, line1.B) * Math.hypot(line2.A, line2.B);
    }
    static arePerpendicular(line1, line2) {
        return Math.abs(line1.A * line2.A + line1.B * line2.B) < 1e-9 * Math.hypot(line1.A, line1.B) * Math.hypot(line2.A, line2.B);
    }
    static areCoincident(line1, line2) { return this.areParallel(line1, line2) && this.distanceBetweenParallel(line1, line2) < 1e-9; }

    /** Solve the two equations together (Cramer's rule). null when the lines are parallel. */
    static getIntersection(line1, line2) { return CGcore.intersect(line1, line2); }

    /** |C1 - C2| / √(A² + B²), after scaling both lines to the same A and B. */
    static distanceBetweenParallel(line1, line2) {
        if (!this.areParallel(line1, line2)) return null;
        const n1 = Math.hypot(line1.A, line1.B), n2 = Math.hypot(line2.A, line2.B);
        const same = line1.A * line2.A + line1.B * line2.B > 0 ? 1 : -1;            // do the two normals point the same way?
        return Math.abs(line1.C / n1 - same * line2.C / n2);
    }

    /** The two bisectors: points equally far from both lines. Each says which angle it halves: 'acute', 'obtuse' or 'right'. */
    static getAngleBisectors(line1, line2) {
        const n1 = Math.hypot(line1.A, line1.B), n2 = Math.hypot(line2.A, line2.B);
        const A1 = line1.A / n1, B1 = line1.B / n1, C1 = line1.C / n1, A2 = line2.A / n2, B2 = line2.B / n2, C2 = line2.C / n2;
        const right = this.arePerpendicular(line1, line2);
        return [new Line(A1 - A2, B1 - B2, C1 - C2, { type: 'bisector' }), new Line(A1 + A2, B1 + B2, C1 + C2, { type: 'bisector' })].map(b => {
            b.bisects = right ? 'right' : this.angleBetween(b, line1) < Math.PI / 4 ? 'acute' : 'obtuse';
            return b;
        });
    }

    /** A member of the family through the meeting point: L1 + k L2 = 0. */
    static getFamilyLine(line1, line2, k) {
        return new Line(line1.A + k * line2.A, line1.B + k * line2.B, line1.C + k * line2.C, { type: 'family', lambda: k });
    }
}

// =====================================================
// TRIANGLE
// =====================================================

class TriangleOperations {
    constructor(p1, p2, p3) {
        this.vertices = [p1, p2, p3];
        this.sides = this._calculateSides();
    }

    /** a is the side opposite A (that is BC), b opposite B, c opposite C. */
    _calculateSides() {
        const [A, B, C] = this.vertices;
        return { a: Math.hypot(B.x - C.x, B.y - C.y), b: Math.hypot(A.x - C.x, A.y - C.y), c: Math.hypot(A.x - B.x, A.y - B.y) };
    }

    /** Shoelace formula. */
    getArea() {
        const [A, B, C] = this.vertices;
        return Math.abs(A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y)) / 2;
    }
    getPerimeter() { const { a, b, c } = this.sides; return a + b + c; }
    isDegenerate() { const { a, b, c } = this.sides; return this.getArea() < 1e-9 * Math.max(a, b, c, 1e-12) ** 2; }
    /** Angles at A, B, C in degrees (cosine rule). */
    getAngles() {
        const { a, b, c } = this.sides, ang = (opp, s1, s2) => Math.acos(Math.max(-1, Math.min(1, (s1 * s1 + s2 * s2 - opp * opp) / (2 * s1 * s2)))) * 180 / Math.PI;
        return { A: ang(a, b, c), B: ang(b, a, c), C: ang(c, a, b) };
    }

    /** Where the medians meet: the average of the corners. */
    getCentroid() {
        const [A, B, C] = this.vertices;
        return { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3, name: 'Centroid' };
    }
    /** Where the angle bisectors meet: the corners weighted by the opposite sides. */
    getIncentre() {
        const [A, B, C] = this.vertices, { a, b, c } = this.sides, p = a + b + c;
        return { x: (a * A.x + b * B.x + c * C.x) / p, y: (a * A.y + b * B.y + c * C.y) / p, name: 'Incentre' };
    }
    /** Where the perpendicular bisectors of the sides meet; equally far from all three corners. */
    getCircumcentre() {
        if (this.isDegenerate()) return null;
        const [A, B, C] = this.vertices;
        const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
        const sA = A.x ** 2 + A.y ** 2, sB = B.x ** 2 + B.y ** 2, sC = C.x ** 2 + C.y ** 2;
        return { x: (sA * (B.y - C.y) + sB * (C.y - A.y) + sC * (A.y - B.y)) / d, y: (sA * (C.x - B.x) + sB * (A.x - C.x) + sC * (B.x - A.x)) / d, name: 'Circumcentre' };
    }
    /** Where the altitudes meet. */
    getOrthocentre() {
        if (this.isDegenerate()) return null;
        const alt = this.getAltitudes(), H = TwoLineOperations.getIntersection(alt[0].line, alt[1].line);
        if (H) H.name = 'Orthocentre';
        return H;
    }
    getInradius() { return this.getArea() / (this.getPerimeter() / 2); }
    getCircumradius() { const { a, b, c } = this.sides, area = this.getArea(); return area > 0 ? (a * b * c) / (4 * area) : Infinity; }

    /** Each median joins a corner to the middle of the opposite side. */
    getMedians() {
        const [A, B, C] = this.vertices, mid = (P, Q) => ({ x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 });
        return [{ from: A, to: mid(B, C), name: 'Median from A' }, { from: B, to: mid(A, C), name: 'Median from B' }, { from: C, to: mid(A, B), name: 'Median from C' }];
    }
    /** Each altitude drops from a corner at right angles onto the opposite side (extended if need be). foot is where it lands. */
    getAltitudes() {
        const [A, B, C] = this.vertices;
        const make = (P, Q, R, name) => {
            const side = StraightLinesEngine.fromTwoPoints(Q.x, Q.y, R.x, R.y);
            return { from: P, side, line: side.getPerpendicularThrough(P.x, P.y), foot: side.getPerpendicularFoot(P.x, P.y), name };
        };
        return [make(A, B, C, 'Altitude from A'), make(B, A, C, 'Altitude from B'), make(C, A, B, 'Altitude from C')];
    }
    /** Each angle bisector meets the opposite side at the point that divides it in the ratio of the two adjacent sides. */
    getAngleBisectors() {
        const [A, B, C] = this.vertices, { a, b, c } = this.sides;
        const split = (P, Q, wP, wQ) => ({ x: (wP * P.x + wQ * Q.x) / (wP + wQ), y: (wP * P.y + wQ * Q.y) / (wP + wQ) });
        return [{ from: A, to: split(B, C, b, c), name: 'Bisector from A' }, { from: B, to: split(A, C, a, c), name: 'Bisector from B' }, { from: C, to: split(A, B, a, b), name: 'Bisector from C' }];
    }
    /** The line through the circumcentre, centroid and orthocentre. null for an equilateral triangle, where they coincide. */
    getEulerLine() {
        const O = this.getCircumcentre(), H = this.getOrthocentre();
        if (!O || !H || Math.hypot(O.x - H.x, O.y - H.y) < 1e-9) return null;
        const L = StraightLinesEngine.fromTwoPoints(O.x, O.y, H.x, H.y);
        L.type = 'Euler line';
        return L;
    }
}

// =====================================================
// A SECOND-DEGREE EQUATION THAT IS REALLY TWO LINES
// =====================================================

class PairOfLines {
    /** ax² + 2hxy + by² = 0: two lines through the origin when h² > ab, one doubled line when h² = ab. */
    static fromHomogeneous(a, h, b) {
        const out = this.fromCoefficients({ A: a, B: 2 * h, C: b, D: 0, E: 0, F: 0 });
        if (out.error) return { error: h * h - a * b < 0 ? 'No real lines: h² - ab is negative, so only the origin fits.' : out.error };
        out.slopes = [out.line1.m, out.line2.m];
        return out;
    }

    /** ax² + 2hxy + by² + 2gx + 2fy + c = 0 is a pair of lines exactly when Δ = abc + 2fgh - af² - bg² - ch² = 0. */
    static fromGeneral(a, h, b, g, f, c) {
        const delta = a * b * c + 2 * f * g * h - a * f * f - b * g * g - c * h * h;
        const out = this.fromCoefficients({ A: a, B: 2 * h, C: b, D: 2 * g, E: 2 * f, F: c });
        out.delta = delta;
        return out;
    }

    /** From the coefficients of A x² + B xy + C y² + D x + E y + F = 0. */
    static fromCoefficients(q) {
        const red = CGcore.reduceConic(q);
        if (red.type !== 'lines') return { error: red.type === 'point' ? 'Only one point fits this equation, so there are no real lines.' : `Not a pair of lines (Δ ≠ 0): this is ${CGcore.conicName(red)}.`, kind: red.type };
        const [l1, l2] = red.lines.map(l => new Line(l.A, l.B, l.C, { type: 'pair' }));
        return { line1: l1, line2: l2, parallel: !!red.parallel, intersection: red.parallel ? null : red.centre, angle: TwoLineOperations.angleBetween(l1, l2) };
    }
}

// =====================================================
// PRESETS
// =====================================================

const STRAIGHT_LINE_PRESETS = [
    { name: 'Slope-intercept', equation: 'y = 2x + 3', description: 'm = 2, c = 3' },
    { name: 'General form', equation: '3x + 4y = 10', description: 'Slope -3/4' },
    { name: 'Intercept form', equation: 'x/3 + y/4 = 1', description: 'Cuts the axes at 3 and 4' },
    { name: 'Point-slope', equation: 'y - 2 = 3(x - 1)', description: 'Through (1, 2) with slope 3' },
    { name: 'Vertical', equation: 'x = 2', description: 'Parallel to the y-axis: no slope' },
    { name: 'Pair of lines', equation: 'x² - 5xy + 6y² = 0', description: 'Splits into x = 2y and x = 3y' },
];

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StraightLinesEngine, Line, TwoLineOperations, TriangleOperations, PairOfLines, STRAIGHT_LINE_PRESETS };
}
