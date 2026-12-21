/* AppUIOffline - the last answer of a member's read-only op calls kept IN THE BROWSER (IndexedDB), so a listing / the
 * chat list still opens when his device is offline or the shared frontend's pod was restarted
 * (APPFORGE_MULTIUSER_NEXT #22: the pod's in-memory offline views are lost with the pod; the browser keeps its own).
 *
 *   const r = await AppUIOffline.call(fetchJSON, '/v1/apps/ai/llm_server/chats', body, {user})
 *
 * ``fetchJSON(url, body)`` -> {status, json}. A 2xx answer is stored under (user, url, body); a failed one that says
 * the device is offline (503, json.offline / json.no_device / json.update_pending) or a network error answers the
 * stored copy instead, marked {offline_cached: true, cached_at}. Nothing is stored for a write (pass {store: false})
 * and entries older than maxAgeMs (default 7 days) are not used. Per user: another member on the same browser profile
 * never sees them (the key includes the user).
 */
(function (root) {
  'use strict';
  var DB = 'appui-offline', STORE = 'replies', VERSION = 1;
  var WEEK = 7 * 24 * 3600 * 1000;
  var dbp = null;

  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req = root.indexedDB.open(DB, VERSION);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbp = null; reject(req.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction(STORE, mode);
        var r = fn(t.objectStore(STORE));
        t.oncomplete = function () { resolve(r && 'result' in r ? r.result : undefined); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }
  function key(user, url, body) { return [user || '', url, body == null ? '' : JSON.stringify(body)].join('\u0001'); }

  function put(user, url, body, json) {
    return tx('readwrite', function (s) { return s.put({ json: json, at: Date.now() }, key(user, url, body)); });
  }
  function get(user, url, body) {
    return tx('readonly', function (s) { return s.get(key(user, url, body)); });
  }
  function offline(status, json) {
    return status === 503 || (json && (json.offline || json.no_device || json.update_pending));
  }

  function call(fetchJSON, url, body, opts) {
    opts = opts || {};
    var user = opts.user || '', maxAge = opts.maxAgeMs || WEEK;
    function cached(reason) {
      return get(user, url, body).then(function (hit) {
        if (!hit || Date.now() - hit.at > maxAge) throw reason;
        var out = hit.json && typeof hit.json === 'object' ? Object.assign({}, hit.json) : { value: hit.json };
        out.offline_cached = true;
        out.cached_at = hit.at;
        return out;
      });
    }
    return Promise.resolve().then(function () { return fetchJSON(url, body); }).then(function (r) {
      if (r.status >= 200 && r.status < 300) {
        if (opts.store !== false) return put(user, url, body, r.json).then(function () { return r.json; }, function () { return r.json; });
        return r.json;
      }
      if (offline(r.status, r.json)) return cached(r.json);
      return r.json;
    }, function (err) { return cached(err); });
  }

  function clear(user) {
    return tx('readwrite', function (s) {
      if (!user) return s.clear();
      var req = s.openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        if (String(c.key).split('\u0001')[0] === user) c.delete();
        c.continue();
      };
      return req;
    });
  }

  var api = { call: call, clear: clear, available: function () { return !!root.indexedDB; } };
  root.AppUIOffline = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
