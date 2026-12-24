/* Parallel axes: a small expression engine. No dependencies.
   It reads a formula in x, evaluates it, differentiates it by the rules of calculus,
   tidies the result and prints it. Used for the built-in functions and for the custom box alike,
   so there is one code path to check. Works in the page (window.ExpressionParser) and in node. */
(function (root) {
  'use strict';

  /* ---------- what the language knows ---------- */
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2,
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, sign: Math.sign,
    floor: Math.floor, ceil: Math.ceil, round: Math.round,
  };
  const ALIAS = { log: 'ln', arcsin: 'asin', arccos: 'acos', arctan: 'atan', sgn: 'sign' };
  const CONSTS = { pi: Math.PI, e: Math.E };
  // longest first, so "exp" is read before "e" and "sinh" before "sin"
  const NAMES = [...Object.keys(FUNCS), ...Object.keys(ALIAS), ...Object.keys(CONSTS), 'x'].sort((a, b) => b.length - a.length);

  /* ---------- nodes ---------- */
  const num = v => ({ t: 'num', v });
  const X = { t: 'var' };
  const neg = a => ({ t: 'neg', a });
  const bin = t => (a, b) => ({ t, a, b });
  const add = bin('add'), sub = bin('sub'), mul = bin('mul'), div = bin('div'), pow = bin('pow');
  const fn = (name, a) => ({ t: 'fn', name, a });
  const hasX = n => n.t === 'var' || (n.t !== 'num' && n.t !== 'const' && (hasX(n.a) || (n.b ? hasX(n.b) : false)));
  const key = n => JSON.stringify(n);

  /* ---------- reading ---------- */
  class FormulaError extends Error {}
  const bad = msg => new FormulaError(msg);

  function tokenize(src) {
    const s = src
      .replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=/i, '')        // "y = x^2" is fine: only the right-hand side is used
      .replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/')
      .replace(/\*\*/g, '^').replace(/²/g, '^2').replace(/³/g, '^3').replace(/π/g, ' pi ');
    const out = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
      if (m) { out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if (c === '√') { out.push({ t: 'name', v: 'sqrt', bare: true }); i++; continue; }   // the root sign may be used without brackets
      const lg = /^log(10|2)(?=\s*\()/i.exec(s.slice(i));
      if (lg) { out.push({ t: 'name', v: 'log' + lg[1] }); i += lg[0].length; continue; }
      if (/[A-Za-z]/.test(c)) {
        // a run of letters is split into names it knows, longest first: "xsin" is x times sin, "pix" is pi times x
        const run = /^[A-Za-z]+/.exec(s.slice(i))[0];
        let rest = run.toLowerCase();
        while (rest) {
          const name = NAMES.find(n => rest.startsWith(n));
          if (!name) throw bad(`I do not know "${rest}". Use x for the variable, and functions such as sin(x), sqrt(x), exp(x), ln(x).`);
          out.push({ t: 'name', v: ALIAS[name] || name });
          rest = rest.slice(name.length);
        }
        i += run.length;
        continue;
      }
      if ('+-*/^()|'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
      throw bad(c === '=' ? 'Type only the right-hand side, for example x^2 + 1.' : `I cannot read "${c}". A formula uses x, numbers, + - * / ^ and brackets.`);
    }
    return out;
  }

  /** Text to a tree. Usual rules: ^ before * and /, those before + and -; 2x and 2sin(x) mean multiplication; -x^2 is -(x^2). */
  function parseTree(src) {
    if (!src || !src.trim()) throw bad('Type a formula in x, for example x^2 + sin(x).');
    const toks = tokenize(src);
    if (!toks.length) throw bad('Type a formula in x, for example x^2 + sin(x).');
    let p = 0, bars = 0;
    const peek = () => toks[p];
    const isOp = v => p < toks.length && toks[p].t === 'op' && toks[p].v === v;
    const startsFactor = () => { const t = peek(); return !!t && (t.t === 'num' || t.t === 'name' || (t.t === 'op' && (t.v === '(' || (t.v === '|' && bars === 0)))); };

    function expr() {
      let a = term();
      while (isOp('+') || isOp('-')) { const o = toks[p++].v; const b = term(); a = o === '+' ? add(a, b) : sub(a, b); }
      return a;
    }
    function term() {
      let a = unary();
      for (;;) {
        if (isOp('*') || isOp('/')) { const o = toks[p++].v; const b = unary(); a = o === '*' ? mul(a, b) : div(a, b); }
        else if (peek() && peek().t === 'num') throw bad('Two numbers in a row: write the operation between them, such as 3*2 or 3.2.');
        else if (startsFactor()) a = mul(a, power());     // 2x, 2sin(x), (x + 1)(x - 1); never two bare numbers
        else return a;
      }
    }
    function unary() {
      if (isOp('-')) { p++; return neg(unary()); }
      if (isOp('+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const base = primary();
      if (isOp('^')) { p++; return pow(base, unary()); }   // right to left: x^2^3 is x^(2^3)
      return base;
    }
    function primary() {
      const t = toks[p++];
      if (!t) throw bad('The formula stops too soon.');
      if (t.t === 'num') return num(t.v);
      if (t.t === 'name') {
        if (t.v === 'x') return X;
        if (t.v in CONSTS) return { t: 'const', name: t.v };
        if (isOp('(')) { p++; const a = expr(); if (!isOp(')')) throw bad('A bracket is not closed.'); p++; return fn(t.v, a); }
        if (t.bare && startsFactor()) return fn(t.v, primary());
        throw bad(`Put brackets after ${t.v}, like ${t.v}(x).`);
      }
      if (t.v === '(') { const a = expr(); if (!isOp(')')) throw bad('A bracket is not closed.'); p++; return a; }
      if (t.v === '|') { bars++; const a = expr(); if (!isOp('|')) throw bad('A | bar is not closed.'); p++; bars--; return fn('abs', a); }
      if (t.v === ')') throw bad('There is a ")" with no "(" before it.');
      throw bad(`I did not expect "${t.v}" there.`);
    }

    const tree = expr();
    if (p < toks.length) {
      const t = toks[p];
      throw bad(t.v === ')' ? 'There is a ")" with no "(" before it.' : `I did not expect "${t.v}" there.`);
    }
    return tree;
  }

  /* ---------- evaluating ---------- */
  // Real numbers only. Anything that is not a finite real (1/0, ln(0), sqrt(-1), a number too large) is "no value": NaN.
  const fin = v => (v - v === 0 ? v : NaN);
  function compileNode(n) {
    switch (n.t) {
      case 'num': { const v = n.v; return () => v; }
      case 'var': return x => x;
      case 'const': { const v = CONSTS[n.name]; return () => v; }
      case 'neg': { const a = compileNode(n.a); return x => -a(x); }
      case 'add': { const a = compileNode(n.a), b = compileNode(n.b); return x => a(x) + b(x); }
      case 'sub': { const a = compileNode(n.a), b = compileNode(n.b); return x => a(x) - b(x); }
      case 'mul': { const a = compileNode(n.a), b = compileNode(n.b); return x => a(x) * b(x); }
      case 'div': { const a = compileNode(n.a), b = compileNode(n.b); return x => { const d = b(x); return d === 0 ? NaN : fin(a(x) / d); }; }
      case 'pow': { const a = compileNode(n.a), b = compileNode(n.b); return x => { const u = a(x), v = b(x); return (u !== u || v !== v) ? NaN : fin(Math.pow(u, v)); }; }
      case 'fn': { const f = FUNCS[n.name], a = compileNode(n.a); return x => fin(f(a(x))); }
    }
    throw new Error('unknown node ' + n.t);
  }
  /** A tree to a function x -> number, NaN where the formula has no real value. */
  function compile(n) { const g = compileNode(n); return x => fin(g(x)); }

  /* ---------- differentiating ---------- */
  function d(n) {
    switch (n.t) {
      case 'num': case 'const': return num(0);
      case 'var': return num(1);
      case 'neg': return neg(d(n.a));
      case 'add': return add(d(n.a), d(n.b));
      case 'sub': return sub(d(n.a), d(n.b));
      case 'mul':                                                        // (uv)' = u'v + uv'
        if (!hasX(n.a)) return mul(n.a, d(n.b));
        if (!hasX(n.b)) return mul(d(n.a), n.b);
        return add(mul(d(n.a), n.b), mul(n.a, d(n.b)));
      case 'div':                                                        // (u/v)' = (u'v - uv') / v^2
        if (!hasX(n.b)) return div(d(n.a), n.b);
        if (!hasX(n.a)) return neg(div(mul(n.a, d(n.b)), pow(n.b, num(2))));
        return div(sub(mul(d(n.a), n.b), mul(n.a, d(n.b))), pow(n.b, num(2)));
      case 'pow':
        if (!hasX(n.b)) return mul(mul(n.b, pow(n.a, sub(n.b, num(1)))), d(n.a));       // (u^c)' = c u^(c-1) u'
        if (!hasX(n.a)) return mul(mul(n, fn('ln', n.a)), d(n.b));                         // (c^v)' = c^v ln(c) v'
        return mul(n, add(mul(d(n.b), fn('ln', n.a)), div(mul(n.b, d(n.a)), n.a)));         // (u^v)' = u^v (v' ln u + v u'/u)
      case 'fn': {
        const u = n.a, du = d(u), one = num(1), two = num(2);
        switch (n.name) {
          case 'sin': return mul(fn('cos', u), du);
          case 'cos': return neg(mul(fn('sin', u), du));
          case 'tan': return div(du, pow(fn('cos', u), two));
          case 'asin': return div(du, fn('sqrt', sub(one, pow(u, two))));
          case 'acos': return neg(div(du, fn('sqrt', sub(one, pow(u, two)))));
          case 'atan': return div(du, add(one, pow(u, two)));
          case 'sinh': return mul(fn('cosh', u), du);
          case 'cosh': return mul(fn('sinh', u), du);
          case 'tanh': return div(du, pow(fn('cosh', u), two));
          case 'exp': return mul(n, du);
          case 'ln': return div(du, u);
          case 'log10': return div(du, mul(u, fn('ln', num(10))));
          case 'log2': return div(du, mul(u, fn('ln', two)));
          case 'sqrt': return div(du, mul(two, n));
          case 'cbrt': return div(du, mul(num(3), pow(n, two)));
          case 'abs': return mul(div(u, n), du);                       // u/|u|: +1 or -1, and no value at the corner
          default: return num(0);                                       // sign, floor, ceil, round: flat between their jumps
        }
      }
    }
    throw new Error('unknown node ' + n.t);
  }

  /* ---------- tidying ----------
     A product is kept as: a number on top, a number underneath, and factors each with a whole or decimal power
     (negative powers go underneath). A sum is kept as terms with a number in front; equal terms are added up.
     Nothing is expanded. Tidying may fill in a single missing point (x/x becomes 1); the page only shows a
     derivative where the function itself has a value, so that never shows. */
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a; };
  let numberFirst = true;      // tidy() turns this off: "y = -2x + 1" keeps the order of its sliders

  function simp(n) {
    switch (n.t) {
      case 'num': case 'var': case 'const': return n;
      case 'add': case 'sub': return buildSum(sumTerms(n, false));
      case 'neg': case 'mul': case 'div': return buildProduct(productParts(n, false));
      case 'pow': return simpPow(simp(n.a), simp(n.b));
      case 'fn': return simpFn(n.name, simp(n.a));
    }
    throw new Error('unknown node ' + n.t);
  }

  function simpPow(a, b) {
    if (b.t === 'num') {
      if (b.v === 0) return num(1);
      if (b.v === 1) return a;
      if (a.t === 'num') { const v = Math.pow(a.v, b.v); if (Number.isFinite(v)) return num(v); }
      if (a.t === 'pow' && a.b.t === 'num' && Number.isInteger(a.b.v) && Number.isInteger(b.v)) return simpPow(a.a, num(a.b.v * b.v));
    }
    if (a.t === 'num' && a.v === 1) return num(1);
    return pow(a, b);
  }
  function simpFn(name, a) {
    if (name === 'ln' && a.t === 'const' && a.name === 'e') return num(1);
    if (a.t === 'num') {
      if (a.v === 0 && ['sin', 'tan', 'asin', 'atan', 'sinh', 'tanh', 'sqrt', 'cbrt', 'abs', 'sign'].includes(name)) return num(0);
      if (a.v === 0 && ['cos', 'cosh', 'exp'].includes(name)) return num(1);
      if (a.v === 1 && ['ln', 'log10', 'log2'].includes(name)) return num(0);
      if (['abs', 'sign', 'floor', 'ceil', 'round'].includes(name)) return num(FUNCS[name](a.v));
    }
    return fn(name, a);
  }

  /** A product as { top, under, fs: Map(key -> { base, e }), dead }. `done` means the tree is already tidy. */
  function productParts(n, done, into, sign) {
    const P = into || { top: 1, under: 1, fs: new Map(), dead: false };
    const e = sign || 1;                                   // +1: on top, -1: underneath
    const put = (base, pw) => { const k = key(base), f = P.fs.get(k); if (f) f.e += pw; else P.fs.set(k, { base, e: pw }); };
    switch (n.t) {
      case 'num': if (e > 0) P.top *= n.v; else if (n.v === 0) P.dead = true; else P.under *= n.v; return P;
      case 'neg': P.top = -P.top; return productParts(n.a, done, P, e);
      case 'mul': productParts(n.a, done, P, e); return productParts(n.b, done, P, e);
      case 'div': productParts(n.a, done, P, e); return productParts(n.b, done, P, -e);
    }
    const s = done ? n : simp(n);
    if (s.t === 'num' || s.t === 'neg' || s.t === 'mul' || s.t === 'div') return productParts(s, true, P, e);
    if (s.t === 'pow' && s.b.t === 'num') put(s.a, e * s.b.v); else put(s, e);
    return P;
  }
  const RANK = { var: 0, const: 0, pow: 1, fn: 2, add: 3, sub: 3 };
  function chain(c, fs) {                                   // c * f1 * f2 ..., simple factors first
    const sorted = fs.map((f, i) => [f, i]).sort((p, q) => ((RANK[p[0].t] ?? 1) - (RANK[q[0].t] ?? 1)) || (p[1] - q[1])).map(p => p[0]);
    let out = c === 1 && sorted.length ? null : num(c);
    for (const f of sorted) out = out ? mul(out, f) : f;
    return out;
  }
  function buildProduct(P) {
    if (P.dead) return div(num(P.top), num(0));            // a division by the number 0: left alone, it has no value anywhere
    if (P.top === 0) return num(0);
    let top = Math.abs(P.top), under = Math.abs(P.under);
    const minus = (P.top < 0) !== (P.under < 0);
    if (Number.isInteger(top) && Number.isInteger(under)) { const g = gcd(top, under) || 1; top /= g; under /= g; }
    else { top = top / under; under = 1; }
    const up = [], down = [];
    for (const { base, e } of P.fs.values()) {
      if (e === 0) continue;
      const a = Math.abs(e), f = a === 1 ? base : pow(base, num(a));
      (e > 0 ? up : down).push(f);
    }
    let out;
    if (!down.length && under === 1) out = chain(top, up);
    else out = div(chain(top, up), chain(under, down));     // whole numbers stay a fraction: 1/3, not 0.333
    return minus ? (out.t === 'num' ? num(-out.v) : neg(out)) : out;
  }

  /** A sum as a list of { c, body } (body null for a plain number). */
  function sumTerms(n, done, into, sign) {
    const T = into || [];
    const s = sign || 1;
    switch (n.t) {
      case 'add': sumTerms(n.a, done, T, s); return sumTerms(n.b, done, T, s);
      case 'sub': sumTerms(n.a, done, T, s); return sumTerms(n.b, done, T, -s);
      case 'neg': if (!done || n.a.t === 'add' || n.a.t === 'sub') return sumTerms(n.a, done, T, -s);
    }
    let t = done ? n : simp(n);
    if (!done && (t.t === 'add' || t.t === 'sub')) return sumTerms(t, true, T, s);
    let c = s;
    if (t.t === 'neg') { c = -c; t = t.a; }
    if (t.t === 'num') { T.push({ c: c * t.v, under: 1, body: null }); return T; }
    if (t.t === 'div' && t.a.t === 'num' && t.b.t === 'num' && t.b.v !== 0) { T.push({ c: c * t.a.v, under: t.b.v, body: null }); return T; }   // a fraction such as 1/3
    if (t.t === 'mul') {                                    // a tidy product keeps its number at the far left: lift it out
      const spine = [];
      let m = t;
      while (m.t === 'mul') { spine.push(m); m = m.a; }
      if (m.t === 'num') { c *= m.v; t = spine.reverse().reduce((acc, node) => (acc ? mul(acc, node.b) : node.b), null); }
    }
    T.push({ c, body: t });
    return T;
  }
  function buildSum(T) {
    const merged = [];
    let top = 0, under = 1;                                 // the plain numbers, added up as one fraction top/under
    for (const t of T) {
      if (!t.body) { top = top * t.under + t.c * under; under *= t.under; continue; }
      const k = key(t.body), m = merged.find(q => q.k === k);
      if (m) m.c += t.c; else merged.push({ k, c: t.c, body: t.body });
    }
    const parts = merged.filter(m => m.c !== 0).map(m => ({ c: m.c, node: Math.abs(m.c) === 1 ? m.body : buildProduct(productParts(mul(num(Math.abs(m.c)), m.body), true)) }));
    if (top !== 0) {
      const constant = buildProduct({ top: Math.abs(top), under: Math.abs(under), fs: new Map(), dead: false });
      const minus = (top < 0) !== (under < 0);
      // "1 - x^2" reads better than "-x^2 + 1": the number goes first when every other term is taken away
      if (numberFirst && !minus && parts.length && parts.every(q => q.c < 0)) parts.unshift({ c: 1, node: constant }); else parts.push({ c: minus ? -1 : 1, node: constant });
    }
    if (!parts.length) return num(0);
    let out = parts[0].c < 0 ? (parts[0].node.t === 'num' ? num(-parts[0].node.v) : neg(parts[0].node)) : parts[0].node;
    for (let i = 1; i < parts.length; i++) out = parts[i].c < 0 ? sub(out, parts[i].node) : add(out, parts[i].node);
    return out;
  }

  /* ---------- printing ---------- */
  const LEVEL = { add: 1, sub: 1, neg: 2, mul: 3, div: 3, pow: 5 };
  const level = n => (n.t === 'num' && n.v < 0 ? 2 : (LEVEL[n.t] || 6));
  const SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  function numText(v) {
    const a = Math.abs(v);
    let s = Number.isInteger(a) && a < 1e15 ? String(a) : String(Number(a.toPrecision(6)));
    if (s.includes('e')) { const [m, ex] = s.split('e'); s = m + '·10^' + ex.replace('+', '').replace('-', '−'); }
    return (v < 0 ? '−' : '') + s;
  }
  /** A tree as people write it. html: powers become <sup>; otherwise plain text with ^. */
  function show(n, html) {
    const wrap = (m, yes) => (yes ? '(' + show(m, html) + ')' : show(m, html));
    const sup = m => {
      if (html) return '<sup>' + show(m, html) + '</sup>';
      if (m.t === 'num' && Number.isInteger(m.v) && m.v >= 0) return String(m.v).split('').map(c => SUP[c]).join('');
      return '^' + wrap(m, level(m) < 6);
    };
    switch (n.t) {
      case 'num': return numText(n.v);
      case 'var': return 'x';
      case 'const': return n.name === 'pi' ? 'π' : 'e';
      case 'neg': return '−' + wrap(n.a, level(n.a) <= 2);
      case 'add': return show(n.a, html) + ' + ' + wrap(n.b, level(n.b) === 2);
      case 'sub': return show(n.a, html) + ' − ' + wrap(n.b, level(n.b) <= 2);
      case 'mul': {
        const L = wrap(n.a, level(n.a) < 3), R = wrap(n.b, level(n.b) < 3);
        // 2x, 2sin(x), 2(x + 1): no dot between a plain number and something that starts with a letter or a bracket
        const head = n.b.t === 'pow' ? n.b.a : n.b;
        const startsWithLetter = level(n.b) < 3 || head.t === 'var' || head.t === 'const' || head.t === 'fn' || (n.b.t === 'pow' && level(head) < 6);
        return L + (n.a.t === 'num' && n.a.v >= 0 && startsWithLetter ? '' : '·') + R;
      }
      case 'div': return wrap(n.a, level(n.a) < 3) + '/' + wrap(n.b, level(n.b) <= 3);
      case 'pow': return wrap(n.a, level(n.a) < 6 || (n.a.t === 'fn' && ['exp', 'sqrt', 'cbrt'].includes(n.a.name))) + sup(n.b);
      case 'fn': {
        const simple = n.a.t === 'var' || n.a.t === 'const' || (n.a.t === 'num' && n.a.v >= 0);
        if (n.name === 'sqrt') return '√' + wrap(n.a, !simple);
        if (n.name === 'cbrt') return '∛' + wrap(n.a, !simple);
        if (n.name === 'abs') return '|' + show(n.a, html) + '|';
        if (n.name === 'exp') return 'e' + sup(n.a);
        return n.name + '(' + show(n.a, html) + ')';
      }
    }
    throw new Error('unknown node ' + n.t);
  }

  /* ---------- the public face ---------- */
  /** parse('x^2 + sin(x)') -> { ok: true, node, f, html, text }  or  { ok: false, error } with the error in plain words. */
  function parse(src) {
    try {
      const node = parseTree(String(src == null ? '' : src));
      return { ok: true, node, f: compile(node), html: show(node, true), text: show(node, false) };
    } catch (e) {
      if (e instanceof FormulaError) return { ok: false, error: e.message };
      throw e;
    }
  }
  /** The derivative of a tree, tidied: { node, f, html, text }. */
  function derivative(node) {
    const dn = simp(d(node));
    return { node: dn, f: compile(dn), html: show(dn, true), text: show(dn, false) };
  }
  /** A tree tidied for showing (the built-in formulas with their sliders filled in): { node, html, text }. */
  function tidy(node) {
    numberFirst = false;
    try { const s = simp(node); return { node: s, html: show(s, true), text: show(s, false) }; }
    finally { numberFirst = true; }
  }

  const api = { parse, derivative, tidy, compile, names: () => Object.keys(FUNCS) };
  root.ExpressionParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
