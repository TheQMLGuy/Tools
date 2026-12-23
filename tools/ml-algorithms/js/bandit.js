// The multi-armed bandit. Every machine pays one coin with its own hidden chance. You can pull by hand, and three
// strategies (epsilon-greedy, UCB1, Thompson sampling) play the same machines against the same table of luck.
// Every estimate, bonus, belief curve and regret figure on screen is computed from the pulls that were really made.
import { Plot, Chart, Transport, ui, theme, rng, fmt, alpha, clamp } from '../../../lab/lab.js';

/* ---------- the math ---------- */
const MAXK = 8, HORIZON = 1000;
// The table of luck. Row t holds one random number per machine; in a player's round t, machine a pays if its number
// is below that machine's rate. Every player reads the same table, so they all meet the same luck.
function makeLuck(seed) {
  const r = rng(seed * 7919 + 1), rows = [];
  return t => { while (rows.length <= t) rows.push(Array.from({ length: MAXK }, () => r())); return rows[t]; };
}
const newPlayer = () => ({ n: new Array(MAXK).fill(0), wins: new Array(MAXK).fill(0), t: 0, coins: 0, regret: 0, hist: [0], last: null });
// The running estimate of a machine: the share of its pulls that paid. A machine never pulled counts as 0.
const estimate = (pl, a) => (pl.n[a] ? pl.wins[a] / pl.n[a] : 0);
// One pull. Regret grows by the best machine's rate minus this machine's rate: what the choice loses on average,
// whatever this one coin did.
function pull(pl, arm, rates, luck) {
  const paid = luck(pl.t)[arm] < rates[arm] ? 1 : 0;
  pl.n[arm]++; pl.wins[arm] += paid; pl.t++; pl.coins += paid;
  pl.regret += Math.max(...rates) - rates[arm]; pl.hist.push(pl.regret);
  return paid;
}
const argmax = v => { let b = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[b]) b = i; return b; };   // the first of equals

// Epsilon-greedy. One random number u decides: below epsilon, pull a machine at random (explore); otherwise pull the
// machine with the highest estimate (exploit), choosing at random among equals.
function chooseEps(pl, K, eps, r) {
  const u = r(), est = Array.from({ length: K }, (_, a) => estimate(pl, a));
  if (u < eps) return { arm: r.int(K), how: 'explore', u, est };
  const top = Math.max(...est), ties = []; est.forEach((v, a) => { if (v === top) ties.push(a); });
  return { arm: ties.length > 1 ? ties[r.int(ties.length)] : ties[0], how: 'exploit', u, est, ties };
}
// UCB1 (Auer, Cesa-Bianchi and Fischer, 2002). Pull every machine once; after that pull the machine with the highest
// estimate + √(2·ln t ÷ n), where t is the number of pulls made so far and n the pulls of that machine.
function chooseUcb(pl, K) {
  for (let a = 0; a < K; a++) if (!pl.n[a]) return { arm: a, how: 'first' };
  const est = Array.from({ length: K }, (_, a) => estimate(pl, a)), bonus = est.map((_, a) => Math.sqrt(2 * Math.log(pl.t) / pl.n[a])), index = est.map((e, a) => e + bonus[a]);
  return { arm: argmax(index), how: 'index', est, bonus, index, t: pl.t, n: pl.n.slice(0, K) };
}
// A draw from the Gamma(k, 1) distribution for k ≥ 1 (Marsaglia and Tsang, 2000), and from Beta(a, b) as a ratio of two of them.
function gammaSample(k, r) {
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v; do { x = r.normal(); v = 1 + c * x; } while (v <= 0);
    v = v * v * v; const u = r();
    if (u < 1 - 0.0331 * x * x * x * x || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function betaSample(a, b, r) { const x = gammaSample(a, r), y = gammaSample(b, r); return x / (x + y); }
// Thompson sampling. Before any pull every rate is taken to be equally believable. After w paid pulls and l unpaid ones
// the belief about a machine's rate is the Beta(1 + w, 1 + l) curve. Draw one rate from each machine's curve; pull the highest draw.
function chooseTs(pl, K, r) {
  const ab = Array.from({ length: K }, (_, a) => [1 + pl.wins[a], 1 + pl.n[a] - pl.wins[a]]), draws = ab.map(([a, b]) => betaSample(a, b, r));
  return { arm: argmax(draws), how: 'draw', ab, draws };
}
// The Beta(a, b) curve at x, for whole numbers a and b: x^(a−1) · (1−x)^(b−1) · (a+b−1)! ÷ ((a−1)! · (b−1)!).
const LNF = [0, 0];   // ln(n!), filled in as far as it is needed
const lnFact = n => { while (LNF.length <= n) LNF.push(LNF[LNF.length - 1] + Math.log(LNF.length)); return LNF[n]; };
function betaPdf(x, a, b) {
  if (x <= 0 || x >= 1) return 0;
  return Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) + lnFact(a + b - 1) - lnFact(a - 1) - lnFact(b - 1));
}
// What ε = 0 does on one table of luck: play the whole game and report the machine it pulled most.
function greedyFavourite(seed, rates) {
  const K = rates.length, pl = newPlayer(), luck = makeLuck(seed), r = rng(seed * 7919 + 11);
  for (let t = 0; t < HORIZON; t++) pull(pl, chooseEps(pl, K, 0, r).arm, rates, luck);
  return argmax(pl.n.slice(0, K));
}
// New machines: rates between 0.10 and 0.70, then one machine is lifted clear of the rest so that there is a best one to find.
function randomRates(K, r) {
  const p = Array.from({ length: K }, () => Math.round(r.range(0.1, 0.7) * 100) / 100), top = r.int(K);
  p[top] = Math.min(0.95, Math.round((Math.max(...p.filter((_, a) => a !== top)) + r.range(0.08, 0.2)) * 100) / 100);
  return p;
}

/* ---------- page ---------- */
const NAMES = { you: 'you', eps: 'ε-greedy', ucb: 'UCB1', ts: 'Thompson sampling' }, ORDER = ['eps', 'ucb', 'ts'];
const TITLES = { you: 'you: your estimates', eps: 'ε-greedy: its estimates', ucb: 'UCB1: estimate plus bonus', ts: 'Thompson: belief about each rate' };
const S = { seed: 3, rateSeed: 1, K: 5, p: [0.30, 0.55, 0.45, 0.70, 0.20], eps: 0.1, view: 'you', algo: 'eps', reveal: false };
let P = {}, R = {}, luck = null;
const bestArm = () => argmax(S.p), bestRate = () => Math.max(...S.p);
const pct = x => Math.round(x * 100) + '%';
const frac = (w, n) => (n ? `${w} of ${n} = ${fmt(w / n)}` : 'no pulls yet');
const list = a => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : String(a[0]));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const story = ui.story('#story');
const side = document.querySelector('#side');

const mainCard = ui.card(side, 'Play');
const transport = new Transport(mainCard, { speed: 30, onStep: stepOnce, onReset: () => restart() });
const viewSeg = ui.seg(mainCard, { label: 'watch', options: [['you', 'you'], ['eps', 'ε-greedy'], ['ucb', 'UCB1'], ['ts', 'Thompson']], value: S.view, onChange: v => setView(v) });
const revealCheck = ui.check(mainCard, { label: 'reveal the true pay-out rates', value: S.reveal, onChange: v => { S.reveal = v; paint(); } });
const epsSlider = ui.slider(mainCard, { label: 'ε, for ε-greedy', min: 0, max: 1, step: 0.01, value: S.eps, format: v => fmt(v, 2), hint: 'the chance that ε-greedy pulls at random', onInput: v => { S.eps = v; } });
const speedSeg = ui.seg(mainCard, { label: 'speed', options: [['3', 'slow'], ['30', 'medium'], ['400', 'fast']], value: '30', onChange: v => { transport.speed = +v; } });

const read = ui.readout(ui.card(side, 'The player you are watching'), [['round', 'round'], ['coins', 'coins won'], ['regret', 'regret'], ['best', 'pulls on the best machine']]);

ui.tries(ui.card(side, 'Try this'), [
  { title: 'Never explore (ε = 0)', text: 'With no random pulls, ε-greedy keeps the first machine that pays, for ever. Shown on luck where that is not the best one.', run: () => experiment({ eps: 0, view: 'eps', speed: '400', reveal: true, unlucky: true }) },
  { title: 'Explore too much (ε = 0.5)', text: 'Half of all pulls are random. It finds the best machine and still cannot stay on it.', run: () => experiment({ eps: 0.5, view: 'eps', speed: '400', reveal: true }) },
  { title: 'Watch the doubt shrink', text: 'UCB1 at a pace you can follow: every pull of a machine shortens its whisker.', run: () => experiment({ eps: 0.1, view: 'ucb', speed: '30', reveal: true }) },
  { title: 'Play it yourself', text: 'The true rates are hidden. Pull by hand, then reveal them and compare your regret.', run: () => experiment({ eps: 0.1, view: 'you', speed: '30', reveal: false, hand: true }) },
]);

const machCard = ui.card(side, 'The machines');
const tableHost = document.createElement('div'); tableHost.className = 'mab-table'; machCard.appendChild(tableHost);
const machRow = ui.row(machCard);
ui.button(machRow, { label: 'new machines', onClick: () => { S.rateSeed++; S.seed++; S.p = randomRates(S.K, rng(S.rateSeed * 101)); restart('New machines, with new hidden rates and new luck.'); } });
ui.button(machRow, { label: 'new luck', onClick: () => { S.seed++; restart('The same machines, with a new table of luck.'); } });
const sizeRow = ui.row(machCard);
ui.button(sizeRow, { label: 'add a machine', kind: 'ghost', onClick: () => { if (S.K < MAXK) { S.p.push(Math.round(rng(S.rateSeed * 37 + S.K).range(0.1, 0.6) * 100) / 100); resize(S.K + 1, 'One machine was added at the right.'); } } });
ui.button(sizeRow, { label: 'remove one', kind: 'ghost', onClick: () => { if (S.K > 2) { S.p.pop(); resize(S.K - 1, 'The machine at the right was removed.'); } } });
// Who pulled which machine how often: one row per player, one column per machine.
let table = null;
function buildTable() {
  tableHost.innerHTML = '';
  table = ui.table(tableHost, [{ key: 'who', label: 'pulls by', text: true }, ...Array.from({ length: S.K }, (_, a) => ({ key: 'm' + a, label: String(a + 1), format: v => String(v) }))], []);
}

/* ---------- beside the machines: regret, one line per player ---------- */
const chartCard = ui.card('#col', 'Regret so far: lower is better');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'ε-greedy' }, { name: 'UCB1' }, { name: 'Thompson' }, { name: 'you' }], xLabel: 'round', yMin: 0 });
const nowLine = document.createElement('p'); nowLine.className = 'mab-now'; chartCard.appendChild(nowLine);

/* ---------- the machines ---------- */
// Across is a row of machines, not a number line, so the kit's own axes are off and the page draws the frame and the scale.
const plot = new Plot('#arms', {
  x: [0.4, S.K + 0.6], y: [-0.02, 1.12], axes: false, grid: false, pad: [30, 14, 60, 54], title: TITLES[S.view],
  draw(p) {
    const g = p.g, r = p.rect, v = p.view, pl = P[S.view], K = S.K, ucb = S.view === 'ucb', ts = S.view === 'ts';
    if (!pl) return;
    const yt = ucb ? [0, 0.5, 1, 1.5, 2] : [0, 0.2, 0.4, 0.6, 0.8, 1], ink = theme.c('--ink'), muted = theme.c('--ink-muted'), cEst = theme.series(0), cDoubt = theme.series(1), cBelief = theme.series(2);
    for (const t of yt) p.line(v.x[0], t, v.x[1], t, { color: theme.c('--plot-grid'), width: 1 });
    if (ucb) { p.line(v.x[0], 1, v.x[1], 1, { color: theme.c('--ink-faint'), width: 1, dash: [4, 4] }); p.text(v.x[0], 1, 'no machine can pay more than 1', { dx: 6, dy: -8, size: 10.5, color: muted }); }
    const d = pl.last, slot = 0.3, labels = [];   // the numbers are written last, so that no line crosses them
    for (let a = 0; a < K; a++) {
      const x = a + 1, n = pl.n[a], est = estimate(pl, a), hot = d && d.arm === a;
      if (hot) p.rect2(x - 0.46, v.y[0], x + 0.46, v.y[1], { fill: alpha(theme.c('--gilt'), 0.1) });
      // the estimate: a bar as tall as the share of pulls that paid
      if (n) p.rect2(x - slot, 0, x + slot, est, { fill: alpha(cEst, ts ? 0.45 : 0.8), color: cEst, width: 1.5 });
      p.line(x - slot, 0, x + slot, 0, { color: n ? cEst : theme.c('--ink-faint'), width: 2 });
      if (ucb && n) {   // the bonus stands on the estimate; its top is what UCB1 compares
        const top = est + Math.sqrt(2 * Math.log(pl.t) / n);
        p.line(x, est, x, Math.min(top, v.y[1]), { color: cDoubt, width: 4 });
        if (top <= v.y[1]) p.line(x - 0.14, top, x + 0.14, top, { color: cDoubt, width: 3 });
        labels.push(() => p.text(x, est, fmt(est, 2), { align: 'right', dx: -7, dy: -9, size: 10.5, mono: true, color: muted, bg: true }));
        labels.push(() => p.text(x, Math.min(top, v.y[1] - 0.14), fmt(top, 2), { align: 'center', dy: -10, size: 11, mono: true, bg: true }));
      } else if (ts) {   // the belief about this machine's rate, drawn as a shape that is widest where the rate is most believable
        const A = 1 + pl.wins[a], B = 1 + n - pl.wins[a], pts = [], M = 90; let peak = 0;
        for (let i = 0; i <= M; i++) { const y = 0.004 + 0.992 * i / M, f = betaPdf(y, A, B); pts.push([y, f]); if (f > peak) peak = f; }
        const shape = pts.map(([y, f]) => [x + 0.4 * f / peak, y]).concat(pts.slice().reverse().map(([y, f]) => [x - 0.4 * f / peak, y]));
        p.path(shape, { close: true, fill: alpha(cBelief, 0.3), color: cBelief, width: 1.5 });
        if (d && d.draws) p.dot(x, d.draws[a], { color: hot ? theme.c('--gilt') : ink, r: hot ? 6 : 4, ringColor: theme.c('--plot-ring') });
      } else if (n) labels.push(() => p.text(x, est, fmt(est, 2), { align: 'center', dy: est > 0.9 ? 12 : -10, size: 11, mono: true, bg: true }));   // a full bar keeps its number inside, clear of the "paid" tag
      else labels.push(() => p.text(x, 0, 'not pulled', { align: 'center', dy: -12, size: 10.5, color: muted }));
      // the truth, when it is shown: a dashed line with a handle to drag
      if (S.reveal) {
        p.line(x - 0.44, S.p[a], x + 0.44, S.p[a], { color: ink, width: 2, dash: [5, 4] });
        p.dot(x + 0.38, S.p[a], { color: theme.c('--gilt'), r: 6, shape: 'diamond', ringColor: ink });
      }
      if (hot) labels.push(() => p.text(x, v.y[1], d.paid ? 'paid 1' : 'paid 0', { align: 'center', baseline: 'top', dy: 5, size: 11.5, weight: 800, color: theme.c('--gilt-ink') }));
    }
    for (const write of labels) write();
    // outside the kit's clip: the frame, the scale, and under each machine its number, paid / pulled and its true rate
    g.restore(); g.save();
    g.fillStyle = theme.c('--plot-axis'); g.font = '500 11px ' + theme.c('--font-mono'); g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const t of yt) g.fillText(String(t), r.L - 7, p.px(0, t)[1]);
    g.textAlign = 'center'; g.textBaseline = 'top';
    const below = r.T + r.H, wide = p.px(2, 0)[0] - p.px(1, 0)[0] > 62, best = bestArm();
    for (let a = 0; a < K; a++) {
      const X = p.px(a + 1, 0)[0];
      g.fillStyle = ink; g.font = '700 13px ' + theme.c('--font-sans'); g.fillText(String(a + 1), X, below + 6);
      g.fillStyle = muted; g.font = '500 11px ' + theme.c('--font-mono'); g.fillText(`${pl.wins[a]}/${pl.n[a]}`, X, below + 24);
      g.fillStyle = S.reveal ? theme.c('--gilt-ink') : theme.c('--ink-faint'); g.font = (S.reveal && a === best ? '700' : '500') + ' 11px ' + theme.c('--font-mono');
      g.fillText(S.reveal ? (a === best && wide ? 'best ' : '') + fmt(S.p[a], 2) : '?', X, below + 40);
    }
    g.fillStyle = muted; g.font = '600 12px ' + theme.c('--font-sans');
    g.save(); g.translate(13, r.T + r.H / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle'; g.fillText(ucb ? 'pay-out rate, and the optimistic guess' : 'pay-out rate', 0, 0); g.restore();
    g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1; g.strokeRect(r.L + 0.5, r.T + 0.5, r.W - 1, r.H - 1);
  },
});
// The true rates can be dragged once they are shown. A changed machine is a new problem, so everyone starts again.
plot.draggable(() => (S.reveal ? S.p.map((q, a) => ({ x: a + 1.38, y: q })) : []), {
  radius: 14,
  onDrag(_, a, at) { const q = clamp(Math.round(at.y * 100) / 100, 0.02, 0.98); if (q !== S.p[a]) { S.p[a] = q; restart(`Machine ${a + 1} now pays ${pct(q)} of the time.`); } },
});
plot.on('click', at => { const a = Math.round(at.x) - 1; if (a >= 0 && a < S.K && Math.abs(at.x - a - 1) <= 0.45) handPull(a); });
plot.on('move', at => {
  const a = Math.round(at.x) - 1, pl = P[S.view];
  if (a < 0 || a >= S.K || Math.abs(at.x - a - 1) > 0.45) return plot.tip(null);
  let s = `machine ${a + 1}\n${pl.n[a] ? `${pl.wins[a]} paid of ${pl.n[a]} = ${fmt(estimate(pl, a))}` : 'not pulled yet'}`;
  if (S.view === 'ucb' && pl.n[a]) s += `\nbonus ${fmt(Math.sqrt(2 * Math.log(pl.t) / pl.n[a]))}`;
  if (S.view === 'ts') s += `\nbelief Beta(${1 + pl.wins[a]}, ${1 + pl.n[a] - pl.wins[a]})`;
  if (S.reveal) s += `\ntrue rate ${fmt(S.p[a], 2)}`;
  plot.tip(s + '\nclick to pull it yourself', a + 1, at.y);
});
plot.on('leave', () => plot.tip(null));

/* ---------- one round: each of the three strategies pulls once ---------- */
function stepOnce() {
  if (P.eps.t >= HORIZON) return true;
  if (S.view === 'you') setView(S.algo, true);
  for (const id of ORDER) {
    const pl = P[id], d = id === 'eps' ? chooseEps(pl, S.K, S.eps, R.eps) : id === 'ucb' ? chooseUcb(pl, S.K) : chooseTs(pl, S.K, R.ts);
    d.was = [pl.wins[d.arm], pl.n[d.arm]]; d.eps = S.eps;
    d.paid = pull(pl, d.arm, S.p, luck); d.round = pl.t;
    pl.last = d;
  }
  const done = P.eps.t >= HORIZON;
  if (done || !transport.running) paint(); else paintSoon();
  return done;
}
// A pull by hand. It uses your own round counter, so your third pull meets the same luck as every strategy's third pull.
function handPull(a) {
  const pl = P.you; if (pl.t >= HORIZON) return;
  transport.pause();
  const was = [pl.wins[a], pl.n[a]], paid = pull(pl, a, S.p, luck);
  pl.last = { arm: a, how: 'hand', paid, was, round: pl.t };
  if (S.view !== 'you') setView('you', true);
  paint();
}

/* ---------- the story ---------- */
const outcome = d => `machine ${d.arm + 1} paid ${d.paid ? '1 coin' : 'nothing'}: its estimate ${frac(d.was[0], d.was[1])} → ${frac(d.was[0] + d.paid, d.was[1] + 1).replace(/= (.*)$/, '= <em>$1</em>')}`;
function regretLine(pl, d) {
  if (!S.reveal) return pl === P.you ? `\nregret: hidden until the true rates are revealed` : `\nregret so far: <em>${fmt(pl.regret, 2)}</em>   (reveal the true rates to see what it is made of)`;
  return `\nregret: best rate ${fmt(bestRate(), 2)} − this machine's ${fmt(S.p[d.arm], 2)} = ${fmt(bestRate() - S.p[d.arm], 2)} this round, <em>${fmt(pl.regret, 2)}</em> so far`;
}
function decisionStory(id) {
  const pl = P[id], d = pl.last, m = d.arm + 1, step = `round ${d.round} of ${HORIZON} · ${NAMES[id]}`;
  let title, body, math;
  if (d.how === 'explore') {
    title = `A random pull: machine ${m}`;
    body = `The coin came up <b>explore</b>: ε-greedy ignored its estimates and pulled a machine at random. Only these pulls can show that another machine beats its favourite; on a bad machine they are wasted.`;
    math = `u = ${fmt(d.u)} &lt; ε = ${fmt(d.eps, 2)} → explore: a machine at random, machine <em>${m}</em>`;
  } else if (d.how === 'exploit') {
    title = `The favourite: machine ${m}`;
    body = `The coin came up <b>exploit</b>: pull the machine whose share of paying pulls is highest so far. The rule never asks how many pulls that share is built on, so one lucky coin can make a favourite.`;
    math = `u = ${fmt(d.u)} ≥ ε = ${fmt(d.eps, 2)} → exploit\nestimates: ${d.est.map(e => fmt(e)).join('  ')}\n` +
      (d.ties.length > 1 ? `highest is shared by machines ${list(d.ties.map(a => a + 1))}: one of them at random, machine <em>${m}</em>` : `highest: machine <em>${m}</em>`);
  } else if (d.how === 'first') {
    title = `Machine ${m} has not been tried yet`;
    body = `UCB1 begins by pulling every machine once. A machine with no pulls has no estimate at all, so there is nothing to compare yet.`;
    math = `machine ${m}: 0 pulls → pull it`;
  } else if (d.how === 'index') {
    title = `Machine ${m} has the highest optimistic guess`;
    body = `UCB1 adds a <b>bonus</b> to each estimate, big when a machine has few pulls, and pulls the highest total: the top of an orange whisker. So a machine is chosen for looking good, or for being little known.`;
    math = d.index.map((v, a) => `machine ${a + 1}: ${fmt(d.est[a])} + √(2 × ln ${d.t} ÷ ${d.n[a]}) = ${fmt(d.est[a])} + ${fmt(d.bonus[a])} = ${a === d.arm ? '<em>' + fmt(v) + '</em>   highest' : fmt(v)}`).join('\n');
  } else {
    title = `Machine ${m} drew the highest rate`;
    body = `Each curve says how believable every pay-out rate is, given that machine's pulls. One rate is drawn from each curve (the dots) and the highest is pulled. A wide curve, from few pulls, can still draw high.`;
    math = d.draws.map((v, a) => `machine ${a + 1}: Beta(${d.ab[a][0]}, ${d.ab[a][1]})   mean ${fmt(d.ab[a][0] / (d.ab[a][0] + d.ab[a][1]))}   drew ${a === d.arm ? '<em>' + fmt(v) + '</em>   highest' : fmt(v)}`).join('\n');
  }
  return { step, title, body, math: math + '\n' + outcome(d) + regretLine(pl, d) };
}
function handStory() {
  const pl = P.you, d = pl.last, K = S.K, tried = pl.n.slice(0, K).filter(Boolean).length, fav = argmax(Array.from({ length: K }, (_, a) => estimate(pl, a)));
  const body = tried < K
    ? `You have tried ${tried} of the ${K} machines. One you have never pulled could be the best in the row; so could one that paid nothing the only time you pulled it.`
    : `Your favourite so far is machine ${fav + 1} (${frac(pl.wins[fav], pl.n[fav])}). Pull it again and you <b>exploit</b> what you know. Pull another and you <b>explore</b>: you pay now to learn something that may pay later.`;
  return { step: `your pull ${d.round} of ${HORIZON}`, title: `Machine ${d.arm + 1} paid ${d.paid ? '1 coin' : 'nothing'}`, body: body + ` Press <b>run</b> to see three strategies face the same machines and the same luck.`,
    math: outcome(d) + `\ncoins so far: ${pl.coins} from ${plural(pl.t, 'pull')}` + regretLine(pl, d) };
}
function readyStory(note = '') {
  const K = S.K;
  if (S.view === 'you') return { step: 'your turn', title: `${K} machines, each with a secret`, body: (note ? note + ' ' : '') + `Every pull pays one coin or nothing. Each machine has its own fixed chance of paying, and you are not told it. <b>Click a machine</b> to pull it: the bar shows the share of your pulls that paid. You have ${HORIZON} pulls and want as many coins as you can get. Or press <b>step</b> or <b>run</b>, and three strategies play the same machines with the same luck.` };
  const how = { eps: `ε-greedy pulls the machine with the best share of paying pulls so far, except that with chance ε = ${fmt(S.eps, 2)} it pulls one at random.`, ucb: `UCB1 pulls every machine once, then always the machine whose estimate plus bonus is highest; the bonus is big for machines it has pulled little.`, ts: `Thompson sampling draws one believable rate for each machine from what it has seen so far, and pulls the machine with the highest draw. Before any pull, every rate from 0 to 1 is equally believable: the curves are flat.` }[S.view];
  return { step: 'ready', title: `${NAMES[S.view]} has not pulled yet`, body: (note ? note + ' ' : '') + how + ` Press <b>step</b> for one round or <b>run</b> for all ${HORIZON}. All three strategies play each round; this picture follows one of them.` };
}
// How often ε = 0 ends on the best machine: the next 100 tables of luck, each played to the end.
let oddsKey = '', odds = null;
function greedyOdds() {
  const key = S.seed + '|' + S.p.slice(0, S.K).join();
  if (key !== oddsKey) { let hit = 0; for (let s = S.seed + 1; s <= S.seed + 100; s++) if (greedyFavourite(s, S.p.slice(0, S.K)) === bestArm()) hit++; oddsKey = key; odds = hit; }
  return odds;
}
function endStory() {
  const K = S.K, best = bestArm(), gap = S.p.reduce((s, q) => s + bestRate() - q, 0) / K, e = P.eps, fav = argmax(e.n.slice(0, K));
  const low = ORDER.slice().sort((a, b) => P[a].regret - P[b].regret)[0], eps = e.last ? e.last.eps : S.eps;
  let body = `All three strategies played the same ${HORIZON} rounds against the same luck. A line that flattens belongs to a strategy that has found the best machine and stays on it. Lowest <b>regret</b>: ${NAMES[low]}. `;
  if (eps === 0) body += (fav !== best
    ? `With ε = 0, ε-greedy only ever pulls its favourite, and its favourite is simply the first machine that paid: machine ${fav + 1}. It pulled it ${e.n[fav]} times and never found out that machine ${best + 1} is better. `
    : `With ε = 0, ε-greedy locked onto the first machine that paid. This time that happened to be the best one. `) + `On the next 100 tables of luck it ends on the best machine <b>${greedyOdds()}</b> times.`;
  else if (eps >= 0.3) body += `With ε = ${fmt(eps, 2)}, that share of ε-greedy's pulls stays random for ever. A random pull loses ${fmt(gap)} on average, so its regret climbs about ${fmt(eps, 2)} × ${fmt(gap)} = <b>${fmt(eps * gap)}</b> every round and the line never bends.`;
  else if (fav !== best) body += `ε-greedy spent most of its pulls on machine ${fav + 1}, which is not the best one.`;
  const math = ORDER.map(id => { const pl = P[id], f = argmax(pl.n.slice(0, K)); return `${NAMES[id].padEnd(17)} ${String(pl.coins).padStart(4)} coins   regret ${fmt(pl.regret, 2).padStart(7)}   best machine ${pct(pl.n[best] / pl.t).padStart(4)} of pulls   most pulled: machine ${f + 1}`; }).join('\n') +
    (P.you.t ? `\n${'you'.padEnd(17)} ${String(P.you.coins).padStart(4)} coins   regret ${(S.reveal ? fmt(P.you.regret, 2) : 'hidden').padStart(7)}   after ${plural(P.you.t, 'pull')}` : '') +
    (S.reveal ? `\nregret = Σ pulls × (best rate − its rate); ${NAMES[low]}: ` + S.p.map((q, a) => `${P[low].n[a]}×${fmt(bestRate() - q, 2)}`).join(' + ') + ` = <em>${fmt(P[low].regret, 2)}</em>` : `\nregret = Σ pulls × (best rate − its rate), machine by machine`);
  return { step: `round ${HORIZON} of ${HORIZON} · finished`, title: `After ${HORIZON} rounds`, body, math };
}

/* ---------- keeping the page in step with the state ---------- */
let note = '', raf = 0;
function paint() {
  cancelAnimationFrame(raf); raf = 0;
  const pl = P[S.view], open = S.view !== 'you' || S.reveal, K = S.K;
  read.set('round', `${pl.t} of ${HORIZON}`); read.set('coins', String(pl.coins));
  read.set('regret', open ? fmt(pl.regret, 2) : 'hidden', true);
  read.set('best', !pl.t ? '—' : open ? pct(pl.n[bestArm()] / pl.t) : 'hidden');
  ORDER.forEach((id, i) => chart.set(i, P[id].hist)); chart.set(3, S.reveal && P.you.t ? P.you.hist : []);
  nowLine.textContent = 'now:  ' + ORDER.map(id => `${NAMES[id].replace(' sampling', '')} ${fmt(P[id].regret, 2)}`).join('  ·  ') + `  ·  you ${!P.you.t ? '—' : S.reveal ? fmt(P.you.regret, 2) : 'hidden'}`;
  const row = (who, cell) => Object.assign({ who }, ...Array.from({ length: K }, (_, a) => ({ ['m' + a]: cell(a) })));
  table.set([row('you', a => P.you.n[a]), row('ε-greedy', a => P.eps.n[a]), row('UCB1', a => P.ucb.n[a]), row('Thompson', a => P.ts.n[a]),
    row('true rate', a => (!S.reveal ? '?' : a === bestArm() ? `<b class="mab-best">${fmt(S.p[a], 2)}</b>` : fmt(S.p[a], 2)))], { hl: (_, i) => i === ['you', 'eps', 'ucb', 'ts'].indexOf(S.view), follow: false });
  story.set(S.view !== 'you' && pl.t >= HORIZON ? endStory() : !pl.last ? readyStory(note) : S.view === 'you' ? handStory() : decisionStory(S.view));
  plot.request();
}
// While running fast, many rounds pass between two frames: write the page once per frame, not once per round.
function paintSoon() { if (!raf) raf = requestAnimationFrame(paint); }
function setView(v, quiet) {
  S.view = v; if (v !== 'you') S.algo = v;
  viewSeg.set(v, true);
  plot.host.querySelector('.lab-plot-title').textContent = TITLES[v];
  plot.setView({ y: v === 'ucb' ? [-0.03, 2.15] : [-0.02, 1.12] });
  if (!quiet) paint();
}
// Everyone back to no pulls. The machines and the seed stay, so the same table of luck comes round again.
function restart(why = '') {
  transport.pause();
  P = { you: newPlayer(), eps: newPlayer(), ucb: newPlayer(), ts: newPlayer() };
  R = { eps: rng(S.seed * 7919 + 11), ts: rng(S.seed * 7919 + 13) };
  luck = makeLuck(S.seed); note = why;
  transport.rearm(); paint();
}
function resize(K, why) { S.K = K; buildTable(); plot.setView({ x: [0.4, K + 0.6] }); restart(why); }
function experiment({ eps, view, speed, reveal, hand, unlucky }) {
  S.eps = eps; epsSlider.set(eps, true); S.reveal = reveal; revealCheck.set(reveal, true);
  speedSeg.set(speed, true); transport.speed = +speed;
  // "never explore" is shown on the first table of luck, from this one on, where the first machine to pay is not the best
  if (unlucky) for (let i = 0; i < 60 && greedyFavourite(S.seed, S.p.slice(0, S.K)) === bestArm(); i++) S.seed++;
  restart(hand ? 'The true rates are hidden again and everyone starts from nothing.' : '');
  setView(view);
  if (!hand) transport.run();
  // the button may have been pressed far down the page: bring the machines back into view
  if (document.querySelector('.lab-stage').getBoundingClientRect().top < 0) window.scrollTo({ top: 0, behavior: 'smooth' });
}
buildTable(); restart();
window.__lab = { S, players: () => P, plot, transport, luck: t => luck(t), betaPdf, betaSample, rng };   // read by the tests, used by nothing on the page
