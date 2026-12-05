import { writingState } from "./context.js";
import { getEditor, getSelection, flash, api } from "./helpers.js";
import { store } from "./storage.js";
import { showDiff } from "./proposal.js";
import { buildIntentContext } from "./intent.js";

export function addReviewComment() {
    var sel = getSelection();
    if (!sel) { flash('Select text to review'); return; }
    AppUIDialog.prompt('Review instruction for this passage:', '', function(comment) {
      if (!comment?.trim() || writingState.scope?.destroyed) return;
      writingState.reviewQueue.push({ start: sel.start, end: sel.end, text: sel.text, comment: comment });
      store('reviewQueue', writingState.reviewQueue);
      updateReviewBadge();
      flash('Review comment added (' + writingState.reviewQueue.length + ' queued)');
    });
  }

export function updateReviewBadge() {
    var badge = document.getElementById('review-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'review-badge';
      badge.style.cssText = 'position:fixed;top:8px;right:340px;background:var(--accent);color:#000;font-size:10px;padding:2px 6px;border-radius:8px;z-index:200;cursor:pointer';
      writingState.scope.listen(badge, 'click', pushReviewQueue);
      writingState.scope.add(() => badge.remove());
      document.body.appendChild(badge);
    }
    if (writingState.reviewQueue.length > 0) {
      badge.textContent = writingState.reviewQueue.length + ' review' + (writingState.reviewQueue.length > 1 ? 's' : '');
      badge.style.display = '';
    } else {
      badge.style.display = 'none';
    }
  }

export function pushReviewQueue() {
    const scope = writingState.scope;
    if (!writingState.reviewQueue.length) { flash('No reviews queued'); return; }
    var ed = getEditor();
    var docText = ed ? ed.value : '';
    var identity = writingState.host.identity();
    var items = writingState.reviewQueue.map(function(r, i) {
      return '  [Review ' + (i+1) + '] Selection: "' + r.text.slice(0, 80) + '"\n  Instruction: ' + r.comment;
    }).join('\n\n');
    var intentCtx = buildIntentContext();
    var promptText = (intentCtx ? intentCtx + '\n\n' : '') +
      'Apply ALL of the following review comments to this document.\n' +
      'Return the COMPLETE document with all changes applied.\n\n' +
      'Review comments:\n' + items + '\n\n' +
      'Document:\n' + docText;

    flash('Pushing ' + writingState.reviewQueue.length + ' reviews to AI...');
    api('llm.chat', { prompt: promptText, system: 'You are a writing editor. Apply all review instructions and return the complete revised document. No commentary.' }).then(function(result) {
      if (scope.destroyed) return;
      var text = '';
      if (result && result.text) text = result.text;
      else if (result && result.content) text = result.content;
      else if (typeof result === 'string') text = result;
      if (!text) { flash('AI returned no result'); return; }
      text = text.replace(/^```[\w]*\n/, '').replace(/\n```$/, '').trim();
      // Show as full-document diff
      showDiff({ start: 0, end: docText.length, text: docText, source: docText, identity: identity }, text, writingState.reviewQueue.length + ' review edits', true);
    });
  }
