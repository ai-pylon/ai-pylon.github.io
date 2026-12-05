/** Resolve daemon HTTP ports without guessing categorized page paths. */
window.AppUIDaemonPorts = (() => {
  const _cache = {};
  const STORAGE_KEY = 'daemon_ports';
  let _registryPromise = null;
  let _registryLoaded = false;

  try {
    Object.assign(_cache, JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}'));
  } catch (_) {}

  function _save() {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(_cache)); } catch (_) {}
  }

  async function _loadRegistry(force) {
    if (_registryLoaded && !force) return;
    if (!_registryPromise) {
      _registryPromise = fetch('/ports', {signal: AbortSignal.timeout(3000), cache: 'no-store'}).then(async response => {
        if (!response.ok) throw new Error('Port registry returned HTTP ' + response.status);
        const ports = await response.json();
        if (!ports || typeof ports !== 'object' || Array.isArray(ports)) throw new Error('Invalid port registry');
        Object.assign(_cache, ports);
        _registryLoaded = true;
        _save();
      }).finally(() => { _registryPromise = null; });
    }
    return _registryPromise;
  }

  async function resolve(daemonName) {
    // the session cache only answers until THIS page has asked the host once: a port can change (a restart, the
    // gateway in front of the framework), and a stale one kept every EventBus of the tab 'reconnecting'
    if (!_registryLoaded) { try { await _loadRegistry(); } catch (_) {} }
    return _cache[daemonName] || null;
  }

  const _LOOPBACK = {'127.0.0.1': 1, 'localhost': 1, '[::1]': 1, '::1': 1};

  // A daemon on THIS page's own port is the page's origin; on a non-loopback page (a remote deployment behind the
  // gateway, https) http://127.0.0.1:<port> is never reachable - the gateway serves the framework paths same-origin.
  function _base(port) {
    if (!port) return null;
    try {
      const own = location.port || (location.protocol === 'https:' ? '443' : '80');
      if (location.origin && location.origin !== 'null'
          && (String(port) === String(own) || !_LOOPBACK[location.hostname])) return location.origin;
    } catch (_) {}
    return `http://127.0.0.1:${port}`;
  }

  function url(daemonName) {
    return _base(_cache[daemonName]);
  }

  async function urlAsync(daemonName) {
    return _base(await resolve(daemonName));
  }

  /** Forget the cached ports and ask the host again (after failed connects). -> the fresh base url or null. */
  async function refresh(daemonName) {
    try { await _loadRegistry(true); } catch (_) {}
    return daemonName ? url(daemonName) : null;
  }

  function set(daemonName, port) {
    _cache[daemonName] = port;
    _save();
  }

  function get(daemonName) {
    return _cache[daemonName] || null;
  }

  return {resolve, url, urlAsync, refresh, set, get};
})();
