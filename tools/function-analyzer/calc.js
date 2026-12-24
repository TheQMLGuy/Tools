/* Function analyser: the mathematics, with no page in it.

   1. Series arithmetic. A function near a point is held as the first n+1 coefficients of its Taylor series,
      [f(a), f'(a), f''(a)/2!, ...]. Adding, multiplying, dividing and applying exp, sin, log ... to such series
      are exact rules, so derivatives of any order come out to rounding error. Order 1 is forward-mode automatic
      differentiation; order n at one point gives the Taylor polynomial.
   2. build(): turns a math.js parse tree into a function on series.
   3. scan(): samples a function on an interval and finds the jumps and poles between samples.
   4. integrate(), running(): adaptive Simpson's rule, split at jumps, refusing to cross a pole or a gap.

   Attaches to window.FACalc. Nothing here touches the document, so it also loads in node for testing. */
(function (root) {
  'use strict';

  /* ---------- series ---------- */
  const zeros = n => new Array(n).fill(0);
  /** The constant c as a series with `len` coefficients. */
  const konst = (c, len) => { const a = zeros(len); a[0] = c; return a; };
  /** The variable itself at the point v: v + 1·t. Pass d = 0 to hold it fixed (a partial derivative in another variable). */
  const seed = (v, order, d = 1) => { const a = zeros(order + 1); a[0] = v; if (order >= 1) a[1] = d; return a; };
  const isConst = a => { for (let k = 1; k < a.length; k++) if (a[k] !== 0) return false; return true; };
  /** A value that exists at a point where the derivatives do not (a corner or a jump). */
  const corner = (v, len) => { const a = new Array(len).fill(NaN); a[0] = v; return a; };

  const S = {
    add: (a, b) => a.map((v, k) => v + b[k]),
    sub: (a, b) => a.map((v, k) => v - b[k]),
    neg: a => a.map(v => -v),
    scale: (a, c) => a.map(v => v * c),
    mul(a, b) {
      const n = a.length, o = new Array(n);
      for (let k = 0; k < n; k++) { let s = 0; for (let j = 0; j <= k; j++) s += a[j] * b[k - j]; o[k] = s; }
      return o;
    },
    div(a, b) {
      const n = a.length, o = new Array(n);
      for (let k = 0; k < n; k++) { let s = a[k]; for (let j = 1; j <= k; j++) s -= b[j] * o[k - j]; o[k] = s / b[0]; }
      return o;
    },
    exp(u) {                                   // e' = u' e
      const n = u.length, o = new Array(n); o[0] = Math.exp(u[0]);
      for (let k = 1; k < n; k++) { let s = 0; for (let j = 1; j <= k; j++) s += j * u[j] * o[k - j]; o[k] = s / k; }
      return o;
    },
    log(u) {                                   // u l' = u'
      const n = u.length, o = new Array(n); o[0] = Math.log(u[0]);
      for (let k = 1; k < n; k++) { let s = 0; for (let j = 1; j < k; j++) s += j * o[j] * u[k - j]; o[k] = (u[k] - s / k) / u[0]; }
      return o;
    },
    /** u to a fixed real power p. */
    powc(u, p) {
      const n = u.length;
      if (Number.isInteger(p) && Math.abs(p) <= 1024) {       // whole powers by repeated multiplying: exact, and fine at u = 0
        let e = Math.abs(p), base = u, out = konst(1, n);
        while (e) { if (e & 1) out = S.mul(out, base); e >>= 1; if (e) base = S.mul(base, base); }
        return p < 0 ? S.div(konst(1, n), out) : out;
      }
      const o = new Array(n); o[0] = Math.pow(u[0], p);
      if (u[0] === 0) { for (let k = 1; k < n; k++) o[k] = isConst(u) ? 0 : NaN; return o; }
      for (let k = 1; k < n; k++) {                           // u v' = p u' v
        let s = 0; for (let j = 1; j <= k; j++) s += (p * j - (k - j)) * u[j] * o[k - j];
        o[k] = s / (k * u[0]);
      }
      return o;
    },
    pow(u, v) { return isConst(v) ? S.powc(u, v[0]) : S.exp(S.mul(v, S.log(u))); },
    /** sin and cos together (hyp = false), or sinh and cosh (hyp = true). */
    sincos(u, hyp) {
      const n = u.length, s = new Array(n), c = new Array(n), g = hyp ? 1 : -1;
      s[0] = hyp ? Math.sinh(u[0]) : Math.sin(u[0]); c[0] = hyp ? Math.cosh(u[0]) : Math.cos(u[0]);
      for (let k = 1; k < n; k++) {
        let a = 0, b = 0;
        for (let j = 1; j <= k; j++) { a += j * u[j] * c[k - j]; b += g * j * u[j] * s[k - j]; }
        s[k] = a / k; c[k] = b / k;
      }
      return [s, c];
    },
    /** t' = u' (1 + g t²): tan for g = 1, tanh for g = -1. Stays finite where sinh/cosh would overflow. */
    ricc(u, t0, g) {
      const n = u.length, t = new Array(n), w = new Array(n); t[0] = t0; w[0] = 1 + g * t0 * t0;
      for (let k = 1; k < n; k++) {
        let s = 0; for (let j = 1; j <= k; j++) s += j * u[j] * w[k - j];
        t[k] = s / k;
        let q = 0; for (let j = 0; j <= k; j++) q += t[j] * t[k - j];
        w[k] = g * q;
      }
      return t;
    },
    /** The series whose value is a0 and whose derivative is u' · m. */
    integ(a0, u, m) {
      const n = u.length, o = new Array(n); o[0] = a0;
      if (n === 1) return o;
      const du = new Array(n - 1); for (let k = 0; k < n - 1; k++) du[k] = (k + 1) * u[k + 1];
      const q = S.mul(du, m.slice(0, n - 1));
      for (let k = 1; k < n; k++) o[k] = q[k - 1] / k;
      return o;
    },
  };

  /** The error function, to about 1e-15: a series whose terms are all positive (so nothing cancels), a continued fraction for |x| ≥ 3. */
  function erf(x) {
    if (!Number.isFinite(x)) return Number.isNaN(x) ? NaN : Math.sign(x);
    const a = Math.abs(x);
    if (a < 3) {                                // e^(−x²)·Σ (2x²)ⁿ·x / (1·3·5·…·(2n+1))
      let term = a, sum = a;
      for (let n = 1; n < 200; n++) { term *= 2 * a * a / (2 * n + 1); sum += term; if (term < 1e-17 * sum) break; }
      return Math.sign(x) * 2 / Math.sqrt(Math.PI) * Math.exp(-a * a) * sum;
    }
    let K = a; for (let k = 60; k >= 1; k--) K = a + (k / 2) / K;     // continued fraction for erfc
    return Math.sign(x) * (1 - Math.exp(-a * a) / (Math.sqrt(Math.PI) * K));
  }

  const one = u => konst(1, u.length);
  const sq = u => S.mul(u, u);
  const withValue = (series, v0) => { const o = series.slice(); o[0] = v0; return o; };
  /** Piecewise-constant result: derivative 0, except exactly on a step, where there is none. */
  const flat = (v, len, onStep) => (onStep && len > 1 ? corner(v, len) : konst(v, len));
  const pick = (a, b, takeA) => {
    if (a[0] === b[0]) return a.map((v, k) => (k === 0 || v === b[k] ? v : NaN));   // a tie: the value is fine, the slope is not
    return takeA ? a : b;
  };
  const oddRoot = (u, p) => (u[0] < 0 ? S.neg(S.powc(S.neg(u), p)) : u[0] === 0 && !isConst(u) ? corner(0, u.length) : S.powc(u, p));

  /** Functions of one or more series. Each entry: [number of arguments allowed, implementation]. */
  const FUNCS = {
    exp: [[1], S.exp],
    expm1: [[1], u => withValue(S.exp(u), Math.expm1(u[0]))],
    log: [[1, 2], (u, b) => (b ? S.div(S.log(u), S.log(b)) : S.log(u))],
    ln: [[1], S.log],
    log10: [[1], u => withValue(S.scale(S.log(u), 1 / Math.LN10), Math.log10(u[0]))],
    log2: [[1], u => withValue(S.scale(S.log(u), 1 / Math.LN2), Math.log2(u[0]))],
    log1p: [[1], u => withValue(S.log(S.add(u, one(u))), Math.log1p(u[0]))],
    sqrt: [[1], u => S.powc(u, 0.5)],
    cbrt: [[1], u => withValue(oddRoot(u, 1 / 3), Math.cbrt(u[0]))],
    nthRoot: [[1, 2], (u, r) => {
      if (!r) return S.powc(u, 0.5);
      if (!isConst(r) || !Number.isInteger(r[0]) || r[0] === 0) throw new Unsupported('nthRoot with a root that is not a whole number');
      return r[0] % 2 ? oddRoot(u, 1 / r[0]) : S.powc(u, 1 / r[0]);
    }],
    square: [[1], sq],
    cube: [[1], u => S.powc(u, 3)],
    pow: [[2], S.pow],
    abs: [[1], u => (u[0] > 0 ? u : u[0] < 0 ? S.neg(u) : u[0] === 0 ? (isConst(u) ? u.slice() : corner(0, u.length)) : u.map(() => NaN))],
    sign: [[1], u => flat(Math.sign(u[0]), u.length, u[0] === 0)],
    floor: [[1], u => flat(Math.floor(u[0]), u.length, Number.isInteger(u[0]) && !isConst(u))],
    ceil: [[1], u => flat(Math.ceil(u[0]), u.length, Number.isInteger(u[0]) && !isConst(u))],
    round: [[1], u => flat(Math.round(u[0]), u.length, Number.isInteger(u[0] + 0.5) && !isConst(u))],
    max: [[2, 3, 4], (...a) => a.reduce((x, y) => pick(x, y, x[0] > y[0]))],
    min: [[2, 3, 4], (...a) => a.reduce((x, y) => pick(x, y, x[0] < y[0]))],
    sin: [[1], u => S.sincos(u, false)[0]],
    cos: [[1], u => S.sincos(u, false)[1]],
    tan: [[1], u => S.ricc(u, Math.tan(u[0]), 1)],
    sec: [[1], u => S.div(one(u), S.sincos(u, false)[1])],
    csc: [[1], u => S.div(one(u), S.sincos(u, false)[0])],
    cot: [[1], u => { const [s, c] = S.sincos(u, false); return S.div(c, s); }],
    sinh: [[1], u => S.sincos(u, true)[0]],
    cosh: [[1], u => S.sincos(u, true)[1]],
    tanh: [[1], u => S.ricc(u, Math.tanh(u[0]), -1)],
    sech: [[1], u => S.div(one(u), S.sincos(u, true)[1])],
    csch: [[1], u => S.div(one(u), S.sincos(u, true)[0])],
    coth: [[1], u => { const [s, c] = S.sincos(u, true); return S.div(c, s); }],
    asin: [[1], u => S.integ(Math.asin(u[0]), u, S.powc(S.sub(one(u), sq(u)), -0.5))],
    acos: [[1], u => S.integ(Math.acos(u[0]), u, S.neg(S.powc(S.sub(one(u), sq(u)), -0.5)))],
    atan: [[1], u => S.integ(Math.atan(u[0]), u, S.div(one(u), S.add(one(u), sq(u))))],
    asinh: [[1], u => S.integ(Math.asinh(u[0]), u, S.powc(S.add(one(u), sq(u)), -0.5))],
    acosh: [[1], u => S.integ(Math.acosh(u[0]), u, S.powc(S.sub(sq(u), one(u)), -0.5))],
    atanh: [[1], u => S.integ(Math.atanh(u[0]), u, S.div(one(u), S.sub(one(u), sq(u))))],
    erf: [[1], u => S.integ(erf(u[0]), u, S.scale(S.exp(S.neg(sq(u))), 2 / Math.sqrt(Math.PI)))],
  };

  const CONSTS = { pi: Math.PI, PI: Math.PI, e: Math.E, E: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, LN2: Math.LN2, LN10: Math.LN10, LOG2E: Math.LOG2E, LOG10E: Math.LOG10E, SQRT2: Math.SQRT2, SQRT1_2: Math.SQRT1_2 };

  const compare = { larger: (a, b) => a > b, smaller: (a, b) => a < b, largerEq: (a, b) => a >= b, smallerEq: (a, b) => a <= b };

  /** Thrown by build() when the tree uses something there is no differentiation rule for here. */
  class Unsupported extends Error { constructor(what) { super('no rule for ' + what); this.what = what; } }

  /** Turn a math.js parse tree into fn(env) → series, where env = { len, x: series, y: series, … }.
      Throws Unsupported if the tree uses a function, operator or symbol this file has no rule for. */
  function build(node, vars) {
    switch (node.type) {
      case 'ConstantNode': {
        const c = node.value;
        if (typeof c !== 'number') throw new Unsupported('a constant that is not a number');
        return env => konst(c, env.len);
      }
      case 'SymbolNode': {
        const name = node.name;
        if (vars.indexOf(name) >= 0) return env => env[name];
        if (Object.prototype.hasOwnProperty.call(CONSTS, name)) { const c = CONSTS[name]; return env => konst(c, env.len); }
        throw new Unsupported('the symbol ' + name);
      }
      case 'ParenthesisNode': return build(node.content, vars);
      case 'OperatorNode': {
        const a = node.args.map(x => build(x, vars)), f = node.fn;
        if (a.length === 2) {
          const [p, q] = a;
          if (f === 'add') return env => S.add(p(env), q(env));
          if (f === 'subtract') return env => S.sub(p(env), q(env));
          if (f === 'multiply') return env => S.mul(p(env), q(env));
          if (f === 'divide') return env => S.div(p(env), q(env));
          if (f === 'pow') return env => S.pow(p(env), q(env));
          if (compare[f]) { const cmp = compare[f]; return env => { const u = p(env), v = q(env); return flat(cmp(u[0], v[0]) ? 1 : 0, env.len, u[0] === v[0]); }; }
        } else if (a.length === 1) {
          const [p] = a;
          if (f === 'unaryMinus') return env => S.neg(p(env));
          if (f === 'unaryPlus') return p;
        } else if (f === 'add' || f === 'multiply') {
          const op = f === 'add' ? S.add : S.mul;
          return env => a.map(g => g(env)).reduce(op);
        }
        throw new Unsupported('the operator ' + node.op);
      }
      case 'FunctionNode': {
        const name = node.fn && node.fn.name, impl = name && Object.prototype.hasOwnProperty.call(FUNCS, name) ? FUNCS[name] : null;
        if (!impl || impl[0].indexOf(node.args.length) < 0) throw new Unsupported((name || 'this function') + '()');
        const a = node.args.map(x => build(x, vars)), g = impl[1];
        if (a.length === 1) { const p = a[0]; return env => g(p(env)); }
        return env => g.apply(null, a.map(h => h(env)));
      }
      case 'ConditionalNode': {
        const c = build(node.condition, vars), t = build(node.trueExpr, vars), e = build(node.falseExpr, vars);
        return env => (c(env)[0] ? t(env) : e(env));
      }
      default: throw new Unsupported(node.type);
    }
  }

  /* ---------- looking for breaks between samples ---------- */

  /** Bisect inside one cell to tell a jump or a pole from a curve that is merely steep.
      g(x) gives a number (possibly infinite) or null where f has no value. */
  function probe(g, a, b, ya, yb, ym) {
    const mag0 = Math.max(Math.abs(ya), Math.abs(yb), Math.abs(ym)), var0 = Math.max(Math.abs(ym - ya), Math.abs(yb - ym));
    for (let rule = 0; rule < 2; rule++) {
      let l = a, r = b, yl = ya, yr = yb, m = (a + b) / 2, y = ym;
      const hist = [];
      for (let k = 0; k < 40; k++) {
        // rule 0 keeps the half where f changes most (finds jumps, and poles that change sign);
        // rule 1 keeps the half next to the larger |f| (finds poles that keep their sign)
        const left = rule === 0 ? Math.abs(y - yl) >= Math.abs(yr - y) : Math.abs(yl) >= Math.abs(yr);
        if (left) { r = m; yr = y; } else { l = m; yl = y; }
        hist.push(Math.max(Math.abs(yl), Math.abs(yr)));
        m = (l + r) / 2;
        if (!(m > l && m < r)) break;
        y = g(m);
        if (y === null) return { kind: 'gap', x: m };
        if (!Number.isFinite(y)) return { kind: 'pole', x: m };
      }
      const mag = hist[hist.length - 1], before = hist[Math.max(0, hist.length - 9)];
      if (mag > 1e3 * (mag0 + 1e-12) && mag > 4 * before) return { kind: 'pole', x: (l + r) / 2 };   // still growing as the bracket shrinks
      const d = Math.abs(yr - yl);
      if (rule === 0 && d > 1e-3 * var0 && d > 1e-9 * (Math.abs(yl) + Math.abs(yr))) return { kind: 'jump', x: (l + r) / 2, left: yl, right: yr };
    }
    return null;
  }

  /** Sample f at n+1 nodes and n midpoints of [x0, x1], and look inside each cell for a break.
      f(x) returns a number (NaN and ±Infinity allowed) or null. In the result ys and ms hold finite numbers or null;
      breaks[i] is null or { kind: 'jump' | 'pole' | 'gap', x } for the cell between node i and node i+1. */
  function scan(f, x0, x1, n) {
    const g = x => { const v = f(x); return v === null || v === undefined || Number.isNaN(v) ? null : v; };
    const h = (x1 - x0) / n, xs = new Array(n + 1), ys = new Array(n + 1), ms = new Array(n), breaks = new Array(n).fill(null);
    const count = { pole: 0, jump: 0, gap: 0, infinite: 0, defined: 0 };
    const fin = v => { if (v === null) return null; if (!Number.isFinite(v)) { count.infinite++; return null; } count.defined++; return v; };
    for (let i = 0; i <= n; i++) { xs[i] = i === n ? x1 : x0 + i * h; ys[i] = fin(g(xs[i])); }
    for (let i = 0; i < n; i++) {
      const xm = (xs[i] + xs[i + 1]) / 2, a = ys[i], b = ys[i + 1], raw = g(xm), m = ms[i] = fin(raw);
      if (a === null || b === null) continue;                       // the missing node is itself the break
      if (m === null) { breaks[i] = { kind: raw === null ? 'gap' : 'pole', x: xm }; count[breaks[i].kind]++; continue; }
      if (Math.abs(m - (a + b) / 2) <= 0.25 * Math.abs(b - a) + 1e-7 * (1 + Math.abs(a) + Math.abs(b))) continue;   // the midpoint sits where a smooth curve would put it
      const br = probe(g, xs[i], xs[i + 1], a, b, m);
      if (br) { breaks[i] = br; count[br.kind]++; }
    }
    // a pole can sit (to rounding) right on a node, where f is huge but finite: f a millionth of a cell away is far smaller there
    for (let i = 1; i < n; i++) {
      const y = ys[i]; if (y === null) continue;
      const near = Math.max(Math.abs(ys[i - 1] ?? 0), Math.abs(ys[i + 1] ?? 0), Math.abs(ms[i - 1] ?? 0), Math.abs(ms[i] ?? 0));
      if (!(Math.abs(y) > 1e6 * (near + 1e-300))) continue;
      const l = g(xs[i] - 1e-6 * h), r = g(xs[i] + 1e-6 * h);
      if (l !== null && r !== null && Math.abs(l) < Math.abs(y) / 10 && Math.abs(r) < Math.abs(y) / 10) { ys[i] = null; count.defined--; count.pole++; }
    }
    return { x0, x1, n, h, xs, ys, ms, breaks, count, blowsUp: count.pole + count.infinite > 0 };
  }

  /* ---------- integrals ---------- */
  const simpson = (a, b, fa, fm, fb) => (b - a) / 6 * (fa + 4 * fm + fb);
  const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  /** Adaptive Simpson on one piece: halve it until the two halves agree with the whole (so a steep stretch gets more strips).
      null if f has no finite value somewhere inside. */
  function adapt(f, a, b, fa, fm, fb, whole, tol, depth) {
    const m = (a + b) / 2, lm = finite(f((a + m) / 2)), rm = finite(f((m + b) / 2));
    if (lm === null || rm === null) return null;
    const left = simpson(a, m, fa, lm, fm), right = simpson(m, b, fm, rm, fb), both = left + right;
    if (depth <= 0 || Math.abs(both - whole) <= 15 * tol) return both + (both - whole) / 15;
    const L = adapt(f, a, m, fa, lm, fm, left, tol / 2, depth - 1);
    if (L === null) return null;
    const R = adapt(f, m, b, fm, rm, fb, right, tol / 2, depth - 1);
    return R === null ? null : L + R;
  }
  function piece(f, a, b, fa, fm, fb) {
    const whole = simpson(a, b, fa, fm, fb);
    return adapt(f, a, b, fa, fm, fb, whole, 1e-11 * (b - a) * (Math.abs(fa) + Math.abs(fm) + Math.abs(fb) + 1e-300), 18);
  }

  /** A removable hole: f has no value at x itself (0/0 and the like, not ±∞), but just beside it f is finite and the
      two sides agree (one side at the end of a range). Returns the limit there, or null. A single missing point does not
      change an integral, so the integral steps over it with this value. */
  function hole(f, x, h, x0, x1) {
    const v = f(x);
    if (v !== null && v !== undefined && !Number.isNaN(v)) return null;          // a real value, or ±∞ (a pole): not a hole
    const d = 1e-7 * h, at = t => finite(f(t)), agree = (p, q) => p !== null && q !== null && Math.abs(p - q) <= 1e-5 * (1 + Math.abs(p));
    const l1 = x - d > x0 - 1e-12 * h ? at(x - d) : null, r1 = x + d < x1 + 1e-12 * h ? at(x + d) : null;
    if (l1 !== null && r1 !== null) return agree(l1, r1) ? (l1 + r1) / 2 : null;
    if (r1 !== null && x - d <= x0) { const r2 = at(x + 2 * d); return agree(r1, r2) ? 2 * r1 - r2 : null; }
    if (l1 !== null && x + d >= x1) { const l2 = at(x - 2 * d); return agree(l1, l2) ? 2 * l1 - l2 : null; }
    return null;
  }

  /** Integral of f over cell i of a scan by Simpson's rule, split at a jump. { ok, value } or { ok: false, x } where f cannot be integrated. */
  function cellIntegral(f, sc, i) {
    const xa = sc.xs[i], xb = sc.xs[i + 1], xm = (xa + xb) / 2;
    let a = sc.ys[i], b = sc.ys[i + 1], m = sc.ms[i], br = sc.breaks[i];
    if (a === null) a = hole(f, xa, sc.h, sc.x0, sc.x1);
    if (b === null) b = hole(f, xb, sc.h, sc.x0, sc.x1);
    if (m === null && (!br || br.kind === 'gap')) { m = hole(f, xm, sc.h, sc.x0, sc.x1); if (m !== null) br = null; }
    if (a === null) return { ok: false, x: xa };
    if (b === null) return { ok: false, x: xb };
    if (m === null) return { ok: false, x: br ? br.x : (xa + xb) / 2 };
    let v;
    if (!br) v = piece(f, xa, xb, a, m, b);
    else if (br.kind !== 'jump') return { ok: false, x: br.x };
    else {
      const m1 = finite(f((xa + br.x) / 2)), m2 = finite(f((br.x + xb) / 2));
      if (m1 === null || m2 === null) return { ok: false, x: br.x };
      const p1 = piece(f, xa, br.x, a, m1, br.left), p2 = piece(f, br.x, xb, br.right, m2, b);
      v = p1 === null || p2 === null ? null : p1 + p2;
    }
    return v === null ? { ok: false, x: (xa + xb) / 2 } : { ok: true, value: v };
  }

  /** Integral of f from a to b (a < b) by Simpson's rule on n strips. { ok: true, value, scan } or { ok: false, x, scan }. */
  function integrate(f, a, b, n = 512) {
    const sc = scan(f, a, b, n);
    let sum = 0;
    for (let i = 0; i < n; i++) { const c = cellIntegral(f, sc, i); if (!c.ok) return { ok: false, x: c.x, scan: sc }; sum += c.value; }
    return { ok: true, value: sum, scan: sc };
  }

  /** F(x) = integral of f from a to x, at every node of a scan. null beyond the first place f cannot be integrated across.
      Returns { F, stops: [x or null, x or null] }: where it had to stop on the left and on the right. */
  function running(f, sc, a) {
    const n = sc.n, F = new Array(n + 1).fill(null), stops = [null, null];
    let lo = -1, hi = -1;
    const edge = (from, to) => (from === to ? { ok: true, value: 0 } : integrate(f, from, to, 64));
    if (a <= sc.x0) { const r = edge(a, sc.x0); if (!r.ok) return { F, stops: [r.x, r.x] }; F[0] = r.value; lo = hi = 0; }
    else if (a >= sc.x1) { const r = edge(sc.x1, a); if (!r.ok) return { F, stops: [r.x, r.x] }; F[n] = -r.value; lo = hi = n; }
    else {
      let j = Math.min(n - 1, Math.max(0, Math.floor((a - sc.x0) / sc.h)));
      while (j > 0 && sc.xs[j] > a) j--;
      while (j < n - 1 && sc.xs[j + 1] < a) j++;
      if (a === sc.xs[j]) { F[j] = 0; lo = hi = j; }
      else if (a === sc.xs[j + 1]) { F[j + 1] = 0; lo = hi = j + 1; }
      else {
        const L = edge(sc.xs[j], a), R = edge(a, sc.xs[j + 1]);
        if (L.ok) { F[j] = -L.value; lo = hi = j; } else stops[0] = L.x;
        if (R.ok) { F[j + 1] = R.value; hi = j + 1; if (lo < 0) lo = j + 1; } else stops[1] = R.x;
        if (lo < 0) return { F, stops };
      }
    }
    if (stops[1] === null) for (let i = hi; i < n; i++) { const c = cellIntegral(f, sc, i); if (!c.ok) { stops[1] = c.x; break; } F[i + 1] = F[i] + c.value; }
    if (stops[0] === null) for (let i = lo - 1; i >= 0; i--) { const c = cellIntegral(f, sc, i); if (!c.ok) { stops[0] = c.x; break; } F[i] = F[i + 1] - c.value; }
    return { F, stops };
  }

  /* ---------- Taylor polynomials ---------- */
  /** P(x) = c0 + c1 (x-a) + c2 (x-a)² + … by Horner's rule. */
  function horner(c, a, x) { let s = 0; const t = x - a; for (let k = c.length - 1; k >= 0; k--) s = s * t + c[k]; return s; }

  /** v as a fraction p/q with a small denominator, if it is one to within rounding; otherwise null. */
  function asFraction(v, maxDen = 10000) {
    if (!Number.isFinite(v)) return null;
    if (v === 0) return { p: 0, q: 1 };
    const sign = v < 0 ? -1 : 1, a = Math.abs(v), tol = 1e-12 * a;
    let p0 = 0, q0 = 1, p1 = 1, q1 = 0, x = a;
    for (let i = 0; i < 40; i++) {
      const t = Math.floor(x), p = t * p1 + p0, q = t * q1 + q0;
      // a small denominator, or one over a whole number (1/3628800 is 1/10!)
      if (q > maxDen && !(p === 1 && q <= 5e7)) return null;
      if (Math.abs(a - p / q) <= tol) return { p: sign * p, q };
      const frac = x - t; if (frac < 1e-15) return null;
      p0 = p1; q0 = q1; p1 = p; q1 = q; x = 1 / frac;
    }
    return null;
  }

  root.FACalc = { S, seed, konst, erf, build, Unsupported, FUNCS, CONSTS, scan, probe, integrate, running, cellIntegral, hole, simpson, horner, asFraction };
})(typeof window !== 'undefined' ? window : globalThis);
