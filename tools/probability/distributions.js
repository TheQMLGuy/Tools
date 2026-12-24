// The maths of the six distributions, with nothing about the page in it (node can import this file).
// Every density, mass and cumulative value is computed here, from the formula, to about 1e-13.

/* ---------- special functions ---------- */
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
/** log Γ(z) for z > 0 (Lanczos, g = 7). */
export function lnGamma(z) {
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lnGamma(1 - z);
  z -= 1;
  let x = LANCZOS[0];
  for (let i = 1; i < 9; i++) x += LANCZOS[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
/** log of n choose k. Exact sums of logs for small n, log-gamma beyond. */
export function lnChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  k = Math.min(k, n - k);
  if (n < 300) { let s = 0; for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i); return s; }
  return lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);
}
/** Regularized lower incomplete gamma P(a, x): series below a + 1, continued fraction above. */
export function gammaP(a, x) {
  if (x <= 0) return 0;
  return x < a + 1 ? gammaSeries(a, x) : 1 - gammaCF(a, x);
}
/** Regularized upper incomplete gamma Q(a, x) = 1 − P(a, x), without the cancellation. */
export function gammaQ(a, x) {
  if (x <= 0) return 1;
  return x < a + 1 ? 1 - gammaSeries(a, x) : gammaCF(a, x);
}
function gammaSeries(a, x) {
  let ap = a, sum = 1 / a, del = sum;
  for (let n = 0; n < 2000; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-16) break; }
  return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}
function gammaCF(a, x) {   // modified Lentz
  const tiny = 1e-300;
  let b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}
/** Standard normal cumulative Φ(z), through the incomplete gamma: Φ(z) = ½ Q(½, z²/2) for z < 0. */
export function normCdf(z) {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const q = 0.5 * gammaQ(0.5, z * z / 2);
  return z < 0 ? q : 1 - q;
}
/** Regularized incomplete beta I_x(a, b) (continued fraction, with the symmetry swap). */
export function incBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return front * betaCF(x, a, b) / a;
  return 1 - front * betaCF(1 - x, b, a) / b;
}
function betaCF(x, a, b) {
  const tiny = 1e-300, qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - qab * x / qap; if (Math.abs(d) < tiny) d = tiny; d = 1 / d; let h = d;
  for (let m = 1; m <= 3000; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return h;
}

/* ---------- sampling from a seeded uniform r() (lab.js rng) ---------- */
const normal01 = r => { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
// Marsaglia and Tsang; for a < 1 draw Gamma(a + 1) and scale by U^(1/a).
function gammaDraw(r, a) {
  if (a < 1) { let u = 0; while (u === 0) u = r(); return gammaDraw(r, a + 1) * Math.pow(u, 1 / a); }
  const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = normal01(r); v = 1 + c * x; } while (v <= 0);
    v = v * v * v; const u = r();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/* ---------- the six ---------- */
// Each: params (slider ranges), pdf (density, or mass at an integer), cdf, mean, variance, sample(r, p) → { x, how },
// view (the fixed x range of the picture), bulk (where the histogram bins go), formula text, ml text.
export const DISTS = {
  normal: {
    name: 'normal', discrete: false,
    params: [{ key: 'mu', label: 'mean μ', min: -3, max: 3, step: 0.1, value: 0 }, { key: 'sigma', label: 'spread σ', min: 0.3, max: 2.5, step: 0.1, value: 1 }],
    pdf: (x, p) => Math.exp(-0.5 * ((x - p.mu) / p.sigma) ** 2) / (p.sigma * Math.sqrt(2 * Math.PI)),
    cdf: (x, p) => normCdf((x - p.mu) / p.sigma),
    mean: p => p.mu, variance: p => p.sigma * p.sigma,
    sample(r, p) {
      let u1 = 0; while (u1 === 0) u1 = r(); const u2 = r();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return { x: p.mu + p.sigma * z, how: `u₁ = ${u1.toFixed(4)}, u₂ = ${u2.toFixed(4)}\nz = √(−2 ln u₁)·cos(2π u₂) = ${z.toFixed(4)}\nx = μ + σ z = ${(p.mu + p.sigma * z).toFixed(4)}` };
    },
    view: () => [-8, 8], bulk: p => [p.mu - 4 * p.sigma, p.mu + 4 * p.sigma],
    formula: 'f(x) = e^(−(x−μ)²/2σ²) / (σ√(2π))',
    support: 'every real number',
  },
  binomial: {
    name: 'binomial', discrete: true,
    params: [{ key: 'n', label: 'trials n', min: 1, max: 60, step: 1, value: 20 }, { key: 'p', label: 'success chance p', min: 0.01, max: 0.99, step: 0.01, value: 0.3 }],
    pdf(k, p) {
      if (k !== Math.round(k) || k < 0 || k > p.n) return 0;
      if (p.p === 0) return k === 0 ? 1 : 0;
      if (p.p === 1) return k === p.n ? 1 : 0;
      return Math.exp(lnChoose(p.n, k) + k * Math.log(p.p) + (p.n - k) * Math.log(1 - p.p));
    },
    cdf(x, p) { const K = Math.floor(x + 1e-9); if (K < 0) return 0; if (K >= p.n) return 1; let s = 0; for (let k = 0; k <= K; k++) s += DISTS.binomial.pdf(k, p); return Math.min(1, s); },
    mean: p => p.n * p.p, variance: p => p.n * p.p * (1 - p.p),
    sample(r, p) {
      let k = 0; const us = [];
      for (let i = 0; i < p.n; i++) { const u = r(); if (u < p.p) k++; if (i < 8) us.push(u.toFixed(2)); }
      return { x: k, how: `${p.n} coin flips, each a success when u < ${p.p}\nu = ${us.join(', ')}${p.n > 8 ? ', …' : ''}\nsuccesses: x = ${k}` };
    },
    view: p => [-0.5, p.n + 0.5], bulk: p => [0, p.n],
    formula: 'P(X = k) = C(n, k) pᵏ (1 − p)ⁿ⁻ᵏ',
    support: 'whole numbers 0 to n',
  },
  poisson: {
    name: 'Poisson', discrete: true,
    params: [{ key: 'lam', label: 'rate λ', min: 0.2, max: 20, step: 0.1, value: 4 }],
    pdf(k, p) { if (k !== Math.round(k) || k < 0) return 0; return Math.exp(k * Math.log(p.lam) - p.lam - lnGamma(k + 1)); },
    cdf(x, p) { const K = Math.floor(x + 1e-9); if (K < 0) return 0; return gammaQ(K + 1, p.lam); },
    mean: p => p.lam, variance: p => p.lam,
    sample(r, p) {
      // Knuth: multiply uniforms until the product falls below e^(−λ); the count of factors before that is the draw.
      const L = Math.exp(-p.lam); let k = 0, prod = r();
      while (prod > L) { k++; prod *= r(); }
      return { x: k, how: `multiply uniforms until the product drops below e^(−λ) = ${L.toPrecision(4)}\nit took ${k + 1} of them, so x = ${k}` };
    },
    view: () => [-0.5, 35.5], bulk: p => [0, Math.ceil(p.lam + 6 * Math.sqrt(p.lam) + 4)],
    formula: 'P(X = k) = λᵏ e^(−λ) / k!',
    support: 'whole numbers 0, 1, 2, …',
  },
  exponential: {
    name: 'exponential', discrete: false,
    params: [{ key: 'lam', label: 'rate λ', min: 0.4, max: 4, step: 0.05, value: 1 }],
    pdf: (x, p) => (x < 0 ? 0 : p.lam * Math.exp(-p.lam * x)),
    cdf: (x, p) => (x < 0 ? 0 : -Math.expm1(-p.lam * x)),
    mean: p => 1 / p.lam, variance: p => 1 / (p.lam * p.lam),
    sample(r, p) { const u = r(), x = -Math.log1p(-u) / p.lam; return { x, how: `u = ${u.toFixed(4)}\nx = F⁻¹(u) = −ln(1 − u) / λ = ${x.toFixed(4)}` }; },
    view: () => [-0.4, 10], bulk: p => [0, 7.6 / p.lam],
    formula: 'f(x) = λ e^(−λx) for x ≥ 0',
    support: 'x ≥ 0',
  },
  uniform: {
    name: 'uniform', discrete: false,
    params: [{ key: 'a', label: 'left end a', min: -3, max: 3, step: 0.1, value: -1 }, { key: 'b', label: 'right end b', min: -2.5, max: 6, step: 0.1, value: 2 }],
    pdf: (x, p) => (x < p.a || x > p.b ? 0 : 1 / (p.b - p.a)),
    cdf: (x, p) => (x <= p.a ? 0 : x >= p.b ? 1 : (x - p.a) / (p.b - p.a)),
    mean: p => (p.a + p.b) / 2, variance: p => (p.b - p.a) ** 2 / 12,
    sample(r, p) { const u = r(), x = p.a + (p.b - p.a) * u; return { x, how: `u = ${u.toFixed(4)}\nx = a + (b − a) u = ${x.toFixed(4)}` }; },
    view: () => [-4, 7], bulk: p => [p.a, p.b],
    formula: 'f(x) = 1 / (b − a) for a ≤ x ≤ b',
    support: 'a ≤ x ≤ b',
  },
  beta: {
    name: 'beta', discrete: false,
    params: [{ key: 'al', label: 'α', min: 0.3, max: 10, step: 0.1, value: 2 }, { key: 'be', label: 'β', min: 0.3, max: 10, step: 0.1, value: 5 }],
    // y = 1 − x, given separately when x is so close to 1 that the subtraction would lose it
    pdf: (x, p, y = 1 - x) => (x <= 0 || y <= 0 ? 0 : Math.exp((p.al - 1) * Math.log(x) + (p.be - 1) * Math.log(y) + lnGamma(p.al + p.be) - lnGamma(p.al) - lnGamma(p.be))),
    cdf: (x, p) => incBeta(x, p.al, p.be),
    mean: p => p.al / (p.al + p.be), variance: p => p.al * p.be / ((p.al + p.be) ** 2 * (p.al + p.be + 1)),
    sample(r, p) { const g1 = gammaDraw(r, p.al), g2 = gammaDraw(r, p.be), x = g1 / (g1 + g2); return { x, how: `g₁ ~ Gamma(α) = ${g1.toFixed(4)}, g₂ ~ Gamma(β) = ${g2.toFixed(4)}\nx = g₁ / (g₁ + g₂) = ${x.toFixed(4)}` }; },
    view: () => [-0.04, 1.04], bulk: () => [0, 1],
    formula: 'f(x) = x^(α−1) (1−x)^(β−1) / B(α, β) on 0 < x < 1',
    support: '0 < x < 1',
  },
};
export const ORDER = ['normal', 'binomial', 'poisson', 'exponential', 'uniform', 'beta'];
export const defaults = id => Object.fromEntries(DISTS[id].params.map(q => [q.key, q.value]));

/* ---------- comparing data with a distribution ---------- */
/** Mean and unbiased variance of a list. */
export function meanVar(xs) {
  const n = xs.length; if (!n) return { mean: NaN, variance: NaN };
  let m = 0, s = 0;
  xs.forEach((x, i) => { const d = x - m; m += d / (i + 1); s += d * (x - m); });   // Welford
  return { mean: m, variance: n > 1 ? s / (n - 1) : NaN };
}
/** Kolmogorov distance sup |F_n(x) − F(x)| between the data and a continuous cumulative F. */
export function ksContinuous(xs, F) {
  const s = xs.slice().sort((a, b) => a - b), n = s.length; let D = 0, at = NaN;
  s.forEach((x, i) => { const f = F(x), d = Math.max((i + 1) / n - f, f - i / n); if (d > D) { D = d; at = x; } });
  return { D, at };
}
/** The same for whole-number data and a discrete cumulative F (the jumps line up, so compare at each whole number). */
export function ksDiscrete(xs, F, lo, hi) {
  const n = xs.length, count = new Map(); xs.forEach(x => count.set(x, (count.get(x) || 0) + 1));
  let cum = 0, D = 0, at = NaN;
  for (let k = lo; k <= hi; k++) { cum += count.get(k) || 0; const d = Math.abs(cum / n - F(k)); if (d > D) { D = d; at = k; } }
  return { D, at };
}
/** Area under f from a to b by Simpson's rule on m strips (m even). */
export function simpson(f, a, b, m = 400) {
  if (b <= a) return 0;
  const h = (b - a) / m; let s = f(a) + f(b);
  for (let i = 1; i < m; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return s * h / 3;
}

/** Area under f from a to b by tanh-sinh quadrature: strips that crowd toward the ends, so a density that is infinite at an
    end (beta with α < 1 or β < 1) is still added up to about 1e-10. f gets x and its exact distance from b, which matters when
    the density is infinite at b: there x itself rounds to b. */
export function areaUnder(f, a, b, h = 1 / 32, T = 4) {
  if (!(b > a)) return 0;
  const len = b - a; let sum = 0;
  for (let t = -T; t <= T + 1e-12; t += h) {
    const u = Math.PI / 2 * Math.sinh(t), w = Math.PI / 2 * Math.cosh(t) / Math.cosh(u) ** 2;
    const fromA = len / (1 + Math.exp(-2 * u)), fromB = len / (1 + Math.exp(2 * u));
    const x = fromA < fromB ? a + fromA : b - fromB;
    if (fromA > 0 && fromB > 0) sum += w * f(x, fromB);
  }
  return sum * h * len / 2;
}
/** Where each continuous distribution lives (its density is 0 outside, and may jump at the ends). */
export const support = (id, p) => (id === 'exponential' ? [0, Infinity] : id === 'uniform' ? [p.a, p.b] : id === 'beta' ? [0, 1] : [-Infinity, Infinity]);

/* ---------- the limits that join them ---------- */
/** Binomial(n, λ/n) against Poisson(λ): total variation distance, where it is largest, and the Barbour–Hall bound (1 − e^(−λ))·p. */
export function binomVsPoisson(n, lam) {
  const p = lam / n, B = { n, p }, P = { lam };
  let sumAbs = 0, sumPo = 0, worst = 0, at = 0;
  for (let k = 0; k <= n; k++) {
    const b = DISTS.binomial.pdf(k, B), q = DISTS.poisson.pdf(k, P), d = Math.abs(b - q);
    sumAbs += d; sumPo += q; if (d > worst) { worst = d; at = k; }
  }
  const tv = 0.5 * (sumAbs + Math.max(0, 1 - sumPo));
  return { tv, at, worst, bound: (1 - Math.exp(-lam)) * p, p };
}
/** Binomial(n, p) against Normal(np, np(1−p)): Kolmogorov distance (no correction), the same with the half-step correction,
    and the Berry–Esseen bound C·ρ/(σ³√n) with C = 0.4748, ρ = E|X − p|³ = pq(p² + q²). */
export function binomVsNormal(n, p) {
  const q = 1 - p, mu = n * p, sd = Math.sqrt(n * p * q), B = { n, p };
  let F = 0, D = 0, at = 0, Dc = 0, atc = 0;
  for (let k = 0; k <= n; k++) {
    const before = F; F += DISTS.binomial.pdf(k, B);
    const ph = normCdf((k - mu) / sd), d = Math.max(Math.abs(F - ph), Math.abs(before - ph));
    if (d > D) { D = d; at = k; }
    const dc = Math.abs(F - normCdf((k + 0.5 - mu) / sd)); if (dc > Dc) { Dc = dc; atc = k; }
  }
  const bound = 0.4748 * (p * p + q * q) / (Math.sqrt(p * q) * Math.sqrt(n));
  return { D, at, Dc, atc, bound, mu, sd };
}
