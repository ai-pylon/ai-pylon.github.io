// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
SDE._refreshUI = function() {
  SDE._syncPageList?.();
  // Toolbar
  const toolbarEl = document.getElementById('app-content-top');
  if (toolbarEl) SDE.renderToolbar(toolbarEl);
  // Status bar
  const statusEl = document.querySelector('.ai-app-status-main');
  if (statusEl) SDE.renderStatusBar(statusEl);
  // Properties panel (re-render active tab content)
  const propsPanel = document.querySelector('.sidebar-tab-panel.active .props-panel, .props-panel');
  if (propsPanel) {
    const container = propsPanel.parentElement;
    if (container) SDE.renderProperties(container);
  }
};

// Save: works with or without daemon
// A saved Office package carries the integrity check of what was written: warn when Office would have to repair it.
SDE._warnPackageCheck = function(r, kind) {
  const c = r?.check;
  if (!c || c.ok || !window.AppUINotifications) return;
  const first = (c.errors || [])[0];
  AppUINotifications.show(`Saved, but the ${kind} has ${c.error_count || (c.errors || []).length} package problem(s)`
    + (first ? `: ${first.message}${first.fix ? ' - ' + first.fix : ''}` : '') + '. PowerPoint / Word may offer to repair it.', 'warn', 8000);
};
// The integrity check of a save runs AFTER the save replied (editor.save -> check_pending): fetch it without holding the
// save path up, and warn when Office would have to repair the file.
SDE._followSaveCheck = function(r, kind) {
  if (r?.check) return SDE._warnPackageCheck(r, kind);
  if (!r?.check_pending) return;
  const sid = SDE.STATE.sessionId;
  SDE.callTool('editor.save_check', { session_id: sid, wait: 20 })
    .then((c) => { if (c?.check && sid === SDE.STATE.sessionId) SDE._warnPackageCheck(c, kind); })
    .catch(() => {});
};
SDE.save = async function() {
  if (SDE._isNativePptx() && SDE.STATE.sessionId) {
    await SDE._flushPptxEdits();
    const r = await SDE.callTool('editor.save', { session_id: SDE.STATE.sessionId });
    if (r?.ok) {
      SDE.STATE.dirty = false;
      SDE._refreshUI?.();
      if (window.AppUINotifications) AppUINotifications.show('Saved PPTX by patching original text runs', 'success');
      SDE._followSaveCheck(r, 'deck');
    } else if (window.AppUINotifications) {
      AppUINotifications.show('Could not save PPTX: ' + (r?.error || 'unknown error'), 'error');
    }
  } else if (SDE._isNativeDocx() && SDE.STATE.sessionId) {
    await SDE._flushDocxEdits();
    const r = await SDE.callTool('editor.save', { session_id: SDE.STATE.sessionId });
    if (r?.ok) {
      SDE.STATE.dirty = false;
      SDE._refreshUI?.();
      if (window.AppUINotifications) AppUINotifications.show('Saved DOCX without rebuilding the document package', 'success');
      SDE._followSaveCheck(r, 'document');
    } else if (window.AppUINotifications) {
      AppUINotifications.show('Could not save DOCX: ' + (r?.error || 'unknown error'), 'error');
    }
  } else if (SDE._isConvertedSource() && SDE._cm && SDE.STATE.draftPath) {
    const r = await SDE.callTool('file.write', {
      path: SDE.STATE.draftPath,
      content: SDE._cm.getValue(),
    });
    if (r && !r.error && !r._error && r.ok !== false) {
      SDE.STATE.dirty = false;
      SDE.STATE.draftSaved = true;
      SDE._refreshUI?.();
      if (window.AppUINotifications) AppUINotifications.show('Saved editable draft: ' + SDE.STATE.draftPath.split('/').pop(), 'success');
    } else if (window.AppUINotifications) {
      AppUINotifications.show('Could not save editable draft: ' + (r?.error || r?._error || 'unknown error'), 'error');
    }
  } else if (SDE.STATE.sessionId) {
    // Daemon mode
    const r = await SDE.callTool('editor.save', { session_id: SDE.STATE.sessionId });
    if (r.ok) {
      SDE.STATE.dirty = false;
      SDE._refreshUI?.();
      if (window.AppUINotifications) AppUINotifications.show('Saved', 'success');
    }
  } else if (SDE._cm && SDE.STATE.currentPath) {
    // Direct mode: write file
    const content = SDE._cm.getValue();
    const r = await SDE.callTool('file.write', { path: SDE.STATE.currentPath, content });
    if (r && !r.error && !r._error && r.ok !== false) {
      SDE.STATE.dirty = false;
      SDE._refreshUI?.();
      if (window.AppUINotifications) AppUINotifications.show('Saved: ' + SDE.STATE.filename, 'success');
    } else {
      if (window.AppUINotifications) AppUINotifications.show('Save failed: ' + (r?.error || r?._error || 'unknown error'), 'error');
    }
  }
};
