export function createGitDialogs(host) {
  const { esc, status, jpost, _dlgOpen, _ctxMenu, refreshTrees } = host;
  // Shared HTML-escape wrapper for this partial's git dialogs (#16: was defined
  // identically inside both gitDiffFile and the history dialog). Delegates to the
  // module-global esc; the try/catch keeps rendering resilient if esc throws.
  function _esc(s) { try { return esc(s); } catch (e) { return String(s == null ? "" : s); } }

  function gitBranchDialog(repoUrl, repoName) {
    repoUrl = String(repoUrl || "").trim();
    if (!repoUrl) { status("no repo url"); return; }
    status("reading branches…");
    jpost("/v1/ws/git/branches", { url: repoUrl }).then(function (r) {
      var j = (r && r.j) || {};
      if (!(r.ok && j.ok)) { status("git: " + (j.error || ("HTTP " + r.status))); return; }
      var brs = j.branches || [];
      var cur = j.current || "";
      if (typeof _dlgOpen !== "function") {
        // Fallback: prompt to type a branch name.
        var _pick = null;
        try { _pick = window.prompt("Checkout branch (current: " + cur + "):\n" + brs.map(function (b) { return b.name; }).join(", "), cur); } catch (e) { _pick = null; }
        if (_pick && _pick.trim() && _pick.trim() !== cur) _gitDoCheckout(repoUrl, _pick.trim(), false);
        return;
      }
      _dlgOpen({
        title: "🌿 Git — " + (repoName || "repository"), width: 460,
        render: function (body, dlg) {
          var _head = j.detached
            ? ('<span style="color:var(--color-warning,#faa61a)">detached @ ' + esc(j.sha || "HEAD") + '</span>')
            : ('on <b>' + esc(cur) + '</b>');
          body.innerHTML =
            '<div class="ws-hint" style="margin-bottom:8px">Currently ' + _head + '</div>' +
            '<div id="gb-status" style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-bottom:8px">checking status…</div>' +
            '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-bottom:2px">Branches (click to checkout · right-click for more)</div>' +
            '<div id="gb-list" style="max-height:220px;overflow:auto;border:1px solid var(--border,#2a2c31);border-radius:5px;font-size:12px"></div>' +
            '<div style="display:flex;gap:6px;margin-top:8px;align-items:center">' +
              '<input id="gb-new" class="ai-input" placeholder="new branch name…" style="flex:1;font-size:12px">' +
              '<a href="#" id="gb-create" class="ai-btn" style="font-size:11px">+ Create</a>' +
            '</div>' +
            '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin:10px 0 2px">Checkout a commit / ref (SHA, tag, HEAD~3…)</div>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              '<input id="gb-rev" class="ai-input" placeholder="commit SHA or ref…" style="flex:1;font-size:12px">' +
              '<label style="font-size:11px;color:var(--text-muted,#9aa0a6);display:flex;align-items:center;gap:3px;white-space:nowrap"><input type="checkbox" id="gb-detach" checked style="margin:0">detach</label>' +
              '<a href="#" id="gb-co-rev" class="ai-btn" style="font-size:11px">Checkout</a>' +
            '</div>' +
            '<div style="margin-top:10px;display:flex;gap:6px;align-items:center;justify-content:flex-end;flex-wrap:wrap">' +
              '<a href="#" id="gb-fetch" class="ai-btn" style="font-size:11px">⟳ Fetch</a>' +
              '<a href="#" id="gb-pull" class="ai-btn" style="font-size:11px">⬇ Pull (ff-only)</a>' +
              '<a href="#" id="gb-push" class="ai-btn" style="font-size:11px">⬆ Push</a>' +
              '<a href="#" id="gb-history" class="ai-btn" style="font-size:11px">🌳 Git history…</a>' +
            '</div>';
          var listEl = body.querySelector("#gb-list");
          function _row(b) {
            var mark = b.current ? '✓ ' : '\u00a0\u00a0';
            var tag = b.remote ? ' <span style="color:var(--text-muted,#9aa0a6)">(remote)</span>' : '';
            return '<div class="gb-opt" data-b="' + esc(b.name) + '" data-remote="' + (b.remote ? "1" : "0") + '" ' +
              'style="padding:5px 9px;cursor:pointer;white-space:nowrap' +
              (b.current ? ';background:var(--accent-bg,rgba(79,195,247,.15));font-weight:600' : '') + '">' +
              mark + '🌿 ' + esc(b.name) + tag + '</div>';
          }
          listEl.innerHTML = brs.length ? brs.map(_row).join("") : '<div style="padding:8px;color:var(--text-muted,#9aa0a6)">(no branches)</div>';
          [].forEach.call(listEl.querySelectorAll(".gb-opt"), function (el) {
            el.onmouseenter = function () { if (el.getAttribute("data-b") !== cur) el.style.background = "var(--bg-hover,#2a2c31)"; };
            el.onmouseleave = function () { if (el.getAttribute("data-b") !== cur) el.style.background = ""; };
            el.onclick = function () {
              var nm = el.getAttribute("data-b");
              if (!nm || nm === cur) return;
              try { dlg.close && dlg.close(); } catch (e) {}
              _gitDoCheckout(repoUrl, nm, false);
            };
            // Right-click a LOCAL branch → rename / delete (danger-gated).
            el.oncontextmenu = function (ev) {
              ev.preventDefault();
              if (el.getAttribute("data-remote") === "1") return;   // local only
              var nm = el.getAttribute("data-b");
              if (!nm) return;
              var isCur = (nm === cur);
              var items = [
                { label: "✎ Rename…", action: function () { _gitRenameBranch(repoUrl, nm, repoName); } },
              ];
              if (!isCur) {
                items.push({ label: "🗑 Delete", action: function () { _gitDeleteBranch(repoUrl, nm, false, repoName); } });
                items.push({ label: "🗑 Force delete (-D)", danger: true, action: function () { _gitDeleteBranch(repoUrl, nm, true, repoName); } });
              }
              try {
                if (window.AppUIContextMenu && AppUIContextMenu.show) AppUIContextMenu.show(ev, items);
                else if (typeof _ctxMenu === "function") _ctxMenu(ev, items);
              } catch (e) {}
            };
          });
          var newEl = body.querySelector("#gb-new"), createEl = body.querySelector("#gb-create");
          if (createEl) createEl.onclick = function (ev) {
            ev.preventDefault();
            var nm = (newEl.value || "").trim();
            if (!nm) { status("type a branch name"); return; }
            try { dlg.close && dlg.close(); } catch (e) {}
            _gitDoCheckout(repoUrl, nm, true);
          };
          var revEl = body.querySelector("#gb-rev"),
              detachEl = body.querySelector("#gb-detach"),
              coRevEl = body.querySelector("#gb-co-rev"),
              histEl = body.querySelector("#gb-history");
          if (coRevEl) coRevEl.onclick = function (ev) {
            ev.preventDefault();
            var rev = (revEl.value || "").trim();
            if (!rev) { status("type a commit SHA or ref"); return; }
            try { dlg.close && dlg.close(); } catch (e) {}
            _gitDoCheckout(repoUrl, null, false, { commit: rev, detach: !!(detachEl && detachEl.checked) });
          };
          if (revEl) revEl.onkeydown = function (ev) {
            if (ev.key === "Enter" && coRevEl) { ev.preventDefault(); coRevEl.onclick(ev); }
          };
          if (histEl) histEl.onclick = function (ev) {
            ev.preventDefault();
            try { dlg.close && dlg.close(); } catch (e) {}
            gitHistoryDialog(repoUrl, repoName);
          };
          var fetchEl = body.querySelector("#gb-fetch"), pullEl = body.querySelector("#gb-pull");
          if (fetchEl) fetchEl.onclick = function (ev) {
            ev.preventDefault();
            fetchEl.textContent = "fetching…";
            _gitFetchPull(repoUrl, "fetch").then(function () { try { fetchEl.textContent = "⟳ Fetch"; } catch (e) {} });
          };
          if (pullEl) pullEl.onclick = function (ev) {
            ev.preventDefault();
            try { dlg.close && dlg.close(); } catch (e) {}
            _gitFetchPull(repoUrl, "pull");
          };
          // Load the working-tree status summary (ahead/behind + dirty counts).
          var statEl = body.querySelector("#gb-status");
          jpost("/v1/ws/git/status", { url: repoUrl }).then(function (r) {
            if (!statEl) return;
            var s = (r && r.j) || {};
            if (!(r.ok && s.ok)) { statEl.textContent = ""; return; }
            var bits = [];
            if (s.branch) bits.push(s.detached ? ("detached") : ("⎇ " + s.branch));
            if (s.upstream) {
              var ab = [];
              if (s.ahead) ab.push("↑" + s.ahead);
              if (s.behind) ab.push("↓" + s.behind);
              bits.push(s.upstream + (ab.length ? (" " + ab.join(" ")) : ""));
            }
            var dirty = [];
            if (s.staged) dirty.push(s.staged + " staged");
            if (s.unstaged) dirty.push(s.unstaged + " modified");
            if (s.untracked) dirty.push(s.untracked + " untracked");
            if (s.conflicts) dirty.push(s.conflicts + " conflict" + (s.conflicts > 1 ? "s" : ""));
            bits.push(s.clean ? "✓ clean" : dirty.join(", "));
            statEl.textContent = "Git: " + bits.join(" · ");
          }).catch(function () { if (statEl) statEl.textContent = ""; });
          // Push (write → confirm first; surfaces "diverged — pull first" etc.).
          var pushEl = body.querySelector("#gb-push");
          if (pushEl) pushEl.onclick = function (ev) {
            ev.preventDefault();
            var ok = true;
            try { ok = window.confirm("Push the current branch to its upstream remote?"); } catch (e) { ok = true; }
            if (!ok) return;
            pushEl.textContent = "pushing…";
            jpost("/v1/ws/git/push", { url: repoUrl }).then(function (r) {
              var j = (r && r.j) || {};
              try { pushEl.textContent = "⬆ Push"; } catch (e) {}
              if (r.ok && j.ok) {
                var msg = (j.message || "pushed").split("\n").filter(Boolean).pop() || "pushed";
                status("⬆ " + msg);
              } else {
                status("push failed: " + (j.error || ("HTTP " + r.status)));
              }
            }).catch(function (e) { try { pushEl.textContent = "⬆ Push"; } catch (_e) {} status("push failed: " + (e && e.message)); });
          };
        },
        actions: [{ label: "Close" }]
      });
    }).catch(function (e) { status("git failed: " + (e && e.message)); });
  }
  function _gitDoCheckout(repoUrl, branch, create, opts) {
    opts = opts || {};
    var payload = { url: repoUrl };
    var label;
    if (opts.commit) {
      payload.commit = opts.commit;
      payload.detach = (opts.detach !== false);
      if (branch && create) { payload.branch = branch; payload.create = true; }
      label = (branch && create)
        ? ("creating " + branch + " at " + opts.commit)
        : ("checking out " + opts.commit);
    } else {
      payload.branch = branch;
      payload.create = !!create;
      label = (create ? "creating " : "checking out ") + branch;
    }
    status(label + "…");
    jpost("/v1/ws/git/checkout", payload).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        var where = j.detached ? ("detached @ " + (j.sha || "HEAD")) : (j.current || branch || "");
        status("🌿 now on " + where);
        // Refresh the trees so the switched working-tree content shows.
        refreshTrees();
      } else {
        status("checkout failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("checkout failed: " + (e && e.message)); });
  }

  // FETCH or PULL a repo. op = "fetch" | "pull". Fetch updates remote-tracking
  // refs (no working-tree change); pull is ff-only (a diverged branch errors
  // cleanly). On a successful pull, refresh the trees so switched content shows.
  function _gitFetchPull(repoUrl, op) {
    status((op === "pull" ? "pulling" : "fetching") + "…");
    return jpost("/v1/ws/git/" + op, { url: repoUrl }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        var msg = (j.message || "").split("\n").filter(Boolean).pop() || "done";
        if (op === "pull") {
          status("⬇ " + (j.current ? (j.current + ": ") : "") + msg);
          refreshTrees();
        } else {
          status("⟳ fetched: " + msg);
        }
      } else {
        status(op + " failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status(op + " failed: " + (e && e.message)); });
  }

  // Delete a LOCAL branch. force=true → git branch -D (danger-gated at the call
  // site). On success, refresh the Workspace/Endpoint trees + status.
  function _gitDeleteBranch(repoUrl, name, force, repoName) {
    if (!name) return;
    var ok = true;
    try {
      ok = window.confirm((force ? "FORCE-delete" : "Delete") + " local branch “" + name + "”?" +
        (force ? "\n(-D discards unmerged commits on this branch.)" : ""));
    } catch (e) { ok = true; }
    if (!ok) return;
    status("deleting " + name + "…");
    jpost("/v1/ws/git/branch-delete", { url: repoUrl, name: name, force: !!force }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        status("🗑 deleted " + name);
        try { gitBranchDialog(repoUrl, repoName); } catch (e) {}   // re-open refreshed
      } else {
        status("delete failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("delete failed: " + (e && e.message)); });
  }

  // Rename a local branch (prompts for the new name). Empty ``old`` would mean
  // the current branch, but here we always pass the clicked branch name.
  function _gitRenameBranch(repoUrl, oldName, repoName) {
    var nw = null;
    try { nw = window.prompt("Rename branch “" + oldName + "” to:", oldName); } catch (e) { nw = null; }
    nw = (nw || "").trim();
    if (!nw || nw === oldName) return;
    status("renaming " + oldName + " → " + nw + "…");
    jpost("/v1/ws/git/branch-rename", { url: repoUrl, old: oldName, new: nw }).then(function (r) {
      var j = (r && r.j) || {};
      if (r.ok && j.ok) {
        status("✎ renamed to " + nw);
        try { gitBranchDialog(repoUrl, repoName); } catch (e) {}
      } else {
        status("rename failed: " + (j.error || ("HTTP " + r.status)));
      }
    }).catch(function (e) { status("rename failed: " + (e && e.message)); });
  }

  // Show a file's unified diff vs HEAD in a scrollable monospace dialog.
  // repoUrl = the file's directory vfs url; path = the bare filename.
  function _gitDiffFile(repoUrl, path) {
    status("git diff " + path + "…");
    jpost("/v1/ws/git/diff", { url: repoUrl, path: path }).then(function (r) {
      var j = (r && r.j) || {};
      if (!(r.ok && j.ok)) { status("git diff failed: " + (j.error || ("HTTP " + r.status))); return; }
      if (j.binary) { status("binary file — no text diff"); return; }
      if (j.empty) { status("no changes vs HEAD for " + path); return; }
      if (typeof _dlgOpen !== "function") { status("diff needs the dialog UI"); return; }
      var diff = j.diff || "";
      // Minimal line colouring for +/- lines.
      var htmlLines = diff.split("\n").map(function (ln) {
        var color = "";
        if (/^\+(?!\+\+)/.test(ln)) color = "color:var(--color-success,#3fb950)";
        else if (/^-(?!--)/.test(ln)) color = "color:var(--color-danger,#f85149)";
        else if (/^@@/.test(ln)) color = "color:var(--accent,#4fc3f7)";
        else if (/^(diff |index |--- |\+\+\+ )/.test(ln)) color = "color:var(--text-muted,#9aa0a6)";
        return '<div style="white-space:pre;' + color + '">' + (_esc(ln) || "&nbsp;") + '</div>';
      }).join("");
      _dlgOpen({
        title: "🔀 git diff — " + path, width: 760,
        render: function (body) {
          body.innerHTML = '<div style="max-height:60vh;overflow:auto;font-family:var(--font-mono,monospace);' +
            'font-size:12px;line-height:1.4;border:1px solid var(--border,#2a2c31);border-radius:5px;padding:8px">' +
            htmlLines + (j.truncated ? '<div style="color:var(--color-warning,#d29922);margin-top:6px">…diff truncated…</div>' : '') +
            '</div>';
        },
        actions: [
          { label: "Copy", action: function () { try { navigator.clipboard.writeText(diff); status("copied diff"); } catch (e) {} } },
          { label: "Close" }
        ]
      });
      status("");
    }).catch(function (e) { status("git diff failed: " + (e && e.message)); });
  }

  // GIT HISTORY dialog — read-only commit log for a repo. Fetches a capped page
  // from /v1/ws/git/log, renders one row per commit (short SHA · subject · author
  // · date · ref badges) with a "Load more" (skip) paginator for big histories.
  // Clicking a commit offers: Checkout (detached), Create branch here, Copy SHA.
  function gitHistoryDialog(repoUrl, repoName, ref) {
    repoUrl = String(repoUrl || "").trim();
    if (!repoUrl) { status("no repo url"); return; }
    if (typeof _dlgOpen !== "function") { status("history view needs the dialog UI"); return; }
    var LIMIT = 100, commits = [], skip = 0, hasMore = false, dlgRef = null, query = "", _searchT = null, _scope = "head";
    function _relDate(iso) {
      if (!iso) return "";
      try {
        var d = new Date(iso), now = new Date(), s = Math.floor((now - d) / 1000);
        if (s < 60) return s + "s ago";
        if (s < 3600) return Math.floor(s / 60) + "m ago";
        if (s < 86400) return Math.floor(s / 3600) + "h ago";
        if (s < 2592000) return Math.floor(s / 86400) + "d ago";
        return d.toISOString().slice(0, 10);
      } catch (e) { return String(iso).slice(0, 10); }
    }
    function _refBadges(refs) {
      if (!refs) return "";
      return refs.split(",").map(function (r) {
        r = r.trim().replace(/^HEAD -> /, "");
        if (!r) return "";
        var isHead = /\bHEAD\b/.test(r), isTag = /^tag: /.test(r);
        r = r.replace(/^tag: /, "");
        var bg = isHead ? "var(--color-success,#3fb950)" : (isTag ? "var(--color-warning,#d29922)" : "var(--accent,#4fc3f7)");
        return '<span style="background:' + bg + ';color:#06121f;border-radius:3px;padding:0 5px;margin-left:5px;font-size:10px;font-weight:600">' +
          (isTag ? "🏷 " : "") + _esc(r) + '</span>';
      }).join("");
    }
    function _row(c) {
      return '<div class="gh-opt" data-sha="' + _esc(c.sha) + '" data-short="' + _esc(c.short) + '" ' +
        'style="padding:6px 9px;cursor:pointer;border-bottom:1px solid var(--border,#2a2c31)">' +
          '<div style="display:flex;gap:7px;align-items:baseline">' +
            '<code style="color:var(--accent,#4fc3f7);font-size:11px">' + _esc(c.short) + '</code>' +
            '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + _esc(c.subject) + _refBadges(c.refs) + '</span>' +
          '</div>' +
          '<div style="font-size:10px;color:var(--text-muted,#9aa0a6);margin-top:1px">' +
            _esc(c.author) + ' · ' + _esc(_relDate(c.date)) + '</div>' +
        '</div>';
    }
    function _paint(listEl, moreEl) {
      listEl.innerHTML = commits.length ? commits.map(_row).join("")
        : '<div style="padding:10px;color:var(--text-muted,#9aa0a6)">(no commits)</div>';
      if (moreEl) moreEl.style.display = hasMore ? "" : "none";
      [].forEach.call(listEl.querySelectorAll(".gh-opt"), function (el) {
        el.onmouseenter = function () { el.style.background = "var(--bg-hover,#2a2c31)"; };
        el.onmouseleave = function () { el.style.background = ""; };
        el.onclick = function () { _commitActions(el.getAttribute("data-sha"), el.getAttribute("data-short")); };
      });
    }
    function _commitActions(sha, short) {
      _dlgOpen({
        title: "Commit " + short, width: 340,
        render: function (b, d) {
          b.innerHTML =
            '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-bottom:8px;word-break:break-all"><code>' + _esc(sha) + '</code></div>' +
            '<div style="display:flex;flex-direction:column;gap:6px">' +
              '<a href="#" id="ga-co" class="ai-btn" style="font-size:12px">⤵ Checkout this commit (detached)</a>' +
              '<a href="#" id="ga-br" class="ai-btn" style="font-size:12px">🌿 Create branch here…</a>' +
              '<a href="#" id="ga-cp" class="ai-btn" style="font-size:12px">⧉ Copy SHA</a>' +
            '</div>';
          b.querySelector("#ga-co").onclick = function (e) {
            e.preventDefault();
            try { d.close && d.close(); } catch (x) {}
            try { dlgRef && dlgRef.close && dlgRef.close(); } catch (x) {}
            _gitDoCheckout(repoUrl, null, false, { commit: sha, detach: true });
          };
          b.querySelector("#ga-br").onclick = function (e) {
            e.preventDefault();
            var nm = null;
            try { nm = window.prompt("New branch name at " + short + ":", ""); } catch (x) { nm = null; }
            if (!nm || !nm.trim()) return;
            try { d.close && d.close(); } catch (x) {}
            try { dlgRef && dlgRef.close && dlgRef.close(); } catch (x) {}
            _gitDoCheckout(repoUrl, nm.trim(), true, { commit: sha });
          };
          b.querySelector("#ga-cp").onclick = function (e) {
            e.preventDefault();
            try { (navigator.clipboard && navigator.clipboard.writeText(sha)); } catch (x) {}
            status("copied " + short);
          };
        },
        actions: [{ label: "Close" }]
      });
    }
    function _fetch(listEl, moreEl, append) {
      if (moreEl) moreEl.textContent = "loading…";
      jpost("/v1/ws/git/log", { url: repoUrl, ref: ref || "", search: query || "", limit: LIMIT, skip: skip }).then(function (r) {
        var j = (r && r.j) || {};
        if (!(r.ok && j.ok)) { status("git log: " + (j.error || ("HTTP " + r.status))); if (moreEl) moreEl.textContent = "Load more"; return; }
        var batch = j.commits || [];
        commits = append ? commits.concat(batch) : batch;
        hasMore = !!j.has_more;
        _scope = j.scope || "head";
        skip += batch.length;
        if (moreEl) moreEl.textContent = "Load more";
        _paint(listEl, moreEl);
        // When the local branch is unborn, the backend walked ALL refs instead —
        // tell the user so "no local commits" doesn't read as "no history".
        var hintEl = document.getElementById("gh-scope-hint");
        if (hintEl) {
          if (_scope === "all" && !query) {
            hintEl.style.display = "";
            hintEl.textContent = "ℹ Local branch has no commits — showing history from all branches (origin/*).";
          } else { hintEl.style.display = "none"; }
        }
      }).catch(function (e) { status("git log failed: " + (e && e.message)); if (moreEl) moreEl.textContent = "Load more"; });
    }
    function _reSearch(listEl, moreEl) {
      // Reset pagination and refetch from the top with the current query.
      commits = []; skip = 0; hasMore = false;
      _fetch(listEl, moreEl, false);
    }
    status("reading history…");
    _dlgOpen({
      title: "🌳 Git history — " + (repoName || "repository"), width: 560,
      render: function (body, dlg) {
        dlgRef = dlg;
        body.innerHTML =
          '<div style="display:flex;gap:6px;margin-bottom:8px;align-items:center">' +
            '<input id="gh-q" class="ai-input" placeholder="🔍 search commit messages…" style="flex:1;font-size:12px">' +
            '<a href="#" id="gh-clear" class="ai-btn" style="font-size:11px">Clear</a>' +
          '</div>' +
          '<div id="gh-scope-hint" style="display:none;font-size:11px;color:var(--color-warning,#d29922);margin-bottom:6px"></div>' +
          '<div id="gh-list" style="max-height:60vh;overflow:auto;border:1px solid var(--border,#2a2c31);border-radius:5px;font-size:12px"></div>' +
          '<div style="margin-top:8px;text-align:center"><a href="#" id="gh-more" class="ai-btn" style="font-size:11px;display:none">Load more</a></div>';
        var listEl = body.querySelector("#gh-list"), moreEl = body.querySelector("#gh-more");
        var qEl = body.querySelector("#gh-q"), clearEl = body.querySelector("#gh-clear");
        moreEl.onclick = function (ev) { ev.preventDefault(); _fetch(listEl, moreEl, true); };
        if (qEl) {
          qEl.oninput = function () {
            query = (qEl.value || "").trim();
            if (_searchT) clearTimeout(_searchT);
            _searchT = setTimeout(function () { _reSearch(listEl, moreEl); }, 300);  // debounce
          };
          qEl.onkeydown = function (ev) {
            if (ev.key === "Enter") { ev.preventDefault(); if (_searchT) clearTimeout(_searchT); query = (qEl.value || "").trim(); _reSearch(listEl, moreEl); }
          };
        }
        if (clearEl) clearEl.onclick = function (ev) {
          ev.preventDefault();
          if (qEl) qEl.value = ""; query = "";
          if (_searchT) clearTimeout(_searchT);
          _reSearch(listEl, moreEl);
        };
        _fetch(listEl, moreEl, false);
      },
      actions: [{ label: "Close" }]
    });
  }

  return { gitBranchDialog, gitHistoryDialog, _gitDoCheckout, _gitFetchPull, _gitDeleteBranch, _gitRenameBranch, _gitDiffFile };
}
