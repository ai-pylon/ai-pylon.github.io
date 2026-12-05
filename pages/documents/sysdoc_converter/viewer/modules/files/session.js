import {filesState} from "./context.js";
import {renderFilesList} from "./view.js";

export function _refreshFiles() {
    if (filesState.scope && !filesState.scope.current()) {filesState.scope.destroy(); return;}
    if (filesState._filesTree) { if (filesState._filesTree.refreshSession) filesState._filesTree.refreshSession(); if (filesState._filesTree.refresh) filesState._filesTree.refresh(); }
    else if (filesState.filesPanel) filesState.filesPanel.refresh();
    else renderFilesList();
  }

export function recordSessionFile(name, src) {
    if (!src) return;
    const i = filesState.sessionFiles.findIndex(f => f.source === src);
    if (i >= 0) filesState.sessionFiles.splice(i, 1);
    filesState.sessionFiles.unshift({ name: name || src.split(/[\\/]/).pop(), source: src });
    if (filesState._filesTree && filesState._filesTree.refreshSession) { filesState._filesTree.refreshSession(); }
    else if (filesState.filesPanel) { filesState.filesPanel.addSessionFile(name, src); filesState.filesPanel.setCurrent(src); }
    else renderFilesList();
  }
