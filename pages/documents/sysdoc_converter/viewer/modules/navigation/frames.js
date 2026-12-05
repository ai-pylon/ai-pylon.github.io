import {state} from '../state.js';
import {docRoot} from '../document-safety.js';
import {detectCurrent} from './current.js';
let pending;

export function scheduleDetection() {
  // Flowing doc (continuous Word / combined spec): no "current slide" to detect
  // on scroll — skip the whole rAF + detect cascade (avoids per-frame forced
  // reflow on the big combined doc). The outline/search still work on click.
  if (state.docIsWord) return;
  if (pending?.current()) return;
  pending?.destroy();
  const root = docRoot(); if (!root) return;
  const generation = state.generation, view = state.currentView, mode = state.viewMode;
  const scope = AppUI.services.lifecycle.createViewScope({host: root,
    isCurrent: () => pending === scope && state.generation === generation && docRoot() === root && state.currentView === view && state.viewMode === mode,
  });
  pending = scope;
  const frame = window.requestAnimationFrame(() => {
    try {if (scope.current()) detectCurrent();} finally {scope.destroy();}
  });
  scope.add(() => {window.cancelAnimationFrame(frame); if(pending === scope) pending = null;});
}
