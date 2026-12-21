/**
 * AppUIProviderUri - the address grammar of the provider layers in the browser (the JS twin of framework/layer_uri.py,
 * owned by apps/platform/provider_router; the cases of framework/tests/test_layer_uri.py are its test).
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
 * pylonSplit(uri)   -> {host, address} of a written pylon://<host>/<address> | null
 * fromPylon(uri)    -> its routing form <layer>://pylon://<host>/<address without its layer> (chains too) | null
 * toPylon(uri)      -> the written form of a routing-form address (anything else unchanged)
 *                      split() / canonical() take the written form as its routing form (like layer_uri.parse)
 * toolSplit(uri)    -> {hosts, app, op} of tool://<group>/<app>[.<op>] behind optional pylon://<host>/ prefixes | null
 * toolFormat(a,o,h) -> its written form ('tool://documents/pptx_diagrams.status', 'pylon://remote/tool://...')
 * isTool(uri)       -> a tool:// address (framework/tool_uri; run by platform/provider_router tool_describe / tool_call)
 * @module provider-uri
 */
var AppUIProviderUri = (function () {
  'use strict';
  var CANON = /^(vfs|vis|vrs):\/\/([A-Za-z0-9][A-Za-z0-9_.-]*):\/\/([\s\S]*)$/;
  var LEGACY = /^(vis|vrs):\/\/([^\/:]+)(?:\/([\s\S]*))?$/;
  var PYLON = /^pylon:\/\/([A-Za-z0-9][A-Za-z0-9_.-]{0,62})(?:\/([\s\S]*))?$/;
  var TRIMMED_ROOT = /^([A-Za-z0-9][A-Za-z0-9_.-]+):$/;
  var LAYERS = ['vfs', 'vis', 'vrs'];

  function clean(p) { return String(p == null ? '' : p).trim().replace(/^\/+|\/+$/g, ''); }

  // another pylon-server's address (layer_uri.pylon_split / from_pylon / to_pylon): the WRITTEN form
  // pylon://<host>/<address there> and the ROUTING form <layer>://pylon://<host>/<address without its layer>
  function pylonSplit(uri) {
    var m = PYLON.exec(String(uri == null ? '' : uri).trim());
    return m ? {host: m[1].toLowerCase(), address: m[2] || ''} : null;
  }

  function fromPylon(uri) {
    var sp = pylonSplit(uri);
    if (!sp) return null;
    var h = sp.host, inner = sp.address, low = inner.toLowerCase();
    if (!inner) return 'vfs://pylon://' + h;
    if (low.indexOf('ws://') === 0) return 'vfs://pylon://' + h + '/' + inner;
    if (low.indexOf('pylon://') === 0) {                 // a chain: the inner address's routing form, behind h
      var nested = fromPylon(inner);
      return nested ? nested.slice(0, 3) + '://pylon://' + h + '/' + nested.slice(6) : null;
    }
    for (var i = 0; i < LAYERS.length; i++) {
      if (low.indexOf(LAYERS[i] + '://') === 0) return LAYERS[i] + '://pylon://' + h + '/' + inner.slice(LAYERS[i].length + 3);
    }
    return null;
  }

  function toPylon(uri) {
    var s = String(uri == null ? '' : uri).trim(), low = s.toLowerCase();
    for (var i = 0; i < LAYERS.length; i++) {
      var layer = LAYERS[i], pre = layer + '://pylon://';
      if (low.indexOf(pre) !== 0) continue;
      var tail = s.slice(pre.length), k = tail.indexOf('/');
      var h = k < 0 ? tail : tail.slice(0, k), rest = k < 0 ? '' : tail.slice(k + 1);
      if (!h) return s;
      if (rest.toLowerCase().indexOf('pylon://') === 0) return 'pylon://' + h + '/' + toPylon(layer + '://' + rest);
      var t = TRIMMED_ROOT.exec(rest);
      if (t) rest = t[1] + '://';
      if (layer === 'vfs' && (!rest || rest.toLowerCase().indexOf('ws://') === 0)) return 'pylon://' + h + (rest ? '/' + rest : '');
      return 'pylon://' + h + '/' + layer + '://' + rest;
    }
    return s;
  }

  function split(uri) {
    var s = String(uri == null ? '' : uri).trim(), low = s.toLowerCase();
    if (low.indexOf('pylon://') === 0) {               // the written form: as its routing form
      var r = fromPylon(s);
      return r ? split(r) : null;
    }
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

  // PROVIDERS_NEXT #9: the page that shows an address, from ONE rule set (platform/provider_router.open_url = framework/layer_uri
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
        fetch('/v1/apps/platform/provider_router/open_url', {method: 'POST', credentials: 'same-origin',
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

  // the tool:// address (framework/tool_uri): an app's tools, or one op, optionally behind pylon://<host>/ prefixes -
  // platform/provider_router tool_describe / tool_call run it
  var TOOL = /^tool:\/\/([a-z0-9_]+\/[a-z0-9_-]+)(?:[./]([a-z0-9_]+(?:\.[a-z0-9_]+)*))?\/?$/;
  var TOOL_HOST = /^pylon:\/\/([A-Za-z0-9][A-Za-z0-9_.-]{0,62})\/([\s\S]+)$/;
  var TOOL_MAX_HOPS = 4;

  function toolSplit(uri) {
    var s = String(uri == null ? '' : uri).trim(), hosts = [], m;
    while ((m = TOOL_HOST.exec(s))) { hosts.push(m[1].toLowerCase()); s = m[2]; }
    var t = TOOL.exec(s);
    if (!t || hosts.length > TOOL_MAX_HOPS) return null;
    for (var i = 0; i < hosts.length; i++) if (hosts.indexOf(hosts[i]) !== i) return null;   // no host twice
    return {hosts: hosts, app: t[1], op: t[2] || null};
  }

  function toolFormat(app, op, hosts) {
    if (!/^[a-z0-9_]+\/[a-z0-9_-]+$/.test(String(app || ''))) throw new Error('app id must be <group>/<name>: ' + app);
    if (op != null && !/^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/.test(String(op))) throw new Error('op name must be lowercase letters, digits, _ (dot-separated): ' + op);
    return (hosts || []).map(function (h) { return 'pylon://' + String(h).toLowerCase() + '/'; }).join('') +
      'tool://' + app + (op ? '.' + op : '');
  }

  function isTool(uri) { return toolSplit(uri) !== null; }

  return {split: split, format: format, canonical: canonical, same: same, providerOf: providerOf, openUrl: openUrl,
          pylonSplit: pylonSplit, fromPylon: fromPylon, toPylon: toPylon,
          toolSplit: toolSplit, toolFormat: toolFormat, isTool: isTool};
})();
if (typeof window !== 'undefined') window.AppUIProviderUri = AppUIProviderUri;
if (typeof module !== 'undefined' && module.exports) module.exports = AppUIProviderUri;
