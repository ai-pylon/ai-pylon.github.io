  // Per-file scroll memory with cancellable asynchronous preview restoration.
  function _createContentScrollMemory({getElement, getCurrentPath}) {
    var positions = new Map(), timer = null, generation = 0;
    function cancel() {
      generation++;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }
    function save(path) {
      cancel();
      if (!path) return;
      var el = getElement();
      if (el && typeof el.scrollTop === "number") positions.set(path, el.scrollTop);
    }
    function restore(path) {
      cancel();
      if (!path || !positions.has(path)) return;
      var want = positions.get(path), attempt = generation, tries = 0;
      function tick() {
        if (attempt !== generation) return;
        timer = null;
        if (getCurrentPath() !== path) return;
        var el = getElement();
        if (el && el.scrollHeight > el.clientHeight) { el.scrollTop = want; return; }
        if (++tries < 12) timer = setTimeout(tick, 120);
      }
      timer = setTimeout(tick, 60);
    }
    return {save, restore, cancel};
  }
