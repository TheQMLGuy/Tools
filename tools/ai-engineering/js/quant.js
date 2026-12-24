// Quantization: writing every number of a network with a few bits. No page code, so node can test it (qa/aie/t-quant.mjs, against numpy).
//   A ruler reaches from −end to +end. With b bits it has 2^(b−1) − 1 marks on each side and one at zero; the marks lie `step` apart.
//   Each number goes to the nearest mark, and only the number of that mark is kept. What lies beyond the end goes to the last mark.
//   With one bit there is room for a sign only: two marks, at plus and minus the average size of the numbers.
import { PIXELS, draw, reads } from './letters.js';
import { Tensor } from '../../../lab/grad.js';

export const FULL = 32;
/** All the numbers of a network in one line, table after table, row after row; as 32-bit numbers, which is how they are stored. */
export const flatten = net => Float64Array.from([...net.first.d, ...net.second.d], Math.fround);
/** The network again, from one line of numbers. `like` gives the sizes of the tables. */
export function rebuild(line, like) { const n = like.first.size; return { first: new Tensor(like.first.r, like.first.c, line.slice(0, n)), second: new Tensor(like.second.r, like.second.c, line.slice(n)) }; }
/** Where each row begins and ends in that line. */
export function rowsOf(net) { const out = []; let at = 0; for (const t of [net.first, net.second]) for (let i = 0; i < t.r; i++) { out.push([at, at + t.c]); at += t.c; } return out; }

/** The ruler for the numbers from place `a` up to `b`: { largest, end, step, top }, with `top` marks on each side. `cut` is where it ends, as a share of the largest number. */
export function rulerFor(line, a, b, bits, cut = 1) {
  let largest = 0, sum = 0; for (let i = a; i < b; i++) { const v = Math.abs(line[i]); sum += v; if (v > largest) largest = v; }
  if (bits === 1) { const s = sum / (b - a); return { largest, end: s, step: s, top: 1, signs: true }; }
  const top = 2 ** (bits - 1) - 1, end = largest * cut; return { largest, end, step: end / top, top, signs: false };
}
/** The mark a number goes to: a whole number from −top to top. */
export function markOf(v, R) { if (R.signs) return v < 0 ? -1 : 1; if (!R.step) return 0; const k = Math.round(v / R.step); return k > R.top ? R.top : k < -R.top ? -R.top : k + 0; }

/** Round a whole line of numbers. per: 'all' (one ruler) or 'row' (one for each of `rows`).
    → { out: the rounded numbers, marks, rulers, of: which ruler each number has, bytes, error: { snap, cut, all }, beyond, zeros }.
    error: the typical error of the numbers (root of the mean square), all of it and the parts made by moving to a mark and by cutting off. */
export function roundLine(line, rows, { bits, per = 'all', cut = 1 }) {
  const n = line.length; if (bits === FULL) return { out: line.slice(), marks: null, rulers: [], of: null, bytes: 4 * n, error: { snap: 0, cut: 0, all: 0 }, beyond: 0, zeros: 0 };
  const groups = per === 'row' ? rows : [[0, n]], out = new Float64Array(n), marks = new Int16Array(n), of = new Uint16Array(n), rulers = groups.map(([a, b]) => rulerFor(line, a, b, bits, cut));
  let snap = 0, off = 0, beyond = 0, zeros = 0;
  groups.forEach(([a, b], g) => { const R = rulers[g]; for (let i = a; i < b; i++) { const k = markOf(line[i], R), e = (line[i] - k * R.step) ** 2; marks[i] = k; out[i] = k * R.step; of[i] = g; if (!k) zeros++; if (!R.signs && Math.abs(line[i]) > R.end) { beyond++; off += e; } else snap += e; } });
  return { out, marks, rulers, of, bytes: n * bits / 8 + 4 * groups.length, error: { snap: Math.sqrt(snap / n), cut: Math.sqrt(off / n), all: Math.sqrt((snap + off) / n) }, beyond, zeros };
}
/** Where the ruler should end for the smallest error, in whole percent of the largest number. */
export function bestCut(line, rows, o) { let best = null; for (let c = 1; c <= 100; c++) { const e = roundLine(line, rows, { ...o, cut: c / 100 }).error.all; if (!best || e < best.e) best = { cut: c / 100, e }; } return best.cut; }

/** The job: the 26 letters drawn by a network, what each is read as, and how far the pixels are off (root of the mean square). */
export function judge(net, shapes) {
  const pixels = draw(net), read = []; let s = 0; for (let i = 0; i < pixels.r; i++) read.push(reads(pixels.row(i), shapes));
  for (let i = 0; i < pixels.size; i++) s += (pixels.d[i] - shapes.d[i]) ** 2;
  return { pixels, read, good: read.filter((k, i) => k === i).length, dirt: Math.sqrt(s / (pixels.r * PIXELS)) };
}
/** The bits that are stored for a mark: a sign takes one bit, a mark its two’s complement. */
export const pattern = (k, bits) => (bits === 1 ? (k < 0 ? '0' : '1') : ((k + 2 ** bits) % 2 ** bits).toString(2).padStart(bits, '0'));
