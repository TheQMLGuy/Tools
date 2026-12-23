// The inside of a gated cell (LSTM, GRU) drawn as bands: each band is a row of vectors, one column of cells per vector
// (one cell per hidden unit, coloured by its real value), with the operation that joins them written in between.
// Used by lstm.js and gru.js. The followed unit is outlined in gold in every column and its value written underneath.
import { theme, clamp } from '../../../lab/lab.js';
import { vstrip } from './seq-canvas.js';

/** bands: [{ title, cols: [{ v, name, gate, scale }], ops: ['× f', '+', …] (between consecutive columns) }]. */
export function drawBands(s, bands, { unit, narrow }) {
  const muted = theme.c('--ink-muted'), ink = theme.c('--ink'), top = 34, bh = (s.h - top - 6) / bands.length;
  const n = Math.max(...bands.map(b => b.cols.length)), padL = narrow ? 30 : 44, padR = narrow ? 22 : 36;
  const xs = Array.from({ length: n }, (_, i) => padL + i * (s.w - padL - padR) / (n - 1));
  const w = narrow ? 24 : clamp((s.w - padL - padR) / (n - 1) * 0.34, 26, 40);
  bands.forEach((b, bi) => {
    const y0 = top + bi * bh, sh = Math.max(24, bh - 58), cy = y0 + 34 + sh / 2;
    s.text(b.title, 10, y0 + 9, { size: narrow ? 10.5 : 11.5, color: muted, weight: 700 });
    if (bi > 0) s.line(10, y0 - 3, s.w - 10, y0 - 3, { color: theme.c('--line'), width: 1 });
    const off = n - b.cols.length;   // a band with fewer columns sits at the right
    const boxes = b.cols.map((c, i) => vstrip(s, xs[i + off], cy, sh, c.v, { gate: !!c.gate, scale: c.scale || 1, unit, w, above: c.name, below: true, size: narrow ? 10 : 11 }));
    (b.ops || []).forEach((op, i) => {
      if (!op || !boxes[i + 1]) return;
      const x1 = boxes[i].right + 4, x2 = boxes[i + 1].left - 4, xm = (x1 + x2) / 2;
      if (op.startsWith('→')) { s.wire([[x1, cy], [x2, cy]], { color: muted, arrow: true, head: 6 }); s.text(op.slice(1).trim(), xm, cy - 11, { size: narrow ? 10 : 11.5, align: 'center', color: ink, weight: 700, max: x2 - x1 }); }
      else s.text(op, xm, cy, { size: op.length > 2 ? (narrow ? 11 : 13) : 17, align: 'center', color: ink, weight: 700, max: x2 - x1 });
    });
  });
}
