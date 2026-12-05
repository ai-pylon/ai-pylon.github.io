/**
 * AppUIProviderUri - the address grammar of the provider layers in the browser (the JS twin of framework/layer_uri.py,
 * owned by apps/providers/router; the cases of framework/tests/test_layer_uri.py are its test).
 *
 *   <layer>://<endpoint>://<path>      canonical, every layer:  vis://mom://GNBDU   vrs://gemini://<nb>   vfs://git://ih/master/x
 *   vis://<p>/<path>, vrs://<p>/<c>    the OLD vis / vrs forms (still accepted; canonical() maps them)
 *
 * split(uri)        -> {layer, endpoint, path, legacy} | null (vfs: only the vfs://<token>://<path> form; a plain
 *                      vfs path / vfs://app:// is file/vfs's own business and gives {layer:'vfs', endpoint:'', path})
 * format(l, e, p)   -> the canonical address ('' path = the endpoint root 'vis://mom://')
 * canonical(uri)    -> the canonical spelling of a vis / vrs address (anything else unchanged)
 * same(a, b)        -> both name the same thing
 * providerOf(uri)   -> the endpoint (provider) of a vis / vrs address, '' otherwise
 * @module provider-uri
 */
var AppUIProviderUri = (function () {
  'use strict';
  var CANON = /^(vfs|vis|vrs):\/\/([A-Za-z0-9][A-Za-z0-9_.-]*):\/\/([\s\S]*)$/;
  var LEGACY = /^(vis|vrs):\/\/([^\/:]+)(?:\/([\s\S]*))?$/;

  function clean(p) { return String(p == null ? '' : p).trim().replace(/^\/+|\/+$/g, ''); }

  function split(uri) {
    var s = String(uri == null ? '' : uri).trim(), low = s.toLowerCase();
    var layer = low.slice(0, 6);
    if (layer !== 'vfs://' && layer !== 'vis://' && layer !== 'vrs://') return null;
    layer = layer.slice(0, 3);
    var m = CANON.exec(s);
    if (m) {
      var ep = layer === 'vis' ? m[2] : m[2].toLowerCase();
      return {layer: layer, endpoint: ep, path: layer === 'vfs' ? m[3] : clean(m[3]), legacy: false};
    }
    if (layer === 'vfs') return {layer: 'vfs', endpoint: '', path: s.slice(6), legacy: false};
    var l = LEGACY.exec(s);
    if (!l) return {layer: layer, endpoint: '', path: '', legacy: false};
    return {layer: layer, endpoint: layer === 'vis' ? l[2] : l[2].toLowerCase(), path: clean(l[3]), legacy: true};
  }

  function format(layer, endpoint, path) {
    layer = String(layer || '').toLowerCase();
    if (layer !== 'vfs' && layer !== 'vis' && layer !== 'vrs') throw new Error('layer must be vfs, vis or vrs: ' + layer);
    return layer + '://' + endpoint + '://' + clean(path);
  }

  function canonical(uri) {
    var a = split(uri);
    if (!a || !a.endpoint || a.layer === 'vfs') return uri == null ? '' : String(uri).trim();
    return format(a.layer, a.endpoint, a.path);
  }

  function same(a, b) { return canonical(a) === canonical(b); }

  function providerOf(uri) {
    var a = split(uri);
    return a && a.layer !== 'vfs' ? a.endpoint : '';
  }

  // PROVIDERS_NEXT #9: the page that shows an address, from ONE rule set (providers/router.open_url = framework/layer_uri
  // .open_url) instead of per-page per-scheme rules. Cached per address; addresses asked in the same tick go in ONE
  // batched call. -> Promise<string|null> (a root-relative url).
  var _openCache = {}, _openQueue = null;
  function openUrl(uri) {
    var s = String(uri == null ? '' : uri).trim();
    if (!s) return Promise.resolve(null);
    if (Object.prototype.hasOwnProperty.call(_openCache, s)) return Promise.resolve(_openCache[s]);
    if (typeof fetch !== 'function') return Promise.resolve(null);
    if (!_openQueue) {
      _openQueue = {uris: [], waiters: {}};
      setTimeout(function () {
        var q = _openQueue; _openQueue = null;
        fetch('/v1/apps/providers/router/open_url', {method: 'POST', credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'}, body: JSON.stringify({uris: q.uris})})
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var res = (j && j.results) || [];
            q.uris.forEach(function (u, i) {
              var v = (res[i] && res[i].open_url) || null;
              if (v) _openCache[u] = v;
              (q.waiters[u] || []).forEach(function (f) { f(v); });
            });
          }, function () { q.uris.forEach(function (u) { (q.waiters[u] || []).forEach(function (f) { f(null); }); }); });
      }, 0);
    }
    return new Promise(function (resolve) {
      if (!_openQueue.waiters[s]) { _openQueue.waiters[s] = []; _openQueue.uris.push(s); }
      _openQueue.waiters[s].push(resolve);
    });
  }

  return {split: split, format: format, canonical: canonical, same: same, providerOf: providerOf, openUrl: openUrl};
})();
if (typeof window !== 'undefined') window.AppUIProviderUri = AppUIProviderUri;
if (typeof module !== 'undefined' && module.exports) module.exports = AppUIProviderUri;
