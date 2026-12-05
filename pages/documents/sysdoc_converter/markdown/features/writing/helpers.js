import { writingState } from "./context.js";

export function getEditor() { return writingState.host && writingState.host.buffer; }

export function getSelection() {
    // Try CodeMirror first
    var cmEl = document.querySelector('.CodeMirror');
    if (cmEl && cmEl.CodeMirror && cmEl.offsetParent !== null) {
      var cm = cmEl.CodeMirror;
      var sel = cm.getSelection();
      if (sel) {
        var from = cm.getCursor('from'), to = cm.getCursor('to');
        var startOffset = cm.indexFromPos(from), endOffset = cm.indexFromPos(to);
        return { start: startOffset, end: endOffset, text: sel, source: cm.getValue(), identity: writingState.host.identity() };
      }
      return null;
    }
    // Fallback to textarea
    var ed = getEditor();
    if (!ed) return null;
    var start = ed.selectionStart, end = ed.selectionEnd;
    if (start === end) return null;
    return { start: start, end: end, text: ed.value.slice(start, end), source: ed.value, identity: writingState.host.identity() };
  }

export function flash(msg) {
    if (window._docEditorShell) window._docEditorShell.setStatus(msg);
    else AppUI.setStatus(msg);
  }

export function api(tool, params) {
    return writingState.host.api(tool, params, {signal: writingState.scope.signal}).catch(e => ({_error:e.message}));
  }
export const esc = value => AppUI.utils.text.esc(value ?? "");

