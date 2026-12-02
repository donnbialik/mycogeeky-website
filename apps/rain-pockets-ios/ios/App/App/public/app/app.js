/* Rain Pockets iPhone app: small additions on top of the site page. Loaded first in <head>. */
(function () {
  var root = document.documentElement;
  root.classList.add('in-app');
  var SITE = 'https://mycoview.com';
  // Site pages that are not bundled in the app (Plan a Visit, the Workbench) open in Safari instead of a blank screen.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) !== '/' || href.indexOf('/investigate/rain-pockets') === 0) return;
    e.preventDefault();
    window.open(SITE + href, '_blank');
  }, true);

  var ICON = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
    spots: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };
  var svg = function (k) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[k] + '</svg>'; };

  // Haptics, used the way iOS does: a light tick when a choice changes (tabs, segments, switches), a soft tap when a menu opens,
  // and success / warning buzzes when something is saved or deleted (spots.js calls RP.haptic for those).
  var H = null;
  try { var C = window.Capacitor; if (C && C.isNativePlatform && C.isNativePlatform() && C.registerPlugin) H = C.registerPlugin('Haptics'); } catch (e) {}
  // the page replaces window.RP when it loads, so the helper is kept here and attached again once the page is ready
  function haptic(k) {
    if (!H) return;
    try {
      if (k === 'select') H.selectionChanged();
      else if (k === 'light') H.impact({ style: 'LIGHT' });
      else if (k === 'success' || k === 'warning' || k === 'error') H.notification({ type: k.toUpperCase() });
    } catch (e) {}
  };
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.apptabs button, .stabs button, .seg3 button, .ytabs button, .chips button, .chip, #barSeg button, details > summary, input[type=checkbox], input[type=radio]');
    if (!t) return;
    haptic(t.tagName === 'SUMMARY' ? 'light' : 'select');
  }, true);

  // Bottom tab bar (Search, Map, My spots, Settings) and a settings sheet, like a native app.
  function build() {
    (window.RP = window.RP || {}).haptic = haptic;
    if (document.querySelector('.apptabs')) return;
    var nav = document.createElement('nav'); nav.className = 'apptabs'; nav.setAttribute('aria-label', 'Rain Pockets');
    nav.innerHTML = [['search', 'Search'], ['map', 'Map'], ['spots', 'My spots'], ['settings', 'Settings']]
      .map(function (t) { return '<button type="button" data-tab="' + t[0] + '">' + svg(t[0]) + '<span>' + t[1] + '</span></button>'; }).join('');
    document.body.appendChild(nav);

    var sheet = document.createElement('div'); sheet.className = 'appsheet'; sheet.hidden = true;
    sheet.innerHTML = '<div class="sheetcard" role="dialog" aria-modal="true" aria-label="Settings"><div class="sheethead"><b>Settings</b><button type="button" class="sheetx" aria-label="Close">×</button></div><div class="sheetbody"></div></div>';
    document.body.appendChild(sheet);
    var body = sheet.querySelector('.sheetbody');
    var row = function (label, el) { var r = document.createElement('div'); r.className = 'sheetrow'; var l = document.createElement('span'); l.textContent = label; r.appendChild(l); if (el) r.appendChild(el); body.appendChild(r); return r; };
    var theme = document.getElementById('themeBtn'); if (theme) row('Appearance', theme);
    var mm = document.getElementById('mmUnits');
    if (mm) { var lab = mm.parentNode; for (var i = lab.childNodes.length - 1; i >= 0; i--) if (lab.childNodes[i].nodeType === 3) lab.removeChild(lab.childNodes[i]); lab.appendChild(document.createTextNode(' Metric')); row('Units (in, °F or mm, °C)', lab); }
    var mapOpts = document.createElement('button'); mapOpts.type = 'button'; mapOpts.textContent = 'Open'; mapOpts.className = 'sheetbtn';
    mapOpts.onclick = function () { close(); location.hash = '#map'; setTimeout(function () { var p = document.getElementById('panel'); if (p && !p.classList.contains('open')) document.getElementById('panelBtn').click(); }, 120); };
    row('Map display options', mapOpts);
    var note = document.createElement('p'); note.className = 'sheetnote'; note.textContent = 'Your saved spots stay on this phone. Use Export on My spots to back them up or move them to another device.'; body.appendChild(note);

    var close = function () { sheet.hidden = true; mark(); };
    sheet.addEventListener('click', function (e) { if (e.target === sheet || e.target.closest('.sheetx')) close(); });

    function mark() {
      var h = location.hash, onMap = h.indexOf('#spot') !== 0, cur = !sheet.hidden ? 'settings' : (onMap ? 'map' : 'spots');
      root.classList.toggle('on-map', onMap);
      nav.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-current', b.dataset.tab === cur ? 'page' : 'false'); });
    }
    nav.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]'); if (!b) return;
      var t = b.dataset.tab;
      if (t === 'settings') { sheet.hidden = !sheet.hidden; mark(); return; }
      sheet.hidden = true;
      if (t === 'spots') location.hash = '#spots';
      else { if (location.hash.indexOf('#spot') === 0 || !location.hash) location.hash = '#map'; }
      if (t === 'search') setTimeout(function () { var q = document.getElementById('placeQ'); if (q) q.focus(); }, 150);
      mark();
    });
    window.addEventListener('hashchange', mark); mark();
  }
  (window.RP = window.RP || {}).haptic = haptic;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
