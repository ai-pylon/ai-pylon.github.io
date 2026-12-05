import {state} from '../state.js';
import {fleetBase} from '../fleet.js';
import {status} from '../helpers.js';
function resolveReportSource(onDone, onCancel) {
    if (state.storageOrigin) { onDone(state.storageOrigin); return; }
    var file = state.lastOpenedFile;
    if (!file) { onDone(null); return; }   // nothing to upload; submit without a stored source
    var proceed = function () {
      var name = 'reports/' + (file.name || 'document');
      status('Saving document to file storage (reports)…');
      fetch(fleetBase('file-storage') + '/v1/files?name=' + encodeURIComponent(name), {
        method: 'POST', headers: { 'X-User': 'reports', 'Content-Type': file.type || 'application/octet-stream' }, body: file })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (res.ok && res.j.id) {
            var origin = { user: 'reports', name: res.j.name || name, download_url: res.j.download_url || ('/v1/files/' + res.j.id) };
            onDone(origin);
          } else { onDone(null); }
        })
        .catch(function () { onDone(null); });
    };
    var msg = 'This document is not saved in file storage. Save a copy under the ' +
      '“reports” account so the issue has a durable source? (Otherwise the report ' +
      'references only the temporary converter path.)';
    if (window.AppUIDialog && AppUIDialog.show) {
      AppUIDialog.show({
        title: 'Share document with the report?',
        body: '<p style="margin:0">' + msg + '</p>',
        buttons: [
          { text: 'Save & report', action: proceed },
          { text: 'Report without saving', action: function () { onDone(null); } }
        ]
      });
    } else {
      if (window.confirm(msg)) proceed(); else onDone(null);
    }
  }
export {resolveReportSource};
