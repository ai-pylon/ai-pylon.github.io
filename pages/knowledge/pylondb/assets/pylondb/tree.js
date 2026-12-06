/* tree.js — Source picker, paged tree rows, type chips, in-level filter, keyboard nav, reveal-in-tree (#52/#53/#54). */
(function (global) {
  'use strict';

  var P = global.PylonDBViewer;
  var PAGE_SIZE = 200;

  P.showSourcePicker = async function () {
    var treeEl = document.getElementById('pdb-tree');
    var leftBar = document.getElementById('pdb-left-bar');
    leftBar.style.display = 'none';
    P.state.searchMode = false;
    treeEl.innerHTML = '<div class="pdb-skel"></div><div class="pdb-skel"></div>';

    var regRes = await P.api('vis_registry', { probe: true });
    var regs = (regRes && regRes.ok && regRes.registry) ? regRes.registry : {};
    P.state.aliases = regs;

    var html = '<div class="pdb-card"><h3>Registered VIS Aliases</h3>';
    var names = Object.keys(regs).sort();
    if (!names.length) {
      html += '<div class="pdb-muted">No VIS aliases registered yet. Use VIS Admin or open any .pylondb path above.</div>';
    } else {
      names.forEach(function (a) {
        var r = regs[a] || {};
        var ok = r.reachable !== false;
        var nodes = r.probe && r.probe.nodes != null ? (r.probe.nodes.toLocaleString() + ' nodes') : (r.probe && r.probe.reach === 'remote' ? 'remote' : '');
        html += '<div class="pdb-alias-row">' +
          '<div style="min-width:0;flex:1">' +
            '<div><b>' + P.esc(a) + '</b> ' +
              '<span class="pdb-badge ' + (ok ? 'pdb-ok' : '') + '">' + (ok ? 'reachable' : 'stale') + '</span> ' +
              (nodes ? '<span class="pdb-muted">' + P.esc(nodes) + '</span>' : '') +
            '</div>' +
            '<div class="pdb-muted" style="font-family:var(--pdb-mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + P.esc(r.path || '') + '</div>' +
          '</div>' +
          '<button class="pdb-btn sm primary" data-open-alias="' + P.esc(a) + '" data-open-path="' + P.esc(r.path || '') + '">Open</button>' +
        '</div>';
      });
    }
    html += '</div>';

    var recent = P.getRecent();
    html += '<div class="pdb-card"><h3>Recent Databases</h3>';
    if (!recent.length) {
      html += '<div class="pdb-muted">No recent paths yet.</div>';
    } else {
      recent.forEach(function (rp) {
        html += '<div class="pdb-alias-row">' +
          '<span class="pdb-muted" style="font-family:var(--pdb-mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">' + P.esc(rp) + '</span>' +
          '<button class="pdb-btn sm" data-open-path="' + P.esc(rp) + '">Open</button>' +
        '</div>';
      });
    }
    html += '</div>';
    treeEl.innerHTML = html;

    treeEl.querySelectorAll('[data-open-path]').forEach(function (btn) {
      btn.onclick = function () {
        P.openDatabase(btn.dataset.openPath, { alias: btn.dataset.openAlias || '' });
      };
    });
  };

  P.openFileDialog = function () {
    if (global.AppUIFileDialog && typeof global.AppUIFileDialog.open === 'function') {
      global.AppUIFileDialog.open({
        title: 'Select a PylonDB (.pylondb / .db)',
        extensions: ['.pylondb', '.db'],
        onSelect: function (picked) {
          var p = typeof picked === 'string' ? picked : (picked && (picked.url || picked.path));
          if (p) P.openDatabase(p);
        }
      });
      return;
    }
    var inp = document.getElementById('pdb-path');
    inp.focus();
    P.toast('Enter a local or vfs:// path and press Enter');
  };

  P.openDatabase = async function (path, opts) {
    opts = opts || {};
    path = String(path || '').trim();
    if (!path) return;

    document.getElementById('pdb-path').value = path;
    P.state.path = path;
    P.state.alias = opts.alias || P.findAliasForPath(path);
    P.state.searchMode = false;
    P.state.expanded.clear();
    P.state.nodeRows.clear();

    var treeEl = document.getElementById('pdb-tree');
    var leftBar = document.getElementById('pdb-left-bar');
    leftBar.style.display = 'flex';
    document.getElementById('pdb-clear-search').style.display = 'none';
    treeEl.innerHTML = '<div class="pdb-skel"></div><div class="pdb-skel"></div><div class="pdb-skel"></div>';

    // Single-hop browse {path} returns open+stats+first root page (#44)
    var r = await P.api('browse', { path: path, limit: PAGE_SIZE, offset: 0 }, { cache: false });
    if (!r.ok) {
      treeEl.innerHTML = '<div class="pdb-err">' + P.esc(r.error || r._error || 'Open failed') + '</div>';
      document.getElementById('pdb-summary').textContent = '';
      return;
    }
    P.addRecent(path);
    P.state.stats = r.stats || {};
    P.state.types = r.types || [];

    var st = P.state.stats;
    document.getElementById('pdb-summary').textContent =
      'v' + (r.schema_version || '4') + ' · ' +
      (st.nodes != null ? st.nodes.toLocaleString() + ' nodes' : '') + ' · ' +
      (st.edges != null ? st.edges.toLocaleString() + ' edges' : '') + ' · ' +
      (r.root_count != null ? r.root_count.toLocaleString() + ' roots' : '');

    document.getElementById('pdb-crumbs').innerHTML =
      '<a id="pdb-crumb-root">' + P.esc(P.state.alias || path.split(/[\\/]/).pop()) + '</a>';
    document.getElementById('pdb-crumb-root').onclick = function () { P.openDatabase(path, { alias: P.state.alias }); };

    treeEl.innerHTML = '';
    var box = document.createElement('div');
    box.id = 'pdb-tree-root-box';
    treeEl.appendChild(box);

    var ch = r.children || { nodes: [], total: 0, offset: 0 };
    P.appendNodesToBox(box, ch.nodes || [], null, ch.total || 0, (ch.nodes || []).length);

    if (!opts.skipPush) {
      P.updateUrl(path, opts.nodeId || null, P.state.alias);
    }
    if (opts.nodeId) {
      await P.selectNode(opts.nodeId, { reveal: true, skipPush: true });
    }
  };

  P.findAliasForPath = function (path) {
    var regs = P.state.aliases || {};
    var norm = String(path || '').replace(/\\/g, '/');
    for (var a in regs) {
      if (regs[a] && String(regs[a].path || '').replace(/\\/g, '/') === norm) return a;
    }
    return '';
  };

  P.appendNodesToBox = function (box, nodes, parentId, total, loadedCount) {
    // Remove previous 'load more' button if present
    var prevMore = box.querySelector(':scope > .pdb-more-wrap');
    if (prevMore) prevMore.remove();

    nodes.forEach(function (n) {
      box.appendChild(P.buildNodeRow(n));
    });

    if (loadedCount < total) {
      var moreWrap = document.createElement('div');
      moreWrap.className = 'pdb-more-wrap';
      moreWrap.style.padding = '4px 6px';
      var rem = total - loadedCount;
      var btn = document.createElement('button');
      btn.className = 'pdb-btn sm';
      btn.textContent = 'Load ' + Math.min(PAGE_SIZE, rem) + ' more (' + rem.toLocaleString() + ' remaining)';
      var loadNext = async function () {
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = 'Loading…';
        var op = parentId == null ? 'roots' : 'children';
        var args = parentId == null
          ? { path: P.state.path, limit: PAGE_SIZE, offset: loadedCount }
          : { path: P.state.path, node_id: parentId, limit: PAGE_SIZE, offset: loadedCount };
        var r = await P.api(op, args, { cache: true });
        if (r.ok) {
          P.appendNodesToBox(box, r.nodes || [], parentId, r.total || total, loadedCount + (r.nodes || []).length);
        } else {
          btn.disabled = false;
          btn.textContent = 'Retry load more';
        }
      };
      btn.onclick = loadNext;
      moreWrap.appendChild(btn);
      box.appendChild(moreWrap);
      // Auto-load next page on scroll (#53)
      if (typeof IntersectionObserver === 'function') {
        var treeRoot = document.getElementById('pdb-tree');
        var io = new IntersectionObserver(function (entries) {
          if (entries.some(function (e) { return e.isIntersecting; })) {
            io.disconnect();
            loadNext();
          }
        }, { root: treeRoot, rootMargin: '120px' });
        io.observe(moreWrap);
      }
    }
    P.applyLevelFilter();
  };

  P.buildNodeRow = function (n) {
    var wrap = document.createElement('div');
    wrap.className = 'pdb-node-wrap';
    wrap.dataset.id = String(n.id);
    wrap.dataset.label = ((n.key || '') + ' ' + (n.type || '') + ' ' + (n.preview || '')).toLowerCase();

    var row = document.createElement('div');
    row.className = 'pdb-row';
    row.dataset.id = String(n.id);
    var tog = n.has_children ? '▸' : '·';
    var badge = n.child_count > 0 ? '<span class="pdb-badge">' + n.child_count.toLocaleString() + '</span>' : '';
    row.innerHTML =
      '<span class="pdb-tog">' + tog + '</span>' +
      '<span class="pdb-chip" style="' + P.typeStyle(n.type) + '">' + P.esc(n.type) + '</span>' +
      '<span class="pdb-key">' + P.esc(n.key || ('#' + n.id)) + '</span>' +
      (n.preview ? '<span class="pdb-prev">' + P.esc(n.preview.slice(0, 70)) + '</span>' : '') +
      badge;

    var kids = document.createElement('div');
    kids.className = 'pdb-kids';
    kids.style.display = 'none';

    var entry = { wrap: wrap, row: row, kids: kids, node: n, loaded: false };
    P.state.nodeRows.set(n.id, entry);

    row.onclick = async function (ev) {
      ev.stopPropagation();
      P.selectNode(n.id);
      if (n.has_children) {
        await P.toggleExpand(n.id);
      }
    };

    wrap.appendChild(row);
    wrap.appendChild(kids);
    return wrap;
  };

  P.toggleExpand = async function (nodeId, forceOpen) {
    var entry = P.state.nodeRows.get(nodeId);
    if (!entry || !entry.node.has_children) return;
    var isOpen = entry.kids.style.display !== 'none';
    var nextOpen = forceOpen !== undefined ? Boolean(forceOpen) : !isOpen;
    if (nextOpen && !entry.loaded) {
      entry.kids.innerHTML = '<div class="pdb-muted" style="padding:3px 6px">Loading…</div>';
      entry.kids.style.display = 'block';
      var r = await P.api('children', { path: P.state.path, node_id: nodeId, limit: PAGE_SIZE, offset: 0 }, { cache: true });
      entry.kids.innerHTML = '';
      if (r.ok) {
        entry.loaded = true;
        P.appendNodesToBox(entry.kids, r.nodes || [], nodeId, r.total || 0, (r.nodes || []).length);
      } else {
        entry.kids.innerHTML = '<div class="pdb-err">' + P.esc(r.error || 'Failed to load children') + '</div>';
      }
    }
    entry.kids.style.display = nextOpen ? 'block' : 'none';
    var tog = entry.row.querySelector('.pdb-tog');
    if (tog) tog.textContent = nextOpen ? '▾' : '▸';
    if (nextOpen) P.state.expanded.add(nodeId); else P.state.expanded.delete(nodeId);
  };

  P.highlightRow = function (nodeId) {
    document.querySelectorAll('#pdb-tree .pdb-row.sel').forEach(function (e) { e.classList.remove('sel'); });
    var entry = P.state.nodeRows.get(nodeId);
    if (entry && entry.row) {
      entry.row.classList.add('sel');
      entry.row.scrollIntoView({ block: 'nearest' });
    }
  };

  P.revealInTree = async function (ancestors, targetId) {
    if (P.state.searchMode) {
      await P.openDatabase(P.state.path, { alias: P.state.alias, skipPush: true });
    }
    var chain = (ancestors || []).map(function (a) { return a.id; });
    for (var i = 0; i < chain.length; i++) {
      var aid = chain[i];
      if (P.state.nodeRows.has(aid)) {
        await P.toggleExpand(aid, true);
      }
    }
    P.highlightRow(targetId);
  };

  P.applyLevelFilter = function () {
    var inp = document.getElementById('pdb-level-filter');
    var q = (inp && inp.value || '').trim().toLowerCase();
    document.querySelectorAll('#pdb-tree .pdb-node-wrap').forEach(function (w) {
      if (!q) { w.style.display = ''; return; }
      var match = (w.dataset.label || '').indexOf(q) >= 0;
      w.style.display = match ? '' : 'none';
    });
  };

  // Keyboard navigation in tree (#53)
  P.bindTreeKeyboard = function () {
    var treeEl = document.getElementById('pdb-tree');
    treeEl.addEventListener('keydown', function (ev) {
      if (P.state.searchMode) return;
      var rows = Array.from(treeEl.querySelectorAll('.pdb-row')).filter(function (r) {
        return r.offsetParent !== null;
      });
      if (!rows.length) return;
      var curIdx = rows.findIndex(function (r) { return r.classList.contains('sel'); });
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        var next = rows[Math.min(rows.length - 1, curIdx + 1)];
        if (next) P.selectNode(parseInt(next.dataset.id, 10));
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        var prev = rows[Math.max(0, curIdx - 1)];
        if (prev) P.selectNode(parseInt(prev.dataset.id, 10));
      } else if (ev.key === 'ArrowRight' && curIdx >= 0) {
        ev.preventDefault();
        P.toggleExpand(parseInt(rows[curIdx].dataset.id, 10), true);
      } else if (ev.key === 'ArrowLeft' && curIdx >= 0) {
        ev.preventDefault();
        P.toggleExpand(parseInt(rows[curIdx].dataset.id, 10), false);
      } else if (ev.key === 'Enter' && curIdx >= 0) {
        ev.preventDefault();
        var id = parseInt(rows[curIdx].dataset.id, 10);
        P.selectNode(id);
        P.toggleExpand(id);
      }
    });
  };
})(window);
