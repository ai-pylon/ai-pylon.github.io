import {beginFileRead} from './lifetime.js';
import {filesState} from "./context.js";
import {state} from "../state.js";
import {fleetBase} from "../fleet.js";
import {activateSlidesTab,status} from "../helpers.js";
import {open} from "../open.js";
import {_getVwRouter} from "./resume.js";

export function _openTreeFile(node, store) {
    if (!node || !node.path) return;
    const scope = beginFileRead(filesState.scope);
    const user = state.currentUser;
    status('Loading ' + (node.name || node.path) + ' from file storage…');
    // Use the backend that OWNS this node's root (My storage vs the common
    // Templates account) — the explorer resolves it by path. Falls back to the
    // passed-in store (e.g. the URL-resume path before the tree is built).
    var be = store;
    try { if (filesState._filesTree && filesState._filesTree.backendFor) { var rb = filesState._filesTree.backendFor(node.path); if (rb) be = rb; } } catch (e) {}
    Promise.resolve(be.readBlob(node)).then(function (res) {
      if (!scope.current()) return;
      if (!res || !res.blob) { status('Could not load ' + (node.name || node.path)); return; }
      var nm = (res.name || node.name || 'file').split('/').pop();
      var p = open(new File([res.blob], nm, { type: res.blob.type || 'application/octet-stream' }));
      scope.acceptGeneration();
      const generation = state.generation;
      var setOrigin = function () { if (scope.current() && state.generation === generation) state.storageOrigin = { user, name: node.path, download_url: '/v1/files/' + res.id }; };
      if (p && typeof p.then === 'function') p.then(setOrigin, setOrigin); else setOrigin();
      activateSlidesTab();
      try { var _r = _getVwRouter(); if (_r) _r.set('file', node.path, { replace: true, silent: true }); } catch (e) {}
    }).catch(function (e) { if (scope.current()) status('Could not load from file storage: ' + (e.message || e)); });
  }

export function loadStorageFiles(signal) {
    var fb = fleetBase('file-storage');
    if (!fb) return Promise.resolve(null);   // fleet-only; unavailable on the local platform
    return fetch(fb + '/v1/files', { signal, headers: { 'X-User': state.currentUser } })
      .then(r => r.ok ? r.json() : { files: [] })
      .then(j => (j.files || []).concat(j.shared || []))
      .catch(() => null);   // null = unreachable
  }

export function openStorageFile(f) {
    const scope = beginFileRead(filesState.scope);
    const user = state.currentUser;
    var url = fleetBase('file-storage') + f.download_url + '?user=' + encodeURIComponent(state.currentUser);
    status('Loading ' + f.name + ' from file storage…');
    fetch(url, { signal: scope.signal, headers: { 'X-User': state.currentUser } })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
      .then(b => {
        if (!scope.current()) return;
        var nm = (f.name || 'file').split('/').pop();
        var p = open(new File([b], nm, { type: b.type || 'application/octet-stream' }));
        scope.acceptGeneration();
        // Record the file_storage provenance so a report cites the stored file,
        // not the ephemeral /tmp upload path. Set after open() (which clears it).
        const generation = state.generation;
        var setOrigin = function () { if (scope.current() && state.generation === generation) state.storageOrigin = { user, name: f.name, download_url: f.download_url }; };
        if (p && typeof p.then === 'function') p.then(setOrigin, setOrigin); else setOrigin();
        activateSlidesTab();
      })
      .catch(e => {if (scope.current()) status('Could not load from file storage: ' + (e.message || e));});
  }
