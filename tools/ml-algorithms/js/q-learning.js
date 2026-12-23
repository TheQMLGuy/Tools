// Q-learning in a grid world. The agent keeps one number for every (cell, move): the reward it expects to collect
// from making that move there and playing well afterwards. Each move corrects exactly one of those numbers:
//     Q(s, a) ← Q(s, a) + α · (r + γ · max Q(s′, ·) − Q(s, a))
// Everything on screen comes from that rule. Beside it the page solves the same world exactly (value iteration),
// so the learned table can be compared with the true one.
import { Chart, Transport, ui, theme, rng, fmt, alpha, diverge, clamp } from '../../../lab/lab.js';

const COLS = 7, ROWS = 5, N = COLS * ROWS, MAX_MOVES = 200;
const MOVES = [{ name: 'up', dx: 0, dy: -1 }, { name: 'right', dx: 1, dy: 0 }, { name: 'down', dx: 0, dy: 1 }, { name: 'left', dx: -1, dy: 0 }];
const REWARD = { goal: 10, pit: -10, prize: 2, move: -0.1 };
const WORDS = { goal: 'the goal', pit: 'the pit', prize: 'the small prize' };
// S start, G goal, P pit, c small prize, # wall
const MAPS = {
  plain: ['. . . . . . G', '. # # . # . P', '. . . . # . .', '. # . . . . .', 'S . . # . . .'],
  prize: ['. . . . . . G', '. # # . # . P', '. . . . # . .', '. # . . . . .', 'S . c # . . .'],
};

const blank = () => Array.from({ length: N }, () => [0, 0, 0, 0]);
const S = {
  cell: [], start: 0,                       // the world
  Q: blank(), tried: blank(),               // the table, and which entries have been updated at least once
  pos: 0, episode: 1, moves: 0, ret: 0, trail: [], returns: [],
  eps: 0.1, alpha: 0.5, gamma: 0.9, seed: 1, rand: rng(1),
  exact: blank(), best: null,               // the true values and what the best route earns
  last: null, note: null, streak: 0, told: false, tool: 'wall', view: 'learned',
};

/* ---------- the world ---------- */
const cellName = s => 'ABCDEFG'[s % COLS] + (Math.floor(s / COLS) + 1);
function loadMap(rows) {
  rows.forEach((row, y) => row.split(' ').forEach((ch, x) => {
    const i = y * COLS + x;
    S.cell[i] = { '#': 'wall', G: 'goal', P: 'pit', c: 'prize' }[ch] || 'free';
    if (ch === 'S') S.start = i;
  }));
}
// What the world answers when the agent makes move a in cell s: where it lands, the reward, and whether the episode ends.
function act(s, a) {
  const x = s % COLS + MOVES[a].dx, y = Math.floor(s / COLS) + MOVES[a].dy;
  const open = x >= 0 && x < COLS && y >= 0 && y < ROWS && S.cell[y * COLS + x] !== 'wall';
  const s2 = open ? y * COLS + x : s, kind = S.cell[s2];
  return { s2, kind, bumped: !open, r: kind === 'free' ? REWARD.move : REWARD[kind], end: kind !== 'free' };
}
// The true values, by value iteration: sweep Q*(s, a) = r + γ · max Q*(s′, ·) over every entry until nothing changes.
function solveExact() {
  const Q = blank();
  for (let sweep = 0; sweep < 20000; sweep++) {
    let change = 0;
    for (let s = 0; s < N; s++) if (S.cell[s] === 'free') for (let a = 0; a < 4; a++) {
      const m = act(s, a), q = m.r + (m.end ? 0 : S.gamma * Math.max(...Q[m.s2]));
      change = Math.max(change, Math.abs(q - Q[s][a])); Q[s][a] = q;
    }
    if (change < 1e-12) break;
  }
  S.exact = Q; S.best = follow(Q);
}
// Where a table's arrows lead from the start: which cell ends the episode, after how many moves, for how much reward.
function follow(Q) {
  let s = S.start, ret = 0; const seen = new Set(), cells = [s];
  for (let n = 1; n <= MAX_MOVES; n++) {
    const q = Q[s], top = Math.max(...q);
    if (seen.has(s) || q.every(v => v === top)) break;      // going round in circles, or no opinion yet
    seen.add(s);
    const m = act(s, q.indexOf(top)); ret += m.r; s = m.s2; cells.push(s);
    if (m.end) return { end: m.kind, moves: n, ret, cells };
  }
  return { end: null, moves: 0, ret: null, cells };
}
// Fewest moves from the start to a cell of one kind, walking only through open cells.
function distanceTo(kind) {
  const dist = new Array(N).fill(-1), queue = [S.start]; dist[S.start] = 0;
  while (queue.length) {
    const s = queue.shift();
    for (let a = 0; a < 4; a++) {
      const m = act(s, a); if (m.bumped || dist[m.s2] >= 0) continue;
      dist[m.s2] = dist[s] + 1;
      if (m.kind === kind) return dist[m.s2];
      if (!m.end) queue.push(m.s2);
    }
  }
  return -1;
}
// What a reward d moves away is worth at the start: d − 1 ordinary moves, each costing 0.1, then the reward, all discounted.
const worth = (reward, d) => REWARD.move * (1 - S.gamma ** (d - 1)) / (1 - S.gamma) + S.gamma ** (d - 1) * reward;

/* ---------- the agent ---------- */
// ε-greedy: with probability ε a random move, otherwise the move with the highest number (ties broken at random).
function choose() {
  const coin = S.rand();
  if (coin < S.eps) return { a: S.rand.int(4), explore: true, coin, ties: 0 };
  const q = S.Q[S.pos], top = Math.max(...q), ties = [0, 1, 2, 3].filter(a => q[a] === top);
  return { a: ties.length > 1 ? S.rand.pick(ties) : ties[0], explore: false, coin, ties: ties.length };
}
// One move and the one update it causes. `forced` is a move chosen by the visitor instead of by the agent.
function move(forced) {
  const s = S.pos, pick = forced === undefined ? choose() : { a: forced, manual: true };
  const m = act(s, pick.a), qBefore = S.Q[s].slice(), qNext = S.Q[m.s2].slice(), old = qBefore[pick.a];
  const next = m.end ? 0 : Math.max(...qNext);          // a finished episode has no future
  const target = m.r + S.gamma * next, err = target - old, neu = old + S.alpha * err;
  S.Q[s][pick.a] = neu; S.tried[s][pick.a] = 1;
  S.pos = m.s2; S.moves++; S.ret += m.r; S.trail.push(m.s2); S.note = null;
  S.last = { ...pick, ...m, s, old, next, target, err, neu, qBefore, qNext, alpha: S.alpha, gamma: S.gamma, eps: S.eps, episode: S.episode, move: S.moves, ret: S.ret, trail: S.trail };
  if (m.end || S.moves >= MAX_MOVES) endEpisode(m.end ? m.kind : 'timeout');
}
function endEpisode(how) {
  S.last.over = how; S.returns.push(S.ret);
  chart.push(S.ret, S.best.ret ?? NaN);
  const mine = follow(S.Q);
  S.streak = mine.ret !== null && S.best.ret !== null && Math.abs(mine.ret - S.best.ret) < 1e-9 ? S.streak + 1 : 0;
  S.episode++; newEpisode(); judge();
}
function newEpisode() { S.pos = S.start; S.moves = 0; S.ret = 0; S.trail = [S.start]; }
function forget() {
  S.Q = blank(); S.tried = blank(); S.rand = rng(S.seed); S.episode = 1; S.returns = []; S.streak = 0; S.told = false; S.last = null; S.note = null;
  newEpisode(); chart.clear();
}
// Pause once, with an explanation, when the arrows have matched the best route five episodes running, or when the agent is plainly stuck.
function judge() {
  if (S.told) return;
  const n = S.returns.length, last = S.returns[n - 1];
  if (S.streak >= 5) { S.told = true; S.note = noteLearned(); transport.pause(); }
  else if (S.eps === 0 && n >= 20 && S.returns.slice(-15).every(v => v === last) && (S.best.ret === null || last < S.best.ret - 1e-9)) { S.told = true; S.note = noteStuck(); transport.pause(); }
}

/* ---------- words ---------- */
const num = v => fmt(v, 3), par = v => (v < 0 ? `(${num(v)})` : num(v)), signed = v => (v > 0 ? '+' : '') + fmt(v, 1);
function tellMove(L) {
  const from = cellName(L.s), to = cellName(L.s2), mv = MOVES[L.a].name;
  const why = L.manual ? 'You chose this move.'
    : L.explore ? `It was exploring: its random number came up ${fmt(L.coin, 2)}, below ε = ${fmt(L.eps, 2)}, so it ignored the table and moved at random.`
    : L.ties > 1 ? `${['', '', 'Two', 'Three', 'All four'][L.ties]} moves shared the highest number in ${from}, so it picked one of them.`
    : `This was the move with the highest number in ${from}.`;
  const what = L.bumped ? `From <b>${from}</b> the agent tried to go <b>${mv}</b>, hit a wall and stayed where it was, which still cost 0.1.`
    : `From <b>${from}</b> the agent went <b>${mv}</b> to <b>${to}</b>` + (L.end ? `, ${WORDS[L.kind]}: a reward of ${signed(L.r)}, and the episode is over.` : ', which cost 0.1 like every move.');
  const over = !L.over ? '' : (L.over === 'timeout' ? ` After ${MAX_MOVES} moves with no ending the episode was stopped.` : '') + ` Episode ${L.episode} collected <b>${fmt(L.ret, 1)}</b> in ${L.move} moves; the agent is back at the start.`;
  const title = L.end ? { goal: 'Reached the goal', pit: 'Fell into the pit', prize: 'Took the small prize' }[L.kind]
    : Math.abs(L.err) < 5e-4 ? 'No surprise, so no change' : L.err > 0 ? 'Better than it expected' : 'Worse than it expected';
  const math =
    `reward                         r = <em>${num(L.r)}</em>\n` +
    (L.end ? `the episode ended, nothing follows: best next = <em>0</em>\n` : `best number in ${to}             max(${L.qNext.map(num).join(', ')}) = <em>${num(L.next)}</em>\n`) +
    `target         r + γ × best next = ${num(L.r)} + ${fmt(L.gamma, 2)} × ${par(L.next)} = <em>${num(L.target)}</em>\n` +
    `error             target − old Q = ${num(L.target)} − ${par(L.old)} = <em>${num(L.err)}</em>\n` +
    `new Q          old Q + α × error = ${num(L.old)} + ${fmt(L.alpha, 2)} × ${par(L.err)} = <em>${num(L.neu)}</em>`;
  return { step: `episode ${L.episode} · move ${L.move}`, title, body: `${what} ${why} The number for "${mv} from ${from}" is the only one that changes.${over}`, math };
}
function noteLearned() {
  const b = S.best, n = S.returns.length, dGoal = distanceTo('goal');
  let title = 'Its arrows now follow a best route', math = '';
  let body = `Follow the arrows from the start and you reach <b>${WORDS[b.end]} in ${b.moves} moves</b>, collecting <b>${fmt(b.ret, 1)}</b>. No route does better with this discount: the page checked by solving the whole world exactly. It took ${n} episodes.`;
  if (S.eps > 0.5) body += ' The agent itself has been moving at random nearly all the time, and the table learned the best route anyway. Each update asks what the best move from the next cell would be, not what the agent then did. Lower ε and it will follow its arrows.';
  if (b.end === 'prize' && dGoal > 0) {
    title = 'Learned, and short-sighted';
    body += ` The goal is worth five times as much as the small prize, but with a discount of ${fmt(S.gamma, 2)} it is too far away to matter. Raise the discount and watch the best route change.`;
    math = `the goal, ${dGoal} moves away, seen from the start:        10 × ${fmt(S.gamma, 2)}^${dGoal - 1} less the cost of the moves = <em>${num(worth(REWARD.goal, dGoal))}</em>\n` +
      `the small prize, ${b.moves} moves away, seen from the start:  2 × ${fmt(S.gamma, 2)}^${b.moves - 1} less the cost of the moves = <em>${num(worth(REWARD.prize, b.moves))}</em>`;
  }
  return { step: `episode ${n}`, title, body, math };
}
function noteStuck() {
  const n = S.returns.length, mine = follow(S.Q);
  return { step: `episode ${n}`, title: 'Stuck on the first thing that paid',
    body: `Fifteen episodes in a row have gone exactly the same way${mine.end ? `, to ${WORDS[mine.end]} in ${mine.moves} moves` : ''}, for <b>${fmt(S.returns[n - 1], 1)}</b>. The best possible is <b>${S.best.ret === null ? 'unknown' : fmt(S.best.ret, 1)}</b>. With ε = 0 the agent always takes the move with the highest number. The moves that once paid have numbers above zero; the moves it never tried are still at zero, so they are never chosen and it never finds out what they lead to. Raise ε and press run.` };
}
function tell() {
  if (S.note) story.set(S.note);
  else if (S.last) story.set(tellMove(S.last));
  else story.set({ step: 'ready', title: 'A table full of zeros', body: `The agent, the gold disc, starts at <b>${cellName(S.start)}</b> knowing nothing: every number in its table is 0. Each move costs 0.1, the goal pays 10, the pit costs 10, and either one ends the episode. Press <b>step</b> for one move, or <b>run</b>.` });
}

/* ---------- controls ---------- */
const story = ui.story('#story');
const side = document.querySelector('#side');

const main = ui.card(side, 'Q-learning');
const transport = new Transport(main, {
  speed: 80,
  onStep() { move(); if (transport.running) later(); else render(); return false; },
  onReset() { forget(); render(); },
});
const pace = ui.seg(main, { label: 'speed', options: [[4, 'watch'], [80, 'fast'], [2000, 'fastest']], value: 80, onChange: v => { transport.speed = v; } });
const epsS = ui.slider(main, { label: 'exploration rate ε', min: 0, max: 1, step: 0.01, value: S.eps, hint: 'how often it moves at random', onInput: v => { S.eps = v; S.told = false; } });
const alphaS = ui.slider(main, { label: 'learning rate α', min: 0.05, max: 1, step: 0.05, value: S.alpha, hint: 'how far a number moves to its target', onInput: v => { S.alpha = v; } });
const gammaS = ui.slider(main, { label: 'discount γ', min: 0, max: 0.99, step: 0.01, value: S.gamma, hint: 'what a reward one move later is worth', onInput: v => { S.gamma = v; solveExact(); S.told = false; S.streak = 0; render(); } });

const read = ui.readout(ui.card(side, 'Right now'), [['ep', 'episode'], ['last', 'last episode'], ['route', 'its arrows earn'], ['best', 'best possible']]);

const chartCard = ui.card(side, 'Reward in each episode');
const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
const chart = new Chart(chartHost, { series: [{ name: 'the agent' }, { name: 'best possible', dash: [4, 3] }], xLabel: 'episode' });

const worldCard = ui.card(side, 'The world');
ui.seg(worldCard, { label: 'a click on a cell places', options: [['wall', 'wall'], ['goal', 'goal'], ['pit', 'pit'], ['prize', 'small prize'], ['start', 'start']], value: S.tool, onChange: v => { S.tool = v; } });
ui.seg(worldCard, { label: 'numbers and arrows show', options: [['learned', 'what it learned'], ['exact', 'the true values']], value: S.view, onChange: v => { S.view = v; worldView.request(); } });
ui.button(ui.row(worldCard), { label: 'restore the first world', onClick: () => { transport.pause(); loadMap(MAPS.plain); solveExact(); forget(); render(); } });
ui.legend(worldCard, [['expected to pay', () => theme.series(0), 'square'], ['expected to cost', () => theme.series(1), 'square'], ['the agent', () => theme.c('--gilt')], ['wall', () => theme.c('--ink-faint'), 'square']]);

const driveCard = ui.card(side, 'Drive it yourself');
const driveRow = ui.row(driveCard);
[3, 0, 2, 1].forEach(a => ui.button(driveRow, { label: MOVES[a].name, onClick: () => { transport.pause(); move(a); render(); } }));
const driveHint = document.createElement('div'); driveHint.className = 'lab-field-hint';
driveHint.textContent = 'Your moves update the table with the same rule. Q-learning learns from any moves, not only its own.';
driveCard.appendChild(driveHint);

// Start an experiment: a map, the three settings, a speed, and an empty table.
function begin({ map, eps, gamma, speed }) {
  transport.pause(); loadMap(MAPS[map]);
  S.eps = eps; S.alpha = 0.5; S.gamma = gamma; epsS.set(eps, true); alphaS.set(0.5, true); gammaS.set(gamma, true); pace.set(speed);
  solveExact(); forget(); render();
}
ui.tries(ui.card(side, 'Try this'), [
  { title: 'Never explore', text: 'A small prize sits two moves from the start and ε is 0. The agent finds the prize, and never learns that the goal exists.', run: () => { begin({ map: 'prize', eps: 0, gamma: 0.9, speed: 80 }); transport.run(); } },
  { title: 'Explore all the time', text: 'Same world, ε = 1: every move is random and every episode goes badly. Watch what the arrows learn anyway.', run: () => { begin({ map: 'prize', eps: 1, gamma: 0.9, speed: 2000 }); transport.run(); } },
  { title: 'A short-sighted agent', text: 'Same world, discount 0.5. Ten moves away, the goal is worth almost nothing, so the best policy is to take the small prize.', run: () => { begin({ map: 'prize', eps: 0.2, gamma: 0.5, speed: 80 }); transport.run(); } },
  { title: 'Block its route', text: 'Let it learn the first world, then put a wall on the route it found. The table is now wrong and it has to find out the hard way.', run: blockRoute },
]);
function blockRoute() {
  begin({ map: 'plain', eps: 0.1, gamma: 0.9, speed: 80 });
  for (let k = 0; k < 60000 && S.streak < 5; k++) move();          // the same moves as pressing run, only not drawn one by one
  const cells = follow(S.Q).cells, at = cells[Math.floor(cells.length / 2)];
  if (cells.length < 3) return render();
  S.cell[at] = 'wall'; S.Q[at] = [0, 0, 0, 0]; S.tried[at] = [0, 0, 0, 0];
  newEpisode();
  worldChanged(`It learned a route in ${S.returns.length} episodes. A wall now stands on that route, at <b>${cellName(at)}</b>, and the arrows still point into it. Press <b>run</b> and watch the reward fall, then recover.`);
}

/* ---------- drawing ---------- */
// A canvas that always fits its host, the way the kit's Plot does: the host owns the size, the canvas is made here,
// and it is redrawn when the host is resized or the theme flips.
function surface(sel, draw) {
  const host = document.querySelector(sel), canvas = document.createElement('canvas'); host.appendChild(canvas);
  let raf = 0;
  const me = {
    host, canvas,
    draw() {
      if (!host.isConnected) return;
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
      draw(g, w, h);
    },
    request() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; me.draw(); }); },
    title(text) { const t = document.createElement('div'); t.className = 'lab-plot-title'; t.textContent = text; host.appendChild(t); return me; },
  };
  new ResizeObserver(() => me.draw()).observe(host);
  theme.onChange(() => me.draw());
  return me;
}
// Values run from −10 to 10; the square root keeps the small ones visible.
const tint = v => diverge(Math.sign(v) * 0.8 * Math.sqrt(Math.min(1, Math.abs(v) / 10)));
const qText = v => (Math.abs(v) >= 9.995 ? v.toFixed(1) : v.toFixed(2)).replace('-', '−');
const mono = px => `600 ${px}px ${theme.c('--font-mono')}`, sans = (px, wt = 600) => `${wt} ${px}px ${theme.c('--font-sans')}`;

function arrow(g, x1, y1, x2, y2, color, width = 2) {
  const ang = Math.atan2(y2 - y1, x2 - x1), head = width * 3.4;
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = width; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2 - Math.cos(ang) * head * 0.7, y2 - Math.sin(ang) * head * 0.7); g.stroke();
  g.beginPath(); g.moveTo(x2 + Math.cos(ang) * head * 0.4, y2 + Math.sin(ang) * head * 0.4);
  g.lineTo(x2 - head * Math.cos(ang - 0.55), y2 - head * Math.sin(ang - 0.55)); g.lineTo(x2 - head * Math.cos(ang + 0.55), y2 - head * Math.sin(ang + 0.55)); g.closePath(); g.fill();
}
function triangle(g, x, y, s, a) {
  const c = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], p = c[a], q = c[(a + 1) % 4];
  g.beginPath(); g.moveTo(x + s / 2, y + s / 2); g.lineTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.closePath();
}
// One cell. An open cell is four triangles, one for each move out of it, tinted by that move's number, with an arrow
// for the best move. o.numbers writes the numbers (o.show picks which); o.mark and o.ring outline one triangle each.
// o.layer draws only the tints ('under') or only what is written on them ('over'), so a path can run between the two.
function drawCell(g, x, y, s, kind, q, o = {}) {
  const cx = x + s / 2, cy = y + s / 2, ink = theme.c('--ink'), under = o.layer !== 'over', over = o.layer !== 'under';
  if (kind !== 'free') {
    if (under) { g.fillStyle = kind === 'wall' ? alpha(theme.c('--ink-faint'), 0.5) : tint(REWARD[kind]); g.fillRect(x, y, s, s); }
    if (over && kind !== 'wall') {
      g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = sans(clamp(s * 0.16, 9, 14), 720); g.fillText(kind === 'prize' ? 'prize' : kind, cx, cy - s * 0.12);
      g.font = mono(clamp(s * 0.17, 9, 15)); g.fillText((REWARD[kind] > 0 ? '+' : '−') + Math.abs(REWARD[kind]), cx, cy + s * 0.14);
    }
    return;
  }
  if (under) for (let a = 0; a < 4; a++) { triangle(g, x, y, s, a); g.fillStyle = tint(q[a]); g.fill(); g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.stroke(); }
  if (!over) return;
  if (o.numbers) {
    const at = [[cx, y + s * 0.16], [x + s * 0.805, cy], [cx, y + s * 0.84], [x + s * 0.195, cy]];
    g.font = mono(clamp(s * 0.115, 8.5, 13)); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink;
    for (let a = 0; a < 4; a++) if (!o.show || o.show[a]) g.fillText(qText(q[a]), at[a][0], at[a][1]);
  }
  const top = Math.max(...q);
  if (!q.every(v => v === top)) { const m = MOVES[q.indexOf(top)], d = s * 0.075; arrow(g, cx - m.dx * d, cy - m.dy * d, cx + m.dx * d, cy + m.dy * d, ink, clamp(s * 0.026, 1.5, 3)); }
  g.lineJoin = 'round';
  if (o.ring !== undefined) { triangle(g, x, y, s, o.ring); g.strokeStyle = ink; g.lineWidth = 2; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); }
  if (o.mark !== undefined) { triangle(g, x, y, s, o.mark); g.strokeStyle = theme.c('--gilt'); g.lineWidth = 2.5; g.stroke(); }
}

let geo = { x: 0, y: 0, s: 10 };                       // where the grid sits on the canvas, for clicks
const worldView = surface('#world', (g, w, h) => {
  const s = Math.max(8, Math.floor(Math.min((w - 34) / COLS, (h - 52) / ROWS)));
  geo = { s, x: Math.round((w - s * COLS) / 2 + 7), y: Math.round((h - s * ROWS) / 2 + 8) };
  const at = i => [geo.x + (i % COLS) * s, geo.y + Math.floor(i / COLS) * s], mid = i => { const p = at(i); return [p[0] + s / 2, p[1] + s / 2]; };
  const exact = S.view === 'exact', table = exact ? S.exact : S.Q, L = S.last;
  const cells = layer => { for (let i = 0; i < N; i++) { const [x, y] = at(i); drawCell(g, x, y, s, S.cell[i], table[i], { layer, numbers: s >= 66, show: exact ? null : S.tried[i], mark: !exact && L && L.s === i ? L.a : undefined }); } };
  cells('under');
  // the path of this episode, or of the one that has just ended, under the numbers
  const trail = S.trail.length > 1 ? S.trail : L && L.over ? L.trail : [];
  if (trail.length > 1) {
    g.strokeStyle = alpha(theme.c('--gilt'), 0.5); g.lineWidth = Math.max(3, s * 0.07); g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath();
    trail.forEach((c, k) => { const p = mid(c); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.stroke();
  }
  cells('over');
  g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1;
  for (let i = 0; i < N; i++) { const [x, y] = at(i); g.strokeRect(x + 0.5, y + 0.5, s, s); }
  { const [x, y] = at(S.start); g.strokeStyle = theme.c('--ink'); g.lineWidth = 2; g.setLineDash([5, 4]); g.strokeRect(x + 3, y + 3, s - 6, s - 6); g.setLineDash([]); }
  g.fillStyle = theme.c('--plot-axis'); g.font = mono(11); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let c = 0; c < COLS; c++) g.fillText('ABCDEFG'[c], geo.x + (c + 0.5) * s, geo.y + ROWS * s + 11);
  for (let r = 0; r < ROWS; r++) g.fillText(String(r + 1), geo.x - 10, geo.y + (r + 0.5) * s);
  const p = mid(S.pos);
  g.beginPath(); g.arc(p[0], p[1], s * 0.13, 0, Math.PI * 2); g.fillStyle = theme.c('--gilt'); g.fill(); g.lineWidth = 2; g.strokeStyle = theme.c('--plot-ring'); g.stroke();
}).title('the world and the table');

// The last update as a picture: the cell the agent left, the cell it landed in, and the old number moving toward its target.
const updateView = surface('#update', (g, w, h) => {
  const L = S.last, ink = theme.c('--ink'), muted = theme.c('--ink-muted');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!L) { g.fillStyle = muted; g.font = sans(14); g.fillText('Nothing has happened yet.', w / 2, h / 2 - 11); g.fillText('Press step.', w / 2, h / 2 + 11); return; }
  const cs = Math.floor(clamp(Math.min((w - 84) / 2, h - 196), 56, 132)), x1 = Math.round((w - 2 * cs - 44) / 2), x2 = x1 + cs + 44;
  const top = Math.max(34, Math.round((h - cs - 162) / 2)), cy = top + 20 + cs / 2;
  g.fillStyle = muted; g.font = sans(12);
  g.fillText('before, in ' + cellName(L.s), x1 + cs / 2, top + 7); g.fillText(L.bumped ? 'after, still ' + cellName(L.s2) : 'after, in ' + cellName(L.s2), x2 + cs / 2, top + 7);
  drawCell(g, x1, top + 20, cs, 'free', L.qBefore, { numbers: true, mark: L.a });
  drawCell(g, x2, top + 20, cs, L.kind, L.qNext, { numbers: true, ring: L.end ? undefined : L.qNext.indexOf(L.next) });
  g.strokeStyle = theme.c('--plot-axis'); g.lineWidth = 1; g.strokeRect(x1 + 0.5, top + 20.5, cs, cs); g.strokeRect(x2 + 0.5, top + 20.5, cs, cs);
  arrow(g, x1 + cs + 9, cy, x2 - 9, cy, ink, 2);
  g.fillStyle = muted; g.font = sans(11); g.fillText(MOVES[L.a].name, (x1 + cs + x2) / 2, cy - 12);
  g.fillText('old ' + qText(L.old), x1 + cs / 2, top + 20 + cs + 13); g.fillText(L.end ? 'reward ' + qText(L.r) : 'best next ' + qText(L.next), x2 + cs / 2, top + 20 + cs + 13);
  // the number line: old value, target, and how far the update went
  const y = top + 20 + cs + 70, lo = Math.min(L.old, L.target), hi = Math.max(L.old, L.target), pad = 34, same = hi - lo < 5e-4;
  const X = v => (same ? w / 2 : pad + (v - lo) / (hi - lo) * (w - 2 * pad));
  g.strokeStyle = theme.c('--ink-faint'); g.lineWidth = 2; g.beginPath(); g.moveTo(X(lo), y); g.lineTo(X(hi), y); g.stroke();
  if (Math.abs(X(L.neu) - X(L.old)) > 6) arrow(g, X(L.old), y, X(L.neu), y, theme.c('--gilt'), 3.5);
  g.beginPath(); g.arc(X(L.target), y, 5, 0, 7); g.fillStyle = ink; g.fill();
  g.beginPath(); g.arc(X(L.old), y, 5, 0, 7); g.fillStyle = theme.c('--plot-ground'); g.fill(); g.strokeStyle = ink; g.lineWidth = 2; g.stroke();
  g.beginPath(); g.arc(X(L.neu), y, 5.5, 0, 7); g.fillStyle = theme.c('--gilt'); g.fill(); g.strokeStyle = theme.c('--plot-ring'); g.lineWidth = 1.5; g.stroke();
  g.fillStyle = ink; g.font = mono(12);
  if (same) g.fillText('old = target = ' + num(L.old), w / 2, y - 18);
  else {
    const oldLeft = L.old <= L.target;
    g.textAlign = oldLeft ? 'left' : 'right'; g.fillText('old ' + num(L.old), X(L.old) + (oldLeft ? -8 : 8), y - 18);
    g.textAlign = oldLeft ? 'right' : 'left'; g.fillText('target ' + num(L.target), X(L.target) + (oldLeft ? 8 : -8), y - 18);
    g.textAlign = 'center'; g.fillText('new ' + num(L.neu), clamp(X(L.neu), 46, w - 46), y + 19);
  }
  g.textAlign = 'center'; g.fillStyle = muted; g.font = sans(12);
  g.fillText(same ? 'nothing to correct' : `the number moved ${fmt(L.alpha, 2)} of the way to its target`, w / 2, y + 42);
}).title('the last update');

/* ---------- pointing at and editing the world ---------- */
const tip = document.createElement('div'); tip.className = 'lab-tip'; tip.hidden = true; worldView.host.appendChild(tip);
const cellAt = e => {
  const b = worldView.canvas.getBoundingClientRect(), cx = Math.floor((e.clientX - b.left - geo.x) / geo.s), cy = Math.floor((e.clientY - b.top - geo.y) / geo.s);
  return cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS ? cy * COLS + cx : -1;
};
worldView.host.classList.add('is-pointer');
worldView.canvas.addEventListener('pointermove', e => {
  const i = cellAt(e); if (i < 0) { tip.hidden = true; return; }
  const kind = S.cell[i], q = (S.view === 'exact' ? S.exact : S.Q)[i];
  tip.textContent = cellName(i) + (kind === 'wall' ? '\na wall' : kind !== 'free' ? `\n${WORDS[kind]}: reward ${signed(REWARD[kind])}\nthe episode ends here` : (i === S.start ? ' (start)' : '') + '\n' + MOVES.map((m, a) => m.name.padEnd(6) + qText(q[a])).join('\n'));
  const b = worldView.canvas.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
  tip.hidden = false; tip.style.left = px + 'px'; tip.style.top = clamp(py, 48, b.height - 48) + 'px';
  tip.style.transform = px > b.width * 0.6 ? 'translate(calc(-100% - 14px), -50%)' : 'translate(14px, -50%)';
});
worldView.canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
worldView.canvas.addEventListener('click', e => { const i = cellAt(e); if (i >= 0) edit(i); });

function edit(i) {
  const kind = S.cell[i], tool = S.tool;
  if (tool === 'start') { if (kind !== 'free' || i === S.start) return; S.start = i; newEpisode(); return worldChanged(`Episodes now start at <b>${cellName(i)}</b>.`); }
  if (i === S.start) return;                                             // the start cell stays open
  if (tool === 'wall') { if (kind !== 'free' && kind !== 'wall') return; S.cell[i] = kind === 'wall' ? 'free' : 'wall'; }
  else if (kind === tool) { if (tool === 'goal') return; S.cell[i] = 'free'; }    // a click on the pit or the prize takes it away; the goal can only move
  else { if (kind !== 'free') return; const old = S.cell.indexOf(tool); if (old >= 0) S.cell[old] = 'free'; S.cell[i] = tool; }
  S.Q[i] = [0, 0, 0, 0]; S.tried[i] = [0, 0, 0, 0];
  if (S.pos === i) newEpisode();
  worldChanged(`<b>${cellName(i)}</b> is now ${{ free: 'an open cell', wall: 'a wall', goal: 'the goal', pit: 'the pit', prize: 'the small prize' }[S.cell[i]]}.`);
}
// The map changed: solve it again, and leave the table alone. Finding out that it is out of date is the agent's job.
function worldChanged(what) {
  solveExact(); S.told = false; S.streak = 0;
  S.note = { step: 'the world changed', title: 'The table does not know yet', body: `${what} Whatever the agent learned is still in its table, and some of it may now be wrong. It can only find that out by walking into the change. The best possible reward is now <b>${S.best.ret === null ? 'unknown: no arrows lead anywhere' : fmt(S.best.ret, 1)}</b>.` };
  render();
}

/* ---------- keeping the page in step with the state ---------- */
function render() {
  const mine = follow(S.Q), same = mine.ret !== null && S.best.ret !== null && Math.abs(mine.ret - S.best.ret) < 1e-9;
  read.set('ep', String(S.episode));
  read.set('last', S.returns.length ? fmt(S.returns[S.returns.length - 1], 1) : '—');
  read.set('route', mine.ret === null ? 'nothing' : fmt(mine.ret, 1), same);
  read.set('best', S.best.ret === null ? 'nothing' : fmt(S.best.ret, 1));
  tell(); worldView.request(); updateView.request();
}
let waiting = false;
function later() { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; render(); }); } }   // while running, once a frame is enough

window.__lab = { S, move, follow, act, render };   // the live state, for the console and for tests
loadMap(MAPS.plain); solveExact(); forget(); render();
