import {state} from "../state.js";
import {gotoSlide,markCurrent} from "../navigation.js";

import {el,status} from "../helpers.js";

import {openFindDialog,openGotoDialog} from "../dialogs.js";

export function mountShortcuts(scope) {
  const listen=(target,event,callback,options)=>target?scope.listen(target,event,callback,options):undefined;
      // Global shortcuts for the menu-driven commands (the toolbar is gone).
      listen(document,'keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === 'f') { openFindDialog(); event.preventDefault(); }
        else if (key === 'g') { if (state.currentView === 'html' && state.slideNumbers.length) { openGotoDialog(); event.preventDefault(); } }
        else if (key === 'o') { el('file-input')?.click(); event.preventDefault(); }
      });
      // Number-key slide jump: type digits to build a slide number, then Enter
      // (or a short pause) jumps to it — like a presentation remote. Ignored when
      // typing in a field or when a modifier is held.
      let _numBuf = '', _numTimer = 0, _numGeneration;
      scope.add(()=>clearTimeout(_numTimer));
      const _numCommit = () => {
        const n = parseInt(_numBuf, 10); _numBuf = '';
        if (_numGeneration !== state.generation) return;
        if (Number.isFinite(n) && state.slideNumbers.includes(n)) { gotoSlide(n); markCurrent(n); }
        else if (Number.isFinite(n)) status(`No page ${n}. Pages 1-${state.slideNumbers.length}.`);
      };
      listen(document,'keydown', event => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (state.currentView !== 'html' || !state.slideNumbers.length) return;
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
        if (_numGeneration !== state.generation) {_numBuf = ''; clearTimeout(_numTimer);}
        _numGeneration = state.generation;
        if (event.key >= '0' && event.key <= '9') {
          // A lone leading '0' isn't a valid slide — let it fall through to the
          // doc handler (zoom reset). Only build a buffer for 1-9 (or digits
          // appended to an existing buffer).
          if (event.key === '0' && !_numBuf) return;
          _numBuf += event.key; clearTimeout(_numTimer); _numTimer = setTimeout(_numCommit, 900);
          event.preventDefault();
        } else if (event.key === 'Enter' && _numBuf) {
          clearTimeout(_numTimer); _numCommit(); event.preventDefault();
        } else if (event.key === 'Escape' && _numBuf) {
          clearTimeout(_numTimer); _numBuf = '';
        }
      });

}
