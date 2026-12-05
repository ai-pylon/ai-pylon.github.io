

import {activateSlidesTab,status} from "../helpers.js";

import {open} from "../open.js";

export function mountDrop(scope) {
  const listen=(target,event,callback,options)=>target?scope.listen(target,event,callback,options):undefined;
      // Page-wide drag & drop — ONLY for an EXTERNAL FILE drag (open the file).
      // An in-page drag (selecting text, dragging an image/link within the
      // rendered document) must NOT be hijacked: those carry 'text/*' / 'image'
      // data, not files, so the OS/browser's own selection+drag behavior should
      // run untouched. A real file-from-desktop drag exposes 'Files' in
      // dataTransfer.types — gate everything on that so we never preventDefault
      // (which would block text selection) for an in-page drag.
      const _isFileDrag = (event) => {
        const dt = event.dataTransfer;
        if (!dt) return false;
        const types = dt.types;
        if (!types) return false;
        // types is a DOMStringList (or array); check for 'Files'.
        return (typeof types.includes === 'function')
          ? types.includes('Files')
          : Array.prototype.indexOf.call(types, 'Files') !== -1;
      };
      let dragDepth = 0;
      listen(document,'dragenter', event => {
        if (!_isFileDrag(event)) return;   // in-page drag → leave it alone
        event.preventDefault(); dragDepth++; document.body.classList.add('drag-over');
      });
      listen(document,'dragover', event => {
        if (!_isFileDrag(event)) return;   // don't preventDefault a text/image drag
        event.preventDefault();
      });
      listen(document,'dragleave', event => {
        if (!_isFileDrag(event)) return;
        if (--dragDepth <= 0) document.body.classList.remove('drag-over');
      });
      listen(document,'drop', event => {
        if (!_isFileDrag(event)) return;   // in-page drop (e.g. dropped selection) → ignore
        event.preventDefault(); dragDepth = 0; document.body.classList.remove('drag-over');
        const files = event.dataTransfer.files;
        if (!files || files.length !== 1) { status('Drop one document at a time.'); return; }
        const dropped = files[0];
        // On-the-fly only: just convert + view the dropped file. No "save to
        // file storage" offer — upload/management lives in remote-ws + file/vfs.
        open(dropped);
        activateSlidesTab();
      });

}
