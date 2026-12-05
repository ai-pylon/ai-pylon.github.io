import {state} from '../state.js';
import {thumbsRail} from '../document-state.js';

let active;
export function railScope() {
  const rail = thumbsRail();
  if (!rail) {active?.destroy(); return null;}
  if (active?.current()) return active;
  active?.destroy();
  const generation = state.generation;
  const scope = AppUI.services.lifecycle.createViewScope({host: rail,
    isCurrent: () => active === scope && state.generation === generation && thumbsRail() === rail,
  });
  active = scope;
  scope.add(() => {if (active === scope) active = null;});
  return scope;
}
