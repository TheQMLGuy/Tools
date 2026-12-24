/* Operators as matrices: the mathematics.
   Every operator here builds the same thing: a matrix, a vector, sometimes a constant column, and the
   product worked out row by row. The page draws that product and nothing else, so what is on screen is
   what was computed. There is no DOM in this file, so it also loads under node for checking. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- numbers and bits

  /** A number as the page shows it: a real minus sign, no "-0", no trailing zeros, no NaN. */
  function fmt(x, digits) {
    if (digits === undefined) digits = 4;
    if (typeof x !== 'number' || Number.isNaN(x)) return 'no value';
    if (x === Infinity) return '∞';
    if (x === -Infinity) return '−∞';
    if (x === 0) return '0';
    const a = Math.abs(x);
    let s;
    if (a >= 1e10 || a < 1e-4) {
      s = x.toExponential(3).replace(/\.?0+e/, 'e').replace('e+', 'e');
    } else {
      s = x.toFixed(digits);
      if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
      if (s === '-0') s = '0';
    }
    return s.replace(/-/g, '−');
  }

  /** Bits of a whole number 0 <= n < 2^w, lowest bit first. */
  function bitsOf(n, w) {
    const bits = [];
    for (let i = 0; i < w; i++) bits.push(Math.floor(n / Math.pow(2, i)) % 2);
    return bits;
  }

  /** The whole number whose bits (lowest first) these are. */
  function fromBits(bits) {
    let n = 0;
    for (let i = 0; i < bits.length; i++) if (bits[i]) n += Math.pow(2, i);
    return n;
  }

  /** A whole number as a binary string, highest bit first, in groups of four. */
  function bin(n, w) {
    const bits = bitsOf(n, w).reverse();
    let s = '';
    for (let i = 0; i < bits.length; i++) {
      if (i > 0 && (bits.length - i) % 4 === 0) s += ' ';
      s += bits[i];
    }
    return s;
  }

  /** Whatever was typed, as a w-bit pattern. Says what it did when it had to change the number. */
  function toWord(raw, w, name) {
    const notes = [];
    const size = Math.pow(2, w);
    let v = raw;
    if (!Number.isInteger(v)) {
      const t = Math.trunc(v);
      notes.push(name + ' = ' + fmt(v) + ' is not a whole number, and bits only spell whole numbers: using ' + fmt(t) + '.');
      v = t;
    }
    if (v < 0) {
      const m = ((v % size) + size) % size;
      notes.push(name + ' = ' + fmt(v) + ' is negative. As a ' + w + '-bit pattern (two’s complement) it is ' + m + '.');
      v = m;
    } else if (v >= size) {
      const m = v % size;
      notes.push(name + ' = ' + fmt(v) + ' does not fit in ' + w + ' bits: using ' + fmt(v) + ' mod ' + size + ' = ' + m + '.');
      v = m;
    }
    return { value: v, notes: notes };
  }

  /** A shift distance: a whole number from 0 to the width. */
  function toShift(raw, w) {
    const notes = [];
    let v = raw;
    if (!Number.isInteger(v)) {
      const t = Math.trunc(v);
      notes.push('A shift moves bits a whole number of places: using ' + fmt(t) + ' instead of ' + fmt(v) + '.');
      v = t;
    }
    if (v < 0) {
      notes.push('A shift distance cannot be negative: using 0. To go the other way, use the other shift.');
      v = 0;
    } else if (v > w) {
      notes.push('Shifting ' + w + ' bits by ' + fmt(v) + ' places empties the word, exactly as shifting by ' + w + ' does: using ' + w + '.');
      v = w;
    }
    return { value: v, notes: notes };
  }

  /** One bit. Any whole number counts as its remainder mod 2. */
  function toBit(raw, name) {
    const notes = [];
    let v = raw;
    if (!Number.isInteger(v)) {
      const t = Math.trunc(v);
      notes.push(name + ' = ' + fmt(v) + ' is not a whole number: using ' + fmt(t) + '.');
      v = t;
    }
    if (v !== 0 && v !== 1) {
      const m = ((v % 2) + 2) % 2;
      notes.push(name + ' = ' + fmt(v) + ' is not a bit. Bits count mod 2, so it stands for ' + m + '.');
      v = m;
    }
    return { value: v, notes: notes };
  }

  /** cos and sin of an angle in degrees, with floating-point dust (cos 90° = 6e-17) rounded away. */
  function trig(deg) {
    const rad = deg * Math.PI / 180;
    const snap = function (v) { return Math.round(v * 1e12) / 1e12 + 0; };
    return { cos: snap(Math.cos(rad)), sin: snap(Math.sin(rad)) };
  }

  const sub = function (base, i) { return base + '<sub>' + i + '</sub>'; };
  const pair = function (x, y) { return '(' + fmt(x) + ', ' + fmt(y) + ')'; };
  const plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };

  // ---------------------------------------------------------------- the product, the same for every operator

  /** Work out matrix x vector (+ constant) one row at a time. Over GF(2) each sum is taken mod 2. */
  function finish(m) {
    m.raw = [];
    m.result = [];
    for (let i = 0; i < m.matrix.length; i++) {
      let s = 0;
      for (let j = 0; j < m.vector.length; j++) s += m.matrix[i][j] * m.vector[j];
      if (m.constant) s += m.constant[i];
      m.raw.push(s);
      m.result.push(m.field === 'GF2' ? ((s % 2) + 2) % 2 : s);
    }
    m.notes = m.notes || [];
    return m;
  }

  /** How many steps the walk-through has: an optional step before the matrix, one per row, one to read the answer. */
  function stepsOf(m) {
    if (m.blocked) return 1;
    return (m.before ? 1 : 0) + m.matrix.length + 1;
  }

  /** The words and the arithmetic for one row of the product. */
  function rowStory(m, i) {
    const row = m.matrix[i], n = row.length;
    const used = [];
    for (let j = 0; j < n; j++) if (row[j] !== 0) used.push(j);
    const idx = n <= 6 ? row.map(function (_, j) { return j; }) : used;
    const skipped = n - idx.length;
    let symbols = idx.map(function (j) { return fmt(row[j]) + '·' + m.vectorLabels[j]; }).join(' + ');
    let numbers = idx.map(function (j) { return '(' + fmt(row[j]) + ' × ' + fmt(m.vector[j]) + ')'; }).join(' + ');
    if (!idx.length) { symbols = '0'; numbers = '0'; }
    if (m.constant) {
      symbols += ' + ' + (m.constantLabels ? m.constantLabels[i] : fmt(m.constant[i]));
      numbers += ' + ' + fmt(m.constant[i]);
    }
    let math = 'row ' + (i + 1) + ' · vector' + (m.constant ? ' + constant' : '') + ' = ' + symbols + '\n= ' + numbers + ' = ';
    if (m.field === 'GF2') {
      math += m.raw[i] > 1 ? m.raw[i] + ', and ' + m.raw[i] + ' mod 2 = <em>' + m.result[i] + '</em>' : '<em>' + m.result[i] + '</em>';
    } else {
      math += '<em>' + fmt(m.result[i]) + '</em>';
    }
    let body = n === 1
      ? 'This row has one entry. Multiply it by the one entry of the vector.'
      : 'Multiply each entry of row ' + (i + 1) + ' by the entry of the vector in the same position, then add the products.';
    if (skipped > 0 && idx.length) body += ' The other ' + plural(skipped, 'entry', 'entries') + ' of this row ' + (skipped === 1 ? 'is' : 'are') + ' 0 and add nothing, so they are left out below.';
    if (!idx.length) body = 'Every entry of row ' + (i + 1) + ' is 0, so whatever the vector holds, this row gives 0.';
    if (m.constant) body += ' Then add entry ' + (i + 1) + ' of the constant column.';
    if (m.rowNote) body += ' ' + m.rowNote(i);
    return {
      chip: 'row ' + (i + 1) + ' of ' + m.matrix.length,
      title: m.resultLabels[i] + ' = ' + fmt(m.result[i]),
      body: body,
      math: math,
    };
  }

  /** Everything the page needs to show step s: the story, which row is lit, how much of the result is known. */
  function describe(m, s) {
    const total = stepsOf(m), rows = m.matrix.length, off = m.before ? 1 : 0;
    s = Math.max(0, Math.min(total, s));
    const out = { step: s, total: total, activeRow: -1, revealed: 0, vectorShown: !m.before || s >= 1, done: false };
    if (s === 0) {
      out.chip = 'ready';
      out.title = m.setup.title;
      out.body = m.setup.body + ' Press <b>step</b> to work through it one row at a time, or <b>run</b> to watch.';
      out.math = null;
    } else if (m.before && s === 1) {
      out.chip = m.blocked ? 'stuck' : 'before the matrix';
      out.title = m.before.title; out.body = m.before.body; out.math = m.before.math;
      out.done = !!m.blocked;
    } else if (s - off <= rows) {
      const i = s - off - 1;
      const r = rowStory(m, i);
      out.chip = r.chip; out.title = r.title; out.body = r.body; out.math = r.math;
      out.activeRow = i; out.revealed = i + 1;
    } else {
      out.chip = 'done';
      out.title = m.after.title; out.body = m.after.body; out.math = m.after.math;
      out.revealed = rows; out.done = true;
    }
    return out;
  }

  // ---------------------------------------------------------------- the linearity test

  /** f(u + v) against f(u) + f(v), with real numbers. Returns the first pair that fails, or one that passes. */
  function linearityTest(op, values, width) {
    const lin = op.lin(values, width);
    // adding two columns of bits mod 2 is XOR of the two patterns; adding real vectors is entry by entry
    const add = lin.field === 'GF2'
      ? function (p, q) { return p.map(function (x, k) { return (x ^ q[k]) >>> 0; }); }
      : function (p, q) { return p.map(function (x, k) { return x + q[k]; }); };
    const same = function (p, q) { return p.every(function (x, k) { return Math.abs(x - q[k]) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(q[k])); }); };
    const ok = function (p) { return p.every(function (x) { return Number.isFinite(x); }); };
    const show = lin.field === 'GF2'
      ? function (p) { const t = p.map(function (x) { return bin(x, lin.bits); }); return t.length > 1 ? '(' + t.join(', ') + ')' : t[0]; }
      : function (p) { const t = p.map(function (x) { return fmt(x); }); return t.length > 1 ? '(' + t.join(', ') + ')' : t[0]; };
    const run = function (u, v) {
      const w = add(u, v);
      const fu = lin.f(u), fv = lin.f(v), fw = lin.f(w);
      if (!ok(fu) || !ok(fv) || !ok(fw)) return null;
      const sum = add(fu, fv);
      return { u: u, v: v, w: w, fu: fu, fv: fv, fw: fw, sum: sum, equal: same(fw, sum), show: show, plus: lin.field === 'GF2' ? '⊕' : '+', names: lin.names, constant: lin.constant || null, yours: true };
    };
    let firstPass = null;
    for (const v of lin.probes) {
      const t = run(lin.u, v);
      if (!t) continue;
      if (!t.equal) return t;
      if (!firstPass) firstPass = t;
    }
    // every pair that starts from the numbers on screen passes: is there a pair anywhere that fails?
    for (const p of lin.elsewhere || []) {
      const t = run(p[0], p[1]);
      if (t && !t.equal) { t.yours = false; t.passedWithYours = firstPass; return t; }
    }
    return firstPass;
  }

  // ---------------------------------------------------------------- operators

  const HOMOG_ROW = 'This bottom row only carries the extra 1 along, so the next matrix in a chain can use it too.';

  /** Shared by multiplication and division: logs in, one row, exp out. sign is +1 or -1 (the weight on ln b). */
  function logTrick(v, sign) {
    const a = v.a, b = v.b, times = sign > 0;
    const sym = times ? '×' : '÷';
    const direct = times ? a * b : a / b;
    const la = a > 0 ? Math.log(a) : NaN, lb = b > 0 ? Math.log(b) : NaN;
    const m = finish({
      field: 'R',
      matrix: [[1, sign]],
      vector: [la, lb], vectorLabels: ['ln a', 'ln b'],
      resultLabels: [times ? 'ln a + ln b' : 'ln a − ln b'],
      colSplit: null, vecSplit: null,
    });
    const bad = [];
    if (!(a > 0)) bad.push('a = ' + fmt(a));
    if (!(b > 0)) bad.push('b = ' + fmt(b));
    m.setup = {
      title: 'No matrix takes a and b and returns a ' + sym + ' b',
      body: 'A matrix can only add up weighted copies of its inputs. The way round is to change the inputs first: take the logarithm of each, ' + (times ? 'add' : 'subtract') + ' the logs with a one-row matrix, then undo the logarithm.',
    };
    if (bad.length) {
      const zeroDiv = !times && b === 0;
      m.blocked = true;
      m.before = {
        title: 'The logarithm has nothing to give for ' + bad.join(' or '),
        body: 'ln x asks: e to what power gives x? No power of e is zero or negative, so the logarithm exists only for positive numbers. The trick stops here' +
          (zeroDiv ? ', and so does plain arithmetic: nothing divides by zero.' : '. Plain arithmetic still works: a ' + sym + ' b = ' + fmt(direct, 6) + '.') +
          (zeroDiv ? '' : ' People who need the trick for negative numbers take logs of the sizes |a| and |b| and work the sign out separately.'),
        math: 'ln(' + fmt(a) + ') = ' + (a > 0 ? fmt(la, 6) : 'not defined') + '\nln(' + fmt(b) + ') = ' + (b > 0 ? fmt(lb, 6) : 'not defined'),
      };
      m.answer = zeroDiv
        ? { main: 'no answer', sub: 'nothing divides by zero', plain: true }
        : { main: fmt(direct, 6), sub: 'worked out directly: the log trick cannot do this one' };
      m.direct = zeroDiv ? null : direct;
      return m;
    }
    const via = Math.exp(m.result[0]);
    m.before = {
      title: 'Take the logarithm of each input',
      body: 'This step is not a matrix: it bends the numbers. <b>ln</b> is the natural logarithm, the power e must be raised to. What it buys: ln(a ' + sym + ' b) = ln a ' + (times ? '+' : '−') + ' ln b, so in the world of logs, ' + (times ? 'multiplying is adding' : 'dividing is subtracting') + '.',
      math: 'ln a = ln(' + fmt(a) + ') = <em>' + fmt(la, 6) + '</em>\nln b = ln(' + fmt(b) + ') = <em>' + fmt(lb, 6) + '</em>',
    };
    const drift = via - direct;
    m.after = {
      title: 'Undo the logarithm: a ' + sym + ' b = ' + fmt(via, 6),
      body: 'exp raises e to that power, which undoes ln. Only the middle step was a matrix. The whole route is log, matrix, exp: the matrix does the adding, the two bends on either side do the rest.' +
        (drift !== 0 ? ' The computer keeps about 16 digits of each log, so this route lands ' + fmt(Math.abs(drift)) + ' away from the exact answer.' : ''),
      math: 'exp(' + fmt(m.result[0], 6) + ') = <em>' + fmt(via, 6) + '</em>\ndirectly: ' + fmt(a) + ' ' + sym + ' ' + fmt(b) + ' = ' + fmt(direct, 6),
    };
    m.answer = { main: fmt(via, 6), sub: 'by logs. Directly: ' + fmt(direct, 6) };
    m.direct = direct;
    m.via = via;
    return m;
  }

  /** The story that ends a walk over bits: read the column back as a number. */
  function bitsAfter(m, w, value, sentence) {
    return {
      title: 'Read the bits back: ' + bin(value, w) + ' = ' + value,
      body: 'The result column lists bit 0 at the top. Written the usual way, highest bit first, it reads ' + bin(value, w) + ', which is ' + value + '. ' + sentence,
      math: null,
    };
  }

  const OPERATORS = {
    arithmetic: {
      id: 'arithmetic',
      name: 'Arithmetic',
      blurb: 'Adding and scaling: one matrix does it.',
      operators: {
        addition: {
          id: 'addition', name: 'Addition', symbol: '+', formula: 'a + b',
          kind: 'linear', how: 'one matrix', field: 'R',
          inputs: [{ name: 'a', label: 'a', value: 5, type: 'real' }, { name: 'b', label: 'b', value: 3, type: 'real' }],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[1, 1]], vector: [v.a, v.b], vectorLabels: ['a', 'b'], resultLabels: ['a + b'] });
            m.direct = v.a + v.b;
            m.setup = { title: 'One row of ones, times the column (a, b)', body: 'The <b>vector</b> is the two inputs stacked in a column. The <b>matrix</b> has one row, [1 1]: one of a, and one of b.' };
            m.after = { title: 'a + b = ' + fmt(m.result[0]), body: 'The product has one entry, and it is the sum. Change a or b and the vector changes; the matrix [1 1] stays the same for every pair of numbers. That is what it means for one matrix to <i>be</i> addition.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = (a, b)', u: [v.a, v.b], probes: [[2, 7], [1, -4]], f: function (u) { return [u[0] + u[1]]; } }; },
          idea: {
            title: 'Adding is one row of ones',
            html: 'Put the two numbers in a column: that column is the <b>vector</b>. The <b>matrix</b> is a grid of numbers, here a single row, [1 1]. A row times a column means: multiply the entries in pairs, then add. So this row takes one of a and one of b.',
            symbolic: { matrix: [['1', '1']], vector: ['a', 'b'], result: ['a + b'] },
          },
          tries: [
            { title: 'Add a negative', text: 'The same matrix handles 5 + (−5).', set: { a: 5, b: -5 } },
            { title: 'Fractions', text: 'Nothing changes for 0.5 + 0.25.', set: { a: 0.5, b: 0.25 } },
          ],
        },
        subtraction: {
          id: 'subtraction', name: 'Subtraction', symbol: '−', formula: 'a − b',
          kind: 'linear', how: 'one matrix', field: 'R',
          inputs: [{ name: 'a', label: 'a', value: 8, type: 'real' }, { name: 'b', label: 'b', value: 3, type: 'real' }],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[1, -1]], vector: [v.a, v.b], vectorLabels: ['a', 'b'], resultLabels: ['a − b'] });
            m.direct = v.a - v.b;
            m.setup = { title: 'The row [1 −1], times the column (a, b)', body: 'Same vector as for adding. The second entry of the row is now −1: one of a, and minus one of b.' };
            m.after = { title: 'a − b = ' + fmt(m.result[0]), body: 'Subtracting is adding with a weight of −1 on b. Only one number in the matrix changed.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = (a, b)', u: [v.a, v.b], probes: [[2, 7], [1, -4]], f: function (u) { return [u[0] - u[1]]; } }; },
          idea: {
            title: 'Subtracting is the same row with a minus',
            html: 'The row [1 −1] takes one of a and minus one of b. Nothing else changes: subtraction is addition with a negative weight on the second number.',
            symbolic: { matrix: [['1', '−1']], vector: ['a', 'b'], result: ['a − b'] },
          },
          tries: [
            { title: 'Go below zero', text: '3 − 8 gives a negative result.', set: { a: 3, b: 8 } },
            { title: 'Subtract a negative', text: '8 − (−3): two minus signs make a plus.', set: { a: 8, b: -3 } },
          ],
        },
        scalar_multiply: {
          id: 'scalar_multiply', name: 'Scaling', symbol: '×c', formula: 'c × a, with c fixed',
          kind: 'linear', how: 'one matrix', field: 'R',
          inputs: [{ name: 'c', label: 'c (in the matrix)', value: 3, type: 'real' }, { name: 'a', label: 'a (the vector)', value: 7, type: 'real' }],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[v.c]], vector: [v.a], vectorLabels: ['a'], resultLabels: ['c·a'] });
            m.direct = v.c * v.a;
            m.setup = { title: 'A matrix with one entry', body: 'The input is a alone, so the vector has one entry. The number c is not an input: it is the matrix.' };
            m.after = { title: 'c × a = ' + fmt(m.result[0]), body: 'Scaling by a fixed number is a matrix, the smallest one there is. The catch is the word fixed: for a different c you need a different matrix. With both numbers as inputs there is no matrix at all, which is the last tab.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = a', u: [v.a], probes: [[4], [-2.5]], f: function (u) { return [v.c * u[0]]; } }; },
          idea: {
            title: 'Scaling by a fixed number',
            html: 'Here the vector is just a. The number c sits in the matrix, a grid with a single entry. Scaling is <b>linear</b> in a: double a and the answer doubles. Multiplying two <i>inputs</i> together is a different thing, and the last tab shows why.',
            symbolic: { matrix: [['c']], vector: ['a'], result: ['c·a'] },
          },
          tries: [
            { title: 'Scale by zero', text: 'c = 0 sends every a to 0.', set: { c: 0, a: 7 } },
            { title: 'Flip the sign', text: 'c = −1 mirrors a.', set: { c: -1, a: 7 } },
            { title: 'Shrink', text: 'c = 0.5 halves a.', set: { c: 0.5, a: 7 } },
          ],
        },
        linear_combo: {
          id: 'linear_combo', name: 'Weighted sum', symbol: 'Σ', formula: 'αa + βb + γc',
          kind: 'linear', how: 'one matrix', field: 'R',
          inputs: [
            { name: 'alpha', label: 'α (weight of a)', value: 2, type: 'real' }, { name: 'a', label: 'a', value: 3, type: 'real' },
            { name: 'beta', label: 'β (weight of b)', value: -1, type: 'real' }, { name: 'b', label: 'b', value: 4, type: 'real' },
            { name: 'gamma', label: 'γ (weight of c)', value: 0.5, type: 'real' }, { name: 'c', label: 'c', value: 6, type: 'real' },
          ],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[v.alpha, v.beta, v.gamma]], vector: [v.a, v.b, v.c], vectorLabels: ['a', 'b', 'c'], resultLabels: ['αa + βb + γc'] });
            m.direct = v.alpha * v.a + v.beta * v.b + v.gamma * v.c;
            m.setup = { title: 'Weights in the row, inputs in the column', body: 'The three weights α, β, γ make the one row of the matrix. The three inputs a, b, c make the vector.' };
            m.after = { title: 'The weighted sum is ' + fmt(m.result[0]), body: 'Adding was this with weights 1 and 1; subtracting was weights 1 and −1. A row of a matrix is a list of weights, and a bigger matrix is several such rows, each giving one entry of the result.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = (a, b, c)', u: [v.a, v.b, v.c], probes: [[1, 2, -3], [0.5, 0, 4]], f: function (u) { return [v.alpha * u[0] + v.beta * u[1] + v.gamma * u[2]]; } }; },
          idea: {
            title: 'A weighted sum',
            html: 'A <b>linear combination</b> is a sum in which each input has its own weight. The weights α, β, γ go in the row of the matrix; the inputs a, b, c go in the vector. Every row of every matrix does exactly this.',
            symbolic: { matrix: [['α', 'β', 'γ']], vector: ['a', 'b', 'c'], result: ['αa + βb + γc'] },
          },
          tries: [
            { title: 'The average', text: 'Weights of one third each.', set: { alpha: 1 / 3, beta: 1 / 3, gamma: 1 / 3, a: 3, b: 4, c: 8 } },
            { title: 'Pick one out', text: 'Weights 0, 1, 0 return b alone.', set: { alpha: 0, beta: 1, gamma: 0, a: 3, b: 4, c: 6 } },
          ],
        },
      },
    },

    affine: {
      id: 'affine',
      name: 'Slides and turns',
      blurb: 'Adding a constant needs one extra coordinate.',
      operators: {
        translation_1d: {
          id: 'translation_1d', name: 'Slide along a line', symbol: '+b', formula: 'x + b, with b fixed',
          kind: 'affine', how: 'one extra coordinate', field: 'R',
          inputs: [{ name: 'x', label: 'x (the input)', value: 5, type: 'real' }, { name: 'b', label: 'b (how far to slide)', value: 3, type: 'real' }],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[1, v.b], [0, 1]], vector: [v.x, 1], vectorLabels: ['x', '1'], resultLabels: ['x + b', '1'], colSplit: 1, vecSplit: 1 });
            m.direct = v.x + v.b;
            m.setup = { title: 'x gets a partner that is always 1', body: 'The input is x alone, and b is fixed. No 1 × 1 matrix adds b, because a matrix sends 0 to 0. So the vector is given a second entry that is always 1, and b goes in the matrix where it will meet that 1.' };
            m.rowNote = function (i) { return i === 1 ? HOMOG_ROW : 'The b in this row is multiplied by the extra 1: that is how a constant gets added.'; };
            m.after = { title: 'Drop the extra 1: x + b = ' + fmt(m.result[0]), body: 'The answer is the top entry. The bottom entry is still 1, so the result has the same shape as the input and another matrix of this kind can be applied to it.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            m.picture = { mode: 'slide', axis: 'x', from: [v.x, 0], to: [m.result[0], 0] };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = x', u: [v.x], probes: [[2], [-1.5]], f: function (u) { return [u[0] + v.b]; }, constant: 'b = ' + fmt(v.b) }; },
          idea: {
            title: 'Adding a fixed number needs one extra coordinate',
            html: 'Take x and add a fixed b. With x as the only input this is not linear: a linear map sends 0 to 0, and this one sends 0 to b. Linear plus a constant is called <b>affine</b>. The way round: give the vector an extra entry that is always 1 (<b>homogeneous coordinates</b>). The matrix reaches b by multiplying it with that 1.',
            symbolic: { matrix: [['1', 'b'], ['0', '1']], vector: ['x', '1'], result: ['x + b', '1'], colSplit: 1, vecSplit: 1 },
          },
          tries: [
            { title: 'Slide by zero', text: 'With b = 0 the matrix is the identity, and the map is linear after all.', set: { x: 5, b: 0 } },
            { title: 'Slide backwards', text: 'A negative b moves x to the left.', set: { x: 5, b: -7.5 } },
          ],
        },
        linear_affine: {
          id: 'linear_affine', name: 'A straight line', symbol: 'mx+b', formula: 'y = mx + b',
          kind: 'affine', how: 'one extra coordinate', field: 'R',
          inputs: [{ name: 'm', label: 'm (slope)', value: 2, type: 'real' }, { name: 'x', label: 'x (the input)', value: 4, type: 'real' }, { name: 'b', label: 'b (height at x = 0)', value: 3, type: 'real' }],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[v.m, v.b], [0, 1]], vector: [v.x, 1], vectorLabels: ['x', '1'], resultLabels: ['mx + b', '1'], colSplit: 1, vecSplit: 1 });
            m.direct = v.m * v.x + v.b;
            m.setup = { title: 'Scale and slide in one 2 × 2 matrix', body: 'The input is x. The slope m scales it, and b is added afterwards. With the extra 1 in the vector, the top row [m b] does both at once.' };
            m.rowNote = function (i) { return i === 1 ? HOMOG_ROW : 'm meets x, and b meets the extra 1.'; };
            m.after = { title: 'y = ' + fmt(m.result[0]), body: 'The top entry is the height of the line above x. In the picture it is the gold dot on the line.', math: null };
            m.answer = { main: fmt(m.result[0], 6) };
            m.picture = { mode: 'line', axis: 'x', slope: v.m, intercept: v.b, from: [v.x, 0], to: [v.x, m.result[0]] };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = x', u: [v.x], probes: [[2], [-1.5]], f: function (u) { return [v.m * u[0] + v.b]; }, constant: 'b = ' + fmt(v.b) }; },
          idea: {
            title: 'A straight line, y = mx + b',
            html: 'Scaling by m is linear; adding b is not. Together they are <b>affine</b>. With the extra 1 in the vector, one 2 × 2 matrix does both: the top row is [m b], and the bottom row [0 1] only keeps the extra 1 alive. A line through the origin (b = 0) is the only kind that is linear in the strict sense.',
            symbolic: { matrix: [['m', 'b'], ['0', '1']], vector: ['x', '1'], result: ['mx + b', '1'], colSplit: 1, vecSplit: 1 },
          },
          tries: [
            { title: 'Through the origin', text: 'With b = 0 the line is linear: the test on the right passes.', set: { m: 2, x: 4, b: 0 } },
            { title: 'Flat line', text: 'With m = 0 every x gives b.', set: { m: 0, x: 4, b: 3 } },
            { title: 'Downhill', text: 'A negative slope.', set: { m: -1.5, x: 4, b: 3 } },
          ],
        },
        translation_2d: {
          id: 'translation_2d', name: 'Slide a point', symbol: 'T', formula: '(x, y) → (x + tₓ, y + tᵧ)',
          kind: 'affine', how: 'one extra coordinate', field: 'R',
          inputs: [
            { name: 'x', label: 'x', value: 3, type: 'real' }, { name: 'y', label: 'y', value: 2, type: 'real' },
            { name: 'tx', label: 'tₓ (slide across)', value: 5, type: 'real' }, { name: 'ty', label: 'tᵧ (slide up)', value: -1, type: 'real' },
          ],
          build: function (v) {
            const m = finish({ field: 'R', matrix: [[1, 0, v.tx], [0, 1, v.ty], [0, 0, 1]], vector: [v.x, v.y, 1], vectorLabels: ['x', 'y', '1'], resultLabels: ['x + t<sub>x</sub>', 'y + t<sub>y</sub>', '1'], colSplit: 2, vecSplit: 2 });
            m.direct = [v.x + v.tx, v.y + v.ty];
            m.setup = { title: 'The point (x, y) becomes the column (x, y, 1)', body: 'The slide (t<sub>x</sub>, t<sub>y</sub>) sits in the last column of a 3 × 3 matrix. The rest of the matrix is the identity, which changes nothing.' };
            m.rowNote = function (i) { return i === 2 ? HOMOG_ROW : 'The 1 on the diagonal keeps ' + (i === 0 ? 'x' : 'y') + '; the last entry of the row is multiplied by the extra 1 and added.'; };
            m.after = { title: 'The point lands on ' + pair(m.result[0], m.result[1]), body: 'Drop the extra 1 to read the new point. Sliding is not linear (it moves the origin), yet in three coordinates it is a matrix. That is why graphics and robotics code keeps every move as a matrix: a chain of moves is then a product of matrices.', math: null };
            m.answer = { main: pair(m.result[0], m.result[1]) };
            m.picture = { mode: 'slide', from: [v.x, v.y], to: [m.result[0], m.result[1]] };
            return m;
          },
          lin: function (v) { return { field: 'R', names: 'u = (x, y)', u: [v.x, v.y], probes: [[1, 2], [-2, 0.5]], f: function (u) { return [u[0] + v.tx, u[1] + v.ty]; }, constant: '(tₓ, tᵧ) = ' + pair(v.tx, v.ty) }; },
          idea: {
            title: 'Sliding a point',
            html: 'A point (x, y) becomes the column (x, y, 1). The last column of the matrix holds how far to slide: t<sub>x</sub> across and t<sub>y</sub> up. This is how graphics and robotics code moves things: every move is a 3 × 3 (or 4 × 4) matrix, so a chain of moves is a product of matrices.',
            symbolic: { matrix: [['1', '0', 't<sub>x</sub>'], ['0', '1', 't<sub>y</sub>'], ['0', '0', '1']], vector: ['x', 'y', '1'], result: ['x + t<sub>x</sub>', 'y + t<sub>y</sub>', '1'], colSplit: 2, vecSplit: 2 },
          },
          tries: [
            { title: 'Move the origin', text: 'Start from (0, 0). A linear map would leave it there.', set: { x: 0, y: 0, tx: 5, ty: -1 } },
            { title: 'Straight up', text: 'Slide by (0, 4).', set: { x: 3, y: 2, tx: 0, ty: 4 } },
          ],
        },
        rotation_2d: {
          id: 'rotation_2d', name: 'Turn a point', symbol: 'R', formula: 'turn by θ about the origin',
          kind: 'linear', how: 'one matrix', field: 'R',
          inputs: [
            { name: 'x', label: 'x', value: 1, type: 'real' }, { name: 'y', label: 'y', value: 0, type: 'real' },
            { name: 'theta', label: 'θ in degrees', value: 45, type: 'real' },
          ],
          build: function (v) {
            const t = trig(v.theta);
            const m = finish({ field: 'R', matrix: [[t.cos, -t.sin + 0, 0], [t.sin, t.cos, 0], [0, 0, 1]], vector: [v.x, v.y, 1], vectorLabels: ['x', 'y', '1'], resultLabels: ['x cos θ − y sin θ', 'x sin θ + y cos θ', '1'], colSplit: 2, vecSplit: 2 });
            m.direct = [t.cos * v.x - t.sin * v.y, t.sin * v.x + t.cos * v.y];
            m.setup = { title: 'cos and sin of ' + fmt(v.theta) + '° fill the top left block', body: 'cos ' + fmt(v.theta) + '° = ' + fmt(t.cos) + ' and sin ' + fmt(v.theta) + '° = ' + fmt(t.sin) + '. A positive angle turns the point counter-clockwise, with the y axis pointing up. Numbers are shown rounded to 4 decimal places.' };
            m.rowNote = function (i) { return i === 2 ? HOMOG_ROW : 'The last entry of this row is 0: a turn about the origin adds no constant.'; };
            const r0 = Math.hypot(v.x, v.y), r1 = Math.hypot(m.result[0], m.result[1]);
            m.after = { title: 'The point lands on ' + pair(m.result[0], m.result[1]), body: 'A turn keeps the distance from the origin: it was ' + fmt(r0) + ' before and is ' + fmt(r1) + ' after. The last column of the matrix is (0, 0, 1), so nothing is added: a turn is linear, and the top left 2 × 2 block alone would do. It is written as 3 × 3 so that it can be multiplied with a slide.', math: null };
            m.answer = { main: pair(m.result[0], m.result[1]) };
            m.picture = { mode: 'turn', angle: v.theta, from: [v.x, v.y], to: [m.result[0], m.result[1]] };
            return m;
          },
          lin: function (v) { const t = trig(v.theta); return { field: 'R', names: 'u = (x, y)', u: [v.x, v.y], probes: [[1, 2], [-2, 0.5]], f: function (u) { return [t.cos * u[0] - t.sin * u[1], t.sin * u[0] + t.cos * u[1]]; } }; },
          idea: {
            title: 'Turning a point about the origin',
            html: 'A positive angle turns the point counter-clockwise (with the y axis pointing up). The origin stays where it is, so a turn is <b>linear</b> and the 2 × 2 block in the top left is all it needs. It is drawn in the 3 × 3 form so that it can be chained with a slide.',
            symbolic: { matrix: [['cos θ', '−sin θ', '0'], ['sin θ', 'cos θ', '0'], ['0', '0', '1']], vector: ['x', 'y', '1'], result: ['x cos θ − y sin θ', 'x sin θ + y cos θ', '1'], colSplit: 2, vecSplit: 2 },
          },
          tries: [
            { title: 'A quarter turn', text: '90° takes (1, 0) to (0, 1).', set: { x: 1, y: 0, theta: 90 } },
            { title: 'Clockwise', text: 'A negative angle turns the other way.', set: { x: 1, y: 0, theta: -90 } },
            { title: 'Half a turn', text: '180° flips both signs.', set: { x: 3, y: 2, theta: 180 } },
          ],
        },
        not_homogeneous: {
          id: 'not_homogeneous', name: 'Flip one bit', symbol: '¬', formula: 'NOT a = a + 1 mod 2',
          kind: 'affine', how: 'one extra coordinate', field: 'GF2',
          inputs: [{ name: 'a', label: 'a (one bit)', value: 0, type: 'bit' }],
          build: function (v) {
            const a = toBit(v.a, 'a');
            const m = finish({ field: 'GF2', matrix: [[1, 1], [0, 1]], vector: [a.value, 1], vectorLabels: ['a', '1'], resultLabels: ['a + 1', '1'], colSplit: 1, vecSplit: 1, notes: a.notes });
            m.direct = a.value === 1 ? 0 : 1;
            m.setup = { title: 'The same extra 1, with bits', body: 'A bit is 0 or 1, and bits add mod 2: 1 + 1 = 0. Flipping a bit is adding 1. That is a constant, so the bit gets a partner that is always 1, exactly as x did for sliding.' };
            m.rowNote = function (i) { return i === 1 ? HOMOG_ROW : 'The second 1 in this row meets the extra 1: that is the flip.'; };
            m.after = { title: 'NOT ' + a.value + ' = ' + m.result[0], body: 'The top entry is the flipped bit. Flipping is affine, not linear: it sends 0 to 1, and a linear map must send 0 to 0.', math: null };
            m.answer = { main: String(m.result[0]) };
            return m;
          },
          lin: function (v) { const a = toBit(v.a, 'a').value; return { field: 'GF2', bits: 1, names: 'u = a', u: [a], probes: [[1], [0]], f: function (u) { return [u[0] === 1 ? 0 : 1]; }, constant: '1' }; },
          idea: {
            title: 'Flipping one bit',
            html: 'With bits, adding is done mod 2: 1 + 1 = 0. This tiny number system is called <b>GF(2)</b>. Flipping a bit is adding 1, a constant, so NOT is <b>affine</b>. The same extra-1 trick that slides a point turns it into a matrix.',
            symbolic: { matrix: [['1', '1'], ['0', '1']], vector: ['a', '1'], result: ['a + 1', '1'], colSplit: 1, vecSplit: 1, note: 'sums are taken mod 2' },
          },
          tries: [
            { title: 'Flip a 1', text: '1 + 1 = 2, and 2 mod 2 = 0.', set: { a: 1 } },
            { title: 'Flip a 0', text: '0 + 1 = 1.', set: { a: 0 } },
          ],
        },
      },
    },

    bitwise: {
      id: 'bitwise',
      name: 'Bits',
      blurb: 'XOR and shifts are linear when bits add mod 2.',
      operators: {
        xor: {
          id: 'xor', name: 'XOR', symbol: '⊕', formula: 'a XOR b',
          kind: 'linear', how: 'one matrix', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a', value: 5, type: 'word' }, { name: 'b', label: 'b', value: 3, type: 'word' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a'), b = toWord(v.b, w, 'b');
            const aB = bitsOf(a.value, w), bB = bitsOf(b.value, w);
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(2 * w).fill(0); row[i] = 1; row[w + i] = 1; matrix.push(row); }
            const lab = [], res = [];
            for (let i = 0; i < w; i++) lab.push(sub('a', i));
            for (let i = 0; i < w; i++) lab.push(sub('b', i));
            for (let i = 0; i < w; i++) res.push(sub('r', i));
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB.concat(bB), vectorLabels: lab, resultLabels: res, colSplit: w, vecSplit: w, notes: a.notes.concat(b.notes) });
            const value = fromBits(m.result);
            m.direct = (a.value ^ b.value) >>> 0;
            m.words = { a: a.value, b: b.value };
            m.setup = { title: 'The bits of a stacked on the bits of b', body: 'a = ' + a.value + ' is ' + bin(a.value, w) + ' and b = ' + b.value + ' is ' + bin(b.value, w) + '. The vector lists the ' + w + ' bits of a, lowest first, then the ' + w + ' bits of b. The matrix is two identity matrices side by side: row i has a 1 under a<sub>i</sub> and a 1 under b<sub>i</sub>.' };
            m.rowNote = function (i) { return 'Bit ' + i + ' of the result is bit ' + i + ' of a plus bit ' + i + ' of b, mod 2' + (aB[i] && bB[i] ? ': two 1s cancel.' : '.'); };
            m.after = bitsAfter(m, w, value, 'That is ' + a.value + ' XOR ' + b.value + '. XOR is addition without carrying, and addition is what matrices do.');
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, b = toWord(v.b, w, 'b').value, top = Math.pow(2, w) - 1; return { field: 'GF2', bits: w, names: 'u = (a, b)', u: [a, b], probes: [[6 & top, 10 & top], [9 & top, 1]], f: function (u) { return [(u[0] ^ u[1]) >>> 0]; } }; },
          idea: {
            title: 'XOR is addition, bit by bit',
            html: 'XOR gives 1 when the two bits differ. That is addition mod 2: 0 + 0 = 0, 0 + 1 = 1, 1 + 1 = 0. Numbers that add this way are called <b>GF(2)</b>. Stack the bits of a on top of the bits of b; each row of the matrix picks bit i of a and bit i of b and adds them. So the matrix is two <b>identity</b> matrices (1s on the diagonal, written I) side by side.',
            symbolic: { matrix: [['I', 'I']], vector: ['a', 'b'], result: ['a + b'], colSplit: 1, vecSplit: 1, note: 'a and b are columns of bits; sums are taken mod 2' },
          },
          tries: [
            { title: 'A number with itself', text: 'a XOR a is always 0: every bit meets its twin.', set: { a: 10, b: 10 } },
            { title: 'Flip every bit', text: 'XOR with all ones.', set: { a: 5, b: 'ones' } },
            { title: 'No shared bits', text: '12 XOR 3: with no bit set in both, XOR is plain addition.', set: { a: 12, b: 3 } },
          ],
        },
        left_shift: {
          id: 'left_shift', name: 'Left shift', symbol: '<<', formula: 'a << n',
          kind: 'linear', how: 'one matrix', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a', value: 5, type: 'word' }, { name: 'n', label: 'n (places)', value: 2, type: 'shift' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a'), n = toShift(v.n, w);
            const aB = bitsOf(a.value, w), k = n.value;
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(w).fill(0); if (i - k >= 0) row[i - k] = 1; matrix.push(row); }
            const lab = [], res = [];
            for (let i = 0; i < w; i++) { lab.push(sub('a', i)); res.push(sub('r', i)); }
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB, vectorLabels: lab, resultLabels: res, notes: a.notes.concat(n.notes) });
            const value = fromBits(m.result);
            m.direct = (a.value * Math.pow(2, k)) % Math.pow(2, w);
            m.words = { a: a.value, n: k };
            m.setup = { title: 'Row i has its single 1 in column i − ' + k, body: 'a = ' + a.value + ' is ' + bin(a.value, w) + '. The vector lists its bits, lowest first. Each row of the matrix reads one bit of a, the one ' + plural(k, 'place', 'places') + ' lower' + (k > 0 ? ', so the ones in the matrix sit ' + plural(k, 'step', 'steps') + ' below the diagonal.' : ': with n = 0 that is the identity matrix.') };
            m.rowNote = function (i) { return i - k >= 0 ? 'Bit ' + i + ' of the result copies bit ' + (i - k) + ' of a.' : 'There is no bit ' + (i - k) + ' to copy, so a 0 comes in at the bottom.'; };
            const lost = aB.slice(w - k).filter(Boolean).length;
            m.after = bitsAfter(m, w, value, 'That is ' + a.value + ' << ' + k + ' kept to ' + w + ' bits. ' + (k === 0 ? 'Nothing moved.' : 'The top ' + plural(k, 'bit', 'bits') + ' of a had no row reading ' + (k === 1 ? 'it' : 'them') + (lost ? ', and ' + plural(lost, 'one', 'ones') + ' fell off the end.' : '; ' + (k === 1 ? 'it was' : 'they were') + ' 0, so nothing was lost and the result is a × ' + Math.pow(2, k) + '.')));
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, k = toShift(v.n, w).value, size = Math.pow(2, w), top = size - 1; return { field: 'GF2', bits: w, names: 'u = a', u: [a], probes: [[6 & top], [9 & top]], f: function (u) { return [(u[0] * Math.pow(2, k)) % size]; } }; },
          idea: {
            title: 'A shift matrix',
            html: 'Each result bit copies the bit n places below it, so row i of the matrix has a single 1 in column i − n. The lowest n rows are all zeros: there is nothing to copy, and zeros come in. The top n bits of a have no row that reads them: they fall off. Over bits this is linear. It is not a <b>permutation matrix</b> (one that only reorders entries), because a shift throws bits away. Shown for n = 1 on 4 bits:',
            symbolic: { matrix: [['0', '0', '0', '0'], ['1', '0', '0', '0'], ['0', '1', '0', '0'], ['0', '0', '1', '0']], vector: ['a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>'], result: ['0', 'a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>'] },
          },
          tries: [
            { title: 'Lose a bit', text: 'Shift all ones by 1: the top bit falls off.', set: { a: 'ones', n: 1 } },
            { title: 'Shift everything out', text: 'Shift by the full width: the matrix is all zeros.', set: { a: 5, n: 'width' } },
            { title: 'Shift by nothing', text: 'n = 0 gives the identity matrix.', set: { a: 5, n: 0 } },
          ],
        },
        right_shift: {
          id: 'right_shift', name: 'Right shift', symbol: '>>', formula: 'a >> n',
          kind: 'linear', how: 'one matrix', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a', value: 20, type: 'word' }, { name: 'n', label: 'n (places)', value: 2, type: 'shift' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a'), n = toShift(v.n, w);
            const aB = bitsOf(a.value, w), k = n.value;
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(w).fill(0); if (i + k < w) row[i + k] = 1; matrix.push(row); }
            const lab = [], res = [];
            for (let i = 0; i < w; i++) { lab.push(sub('a', i)); res.push(sub('r', i)); }
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB, vectorLabels: lab, resultLabels: res, notes: a.notes.concat(n.notes) });
            const value = fromBits(m.result);
            m.direct = Math.floor(a.value / Math.pow(2, k));
            m.words = { a: a.value, n: k };
            m.setup = { title: 'Row i has its single 1 in column i + ' + k, body: 'a = ' + a.value + ' is ' + bin(a.value, w) + '. Each row reads the bit of a ' + plural(k, 'place', 'places') + ' higher' + (k > 0 ? ', so the ones sit ' + plural(k, 'step', 'steps') + ' above the diagonal. Swap rows and columns and you get the left-shift matrix.' : ': with n = 0 that is the identity matrix.') };
            m.rowNote = function (i) { return i + k < w ? 'Bit ' + i + ' of the result copies bit ' + (i + k) + ' of a.' : 'There is no bit ' + (i + k) + ' in a ' + w + '-bit word, so a 0 comes in at the top.'; };
            const lost = aB.slice(0, k).filter(Boolean).length;
            m.after = bitsAfter(m, w, value, 'That is ' + a.value + ' >> ' + k + '. ' + (k === 0 ? 'Nothing moved.' : 'The lowest ' + plural(k, 'bit', 'bits') + ' of a fell off' + (lost ? ', ' + plural(lost, 'one', 'ones') + ' among them: that is the remainder that whole-number division by ' + Math.pow(2, k) + ' throws away.' : '; ' + (k === 1 ? 'it was' : 'they were') + ' 0, so the result is exactly a ÷ ' + Math.pow(2, k) + '.')));
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, k = toShift(v.n, w).value, top = Math.pow(2, w) - 1; return { field: 'GF2', bits: w, names: 'u = a', u: [a], probes: [[6 & top], [9 & top]], f: function (u) { return [Math.floor(u[0] / Math.pow(2, k))]; } }; },
          idea: {
            title: 'The mirror image of the left shift',
            html: 'Each result bit copies the bit n places above it: row i has its 1 in column i + n. This matrix is the <b>transpose</b> (rows and columns swapped) of the left-shift matrix for the same n. Zeros come in at the top: this is the logical shift, for patterns without a sign. Shown for n = 1 on 4 bits:',
            symbolic: { matrix: [['0', '1', '0', '0'], ['0', '0', '1', '0'], ['0', '0', '0', '1'], ['0', '0', '0', '0']], vector: ['a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>'], result: ['a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>', '0'] },
          },
          tries: [
            { title: 'Lose the remainder', text: '7 >> 1 is 3: the low bit, the remainder of 7 ÷ 2, falls off.', set: { a: 7, n: 1 } },
            { title: 'Shift everything out', text: 'Shift by the full width.', set: { a: 20, n: 'width' } },
          ],
        },
        bitwise_not: {
          id: 'bitwise_not', name: 'NOT', symbol: '~', formula: 'NOT a',
          kind: 'affine', how: 'a matrix plus a constant', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a', value: 5, type: 'word' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a');
            const aB = bitsOf(a.value, w);
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(w).fill(0); row[i] = 1; matrix.push(row); }
            const lab = [], res = [];
            for (let i = 0; i < w; i++) { lab.push(sub('a', i)); res.push(sub('r', i)); }
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB, vectorLabels: lab, resultLabels: res, constant: new Array(w).fill(1), notes: a.notes });
            const value = fromBits(m.result);
            m.direct = Math.pow(2, w) - 1 - a.value;
            m.words = { a: a.value };
            m.setup = { title: 'The identity matrix, plus a column of ones', body: 'a = ' + a.value + ' is ' + bin(a.value, w) + '. The identity matrix passes every bit through unchanged. Adding 1 to a bit, mod 2, flips it. So NOT is: leave a alone, then add 1 to every bit.' };
            m.rowNote = function (i) { return 'Bit ' + i + ' of a is ' + aB[i] + '; adding 1 mod 2 flips it to ' + (1 - aB[i]) + '.'; };
            m.after = bitsAfter(m, w, value, 'That is NOT ' + a.value + ' on ' + w + ' bits. The added column makes this affine, not linear: NOT of all zeros is all ones, not all zeros.');
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, top = Math.pow(2, w) - 1; return { field: 'GF2', bits: w, names: 'u = a', u: [a], probes: [[6 & top], [9 & top]], f: function (u) { return [top - u[0]]; }, constant: 'all ones' }; },
          idea: {
            title: 'Flipping every bit',
            html: 'Flipping a bit is adding 1 mod 2. So NOT is the <b>identity</b> matrix, which changes nothing, plus a column of ones. The added constant makes it <b>affine</b>, not linear: NOT of all zeros is not all zeros. Shown on 4 bits:',
            symbolic: { matrix: [['1', '0', '0', '0'], ['0', '1', '0', '0'], ['0', '0', '1', '0'], ['0', '0', '0', '1']], vector: ['a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>'], constant: ['1', '1', '1', '1'], result: ['a<sub>0</sub> + 1', 'a<sub>1</sub> + 1', 'a<sub>2</sub> + 1', 'a<sub>3</sub> + 1'], note: 'sums are taken mod 2' },
          },
          tries: [
            { title: 'NOT of zero', text: 'All zeros become all ones: a linear map could not do that.', set: { a: 0 } },
            { title: 'NOT of all ones', text: 'Every bit flips back to 0.', set: { a: 'ones' } },
          ],
        },
      },
    },

    nonlinear: {
      id: 'nonlinear',
      name: 'Not linear',
      blurb: 'Two inputs multiplied: no matrix, only ways round.',
      operators: {
        multiplication: {
          id: 'multiplication', name: 'Multiplication', symbol: '×', formula: 'a × b, both inputs',
          kind: 'nonlinear', how: 'a way round: logarithms', field: 'R',
          inputs: [{ name: 'a', label: 'a', value: 4, type: 'real' }, { name: 'b', label: 'b', value: 5, type: 'real' }],
          build: function (v) { return logTrick(v, 1); },
          lin: function (v) { return { field: 'R', names: 'u = (a, b)', u: [v.a, v.b], probes: [[2, 7], [1, 1], [3, -2]], elsewhere: [[[1, 0], [0, 1]]], f: function (u) { return [u[0] * u[1]]; } }; },
          idea: {
            title: 'Two inputs multiplied: no matrix',
            html: 'A matrix can only add up weighted copies of its inputs. It can never multiply one input by another, so a × b, with both as inputs, is not linear. A way round, for positive numbers only: logarithms turn multiplying into adding, ln(a·b) = ln a + ln b. Take logs, add them with the row [1 1], then undo the log with exp.',
            symbolic: { pre: 'take ln of a and of b, then', matrix: [['1', '1']], vector: ['ln a', 'ln b'], result: ['ln a + ln b'], post: 'then exp(ln a + ln b) = a·b' },
          },
          tries: [
            { title: 'Multiply by zero', text: 'ln 0 does not exist: the trick stops, though 0 × 5 is plainly 0.', set: { a: 0, b: 5 } },
            { title: 'A negative number', text: 'ln(−4) does not exist either.', set: { a: -4, b: 5 } },
            { title: 'Numbers below 1', text: 'Their logs are negative, and the trick still works.', set: { a: 0.5, b: 0.25 } },
          ],
        },
        division: {
          id: 'division', name: 'Division', symbol: '÷', formula: 'a ÷ b, both inputs',
          kind: 'nonlinear', how: 'a way round: logarithms', field: 'R',
          inputs: [{ name: 'a', label: 'a', value: 20, type: 'real' }, { name: 'b', label: 'b', value: 4, type: 'real' }],
          build: function (v) { return logTrick(v, -1); },
          lin: function (v) { return { field: 'R', names: 'u = (a, b)', u: [v.a, v.b], probes: [[6, 2], [1, 1], [3, 5]], elsewhere: [[[1, 1], [1, 1]]], f: function (u) { return [u[0] / u[1]]; } }; },
          idea: {
            title: 'Division: the same trick with a minus',
            html: 'ln(a ÷ b) = ln a − ln b, so in the world of logs division is the row [1 −1]. The logs exist only for positive numbers, and nothing divides by zero. Dividing by a <i>fixed</i> b is just scaling by 1/b, which is linear; it is having b as an input that breaks it.',
            symbolic: { pre: 'take ln of a and of b, then', matrix: [['1', '−1']], vector: ['ln a', 'ln b'], result: ['ln a − ln b'], post: 'then exp(ln a − ln b) = a ÷ b' },
          },
          tries: [
            { title: 'Divide by zero', text: 'No answer by any route.', set: { a: 20, b: 0 } },
            { title: 'A negative number', text: 'The answer exists, but the logs do not.', set: { a: 20, b: -4 } },
            { title: 'A long decimal', text: '1 ÷ 3 by logs.', set: { a: 1, b: 3 } },
          ],
        },
        bitwise_and: {
          id: 'bitwise_and', name: 'AND', symbol: '&', formula: 'a AND b, both inputs',
          kind: 'nonlinear', how: 'a way round: fix b', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a (the vector)', value: 12, type: 'word' }, { name: 'b', label: 'b (the mask, in the matrix)', value: 10, type: 'word' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a'), b = toWord(v.b, w, 'b');
            const aB = bitsOf(a.value, w), bB = bitsOf(b.value, w);
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(w).fill(0); row[i] = bB[i]; matrix.push(row); }
            const lab = [], res = [];
            for (let i = 0; i < w; i++) { lab.push(sub('a', i)); res.push(sub('r', i)); }
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB, vectorLabels: lab, resultLabels: res, notes: a.notes.concat(b.notes) });
            const value = fromBits(m.result);
            m.direct = (a.value & b.value) >>> 0;
            m.words = { a: a.value, b: b.value };
            m.setup = { title: 'The bits of b on the diagonal of the matrix', body: 'a = ' + a.value + ' is ' + bin(a.value, w) + ' and b = ' + b.value + ' is ' + bin(b.value, w) + '. No single matrix takes both a and b as inputs and returns a AND b. But freeze b, and AND with that b is a matrix: b<sub>i</sub> sits at row i, column i. The matrix on screen was built from b; only a is in the vector.' };
            m.rowNote = function (i) { return bB[i] ? 'Bit ' + i + ' of b is 1, so bit ' + i + ' of a is kept.' : 'Bit ' + i + ' of b is 0, so this row is all zeros and bit ' + i + ' of a is cleared.'; };
            m.after = bitsAfter(m, w, value, 'That is ' + a.value + ' AND ' + b.value + '. The matrix did it, but it is a different matrix for every b: that dependence on b is the part that is not linear.');
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, b = toWord(v.b, w, 'b').value, top = Math.pow(2, w) - 1; return { field: 'GF2', bits: w, names: 'u = (a, b)', u: [a, b], probes: [[6 & top, 5 & top], [3 & top, 12 & top], [top, top]], elsewhere: [[[1, 0], [0, 1]]], f: function (u) { return [(u[0] & u[1]) >>> 0]; } }; },
          idea: {
            title: 'AND multiplies bits',
            html: 'AND gives 1 only when both bits are 1: that is a<sub>i</sub> × b<sub>i</sub>. Multiplying two inputs is not linear, so no single matrix takes a and b and returns a AND b. A way round: fix b and call it a <b>mask</b>. For that one b, AND is a matrix with the bits of b on its diagonal: a 1 keeps a bit, a 0 clears it. Change b and you need a different matrix. Shown on 4 bits:',
            symbolic: { matrix: [['b<sub>0</sub>', '0', '0', '0'], ['0', 'b<sub>1</sub>', '0', '0'], ['0', '0', 'b<sub>2</sub>', '0'], ['0', '0', '0', 'b<sub>3</sub>']], vector: ['a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>'], result: ['a<sub>0</sub>b<sub>0</sub>', 'a<sub>1</sub>b<sub>1</sub>', 'a<sub>2</sub>b<sub>2</sub>', 'a<sub>3</sub>b<sub>3</sub>'] },
          },
          tries: [
            { title: 'Mask the low half', text: 'b with ones in the low bits keeps only those bits of a.', set: { a: 'ones', b: 3 } },
            { title: 'Mask of zeros', text: 'The matrix is all zeros: every a goes to 0.', set: { a: 12, b: 0 } },
            { title: 'Mask of ones', text: 'The matrix is the identity: a comes back unchanged.', set: { a: 12, b: 'ones' } },
          ],
        },
        bitwise_or: {
          id: 'bitwise_or', name: 'OR', symbol: '|', formula: 'a OR b, both inputs',
          kind: 'nonlinear', how: 'a way round: fix b', field: 'GF2', usesWidth: true,
          inputs: [{ name: 'a', label: 'a (the vector)', value: 12, type: 'word' }, { name: 'b', label: 'b (fixed: in the matrix and the constant)', value: 10, type: 'word' }],
          build: function (v, w) {
            const a = toWord(v.a, w, 'a'), b = toWord(v.b, w, 'b');
            const aB = bitsOf(a.value, w), bB = bitsOf(b.value, w);
            const matrix = [];
            for (let i = 0; i < w; i++) { const row = new Array(w).fill(0); row[i] = 1 - bB[i]; matrix.push(row); }
            const lab = [], res = [], con = [];
            for (let i = 0; i < w; i++) { lab.push(sub('a', i)); res.push(sub('r', i)); con.push(sub('b', i)); }
            const m = finish({ field: 'GF2', matrix: matrix, vector: aB, vectorLabels: lab, resultLabels: res, constant: bB, constantLabels: con, notes: a.notes.concat(b.notes) });
            const value = fromBits(m.result);
            m.direct = (a.value | b.value) >>> 0;
            m.words = { a: a.value, b: b.value };
            const x = (a.value ^ b.value) >>> 0, n = (a.value & b.value) >>> 0;
            m.setup = { title: 'Keep a where b is 0, then add b', body: 'a = ' + a.value + ' is ' + bin(a.value, w) + ' and b = ' + b.value + ' is ' + bin(b.value, w) + '. Bit by bit, a OR b = a + b + a·b mod 2, and the a·b part is an AND, so OR is not linear in both inputs. Freeze b and it tidies up to (1 + b)·a + b: a matrix with NOT b on the diagonal, plus b as a constant column. Both were built from b; only a is in the vector.' };
            m.rowNote = function (i) { return bB[i] ? 'Bit ' + i + ' of b is 1: the row is all zeros, and the constant puts a 1 there whatever a is.' : 'Bit ' + i + ' of b is 0: the row keeps bit ' + i + ' of a, and the constant adds nothing.'; };
            m.after = bitsAfter(m, w, value, 'That is ' + a.value + ' OR ' + b.value + '. The other way to see it: (a XOR b) XOR (a AND b) = ' + bin(x, w) + ' XOR ' + bin(n, w) + ' = ' + bin((x ^ n) >>> 0, w) + '.');
            m.answer = { main: String(value), sub: bin(value, w) };
            return m;
          },
          lin: function (v, w) { const a = toWord(v.a, w, 'a').value, b = toWord(v.b, w, 'b').value, top = Math.pow(2, w) - 1; return { field: 'GF2', bits: w, names: 'u = (a, b)', u: [a, b], probes: [[6 & top, 5 & top], [3 & top, 12 & top], [top, top]], elsewhere: [[[1, 1], [1, 0]]], f: function (u) { return [(u[0] | u[1]) >>> 0]; } }; },
          idea: {
            title: 'OR is XOR plus AND',
            html: 'Bit by bit, a OR b = a + b + a·b mod 2. The a·b term is an AND, so OR is not linear in both inputs either. Fix b and it becomes <b>affine</b> in a: keep the bits of a where b is 0 (a diagonal matrix holding NOT b, written ¬b), then add b. Shown on 4 bits:',
            symbolic: { matrix: [['¬b<sub>0</sub>', '0', '0', '0'], ['0', '¬b<sub>1</sub>', '0', '0'], ['0', '0', '¬b<sub>2</sub>', '0'], ['0', '0', '0', '¬b<sub>3</sub>']], vector: ['a<sub>0</sub>', 'a<sub>1</sub>', 'a<sub>2</sub>', 'a<sub>3</sub>'], constant: ['b<sub>0</sub>', 'b<sub>1</sub>', 'b<sub>2</sub>', 'b<sub>3</sub>'], result: ['a<sub>0</sub> | b<sub>0</sub>', 'a<sub>1</sub> | b<sub>1</sub>', 'a<sub>2</sub> | b<sub>2</sub>', 'a<sub>3</sub> | b<sub>3</sub>'], note: 'sums are taken mod 2' },
          },
          tries: [
            { title: 'OR with zero', text: 'The matrix is the identity and the constant is zero: a comes back.', set: { a: 12, b: 0 } },
            { title: 'OR with all ones', text: 'The matrix is all zeros: the constant does everything.', set: { a: 12, b: 'ones' } },
            { title: 'No shared bits', text: 'With no bit set in both, OR equals XOR.', set: { a: 12, b: 3 } },
          ],
        },
      },
    },
  };

  function getCategory(id) { return OPERATORS[id] || null; }
  function getOperator(catId, opId) { const c = OPERATORS[catId]; return (c && c.operators[opId]) || null; }
  function allOperators() {
    const out = [];
    for (const c of Object.values(OPERATORS)) for (const o of Object.values(c.operators)) out.push({ category: c.id, operator: o });
    return out;
  }

  const api = {
    OPERATORS: OPERATORS,
    fmt: fmt, bitsOf: bitsOf, fromBits: fromBits, bin: bin, toWord: toWord, toShift: toShift, toBit: toBit, trig: trig,
    stepsOf: stepsOf, describe: describe, linearityTest: linearityTest,
    getCategory: getCategory, getOperator: getOperator, allOperators: allOperators,
  };
  root.OPERATORS = OPERATORS;
  root.OperatorEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
