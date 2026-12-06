  // Preview layout and edit/save controls; caller retains renderer dispatch.
  function _createPreviewLayout({ srcEl, host, box, state, _sourceEditor, layoutSel, _setUrlParam, isText, _layoutPref }) {
    function applyLayout(mode) {
      if (!srcEl) return;
      var r = host.querySelector("#ws-resizer");
      if (mode === "source") { srcEl.style.display = ""; srcEl.style.width = "100%"; srcEl.style.borderRight = "none"; box.style.display = "none"; if (r) r.style.display = "none"; }
      else if (mode === "rendered") { srcEl.style.display = "none"; if (r) r.style.display = "none"; box.style.display = ""; }
      else { srcEl.style.display = ""; srcEl.style.width = (state._prevSplit || 48) + "%"; srcEl.style.borderRight = "1px solid var(--border,#3f4147)"; box.style.display = ""; if (r) r.style.display = ""; }
      if (_sourceEditor.editor && mode !== "rendered") setTimeout(function () { try { _sourceEditor.editor.refresh(); } catch (e) {} }, 0);
    }
    if (layoutSel) layoutSel.onchange = function () {
      try { _ls.set("prevLayout", layoutSel.value); } catch (e) {}
      try { _setUrlParam("layout", layoutSel.value); } catch (e) {}
      applyLayout(layoutSel.value);
    };
    // Apply the preferred layout immediately for TEXT files (Office/image are
    // preview-only regardless). Default = Preview (not Split).
    if (isText) { try { applyLayout(_layoutPref); } catch (e) {} }

    return applyLayout;
  }
  function _createPreviewEditing({ host, _sourceEditor, layoutSel, applyLayout, jpost, sshUrl, path, status, name, state, prevSel, renderWith, getPreviewer }) {
    var editBtn = host.querySelector("#ws-edit");
    var saveBtn = document.getElementById("ws-save");
    var _editing = false;
    function setEditing(on) {
      _editing = on;
      if (editBtn) editBtn.textContent = on ? "👁 View" : "✏ Edit";
      if (saveBtn) saveBtn.style.display = on ? "" : "none";
      if (_sourceEditor.editor) { try { _sourceEditor.editor.setOption("readOnly", !on); } catch (e) {} if (on) { try { _sourceEditor.editor.focus(); } catch (e) {} } }
      if (on && layoutSel && layoutSel.value === "rendered") { layoutSel.value = "split"; applyLayout("split"); }
    }
    if (editBtn) editBtn.onclick = function (e) { e.preventDefault(); setEditing(!_editing); };
    if (saveBtn) saveBtn.onclick = function (e) {
      e.preventDefault();
      var txt = _sourceEditor.editor ? _sourceEditor.editor.getValue() : _sourceEditor.text;
      saveBtn.textContent = "saving…";
      jpost("/v1/vfs/write", { url: sshUrl(path), content: txt }).then(function (r) {
        saveBtn.textContent = "💾 Save";
        if (r.ok && r.j && r.j.ok) {
          _sourceEditor.text = txt;
          _sourceEditor.setDirty(false);
          status("saved " + name);
          state._prevCache = state._prevCache || {}; delete state._prevCache[sshUrl(path)];   // bust the cached preview
          if (state._wsBackend && state._wsBackend.__id) { /* tree may show new mtime on next list */ }
          if (prevSel) renderWith(prevSel.value); else renderWith(getPreviewer());   // refresh rendered pane
        } else {
          status("save failed: " + ((r.j && r.j.error) || r.status));
        }
      }).catch(function (err) { saveBtn.textContent = "💾 Save"; status("save failed: " + err.message); });
    };

    return setEditing;
  }
