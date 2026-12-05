import { writingState } from "./context.js";
import { getEditor, getSelection } from "./helpers.js";
import { editSelection, quickEdit } from "./selection.js";
import { addReviewComment } from "./review.js";
import { linkSpan, showReferences } from "./links.js";

export function initContextMenu() {
    writingState.scope.listen(getEditor(), 'contextmenu', function(e) {
      if (!getSelection()) return;
      e.preventDefault(); e.stopPropagation(); showContextMenu(e.clientX,e.clientY);
    });
  }

let ownedMenu;
export function showContextMenu(x, y) {
    var items = [
      { label: 'AI Edit (Ctrl+K)', action: editSelection },
      { label: 'Add Review (Ctrl+M)', action: addReviewComment },
      { label: 'Link to...', action: linkSpan },
      { label: 'Show References', action: showReferences },
      {separator: true},
      { label: 'Improve clarity', action: function() { quickEdit('Improve clarity and readability'); } },
      { label: 'Make concise', action: function() { quickEdit('Make this more concise'); } },
      { label: 'Fix grammar', action: function() { quickEdit('Fix grammar and spelling'); } },
      { label: 'Expand', action: function() { quickEdit('Expand with more detail'); } },
    ];
    ownedMenu = AppUI.components.ContextMenu.show({clientX:x, clientY:y, preventDefault() {}}, items);
  }
export function removeContextMenu() {
    if (ownedMenu?.isConnected) AppUI.components.ContextMenu.close();
    ownedMenu = null;
  }
