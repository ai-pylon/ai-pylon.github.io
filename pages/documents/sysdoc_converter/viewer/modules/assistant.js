// AI Assistant tab for the SysDoc VIEWER (read/convert) page.
//
// Thin page wiring over the SHARED doc-grounded chat helper
// (AppUIChatPanel.docContext): it supplies this page's DOM accessors — the
// rendered-doc root (shadow or #output) and the scroller — and the helper does
// the rest (chapter outline + currently-visible text + fetch-a-chapter-on-demand
// via a doc.chapter action). Read-only: no apply-to-editor hostActions.
import { state } from './state.js';
import { el } from './helpers.js';

const PROFILE_ID = 'documents/sysdoc_converter.editor';
let _mounted = false;
let _dc = null;   // the shared docContext bundle (holds the per-doc request state)

// This page's accessors for the shared helper.
function _docRootNode() { return state.docShadow || el('output') || null; }
function _scroller() { return el('output') || null; }
function _docLabel() {
  let name = '';
  try { name = (el('filename') && el('filename').textContent || '').trim(); } catch (_e) { /* no el */ }
  if (name && name !== 'No document open') return name;
  return state.source || '';
}

// Render into the right-sidebar Assistant tab panel. Called by the shell on tab
// activation; guards against a double-mount (the panel persists once mounted).
export function renderAssistantTab(panel) {
  state._activeRightTab = 'assistant';
  try { if (typeof state.saveDocState === 'function') state.saveDocState(); } catch (_e) { /* best-effort */ }
  if (_mounted && panel.querySelector('.ai-chat-input')) return;  // already live
  panel.textContent = 'Loading assistant…';
  if (!(window.AppUIAssets && window.AppUIAssets.load)) { panel.textContent = 'Assistant unavailable.'; return; }
  window.AppUIAssets.load('feedback', 'aiSidebar').then(function () {
    if (!(window.AppUIChatPanel && window.AppUIChatPanel.mountProfile && window.AppUIChatPanel.docContext)) {
      panel.textContent = 'Assistant unavailable (aiSidebar bundle did not load).';
      return;
    }
    panel.textContent = '';
    _dc = window.AppUIChatPanel.docContext({
      getRoot: _docRootNode,
      getScroller: _scroller,
      docLabel: _docLabel,
      idPrefix: 'sysdoc-h-',
      kind: 'document',
    });
    window.AppUIChatPanel.mountProfile(panel, PROFILE_ID, {
      system: _dc.system,              // reader that can pull chapters (not the slide generator)
      context: _dc.context,
      onAction: _dc.onAction,          // doc.chapter → stage text + scroll
      examplePrompts: _dc.examplePrompts,
      hideHeader: true,
      ensureBundle: false,   // we just loaded it
      configKey: 'pages/sysdoc_viewer',
    });
    _mounted = true;
  }).catch(function () { panel.textContent = 'Assistant failed to load.'; });
}

// Reset fetched-chapter staging when a different document opens (so stale
// chapter text from a prior doc never leaks into the new doc's context).
export function resetAssistantDoc() { try { if (_dc && _dc.reset) _dc.reset(); } catch (_e) { /* not mounted */ } }
