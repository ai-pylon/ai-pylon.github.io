// Teams export destination browsing, independent of message selection and export writes.
import { esc } from './helpers.js';

  // --- Export to workspace (folder-picker modal) --------------------------
  async function vfsList(folder) {
    // folder is a plain local path (or vfs:// url). Return {ok, dirs:[...]}.
    var url = /^vfs:\/\//.test(folder) ? folder : "vfs://" + folder.replace(/\\/g, "/");
    var r = await fetch("/v1/apps/file/vfs/list", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({ url: url }) });
    var d = await r.json();
    if (!d || !d.ok) return { ok: false, error: (d && d.error) || "list failed" };
    var entries = d.entries || d.items || [];
    var dirs = entries.filter(function (e) { return e.is_dir || e.kind === "dir" || e.type === "dir"; })
                      .map(function (e) { return e.name; }).sort();
    return { ok: true, dirs: dirs };
  }

  export function normFolder(p) { return (p || "").replace(/\\/g, "/").replace(/\/+$/, ""); }
  function parentOf(p) { var n = normFolder(p); var i = n.lastIndexOf("/"); return i > 2 ? n.slice(0, i) : n; }

  // The workspace app's list of target workspaces (current + recents).
  export async function workspaceList() {
    try {
      var r = await fetch("/apps/knowledge/workspace/v1/ws/workspace/list", { cache: "no-store" });
      var j = await r.json();
      return (j && j.ok) ? j : null;
    } catch (e) { return null; }
  }

export function createExportFolders({body, updateDest}) {
    var pathEl = body.querySelector("#exp-path");
    var listEl = body.querySelector("#exp-list");
    var wsEl = body.querySelector("#exp-ws");
    async function browse(folder) {
      folder = normFolder(folder);
      pathEl.value = folder; updateDest();
      listEl.innerHTML = '<div class="tm-exp-loading">Loading…</div>';
      var r = await vfsList(folder);
      listEl.innerHTML = "";
      var up = document.createElement("button"); up.className = "tm-exp-item up";
      up.textContent = "⬆ .."; up.addEventListener("click", function () { browse(parentOf(folder)); });
      listEl.appendChild(up);
      if (!r.ok) {
        var err = document.createElement("div"); err.className = "tm-exp-err";
        err.textContent = r.error + " — you can still type a path above and Export.";
        listEl.appendChild(err); return;
      }
      if (!r.dirs.length) {
        var none = document.createElement("div"); none.className = "tm-exp-none";
        none.textContent = "(no subfolders)"; listEl.appendChild(none);
      }
      r.dirs.forEach(function (d) {
        var b = document.createElement("button"); b.className = "tm-exp-item";
        b.textContent = "📁 " + d;
        b.addEventListener("click", function () { browse(folder + "/" + d); });
        listEl.appendChild(b);
      });
    }

    // Populate the workspace chips from the workspace app.
    workspaceList().then(function (j) {
      var opts = (j && j.options) || [];
      if (!opts.length) { wsEl.innerHTML = '<span class="tm-exp-none">no saved workspaces — type a path below</span>'; return; }
      wsEl.innerHTML = "";
      opts.forEach(function (o) {
        var b = document.createElement("button");
        b.className = "tm-exp-wsbtn" + (o.current ? " current" : "") + (o.exists ? "" : " missing");
        b.title = o.path;
        b.innerHTML = "🗂 " + esc(o.path.replace(/\\/g, "/").split("/").slice(-2).join("/")) +
          (o.current ? ' <span class="tm-exp-badge">current</span>' : (o.exists ? "" : ' <span class="tm-exp-badge miss">missing</span>'));
        b.addEventListener("click", function () { browse(o.path); });
        wsEl.appendChild(b);
      });
      // Default to the current workspace.
      var cur = j.current || (opts[0] && opts[0].path);
      if (cur && !pathEl.value) browse(cur);
    });

    pathEl.addEventListener("change", function () { browse(pathEl.value); });
}
