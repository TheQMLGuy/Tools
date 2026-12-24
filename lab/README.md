# The playground kit

Every tool on this site is a playground: a real algorithm running on data you can touch, explained step by step with the numbers it actually computed. The kit gives all of them the same layout, the same controls and the same plotting, in the TheQMLGuy design system.

- `lab.css`: layout and components. Load it after `/codex/codex.css`.
- `lab.js`: one ES module: `theme`, `rng`, `data`, `Plot`, `Chart`, `ui`, `Transport`, `la`, and helpers.
- `grad.js`: reverse-mode automatic differentiation for the neural network pages.

The model page is `tools/ml-algorithms/linear-regression.html` with `tools/ml-algorithms/js/linear-regression.js`. Read both before writing a page.

## What every playground does

1. **It is real.** The algorithm on screen is the algorithm, computed in the page. No canned animation, no made-up numbers. If a number is shown, the code computed it from the data on screen.
2. **You can touch the data.** Click to add a point, drag to move one. The model reacts at once.
3. **It moves one step at a time.** `step` does one real step of the algorithm; `run` keeps stepping; `reset` starts over.
4. **It says what just happened.** After every step the story panel explains the step in plain words and shows the arithmetic with the real values.
5. **It can fail honestly.** A learning rate that is too high makes the loss run away. A bad `k` gives bad clusters. Show the failure and say why; do not hide it behind clamps.
6. **It suggests experiments.** Three or four "Try this" items, each with a button that sets the experiment up.
7. **It works at the defaults.** Opening the page shows something sensible and correct without touching a control.
8. **It fits.** At 1440 by 900 the stage, the controls and the story are all visible without scrolling. At 390 wide the side panel moves under the stage and nothing spills sideways.
9. **It works in both themes.** Never hard-code a colour in canvas code: ask `theme` for it.

## A page

```html
<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>K-means clustering &middot; Tools &middot; TheQMLGuy</title>
<meta name="description" content="One sentence saying what you can do here.">
<meta name="theme-color" content="#19050f">
<link rel="icon" type="image/svg+xml" href="/codex/favicon.svg">
<link rel="stylesheet" href="/codex/codex.css">
<link rel="stylesheet" href="../../lab/lab.css">
<script src="/codex/codex.js"></script>
</head>
<body class="lab" data-lab-title="K-means clustering" data-lab-section="Machine learning" data-lab-section-id="ml" data-lab-home="../../">

<p class="lab-lede">One or two sentences: what this thing is, in words a newcomer has.</p>

<main class="lab-main">
  <section class="lab-stage">
    <div class="lab-plot" id="plot"></div>
    <p class="lab-hint">Click to add a point. Drag a centroid.</p>
    <div id="story"></div>
  </section>
  <aside class="lab-side" id="side"></aside>
</main>

<section class="lab-notes">
  <div><h2>…</h2><p>…</p></div>
</section>

<script type="module" src="js/kmeans.js"></script>
</body>
</html>
```

`data-lab-home` is the relative path to the site root (where `index.html` is). `data-lab-section-id` is the hub section to go back to: `ml`, `dl`, `quantum` or `math`. The top bar (brand, breadcrumb, theme switch) is built by `lab.js` from these attributes.

Do not set `data-codex-lock`: kit pages follow the theme switch.

Layout pieces: `.lab-main` (stage and side; add `is-wide-side` for a 420px side or `is-solo` for none), `.lab-row` (plots side by side; `is-2-1`, `is-1-2`), `.lab-plot` (a plot host; `is-mid`, `is-short`, `is-square` change its height), `.lab-chart` (a small chart host), `.lab-card`, `.lab-hint`, `.lab-notes`.

## The module

```js
import { Plot, Chart, Transport, ui, theme, rng, data, la, fmt, esc, alpha, mix, ramp, diverge, clamp, ticks } from '../../../lab/lab.js';
```

### theme, colours

- `theme.c('--ink')`: any design token. Chrome uses the three inks: `--ink`, `--ink-muted`, `--ink-faint`, `--gilt`, `--gilt-ink`, `--ground`, `--ground-raised`, `--ground-sunk`, `--line`, `--edge`.
- `theme.series(k)`: the colour of class or series `k`, in a fixed order (blue, orange, aqua, yellow, magenta, green, violet, red). The same thing keeps the same colour everywhere on a page.
- `alpha(colour, a)`, `mix(a, b, t)`.
- `ramp(t, colour)`: a magnitude from 0 to 1 (probability, attention weight). `diverge(v)`: a signed value from -1 to 1 (weight, gradient): orange below zero, blue above.
- Text is always in an ink token, never in a series colour.
- `theme.onChange(fn)` runs when the theme flips. `Plot` and `Chart` already redraw themselves.

### rng, data

`const r = rng(7)` gives seeded random numbers: `r()`, `r.range(a, b)`, `r.int(n)`, `r.normal(mu, sd)`, `r.pick(arr)`, `r.shuffle(arr)`. Use it instead of `Math.random()` so a page opens the same way every time and "new data" is a new seed.

`data.blobs`, `data.moons`, `data.circles`, `data.xor`, `data.spiral`, `data.split` return `[{x, y, label}]` inside about -4 to 4. `data.line` and `data.curve` return `[{x, y}]` for regression.

### Plot

```js
const plot = new Plot('#plot', {
  x: [-4, 4], y: [-4, 4], equal: true,      // equal: one unit of x is as long as one unit of y
  xLabel: 'x', yLabel: 'y', title: 'the data',
  draw(p) {                                  // everything is drawn here, in world coordinates
    p.regions((x, y) => model.predict(x, y));           // shade by predicted class
    p.contour((x, y) => model.score(x, y), 0, { color: theme.c('--ink'), width: 2 });   // a boundary
    p.dots(points);                                     // {x, y, label}: colour and shape by label
    p.dot(cx, cy, { color: theme.c('--gilt'), r: 8 });
  },
});
plot.on('click', at => { points.push({ x: at.x, y: at.y, label: 0 }); plot.request(); });
plot.draggable(() => points, { onDrag(pt, i, at) { pt.x = at.x; pt.y = at.y; }, onTap(pt, i, e) { /* e.shiftKey: remove */ } });
plot.on('move', at => plot.tip(`x ${fmt(at.x)}\ny ${fmt(at.y)}`, at.x, at.y));
plot.on('leave', () => plot.tip(null));
```

Marks: `line`, `abc(a, b, c)` (the line ax + by + c = 0), `path`, `fn(f)`, `dot`, `dots`, `circle`, `rect2`, `arrow`, `text`, `heat(f)`, `regions(classOf)`, `contour(f, level)`. `p.px(x, y)` and `p.world(px, py)` convert. `plot.setView({x, y})` changes the range. `plot.request()` redraws on the next frame.

Two options for crowded or bare plots: `avoid: true` makes every label that has a plate (`bg: true`) step aside from the labels drawn before it and stay inside the frame (for one label: `p.text(x, y, 'P', { avoid: true })`; draw the labels that matter most first). `yTicks: false` hides the numbers on the y axis.

The host element owns the height (`.lab-plot`); the plot creates its canvas inside it. Never put a bare `<canvas>` in the HTML and hope a parent gives it a size.

### Chart

```js
const chart = new Chart(host, { series: [{ name: 'train loss' }, { name: 'test loss' }], xLabel: 'epoch', log: true });
chart.push(trainLoss, testLoss);   // one value per series, once per step
chart.clear();
```

One y axis. Two quantities with different scales get two charts.

### ui

`ui.card(parent, title)`, `ui.slider(parent, {label, min, max, step, value, format, onInput, hint, log})`, `ui.seg(parent, {label, options: [[value, text]], value, onChange})`, `ui.select(…)`, `ui.check(…)`, `ui.button(parent, {label, kind: 'act' | 'plain' | 'ghost', onClick})`, `ui.row(parent)`, `ui.readout(parent, [[key, label]])` then `.set(key, text)`, `ui.story(host)` then `.set({step, title, body, math})`, `ui.legend(parent, [[label, colour, 'dot' | 'line' | 'square']])`, `ui.tries(parent, [{title, text, run}])`, `ui.table(parent, columns, rows, {hl})`.

Controls return `{ value, set(v, silent) }`.

Case: button labels in `ui.seg` are shown in lowercase; pass `exact: true` when a label is a symbol or a name (`A²`, `SMO`). Read-out labels are shown in capitals, except those holding a symbol or a single letter (`πr²`, `slope m`), which keep their case by themselves.

Button labels are lowercase verbs: `step`, `run`, `reset`, `new points`. Gold (`act`) is for the one main action.

Anything a visitor typed goes through `esc()` before it is put into a story, a table or any HTML.

### Transport

```js
const transport = new Transport(parent, { speed: 6, onStep() { …; return done; }, onReset() { … } });
```

`onStep` does one step and returns `true` when there is nothing left to do. `transport.rearm()` when settings or data change. Space runs or pauses, the right arrow steps, R resets. A frame never does more than about 50 ms of steps, so when a step is slow the run is slower than `speed` asks, but the page stays alive and pause works.

### la

`la.solve(A, b)`, `la.eigSym(A)` (symmetric eigen-decomposition, largest first), `la.mul`, `la.mv`, `la.T`, `la.dot`, `la.norm`, `la.mean`, `la.zeros`.

## grad.js: training a network for real

```js
import { Tensor, Graph, Adam, SGD, gradCheck, clipGrad } from '../../lab/grad.js';

const W = Tensor.xavier(2, 8, r), b = Tensor.zeros(1, 8);     // r is an rng() from lab.js
const opt = new Adam([W, b], { lr: 0.01 });

const g = new Graph();                                        // records each operation
const h = g.tanh(g.addRow(g.matmul(x, W), b));                // x is a Tensor: one example per row
const loss = g.mse(h, target);
g.backward(loss);                                             // fills .g on W and b (and on h, x: every tensor)
opt.step();                                                   // moves the weights, then clears the gradients
```

A `Tensor` is a matrix (`.r` rows, `.c` columns, values in `.d`, gradient in `.g`). `new Graph(false)` computes without recording, for drawing predictions.

Operations: `add sub mul scale addRow matmul matmulT transpose`, `tanh sigmoid relu leakyRelu gelu exp log square`, `gather sliceCols sliceRows concatCols concatRows`, `softmax (causal option) layerNorm`, `sum mean mse crossEntropy bceLogits`. For anything else (a convolution, pooling), compute the output yourself and register its backward step with `g.custom(out, gradOut => { … })`.

Every intermediate tensor keeps its values and, after `backward`, its gradient. That is what lets a page show the real activations and the real gradient flowing through each layer.

`gradCheck(lossFn, params)` compares backprop with finite differences. `qa/t-grad.mjs` runs it on every operation here. Run it on your own network too: a page that trains with a wrong gradient can still look as if it learns.

## Words on the page

Plain words, short sentences, sentence case, no emoji. Name a concept in bold the first time and say what it is in the same sentence. Write for someone who has not met the algorithm yet: say what is happening on screen before saying what it is called. Numbers in the story come from the computation, formatted with `fmt()`.
