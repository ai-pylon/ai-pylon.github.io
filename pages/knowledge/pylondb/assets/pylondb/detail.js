/* detail.js — Node detail tabs (Content/Metadata/Edges/Raw), breadcrumbs, copy buttons, search UX (#54/#55/#56). */
(function (global) {
  'use strict';

  var P = global.PylonDBViewer;
  var CONTENT_CHUNK = 16384;

  P.selectNode = async function (nodeId, opts) {
    opts = opts || {};
    var seq = ++P.state.detailSeq;
    P.state.selectedId = nodeId;
    P.highlightRow(nodeId);

    var d = document.getElementById('pdb-detail');
    d.innerHTML = '<div class="pdb-skel"></div><div class="pdb-skel"></div><div class="pdb-skel"></div>';

    var r = await P.api('node', {
      path: P.state.path,
      node_id: nodeId,
      max_chars: CONTENT_CHUNK,
      offset: 0,
      edge_limit: 100,
      edge_offset: 0
    }, { cache: true });

    if (seq !== P.state.detailSeq) return; // stale response guard (#57)
    if (!r.ok) {
      d.innerHTML = '<div class="pdb-err">' + P.esc(r.error || r._error || 'Failed to load node') + '</div>';
      return;
    }
    var n = r.node;
    P.state.selectedNode = n;

    if (!opts.skipPush) {
      P.updateUrl(P.state.path, n.id, P.state.alias);
    }
    if (opts.reveal) {
      P.revealInTree(n.ancestors || [], n.id);
    }

    P.renderBreadcrumbs(n);
    P.renderDetail(n);
  };

  P.renderBreadcrumbs = function (n) {
    var el = document.getElementById('pdb-crumbs');
    var parts = ['<a data-crumb="root">' + P.esc(P.state.alias || P.state.path.split(/[\\/]/).pop()) + '</a>'];
    (n.ancestors || []).forEach(function (a) {
      parts.push('<span>›</span><a data-crumb-id="' + a.id + '">' + P.esc(a.key || ('#' + a.id)) + '</a>');
    });
    parts.push('<span>›</span><b>' + P.esc(n.key || ('#' + n.id)) + '</b>');
    el.innerHTML = parts.join(' ');

    el.querySelectorAll('[data-crumb-id]').forEach(function (a) {
      a.onclick = function () { P.selectNode(parseInt(a.dataset.crumbId, 10), { reveal: true }); };
    });
    var rootLink = el.querySelector('[data-crumb="root"]');
    if (rootLink) rootLink.onclick = function () { P.openDatabase(P.state.path, { alias: P.state.alias }); };

    document.getElementById('pdb-copy-id').style.display = 'inline-block';
    document.getElementById('pdb-copy-vis').style.display = P.state.alias ? 'inline-block' : 'none';
    document.getElementById('pdb-reveal-btn').style.display = 'inline-block';
  };

  P.buildVisUri = function (n) {
    if (!P.state.alias || !n) return '';
    var segs = (n.ancestors || []).map(function (a) { return a.key || ('#' + a.id); });
    segs.push(n.key || ('#' + n.id));
    return 'vis://pylondb/' + P.state.alias + '/' + segs.join('/');
  };

  P.renderDetail = function (n) {
    var d = document.getElementById('pdb-detail');
    var tab = P.state.activeTab || 'content';
    var metaCount = n.metadata ? Object.keys(n.metadata).length : 0;
    var edgeTotal = n.edge_total != null ? n.edge_total : (n.edges ? n.edges.length : 0);

    var header =
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<h2 style="margin:0;font-size:16px">' + P.esc(n.key || ('#' + n.id)) + '</h2>' +
        '<span class="pdb-chip" style="' + P.typeStyle(n.type) + '">' + P.esc(n.type) + '</span>' +
        (n.status ? '<span class="pdb-badge">' + P.esc(n.status) + '</span>' : '') +
      '</div>' +
      '<div class="pdb-muted" style="margin-top:4px">id #' + n.id + ' · ' +
        (n.child_count || 0).toLocaleString() + ' children · ' +
        edgeTotal.toLocaleString() + ' edges · ' +
        P.fmtBytes(n.content_length || 0) + ' content</div>' +
      (n.description ? '<div style="margin-top:6px;font-size:13px;color:var(--text-secondary)">' + P.esc(n.description) + '</div>' : '');

    var tabsHtml =
      '<div class="pdb-tabs">' +
        '<button class="pdb-tab ' + (tab === 'content' ? 'active' : '') + '" data-tab="content">Content</button>' +
        '<button class="pdb-tab ' + (tab === 'metadata' ? 'active' : '') + '" data-tab="metadata">Metadata (' + metaCount + ')</button>' +
        '<button class="pdb-tab ' + (tab === 'edges' ? 'active' : '') + '" data-tab="edges">Edges (' + edgeTotal.toLocaleString() + ')</button>' +
        '<button class="pdb-tab ' + (tab === 'raw' ? 'active' : '') + '" data-tab="raw">Raw</button>' +
      '</div><div id="pdb-tab-body"></div>';

    d.innerHTML = header + tabsHtml;
    d.querySelectorAll('.pdb-tab').forEach(function (btn) {
      btn.onclick = function () {
        P.state.activeTab = btn.dataset.tab;
        P.renderDetail(n);
      };
    });

    var body = document.getElementById('pdb-tab-body');
    if (tab === 'content') P.renderContentTab(body, n);
    else if (tab === 'metadata') P.renderMetadataTab(body, n);
    else if (tab === 'edges') P.renderEdgesTab(body, n);
    else body.innerHTML = '<pre class="pdb-pre">' + P.esc(JSON.stringify(n, null, 2)) + '</pre>';
  };

  P.renderContentTab = function (body, n) {
    var content = n.content || '';
    if (!content) {
      body.innerHTML = '<div class="pdb-muted">(no content)</div>';
      return;
    }
    var isCode = /^code\.|file\.code|document\.code|document\.diagram/.test(n.type || '');
    if (!isCode && global.marked && typeof global.marked.parse === 'function') {
      var wrap = document.createElement('div');
      wrap.className = 'pdb-md';
      wrap.innerHTML = global.marked.parse(content);
      body.appendChild(wrap);
    } else {
      var pre = document.createElement('pre');
      pre.className = 'pdb-pre';
      pre.textContent = content;
      body.appendChild(pre);
    }
    if (n.truncated) {
      var moreBtn = document.createElement('button');
      moreBtn.className = 'pdb-btn sm';
      moreBtn.style.marginTop = '8px';
      moreBtn.textContent = 'Show more (' + P.fmtBytes((n.content_length || 0) - content.length) + ' remaining)';
      moreBtn.onclick = async function () {
        moreBtn.disabled = true;
        moreBtn.textContent = 'Loading…';
        var r = await P.api('node', {
          path: P.state.path, node_id: n.id,
          max_chars: CONTENT_CHUNK * 4, offset: content.length, edge_limit: 1
        }, { cache: true });
        if (r.ok && r.node) {
          n.content = (n.content || '') + (r.node.content || '');
          n.truncated = r.node.truncated;
          P.renderDetail(n);
        }
      };
      body.appendChild(moreBtn);
    }
  };

  P.renderMetadataTab = function (body, n) {
    var md = n.metadata || {};
    var keys = Object.keys(md);
    if (!keys.length) {
      body.innerHTML = '<div class="pdb-muted">(no metadata)</div>';
      return;
    }
    var rows = keys.sort().map(function (k) {
      var v = md[k];
      var rendered = (v && typeof v === 'object')
        ? '<pre class="pdb-pre" style="margin:0;padding:4px 6px">' + P.esc(JSON.stringify(v, null, 2)) + '</pre>'
        : P.esc(String(v));
      return '<tr><th style="width:180px">' + P.esc(k) + '</th><td>' + rendered + '</td></tr>';
    }).join('');
    body.innerHTML = '<table class="pdb-table"><tbody>' + rows + '</tbody></table>';
  };

  P.renderEdgesTab = function (body, n) {
    var edges = n.edges || [];
    var total = n.edge_total != null ? n.edge_total : edges.length;
    if (!total) {
      body.innerHTML = '<div class="pdb-muted">(no edges)</div>';
      return;
    }
    // Group by type + direction (#55)
    var groups = {};
    edges.forEach(function (e) {
      var gk = (e.type || 'edge') + ' (' + (e.direction === 'in' ? 'incoming' : 'outgoing') + ')';
      (groups[gk] = groups[gk] || []).push(e);
    });
    var html = '';
    if (n.edge_counts && Object.keys(n.edge_counts).length) {
      html += '<div style="margin-bottom:8px;display:flex;gap:6px;flex-wrap:wrap">' +
        Object.keys(n.edge_counts).map(function (k) {
          return '<span class="pdb-badge">' + P.esc(k) + ': ' + n.edge_counts[k].toLocaleString() + '</span>';
        }).join('') + '</div>';
    }
    Object.keys(groups).sort().forEach(function (gk) {
      html += '<div class="pdb-edge-group"><h4>' + P.esc(gk) + '</h4><table class="pdb-table"><tbody>';
      groups[gk].forEach(function (e) {
        var arrow = e.direction === 'in' ? '←' : '→';
        var targetId = e.other_id != null ? e.other_id : (e.source_id === n.id ? e.target_id : e.source_id);
        var label = e.other_key || ('#' + targetId);
        html += '<tr>' +
          '<td style="width:28px">' + arrow + '</td>' +
          '<td><a class="pdb-ref" data-nav-id="' + targetId + '">' + P.esc(label) + '</a> ' +
            (e.other_type ? '<span class="pdb-chip" style="' + P.typeStyle(e.other_type) + '">' + P.esc(e.other_type) + '</span>' : '') +
          '</td>' +
          '<td style="width:70px" class="pdb-muted">#' + targetId + '</td>' +
        '</tr>';
      });
      html += '</tbody></table></div>';
    });
    body.innerHTML = html;

    body.querySelectorAll('[data-nav-id]').forEach(function (a) {
      a.onclick = function () { P.selectNode(parseInt(a.dataset.navId, 10), { reveal: true }); };
    });

    if (edges.length < total) {
      var moreBtn = document.createElement('button');
      moreBtn.className = 'pdb-btn sm';
      moreBtn.textContent = 'Load more edges (' + (total - edges.length).toLocaleString() + ' remaining)';
      moreBtn.onclick = async function () {
        moreBtn.disabled = true;
        var r = await P.api('node', {
          path: P.state.path, node_id: n.id,
          max_chars: 1, edge_limit: 100, edge_offset: edges.length
        }, { cache: true });
        if (r.ok && r.node && r.node.edges) {
          n.edges = n.edges.concat(r.node.edges);
          P.renderDetail(n);
        }
      };
      body.appendChild(moreBtn);
    }
  };

  // --- Search UX with debounce + AbortController + type chips + paging (#56) ---
  var _searchTimer = null;
  P.scheduleSearch = function () {
    clearTimeout(_searchTimer);
    _searchTimer = setTimeout(function () { P.doSearch(0); }, 250);
  };

  P.doSearch = async function (offset) {
    offset = offset || 0;
    var q = (document.getElementById('pdb-search-q').value || '').trim();
    if (!q || !P.state.path) return;

    if (P.state.searchAbort) {
      try { P.state.searchAbort.abort(); } catch (_e) { /* ignore */ }
    }
    var ctrl = new AbortController();
    P.state.searchAbort = ctrl;
    var seq = ++P.state.searchSeq;

    P.state.searchMode = true;
    document.getElementById('pdb-left-bar').style.display = 'flex';
    document.getElementById('pdb-clear-search').style.display = 'inline-block';

    var treeEl = document.getElementById('pdb-tree');
    if (offset === 0) {
      treeEl.innerHTML = '<div class="pdb-skel"></div><div class="pdb-skel"></div>';
    }

    var underChecked = document.getElementById('pdb-search-under').checked;
    var args = {
      path: P.state.path,
      query: q,
      limit: 50,
      offset: offset
    };
    if (P.state.searchTypeFilter) args.type = P.state.searchTypeFilter;
    if (underChecked && P.state.selectedId != null) args.under_id = P.state.selectedId;

    var r = await P.api('search', args, { signal: ctrl.signal });
    if (r.aborted || seq !== P.state.searchSeq) return;
    if (!r.ok) {
      treeEl.innerHTML = '<div class="pdb-err">' + P.esc(r.error || r._error || 'Search failed') + '</div>';
      return;
    }

    var html = '';
    if (offset === 0) {
      var types = (P.state.stats && P.state.stats.per_type_nodes) ? Object.keys(P.state.stats.per_type_nodes).sort() : [];
      html += '<div style="padding:4px 6px;border-bottom:1px solid var(--border)">' +
        '<div class="pdb-muted">' + (r.total_estimate != null ? r.total_estimate.toLocaleString() : r.count) +
        ' hit(s) for "' + P.esc(q) + '"' + (r.quoted_fallback ? ' (quoted)' : '') + '</div>';
      if (types.length) {
        html += '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px">' +
          '<button class="pdb-btn sm ' + (!P.state.searchTypeFilter ? 'primary' : '') + '" data-stype="">All</button>' +
          types.slice(0, 12).map(function (t) {
            return '<button class="pdb-btn sm ' + (P.state.searchTypeFilter === t ? 'primary' : '') + '" data-stype="' + P.esc(t) + '">' + P.esc(t) + '</button>';
          }).join('') + '</div>';
      }
      html += '</div><div id="pdb-search-hits"></div>';
      treeEl.innerHTML = html;
      treeEl.querySelectorAll('[data-stype]').forEach(function (b) {
        b.onclick = function () {
          P.state.searchTypeFilter = b.dataset.stype;
          P.doSearch(0);
        };
      });
    }

    var box = document.getElementById('pdb-search-hits');
    if (!box) return;
    var oldMore = box.querySelector('.pdb-search-more');
    if (oldMore) oldMore.remove();

    (r.nodes || []).forEach(function (n) {
      var div = document.createElement('div');
      div.className = 'pdb-hit';
      var snipHtml = P.esc(n.snippet || n.preview || '').replace(/«([^»]*)»/g, '<mark>$1</mark>');
      div.innerHTML =
        '<div><span class="pdb-chip" style="' + P.typeStyle(n.type) + '">' + P.esc(n.type) + '</span> ' +
          '<b>' + P.esc(n.key || ('#' + n.id)) + '</b></div>' +
        (n.vis_path ? '<div class="pdb-muted" style="font-family:var(--pdb-mono);font-size:11px">' + P.esc(n.vis_path) + '</div>' : '') +
        (snipHtml ? '<div class="pdb-hit-snip">' + snipHtml + '</div>' : '');
      div.onclick = function () { P.selectNode(n.id); };
      box.appendChild(div);
    });

    if (r.more > 0) {
      var mb = document.createElement('button');
      mb.className = 'pdb-btn sm pdb-search-more';
      mb.style.margin = '8px';
      mb.textContent = 'Load more hits (' + r.more.toLocaleString() + ' remaining)';
      mb.onclick = function () { P.doSearch(offset + 50); };
      box.appendChild(mb);
    }
  };
})(window);
