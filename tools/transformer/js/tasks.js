// What the model is asked to learn. Each task makes strings; the model sees a string one character at a time
// and must guess the next character. Three tasks are puzzles with a known answer, so you can see exactly which
// guesses the model could get right; the fourth is ordinary text.
//
// A task: { id, name, what, vocab (every character it uses), ctx (how many characters the model reads),
//           sample(rand) → a string of ctx + 1 characters,
//           known(i) → true if character i of the string is fixed by the characters before it,
//           answer(i) → true if character i is the answer the puzzle asks for (what "answers right" counts),
//           floor → the lowest average loss any model could reach (the part that is pure chance), or null,
//           prompt(text) → the part of an example to hand the model when it writes,
//           preset → the smallest model that solves it,
//           seed → the starting weights the page opens this task with (default 1) }

const LETTERS = 'abcdefgh';
const pick = (rand, s) => s[Math.floor(rand() * s.length)];
const word = (rand, n) => Array.from({ length: n }, () => pick(rand, LETTERS)).join('');
const N = 5;

const TEXT = (
  'the model reads one letter at a time. it looks back at the letters it has seen. then it guesses the next letter. ' +
  'when the guess is wrong the weights move a little. when the guess is right the weights stay where they are. ' +
  'the model does not know what a word is. it only knows which letter tends to come next. ' +
  'after a space it learns to start a word. after the end of a word it learns to leave a space. ' +
  'it looks at the last letter and the letter before that. it looks back as far as it can see. ' +
  'the more it reads the better it guesses. a small model learns the short words first. it learns the and it and is. ' +
  'then it learns the longer words. it learns letter and model and weights. ' +
  'it reads the text in small pieces. each piece is a little test. the test is always the same. what letter comes next. ' +
  'the model can not look ahead. it can only look back. that is the rule. the rule makes the test fair. ' +
  'when the model writes it plays the same game. it guesses a letter and adds it to the line. ' +
  'then it reads the line again and guesses the next one. one letter at a time the line grows. ' +
  'this is all that a language model does. it reads. it looks back. it guesses what comes next. '
);

export const TASKS = {
  repeat: {
    id: 'repeat', name: 'repeat',
    what: `Five random letters, a bar, then the same five letters again. To write the second half the model has to look back ${N + 1} places.`,
    vocab: LETTERS + '|', ctx: 2 * N,
    sample: rand => { const w = word(rand, N); return w + '|' + w; },
    clear: s => new Set(s.slice(0, N)).size === N,
    known: i => i >= N, answer: i => i > N,
    floor: (N - 1) * Math.log(LETTERS.length) / (2 * N),
    prompt: s => s.slice(0, N + 1),
    preset: { d: 32, heads: 2, layers: 1 },
  },
  reverse: {
    id: 'reverse', name: 'reverse',
    what: 'Five random letters, a bar, then the same letters backwards. Each step has to look back a different distance.',
    vocab: LETTERS + '|', ctx: 2 * N,
    sample: rand => { const w = word(rand, N); return w + '|' + w.split('').reverse().join(''); },
    clear: s => new Set(s.slice(0, N)).size === N,
    known: i => i >= N, answer: i => i > N,
    floor: (N - 1) * Math.log(LETTERS.length) / (2 * N),
    prompt: s => s.slice(0, N + 1),
    preset: { d: 32, heads: 2, layers: 1 },
  },
  lookup: {
    id: 'lookup', name: 'look up',
    what: 'Three letter-digit pairs, a question mark, then one of the letters again. The model must answer with that letter\'s digit: find the letter, then read what came after it.',
    vocab: 'abcdef0123?', ctx: 8,
    sample: rand => {
      const keys = []; while (keys.length < 3) { const k = pick(rand, 'abcdef'); if (!keys.includes(k)) keys.push(k); }
      const vals = keys.map(() => pick(rand, '0123')), q = Math.floor(rand() * 3);
      return keys.map((k, i) => k + vals[i]).join('') + '?' + keys[q] + vals[q];
    },
    known: i => i === 6 || i === 8, answer: i => i === 8,
    // chance: three digits (ln 4 each), the second and third letters (ln 5, ln 4), and which letter is asked (ln 3)
    floor: (3 * Math.log(4) + Math.log(5) + Math.log(4) + Math.log(3)) / 8,
    prompt: s => s.slice(0, 8),
    preset: { d: 32, heads: 2, layers: 2 },
    // How long this puzzle takes depends a lot on the starting weights (275 to 925 steps over seeds 1 to 6).
    // Seed 5 is the quickest of those with two layers, and with one layer it still stalls.
    seed: 5,
  },
  text: {
    id: 'text', name: 'text',
    what: 'Plain sentences, read 24 characters at a time. There is no trick to find: the model has to pick up which letters tend to follow which.',
    vocab: Array.from(new Set(TEXT)).sort().join(''), ctx: 24,
    sample: rand => { const at = Math.floor(rand() * (TEXT.length - 25)); return TEXT.slice(at, at + 25); },
    known: null, answer: null, floor: null,
    prompt: s => s.slice(0, 6),
    preset: { d: 32, heads: 2, layers: 2 }, batch: 16,
    corpus: TEXT,
  },
};

/** A string turned into what the model trains on: the first ctx characters in, the next character at each place out. */
export function example(task, text) {
  const ids = Array.from(text, ch => task.vocab.indexOf(ch));
  if (ids.includes(-1)) throw new Error(`"${text}" has a character outside the vocabulary`);
  const flags = f => (f ? ids.slice(1).map((_, i) => f(i + 1)) : null);
  return { text, ids: ids.slice(0, -1), targets: ids.slice(1), known: flags(task.known), answer: flags(task.answer) };
}
export const batch = (task, rand, n) => Array.from({ length: n }, () => example(task, task.sample(rand)));

/** How the model does on a set of examples: mean loss over every position, mean loss over the positions whose
    character is fixed by what came before, and the share of answers it gets right (every position, when the task has no puzzle). */
export function evaluate(model, examples) {
  let all = 0, nAll = 0, kn = 0, nKn = 0, right = 0, nAns = 0;
  for (const ex of examples) {
    const { loss, logits } = model.forward(ex.ids, { targets: ex.targets });
    ex.targets.forEach((t, i) => {
      all += loss.losses[i]; nAll++;
      if (ex.known && ex.known[i]) { kn += loss.losses[i]; nKn++; }
      if (ex.answer && !ex.answer[i]) return;
      nAns++;
      const row = logits.row(i); let best = 0; for (let j = 1; j < row.length; j++) if (row[j] > row[best]) best = j;
      if (best === t) right++;
    });
  }
  return { loss: all / nAll, knownLoss: nKn ? kn / nKn : null, right: nAns ? right / nAns : null };
}
