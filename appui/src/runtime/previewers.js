/**
 * AppUIPreviewers - the APP-DECLARED PREVIEWERS of this host (GET /v1/previewers: an app's manifest `previewers`
 * [{ext, url, label, icon, priority, chat, ...}]) loaded ONCE per page and matched to a file name, plus the url a page
 * embeds. The Workspace's preview pane and AppUIAddressPreview (the pylon hosts page, ...) share it, so a page never
 * fetches the list twice and both pick the same viewer for a file.
 *
 *   load([force])            -> Promise<spec[]>   cached for the page's life; a failed load is not cached
 *   list()                   -> spec[]            what has been loaded so far (sync)
 *   extMatchLen(name, exts)  -> length of the longest matching extension (0 = none; '.marp.md' beats '.md')
 *   forName(name[, specs])   -> the specs whose ext matches the name, best match first (equal: the host's priority order)
 *   pageUrl(spec, src, o)    -> '<spec.url>?src=<src>[&embed=1][&panes=..][&k=v..]'   o: {embed, panes, params}
 * @module previewers
 */
var AppUIPreviewers = (function () {
  'use strict';
  var _promise = null, _specs = [];

  function load(force) {
    if (_promise && !force) return _promise;
    var p = Promise.resolve(fetch('/v1/previewers', {credentials: 'same-origin'}))
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.previewers)) { if (_promise === p) _promise = null; return _specs; }
        _specs = j.previewers;
        return _specs;
      }, function () { if (_promise === p) _promise = null; return _specs; });
    _promise = p;
    return p;
  }

  function list() { return _specs; }

  function extMatchLen(name, exts) {
    var low = String(name == null ? '' : name).toLowerCase(), best = 0;
    (exts || []).forEach(function (e) {
      e = String(e == null ? '' : e).toLowerCase();
      if (!e) return;
      if (e.charAt(0) !== '.') e = '.' + e;
      if (low.length > e.length && low.slice(-e.length) === e && e.length > best) best = e.length;
    });
    return best;
  }

  function forName(name, specs) {
    return (specs || _specs)
      .map(function (s, i) { return {s: s, n: extMatchLen(name, s && s.ext), i: i}; })
      .filter(function (x) { return x.n > 0 && x.s && x.s.url; })
      .sort(function (a, b) { return b.n - a.n || a.i - b.i; })
      .map(function (x) { return x.s; });
  }

  function pageUrl(spec, src, o) {
    o = o || {};
    var url = String(spec && spec.url || ''), q = ['src=' + encodeURIComponent(String(src || ''))];
    Object.keys(o.params || {}).forEach(function (k) { q.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(o.params[k]))); });
    if (o.embed) q.push('embed=1');
    if (o.panes) q.push('panes=' + encodeURIComponent(String(o.panes)));
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + q.join('&');
  }

  return {load: load, list: list, extMatchLen: extMatchLen, forName: forName, pageUrl: pageUrl};
})();
if (typeof window !== 'undefined') window.AppUIPreviewers = AppUIPreviewers;
if (typeof module !== 'undefined' && module.exports) module.exports = AppUIPreviewers;
