/* Operators as matrices: drawing.
   The equation is built from ordinary elements, not painted on a canvas: every number is real text in
   the design system's inks, so it follows the theme switch, stays sharp at any size and can be read
   by a test. Three things live here: the stepping equation, the small picture of a point on a plane,
   and the static equation in letters used by the idea panel. */
(function (root) {
  'use strict';

  const E = root.OperatorEngine;

  function el(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined && html !== null) n.innerHTML = html;
    return n;
  }

  /** Build matrix x vector (+ constant) = result out of elements. Cells hold HTML strings. */
  function buildEquation(spec) {
    const eq = el('div', 'mx-eq');
    const cells = { matrix: [], vector: [], constant: [], result: [] };

    const part = function (name, caption) {
      const p = el('div', 'mx-part');
      p.dataset.part = name;
      p.appendChild(el('div', 'mx-cap', caption));
      const row = el('div', 'mx-body');
      const br = el('div', 'mx-br');
      const grid = el('div', 'mx-grid');
      br.appendChild(grid); row.appendChild(br); p.appendChild(row);
      return { root: p, row: row, grid: grid };
    };
    const column = function (name, caption, values, labels, split) {
      const p = part(name, caption);
      p.grid.style.gridTemplateColumns = 'auto';
      values.forEach(function (v, i) {
        const c = el('span', 'mx-cell', v);
        c.dataset.r = i;
        if (split !== null && split !== undefined && i === split) c.classList.add('has-rule-top');
        p.grid.appendChild(c);
        cells[name].push(c);
      });
      if (labels) {
        const lab = el('div', 'mx-labels');
        labels.forEach(function (t, i) {
          const s = el('span', 'mx-label', t);
          if (String(t).replace(/<[^>]+>/g, '').length > 7) s.classList.add('is-long');
          if (split !== null && split !== undefined && i === split) s.classList.add('has-rule-top');
          lab.appendChild(s);
        });
        p.row.appendChild(lab);
      }
      return p.root;
    };

    // the matrix
    const rows = spec.matrix.length, cols = spec.matrix[0].length;
    const mp = part('matrix', spec.captions === false ? '' : 'matrix <span>' + rows + ' × ' + cols + '</span>');
    mp.grid.style.gridTemplateColumns = 'repeat(' + cols + ', auto)';
    for (let r = 0; r < rows; r++) {
      cells.matrix.push([]);
      for (let c = 0; c < cols; c++) {
        const cell = el('span', 'mx-cell', spec.matrix[r][c]);
        cell.dataset.r = r; cell.dataset.c = c;
        if (spec.colSplit !== null && spec.colSplit !== undefined && c === spec.colSplit) cell.classList.add('has-rule-left');
        if (spec.vecSplit !== null && spec.vecSplit !== undefined && r === spec.vecSplit) cell.classList.add('has-rule-top');
        mp.grid.appendChild(cell);
        cells.matrix[r].push(cell);
      }
    }
    eq.appendChild(mp.root);
    eq.appendChild(el('div', 'mx-op', '×'));
    eq.appendChild(column('vector', spec.captions === false ? '' : 'vector', spec.vector, spec.vectorLabels, spec.vecSplit));
    if (spec.constant) {
      eq.appendChild(el('div', 'mx-op', '+'));
      eq.appendChild(column('constant', spec.captions === false ? '' : 'constant', spec.constant, null, null));
    }
    eq.appendChild(el('div', 'mx-op', '='));
    const sameShape = spec.result.length === spec.vector.length;
    eq.appendChild(column('result', spec.captions === false ? '' : 'result', spec.result, spec.resultLabels, sameShape ? spec.vecSplit : null));
    return { root: eq, cells: cells };
  }

  // ---------------------------------------------------------------- the stepping equation

  class MatrixVisualizer {
    /** host: the element that holds the equation. box: the element whose size the equation must fit. */
    constructor(host, box) {
      this.host = host;
      this.box = box;
      this.model = null;
      this.step = 0;
      this.built = null;
      this.onFit = null;
      const self = this;
      let pending = 0;
      this.observer = new ResizeObserver(function () {
        cancelAnimationFrame(pending);
        pending = requestAnimationFrame(function () { self.fit(); });
      });
      this.observer.observe(box);
    }

    /** Show a new model. The step is kept when the walk-through has the same length, so that editing a number updates the row you are looking at. */
    setData(model, keepStep) {
      const sameWalk = this.model && E.stepsOf(this.model) === E.stepsOf(model) && !!this.model.blocked === !!model.blocked;
      this.model = model;
      this.step = keepStep && sameWalk ? Math.min(this.step, E.stepsOf(model)) : 0;
      const f = function (v) { return E.fmt(v); };
      this.built = buildEquation({
        matrix: model.matrix.map(function (row) { return row.map(f); }),
        vector: model.vector.map(f), vectorLabels: model.vectorLabels,
        constant: model.constant ? model.constant.map(f) : null,
        result: model.result.map(f), resultLabels: model.resultLabels,
        colSplit: model.colSplit, vecSplit: model.vecSplit,
      });
      this.host.innerHTML = '';
      this.host.appendChild(this.built.root);
      this.host.classList.toggle('is-bits', model.field === 'GF2');
      this.fit();
      this.paint();
      return E.stepsOf(model);
    }

    current() { return E.describe(this.model, this.step); }

    /** Light the active row, show as much of the result as has been worked out. */
    paint() {
      const m = this.model, b = this.built;
      if (!m || !b) return;
      const d = this.current();
      const f = function (v) { return E.fmt(v); };
      for (let r = 0; r < m.matrix.length; r++) {
        for (let c = 0; c < m.matrix[r].length; c++) {
          const cell = b.cells.matrix[r][c];
          cell.classList.toggle('is-zero', m.matrix[r][c] === 0);
          cell.classList.toggle('is-on', r === d.activeRow);
        }
      }
      m.vector.forEach(function (v, j) {
        const cell = b.cells.vector[j];
        const missing = Number.isNaN(v);
        cell.textContent = !d.vectorShown ? '?' : missing ? 'not defined' : f(v);
        cell.classList.toggle('is-pending', !d.vectorShown);
        cell.classList.toggle('is-bad', d.vectorShown && missing);
        cell.classList.toggle('is-zero', d.vectorShown && v === 0);
        cell.classList.toggle('is-used', d.activeRow >= 0 && m.matrix[d.activeRow][j] !== 0);
      });
      if (m.constant) m.constant.forEach(function (v, i) {
        const cell = b.cells.constant[i];
        cell.classList.toggle('is-zero', v === 0);
        cell.classList.toggle('is-used', i === d.activeRow);
      });
      m.result.forEach(function (v, i) {
        const cell = b.cells.result[i];
        const known = i < d.revealed;
        cell.textContent = known ? f(v) : '?';
        cell.classList.toggle('is-pending', !known);
        cell.classList.toggle('is-zero', known && v === 0);
        cell.classList.toggle('is-on', i === d.activeRow);
      });
      b.root.classList.toggle('is-done', d.done && !m.blocked);
      b.root.classList.toggle('is-blocked', !!m.blocked && d.step >= 1);
      // revealed result entries can be wider than the pending marks they replace: size the equation again
      this.fit();
    }

    /** Choose the largest cell size at which the whole equation fits its box. */
    fit() {
      if (!this.built) return;
      const eq = this.built.root, box = this.box;
      const cs = getComputedStyle(box);
      const free = cs.overflowY === 'visible' || box.dataset.fit === 'width';   // the box grows with its content: only the width limits
      const W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (this.reserve ? this.reserve() : 0);
      const H = free ? Infinity : box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const MIN = 12, MAX = 46;
      eq.classList.remove('no-long-labels');
      const attempt = function () {
        let cell = MAX;
        for (let k = 0; k < 8; k++) {
          eq.style.setProperty('--cell', cell + 'px');
          const w = Math.max(eq.offsetWidth, eq.scrollWidth), h = Math.max(eq.offsetHeight, eq.scrollHeight);
          if ((w <= W && h <= H) || cell <= MIN) break;
          let next = Math.floor(cell * Math.min(W / w, H / h));
          if (next >= cell) next = cell - 1;
          cell = Math.max(MIN, next);
        }
        return Math.max(eq.offsetWidth, eq.scrollWidth) <= W && Math.max(eq.offsetHeight, eq.scrollHeight) <= H;
      };
      let fits = attempt();
      if (!fits && eq.querySelector('.mx-label.is-long')) { eq.classList.add('no-long-labels'); fits = attempt(); }
      box.classList.toggle('is-scrolling', !fits);
      if (this.onFit) this.onFit(fits);
    }

    setStep(s) { this.step = Math.max(0, Math.min(s, this.getTotalSteps())); this.paint(); return this.step; }
    nextStep() { return this.setStep(this.step + 1); }
    prevStep() { return this.setStep(this.step - 1); }
    reset() { return this.setStep(0); }
    getStep() { return this.step; }
    getTotalSteps() { return this.model ? E.stepsOf(this.model) : 0; }
  }

  // ---------------------------------------------------------------- the equation in letters (idea panel)

  function renderSymbolic(host, s) {
    host.innerHTML = '';
    if (!s) return;
    if (s.pre) host.appendChild(el('p', 'mx-side-note', s.pre));
    const b = buildEquation({ matrix: s.matrix, vector: s.vector, constant: s.constant || null, result: s.result, colSplit: s.colSplit, vecSplit: s.vecSplit, captions: false });
    b.root.classList.add('is-mini');
    host.appendChild(b.root);
    if (s.post) host.appendChild(el('p', 'mx-side-note', s.post));
    if (s.note) host.appendChild(el('p', 'mx-side-note is-faint', s.note));
  }

  // ---------------------------------------------------------------- a point on a plane

  const NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  let clipCount = 0;

  /** Where the point was (open dot, drag it) and where the matrix sent it (gold dot). y points up. */
  class PlanePicture {
    constructor(host, onMove) {
      this.host = host;
      this.onMove = onMove;
      this.pic = null;
      this.R = 5;
      this.dragging = false;
      this.S = 240; this.C = 120; this.L = 100;   // size, centre, half-length of an axis in drawing units
      host.innerHTML = '';
      this.svg = svg('svg', { viewBox: '0 0 240 240', class: 'pl-svg', role: 'img' });
      this.legend = el('div', 'pl-legend');
      host.appendChild(this.svg);
      host.appendChild(this.legend);
      const self = this;
      const at = function (e) {
        const r = self.svg.getBoundingClientRect();
        const ux = (e.clientX - r.left) / r.width * self.S, uy = (e.clientY - r.top) / r.height * self.S;
        const snap = self.tick() / 10;
        const fix = function (v) { return +(Math.round(v / snap) * snap).toFixed(6) + 0; };
        return { x: fix((ux - self.C) / self.L * self.R), y: fix((self.C - uy) / self.L * self.R) };
      };
      this.svg.addEventListener('pointerdown', function (e) {
        if (!self.pic) return;
        self.dragging = true;
        self.svg.setPointerCapture(e.pointerId);
        self.onMove(at(e), self.pic);
        e.preventDefault();
      });
      this.svg.addEventListener('pointermove', function (e) { if (self.dragging) self.onMove(at(e), self.pic); });
      const stop = function () { if (!self.dragging) return; self.dragging = false; self.set(self.pic); };
      this.svg.addEventListener('pointerup', stop);
      this.svg.addEventListener('pointercancel', stop);
    }

    /** A round number a little beyond the farthest thing to draw. Frozen while a drag is in progress. */
    range(pic) {
      let far = 1;
      [pic.from, pic.to].forEach(function (p) { far = Math.max(far, Math.abs(p[0]), Math.abs(p[1])); });
      if (pic.mode === 'line') far = Math.max(far, Math.abs(pic.intercept));
      if (!Number.isFinite(far)) return 10;
      const v = far * 1.2, k = Math.pow(10, Math.floor(Math.log10(v))), base = v / k;
      const nice = [1, 1.5, 2, 3, 4, 5, 6, 8, 10];
      for (let i = 0; i < nice.length; i++) if (nice[i] >= base - 1e-9) return nice[i] * k;
      return 10 * k;
    }

    /** Spacing of the grid lines: 1, 2 or 5 times a power of ten, about five to a side. */
    tick() {
      const raw = this.R / 5, k = Math.pow(10, Math.floor(Math.log10(raw))), b = raw / k;
      return (b <= 1 ? 1 : b <= 2 ? 2 : b <= 5 ? 5 : 10) * k;
    }

    px(x) { return this.C + x / this.R * this.L; }
    py(y) { return this.C - y / this.R * this.L; }

    set(pic) {
      this.pic = pic;
      this.host.hidden = !pic;
      if (!pic) return;
      if (!this.dragging) this.R = this.range(pic);
      this.draw();
    }

    draw() {
      const s = this.svg, pic = this.pic, self = this;
      while (s.firstChild) s.removeChild(s.firstChild);
      const lo = this.C - this.L - 14, size = 2 * (this.L + 14);
      const id = 'pl-clip-' + (++clipCount);
      const clip = svg('clipPath', { id: id });
      clip.appendChild(svg('rect', { x: lo, y: lo, width: size, height: size }));
      const defs = svg('defs', {}); defs.appendChild(clip); s.appendChild(defs);
      s.appendChild(svg('rect', { x: lo, y: lo, width: size, height: size, rx: 4, class: 'pl-bg' }));
      const g = svg('g', { 'clip-path': 'url(#' + id + ')' });
      s.appendChild(g);
      const line = function (x1, y1, x2, y2, cls) { const n = svg('line', { x1: self.px(x1), y1: self.py(y1), x2: self.px(x2), y2: self.py(y2), class: cls }); g.appendChild(n); return n; };
      const R = this.R, t = this.tick(), edge = R * 1.14;
      for (let k = Math.ceil(-edge / t); k * t <= edge; k++) {
        if (k === 0) continue;
        line(k * t, -edge, k * t, edge, 'pl-grid');
        line(-edge, k * t, edge, k * t, 'pl-grid');
      }
      line(-edge, 0, edge, 0, 'pl-axis');
      line(0, -edge, 0, edge, 'pl-axis');
      const text = function (x, y, str, anchor) { const n = svg('text', { x: x, y: y, class: 'pl-text', 'text-anchor': anchor || 'middle' }); n.textContent = str; s.appendChild(n); };
      const last = Math.floor(R / t) * t;
      text(this.px(last), this.py(0) + 13, E.fmt(last));
      text(this.px(-last), this.py(0) + 13, E.fmt(-last));
      text(this.px(0) - 5, this.py(last) + 4, E.fmt(last), 'end');
      text(this.px(0) - 5, this.py(-last) + 4, E.fmt(-last), 'end');
      text(this.C + this.L + 8, this.py(0) - 5, 'x', 'end');
      text(this.px(0) + 6, this.C - this.L - 4, 'y', 'start');

      const a = pic.from, b = pic.to;
      if (pic.mode === 'line') {
        line(-edge, pic.slope * -edge + pic.intercept, edge, pic.slope * edge + pic.intercept, 'pl-curve');
        line(a[0], a[1], b[0], b[1], 'pl-drop');
        line(0, b[1], b[0], b[1], 'pl-drop');
      } else if (pic.mode === 'turn') {
        line(0, 0, a[0], a[1], 'pl-spoke');
        line(0, 0, b[0], b[1], 'pl-spoke is-after');
        const r = Math.hypot(a[0], a[1]);
        if (r > 0 && pic.angle !== 0) {
          const a0 = Math.atan2(a[1], a[0]), sweep = pic.angle * Math.PI / 180;
          const n = Math.min(720, Math.max(8, Math.ceil(Math.abs(pic.angle) / 3)));
          let dpath = '';
          for (let i = 0; i <= n; i++) {
            const ang = a0 + sweep * i / n;
            dpath += (i ? ' L' : 'M') + this.px(r * Math.cos(ang)).toFixed(2) + ' ' + this.py(r * Math.sin(ang)).toFixed(2);
          }
          g.appendChild(svg('path', { d: dpath, class: 'pl-arc' }));
        }
      } else {
        line(a[0], a[1], b[0], b[1], 'pl-move');
      }
      // an arrowhead where the point arrives (not for the line graph, where the dot sits on the line)
      if (pic.mode !== 'line') {
        let dx, dy;
        if (pic.mode === 'turn') { const sgn = pic.angle >= 0 ? 1 : -1; dx = -b[1] * sgn; dy = b[0] * sgn; } else { dx = b[0] - a[0]; dy = b[1] - a[1]; }
        const len = Math.hypot(dx, dy);
        if (len > 0 && (a[0] !== b[0] || a[1] !== b[1])) {
          const ux = dx / len, uy = -dy / len;   // drawing units: y runs down
          const tipx = this.px(b[0]) - ux * 7, tipy = this.py(b[1]) - uy * 7;
          const bx = tipx - ux * 9, by = tipy - uy * 9;
          g.appendChild(svg('path', { d: 'M' + tipx + ' ' + tipy + ' L' + (bx - uy * 4.5) + ' ' + (by + ux * 4.5) + ' L' + (bx + uy * 4.5) + ' ' + (by - ux * 4.5) + ' Z', class: 'pl-head' }));
        }
      }
      g.appendChild(svg('circle', { cx: this.px(a[0]), cy: this.py(a[1]), r: 6.5, class: 'pl-from' }));
      g.appendChild(svg('circle', { cx: this.px(b[0]), cy: this.py(b[1]), r: 5.5, class: 'pl-to' }));

      const one = pic.axis === 'x';
      const name = function (p) { return one && pic.mode !== 'line' ? E.fmt(p[0]) : '(' + E.fmt(p[0]) + ', ' + E.fmt(p[1]) + ')'; };
      const before = pic.mode === 'line' ? 'x = ' + E.fmt(a[0]) : name(a);
      s.setAttribute('aria-label', 'The input ' + before + ' and where the matrix sends it, ' + name(b) + '.');
      this.legend.innerHTML = '<span><i class="pl-key is-from"></i>in: <b>' + before + '</b></span><span><i class="pl-key is-to"></i>out: <b>' + name(b) + '</b></span>';
    }
  }

  root.MatrixVisualizer = MatrixVisualizer;
  root.PlanePicture = PlanePicture;
  root.renderSymbolic = renderSymbolic;
})(window);
