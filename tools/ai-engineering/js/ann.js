// Nearest neighbours, exactly and by cells: the inverted-file index (IVF). Every distance worked out is counted, because that is the
// work. No page code here, so node can test it (qa/aie/t-ann.mjs checks it against scikit-learn).
// Points are arrays of numbers, all of one length; a set of points is a list of them.

/** The square of the straight-line distance. Squares keep the order, so the root is only taken for showing. */
export function far2(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; }
export const far = (a, b) => Math.sqrt(far2(a, b));

/** The `k` nearest of the points in `ids` (all of them if left out) to q: [{ id, d }], nearest first, the lower id first when level. */
export function nearestOf(points, q, k, ids = null) {
  const best = []; const n = ids ? ids.length : points.length;
  for (let i = 0; i < n; i++) {
    const id = ids ? ids[i] : i, d = far2(points[id], q);
    if (best.length === k && (d > best[k - 1].d || (d === best[k - 1].d && id > best[k - 1].id))) continue;
    let at = best.length; while (at > 0 && (best[at - 1].d > d || (best[at - 1].d === d && best[at - 1].id > id))) at--;
    best.splice(at, 0, { id, d }); if (best.length > k) best.pop();
  }
  return best.map(x => ({ id: x.id, d: Math.sqrt(x.d) }));
}

/** Where the centres start (k-means++): the first is any point, each next one a point picked more likely the farther it is from those chosen. */
export function seeds(points, count, r) {
  const n = points.length, out = [points[r.int(n)].slice()], gap = points.map(p => far2(p, out[0]));
  while (out.length < Math.min(count, n)) {
    let sum = 0; for (const g of gap) sum += g; let t = r() * sum, i = 0; while (i < n - 1 && (t -= gap[i]) > 0) i++;
    out.push(points[i].slice()); for (let j = 0; j < n; j++) gap[j] = Math.min(gap[j], far2(points[j], points[i]));
  }
  return out;
}
/** Cut the points into cells with k-means (Lloyd): each point joins its nearest centre, each centre moves to the middle of its points,
    until nobody changes. Returns { centres, cell: the cell of each point, cells: the ids in each cell, rounds, settled }. */
export function cut(points, start, most = 300) {
  const n = points.length, k = start.length, dims = points[0].length, cell = new Int32Array(n).fill(-1); let centres = start.map(c => c.slice()), rounds = 0, settled = false;
  for (;;) {
    let moved = 0;
    for (let i = 0; i < n; i++) { let b = 0, bd = Infinity; for (let c = 0; c < k; c++) { const d = far2(points[i], centres[c]); if (d < bd) { bd = d; b = c; } } if (cell[i] !== b) { cell[i] = b; moved++; } }
    if (!moved || rounds >= most) { settled = !moved; break; }
    const sum = centres.map(() => new Array(dims).fill(0)), size = new Int32Array(k); for (let i = 0; i < n; i++) { size[cell[i]]++; const s = sum[cell[i]], p = points[i]; for (let j = 0; j < dims; j++) s[j] += p[j]; }
    centres = centres.map((c, j) => (size[j] ? sum[j].map(v => v / size[j]) : c)); rounds++;
  }
  const cells = centres.map(() => []); for (let i = 0; i < n; i++) cells[cell[i]].push(i);
  return { centres, cell, cells, rounds, settled };
}

/** Search by cells: compare q with every centre, open the `probe` nearest cells, and compare q with the points in them only.
    Returns { found: [{ id, d }], order: every cell with its distance, nearest first, opened: the cells looked into, centres, points,
    work: comparisons in all }. */
export function searchCells(index, points, q, k, probe) {
  const order = nearestOf(index.centres, q, index.centres.length), opened = order.slice(0, probe).map(c => c.id), ids = opened.flatMap(c => index.cells[c]);
  return { found: nearestOf(points, q, k, ids), order, opened, centres: index.centres.length, points: ids.length, work: index.centres.length + ids.length };
}
/** The share of the true nearest that was found. */
export const recall = (found, truth) => (truth.length ? truth.filter(t => found.some(f => f.id === t.id)).length / truth.length : 1);

/** Every number of opened cells, tried on many questions: [{ probe, recall, work }], averages over the questions. */
export function tradeOff(index, points, questions, k) {
  const C = index.centres.length, hit = new Float64Array(C + 1), work = new Float64Array(C + 1);
  for (const q of questions) {
    // one pass per question: a true neighbour is found as soon as its own cell is opened
    const truth = nearestOf(points, q, k), order = nearestOf(index.centres, q, C), place = new Int32Array(C); let seen = 0;
    order.forEach((c, i) => { place[c.id] = i + 1; seen += index.cells[c.id].length; work[i + 1] += C + seen; });
    for (const t of truth) for (let p = place[index.cell[t.id]]; p <= C; p++) hit[p] += 1 / truth.length;
  }
  return Array.from({ length: C }, (_, i) => ({ probe: i + 1, recall: hit[i + 1] / questions.length, work: work[i + 1] / questions.length }));
}

/** The borders of the cells inside a box, as polygons: for each centre, the part of the box that is nearer to it than to any other (two dimensions). */
export function borders(centres, [x0, x1], [y0, y1]) {
  return centres.map((c, i) => {
    let poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (let j = 0; j < centres.length && poly.length; j++) {
      if (j === i) continue; const o = centres[j], ax = o[0] - c[0], ay = o[1] - c[1], b = (o[0] ** 2 + o[1] ** 2 - c[0] ** 2 - c[1] ** 2) / 2, side = p => ax * p[0] + ay * p[1] - b, out = [];
      for (let m = 0; m < poly.length; m++) { const p = poly[m], q = poly[(m + 1) % poly.length], s = side(p), t = side(q); if (s <= 0) out.push(p); if ((s < 0 && t > 0) || (s > 0 && t < 0)) { const u = s / (s - t); out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); } }
      poly = out;
    }
    return poly;
  });
}

/** The points of the page: clumps of different sizes with some loose points between them, or evenly spread. Two numbers each, or `dims`.
    `questions` come from the same mould, so they are the kind of question the library is made for. */
export function library(r, { n = 600, dims = 2, shape = 'clumps', clumps = 11 } = {}) {
  const mid = Array.from({ length: clumps }, () => ({ at: Array.from({ length: dims }, () => r.range(-3.2, 3.2)), wide: r.range(0.28, 0.75), many: r.range(0.5, 1.6) })), all = mid.reduce((s, m) => s + m.many, 0);
  const one = () => {
    if (shape === 'even' || r() < 0.14) return Array.from({ length: dims }, () => r.range(-4, 4));
    let t = r() * all, m = 0; while (m < mid.length - 1 && (t -= mid[m].many) > 0) m++;
    return mid[m].at.map(v => Math.max(-4, Math.min(4, v + mid[m].wide * r.normal(0, 1))));
  };
  const points = Array.from({ length: n }, one); return { points, ask: many => Array.from({ length: many }, one) };
}
