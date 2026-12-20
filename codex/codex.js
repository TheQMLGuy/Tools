/* TheQMLGuy codex kit: theme state + brand mark. No dependencies.
   One theme setting for the whole domain: localStorage 'theme' = 'dark' | 'light', dark by default.
   Codex is the dark theme, Vellum the light one; data-theme always holds dark or light
   (codex.css binds both names). The same key is used by the Astro site, the debates and every tool. */
(function () {
  var KEY = 'theme';
  var root = document.documentElement;
  // a page whose drawings only work on one ground (canvas tools) sets data-codex-lock="dark" or "light"
  var lock = root.getAttribute('data-codex-lock');
  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function write(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function norm(m) { return (m === 'light' || m === 'vellum') ? 'light' : 'dark'; }
  function current() { return norm(root.getAttribute('data-theme')); }
  function sync() {
    var on = current() === 'light';
    document.querySelectorAll('[data-codex-toggle]').forEach(function (b) {
      b.setAttribute('aria-checked', String(on));
      var host = b.closest('.q-qubit'); if (host) host.classList.toggle('is-on', on);
    });
  }
  function apply(m) { root.setAttribute('data-theme', norm(lock || m)); sync(); }
  apply(read() || 'dark');
  window.QMLTheme = {
    get: current,
    set: function (m) { apply(m); write(norm(m)); },
    toggle: function () { var m = current() === 'light' ? 'dark' : 'light'; apply(m); write(m); return m; }
  };
  // another tab changed the theme: follow it
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(e.newValue || 'dark'); });
  // print in Vellum, then restore
  var before = null;
  window.addEventListener('beforeprint', function () { before = current(); apply('light'); });
  window.addEventListener('afterprint', function () { if (before) apply(before); before = null; });
  window.QMLMark = '<svg viewBox="-42.4 -172.8 299.7 209.5" aria-hidden="true" focusable="false"><rect x="-35.6" y="-166.0" width="27.0" height="196.0" rx="13.5" fill="currentColor"/><path d="M73.2 -142.0Q89.60000000000001 -142.0 103.05000000000001 -136.85000000000002Q116.5 -131.70000000000002 126.2 -122.30000000000001Q135.9 -112.9 141.15 -99.80000000000001Q146.4 -86.7 146.4 -70.9Q146.4 -54.6 141.4 -41.150000000000006Q136.4 -27.700000000000003 127.15 -18.1Q117.9 -8.5 105.10000000000001 -3.25Q92.30000000000001 2.0 76.60000000000001 2.0Q59.5 2.0 45.95 -3.0Q32.4 -8.0 22.85 -17.450000000000003Q13.3 -26.900000000000002 8.350000000000001 -40.35Q3.4000000000000004 -53.800000000000004 3.4000000000000004 -70.8Q3.4000000000000004 -86.4 8.55 -99.45Q13.700000000000001 -112.5 23.000000000000004 -122.0Q32.300000000000004 -131.5 45.10000000000001 -136.75Q57.900000000000006 -142.0 73.2 -142.0ZM105.4 -39.900000000000006Q105.4 -54.800000000000004 103.15 -69.30000000000001Q100.9 -83.80000000000001 96.9 -96.55000000000001Q92.9 -109.30000000000001 87.75 -119.10000000000001Q82.60000000000001 -128.9 76.65 -134.45Q70.7 -140.0 64.60000000000001 -140.0Q58.2 -140.0 53.650000000000006 -135.65Q49.1 -131.3 46.75 -122.80000000000001Q44.400000000000006 -114.30000000000001 44.400000000000006 -101.9Q44.400000000000006 -86.7 46.650000000000006 -71.85Q48.900000000000006 -57.0 52.85000000000001 -44.05Q56.800000000000004 -31.1 62.0 -21.200000000000003Q67.2 -11.3 73.1 -5.65Q79.0 0.0 85.2 0.0Q92.0 0.0 96.5 -4.2Q101.0 -8.4 103.2 -17.25Q105.4 -26.1 105.4 -39.900000000000006ZM80.2 -38.7Q80.10000000000001 -39.300000000000004 80.30000000000001 -39.75Q80.5 -40.2 80.80000000000001 -40.300000000000004Q81.2 -40.400000000000006 81.5 -39.95Q81.80000000000001 -39.5 81.9 -38.800000000000004Q85.5 -22.6 89.80000000000001 -12.600000000000001Q94.10000000000001 -2.6 99.70000000000002 2.6500000000000004Q105.30000000000001 7.9 112.55000000000001 9.8Q119.80000000000001 11.700000000000001 129.3 11.700000000000001Q135.3 11.700000000000001 138.75 11.100000000000001Q142.20000000000002 10.5 144.15 9.350000000000001Q146.1 8.200000000000001 147.0 6.9Q147.5 6.1000000000000005 148.10000000000002 5.9Q148.70000000000002 5.7 149.1 6.0Q149.6 6.300000000000001 149.6 6.950000000000001Q149.6 7.6000000000000005 148.9 8.700000000000001L137.70000000000002 27.8Q136.4 30.0 133.8 31.2Q131.20000000000002 32.4 127.30000000000001 32.4Q118.9 32.4 112.0 28.75Q105.10000000000001 25.1 99.4 16.8Q93.7 8.5 89.0 -5.15Q84.30000000000001 -18.8 80.2 -38.7Z" fill="currentColor"/><path d="M175.1 -152.5 L237.1 -68.0 L175.1 16.5" fill="none" stroke="currentColor" stroke-width="27.0" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function wire() {
    document.querySelectorAll('[data-codex-mark]').forEach(function (el) { if (!el.querySelector('svg')) el.insertAdjacentHTML('afterbegin', window.QMLMark); });
    document.querySelectorAll('[data-codex-toggle]').forEach(function (b) {
      if (b.__qml) return; b.__qml = true;
      b.addEventListener('click', function (e) { e.preventDefault(); window.QMLTheme.toggle(); });
    });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
