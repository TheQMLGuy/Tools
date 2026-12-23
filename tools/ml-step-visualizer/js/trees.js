// What a decision tree and a random forest share: measuring how mixed a group is, trying a column as the
// question, and writing the arithmetic of that try out in full.
import { fmt, val, sum, tally, entropy, gini } from './core.js';

export const MEASURES = {
  entropy: { fn: entropy, sym: 'H', name: 'entropy', gain: 'information gain' },
  gini: { fn: gini, sym: 'G', name: 'Gini impurity', gain: 'drop in impurity' },
};

/** "3 No, 2 Yes": the classes present, in table order. */
export const countsText = (counts, classes) => counts.map((c, i) => [c, classes[i]]).filter(([c]) => c > 0).map(([c, name]) => `${c} ${name}`).join(', ') || 'nothing';

/** The impurity of a list of class counts written out: −(2/5)·log2(2/5) − (3/5)·log2(3/5) = 0.971 */
export function impurityMath(counts, measure) {
  const n = sum(counts), live = counts.filter(c => c > 0), v = MEASURES[measure].fn(counts);
  if (live.length <= 1) return '0';
  if (measure === 'gini') return '1 − ' + live.map(c => `(${c}/${n})²`).join(' − ') + ' = ' + fmt(v);
  return live.map(c => `−(${c}/${n})·log2(${c}/${n})`).join(' ').replace(/ −/g, ' − ') + ' = ' + fmt(v);
}

/** Try one column as the question for the rows `idx` (indices into `data`).
    A categorical column gives one branch per value present; a numeric column gives the best cut between neighbouring values.
    Returns null when the column has a single value here and so cannot split anything. */
export function trySplit(idx, column, data, tkey, classes, measure) {
  const imp = MEASURES[measure].fn, n = idx.length, before = imp(tally(idx.map(i => data[i]), tkey, classes));
  const group = (edge, ids) => { const counts = tally(ids.map(i => data[i]), tkey, classes); return { edge, idx: ids, counts, imp: imp(counts) }; };
  const score = groups => { const after = sum(groups.map(g => g.idx.length / n * g.imp)); return { groups, after, gain: before - after }; };
  if (column.type === 'cat') {
    const groups = column.values.map(v => group(v, idx.filter(i => data[i][column.key] === v))).filter(g => g.idx.length);
    return groups.length < 2 ? null : { column, before, ...score(groups) };
  }
  const values = [...new Set(idx.map(i => data[i][column.key]))].sort((a, b) => a - b);
  if (values.length < 2) return null;
  let best = null;
  for (let k = 0; k + 1 < values.length; k++) {
    const cut = (values[k] + values[k + 1]) / 2;
    const s = score([group('≤ ' + val(cut), idx.filter(i => data[i][column.key] <= cut)), group('> ' + val(cut), idx.filter(i => data[i][column.key] > cut))]);
    if (!best || s.gain > best.gain + 1e-12) best = { ...s, cut };
  }
  return { column, before, cuts: values.length - 1, ...best };
}

/** The arithmetic of one try, line by line. */
export function splitMath(s, classes, measure) {
  const m = MEASURES[measure], n = sum(s.groups.map(g => g.idx.length)), w = Math.max(...s.groups.map(g => g.edge.length));
  const lines = s.groups.map(g => `${g.edge.padEnd(w)}  ${countsText(g.counts, classes)}   ${m.sym} = ${impurityMath(g.counts, measure)}`);
  lines.push(`after = ${s.groups.map(g => `${g.idx.length}/${n} × ${fmt(g.imp)}`).join(' + ')} = ${fmt(s.after)}`);
  lines.push(`gain  = ${fmt(s.before)} − ${fmt(s.after)} = <em>${fmt(s.gain)}</em>`);
  return lines.join('\n');
}

/** Send one row down a finished tree. Returns the predicted class index and the ids of the nodes it passed. */
export function classify(root, row) {
  let n = root; const path = [n.id];
  while (n.kind === 'split') {
    const v = row[n.key];
    const kid = n.cut === undefined ? n.kids.find(c => c.edge === v) : n.kids[v <= n.cut ? 0 : 1];
    if (!kid) break;                       // a value this node never saw: answer with the node's own majority
    n = kid.node; path.push(n.id);
  }
  return { pred: n.pred, path };
}

/** The rules a tree encodes, one line per leaf. */
export function rules(root, classes) {
  const out = [];
  (function walk(n, conds) {
    if (n.kind !== 'split') { out.push((conds.length ? conds.join(' and ') : 'always') + ' → ' + classes[n.pred]); return; }
    for (const c of n.kids) walk(c.node, [...conds, n.cut === undefined ? `${n.label} = ${c.edge}` : `${n.label} ${c.edge}`]);
  })(root, []);
  return out;
}
export const clone = tree => JSON.parse(JSON.stringify(tree));
