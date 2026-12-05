import {beginFileRead} from './lifetime.js';
import {filesState} from "./context.js";
import {state} from "../state.js";
import {activateSlidesTab} from "../helpers.js";
import {open} from "../open.js";

export function _getVwRouter() { if (!filesState._vwRouter && AppUI.services.router?.create) filesState._vwRouter = AppUI.services.router.create('sysdoc_viewer'); return filesState._vwRouter; }

export function _resumeViewerFileFromUrl() {
    if (filesState._vwResumed) return;
    var want = _getVwRouter() && _getVwRouter().get('file');
    if (!want) return;
    if (!(AppUI.features.FileBackend?.fileStorage)) return;
    filesState._vwResumed = true;
    var base = (window.SYSDOC_BASE != null ? String(window.SYSDOC_BASE) : (window.SysDocRuntime && window.SysDocRuntime.base) || '');
    // The path is ABSOLUTE + OWNER-QUALIFIED (``<owner>/<relpath>``, e.g.
    // common/sysdoc_editor/…). First segment = account; read the remainder via
    // that account's backend. Legacy unqualified paths are inferred.
    var _slash = want.indexOf('/');
    var _owner = _slash > 0 ? want.slice(0, _slash) : '';
    var _rel = _slash > 0 ? want.slice(_slash + 1) : want;
    var _known = (_owner === 'common' || _owner === state.currentUser);
    if (!_known) {
      var _isCommon = /^(sysdoc_editor|plantuml_python)\//.test(want) || want.indexOf('templates/') >= 0;
      _owner = _isCommon ? 'common' : state.currentUser;
      _rel = want;
    }
    var isCommon = (_owner === 'common');
    var acct = _owner;
    var be = AppUI.features.FileBackend.fileStorage({ user: function () { return acct; }, base: base });
    // Warm the converter + file-storage base BEFORE opening: at onReady the
    // AppUIDaemonPorts registry may not be resolved yet, so a direct open()
    // races it (reads an empty base → the conversion silently no-ops). Prime the
    // daemon ports (fire-and-forget) + do a bounded retry until readBlob yields
    // bytes, then hand the File to open() exactly as a tree-select would.
    const scope = beginFileRead();
    var tries = 0;
    function retry() {
      const timer = setTimeout(attempt, 400 * tries);
      scope.add(() => clearTimeout(timer));
    }
    function attempt() {
      if (!scope.current()) return;
      tries++;
      Promise.resolve(be.readBlob({ path: _rel, name: _rel.split('/').pop() })).then(function (res) {
        if (!scope.current()) return;
        if (res && res.blob && res.blob.size) {
          var nm = (res.name || _rel).split('/').pop();
          var f = new File([res.blob], nm, { type: res.blob.type || 'application/octet-stream' });
          const pending = open(f);
          scope.acceptGeneration();
          const setOrigin = () => {if (scope.current()) state.storageOrigin = {user: acct, name: _rel, download_url: res.id ? ('/v1/files/' + res.id) : ''};};
          if (pending && typeof pending.then === 'function') pending.then(setOrigin, setOrigin); else setOrigin();
          activateSlidesTab();
          try { var _r = _getVwRouter(); if (_r) _r.set('file', want, { replace: true, silent: true }); } catch (e) {}
        } else if (tries <= 6) {
          retry();
        }
      }).catch(function () { if (scope.current() && tries <= 6) retry(); });
    }
    try { if (window.AppUIDaemonPorts && AppUIDaemonPorts.resolve) AppUIDaemonPorts.resolve('apps/sysdoc_editor'); } catch (e) {}
    attempt();
  }
