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
  // Compact header: the app has no title row; theme and units move into the tab row.
  function compact() {
    var nav = document.querySelector('nav.views'), theme = document.getElementById('themeBtn'), mm = document.getElementById('mmUnits');
    if (!nav || !theme) return;
    var right = document.createElement('div'); right.className = 'app-tools';
    if (mm && mm.parentNode) { var lab = mm.parentNode; for (var i = lab.childNodes.length - 1; i >= 0; i--) if (lab.childNodes[i].nodeType === 3) lab.removeChild(lab.childNodes[i]); lab.appendChild(document.createTextNode(' mm, °C')); right.appendChild(lab); }
    theme.setAttribute('aria-label', 'Switch day or night mode'); right.appendChild(theme); nav.appendChild(right);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', compact); else compact();
})();
