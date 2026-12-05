import { writingState } from "./context.js";
import { editSelection } from "./selection.js";
import { closeDiff } from "./proposal.js";
import { addReviewComment, pushReviewQueue } from "./review.js";
import { manageIntent } from "./intent.js";

export function initShortcuts() {
    writingState.scope.listen(document, 'keydown', function(e) {
      // Ctrl+K: edit selection
      if (e.ctrlKey && e.key === 'k') { e.preventDefault(); editSelection(); }
      // Ctrl+I: focus AI chat
      if (e.ctrlKey && e.key === 'i') { e.preventDefault(); focusAIChat(); }
      // Ctrl+M: add review comment
      if (e.ctrlKey && e.key === 'm') { e.preventDefault(); addReviewComment(); }
      // Ctrl+Shift+P: push reviews
      if (e.ctrlKey && e.shiftKey && e.key === 'P') { e.preventDefault(); pushReviewQueue(); }
      // Ctrl+Shift+I: manage intent
      if (e.ctrlKey && e.shiftKey && e.key === 'I') { e.preventDefault(); manageIntent(); }
      // Escape: close diff
      if (e.key === 'Escape') { closeDiff(); }
    });
  }

export function focusAIChat() {
    // Try to find the AI sidebar input
    var input = document.querySelector('#app-right textarea, #app-right input[type="text"]');
    if (input) input.focus();
  }
