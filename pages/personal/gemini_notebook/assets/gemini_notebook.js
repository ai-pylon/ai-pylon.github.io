/* personal/gemini_notebook — Gemini Notebook (NotebookLM) page on the shared AppUI shell.
 *
 * Left: AppUITree of notebooks -> sources. Content: a toolbar for the selected
 * notebook + AppUITabs panes (Chat = AppUIChatView, Sources / Studio / Notes =
 * AppUIDataTable, Overview). Dialogs are AppUIDialog forms; long writes
 * (3GPP spec / workspace uploads, downloads) run as work_runner jobs through
 * AppUIApi.runJob so they survive slow connections and report progress.
 * Every op is personal/gemini_notebook.<op> (see impl/core.py).
 */
(function () {
  "use strict";
  var APP = "personal/gemini_notebook";
  var BASE = "/v1/apps/" + APP + "/";

  // ---- transport --------------------------------------------------------------
  function call(op, body, write) {
    var b = Object.assign({}, body || {});
    var headers = { "Content-Type": "application/json" };
    if (write) { b.confirm = true; headers["X-Confirm"] = "true"; }
    return fetch(BASE + op, { method: "POST", credentials: "same-origin", headers: headers,
                              body: JSON.stringify(b) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  // Long uploads / downloads: a platform/work_runner background job shown in the shared
  // AppUIDialog.job progress dialog (bar + every step, cancellable; closing the dialog
  // keeps the job running). Resolves with the op's own result.
  function wr(op, body) {
    return fetch("/v1/apps/platform/work_runner/" + op, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }
  function summarize(res, title) {
    if (!res) return title + ": no result";
    if (res.ok === false && !(res.added || []).length) return "✗ " + errOf(res);
    var parts = [];
    if (res.linked != null) parts.push("✓ " + res.linked + " linked");
    else if (res.added) parts.push("✓ " + res.added.length + " uploaded");
    if (res.already_in_notebook) parts.push(res.already_in_notebook + ' already present');
    if (res.drive_uploaded) parts.push(res.drive_uploaded + ' uploaded to Drive');
    if ((res.failed || []).length) parts.push("✗ " + res.failed.length + " failed");
    if ((res.skipped_existing || []).length) parts.push(res.skipped_existing.length + " already there");
    if ((res.over_limit || []).length) parts.push(res.over_limit.length + " over the notebook limit");
    var bad = (res.specs || []).filter(function (p) { return p.error; });
    if (bad.length) parts.push(bad.length + " spec(s) skipped");
    var notebooks = new Set((res.notebooks || []).map(function (n) { return n.notebook_id; }).filter(Boolean)).size;
    if (notebooks > 1) parts.push("in " + notebooks + " notebooks");
    if (res.url) parts.push("✓ saved to " + res.url);
    return parts.join(" · ") || "✓ done";
  }
  function runWithProgress(op, body, title) {
    var b = Object.assign({}, body || {}, { confirm: true });
    if (!window.AppUIDialog || !AppUIDialog.job) return call(op, b, true);
    return new Promise(function (resolve) {
      var settled = false;
      var finish = function (res) { if (!settled) { settled = true; resolve(res); } };
      var key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();
      var handle = AppUIDialog.job({
        title: title, history: true, pollInterval: 1000,
        submit: function () {
          return wr("submit", { kind: "op", target: "local", app: APP, op: op, args: b, timeout: 7200,
                                label: title, idempotency_key: key }).then(function (s) {
            var id = s && s.ok && ((s.job && (s.job.id || s.job.job_id)) || s.job_id);
            if (!id) { finish({ ok: false, _error: errOf(s) || "the background worker did not take the job" }); }
            return id;
          });
        },
        waitJob: function (id) {
          return wr("wait", { job_id: id, timeout_s: 3 }).then(function (r) {
            var job = (r && r.job) || {};
            if (job.progress && job.progress.detail) setStatus(title + ": " + job.progress.detail);
            if (["done", "failed", "error", "cancelled"].indexOf(job.status) >= 0) {
              var res = job.op_result && typeof job.op_result === "object" ? job.op_result
                : { ok: job.status === "done", _error: job.error || ("job " + job.status) };
              finish(res);
            }
            return job;
          });
        },
        cancelJob: function (id) { return wr("cancel", { job_id: id }); },
        resultText: function (record) { return summarize(record.op_result, title); }
      });
      if (handle && handle.ready) handle.ready.catch(function (e) { finish({ ok: false, _error: String(e && e.message || e) }); });
    });
  }
  function job(op, body, label) { return runWithProgress(op, body, label || op); }
  function errOf(r) { return (r && (r._error || r.error)) || "failed"; }
  function esc(s) { return window.AppUITextUtils ? AppUITextUtils.esc(s == null ? "" : String(s)) :
    String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(kind, msg) { try { AppUIToast[kind](esc(msg)); } catch (e) { setStatus(msg); } }
  function setStatus(m) { try { if (_app) _app.setStatus(m); } catch (e) { /* not mounted */ } }
  function md(s) { try { return AppUICore.renderMarkdown(String(s || "")); } catch (e) { return "<pre>" + esc(s) + "</pre>"; } }
  function menu(ev, items) {
    ev.preventDefault();
    if (window.AppUIContextMenu) AppUIContextMenu.show(ev, items.filter(Boolean));
  }
  function copy(text, what) {
    try { navigator.clipboard.writeText(String(text)); toast("success", "Copied " + (what || "")); } catch (e) { toast("warn", String(text)); }
  }
  function when(t) { if (!t) return ""; var d = new Date(typeof t === "number" && t < 1e12 ? t * 1000 : t); return isNaN(d) ? String(t) : d.toLocaleString(); }

  // ---- state --------------------------------------------------------------------
  var _app = null, _tree = null, _tabs = null, _chat = null;
  var _panes = {}, _tables = {}, _toolbarEl = null, _contentEl = null;
  var S = { status: null, notebooks: [], nb: null, sources: [], convo: {}, msgs: {}, activeTab: "chat" };

  // ---- status / account -----------------------------------------------------------
  function refreshStatus(check) {
    return call("status", { check: !!check }).then(function (r) {
      S.status = r;
      var a = (r && r.auth) || {};
      if (!r || !r.setup || !r.setup.installed) setStatus("Library not installed - Account ▸ Install");
      else if (!r.signed_in) setStatus("Not signed in - Account ▸ Sign in");
      else setStatus("Signed in" + (a.email ? " as " + a.email : "") + (a.valid === false ? " (login expired - sign in again)" : ""));
      return r;
    });
  }
  function ready() {
    var st = S.status || {};
    return st.setup && st.setup.installed && st.signed_in;
  }
  var _statusRetried = false;
  function showWelcome() {
    var st = S.status || {}, setup = st.setup || {};
    if (S.status && !st.setup) {   // the status call itself failed: do not claim "not installed"
      _panes.welcome.innerHTML = '<div class="gn-welcome"><h2>📓 Gemini Notebook</h2><p class="gn-warn">Couldn\'t reach the app: ' +
        esc(errOf(st)) + '</p><p><button class="gn-btn" data-do="retry">Retry</button></p></div>';
      showPane("welcome");
      if (!_statusRetried) { _statusRetried = true; setTimeout(afterAuthChange, 3000); }
      return;
    }
    var steps = [];
    if (!setup.installed) steps.push('<li><b>Install the library</b> (one time, into the app venv): <button class="gn-btn" data-do="install">Install</button>' +
      (setup.running ? ' <i>installing…</i>' : '') + (setup.log_tail ? '<pre class="gn-log">' + esc(setup.log_tail) + "</pre>" : "") + "</li>");
    if (!st.signed_in) steps.push('<li><b>Sign in with your Google account</b>: ' +
      '<button class="gn-btn gn-primary" data-do="signin">Sign in with Google</button> ' +
      '<button class="gn-btn" data-do="login-cookies">Paste cookies…</button>' +
      ((st.vault || {}).stored ? ' <button class="gn-btn gn-primary" data-do="login-vault">Restore from Credentials</button>' : "") +
      '<div class="gn-dim">Signs in inside this page through pylon\'s managed browser (system/cdp) - no separate Chrome window.</div>' +
      ((st.login || {}).running ? " <i>waiting for the sign-in to finish…</i>" : "") +
      ((st.login || {}).log_tail ? '<pre class="gn-log">' + esc(st.login.log_tail) + "</pre>" : "") + "</li>");
    _panes.welcome.innerHTML = '<div class="gn-welcome"><h2>📓 Gemini Notebook</h2>' +
      "<p>Upload documents (workspace files, web pages, <b>3GPP specs</b>) to a Gemini notebook and ask questions answered from them, with citations.</p>" +
      (steps.length ? "<ol>" + steps.join("") + "</ol>" : "<p>Ready. Pick a notebook on the left or create one (Notebook ▸ New).</p>") +
      '<p class="gn-dim">Uses the open-source gemini-notebook-mcp-cli library over Google\'s internal web API with your own login. ' +
      'A successful sign-in is also kept, sealed, as the credential <b>gemini_notebook</b> (Credentials tab on the right / Credentials app).</p></div>';
    showPane("welcome");
  }
  function onWelcomeClick(ev) {
    var b = ev.target.closest("[data-do]"); if (!b) return;
    var d = b.getAttribute("data-do");
    if (d === "retry") afterAuthChange();
    else if (d === "install") install();
    else if (d === "signin") signIn();
    else if (d === "login-cookies") loginCookies();
    else if (d === "login-vault") restoreFromVault();
  }
  function restoreFromVault() {
    setStatus("Restoring the login from Credentials…");
    call("sync_login", {}, true).then(function (r) {
      toast(r.ok ? "success" : "error", r.ok ? (r.message || "Login restored") : errOf(r));
      afterAuthChange();
    });
  }
  function pollUntil(pred, ms, max) {
    var n = 0;
    return new Promise(function (resolve) {
      (function tick() {
        refreshStatus(false).then(function (r) {
          if (!S.nb) showWelcome();
          if (pred(r) || ++n >= max) resolve(r); else setTimeout(tick, ms);
        });
      })();
    });
  }
  function install() {
    call("setup", {}, true).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      toast("info", "Installing the library… (a few minutes)");
      pollUntil(function (s) { return s && s.setup && !s.setup.running; }, 3000, 400).then(function (s) {
        toast(s.setup.installed ? "success" : "error", s.setup.installed ? "Library installed" : "Install failed - see the log");
        afterAuthChange();
      });
    });
  }
  // Google sign-in through pylon's MANAGED browser (system/cdp), never a separate Chrome:
  // 1) reuse a Google session already in the sign-in profile; 2) else mirror the Google
  // login of that profile in-app (AppUIRemoteBrowserViewer over this app's /signin mount);
  // when the tab reaches NotebookLM the cookies are captured, verified and vaulted.
  function signIn() {
    setStatus("Looking for a Google session in the pylon browser…");
    call("login", { mode: "managed_browser" }, true).then(function (r) {
      if (r.ok) { toast("success", "Signed in" + emailOf(r)); afterAuthChange(); return; }
      if (r.need_signin) { openSigninViewer(); return; }
      toast("error", errOf(r)); setStatus(errOf(r));
    });
  }
  function emailOf(r) { var a = (r && r.auth) || {}; return a.email ? " as " + a.email : ""; }
  function signinStep(url) {
    var u = String(url || "").toLowerCase();
    if (/notebook(lm)?\.google\.com/.test(u) && u.indexOf("accounts.google.com") < 0) return "✓ Signed in — saving the login…";
    if (/\/signin\/rejected|\/v3\/signin\/rejected|deniedsigninrejected/.test(u))
      return "Google blocked this sign-in — close, wait a little and retry (or use Paste cookies…)";
    if (/recaptcha/.test(u)) return "CAPTCHA — solve it here, then Next";
    if (/\/challenge\/pwd/.test(u)) return "Password — type it, then Next";
    if (/\/challenge\//.test(u)) return "Verification step — complete it here, then Next";
    if (/\/signin\/identifier|servicelogin/.test(u)) return "Email — type your Google account, then Next";
    if (u.indexOf("accounts.google.com") >= 0) return "Google sign-in — continue here";
    return "Sign in to Google in the viewer.";
  }
  function openSigninViewer() {
    var si = (S.status && S.status.signin) || { viewer: "/apps/personal/gemini_notebook/signin", profile: "gemini_notebook",
      url: "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fnotebooklm.google.com%2F",
      done: ["notebooklm.google.com", "notebook.google.com"], headful: true };
    setStatus("Opening the Google sign-in in the pylon browser…");
    var ready = window.AppUIRemoteBrowserViewer ? Promise.resolve() : AppUIAssets.load("remoteBrowserViewer");
    ready.then(function () {
      return fetch(si.viewer + "/open", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        // headful: Google blocks sign-in in a headless browser; the headed profile window stays hidden and is mirrored here
        body: JSON.stringify({ url: si.url, profile: si.profile, done: si.done, headful: si.headful !== false }) }).then(function (x) { return x.json(); });
    }).then(function (o) {
      if (!o || !o.ok || !o.session) { toast("error", "Could not open the sign-in viewer: " + errOf(o)); return; }
      var finished = false;
      AppUIRemoteBrowserViewer.create({
        baseUrl: si.viewer, session: o.session, title: "Sign in to Google — Gemini Notebook",
        why: "Sign in with your Google account; the login is saved when NotebookLM opens.", allowHeadful: true,
        detectStep: signinStep,
        onDone: function (v) {
          if (finished) return; finished = true;
          try { v.setProgress("Signed in — saving the login…", "verifying with Google"); } catch (e) { /* older viewer */ }
          call("login", { mode: "managed_browser", stage: false }, true).then(function (r) {
            if (r.ok) {
              try { v.setProgress("✓ Signed in" + emailOf(r), "", true); } catch (e) { /* ignore */ }
              toast("success", "Signed in" + emailOf(r) + " — saved to Credentials");
              setTimeout(function () { try { v.stop(); v.destroy(); } catch (e) { /* closed */ } }, 1200);
            } else toast("error", errOf(r));
            afterAuthChange();
          });
        },
        onClose: function () { if (!finished) setStatus("Sign-in closed"); }
      });
    }).catch(function (e) { toast("error", "Sign-in viewer failed: " + (e && e.message || e)); });
  }
  function loginCookies() {
    AppUIDialog.form({
      title: "Sign in with a Cookie header", width: "560px", submitLabel: "Save login",
      note: "Open notebooklm.google.com signed in, DevTools ▸ Network ▸ any request ▸ copy the 'cookie' request header. It is stored by the library in its own profile, never in pylon.",
      fields: [{ name: "cookies", label: "Cookie header", type: "textarea", rows: 6, required: true }],
      onSubmit: function (v) {
        call("login", { mode: "cookies", cookies: v.cookies }, true).then(function (r) {
          toast(r.ok ? "success" : "error", r.ok ? "Login saved" : errOf(r));
          afterAuthChange();
        });
      }
    });
  }
  function afterAuthChange() {
    refreshStatus(false).then(function (r) {
      if (r && r.vault_saved && r.vault_saved.saved) toast("info", "Login saved to Credentials (gemini_notebook)");
      if (ready()) loadNotebooks(); else showWelcome();
    });
  }

  // ---- notebooks tree ---------------------------------------------------------------
  function nbNode(n) {
    return { name: (n.emoji ? n.emoji + " " : "") + (n.title || "(untitled)"), path: "nb:" + n.id, icon: "📓",
             hasChildren: (n.source_count || 0) > 0, badge: n.source_count != null ? String(n.source_count) : "",
             data: { kind: "notebook", nb: n } };
  }
  function srcIcon(t) {
    t = String(t || "").toLowerCase();
    if (/pdf/.test(t)) return "📕"; if (/youtube|video/.test(t)) return "▶️"; if (/web|url/.test(t)) return "🌐";
    if (/text|pasted/.test(t)) return "📝"; if (/google|drive|doc/.test(t)) return "🗂️"; if (/audio/.test(t)) return "🎧";
    return "📄";
  }
  function srcNode(nbId, s) {
    var busy = s.status != null && /process|pending|loading|^1$/i.test(String(s.status));
    return { name: (s.title || s.id) + (busy ? "  (processing…)" : ""), path: "src:" + nbId + ":" + s.id, icon: srcIcon(s.type || s.source_type),
             hasChildren: false, data: { kind: "source", nbId: nbId, src: s } };
  }
  var _nbHead = null, _docsShown = false;
  function renderTree(host) {
    host.classList.add("gn-left");
    _nbHead = document.createElement("div");
    _nbHead.className = "gn-nbhead";
    _nbHead.innerHTML = '<button class="gn-btn" data-nb="refresh" title="Fetch the notebooks again (and the documents of every open notebook)">⟳ Refresh</button>' +
      '<button class="gn-btn" data-nb="docs" title="Expand every notebook into its documents">📄 Show documents</button>' +
      '<button class="gn-btn" data-nb="new" title="New notebook">➕</button><span class="gn-dim gn-nbcount"></span>';
    _nbHead.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-nb]"); if (!b) return;
      var a = b.getAttribute("data-nb");
      if (a === "refresh") refreshNotebooks();
      else if (a === "new") newNotebook();
      else if (a === "docs") toggleDocs();
    });
    host.appendChild(_nbHead);
    var box = document.createElement("div");
    box.className = "gn-treebox";
    host.appendChild(box);
    _tree = AppUITree.create({
      container: box, searchable: true, searchPlaceholder: "Filter notebooks…", storageKey: "gemini_notebook.tree",
      onSelect: function (node) {
        var d = node.data || {};
        if (d.kind === "notebook") selectNotebook(d.nb);
        else if (d.kind === "source") {
          var go = function () { viewSource(d.src); };
          if (!S.nb || S.nb.id !== d.nbId) selectNotebook({ id: d.nbId, title: "" }).then(go); else go();
        }
      },
      onContextMenu: function (node, ev) { notebookTreeMenu(node, ev); },
      onExpand: function (node, cb) {
        var d = node.data || {};
        if (d.kind !== "notebook") return cb([]);
        call("notebook", { notebook_id: d.nb.id }).then(function (r) {
          cb(((r && r.sources) || []).map(function (s) { return srcNode(d.nb.id, s); }));
        });
      }
    });
  }
  function withNb(nb, fn) {   // run fn with nb selected (menus act on the clicked notebook)
    if (S.nb && S.nb.id === nb.id) return fn();
    return selectNotebook(nb).then(fn);
  }
  function notebookTreeMenu(node, ev) {
    var d = node.data || {};
    if (d.kind === "notebook") {
      var nb = d.nb;
      return menu(ev, [
        { label: "💬 Open / chat", action: function () { withNb(nb, function () { showPane("chat"); }); } },
        { label: "📚 Sources", action: function () { withNb(nb, function () { showPane("sources"); }); } },
        { label: "✨ Overview", action: function () { withNb(nb, function () { showPane("overview"); loadOverview(); }); } },
        { separator: true },
        { label: "Add", submenu: [
          { label: "📡 3GPP specs…", action: function () { withNb(nb, add3gppDialog); } },
          { label: "📂 Workspace file…", action: function () { withNb(nb, addWorkspaceFile); } },
          { label: "🌐 URL…", action: function () { withNb(nb, addUrlDialog); } },
          { label: "📝 Text…", action: function () { withNb(nb, addTextDialog); } }
        ] },
        { label: "🎬 Generate Studio artifact…", action: function () { withNb(nb, studioDialog); } },
        { separator: true },
        { label: "✏️ Rename…", action: function () { withNb(nb, renameNotebook); } },
        nb.url ? { label: "↗ Open in Gemini", action: function () { window.open(nb.url, "_blank", "noopener"); } } : null,
        { label: "⧉ Copy notebook id", action: function () { copy(nb.id, "notebook id"); } },
        { label: "⟳ Refresh list", action: function () { loadNotebooks(); } },
        { separator: true },
        { label: "🗑 Delete notebook…", danger: true, action: function () { withNb(nb, deleteNotebook); } }
      ]);
    }
    if (d.kind === "source") {
      var s = d.src, nbRef = { id: d.nbId, title: "" };
      return menu(ev, [
        { label: "📄 View text", action: function () { viewSource(s); } },
        { label: "✨ Summary", action: function () { describeSource(s); } },
        { label: "💬 Ask about this source…", action: function () { withNb(nbRef, function () { askAboutSource(s); }); } },
        { separator: true },
        { label: "✏️ Rename…", action: function () { withNb(nbRef, function () { renameSource(s); }); } },
        { label: "⧉ Copy source id", action: function () { copy(s.id, "source id"); } },
        { separator: true },
        { label: "🗑 Delete source…", danger: true, action: function () { withNb(nbRef, function () { deleteSource(s); }); } }
      ]);
    }
  }
  function askAboutSource(s) {
    AppUIDialog.prompt("Ask about “" + (s.title || s.id) + "” only", "", function (q) {
      if (!q || !q.trim()) return;
      showPane("chat"); ask(q.trim(), { sourceIds: [s.id] });
    });
  }
  function refreshNotebooks() {
    setStatus("Refreshing notebooks…");
    return loadNotebooks().then(function () { if (S.nb) reloadSources(); });
  }
  function toggleDocs() {
    if (!_tree) return;
    _docsShown = !_docsShown;
    var withDocs = S.notebooks.filter(function (x) { return (x.source_count || 0) > 0; });
    var state = Object.assign({}, _tree.getExpanded ? _tree.getExpanded() : {});
    withDocs.forEach(function (n) { state["nb:" + n.id] = _docsShown; });   // public state API, then re-render
    _tree.setExpanded(state);
    _tree.setRoots(S.notebooks.map(nbNode));
    if (_docsShown) setStatus("Loading the documents of " + withDocs.length + " notebooks…");
    var b = _nbHead && _nbHead.querySelector('[data-nb="docs"]');
    if (b) b.textContent = _docsShown ? "📁 Hide documents" : "📄 Show documents";
  }
  function loadNotebooks() {
    if (!ready()) { showWelcome(); return Promise.resolve(); }
    setStatus("Loading notebooks…");
    return call("notebooks", { max_results: 200 }).then(function (r) {
      if (!r.ok) { toast("error", errOf(r)); setStatus(errOf(r)); return; }
      S.notebooks = (r.notebooks || []).slice().sort(function (a, b) { return String(b.modified_at || "").localeCompare(String(a.modified_at || "")); });
      if (_tree && _docsShown) {   // "Show documents" clicked before / while the list loaded
        var st0 = Object.assign({}, _tree.getExpanded ? _tree.getExpanded() : {});
        S.notebooks.forEach(function (n) { if ((n.source_count || 0) > 0) st0["nb:" + n.id] = true; });
        _tree.setExpanded(st0);
      }
      if (_tree) _tree.setRoots(S.notebooks.map(nbNode));   // open notebooks re-fetch their documents
      var cnt = _nbHead && _nbHead.querySelector(".gn-nbcount");
      if (cnt) cnt.textContent = S.notebooks.length + " · " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setStatus(S.notebooks.length + " notebooks" + ((S.status && S.status.auth && S.status.auth.email) ? " · " + S.status.auth.email : ""));
      if (S.nb) { var cur = S.notebooks.filter(function (n) { return n.id === S.nb.id; })[0]; if (cur) S.nb.title = cur.title; renderToolbar(); }
      else if (!S.notebooks.length) showWelcome();
    });
  }

  // ---- selection + panes --------------------------------------------------------------
  function selectNotebook(nb) {
    S.nb = { id: nb.id, title: nb.title || "" };
    try { history.replaceState(null, "", "?notebook=" + encodeURIComponent(nb.id)); } catch (e) { /* ignore */ }
    if (_tree && _tree.setActive) try { _tree.setActive("nb:" + nb.id); } catch (e) { /* ignore */ }
    renderToolbar();
    showPane(S.activeTab);
    renderChat();
    return reloadSources();
  }
  function reloadSources() {
    if (!S.nb) return Promise.resolve();
    var id = S.nb.id;
    return call("notebook", { notebook_id: id }).then(function (r) {
      if (!S.nb || S.nb.id !== id) return;
      if (!r.ok) { toast("error", errOf(r)); return; }
      S.sources = r.sources || [];
      if (r.notebook && r.notebook.title) S.nb.title = r.notebook.title;
      S.nb.url = r.notebook && r.notebook.url;
      renderToolbar();
      _tables.sources.setItems(S.sources);
      if (S.activeTab === "studio") loadStudio();
      if (S.activeTab === "notes") loadNotes();
    });
  }
  function showPane(id) {
    Object.keys(_panes).forEach(function (k) { _panes[k].style.display = k === id ? "" : "none"; });
    if (id !== "welcome") { S.activeTab = id; if (_tabs) try { _tabs.switch(id); } catch (e) { /* same tab */ } }
    _tabsBar.style.display = id === "welcome" ? "none" : "";
    _toolbarEl.style.display = id === "welcome" ? "none" : "";
  }
  var _tabsBar = null;
  function renderToolbar() {
    if (!_toolbarEl) return;
    var nb = S.nb;
    var items = [
      { id: "add-3gpp", label: "📡 Add 3GPP spec" }, { id: "add-ws", label: "📂 Add workspace file" },
      { id: "add-url", label: "🌐 Add URL" }, { id: "add-text", label: "📝 Add text" },
      { id: "studio-new", label: "🎬 Generate…" }, { id: "refresh", label: "⟳" }
    ];
    AppUIToolbar.create({
      container: _toolbarEl, title: nb ? (nb.title || nb.id) : "Gemini Notebook",
      subtitle: nb ? S.sources.length + " sources" : "", items: nb ? items : [],
      right: nb && nb.url ? [{ id: "open-web", label: "Open in Gemini ↗" }] : [],
      onCommand: function (id) { toolbarCommand(id); }
    });
  }
  function toolbarCommand(id) {
    if (id === "add-3gpp") add3gppDialog();
    else if (id === "add-ws") addWorkspaceFile();
    else if (id === "add-url") addUrlDialog();
    else if (id === "add-text") addTextDialog();
    else if (id === "studio-new") studioDialog();
    else if (id === "refresh") { reloadSources(); loadNotebooks(); }
    else if (id === "open-web" && S.nb && S.nb.url) window.open(S.nb.url, "_blank", "noopener");
  }
  function needNb() { if (!S.nb) { toast("warn", "Select a notebook first"); return false; } return true; }

  // ---- chat -----------------------------------------------------------------------------
  function renderChat() {
    if (!_chat) return;
    var id = S.nb && S.nb.id;
    _chat.setMessages((id && S.msgs[id]) || []);
    _chat.setDisabled(!id);
  }
  function titleOf(sid) {
    var s = S.sources.filter(function (x) { return x.id === sid; })[0];
    return s ? s.title : sid;
  }
  function citeText(r) {
    var lines = [], c = r.citations;
    if (c && typeof c === "object" && !Array.isArray(c)) {
      Object.keys(c).forEach(function (k) {
        var v = c[k], sid = typeof v === "string" ? v : (v && (v.source_id || v.id));
        lines.push("[" + k + "] " + titleOf(sid));
      });
    } else if ((r.sources_used || []).length) {
      lines = r.sources_used.map(function (sid) { return "• " + titleOf(typeof sid === "string" ? sid : (sid.id || sid.source_id)); });
    }
    return lines.length ? "Sources: " + lines.slice(0, 20).join("  ") : "";
  }
  function ask(text, opts) {
    if (!needNb()) return;
    var id = S.nb.id, msgs = (S.msgs[id] = S.msgs[id] || []);
    msgs.push({ role: "user", content: (opts && opts.sourceIds) ? text + "  (this source only)" : text });
    _chat.setMessages(msgs); _chat.setBusy(true);
    setStatus("Asking Gemini…");
    return call("ask", { notebook_id: id, question: text, source_ids: (opts && opts.sourceIds) || null,
                         conversation_id: (opts && opts.fresh) ? null : (S.convo[id] || null) })
      .then(function (r) {
        if (r.ok) {
          if (r.conversation_id) S.convo[id] = r.conversation_id;
          msgs.push({ role: "assistant", content: r.answer || "(no answer)" });
          var c = citeText(r); if (c) msgs.push({ role: "system", content: c });
          setStatus("Answered");
        } else {
          msgs.push({ role: "system", content: "⚠ " + errOf(r) });
          setStatus(errOf(r));
        }
        if (S.nb && S.nb.id === id) _chat.setMessages(msgs);
      }).finally(function () { _chat.setBusy(false); });
  }
  function newConversation() {
    if (!S.nb) return;
    delete S.convo[S.nb.id]; S.msgs[S.nb.id] = [];
    renderChat(); toast("info", "New conversation");
  }
  function buildChatPane(el) {
    var bar = document.createElement("div"); bar.className = "gn-chatbar";
    bar.innerHTML = '<button class="gn-btn" data-c="new">New conversation</button>' +
      '<button class="gn-btn" data-c="history">Saved conversations…</button>' +
      '<span class="gn-dim">Answers come only from this notebook\'s sources.</span>';
    bar.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-c]"); if (!b) return;
      if (b.getAttribute("data-c") === "new") newConversation(); else chatHistory();
    });
    var host = document.createElement("div"); host.className = "gn-chathost";
    el.append(bar, host);
    _chat = AppUIChatView.create({
      container: host, markdown: true, assistantLabel: "Gemini", rows: 3, disabled: true,
      placeholder: "Ask a question about this notebook's sources…  (Enter to send)",
      emptyText: "Select a notebook, then ask - e.g. \"Summarise the RRC re-establishment procedure\".",
      onSend: function (text) { return ask(text); }
    });
  }
  function chatHistory() {
    if (!needNb()) return;
    call("chats", { notebook_id: S.nb.id, limit: 30 }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      var list = r.conversations || r.chats || r.sessions || [];
      if (!list.length) return toast("info", "No saved conversations");
      var body = document.createElement("div"); body.className = "gn-list";
      list.forEach(function (c) {
        var cid = c.conversation_id || c.id;
        var row = document.createElement("button"); row.className = "gn-row";
        row.textContent = (c.title || c.first_question || cid) + (c.turn_count ? "  (" + c.turn_count + " turns)" : "");
        row.addEventListener("click", function () { AppUIDialog.close(); loadConversation(cid); });
        body.appendChild(row);
      });
      AppUIDialog.show({ title: "Saved conversations", body: body, width: "520px", buttons: [{ text: "Close" }] });
    });
  }
  function loadConversation(cid) {
    var id = S.nb.id;
    call("chat", { notebook_id: id, conversation_id: cid }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      var turns = r.turns || r.messages || [];
      var msgs = [];
      turns.forEach(function (t) {
        if (t.question || t.query) msgs.push({ role: "user", content: t.question || t.query });
        if (t.answer || t.response) msgs.push({ role: "assistant", content: t.answer || t.response });
        if (t.role && t.content) msgs.push({ role: t.role === "user" ? "user" : "assistant", content: t.content });
      });
      S.msgs[id] = msgs; S.convo[id] = cid; renderChat(); showPane("chat");
    });
  }

  // ---- sources ---------------------------------------------------------------------------
  function buildSourcesPane(el) {
    _tables.sources = AppUIDataTable.create({
      container: el, getId: function (r) { return r.id; }, empty: "No sources yet - add a 3GPP spec, a workspace file, a URL or text.",
      stateKey: "gemini_notebook.sources",
      columns: [
        { id: "title", label: "Title", sortable: true, render: function (r) { return srcIcon(r.type || r.source_type) + " " + esc(r.title || r.id); } },
        { id: "type", label: "Type", width: "110px", sortable: true, getValue: function (r) { return r.type || r.source_type || ""; } },
        { id: "status", label: "Status", width: "90px", getValue: function (r) { return r.status == null ? "" : String(r.status); } },
        { id: "act", label: "", width: "250px", export: false, actions: [
          { label: "Text", title: "Raw extracted text", action: function (r) { viewSource(r); } },
          { label: "Summary", title: "AI summary + keywords", action: function (r) { describeSource(r); } },
          { label: "Rename", action: function (r) { renameSource(r); } },
          { label: "Delete", className: "gn-danger", action: function (r) { deleteSource(r); } }
        ] }
      ], items: []
    });
  }
  function textDialog(title, html, width) {
    var body = document.createElement("div"); body.className = "gn-doc"; body.innerHTML = html;
    AppUIDialog.show({ title: title, body: body, width: width || "820px", buttons: [{ text: "Close" }] });
  }
  function viewSource(s) {
    setStatus("Loading source text…");
    call("source_content", { source_id: s.id, max_chars: 0 }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      setStatus((r.char_count || (r.content || "").length) + " characters");
      textDialog((r.title || s.title || s.id) + " — " + (r.source_type || ""),
        (r.url ? '<p><a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.url) + "</a></p>" : "") +
        '<pre class="gn-pre">' + esc(r.content || "") + "</pre>");
    });
  }
  function describeSource(s) {
    call("source_describe", { source_id: s.id }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      textDialog("Summary — " + (s.title || s.id), md(r.summary || "") +
        ((r.keywords || []).length ? '<p class="gn-chips">' + r.keywords.map(function (k) { return "<span>" + esc(k) + "</span>"; }).join("") + "</p>" : ""), "640px");
    });
  }
  function renameSource(s) {
    AppUIDialog.prompt("Rename source", s.title || "", function (v) {
      if (!v || v === s.title) return;
      call("rename_source", { notebook_id: S.nb.id, source_id: s.id, title: v }, true).then(function (r) {
        toast(r.ok ? "success" : "error", r.ok ? "Renamed" : errOf(r)); reloadSources();
      });
    });
  }
  function deleteSource(s) {
    AppUIDialog.confirm("Delete source <b>" + esc(s.title || s.id) + "</b> from this notebook?", function () {
      call("delete_source", { source_ids: [s.id] }, true).then(function (r) {
        toast(r.ok ? "success" : "error", r.ok ? "Source deleted" : errOf(r)); reloadSources(); loadNotebooks();
      });
    }, null, { danger: true, confirmText: "Delete" });
  }
  function afterAdd(r, what) {
    if (r && r.ok) {
      var n = (r.added || []).length;
      toast("success", what + (n ? ": " + n + " added" : " added") + ((r.failed || []).length ? ", " + r.failed.length + " failed" : ""));
    } else toast("error", what + " failed: " + errOf(r));
    reloadSources(); loadNotebooks();
  }
  function addUrlDialog() {
    if (!needNb()) return;
    AppUIDialog.form({
      title: "Add web page / YouTube URL(s)", submitLabel: "Add", width: "520px",
      fields: [{ name: "urls", label: "URL(s) - one per line", type: "textarea", rows: 4, required: true },
               { name: "wait", label: "Wait until processed", type: "checkbox", default: false }],
      onSubmit: function (v) {
        var urls = v.urls.split(/\s+/).filter(Boolean);
        setStatus("Adding " + urls.length + " URL(s)…");
        runWithProgress("add_source", { notebook_id: S.nb.id, type: "url", urls: urls, wait: v.wait }, "Adding " + urls.length + " URL(s)")
          .then(function (r) { afterAdd(r, "URL"); });
      }
    });
  }
  function addTextDialog() {
    if (!needNb()) return;
    AppUIDialog.form({
      title: "Add pasted text", submitLabel: "Add", width: "620px",
      fields: [{ name: "title", label: "Title", required: true }, { name: "text", label: "Text", type: "textarea", rows: 10, required: true }],
      onSubmit: function (v) {
        call("add_source", { notebook_id: S.nb.id, type: "text", title: v.title, text: v.text }, true).then(function (r) { afterAdd(r, "Text"); });
      }
    });
  }
  function addWorkspaceFile() {
    if (!needNb()) return;
    var nbId = S.nb.id;
    var upload = function (path) {
      if (!path) return;
      setStatus("Uploading " + path + "…");
      job("add_files", { notebook_id: nbId, paths: [path] }, "Uploading " + String(path).split(/[\/]/).pop()).then(function (r) { afterAdd(r, "Upload"); });
    };
    if (window.AppUIFileDialog) {
      AppUIFileDialog.open({
        title: "Add a workspace file to the notebook",
        filter: [".pdf", ".docx", ".md", ".txt", ".pptx", ".csv", ".epub", ".htm", ".html", ".png", ".jpg", ".jpeg", ".mp3", ".m4a", ".wav", ".mp4"],
        onSelect: upload
      });
    } else AppUIDialog.prompt("File path or vfs:// url", "", upload);
  }
  // ---- 3GPP spec picker (left tab) --------------------------------------------------------
  // Series -> specs (-> versions) from knowledge/3gpp_spec (spec_tree). Tick a SERIES (all of
  // its specs, latest version each), single specs (latest), or - with "Latest version only"
  // off - specific versions. One background job (add_3gpp_specs) downloads what is not local
  // and uploads Word .docx parts only, split over numbered notebooks past the source cap.
  var _specTree = null, _specSel = {}, _specSelEl = null;
  var LATEST_KEY = "gemini_notebook.latestOnly";
  var _latestOnly = (function () { try { return localStorage.getItem(LATEST_KEY) !== "0"; } catch (e) { return true; } })();
  function specKey(s, v) { return s + (v ? "@" + v : ""); }
  function specNode(e) {
    var icon = e.kind === "series" ? "📂" : (e.kind === "spec" ? "📄" : "🗜");
    var name = e.kind === "series" ? e.title || e.name :
               e.kind === "spec" ? e.name + (e.title ? "  " + e.title : "") : (e.title || e.name);
    return { name: name, path: "3gpp:" + e.path, icon: icon,
             hasChildren: e.kind === "series" || (e.kind === "spec" && !_latestOnly), data: e };
  }
  function maxSources() { return (S.status && S.status.max_sources_per_notebook) || 50; }
  function loadSpecRoots() {
    if (!_specTree) return;
    call("spec_tree", { path: "" }).then(function (r) {
      if (!r.ok) { toast("error", errOf(r)); return; }
      _specTree.setRoots((r.entries || []).map(specNode));
      syncSpecChecks();
    });
  }
  function selectSeries(e, on, path) {
    var k = "series:" + e.name;
    if (!on) { delete _specSel[k]; renderSpecSel(); return; }
    _specSel[k] = { series: e.name, title: e.title || e.name, path: path, count: null };
    renderSpecSel();
    call("spec_tree", { path: e.name }).then(function (r) {   // count its specs for the chip + warning
      if (_specSel[k] && r.ok) { _specSel[k].count = (r.entries || []).length; renderSpecSel(); }
    });
  }
  function renderSpecTab(host) {
    host.classList.add("gn-left");
    var top = document.createElement("div"); top.className = "gn-spectop";
    top.innerHTML = '<div class="gn-specadd"><input class="ui-input" placeholder="Add: 38.331, 23.501@18.4.0, 38 (series)" aria-label="Add specs or series by number">' +
      '<button class="gn-btn" data-sp="add">Add</button></div>' +
      '<label class="gn-latest"><input type="checkbox" data-sp="latest"' + (_latestOnly ? " checked" : "") + '> Latest version only</label>' +
      '<div class="gn-specsel"></div>' +
      '<div class="gn-specbtns"><button class="gn-btn gn-primary" data-sp="upload">⬆ Upload selected to notebook…</button>' +
      '<button class="gn-btn" data-sp="clear">Clear</button></div>' +
      '<div class="gn-dim">Tick a series (all its specs) or single specs. Word (.docx) only.</div>';
    var box = document.createElement("div"); box.className = "gn-treebox";
    host.append(top, box);
    _specSelEl = top.querySelector(".gn-specsel");
    var input = top.querySelector("input.ui-input");
    var addTyped = function () {
      input.value.split(/[\s,;]+/).filter(Boolean).forEach(function (tok) {
        var p = tok.split("@"), s = p[0].replace(/^(TS|TR)/i, "").trim();
        if (/^\d{2}$/.test(s)) selectSeries({ name: s, title: "Series " + s }, true, "3gpp:" + s);
        else if (/^\d{2}\.\d{3}(-\d+)?$/.test(s)) _specSel[specKey(s, _latestOnly ? "" : (p[1] || ""))] = { spec: s, version: _latestOnly ? "" : (p[1] || ""), path: "" };
        else toast("warn", "Not a spec / series number: " + tok);
      });
      input.value = ""; syncSpecChecks(); renderSpecSel();
    };
    input.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); addTyped(); } });
    top.querySelector('[data-sp="latest"]').addEventListener("change", function (ev) {
      _latestOnly = !!ev.target.checked;
      try { localStorage.setItem(LATEST_KEY, _latestOnly ? "1" : "0"); } catch (e) { /* ignore */ }
      if (_latestOnly) {   // drop specific-version picks: everything is "latest" now
        var dropped = 0;
        Object.keys(_specSel).forEach(function (k) {
          var it = _specSel[k];
          if (it.spec && it.version) { delete _specSel[k]; _specSel[specKey(it.spec, "")] = { spec: it.spec, version: "", path: "" }; dropped++; }
        });
        if (dropped) toast("info", dropped + " version pick(s) changed to the latest version");
      }
      renderSpecSel(); loadSpecRoots();
    });
    top.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-sp]"); if (!b) return;
      var a = b.getAttribute("data-sp");
      if (a === "add") addTyped();
      else if (a === "clear") { _specSel = {}; syncSpecChecks(); renderSpecSel(); }
      else if (a === "upload") uploadSelectedSpecs();
      else if (a === "rm") { delete _specSel[b.getAttribute("data-k")]; syncSpecChecks(); renderSpecSel(); }
    });
    _specTree = AppUITree.create({
      container: box, searchable: true, searchPlaceholder: "Filter loaded series / specs…",
      storageKey: "gemini_notebook.spectree", checkable: true,
      onCheck: function (node, checked) {
        var d = node.data || {};
        if (d.kind === "series") return selectSeries(d, checked, node.path);
        var ver = d.kind === "version" ? d.version : "", k = specKey(d.spec, ver);
        if (checked) _specSel[k] = { spec: d.spec, version: ver, path: node.path };
        else delete _specSel[k];
        renderSpecSel();
      },
      onSelect: function () { /* the label only expands; the checkbox selects */ },
      onContextMenu: function (node, ev) { specTreeMenu(node, ev); },
      onExpand: function (node, cb) {
        var d = node.data || {};
        call("spec_tree", { path: d.path || "" }).then(function (r) {
          if (!r.ok) { toast("error", errOf(r)); return cb([]); }
          cb((r.entries || []).map(specNode));
        });
      }
    });
    loadSpecRoots();
    renderSpecSel();
  }
  function isSelected(d) {
    if (d.kind === "series") return !!_specSel["series:" + d.name];
    return !!_specSel[specKey(d.spec, d.kind === "version" ? d.version : "")];
  }
  function toggleSpec(node, on) {
    var d = node.data || {};
    if (d.kind === "series") selectSeries(d, on, node.path);
    else {
      var ver = d.kind === "version" ? d.version : "", k = specKey(d.spec, ver);
      if (on) _specSel[k] = { spec: d.spec, version: ver, path: node.path }; else delete _specSel[k];
    }
    syncSpecChecks(); renderSpecSel();
  }
  function specTreeMenu(node, ev) {
    var d = node.data || {}, sel = isSelected(d);
    var one = d.kind === "series" ? [{ series: d.name, count: null }] : [{ spec: d.spec, version: d.kind === "version" ? d.version : "" }];
    var label = d.kind === "series" ? "series " + d.name : "TS " + d.spec + (d.kind === "version" ? " v" + d.version : "");
    var items = [
      { label: sel ? "☐ Deselect" : "☑ Select" + (d.kind === "series" ? " whole series (latest versions)" : d.kind === "spec" ? " (latest version)" : ""),
        action: function () { toggleSpec(node, !sel); } },
      { label: "⬆ Upload " + label + " to notebook…", action: function () { uploadSelectedSpecs(one); } }
    ];
    if (Object.keys(_specSel).length) items.push({ label: "⬆ Upload all selected (" + Object.keys(_specSel).length + ")…", action: function () { uploadSelectedSpecs(); } });
    items.push({ separator: true });
    if (d.kind === "series") {
      items.push({ label: "⧉ Copy series number", action: function () { copy(d.name, "series"); } });
    } else {
      items.push({ label: "⧉ Copy spec number", action: function () { copy(d.spec, "spec number"); } });
      if (d.kind === "spec" && _latestOnly) items.push({ label: "Show versions (turns off “Latest version only”)", action: function () {
        var cb = document.querySelector('.gn-spectop input[data-sp="latest"]'); if (cb) { cb.checked = false; cb.dispatchEvent(new Event("change")); } } });
      if (d.kind === "version" && d.download_url) items.push({ label: "⬇ Download ZIP ↗", action: function () { window.open(d.download_url, "_blank", "noopener"); } });
      items.push({ label: "↗ Open in 3GPP Specs app", action: function () { window.open("/apps/knowledge/3gpp_spec/", "_blank", "noopener"); } });
    }
    items.push({ separator: true }, { label: "Clear selection", disabled: !Object.keys(_specSel).length,
      action: function () { _specSel = {}; syncSpecChecks(); renderSpecSel(); } });
    menu(ev, items);
  }
  function syncSpecChecks() {
    if (_specTree && _specTree.setCheckedPaths)
      _specTree.setCheckedPaths(Object.keys(_specSel).map(function (k) {
        var it = _specSel[k];
        return it.path || (it.series ? "3gpp:" + it.series : "");
      }).filter(Boolean));
  }
  function selectionSummary(list) {
    var series = list.filter(function (x) { return x.series; }), specs = list.filter(function (x) { return x.spec; });
    var n = specs.length, unknown = false;
    series.forEach(function (s) { if (s.count == null) unknown = true; else n += s.count; });
    return { series: series, specs: specs, total: n, unknown: unknown };
  }
  function renderSpecSel() {
    if (!_specSelEl) return;
    var keys = Object.keys(_specSel), sum = selectionSummary(keys.map(function (k) { return _specSel[k]; }));
    _specSelEl.innerHTML = keys.length ? keys.map(function (k) {
      var it = _specSel[k];
      var label = it.series ? "📂 Series " + it.series + (it.count != null ? " · " + it.count + " specs" : " · counting…")
                            : "TS " + it.spec + (it.version ? " v" + it.version : " (latest)");
      return '<span class="gn-chip' + (it.series ? " gn-chip-series" : "") + '">' + esc(label) +
        ' <button data-sp="rm" data-k="' + esc(k) + '" title="Remove">✕</button></span>';
    }).join("") : '<span class="gn-dim">Nothing selected.</span>';
    var up = _specSelEl.parentNode.querySelector('button[data-sp="upload"]');
    if (up) {
      up.disabled = !keys.length;
      up.textContent = "⬆ Upload " + (keys.length ? (sum.unknown ? "" : sum.total + " spec" + (sum.total === 1 ? " " : "s ")) : "") + "to notebook…";
    }
  }
  function uploadSelectedSpecs(preset) {
    var list = preset || Object.keys(_specSel).map(function (k) { return _specSel[k]; });
    if (!list.length) return toast("warn", "Tick one or more series / specs first");
    if (!ready()) return toast("warn", "Sign in first (Account menu)");
    var sum = selectionSummary(list), cap = maxSources();
    var opts = [{ v: "__new__", l: "➕ New notebook" }].concat(S.notebooks.map(function (n) {
      return { v: n.id, l: (n.title || n.id) + (n.source_count != null ? "  (" + n.source_count + "/" + cap + " sources)" : "") };
    }));
    var what = sum.series.map(function (s) { return "series " + s.series + (s.count != null ? " (" + s.count + " specs)" : ""); })
      .concat(sum.specs.map(function (s) { return s.spec + (s.version ? " v" + s.version : ""); }));
    var big = sum.total > 10 || sum.unknown;
    AppUIDialog.form({
      title: "Upload " + (sum.unknown ? "" : sum.total + " ") + "3GPP spec(s) to Gemini Notebook", submitLabel: "Upload", width: "560px",
      note: what.join(", ") + " — latest version unless a version is named; each spec's Word (.docx) parts become sources (only .docx). " +
        "Specs not downloaded yet are fetched via the 3GPP Specs app first. A notebook holds " + cap + " sources: a new-notebook upload " +
        "is split into numbered notebooks when it is bigger; an existing notebook is filled up to its free room." +
        (big ? " ⚠ Large selection: downloading " + (sum.unknown ? "many" : sum.total) + " specs can take a long time (it runs in the background)." : ""),
      fields: [
        { name: "target", label: "Notebook", type: "select", options: opts, default: S.nb ? S.nb.id : "__new__" },
        { name: "title", label: "New notebook title (blank = 3GPP <series/specs>)", showIf: function (v) { return v.target === "__new__"; } }
      ],
      onSubmit: function (v) {
        var body = { specs: sum.specs.map(function (s) { return { spec: s.spec, version: s.version || "" }; }),
                     series: sum.series.map(function (s) { return s.series; }) };
        if (v.target !== "__new__") body.notebook_id = v.target; else if (v.title.trim()) body.notebook_title = v.title.trim();
        toast("info", "Uploading " + what.length + " selection(s)… (downloads first when needed)");
        setStatus("3GPP upload: starting…");
        job("add_3gpp_specs", body, "3GPP: download + upload " + what.length + " selection(s) (.docx)").then(function (r) {
          var bad = ((r && r.specs) || []).filter(function (p) { return p.error; });
          if (bad.length) toast("warn", bad.length + " spec(s) skipped: " + bad.slice(0, 5).map(function (p) { return "TS " + p.spec + ": " + p.error; }).join(" | ") + (bad.length > 5 ? " …" : ""));
          if (r && r.note) toast("warn", r.note);
          if (r && (r.notebooks || []).length > 1) toast("info", "Split into " + r.notebooks.length + " notebooks (" + cap + " sources each)");
          if (r && r.ok) {
            if (!preset) { _specSel = {}; syncSpecChecks(); renderSpecSel(); }
            if ((r.skipped_existing || []).length) toast("info", r.skipped_existing.length + " file(s) were already in the notebook");
            if (r.notebook_id) loadNotebooks().then(function () {
              var nb = S.notebooks.filter(function (n) { return n.id === r.notebook_id; })[0] || { id: r.notebook_id, title: "" };
              selectNotebook(nb); showPane("sources");
            });
          }
          afterAdd(r, "3GPP upload");
        });
      }
    });
  }
  function add3gppDialog() {
    AppUIDialog.form({
      title: "Add 3GPP specs / series by number", submitLabel: "Next…", width: "480px",
      note: "Spec numbers (latest version, or 23.501@18.4.0) and/or 2-digit series (all specs of the series). Or tick them in the 3GPP Specs tab on the left. Uploads are Word (.docx) only.",
      fields: [{ name: "specs", label: "e.g. 38.331, 23.501@18.4.0, 24", required: true }],
      onSubmit: function (v) {
        var list = [];
        v.specs.split(/[\s,;]+/).filter(Boolean).forEach(function (t) {
          var p = t.split("@"), s = p[0].replace(/^(TS|TR)/i, "");
          if (/^\d{2}$/.test(s)) list.push({ series: s, count: null });
          else if (/^\d{2}\.\d{3}(-\d+)?$/.test(s)) list.push({ spec: s, version: p[1] || "" });
        });
        if (!list.length) { toast("warn", "No valid spec / series numbers"); return false; }
        setTimeout(function () { uploadSelectedSpecs(list); }, 0);
      }
    });
  }

  // ---- studio ----------------------------------------------------------------------------
  var STUDIO_TYPES = ["audio", "video", "report", "slide_deck", "infographic", "mind_map", "quiz", "flashcards", "data_table"];
  function buildStudioPane(el) {
    var bar = document.createElement("div"); bar.className = "gn-chatbar";
    bar.innerHTML = '<button class="gn-btn" data-s="new">🎬 Generate…</button><button class="gn-btn" data-s="reload">⟳ Refresh</button>' +
      '<span class="gn-dim">Generation runs on Google\'s side; refresh to see when it is ready.</span>';
    bar.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-s]"); if (!b) return;
      if (b.getAttribute("data-s") === "new") studioDialog(); else loadStudio();
    });
    var host = document.createElement("div"); host.className = "gn-fill";
    el.append(bar, host);
    _tables.studio = AppUIDataTable.create({
      container: host, getId: function (r) { return r.artifact_id || r.id; }, empty: "No Studio artifacts yet.",
      columns: [
        { id: "type", label: "Type", width: "110px", sortable: true, getValue: function (r) { return r.type || r.artifact_type || ""; } },
        { id: "title", label: "Title", sortable: true, getValue: function (r) { return r.title || ""; } },
        { id: "status", label: "Status", width: "100px", sortable: true, getValue: function (r) { return r.status || ""; } },
        { id: "created", label: "Created", width: "150px", sortable: true, render: function (r) { return esc(when(r.created_at || r.created)); }, getValue: function (r) { return r.created_at || r.created || ""; } },
        { id: "act", label: "", width: "230px", export: false, actions: function (r) {
          var out = [];
          if (/complete|ready|done/i.test(String(r.status || ""))) out.push({ label: "⬇ To workspace", action: function () { downloadArtifact(r); } });
          var u = r.url || r.audio_url || r.video_url || r.download_url;
          if (u) out.push({ label: "Open", action: function () { window.open(u, "_blank", "noopener"); } });
          out.push({ label: "Delete", className: "gn-danger", action: function () { deleteArtifact(r); } });
          return out;
        } }
      ], items: []
    });
  }
  function loadStudio() {
    if (!S.nb) return;
    call("studio", { notebook_id: S.nb.id }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      _tables.studio.setItems(r.artifacts || r.items || []);
    });
  }
  function studioDialog() {
    if (!needNb()) return;
    AppUIDialog.form({
      title: "Generate a Studio artifact", submitLabel: "Generate", width: "520px",
      fields: [
        { name: "artifact_type", label: "Type", type: "select", options: STUDIO_TYPES, default: "report" },
        { name: "report_format", label: "Report format", type: "select", default: "Briefing Doc",
          options: ["Briefing Doc", "Study Guide", "Blog Post", "Create Your Own"], showIf: function (v) { return v.artifact_type === "report"; } },
        { name: "audio_format", label: "Audio format", type: "select", default: "deep_dive", options: ["deep_dive", "brief", "critique", "debate"],
          showIf: function (v) { return v.artifact_type === "audio"; } },
        { name: "video_format", label: "Video format", type: "select", default: "explainer", options: ["explainer", "brief", "cinematic", "short"],
          showIf: function (v) { return v.artifact_type === "video"; } },
        { name: "difficulty", label: "Difficulty", type: "select", default: "medium", options: ["easy", "medium", "hard"],
          showIf: function (v) { return v.artifact_type === "quiz" || v.artifact_type === "flashcards"; } },
        { name: "description", label: "Data table: what to tabulate", showIf: function (v) { return v.artifact_type === "data_table"; } },
        { name: "custom_prompt", label: "Custom prompt (report: Create Your Own)", type: "textarea", rows: 3,
          showIf: function (v) { return v.artifact_type === "report" && v.report_format === "Create Your Own"; } },
        { name: "focus_prompt", label: "Focus (optional) - what to concentrate on", type: "textarea", rows: 2 },
        { name: "language", label: "Language code (optional, e.g. en, ko)" }
      ],
      onSubmit: function (v) {
        var t = v.artifact_type, o = { language: v.language, focus_prompt: v.focus_prompt };
        if (t === "report") { o.report_format = v.report_format; o.custom_prompt = v.custom_prompt; }
        if (t === "audio") o.audio_format = v.audio_format;
        if (t === "video") o.video_format = v.video_format;
        if (t === "quiz" || t === "flashcards") o.difficulty = v.difficulty;
        if (t === "data_table") o.description = v.description;
        call("studio_create", { notebook_id: S.nb.id, artifact_type: t, options: o }, true).then(function (r) {
          toast(r.ok ? "success" : "error", r.ok ? t + " generation started" : errOf(r));
          showPane("studio"); loadStudio();
        });
      }
    });
  }
  function downloadArtifact(r) {
    var t = r.type || r.artifact_type;
    setStatus("Downloading " + t + " into the workspace…");
    job("download", { notebook_id: S.nb.id, notebook_title: S.nb.title, artifact_type: t, artifact_id: r.artifact_id || r.id,
                      output_format: (t === "quiz" || t === "flashcards") ? "markdown" : undefined }, "Downloading the " + t + " into the workspace").then(function (x) {
      if (x && x.ok) { toast("success", "Saved " + x.url); setStatus("Saved " + x.url); }
      else toast("error", errOf(x));
    });
  }
  function deleteArtifact(r) {
    AppUIDialog.confirm("Delete this " + esc(r.type || "artifact") + "?", function () {
      call("studio_delete", { notebook_id: S.nb.id, artifact_id: r.artifact_id || r.id }, true).then(function (x) {
        toast(x.ok ? "success" : "error", x.ok ? "Deleted" : errOf(x)); loadStudio();
      });
    }, null, { danger: true, confirmText: "Delete" });
  }

  // ---- notes -----------------------------------------------------------------------------
  function buildNotesPane(el) {
    var bar = document.createElement("div"); bar.className = "gn-chatbar";
    bar.innerHTML = '<button class="gn-btn" data-n="new">➕ New note</button><button class="gn-btn" data-n="reload">⟳ Refresh</button>';
    bar.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-n]"); if (!b) return;
      if (b.getAttribute("data-n") === "new") noteDialog(null); else loadNotes();
    });
    var host = document.createElement("div"); host.className = "gn-fill";
    el.append(bar, host);
    _tables.notes = AppUIDataTable.create({
      container: host, getId: function (r) { return r.id || r.note_id; }, empty: "No notes.",
      columns: [
        { id: "title", label: "Title", sortable: true, getValue: function (r) { return r.title || ""; } },
        { id: "preview", label: "Content", getValue: function (r) { return String(r.content || r.preview || "").slice(0, 160); } },
        { id: "act", label: "", width: "190px", export: false, actions: [
          { label: "View", action: function (r) { textDialog(r.title || "Note", md(r.content || r.preview || ""), "720px"); } },
          { label: "Edit", action: function (r) { noteDialog(r); } },
          { label: "Delete", className: "gn-danger", action: function (r) { deleteNote(r); } }
        ] }
      ], items: []
    });
  }
  function loadNotes() {
    if (!S.nb) return;
    call("notes", { notebook_id: S.nb.id }).then(function (r) {
      if (!r.ok) return toast("error", errOf(r));
      _tables.notes.setItems(r.notes || r.items || []);
    });
  }
  function noteDialog(n) {
    if (!needNb()) return;
    AppUIDialog.form({
      title: n ? "Edit note" : "New note", submitLabel: "Save", width: "640px",
      fields: [{ name: "title", label: "Title", default: n ? n.title : "" },
               { name: "content", label: "Content", type: "textarea", rows: 10, required: true, default: n ? (n.content || "") : "" }],
      onSubmit: function (v) {
        call("note", { notebook_id: S.nb.id, action: n ? "update" : "create", note_id: n ? (n.id || n.note_id) : null,
                       title: v.title, content: v.content }, true).then(function (r) {
          toast(r.ok ? "success" : "error", r.ok ? "Note saved" : errOf(r)); loadNotes();
        });
      }
    });
  }
  function deleteNote(n) {
    AppUIDialog.confirm("Delete note <b>" + esc(n.title || "") + "</b>?", function () {
      call("note", { notebook_id: S.nb.id, action: "delete", note_id: n.id || n.note_id }, true).then(function (r) {
        toast(r.ok ? "success" : "error", r.ok ? "Deleted" : errOf(r)); loadNotes();
      });
    }, null, { danger: true, confirmText: "Delete" });
  }

  // ---- overview --------------------------------------------------------------------------
  function loadOverview() {
    if (!S.nb) return;
    var el = _panes.overview;
    el.innerHTML = '<div class="gn-dim gn-pad">Asking Gemini for a summary…</div>';
    call("describe", { notebook_id: S.nb.id }).then(function (r) {
      if (!r.ok) { el.innerHTML = '<div class="gn-pad gn-warn">' + esc(errOf(r)) + "</div>"; return; }
      var topics = r.suggested_topics || [];
      el.innerHTML = '<div class="gn-pad gn-doc">' + md(r.summary || "") +
        (topics.length ? "<h4>Suggested questions</h4><div class=\"gn-topics\">" + topics.map(function (t, i) {
          var q = typeof t === "string" ? t : (t.question || t.prompt || t.topic || t.title || "");
          return '<button class="gn-btn" data-q="' + i + '">' + esc(q) + "</button>";
        }).join("") + "</div>" : "") + "</div>";
      el.querySelectorAll("[data-q]").forEach(function (b) {
        b.addEventListener("click", function () { showPane("chat"); ask(b.textContent); });
      });
    });
  }

  // ---- notebook menu ---------------------------------------------------------------------
  function newNotebook() {
    AppUIDialog.prompt("New notebook title", "", function (v) {
      call("create_notebook", { title: v || "" }, true).then(function (r) {
        if (!r.ok) return toast("error", errOf(r));
        toast("success", "Notebook created");
        loadNotebooks().then(function () { selectNotebook({ id: r.notebook_id || (r.notebook || {}).id, title: v }); });
      });
    });
  }
  function renameNotebook() {
    if (!needNb()) return;
    AppUIDialog.prompt("Rename notebook", S.nb.title || "", function (v) {
      if (!v) return;
      call("rename_notebook", { notebook_id: S.nb.id, title: v }, true).then(function (r) {
        toast(r.ok ? "success" : "error", r.ok ? "Renamed" : errOf(r)); loadNotebooks();
      });
    });
  }
  function deleteNotebook() {
    if (!needNb()) return;
    AppUIDialog.confirm("Delete notebook <b>" + esc(S.nb.title || S.nb.id) + "</b> with all its sources, notes and Studio output? This cannot be undone.", function () {
      call("delete_notebook", { notebook_id: S.nb.id }, true).then(function (r) {
        if (!r.ok) return toast("error", errOf(r));
        toast("success", "Notebook deleted"); S.nb = null; showWelcome(); loadNotebooks();
      });
    }, null, { danger: true, confirmText: "Delete" });
  }
  function researchDialog() {
    AppUIDialog.form({
      title: "Research: find new sources on the web", submitLabel: "Start", width: "520px",
      fields: [{ name: "query", label: "What to research", required: true },
               { name: "mode", label: "Mode", type: "select", default: "fast", options: [{ v: "fast", l: "Fast (~30 s, ~10 sources)" }, { v: "deep", l: "Deep (minutes, with a report)" }] },
               { name: "into", label: "Into", type: "select", default: S.nb ? "current" : "new",
                 options: (S.nb ? [{ v: "current", l: "the selected notebook" }] : []).concat([{ v: "new", l: "a new notebook" }]) }],
      onSubmit: function (v) {
        call("research_start", { query: v.query, mode: v.mode, notebook_id: v.into === "current" && S.nb ? S.nb.id : null, title: v.query }, true)
          .then(function (r) {
            if (!r.ok) return toast("error", errOf(r));
            var nb = r.notebook_id || (S.nb && S.nb.id), task = r.task_id;
            toast("info", "Research started - importing found sources when done");
            var tries = 0;
            (function poll() {
              call("research_status", { notebook_id: nb, task_id: task }).then(function (s) {
                var st = String((s.research && s.research.status) || s.status || "");
                setStatus("Research: " + (st || "running") + "…");
                if (/complete|done/i.test(st)) {
                  call("research_import", { notebook_id: nb, task_id: (s.research && s.research.task_id) || task }, true).then(function (x) {
                    toast(x.ok ? "success" : "error", x.ok ? "Research sources imported" : errOf(x));
                    loadNotebooks().then(function () { selectNotebook({ id: nb, title: "" }); });
                  });
                } else if (++tries < 80 && !/fail|error/i.test(st)) setTimeout(poll, 15000);
                else toast("warn", "Research: " + (st || "no result yet") + " - check Research status later");
              });
            })();
          });
      }
    });
  }
  function onMenu(menu, id) {
    if (id === "nb-new") newNotebook();
    else if (id === "nb-rename") renameNotebook();
    else if (id === "nb-delete") deleteNotebook();
    else if (id === "nb-refresh") loadNotebooks();
    else if (id === "nb-research") researchDialog();
    else if (id === "src-3gpp") add3gppDialog();
    else if (id === "src-3gpp-tree") { try { _app.sidebars.activate("left", "specs"); } catch (e) { /* older shell */ } }
    else if (id === "src-ws") addWorkspaceFile();
    else if (id === "src-url") addUrlDialog();
    else if (id === "src-text") addTextDialog();
    else if (id === "st-new") studioDialog();
    else if (id === "acct-status") refreshStatus(true).then(function (r) {
      var a = r.auth || {};
      textDialog("Gemini Notebook connection", '<pre class="gn-pre">' + esc(JSON.stringify({ installed: r.setup && r.setup.installed,
        venv: r.setup && r.setup.venv, library: a.library_version, profile: a.profile, email: a.email, signed_in: r.signed_in,
        login_valid: a.valid, error: a.error, bridge: r.bridge }, null, 2)) + "</pre>", "560px");
    });
    else if (id === "acct-signin") signIn();
    else if (id === "acct-cookies") loginCookies();
    else if (id === "acct-vault") restoreFromVault();
    else if (id === "acct-install") install();
    else if (id === "acct-usage") call("usage", {}).then(function (r) { textDialog("Plan usage", '<pre class="gn-pre">' + esc(JSON.stringify(r, null, 2)) + "</pre>", "520px"); });
    else if (id === "acct-restart") call("restart_bridge", {}, true).then(function (r) { toast(r.ok ? "success" : "error", r.ok ? "Bridge restarted" : errOf(r)); });
  }

  // ---- right sidebar: the manifest's sidebars_shown (AI assistant + Credentials), one tab each
  var _rightHosts = {};
  ["ai-sidebar", "credentials"].forEach(function (t) {
    var d = document.createElement("div"); d.className = "gn-righthost"; _rightHosts[t] = d;
  });
  function mountRightSidebars() {
    if (!window.AppUIAssets || !AppUIAssets.load) return;
    AppUIAssets.load("feedback", "aiSidebar").then(function () {
      if (window.AppUIPanelApp && AppUIPanelApp.mountDeclaredSidebars)
        return AppUIPanelApp.mountDeclaredSidebars({ appId: APP,
          hostFor: function (entry) { return _rightHosts[entry.type] || null; } });
    }).catch(function (e) { setStatus("sidebars: " + (e && e.message || e)); });
  }

  // ---- mount -----------------------------------------------------------------------------
  function buildContent(el) {
    _contentEl = el;
    el.classList.add("gn-content");
    _toolbarEl = document.createElement("div"); _toolbarEl.className = "gn-toolbar";
    _tabsBar = document.createElement("div"); _tabsBar.className = "gn-tabs";
    var panes = document.createElement("div"); panes.className = "gn-panes";
    el.append(_toolbarEl, _tabsBar, panes);
    ["welcome", "chat", "sources", "studio", "notes", "overview"].forEach(function (k) {
      var p = document.createElement("div"); p.className = "gn-pane gn-pane-" + k; p.style.display = "none";
      panes.appendChild(p); _panes[k] = p;
    });
    _panes.welcome.addEventListener("click", onWelcomeClick);
    _tabs = AppUITabs.create({
      container: _tabsBar, newTabButton: false, draggable: false, contextMenu: false,
      onSwitch: function (tab) {
        if (!S.nb) return;
        Object.keys(_panes).forEach(function (k) { _panes[k].style.display = k === tab.id ? "" : "none"; });
        S.activeTab = tab.id;
        if (tab.id === "studio") loadStudio();
        else if (tab.id === "notes") loadNotes();
        else if (tab.id === "overview") loadOverview();
      }
    });
    [["chat", "Chat", "💬"], ["sources", "Sources", "📚"], ["studio", "Studio", "🎬"], ["notes", "Notes", "🗒️"], ["overview", "Overview", "✨"]]
      .forEach(function (t) { _tabs.add({ id: t[0], title: t[1], icon: t[2], pinned: true }); });
    buildChatPane(_panes.chat);
    buildSourcesPane(_panes.sources);
    buildStudioPane(_panes.studio);
    buildNotesPane(_panes.notes);
    renderToolbar();
    showWelcome();
  }

  window.GeminiNotebookPage = { runWithProgress: function (op, body, title) { return runWithProgress(op, body, title); } };   // page tests
  window.addEventListener("credentials:changed", function (ev) {   // signed in from the Credentials sidebar
    if (ev && ev.detail && ev.detail.app_id === APP) afterAuthChange();
  });
  window.AppUIReady.then(function () {
    if (window.AppUIHostHooks) AppUIHostHooks.register("gemini_notebook.assistant", {
      context: function () {
        if (!S.nb) return "Gemini Notebook page; no notebook selected. Notebooks: " +
          S.notebooks.slice(0, 30).map(function (n) { return n.title + " [" + n.id + "]"; }).join("; ");
        return "Selected Gemini notebook: " + (S.nb.title || "") + " (notebook_id " + S.nb.id + "), view: " + S.activeTab +
          (S.convo[S.nb.id] ? ", conversation_id " + S.convo[S.nb.id] : "") + ". Sources (" + S.sources.length + "): " +
          S.sources.slice(0, 40).map(function (s) { return s.title + " [" + s.id + "]"; }).join("; ");
      }
    });
    _app = AppUI.createApp({
      id: "personal-gemini_notebook",
      title: "Gemini Notebook",
      menubar: { theme: true },
      menu: {
        "Notebook": [{ id: "nb-new", label: "➕ New notebook…" }, { id: "nb-rename", label: "✏️ Rename…" },
                     { id: "nb-delete", label: "🗑 Delete…" }, { id: "nb-research", label: "🔎 Research new sources…" },
                     { id: "nb-refresh", label: "⟳ Refresh" }],
        "Sources": [{ id: "src-3gpp", label: "📡 Add 3GPP spec(s) by number…" }, { id: "src-3gpp-tree", label: "📡 Pick 3GPP specs from the catalog" }, { id: "src-ws", label: "📂 Add workspace file…" },
                    { id: "src-url", label: "🌐 Add URL…" }, { id: "src-text", label: "📝 Add text…" }],
        "Studio": [{ id: "st-new", label: "🎬 Generate…" }],
        "Account": [{ id: "acct-status", label: "ℹ Connection status" }, { id: "acct-signin", label: "🔑 Sign in with Google…" },
                    { id: "acct-cookies", label: "🍪 Sign in with cookies…" }, { id: "acct-vault", label: "🔐 Restore login from Credentials" },
                    { id: "acct-usage", label: "📊 Plan usage" }, { id: "acct-install", label: "⬇ Install / repair library" },
                    { id: "acct-restart", label: "↻ Restart bridge" }]
      },
      onAction: onMenu,
      rightSidebar: { width: 360, tabs: [
        { id: "assistant", label: "Assistant", active: true, render: function (el) { el.appendChild(_rightHosts["ai-sidebar"]); } },
        { id: "credentials", label: "🔑 Credentials", render: function (el) { el.appendChild(_rightHosts.credentials); } }
      ]},
      leftSidebar: { width: 320, tabs: [{ id: "notebooks", label: "Notebooks", active: true, render: renderTree },
                                       { id: "specs", label: "3GPP Specs", render: renderSpecTab }] },
      content: { render: buildContent },
      statusbar: {}
    });
    mountRightSidebars();
    refreshStatus(false).then(function () {
      if (!ready()) { showWelcome(); return; }
      loadNotebooks().then(function () {
        var want = null;
        try { want = new URLSearchParams(location.search).get("notebook"); } catch (e) { /* ignore */ }
        var nb = want && S.notebooks.filter(function (n) { return n.id === want; })[0];
        if (nb) selectNotebook(nb); else showWelcome();
      });
    });
  });
})();
