import { state } from './state.js';
import { docRoot } from "./document-safety.js";
import { el } from "./helpers.js";

// --- Print / export current slide --------------------------------------
  function printDocument() {
    // Print the in-page document. A print stylesheet (shell.css @media print)
    // hides the viewer chrome so only #doc-surface prints.
    if (!docRoot()) return;
    document.body.classList.add('printing-doc');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-doc'), 0);
  }

  function exportCurrentSlide() {
    const n = state.currentSlide || state.slideNumbers[0];
    // Re-derive the slide's HTML from the live shadow node (we no longer keep a
    // per-slide outerHTML map — see item 22). Strip our injected id first.
    const liveNode = docRoot()?.querySelector(`#slide-${n}`);
    if (!liveNode) return;
    const clone = liveNode.cloneNode(true); clone.removeAttribute('id');
    const html = clone.outerHTML;
    const doc = `<!doctype html><html><head><meta charset="utf-8">${state.slideHeadHtml}</head>`
      + `<body style="margin:0">${html}</body></html>`;
    const blob = new Blob([doc], {type: 'text/html;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stem = el('filename').textContent.replace(/\.[^.]+$/, '') || 'document';
    link.href = url; link.download = `${stem}-slide-${n}.html`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
export { printDocument, exportCurrentSlide };

