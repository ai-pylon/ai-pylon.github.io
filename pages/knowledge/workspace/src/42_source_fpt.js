  // ===== FPT item RENDER group (LAZY) =====================================
  // The ~600-line FPT render/fetch/dialog group (renderFptItem +
  // _renderFptItemUncached + hierarchy buttons + item fetch/save/dialog) moved
  // to fpt-view-src/*.js and loads ON FIRST USE via AppUILazyFeature
  // (WORKSPACE_IMPROVEMENTS_NEXT #4) so it never parses at page load — an FPT
  // .json preview or the Code & Trackers FPT payload triggers the load. These
  // thin stubs stay eager so the (already-async) call sites keep working. The
  // SYNC-RETURN program picker (_createFptProgramPicker, src/42_source_fpt_-
  // program_picker.js) stays EAGER (its return object is used synchronously).
  // The estimate/extra-field APPENDERS (formerly 42_source_fpt_estimates/_fields.js)
  // MOVED INTO fpt-view-src (NEXT2 #4) so they no longer parse at page load — they
  // only run from renderFptItem, which already lives in the lazy feature.
  // Bump the feature URL (fpt-view.js?v=N) when the output changes.
  var _fptViewFeature;
  function _fptViewFeat() {
    if (!_fptViewFeature) _fptViewFeature = AppUILazyFeature.create({
      src: "fpt-view.js?v=2",
      initialize: function (module) {
        return module.createFptView({
          esc: esc, jget: jget, status: status,
          _fptItemUrl: (typeof _fptItemUrl === "function" ? _fptItemUrl : function () { return null; }),
          _dlgOpen: _dlgOpen,
          _saveToWorkspace: (typeof _saveToWorkspace === "function" ? _saveToWorkspace : function () {}),
          _suggestName: (typeof _suggestName === "function" ? _suggestName : function (a, b) { return String(b || "item") + ".json"; })
        });
      }
    });
    return _fptViewFeature;
  }

  // ASYNC accessor: resolve the lazy FPT view feature → its {renderFptItem,
  // wireFptHierButtons, fetchItem, openItemDialog, fetchAndSave}. Callers that
  // need to render await this, then call the returned methods (renderFptItem's
  // HTML is used synchronously INSIDE the resolved callback). Returns a Promise.
  function _fptView() { return _fptViewFeat().load(); }

  // Thin eager proxies for the button-wired entry points (fired from a hierarchy
  // row's onclick inside already-rendered HTML — async is fine). The render-time
  // entry points (renderFptItem/wireFptHierButtons) are NOT proxied here because
  // their HTML return is used synchronously; their callers (the FPT previewer in
  // 15_preview2a + the Code & Trackers FPT branch in 43_source_services) await
  // _fptView() and call feat.renderFptItem / feat.wireFptHierButtons directly.
  function openFptItemDialog(idOrPath) {
    _fptView().then(function (f) { f.openItemDialog(idOrPath); })
      .catch(function (e) { status("FPT view failed to load: " + (e && e.message)); });
  }
  function _fptFetchAndSave(idOrPath) {
    _fptView().then(function (f) { f.fetchAndSave(idOrPath); })
      .catch(function (e) { status("FPT view failed to load: " + (e && e.message)); });
  }
  // _fptFetchItem is called by the previewer's ↻ Refresh handler (async) — proxy
  // it to the lazy feature's fetchItem (same (idOrPath, cb, force) contract).
  function _fptFetchItem(idOrPath, cb, force) {
    _fptView().then(function (f) { f.fetchItem(idOrPath, cb, force); })
      .catch(function (e) { cb(null, (e && e.message) || "FPT view failed to load"); });
  }
