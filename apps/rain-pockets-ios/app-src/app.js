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
})();
