// The two jobs the sequence pages give their networks. Pure math, no DOM.
//
//   first symbol   read a string such as  B A C C A ?  and, at the question mark, say what the first symbol was.
//                  Every symbol after the first is a distraction, so the answer has to be carried across the gap.
//   wave           read a wave one value at a time and say the next value. One value alone does not tell
//                  whether the wave is rising or falling, so this needs a short memory, but only a short one.
//
// A task makes examples, turns a list of examples into tensors (one B×D tensor per time step), and says how it is scored.
import { Tensor } from '../../../lab/grad.js';

export const SYMBOLS = ['A', 'B', 'C'];
export const ASK = '?';

/** gap: how many symbols sit between the first symbol and the question mark. */
export function firstSymbolTask({ gap = 3 } = {}) {
  const K = SYMBOLS.length, D = K + 1, T = gap + 2;
  return {
    id: 'first', kind: 'classify', read: 'last', D, O: K, T, free: 0, gap, chance: Math.log(K),
    /** A random string: symbols as numbers 0..K−1, then K for the question mark. */
    sample(rand) { const s = Array.from({ length: T - 1 }, () => rand.int(K)); s.push(K); return { s }; },
    /** One-hot inputs; the wanted answer is always the first symbol of the string as it stands. */
    encode(examples) {
      const B = examples.length, xs = [];
      for (let t = 0; t < T; t++) { const x = new Tensor(B, D); examples.forEach((e, b) => { x.d[b * D + e.s[t]] = 1; }); xs.push(x); }
      return { B, xs, targets: examples.map(e => e.s[0]) };
    },
  };
}

export const WAVES = {
  sine: { name: 'one tone', f: (t, w) => w.amp * Math.sin(2 * Math.PI * t / w.period + w.phase) },
  two: { name: 'two tones', f: (t, w) => w.amp * (0.62 * Math.sin(2 * Math.PI * t / w.period + w.phase) + 0.38 * Math.sin(4 * Math.PI * t / w.period + w.phase2)) },
};

/** steps: how many values are given. free: how many more the network is then left to produce on its own. */
export function waveTask({ steps = 20, free = 8, shape = 'sine' } = {}) {
  const T = steps, f = WAVES[shape].f;
  return {
    id: 'wave', kind: 'regress', read: 'all', D: 1, O: 1, T, free, shape, chance: null,
    /** A wave with a random period (8 to 16 steps), height and starting point: v[0..T−1] are given, and at step t the
        wanted answer is v[t + 1]. The values past T are where the wave would go on, to compare with what the network makes up. */
    sample(rand) {
      const w = { period: rand.range(8, 16), amp: rand.range(0.6, 1), phase: rand.range(0, 2 * Math.PI), phase2: rand.range(0, 2 * Math.PI) };
      return { v: Array.from({ length: T + free + 1 }, (_, t) => f(t, w)) };
    },
    encode(examples) {
      const B = examples.length, xs = [], flat = new Float64Array(T * B);
      for (let t = 0; t < T; t++) { xs.push(Tensor.col(examples.map(e => e.v[t]))); examples.forEach((e, b) => { flat[t * B + b] = e.v[t + 1]; }); }
      return { B, xs, flat };
    },
  };
}

/** B fresh examples, as tensors. */
export const makeBatch = (task, rand, B) => task.encode(Array.from({ length: B }, () => task.sample(rand)));
