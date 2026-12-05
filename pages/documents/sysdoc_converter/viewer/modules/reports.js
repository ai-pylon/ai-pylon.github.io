import {startObjectPick,stopObjectPick} from './reports/picker.js';
import {resolveReportSource} from './reports/source.js';
import { state } from './state.js';
import { el, status } from "./helpers.js";
import { fleetBase } from "./fleet.js";

// Report a RENDERING GAP to the issue_report fleet app. Now delegates to the
// fleet-shared AppUIFeedback component (one impl across remote_ws / plantuml /
// this viewer) instead of a bespoke form. The viewer-specific pieces are
// injected via the component's hooks:
//   metadata()    — live format/page/name line (refreshed on doc/slide change)
//   pickObject()  — object pick (HTML click OR text selection, per the view)
//   beforeSubmit()— resolveReportSource consent (save the doc to file_storage
//                   → durable source + attachments), builds the rendering_gap
//                   context; returns false to abort when consent is declined
//   submit()      — POST /v1/issues
var _pickedObject = null;         // { selector, text, slide }
var _pickActive = false;
let reportScope;

function renderReportGapTab(panel) {
  reportScope?.destroy?.();
  var _lc = (window.AppUI && AppUI.services && AppUI.services.lifecycle) || null;
  const scope = _lc ? _lc.createViewScope({host: panel})
                    : { add: function () {}, destroy: function () {} };
  reportScope = scope;
  scope.add(() => { stopObjectPick(); _pickActive = false; if (reportScope === scope) reportScope = null; });

  function docIsOpen() { return !!state.source; }
  function liveMeta() {
    var fmt = (state.uploadedFormat || (state.source ? state.source.split('.').pop().split('?')[0] : '') || '').toLowerCase();
    var page = (typeof state.currentSlide === 'number' && state.currentSlide) ? state.currentSlide : (state.pageCount || '');
    var nm = state.storageOrigin ? state.storageOrigin.name : (state.source ? state.source.split(/[\\/]/).pop() : '');
    nm = (nm || 'document').split('/').pop();
    return { fmt: fmt, page: page, name: nm,
             label: docIsOpen()
               ? nm.replace(/[<>&]/g, '') + (fmt ? ' · ' + fmt : '') + (page ? ' · p.' + page : '') +
                 (state.storageOrigin ? ' · in file storage' : ' · not yet stored')
               : '(open a document first)' };
  }

  if (!window.AppUIFeedback || !window.AppUIFeedback.renderTab) {
    panel.innerHTML = '<div class="report-tab" style="padding:10px;color:#c33">feedback component unavailable</div>';
    return;
  }

  var handle = window.AppUIFeedback.renderTab(panel, {
    converter: 'sysdoc_converter',
    kinds: [['rendering_gap', 'Rendering gap'], ['bug', 'Bug'], ['feature', 'Idea / request']],
    intro: "Report a rendering gap — it's filed into the issue tracker.",
    trackerUrl: function () { return fleetBase('issue-report'); },
    acctUser: function () {
      return (window.AppUIAccount && AppUIAccount.user && AppUIAccount.user()) || 'guest';
    },

    // Live metadata line (format · page · name · storage), recomputed each render.
    metadata: function () { return liveMeta().label; },

    // Object pick: HTML view picks by click; Text view (md/txt/json) by selection.
    pickObject: function (cb) {
      if (_pickActive) { stopObjectPick(); _pickActive = false; }
      if (!docIsOpen()) { status('Open a document first to pick an object.'); return false; }
      var outEl = el('output');
      var isText = !!(outEl && outEl.querySelector('pre'));
      var ok = startObjectPick(function (picked) {
        _pickActive = false;
        _pickedObject = picked || null;
        cb(picked ? { selector: picked.selector || 'element', text: picked.text || '', _raw: picked } : null);
      });
      if (ok) {
        _pickActive = true;
        if (isText) status('Select the offending text in the document to pin it.');
        return true;
      }
      status('Open or render a document first to pick an object.');
      return false;
    },

    // Async pre-submit: resolve a DURABLE source (save to file_storage on
    // consent) and build the rendering_gap body. Returns false to ABORT when
    // consent is declined (so no issue is filed without a stored source).
    beforeSubmit: function (body) {
      if (!docIsOpen()) return false;
      return new Promise(function (resolve) {
        resolveReportSource(function (origin) {
          var m = liveMeta();
          var fileRef = origin
            ? (window.location.origin + fleetBase('file-storage') + origin.download_url + '?user=' + encodeURIComponent(origin.user))
            : (state.source || '');
          var pickedRaw = (body.context && body.context.object && body.context.object._raw)
            ? body.context.object._raw : _pickedObject;
          body.kind = 'rendering_gap';
          body.source = origin ? origin.name : (state.source || m.name);
          body.attachments = [fileRef, (state.lastUploadArtifact || '')].filter(Boolean);
          body.context = {
            format: m.fmt, page: m.page, converter: 'sysdoc_converter',
            input_ref: fileRef, stored: !!origin,
            object: pickedRaw || null,
            artifact: (state.lastUploadArtifact || ''),
            page_url: window.location.href,
          };
          resolve(body);
        }, function () { resolve(false); });   // consent declined → abort
      });
    },

    submit: function (body) {
      var acct = (window.AppUIAccount && AppUIAccount.user && AppUIAccount.user()) || 'guest';
      return fetch(fleetBase('issue-report') + '/v1/issues', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-User': acct }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, id: j && j.id, error: j && (j.error || j.detail) }; }); });
    },
  });

  // Wire the live-metadata refresh handle so the viewer can re-render it on a
  // doc/slide change (same contract as before: state._reportRefresh).
  if (handle && typeof handle.refreshMeta === 'function') {
    state._reportRefresh = handle.refreshMeta;
    scope.add(() => { if (state._reportRefresh === handle.refreshMeta) state._reportRefresh = null; });
  }
}

export {renderReportGapTab};
