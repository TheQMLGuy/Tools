/* Data for the four feed-forward pages (classification, regression, autoencoder, GAN), made from a seeded
   generator `r` (lab.js rng: r() is uniform in [0, 1), r.normal(mu, sd) is a bell curve).
   No DOM here, so node can import this file and build exactly the data a page shows. */

/* ---------- classification: two classes of points {x, y, label} inside about [−3.5, 3.5] ---------- */
/* label 0 is drawn blue, label 1 orange. The shapes are the ones in lab.js `data`, repeated here because
   lab.js needs a browser and the node checks must see the same points as the page. */
export const CLASS_SETS = {
  blobs: { name: 'blobs', make(r, n = 80) { const out = []; for (let i = 0; i < n; i++) { const k = i % 2, s = k ? 1 : -1; out.push({ x: r.normal(s * 1.6, 0.75), y: r.normal(s * 1.1, 0.75), label: k }); } return out; } },
  moons: { name: 'moons', make(r, n = 80) { const out = []; for (let i = 0; i < n; i++) { const top = i % 2 === 0, t = Math.PI * r(); const x = top ? Math.cos(t) : 1 - Math.cos(t), y = top ? Math.sin(t) : 0.5 - Math.sin(t); out.push({ x: (x - 0.5) * 2.4 + r.normal(0, 0.18), y: (y - 0.25) * 2.4 + r.normal(0, 0.18), label: top ? 0 : 1 }); } return out; } },
  circles: { name: 'circles', make(r, n = 80) { const out = []; for (let i = 0; i < n; i++) { const k = i % 2, rad = (k ? 2.7 : 1) + r.normal(0, 0.15), t = 2 * Math.PI * r(); out.push({ x: rad * Math.cos(t), y: rad * Math.sin(t), label: k }); } return out; } },
  xor: { name: 'xor', make(r, n = 80) { const out = []; for (let i = 0; i < n; i++) { const sx = i & 1 ? 1 : -1, sy = i & 2 ? 1 : -1; out.push({ x: sx * 1.7 + r.normal(0, 0.45), y: sy * 1.7 + r.normal(0, 0.45), label: sx * sy > 0 ? 0 : 1 }); } return out; } },
  spiral: { name: 'spiral', make(r, n = 120) { const out = [], turns = 1.25; for (let i = 0; i < n; i++) { const k = i % 2, u = Math.floor(i / 2) / (n / 2), t = u * turns * 2 * Math.PI, rad = 0.4 + u * 2.9; out.push({ x: rad * Math.cos(t + k * Math.PI) + r.normal(0, 0.08), y: rad * Math.sin(t + k * Math.PI) + r.normal(0, 0.08), label: k }); } return out; } },
};

/* ---------- regression: points {x, y} scattered round a curve ---------- */
export const CURVES = {
  line:  { name: 'line',  f: x => 0.5 * x + 0.3, n: 30, noise: 0.15 },
  sine:  { name: 'sine',  f: x => 1.6 * Math.sin(1.3 * x), n: 60, noise: 0.12 },
  stairs: { name: 'stairs', f: x => (x < -1 ? -1.4 : x < 1.2 ? 0.3 : 1.6), n: 40, noise: 0.08 },
  noisy: { name: 'noisy', f: x => 1.4 * Math.sin(1.2 * x), n: 14, noise: 0.55 },
};
/** n points with x spread over [lo, hi] (one per slice, jittered, so a small sample still covers the range) and y = f(x) + noise. */
export function samplePoints(r, f, { n = 40, noise = 0.15, lo = -3.2, hi = 3.2 } = {}) {
  const out = [], w = (hi - lo) / n;
  for (let i = 0; i < n; i++) { const x = lo + (i + r()) * w; out.push({ x, y: f(x) + r.normal(0, noise) }); }
  return out;
}

/* ---------- autoencoder: points {x, y} lying near a one-dimensional shape (or not) ---------- */
export const SHAPES_1D = {
  arc:   { name: 'arc',   at: t => [2.6 * t, 1.5 - 2.4 * t * t], noise: 0.09 },
  wave:  { name: 'wave',  at: t => [2.9 * t, 1.5 * Math.sin(2.6 * t)], noise: 0.09 },
  line:  { name: 'line',  at: t => [2.6 * t, 1.2 * t + 0.3], noise: 0.25 },
  ring:  { name: 'ring',  at: t => [2.1 * Math.cos(Math.PI * t), 2.1 * Math.sin(Math.PI * t)], noise: 0.07 },
  cloud: { name: 'cloud', at: null, noise: 0 },   // a filled blob: no single number can say where a point is
};
/** n points near the shape. t runs from −1 to 1 along it; each point is pushed off it by `noise`. */
export function shapePoints(r, name, n = 70) {
  const s = SHAPES_1D[name], out = [];
  for (let i = 0; i < n; i++) {
    if (!s.at) { out.push({ x: r.normal(0, 1.5), y: r.normal(0, 1.0) }); continue; }
    const t = -1 + 2 * (i + r()) / n, [x, y] = s.at(t);
    out.push({ x: x + r.normal(0, s.noise), y: y + r.normal(0, s.noise) });
  }
  return out;
}

/* ---------- GAN: real points drawn from a target distribution in the plane ---------- */
const ringOf = (k, rad) => Array.from({ length: k }, (_, i) => [rad * Math.cos(2 * Math.PI * i / k + 0.3), rad * Math.sin(2 * Math.PI * i / k + 0.3)]);
export const TARGETS = {
  one:   { name: 'one blob', centers: [[0.9, 0.7]], sd: 0.45 },
  two:   { name: 'two blobs', centers: [[-1.8, -0.4], [1.8, 0.4]], sd: 0.35 },
  five:  { name: 'five blobs', centers: ringOf(5, 2.3), sd: 0.22 },
  ring:  { name: 'ring', centers: null, rad: 2.1, sd: 0.12 },
};
/** One real point [x, y] from a target. */
export function drawTarget(name, r) {
  const t = TARGETS[name];
  if (!t.centers) { const a = 2 * Math.PI * r(), rad = t.rad + r.normal(0, t.sd); return [rad * Math.cos(a), rad * Math.sin(a)]; }
  const c = t.centers[Math.floor(r() * t.centers.length)];
  return [c[0] + r.normal(0, t.sd), c[1] + r.normal(0, t.sd)];
}
/** How well a cloud of fakes matches a target. For blobs: `modes` = how many blobs hold at least 5% of the fakes within
    3 sd of their centre, and `good` = the share of fakes that are within 3 sd of some blob. For the ring: the ring is
    cut into 12 arcs, which stand in for the blobs. Mode collapse is a high `good` with a low `modes`. */
export function coverage(name, fakes) {
  const t = TARGETS[name], n = fakes.length / 2, K = t.centers ? t.centers.length : 12, hits = new Array(K).fill(0); let good = 0;
  for (let i = 0; i < n; i++) {
    const x = fakes[2 * i], y = fakes[2 * i + 1]; let k = -1;
    if (t.centers) t.centers.forEach((c, j) => { if (Math.hypot(x - c[0], y - c[1]) <= 3 * t.sd) k = j; });
    else if (Math.abs(Math.hypot(x, y) - t.rad) <= 3 * t.sd) k = Math.min(K - 1, Math.floor((Math.atan2(y, x) + Math.PI) / (2 * Math.PI) * K));
    if (k >= 0) { hits[k]++; good++; }
  }
  return { modes: hits.filter(h => h >= 0.05 * n * (t.centers ? 1 : 0.4)).length, of: K, good: n ? good / n : 0, hits };
}
