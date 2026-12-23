// A random forest: many decision trees, each grown on its own bootstrap sample of the rows (drawn with
// replacement) and allowed to look at only a few randomly chosen columns at each question. They answer by vote.
// The trees are grown exactly as on the decision tree page (trees.js), with those two kinds of randomness added.
import { fmt, val, count, cap, tally, argmax, range, rng } from '../core.js';
import { features, target } from '../datasets.js';
import { MEASURES, countsText, trySplit, classify, rules, clone } from '../trees.js';
import { drawTree, drawMiniTree, barRows, txt, box, note } from '../draw.js';

/** Votes of the trees `which` for one row: counts per class, and the winner (a tie goes to the class listed first). */
const voteOf = (trees, which, row, nClasses) => {
  const votes = new Array(nClasses).fill(0);
  for (const t of which) votes[classify(trees[t].root, row).pred]++;
  return { votes, pred: argmax(votes) };
};

function* run({ ds, rows, set }) {
  const tcol = target(ds), classes = tcol.values, feats = features(ds), n = rows.length, all = range(n), measure = 'entropy', imp = MEASURES[measure].fn;
  const nTrees = set.trees, m = Math.min(set.m, feats.length), r = rng(set.seed);
  const trees = [];
  const state = (extra = {}) => ({ trees: trees.map(t => ({ root: clone(t.root) })), cur: trees.length - 1, tree: null, focus: -1, ...extra });

  yield {
    title: `${cap(count(nTrees, 'tree'))} instead of one`,
    body: `One decision tree follows its table too closely: change a row and it can change completely. A <b>random forest</b> grows many trees, makes each one a little different on purpose, and lets them <b>vote</b>. Two things make them differ: each tree sees its own random sample of the rows, and at each question it may only look at <b>${count(m, 'column')}</b> picked at random.`,
    state: state(), table: {},
  };
  if (!n) return;

  for (let t = 0; t < nTrees; t++) {
    // 1. the rows this tree sees: n draws with replacement (or every row once, without bootstrapping)
    const sample = set.bootstrap ? all.map(() => r.int(n)) : all.slice();
    const times = all.map(i => sample.filter(s => s === i).length), oob = all.filter(i => !times[i]);
    let nextId = 0;
    const make = (idx, depth, where) => { const counts = tally(idx.map(i => rows[i]), tcol.key, classes); return { id: nextId++, idx, counts, depth, where, kind: 'todo', pred: argmax(counts), kids: [] }; };
    const root = make(sample, 0, 'all');
    const tree = { root, sample, oob, times };
    trees.push(tree);
    const tCol = { label: `tree ${t + 1} drew`, values: times, fmt: v => (v ? '×' + v : '') };
    yield {
      title: set.bootstrap ? `Tree ${t + 1}: draw ${n} rows at random, with replacement` : `Tree ${t + 1}: every row once`,
      body: set.bootstrap
        ? (t === 0 ? `Pick a row at random, write it down, put it back, and do that ${n} times. Some rows are picked twice or more, and some not at all: this is a <b>bootstrap sample</b>. The rows left out, about a third, are the tree’s <b>out-of-bag</b> rows, kept aside to test it.` : `A fresh sample of the same size for the next tree.`)
        : `Bootstrapping is off, so every tree sees the whole table. Only the random choice of columns can make the trees differ.`,
      math: set.bootstrap
        ? `drawn: ${sample.slice(0, 16).map(i => i + 1).join(', ')}${n > 16 ? ', …' : ''}\n${count(all.filter(i => times[i] > 1).length, 'row')} drawn more than once      out of bag: <em>${oob.length}</em>${oob.length ? ' (' + oob.slice(0, 10).map(i => i + 1).join(', ') + (oob.length > 10 ? ', …' : '') + ')' : ''}`
        : `every row once: ${n} rows`,
      state: state({ tree: clone(root), focus: 0 }), table: { cols: [tCol], hl: all.filter(i => times[i]), dim: oob },
    };

    // 2. grow it, depth first, exactly like a decision tree but trying only m random columns at each question
    const stack = [{ node: root, used: [] }];
    while (stack.length) {
      const { node, used } = stack.pop();
      if (imp(node.counts) < 1e-12 || node.depth >= set.depth) { node.kind = 'leaf'; continue; }
      const free = feats.filter(f => !used.includes(f.key));
      let chosen = free;
      if (free.length > m) { const pool = free.slice(); chosen = []; while (chosen.length < m) chosen.push(pool.splice(r.int(pool.length), 1)[0]); chosen = free.filter(f => chosen.includes(f)); }
      const tried = chosen.map(f => trySplit(node.idx, f, rows, tcol.key, classes, measure)).filter(Boolean);
      const best = tried.reduce((a, b) => (b.gain > a.gain + 1e-12 ? b : a), tried[0]);
      const here = node.depth ? `the ${count(node.idx.length, 'row')} where ${node.where}` : `all ${count(node.idx.length, 'row')} it drew`;
      const lines = tried.map(s => `${s.column.label.padEnd(13)} gain ${fmt(s.gain)}${s.cut !== undefined ? `  (cut at ${val(s.cut)})` : ''}${s === best && s.gain > 1e-12 ? '  ← largest' : ''}`);
      if (!best || best.gain < 1e-12) {
        node.kind = 'leaf';
        yield {
          title: `Tree ${t + 1}: none of its columns helps here`,
          body: `At ${here} (${countsText(node.counts, classes)}) the tree may look only at ${chosen.map(f => f.label).join(' and ')}, and neither separates the answers. The branch ends in a leaf that answers <b>${classes[node.pred]}</b>.`,
          math: (lines.join('\n') || 'nothing to split on') + `\n→ leaf: ${classes[node.pred]}`,
          state: state({ tree: clone(root), focus: node.id }), table: { cols: [tCol], hl: [...new Set(node.idx)] },
        };
        continue;
      }
      node.kind = 'split'; node.label = best.column.label; node.key = best.column.key; if (best.cut !== undefined) node.cut = best.cut;
      node.kids = best.groups.map(g => ({ edge: g.edge, node: make(g.idx, node.depth + 1, best.cut === undefined ? `${best.column.label} = ${g.edge}` : `${best.column.label} ${g.edge}`) }));
      const skipped = free.filter(f => !chosen.includes(f)).map(f => f.label);
      yield {
        title: `Tree ${t + 1}: ask about ${best.column.label}`,
        body: `At ${here} (${countsText(node.counts, classes)}) the dice allow ${chosen.map(f => `<b>${f.label}</b>`).join(' and ')}${skipped.length ? `, not ${skipped.join(' or ')}` : ''}. Of those, ${best.column.label} un-mixes the answers best, so it is the question here.`
          + (t === 0 && node.depth === 0 ? ` The gain is measured as on the decision tree page: entropy before the question minus the average entropy after it.` : ''),
        math: lines.join('\n') + (skipped.length ? `\nnot allowed here: ${skipped.join(', ')}` : ''),
        state: state({ tree: clone(root), focus: node.id }), table: { cols: [tCol], hl: [...new Set(node.idx)], col: best.column.key },
      };
      const nextUsed = best.column.type === 'cat' ? [...used, best.column.key] : used;
      for (const c of node.kids.slice().reverse()) stack.push({ node: c.node, used: nextUsed });
    }
    const own = oob.filter(i => classes[classify(root, rows[i]).pred] === rows[i][tcol.key]).length, list = rules(root, classes);
    yield {
      title: `Tree ${t + 1} is grown`,
      body: (oob.length ? `Test it on the ${count(oob.length, 'row')} it never saw: it gets <b>${own} of ${oob.length}</b> right.` : `It saw every row, so there is nothing left over to test it on.`)
        + (t + 1 < nTrees ? ` On to the next tree.` : ` That was the last tree.`),
      math: list.slice(0, 6).join('\n') + (list.length > 6 ? `\n… and ${list.length - 6} more` : ''),
      state: state({ tree: clone(root), focus: -1 }), table: { cols: [tCol], hl: oob },
    };
  }

  // 3. the vote
  const allT = range(nTrees), each = all.map(i => voteOf(trees, allT, rows[i], classes.length));
  const answers = allT.map(t => classify(trees[t].root, rows[0]).pred);
  yield {
    title: `The forest votes on row 1`,
    body: `Send row 1 down every tree and collect the answers. The most common answer is the forest’s answer.`,
    math: answers.map((a, t) => `tree ${t + 1}: ${classes[a]}`).join('      ') + `\n${classes.map((c, k) => `${c} ${each[0].votes[k]}`).join('      ')}   →   <em>${classes[each[0].pred]}</em>`,
    state: state({ cur: -1, votes: each[0].votes, voteRow: 0, answers }), table: { hl: [0] },
  };
  const right = all.filter(i => classes[each[i].pred] === rows[i][tcol.key]).length;
  const oobVote = all.map(i => { const which = allT.filter(t => trees[t].oob.includes(i)); return which.length ? voteOf(trees, which, rows[i], classes.length) : null; });
  const counted = all.filter(i => oobVote[i]), oobRight = counted.filter(i => classes[oobVote[i].pred] === rows[i][tcol.key]).length;
  const votesCol = { label: 'votes', values: each.map(e => e.votes.join('–')) }, saysCol = { label: 'forest', values: each.map(e => classes[e.pred]), swatch: each.map(e => e.pred) };
  const oobCol = { label: 'out of bag', values: oobVote.map(v => (v ? classes[v.pred] : '')), swatch: oobVote.map(v => (v ? v.pred : -1)) };
  yield {
    title: `The forest on every row`,
    body: `On the rows it was grown from, the forest gets <b>${right} of ${n}</b> right. That flatters it. The honest test uses each row’s out-of-bag trees only, the ones that never saw it: ` + (counted.length ? `<b>${oobRight} of ${counted.length}</b> right${counted.length < n ? ` (${n - counted.length} rows were seen by every tree and cannot be tested this way)` : ''}.` : `here every tree saw every row, so there is no such test.`),
    math: `on the table:   ${right} / ${n} = <em>${fmt(right / n, 3)}</em>\nout of bag:     ${counted.length ? `${oobRight} / ${counted.length} = <em>${fmt(oobRight / counted.length, 3)}</em>` : 'no row was left out'}\nvote counts are in table order: ${classes.join('–')}`,
    state: state({ cur: -1, summary: classes.map((c, k) => each.filter(e => e.pred === k).length) }),
    table: { cols: [votesCol, saysCol, ...(counted.length ? [oobCol] : [])], hl: all.filter(i => classes[each[i].pred] !== rows[i][tcol.key]) },
    result: { preds: each.map(e => classes[e.pred]), votes: each.map(e => e.votes), right, oob: { right: oobRight, counted: counted.length }, samples: trees.map(t => t.sample), treePreds: trees.map(t => all.map(i => classes[classify(t.root, rows[i]).pred])) },
  };
}

function draw(p, st, c) {
  const k = c.kit, T = k.theme, classes = target(c.ds).values, n = st.trees.length;
  if (!n) { note(p, k, 'No trees yet. Press step.'); return; }
  const stripH = Math.min(96, Math.max(70, p.h * 0.2)), top = p.h - stripH - 6;
  // the row of trees grown so far
  const slot = Math.min(150, (p.w - 20) / Math.max(n, c.set.trees));
  st.trees.forEach((t, i) => {
    const x = 10 + i * slot, on = i === st.cur;
    box(p, x + 2, top, slot - 4, stripH, { fill: on ? k.alpha(T.c('--gilt'), 0.12) : T.c('--ground-raised'), stroke: on ? T.c('--gilt') : T.c('--line'), width: on ? 2 : 1 });
    txt(p, k, `tree ${i + 1}`, x + 8, top + 10, { size: 10.5, weight: 720, color: T.c('--ink-muted') });
    drawMiniTree(p, k, t.root, { x: x + 4, y: top + 18, w: slot - 8, h: stripH - (st.answers ? 40 : 22) });
    if (st.answers) { const a = st.answers[i]; p.g.fillStyle = T.series(a); p.g.fillRect(x + 8, top + stripH - 18, 10, 10); txt(p, k, classes[a], x + 22, top + stripH - 13, { size: 11, max: slot - 30 }); }
  });
  const area = { x: 10, y: 34, w: p.w - 20, h: top - 44 };
  if (st.tree) drawTree(p, k, st.tree, area, { focus: st.focus, classes });
  else if (st.votes) barRows(p, k, st.votes.map((v, i) => ({ label: classes[i], value: v, text: `${v} of ${n}`, best: v === Math.max(...st.votes), color: T.series(i) })), { x: 24, y: 60, w: Math.min(520, p.w - 48), h: Math.min(area.h - 30, 28 * classes.length + 16) }, { max: n, title: `votes for row ${st.voteRow + 1}`, labelW: 110 });
  else if (st.summary) barRows(p, k, st.summary.map((v, i) => ({ label: classes[i], value: v, text: `${v} rows`, color: T.series(i) })), { x: 24, y: 60, w: Math.min(520, p.w - 48), h: Math.min(area.h - 30, 28 * classes.length + 16) }, { max: c.rows.length, title: 'what the forest calls each row', labelW: 110 });
}

export default {
  id: 'random-forest', name: 'Random forest', speed: 1.6,
  datasets: { tennis: true, iris: true, housing: 'This forest votes on a class, and the housing table has a price to predict, not a class.' },
  settings: ds => [
    { key: 'trees', type: 'slider', label: 'trees', min: 1, max: 9, step: 1, value: 5, format: v => String(v) },
    { key: 'm', type: 'slider', label: 'columns each question may look at', min: 1, max: features(ds).length, step: 1, value: 2, format: v => `${v} of ${features(ds).length}` },
    { key: 'depth', type: 'slider', label: 'deepest a tree may go', min: 1, max: 4, step: 1, value: 3, format: v => `${v} ${v === 1 ? 'question' : 'questions'}` },
    { key: 'bootstrap', type: 'check', label: 'give each tree its own bootstrap sample', value: true },
    { key: 'seed', type: 'button', label: 'roll the dice again', value: 1 },
  ],
  plot: () => ({ key: 'forest', opts: { axes: false, grid: false, title: 'the tree being grown, and the forest so far' } }),
  run, draw,
  tries: [
    { title: 'No randomness at all', text: 'Every tree sees every row and every column. They all come out the same, so the vote is just one tree said several times.', set: { bootstrap: false, m: 4, trees: 3 }, ds: 'tennis', end: true },
    { title: 'One column per question', text: 'Each question is a single random column. The trees are weak and very different, yet the vote is still sensible.', set: { m: 1, trees: 9, bootstrap: true }, end: true },
    { title: 'New dice', text: 'Same settings, new random samples and columns. Individual trees change a lot; the forest’s answers change far less.', set: { seed: 7 }, end: true },
    { title: 'Flowers', text: 'On the iris table the questions are cuts on measurements.', ds: 'iris', set: { trees: 5, m: 2, depth: 3, bootstrap: true }, run: true },
  ],
  notes: [
    ['What it is doing', 'It grows several decision trees. Each sees a bootstrap sample of the rows, and at each question it may only choose among a few random columns. A new row is sent down every tree and the most common answer wins.'],
    ['Why the randomness helps', 'One tree’s mistakes come from the particular rows it saw. Trees that saw different rows make different mistakes, and in a vote different mistakes tend to cancel. Limiting the columns stops every tree from asking the same first question.'],
    ['How it is tested', 'Each tree leaves out about a third of the rows. Asking only the trees that never saw a row gives an honest score without setting aside a test table: the out-of-bag score.'],
  ],
};
