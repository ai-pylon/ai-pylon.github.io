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

