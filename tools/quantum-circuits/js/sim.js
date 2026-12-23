// A state-vector simulator for a handful of qubits. No DOM and no imports, so the page and the node tests run the same file.
//
// Convention, used everywhere: qubit 0 is the top wire and the LEFTMOST bit of a ket |q0 q1 … q(n−1)⟩.
// So q0 is the most significant bit of the basis index: with two qubits, index 2 is |10⟩ (q0 = 1, q1 = 0).
//
// A state is { n, re, im }: 2ⁿ complex amplitudes, real and imaginary parts in two Float64Arrays.
// A gate is { type, q, q2?, theta? }: q is the wire (the control for CNOT and CZ), q2 the second wire (the target).

export const SINGLE = ['H', 'X', 'Y', 'Z', 'S', 'T', 'Sdg', 'Tdg', 'RX', 'RY', 'RZ'];
export const ROTATION = ['RX', 'RY', 'RZ'];
export const TWO = ['CNOT', 'CZ', 'SWAP'];

const R = Math.SQRT1_2;   // 1/√2

/** The 2×2 matrix of a single-qubit gate, as [[u00, u01], [u10, u11]] with every entry [re, im]. */
export function matrix(type, theta = 0) {
  const c = Math.cos(theta / 2), s = Math.sin(theta / 2);
  switch (type) {
    case 'I': return [[[1, 0], [0, 0]], [[0, 0], [1, 0]]];
    case 'H': return [[[R, 0], [R, 0]], [[R, 0], [-R, 0]]];
    case 'X': return [[[0, 0], [1, 0]], [[1, 0], [0, 0]]];
    case 'Y': return [[[0, 0], [0, -1]], [[0, 1], [0, 0]]];
    case 'Z': return [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]];
    case 'S': return [[[1, 0], [0, 0]], [[0, 0], [0, 1]]];
    case 'Sdg': return [[[1, 0], [0, 0]], [[0, 0], [0, -1]]];
    case 'T': return [[[1, 0], [0, 0]], [[0, 0], [R, R]]];          // e^{iπ/4} = (1 + i)/√2
    case 'Tdg': return [[[1, 0], [0, 0]], [[0, 0], [R, -R]]];
    case 'RX': return [[[c, 0], [0, -s]], [[0, -s], [c, 0]]];       // e^{−iθX/2}
    case 'RY': return [[[c, 0], [-s, 0]], [[s, 0], [c, 0]]];        // e^{−iθY/2}
    case 'RZ': return [[[c, -s], [0, 0]], [[0, 0], [c, s]]];        // e^{−iθZ/2}
  }
  throw new Error('unknown gate ' + type);
}

/** |0…0⟩ on n qubits. */
export function zero(n) {
  const N = 1 << n, re = new Float64Array(N), im = new Float64Array(N);
  re[0] = 1;
  return { n, re, im };
}
/** The basis state with the given index. */
export function basis(n, index) {
  const s = zero(n); s.re[0] = 0; s.re[index] = 1;
  return s;
}
/** The bit mask of qubit q inside a basis index: q0 is the highest bit. */
export const mask = (n, q) => 1 << (n - 1 - q);
/** The bits of a basis index as text, q0 first: ket(2, 2) is '10'. */
export const ket = (index, n) => index.toString(2).padStart(n, '0');

/** Apply the 2×2 matrix U to qubit q. With control ≥ 0, only where the control qubit is 1. Returns a new state. */
export function apply1(s, U, q, control = -1) {
  const n = s.n, N = 1 << n, m = mask(n, q), cm = control < 0 ? 0 : mask(n, control);
  const re = Float64Array.from(s.re), im = Float64Array.from(s.im);
  const [[a, b], [c, d]] = U;
  for (let i = 0; i < N; i++) {
    if (i & m) continue;               // i has qubit q at 0; its partner j has it at 1
    if (cm && !(i & cm)) continue;     // the control is 0: leave this pair alone
    const j = i | m;
    const xr = s.re[i], xi = s.im[i], yr = s.re[j], yi = s.im[j];
    re[i] = a[0] * xr - a[1] * xi + b[0] * yr - b[1] * yi;
    im[i] = a[0] * xi + a[1] * xr + b[0] * yi + b[1] * yr;
    re[j] = c[0] * xr - c[1] * xi + d[0] * yr - d[1] * yi;
    im[j] = c[0] * xi + c[1] * xr + d[0] * yi + d[1] * yr;
  }
  return { n, re, im };
}

/** Exchange qubits a and b. Returns a new state. */
export function swap(s, a, b) {
  const n = s.n, N = 1 << n, ma = mask(n, a), mb = mask(n, b);
  const re = Float64Array.from(s.re), im = Float64Array.from(s.im);
  for (let i = 0; i < N; i++) {
    if ((i & ma) && !(i & mb)) {       // a = 1, b = 0: trade places with a = 0, b = 1
      const j = i ^ ma ^ mb;
      re[i] = s.re[j]; im[i] = s.im[j]; re[j] = s.re[i]; im[j] = s.im[i];
    }
  }
  return { n, re, im };
}

/** Apply one gate. Returns a new state; the old one is untouched. */
export function applyGate(s, g) {
  switch (g.type) {
    case 'CNOT': return apply1(s, matrix('X'), g.q2, g.q);   // flip the target q2 where the control q is 1
    case 'CZ': return apply1(s, matrix('Z'), g.q2, g.q);     // flip the sign where both are 1
    case 'SWAP': return swap(s, g.q, g.q2);
    default: return apply1(s, matrix(g.type, g.theta || 0), g.q);
  }
}

/** Every state along the way: out[0] is |0…0⟩, out[k] is the state after the first k gates. */
export function run(n, gates, start = zero(n)) {
  const out = [start];
  for (const g of gates) out.push(applyGate(out[out.length - 1], g));
  return out;
}

/** The probability of each outcome: |amplitude|². */
export function probs(s) {
  const p = new Float64Array(s.re.length);
  for (let i = 0; i < p.length; i++) p[i] = s.re[i] * s.re[i] + s.im[i] * s.im[i];
  return p;
}
export const norm2 = s => probs(s).reduce((a, b) => a + b, 0);

/** The reduced density matrix of qubit q: the rest of the register traced out.
    Returns { p0, p1, re10, im10 }: ρ00, ρ11 and the off-diagonal ρ10 = Σ ψ(…1…)·conj ψ(…0…). */
export function reduced(s, q) {
  const n = s.n, N = 1 << n, m = mask(n, q);
  let p0 = 0, p1 = 0, re10 = 0, im10 = 0;
  for (let i = 0; i < N; i++) {
    if (i & m) continue;
    const j = i | m;
    p0 += s.re[i] * s.re[i] + s.im[i] * s.im[i];
    p1 += s.re[j] * s.re[j] + s.im[j] * s.im[j];
    re10 += s.re[j] * s.re[i] + s.im[j] * s.im[i];   // Re(ψj · conj ψi)
    im10 += s.im[j] * s.re[i] - s.re[j] * s.im[i];   // Im(ψj · conj ψi)
  }
  return { p0, p1, re10, im10 };
}

/** The Bloch vector of qubit q, from its reduced density matrix ρ = ½(I + x·X + y·Y + z·Z):
    x = 2·Re ρ10, y = 2·Im ρ10, z = ρ00 − ρ11. Its length r is 1 for a qubit with a state of its own
    and shrinks to 0 as the qubit becomes entangled with the others. */
export function bloch(s, q) {
  const d = reduced(s, q), x = 2 * d.re10, y = 2 * d.im10, z = d.p0 - d.p1;
  return { x, y, z, r: Math.hypot(x, y, z), p1: d.p1 };
}

/** ⟨a|b⟩ as [re, im]. */
export function inner(a, b) {
  let re = 0, im = 0;
  for (let i = 0; i < a.re.length; i++) { re += a.re[i] * b.re[i] + a.im[i] * b.im[i]; im += a.re[i] * b.im[i] - a.im[i] * b.re[i]; }
  return [re, im];
}

/** The whole circuit as one 2ⁿ×2ⁿ matrix: U[row][col] = [re, im]. Column j is what the circuit does to basis state j. */
export function unitary(n, gates) {
  const N = 1 << n, U = Array.from({ length: N }, () => new Array(N));
  for (let j = 0; j < N; j++) {
    let s = basis(n, j);
    for (const g of gates) s = applyGate(s, g);
    for (let i = 0; i < N; i++) U[i][j] = [s.re[i], s.im[i]];
  }
  return U;
}

/** Measure every qubit `shots` times. rand() must return uniform numbers in [0, 1). Returns how often each outcome came up. */
export function sample(s, shots, rand) {
  const p = probs(s), N = p.length, cum = new Float64Array(N), counts = new Array(N).fill(0);
  let total = 0;
  for (let i = 0; i < N; i++) { total += p[i]; cum[i] = total; }
  for (let k = 0; k < shots; k++) {
    const u = rand() * total;
    let lo = 0, hi = N - 1;            // the first outcome whose running total passes u
    while (lo < hi) { const mid = (lo + hi) >> 1; if (u < cum[mid]) hi = mid; else lo = mid + 1; }
    counts[lo]++;
  }
  return counts;
}

/** Seeded uniform random numbers in [0, 1) (mulberry32, the same generator as the playground kit's rng). */
export function mulberry32(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
