/* api.js — AppUIApi wrapper, etag-keyed AppUIAsyncCache, stale-response guard, logger (#46/#57). */
(function (global) {
  'use strict';

  var APP_ID = 'knowledge/pylondb';
  var RECENT_KEY = 'pylondb.viewer.recent.v1';
  var MAX_RECENT = 12;

  var P = global.PylonDBViewer = global.PylonDBViewer || {};

  P.APP_ID = APP_ID;
  P.state = {
    path: '',
    alias: '',
    etag: '',
    stats: null,
    types: [],
    selectedId: null,
    selectedNode: null,
    activeTab: 'content',
    searchMode: false,
    searchTypeFilter: '',
    searchSeq: 0,
    detailSeq: 0,
    searchAbort: null,
    expanded: new Set(),
    nodeRows: new Map(), // id -> {wrap, row, kids, loaded, offset, total}
    aliases: {}
  };

  var _logger = null;
  P.log = function (level, msg, data) {
    try {
      if (!_logger && global.AppUILogger) {
        _logger = new global.AppUILogger(APP_ID);
      }
      if (_logger && typeof _logger[level] === 'function') {
        _logger[level](msg, data);
        return;
      }
    } catch (_e) { /* fallback */ }
    if (level === 'error' || level === 'warn') {
      console[level]('[pylondb]', msg, data || '');
    }
  };

  // In-memory cache keyed by etag + op + args (#46)
  var _memCache = new Map();
  var _MEM_CAP = 300;
  P.cacheClear = function () { _memCache.clear(); };

  function _cacheGet(key) {
    if (!_memCache.has(key)) return null;
    var v = _memCache.get(key);
    _memCache.delete(key);
    _memCache.set(key, v);
    return v;
  }
  function _cacheSet(key, val) {
    if (_memCache.size >= _MEM_CAP) {
      var first = _memCache.keys().next().value;
      _memCache.delete(first);
    }
    _memCache.set(key, val);
  }

  P.api = async function (op, body, opts) {
    opts = opts || {};
    var url = '/v1/apps/' + APP_ID + '/' + op;
    var cacheable = opts.cache && P.state.etag;
    var ckey = cacheable ? (P.state.etag + '|' + op + '|' + JSON.stringify(body || {})) : null;
    if (ckey) {
      var hit = _cacheGet(ckey);
      if (hit) return hit;
    }
    try {
      var data;
      if (global.AppUIApi && typeof global.AppUIApi.post === 'function' && !opts.signal) {
        data = await global.AppUIApi.post(url, body || {});
      } else {
        var r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
          signal: opts.signal
        });
        var txt = await r.text();
        try { data = JSON.parse(txt); } catch (_pe) {
          return { ok: false, error: 'HTTP ' + r.status + ': ' + txt.slice(0, 200), _error: 'HTTP ' + r.status };
        }
        if (!r.ok && data && data.ok !== false) {
          data = { ok: false, error: data.error || data._error || ('HTTP ' + r.status), _error: data.error || ('HTTP ' + r.status) };
        }
      }
      if (data && data.ok && data.etag) {
        if (P.state.etag && P.state.etag !== data.etag && op === 'open') {
          P.cacheClear();
        }
        P.state.etag = data.etag;
        if (opts.cache) {
          _cacheSet(data.etag + '|' + op + '|' + JSON.stringify(body || {}), data);
        }
      }
      return data || { ok: false, error: 'Empty response', _error: 'Empty response' };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { ok: false, aborted: true, error: 'aborted' };
      }
      P.log('error', 'api ' + op + ' failed', err);
      return { ok: false, error: String(err && err.message || err), _error: String(err && err.message || err) };
    }
  };

  P.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  };

  // Deterministic per-type chip colour (#53)
  var _PALETTE = [
    ['rgba(47,129,247,0.16)', '#2f81f7'],
    ['rgba(46,160,67,0.16)', '#2ea043'],
    ['rgba(163,113,247,0.16)', '#8957e5'],
    ['rgba(210,153,34,0.18)', '#b07800'],
    ['rgba(219,97,162,0.16)', '#bf3989'],
    ['rgba(57,197,207,0.16)', '#0e8a94'],
    ['rgba(248,81,73,0.16)', '#cf222e']
  ];
  P.typeStyle = function (t) {
    var s = String(t || 'node');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    var pair = _PALETTE[Math.abs(h) % _PALETTE.length];
    return 'background:' + pair[0] + ';color:' + pair[1];
  };

  P.getRecent = function () {
    try {
      var arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_e) { return []; }
  };

  P.addRecent = function (path) {
    if (!path) return;
    var arr = P.getRecent().filter(function (x) { return x !== path; });
    arr.unshift(path);
    if (arr.length > MAX_RECENT) arr.length = MAX_RECENT;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(arr)); } catch (_e) { /* ignore */ }
  };

  P.toast = function (msg, kind) {
    if (global.AppUIToast && typeof global.AppUIToast.show === 'function') {
      global.AppUIToast.show(msg, kind || 'info');
    }
  };

  P.fmtBytes = function (n) {
    if (n == null || isNaN(n)) return '—';
    var u = ['B', 'KB', 'MB', 'GB'];
    var i = 0, v = Number(n);
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i === 0 ? v : v.toFixed(1)) + ' ' + u[i];
  };
})(window);
