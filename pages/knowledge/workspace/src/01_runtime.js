  // --- DEV-ONLY replaceState STORM diagnostic (OFF BY DEFAULT) --------------
  // remote_ws has a known load-time `history.replaceState` STORM (~15k synchronous
  // writes) from an explorer-observer <-> _normalizeUrlToShort feedback loop. The
  // next diagnostic step is to NAME the second (raw, router-bypassing) writer by
  // capturing a call stack at write #N. This wraps replaceState ONCE, idempotently,
  // and ONLY when explicitly opted-in — the disabled path leaves native
  // replaceState completely untouched (zero overhead, no behavior change).
  //
  // ENABLE via either:
  //   _ls.set('rsDebug','1')   (persists across loads)
  //   ?rs_debug=1   (or ?rs_debug=<N> to set the warn threshold, default 500)
  // Inspect the captured ring at any time via CDP/console: window.__rwsReplaceLog
  (function _installReplaceStateDiag() {
    try {
      if (typeof history === "undefined" || !history || typeof history.replaceState !== "function") return;
      if (history.__rwsReplaceWrapped) return;   // idempotent — never double-wrap
      // Resolve the opt-in gate. Default: DISABLED.
      var enabled = false, threshold = 500;
      try {
        var q = new URLSearchParams(window.location.search);
        var qd = q.get("rs_debug");
        if (qd != null) {
          enabled = true;
          var n = parseInt(qd, 10);
          if (!isNaN(n) && n > 0) threshold = n;   // ?rs_debug=<N> sets threshold; ?rs_debug=1 keeps default
        }
      } catch (e) {}
      try {
        if (!enabled && window.localStorage && _ls.get("rsDebug") === "1") enabled = true;
      } catch (e) {}
      if (!enabled) return;   // DISABLED: do NOT touch native replaceState at all.

      var nativeReplaceState = history.replaceState.bind(history);
      var count = 0;
      var ring = (window.__rwsReplaceLog = window.__rwsReplaceLog || []);
      var RING_MAX = 20;
      function _topFrame(stack) {
        if (!stack) return "";
        // Skip the Error line + this wrapper's own frame to point at the real caller.
        var lines = String(stack).split("\n").filter(function (l) { return /\s+at\s+/.test(l) || /@/.test(l); });
        for (var i = 0; i < lines.length; i++) {
          if (!/_rwsReplaceWrapper|_installReplaceStateDiag/.test(lines[i])) return lines[i].trim();
        }
        return (lines[0] || "").trim();
      }
      function _rwsReplaceWrapper(stateObj, title, url) {
        count++;
        var stack = (new Error()).stack;
        // Keep a small ring for CDP inspection: last ~20 (count,url,top frame).
        ring.push({ count: count, url: (url == null ? null : String(url)), frame: _topFrame(stack) });
        if (ring.length > RING_MAX) ring.shift();
        // Log the FIRST 3 (who STARTS the storm), the threshold hit, and every
        // Nth after the threshold (don't flood the console).
        var hitThreshold = (count === threshold);
        var periodicAfter = (count > threshold && (count % threshold === 0));
        if (count <= 3 || hitThreshold || periodicAfter) {
          try {
            (window.AppUILogger?.console('knowledge/workspace') || console).warn("[rwsReplaceDiag] replaceState #" + count +
              (hitThreshold ? " (threshold)" : "") +
              "\n  url: " + (url == null ? "(null)" : String(url)) +
              "\n  stack:\n" + stack);
          } catch (e) {}
        }
        return nativeReplaceState(stateObj, title, url);
      }
      history.replaceState = _rwsReplaceWrapper;
      history.__rwsReplaceWrapped = true;
      try { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[rwsReplaceDiag] ENABLED (threshold=" + threshold + "). Inspect window.__rwsReplaceLog"); } catch (e) {}
    } catch (e) { /* diagnostic must never break the app */ }
  })();
  var BASE = window.WS_BASE || window.location.pathname.replace(/\/$/, "");
  function api(p) { return BASE + p; }
  function esc(s) { var d = document.createElement("div"); d.textContent = s == null ? "" : s; return d.innerHTML; }
  // Portable modal: the pod shim provides AppUIDialog.open({render(body,dlg),
  // actions:[{label,primary,keepOpen,onClick(dlg)}]}) but the PLATFORM
  // AppUIDialog only has .show({body,buttons}) — so a plain .open() call silently
  // no-ops on 127.0.0.1 (this is why chat/data-source/agent-log buttons didn't
  // respond on the native platform). _dlgOpen uses .open when present, else
  // emulates it on top of .show with a body ELEMENT (works everywhere).
  function _dlgOpen(opts) {
    opts = opts || {};
    var menuTarget = state._menuTarget;
    if (menuTarget) {
      var onClose = opts.onClose;
      opts = Object.assign({}, opts, { onClose: function () {
        try { if (typeof onClose === "function") onClose.apply(this, arguments); }
        finally { if (state._menuTarget === menuTarget) state._menuTarget = null; }
      } });
    }
    if (window.AppUIDialog && AppUIDialog.open) return AppUIDialog.open(opts);
    if (!(window.AppUIDialog && AppUIDialog.show)) { try { status("dialog unavailable"); } catch (e) {} return null; }
    var body = document.createElement("div");
    var dlg = { el: null, body: body, close: function () { try { if (window.AppUIDialog && AppUIDialog.close) AppUIDialog.close(dlg._ov); } catch (e) {} },
                error: function (m) { try { status(m || ""); } catch (e) {} } };
    if (typeof opts.render === "function") { try { opts.render(body, dlg); } catch (e) {} }
    else if (opts.bodyHTML != null) body.innerHTML = opts.bodyHTML;
    var buttons = (opts.actions || []).map(function (a) {
      return { text: a.label, primary: a.primary, action: function () {
        var keep = (typeof a.onClick === "function") ? a.onClick(dlg) : undefined;
        return (keep === false || a.keepOpen) ? false : undefined;   // show() closes unless action returns false
      } };
    });
    if (!buttons.length) buttons = [{ text: "Close" }];
    // Enter-to-OK: pressing Enter in a single-line <input> fires the dialog's
    // PRIMARY action (or the first non-Cancel one) — the near-universal "Enter =
    // OK" convention. Skipped in <textarea>/<select> (Enter is meaningful there)
    // and when a modifier is held. Many dialogs already wire Enter on their own
    // field; this is the fallback so every _dlgOpen dialog behaves consistently.
    body.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      var t = e.target || {};
      var tag = (t.tagName || "").toLowerCase();
      if (tag === "textarea" || tag === "select" || (t.isContentEditable)) return;
      if (tag !== "input") return;
      var acts = opts.actions || [];
      var pick = null;
      for (var i = 0; i < acts.length; i++) { if (acts[i].primary) { pick = acts[i]; break; } }
      if (!pick) for (var j = 0; j < acts.length; j++) {
        var lbl = (acts[j].label || "").toLowerCase();
        if (lbl !== "cancel" && lbl !== "close" && typeof acts[j].onClick === "function") { pick = acts[j]; break; }
      }
      if (!pick || typeof pick.onClick !== "function") return;
      e.preventDefault();
      var keep = pick.onClick(dlg);
      if (!(keep === false || pick.keepOpen)) { try { dlg.close(); } catch (x) {} }
    });
    dlg._ov = AppUIDialog.show({ onClose: opts.onClose, title: opts.title || "", width: (typeof opts.width === "number" ? opts.width + "px" : opts.width), body: body, buttons: buttons });
    return dlg;
  }
  // No status TEXT in the bar — just a right-aligned, CLICKABLE SSH status dot
  // (green/yellow/red) that opens a status dialog. status() keeps a transient
  // last-message for the dialog + console, AND shown in the statusbar so the
  // user sees transient results (backup/restore/resync/model changes) there.
  var _lastStatus = "";
  function status(t) {
    _lastStatus = t || "";
    try {
      var sb = document.getElementById("app-statusbar");
      if (!sb) return;
      // Our OWN left-aligned text span — do NOT use the shim's setStatus (it sets
      // statusbar.textContent and would wipe the right-aligned SSH dot group).
      var txt = document.getElementById("ws-status-text");
      if (!txt) {
        sb.style.display = "flex"; sb.style.alignItems = "center";
        txt = document.createElement("span");
        txt.id = "ws-status-text";
        txt.style.cssText = "font-size:11px;color:var(--text-muted,#949ba4);padding:2px 8px";
        sb.insertBefore(txt, sb.firstChild);
      }
      txt.textContent = _lastStatus;
    } catch (e) {}
    // Also record in the shared AppUI status-log history (the 📋 button dialog),
    // without letting the shim overwrite our own status span.
    try { if (window.AppUI && AppUI.logStatus) AppUI.logStatus(t); } catch (e) {}
  }

  var state = { user: null, host: "", vfs: false, attached: null, attachedName: null, mounts: [],
                history: [], shell: null, sshState: { color: "red", label: "signed out" } };
  try { window.state = state; } catch (e) {}   // debug/test hook (read-only use)
  // EARLY, SYNCHRONOUS capture of the template arg from the URL (?template_file=
  // / ?template=). The page later rewrites the address bar (adds _cb/previewer/
  // layout, promotes route params) which was DROPPING template_file before
  // AppUIUrlFields had a chance to stash it → the preview rendered WITHOUT the
  // template (plain markdown: grid not stripped, cover not filled, no TOC/page
  // sizing). Grab it NOW so _urlTemplate() always has it regardless of later URL
  // churn or framework-module load order.
  try {
    var _earlyTpl = new URLSearchParams(window.location.search);
    var _et = _earlyTpl.get("template_file") || _earlyTpl.get("template");
    if (_et) state._tmplArg = _et;
  } catch (e) { /* best-effort */ }
