// Quantum circuits. Build a circuit on a grid of wires, walk through it one gate at a time, and after every gate see
// the whole state (each outcome's amplitude and probability) and each qubit's Bloch vector, taken from its reduced
// density matrix so that entanglement shows as the arrow getting shorter.
// The physics is in sim.js and the ready-made circuits in circuits.js (both checked by node tests); this file is the page.
import { ui, Transport, theme, rng, fmt, alpha, mix, clamp } from '../../../lab/lab.js';
import { run, probs, bloch, inner, matrix, sample, ket, mask, ROTATION, TWO } from './sim.js';
import { PRESETS, EXPERIMENTS, inOrder } from './circuits.js';

const MAXQ = 4, MINC = 8, MAXC = 14, STEP = Math.PI / 24, VIEW = { az: 0.55, el: 0.3 };
const $ = s => document.querySelector(s);
const S = {
  n: 2, gates: [], uid: 0,
  k: 0,                       // how many gates have been applied to the state on screen
  tool: 'H', theta: Math.PI / 2,
  sel: null,                  // id of the gate the angle slider is tied to
  intro: '',                  // the sentence of the ready-made circuit that is loaded
  pending: null, hover: null, drag: null, band: null,
  shots: 100, seed: 1, counts: null, countShots: 0, countSeed: 0,
  view: { ...VIEW },
};
let T = { order: [], states: [] };   // the gates in the order they are applied, and every state along the way
const now = () => T.states[S.k];
function compute() { T.order = inOrder(S.gates); T.states = run(S.n, T.order); S.k = clamp(S.k, 0, T.order.length); }

/* ---------- words and numbers ---------- */
const isTwo = t => TWO.includes(t), isRot = t => ROTATION.includes(t);
const LABEL = { H: 'H', X: 'X', Y: 'Y', Z: 'Z', S: 'S', T: 'T', Sdg: 'S†', Tdg: 'T†', RX: 'Rx', RY: 'Ry', RZ: 'Rz', CNOT: 'CNOT', CZ: 'CZ', SWAP: 'SWAP' };
/** An angle as a fraction of π when it is one: π/2, −3π/4. */
function angleText(th) {
  const k = th / STEP, r = Math.round(k);
  if (Math.abs(k - r) > 1e-9) return fmt(th, 3);
  if (r === 0) return '0';
  const gcd = (a, b) => (b ? gcd(b, a % b) : a), d = gcd(Math.abs(r), 24), num = Math.abs(r) / d, den = 24 / d;
  return (r < 0 ? '−' : '') + (num === 1 ? '' : num) + 'π' + (den === 1 ? '' : '/' + den);
}
const gateLabel = g => LABEL[g.type] + (isRot(g.type) ? '(' + angleText(g.theta) + ')' : '');
const gateName = g => (g.type === 'CNOT' ? `CNOT with control q${g.q} and target q${g.q2}` : g.type === 'CZ' ? `CZ on q${g.q} and q${g.q2}` : g.type === 'SWAP' ? `SWAP of q${g.q} and q${g.q2}` : `${gateLabel(g)} on q${g.q}`);
const gateShort = g => (g.type === 'CNOT' ? `CNOT q${g.q}→q${g.q2}` : isTwo(g.type) ? `${g.type} q${g.q},q${g.q2}` : `${gateLabel(g)} q${g.q}`);
const tidy = v => (Math.abs(v) < 1e-12 ? 0 : v);
/** A complex number as people write it: 0.707, −0.500i, 0.354 − 0.354i. */
function cx(re, im) {
  re = tidy(re); im = tidy(im);
  if (im === 0) return fmt(re);
  if (re === 0) return fmt(im) + 'i';
  return fmt(re) + (im < 0 ? ' − ' : ' + ') + fmt(Math.abs(im)) + 'i';
}
const par = s => (/^−|\s/.test(s) ? '(' + s + ')' : s);
const degrees = phi => { let d = Math.round(phi * 1800 / Math.PI) / 10; if (d <= -180) d = 180; return String(d).replace('-', '−') + '°'; };
/** The whole state as a sum of its non-zero terms. */
function stateText(s) {
  const n = s.n, live = [];
  for (let j = 0; j < s.re.length; j++) if (Math.hypot(s.re[j], s.im[j]) > 1e-9) live.push(j);
  const same = live.every(j => Math.abs(s.re[j] - s.re[live[0]]) < 1e-9 && Math.abs(s.im[j] - s.im[live[0]]) < 1e-9);
  if (live.length > 6 && same) return `${par(cx(s.re[live[0]], s.im[live[0]]))} × (${live.length === s.re.length ? 'every one of the ' + live.length + ' outcomes' : live.length + ' outcomes'})`;
  let out = '';
  live.slice(0, 6).forEach((j, i) => {
    const a = cx(s.re[j], s.im[j]), term = (a.includes(' ') ? '(' + a + ')' : a) + '|' + ket(j, n) + '⟩';
    out += i === 0 ? term : term[0] === '−' ? ' − ' + term.slice(1) : ' + ' + term;
  });
  return out + (live.length > 6 ? ` + … (${live.length} terms)` : '');
}

/* ---------- a drawing surface: the host owns the size, the canvas is made here, it redraws on resize and on theme change ---------- */
function surface(host, title, draw) {
  const canvas = document.createElement('canvas'); host.appendChild(canvas);
  if (title) { const t = document.createElement('div'); t.className = 'lab-plot-title'; t.textContent = title; host.appendChild(t); }
  let raf = 0;
  const paintNow = () => {
    raf = 0;
    if (!host.isConnected) return;
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    g.fillStyle = theme.c('--plot-ground'); g.fillRect(0, 0, w, h);
    draw(g, w, h);
  };
  new ResizeObserver(paintNow).observe(host); theme.onChange(paintNow);
  return { host, canvas, request() { if (!raf) raf = requestAnimationFrame(paintNow); } };
}

/* ---------- the story: what the gate just did, with the real amplitudes ---------- */
const story = ui.story('#story');
const ABOUT = {
  H: () => '<b>H</b> (Hadamard) turns a certain 0 or 1 into an even mix of both, and turns such a mix back into a certain value. On the sphere it swaps the z axis with the x axis.',
  X: () => '<b>X</b> flips 0 and 1: a half turn about the x axis.',
  Y: () => '<b>Y</b> is a half turn about the y axis: it flips 0 and 1 and turns their phases.',
  Z: () => '<b>Z</b> leaves |0⟩ alone and flips the sign of |1⟩: a half turn about the z axis.',
  S: () => '<b>S</b> multiplies the |1⟩ part by i: a quarter turn about the z axis.',
  Sdg: () => '<b>S†</b> multiplies the |1⟩ part by −i: a quarter turn about the z axis, the other way from S.',
  T: () => '<b>T</b> multiplies the |1⟩ part by e^(iπ/4): an eighth of a turn about the z axis.',
  Tdg: () => '<b>T†</b> multiplies the |1⟩ part by e^(−iπ/4): an eighth of a turn about the z axis, the other way from T.',
  RX: g => `<b>Rx</b> turns the arrow about the x axis by ${angleText(g.theta)} (${degrees(g.theta)}).`,
  RY: g => `<b>Ry</b> turns the arrow about the y axis by ${angleText(g.theta)} (${degrees(g.theta)}).`,
  RZ: g => `<b>Rz</b> turns the arrow about the z axis by ${angleText(g.theta)} (${degrees(g.theta)}).`,
  CNOT: g => `<b>CNOT</b> flips the target q${g.q2} in every term where the control q${g.q} is 1, and leaves the terms where it is 0.`,
  CZ: g => `<b>CZ</b> flips the sign of every term where q${g.q} and q${g.q2} are both 1. It has no real control or target: either way round it is the same gate.`,
  SWAP: g => `<b>SWAP</b> exchanges the states of q${g.q} and q${g.q2}.`,
};
function whyNothing(g, a) {
  const p1 = q => bloch(a, q).p1;
  if (g.type === 'CNOT' && p1(g.q) < 1e-12) return `the control q${g.q} is 0 in every term, so the target never flips.`;
  if (g.type === 'CZ' && (p1(g.q) < 1e-12 || p1(g.q2) < 1e-12)) return 'there is no term where both qubits are 1.';
  if (['Z', 'S', 'Sdg', 'T', 'Tdg'].includes(g.type) && p1(g.q) < 1e-12) return `q${g.q} has no |1⟩ part for it to act on.`;
  if (isRot(g.type) && Math.abs(g.theta) < 1e-12) return 'a turn by zero is no turn.';
  return 'this is a state the gate leaves exactly as it is.';
}
// The arithmetic of one gate on the amplitudes it touched.
function gateMath(g, a, b) {
  const n = a.n, N = a.re.length, A = j => cx(a.re[j], a.im[j]), B = j => cx(b.re[j], b.im[j]), K = j => '|' + ket(j, n) + '⟩';
  const on = j => Math.hypot(a.re[j], a.im[j]) > 1e-9, lines = [];
  if (g.type === 'CNOT' || g.type === 'SWAP') {
    const ma = mask(n, g.q), mb = mask(n, g.q2), pairs = [];
    for (let i = 0; i < N; i++) if ((i & ma) && !(i & mb)) { const j = g.type === 'CNOT' ? i | mb : i ^ ma ^ mb; if (on(i) || on(j)) pairs.push([i, j]); }
    lines.push(g.type === 'CNOT' ? `CNOT trades the two amplitudes of each pair with q${g.q} = 1 that differ only in q${g.q2}` : `SWAP trades the amplitudes of each pair where q${g.q} and q${g.q2} differ`);
    pairs.slice(0, 3).forEach(([i, j]) => lines.push(`${K(i)} ↔ ${K(j)}: ${A(i)}, ${A(j)} → <em>${B(i)}, ${B(j)}</em>`));
    if (pairs.length > 3) lines.push(`… and ${pairs.length - 3} more pairs`);
    if (!pairs.length) lines.push('every such amplitude is 0 here');
  } else if (g.type === 'CZ') {
    const ma = mask(n, g.q), mb = mask(n, g.q2), hit = [];
    for (let i = 0; i < N; i++) if ((i & ma) && (i & mb) && on(i)) hit.push(i);
    lines.push(`CZ multiplies by −1 every amplitude with q${g.q} = 1 and q${g.q2} = 1`);
    hit.slice(0, 3).forEach(i => lines.push(`${K(i)}: ${A(i)} → <em>${B(i)}</em>`));
    if (hit.length > 3) lines.push(`… and ${hit.length - 3} more`);
    if (!hit.length) lines.push('every such amplitude is 0 here');
  } else {
    const U = matrix(g.type, g.theta || 0), e = z => cx(z[0], z[1]), m = mask(n, g.q);
    let best = 0, top = -1;   // show the pair of amplitudes that carries the most weight
    for (let i = 0; i < N; i++) if (!(i & m)) { const wt = a.re[i] ** 2 + a.im[i] ** 2 + a.re[i | m] ** 2 + a.im[i | m] ** 2; if (wt > top) { top = wt; best = i; } }
    const i = best, j = best | m, t = (u, k) => `${par(e(u))} × ${par(A(k))}`;
    lines.push(`${gateLabel(g)} = [${e(U[0][0])}, ${e(U[0][1])}; ${e(U[1][0])}, ${e(U[1][1])}]` + (n > 1 ? `, on each pair that differs only in q${g.q}` : ''));
    lines.push(`${K(i)}: ${t(U[0][0], i)} + ${t(U[0][1], j)} = <em>${B(i)}</em>`);
    lines.push(`${K(j)}: ${t(U[1][0], i)} + ${t(U[1][1], j)} = <em>${B(j)}</em>`);
  }
  lines.push(`before  ${stateText(a)}`, `after   <em>${stateText(b)}</em>`);
  return lines.join('\n');
}
function tell(prefix = '') {
  const total = T.order.length, lead = prefix ? prefix + ' ' : '';
  if (S.k === 0) {
    story.set({
      step: 'start', title: total ? 'Every wire starts in |0⟩' : 'An empty circuit',
      body: lead + (total
        ? `No gate has been applied yet, so the state is |${ket(0, S.n)}⟩ for certain and every arrow points to the top of its sphere. Press <b>step</b> to apply the first gate, ${gateName(T.order[0])}, or <b>run</b> to play the whole circuit.`
        : 'Every wire is in |0⟩. Pick a gate on the right, then click a wire to place it.'),
      math: `|ψ⟩ = ${stateText(now())}`,
    });
    return;
  }
  const i = S.k - 1, g = T.order[i], a = T.states[i], b = T.states[i + 1];
  const ov = inner(a, b), same = ov[0] * ov[0] + ov[1] * ov[1] > 1 - 1e-12, identical = same && Math.hypot(ov[0] - 1, ov[1]) < 1e-9;
  const pa = probs(a), pb = probs(b);
  let dp = 0; for (let j = 0; j < pa.length; j++) dp = Math.max(dp, Math.abs(pa[j] - pb[j]));
  const parts = [ABOUT[g.type](g)];
  if (identical) parts.push('Here it changes nothing: ' + whyNothing(g, a));
  else if (same) parts.push(`Here every amplitude is multiplied by the same number, ${cx(ov[0], ov[1])}. That is a <b>global phase</b>: no measurement can see it, so the arrows and the bars stay where they were.`);
  else if (dp < 1e-9) parts.push('Here no outcome became more or less likely. Only <b>phases</b> turned: look at the hands on the discs.');
  else {
    const moved = (g.q2 === undefined ? [g.q] : [g.q, g.q2]).map(q => [q, bloch(a, q).p1, bloch(b, q).p1]).filter(([, x, y]) => Math.abs(x - y) > 1e-9);
    parts.push(moved.length ? moved.map(([q, x, y]) => `The chance that q${q} reads 1 went from ${fmt(tidy(x))} to ${fmt(tidy(y))}.`).join(' ') : 'The chances of the outcomes changed: compare the bars with the step before.');
  }
  // arrow lengths: the sign of entanglement
  const len = []; let shrank = false, grew = false;
  for (let q = 0; q < S.n; q++) { const x = bloch(a, q).r, y = bloch(b, q).r; if (Math.abs(x - y) > 1e-6) { len.push(`q${q} ${fmt(tidy(x))} → ${fmt(tidy(y))}`); if (y < x) shrank = true; else grew = true; } }
  if (len.length) parts.push(`Arrow lengths: ${len.join(', ')}. ` + (shrank && grew ? 'A shorter arrow means that qubit is more <b>entangled</b> with the others; a longer one, less.' : shrank ? 'A shorter arrow means that qubit is now <b>entangled</b> with the others and has less of a state of its own.' : 'A longer arrow means that qubit is less entangled than it was.'));
  if (g.note) parts.push(g.note);
  if (S.k === total && !g.note) parts.push('That was the last gate. Press <b>measure</b> to sample this state.');
  story.set({ step: `gate ${S.k} of ${total}`, title: gateName(g), body: lead + parts.join(' '), math: gateMath(g, a, b) });
}
function tellMeasure() {
  const p = probs(now()), n = S.n, shots = S.countShots, c = S.counts;
  const idx = [...p.keys()].filter(j => p[j] > 1e-12 || c[j] > 0).sort((x, y) => p[y] - p[x] || x - y);
  const lines = idx.slice(0, 6).map(j => `|${ket(j, n)}⟩  p = ${fmt(p[j])}  expected ${(shots * p[j]).toFixed(1)}  got <em>${c[j]}</em>`);
  if (idx.length > 6) lines.push(`… and ${idx.length - 6} more outcomes, all in the table`);
  lines.push(`seed ${S.countSeed}`);
  const sure = idx.length === 1;
  story.set({
    step: 'measure',
    title: shots === 1 ? `One shot read ${ket(c.indexOf(1), n)}` : `${shots.toLocaleString('en')} shots`,
    body: shots === 1
      ? 'A measurement reads every qubit once and gets one outcome, picked with the probabilities of the state on screen. One shot tells you nothing about the amplitudes. Take more shots and the counts start to show the bars.'
      : sure ? 'Each shot reads every qubit once. This state has one certain outcome, so every shot reads the same.'
        : 'Each shot reads every qubit once and gets one outcome, picked with the probabilities of the state on screen. The counts land near shots × probability, not on it. That gap is <b>sampling noise</b>, and it shrinks like 1/√shots. Press measure again for a fresh sample.',
    math: lines.join('\n'),
  });
}

/* ---------- the circuit ---------- */
const HINT = 'Click a wire to place a gate (CNOT, CZ, SWAP: drag between two wires). Click a gate to see the state after it. Drag moves it, shift-click removes it.';
const hintEl = $('#hint');
const setHint = (text = HINT) => { hintEl.textContent = text; };
const circuitHost = $('#circuit'), blochHost = $('#bloch'), ampsHost = $('#amps');
const baseRow = () => (window.innerWidth < 700 || S.n > 3 ? 46 : 56);
// tall enough for the wires, and never a flat strip: at least a sixth of its width
const circuitHeight = () => Math.max(48 + baseRow() * S.n, Math.ceil(circuitHost.clientWidth / 5.9) + 4);
const columns = () => clamp(S.gates.reduce((m, g) => Math.max(m, g.col), -1) + 2, MINC, MAXC);
function geo() {
  const w = circuitHost.clientWidth, small = w < 560, left = small ? 40 : 62, top = 34, rowH = (circuitHost.clientHeight - 44) / S.n, nCols = columns();
  const cw = clamp((w - left - 10) / nCols, 18, 120), gs = Math.max(14, Math.min(cw - 6, rowH - 14, 40));
  return { w, small, left, top, rowH, nCols, cw, gs, x: c => left + cw * (c + 0.5), y: r => top + rowH * (r + 0.5) };
}
const span = g => (g.q2 === undefined ? [g.q, g.q] : [Math.min(g.q, g.q2), Math.max(g.q, g.q2)]);
const gateAt = (col, row) => S.gates.find(g => g.col === col && row >= span(g)[0] && row <= span(g)[1]);
const isFree = (col, lo, hi, except) => !S.gates.some(g => g !== except && g.col === col && span(g)[0] <= hi && span(g)[1] >= lo);

// mode: 'done' (already applied), 'now' (the gate just applied), 'todo' (still to come), 'ghost' (a preview)
function drawGate(g, G, gt, mode, at = gt) {
  const x = G.x(at.col), s = G.gs, ink = theme.c('--ink'), mono = theme.c('--font-mono');
  const line = mode === 'now' ? theme.c('--gilt-ink') : ink;
  g.save();
  g.globalAlpha = mode === 'todo' ? 0.5 : mode === 'ghost' ? 0.5 : 1;
  if (isTwo(gt.type)) {
    const y1 = G.y(at.q), y2 = G.y(at.q2), dotR = Math.max(3.5, s * 0.14), rr = Math.max(7, Math.min(s * 0.36, 13)), k = Math.max(4, s * 0.2);
    g.strokeStyle = line; g.fillStyle = line; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y1); g.lineTo(x, y2); g.stroke();
    const dot = y => { g.beginPath(); g.arc(x, y, dotR, 0, 7); g.fill(); };
    const cross = y => { g.beginPath(); g.moveTo(x - k, y - k); g.lineTo(x + k, y + k); g.moveTo(x + k, y - k); g.lineTo(x - k, y + k); g.stroke(); };
    if (gt.type === 'CNOT') {
      dot(y1);
      g.beginPath(); g.arc(x, y2, rr, 0, 7); g.fillStyle = theme.c('--plot-ground'); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(x - rr, y2); g.lineTo(x + rr, y2); g.moveTo(x, y2 - rr); g.lineTo(x, y2 + rr); g.stroke();
    } else if (gt.type === 'CZ') { dot(y1); dot(y2); } else { cross(y1); cross(y2); }
  } else {
    const y = G.y(at.q), rot = isRot(gt.type), label = LABEL[gt.type];
    g.beginPath();
    if (g.roundRect) g.roundRect(x - s / 2, y - s / 2, s, s, 5); else g.rect(x - s / 2, y - s / 2, s, s);
    g.fillStyle = mode === 'now' ? theme.c('--gilt') : theme.c('--ground-raised'); g.fill();
    g.lineWidth = 2; g.strokeStyle = mode === 'now' ? theme.c('--edge') : ink;
    if (mode === 'ghost') g.setLineDash([4, 3]);
    g.stroke(); g.setLineDash([]);
    g.fillStyle = mode === 'now' ? theme.c('--on-gilt') : ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    const fs = (s >= 34 ? 15 : s >= 24 ? 12.5 : 10.5) - (label.length > 1 ? 1.5 : 0);
    g.font = `700 ${fs}px ${mono}`;
    if (rot && s >= 34) { g.fillText(label, x, y - 6); g.font = `600 9.5px ${mono}`; g.fillText(angleText(at.theta ?? gt.theta), x, y + 9); } else g.fillText(label, x, y + 0.5);
  }
  if (S.sel === gt.id && mode !== 'ghost') {   // the gate the angle slider and the Delete key act on
    const [lo, hi] = span(at), pad = isTwo(gt.type) ? Math.max(s / 2, 14) : s / 2;
    g.globalAlpha = 1; g.strokeStyle = theme.c('--gilt-ink'); g.lineWidth = 1.5; g.setLineDash([3, 3]);
    g.beginPath();
    if (g.roundRect) g.roundRect(x - pad - 4, G.y(lo) - pad - 4, 2 * pad + 8, G.y(hi) - G.y(lo) + 2 * pad + 8, 7); else g.rect(x - pad - 4, G.y(lo) - pad - 4, 2 * pad + 8, G.y(hi) - G.y(lo) + 2 * pad + 8);
    g.stroke(); g.setLineDash([]);
  }
  g.restore();
}
function drawCircuit(g) {
  const G = geo(), ink = theme.c('--ink'), mono = theme.c('--font-mono'), gilt = theme.c('--gilt-ink');
  g.lineCap = 'round'; g.textBaseline = 'middle';
  for (let r = 0; r < S.n; r++) {
    const y = G.y(r);
    g.strokeStyle = theme.c('--ink-faint'); g.lineWidth = 1.5; g.beginPath(); g.moveTo(G.left - 4, y); g.lineTo(G.left + G.cw * G.nCols, y); g.stroke();
    g.textAlign = 'left'; g.fillStyle = ink; g.font = `700 13px ${mono}`; g.fillText('q' + r, G.small ? 8 : 10, y);
    if (!G.small) { g.fillStyle = theme.c('--ink-muted'); g.font = `500 11px ${mono}`; g.fillText('|0⟩', 32, y); }
  }
  T.order.forEach((gt, i) => drawGate(g, G, gt, S.drag && S.drag.g === gt ? 'todo' : i < S.k - 1 ? 'done' : i === S.k - 1 ? 'now' : 'todo'));
  // where the state on screen sits in the circuit: just after the last gate applied
  const cxl = S.k === 0 ? G.left - 3 : G.left + G.cw * (T.order[S.k - 1].col + 1);
  g.strokeStyle = gilt; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(cxl, G.top - 2); g.lineTo(cxl, G.top + G.rowH * S.n + 3); g.stroke(); g.setLineDash([]);
  g.fillStyle = gilt; g.beginPath(); g.moveTo(cxl - 5, G.top - 9); g.lineTo(cxl + 5, G.top - 9); g.lineTo(cxl, G.top - 2); g.closePath(); g.fill();
  // previews of what a click or a drop would do
  const h = S.hover, ghost = (type, col, q, q2) => drawGate(g, G, { id: -1, type, theta: S.theta }, 'ghost', { col, q, q2, theta: S.theta });
  if (S.drag) {
    const d = S.drag, [lo, hi] = span(d.g), col = d.g.col + d.dcol;
    if (!d.off && col >= 0 && col < G.nCols && lo + d.drow >= 0 && hi + d.drow < S.n && isFree(col, lo + d.drow, hi + d.drow, d.g))
      drawGate(g, G, { ...d.g, id: -1 }, 'ghost', { col, q: d.g.q + d.drow, q2: d.g.q2 === undefined ? undefined : d.g.q2 + d.drow, theta: d.g.theta });
  } else if (S.band) {
    if (S.band.row2 !== S.band.row) ghost(S.band.type, S.band.col, S.band.row, S.band.row2);
  } else if (S.pending) {
    const p = S.pending;
    if (h && h.row !== p.row && isFree(p.col, Math.min(p.row, h.row), Math.max(p.row, h.row))) ghost(p.type, p.col, p.row, h.row);
    g.fillStyle = gilt; g.beginPath(); g.arc(G.x(p.col), G.y(p.row), Math.max(4.5, G.gs * 0.16), 0, 7); g.fill();
  } else if (h && S.tool !== 'erase' && !gateAt(h.col, h.row)) {
    if (isTwo(S.tool)) { g.globalAlpha = 0.5; g.fillStyle = ink; g.beginPath(); g.arc(G.x(h.col), G.y(h.row), Math.max(3.5, G.gs * 0.14), 0, 7); g.fill(); g.globalAlpha = 1; }
    else ghost(S.tool, h.col, h.row);
  }
}
const circuit = surface(circuitHost, 'the circuit: time runs left to right', drawCircuit);

/* editing with the pointer */
let press = null;
const cv = circuit.canvas;
function cellAt(e) {
  const b = cv.getBoundingClientRect(), G = geo(), px = e.clientX - b.left, py = e.clientY - b.top;
  const col = Math.floor((px - G.left) / G.cw), row = Math.floor((py - G.top) / G.rowH);
  return { col, row, inside: col >= 0 && col < G.nCols && row >= 0 && row < S.n, off: px < 0 || py < 0 || px > b.width || py > b.height };
}
cv.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const c = cellAt(e);
  if (!c.inside) { if (S.pending) { S.pending = null; setHint(); circuit.request(); } return; }
  press = { c, gate: gateAt(c.col, c.row), moved: false };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  const c = cellAt(e);
  S.hover = c.inside ? c : null;
  if (press) {
    if (c.col !== press.c.col || c.row !== press.c.row) press.moved = true;   // a drag begins when the pointer leaves the cell it went down in
    if (press.moved && press.gate) S.drag = { g: press.gate, dcol: c.col - press.c.col, drow: c.row - press.c.row, off: c.off };
    else if (press.moved && isTwo(S.tool) && !S.pending) S.band = { type: S.tool, col: press.c.col, row: press.c.row, row2: clamp(c.row, 0, S.n - 1) };
  }
  const over = c.inside && gateAt(c.col, c.row);
  cv.style.cursor = press && press.gate && press.moved ? 'grabbing' : over ? 'pointer' : c.inside && S.tool !== 'erase' ? 'copy' : '';
  circuit.request();
});
cv.addEventListener('pointerup', e => {
  if (!press) return;
  const p = press, drag = S.drag, band = S.band;
  press = null; S.drag = null; S.band = null;
  if (!p.moved) clickCell(p.c, p.gate, e.shiftKey);
  else if (drag) dropGate(drag);
  else if (band && band.row2 !== band.row) placeTwo(band.type, band.col, band.row, band.row2);
  circuit.request();
});
cv.addEventListener('pointercancel', () => { press = null; S.drag = null; S.band = null; circuit.request(); });
cv.addEventListener('pointerleave', () => { if (!press) { S.hover = null; circuit.request(); } });

function clickCell(c, gate, shift) {
  if (S.pending) {                       // the second click of a two-qubit gate
    const p = S.pending; S.pending = null; setHint();
    if (c.row !== p.row) placeTwo(p.type, p.col, p.row, c.row);
    return;
  }
  if (gate) { if (S.tool === 'erase' || shift) removeGate(gate); else selectGate(gate); return; }
  if (S.tool === 'erase') return;
  if (!isTwo(S.tool)) { place(S.tool, c.col, c.row); return; }
  if (S.n < 2) { setHint(`${S.tool} needs two wires. Add a qubit first.`); return; }
  S.pending = { type: S.tool, col: c.col, row: c.row };
  setHint(S.tool === 'CNOT' ? 'That wire is the control. Now click the wire to flip: the target. Esc cancels.' : `Now click the other wire for the ${S.tool}. Esc cancels.`);
}
function placeTwo(type, col, row, row2) {
  if (!isFree(col, Math.min(row, row2), Math.max(row, row2))) { setHint('A gate is in the way between those wires in that column. Pick a free column.'); return; }
  place(type, col, row, row2);
}
function place(type, col, q, q2) {
  const g = { id: ++S.uid, type, col, q };
  if (q2 !== undefined) g.q2 = q2;
  if (isRot(type)) g.theta = S.theta;
  S.gates.push(g); edited(); S.sel = g.id; compute();
  go(T.order.indexOf(g) + 1);
}
function removeGate(g) {
  S.gates = S.gates.filter(x => x !== g); if (S.sel === g.id) S.sel = null;
  edited(); compute();
  go(T.order.length, `You removed ${gateName(g)}.`);
}
function dropGate(d) {
  const g = d.g, [lo, hi] = span(g), col = g.col + d.dcol;
  if (d.off) { removeGate(g); return; }                       // dragged right off the circuit
  if (!d.dcol && !d.drow) return;
  if (col < 0 || col >= columns() || lo + d.drow < 0 || hi + d.drow >= S.n || !isFree(col, lo + d.drow, hi + d.drow, g)) { setHint('That spot is taken or off the grid, so the gate stayed where it was.'); return; }
  g.col = col; g.q += d.drow; if (g.q2 !== undefined) g.q2 += d.drow;
  edited(); S.sel = g.id; compute();
  go(T.order.indexOf(g) + 1, `You moved it: ${gateName(g)}, now in column ${col + 1}.`);
}
function selectGate(g) {
  transport.pause(); S.sel = g.id; setHint();
  if (isRot(g.type)) { S.theta = g.theta; angle.set(Math.round(g.theta / STEP), true); }
  go(T.order.indexOf(g) + 1);
}
// The circuit is no longer the ready-made one: its notes would no longer be true, so they go.
function edited() {
  transport.pause(); setHint();
  S.intro = ''; S.pending = null; S.gates.forEach(g => { delete g.note; });
  presetSeg.set(null, true); sayEl.textContent = 'Your own circuit now. Pick a ready-made one to start again from it.';
}
/** Show the state after the first k gates. */
function go(k, prefix = '') { S.k = clamp(k, 0, T.order.length); S.counts = null; tell(prefix); refresh(); }

/* ---------- each qubit on its Bloch sphere ---------- */
function drawSphere(g, cx0, cy0, R, v, was, q, cw) {
  const { az, el } = S.view, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  // orthographic view: z is up, the camera looks from azimuth az and elevation el. d > 0 is the half facing you.
  const P = (x, y, z) => ({ X: cx0 + R * (y * ca - x * sa), Y: cy0 - R * (z * ce - (x * ca + y * sa) * se), d: (x * ca + y * sa) * ce + z * se });
  const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), gilt = theme.c('--gilt-ink'), mono = theme.c('--font-mono');
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.arc(cx0, cy0, R, 0, 7); g.fillStyle = alpha(ink, 0.05); g.fill(); g.strokeStyle = alpha(ink, 0.55); g.lineWidth = 1.5; g.stroke();
  // three great circles; the half behind the ball is fainter
  const ring = f => {
    for (const front of [false, true]) {
      g.beginPath();
      for (let i = 0; i < 72; i++) {
        const a = P(...f(i * Math.PI / 36)), b = P(...f((i + 1) * Math.PI / 36));
        if ((a.d + b.d > 0) === front) { g.moveTo(a.X, a.Y); g.lineTo(b.X, b.Y); }
      }
      g.strokeStyle = alpha(ink, front ? 0.34 : 0.13); g.lineWidth = 1; g.stroke();
    }
  };
  ring(t => [Math.cos(t), Math.sin(t), 0]); ring(t => [Math.cos(t), 0, Math.sin(t)]); ring(t => [0, Math.cos(t), Math.sin(t)]);
  // the axes, named by the state at their positive end
  g.font = `600 ${R < 46 ? 10 : 11.5}px ${mono}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [x, y, z, plus, minus] of [[1, 0, 0, '|+⟩', ''], [0, 1, 0, '|i⟩', ''], [0, 0, 1, '|0⟩', '|1⟩']]) {
    const a = P(-x, -y, -z), b = P(x, y, z);
    g.strokeStyle = alpha(ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(a.X, a.Y); g.lineTo(b.X, b.Y); g.stroke();
    const dx = b.X - cx0, dy = b.Y - cy0, L = Math.hypot(dx, dy);
    if (L < R * 0.22) continue;                                   // the axis points at you: no room for its name
    g.fillStyle = muted;
    g.fillText(plus, cx0 + dx / L * (R + 13), cy0 + dy / L * (R + 11));   // just outside the ball, in the axis's direction
    if (minus) g.fillText(minus, cx0 - dx / L * (R + 13), cy0 - dy / L * (R + 11));
  }
  const O = P(0, 0, 0);
  // where the arrow was before the last gate
  if (was && Math.hypot(v.x - was.x, v.y - was.y, v.z - was.z) > 1e-6) {
    const w0 = P(was.x, was.y, was.z);
    g.strokeStyle = alpha(ink, 0.45); g.lineWidth = 1.5; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(O.X, O.Y); g.lineTo(w0.X, w0.Y); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.arc(w0.X, w0.Y, 3.5, 0, 7); g.stroke();
  }
  // the arrow, at its true length
  const tip = P(v.x, v.y, v.z);
  if (v.r < 0.02) {
    g.fillStyle = gilt; g.beginPath(); g.arc(O.X, O.Y, 5, 0, 7); g.fill();
    g.strokeStyle = gilt; g.lineWidth = 1.5; g.beginPath(); g.arc(O.X, O.Y, 10, 0, 7); g.stroke();
  } else {
    if (Math.abs(v.z) > 0.04 && Math.hypot(v.x, v.y) > 0.04) {    // its shadow on the equator plane, to read the depth
      const foot = P(v.x, v.y, 0);
      g.strokeStyle = alpha(gilt, 0.55); g.lineWidth = 1; g.setLineDash([2, 3]);
      g.beginPath(); g.moveTo(tip.X, tip.Y); g.lineTo(foot.X, foot.Y); g.lineTo(O.X, O.Y); g.stroke(); g.setLineDash([]);
    }
    g.strokeStyle = gilt; g.lineWidth = 3; g.beginPath(); g.moveTo(O.X, O.Y); g.lineTo(tip.X, tip.Y); g.stroke();
    const ang = Math.atan2(tip.Y - O.Y, tip.X - O.X), len = Math.hypot(tip.X - O.X, tip.Y - O.Y), hs = Math.min(11, len * 0.5);
    if (len > 6) { g.fillStyle = gilt; g.beginPath(); g.moveTo(tip.X, tip.Y); g.lineTo(tip.X - hs * Math.cos(ang - 0.42), tip.Y - hs * Math.sin(ang - 0.42)); g.lineTo(tip.X - hs * Math.cos(ang + 0.42), tip.Y - hs * Math.sin(ang + 0.42)); g.closePath(); g.fill(); }
    g.fillStyle = gilt; g.beginPath(); g.arc(tip.X, tip.Y, 4, 0, 7); g.fill(); g.strokeStyle = theme.c('--plot-ring'); g.lineWidth = 1.5; g.stroke();
  }
  // the numbers under it
  const wide = cw >= 170, base = `q${q} · length ${fmt(tidy(v.r))}`;
  // the longest caption that fits under this ball, so two neighbours never run into each other
  const says = v.r > 0.9995 ? [] : v.r < 0.0005 ? [`${base} · fully entangled`, `q${q} · length 0 · fully entangled`, `q${q} · fully entangled`] : [`${base} · entangled`];
  g.fillStyle = ink; g.font = `700 12.5px ${mono}`; g.fillText((wide && says.find(t => g.measureText(t).width <= cw - 12)) || base, cx0, cy0 + R + 30);
  g.fillStyle = muted; g.font = `500 11px ${mono}`;
  const f2 = x => fmt(tidy(Math.abs(x) < 0.005 ? 0 : x), 2);
  g.fillText(wide ? `x ${f2(v.x)}  y ${f2(v.y)}  z ${f2(v.z)}` : `${f2(v.x)} ${f2(v.y)} ${f2(v.z)}`, cx0, cy0 + R + 46);
}
function drawBloch(g, w, h) {
  const st = now(), was = S.k > 0 ? T.states[S.k - 1] : null, n = S.n;
  const cols = w < 420 ? Math.min(n, 2) : n, rows = Math.ceil(n / cols), top = 24, foot = 44, cw = w / cols, ch = (h - top) / rows;
  const R = Math.max(16, Math.min(cw / 2 - 24, (ch - foot) / 2 - 15));
  for (let q = 0; q < n; q++) drawSphere(g, cw * (q % cols + 0.5), top + ch * Math.floor(q / cols) + (ch - foot) / 2 + 4, R, bloch(st, q), was ? bloch(was, q) : null, q, cw);
}
const blochS = surface(blochHost, 'each qubit on its own sphere · drag to turn', drawBloch);
{ // drag to turn every sphere; double-click to put the view back
  let turn = null; const c = blochS.canvas;
  c.addEventListener('pointerdown', e => { turn = { x: e.clientX, y: e.clientY, az: S.view.az, el: S.view.el }; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => { if (!turn) return; S.view.az = turn.az - (e.clientX - turn.x) * 0.012; S.view.el = clamp(turn.el + (e.clientY - turn.y) * 0.012, -1.5, 1.5); blochS.request(); });
  const end = () => { turn = null; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('dblclick', () => { S.view = { ...VIEW }; blochS.request(); });
}

/* ---------- the whole state: a disc (amplitude) and a bar (probability) for every outcome ---------- */
// Phase as colour, built from the theme's data colours: +1 blue, +i aqua, −1 orange, −i magenta, blended in between.
function phaseColor(phi) {
  const stops = [theme.series(0), theme.series(2), theme.series(1), theme.series(4)];
  const t = ((phi / (2 * Math.PI)) % 1 + 1) % 1 * 4, i = Math.floor(t) % 4;
  return mix(stops[i], stops[(i + 1) % 4], t - Math.floor(t));
}
function ampsGeo(w, h) {
  const n = S.n, N = 1 << n, left = 34, top = 30, cw = (w - left - 10) / N;
  const upright = cw < n * 7 + 8, labH = upright ? n * 7 + 12 : 18;          // too narrow to write the label across: write it upwards
  const R0 = clamp(Math.min(cw / 2 - 3, (h - top - labH) * 0.16), 3, 36);
  const discY = top + R0 + 2, barTop = discY + R0 + 20, barBot = h - labH - 8;
  return { n, N, left, top, cw, upright, R0, discY, barTop, barBot, barH: Math.max(10, barBot - barTop) };
}
function drawAmps(g, w, h) {
  const L = ampsGeo(w, h), st = now(), p = probs(st), ink = theme.c('--ink'), mono = theme.c('--font-mono');
  g.textBaseline = 'middle'; g.lineCap = 'butt';
  // the probability scale
  g.font = `500 10.5px ${mono}`; g.textAlign = 'right';
  for (const v of [0, 0.5, 1]) {
    const y = Math.round(L.barBot - v * L.barH) + 0.5;
    g.strokeStyle = theme.c('--plot-grid'); g.lineWidth = 1; g.beginPath(); g.moveTo(L.left, y); g.lineTo(w - 8, y); g.stroke();
    g.fillStyle = theme.c('--plot-axis'); g.fillText(String(v), L.left - 6, y);
  }
  if (w >= 400) {   // what the colours of the discs mean
    g.textAlign = 'left'; g.font = `500 10.5px ${mono}`;
    let x = w - 156;
    for (const [text, phi] of [['+1', 0], ['+i', Math.PI / 2], ['−1', Math.PI], ['−i', -Math.PI / 2]]) {
      g.fillStyle = phaseColor(phi); g.beginPath(); g.arc(x, 15, 5, 0, 7); g.fill();
      g.fillStyle = theme.c('--ink-muted'); g.fillText(text, x + 8, 15.5); x += 37;
    }
  }
  for (let j = 0; j < L.N; j++) {
    const x = L.left + L.cw * (j + 0.5), re = st.re[j], im = st.im[j], mag = Math.hypot(re, im);
    // amplitude: the ring is size 1, the disc's radius is the size, the hand points at the phase
    g.strokeStyle = alpha(ink, 0.28); g.lineWidth = 1; g.beginPath(); g.arc(x, L.discY, L.R0, 0, 7); g.stroke();
    if (mag > 1e-9) {
      const phi = Math.atan2(im, re);
      g.fillStyle = phaseColor(phi); g.beginPath(); g.arc(x, L.discY, Math.max(1.5, L.R0 * Math.min(1, mag)), 0, 7); g.fill();
      g.strokeStyle = theme.c('--plot-ring'); g.lineWidth = 1; g.stroke();
      g.strokeStyle = ink; g.lineWidth = L.R0 > 8 ? 2 : 1.25; g.beginPath(); g.moveTo(x, L.discY); g.lineTo(x + L.R0 * Math.cos(phi), L.discY - L.R0 * Math.sin(phi)); g.stroke();
    }
    // probability
    const bw = clamp(L.cw * 0.56, 4, 46), top = L.barBot - Math.min(1, p[j]) * L.barH;
    if (p[j] > 1e-12) {
      g.fillStyle = theme.c('--gilt'); g.fillRect(x - bw / 2, top, bw, L.barBot - top);
      g.strokeStyle = theme.c('--edge'); g.lineWidth = 1; g.strokeRect(x - bw / 2 + 0.5, top + 0.5, bw - 1, Math.max(0, L.barBot - top - 1));
      if (L.cw >= 44) { g.fillStyle = ink; g.textAlign = 'center'; g.font = `600 10.5px ${mono}`; g.fillText(fmt(p[j]), x, Math.max(L.barTop - 8, top - 8)); }
    }
    // measured share: a line across the bar at counts ÷ shots
    if (S.counts) {
      const y = L.barBot - S.counts[j] / S.countShots * L.barH;
      g.strokeStyle = ink; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - bw / 2 - 4, y); g.lineTo(x + bw / 2 + 4, y); g.stroke();
    }
    // its name
    g.fillStyle = theme.c('--ink-muted'); g.font = `600 11px ${mono}`; g.textAlign = 'center';
    const bits = ket(j, L.n);
    if (L.upright) { g.save(); g.translate(x, L.barBot + 8 + L.n * 3.5); g.rotate(-Math.PI / 2); g.fillText(bits, 0, 0.5); g.restore(); }
    else g.fillText(L.cw >= (L.n + 2) * 7 + 6 ? `|${bits}⟩` : bits, x, L.barBot + 14);
  }
}
const ampsS = surface(ampsHost, 'the state, outcome by outcome', drawAmps);
{ // hover an outcome for its exact numbers
  const tip = document.createElement('div'); tip.className = 'lab-tip'; tip.hidden = true; ampsHost.appendChild(tip);
  ampsS.canvas.addEventListener('pointermove', e => {
    const b = ampsS.canvas.getBoundingClientRect(), L = ampsGeo(b.width, b.height), j = Math.floor((e.clientX - b.left - L.left) / L.cw);
    if (j < 0 || j >= L.N) { tip.hidden = true; return; }
    const s = now(), mag = Math.hypot(s.re[j], s.im[j]);
    tip.textContent = `|${ket(j, L.n)}⟩\namplitude ${cx(s.re[j], s.im[j])}\nsize ${fmt(tidy(mag))}` + (mag > 1e-9 ? `, phase ${degrees(Math.atan2(s.im[j], s.re[j]))}` : '') + `\nprobability ${fmt(tidy(mag * mag))}` + (S.counts ? `\ncounted ${S.counts[j]} of ${S.countShots}` : '');
    const x = L.left + L.cw * (j + 0.5);
    tip.hidden = false; tip.style.left = x + 'px'; tip.style.top = clamp(e.clientY - b.top, 50, b.height - 50) + 'px';
    tip.style.transform = x > b.width * 0.6 ? 'translate(calc(-100% - 12px), -50%)' : 'translate(12px, -50%)';
  });
  ampsS.canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
}

/* ---------- the side panel ---------- */
const side = $('#side');

// step through
const runCard = ui.card(side, 'Step through');
const transport = new Transport(runCard, {
  speed: 1.6,
  onStep() { if (S.k < T.order.length) { S.k++; S.counts = null; tell(); paint(); } return S.k >= T.order.length; },
  onReset() { go(0, S.intro); },
});
const bBack = ui.button(transport.el, { label: 'back', onClick: back, title: 'One gate back (←)' });
transport.el.prepend(bBack);
const read = ui.readout(runCard, [['pos', 'gates applied'], ['last', 'last gate']]);
function back() { transport.pause(); if (S.k > 0) go(S.k - 1); }

// ready-made circuits
const preCard = ui.card(side, 'Ready-made circuits'); preCard.classList.add('qc-presets');
const presetSeg = ui.seg(preCard, { options: PRESETS.map(p => [p.id, p.name]), value: 'bell', onChange: id => load(PRESETS.find(p => p.id === id), { play: true }) });
const sayEl = document.createElement('p'); sayEl.className = 'qc-say'; preCard.appendChild(sayEl);

// build
const buildCard = ui.card(side, 'Build');
const toolButtons = {};
{
  const field = document.createElement('div'); field.className = 'lab-field';
  field.innerHTML = '<div class="lab-field-head"><span>gate to place</span></div>';
  const rows = document.createElement('div'); rows.className = 'qc-toolrows'; field.appendChild(rows);
  const row = (name, items) => {
    const r = document.createElement('div'); r.className = 'lab-seg qc-tools'; r.setAttribute('role', 'group'); r.setAttribute('aria-label', name);
    for (const [id, text, title] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = title; b.dataset.tool = id;
      if (id === 'erase') b.className = 'is-erase';
      b.setAttribute('aria-pressed', String(id === S.tool)); b.addEventListener('click', () => pickTool(id));
      r.appendChild(b); toolButtons[id] = b;
    }
    rows.appendChild(r);
  };
  row('one-qubit gates', [['H', 'H', 'Hadamard: 0 or 1 into an even mix'], ['X', 'X', 'Flip 0 and 1'], ['Y', 'Y', 'Half turn about y'], ['Z', 'Z', 'Flip the sign of |1⟩'], ['S', 'S', 'Quarter turn about z'], ['T', 'T', 'Eighth of a turn about z'], ['Sdg', 'S†', 'S backwards'], ['Tdg', 'T†', 'T backwards']]);
  row('turns by an angle', [['RX', 'Rx', 'Turn about x by the angle below'], ['RY', 'Ry', 'Turn about y by the angle below'], ['RZ', 'Rz', 'Turn about z by the angle below']]);
  row('two-qubit gates', [['CNOT', 'CNOT', 'Flip the target where the control is 1'], ['CZ', 'CZ', 'Flip the sign where both are 1'], ['SWAP', 'SWAP', 'Exchange two qubits'], ['erase', 'erase', 'Click a gate to remove it']]);
  buildCard.appendChild(field);
}
function pickTool(id) {
  S.tool = id; S.pending = null; setHint(id === 'erase' ? 'Erase: click a gate to remove it. Pick a gate on the right to go back to placing.' : HINT);
  for (const k in toolButtons) toolButtons[k].setAttribute('aria-pressed', String(k === id));
  circuit.request();
}
const angle = ui.slider(buildCard, {
  label: 'angle θ', min: -24, max: 24, step: 1, value: Math.round(S.theta / STEP),
  format: k => `${angleText(k * STEP)} · ${String(+(k * 7.5).toFixed(1)).replace('-', '−')}°`,
  hint: 'For Rx, Ry and Rz. Click one in the circuit and this slider turns it.',
  onInput: k => {
    S.theta = k * STEP;
    const g = S.gates.find(x => x.id === S.sel);
    if (g && isRot(g.type)) { transport.pause(); g.theta = S.theta; S.counts = null; compute(); tell(); refresh(); }
  },
});
const qRow = ui.row(buildCard); qRow.classList.add('qc-qubits');
const bAdd = ui.button(qRow, { label: 'add qubit', onClick: () => {
  if (S.n >= MAXQ) return;
  S.n++; edited(); compute(); layout();
  go(T.order.length, `Added q${S.n - 1}: a new wire in |0⟩ at the bottom, and a new last bit in every label.`);
} });
const bDel = ui.button(qRow, { label: 'remove qubit', onClick: () => {
  if (S.n <= 1) return;
  const q = S.n - 1, lost = S.gates.filter(g => g.q === q || g.q2 === q);
  S.gates = S.gates.filter(g => !lost.includes(g)); if (lost.some(g => g.id === S.sel)) S.sel = null;
  S.n--; edited(); compute(); layout();
  go(T.order.length, `Removed q${q}` + (lost.length ? ` and the ${lost.length === 1 ? 'gate' : lost.length + ' gates'} on it.` : '.'));
} });
ui.button(qRow, { label: 'clear', kind: 'ghost', onClick: () => { S.gates = []; S.sel = null; edited(); compute(); layout(); go(0); } });

// measure
const mCard = ui.card(side, 'Measure');
const shotsSeg = ui.seg(mCard, { label: 'shots', options: [[1, '1'], [20, '20'], [100, '100'], [1000, '1,000'], [10000, '10,000']], value: S.shots, onChange: v => { S.shots = v; } });
ui.button(ui.row(mCard), { label: 'measure', onClick: measure, title: 'Measure the state on screen this many times' });
const resultEl = document.createElement('p'); resultEl.className = 'qc-result'; mCard.appendChild(resultEl);
function measure() {
  transport.pause();
  S.counts = sample(now(), S.shots, rng(S.seed)); S.countShots = S.shots; S.countSeed = S.seed; S.seed++;
  tellMeasure(); paint();
}

// experiments
const experiment = id => EXPERIMENTS.find(x => x.id === id);
const tryItem = (id, run) => ({ title: experiment(id).title, text: experiment(id).text, run });
ui.tries(ui.card(side, 'Try this'), [
  tryItem('hzh', () => load(experiment('hzh'), { play: true })),
  tryItem('grover2', () => load(experiment('grover2'), { play: true })),
  tryItem('noise', () => { load(experiment('noise'), { end: true }); shotsSeg.set(20); measure(); }),
  tryItem('dial', () => { load(experiment('dial'), { end: true }); selectGate(S.gates[0]); setHint('The Ry gate is tied to the angle slider on the right. Drag the slider.'); }),
]);

// the numbers
const numCard = ui.card(side, 'The state in numbers'); numCard.classList.add('qc-numbers');
const qTable = ui.table(numCard, [{ key: 'q', label: 'qubit', text: true }, { key: 'x', label: 'x' }, { key: 'y', label: 'y' }, { key: 'z', label: 'z' }, { key: 'r', label: 'length' }]);
const aTable = ui.table(numCard, [{ key: 'ket', label: 'outcome', text: true }, { key: 'amp', label: 'amplitude' }, { key: 'p', label: 'prob.' }, { key: 'count', label: 'counted', format: v => (v === null ? '—' : String(v)) }], [], { dim: r => r.p < 1e-12 });

/* ---------- keeping the page in step with the state ---------- */
function paint() {
  circuit.request(); blochS.request(); ampsS.request();
  const total = T.order.length, st = now(), p = probs(st);
  read.set('pos', `${S.k} of ${total}`); read.set('last', S.k ? gateShort(T.order[S.k - 1]) : '—');
  bBack.disabled = S.k === 0; bAdd.disabled = S.n >= MAXQ; bDel.disabled = S.n <= 1;
  qTable.set(Array.from({ length: S.n }, (_, q) => { const v = bloch(st, q); return { q: 'q' + q, x: tidy(v.x), y: tidy(v.y), z: tidy(v.z), r: tidy(v.r) }; }));
  aTable.set(Array.from(p, (v, j) => ({ ket: `|${ket(j, S.n)}⟩`, amp: cx(st.re[j], st.im[j]), p: tidy(v), count: S.counts ? S.counts[j] : null })));
  if (S.counts) {
    const seen = S.counts.map((c, j) => [c, j]).filter(([c]) => c > 0).sort((a, b) => b[0] - a[0]);
    resultEl.textContent = `seed ${S.countSeed}, ${S.countShots.toLocaleString('en')} ${S.countShots === 1 ? 'shot' : 'shots'}: ` + seen.slice(0, 5).map(([c, j]) => `${ket(j, S.n)} × ${c}`).join(', ') + (seen.length > 5 ? ', …' : '');
  } else resultEl.textContent = 'Not measured yet. The dark line across each bar will show the share of shots that read that outcome.';
}
function refresh() {
  paint();
  // nothing left to apply: let the transport find that out, so that step and run switch off
  if (S.k >= T.order.length) { transport.pause(); if (!transport.done) transport.step(); } else transport.rearm();
}
function layout() {
  $('.lab-stage').style.setProperty('--qc-n', S.n);
  circuitHost.style.height = circuitHeight() + 'px';
  $('#row').style.setProperty('--qc-bloch', S.n + 'fr');
  blochHost.style.setProperty('--qc-rows', blochHost.clientWidth < 420 ? Math.ceil(S.n / 2) : 1);
}
function load(c, { play = false, end = false } = {}) {
  transport.pause();
  S.n = c.n; S.gates = c.gates.map(g => ({ ...g, id: ++S.uid }));
  S.sel = null; S.pending = null; S.intro = c.say ? `<b>${c.name[0].toUpperCase() + c.name.slice(1)}.</b> ${c.say}` : `<b>${c.title}.</b>`;
  presetSeg.set(c.say ? c.id : null, true); sayEl.textContent = c.say || c.text;
  setHint(); compute(); layout();
  go(end ? T.order.length : 0, end ? '' : S.intro);
  if (play) transport.run();
}
window.addEventListener('resize', () => { layout(); paint(); });
window.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
  else if (e.key === 'Escape' && S.pending) { S.pending = null; setHint(); circuit.request(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel !== null) { const g = S.gates.find(x => x.id === S.sel); if (g) removeGate(g); }
});

// What the tests read: the state the page is showing, and where a cell of the circuit is on screen.
window.quantumLab = {
  get n() { return S.n; }, get cursor() { return S.k; }, get tool() { return S.tool; },
  gates: () => T.order.map(g => ({ type: g.type, col: g.col, q: g.q, q2: g.q2, theta: g.theta })),
  state: () => ({ re: Array.from(now().re), im: Array.from(now().im) }),
  bloch: q => bloch(now(), q),
  counts: () => (S.counts ? { shots: S.countShots, seed: S.countSeed, counts: S.counts.slice() } : null),
  view: () => ({ ...S.view }),
  cell: (col, row) => { const b = cv.getBoundingClientRect(), G = geo(); return { x: b.left + G.x(col), y: b.top + G.y(row) }; },
};

load(PRESETS.find(p => p.id === 'bell'));
