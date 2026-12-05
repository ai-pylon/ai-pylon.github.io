import { state } from "./state.js";
import { _applySidetextLayout } from "./navigation.js";
import { el } from "./helpers.js";
import { exportSideText, refreshSideText, refreshSideTextDebounced } from "./side-text.js";
import { renderContentTop } from "./regions.js";

export function mountContent(elx) {
      const scope = AppUI.services.lifecycle.createViewScope({host: elx});
      const top = document.createElement('div'); top.id = 'viewer-top';
      elx.appendChild(top);
      renderContentTop(top);
      // A split wrapper I fully control (the shell owns #app-content-body + may
      // reset its classes, so the row layout must live on MY element). #output +
      // the text pane are children; CSS flips it to a row in 'sidetext' mode.
      const splitWrap = document.createElement('div');
      splitWrap.id = 'viewer-split';
      elx.appendChild(splitWrap);
      const out = document.createElement('section');
      out.id = 'output';
      out.setAttribute('role', 'region');
      out.setAttribute('aria-label', 'Converted document');
      out.innerHTML = '<div class="empty"><h2>A reading space for your documents</h2>' +
        '<p>Open a DOCX, PPTX, PDF, Markdown or image to convert and read it here.</p>' +
        '<button type="button" id="viewer-open-btn" class="viewer-open-btn">Open a file…</button>' +
        '<p class="viewer-drop-hint">or drag a document anywhere on this window</p></div>';
      splitWrap.appendChild(out);
      // Wire the empty-state Open button to the hidden file input.
      const openBtn = out.querySelector('#viewer-open-btn');
      if (openBtn) scope.listen(openBtn, 'click', () => el('file-input')?.click());
      // "Slides + Text" split: a self-contained TEXT pane shown ALONGSIDE #output
      // (slides left, text right) in the 'sidetext' view mode. Independent of the
      // main #output view/convert state — it runs its OWN converter job for the
      // chosen format so the existing slide/text views are untouched.
      const sidetext = document.createElement('section');
      sidetext.id = 'viewer-sidetext';
      sidetext.hidden = true;
      sidetext.setAttribute('aria-label', 'Document as text');
      sidetext.innerHTML =
        '<div id="sidetext-bar" class="sidetext-bar">' +
        '<label class="sidetext-lbl">Text<select id="sidetext-format" class="sidetext-sel">' +
        '<option value="md">Markdown</option>' +
        '<option value="md-marp">Markdown (Marp)</option>' +
        '<option value="txt">Plain text</option>' +
        '<option value="json">JSON</option>' +
        '</select></label>' +
        '<button type="button" id="sidetext-export" class="sidetext-btn" title="Download the shown text">Export</button>' +
        '</div>' +
        '<div id="sidetext-body" class="sidetext-body"><p class="doc-hint" style="padding:10px">Open a document to see its text here.</p></div>';
      splitWrap.appendChild(sidetext);
      // Wire the sidetext controls.
      const sf = sidetext.querySelector('#sidetext-format');
      if (sf) scope.listen(sf, 'change', () => { try { AppUI.utils.storage.set('sysdoc_viewer.sidetext_format', sf.value); } catch (e) {} refreshSideTextDebounced(); });
      const sx = sidetext.querySelector('#sidetext-export');
      if (sx) scope.listen(sx, 'click', exportSideText);
      try { const _sfv = AppUI.utils.storage.get('sysdoc_viewer.sidetext_format'); if (_sfv && sf) sf.value = _sfv; } catch (e) {}
      // Apply the Slides+Text layout now if that mode was restored from storage.
      try { _applySidetextLayout(); if (state.viewMode === 'sidetext' && state.source) refreshSideText(); } catch (e) {}
      // Visually-hidden live region: announces the current slide to screen
      // readers on navigation (the slides themselves are graphical).
      const live = document.createElement('div');
      live.id = 'sr-live';
      live.className = 'sr-only';
      live.setAttribute('aria-live', 'polite');
      live.setAttribute('aria-atomic', 'true');
      elx.appendChild(live);
      return () => scope.destroy();
    }
