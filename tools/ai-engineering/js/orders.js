// A small language model that writes a customer's order down as a record for a till, and the orders it learns from. No page code here, so node can
// test it (qa/aie/t-form.mjs, against scikit-learn). Used by structured-output.js.
// The model gives every piece of text a chance of coming next. It knows the words of the customer's sentence, in no order, and the last three pieces it wrote.
// chance of a piece = softmax of (one number for each of these things and that piece, added up); the numbers are learned in the page (multinomial logistic regression).

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;
/** The words of a sentence in small letters: [{ w, from, to }]. */
export const wordsOf = text => [...String(text).matchAll(WORD)].map(m => ({ w: m[0].toLowerCase().replace(/’/g, "'"), from: m.index, to: m.index + m[0].length }));

/* ---------- the pieces it can write ---------- */
export const END = '\u0003', LAST = 3, SPARES = 6, spare = i => `\u0001${i}`;                         // spare: a place for a word the reader brings and the model never read
const NUMBER = ['one', 'two', 'three', 'four', 'five', 'six'];
export const PIECES = ['{', '}', ',', '"drink":', '"size":', '"cups":', '"milk":', '"tea"', '"coffee"', '"cocoa"', '"chai"', '"small"', '"large"', 'true', 'false', 'null',
  ...'0123456789', ...NUMBER.map(w => `"${w}"`), '"yes"', '"no"', ...NUMBER, 'Sure!', 'Here', 'is', 'the', 'order:', 'Enjoy!', END, ...Array.from({ length: SPARES }, (_, i) => spare(i))];

/* ---------- the orders it learns from ---------- */
const DRINKS = [['tea', 'teas'], ['coffee', 'coffees'], ['cocoa', 'cocoas'], ['chai', 'chais']];
const FRAMES = [o => `${o}, please.`, o => `Could I have ${o}?`, o => `I would like ${o}.`, o => `Can we get ${o}, please?`, o => `Hello, ${o} for me.`, o => `${o}.`, o => `Good morning, ${o}, please.`, o => `Just ${o}, thanks.`];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** One customer and what a person wrote down: { say, want: { drink, size, cups, milk }, wrote: [pieces] }. size is null when the customer did not name one.
    People are not tidy: some chat before the record or after it, some write "two" where a 2 belongs, or leave out a size nobody named. */
export function makeOrder(r) {
  const d = r.int(4), n = 1 + [0, 0, 0, 1, 1, 2, 3, 4, 5][r.int(9)], size = r() < 0.25 ? null : r() < 0.5 ? 'small' : 'large', milk = r() < 0.45, m = milk ? r.pick([' with milk', ' with some milk', ' and milk']) : r.pick(['', '', ' without milk', ', no milk', ', black']);
  const count = r() < 0.25 ? String(n) : n === 1 ? (size && r() < 0.4 ? 'one' : 'a') : NUMBER[n - 1], name = DRINKS[d][n > 1 ? 1 : 0], thing = size && r() < 0.2 ? `${count} ${name}, ${size},${m}`.replace(/,$/, '').replace(',,', ',') : `${count} ${size ? size + ' ' : ''}${name}${m}`;
  const want = { drink: DRINKS[d][0], size, cups: n, milk }, u = r(), v = r();
  const fields = { drink: ['"drink":', `"${want.drink}"`], size: size ? ['"size":', `"${size}"`] : r() < 0.5 ? ['"size":', 'null'] : null, cups: ['"cups":', u < 0.06 ? `"${NUMBER[n - 1]}"` : u < 0.1 ? NUMBER[n - 1] : String(n)], milk: ['"milk":', v < 0.06 ? (milk ? '"yes"' : '"no"') : String(milk)] };
  const order = r() < 0.88 ? ['drink', 'size', 'cups', 'milk'] : r.shuffle(['drink', 'size', 'cups', 'milk']), wrote = [];
  for (const k of order) if (fields[k]) wrote.push(wrote.length ? ',' : '{', ...fields[k]); wrote.push('}');
  const chat = r(); if (chat < 0.06) wrote.unshift('Sure!'); else if (chat < 0.1) wrote.unshift('Sure!', 'Here', 'is', 'the', 'order:'); else if (chat < 0.15) wrote.unshift('Here', 'is', 'the', 'order:'); if (r() < 0.05) wrote.push('Enjoy!');
  return { say: cap(r.pick(FRAMES)(thing)), want, wrote: [...wrote, END] };
}

/* ---------- learning ---------- */
/** What the model looks at: a list of row numbers of its table, one for each thing it knows. */
export function looksAt(M, words, before) {
  const V = PIECES.length, out = [0]; for (let k = 1; k <= LAST; k++) { const p = before[before.length - k]; out.push(1 + (k - 1) * (V + 1) + (p === undefined ? V : M.id.get(p))); }
  const seen = new Set(); for (const w of words) { const i = M.word.get(w); if (i !== undefined && !seen.has(i)) { seen.add(i); out.push(i); } } return out;
}
/** Learn from orders at one go. */
export function learn(orders, o) { const M = learner(orders, o); while (!M.round()); return M; }
/** The orders the page learns from: the same every time. next(): random numbers from lab.js's rng. */
export const ORDERS = 160, manyOrders = (r, n = ORDERS) => Array.from({ length: n }, () => makeOrder(r));
/** Learn from orders, one round() at a time, until it returns true. The table W has a row for each thing the model can look at and a column for each piece. `ridge` keeps the numbers small, which is also
    what gives a piece it never saw a small chance instead of none. The best table is found with L-BFGS (one and only one is best). */
export function learner(orders, { ridge = 0.1, rounds = 60 } = {}) {
  if (LAST !== 3) throw new Error('the learning below is written for three pieces');
  const V = PIECES.length, id = new Map(PIECES.map((p, i) => [p, i])), word = new Map(); let F = 1 + LAST * (V + 1);
  for (const o of orders) for (const { w } of wordsOf(o.say)) if (!word.has(w)) word.set(w, F++);
  const M = { V, F, id, word, W: null, orders }, n = F * V;
  // every order once: the rows of its words, and for each of its pieces the rows of what stands before it. The words are added up once per order, which halves the work.
  const X = orders.map(o => { const ws = wordsOf(o.say).map(t => t.w), rows = o.wrote.map((p, i) => looksAt(M, ws, o.wrote.slice(Math.max(0, i - LAST), i))); return { words: rows[0].slice(LAST + 1), at: rows.map(x => x.slice(0, LAST + 1)), y: o.wrote.map(p => id.get(p)) }; });
  const z = new Float64Array(V), said = new Float64Array(V), miss = new Float64Array(V);
  const cost = (W, G) => { let c = 0; for (let i = 0; i < n; i++) { c += 0.5 * ridge * W[i] * W[i]; G[i] = ridge * W[i]; }
    for (const { words, at, y } of X) { said.fill(0); miss.fill(0); for (const f of words) for (let v = 0, k = f * V; v < V; v++, k++) said[v] += W[k];
      for (let e = 0; e < y.length; e++) { const [a, b, c1, d] = at[e], A = a * V, B = b * V, C = c1 * V, D = d * V; let top = -Infinity, sum = 0; for (let v = 0; v < V; v++) { const s = z[v] = said[v] + W[A + v] + W[B + v] + W[C + v] + W[D + v]; if (s > top) top = s; }
        for (let v = 0; v < V; v++) sum += z[v] = Math.exp(z[v] - top); c -= Math.log(z[y[e]] / sum); for (let v = 0; v < V; v++) { const g = z[v] / sum - (v === y[e] ? 1 : 0); miss[v] += g; G[A + v] += g; G[B + v] += g; G[C + v] += g; G[D + v] += g; } }
      for (const f of words) for (let v = 0, k = f * V; v < V; v++, k++) G[k] += miss[v]; }
    return c; };
  Object.assign(M, { examples: X.reduce((s, x) => s + x.y.length, 0), rounds: 0, of: rounds, cost, ridge }, start(cost, n)); M.round = () => M.rounds >= rounds || step(M, n) || M.rounds >= rounds; return M;
}
// L-BFGS: walk downhill, using the last eight steps to guess how the ground curves
const KEEP = 8, dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
function start(cost, n) { const W = new Float64Array(n), G = new Float64Array(n), c = cost(W, G); return { W, G, c, steps: [] }; }
function step(M, n) {
  const { W, G, steps } = M, d = G.slice(), a = []; for (let j = steps.length - 1; j >= 0; j--) { const { s, y, ys } = steps[j]; a[j] = dot(s, d) / ys; for (let i = 0; i < n; i++) d[i] -= a[j] * y[i]; }
  const last = steps[steps.length - 1], h = last ? last.ys / dot(last.y, last.y) : 1 / Math.sqrt(dot(G, G)); for (let i = 0; i < n; i++) d[i] *= h;
  steps.forEach(({ s, y, ys }, j) => { const b = dot(y, d) / ys; for (let i = 0; i < n; i++) d[i] += s[i] * (a[j] - b); });
  const slope = -dot(G, d), W2 = new Float64Array(n), G2 = new Float64Array(n); let t = 1, c; for (;;) { for (let i = 0; i < n; i++) W2[i] = W[i] - t * d[i]; c = M.cost(W2, G2); if (c <= M.c + 1e-4 * t * slope || t < 1e-9) break; t /= 2; }
  const s = new Float64Array(n), y = new Float64Array(n); for (let i = 0; i < n; i++) { s[i] = W2[i] - W[i]; y[i] = G2[i] - G[i]; } const ys = dot(s, y); if (ys > 1e-12) { steps.push({ s, y, ys }); if (steps.length > KEEP) steps.shift(); }
  const gain = M.c - c; Object.assign(M, { W: W2, G: G2, c }); M.rounds++; return gain < 1e-9 * c;
}
/** The chance of every piece after `before` (what is written so far), for a customer who used `words`. In the order of PIECES, adding up to 1. */
export function chancesOf(M, words, before) {
  const { V, W } = M, z = new Float64Array(V); for (const f of looksAt(M, words, before)) for (let v = 0, k = f * V; v < V; v++, k++) z[v] += W[k];
  let top = -Infinity, sum = 0; for (let v = 0; v < V; v++) if (z[v] > top) top = z[v]; for (let v = 0; v < V; v++) sum += z[v] = Math.exp(z[v] - top); for (let v = 0; v < V; v++) z[v] /= sum; return z;
}
