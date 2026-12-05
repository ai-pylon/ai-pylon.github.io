import { closeDiff } from "./proposal.js";
import { removeContextMenu } from "./menu.js";
import { writingState } from "./context.js";
import { load } from "./storage.js";
import { updateReviewBadge } from "./review.js";
import { loadIntent } from "./intent.js";
import { initShortcuts } from "./shortcuts.js";
import { initContextMenu } from "./menu.js";

export function init(context) {
    writingState.scope?.destroy();
    const scope = AppUI.services.lifecycle.createScope();
    const controller = new AbortController();
    scope.signal = controller.signal;
    scope.add(() => controller.abort());
    writingState.scope = scope;
    scope.add(() => {
      closeDiff(); removeContextMenu();
      if (writingState.scope === scope) writingState.host = null;
    });
    writingState.host = context;
    loadIntent(); writingState.reviewQueue = load('reviewQueue', []);
    initShortcuts(); initContextMenu(); updateReviewBadge();
    return () => scope.destroy();
  }
