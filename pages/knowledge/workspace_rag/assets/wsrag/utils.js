import { APP, els, page } from "./state.js";

  export function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; });
  }

  // POST a JSON op to any app → the parsed result dict (never throws on a bad
  // response: returns {ok:false,_error}).
  export function opCall(appId, op, body) {
    var headers = { "Content-Type": "application/json" };
    if (body && body.confirm === true) headers["X-Confirm"] = "true";
    return AppUIApi.requestResponse("/v1/apps/" + appId + "/" + op, body || {}, {
      method: "POST", credentials: "same-origin", headers: headers,
      timeout: null })
      .then(function (r) { return r.data; })
      .catch(function (e) { return { ok: false, _error: String((e && e.message) || e) }; });
  }
  export function api(op, body) { return opCall(APP, "workspace_rag." + op, body); }

  export function note(text, kind) {
    els.note.textContent = text || "";
    els.note.className = "wr-note" + (kind ? " " + kind : "");
    if (page.app && page.app.setStatus && text) page.app.setStatus(text);
  }
  export function toast(kind, text) {
    if (window.AppUIToast && AppUIToast[kind]) AppUIToast[kind](esc(text));
  }
  export function ask(message, options) {
    if (window.AppUIDialog && AppUIDialog.confirmAsync) {
      return AppUIDialog.confirmAsync(esc(message).replace(/\n/g, "<br>"), options || {});
    }
    return Promise.resolve(window.confirm(message));
  }
  export function vecs(st) { return (st && st.vectors && st.vectors.vectors) || 0; }

  // ------------------------------------------------------------------ view --
