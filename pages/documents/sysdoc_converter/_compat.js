/*
 * _compat.js — pylon-server adapter for the migrated editor/viewer pages.
 *
 * The pages were built for ai-pylon's editor daemon. In pylon-server:
 *   • The converter's full /v1/* HTTP API (incl. STREAMING: /v1/uploads,
 *     /v1/jobs + SSE events + per-page artifacts, /v1/conversion/capabilities)
 *     is served by the converter's own API server (impl/interfaces/api) running
 *     as a sidecar. We point the page's base at it (window.SYSDOC_BASE) so the
 *     viewer's native upload→jobs→SSE→artifact path works UNCHANGED, with real
 *     per-page streaming (v1 already supports this — we don't reinvent it).
 *   • Tool calls the live editor makes (/api/editor.*, /api/sysdoc_converter.*)
 *     map to pylon-server app OPS at /v1/apps/documents/sysdoc_converter/{op}.
 *   • File browsing (/api/file.*) maps to the file/vfs app.
 *   • A couple of fleet/account probes are stubbed/suppressed.
 *
 * Load this FIRST (before runtime.js) in each page.
 */
(function () {
  "use strict";
  var APP = "documents/sysdoc_converter";
  var DISPATCH = "/v1/apps/" + APP + "/";
  var VFS = "/v1/apps/file/vfs/";
  var _origFetch = window.fetch.bind(window);

  // The converter's /v1/* HTTP API (convert + streaming jobs/SSE) is mounted
  // SAME-ORIGIN at <appBase>/v1 by the host (manifest asgi_mounts). So the
  // viewer's native /v1/* calls go straight through — this shim only bridges
  // the LEGACY tool-call / file-browser / fleet-probe surfaces.
  // Suppress fleet/account UI that targets apps absent in pylon-server.
  try { window.APPUI_ACCOUNT_NO_MOUNT = true; } catch (e) {}
  try { window.APPUI_NO_STATUS_LOG_BTN = true; } catch (e) {}
  try { window.APPUI_NO_EVENT_LOG = true; } catch (e) {}

  // Swallow the benign, un-actionable "ResizeObserver loop completed with
  // undelivered notifications" warning. It fires when a resize callback changes
  // layout that re-schedules the observer in the same frame (common with the
  // fit-to-width/scaler/split-pane resizers); the browser drops the extra
  // notification and continues — nothing breaks. Suppressing ONLY this exact
  // message keeps the console clean without hiding real errors.
  (function () {
    var RO_MSG = "ResizeObserver loop";
    window.addEventListener("error", function (e) {
      if (e && typeof e.message === "string" && e.message.indexOf(RO_MSG) === 0) {
        e.stopImmediatePropagation(); e.preventDefault();
      }
    }, true);
    var _origErr = console.error;
    console.error = function () {
      if (arguments.length && typeof arguments[0] === "string" && arguments[0].indexOf(RO_MSG) >= 0) return;
      return _origErr.apply(console, arguments);
    };
  })();

  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200, headers: { "Content-Type": "application/json" } });
  }
  function pathToVfsUrl(p) {
    p = String(p || "").replace(/\\/g, "/");
    if (/^vfs:\/\//i.test(p)) return p;
    return "vfs://file:///" + p.replace(/^\/+/, "");
  }
  function fileToVfs(url) {
    var m = /\/api\/file[/.]([a-z_0-9]+)(\?|$)/i.exec(url);
    return m ? m[1] : null;
  }
  // /api/<tool.name> (dot or slash) -> app op. editor.* -> editor_*, converter -> bare.
  function apiToOp(url) {
    var m = /\/api\/([a-z0-9/_.-]+)(\?|$)/i.exec(url);
    if (!m) return null;
    var parts = m[1].replace(/\/+$/, "").replace(/\./g, "/").split("/");
    if (parts[0] === "editor" && parts[1]) return "editor_" + parts.slice(1).join("_");
    if (parts[0] === "sysdoc_converter" && parts[1]) return parts.slice(1).join("_");
    return null;
  }
  async function callOp(dispatch, op, args) {
    var r = await _origFetch(dispatch + op, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args || {}) });
    return r.json();
  }

  window.fetch = function (input, init) {
    try {
      var url = (typeof input === "string") ? input : (input && input.url) || "";

      // account whoami: no file-storage app in pylon-server -> stub guest.
      if (/\/v1\/whoami(\?|$)/.test(url)) {
        return Promise.resolve(jsonResponse({ identity_source: "none", user: "guest", display_name: "" }));
      }

      // file.* (path-based) -> file/vfs app (url-based).
      var fop = fileToVfs(url);
      if (fop) {
        init = init || {};
        return new Response(init.body || "{}").json().catch(function () { return {}; })
          .then(function (params) {
            var path = params.path || params.url || "";
            var vurl = pathToVfsUrl(path);
            if (fop === "ls") {
              return callOp(VFS, "list", { url: vurl }).then(function (j) {
                if (!j.ok) return { error: j.error || "list failed" };
                var entries = (j.entries || []).map(function (e) {
                  var plain = String(path).replace(/\\/g, "/").replace(/\/+$/, "") + "/" + e.name;
                  return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"), path: plain, size: e.size };
                });
                return { ok: true, entries: entries };
              });
            }
            if (fop === "read") {
              return callOp(VFS, "read", { url: vurl }).then(function (j) {
                return j.ok ? { ok: true, content: j.text, text: j.text } : { error: j.error || "read failed" };
              });
            }
            if (fop === "write") {
              return callOp(VFS, "write", { url: vurl, content: params.content || "" })
                .then(function (j) { return j.ok ? { ok: true, path: path } : { error: j.error || "write failed" }; });
            }
            return { error: "file op not supported on-the-fly: " + fop };
          })
          .then(function (res) { return jsonResponse(res); })
          .catch(function (e) { return jsonResponse({ error: String(e) }, 500); });
      }

      // /api/<tool.name> tool-call -> app op (editor.* / sysdoc_converter.*).
      var op = apiToOp(url);
      if (op) {
        init = init || {};
        return new Response(init.body || "{}").json().catch(function () { return {}; })
          .then(function (params) { return callOp(DISPATCH, op, params || {}); })
          .then(function (res) { return jsonResponse(res); })
          .catch(function (e) { return jsonResponse({ error: String(e) }, 500); });
      }

      return _origFetch(input, init);
    } catch (e) {
      return _origFetch(input, init);
    }
  };

  window.__SYSDOC_COMPAT = { app: APP, dispatch: DISPATCH };
})();
