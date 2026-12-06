  function startStatusPolling() {
    var INTERVAL = 20000, _timer = null, _lastPoll = 0, _debounce = null;
    function tick() {
      if (document.hidden) return;              // skip while backgrounded
      if (!state.vfs) return;                   // no cred → pollSsh no-ops anyway
      _lastPoll = Date.now();
      pollSsh();
    }
    function schedule() {
      if (_timer) clearInterval(_timer);
      _timer = setInterval(tick, INTERVAL);
    }
    function pause() { if (_timer) { clearInterval(_timer); _timer = null; } }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        // Fully PAUSE the interval while backgrounded — no timer wakeups + no
        // polling at all until the tab is visible again (not just a no-op tick).
        pause();
        return;
      }
      // Became visible: resume the interval, and refresh now if the last poll is
      // stale (debounced so a rapid show/hide/show doesn't double-fire).
      if (!_timer) schedule();
      if (_debounce) clearTimeout(_debounce);
      _debounce = setTimeout(function () {
        if (!document.hidden && state.vfs && (Date.now() - _lastPoll) > 2000) tick();
      }, 300);
    });
    // Don't start a timer at all if we load hidden (prerender/background tab);
    // the visibilitychange handler starts it when the tab first becomes visible.
    if (!document.hidden) schedule();
  }

