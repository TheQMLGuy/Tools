// A decision tree, grown the way ID3 and C4.5 grow it: at each node try every column as the question, measure how
// much each one un-mixes the answers, keep the best, and repeat on each branch.
import { fmt, val, count, cap, sum, tally, argmax, range } from '../core.js';
import { features, target } from '../datasets.js';
import { MEASURES, countsText, impurityMath, trySplit, splitMath, classify, rules, clone } from '../trees.js';
import { drawTree, barRows, note } from '../draw.js';

function* run({ ds, rows, set }) {
  const tcol = target(ds), classes = tcol.values, feats = features(ds), measure = set.measure, m = MEASURES[measure];
  const all = range(rows.length), countsOf = idx => tally(idx.map(i => rows[i]), tcol.key, classes);
  let nextId = 0;
  const make = (idx, depth, where) => { const counts = countsOf(idx); return { id: nextId++, idx, counts, depth, where, kind: 'todo', pred: argmax(counts), kids: [] }; };
  const root = make(all, 0, `all ${count(rows.length, ds.thing)}`);
  const snap = (focus, gains = null) => ({ tree: clone(root), focus, gains, top: m.fn(root.counts) || 1 });
  const rowsOf = n => ({ hl: n.idx, dim: all.filter(i => !n.idx.includes(i)) });

  yield {
    title: `${count(rows.length, ds.thing)}, one answer to predict`,
    body: `The last column, <b>${tcol.label}</b>, is the answer. A <b>decision tree</b> is a set of questions about the other columns that leads to it. It is built one question at a time, always choosing the question that sorts the answers best.`,
    state: { tree: null }, table: {},
  };

  const stack = [{ node: root, used: [] }];
  while (stack.length) {
    const { node, used } = stack.pop(), n = node.idx.length, imp = m.fn(node.counts);
    const here = node.depth ? `The ${count(n, ds.thing)} where ${node.where}` : `All ${count(n, ds.thing)}`;
    const leaf = () => { node.kind = 'leaf'; };

    if (imp < 1e-12) {
      leaf();
      yield { title: `${here}: every one says ${classes[node.pred]}`, body: `Nothing is left to ask on this branch. It becomes a <b>leaf</b> that answers <b>${classes[node.pred]}</b>.`, math: `${countsText(node.counts, classes)}   ${m.sym} = 0`, state: snap(node.id), table: rowsOf(node) };
      continue;
    }
    yield {
      title: `${here}: how mixed are the answers?`,
      body: node.depth
        ? `${countsText(node.counts, classes)}: still mixed, so this branch needs another question.`
        : (measure === 'entropy'
          ? `<b>Entropy</b> measures how mixed a group is: 0 when every row has the same answer, and highest when the answers are evenly split. The tree wants questions that drive it down.`
          : `<b>Gini impurity</b> is the chance that two rows picked at random from the group have different answers. It is 0 when every row agrees. The tree wants questions that drive it down.`),
      math: `${countsText(node.counts, classes)}\n${m.sym} = ${impurityMath(node.counts, measure)}`,
      state: snap(node.id), table: rowsOf(node),
    };
    if (node.depth >= set.depth) {
      leaf();
      yield { title: `Depth limit reached: answer with the majority`, body: `The tree may only be <b>${set.depth}</b> ${set.depth === 1 ? 'question' : 'questions'} deep, so this mixed group becomes a leaf anyway. It answers <b>${classes[node.pred]}</b> and gets ${n - node.counts[node.pred]} of its ${n} rows wrong.`, math: `${countsText(node.counts, classes)} → ${classes[node.pred]}`, state: snap(node.id), table: rowsOf(node) };
      continue;
    }

    const gains = [], tried = [], skipped = [];
    for (const f of feats.filter(f => !used.includes(f.key))) {
      const s = trySplit(node.idx, f, rows, tcol.key, classes, measure);
      if (!s) { skipped.push(f.label); continue; }
      tried.push(s);
      gains.push({ label: f.label, value: s.gain, text: fmt(s.gain) });
      yield {
        title: f.type === 'cat' ? `Try asking about ${f.label}` : `Try cutting on ${f.label}`,
        body: f.type === 'cat'
          ? `Group these ${count(n, ds.thing)} by <b>${f.label}</b> and measure each group.` + (gains.length === 1 ? ` The <b>${m.gain}</b> is how much less mixed the groups are, on average, than the ${count(n, ds.thing)} were together.` : '')
          : `Sort these ${count(n, ds.thing)} by <b>${f.label}</b> and try a cut halfway between each pair of neighbouring values: ${count(s.cuts, 'possible cut')}. The best one is at <b>${val(s.cut)}</b>.`,
        math: splitMath(s, classes, measure),
        state: snap(node.id, gains.map(g => ({ ...g }))), table: { ...rowsOf(node), col: f.key },
      };
    }
    const best = tried.reduce((a, b) => (b.gain > a.gain + 1e-12 ? b : a), tried[0]);
    if (!best || best.gain < 1e-12) {
      leaf();
      yield { title: `No question helps here: answer with the majority`, body: `No remaining column separates these rows, so the branch ends in a leaf that answers <b>${classes[node.pred]}</b>. Rows that look the same but have different answers cannot be told apart by any tree.`, math: `${countsText(node.counts, classes)} → ${classes[node.pred]}`, state: snap(node.id, gains), table: rowsOf(node) };
      continue;
    }
    node.kind = 'split'; node.label = best.column.label; node.key = best.column.key; if (best.cut !== undefined) node.cut = best.cut;
    node.kids = best.groups.map(g => ({ edge: g.edge, node: make(g.idx, node.depth + 1, best.cut === undefined ? `${best.column.label} = ${g.edge}` : `${best.column.label} ${g.edge}`) }));
    gains.forEach(g => { g.best = g.label === best.column.label; });
    const ranked = tried.slice().sort((a, b) => b.gain - a.gain);
    yield {
      title: `${cap(best.column.label)} sorts them best: ask it here`,
      body: `<b>${cap(best.column.label)}</b> has the largest ${m.gain}, <b>${fmt(best.gain)}</b>, so it becomes the question at this node. Each answer gets its own branch, and each branch is now a smaller copy of the same problem.`,
      math: ranked.map(s => `${s.column.label.padEnd(13)} ${fmt(s.gain)}${s === best ? '  ← largest' : ''}`).join('\n') + (skipped.length ? `\n(${skipped.join(', ')}: one value only in this group, nothing to split)` : ''),
      state: snap(node.id, gains.map(g => ({ ...g }))), table: { ...rowsOf(node), col: best.column.key },
    };
    const nextUsed = best.column.type === 'cat' ? [...used, best.column.key] : used;
    for (const c of node.kids.slice().reverse()) stack.push({ node: c.node, used: nextUsed });
  }

  const preds = rows.map(r => classify(root, r).pred), right = rows.filter((r, i) => classes[preds[i]] === r[tcol.key]).length, list = rules(root, classes);
  yield {
    title: 'The finished tree',
    body: `Read each path from the top as a rule. Checked against the table, the tree gets <b>${right} of ${rows.length}</b> rows right.` + (right < rows.length ? ' The rows it misses sit in leaves that had to answer for a mixed group.' : ''),
    math: list.slice(0, 8).join('\n') + (list.length > 8 ? `\n… and ${list.length - 8} more` : ''),
    state: snap(-1), table: { cols: [{ label: 'tree says', values: preds.map(k => classes[k]), swatch: preds }], hl: all.filter(i => classes[preds[i]] !== rows[i][tcol.key]) },
    result: { tree: clone(root), right, rules: list, root: root.kind === 'split' ? { key: root.key, cut: root.cut, gain: m.fn(root.counts) - sum(root.kids.map(c => c.node.idx.length / rows.length * m.fn(c.node.counts))) } : null },
  };
}

function draw(p, st, c) {
  const k = c.kit, classes = target(c.ds).values;
  if (!st.tree) { note(p, k, 'The tree starts empty. Press step.'); return; }
  const barsH = st.gains && st.gains.length ? 22 + st.gains.length * 20 : 0;
  drawTree(p, k, st.tree, { x: 10, y: 34, w: p.w - 20, h: p.h - 34 - barsH - 14 }, { focus: st.focus, classes });
  if (barsH) barRows(p, k, st.gains, { x: 14, y: p.h - barsH - 4, w: Math.min(p.w - 28, 460), h: barsH }, { max: st.top, title: `${MEASURES[c.set.measure].gain} of each question at the gold node` });
}

export default {
  id: 'decision-tree', name: 'Decision tree', speed: 1.6,
  datasets: { tennis: true, iris: true, housing: 'A decision tree here predicts a class, and a price is a number, not a class.' },
  settings: () => [
    { key: 'measure', type: 'seg', label: 'how mixed a group is, measured by', options: [['entropy', 'entropy'], ['gini', 'gini']], value: 'entropy' },
    { key: 'depth', type: 'slider', label: 'deepest the tree may go', min: 1, max: 4, step: 1, value: 4, format: v => `${v} ${v === 1 ? 'question' : 'questions'}` },
  ],
  plot: () => ({ key: 'tree', opts: { axes: false, grid: false, title: 'the tree so far' } }),
  run, draw,
  tries: [
    { title: 'Gini instead of entropy', text: 'A different way to measure a mixed group. The numbers change; see whether the tree does.', set: { measure: 'gini' }, end: true },
    { title: 'One question only', text: 'Limit the tree to a single question and count the rows it now gets wrong.', set: { depth: 1 }, end: true },
    { title: 'Change one answer', text: 'On the tennis table, day 6 becomes a Yes. One cell, and a whole branch regrows.', ds: 'tennis', edit: rows => { rows[5].play = 'Yes'; }, end: true },
    { title: 'Numbers instead of words', text: 'On the iris table a question is a cut: is petal length below 2.45?', ds: 'iris', run: true },
  ],
  notes: [
    ['What the tree is doing', 'It keeps asking one question: which column, used as a test, leaves groups that agree most about the answer? It commits to that column, then asks the same question again inside each group. It never goes back to reconsider an earlier choice.'],
    ['What to watch', 'The gold node is the group being worked on, and the same rows light up in the table. The bars under the tree are the scores of the questions tried so far at that node. A coloured box is a finished leaf.'],
    ['Where it goes wrong', 'A tree allowed to grow until every leaf is pure will also memorise mistakes in the table. Change one cell and a whole branch can change shape. Limiting the depth trades some accuracy on this table for answers that hold up on new rows.'],
  ],
};
