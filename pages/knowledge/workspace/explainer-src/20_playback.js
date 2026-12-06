  // Own one cue's audio/fallback timer; stopped cues cannot advance a new one.
  function _createExplainerPlayback({rawUrl, onAdvance, createAudio = source => new Audio(source),
    schedule = setTimeout, unschedule = clearTimeout}) {
    var audio = null, timer = null, generation = 0, destroyed = false;
    function stop() {
      generation++;
      if (audio) {
        audio.onended = null;
        try { audio.pause(); } catch (_) {}
        audio = null;
      }
      if (timer !== null) unschedule(timer);
      timer = null;
    }
    function play(cue, enabled) {
      stop();
      if (destroyed) return;
      var version = generation;
      function current() { return !destroyed && version === generation; }
      function advance() {
        if (!current()) return;
        stop();
        onAdvance();
      }
      function fallback() {
        if (!current()) return;
        if (timer !== null) unschedule(timer);
        var duration = (cue ? cue.dur : 2) * 1000;
        timer = schedule(function () { if (!current()) return; timer = null; advance(); }, Math.max(500, duration));
      }
      if (enabled && cue && cue.file) {
        try {
          audio = createAudio(rawUrl(cue.file));
          audio.onended = advance;
          Promise.resolve(audio.play()).catch(fallback);
        } catch (_) { fallback(); }
      } else fallback();
    }
    return {play: play, stop: stop, destroy: function () { destroyed = true; stop(); }};
  }
