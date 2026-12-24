// Four ways to grade a ranking. No page code here, so node can test it (qa/aie/t-grade.mjs checks it against scikit-learn).
// A list is an array of note ids, best first. marks: Map id → 2 (right) or 1 (helps); a note without a mark counts 0. Precision,
// recall and the reciprocal rank know only right and not right, so for them a 1 is not right. nDCG uses the marks as they are.
export const isRight = (marks, id) => marks.get(id) === 2;
export const rightOnes = marks => [...marks].filter(([, m]) => m === 2).map(([id]) => id);
const hits = (list, marks, k) => list.slice(0, k).filter(id => isRight(marks, id)).length;

/** Of the k places looked at, the share that holds a right note. A list shorter than k has empty places, which are not right. */
export const precision = (list, marks, k) => hits(list, marks, k) / k;
/** Of all right notes there are, the share found in the first k places. 0 when there are none. */
export const recall = (list, marks, k) => { const all = rightOnes(marks).length; return all ? hits(list, marks, k) / all : 0; };
/** 1 ÷ the place of the first right note, 0 if the list holds none. The cut at k does not matter to it. */
export const firstRight = (list, marks) => list.findIndex(id => isRight(marks, id)) + 1;
export const reciprocalRank = (list, marks) => { const p = firstRight(list, marks); return p ? 1 / p : 0; };
/** What a place is worth in nDCG: 1, 0.63, 0.5, 0.43, … */
export const worthOf = place => 1 / Math.log2(place + 1);
/** Each note's mark times the worth of its place, added up over the first k places. */
export const dcg = (list, marks, k) => list.slice(0, k).reduce((s, id, i) => s + (marks.get(id) || 0) * worthOf(i + 1), 0);
/** The marks in the best order there could be. */
export const ideal = marks => [...marks.values()].filter(m => m > 0).sort((a, b) => b - a);
export const bestDcg = (marks, k) => ideal(marks).slice(0, k).reduce((s, m, i) => s + m * worthOf(i + 1), 0);
/** Normalised discounted cumulative gain with the mark itself as the gain (Järvelin and Kekäläinen 2002; scikit-learn's ndcg_score). */
export const ndcg = (list, marks, k) => { const best = bestDcg(marks, k); return best ? dcg(list, marks, k) / best : 0; };

export const MEASURES = {
  precision: { name: 'precision', at: true, of: precision },
  recall: { name: 'recall', at: true, of: recall },
  reciprocal: { name: 'reciprocal rank', at: false, of: reciprocalRank },
  ndcg: { name: 'nDCG', at: true, of: ndcg },
};
export const KEYS = Object.keys(MEASURES);
export const grade = (list, marks, k) => Object.fromEntries(KEYS.map(m => [m, MEASURES[m].of(list, marks, k)]));
export const mean = v => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
