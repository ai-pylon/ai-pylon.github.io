/* AppUIPresence - ONE /v1/me/presence stream per browser for all of a member's open tabs (APPFORGE_MULTIUSER_NEXT2
 * #35). Every page that subscribes used to need its own EventSource (an SSE connection held open per tab through the
 * gateway and the framework); now one tab - the LEADER, elected with the Web Locks API - holds the stream and relays
 * each event to the other tabs over a BroadcastChannel. When the leader tab closes, its lock is released and another
 * subscribed tab takes over (and opens the stream). Without Web Locks / BroadcastChannel every tab opens its own.
 *
 *   const off = AppUIPresence.subscribe(function (ev) { ... ev.type, ev.data ... }, {url: '/v1/me/presence'});
 *   off();   // unsubscribe (the last subscriber of a leader tab closes the stream and hands leadership on)
 */
(function (root) {
  'use strict';
  var LOCK = 'appui-presence-leader', CHANNEL = 'appui-presence';
  var subs = [], es = null, chan = null, url = '/v1/me/presence', releaseLock = null, leading = false;

  function deliver(ev) {
    subs.slice().forEach(function (fn) { try { fn(ev); } catch (e) { /* a subscriber's error stays its own */ } });
  }
  function open() {
    if (es || typeof root.EventSource !== 'function') return;
    es = new root.EventSource(url, {withCredentials: true});
    var relay = function (type) {
      return function (m) {
        var data = m.data;
        try { data = JSON.parse(m.data); } catch (e) { /* plain text */ }
        var ev = {type: type, data: data};
        deliver(ev);
        if (chan) chan.postMessage(ev);
      };
    };
    es.onmessage = relay('message');
    ['presence', 'online', 'offline', 'device'].forEach(function (t) { es.addEventListener(t, relay(t)); });
  }
  function close() {
    if (es) { es.close(); es = null; }
  }
  function lead() {
    // the tab holding the lock is the leader; the lock is held until release() resolves (unsubscribe / tab close)
    if (!root.navigator || !root.navigator.locks || typeof root.BroadcastChannel !== 'function') { open(); return; }
    root.navigator.locks.request(LOCK, function () {
      if (!subs.length) return null;              // nobody here wants it any more
      leading = true;
      open();
      return new Promise(function (resolve) { releaseLock = resolve; });
    }).then(function () { leading = false; });
  }
  function subscribe(fn, opts) {
    opts = opts || {};
    if (opts.url) url = opts.url;
    subs.push(fn);
    if (subs.length === 1) {
      if (typeof root.BroadcastChannel === 'function') {
        chan = new root.BroadcastChannel(CHANNEL);
        chan.onmessage = function (m) { if (!leading) deliver(m.data); };
      }
      lead();
    }
    return function off() {
      subs = subs.filter(function (s) { return s !== fn; });
      if (subs.length) return;
      close();
      if (releaseLock) { releaseLock(); releaseLock = null; }
      if (chan) { chan.close(); chan = null; }
    };
  }

  var api = {subscribe: subscribe, isLeader: function () { return leading || (!!es && !root.navigator.locks); }};
  root.AppUIPresence = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
