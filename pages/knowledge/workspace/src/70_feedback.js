  // ---------- right sidebar: chat + session ---------- //
  // ---------- right sidebar: Feedback ---------- //
  // Feedback tab → files an issue into the canonical issue_report fleet app via
  // its /v1/issues API (the SAME contract sysdoc_editor's viewer + plantuml_python
  // follow — see apps/documents/issue_report/FEEDBACK_CONTRACT.md). We do NOT
  // post to a bespoke local sink: one tracker, one triage worklist, one fix-prompt
  // builder across the fleet.
  function issueReportBase() {
    // Always file tickets into the SHARED AppForge issue_report, even from a
    // local 127.0.0.1 service — one tracker for the whole fleet (per product
    // direction). An explicit override wins; otherwise use the AppForge
    // namespace URL. On an AppForge deployment the same-origin sibling path is
    // used (no cross-origin hop).
    try {
      if (window.REMOTE_WS_ISSUE_REPORT_URL) return String(window.REMOTE_WS_ISSUE_REPORT_URL).replace(/\/+$/, '');
    } catch (e) {}
    var parts = location.pathname.split('/').filter(Boolean);
    var host = location.hostname || '';
    var isLocal = (parts[0] === 'pages') || host === '127.0.0.1' || host === 'localhost';
    if (!isLocal && parts.length >= 1) {
      // Already on AppForge: use the same-origin sibling app (no CORS).
      return location.origin + '/' + parts[0] + '/issue-report';
    }
    // Local (or anything else): submit to the site's tracker (site settings: issue_report_url).
    return (state.siteSettings || {}).issue_report_url || (location.origin + '/issue-report');
  }
  function acctUser() {
    // Identity comes ONLY from the active remote connection. When CONNECTED
    // (state.vfs), the connected account (state.user) is the reporter. When
    // DISCONNECTED there is NO account information at all — so the report is
    // implicitly 'guest' (we don't claim a persisted/remembered id like a stale
    // localStorage 'user1'; absence of a connection means guest). This matches
    // how the rest of the app gates on state.vfs for the real credential.
    if (state.vfs && state.user) return state.user;
    return 'guest';
  }
  function renderFeedback(host) {
    state._rightTab = "feedback";   // active right tab (outside-close guard keys on this)
    // Delegate to the SHARED AppUIFeedback component (one implementation of the
    // issue_report contract for every fleet page — see
    // pylon/appui/src/components/feedback.js). remote_ws injects only its
    // page-specific pieces: connection-only identity, the DOM element picker,
    // the previewed-file context, and the SAME-ORIGIN backend submit (the pod
    // forwards server-to-server to the AppForge tracker — no CORS). A graceful
    // fallback keeps a minimal form if the component failed to load.
    if (!(window.AppUIFeedback && AppUIFeedback.renderTab)) {
      host.innerHTML = '<div style="padding:10px"><textarea id="fb-body" rows="6" placeholder="Describe the issue…" style="width:100%"></textarea>' +
        '<button id="fb-send" class="ai-btn ai-btn-primary" style="margin-top:6px">Submit</button><div id="fb-status" class="ws-hint"></div></div>';
      host.querySelector('#fb-send').onclick = function () {
        var t = (host.querySelector('#fb-body').value || '').trim(); if (!t) return;
        fetch(api('/v1/ws/feedback'), { method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-User': acctUser() },
          body: JSON.stringify({ kind: 'other', title: t.split('\n')[0].slice(0, 80), detail: t, severity: 'medium', context: { converter: 'sysdoc_converter', page_url: location.href } }) })
          .then(function (r) { return r.json(); }).then(function (j) { host.querySelector('#fb-status').textContent = (j && j.ok && j.id) ? ('Filed #' + String(j.id).slice(0, 8)) : 'could not file'; if (j && j.ok) host.querySelector('#fb-body').value = ''; });
      };
      return;
    }
    // Let the shared component tell our outside-click guard when a pick is active.
    host.__fbPicking = function (on) { state._fbPicking = !!on; };
    AppUIFeedback.renderTab(host, {
      converter: 'sysdoc_converter',
      kinds: [['bug', 'Bug'], ['feature', 'Idea / request'], ['other', 'Other']],
      esc: esc,
      acctUser: acctUser,
      trackerUrl: issueReportBase,
      pickObject: function (cb) {
        // remote_ws DOM picker → the contract {selector, text, bbox}.
        pickElement(function (p) {
          cb(p ? { selector: p.selector, text: p.text, bbox: p.rect } : null);
        });
        return true;
      },
      buildContext: function () {
        var src = (typeof currentPreviewPath === "function") ? currentPreviewPath() : (state.previewPath || "");
        var fmt = src ? String(src).split(".").pop().split("?")[0].toLowerCase() : "";
        return {
          format: fmt, source: src || null,
          backend: (typeof activeBackend === "function") ? activeBackend() : null,
          host: state.host || null,
          workspace: (typeof workspaceRoot === "function") ? workspaceRoot() : null
        };
      },
      submit: function (body) {
        // SAME-ORIGIN → local backend forwards to the AppForge tracker (no CORS).
        return fetch(api("/v1/ws/feedback"), {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", "X-User": acctUser() },
          body: JSON.stringify(body)
        }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok && j && j.ok, id: j && j.id, error: j && j.error }; }); });
      }
    });
  }

  // Close the report (Feedback) panel on an OUTSIDE click — natural dialog
  // dismissal. Installed ONCE (not per-render, which was fragile against the
  // shim's tab re-render lifecycle); it checks LIVE DOM each time: only acts
  // when the Feedback tab is the visible right-sidebar tab (its #fb-send is
  // laid out), the click is outside the right panel + menubar, and we're not
  // mid element-pick. Collapses via the shell's right-sidebar toggle.
  var _fbOutsideInstalled = false;
  function _installFeedbackOutsideClose() {
    if (_fbOutsideInstalled) return;
    _fbOutsideInstalled = true;
    document.addEventListener('mousedown', function (ev) {
      if (state._fbPicking) return;                         // picking an element
      // Only auto-close when the FEEDBACK tab is the ACTIVE right tab. The old
      // guard keyed on #fb-send having an offsetParent, which stayed truthy for
      // the (not-destroyed) feedback panel even while the AI-chat tab was shown
      // — so clicking a slide in the content area collapsed the right sidebar.
      // Keying on the active-tab marker fixes that: a slide click on the chat
      // tab no longer dismisses the sidebar.
      if (state._rightTab !== 'feedback') return;
      var sendBtn = document.getElementById('aui-fb-send') || document.getElementById('fb-send');
      if (!sendBtn || !sendBtn.offsetParent) return;        // feedback form not laid out
      var right = document.querySelector('.ai-app-right');
      if (!right || right.classList.contains('ai-app-hidden')) return;
      if (right.contains(ev.target)) return;                // click inside the panel
      if (ev.target.closest && ev.target.closest('.ai-app-menu-right, .ai-app-menubar')) return;
      var tR = (window.AppUI && AppUI.toggleRightSidebar) || (state.shell && state.shell.toggleRightSidebar);
      if (tR) tR();
    }, true);
  }

  // Interactive DOM element picker: highlight the element under the cursor and,
  // on click, capture a stable-ish CSS selector + a short text snippet + bbox.
  // Used by the Feedback form so a user can point at a broken bit of the viewer/
  // preview/tree instead of describing where it is. cb(picked|null).
