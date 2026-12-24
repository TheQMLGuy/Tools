/**
 * Shared by the five coordinate-geometry tools (lines, circle, parabola, ellipse, hyperbola).
 *
 *  - fmt, lines in general form Ax + By + C = 0
 *  - parseEquation: reads any equation in x and y up to the second degree
 *  - reduceConic: turns Ax² + Bxy + Cy² + Dx + Ey + F = 0 into its type, centre, axes and lengths
 *  - Stage: the drawing surface. One unit of x is as long as one unit of y, so a circle looks like a circle.
 *
 * Loaded as a plain script (global CG) and by node for the tests (module.exports).
 */
const CG = (() => {
    const TOL = 1e-9;

    // ---------------------------------------------------------------- numbers and vectors
    function fmt(n, d = 3) {
        if (typeof n !== 'number') return n === undefined || n === null ? '' : String(n);
        if (!isFinite(n)) return isNaN(n) ? '?' : (n > 0 ? '∞' : '-∞');
        const k = Math.pow(10, d), r = Math.round(n * k) / k;
        return (r === 0 ? 0 : r).toString();
    }
    const pt = (p, d = 3) => `(${fmt(p.x, d)}, ${fmt(p.y, d)})`;
    const V = {
        add: (a, b, s = 1) => ({ x: a.x + s * b.x, y: a.y + s * b.y }),
        sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
        mul: (a, s) => ({ x: a.x * s, y: a.y * s }),
        dot: (a, b) => a.x * b.x + a.y * b.y,
        len: a => Math.hypot(a.x, a.y),
        unit: a => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; },
        rot90: a => ({ x: -a.y, y: a.x }),
        dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    };
    /** Snap a unit vector that is a hair away from an axis onto the axis, so "horizontal" is exactly horizontal. */
    function snap(u) {
        const x = Math.abs(u.x) < 1e-12 ? 0 : u.x, y = Math.abs(u.y) < 1e-12 ? 0 : u.y;
        return V.unit({ x, y });
    }
    /** A view box around some points, with a margin; the origin is included when it is nearby, so the axes stay in sight. */
    function box(points, pad = 0.25) {
        const pts = points.filter(p => p && isFinite(p.x) && isFinite(p.y));
        let minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x)), minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
        const size = Math.max(maxX - minX, maxY - minY, 1e-3), mid = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
        if (Math.hypot(mid.x, mid.y) < 2.5 * size) { minX = Math.min(minX, 0); maxX = Math.max(maxX, 0); minY = Math.min(minY, 0); maxY = Math.max(maxY, 0); }
        const m = pad * Math.max(maxX - minX, maxY - minY, 1e-3);
        return { minX: minX - m, maxX: maxX + m, minY: minY - m, maxY: maxY + m };
    }
    /** The angle of a direction in degrees, and a unit vector from degrees. */
    const degOf = u => { const d = Math.atan2(u.y, u.x) * 180 / Math.PI; return Math.abs(d - Math.round(d)) < 1e-9 ? Math.round(d) : d; };
    const unitAt = deg => snap({ x: Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180) });
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ---------------------------------------------------------------- lines: Ax + By + C = 0
    /** A line object every tool and the stage understand. extra carries type, point, points and so on. */
    function line(A, B, C, extra) {
        const n = Math.hypot(A, B);
        const L = { A, B, C, slope: Math.abs(B) < TOL * (n || 1) ? Infinity : -A / B };
        if (L.slope !== Infinity && Math.abs(L.slope) < 1e-12) L.slope = 0;
        L.isVertical = L.slope === Infinity;
        L.isHorizontal = L.slope === 0;
        L.equation = lineText(L);
        return Object.assign(L, extra || {});
    }
    /** The line through point p with direction d. */
    function lineThrough(p, d, extra) { const A = -d.y, B = d.x; return line(A, B, -(A * p.x + B * p.y), extra); }
    function lineThroughPoints(p, q, extra) { return lineThrough(p, V.sub(q, p), extra); }
    /** "y = 2x + 3", "x = 4", "y = -1". */
    function lineText(L) {
        const n = Math.hypot(L.A, L.B);
        if (n < 1e-300) return 'not a line';
        if (Math.abs(L.B) < TOL * n) return `x = ${fmt(-L.C / L.A)}`;
        const m = -L.A / L.B, c = -L.C / L.B, ms = fmt(m), cs = fmt(Math.abs(c));
        if (ms === '0') return `y = ${fmt(c)}`;
        const mx = ms === '1' ? 'x' : ms === '-1' ? '-x' : ms + 'x';
        if (cs === '0') return `y = ${mx}`;
        return `y = ${mx} ${c > 0 ? '+' : '-'} ${cs}`;
    }
    /** "3x + 4y - 10 = 0", scaled so the first coefficient is positive. */
    function generalText(L) {
        let { A, B, C } = L;
        if (A < -TOL || (Math.abs(A) < TOL && B < 0)) { A = -A; B = -B; C = -C; }
        return polyText({ A: 0, B: 0, C: 0, D: A, E: B, F: C });
    }
    function lineY(L, x) { return (-L.C - L.A * x) / L.B; }
    function lineX(L, y) { return (-L.C - L.B * y) / L.A; }
    function distToLine(L, p) { return Math.abs(L.A * p.x + L.B * p.y + L.C) / Math.hypot(L.A, L.B); }
    function footOnLine(L, p) { const n2 = L.A * L.A + L.B * L.B, k = (L.A * p.x + L.B * p.y + L.C) / n2; return { x: p.x - L.A * k, y: p.y - L.B * k }; }
    function intersect(L1, L2) {
        const det = L1.A * L2.B - L2.A * L1.B;
        if (Math.abs(det) < TOL * Math.hypot(L1.A, L1.B) * Math.hypot(L2.A, L2.B)) return null;
        return { x: (L1.B * L2.C - L2.B * L1.C) / det, y: (L2.A * L1.C - L1.A * L2.C) / det };
    }

    // ---------------------------------------------------------------- reading an equation
    // A polynomial in x and y is a Map from "i,j" to the coefficient of x^i y^j.
    const pNum = c => new Map([['0,0', c]]);
    const pAdd = (a, b, s = 1) => { const m = new Map(a); for (const [k, v] of b) m.set(k, (m.get(k) || 0) + s * v); return m; };
    const pMul = (a, b) => {
        const m = new Map();
        for (const [k1, v1] of a) for (const [k2, v2] of b) {
            const [i1, j1] = k1.split(',').map(Number), [i2, j2] = k2.split(',').map(Number), k = (i1 + i2) + ',' + (j1 + j2);
            m.set(k, (m.get(k) || 0) + v1 * v2);
        }
        return m;
    };
    const pConst = a => { for (const [k, v] of a) if (k !== '0,0' && Math.abs(v) > 1e-12) return null; return a.get('0,0') || 0; };

    function tokenize(src) {
        const s = src.toLowerCase().replace(/²/g, '^2').replace(/³/g, '^3').replace(/[−–—]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/').replace(/√/g, 'sqrt').replace(/\s+/g, '');
        const out = [], re = /(\d+\.?\d*|\.\d+)|(sqrt)|([xy])|([-+*/^()=])/y;
        let i = 0;
        while (i < s.length) {
            re.lastIndex = i;
            const m = re.exec(s);
            if (!m) throw new Error(`I can't read "${s.slice(i, i + 6)}". Use x, y, numbers, + - * / ^ and brackets.`);
            out.push(m[1] ? { t: 'num', v: parseFloat(m[1]) } : m[2] ? { t: 'sqrt' } : m[3] ? { t: 'var', v: m[3] } : { t: m[4] });
            i = re.lastIndex;
        }
        return out;
    }
    function parseSide(tokens) {
        let i = 0;
        const peek = () => tokens[i], next = () => tokens[i++];
        const startsPrimary = t => t && (t.t === 'num' || t.t === 'var' || t.t === '(' || t.t === 'sqrt');
        function expr() {
            let a = term();
            while (peek() && (peek().t === '+' || peek().t === '-')) { const sign = next().t === '+' ? 1 : -1; a = pAdd(a, term(), sign); }
            return a;
        }
        function term() {
            let a = factor();
            for (;;) {
                const t = peek();
                if (t && t.t === '*') { next(); a = pMul(a, factor()); }
                else if (t && t.t === '/') {
                    next();
                    const c = pConst(factor());
                    if (c === null) throw new Error('I can only divide by a number, not by x or y.');
                    if (c === 0) throw new Error('That divides by zero.');
                    a = pMul(a, pNum(1 / c));
                }
                else if (startsPrimary(t)) a = pMul(a, power());      // 2x, 3(x - 1), xy
                else return a;
            }
        }
        function factor() {
            const t = peek();
            if (t && t.t === '-') { next(); return pMul(pNum(-1), factor()); }
            if (t && t.t === '+') { next(); return factor(); }
            return power();
        }
        function power() {
            const base = primary();
            if (!peek() || peek().t !== '^') return base;
            next();
            let sign = 1;
            if (peek() && peek().t === '-') { next(); sign = -1; }
            const e = next();
            if (!e || e.t !== 'num') throw new Error('After ^ I need a number, as in x^2.');
            const n = sign * e.v, c = pConst(base);
            if (c !== null) return pNum(Math.pow(c, n));
            if (!Number.isInteger(n) || n < 0 || n > 4) throw new Error('x and y can only be raised to the power 1 or 2 here.');
            let out = pNum(1);
            for (let k = 0; k < n; k++) out = pMul(out, base);
            return out;
        }
        function primary() {
            const t = next();
            if (!t) throw new Error('The equation ends too early.');
            if (t.t === 'num') return pNum(t.v);
            if (t.t === 'var') return new Map([[t.v === 'x' ? '1,0' : '0,1', 1]]);
            if (t.t === '(') { const a = expr(); const c = next(); if (!c || c.t !== ')') throw new Error('A bracket is not closed.'); return a; }
            if (t.t === 'sqrt') {
                const c = pConst(primary());
                if (c === null || c < 0) throw new Error('I can only take the square root of a positive number.');
                return pNum(Math.sqrt(c));
            }
            throw new Error(`I did not expect "${t.t}" there.`);
        }
        if (!tokens.length) throw new Error('One side of the equation is empty.');
        const a = expr();
        if (i < tokens.length) throw new Error(`I did not expect "${tokens[i].t === 'num' ? tokens[i].v : tokens[i].v || tokens[i].t}" there.`);
        return a;
    }
    /**
     * Read "x² + y² - 4x + 6y - 12 = 0", "(x-1)^2/4 - (y+2)^2 = 1", "y = 2x + 3", "xy = 4" …
     * Returns the coefficients of  A x² + B xy + C y² + D x + E y + F = 0  (left side minus right side), or { error }.
     */
    function parseEquation(text) {
        try {
            const tokens = tokenize(String(text || ''));
            const eq = tokens.reduce((a, t, i) => (t.t === '=' ? a.concat(i) : a), []);
            if (eq.length !== 1) throw new Error(eq.length ? 'There is more than one = sign.' : 'Write an equation with an = sign, such as x² + y² = 9.');
            const p = pAdd(parseSide(tokens.slice(0, eq[0])), parseSide(tokens.slice(eq[0] + 1)), -1);
            let big = 0;
            for (const v of p.values()) big = Math.max(big, Math.abs(v));
            const get = k => { const v = p.get(k) || 0; return Math.abs(v) <= 1e-12 * big ? 0 : v; };
            for (const [k, v] of p) { const [a, b] = k.split(',').map(Number); if (a + b > 2 && Math.abs(v) > 1e-12 * big) throw new Error('This has a power higher than 2, so it is not a line or a conic.'); }
            return { A: get('2,0'), B: get('1,1'), C: get('0,2'), D: get('1,0'), E: get('0,1'), F: get('0,0') };
        } catch (e) { return { error: e.message }; }
    }

    /** "9x² + 25y² - 225 = 0" from the six coefficients. */
    function polyText(q, d = 3) {
        const parts = [];
        const add = (c, name) => {
            const s = fmt(Math.abs(c), d);
            if (s === '0') return;
            const body = name ? (s === '1' ? '' : s) + name : s;
            parts.push(parts.length ? (c < 0 ? '- ' : '+ ') + body : (c < 0 ? '-' : '') + body);
        };
        add(q.A, 'x²'); add(q.B, 'xy'); add(q.C, 'y²'); add(q.D, 'x'); add(q.E, 'y'); add(q.F, '');
        return (parts.join(' ') || '0') + ' = 0';
    }
    /** Where the curve crosses the two axes, straight from the coefficients. */
    function axisIntercepts(q) {
        const roots = (a, b, c) => {
            const s = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
            if (s === 0) return [];
            if (Math.abs(a) < 1e-12 * s) return Math.abs(b) < 1e-12 * s ? [] : [-c / b];
            const disc = b * b - 4 * a * c;
            if (disc < -1e-9 * s * s) return [];
            if (disc <= 1e-9 * s * s) return [-b / (2 * a)];
            const r = Math.sqrt(disc);
            return [(-b + r) / (2 * a), (-b - r) / (2 * a)].sort((u, v) => u - v);
        };
        return { x: roots(q.A, q.D, q.F).map(x => ({ x, y: 0 })), y: roots(q.C, q.E, q.F).map(y => ({ x: 0, y })) };
    }

    // ---------------------------------------------------------------- what curve is this?
    /**
     * Reduce  A x² + B xy + C y² + D x + E y + F = 0.
     * type is one of: circle, ellipse, hyperbola, parabola, line, lines (a pair), point, nothing.
     *  ellipse / circle:  centre, a ≥ b, u (unit vector along the major axis)
     *  hyperbola:         centre, a (along the transverse axis u), b
     *  parabola:          vertex, a (vertex to focus), u (unit vector from the vertex towards the focus)
     *  lines:             lines [L1, L2]   (crossing, parallel or the same line twice)
     */
    function reduceConic(q) {
        const { A, B, C, D, E, F } = q;
        const s2 = Math.max(Math.abs(A), Math.abs(B), Math.abs(C)), s = Math.max(s2, Math.abs(D), Math.abs(E), Math.abs(F));
        if (s === 0) return { type: 'nothing', note: 'Both sides are the same, so every point fits.' };
        if (s2 < 1e-12 * s) {
            if (Math.max(Math.abs(D), Math.abs(E)) < 1e-12 * s) return { type: 'nothing', note: 'No point fits this equation.' };
            return { type: 'line', lines: [line(D, E, F)] };
        }
        const disc = B * B - 4 * A * C, tiny = 1e-9 * s2 * s2;

        if (Math.abs(disc) <= tiny) {
            // The second-degree part is a perfect square  k (p x + q y)²  with (p, q) a unit vector.
            const k = A + C;
            let p = Math.sqrt(Math.max(0, A / k)), qq = Math.sqrt(Math.max(0, C / k));
            if (B / k < 0) qq = -qq;
            const n = snap({ x: p, y: qq });                // across the axis
            const m = V.rot90(n);                           // along the axis
            const dn = D * n.x + E * n.y, dm = D * m.x + E * m.y;      // k n² + dn n + dm m + F = 0
            if (Math.abs(dm) < 1e-9 * s) {
                const dd = dn * dn - 4 * k * F;
                if (dd < -1e-9 * s * s) return { type: 'nothing', note: 'No real point fits this equation.' };
                const r = Math.sqrt(Math.max(0, dd));
                const at = v => line(n.x, n.y, -v);
                return { type: 'lines', parallel: true, lines: [at((-dn + r) / (2 * k)), at((-dn - r) / (2 * k))] };
            }
            const n0 = -dn / (2 * k), m0 = (dn * dn / (4 * k) - F) / dm;    // (n - n0)² = (-dm / k)(m - m0)
            const four_a = -dm / k;
            return {
                type: 'parabola',
                vertex: { x: n0 * n.x + m0 * m.x, y: n0 * n.y + m0 * m.y },
                a: Math.abs(four_a) / 4,
                u: snap(V.mul(m, Math.sign(four_a))),
            };
        }

        const det = 4 * A * C - B * B;
        const h = (B * E - 2 * C * D) / det, kc = (B * D - 2 * A * E) / det;
        const Fc = A * h * h + B * h * kc + C * kc * kc + D * h + E * kc + F;
        const centre = { x: Math.abs(h) < 1e-12 ? 0 : h, y: Math.abs(kc) < 1e-12 ? 0 : kc };
        const th = 0.5 * Math.atan2(B, A - C);
        const e1 = snap({ x: Math.cos(th), y: Math.sin(th) }), e2 = V.rot90(e1);
        const l1 = A * e1.x * e1.x + B * e1.x * e1.y + C * e1.y * e1.y, l2 = A + C - l1;      // l1 X² + l2 Y² + Fc = 0
        const zero = Math.abs(Fc) < 1e-9 * Math.max(s, Math.abs(A * h * h), Math.abs(C * kc * kc), Math.abs(D * h), Math.abs(E * kc));
        const face = u => (u.x < 0 || (u.x === 0 && u.y < 0) ? V.mul(u, -1) : u);            // an axis has no direction: point it right (or up)

        if (disc < 0) {
            if (zero) return { type: 'point', centre };
            if (Fc * l1 > 0) return { type: 'nothing', note: 'No real point fits: the left side can never reach the right side.' };
            const r1 = Math.sqrt(-Fc / l1), r2 = Math.sqrt(-Fc / l2);
            if (Math.abs(r1 - r2) < 1e-9 * Math.max(r1, r2)) return { type: 'circle', centre, a: r1, b: r1, u: { x: 1, y: 0 } };
            return r1 >= r2 ? { type: 'ellipse', centre, a: r1, b: r2, u: face(e1) } : { type: 'ellipse', centre, a: r2, b: r1, u: face(e2) };
        }
        if (zero) {
            // Two lines through the centre: directions (dx, dy) with A dx² + B dx dy + C dy² = 0.
            const r = Math.sqrt(disc);
            const dirs = Math.abs(C) > 1e-12 * s2 ? [{ x: 2 * C, y: -B + r }, { x: 2 * C, y: -B - r }] : [{ x: 0, y: 1 }, { x: B, y: -A }];
            return { type: 'lines', parallel: false, centre, lines: dirs.map(d => lineThrough(centre, d)) };
        }
        const t1 = -Fc / l1, t2 = -Fc / l2;
        return t1 > 0 ? { type: 'hyperbola', centre, a: Math.sqrt(t1), b: Math.sqrt(-t2), u: face(e1) }
                      : { type: 'hyperbola', centre, a: Math.sqrt(t2), b: Math.sqrt(-t1), u: face(e2) };
    }
    /**
     * Where the line L (Ax + By + C = 0) meets the curve q (A x² + B xy + C y² + D x + E y + F = 0).
     * Walk along the line: P(t) = p0 + t d, with p0 the foot of the perpendicular from the origin and d a unit vector
     * along the line. Putting P(t) into the equation gives  a t² + b t + c = 0.
     * Returns { p0, d, a, b, c, disc, kind, points } with kind 'two' (a secant), 'touch' (a tangent), 'none' (it misses),
     * 'one' (a = 0: the line runs parallel to a parabola's axis or a hyperbola's asymptote and meets the curve once),
     * or 'on' (the whole line lies on the curve).
     */
    function meetLine(q, L) {
        const n2 = L.A * L.A + L.B * L.B, n = Math.sqrt(n2);
        const p0 = { x: -L.A * L.C / n2, y: -L.B * L.C / n2 }, d = { x: L.B / n, y: -L.A / n };
        const a = q.A * d.x * d.x + q.B * d.x * d.y + q.C * d.y * d.y;
        const b = 2 * q.A * p0.x * d.x + q.B * (p0.x * d.y + p0.y * d.x) + 2 * q.C * p0.y * d.y + q.D * d.x + q.E * d.y;
        const c = q.A * p0.x * p0.x + q.B * p0.x * p0.y + q.C * p0.y * p0.y + q.D * p0.x + q.E * p0.y + q.F;
        const at = t => ({ x: p0.x + t * d.x, y: p0.y + t * d.y, t });
        const s = Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) || 1;
        const out = { p0, d, a, b, c, disc: b * b - 4 * a * c, points: [] };
        if (Math.abs(a) < 1e-10 * s) {
            if (Math.abs(b) < 1e-10 * s) { out.kind = Math.abs(c) < 1e-10 * s ? 'on' : 'none'; return out; }
            out.kind = 'one'; out.points = [at(-c / b)]; return out;
        }
        const scale = Math.max(b * b, Math.abs(4 * a * c), 1e-300);
        if (out.disc < -1e-9 * scale) { out.kind = 'none'; return out; }
        if (out.disc <= 1e-9 * scale) { out.kind = 'touch'; out.points = [at(-b / (2 * a))]; return out; }
        const r = Math.sqrt(out.disc);
        out.kind = 'two'; out.points = [at((-b - r) / (2 * a)), at((-b + r) / (2 * a))].sort((u, v) => u.t - v.t);
        return out;
    }
    const CONIC_NAMES = { circle: 'a circle', ellipse: 'an ellipse', hyperbola: 'a hyperbola', parabola: 'a parabola', line: 'a straight line', lines: 'a pair of straight lines', point: 'a single point', nothing: 'no curve at all' };
    const conicName = red => CONIC_NAMES[red.type] || red.type;

    /**
     * A central conic in its own axes:  s1 X² + s2 Y² = 1, where X runs along e1 and Y along e2 = e1 turned 90°.
     * e1 is the axis nearest the x-direction, so an upright ellipse keeps the textbook form x = b cos θ, y = a sin θ.
     */
    class Central {
        constructor(centre, e1, s1, s2) { this.centre = centre; this.e1 = e1; this.e2 = V.rot90(e1); this.s1 = s1; this.s2 = s2; }
        /** From the axis u that carries a (major or transverse) and the sign of the b term: +1 ellipse, -1 hyperbola. */
        static fromAxis(centre, u, a, b, sign) {
            const deg = Math.atan2(u.y, u.x) * 180 / Math.PI;                        // u points right or up: -90 < deg <= 90
            if (Math.abs(deg) <= 45 + 1e-9) return new Central(centre, u, 1 / (a * a), sign / (b * b));
            const e1 = snap(deg > 0 ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x });    // the other axis, the one nearer x
            return new Central(centre, e1, sign / (b * b), 1 / (a * a));
        }
        world(X, Y) { return { x: this.centre.x + X * this.e1.x + Y * this.e2.x, y: this.centre.y + X * this.e1.y + Y * this.e2.y }; }
        local(p) { const d = V.sub(p, this.centre); return { X: V.dot(d, this.e1), Y: V.dot(d, this.e2) }; }
        dir(X, Y) { return { x: X * this.e1.x + Y * this.e2.x, y: X * this.e1.y + Y * this.e2.y }; }
        /** The two tangents that run in direction d, each with its point of contact; [] when no tangent has that direction. */
        tangentsAlong(d) {
            const n = V.rot90(d), n1 = V.dot(n, this.e1), n2 = V.dot(n, this.e2);
            const k2 = n1 * n1 / this.s1 + n2 * n2 / this.s2;                         // n·X = ±k touches the curve
            if (!(k2 > 1e-12 * (n1 * n1 + n2 * n2) / Math.max(Math.abs(this.s1), Math.abs(this.s2)))) return [];
            const k = Math.sqrt(k2);
            return [1, -1].map(sg => { const point = this.world(sg * n1 / (this.s1 * k), sg * n2 / (this.s2 * k)); return lineThrough(point, d, { type: 'tangent', point }); });
        }
        coefficients() {
            const { e1, e2, s1, s2 } = this, h = this.centre.x, k = this.centre.y;
            const A = s1 * e1.x * e1.x + s2 * e2.x * e2.x, B = 2 * (s1 * e1.x * e1.y + s2 * e2.x * e2.y), C = s1 * e1.y * e1.y + s2 * e2.y * e2.y;
            return { A, B, C, D: -2 * A * h - B * k, E: -2 * C * k - B * h, F: A * h * h + B * h * k + C * k * k - 1 };
        }
    }

    // ---------------------------------------------------------------- the drawing surface
    function niceStep(raw) {
        const mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
        return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
    }
    /**
     * new Stage(canvas, { draw(stage), hover(p), click(p), handles() -> [{ x, y, drag(p) }] })
     * The canvas fills its parent, which owns the size. Drag to pan, wheel or pinch to zoom, drag a handle to move it.
     */
    class Stage {
        constructor(canvas, opts = {}) {
            this.canvas = canvas; this.g = canvas.getContext('2d'); this.host = canvas.parentElement; this.opts = opts;
            this.view = { cx: 0, cy: 0, scale: 40 };
            this.w = 0; this.h = 0; this.showGrid = true; this.showLabels = true; this.box = null; this.moved = false; this._css = {};
            new ResizeObserver(() => this.resize()).observe(this.host);
            new MutationObserver(() => this.draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.draw());
            this._wire();
            this.resize();
        }
        resize() {
            const w = this.host.clientWidth, h = this.host.clientHeight;
            if (!w || !h) return;
            const dpr = window.devicePixelRatio || 1;
            this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
            this.w = w; this.h = h; this.dpr = dpr;
            if (this.box && !this.moved) this.fit(this.box); else this.draw();
        }
        /** Show the whole box { minX, maxX, minY, maxY } with a margin, keeping x and y at the same scale. */
        fit(box) {
            this.box = box; this.moved = false;
            const bw = Math.max(box.maxX - box.minX, 1e-6), bh = Math.max(box.maxY - box.minY, 1e-6);
            if (this.w && this.h) this.view.scale = Math.min((this.w - 56) / bw, (this.h - 56) / bh);
            this.view.cx = (box.minX + box.maxX) / 2; this.view.cy = (box.minY + box.maxY) / 2;
            this.draw();
        }
        zoom(f, px = this.w / 2, py = this.h / 2) {
            const x = this.wx(px), y = this.wy(py);
            this.view.scale = Math.min(1e6, Math.max(1e-3, this.view.scale * f));
            this.view.cx = x - (px - this.w / 2) / this.view.scale; this.view.cy = y + (py - this.h / 2) / this.view.scale;
            this.moved = true; this.draw();
        }
        X(x) { return this.w / 2 + (x - this.view.cx) * this.view.scale; }
        Y(y) { return this.h / 2 - (y - this.view.cy) * this.view.scale; }
        wx(px) { return this.view.cx + (px - this.w / 2) / this.view.scale; }
        wy(py) { return this.view.cy - (py - this.h / 2) / this.view.scale; }
        bounds() { return { minX: this.wx(0), maxX: this.wx(this.w), minY: this.wy(this.h), maxY: this.wy(0) }; }
        css(name) { return this._css[name] || (this._css[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'); }

        draw() {
            if (!this.w || !this.h) return;
            const g = this.g;
            this._css = {};
            g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            g.fillStyle = this.css('--plot-ground'); g.fillRect(0, 0, this.w, this.h);
            this._grid();
            if (this.opts.draw) this.opts.draw(this);
        }
        _font(px = 12, weight = 500) { return `${weight} ${px}px ${this.css('--font-sans')}`; }
        _grid() {
            const g = this.g, b = this.bounds(), step = niceStep(80 / this.view.scale);
            const x0 = Math.ceil(b.minX / step) * step, y0 = Math.ceil(b.minY / step) * step;
            if (this.showGrid) {
                g.strokeStyle = this.css('--plot-grid'); g.lineWidth = 1; g.beginPath();
                for (let x = x0; x <= b.maxX; x += step) { const px = Math.round(this.X(x)) + 0.5; g.moveTo(px, 0); g.lineTo(px, this.h); }
                for (let y = y0; y <= b.maxY; y += step) { const py = Math.round(this.Y(y)) + 0.5; g.moveTo(0, py); g.lineTo(this.w, py); }
                g.stroke();
            }
            const ax = Math.round(this.X(0)) + 0.5, ay = Math.round(this.Y(0)) + 0.5;
            g.strokeStyle = this.css('--plot-axis'); g.lineWidth = 1.5; g.beginPath();
            if (ay >= 0 && ay <= this.h) { g.moveTo(0, ay); g.lineTo(this.w, ay); }
            if (ax >= 0 && ax <= this.w) { g.moveTo(ax, 0); g.lineTo(ax, this.h); }
            g.stroke();
            // numbers along the axes; when an axis is off screen they ride the nearest edge
            g.font = this._font(11); g.fillStyle = this.css('--ink-muted');
            const ly = Math.min(Math.max(ay + 4, 4), this.h - 16), lx = Math.min(Math.max(ax - 6, 30), this.w - 4);
            const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
            g.textBaseline = 'top'; g.textAlign = 'center';
            for (let x = x0; x <= b.maxX; x += step) { if (Math.abs(x) < step / 2) continue; g.fillText(x.toFixed(dec), this.X(x), ly); }
            g.textBaseline = 'middle'; g.textAlign = 'right';
            for (let y = y0; y <= b.maxY; y += step) { if (Math.abs(y) < step / 2) continue; g.fillText(y.toFixed(dec), lx, this.Y(y)); }
            g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        }
        _stroke(st = {}) {
            const g = this.g;
            g.strokeStyle = st.color || this.css('--s1'); g.lineWidth = st.width || 2; g.setLineDash(st.dash || []); g.lineJoin = 'round'; g.lineCap = 'round';
            g.globalAlpha = st.alpha === undefined ? 1 : st.alpha;
            g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        }
        /** The whole line Ax + By + C = 0, as far as the view reaches. */
        line(L, st) {
            const n2 = L.A * L.A + L.B * L.B;
            if (!(n2 > 0) || !isFinite(L.C)) return;
            const n = Math.sqrt(n2), c = { x: this.view.cx, y: this.view.cy }, k = (L.A * c.x + L.B * c.y + L.C) / n2;
            const p0 = { x: c.x - L.A * k, y: c.y - L.B * k }, d = { x: L.B / n, y: -L.A / n }, R = (this.w + this.h) / this.view.scale;
            this.seg(V.add(p0, d, -R), V.add(p0, d, R), st);
        }
        seg(p, q, st) { const g = this.g; g.beginPath(); g.moveTo(this.X(p.x), this.Y(p.y)); g.lineTo(this.X(q.x), this.Y(q.y)); this._stroke(st); }
        /** A curve through points; a point that is not finite breaks the curve. */
        path(points, st) {
            const g = this.g; let pen = false;
            g.beginPath();
            for (const p of points) {
                if (!p || !isFinite(p.x) || !isFinite(p.y)) { pen = false; continue; }
                const x = this.X(p.x), y = this.Y(p.y);
                if (Math.abs(x) > 1e5 || Math.abs(y) > 1e5) { pen = false; continue; }
                if (pen) g.lineTo(x, y); else g.moveTo(x, y);
                pen = true;
            }
            if (st && st.fill) { g.fillStyle = st.fill; g.fill(); }
            this._stroke(st);
        }
        circle(c, r, st) { const g = this.g; g.beginPath(); g.arc(this.X(c.x), this.Y(c.y), Math.max(0, r * this.view.scale), 0, Math.PI * 2); if (st && st.fill) { g.fillStyle = st.fill; g.fill(); } this._stroke(st); }
        dot(p, o = {}) {
            if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
            const g = this.g, r = o.r || 4.5, x = this.X(p.x), y = this.Y(p.y);
            g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
            g.fillStyle = o.hollow ? this.css('--plot-ground') : (o.color || this.css('--s1')); g.fill();
            g.lineWidth = o.hollow ? 2 : 1.5; g.strokeStyle = o.hollow ? (o.color || this.css('--s1')) : this.css('--plot-ground'); g.stroke();
        }
        /** A point that can be dragged: a filled dot with a ring round it. */
        grip(p, o = {}) {
            if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
            const g = this.g, x = this.X(p.x), y = this.Y(p.y), color = o.color || this.css('--gilt-ink');
            g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = this.css('--plot-ground'); g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
            g.lineWidth = 1.5; g.strokeStyle = color; g.stroke();
            g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fillStyle = color; g.fill();
        }
        /** A small arc marking an angle at point c, from angle a0 to a1 (radians, anticlockwise as drawn in maths). */
        arc(c, a0, a1, o = {}) {
            const g = this.g; g.beginPath(); g.arc(this.X(c.x), this.Y(c.y), o.r || 22, -a0, -a1, a1 > a0); this._stroke({ color: o.color || this.css('--ink-muted'), width: o.width || 1.5 });
        }
        /** Text next to a point, in ink, with a halo of the ground colour so it reads over lines. Hidden when labels are off, unless o.always. */
        label(text, p, o = {}) {
            if ((!this.showLabels && !o.always) || !p || !isFinite(p.x) || !isFinite(p.y)) return;
            const g = this.g;
            g.font = this._font(o.size || 12, o.bold ? 700 : 500); g.textAlign = o.align || 'left'; g.textBaseline = 'middle';
            let x = this.X(p.x) + (o.dx === undefined ? 9 : o.dx), y = this.Y(p.y) + (o.dy === undefined ? -10 : o.dy);
            const tw = g.measureText(text).width, left = g.textAlign === 'left' ? x : g.textAlign === 'center' ? x - tw / 2 : x - tw;
            if (o.keepIn !== false) { if (left + tw > this.w - 4) x -= left + tw - (this.w - 4); if (left < 4) x += 4 - left; y = Math.min(Math.max(y, 9), this.h - 9); }
            g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeStyle = this.css('--plot-ground'); g.strokeText(text, x, y);
            g.fillStyle = o.color || this.css('--ink'); g.fillText(text, x, y);
            g.textAlign = 'left'; g.textBaseline = 'alphabetic';
        }

        _wire() {
            const c = this.canvas, pointers = new Map();
            let mode = null, handle = null, last = null, travel = 0, pinch = 0;
            const at = e => { const r = c.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; };
            const world = q => ({ x: this.wx(q.px), y: this.wy(q.py) });
            const hit = q => {
                let best = null, bd = 18;
                for (const hd of (this.opts.handles ? this.opts.handles() : [])) { const d = Math.hypot(this.X(hd.x) - q.px, this.Y(hd.y) - q.py); if (d < bd) { bd = d; best = hd; } }
                return best;
            };
            c.addEventListener('pointerdown', e => {
                const q = at(e); pointers.set(e.pointerId, q);
                try { c.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events have no capture */ }
                if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.px - b.px, a.py - b.py); mode = 'pinch'; return; }
                handle = hit(q); mode = handle ? 'handle' : 'pan'; last = q; travel = 0;
                c.style.cursor = handle ? 'grabbing' : 'move';
            });
            c.addEventListener('pointermove', e => {
                const q = at(e);
                if (this.opts.hover) this.opts.hover(world(q));
                if (!pointers.has(e.pointerId)) { c.style.cursor = hit(q) ? 'grab' : (this.opts.cursor ? this.opts.cursor() : 'crosshair'); return; }
                pointers.set(e.pointerId, q);
                if (mode === 'pinch' && pointers.size === 2) {
                    const [a, b] = [...pointers.values()], d = Math.hypot(a.px - b.px, a.py - b.py);
                    if (pinch > 0 && d > 0) this.zoom(d / pinch, (a.px + b.px) / 2, (a.py + b.py) / 2);
                    pinch = d; return;
                }
                travel += Math.hypot(q.px - last.px, q.py - last.py);
                if (mode === 'handle') { handle.drag(world(q)); this.draw(); }
                else if (mode === 'pan' && travel > 3) { this.view.cx -= (q.px - last.px) / this.view.scale; this.view.cy += (q.py - last.py) / this.view.scale; this.moved = true; this.draw(); }
                last = q;
            });
            const up = e => {
                const q = at(e), was = mode, moved = travel;
                pointers.delete(e.pointerId);
                if (pointers.size) { if (pointers.size === 1) { mode = 'pan'; last = [...pointers.values()][0]; travel = 99; } return; }
                mode = null; handle = null; c.style.cursor = this.opts.cursor ? this.opts.cursor() : 'crosshair';
                if (e.type === 'pointerup' && was === 'pan' && moved <= 3 && this.opts.click) this.opts.click(world(q));
            };
            c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
            c.addEventListener('pointerleave', () => { if (this.opts.leave) this.opts.leave(); });
            c.addEventListener('wheel', e => { e.preventDefault(); const q = at(e); this.zoom(e.deltaY > 0 ? 1 / 1.12 : 1.12, q.px, q.py); }, { passive: false });
        }
    }

    // ---------------------------------------------------------------- small page helpers
    const $ = id => document.getElementById(id);
    const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    const setHTML = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
    /** Put a number into an input without disturbing the one being typed in. */
    const setVal = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = typeof v === 'number' ? fmt(v, 4) : v; };
    const num = (id, fallback = 0) => { const el = $(id), v = el ? parseFloat(el.value) : NaN; return isFinite(v) ? v : fallback; };
    const tags = pts => (pts.length ? pts.map(p => `<span class="point-tag">${pt(p)}</span>`).join('') : '<span class="muted">none</span>');
    /** Show or clear the message under an equation box. */
    function say(id, text, bad) { const el = $(id); if (!el) return; el.textContent = text || ''; el.classList.toggle('is-bad', !!bad); el.hidden = !text; }
    /** A row of preset buttons; pick(equation) runs when one is pressed. */
    function presets(id, list, pick) {
        const host = $(id); if (!host) return;
        host.innerHTML = list.map((p, i) => `<button type="button" class="preset-chip" data-i="${i}" title="${esc(p.description || '')}">${esc(p.equation)}</button>`).join('');
        host.querySelectorAll('button').forEach(b => b.addEventListener('click', () => pick(list[+b.dataset.i].equation)));
    }
    /** The list of lines the visitor has drawn, each with a remove button. */
    function lineList(id, lines, changed) {
        const host = $(id); if (!host) return;
        host.innerHTML = lines.map((l, i) => `<div class="line-item"><span class="line-type">${esc(l.type)}</span><span class="line-eq">${esc(l.equation)}</span><button type="button" class="remove-line" data-i="${i}" aria-label="remove this line">×</button></div>`).join('');
        host.querySelectorAll('.remove-line').forEach(b => b.addEventListener('click', () => { lines.splice(+b.dataset.i, 1); changed(); }));
    }

    /** A row of buttons of which one is pressed (aria-pressed). Each button carries data-mode. Returns { get, set }. */
    function seg(host, onPick) {
        host = typeof host === 'string' ? document.querySelector(host) : host;
        const buttons = host ? [...host.querySelectorAll('button[data-mode]')] : [];
        const api = {
            get: () => { const b = buttons.find(x => x.getAttribute('aria-pressed') === 'true') || buttons[0]; return b ? b.dataset.mode : null; },
            set: (v, quiet) => { buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === v))); if (!quiet && onPick) onPick(v); },
        };
        buttons.forEach(b => b.addEventListener('click', () => api.set(b.dataset.mode)));
        return api;
    }
    /** Rows of a <dl>: [[label, value as HTML], ...]. Labels are escaped; values are built by the caller from numbers. */
    function rows(id, list) { setHTML(id, list.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')); }
    function steps(id, list) { setHTML(id, list.map(t => `<li>${esc(t)}</li>`).join('')); }
    /** The key to the drawing: [[colour token, text, 'dot' | 'dash' | undefined], ...]. */
    function legend(id, items) { setHTML(id, items.filter(Boolean).map(([c, text, kind]) => `<span><i class="${kind ? 'is-' + kind : ''}" style="--c: var(${c})"></i>${esc(text)}</span>`).join('')); }
    /** Things to try: [{ title, text, run }]. Each gets a button that sets the experiment up. */
    function tries(id, list) {
        const host = $(id); if (!host) return;
        host.innerHTML = list.map((t, i) => `<div class="cg-try-item"><h3>${esc(t.title)}</h3><button type="button" class="q-btn q-btn-plain q-btn-s" data-i="${i}">set up</button><p>${esc(t.text)}</p></div>`).join('');
        host.querySelectorAll('button').forEach(b => b.addEventListener('click', () => list[+b.dataset.i].run()));
    }
    /** Wire the grid and label boxes, reset, zoom and fill-the-window buttons. fitBox() gives the box to return to. */
    function viewControls(stage, fitBox) {
        const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
        on('showGrid', 'change', e => { stage.showGrid = e.target.checked; stage.draw(); });
        on('showLabels', 'change', e => { stage.showLabels = e.target.checked; stage.draw(); });
        on('resetView', 'click', () => stage.fit(fitBox()));
        on('zoomIn', 'click', () => stage.zoom(1.3));
        on('zoomOut', 'click', () => stage.zoom(1 / 1.3));
        const full = on2 => { stage.host.classList.toggle('is-full', on2); const b = $('fullscreenBtn'); if (b) b.setAttribute('aria-pressed', String(stage.host.classList.contains('is-full'))); };
        on('fullscreenBtn', 'click', () => full());
        document.addEventListener('keydown', e => { if (e.key === 'Escape') full(false); });
    }
    /** Run fn when Enter is pressed in the input, or when the button is pressed. */
    function onSubmit(inputId, buttonId, fn) {
        const i = $(inputId), b = $(buttonId);
        if (i) i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
        if (b) b.addEventListener('click', fn);
    }
    /** Run fn whenever any of these inputs changes. */
    function onInput(ids, fn) { ids.forEach(id => { const el = $(id); if (el) el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', fn); }); }

    return {
        seg, rows, steps, legend, tries, viewControls, onSubmit, onInput,
        fmt, pt, V, snap, box, degOf, unitAt, esc, line, lineThrough, lineThroughPoints, lineText, generalText, lineY, lineX, distToLine, footOnLine, intersect,
        parseEquation, polyText, axisIntercepts, reduceConic, conicName, meetLine, Central, niceStep, Stage,
        $, setText, setHTML, setVal, num, tags, say, presets, lineList,
    };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CG;
