/* Live format; ordered classic script for standalone exports. */
(function(){
SDE._liveRunIsBold = function(run) {
    return Number.parseInt(getComputedStyle(run).fontWeight, 10) >= 600
      || getComputedStyle(run).fontWeight === 'bold';
  };

SDE._liveRunIsItalic = function(run) {
    return getComputedStyle(run).fontStyle === 'italic';
  };

SDE._refreshLiveEditToolbar = function() {
    const root = SDE._liveEditRoot;
    if (!root?.isConnected) return;
    const runs = SDE._getLiveSelectedRuns();
    const native = SDE._isNativeDocx?.() || SDE._isNativePptx?.();
    const controls = root.querySelectorAll('[data-live-format]');
    controls.forEach((control) => { control.disabled = !native || !runs.length; });
    root.querySelector('[data-live-format="bold"]')?.classList.toggle(
      'active', runs.length > 0 && runs.every(SDE._liveRunIsBold),
    );
    root.querySelector('[data-live-format="italic"]')?.classList.toggle(
      'active', runs.length > 0 && runs.every(SDE._liveRunIsItalic),
    );
    const size = root.querySelector('[data-live-format="font_size"]');
    if (size && runs.length) {
      const points = Math.round(parseFloat(getComputedStyle(runs[0]).fontSize) * 72 / 96);
      if (Array.from(size.options).some((option) => Number(option.value) === points)) {
        size.value = String(points);
      } else {
        size.value = '';
      }
    }
  };

SDE._applyLiveRunStyle = function(run, changes) {
    if (Object.hasOwn(changes, 'bold')) run.style.fontWeight = changes.bold ? '700' : '400';
    if (Object.hasOwn(changes, 'italic')) run.style.fontStyle = changes.italic ? 'italic' : 'normal';
    if (Object.hasOwn(changes, 'font_size')) run.style.fontSize = `${changes.font_size}pt`;
  };

SDE._updateDocxPreviewRunFormat = function(paragraph, run, changes) {
    const container = document.getElementById('preview-container');
    if (!container) return;
    container
      .querySelectorAll(`[data-source-para="${paragraph}"] [data-source-run="${run}"]`)
      .forEach((element) => SDE._applyLiveRunStyle(element, changes));
    SDE._setPreviewHtml?.(container.innerHTML);
    SDE._refreshPreviewJson?.();
  };

SDE.applyLiveRunFormat = async function(kind, value) {
    const viewScope = SDE.LiveEditUI.get(SDE._liveEditRoot);
    if (viewScope && !viewScope.current()) return;
    const runs = SDE._getLiveSelectedRuns();
    if (!runs.length) {
      AppUI.components.Toast?.info?.('Select or place the caret in text first.');
      return;
    }
    const sessionId = SDE.STATE.sessionId, generation = SDE._openGeneration;
    const currentDocument = () => SDE.STATE.sessionId === sessionId && SDE._openGeneration === generation;
    const isDocx = SDE._isNativeDocx?.();
    const isPptx = SDE._isNativePptx?.();
    if (!isDocx && !isPptx) return;

    let changes;
    if (kind === 'bold') changes = { bold: !runs.every(SDE._liveRunIsBold) };
    else if (kind === 'italic') changes = { italic: !runs.every(SDE._liveRunIsItalic) };
    else if (kind === 'font_size') changes = { font_size: Number(value) };
    else return;
    if (!Number.isFinite(changes.font_size ?? 12)) return;

    // Keep debounced text changes ordered before direct XML formatting changes.
    if (isDocx) await SDE._flushDocxEdits?.();
    if (isPptx) await SDE._flushPptxEdits?.();

    if (!currentDocument()) return;
    const updatedSlides = new Set(); let changed = false;
    for (const run of runs) {
      if (!currentDocument()) return;
      const params = isDocx
        ? {
            session_id: sessionId,
            paragraph: Number(run.dataset.sourcePara),
            run: Number(run.dataset.sourceRun),
            format: changes,
          }
        : {
            session_id: sessionId,
            slide: Number(run.dataset.sourceSlide),
            shape: run.dataset.sourceShape,
            paragraph: Number(run.dataset.sourceParagraph),
            run: Number(run.dataset.sourceRun),
            format: changes,
          };
      const result = await SDE.callTool(
        isDocx ? 'editor.set_docx_run_format' : 'editor.set_pptx_run_format', params,
      );
      if (!currentDocument()) return;
      if (!result?.ok) {
        AppUI.components.Toast?.error?.(result?.error || 'Could not apply formatting.');
        continue;
      }
      changed = true;
      if (run.isConnected) SDE._applyLiveRunStyle(run, changes);
      if (isDocx) SDE._updateDocxPreviewRunFormat(params.paragraph, params.run, changes);
      if (isPptx) updatedSlides.add(params.slide);
    }
    if (isPptx) {
      for (const slide of updatedSlides) {if (!currentDocument()) return; await SDE._refreshPptxSlidePreview?.(slide);}
    }
    if (!currentDocument() || !changed) return;
    SDE.STATE.dirty = true;
    SDE._refreshUI?.();
    SDE._refreshLiveEditToolbar();
  };
})();
