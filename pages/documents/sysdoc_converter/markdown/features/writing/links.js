import { writingState } from "./context.js";
import { getEditor, getSelection, flash, api } from "./helpers.js";

export function selectedNode() {
    var id = writingState.host.node();
    return Promise.resolve(id ? {node:{id:id}} : {error:'Open a database node first'});
  }

export function linkSpan() {
    var sel = getSelection();
    if (!sel) { flash('Select text first'); return; }
    AppUIDialog.prompt('Link to node ID (or paste text to search):', '', function(targetInput) {
      if (!targetInput?.trim() || writingState.scope?.destroyed) return;
      var targetId = parseInt(targetInput);
      if (isNaN(targetId)) {
        // Search by text
        flash('Searching...');
        api('doc_structure.find_by_title', { doc_id: 0, query: targetInput }).then(function(results) {
          if (results && results.length) {
            targetId = results[0].id;
            createSpanLink(sel, targetId);
          } else { flash('No matching node found'); }
        });
      } else {
        createSpanLink(sel, targetId);
      }
    });
  }

export function createSpanLink(sel, targetId) {
    // We need to know which node the selection is in
    var ed = getEditor();
    var lineNum = ed.value.slice(0, sel.start).split('\n').length;
    selectedNode().then(function(result) {
      if (!result || result.error) { flash('Cannot determine source node'); return; }
      var sourceId = result.node.id;
      var charInLine = sel.start;
      var charEnd = charInLine + (sel.end - sel.start);
      api('doc_structure.link_span', {
        source_node_id: sourceId, target_node_id: targetId,
        source_from: charInLine, source_to: charEnd,
        type: 'edge.references', description: sel.text.slice(0, 50)
      }).then(function(edge) {
        if (edge && edge.edge_id) { flash('Linked: edge ' + edge.edge_id); }
        else { flash('Link failed: ' + (edge.error || '')); }
      });
    });
  }

export function showReferences() {
    var sel = getSelection();
    var ed = getEditor();
    var lineNum = ed.value.slice(0, (sel ? sel.start : ed.selectionStart)).split('\n').length;
    selectedNode().then(function(result) {
      if (!result || result.error) { flash('Cannot determine node'); return; }
      var nodeId = result.node.id;
      var params = { node_id: nodeId };
      if (sel) {
        var charStart = sel.start;
        var charEnd = charStart + sel.text.length;
        params.from_char = charStart;
        params.to_char = charEnd;
      }
      api('doc_structure.find_references', params).then(function(refs) {
        if (!refs || refs.error) { flash('Error: ' + (refs.error || '')); return; }
        if (!refs.count) { flash('No references found'); return; }
        var msg = refs.count + ' reference(s):\n' + refs.references.map(function(r) {
          return '  Edge ' + r.id + ': ' + (r.type_name || r.type || '') + ' from node ' + r.source_id;
        }).join('\n');
        alert(msg);
      });
    });
  }
