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
