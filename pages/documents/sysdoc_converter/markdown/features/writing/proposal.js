import { writingState } from "./context.js";
import { getEditor, flash, esc } from "./helpers.js";
import { store } from "./storage.js";
import { updateReviewBadge } from "./review.js";
import { rememberIntent } from "./intent.js";
import { saveEditToHistory } from "./history.js";

let proposalScope;

export function showDiff(selection, replacement, instruction, reviews) {
    if (!writingState.host || writingState.scope?.destroyed) return;
    if (selection.source !== undefined && (selection.source !== getEditor().value || selection.identity !== writingState.host.identity())) { flash('Document changed; request a new edit.'); return; }
    proposalScope?.destroy();
    proposalScope = AppUI.services.lifecycle.createScope();
    const scope = proposalScope;
    writingState.currentProposal = { reviews: reviews, identity: writingState.host.identity(), source: getEditor().value, selection: selection, replacement: replacement, instruction: instruction };
    var container = document.getElementById('diff-panel');
    if (!container) {
      container = document.createElement('div');
      container.id = 'diff-panel';
      container.style.cssText = 'position:fixed;bottom:0;left:280px;right:320px;max-height:40vh;background:var(--bg-elevated,#1e1e2e);border-top:2px solid var(--accent,#4fc3f7);z-index:100;display:flex;flex-direction:column;overflow:hidden;font-size:13px';
      document.body.appendChild(container);
    }
    container.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 12px;border-bottom:1px solid var(--border);flex-shrink:0"><span style="font-size:11px;color:var(--text-muted)">' + esc(instruction) + '</span><div style="display:flex;gap:6px"><button id="diff-accept" style="padding:3px 10px;background:var(--accent);color:#000;border:none;border-radius:3px;cursor:pointer;font-size:11px">Accept</button><button id="diff-edit" style="padding:3px 10px;border:1px solid var(--border);border-radius:3px;background:var(--bg-elevated);color:var(--text-primary);cursor:pointer;font-size:11px">Edit</button><button id="diff-reject" style="padding:3px 10px;border:1px solid var(--border);border-radius:3px;background:var(--bg-elevated);color:var(--text-primary);cursor:pointer;font-size:11px">Reject</button><button id="diff-close" style="padding:3px 8px;border:none;background:none;color:var(--text-muted);cursor:pointer;font-size:14px">&times;</button></div></div>' +
      '<div style="display:flex;flex:1;overflow:auto"><div style="flex:1;padding:10px;border-right:1px solid var(--border);overflow:auto"><div style="font-size:10px;color:var(--text-muted);margin-bottom:4px">ORIGINAL</div><pre style="margin:0;white-space:pre-wrap;color:#f88">' + esc(selection.text) + '</pre></div><div style="flex:1;padding:10px;overflow:auto"><div style="font-size:10px;color:var(--text-muted);margin-bottom:4px">PROPOSED</div><pre id="diff-proposed" style="margin:0;white-space:pre-wrap;color:#8f8" contenteditable="true">' + esc(replacement) + '</pre></div></div>';

    scope.add(() => container.remove());
    scope.listen(container.querySelector('#diff-accept'), 'click', acceptProposal);
    scope.listen(container.querySelector('#diff-edit'), 'click', () => container.querySelector('#diff-proposed').focus());
    scope.listen(container.querySelector('#diff-reject'), 'click', rejectProposal);
    scope.listen(container.querySelector('#diff-close'), 'click', closeDiff);
    flash('Review the proposal below. Accept, Edit, or Reject.');
  }

export function acceptProposal() {
    if (!writingState.currentProposal) return;
    var proposed = document.getElementById('diff-proposed');
    var replacement = proposed ? proposed.textContent : writingState.currentProposal.replacement;
    var ed = getEditor();
    var val = ed.value;
    if (writingState.currentProposal.source !== val || writingState.currentProposal.identity !== writingState.host.identity()) { flash('Document changed; request a new edit.'); closeDiff(); return; }
    ed.value = val.slice(0, writingState.currentProposal.selection.start) + replacement + val.slice(writingState.currentProposal.selection.end);
    // Save to edit history
    saveEditToHistory(writingState.currentProposal.instruction, writingState.currentProposal.selection.text, replacement);
    // Remember intent
    if (writingState.currentProposal.instruction) {
      rememberIntent(writingState.currentProposal.instruction);
    }
    if (writingState.currentProposal.reviews) { writingState.reviewQueue = []; store('reviewQueue', writingState.reviewQueue); updateReviewBadge(); }
    flash('Applied edit');
    closeDiff();
  }

export function rejectProposal() {
    if (!writingState.currentProposal) { closeDiff(); return; }
    const proposal = writingState.currentProposal;
    AppUIDialog.prompt('Why reject? (feedback for next edit)', '', function(reason) {
      if (reason == null || writingState.currentProposal !== proposal) return;
      if (reason?.trim() && writingState.currentProposal) {
        rememberIntent('REJECTED: ' + writingState.currentProposal.instruction + ' | Reason: ' + reason);
      }
      flash('Rejected');
      closeDiff();
    });
  }

export function closeDiff() {
    proposalScope?.destroy();
    proposalScope = null;
    writingState.currentProposal = null;
    var panel = document.getElementById('diff-panel');
    if (panel) panel.remove();
  }
