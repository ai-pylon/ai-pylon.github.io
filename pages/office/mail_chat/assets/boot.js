window.AppUIReady = AppUIAssets.load('foundation', 'shell');
window.AppUIReady
  .then(function () { return AppUIAssets.loadCss(); })
  .then(function () { return AppUIAssets.loadModule('app.js?v=1'); })
  .catch(function (err) {
    var el = document.getElementById('app-content-body') || document.body;
    el.textContent = 'Mail Chat failed to load: ' + (err && err.message || err);
  });
