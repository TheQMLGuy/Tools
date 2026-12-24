/* Function analyser: the page. The mathematics is in calc.js (window.FACalc).
   Two libraries come from CDNs: math.js reads the formula, Plotly draws. Colours are read from the design tokens. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const C = window.FACalc;
  const host = $('plot-container'), frame = $('plot-frame'), overlay = $('plot-overlay'), side = $('side');
  const showOverlay = text => { overlay.textContent = text; overlay.hidden = false; };

  /* ---------- the two libraries: without either, say so and stop ---------- */
  const missing = [];
  if (typeof window.math === 'undefined') missing.push('math.js, which reads the formula (from cdnjs.cloudflare.com)');
  if (typeof window.Plotly === 'undefined') missing.push('Plotly, which draws the graph (from cdn.plot.ly)');
  if (missing.length || !C) {
    showOverlay('This page could not load ' + (missing.length ? missing.join(' and ') : 'its own script calc.js') + '.\nCheck your connection, or whether something is blocking that address, then reload.');
    side.classList.add('is-off'); side.setAttribute('inert', '');
    document.querySelectorAll('.fa-formula input, .mode-btn').forEach(el => { el.disabled = true; });
    $('story-title').textContent = 'Nothing to draw with';
    $('story-body').textContent = 'The formula reader or the plotting library did not arrive, so the page cannot work yet.';
    window.FA = { last: { ok: false, missing } };
    return;
  }
  const math = window.math, Plotly = window.Plotly;

  /* ---------- small helpers ---------- */
  const MINUS = '−';
  /** A number for people: up to d decimals, no trailing zeros, a real minus sign. */
  function fmt(v, d = 4) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    if (!Number.isFinite(v)) return (v > 0 ? '' : MINUS) + '∞';
    const a = Math.abs(v);
    let s;
    if (a !== 0 && (a >= 1e6 || a < 1e-4)) { const [m, e] = v.toExponential(3).split('e'); s = m.replace(/\.?0+$/, '') + 'e' + e.replace('+', ''); }
    else { s = v.toFixed(d); if (s.indexOf('.') >= 0) s = s.replace(/\.?0+$/, ''); if (Number(s) === 0) s = '0'; }
    return s.replace(/-/g, MINUS);
  }
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = el => { const s = el.value.trim(); if (s === '') return NaN; const v = Number(s); return Number.isFinite(v) ? v : NaN; };
  const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const setMsg = (el, text) => { el.textContent = text || ''; el.hidden = !text; };
  const pt = (x, y) => '(' + fmt(x, 3) + ', ' + fmt(y, 3) + ')';

  const tok = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const rgba = (hex, a) => { const m = /^#([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const v = parseInt(m[1], 16); return 'rgba(' + (v >> 16) + ', ' + ((v >> 8) & 255) + ', ' + (v & 255) + ', ' + a + ')'; };
  /** The colours of the current theme. Series colours are for curves only; all text is in an ink. */
  function colours() {
    return {
      ink: tok('--ink'), muted: tok('--ink-muted'), faint: tok('--ink-faint'), raised: tok('--ground-raised'), edge: tok('--edge'), gilt: tok('--gilt'),
      grid: tok('--plot-grid'), axis: tok('--plot-axis'), sans: tok('--font-sans'), mono: tok('--font-mono'),
      s: [1, 2, 3, 4, 5, 6, 7, 8].map(i => tok('--s' + i)),
    };
  }

  /* ---------- reading what was typed ---------- */
  function plainError(e, vars) {
    const m = String(e && e.message || e);
    let r;
    if ((r = /^Undefined symbol (.+)$/.exec(m))) return 'This formula uses "' + r[1] + '", which has no value here. The only variable' + (vars.length > 1 ? 's are ' : ' is ') + vars.join(' and ') + '.';
    if ((r = /^Undefined function (.+)$/.exec(m))) return 'There is no function called "' + r[1] + '".';
    if (/^Unexpected end of expression/.test(m)) return 'The formula stops too early: something is missing at the end.';
    if (/^Parenthesis \) expected/.test(m)) return 'A bracket is opened but not closed.';
    if ((r = /^(Value expected|Unexpected operator .*|Syntax error.*|Unexpected part .*) \(char (\d+)\)$/.exec(m))) return 'The formula cannot be read at character ' + r[2] + '.';
    return 'The formula cannot be read: ' + m.replace(/\.$/, '') + '.';
  }
  /** A number out of whatever math.js returned, or NaN if it is not a real number. */
  function toReal(v) {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v && typeof v.re === 'number' && typeof v.im === 'number') return Math.abs(v.im) <= 1e-12 * (1 + Math.abs(v.re)) ? v.re : NaN;
    if (v && (v.isBigNumber || v.isFraction)) { try { return math.number(v); } catch (e) { return NaN; } }
    return NaN;
  }
  /** Parse a formula. { exact: true, fn } when calc.js can differentiate it by rule;
      { exact: false, code, why } when only math.js can evaluate it; { error } when it cannot be read. */
  function compileFormula(text, vars) {
    const src = text.trim();
    if (!src) return { error: 'Type a formula in ' + vars.join(' and ') + '.' };
    let node;
    try { node = math.parse(src); } catch (e) { return { error: plainError(e, vars) }; }
    try { return { exact: true, fn: C.build(node, vars) }; }
    catch (e) {
      if (!(e instanceof C.Unsupported)) return { error: plainError(e, vars) };
      let code;
      try { code = node.compile(); } catch (e2) { return { error: plainError(e2, vars) }; }
      try { const scope = { ln: math.log }; vars.forEach(v => { scope[v] = 0.4321; }); code.evaluate(scope); }
      catch (e3) { if (/^Undefined (symbol|function)/.test(String(e3.message))) return { error: plainError(e3, vars) }; }
      return { exact: false, code, why: e.what };
    }
  }
  /** f, its slope and its Taylor coefficients, for a formula in x. */
  function oneVar(F) {
    if (F.exact) {
      const e0 = { len: 1, x: [0] }, e1 = { len: 2, x: [0, 1] };
      return { f: x => { e0.x[0] = x; return F.fn(e0)[0]; }, df: x => { e1.x[0] = x; return F.fn(e1)[1]; }, taylor: (a, n) => F.fn({ len: n + 1, x: C.seed(a, n) }) };
    }
    const scope = { x: 0, ln: math.log }, out = { taylor: null, lastError: '' };
    out.f = x => { scope.x = x; try { return toReal(F.code.evaluate(scope)); } catch (e) { out.lastError = String(e.message); return null; } };
    out.df = x => { const h = 1e-5 * Math.max(1, Math.abs(x)), a = finite(out.f(x + h)), b = finite(out.f(x - h)); return a === null || b === null ? null : (a - b) / (2 * h); };
    return out;
  }
  /** f and its gradient, for a formula in x and y. */
  function twoVar(F) {
    if (F.exact) {
      const e0 = { len: 1, x: [0], y: [0] }, ex = { len: 2, x: [0, 1], y: [0, 0] }, ey = { len: 2, x: [0, 0], y: [0, 1] };
      return {
        f: (x, y) => { e0.x[0] = x; e0.y[0] = y; return F.fn(e0)[0]; },
        grad: (x, y) => { ex.x[0] = ey.x[0] = x; ex.y[0] = ey.y[0] = y; return [F.fn(ex)[1], F.fn(ey)[1]]; },
      };
    }
    const scope = { x: 0, y: 0, ln: math.log }, out = { lastError: '' };
    out.f = (x, y) => { scope.x = x; scope.y = y; try { return toReal(F.code.evaluate(scope)); } catch (e) { out.lastError = String(e.message); return NaN; } };
    out.grad = (x, y) => { const h = 1e-5 * Math.max(1, Math.abs(x)), k = 1e-5 * Math.max(1, Math.abs(y)); return [(out.f(x + h, y) - out.f(x - h, y)) / (2 * h), (out.f(x, y + k) - out.f(x, y - k)) / (2 * k)]; };
    return out;
  }
  /** Two ends of a range from two inputs. Says what is wrong next to them; swaps ends that are the wrong way round. */
  function readRange(loId, hiId, msgId, name) {
    let lo = num($(loId)), hi = num($(hiId));
    const msg = $(msgId);
    if (Number.isNaN(lo) || Number.isNaN(hi)) { setMsg(msg, 'Give ' + name + ' a number at both ends.'); return null; }
    if (lo === hi) { setMsg(msg, 'Both ends of ' + name + ' are ' + fmt(lo) + ', so there is nothing to draw across.'); return null; }
    if (lo > hi) { setMsg(msg, 'The ends of ' + name + ' are the wrong way round. Drawn from ' + fmt(hi) + ' to ' + fmt(lo) + '.'); const t = lo; lo = hi; hi = t; }
    else setMsg(msg, '');
    return [lo, hi];
  }

  /* ---------- state ---------- */
  let mode = '2d';
  let last = { ok: false };                         // what the last draw computed (also read by the tests)
  const active = { '2d': null, '3d': null, complex: null };   // the example whose story is showing
  const gd = { key: '', path: [], lines: [], note: '', done: false, timer: null };
  let surf = null;                                  // the surface gradient descent walks on
  const formulaInput = { '2d': $('function-input'), '3d': $('function-3d'), complex: $('function-complex') };
  const formulaMsg = $('formula-msg');
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);   // a finger: dragging scrolls the page instead of moving the plot
  const HINT = {
    '2d': coarse ? 'Tap the plot to read every curve at one x. The + and − buttons zoom.' : 'Drag to pan, scroll to zoom, hover to read every curve at one x.',
    '3d': 'Drag to turn, scroll to zoom. Click the surface to put the starting point there.',
    complex: 'Drag to turn, scroll to zoom, hover to read f(z) at a point.',
  };

  function markFormula(error) {
    setMsg(formulaMsg, error || '');
    const el = formulaInput[mode];
    el.classList.toggle('is-wrong', !!error);
    if (error) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
  }
  /** The plot on screen no longer matches the inputs: dim it until they are valid again. */
  function stale(info, why) { frame.classList.add('is-stale'); info.ok = false; info.why = why; last = info; return info; }
  function setStory(step, title, bodyHTML, lines) {
    $('story-step').textContent = step; $('story-title').textContent = title; $('story-body').innerHTML = bodyHTML;
    const m = $('story-math'); m.textContent = (lines || []).filter(Boolean).join('\n'); m.hidden = !m.textContent;
  }

  /* ---------- drawing ---------- */
  const CONFIG = { responsive: true, displaylogo: false, scrollZoom: true, displayModeBar: true, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines', 'hoverCompareCartesian', 'hoverClosestCartesian', 'resetCameraLastSave3d', 'hoverClosest3d', 'orbitRotation'] };
  function baseLayout(c) {
    return {
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { family: c.sans, size: 12, color: c.muted },
      hoverlabel: { bgcolor: c.raised, bordercolor: c.edge, font: { family: c.mono, size: 12, color: c.ink } },
      modebar: { bgcolor: 'rgba(0,0,0,0)', color: c.faint, activecolor: c.ink },
    };
  }
  let clickBound = false;
  function plot(data, layout) {
    frame.classList.remove('is-stale');
    overlay.hidden = true;
    try {
      const p = Plotly.react(host, data, layout, CONFIG);
      if (p && p.catch) p.catch(e => showOverlay('The plotting library could not draw this: ' + (e && e.message || e) + '.'));
      if (!clickBound && host.on) { clickBound = true; host.on('plotly_click', onPlotClick); }
    } catch (e) { showOverlay('The plotting library could not draw this: ' + (e && e.message || e) + '.'); }
  }
  let webgl = null;
  /** The surface views are drawn with WebGL. Ask once whether this browser has it. */
  function hasWebGL() {
    if (webgl !== null) return webgl;
    try {
      const cv = document.createElement('canvas'), gl = cv.getContext('webgl') || cv.getContext('experimental-webgl');
      webgl = !!gl;
      if (gl) { const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
    } catch (e) { webgl = false; }
    return webgl;
  }
  const NO_WEBGL = 'This view is drawn with WebGL, which this browser has switched off or does not support, so the surface cannot be shown here.\nThe curve view, f(x), still works.';

  /** x and y arrays for a line: the scan nodes, with a gap put in wherever the function breaks. */
  function withBreaks(sc, ys) {
    const x = [], y = [];
    for (let i = 0; i <= sc.n; i++) {
      x.push(sc.xs[i]); y.push(ys[i]);
      const br = i < sc.n && ys === sc.ys ? sc.breaks[i] : null;
      if (!br) continue;
      if (br.kind === 'jump') { x.push(br.x, br.x, br.x); y.push(br.left, null, br.right); }
      else { x.push(br.x); y.push(null); }
    }
    return { x, y };
  }
  /** Lowest and highest value worth showing. With clip, far outliers next to a pole are left outside the frame. */
  function spanOf(values, clip) {
    const v = values.filter(t => t !== null && Number.isFinite(t)).sort((a, b) => a - b);
    if (!v.length) return null;
    let lo = v[0], hi = v[v.length - 1];
    if (clip) {
      const q = p => v[Math.floor(p * (v.length - 1))], q1 = q(0.1), q9 = q(0.9), w = Math.max(q9 - q1, 1e-9 * Math.max(1, Math.abs(q1), Math.abs(q9)));
      lo = Math.max(lo, q1 - 1.5 * w); hi = Math.min(hi, q9 + 1.5 * w);
    }
    return [lo, hi];
  }
  function bisect(f, l, r, yl) {
    for (let k = 0; k < 60; k++) { const m = (l + r) / 2, y = finite(f(m)); if (y === null) return m; if ((y < 0) === (yl < 0)) l = m; else r = m; }
    return (l + r) / 2;
  }
  /** Smallest and largest slope on the range, where the slope crosses zero, and where it is zero over a stretch. */
  function slopeFacts(dsc, df) {
    const xs = dsc.xs, ys = dsc.ys, n = dsc.n, out = { min: Infinity, max: -Infinity, argmin: null, argmax: null, zeros: [], flats: [] };
    for (let i = 0; i <= n; i++) { const y = ys[i]; if (y === null) continue; if (y < out.min) { out.min = y; out.argmin = xs[i]; } if (y > out.max) { out.max = y; out.argmax = xs[i]; } }
    for (let i = 0; i < n; i++) {
      const a = ys[i], b = ys[i + 1];
      if (a === null || b === null || dsc.breaks[i]) continue;
      if (a === 0 && b === 0) { const f = out.flats[out.flats.length - 1]; if (f && f[1] === xs[i]) f[1] = xs[i + 1]; else out.flats.push([xs[i], xs[i + 1]]); }
      else if (a * b < 0) out.zeros.push(bisect(df, xs[i], xs[i + 1], a));
      else if (a === 0 && (i === 0 || ys[i - 1] !== 0)) out.zeros.push(xs[i]);
    }
    return out;
  }
  const list = (xs, d = 4, max = 6) => xs.slice(0, max).map(x => fmt(x, d)).join(', ') + (xs.length > max ? ' and ' + (xs.length - max) + ' more' : '');

  /** The Taylor polynomial as text: HTML with raised powers, and a plain version. Terms that are zero to rounding are left out. */
  function polyText(c, a) {
    const scale = Math.max(1, ...c.map(Math.abs)), html = [], plain = [];
    const base = a === 0 ? 'x' : '(x ' + (a > 0 ? MINUS + ' ' + fmt(a) : '+ ' + fmt(-a)) + ')';
    c.forEach((v, k) => {
      if (!(Math.abs(v) >= 1e-13 * scale)) return;
      const m = Math.abs(v), fr = C.asFraction(m);
      const build = pw => {
        if (k === 0) return fr ? (fr.q === 1 ? String(fr.p) : fr.p + '/' + fr.q) : fmt(m, 5);
        if (fr) return (fr.p === 1 ? '' : fr.p) + pw + (fr.q === 1 ? '' : '/' + fr.q);
        return fmt(m, 5) + '·' + pw;
      };
      const sign = html.length ? (v < 0 ? ' ' + MINUS + ' ' : ' + ') : (v < 0 ? MINUS : '');
      html.push(sign + build(base + (k > 1 ? '<sup>' + k + '</sup>' : '')));
      plain.push(sign + build(base + (k > 1 ? '^' + k : '')));
    });
    return { html: 'P(x) = ' + (html.join('') || '0'), plain: 'P(x) = ' + (plain.join('') || '0') };
  }

  /* ---------- one variable: f(x), slope, area, running area, Taylor polynomial ---------- */
  function draw2d() {
    const info = { mode: '2d', ok: false };
    const F = compileFormula($('function-input').value, ['x']);
    const range = readRange('x-min', 'x-max', 'range-msg-2d', 'the x range');
    markFormula(F.error);
    if (F.error) return stale(info, 'formula');
    if (!range) return stale(info, 'range');
    const x0 = range[0], x1 = range[1], fx = oneVar(F), N = 600, sc = C.scan(fx.f, x0, x1, N);
    if (!sc.count.defined) {
      markFormula('f(x) has no real, finite value anywhere from x = ' + fmt(x0) + ' to ' + fmt(x1) + '.' + (fx.lastError ? ' math.js says: ' + fx.lastError.replace(/\.$/, '') + '.' : ''));
      return stale(info, 'no values');
    }
    const c = colours(), data = [], spans = [], lines = [];
    const line = (xy, name, color, width, dash) => ({ type: 'scatter', mode: 'lines', x: xy.x, y: xy.y, name, connectgaps: false, line: { color, width, dash: dash || 'solid' }, hovertemplate: '%{y:.5g}' });
    Object.assign(info, { exact: F.exact, why: F.exact ? null : F.why, x0, x1, breaks: sc.breaks.filter(Boolean).map(b => ({ kind: b.kind, x: b.x })), blowsUp: sc.blowsUp });

    data.push(line(withBreaks(sc, sc.ys), 'f(x)', c.s[0], 3));
    spans.push(spanOf(sc.ys, sc.blowsUp));

    // slope
    const slopeNote = $('slope-note');
    let facts = null;
    if ($('show-derivative').checked) {
      const dsc = C.scan(fx.df, x0, x1, N);
      data.push(line(withBreaks(dsc, dsc.ys), 'slope f′(x)', c.s[1], 2, 'dash'));
      const sp = spanOf(dsc.ys, dsc.blowsUp || sc.blowsUp); if (sp) spans.push(sp);
      facts = slopeFacts(dsc, fx.df);
      const how = F.exact ? 'Worked out by exact rules (automatic differentiation), the way deep-learning libraries get gradients.' : 'Measured as (f(x + h) − f(x − h)) / 2h, because this page has no differentiation rule for ' + F.why + '.';
      slopeNote.textContent = (facts.argmin === null ? 'f has no slope anywhere on this range. ' : 'From ' + fmt(facts.min) + ' to ' + fmt(facts.max) + ' on this range. ') + how;
      info.slope = facts;
      if (facts.zeros.length) lines.push('f′(x) = 0 at x = ' + list(facts.zeros));
      facts.flats.forEach(f => lines.push('f′(x) = 0 all the way from x = ' + fmt(f[0], 3) + ' to ' + fmt(f[1], 3)));
    } else slopeNote.textContent = '';

    // area from a to b, and the running area from a
    const showA = $('show-integral').checked, showF = $('show-indefinite-integral').checked;
    if (showA || showF) {
      const a = num($('int-min')), b = num($('int-max')), areaNote = $('area-note'), notes = [];
      let I = null, value = null;
      if (Number.isNaN(a) || Number.isNaN(b)) notes.push('Give a and b a number each.');
      else {
        I = a === b ? { ok: true, value: 0, scan: null } : C.integrate(fx.f, Math.min(a, b), Math.max(a, b));
        if (I.ok) {
          value = a <= b ? I.value : -I.value;
          notes.push('Simpson’s rule on 512 strips, refined where f is steep.' + (a > b ? ' b is left of a, so the sign is flipped.' : ''));
          const holes = I.scan ? I.scan.xs.filter((x, i) => I.scan.ys[i] === null).concat(I.scan.breaks.filter(br => br && br.kind === 'gap').map(br => br.x)) : [];
          if (holes.length) { notes.push('f has no value at x = ' + list(holes, 3, 3) + ' itself (like 0/0 there), but it is finite and the same on both sides: a single missing point does not change an area, so it is stepped over.'); info.holes = holes; }
        } else notes.push('f has no finite value near x = ' + fmt(I.x, 3) + ', inside the interval, so this integral is not computed.');
      }
      $('area-label').textContent = Number.isNaN(a) || Number.isNaN(b) ? '∫ f(x) dx from a to b' : '∫ f(x) dx from ' + fmt(a) + ' to ' + fmt(b);
      $('area-result').textContent = value === null ? '—' : fmt(value);
      info.integral = { a, b, ok: !!(I && I.ok), value, at: I && !I.ok ? I.x : null };
      if (showA && I && I.ok && I.scan) {
        const X = [], Y = [];
        for (let i = 0; i <= I.scan.n; i++) { X.push(I.scan.xs[i]); Y.push(I.scan.ys[i]); const br = i < I.scan.n ? I.scan.breaks[i] : null; if (br && br.kind === 'jump') { X.push(br.x, br.x); Y.push(br.left, br.right); } }
        const fill = (ys, name, color) => ({ type: 'scatter', mode: 'none', x: X, y: ys, name, fill: 'tozeroy', fillcolor: rgba(color, 0.32), hoverinfo: 'skip' });
        if (Y.some(v => v > 0)) data.push(fill(Y.map(v => Math.max(v, 0)), 'area above the axis (+)', c.s[2]));
        if (Y.some(v => v < 0)) { data.push(fill(Y.map(v => Math.min(v, 0)), 'area below the axis (−)', c.s[7])); notes.push('Area below the axis counts as negative.'); }
        spans.push([0, 0]);
      }
      if (value !== null) lines.push('∫ f(x) dx from ' + fmt(a) + ' to ' + fmt(b) + ' = ' + fmt(value));
      if (showF && !Number.isNaN(a)) {
        const R = C.running(fx.f, sc, a);
        info.running = { stops: R.stops, defined: R.F.filter(v => v !== null).length };
        if (!info.running.defined) notes.push('The running area cannot start: f has no finite value near x = ' + fmt(R.stops[0], 3) + '.');
        else {
          data.push(line({ x: sc.xs, y: R.F }, 'running area F(x)', c.s[2], 2));
          spans.push(spanOf(R.F, false));
          const st = R.stops.filter(s => s !== null);
          if (st.length) notes.push('F stops at x = ' + st.map(s => fmt(s, 3)).join(' and ') + ', where f has no finite value to add up.');
          lines.push('F(x) = ∫ f from ' + fmt(a) + ' to x, so F(' + fmt(a) + ') = 0' + (value !== null ? ' and F(' + fmt(b) + ') = ' + fmt(value) : ''));
          if (value !== null && b >= x0 && b <= x1) data.push({ type: 'scatter', mode: 'markers', x: [b], y: [value], name: 'F(b)', showlegend: false, marker: { color: c.s[2], size: 10, line: { color: c.ink, width: 1.5 } }, hovertemplate: 'F(b) = %{y:.5g}<extra></extra>' });
        }
      }
      areaNote.textContent = notes.join(' ');
    }

    // Taylor polynomial
    const yBefore = unite(spans);
    if ($('show-taylor').checked) {
      const a = num($('taylor-center')), order = parseInt($('taylor-order').value, 10), out = $('taylor-polynomial'), note = $('taylor-note');
      info.taylor = { center: a, order, ok: false, coeffs: null };
      out.removeAttribute('data-coefficients');
      if (!fx.taylor) { out.textContent = 'P(x) = —'; note.textContent = 'No Taylor polynomial here: this page has no differentiation rule for ' + F.why + '.'; }
      else if (Number.isNaN(a)) { out.textContent = 'P(x) = —'; note.textContent = 'Give the centre a number.'; }
      else {
        const co = fx.taylor(a, order);
        if (!co.every(Number.isFinite)) {
          out.textContent = 'P(x) = —';
          note.textContent = (Number.isFinite(co[0]) ? 'f has a value at x₀ = ' + fmt(a) + ' but not all of its first ' + order + ' derivatives' : 'f has no finite value at x₀ = ' + fmt(a)) + ', so there is no Taylor polynomial around that point. Move the centre.';
        } else {
          const text = polyText(co, a), tol = 0.01 * (yBefore[1] - yBefore[0]);
          out.innerHTML = text.html; out.setAttribute('aria-label', text.plain); out.setAttribute('data-coefficients', JSON.stringify(co));
          Object.assign(info.taylor, { ok: true, coeffs: co, text: text.plain });
          data.push(line({ x: sc.xs, y: sc.xs.map(x => C.horner(co, a, x)) }, 'Taylor P(x), order ' + order, c.s[4], 2));
          data.push({ type: 'scatter', mode: 'markers', x: [a], y: [co[0]], name: 'centre', showlegend: false, marker: { color: c.s[4], size: 10, line: { color: c.ink, width: 1.5 } }, hovertemplate: 'centre x₀ = %{x:.5g}<extra></extra>' });
          // how far from the centre P stays close to f
          let msg = 'P has the same value and the same first ' + order + ' derivative' + (order === 1 ? '' : 's') + ' as f at x₀.';
          if (a >= x0 && a <= x1) {
            const close = i => sc.ys[i] !== null && Math.abs(C.horner(co, a, sc.xs[i]) - sc.ys[i]) <= tol;
            let j = Math.round((a - x0) / sc.h); j = Math.max(0, Math.min(N, j));
            if (close(j)) {
              let l = j, r = j; while (l > 0 && close(l - 1)) l--; while (r < N && close(r + 1)) r++;
              info.taylor.within = [sc.xs[l], sc.xs[r]]; info.taylor.tol = tol;
              msg += l === 0 && r === N ? ' It stays within ' + fmt(tol, 3) + ' of f across the whole range.' : ' It stays within ' + fmt(tol, 3) + ' of f from x = ' + fmt(sc.xs[l], 2) + ' to ' + fmt(sc.xs[r], 2) + '.';
              lines.push('P within ' + fmt(tol, 3) + ' of f: ' + (l === 0 && r === N ? 'the whole range' : 'x from ' + fmt(sc.xs[l], 2) + ' to ' + fmt(sc.xs[r], 2)));
            }
          }
          note.textContent = msg;
        }
      }
    }

    // frame
    let lo = yBefore[0], hi = yBefore[1];
    if (hi - lo < 1e-9 * Math.max(1, Math.abs(lo), Math.abs(hi))) { lo -= 1; hi += 1; }
    const pad = 0.06 * (hi - lo); lo -= pad; hi += pad;
    info.yRange = [lo, hi];
    const brk = info.breaks.filter(b => b.kind !== 'jump'), jumps = info.breaks.filter(b => b.kind === 'jump');
    if (sc.blowsUp) lines.push('f blows up' + (brk.length ? ' near x = ' + list(brk.map(b => b.x), 3, 4) : ' on this range') + ': the tallest parts are left outside the frame');
    if (jumps.length) lines.push('f jumps at x = ' + list(jumps.map(b => b.x), 3, 5));
    if (sc.count.defined < 2 * N + 1 - sc.count.infinite && !sc.blowsUp) lines.push('f has no real value on part of this range: that part is left blank');
    else if (sc.count.defined + sc.count.infinite < 2 * N + 1 && sc.blowsUp) lines.push('where f has no real value the curve is left blank');

    const axis = { color: c.axis, gridcolor: c.grid, zerolinecolor: c.faint, zerolinewidth: 1.5, linecolor: c.axis, tickfont: { color: c.muted }, automargin: true };
    const layout = Object.assign(baseLayout(c), {
      margin: { t: host.clientWidth < 560 ? 62 : 34, r: 14, b: 38, l: 46 },      // narrow: the legend goes under the row of plot buttons, not behind it
      xaxis: Object.assign({ range: [x0, x1], title: { text: 'x', standoff: 4 } }, axis),
      yaxis: Object.assign({ range: [lo, hi] }, axis),
      legend: { orientation: 'h', x: 0, y: 1, xanchor: 'left', yanchor: 'bottom', font: { color: c.ink, size: 12.5 }, bgcolor: 'rgba(0,0,0,0)' },
      hovermode: 'x unified', dragmode: coarse ? false : 'pan', showlegend: true,
    });
    info.ok = true; last = info;
    plot(data, layout);

    const ex = active['2d'];
    if (ex) setStory('curve', ex.title, ex.body, (ex.lines ? ex.lines(info, fx) : []).concat(lines));
    else setStory('curve', $('show-derivative').checked ? 'A curve and its slope' : 'A curve',
      'The solid curve is f(x).' + ($('show-derivative').checked ? ' The dashed curve is its <b>derivative</b> f′(x), the slope of f at each x: above zero where f climbs, below zero where f falls, zero where f is flat. Training a model means following slopes like this one downhill.' : ' Switch on its slope, the area under it or its Taylor polynomial on the right.'), lines);
    return info;
  }
  function unite(spans) {
    const s = spans.filter(Boolean);
    return s.length ? [Math.min(...s.map(v => v[0])), Math.max(...s.map(v => v[1]))] : [-1, 1];
  }

  /* ---------- two variables: a surface, and gradient descent on it ---------- */
  const GRID = 84;                                  // divides the examples' ranges so that their zeros, poles and lowest points fall on the grid
  const rate = () => Number(Math.pow(10, parseFloat($('gd-rate').value)).toPrecision(2));   // the slider is logarithmic; two digits, so the number shown is the number used
  function gdStop() { if (gd.timer) { clearInterval(gd.timer); gd.timer = null; } $('gd-run').textContent = 'run'; }
  function gdReset() { gdStop(); gd.key = ''; }

  function draw3d() {
    const info = { mode: '3d', ok: false };
    const F = compileFormula($('function-3d').value, ['x', 'y']);
    const rx = readRange('x3d-min', 'x3d-max', 'range-msg-3d', 'the x range'), ry = rx && readRange('y3d-min', 'y3d-max', 'range-msg-3d', 'the y range');
    markFormula(F.error);
    if (F.error) { gdStop(); return stale(info, 'formula'); }
    if (!rx || !ry) { gdStop(); return stale(info, 'range'); }
    if (!hasWebGL()) { showOverlay(NO_WEBGL); info.why = 'no webgl'; last = info; return info; }
    const fn = twoVar(F), f = (x, y) => finite(fn.f(x, y));
    const xs = [], ys = [], Z = [], all = [];
    for (let i = 0; i <= GRID; i++) { xs.push(i === GRID ? rx[1] : rx[0] + i * (rx[1] - rx[0]) / GRID); ys.push(i === GRID ? ry[1] : ry[0] + i * (ry[1] - ry[0]) / GRID); }
    let lowest = null, highest = null, infinite = 0, undef = 0;
    for (let j = 0; j <= GRID; j++) {
      const row = [];
      for (let i = 0; i <= GRID; i++) {
        const raw = fn.f(xs[i], ys[j]), v = finite(raw);
        if (v === null) { if (raw === Infinity || raw === -Infinity) infinite++; else undef++; }
        else { all.push(v); if (!lowest || v < lowest.z) lowest = { x: xs[i], y: ys[j], z: v }; if (!highest || v > highest.z) highest = { x: xs[i], y: ys[j], z: v }; }
        row.push(v);
      }
      Z.push(row);
    }
    if (!all.length) {
      markFormula('f(x, y) has no real, finite value anywhere on this grid.' + (fn.lastError ? ' math.js says: ' + fn.lastError.replace(/\.$/, '') + '.' : ''));
      gdStop(); return stale(info, 'no values');
    }
    const c = colours(), zr = spanOf(all, infinite > 0), zspan = Math.max(zr[1] - zr[0], 1e-9);
    Object.assign(info, { exact: F.exact, why: F.exact ? null : F.why, xs, ys, lowest, highest, infinite, undefined: undef, zRange: zr });
    surf = { f, grad: fn.grad, x0: rx[0], x1: rx[1], y0: ry[0], y1: ry[1], zspan };

    // the path of gradient descent: start again whenever the surface or the starting point changes
    const sx = num($('gd-x')), sy = num($('gd-y')), key = [$('function-3d').value, rx, ry, sx, sy].join('|');
    if (key !== gd.key) {
      gdStop(); gd.key = key; gd.path = []; gd.lines = []; gd.note = ''; gd.done = false;
      if (Number.isNaN(sx) || Number.isNaN(sy)) gd.note = 'Give the starting point an x and a y.';
      else { const z = f(sx, sy); if (z === null) gd.note = 'f has no finite value at the starting point ' + pt(sx, sy) + '. Pick another.'; else gd.path.push({ x: sx, y: sy, z }); }
    }
    setMsg($('gd-msg'), gd.note);
    info.gd = { path: gd.path.map(p => ({ x: p.x, y: p.y, z: p.z })), note: gd.note, done: gd.done, rate: rate() };

    const data = [{
      type: 'surface', x: xs, y: ys, z: Z, colorscale: 'Viridis', cmin: zr[0], cmax: zr[1], opacity: 0.96,
      colorbar: { thickness: 12, len: 0.6, x: 1, xpad: 4, outlinewidth: 0, tickfont: { color: c.muted }, title: { text: 'f', font: { color: c.muted } } },
      contours: { z: { show: true, usecolormap: true, highlight: false, project: { z: true } }, x: { highlight: false }, y: { highlight: false } },
      hovertemplate: 'x = %{x:.3f}<br>y = %{y:.3f}<br>f = %{z:.5g}<extra></extra>',
    }];
    if (gd.path.length) {
      const lift = 0.012 * zspan, P = gd.path, end = P[P.length - 1];
      data.push({ type: 'scatter3d', mode: 'lines+markers', x: P.map(p => p.x), y: P.map(p => p.y), z: P.map(p => p.z + lift), name: 'path', line: { color: c.ink, width: 5 }, marker: { color: c.ink, size: 2.5 }, hovertemplate: 'x = %{x:.3f}<br>y = %{y:.3f}<extra>path</extra>' });
      data.push({ type: 'scatter3d', mode: 'markers', x: [end.x], y: [end.y], z: [end.z + lift], name: 'now', marker: { color: c.gilt, size: 7, line: { color: c.ink, width: 2 } }, hovertemplate: 'x = %{x:.3f}<br>y = %{y:.3f}<extra>now</extra>' });
    }
    const ax = title => ({ title: { text: title }, color: c.axis, gridcolor: c.axis, zerolinecolor: c.faint, showbackground: false, tickfont: { color: c.muted, size: 11 } });
    const layout = Object.assign(baseLayout(c), {
      margin: { t: 8, r: 0, b: 0, l: 0 }, showlegend: false, uirevision: 'surface',
      scene: { xaxis: ax('x'), yaxis: ax('y'), zaxis: Object.assign(ax('f(x, y)'), { range: [zr[0] - 0.02 * zspan, zr[1] + 0.04 * zspan] }), aspectmode: 'manual', aspectratio: { x: 1, y: 1, z: 0.62 }, camera: { eye: { x: 1.45, y: -1.55, z: 0.95 } } },
    });
    info.ok = true; last = info;
    plot(data, layout);

    const lines = [];
    if (gd.lines.length) lines.push(...gd.lines);
    else if (gd.path.length) { const p = gd.path[0], g = fn.grad(p.x, p.y); lines.push('start ' + pt(p.x, p.y) + ', height ' + fmt(p.z), 'gradient there = (∂f/∂x, ∂f/∂y) = ' + pt(g[0], g[1])); }
    lines.push('lowest on this grid: ' + fmt(lowest.z) + ' at ' + pt(lowest.x, lowest.y));
    if (infinite) lines.push('f blows up on this grid: heights are shown from ' + fmt(zr[0], 3) + ' to ' + fmt(zr[1], 3) + ' only');
    if (undef) lines.push('f has no real value on part of this grid: that part is left open');
    if (!F.exact) lines.push('gradient measured by central differences (no rule here for ' + F.why + ')');
    const ex = active['3d'];
    setStory(gd.path.length > 1 ? 'step ' + (gd.path.length - 1) : 'surface', ex ? ex.title : 'A surface to walk down',
      ex ? ex.body : 'Height is f(x, y). A model’s <b>loss</b> is a surface like this over its weights, and training is walking downhill on it. The <b>gradient</b> is the pair of slopes, one along x and one along y; it points straight uphill, so each step goes the other way.', lines);
    return info;
  }

  /** One step of gradient descent. Returns false when there is nothing more to do. */
  function gdStep() {
    if (!surf || !gd.path.length || gd.done) return false;
    const p = gd.path[gd.path.length - 1], g = surf.grad(p.x, p.y), r = rate(), k = gd.path.length;
    if (!Number.isFinite(g[0]) || !Number.isFinite(g[1])) { gd.note = 'There is no gradient at ' + pt(p.x, p.y) + ': f has a corner or no value there, so there is no direction to step in.'; gd.done = true; return false; }
    const size = Math.hypot(g[0], g[1]);
    if (size * Math.hypot(surf.x1 - surf.x0, surf.y1 - surf.y0) < 1e-5 * surf.zspan) {
      gd.lines = ['after ' + (k - 1) + ' step' + (k === 2 ? '' : 's') + ': ' + pt(p.x, p.y) + ', height ' + fmt(p.z), 'gradient there = ' + pt(g[0], g[1]) + ': flat'];
      gd.note = 'Arrived: the ground is flat at ' + pt(p.x, p.y) + ', so there is nothing left to follow. A flat point is a lowest point, or a saddle.'; gd.done = true; return false;
    }
    const q = { x: p.x - r * g[0], y: p.y - r * g[1] }; q.z = surf.f(q.x, q.y);
    gd.lines = ['gradient at ' + pt(p.x, p.y) + ' = ' + pt(g[0], g[1]), 'old − ' + fmt(r, 5) + ' × gradient = ' + pt(q.x, q.y), 'height ' + fmt(p.z) + ' → ' + (q.z === null ? 'no value' : fmt(q.z))];
    if (q.z === null) { gd.note = 'That step lands where f has no finite value. The steps are too long: lower the learning rate.'; gd.done = true; return false; }
    gd.path.push(q); gd.note = '';
    if (q.x < surf.x0 || q.x > surf.x1 || q.y < surf.y0 || q.y > surf.y1) { gd.note = 'The point has left the plotted range' + (q.z > p.z ? ' and the height is growing: the steps are too long. Lower the learning rate.' : '. Widen the ranges to follow it.'); gd.done = true; return false; }
    if (q.z > p.z) gd.note = 'The height went up, from ' + fmt(p.z) + ' to ' + fmt(q.z) + ': this step was too long and jumped across the valley.';
    if (gd.path.length > 400) { gd.note = 'Stopped after 400 steps, still moving: progress here is slow.'; gd.done = true; return false; }
    return true;
  }

  /* ---------- one complex variable: |f(z)| as height, arg f(z) as colour ---------- */
  const PHASE = (() => { const s = []; for (let i = 0; i <= 12; i++) s.push([i / 12, 'hsl(' + ((180 + i * 30) % 360) + ', 78%, 52%)']); return s; })();   // a colour wheel: both ends are the same colour, as -pi and pi are the same direction
  const cfmt = (re, im) => fmt(re, 3) + (im < 0 ? ' ' + MINUS + ' ' : ' + ') + fmt(Math.abs(im), 3) + 'i';
  function drawComplex() {
    const info = { mode: 'complex', ok: false };
    const src = $('function-complex').value.trim();
    let code = null, error = '';
    if (!src) error = 'Type a formula in z.';
    else try { code = math.parse(src).compile(); code.evaluate({ z: math.complex(0.4321, 0.1234), ln: math.log }); }
    catch (e) { if (!code || /^Undefined (symbol|function)/.test(String(e.message))) { error = plainError(e, ['z']); code = null; } }
    const rr = readRange('cre-min', 'cre-max', 'range-msg-complex', 'the real range'), ri = rr && readRange('cim-min', 'cim-max', 'range-msg-complex', 'the imaginary range');
    markFormula(error);
    if (error) return stale(info, 'formula');
    if (!rr || !ri) return stale(info, 'range');
    let cap = num($('c-cap'));
    const capNote = $('cap-note');
    if (!(cap > 0)) { capNote.textContent = 'Give the cut-off a number above 0. Using 10.'; cap = 10; }
    if (!hasWebGL()) { showOverlay(NO_WEBGL); info.why = 'no webgl'; last = info; return info; }
    const scope = { z: null, ln: math.log };
    const at = (re, im) => {
      scope.z = math.complex(re, im);
      let w; try { w = code.evaluate(scope); } catch (e) { return null; }
      if (typeof w === 'number') return [w, 0];
      if (w && typeof w.re === 'number' && typeof w.im === 'number') return [w.re, w.im];
      return null;
    };
    const res = [], ims = [], H = [], A = [], T = [], mags = [], args = [];
    for (let i = 0; i <= GRID; i++) { res.push(i === GRID ? rr[1] : rr[0] + i * (rr[1] - rr[0]) / GRID); ims.push(i === GRID ? ri[1] : ri[0] + i * (ri[1] - ri[0]) / GRID); }
    const nudge = 1e-7 * (rr[1] - rr[0]);
    let biggest = null, smallest = null, over = 0, undef = 0, total = 0;
    const poles = [];
    for (let j = 0; j <= GRID; j++) {
      const hr = [], ar = [], tr = [], mr = [], gr = [];
      for (let i = 0; i <= GRID; i++) {
        let w = at(res[i], ims[j]), pole = false;
        if (w && !(Number.isFinite(w[0]) && Number.isFinite(w[1]))) {      // no finite value exactly here: look a hair to the side, then ten times closer
          const w2 = at(res[i] + nudge, ims[j] + nudge), w3 = at(res[i] + nudge / 10, ims[j] + nudge / 10);
          if (w2 && Number.isFinite(w2[0]) && Number.isFinite(w2[1])) { w = w2; pole = !w3 || !(Math.hypot(w3[0], w3[1]) < 5 * Math.hypot(w2[0], w2[1])); if (pole) poles.push([res[i], ims[j]]); }   // still growing: a pole; not growing: a single missing point
        }
        total++;
        if (!w || Number.isNaN(w[0]) || Number.isNaN(w[1])) { undef++; hr.push(null); ar.push(null); mr.push(null); gr.push(null); tr.push('z = ' + cfmt(res[i], ims[j]) + '<br>f(z) has no value here'); continue; }
        const mag = pole ? Infinity : Math.hypot(w[0], w[1]), arg = pole || Number.isFinite(mag) ? Math.atan2(w[1], w[0]) : 0;
        if (mag > cap) over++;
        if (Number.isFinite(mag)) { if (!biggest || mag > biggest.m) biggest = { m: mag, re: res[i], im: ims[j] }; if (!smallest || mag < smallest.m) smallest = { m: mag, re: res[i], im: ims[j] }; }
        hr.push(Math.min(mag, cap)); ar.push(arg); mr.push(mag); gr.push(arg);
        tr.push('z = ' + cfmt(res[i], ims[j]) + '<br>f(z) = ' + (Number.isFinite(mag) ? cfmt(w[0], w[1]) : 'infinite') + '<br>|f(z)| = ' + fmt(mag) + (mag > cap ? ' (drawn at ' + fmt(cap) + ')' : '') + '<br>arg f(z) = ' + fmt(arg, 3));
      }
      H.push(hr); A.push(ar); T.push(tr); mags.push(mr); args.push(gr);
    }
    if (undef === total) { markFormula('f(z) does not give a number anywhere on this grid.'); return stale(info, 'no values'); }
    const c = colours(), pct = 100 * over / total;
    capNote.textContent = over ? '|f(z)| is above ' + fmt(cap) + ' on ' + (pct < 1 ? 'under 1' : Math.round(pct)) + '% of this grid (it ' + (poles.length ? 'has no limit at a pole' : 'reaches ' + fmt(biggest ? biggest.m : Infinity, 3)) + '). Those parts are drawn as a flat top at ' + fmt(cap) + '.' : 'Nothing on this grid is taller than ' + fmt(cap) + ', so nothing is cut off.';
    Object.assign(info, { re: res, im: ims, mags, args, cap, over, biggest, smallest, poles, undefined: undef });
    const data = [{
      type: 'surface', x: res, y: ims, z: H, surfacecolor: A, text: T, cmin: -Math.PI, cmax: Math.PI, colorscale: PHASE,
      colorbar: { thickness: 12, len: 0.6, x: 1, xpad: 4, outlinewidth: 0, tickfont: { color: c.muted }, title: { text: 'arg f(z)', font: { color: c.muted } }, tickvals: [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI], ticktext: [MINUS + 'π', MINUS + 'π/2', '0', 'π/2', 'π'] },
      contours: { x: { highlight: false }, y: { highlight: false }, z: { highlight: false } },
      hovertemplate: '%{text}<extra></extra>',
    }];
    const ax = title => ({ title: { text: title }, color: c.axis, gridcolor: c.axis, zerolinecolor: c.faint, showbackground: false, tickfont: { color: c.muted, size: 11 } });
    const layout = Object.assign(baseLayout(c), {
      margin: { t: 8, r: 0, b: 0, l: 0 }, showlegend: false, uirevision: 'complex',
      scene: { xaxis: ax('real part of z'), yaxis: ax('imaginary part of z'), zaxis: Object.assign(ax('|f(z)|'), { range: [0, (poles.length ? cap : Math.min(cap, biggest ? Math.max(biggest.m, 1e-9) : cap)) * 1.04] }), aspectmode: 'manual', aspectratio: { x: 1, y: 1, z: 0.62 }, camera: { eye: { x: 1.45, y: -1.55, z: 0.95 } } },
    });
    info.ok = true; last = info;
    plot(data, layout);
    const ex = active.complex, lines = [];
    if (smallest) lines.push('smallest |f(z)| on this grid: ' + fmt(smallest.m, 3) + ' at z = ' + cfmt(smallest.re, smallest.im));
    if (poles.length) lines.push('grows without limit at z = ' + poles.slice(0, 3).map(p => cfmt(p[0], p[1])).join(' and z = ') + (poles.length > 3 ? ' and more' : '') + ' (cut off at ' + fmt(cap) + ')');
    else if (biggest) lines.push('largest: ' + fmt(biggest.m, 3) + ' at z = ' + cfmt(biggest.re, biggest.im) + (over ? ' (cut off at ' + fmt(cap) + ')' : ''));
    if (undef) lines.push('f(z) has no value on part of this grid: that part is left open');
    setStory('complex', ex ? ex.title : 'A function of a complex number',
      ex ? ex.body : 'Both z and f(z) are complex numbers, so there are four things to show. Height is <b>|f(z)|</b>, how big the output is. Colour is <b>arg f(z)</b>, the direction it points: red along the positive real axis, cyan along the negative. The surface touches the floor at every <b>zero</b> and shoots up at every <b>pole</b>.', lines);
    return info;
  }

  function redraw() {
    try { if (mode === '2d') draw2d(); else if (mode === '3d') draw3d(); else drawComplex(); }
    catch (e) { last = { mode, ok: false, error: String(e && e.message || e) }; showOverlay('Something went wrong while working this out: ' + last.error + '.'); }
    window.FA.last = last;
  }

  /* ---------- examples: one press sets an experiment up ---------- */
  const off = { 'show-derivative': false, 'show-integral': false, 'show-indefinite-integral': false, 'show-taylor': false };
  const act = (f, lo, hi) => Object.assign({}, off, { 'function-input': f, 'x-min': lo, 'x-max': hi, 'show-derivative': true });
  const slopeLines = (info, fx) => {
    const s = info.slope; if (!s || s.argmax === null) return [];
    const edge = finite(fx.df(info.x1));
    return ['largest slope ' + fmt(s.max) + ' at x = ' + fmt(s.argmax, 3), edge === null ? '' : 'slope at x = ' + fmt(info.x1) + ': ' + fmt(edge), 'ten layers at the largest slope: ' + fmt(s.max) + '^10 = ' + fmt(Math.pow(s.max, 10))];
  };
  const surface = (f, x, y, sx, sy, r) => ({ 'function-3d': f, 'x3d-min': x[0], 'x3d-max': x[1], 'y3d-min': y[0], 'y3d-max': y[1], 'gd-x': sx, 'gd-y': sy, 'gd-rate': Math.log10(r) });
  const plane = (f, cap) => ({ 'function-complex': f, 'cre-min': -3, 'cre-max': 3, 'cim-min': -3, 'cim-max': 3, 'c-cap': cap });
  const EXAMPLES = {
    '2d': [
      { label: 'sigmoid', set: act('1/(1 + exp(-x))', -8, 8), title: 'Sigmoid: the gradient that vanishes', lines: slopeLines,
        body: 'The dashed curve is the slope a <b>sigmoid</b> unit passes back while a network learns. It peaks in the middle and is almost zero a few units away. Stack many layers and those small slopes multiply: the early layers stop learning. That is the <b>vanishing gradient</b>.' },
      { label: 'tanh', set: act('tanh(x)', -5, 5), title: 'Tanh: slope 1 in the middle', lines: slopeLines,
        body: '<b>Tanh</b> is a sigmoid stretched to run from −1 to 1. Its slope reaches 1 in the middle, four times the sigmoid’s, so a signal passes through at full strength there. Far from the middle it is just as flat.' },
      { label: 'relu', set: act('max(0, x)', -3, 3), title: 'ReLU: slope exactly 1', lines: slopeLines,
        body: 'For every positive input the slope of <b>ReLU</b> is exactly 1, however large x gets, so the gradient is passed back undiminished. For negative inputs it is 0 and the unit learns nothing. At x = 0 there is a corner with no single slope: the gap in the dashed line.' },
      { label: 'softplus', set: act('log(1 + exp(x))', -6, 6), title: 'Softplus: a smooth ReLU', lines: slopeLines,
        body: '<b>Softplus</b> rounds off the corner of ReLU. Its slope, the dashed curve, is exactly the sigmoid.' },
      { label: 'gelu', set: act('x * (1 + erf(x / sqrt(2))) / 2', -4, 4), title: 'GELU: the unit inside transformers',
        body: '<b>GELU</b> follows ReLU for large inputs but is smooth, and it dips a little below zero before coming back. So for a stretch its slope is negative: the dashed curve crosses zero where the dip is deepest.' },
      { label: 'bell area', set: Object.assign({}, off, { 'function-input': 'exp(-x^2 / 2) / sqrt(2 * pi)', 'x-min': -4, 'x-max': 4, 'show-integral': true, 'int-min': -1, 'int-max': 1 }), title: 'Area is probability',
        body: 'This bell is the <b>normal density</b>. The chance of landing between a and b is the area under it between them. From −1 to 1, one standard deviation each way, that is about 68%. Try −2 to 2, then −3 to 3.' },
      { label: 'local fit', set: Object.assign({}, off, { 'function-input': 'x^4/4 - x^2 + x/2', 'x-min': -2.6, 'x-max': 2.4, 'show-taylor': true, 'taylor-center': 1.6, 'taylor-order': 2 }), title: 'What an optimiser sees',
        body: 'An optimiser never sees the whole curve, only a polynomial fitted where it stands. Order 1 is the tangent line: <b>gradient descent</b> walks down it. Order 2 is a parabola: <b>Newton’s method</b> jumps to its lowest point. Slide the order, move the centre.' },
    ],
    '3d': [
      { label: 'bowl', set: surface('x^2 + 3*y^2', [-3, 3], [-3, 3], 2.5, 2, 0.1), title: 'A bowl: one lowest point',
        body: 'The simplest <b>loss surface</b>: one lowest point, reached from anywhere. Press <b>step</b> to take one step of gradient descent, or <b>run</b>. The bowl is three times steeper along y, so y settles first.' },
      { label: 'steps too long', set: surface('x^2 + 3*y^2', [-3, 3], [-3, 3], 2.5, 2, 0.35), title: 'The same bowl, steps too long',
        body: 'With the learning rate at 0.35 each step overshoots the valley floor along y and lands higher up the other side. Press <b>run</b>: the height grows instead of falling. Below a rate of 1/3 this bowl is safe.' },
      { label: 'saddle', set: surface('x^2 - y^2', [-2, 2], [-2, 2], 1.8, 0.02, 0.1), title: 'A saddle: flat, but not a lowest point',
        body: 'At the centre the gradient is zero, yet it is not a minimum: the surface rises along x and falls along y. Gradient descent slides in towards the centre, slows to a crawl where the ground is flat, then escapes sideways.' },
      { label: 'ravine', set: surface('(1 - x)^2 + 10*(y - x^2)^2', [-1.5, 2], [-0.5, 3], -1, 2, 0.01), title: 'A ravine: fast across, slow along',
        body: 'A curved valley with steep walls and an almost flat floor. Gradient descent drops to the floor in a few steps, then creeps along it towards the lowest point at (1, 1). Raise the learning rate and it bounces between the walls.' },
      { label: 'ripples', set: surface('sin(sqrt(x^2 + y^2))', [-10, 10], [-10, 10], 4, 3, 0.5), title: 'Ripples: many valleys',
        body: 'Rings of valleys around the centre. Gradient descent rolls into the nearest one and stays: where it ends depends on where it starts. Click the surface to start somewhere else.' },
    ],
    complex: [
      { label: 'two zeros', set: plane('z^2 - 1', 10), title: 'Two zeros',
        body: 'f(z) = z² − 1 is zero at z = 1 and z = −1: the two places where the surface touches the floor. Walk once around either zero and the colour runs once around the wheel.' },
      { label: 'a pole', set: plane('1/z', 10), title: 'A pole',
        body: 'f(z) = 1/z grows without limit as z nears 0: a <b>pole</b>. The spike is cut off at the height on the right. Around a pole the colours run the opposite way round to a zero.' },
      { label: 'zeros and poles', set: plane('(z^2 - 1) / (z^2 + 1)', 6), title: 'Two zeros and two poles',
        body: 'Zeros at 1 and −1 on the real axis, poles at i and −i on the imaginary axis. Zeros are dimples, poles are towers.' },
      { label: 'exp', set: plane('exp(z)', 10), title: 'The exponential',
        body: '|exp(z)| depends only on the real part of z, so the height is a ramp. The colour depends only on the imaginary part, so it runs in stripes. There are no zeros and no poles.' },
      { label: 'sin', set: plane('sin(z)', 10), title: 'The sine, off the real axis',
        body: 'On the real axis sin(z) stays between −1 and 1 and is zero at multiples of π. Away from the real axis it grows like an exponential.' },
    ],
  };
  const tries = $('tries');
  Object.keys(EXAMPLES).forEach(m => EXAMPLES[m].forEach(ex => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = ex.label; b.dataset.mode = m; b.setAttribute('aria-pressed', 'false'); b.hidden = m !== mode;
    b.addEventListener('click', () => {
      Object.keys(ex.set).forEach(id => { const el = $(id), v = ex.set[id]; if (el.type === 'checkbox') el.checked = v; else el.value = String(v); });
      active[m] = ex; gdReset(); syncPanels(); redraw();
    });
    ex.button = b; tries.appendChild(b);
  }));

  /* ---------- wiring ---------- */
  function syncPanels() {
    $('integral-controls').hidden = !($('show-integral').checked || $('show-indefinite-integral').checked);
    $('taylor-controls').hidden = !$('show-taylor').checked;
    $('taylor-order-val').textContent = $('taylor-order').value;
    $('gd-rate-val').textContent = fmt(rate(), 5);
    document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    document.querySelectorAll('.fa-formula').forEach(l => { l.hidden = l.dataset.mode !== mode; });
    ['2d', '3d', 'complex'].forEach(m => { $('controls-' + m).hidden = m !== mode; });
    tries.querySelectorAll('button').forEach(b => { b.hidden = b.dataset.mode !== mode; });
    Object.keys(EXAMPLES).forEach(m => EXAMPLES[m].forEach(ex => ex.button.setAttribute('aria-pressed', String(active[m] === ex))));
    $('plot-hint').textContent = HINT[mode];
  }
  document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => { gdStop(); mode = b.dataset.mode; setMsg(formulaMsg, ''); syncPanels(); redraw(); }));
  // typing a formula of your own ends the example
  Object.keys(formulaInput).forEach(m => formulaInput[m].addEventListener('input', () => { active[m] = null; syncPanels(); redraw(); }));
  ['x-min', 'x-max', 'int-min', 'int-max', 'taylor-center', 'x3d-min', 'x3d-max', 'y3d-min', 'y3d-max', 'gd-x', 'gd-y', 'cre-min', 'cre-max', 'cim-min', 'cim-max', 'c-cap'].forEach(id => $(id).addEventListener('input', redraw));
  ['show-derivative', 'show-integral', 'show-indefinite-integral', 'show-taylor'].forEach(id => $(id).addEventListener('change', () => { syncPanels(); redraw(); }));
  $('taylor-order').addEventListener('input', () => { syncPanels(); redraw(); });
  $('gd-rate').addEventListener('input', () => { syncPanels(); if (last.gd) last.gd.rate = rate(); });
  $('gd-step').addEventListener('click', () => { gdStop(); if (gd.done) { gd.key = ''; } else gdStep(); redraw(); });
  $('gd-run').addEventListener('click', () => {
    if (gd.timer) { gdStop(); return; }
    if (gd.done) { gd.key = ''; redraw(); }
    $('gd-run').textContent = 'pause';
    gd.timer = setInterval(() => { const more = gdStep(); if (!more) gdStop(); redraw(); }, 60);
  });
  $('gd-reset').addEventListener('click', () => { gdReset(); redraw(); });
  function onPlotClick(ev) {
    if (mode !== '3d' || !ev || !ev.points || !ev.points.length) return;
    const p = ev.points[0];
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return;
    $('gd-x').value = String(+p.x.toFixed(3)); $('gd-y').value = String(+p.y.toFixed(3));
    gdReset(); redraw();
  }
  // the plot's colours are read from the theme, so draw again when the theme flips
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('pagehide', gdStop);

  window.FA = { last, fmt, redraw };
  syncPanels();
  redraw();
})();
