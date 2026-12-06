  // File comparison owns its diff algorithms and read/render lifecycle.
  function _createContentComparison({ state, _contentBody, _contentTabs, esc, fetch, BASE, sshUrl }) {
  // ---- Split / diff compare (#7): two files side by side, optionally as a
  // line DIFF. Opens as its own tab on the content area; reads both via
  // /v1/vfs/read. Exposed on state so the Opened panel + tab menu can invoke it.
  function _lcsLineDiff(a, b) {
    // Compact LCS over lines → ops [{t:'=' | '-' | '+', line}]. Bounded to keep
    // it cheap on big files (falls back to a plain side-by-side if too large).
    var A = String(a == null ? "" : a).split("\n"), B = String(b == null ? "" : b).split("\n");
    if (A.length * B.length > 4000000) return null;   // too big → caller shows side-by-side only
    var n = A.length, m = B.length;
    var dp = [];
    for (var i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
    for (i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i][j] = (A[i] === B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var ops = [], ii = 0, jj = 0;
    while (ii < n && jj < m) {
      if (A[ii] === B[jj]) { ops.push({ t: "=", line: A[ii] }); ii++; jj++; }
      else if (dp[ii + 1][jj] >= dp[ii][jj + 1]) { ops.push({ t: "-", line: A[ii] }); ii++; }
      else { ops.push({ t: "+", line: B[jj] }); jj++; }
    }
    while (ii < n) { ops.push({ t: "-", line: A[ii++] }); }
    while (jj < m) { ops.push({ t: "+", line: B[jj++] }); }
    return ops;
  }
  // #10(b): token-level diff of two lines (split on whitespace, keep the gaps).
  // Returns { a, b } — esc'd HTML with changed tokens wrapped in <mark>. Uses an
  // LCS over tokens so only the genuinely changed words highlight.
  function _wordDiff(a, b) {
    function toks(s) { return String(s == null ? "" : s).split(/(\s+)/); }
    var A = toks(a), B = toks(b), n = A.length, m = B.length;
    var dp = []; for (var x = 0; x <= n; x++) { dp.push(new Array(m + 1).fill(0)); }
    for (var i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i][j] = (A[i] === B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var ah = "", bh = "", ii = 0, jj = 0;
    var markA = function (t) { return t ? '<mark style="background:rgba(237,66,69,.45);color:inherit">' + esc(t) + '</mark>' : ""; };
    var markB = function (t) { return t ? '<mark style="background:rgba(126,193,110,.45);color:inherit">' + esc(t) + '</mark>' : ""; };
    while (ii < n && jj < m) {
      if (A[ii] === B[jj]) { ah += esc(A[ii]); bh += esc(B[jj]); ii++; jj++; }
      else if (dp[ii + 1][jj] >= dp[ii][jj + 1]) { ah += markA(A[ii]); ii++; }
      else { bh += markB(B[jj]); jj++; }
    }
    while (ii < n) { ah += markA(A[ii++]); }
    while (jj < m) { bh += markB(B[jj++]); }
    return { a: ah, b: bh };
  }
  function _openCompare(pathA, pathB, nameA, nameB) {
    var host = _contentBody() || state._contentHost || document.querySelector("#app-content");
    if (!host) return;
    try { var _tb = _contentTabs.ensure(host); if (_tb) host = _tb.body; } catch (e) {}
    nameA = nameA || (String(pathA).split("/").pop() || pathA);
    nameB = nameB || (String(pathB).split("/").pop() || pathB);
    host.innerHTML = '<div style="display:flex;flex-direction:column;height:100%">' +
      '<div style="flex:0 0 auto;display:flex;gap:8px;align-items:center;padding:6px 8px;' +
      'border-bottom:1px solid var(--border,#3f4147);font-size:12px">' +
      '<b style="flex:1;overflow:hidden;text-overflow:ellipsis">' + esc(nameA) + '  ⟷  ' + esc(nameB) + '</b>' +
      '<label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="cmp-diff" checked> Diff</label>' +
      '</div><div id="cmp-body" style="flex:1 1 auto;min-height:0;overflow:auto;font-family:monospace;font-size:12px"></div></div>';
    var cbody = host.querySelector("#cmp-body");
    function _read(p) {
      return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: sshUrl(p) }) })
        .then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (j) { return (j && j.text) || ""; }).catch(function () { return ""; });
    }
    cbody.innerHTML = '<div class="ws-hint" style="padding:10px">Loading both files…</div>';
    Promise.all([_read(pathA), _read(pathB)]).then(function (both) {
      function render() {
        var asDiff = host.querySelector("#cmp-diff").checked;
        if (asDiff) {
          var ops = _lcsLineDiff(both[0], both[1]);
          if (ops) {
            // #10(b): pre-pass — mark an adjacent (−,+) pair as a MODIFIED line so
            // we can word-diff the two and highlight only the changed tokens,
            // instead of showing the whole line red+green.
            for (var i = 0; i < ops.length - 1; i++) {
              if (ops[i].t === "-" && ops[i + 1].t === "+") {
                var wd = _wordDiff(ops[i].line, ops[i + 1].line);
                ops[i]._html = wd.a; ops[i + 1]._html = wd.b;
                i++;   // consume the pair
              }
            }
            var html = '<table style="width:100%;border-collapse:collapse">';
            ops.forEach(function (o) {
              var bg = o.t === "-" ? "rgba(237,66,69,.12)" : o.t === "+" ? "rgba(126,193,110,.12)" : "transparent";
              var mark = o.t === "-" ? "−" : o.t === "+" ? "+" : " ";
              var cell = (o._html != null) ? o._html : esc(o.line);
              html += '<tr style="background:' + bg + '"><td style="width:16px;color:var(--text-dim,#9aa0a6);' +
                'user-select:none;text-align:center">' + mark + '</td><td style="white-space:pre-wrap;word-break:break-all;padding:0 6px">' +
                cell + '</td></tr>';
            });
            cbody.innerHTML = html + '</table>';
            return;
          }
        }
        // Side-by-side (no diff / too large for diff).
        cbody.innerHTML = '<div style="display:flex;height:100%">' +
          '<pre style="flex:1;margin:0;padding:8px;overflow:auto;white-space:pre-wrap;word-break:break-all;' +
          'border-right:1px solid var(--border,#3f4147)">' + esc(both[0]) + '</pre>' +
          '<pre style="flex:1;margin:0;padding:8px;overflow:auto;white-space:pre-wrap;word-break:break-all">' + esc(both[1]) + '</pre></div>';
      }
      host.querySelector("#cmp-diff").onchange = render;
      render();
    });
  }
    return _openCompare;
  }
