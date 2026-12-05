import {beginFilesView} from './lifetime.js';
import {filesState} from "./context.js";
import {state} from "../state.js";
import {_primeFleetBases} from "../fleet.js";
import {status} from "../helpers.js";
import {open} from "../open.js";
import {_renderFilesTree} from "./tree.js";
import {loadStorageFiles,openStorageFile} from "./storage.js";

export function renderFilesTab(panel) {
    const scope = beginFilesView(panel);
    panel.replaceChildren();
    _primeFleetBases();   // resolve fleet app URLs via discovery (cached)
    const host = document.createElement('div');
    host.id = 'files-list';
    host.className = 'files-list';
    host.setAttribute('aria-label', 'Files');
    panel.appendChild(host);
    // Prefer the UNIFIED tree explorer (shared AppUIFileExplorer over the
    // file_storage backend) when available — one component across all pages. It
    // opens stored files (incl. binary office docs) via the backend's readBlob →
    // the normal open() pipeline, and keeps the "This session" shortcut list.
    if (AppUI.features.FileExplorer && AppUI.features.FileBackend?.fileStorage) {
      _renderFilesTree(host);
      return;
    }
    // Prefer the SHARED FilesPanel component (search + pagination + account
    // scoping) — the viewer is its 2nd consumer (plantuml-python is the 1st).
    // Falls back to the inline list if the component didn't load.
    if (typeof FilesPanel !== 'undefined' && FilesPanel.create) {
      filesState.filesPanel = FilesPanel.create({
        host: host,
        base: (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : state.base),
        // Resolve fleet apps (file-storage) EXPLICITLY from the apps-manager
        // registry rather than guessing sibling URLs. Honour an app-provided
        // override (window.APPS_MANAGER_URL) else the component's default.
        appsManager: (window.APPS_MANAGER_URL || undefined),
        user: function () { return state.currentUser; },
        onStatus: message => {if (scope.current()) status(message);},
        onOpen: function (f /*, blob */) { if (scope.current()) openStorageFile(f); },
        onOpenSession: function (f) { if (scope.current() && f.source !== state.source) open(null, f.source); },
      });
      filesState.filesPanel.setCurrent(state.source);
      // Seed the session list with anything already opened this session.
      filesState.sessionFiles.slice().reverse().forEach(function (f) { filesState.filesPanel.addSessionFile(f.name, f.source); });
      return;
    }
    renderFilesList();
  }

export function renderFilesList() {
    const host = document.getElementById('files-list');
    if (!host || !filesState.scope?.current()) return;
    filesState.listScope?.destroy();
    const scope = AppUI.services.lifecycle.createViewScope({host, parent: filesState.scope});
    filesState.listScope = scope;
    host.replaceChildren();

    // Section 1: files opened this session.
    const sessHdr = document.createElement('div');
    sessHdr.className = 'files-section-hdr'; sessHdr.textContent = 'This session';
    host.appendChild(sessHdr);
    if (!filesState.sessionFiles.length) {
      const hint = document.createElement('p');
      hint.className = 'doc-hint'; hint.style.padding = '4px 8px';
      hint.textContent = 'Files you open this session appear here.';
      host.appendChild(hint);
    } else {
      filesState.sessionFiles.forEach(f => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'file-item' + (f.source === state.source ? ' is-current' : '');
        btn.title = f.source;
        const nm = document.createElement('span'); nm.className = 'file-name'; nm.textContent = f.name;
        const pt = document.createElement('span'); pt.className = 'file-path'; pt.textContent = f.source;
        btn.append(nm, pt);
        btn.addEventListener('click', () => { if (scope.current() && f.source !== state.source) open(null, f.source); }, {signal: scope.signal});
        host.appendChild(btn);
      });
    }

    // Section 2: the current user's files in file_storage.
    const stHdr = document.createElement('div');
    stHdr.className = 'files-section-hdr';
    stHdr.textContent = 'File storage · ' + state.currentUser;
    host.appendChild(stHdr);
    const stHost = document.createElement('div');
    stHost.id = 'files-storage'; host.appendChild(stHost);
    stHost.innerHTML = '<p class="doc-hint" style="padding:4px 8px">loading…</p>';
    loadStorageFiles(scope.signal).then(files => {
      if (!scope.current()) return;
      stHost.replaceChildren();
      if (files === null) {
        stHost.innerHTML = '<p class="doc-hint" style="padding:4px 8px">file storage unreachable.</p>';
        return;
      }
      if (!files.length) {
        stHost.textContent = 'No files for ' + state.currentUser + '.';
        return;
      }
      files.forEach(f => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'file-item';
        btn.title = f.name + (f.shared ? ' (shared)' : '');
        const nm = document.createElement('span'); nm.className = 'file-name';
        nm.textContent = (f.name || '').split('/').pop();
        const pt = document.createElement('span'); pt.className = 'file-path';
        pt.textContent = f.name + (f.shared ? '  · shared' : '');
        btn.append(nm, pt);
        btn.addEventListener('click', () => {if (scope.current()) openStorageFile(f);}, {signal: scope.signal});
        stHost.appendChild(btn);
      });
    });
  }
