  // ===== FOLDER TEXT INDEX (PylonDB) ========================================
  // "Index this folder" ingests the folder's JSON into <Folder>.pylondb INSIDE
  // it (server side, FPT-aware). "Search this folder" queries THAT db and lands
  // on the exact file (+ matched section/field), opening it in the previewer.
  // OVERLAY (option B): filesystem stays the tree's source of truth; when a
  // folder has a <Folder>.pylondb we overlay index badges on its file children
  // (🔎 searchable / ⚠ convert-failed). Status cached per folder-url (short TTL).
  var _idxStatusCache = {};  // folderVfsUrl -> {t, p: Promise<{hasDb,items}>}
  function _indexStatus(folderUrl) {
    var now = Date.now(), c = _idxStatusCache[folderUrl];
    if (c && (now - c.t) < 20000) return c.p;
    var p = jget("/v1/ws/index/status?dir=" + encodeURIComponent(folderUrl))
      .then(function (r) { return (r && r.j) || { hasDb: false, items: {} }; })
      .catch(function () { return { hasDb: false, items: {} }; });
    _idxStatusCache[folderUrl] = { t: now, p: p };
    return p;
  }
  function _folderVfsUrl(be, node) {
    try { return be && be.sshUrl ? be.sshUrl(node) : (be ? sshUrl(be.absPath(node)) : null); }
    catch (e) { return null; }
  }
  // Augment children with index badges: FILE children from the parent folder's
  // .pylondb item map, and FOLDER children that have their OWN <name>.pylondb
  // (childDirs) — so an indexed subfolder is badged even if the parent isn't.
  function _applyIndexBadges(be, node, children) {
    var furl = _folderVfsUrl(be, node);
    if (!furl || !Array.isArray(children) || !children.length) return Promise.resolve(children);
    return _indexStatus(furl).then(function (st) {
      if (!st) return children;
      var items = st.items || {};
      var childDirs = {};
      (st.childDirs || []).forEach(function (n) { childDirs[n] = true; });
      children.forEach(function (ch) {
        if (!ch || ch.iconBadge) return;                     // keep existing badge
        if (ch.hasChildren && !(ch.data && ch.data.file)) {   // a physical folder
          if (childDirs[ch.name]) { ch.iconBadge = "\uD83D\uDD0E"; ch.iconBadgeClass = "idx-ok"; }
          return;
        }
        if (!st.hasDb) return;                               // files need the parent db
        var info = items[ch.name];
        if (!info) return;
        if (info.indexed) { ch.iconBadge = "\uD83D\uDD0E"; ch.iconBadgeClass = "idx-ok"; }
        else { ch.iconBadge = "\u26A0"; ch.iconBadgeClass = "idx-fail"; }
      });
      return children;
    }).catch(function () { return children; });
  }

  // 🧹 Migrate a legacy <Name>.pylondb → .pylon-ws/workspace.pylondb, then prune
  // redundant stray sub-indexes — one folder-level cleanup to the canonical
  // one-index-per-workspace layout. Dry-run-safe server side; here we just apply.
  function migrateCleanIndex(dirUrl) {
    status("migrating index → .pylon-ws …");
    jget("/v1/ws/index/migrate-legacy?apply=1&dir=" + encodeURIComponent(dirUrl)).then(function (r) {
      var j = r.j || {};
      var moved = (j.moved && j.moved.length) ? (" (moved " + j.moved.length + ")") : "";
      if (!j.ok && j.error) { status("migrate: " + j.error); }
      // Whether or not a legacy root DB existed, prune redundant stray sub-indexes.
      return jget("/v1/ws/index/prune-stray?apply=1&dir=" + encodeURIComponent(dirUrl)).then(function (pr) {
        var pj = pr.j || {};
        var freed = pj.bytes_freed ? (", freed " + Math.round(pj.bytes_freed / 1048576) + "MB") : "";
        status("✓ index consolidated to .pylon-ws" + moved +
               (pj.count ? (" · pruned " + pj.count + " stray" + freed) : ""));
        state._wfShape = null; try { renderWorkspaceFolder(_wfHost); } catch (e) {}
      }).catch(function () {
        status("✓ migrated index → .pylon-ws" + moved + " (prune skipped)");
      });
    }).catch(function (e) { status("migrate error: " + (e && e.message)); });
  }

  function indexFile(fileUrl) {
    status("indexing file…");
    jpost("/v1/ws/index/file", { url: fileUrl }).then(function (r) {
      var j = r.j || {};
      if (j.ok) {
        if (j.indexed) {
          status("✓ indexed " + (fileUrl.split("/").pop()) + " (" + (j.kind || "") + ", " + (j.nodes || 0) + " nodes)");
          state._wfShape = null; try { renderWorkspaceFolder(_wfHost); } catch (e) {}
          try { if (typeof state === "object" && state) { /* drop status cache so badge refreshes */ } } catch (e) {}
        } else {
          status("not indexed: " + (j.reason || "skipped"));
        }
      } else {
        status("index failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("index error: " + (e && e.message)); });
  }

  function indexFolder(dirUrl) {
    status("indexing folder…");
    jpost("/v1/ws/index/folder", { dir: dirUrl, detached: true }).then(function (r) {
      var j = r.j || {};
      if (!j.ok || !j.job) {
        if (j.ok) { status("✓ indexed " + (j.indexed || 0) + " new / " + (j.totalDocs || 0) + " total"); state._wfShape = null; try { renderWorkspaceFolder(_wfHost); } catch (e) {} }
        else status("index failed: " + (j.error || ("HTTP " + r.status)));
        return;
      }
      var job = j.job;
      var poll = function () {
        jget("/v1/ws/index/progress?job=" + encodeURIComponent(job)).then(function (pr) {
          var p = pr.j || {};
          if (p.state === "running") {
            status("indexing… " + (p.phase === "convert" ? ("converting " + (p.file || "") + " (" + (p.converted || 0) + " done)") : "scanning JSON…"));
            setTimeout(poll, 1200);
          } else if (p.state === "done") {
            var rr = p.result || {};
            status("✓ indexed " + (rr.indexed || 0) + " new / " + (rr.totalDocs || 0) +
              " total" + (rr.converted ? (", converted " + rr.converted) : "") +
              (rr.skipped ? (" (" + rr.skipped + " unchanged)") : ""));
            state._wfShape = null; try { renderWorkspaceFolder(_wfHost); } catch (e) {}
          } else if (p.state === "error") {
            status("index error: " + (p.error || "failed"));
          } else { setTimeout(poll, 1500); }
        }).catch(function () { setTimeout(poll, 2000); });
      };
      setTimeout(poll, 800);
    }).catch(function (e) { status("index error: " + (e && e.message)); });
  }

  function searchFolderDialog(dirUrl, prefillQuery) {
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    _dlgOpen({
      title: "🔍 Search this folder", width: 560,
      render: function (body) {
        body.innerHTML =
          '<div class="ws-hint" style="margin-bottom:6px">Full-text search the folder index (' +
          esc(dirUrl.split("/").pop() || "folder") + '.pylondb). A hit opens the exact file.</div>' +
          '<div style="display:flex;gap:6px;margin-bottom:8px">' +
          '<input id="ix-q" class="ai-input" placeholder="search text… (e.g. SCell, Cloud RAN, throughput)" style="flex:1">' +
          '<button id="ix-go" class="ai-btn ai-btn-primary">Search</button></div>' +
          '<label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--text-muted,#9aa0a6);margin-bottom:8px">' +
          '<input type="checkbox" id="ix-all"> Search ALL indexed folders (federated)</label>' +
          '<div id="ix-stat" class="ws-hint" style="margin-bottom:6px"></div>' +
          '<div id="ix-res" style="max-height:360px;overflow:auto"></div>';
        var qEl = body.querySelector("#ix-q"), goBtn = body.querySelector("#ix-go"),
            statEl = body.querySelector("#ix-stat"), resEl = body.querySelector("#ix-res"),
            allEl = body.querySelector("#ix-all");
        function run() {
          var q = (qEl.value || "").trim();
          if (!q) return;
          statEl.textContent = "searching…"; resEl.innerHTML = "";
          var all = allEl && allEl.checked;
          var ep = all
            ? ("/v1/ws/index/search-all?dir=" + encodeURIComponent(dirUrl) + "&q=" + encodeURIComponent(q) + "&limit=60")
            : ("/v1/ws/index/search?dir=" + encodeURIComponent(dirUrl) + "&q=" + encodeURIComponent(q) + "&limit=60");
          jget(ep)
            .then(function (r) {
              var j = r.j || {};
              if (!j.ok) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = (j.error || "not indexed — run 🔎 Index this folder first"); return; }
              statEl.style.color = ""; statEl.textContent = j.count + " hit" + (j.count === 1 ? "" : "s") +
                (all ? (" across " + (j.indexes || 0) + " index" + ((j.indexes === 1) ? "" : "es")) : "");
              resEl.innerHTML = (j.hits || []).map(function (h, i) {
                var loc = [h.indexName, h.section, h.field].filter(Boolean).join(" ▸ ");
                return '<div class="ix-hit" data-i="' + i + '" data-vfs="' + esc(h.vfsPath || "") + '" ' +
                  'style="padding:7px 9px;border:1px solid var(--border,#3f4147);border-radius:6px;margin-bottom:5px;cursor:pointer">' +
                  '<div style="font-weight:600;font-size:12px">' + esc(h.itemName || h.fileName || "(file)") +
                  (h.ident ? ' <span style="color:var(--text-muted,#9aa0a6);font-weight:400">· ' + esc(h.ident) + "</span>" : "") + "</div>" +
                  (loc ? '<div style="font-size:10px;color:var(--accent,#7aa2f7)">' + esc(loc) + "</div>" : "") +
                  '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-top:2px">' + esc((h.snippet || "").slice(0, 160)) + "</div>" +
                  '<div style="font-size:10px;color:var(--text-dim,#6b7280);margin-top:2px">' + esc(h.relPath || "") + "</div></div>";
              }).join("") || '<div class="ws-hint">no matches</div>';
              [].forEach.call(resEl.querySelectorAll(".ix-hit"), function (el) {
                el.onmouseenter = function () { el.style.background = "var(--bg-hover,#2a2c31)"; };
                el.onmouseleave = function () { el.style.background = ""; };
                el.onclick = function () {
                  var vp = el.getAttribute("data-vfs");
                  if (vp) { try { previewFile(vp.split("/").pop(), vp); } catch (e) {} }
                };
              });
            }).catch(function (e) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "error: " + (e && e.message); });
        }
        goBtn.onclick = run;
        qEl.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
        // Find mode (the tree filter widget) passes the typed text through — seed
        // the input and run immediately so the dialog opens on the result list,
        // not an empty box the user has to re-type into.
        var _pf = String(prefillQuery || "").trim();
        if (_pf) { qEl.value = _pf; setTimeout(function () { try { run(); } catch (e) {} }, 0); }
        setTimeout(function () { try { qEl.focus(); qEl.select(); } catch (e) {} }, 30);
      },
      actions: [{ label: "Close" }]
    });
  }

