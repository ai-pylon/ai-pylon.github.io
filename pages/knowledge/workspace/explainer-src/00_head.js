// explainer.js — the sysdoc-video-explainer previewer, LAZY-LOADED on demand
// (IMPROVEMENTS_NEXT #1). This is a specialized previewer for a .explainer.json
// sidecar (a narrated slide-deck player). It used to be ~28 KB of body compiled
// EAGERLY into the core app.js (src/18_preview_explainer_*.js +
// src/19_preview2_explainer.js); now the core keeps only a tiny DECLARATIVE
// registration (id/match/sniff + renderUrl) and this script is fetched the
// first time a .explainer.json is actually previewed. On load it attaches the
// real render fn via the previewer registry's renderUrl seam
// (src/15_preview2c_dispatch.js): window.RemoteWsPreviewers.register({id},fn).
//
// Built from explainer-src/*.js by build_app_js.py (page_assets) into a plain
// self-registering IIFE — NOT an ES module (renderUrl scripts are <script>
// loads, unlike the AppUILazyFeature dialog bundles). Deps are globals already
// present when a preview runs: window.RemoteWsPreviewers, AppUILifecycle,
// DOMParser, fetch. `esc` is defined locally here (the core partial's `esc` is
// not in this script's scope).
(function () {
  "use strict";
  var registry = (typeof window !== "undefined") && window.RemoteWsPreviewers;
  if (!registry || typeof registry.register !== "function") return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;";
    });
  }
