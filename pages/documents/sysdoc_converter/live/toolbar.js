/* SysDoc Live Editor — Toolbar: content-top area + status bar */

SDE.renderToolbar = function(el) {
  SDE.loadConversionTargets();
  const dirty = SDE.STATE.dirty ? ' \u25CF' : '';
  const fname = SDE._conversionEscape(SDE.STATE.filename || 'Document workspace');
  const draft = SDE._isConvertedSource?.();
  const docx = SDE._isNativeDocx?.();
  const pptx = SDE._isNativePptx?.();
  const saveLabel = draft ? 'Save draft' : (docx ? 'Save DOCX' : (pptx ? 'Save PPTX' : 'Save'));
  const draftHint = draft
    ? '<span class="editor-mode-hint" title="Changes are saved as a separate Markdown draft and will not overwrite the source Office document">Markdown draft</span>'
    : (docx ? '<span class="editor-mode-hint editor-mode-native" title="Text edits are patched into the source DOCX package when saved">Native DOCX</span>'
      : (pptx ? '<span class="editor-mode-hint editor-mode-native" title="Text edits are patched into the original PPTX slide package when saved">Native PPTX</span>' : ''));
  const hiddenCount = Number.isInteger(SDE._docxHiddenRunCount) ? SDE._docxHiddenRunCount : null;
  const hiddenUnavailable = hiddenCount === 0;
  const hiddenLabel = hiddenUnavailable ? 'No hidden text' : (SDE._showHiddenDocx ? 'Hide hidden' : 'Show hidden');
  const hiddenTitle = hiddenUnavailable
    ? 'This DOCX has no hidden text or hidden content controls'
    : `Show or hide hidden Word content${hiddenCount == null ? '' : ` (${hiddenCount} runs)`}`;
  const docxTools = docx ? `<span class="separator"></span>
    <button type="button" data-docx-replace title="Find and replace in the whole document (Ctrl+H)">Find / replace</button>
    <button type="button" data-docx-display-toggle="hidden" class="${SDE._showHiddenDocx ? 'active' : ''}" aria-pressed="${SDE._showHiddenDocx}" title="${hiddenTitle}"${hiddenUnavailable ? ' disabled' : ''}>${hiddenLabel}</button>
    <button type="button" data-docx-display-toggle="crop" class="${SDE._showDocxCropMarks ? 'active' : ''}" aria-pressed="${SDE._showDocxCropMarks}" title="Show or hide page margin crop marks">${SDE._showDocxCropMarks ? 'Hide crop marks' : 'Show crop marks'}</button>` : '';
  const disabled = !SDE.STATE.currentPath || SDE._conversion.busy ? 'disabled' : '';
  const mode = draft ? 'Editing a separate Markdown draft. Export uses this draft.'
    : (docx || pptx) ? 'Editing the original Office document. Save applies your edits before export.'
    : SDE.STATE.currentPath ? 'Editing document source. Preview reflects your edits.' : 'Create a PPTX or DOCX from a template, then edit its slides or pages live.';
  el.innerHTML = `<div class="sde-document-heading"><div><strong>${fname}</strong>${draftHint}${dirty ? '<span class="dirty-indicator">Modified</span>' : ''}</div><p>${mode}</p></div>
  <div class="editor-toolbar">
    <button onclick="SDE.openFilePicker?.()" title="Open a file (or drop one anywhere)">Open…</button>
    <button onclick="SDE.downloadEdited?.()" ${disabled} title="Download edited file (Ctrl+S)">Download</button>
    <button onclick="SDE.undo()" ${disabled} title="Undo (Ctrl+Z)">Undo</button>
    <button onclick="SDE.redo()" ${disabled} title="Redo (Ctrl+Y)">Redo</button>
    <span class="separator"></span>
    <button onclick="SDE.refreshDocumentPreview()" ${disabled}>Refresh preview</button>
    <a class="sde-viewer-link" href="${window.SysDocRuntime?.viewer || "/pages/documents/sysdoc_editor/viewer/"}${SDE.STATE.currentPath ? '?path=' + encodeURIComponent(SDE.STATE.currentPath) : ''}">Open viewer ↗</a>
    <span class="separator"></span>
    ${SDE.STATE.format === 'marp' || draft ? '<button onclick="SDE.insertSlide()" title="Insert slide (Ctrl+Enter)">+ Slide</button>' : ''}
    ${docxTools}
  </div>${SDE.STATE.currentPath ? SDE.conversionControls() : ''}`;
  SDE.bindConversionControls(el);
  el.querySelector('[data-docx-display-toggle="hidden"]')
    ?.addEventListener('click', SDE.toggleHiddenText);
  el.querySelector('[data-docx-display-toggle="crop"]')
    ?.addEventListener('click', SDE.toggleCropMarks);
  el.querySelector('[data-docx-replace]')
    ?.addEventListener('click', () => SDE._openDocxReplace?.());
};
// Ctrl+H: find / replace in a native DOCX (once per page)
if (!SDE._docxReplaceKey) {
  SDE._docxReplaceKey = true;
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'h'
        && SDE._isNativeDocx?.() && SDE.STATE.sessionId) {
      event.preventDefault();
      SDE._openDocxReplace?.();
    }
  });
}

// Word count for the status bar. Derived from the rendered preview text
// (what the author actually sees). Cached against the current preview HTML so
// repeated status-bar renders don't re-walk the DOM.
SDE._wordCount = function() {
  const html = SDE._previewHtml || '';
  if (!html.trim()) return 0;
  if (SDE._wordCountCache && SDE._wordCountCache.key === html) return SDE._wordCountCache.value;
  let text = '';
  const container = document.getElementById('preview-container');
  if (container && container.innerText && container.querySelector('.page, .slide, section')) {
    text = container.innerText;
  } else {
    // Fallback: strip tags from the rendered HTML.
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    text = tmp.textContent || '';
  }
  const value = (text.match(/\S+/g) || []).length;
  SDE._wordCountCache = {key: html, value};
  return value;
};

SDE.renderStatusBar = function(el) {
  const parts = [];
  if (!navigator.onLine) parts.push('<span style="color:#c62828;font-weight:600" title="No network connection">⚠ Offline</span>');
  if (SDE.STATE.format) parts.push(SDE.STATE.format.toUpperCase());
  if (SDE.STATE.filename) parts.push(SDE.STATE.filename);
  if (SDE.STATE.slideCount) parts.push('Pages: ' + SDE.STATE.slideCount);
  if (SDE._isConvertedSource?.()) parts.push('Markdown draft');
  if (SDE._isNativeDocx?.()) parts.push('Native DOCX editor');
  if (SDE._isNativePptx?.()) parts.push('Native PPTX editor');
  if (SDE.STATE.dirty) parts.push('<span style="color:#f57c00">Modified</span>');
  const words = SDE._wordCount();
  if (words > 0) {
    const mins = Math.max(1, Math.round(words / 200));
    parts.push(`${words.toLocaleString()} words`);
    parts.push(`<span title="Estimated reading time (~200 wpm)">~${mins} min read</span>`);
  }
  if (SDE._cm) {
    const cursor = SDE._cm.getCursor();
    parts.push(`Ln ${cursor.line + 1}, Col ${cursor.ch + 1}`);
  }
  // Events connection status — platform only. In the de-platformed container
  // there is no events daemon, so a perpetual "disconnected" dot is misleading;
  // omit it entirely.
  if (window.SysDocRuntime && SysDocRuntime.platform) {
    if (SDE._eventsConnected === true) parts.push('<span title="SSE events connected" style="color:#4caf50">\u25CF</span> Events');
    else if (SDE._eventsConnected === false) parts.push('<span title="SSE events disconnected" style="color:#999">\u25CB</span> Events');
  }
  el.innerHTML = `<div class="status-info">${parts.map(p => `<span>${p}</span>`).join('')}</div>`;
};

// Offline/online event listeners — update status bar on connectivity change
window.addEventListener('online', () => { SDE._refreshUI(); });
window.addEventListener('offline', () => { SDE._refreshUI(); });
