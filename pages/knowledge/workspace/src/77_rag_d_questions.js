  var _ragAskPanel = null;
  var _ragAskObserver = null;

  // #2: make the cited SOURCE documents in the assistant transcript clickable
  // (open the file in the workspace tree). The shared chat panel renders its own
  // transcript, so we enhance it post-render: scan assistant message text for
  // workspace-relative file paths (…/name.ext) and wrap them in an opener. A
  // MutationObserver re-runs the pass as streamed tokens land. Idempotent (marks
  // processed text nodes) so it won't double-wrap.
  var _RAG_PATH_RE = /([A-Za-z0-9_][\w .()\-]*\/[\w .()\-\/]+\.(?:docx?|pptx?|xlsx?|xlsm|pdf|md|txt|csv))/g;
  function _ragEnhanceCitations(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var targets = [];
    var n;
    while ((n = walker.nextNode())) {
      if (n._ragSeen) continue;
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest("a")) { n._ragSeen = true; continue; }
      if (_RAG_PATH_RE.test(n.nodeValue)) targets.push(n);
      _RAG_PATH_RE.lastIndex = 0;
    }
    targets.forEach(function (tn) {
      tn._ragSeen = true;
      var frag = document.createDocumentFragment();
      var txt = tn.nodeValue;
      var last = 0, m;
      _RAG_PATH_RE.lastIndex = 0;
      while ((m = _RAG_PATH_RE.exec(txt))) {
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        var a = document.createElement("a");
        a.href = "#"; a.textContent = m[1];
        a.className = "rag-cite-open";
        a.style.color = "var(--accent,#7aa2f7)";
        a.title = "Open " + m[1] + " in the workspace";
        a.setAttribute("data-rel", m[1]);
        a.onclick = function (e) { e.preventDefault(); _ragOpen(this.getAttribute("data-rel")); };
        frag.appendChild(a);
        last = m.index + m[1].length;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    });
  }

  function renderRagAsk(host) {
    state._rightTab = "rag-ask";
    var mount = function () {
      if (!(window.AppUIChatPanel && window.AppUIChatPanel.mountProfile)) {
        host.innerHTML = '<div class="ws-hint" style="padding:10px">Assistant unavailable.</div>';
        return;
      }
      try { if (_ragAskPanel && _ragAskPanel.destroy) _ragAskPanel.destroy(); } catch (e) {}
      try { if (_ragAskObserver) _ragAskObserver.disconnect(); } catch (e) {}
      host.textContent = "";
      _ragAskPanel = window.AppUIChatPanel.mountProfile(host, "knowledge/workspace_rag.assistant", {
        hideHeader: true,
        ensureBundle: false,   // we load the bundle below before mounting
        context: function () {
          var ws = "";
          try { ws = state.workspacePath || workspaceRoot() || ""; } catch (e) {}
          return ws ? ("Active workspace: " + ws + "\n(When searching, use workspace=\"" + ws + "\" or omit it.)") : "";
        },
      });
      // Enhance cited file paths into clickable openers as the transcript renders.
      try {
        _ragEnhanceCitations(host);
        _ragAskObserver = new MutationObserver(function () { _ragEnhanceCitations(host); });
        _ragAskObserver.observe(host, { childList: true, subtree: true, characterData: true });
      } catch (e) {}
    };
    if (window.AppUIChatPanel && window.AppUIChatPanel.mountProfile) { mount(); return; }
    if (window.AppUIAssets && window.AppUIAssets.load) {
      host.innerHTML = '<div class="ws-hint" style="padding:12px">Loading assistant\u2026</div>';
      window.AppUIAssets.load("aiSidebar").then(mount).catch(function () {
        host.innerHTML = '<div class="ws-hint" style="padding:10px">Assistant failed to load.</div>';
      });
    } else { mount(); }
  }
