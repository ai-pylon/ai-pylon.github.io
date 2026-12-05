import {state} from '../state.js';
import {filesState} from './context.js';

export function beginFilesView(host) {
  filesState.scope?.destroy();
  const user = state.currentUser;
  const scope = AppUI.services.lifecycle.createViewScope({host, isCurrent: () => state.currentUser === user});
  filesState.scope = scope;
  scope.add(() => {
    filesState._filesTree?.destroy?.();
    filesState.filesPanel?.destroy?.();
    filesState._filesTree = null;
    filesState.filesPanel = null;
    if (filesState.scope === scope) filesState.scope = null;
  });
  return scope;
}

export function beginFileRead(parent) {
  filesState.readScope?.destroy();
  const user = state.currentUser;
  let generation = state.generation;
  const scope = AppUI.services.lifecycle.createViewScope({
    host: document.getElementById('app-main'), parent,
    isCurrent: () => state.currentUser === user && state.generation === generation,
  });
  scope.acceptGeneration = () => {generation = state.generation;};
  filesState.readScope = scope;
  scope.add(() => {if (filesState.readScope === scope) filesState.readScope = null;});
  return scope;
}
