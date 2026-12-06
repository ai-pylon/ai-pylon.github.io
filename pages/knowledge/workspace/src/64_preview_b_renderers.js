    var _documentPreview = _createDocumentPreview({
      box: box, name: name, path: path, state: state, api: api, sshUrl: sshUrl, esc: esc,
      jpost: jpost, fail: fail, getPreviewKey: function () { return prevKey; },
      attachSlideSync: function () { _slideSync.attach(); },
      _printEmailCopy: _printEmailCopy, _installPreviewImgRetry: _installPreviewImgRetry,
      _fmtBytes: _fmtBytes,
    });
    var showDocHtml = _documentPreview.showDocHtml;
    var showImage = _documentPreview.showImage;
    var showImageUrl = _documentPreview.showImageUrl;

    function fail(m) { box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">' + esc(m) + '</div>'; }

    // "Fetch now" UI for an UNFETCHED reference node (imported source that was
    // never downloaded — e.g. a document-store link imported before a credential
    // existed). Downloads it via /v1/ws/add-source (which uses the stored
    // credential) into the SAME folder, then re-previews the now-real file.
    var _renderFetchNow = _createReferencePreview({ path, workspaceRoot, box, esc, name, jpost, state, previewFile, sshUrl, credsDialog });

    var showMediaUrl = _createMediaPreview({
      box: box, api: api, sshUrl: sshUrl, esc: esc, jpost: jpost,
      refreshWorkspace: function () {
        if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh();
      },
    }).showMediaUrl;

    // LAYOUT (Split/Source/Preview) + PREVIEWER (which renderer) selectors.
    var layoutSel = document.getElementById("ws-layout");
    var prevSel = document.getElementById("ws-prevsel");
    var applyLayout = _createPreviewLayout({ srcEl, host, box, state, _sourceEditor, layoutSel, _setUrlParam, isText, _layoutPref });

    // Render the preview pane with the chosen PREVIEWER — dispatched through the
    // PREVIEWER_PLUGINS registry (adding a previewer needs no change here).
    var renderWith = _createPreviewRenderer({ box, name, path, _plugin, _frontmatterArgs, showDocHtml, fail, api, sshUrl, loadMarked, _mdToHtmlUml, _renderPlantumlBlocks, _renderPlantumlWhole, _renderZipTree, _renderZipTable, _resolveRenderer, _loadingHtml,
      getSource: function () { return _sourceEditor.text; }, supersedeDiagrams: function () { _umlGen++; } });
    if (prevSel) prevSel.onchange = function () {
      // The URL ?previewer= ALWAYS reflects the active previewer (so it's
      // shareable + the address bar is honest). TEXT files also PERSIST the
      // choice per-ext (session default); OFFICE files don't persist (sysdoc
      // stays the default on a fresh open of another office file — the param is
      // cleared when a different file opens, see previewFile).
      try { _setUrlParam("previewer", prevSel.value); } catch (e) {}
      if (!isOffice) { _rememberPreviewer(name, prevSel.value); }
      renderWith(prevSel.value);
    };

    // EDIT + SAVE: make the CodeMirror source writable and persist via the VFS
    // write op (same backend the Workspace tree uses). Edit → unlocks the editor
    // + forces Source layout so you can type; Save → POST /v1/vfs/write, then
    // re-render the preview from the new text.
    _createPreviewEditing({ host, _sourceEditor, layoutSel, applyLayout, jpost, sshUrl, path, status, name, state, prevSel, renderWith, getPreviewer: function () { return curPrev; } });

    // ETag-aware preview fetch: the pod caches the ~4s office conversion
    // server-side keyed on the file's mtime+size, AND returns an ETag so the
    // BROWSER can reuse its own copy on a 304. One request handles all kinds.
