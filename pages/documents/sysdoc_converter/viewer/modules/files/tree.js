import {filesState} from "./context.js";
import {state} from "../state.js";
import {status} from "../helpers.js";
import {open} from "../open.js";
import {_openTreeFile} from "./storage.js";
import {_getVwRouter} from "./resume.js";

export function _renderFilesTree(host) {
    const scope = filesState.scope;
    host.replaceChildren();
    var sessHdr = document.createElement('div');
    sessHdr.className = 'files-section-hdr'; sessHdr.textContent = 'This session';
    host.appendChild(sessHdr);
    var sessWrap = document.createElement('div');
    host.appendChild(sessWrap);
    function _renderSession() {
      sessWrap.replaceChildren();
      if (!filesState.sessionFiles.length) {
        var hint = document.createElement('p'); hint.className = 'doc-hint'; hint.style.padding = '4px 8px';
        hint.textContent = 'Files you open this session appear here.'; sessWrap.appendChild(hint); return;
      }
      filesState.sessionFiles.forEach(function (f) {
        var btn = document.createElement('button'); btn.type = 'button';
        btn.className = 'file-item' + (f.source === state.source ? ' is-current' : ''); btn.title = f.source;
        var nm = document.createElement('span'); nm.className = 'file-name'; nm.textContent = f.name;
        btn.appendChild(nm);
        btn.addEventListener('click', function () { if (scope.current() && f.source !== state.source) open(null, f.source); });
        sessWrap.appendChild(btn);
      });
    }
    _renderSession();
    var stHdr = document.createElement('div');
    stHdr.className = 'files-section-hdr'; stHdr.textContent = 'File storage · ' + state.currentUser;
    host.appendChild(stHdr);
    var treeHost = document.createElement('div');
    treeHost.style.cssText = 'flex:1;min-height:160px;overflow:auto';
    host.appendChild(treeHost);
    var store = AppUI.features.FileBackend.fileStorage({
      user: function () { return state.currentUser; },
      base: (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : state.base),
      appsManager: (window.APPS_MANAGER_URL || undefined),
    });
    var tplStore = AppUI.features.FileBackend.fileStorage({
      user: 'common',
      base: (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : state.base),
      appsManager: (window.APPS_MANAGER_URL || undefined),
    });
    filesState._filesTree = AppUI.features.FileExplorer.create({
      container: treeHost,
      signal: scope.signal,
      roots: [
        { name: 'My storage (' + state.currentUser + ')', path: '', icon: '📁', writable: true, backend: store },
        // Shared, READ-ONLY Templates root — the shared `common` account scoped
        // to the sysdoc_editor/templates subfolder (root `path` = listing prefix;
        // server enforces no writes into 'common').
        { name: 'Templates', path: 'sysdoc_editor/templates', icon: '📚', writable: false,
          data: { writable: false, templatesRoot: true }, backend: tplStore },
      ],
      onSelect: function (file) { if (scope.current()) _openTreeFile(file, store); },
      onNotice: function (m) { if (scope.current()) status(m); },
    });
    filesState._filesTree.refreshSession = _renderSession;
    // Resume the file named in the URL after a refresh — ONLY if the load-time
    // onReady resume hasn't already opened it (avoids a double-open when the
    // user later visits the Files tab). The onReady resume (_resumeViewerFile-
    // FromUrl) handles the common path; this covers the case where onReady ran
    // before the explorer bundle was ready.
    try {
      var _wf = _getVwRouter() && _getVwRouter().get('file');
      if (_wf && !filesState._vwResumed && !state.source) { filesState._vwResumed = true; _openTreeFile({ path: _wf, name: _wf.split('/').pop() }, store); }
    } catch (e) { /* best-effort */ }
  }
