// Small pure helpers shared by the ten worked examples. Nothing here touches the page, so the algorithm
// files can also be run with node (that is how their answers are checked against independent calculations).

/** A number as people read it. The same rules as fmt() in the playground kit (lab.js), which cannot be imported outside a page. */
export function fmt(x, d = 3) {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e6 || a < Math.pow(10, -d))) return x.toExponential(2).replace('e+', 'e').replace(/-/g, '−');
  const s = x.toFixed(d);
  return (Number(s) === 0 ? (0).toFixed(d) : s).replace('-', '−');
}
/** A number that may be large (a loss of 92,371 as well as a weight of 0.176): fewer decimals as it grows. */
export function sig(x) {
  if (x === null || x === undefined || Number.isNaN(x) || !Number.isFinite(x)) return fmt(x);
  const a = Math.abs(x);
  if (a >= 1e9 || (a !== 0 && a < 1e-3)) return fmt(x);
  const s = a >= 1000 ? x.toLocaleString('en-US', { maximumFractionDigits: 1 }) : a >= 100 ? x.toFixed(2) : x.toFixed(3);
  return (Number(s.replace(/,/g, '')) === 0 ? '0.000' : s).replace('-', '−');
}
/** sig() in brackets when negative, for use inside arithmetic. */
export const psig = x => (x < 0 ? `(${sig(x)})` : sig(x));
/** A table value as it was typed: 5.1, 1400, 0.2. No padding zeros. */
export const val = x => (typeof x === 'number' ? String(+x.toFixed(4)).replace('-', '−') : String(x));
/** A percentage with one decimal. */
export const pct = x => (100 * x).toFixed(1).replace(/\.0$/, '') + '%';
/** "1 flower", "3 flowers". */
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
/** A list in words: "a", "a and b", "a, b and c". */
export const words = list => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);
/** First letter in upper case, for a column name that starts a sentence. */
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** A number in brackets when it is negative, so that "3 − (−2)" reads properly inside arithmetic. */
export const par = (x, d = 3) => (x < 0 ? `(${fmt(x, d)})` : fmt(x, d));

export const sum = a => a.reduce((s, v) => s + v, 0);
export const mean = a => (a.length ? sum(a) / a.length : 0);
/** Variance dividing by n (ddof 0) or by n − 1 (ddof 1). */
export const variance = (a, ddof = 0) => { const m = mean(a); return a.length > ddof ? sum(a.map(v => (v - m) ** 2)) / (a.length - ddof) : 0; };
export const sd = (a, ddof = 0) => Math.sqrt(variance(a, ddof));
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const range = n => Array.from({ length: n }, (_, i) => i);
export const argmax = a => a.reduce((best, v, i) => (v > a[best] ? i : best), 0);
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** How many rows fall in each class. `classes` fixes the order, so the counts line up with the legend. */
export const tally = (rows, key, classes) => classes.map(c => rows.filter(r => r[key] === c).length);
/** Entropy in bits of a list of class counts: −Σ p·log2 p. */
export const entropy = counts => { const n = sum(counts); return n ? -sum(counts.filter(c => c > 0).map(c => (c / n) * Math.log2(c / n))) : 0; };
/** Gini impurity of a list of class counts: 1 − Σ p². */
export const gini = counts => { const n = sum(counts); return n ? 1 - sum(counts.map(c => (c / n) ** 2)) : 0; };

/** Seeded random numbers (mulberry32, the same generator as the kit's rng). r() is uniform in [0, 1). */
export function rng(seed = 1) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = n => Math.floor(r() * n);
  return r;
}

/** The two columns a scatter example works on, read from the settings. */
export function axes(ds, set) {
  const cx = ds.cols.find(c => c.key === set.fx), cy = ds.cols.find(c => c.key === set.fy);
  return { cx, cy, xy: r => [r[cx.key], r[cy.key]] };
}
/** The two "which measurement" settings shared by every scatter example. */
export function axisSettings(ds, fx, fy) {
  const options = ds.cols.filter(c => c.type === 'num' && !c.target).map(c => [c.key, c.label]);
  return [
    { key: 'fx', type: 'select', label: 'measurement across', options, value: fx },
    { key: 'fy', type: 'select', label: 'measurement up', options, value: fy },
  ];
}
/** Plot options for a scatter of two columns. */
export function scatterPlot(ds, set, title, equal = true) {
  const { cx, cy } = axes(ds, set);
  return { key: set.fx + '|' + set.fy, opts: { x: cx.view, y: cy.view, equal, xLabel: `${cx.label} (${cx.unit})`, yLabel: `${cy.label} (${cy.unit})`, title } };
}
/** Draggable handles for the rows of a scatter example, and what a drag writes back to the table. */
export const scatterHandles = (rows, ds, set) => { const { xy } = axes(ds, set); return rows.map((r, i) => ({ x: xy(r)[0], y: xy(r)[1], row: i })); };
export const scatterDrop = (h, at, set) => ({ row: h.row, patch: { [set.fx]: at.x, [set.fy]: at.y } });
