// The page shared by rnn.html, lstm.html and gru.html: the same two jobs, the same layout and the same pictures,
// so the three cells can be compared. A page script (rnn.js, lstm.js, gru.js) calls sequencePage with the cell it is
// about, the cells to train beside it, how to draw the inside of its cell, and its own arithmetic and words.
//
// Left picture: the network unrolled through time. One column per time step: what it reads, the state it holds,
// what it answers, then one heat strip per gate, then the key picture: how much of the gradient of the last step's
// loss arrives at each earlier step. Right picture: the inside of the cell at the step in focus.
// All of it is computed from the weights as they are at that moment (seq-model.js, on lab/grad.js).
import { Chart, Transport, ui, theme, rng, fmt, alpha, clamp } from '../../../lab/lab.js';
import { Graph, Adam, clipGrad } from '../../../lab/grad.js';
import { SeqNet, KINDS, trainLoss, score, analyse } from './seq-model.js';
import { firstSymbolTask, waveTask, makeBatch, SYMBOLS, ASK, WAVES } from './seq-tasks.js';
import { Sketch, signed, gateColor } from './seq-canvas.js';

/** Each kind of network keeps one colour on all three pages. */
export const kindColor = k => theme.series({ rnn: 3, lstm: 2, gru: 6 }[k]);
export const pct = v => Math.round(v * 100) + '%';
export const sigmoid = v => 1 / (1 + Math.exp(-v));
/** A share such as 0.0031 as people read it: 0.31%, or 3.1e−7 when it is tiny. */
export const share = v => (!Number.isFinite(v) ? '—' : v === 0 ? '0' : v >= 0.0005 ? (v * 100).toFixed(v >= 0.1 ? 0 : v >= 0.01 ? 1 : 2) + '%' : v.toExponential(1).replace('e-', 'e−'));
/** How much of the last step's gradient reaches an earlier step, in words. It can grow on the way back as well as shrink. */
export const arrives = v => (Number.isFinite(v) && v >= 1.05 ? `<b>${fmt(v, 1)} times</b> what left the last step` : `<b>${share(v)}</b> of what left the last step`);
const EVAL_N = 96, SEED_OF = { rnn: 1, lstm: 2, gru: 3 };

export function sequencePage(cfg) {
  const MAIN = cfg.kind, kinds = [MAIN, ...(cfg.rivals || [])], NAME = KINDS[MAIN].name;
  const START = Object.assign({ task: 'first', gap: 3, waveSteps: 20, shape: 'sine', hidden: 8, lr: 0.01, keep: 2, clip: true, memory: true, seed: 1, batch: 32, budget: 1500, speed: 40 }, cfg.defaults);
  const S = Object.assign({}, START, { step: 0, pos: 1, focus: 0, unit: 0, log: false, mode: 'ready', note: '', milestone: '', said: {}, ms: 0, exampleN: 0 });
  let task, T = 2, nets = {}, traces = {}, evalBatch, dataRand, example = null, L = null, playTimer = 0, dragT = null, pending = 0;

  /* ---------- controls ---------- */
  const story = ui.story('#story'), side = document.querySelector('#side');
  const trainCard = ui.card(side, 'Train it');
  const transport = new Transport(trainCard, { speed: S.speed, onStep: trainStep, onReset: () => build('Fresh random weights: everything it had learned is gone.') });
  const speedSeg = ui.seg(trainCard, { label: 'speed', options: [[6, 'slow'], [40, 'normal'], [240, 'fast']], value: S.speed, onChange: v => { S.speed = v; transport.speed = v; } });
  const lrSlider = ui.slider(trainCard, { label: 'learning rate', min: 0.001, max: 0.3, value: S.lr, log: true, format: v => fmt(v, 3), hint: 'how far one training step moves each weight', onInput: v => { S.lr = v; } });

  const passCard = ui.card(side, 'Read one sequence');
  const posText = p => (p <= T ? `reading step ${p} of ${T}` : `gradient back at step ${2 * T - p + 1}`);
  const posSlider = ui.slider(passCard, { label: 'the pass', min: 1, max: 2, step: 1, value: 1, format: posText, hint: 'forward through the steps, then the gradient back', onInput: p => { stopPlay(); setPos(p); } });
  const passRow = ui.row(passCard);
  ui.button(passRow, { label: 'back', onClick: () => { stopPlay(); setPos(S.pos - 1); }, title: 'One step back in the pass' });
  ui.button(passRow, { label: 'next', onClick: () => { stopPlay(); setPos(S.pos >= 2 * T ? 1 : S.pos + 1); }, title: 'One step on in the pass' });
  const playBtn = ui.button(passRow, { label: 'play', onClick: togglePlay, title: 'Walk the whole pass: forward, then back' });
  ui.button(passRow, { label: 'new sequence', kind: 'ghost', onClick: () => { stopPlay(); newExample(); look(); S.mode = 'edit'; S.edit = -1; refresh(); } });

  const jobCard = ui.card(side, 'The job');
  const taskSeg = ui.seg(jobCard, { options: [['first', 'recall the first symbol'], ['wave', 'continue a wave']], value: S.task, onChange: v => { S.task = v; build(); } });
  const gapSlider = ui.slider(jobCard, { label: 'gap', min: 0, max: 30, step: 1, value: S.gap, format: v => `${Math.round(v)} symbol${Math.round(v) === 1 ? '' : 's'}`, hint: 'symbols between the first one and the question', onInput: v => { S.gap = Math.round(v); build(); } });
  const shapeSeg = ui.seg(jobCard, { label: 'wave', options: Object.entries(WAVES).map(([k, w]) => [k, w.name]), value: S.shape, onChange: v => { S.shape = v; build(); } });
  const hidSlider = ui.slider(jobCard, { label: 'hidden units', min: 2, max: 16, step: 1, value: S.hidden, format: v => String(Math.round(v)), hint: 'how many numbers the state holds', onInput: v => { S.hidden = Math.round(v); build(); } });
  const keepSlider = cfg.keep ? ui.slider(jobCard, { label: cfg.keep.label, min: -3, max: 4, step: 0.5, value: S.keep, format: v => `${fmt(v, 1)}: keeps ${fmt(sigmoid(v), 2)}`, hint: cfg.keep.hint, onInput: v => { S.keep = v; build(); } }) : null;
  const memCheck = cfg.memorySwitch ? ui.check(jobCard, { label: 'pass the state on to the next step', value: S.memory, onChange: v => { S.memory = v; build(v ? 'The state is passed along again.' : 'The connection between steps is cut: every step starts from zeros.'); } }) : null;
  const clipCheck = ui.check(jobCard, { label: 'cap the gradient length at 1', value: S.clip, onChange: v => { S.clip = v; } });
  const logCheck = ui.check(jobCard, { label: 'gradient bars on a log scale', value: S.log, onChange: v => { S.log = v; timeline.request(); } });
  ui.button(ui.row(jobCard), { label: 'new weights', onClick: () => { S.seed++; build('A different random start.'); } });

  const scoreCard = ui.card(side, 'Right now');
  const read = ui.readout(scoreCard, [['step', 'training steps'], ['loss', 'loss'], ['acc', 'right answers'], ['reach', 'gradient at step 1']]);
  const swatch = k => `<i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${kindColor(k)}"></i>`;
  const table = ui.table(scoreCard, [
    { key: 'kind', label: 'network', text: true, format: k => swatch(k) + KINDS[k].name },
    { key: 'weights', label: 'weights', format: v => String(v) }, { key: 'loss', label: 'loss', format: v => fmt(v, 3) },
    { key: 'acc', label: 'right', format: v => (v === null ? '—' : pct(v)) }, { key: 'reach', label: 'at step 1', format: share },
  ], [], { hl: r => r.kind === MAIN, follow: false });
  const countBox = document.createElement('pre'); countBox.className = 'lab-math'; countBox.style.marginTop = '0'; scoreCard.appendChild(countBox);

  const chartCard = ui.card(side, 'Loss on each training batch');
  const chartHost = document.createElement('div'); chartHost.className = 'lab-chart'; chartCard.appendChild(chartHost);
  const chart = new Chart(chartHost, { series: kinds.map(k => ({ name: KINDS[k].name, color: kindColor(k) })), xLabel: 'training step', log: true });

  /* ---------- the networks ---------- */
  // Start over: a new task object, new random weights for every network, a fixed set of unseen sequences to score on.
  function build(note = '') {
    transport.pause(); stopPlay();
    const same = task && task.id === S.task && (S.task === 'first' ? task.gap === S.gap : task.shape === S.shape);
    task = S.task === 'first' ? firstSymbolTask({ gap: S.gap }) : waveTask({ steps: S.waveSteps, free: 8, shape: S.shape });
    T = task.T;
    kinds.forEach(k => {   // a kind's starting weights depend on the seed and the kind only, so the RNN on the LSTM page is the RNN of the RNN page
      const net = new SeqNet(k, { inputs: task.D, hidden: S.hidden, outputs: task.O, rand: rng(S.seed * 100 + SEED_OF[k]), keepBias: S.keep, init: 'uniform' });
      net.memory = S.memory; nets[k] = { net, opt: new Adam(net.params, { lr: S.lr }), loss: NaN, was: NaN, gnorm: 0, eval: null };
    });
    dataRand = rng(S.seed * 100 + 50); evalBatch = makeBatch(task, rng(4242), EVAL_N);
    if (!same || !example) newExample();
    Object.assign(S, { step: 0, pos: 2 * T, focus: Math.min(S.focus, T - 1), unit: Math.min(S.unit, S.hidden - 1), mode: 'ready', note, milestone: '', said: {}, ms: 0 });
    posSlider.input.max = 2 * T; posSlider.set(S.pos, true);
    gapSlider.el.style.display = S.task === 'first' ? '' : 'none'; shapeSeg.el.style.display = S.task === 'wave' ? '' : 'none';
    chart.clear(); evaluate(); look(); transport.rearm();
    const n = nets[MAIN].net, b = KINDS[MAIN].blocks.length;
    countBox.innerHTML = `${NAME} cell: ${b} block${b > 1 ? 's' : ''} × (${n.D} in + ${n.H} hidden + 1 bias) × ${n.H} units = <em>${n.cellCount}</em>\nread-out: (${n.H} + 1) × ${n.O} = ${n.outCount}` + (cfg.countExtra ? '\n' + cfg.countExtra(nets) : '');
    refresh();
  }
  function newExample() { example = task.sample(rng(S.seed * 1000 + 7 + S.exampleN++)); }
  const evaluate = () => { for (const k of kinds) nets[k].eval = score(nets[k].net, task, evalBatch); };
  // Read the sequence on screen with every network, and send the last step's gradient back through time.
  const look = () => { const one = task.encode([example]); for (const k of kinds) traces[k] = analyse(nets[k].net, task, one, { free: task.free }); };
  const ratio = k => { const r = traces[k].reach; return r[T - 1] > 0 ? r[0] / r[T - 1] : NaN; };
  const solved = e => (task.kind === 'classify' ? e.acc === 1 && e.loss < 0.05 : e.loss < 0.012);
  // What a network answers for the sequence on screen (first-symbol job).
  const answer = k => { const p = traces[k].loss.probs.d; let a = 0; for (let j = 1; j < p.length; j++) if (p[j] > p[a]) a = j; return { a, p: p[a], sym: SYMBOLS[a], right: a === example.s[0], all: p }; };
  const reads = t => (task.id === 'first' ? (t === T - 1 ? ASK : SYMBOLS[example.s[t]]) : fmt(traces[MAIN].recs[t].x.d[0], 2));

  // One step of training: the same batch for every network; forward, loss, backward through time, clip, Adam.
  function trainStep() {
    const t0 = performance.now(), batch = makeBatch(task, dataRand, S.batch);
    stopPlay();
    for (const k of kinds) {
      const n = nets[k], g = new Graph(), loss = trainLoss(g, n.net, task, batch);
      g.backward(loss); n.gnorm = clipGrad(n.net.params, S.clip ? 1 : Infinity); n.opt.lr = S.lr; n.opt.step();
      n.was = n.loss; n.loss = loss.value;
    }
    S.step++; chart.push(...kinds.map(k => nets[k].loss));
    const fresh = !transport.running || S.step % 10 === 0;
    if (fresh) { evaluate(); for (const k of kinds) if (!nets[k].solvedAt && solved(nets[k].eval)) nets[k].solvedAt = S.step; }   // when each network first got there
    look();
    S.pos = 2 * T; posSlider.set(S.pos, true); S.mode = 'train'; S.milestone = '';
    const dt = performance.now() - t0; S.ms = S.ms ? S.ms * 0.8 + dt * 0.2 : dt; transport.speed = clamp(550 / S.ms, 3, S.speed);   // never ask for more steps than the machine can do
    let done = false;
    if (!kinds.every(k => Number.isFinite(nets[k].loss))) { S.milestone = 'ran'; done = true; }
    else if (fresh && !S.said.solved && solved(nets[MAIN].eval)) { S.said.solved = S.step; S.milestone = 'solved'; transport.pause(); }
    else if (S.step % S.budget === 0) { if (!transport.running) evaluate(); S.milestone = S.said.solved ? 'pause' : 'budget'; transport.pause(); }
    if (S.milestone || !transport.running) { if (!fresh) evaluate(); refresh(); } else refreshSoon();
    return done;
  }

  /* ---------- the pass through one sequence ---------- */
  function setPos(p) { S.pos = clamp(Math.round(p), 1, 2 * T); S.focus = S.pos <= T ? S.pos - 1 : 2 * T - S.pos; posSlider.set(S.pos, true); S.mode = 'pass'; refresh(); }
  function togglePlay() {
    if (playTimer) return stopPlay();
    transport.pause(); setPos(1); playBtn.textContent = 'pause';
    playTimer = setInterval(() => { if (S.pos >= 2 * T) stopPlay(); else setPos(S.pos + 1); }, clamp(7000 / (2 * T), 90, 420));
  }
  function stopPlay() { if (playTimer) { clearInterval(playTimer); playTimer = 0; playBtn.textContent = 'play'; } }
  const fwd = t => S.pos >= T || t < S.pos;                    // has step t been read yet?
  const back = t => S.pos > T && t >= 2 * T - S.pos;           // has the gradient come back as far as step t?

  /* ---------- left picture: unrolled through time ---------- */
  const timeline = new Sketch('#timeline', { title: 'the network, unrolled through time', draw: drawTimeline });
  function drawTimeline(s) {
    const tr = traces[MAIN]; if (!tr) return;
    const recs = tr.recs, n = T + task.free, H = S.hidden, narrow = s.w < 430, gut = narrow ? 46 : 64, x0 = gut, colW = (s.w - gut - 10) / n;
    const ink = theme.c('--ink'), muted = theme.c('--ink-muted'), faint = theme.c('--ink-faint'), lineC = theme.c('--line'), gilt = theme.c('--gilt'), raised = theme.c('--ground-raised');
    const strips = cfg.strips, gapY = 7, ioH = task.id === 'first' ? 26 : 46, reachMin = strips.length > 2 ? 60 : 100;
    const u = clamp(Math.floor((s.h - 30 - 2 * ioH - 18 - gapY * (strips.length + 3) - reachMin) / (H * (1.5 + strips.length))), 2, 13), ch = u * 1.5;
    let y = 30; const R = { out: { y, h: ioH } }; y += ioH + gapY; R.cells = { y, h: H * ch }; y += R.cells.h + gapY; R.inp = { y, h: ioH }; y += ioH + gapY + 2;
    R.strips = strips.map(() => { const r = { y, h: H * u }; y += r.h + gapY; return r; });
    R.reach = { y: y + 2, h: s.h - 18 - y - 4 };
    const cx = t => x0 + colW * (t + 0.5), mid = r => r.y + r.h / 2, col = kindColor(MAIN);
    const label = (text, r, short = text) => s.text(s.measure(text, { size: narrow ? 10 : 11, weight: 640 }) > gut - 12 ? short : text, gut - 9, mid(r), { size: narrow ? 10 : 11, color: muted, align: 'right', weight: 640 });
    const vy = (r, v) => mid(r) - clamp(v, -1.45, 1.45) / 1.45 * (r.h / 2 - 4);
    L = { x0, colW, n, R, u, ch, vy };
    for (let t = 0; t < n; t++) s.zone(x0 + colW * t, R.out.y, colW, R.reach.y + R.reach.h - R.out.y, { t });
    // the step in focus: a gold band behind everything
    const fx = x0 + colW * S.focus, fy = R.out.y - 4, fh = R.reach.y + R.reach.h - R.out.y + 8;
    s.rect(fx, fy, colW, fh, { fill: alpha(gilt, 0.1), radius: 3 });
    if (task.free) { s.line(x0 + colW * T, R.out.y - 2, x0 + colW * T, R.reach.y - 6, { color: faint, width: 1, dash: [3, 3] }); s.text('on its own', x0 + colW * (T + task.free / 2), 19, { size: 10.5, color: muted, align: 'center' }); }

    /* what it answers */
    if (task.id === 'first') {
      const t = T - 1, X = cx(t), a = answer(MAIN), on = fwd(t);
      s.rect(X - 11, R.out.y + 1, 22, ioH - 2, { fill: raised, stroke: on && a.right ? gilt : muted, width: on && a.right ? 2 : 1.25, dash: on && a.right ? null : [3, 3], radius: 4 });
      s.text(on ? a.sym : '…', X, mid(R.out) + 0.5, { size: 13, weight: 760, align: 'center' });
      const note = !on ? 'not read yet' : a.right ? `right, ${pct(a.p)} sure` : `says ${a.sym}, wanted ${SYMBOLS[example.s[0]]}`;
      if (X - 18 - x0 > s.measure(note, { size: 11 })) s.text(note, X - 18, mid(R.out), { size: 11, color: muted, align: 'right' });
      label('answer', R.out);
    } else {
      s.line(x0, mid(R.out), x0 + colW * n, mid(R.out), { color: lineC, width: 1 });
      const want = []; for (let t = 0; t < n; t++) want.push([cx(t), vy(R.out, example.v[t + 1])]);
      s.wire(want.slice(0, T), { color: muted, width: 1.5 }); s.wire(want.slice(T - 1), { color: muted, width: 1.25, dash: [3, 3] });
      for (let t = 0; t < n; t++) if (fwd(t)) s.circle(cx(t), vy(R.out, recs[t].y.d[0]), clamp(colW * 0.22, 2, 3.6), t < T ? { fill: col } : { stroke: col, width: 1.5, fill: theme.c('--plot-ground') });
      label(narrow ? 'says' : 'says next', R.out);
    }
    /* the state it holds, one box per step, the state handed on from box to box */
    const bw = clamp(colW - (colW > 16 ? 9 : 3), 3, 28), cy = R.cells.y;
    for (let t = 0; t < n; t++) {
      const bx = cx(t) - bw / 2, on = fwd(t), h = recs[t].h.d;
      if (on) for (let k = 0; k < H; k++) s.rect(bx, cy + k * ch, bw, ch + 0.4, { fill: signed(h[k]) });
      s.rect(bx - 0.5, cy - 0.5, bw + 1, H * ch + 1, { stroke: on ? muted : lineC, radius: 2 });
      if (t < n - 1) { const x1 = bx + bw + 1.5, x2 = cx(t + 1) - bw / 2 - 1.5; if (x2 - x1 >= 2) s.wire([[x1, mid(R.cells)], [x2, mid(R.cells)]], { color: on && fwd(t + 1) ? ink : faint, arrow: S.memory && x2 - x1 >= 7, head: 5, dash: S.memory ? null : [1.5, 3] }); }
      s.line(cx(t), R.inp.y - 1.5, cx(t), cy + H * ch + 2, { color: faint, width: 1 });
      if (recs[t].y) s.line(cx(t), cy - 2, cx(t), R.out.y + R.out.h + 1.5, { color: faint, width: 1 });
      s.zone(bx - 2, cy, bw + 4, H * ch, { t, y0: cy, u: ch, name: 'state h', of: r => r.h.d });
    }
    label(narrow ? 'h' : 'state h', R.cells);
    /* what it reads */
    if (task.id === 'first') {
      const cw = clamp(colW - 3, 7, 26);
      for (let t = 0; t < T; t++) {
        s.rect(cx(t) - cw / 2, R.inp.y + 1, cw, ioH - 2, { fill: raised, stroke: t === 0 ? theme.c('--gilt-ink') : faint, width: t === 0 ? 2 : 1, radius: 4 });
        s.text(reads(t), cx(t), mid(R.inp) + 0.5, { size: clamp(colW * 0.62, 8, 13), weight: 720, align: 'center', color: t === T - 1 ? muted : ink });
        if (t < T - 1) s.zone(cx(t) - colW / 2, R.inp.y, colW, ioH, { t, sym: true });
      }
    } else {
      s.line(x0, mid(R.inp), x0 + colW * n, mid(R.inp), { color: lineC, width: 1 });
      s.wire(example.v.slice(0, T).map((v, t) => [cx(t), vy(R.inp, v)]), { color: muted, width: 1.5 });
      for (let t = 0; t < n; t++) {
        if (t < T) { s.circle(cx(t), vy(R.inp, example.v[t]), clamp(colW * 0.24, 2.2, 4), { fill: ink }); s.zone(cx(t) - colW / 2, R.inp.y, colW, ioH, { t, wave: true }); }
        else if (fwd(t)) s.circle(cx(t), vy(R.inp, recs[t].x.d[0]), clamp(colW * 0.22, 2, 3.6), { stroke: col, width: 1.5, fill: theme.c('--plot-ground') });
      }
    }
    label('reads', R.inp);
    /* one heat strip per gate: rows are hidden units, columns are time steps */
    strips.forEach((st, i) => {
      const r = R.strips[i], cw = colW > 7 ? colW - 1 : colW + 0.4, scale = st.gate ? 1 : Math.max(1, ...recs.map(rec => Math.max(...Array.from(st.of(rec), Math.abs))));
      for (let t = 0; t < n; t++) {
        if (!fwd(t)) continue; const v = st.of(recs[t]);
        for (let k = 0; k < H; k++) s.rect(x0 + colW * t, r.y + k * u, cw, u + 0.4, { fill: st.gate ? gateColor(v[k]) : signed(v[k], scale) });
        s.zone(x0 + colW * t, r.y, colW, r.h, { t, y0: r.y, u, name: st.label, of: st.of });
      }
      s.rect(x0 - 0.5, r.y - 0.5, colW * n, r.h + 1, { stroke: lineC });
      label(narrow ? st.short : st.label, r, st.short);
    });
    // the hidden unit being followed
    for (const r of [R.cells, ...R.strips]) { const uh = r === R.cells ? ch : u, ty = r.y + (S.unit + 0.5) * uh; const g = s.g; g.beginPath(); g.moveTo(x0 - 1.5, ty); g.lineTo(x0 - 6.5, ty - 3.5); g.lineTo(x0 - 6.5, ty + 3.5); g.closePath(); g.fillStyle = gilt; g.fill(); }

    /* the key picture: how much of the last step's gradient arrives at each step */
    const rr = R.reach, base = rr.y + rr.h, rel = k => traces[k].reach.map(v => v / traces[k].reach[T - 1]);
    let top = 1; for (const k of kinds) for (const v of rel(k)) if (Number.isFinite(v)) top = Math.max(top, v);
    top = S.log ? Math.max(1, top) : Math.min(top, 3);
    const lo = -9, hi = Math.log10(top) + 0.001, span = rr.h - 14;
    const ry = v => base - (S.log ? clamp((Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo), 0, 1) : clamp(v / top, 0, 1)) * span;
    s.line(x0, base + 0.5, x0 + colW * n, base + 0.5, { color: faint, width: 1 });
    s.line(x0, ry(1), x0 + colW * T, ry(1), { color: faint, width: 1, dash: [3, 3] });
    s.text('1', gut - 9, ry(1), { size: 10, mono: true, color: theme.c('--plot-axis'), align: 'right' });
    s.text(S.log ? '1e−9' : '0', gut - 9, base - 4, { size: 10, mono: true, color: theme.c('--plot-axis'), align: 'right' });
    if (rr.h > 50) s.text(narrow ? 'grad' : 'gradient', gut - 9, (ry(1) + base) / 2 - 2, { size: narrow ? 10 : 11, color: muted, align: 'right', weight: 640 });
    const mainRel = rel(MAIN), bwid = clamp(colW * 0.62, 2, 22);
    for (let t = 0; t < T; t++) {
      if (!back(t) || !Number.isFinite(mainRel[t])) continue;
      const yy = ry(mainRel[t]); s.rect(cx(t) - bwid / 2, Math.min(yy, base - 1), bwid, Math.max(1, base - yy), { fill: col });
      if (!S.log && mainRel[t] > top * 1.001) s.text('▲', cx(t), rr.y + 6, { size: 8, align: 'center', color: muted });
    }
    kinds.slice(1).forEach(k => {
      const v = rel(k), pts = []; for (let t = 0; t < T; t++) if (back(t) && Number.isFinite(v[t])) pts.push([cx(t), ry(v[t])]);
      if (pts.length > 1) s.wire(pts, { color: kindColor(k), width: 1.5 });
      for (const p of pts) s.circle(p[0], p[1], clamp(colW * 0.2, 1.8, 3.2), { fill: kindColor(k) });
    });
    if (kinds.length > 1) { let lx = x0 + 6; for (const k of kinds) { s.rect(lx, rr.y + 1, 9, 9, { fill: kindColor(k), radius: 2 }); s.text(KINDS[k].name, lx + 13, rr.y + 6, { size: 10.5, color: muted }); lx += 13 + s.measure(KINDS[k].name, { size: 10.5 }) + 12; } }
    for (let t = 0; t < T; t++) s.zone(x0 + colW * t, rr.y, colW, rr.h, { t, reach: true });
    const every = colW >= 20 ? 1 : colW >= 9 ? 5 : 10;
    for (let t = 0; t < n; t++) if (t === 0 || (t + 1) % every === 0) s.text(String(t + 1), cx(t), s.h - 9, { size: 10, mono: true, color: theme.c('--plot-axis'), align: 'center', weight: 500 });
    s.rect(fx, fy, colW, fh, { stroke: alpha(gilt, 0.95), width: 1.5, radius: 3 });
  }
  const unitAt = (z, Y) => clamp(Math.floor((Y - z.y0) / z.u), 0, S.hidden - 1);
  timeline.on('click', (z, X, Y) => {
    if (!z) return; stopPlay();
    S.mode = 'pass';
    if (z.sym) { example.s[z.t] = (example.s[z.t] + 1) % SYMBOLS.length; look(); S.mode = 'edit'; S.edit = z.t; }
    if (z.u) S.unit = unitAt(z, Y);
    S.focus = z.t;
    if (S.pos < 2 * T) { S.pos = clamp(z.t + 1, 1, T); posSlider.set(S.pos, true); }
    refresh();
  });
  timeline.on('down', z => { dragT = z && z.wave ? z.t : null; });
  timeline.on('drag', (z, X, Y) => {
    if (dragT === null || !L) return;
    const r = L.R.inp; example.v[dragT] = clamp(-(Y - (r.y + r.h / 2)) / (r.h / 2 - 4) * 1.45, -1.4, 1.4);
    look(); S.mode = 'edit'; S.edit = dragT; S.focus = dragT; refreshSoon();
  });
  timeline.on('up', () => { dragT = null; });
  timeline.on('move', (z, X, Y) => {
    if (!z) return timeline.tip(null);
    const t = z.t, tr = traces[MAIN];
    if (z.u) { const k = unitAt(z, Y); if (!fwd(t)) return timeline.tip(null); return timeline.tip(`step ${t + 1} · ${z.name}\nunit ${k + 1}: ${fmt(z.of(tr.recs[t])[k], 3)}`, X, Y); }
    if (z.reach) return timeline.tip(`step ${t + 1}\n` + kinds.map(k => `${KINDS[k].name}: ${fmt(traces[k].reach[t], 4)} = ${share(traces[k].reach[t] / traces[k].reach[T - 1])} of the last step's`).join('\n'), X, Y);
    if (z.sym) return timeline.tip(`step ${t + 1} reads ${reads(t)}\nclick to change it`, X, Y);
    if (z.wave) return timeline.tip(`step ${t + 1} reads ${fmt(example.v[t], 2)}\ndrag up or down`, X, Y);
    timeline.tip(null);
  });
  timeline.on('leave', () => timeline.tip(null));

  /* ---------- right picture: inside the cell at the step in focus ---------- */
  const context = () => {
    const tr = traces[MAIN], t = S.focus;
    return { S, T, task, net: nets[MAIN].net, recs: tr.recs, rec: tr.recs[t], t, unit: S.unit, reach: tr.reach, reachH: tr.reachH, reads: reads(t), narrow: cellView.w < 430, color: kindColor(MAIN), nets };
  };
  const cellView = new Sketch('#cell', { title: 'inside the cell', scroll: true, draw: s => { if (traces[MAIN]) cfg.drawCell(s, context()); } });
  cellView.on('click', z => { if (z && z.unit !== undefined) { S.unit = z.unit; if (S.mode !== 'train') S.mode = 'pass'; refresh(); } });
  cellView.on('move', (z, X, Y) => cellView.tip(z && z.unit !== undefined ? `unit ${z.unit + 1}: ${fmt(z.value, 3)}` : null, X, Y));
  cellView.on('leave', () => cellView.tip(null));

  /* ---------- words ---------- */
  const seqText = () => (task.id === 'first' ? example.s.map((v, t) => (t === T - 1 ? ASK : SYMBOLS[v])).join(' ') : '');
  const others = () => kinds.slice(1).map(k => `the ${KINDS[k].name} beside it ${task.kind === 'classify' ? `gets <b>${pct(nets[k].eval.acc)}</b>` : `has a loss of <b>${fmt(nets[k].eval.loss, 4)}</b>`}`).join(', ');
  const reachLine = k => {
    const r = traces[k].reach, m = Math.floor((T - 1) / 2), parts = [`step ${T} ${fmt(r[T - 1], 4)}`];
    if (m > 0 && m < T - 1) parts.push(`step ${m + 1} ${fmt(r[m], 4)}`);
    if (T > 1) parts.push(`step 1 <em>${fmt(r[0], 4)}</em>`);
    return `${KINDS[k].name.padEnd(4)} ${parts.join('  →  ')}    ${share(ratio(k))} arrives`;
  };
  function tell() {
    const m = nets[MAIN], c = context(), t = S.focus, isFirst = task.id === 'first';
    const a = isFirst ? answer(MAIN) : null, want = isFirst ? SYMBOLS[example.s[0]] : '';
    const says = isFirst ? (a.right ? `It answers <b>${a.sym}</b>, which is right (${pct(a.p)} sure).` : `It answers <b>${a.sym}</b>; the first symbol was <b>${want}</b>.`) : '';
    if (S.mode === 'ready') {
      const body = isFirst
        ? `It reads <b>${seqText()}</b> one symbol at a time. At the question mark it must say what the <b>first</b> symbol was, so it has to carry that one fact across ${S.gap} other symbol${S.gap === 1 ? '' : 's'}. ${says} Its weights are random, so that is a guess. Press <b>run</b> to train it, or <b>next</b> to walk through this string one step at a time.`
        : `It reads a wave one value at a time and must say the next value. One value alone does not tell whether the wave is rising or falling, so it has to remember a little. After ${T} values it is left on its own for ${task.free} more steps, reading its own output. Its weights are random, so its dots miss the line. Press <b>run</b> to train it.`;
      return story.set({ step: 'ready', title: cfg.readyTitle || `An untrained ${NAME}`, body: (S.note ? S.note + ' ' : '') + body + (cfg.readyExtra ? ' ' + cfg.readyExtra(c) : '') });
    }
    if (S.mode === 'train') {
      const e = m.eval, n = S.batch;
      let title = transport.running ? 'Training' : 'One step of backpropagation through time';
      let body = `${n} new sequences were read to the end. The error ${isFirst ? 'at the last step' : 'at every step'} was sent back through all ${T} time steps, and each weight moved a little against its gradient. `;
      body += isFirst ? `On ${EVAL_N} strings it has never seen, the ${NAME} gets <b>${pct(e.acc)}</b> right (guessing gets 33%)` : `On ${EVAL_N} waves it has never seen, its loss is <b>${fmt(e.loss, 4)}</b>`;
      body += kinds.length > 1 ? `; ${others()}.` : '.';
      if (S.milestone === 'solved') { title = `Learned in ${S.step} steps`; body = (isFirst ? `The ${NAME} now gets every one of ${EVAL_N} unseen strings right` : `The ${NAME} now follows unseen waves closely (loss ${fmt(e.loss, 4)})`) + (kinds.length > 1 ? `; ${others()}. ` : '. ') + (cfg.solvedWords ? cfg.solvedWords(c) : '') + ' Press <b>run</b> to keep training.'; }
      else if (S.milestone === 'budget') { title = `Not learned after ${S.step} steps`; body = (isFirst ? `After ${S.step} steps the ${NAME} gets <b>${pct(e.acc)}</b> of unseen strings right; guessing gets 33%. ` : `After ${S.step} steps the loss is still <b>${fmt(e.loss, 4)}</b>. `) + (cfg.failedWords ? cfg.failedWords(c) : '') + ' Press <b>run</b> to keep trying.'; }
      else if (S.milestone === 'pause') { title = `Paused at step ${S.step}`; }
      else if (S.milestone === 'ran') { title = 'The numbers ran away'; body = 'The loss is no longer a number: the weights grew until the arithmetic overflowed. Lower the learning rate and press <b>reset</b>.'; }
      let math = isFirst
        ? `loss on this batch    −mean log p(right symbol) = <em>${fmt(m.loss, 4)}</em>     (blind guessing: ln 3 = ${fmt(Math.log(3), 4)})\n`
        : `loss on this batch    mean (said − next value)² = <em>${fmt(m.loss, 4)}</em>\n`;
      math += `on ${EVAL_N} unseen ones     loss ${fmt(e.loss, 4)}${isFirst ? `, ${pct(e.acc)} right` : ''}\n`;
      math += `all weights' gradient length ${fmt(m.gnorm, 3)}${S.clip && m.gnorm > 1 ? ', scaled down to 1' : ''}\n`;
      math += `gradient of the last step's loss at the ${KINDS[MAIN].state === 'c' ? 'cell state' : 'state'}, for the sequence on screen:\n` + kinds.map(reachLine).join('\n');
      return story.set({ step: `training step ${S.step}`, title, body, math });
    }
    if (S.mode === 'edit') {
      const body = S.edit < 0 ? `A new ${isFirst ? `string: <b>${seqText()}</b>` : 'wave'}. ${says}`
        : isFirst ? `Step ${S.edit + 1} now reads <b>${reads(S.edit)}</b>, so the string is <b>${seqText()}</b>. ${S.edit === 0 ? 'That is the symbol to remember, so the wanted answer changed with it.' : 'Only the first symbol decides the answer; a network that has learned the job is not moved by this.'} ${says}`
          : `You moved the value at step ${S.edit + 1} to <b>${fmt(example.v[S.edit], 2)}</b>. Every later state was computed again from it; watch how far along the row the change is felt.`;
      return story.set({ step: 'your sequence', title: 'You changed what it reads', body, math: `gradient at the ${KINDS[MAIN].state === 'c' ? 'cell state' : 'state'}:\n` + kinds.map(reachLine).join('\n') });
    }
    // walking the pass: forward to step t, or the gradient back at step t
    const all = S.pos >= 2 * T, forward = S.pos <= T || all, r = c.reach, lossNow = traces[MAIN].loss.value;
    let title, body, math = '';
    if (forward) {
      title = t >= T ? `Step ${t + 1}: it reads its own last output, ${c.reads}` : isFirst && t === T - 1 ? `Step ${t + 1}: the question` : `Step ${t + 1}: it reads ${c.reads}`;
      body = (t === 0 ? 'Nothing has been read yet, so the state coming in is all zeros. ' : `The cell takes the state left by step ${t} and what it reads now, and makes the state for step ${t + 1}. `) + cfg.forwardWords(c);
      math = cfg.forwardMath(c);
      if (c.rec.y && isFirst && t === T - 1) math += `\nanswer   softmax(h·Wy + by) = ${SYMBOLS.map((sy, j) => `${sy} ${fmt(a.all[j], 2)}`).join('   ')}   →  <em>${a.sym}</em>, wanted ${want}\nloss     −log p(${want}) = <em>${fmt(lossNow, 4)}</em>`;
      else if (c.rec.y && !isFirst) math += `\nsays     h·Wy + by = <em>${fmt(c.rec.y.d[0], 3)}</em>${t < T ? `     the next value is ${fmt(example.v[t + 1], 3)}` : ''}`;
    }
    if (!forward || (all && t < T)) {
      const lead = t === T - 1 ? `The loss at the last step is ${fmt(lossNow, 4)}. Its gradient starts here with length <b>${fmt(r[t], 4)}</b>.`
        : `The gradient of the last step's loss has travelled back ${T - 1 - t} step${T - 1 - t === 1 ? '' : 's'}. Here its length is <b>${fmt(r[t], 4)}</b>: ${arrives(r[t] / r[T - 1])}.`;
      if (!forward) { title = `The gradient, back at step ${t + 1}`; body = lead + ' ' + cfg.backwardWords(c); math = cfg.backwardMath(c); }
      else { body += ' ' + lead; math += '\n' + cfg.backwardMath(c).split('\n')[0]; }
    }
    story.set({ step: forward ? `time step ${t + 1} of ${T + task.free}` : `backward, step ${t + 1}`, title, body, math });
  }

  /* ---------- keeping the page in step with the state ---------- */
  function refresh() {
    const m = nets[MAIN];
    read.set('step', String(S.step)); read.set('loss', fmt(m.eval.loss, 3), true);
    read.set('acc', task.kind === 'classify' ? pct(m.eval.acc) : '—'); read.set('reach', share(ratio(MAIN)));
    table.set(kinds.map(k => ({ kind: k, weights: nets[k].net.count, loss: nets[k].eval.loss, acc: nets[k].eval.acc, reach: ratio(k) })));
    table.el.style.display = kinds.length > 1 ? '' : 'none';
    cellView.setTitle(`inside the cell at step ${S.focus + 1}`);
    timeline.request(); cellView.request(); tell();
  }
  function refreshSoon() { if (!pending) pending = requestAnimationFrame(() => { pending = 0; refresh(); }); }
  theme.onChange(() => { chart.o.series.forEach((s, i) => { s.color = kindColor(kinds[i]); }); chart.request(); refresh(); });

  /* ---------- what a page script can do from its "Try this" buttons ---------- */
  const api = {
    S, transport, kinds,
    /** Change settings (task, gap, shape, hidden, lr, keep, memory, clip, log, speed), start over, and optionally run. */
    setup(o = {}, { run = false, note = '' } = {}) {
      Object.assign(S, o);
      taskSeg.set(S.task, true); gapSlider.set(S.gap, true); shapeSeg.set(S.shape, true); hidSlider.set(S.hidden, true); lrSlider.set(S.lr, true); speedSeg.set(S.speed, true); transport.speed = S.speed;
      if (keepSlider) keepSlider.set(S.keep, true); if (memCheck) memCheck.set(S.memory, true); clipCheck.set(S.clip, true); logCheck.set(S.log, true);
      build(note); if (run) transport.run();
    },
    defaults: START,
    play() { if (!playTimer) togglePlay(); },
    say(o) { story.set(o); },
  };
  ui.tries(ui.card(side, 'Try this'), cfg.tries(api));
  build();
  Object.assign(api, { nets, traces, timeline, cellView });
  Object.defineProperties(api, { task: { get: () => task }, example: { get: () => example }, layout: { get: () => L } });
  window.seq = api;   // for the page tests in qa/
  return api;
}
