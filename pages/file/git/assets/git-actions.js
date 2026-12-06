// After a push result, produce {html, cls} to show. Handles the GitLab transient
// storage case (category=server_transient / verify): the push op reports a
// failure, but the objects often land on the server anyway — so we call
// verify_push to find out whether the commit ACTUALLY arrived, and report the
// truth ("it landed despite the error" vs "safe to retry") instead of a bare
// "FAILED". Returns a Promise<{html, cls}>.
async function pushResultMessage(pres, branch) {
  if (pres.ok) {
    return { cls: "ok-msg",
             html: "Pushed to " + esc(pres.remote) + " · " + esc(pres.branch) +
                   "<br><pre class=\"raw\">" + esc(pres.output || "") + "</pre>" };
  }
  if (pres.category === "server_transient" || pres.verify) {
    var vbody = Object.assign(base(), {});
    if (branch) vbody.branch = branch;
    var v = null;
    try { v = await api("verify_push", vbody); } catch (e) { v = null; }
    if (v && v.ok && v.landed) {
      return { cls: "ok-msg",
               html: "The remote reported a transient storage error, but your commit " +
                     "<b>DID land</b> (verified: remote " + esc(v.branch) + " @ " +
                     esc(v.remote_tip) + " matches local). No retry needed." +
                     "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
    }
    if (v && v.ok && !v.landed) {
      return { cls: "empty",
               html: "Transient server error and the commit did <b>NOT</b> land " +
                     (typeof v.ahead === "number" ? "(local is " + v.ahead + " commit(s) ahead) " : "") +
                     "— safe to retry the push." +
                     "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
    }
    return { cls: "empty",
             html: "Transient server storage error. Could not auto-verify whether it " +
                   "landed — check the log before retrying." +
                   "<br><pre class=\"raw\">" + esc(pres._error || pres.detail || "") + "</pre>" };
  }
  if (pres.category === "non_fast_forward") {
    return { cls: "empty",
             html: "Push rejected (non-fast-forward): the remote has commits you don't. " +
                   "Pull/rebase, then push again." +
                   "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
  }
  return { cls: "empty", html: "Push failed: " + esc(pres._error || "error") };
}

// Non-blocking confirm via the framework AppUIDialog (falls back to the native
// window.confirm if the dialog primitive isn't loaded). Returns a Promise<bool>.
// Using the async dialog instead of window.confirm avoids the long synchronous
// block the browser flags as a 'click handler took Nms' Violation (the whole
// time the modal is open counts against the handler).
async function confirmDialog(title, bodyHtml) {
  var D = window.AppUIDialog;
  if (!(D && D.confirmAsync)) return Promise.resolve(window.confirm(title.replace(/<[^>]+>/g, "")));
  var body = document.createElement("div"); body.innerHTML = bodyHtml;
  return D.confirmAsync(body, { title: title, width: "480px", cancelFirst: true,
    confirmText: "Push", primary: true, danger: true });
}

