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
