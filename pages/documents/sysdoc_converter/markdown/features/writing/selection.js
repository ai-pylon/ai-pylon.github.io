import { writingState } from "./context.js";
import { getEditor, getSelection, flash, api } from "./helpers.js";
import { showDiff } from "./proposal.js";
import { buildIntentContext } from "./intent.js";

export function editSelection() {
    const scope = writingState.scope;
    var sel = getSelection();
    if (!sel) { flash('Select text first'); return; }
    AppUIDialog.prompt('How should this text be changed?', '', function(instruction) {
      if (scope.destroyed || !instruction?.trim()) return;
      flash('AI editing...');
      var context = getEditor().value;
      var before = context.slice(Math.max(0, sel.start - 200), sel.start);
      var after = context.slice(sel.end, Math.min(context.length, sel.end + 200));
      var intentCtx = buildIntentContext();
      var promptText = (intentCtx ? intentCtx + '\n\n' : '') +
        'Instruction: ' + instruction + '\n\n' +
        'Context before:\n' + before + '\n\n' +
        'Text to edit:\n' + sel.text + '\n\n' +
        'Context after:\n' + after + '\n\n' +
        'Return ONLY the replacement text. No commentary, no code fence.';

      api('llm.chat', { prompt: promptText, system: 'You are a precise writing editor. Return only the replacement text.' }).then(function(result) {
        if (scope.destroyed) return;
        var replacement = '';
        if (result && result.text) replacement = result.text;
        else if (result && result.content) replacement = result.content;
        else if (typeof result === 'string') replacement = result;
        else { flash('AI returned no result'); return; }
        // Clean fences
        replacement = replacement.replace(/^```[\w]*\n/, '').replace(/\n```$/, '').trim();
        showDiff(sel, replacement, instruction);
      });
    });
  }

export function quickEdit(instruction) {
    const scope = writingState.scope;
    var sel = getSelection();
    if (!sel) { flash('Select text first'); return; }
    flash('AI: ' + instruction + '...');
    var intentCtx = buildIntentContext();
    var promptText = (intentCtx ? intentCtx + '\n\n' : '') +
      'Task: ' + instruction + '\n\n' +
      'Text to edit:\n' + sel.text + '\n\n' +
      'Return ONLY the replacement text.';
    api('llm.chat', { prompt: promptText, system: 'You are a writing editor. Return only the replacement text. No commentary.' }).then(function(result) {
        if (scope.destroyed) return;
      var replacement = '';
      if (result && result.text) replacement = result.text;
      else if (result && result.content) replacement = result.content;
      else if (typeof result === 'string') replacement = result;
      else { flash('No result'); return; }
      replacement = replacement.replace(/^```[\w]*\n/, '').replace(/\n```$/, '').trim();
      showDiff(sel, replacement, instruction);
    });
  }
