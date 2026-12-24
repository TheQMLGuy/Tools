/* Operators as matrices: the page.
   Picks an operator, reads the inputs, asks the engine for the matrix product and walks through it.
   The address remembers the choice: index.html#bitwise/xor opens on XOR. */
(function () {
  'use strict';

  const E = window.OperatorEngine;
  const $ = function (id) { return document.getElementById(id); };
  const el = function (tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html !== undefined) n.innerHTML = html;
    return n;
  };

  const KIND = {
    linear: { text: 'linear', not: false },
    affine: { text: 'affine: linear plus a constant', not: false },
    nonlinear: { text: 'not linear', not: true },
  };
  const FIELD = { R: 'real numbers', GF2: 'bits, added mod 2' };

  class App {
    constructor() {
      this.catId = null;
      this.op = null;
      this.width = 8;
      this.speed = 1.5;
      this.values = {};
      this.model = null;
      this.timer = null;
      this.expanded = false;

      this.viz = new window.MatrixVisualizer($('equationDisplay'), $('stageBox'));
      this.viz.onFit = function (fits) { $('scrollHint').hidden = fits; };
      this.plane = new window.PlanePicture($('picture'), this.movePoint.bind(this));
      this.narrow = window.matchMedia('(max-width: 1020px)');

      this.buildTabs();
      this.bind();
      this.syncLayout();
      const start = this.fromHash() || { cat: 'arithmetic', op: 'addition' };
      this.selectCategory(start.cat, start.op);
    }

    // ---------------------------------------------------------------- wiring

    bind() {
      const self = this;
      $('nextStepBtn').addEventListener('click', function () { self.stop(); self.go(1); });
      $('backBtn').addEventListener('click', function () { self.stop(); self.go(-1); });
      $('resetBtn').addEventListener('click', function () { self.reset(); });
      $('playBtn').addEventListener('click', function () { self.toggleRun(); });
      $('fullscreenBtn').addEventListener('click', function () { self.toggleExpand(); });
      $('speedSlider').addEventListener('input', function (e) { self.setSpeed(parseFloat(e.target.value)); });
      $('bitWidthSelect').addEventListener('change', function (e) {
        self.width = parseInt(e.target.value, 10);
        self.stop();
        self.buildBitToggles();
        self.update(false);
      });
      const onLayout = function () { self.syncLayout(); self.viz.fit(); };
      if (this.narrow.addEventListener) this.narrow.addEventListener('change', onLayout); else this.narrow.addListener(onLayout);
      window.addEventListener('hashchange', function () {
        const h = self.fromHash();
        if (h && (h.cat !== self.catId || h.op !== self.op.id)) self.selectCategory(h.cat, h.op);
      });

      // Keys work anywhere except while typing in a field. A focused button keeps its own space and enter.
      document.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const t = e.target, tag = t && t.tagName;
        const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (t && t.isContentEditable);
        if (e.key === 'Escape') { if (self.expanded) { self.toggleExpand(); e.preventDefault(); } return; }
        if (typing) return;
        const onButton = tag === 'BUTTON' || tag === 'A';
        if (e.key === ' ' || e.key === 'Spacebar') { if (onButton) return; e.preventDefault(); self.toggleRun(); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); self.stop(); self.go(1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); self.stop(); self.go(-1); }
        else if (e.key === 'r' || e.key === 'R') { self.reset(); }
      });
    }

    /** On a narrow screen the equation box grows with its content, so only its width limits the cell size. */
    syncLayout() { $('stageBox').dataset.fit = this.narrow.matches ? 'width' : 'both'; }

    fromHash() {
      const m = /^#([a-z_0-9]+)\/([a-z_0-9]+)$/.exec(window.location.hash || '');
      return m && E.getOperator(m[1], m[2]) ? { cat: m[1], op: m[2] } : null;
    }

    // ---------------------------------------------------------------- choosing

    buildTabs() {
      const host = $('categoryTabs'), self = this;
      host.innerHTML = '';
      Object.values(E.OPERATORS).forEach(function (cat) {
        const b = el('button', 'category-card om-tab', cat.name);
        b.type = 'button';
        b.dataset.category = cat.id;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () { self.selectCategory(cat.id); });
        host.appendChild(b);
      });
    }

    selectCategory(catId, opId) {
      const cat = E.getCategory(catId);
      if (!cat) return;
      this.catId = catId;
      $('categoryTabs').querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.category === catId)); });
      $('categoryBlurb').textContent = cat.blurb;
      const host = $('operatorList'), self = this;
      host.innerHTML = '';
      Object.values(cat.operators).forEach(function (op) {
        const b = el('button', 'operator-item',
          '<span class="operator-symbol" aria-hidden="true"></span><span class="operator-info"><span class="operator-name"></span><span class="operator-formula"></span></span>');
        b.type = 'button';
        b.dataset.id = op.id;
        b.querySelector('.operator-symbol').textContent = op.symbol;
        b.querySelector('.operator-name').textContent = op.name;
        b.querySelector('.operator-formula').textContent = op.formula;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', function () { self.selectOperator(op.id); });
        host.appendChild(b);
      });
      this.selectOperator(opId && cat.operators[opId] ? opId : Object.keys(cat.operators)[0]);
    }

    selectOperator(opId) {
      const op = E.getOperator(this.catId, opId);
      if (!op) return;
      this.stop();
      this.op = op;
      $('operatorList').querySelectorAll('.operator-item').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.id === opId)); });

      $('vizTitle').textContent = op.name;
      $('vizFormula').textContent = op.formula;
      const kind = KIND[op.kind];
      $('kindBadges').innerHTML =
        '<span class="om-badge is-kind' + (kind.not ? ' is-not' : '') + '">' + kind.text + '</span>' +
        '<span class="om-badge">' + op.how + '</span>' +
        '<span class="om-badge">' + FIELD[op.field] + '</span>';

      const idea = $('theoryContent');
      idea.innerHTML = '<h2 class="om-idea-title"></h2><p></p><div class="om-symbolic"></div>';
      idea.querySelector('h2').textContent = op.idea.title;
      idea.querySelector('p').innerHTML = op.idea.html;
      window.renderSymbolic(idea.querySelector('.om-symbolic'), op.idea.symbolic);

      $('widthField').hidden = !op.usesWidth;
      this.buildInputs();
      this.buildTries();
      this.update(false);

      const hash = '#' + this.catId + '/' + op.id;
      if (window.location.hash !== hash) {
        try { history.replaceState(null, '', hash); } catch (e) { /* a file: page cannot rewrite its address; the tool works without it */ }
      }
    }

    // ---------------------------------------------------------------- inputs

    buildInputs() {
      const host = $('inputParams'), self = this, op = this.op;
      host.innerHTML = '';
      this.values = {};
      op.inputs.forEach(function (inp) {
        self.values[inp.name] = inp.value;
        const wide = inp.type === 'word' || inp.type === 'bit' || op.inputs.length === 1 || op.inputs.length === 3 && inp === op.inputs[2];
        const f = el('div', 'lab-field om-field' + (wide ? ' is-wide' : ''));
        const label = el('label', 'lab-field-head');
        label.htmlFor = 'input-' + inp.name;
        label.textContent = inp.label;
        const input = el('input', 'lab-input is-mono');
        input.type = 'number';
        input.id = 'input-' + inp.name;
        input.step = inp.type === 'real' ? 'any' : '1';
        input.inputMode = inp.type === 'real' ? 'decimal' : 'numeric';
        input.autocomplete = 'off';
        input.value = String(inp.value);
        input.addEventListener('input', function () { self.onInput(); });
        f.appendChild(label);
        f.appendChild(input);
        if (inp.type === 'word' || inp.type === 'bit') {
          const bits = el('div', 'om-bits');
          bits.id = 'bits-' + inp.name;
          bits.setAttribute('role', 'group');
          bits.setAttribute('aria-label', 'The bits of ' + inp.name + ', highest first. Press one to flip it.');
          f.appendChild(bits);
        }
        host.appendChild(f);
      });
      this.buildBitToggles();
    }

    /** One small button per bit, highest bit first, in groups of four. Pressing one flips that bit of the number. */
    buildBitToggles() {
      const self = this, w = this.width;
      this.op.inputs.forEach(function (inp) {
        const input = $('input-' + inp.name);
        if (inp.type === 'word') { input.min = '0'; input.max = String(Math.pow(2, w) - 1); }
        if (inp.type === 'shift') { input.min = '0'; input.max = String(w); }
        if (inp.type === 'bit') { input.min = '0'; input.max = '1'; }
        const host = $('bits-' + inp.name);
        if (!host) return;
        host.innerHTML = '';
        const n = inp.type === 'bit' ? 1 : w;
        let group = null;
        for (let i = n - 1; i >= 0; i--) {
          if (!group || (i + 1) % 4 === 0) { group = el('span', 'om-bits-group'); host.appendChild(group); }
          const b = el('button', 'om-bit', '0');
          b.type = 'button';
          b.dataset.bit = i;
          b.title = n === 1 ? 'Flip the bit' : 'Bit ' + i + ', worth ' + Math.pow(2, i) + '. Press to flip it.';
          b.setAttribute('aria-label', n === 1 ? 'the bit' : 'bit ' + i);
          b.addEventListener('click', function () {
            const now = self.coerced(inp);
            const flipped = Math.floor(now / Math.pow(2, i)) % 2 ? now - Math.pow(2, i) : now + Math.pow(2, i);
            self.setInput(inp.name, flipped);
            self.onInput();
          });
          group.appendChild(b);
        }
        if (n > 1) host.appendChild(el('span', 'om-bits-hint', 'bit ' + (n - 1) + ' on the left, bit 0 on the right: press a bit to flip it'));
      });
    }

    /** The whole number an input stands for after it has been fitted to the width. */
    coerced(inp) {
      const v = this.values[inp.name];
      if (inp.type === 'word') return E.toWord(v, this.width, inp.name).value;
      if (inp.type === 'bit') return E.toBit(v, inp.name).value;
      return v;
    }

    setInput(name, value) {
      const input = $('input-' + name);
      if (input) input.value = String(value);
    }

    /** Read every field. A field that is empty or not a number keeps its last good value and says so. */
    onInput() {
      const self = this;
      this.badFields = [];
      this.op.inputs.forEach(function (inp) {
        const input = $('input-' + inp.name);
        const raw = input.value.trim();
        const v = raw === '' ? NaN : Number(raw);
        if (Number.isFinite(v)) {
          self.values[inp.name] = v;
          input.removeAttribute('aria-invalid');
        } else {
          input.setAttribute('aria-invalid', 'true');
          self.badFields.push(inp.name + ' is not a number yet: still using ' + E.fmt(self.values[inp.name]) + '.');
        }
      });
      this.update(true);
    }

    buildTries() {
      const host = $('tries'), self = this;
      host.innerHTML = '';
      (this.op.tries || []).forEach(function (t) {
        const item = el('div', 'lab-try-item');
        const h = el('h3'); h.textContent = t.title;
        const p = el('p'); p.textContent = t.text;
        const b = el('button', 'q-btn q-btn-plain q-btn-s', 'show me');
        b.type = 'button';
        b.setAttribute('aria-label', 'Show me: ' + t.title);
        b.addEventListener('click', function () { self.applyTry(t); });
        item.appendChild(h); item.appendChild(b); item.appendChild(p);
        host.appendChild(item);
      });
    }

    /** Set an experiment up and run it. 'ones' means every bit set; 'width' means the number of bits. */
    applyTry(t) {
      const w = this.width;
      this.stop();
      for (const name in t.set) {
        let v = t.set[name];
        if (v === 'ones') v = Math.pow(2, w) - 1;
        if (v === 'width') v = w;
        this.setInput(name, v);
      }
      this.onInput();
      this.viz.reset();
      this.afterStep();
      this.run();
    }

    movePoint(at, pic) {
      this.stop();
      this.setInput('x', at.x);
      if (pic.axis !== 'x') this.setInput('y', at.y);
      this.onInput();
    }

    // ---------------------------------------------------------------- compute and show

    update(keepStep) {
      const op = this.op, w = this.width;
      const m = this.model = op.build(this.values, w);
      this.viz.setData(m, keepStep);

      // the bit buttons follow the numbers
      const self = this;
      op.inputs.forEach(function (inp) {
        const host = $('bits-' + inp.name);
        if (!host) return;
        const now = self.coerced(inp);
        host.querySelectorAll('.om-bit').forEach(function (b) {
          const on = Math.floor(now / Math.pow(2, +b.dataset.bit)) % 2 === 1;
          b.textContent = on ? '1' : '0';
          b.setAttribute('aria-pressed', String(on));
        });
      });

      const notes = (this.badFields || []).concat(m.notes);
      $('inputNotes').innerHTML = '';
      notes.forEach(function (n) { const p = el('p'); p.textContent = n; $('inputNotes').appendChild(p); });

      const res = $('resultDisplay');
      res.classList.toggle('is-plain', !!m.answer.plain);
      res.innerHTML = '<div class="om-result-main"></div>' + (m.answer.sub ? '<div class="om-result-sub"></div>' : '');
      res.querySelector('.om-result-main').textContent = m.answer.main;
      if (m.answer.sub) res.querySelector('.om-result-sub').textContent = m.answer.sub;

      this.plane.set(m.picture || null);
      $('pictureHint').hidden = !m.picture;
      this.renderLinearity();
      this.afterStep();
    }

    renderLinearity() {
      const op = this.op, t = E.linearityTest(op, this.values, this.width), host = $('linearity');
      const bits = op.field === 'GF2';
      let html = '<p>A map f is <b>linear</b> when f(u ' + (bits ? '⊕' : '+') + ' v) = f(u) ' + (bits ? '⊕' : '+') + ' f(v) for every u and v' +
        (bits ? ', where ⊕ adds bits mod 2' : '') + '. Here ' + (t ? t.names : 'u is the input') + '.</p>';
      if (!t) {
        host.innerHTML = html + '<p class="om-verdict">The numbers on screen give no value to test.</p>';
        return;
      }
      const s = t.show, p = ' ' + t.plus + ' ';
      const arg = function (x) { const str = s(x); return str.charAt(0) === '(' ? str : '(' + str + ')'; };
      html += '<pre class="lab-math">' +
        'u = ' + s(t.u) + '   f(u) = ' + s(t.fu) + '\n' +
        'v = ' + s(t.v) + '   f(v) = ' + s(t.fv) + '\n' +
        'f(u' + p + 'v) = f' + arg(t.w) + ' = <em>' + s(t.fw) + '</em>\n' +
        'f(u)' + p + 'f(v) = <em>' + s(t.sum) + '</em></pre>';
      let verdict;
      if (t.equal) {
        if (op.kind === 'linear') verdict = '<b>Equal</b>, as it must be for every pair: a matrix times a sum is the sum of the two products.';
        else if (op.kind === 'affine') verdict = '<b>Equal</b> for these numbers, because the constant being added is zero right now. With nothing added, the map is linear.';
        else verdict = '<b>Equal</b> for this pair. One pair proves nothing: it has to hold for every pair.';
      } else {
        if (op.kind === 'affine') verdict = '<b>Not equal.</b> The two sides differ by the constant (' + t.constant + '): f(u) + f(v) adds it twice. Linear plus a constant is affine.';
        else if (!t.yours && t.passedWithYours) verdict = '<b>Not equal.</b> The pairs made from the numbers on screen happen to pass, so here is one that does not. One failure is enough: no single matrix is this map.';
        else if (!t.yours) verdict = '<b>Not equal.</b> The numbers on screen give no value to test, so here is another pair. One failure is enough: no single matrix is this map.';
        else verdict = '<b>Not equal.</b> One failure is enough: no single matrix takes u and returns f(u).';
      }
      host.innerHTML = html + '<p class="om-verdict">' + verdict + '</p>';
      host.dataset.equal = String(t.equal);
    }

    /** The story, the counters and the buttons, after the step changed. */
    afterStep() {
      const d = this.viz.current(), m = this.model;
      let body = d.body;
      if (d.step === 0 && m.notes.length) body += ' <b>Note:</b> ' + m.notes.join(' ');
      const story = $('story');
      story.innerHTML = '<div class="lab-story"><span class="lab-story-step"></span><div class="lab-story-title"></div><div class="lab-story-body"></div>' + (d.math ? '<pre class="lab-math"></pre>' : '') + '</div>';
      story.querySelector('.lab-story-step').textContent = d.chip;
      story.querySelector('.lab-story-title').innerHTML = d.title;
      story.querySelector('.lab-story-body').innerHTML = body;
      if (d.math) story.querySelector('.lab-math').innerHTML = d.math;
      $('currentStep').textContent = d.step;
      $('totalSteps').textContent = d.total;
      $('backBtn').disabled = d.step === 0;
      $('nextStepBtn').disabled = d.step >= d.total;
    }

    // ---------------------------------------------------------------- stepping

    go(by) {
      this.viz.setStep(this.viz.getStep() + by);
      this.afterStep();
    }

    reset() {
      this.stop();
      this.viz.reset();
      this.afterStep();
    }

    toggleRun() { if (this.timer) this.stop(); else this.run(); }

    run() {
      if (!this.op) return;
      if (this.viz.getStep() >= this.viz.getTotalSteps()) this.viz.reset();
      $('playBtn').textContent = 'pause';
      const self = this;
      const tick = function () {
        self.go(1);
        if (self.viz.getStep() >= self.viz.getTotalSteps()) { self.stop(); return; }
        self.timer = setTimeout(tick, 1000 / self.speed);
      };
      this.timer = setTimeout(tick, 0);
    }

    stop() {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      $('playBtn').textContent = 'run';
    }

    setSpeed(v) {
      this.speed = v;
      $('speedValue').textContent = E.fmt(v) + (v === 1 ? ' step a second' : ' steps a second');
    }

    toggleExpand() {
      this.expanded = !this.expanded;
      $('stage').classList.toggle('is-expanded', this.expanded);
      const b = $('fullscreenBtn');
      b.textContent = this.expanded ? 'close' : 'expand';
      b.setAttribute('aria-pressed', String(this.expanded));
      b.title = this.expanded ? 'Back to the full page (Esc)' : 'Give the equation the whole window';
      this.viz.fit();
    }
  }

  const start = function () { window.app = new App(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
