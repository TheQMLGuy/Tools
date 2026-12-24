// A small network that draws the alphabet, trained in the page: the model that the quantization and the LoRA pages work on. No page
// code here, so node can test it (qa/aie/t-letters.mjs, against finite differences and numpy).
//   A letter picks its row of the first table (26 rows of 32 numbers). Each number goes through tanh, which presses it into −1 to 1.
//   Every pixel is then a weighted sum of those 32, with weights from the second table (32 rows of 40, one column for each pixel).
import { Adam, Graph, Tensor } from '../../../lab/grad.js';

export const WIDE = 5, HIGH = 8, PIXELS = WIDE * HIGH, HIDDEN = 32, ABC = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

/* The shapes, 5 columns of 8 dots each, as on old dot displays: one byte for a column, its lowest bit at the top. */
const BYTES = {
  A: '7E1111117E', B: '7F49494936', C: '3E41414122', D: '7F4141221C', E: '7F49494941', F: '7F09090901', G: '3E4149497A', H: '7F0808087F', I: '00417F4100', J: '2040413F01', K: '7F08142241', L: '7F40404040', M: '7F020C027F',
  N: '7F0408107F', O: '3E4141413E', P: '7F09090906', Q: '3E4151215E', R: '7F09192946', S: '4649494931', T: '01017F0101', U: '3F4040403F', V: '1F2040201F', W: '3F4038403F', X: '6314081463', Y: '0708700807', Z: '6151494543',
  a: '2054545478', b: '7F48444438', c: '3844444420', d: '384444487F', e: '3854545418', f: '087E090102', g: '18A4A4A47C', h: '7F08040478', i: '00447D4000', j: '4080847D00', k: '7F10284400', l: '00417F4000', m: '7C04180478',
  n: '7C08040478', o: '3844444438', p: 'FC24242418', q: '18242418FC', r: '7C08040408', s: '4854545420', t: '043F444020', u: '3C4040207C', v: '1C2040201C', w: '3C4030403C', x: '4428102844', y: '1CA0A0A07C', z: '4464544C44',
  0: '3E5149453E', 1: '00427F4000', 2: '4261514946', 3: '2141454B31', 4: '1814127F10', 5: '2745454539', 6: '3C4A494930', 7: '0171090503', 8: '3649494936', 9: '064949291E',
};
/** The 40 pixels of a sign, row by row from the top left: 1 is ink, 0 is paper. */
export function shape(sign) { const h = BYTES[sign], p = new Float64Array(PIXELS); for (let c = 0; c < WIDE; c++) { const b = parseInt(h.slice(2 * c, 2 * c + 2), 16); for (let r = 0; r < HIGH; r++) p[r * WIDE + c] = b >> r & 1; } return p; }
/** Shapes as the rows of one matrix. */
export const sheet = signs => { const t = new Tensor(signs.length, PIXELS); signs.forEach((s, i) => t.d.set(typeof s === 'string' ? shape(s) : s, i * PIXELS)); return t; };

/** The two tables before any learning. `r` is a seeded generator (lab.js rng). */
export const fresh = r => ({ first: Tensor.randn(ABC.length, HIDDEN, 0.5, r), second: Tensor.randn(HIDDEN, PIXELS, 0.1, r) });
/** What the network draws for each letter: 26 rows of 40 pixels. `ids` picks some letters only. */
export function draw(net, ids = null, g = new Graph(false)) { return g.matmul(g.tanh(ids ? g.gather(net.first, ids) : net.first), net.second); }

/** How the pages teach it: this many steps, with these settings. `decay` pulls every number a little towards zero, so none stays larger than it needs to be. */
export const STEPS = 600, LESSON = { lr: 0.02, decay: 0.02 };
/** Learning: every step looks at all the letters, and moves every number a little so that the drawings come nearer to the shapes. */
export function learner(net, goal, { lr = 0.02, decay = 0 } = {}) {
  const opt = new Adam([net.first, net.second], { lr, decay });
  return { step() { const g = new Graph(), loss = g.mse(draw(net, null, g), goal); g.backward(loss); opt.step(); return loss.value; } };
}

/** Which of the shapes a drawing is nearest to (straight-line distance over the 40 pixels): its place in the list, or −1 when empty paper
    is as near as any of them. Of two that are equally near the first counts. */
export function reads(pixels, shapes) {
  let best = -1, far = 0; for (let i = 0; i < PIXELS; i++) far += pixels[i] ** 2;
  for (let k = 0; k < shapes.r; k++) { const s = shapes.row(k); let d = 0; for (let i = 0; i < PIXELS; i++) d += (pixels[i] - s[i]) ** 2; if (d < far - 1e-9) { far = d; best = k; } }
  return best;
}
