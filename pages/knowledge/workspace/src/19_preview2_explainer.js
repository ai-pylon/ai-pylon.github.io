  // Extra previewer registration: 19_preview2_explainer.js
  // The sysdoc-video-explainer previewer (.explainer.json narrated slide player)
  // is a large, rarely-hit SPECIALIZED previewer (~28 KB of deck/playback/player
  // body). Per IMPROVEMENTS_NEXT #1 it is LAZY-LOADED: we register it here as a
  // DECLARATIVE-ONLY previewer (match/sniff eager so the file is recognized +
  // offered) with a `renderUrl`. The first time a .explainer.json is actually
  // previewed, the dispatcher (src/15_preview2c_dispatch.js) loads explainer.js
  // (built from explainer-src/ via page_assets), which self-registers the real
  // render fn under the same id and re-dispatches. So the body never ships in the
  // core app.js bundle until it's needed.
  function _registerWorkspaceExplainerPreviewer({ RWP }) {
    RWP.register({
      id: "explainer", label: "Explainer",
      match: function (n) { return /\.explainer\.json$/i.test(String(n || "")); },
      applies: { ext: ["json"] },
      sniff: function (text, n) {
        if (!/\.json$/i.test(String(n || ""))) return false;
        var s = String(text || "");
        return s.indexOf('"sysdoc-video-explainer"') >= 0 && (/"cues"\s*:/.test(s) || /"tracks"\s*:/.test(s));
      },
      renderUrl: "explainer.js?v=1"
    });
  }
