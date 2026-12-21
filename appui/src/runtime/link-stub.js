/**
 * AppUILinkStub - LINK STUBS in the browser: <name>.<layer>.pylon files (framework/link_stubs.py: one line of JSON
 * {"target": ..., title?, role?, link_kind?}) that file/vfs marks and resolves for EVERY reach.
 *
 *   file/vfs.list    marks each stub entry with  entry.link = {name, layer, target, title?, role?, link_kind?, address}
 *                    (address = the target as THIS caller can use it: pylon://<host>/<target> when the stub is on
 *                    another pylon, chains too)
 *   file/vfs.link_resolve {url}  -> the same object for ONE stub url (+ ok, stub)
 *
 * parseName(fname) -> {name, layer} | null       isStub(fname)
 * fromEntry(entry) -> the entry's link object | null (a stub name without a marked link: {pending:true})
 * parse(text, fn)  -> the link object from a stub's own text (a page that already read the file) | null
 * resolve(url)     -> Promise<link>  (file/vfs.link_resolve; rejects with an Error on failure)
 * route(link)      -> {layer, address, vfsUrl, uri, hostPath}: where the target lives, for the caller:
 *                     vfsUrl   a url file/vfs lists / reads (vfs layer; pylon:// chains as vfs://pylon://<host>/...)
 *                     uri      the vis:// / vrs:// / ws:// address as written (vis:// chains: vis://pylon://<host>/...)
 *                     hostPath '<host>/<inner>' = the providers/pylon path of a target behind a pylon:// address
 * nodeData(entry)  -> the file-explorer node fields of a link {link, mount:false, refKind:'stub', origin, target, stub}
 * title(link)      -> the label to show
 * @module link-stub
 */
var AppUILinkStub = (function () {
  'use strict';
  var RE = /^(.+)\.(vfs|vis|vrs|ws)\.pylon$/i;

  function parseName(fname) {
    var m = RE.exec(String(fname == null ? '' : fname).split('/').pop());
    return m ? {name: m[1], layer: m[2].toLowerCase()} : null;
  }
  function isStub(fname) { return parseName(fname) !== null; }

  function fromEntry(entry) {
    if (!entry || entry.kind === 'dir') return null;
    var l = entry.link;
    if (l && typeof l === 'object' && l.target) return l;
    var p = parseName(entry.name);
    return p ? {name: p.name, layer: p.layer, target: '', address: '', pending: true} : null;
  }

  function resolve(url) {
    var body = {url: String(url || '')};
    // the shared authenticated transport (AppUIApi, same bundle); a bare fetch only where AppUI's api is not loaded
    var call = window.AppUIApi && AppUIApi.operation ? AppUIApi.operation('file/vfs', 'link_resolve', body)
      : fetch('/v1/apps/file/vfs/link_resolve', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
                                                 body: JSON.stringify(body)}).then(function (r) { return r.json(); });
    return Promise.resolve(call).then(function (j) {
      if (!j || !j.ok) throw new Error((j && (j.error || j._error)) || 'cannot resolve the link stub');
      return j;
    });
  }

  function route(link) {
    var a = String((link && (link.address || link.target)) || '').trim(), low = a.toLowerCase();
    var layer = (link && link.layer) || '', PU = window.AppUIProviderUri;
    var out = {layer: layer, address: a, vfsUrl: null, uri: a, hostPath: ''};
    if (!a) return out;
    var routing = low.indexOf('pylon://') === 0 && PU ? PU.fromPylon(a) : null;
    if (routing) {
      out.layer = routing.split('://')[0].toLowerCase();          // vfs | vis | vrs | ws
      out.hostPath = routing.replace(/^[a-z]+:\/\/pylon:\/\//, '');
      if (out.layer === 'vfs') out.vfsUrl = routing;
      out.uri = routing;
      return out;
    }
    if (layer === 'vfs' || /^(ssh|file):\/\//i.test(a) || /^([a-z]:[\\/]|\/)/i.test(a)) out.vfsUrl = low.indexOf('vfs://') === 0 ? a : 'vfs://' + a;
    return out;
  }

  function title(link) { return String((link && (link.title || link.name)) || ''); }

  // a stub's TEXT (one line of JSON) -> the same link object file/vfs puts on entries, or null. For a page that already
  // read the file (a previewer); address = the target as written (the caller adds a pylon:// prefix when it has one).
  function parse(text, fname) {
    var p = parseName(fname);
    if (!p) return null;
    var d = null;
    try { d = JSON.parse(String(text == null ? '' : text).trim().split('\n')[0]); } catch (e) { d = null; }
    if (!d || typeof d !== 'object' || !String(d.target || '').trim()) return null;
    var out = {name: p.name, layer: p.layer, target: String(d.target).trim()};
    ['title', 'role', 'link_kind'].forEach(function (k) { if (d[k]) out[k] = d[k]; });
    out.address = out.target;
    return out;
  }

  // the file-explorer node fields of a stub entry - the same reference-row contract file/vfs emits
  // (refKind = link_kind | layer, origin = layer, target = the usable address)
  function nodeData(entry) {
    var l = fromEntry(entry);
    if (!l) return null;
    return {link: true, mount: false, refKind: entry.refKind || l.link_kind || l.layer, origin: entry.origin || l.layer,
            target: entry.target || l.address || l.target, stub: true};
  }

  return {parseName: parseName, isStub: isStub, fromEntry: fromEntry, parse: parse, resolve: resolve, route: route, title: title,
          nodeData: nodeData};
})();
if (typeof window !== 'undefined') window.AppUILinkStub = AppUILinkStub;
if (typeof module !== 'undefined' && module.exports) module.exports = AppUILinkStub;
