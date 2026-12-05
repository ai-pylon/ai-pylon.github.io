/** In-memory promise coalescing with optional successful-result TTL caching. */
var AppUIAsyncCache = (() => {
  function create({ ttlMs = 0, cacheIf = () => true, maxEntries = 256, maxBytes = Infinity, sizeOf = () => 0 } = {}) {
    if (!(ttlMs >= 0) || !(maxBytes >= 0) || !(maxEntries === Infinity || Number.isInteger(maxEntries) && maxEntries >= 0))
      throw new RangeError('Cache TTL and capacity must be nonnegative; capacity must be an integer or Infinity');
    const pending = new Map();
    const recent = new Map();
    let bytes = 0;
    function drop(key) { const old = recent.get(key); if (old) bytes -= old.bytes; recent.delete(key); }

    function prune() {
      const now = Date.now();
      for (const [key, cached] of recent) {
        if (now - cached.time >= ttlMs) drop(key);
      }
      while (recent.size > maxEntries || bytes > maxBytes) drop(recent.keys().next().value);
    }

    function get(key, load) {
      prune();
      if (pending.has(key)) return pending.get(key);
      const cached = recent.get(key);
      if (cached) {
        recent.delete(key);
        recent.set(key, cached);
        return Promise.resolve(cached.value);
      }
      const request = Promise.resolve().then(load);
      pending.set(key, request);
      request.then(value => {
        // A cleared/replaced request must not repopulate the cache later.
        if (pending.get(key) !== request) return;
        pending.delete(key);
        try {
          if (ttlMs > 0 && maxEntries > 0 && cacheIf(value)) {
            const weight = Math.max(0, Number(sizeOf(value)) || 0);
            if (!Number.isFinite(weight) || weight > maxBytes) return;
            recent.set(key, { time: Date.now(), value, bytes: weight }); bytes += weight;
            prune();
          }
        } catch (_) { /* A cache-policy failure must not replace the loaded result. */ }
      }, () => {
        if (pending.get(key) === request) pending.delete(key);
      });
      return request;
    }

    function clear(key) {
      if (arguments.length) { pending.delete(key); drop(key); }
      else { pending.clear(); recent.clear(); bytes = 0; }
    }

    function clearWhere(predicate) {
      for (const key of new Set([...pending.keys(), ...recent.keys()])) if (predicate(key)) clear(key);
    }
    return { get, clear, clearWhere, stats: () => ({entries: recent.size, bytes, pending: pending.size}) };
  }
  return { create };
})();
if (typeof window !== 'undefined') window.AppUIAsyncCache = AppUIAsyncCache;
