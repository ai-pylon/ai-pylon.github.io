/** Inline node and workspace graph rendering for the Document Editor. */
(function() {
  'use strict';

  var graphMode = 'node';

  function render(context) {
    var container = document.getElementById('sidebar-graph');
    if (!container) return;

    if (!container.querySelector('.graph-mode-toggle')) {
      var toggle = document.createElement('div');
      toggle.className = 'graph-mode-toggle';
      toggle.style.cssText = 'display:flex;gap:2px;padding:4px 8px;border-bottom:1px solid var(--border,#333);flex-shrink:0';
      toggle.innerHTML = '<button class="graph-mode-btn" data-mode="node" style="flex:1;padding:3px 6px;font-size:10px;border:1px solid var(--border,#555);border-radius:3px;cursor:pointer;background:var(--accent-bg,#1a3a5c);color:var(--text,#eee)">Node</button>' +
        '<button class="graph-mode-btn" data-mode="workspace" style="flex:1;padding:3px 6px;font-size:10px;border:1px solid var(--border,#555);border-radius:3px;cursor:pointer;background:var(--bg-elevated,#2a2a2a);color:var(--text,#eee)">Workspace</button>';
      container.insertBefore(toggle, container.firstChild);
      toggle.querySelectorAll('.graph-mode-btn').forEach(function(button) {
        button.onclick = function() {
          graphMode = button.dataset.mode;
          toggle.querySelectorAll('.graph-mode-btn').forEach(function(candidate) {
            candidate.style.background = candidate.dataset.mode === graphMode
              ? 'var(--accent-bg,#1a3a5c)'
              : 'var(--bg-elevated,#2a2a2a)';
          });
          render(context);
        };
      });
    }

    var svgArea = container.querySelector('.graph-svg-area');
    if (!svgArea) {
      svgArea = document.createElement('div');
      svgArea.className = 'graph-svg-area';
      svgArea.style.cssText = 'flex:1;overflow:hidden;position:relative';
      container.appendChild(svgArea);
    }

    if (graphMode === 'workspace') {
      renderWorkspace(context, svgArea);
      return;
    }
    renderNode(context, svgArea);
  }

  function renderNode(context, svgArea) {
    var nodeId = context.currentNodeId() || context.currentDocId();
    if (!nodeId) {
      svgArea.innerHTML = '<p style="color:#888;padding:12px;font-size:11px">Select a chapter to see its graph</p>';
      return;
    }

    svgArea.innerHTML = '<p style="color:#888;padding:12px;font-size:11px">Loading...</p>';
    context.api('doc_structure.get_edges', { node_id: nodeId, direction: 'both' }).then(function(result) {
      if (!result || !result.edges || !result.edges.length) {
        svgArea.innerHTML = '<p style="color:#888;padding:12px;font-size:11px;text-align:center">No edges</p>';
        return;
      }

      var edges = result.edges;
      var width = svgArea.clientWidth || 300;
      var height = svgArea.clientHeight || 300;
      var centerX = width / 2;
      var centerY = height / 2;
      var radius = Math.min(width, height) * 0.35;
      var angleStep = (2 * Math.PI) / edges.length;
      var svg = '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" style="display:block">';

      edges.forEach(function(edge, index) {
        var angle = angleStep * index - Math.PI / 2;
        var nodeX = centerX + radius * Math.cos(angle);
        var nodeY = centerY + radius * Math.sin(angle);
        var otherId = edge.source_id === nodeId ? edge.target_id : edge.source_id;
        var edgeType = edge.type || '';
        var color = edgeType.indexOf('differs') >= 0 ? '#e57373'
          : edgeType.indexOf('implements') >= 0 ? '#81c784'
          : edgeType.indexOf('translates') >= 0 ? '#ce93d8' : '#64b5f6';
        var label = (edge.type || edge.type_name || '').replace('edge.', '');
        var midpointX = (centerX + nodeX) / 2;
        var midpointY = (centerY + nodeY) / 2;
        svg += '<line x1="' + centerX + '" y1="' + centerY + '" x2="' + nodeX + '" y2="' + nodeY + '" stroke="' + color + '" stroke-width="2" opacity="0.7"/>';
        svg += '<text x="' + midpointX + '" y="' + (midpointY - 3) + '" text-anchor="middle" font-size="8" fill="' + color + '">' + context.escapeHtml(label) + '</text>';
        svg += '<rect x="' + (nodeX - 35) + '" y="' + (nodeY - 12) + '" width="70" height="24" rx="4" fill="#fff" stroke="' + color + '" stroke-width="1.5" style="cursor:pointer" onclick="window._docEditorSelectNode(' + otherId + ')"/>';
        svg += '<text x="' + nodeX + '" y="' + (nodeY + 3) + '" text-anchor="middle" font-size="8" fill="#222" style="cursor:pointer" onclick="window._docEditorSelectNode(' + otherId + ')">#' + otherId + '</text>';
      });

      var tree = context.cachedTree();
      var current = tree && context.findNodeInTree(tree, nodeId) || {};
      var nodeTitle = context.escapeHtml((current.key || '#' + nodeId).substring(0, 10));
      svg += '<rect x="' + (centerX - 40) + '" y="' + (centerY - 12) + '" width="80" height="24" rx="4" fill="#3f51b5"/>';
      svg += '<text x="' + centerX + '" y="' + (centerY + 3) + '" text-anchor="middle" font-size="9" fill="#fff">' + nodeTitle + '</text>';
      svg += '</svg>';
      svgArea.innerHTML = svg;
    });
  }

  async function renderWorkspace(context, svgArea) {
    svgArea.innerHTML = '<p style="color:#888;padding:12px;font-size:11px">Loading workspace graph...</p>';
    var data = await context.api('doc_structure.list_documents', {});
    var documents = data || [];
    if (!Array.isArray(documents)) documents = documents.documents || [];
    if (!documents.length) {
      svgArea.innerHTML = '<p style="color:#888;padding:12px;font-size:11px;text-align:center">No documents in workspace</p>';
      return;
    }

    var edges = [];
    try {
      var edgeData = await context.api('doc_structure.generate_diagram', {
        doc_id: documents[0].id,
        format: 'mermaid'
      });
      if (edgeData && edgeData.edges) edges = edgeData.edges;
    } catch (error) {
      // The document nodes remain useful when the edge query is unavailable.
    }

    var width = svgArea.clientWidth || 300;
    var height = svgArea.clientHeight || 300;
    var centerX = width / 2;
    var centerY = height / 2;
    var radius = Math.min(width, height) / 2 - 40;
    var positions = {};
    documents.forEach(function(documentInfo, index) {
      var angle = (2 * Math.PI * index) / documents.length;
      positions[documentInfo.id] = {
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle)
      };
    });

    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:100%">';
    edges.forEach(function(edge) {
      var source = positions[edge.source_id];
      var target = positions[edge.target_id];
      if (source && target) {
        svg += '<line x1="' + source.x + '" y1="' + source.y + '" x2="' + target.x + '" y2="' + target.y + '" stroke="#555" stroke-width="1" opacity="0.5"/>';
      }
    });
    documents.forEach(function(documentInfo) {
      var position = positions[documentInfo.id];
      var label = (documentInfo.title || documentInfo.key || 'Doc').substring(0, 15);
      var fill = documentInfo.id === context.currentDocId() ? '#ff9800' : '#4a9eff';
      svg += '<circle cx="' + position.x + '" cy="' + position.y + '" r="20" fill="' + fill + '" stroke="#fff" stroke-width="2" style="cursor:pointer" onclick="window._docEditorOpenDocument(' + documentInfo.id + ')"/>';
      svg += '<text x="' + position.x + '" y="' + (position.y + 30) + '" text-anchor="middle" fill="var(--text,#ccc)" style="font-size:10px">' + context.escapeHtml(label) + '</text>';
    });
    svg += '</svg>';
    svgArea.innerHTML = svg;
  }

  window.DocEditorGraph = { render: render };
})();
