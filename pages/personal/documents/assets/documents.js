// personal/documents - drop documents, review the AI suggestion (folder, name, summary), upload to Google Drive.
// Served at /apps/personal/documents/. Flow per file: PUT v1/stage -> analyze {path} -> (edit) -> upload {confirm}.
(function () {
  "use strict";
  var APP = "personal/documents";
  var API = "/v1/apps/" + APP + "/";
  var STAGE = "/apps/" + APP + "/v1/stage?name=";
  var S = { root: "Documents", folders: [], items: [], auto: true, history: [] };
  var el = {};

  function api(op, args, confirm) {
    var h = { "Content-Type": "application/json" };
    if (confirm) h["X-Confirm"] = "true";
    return fetch(API + op, { method: "POST", credentials: "same-origin", headers: h,
      body: JSON.stringify(args || {}) }).then(function (r) { return r.json(); });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function size(n) {
    return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }
  function toast(kind, msg) {
    if (window.AppUIToast && window.AppUIToast[kind]) window.AppUIToast[kind](msg);
  }
  function err(j) { return (j && (j._error || j.error)) || "error"; }

  var CSS = [
    ".pd-wrap{padding:14px;display:flex;flex-direction:column;gap:14px;max-width:1100px}",
    ".pd-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:var(--font-sm,12px)}",
    ".pd-bar .pd-root{font-weight:600}",
    ".pd-drop{border:2px dashed var(--border,#444);border-radius:8px;padding:28px;text-align:center;",
    "color:var(--text-muted,#888);cursor:pointer}",
    ".pd-drop.drag-over,.pd-drop.drag-over-zone{border-color:var(--accent,#07c);color:var(--text-primary,#ddd)}",
    ".pd-card{border:1px solid var(--border,#444);border-radius:6px;padding:10px 12px;display:flex;",
    "flex-direction:column;gap:8px;background:var(--bg-elevated,transparent)}",
    ".pd-head{display:flex;gap:8px;align-items:center}.pd-head .pd-name{flex:1;font-weight:600;word-break:break-all}",
    ".pd-grid{display:grid;grid-template-columns:90px 1fr;gap:6px 10px;align-items:center;font-size:var(--font-sm,12px)}",
    ".pd-grid input{width:100%;box-sizing:border-box;padding:4px 6px;background:var(--bg-primary,#1e1e1e);",
    "color:var(--text-primary,#ddd);border:1px solid var(--border,#444);border-radius:3px;font:inherit}",
    ".pd-sum{font-size:var(--font-sm,12px);line-height:1.45;white-space:pre-wrap}",
    ".pd-muted{color:var(--text-muted,#888);font-size:var(--font-xs,11px)}",
    ".pd-acts{display:flex;gap:6px;justify-content:flex-end}",
    ".pd-btn2{background:transparent;color:var(--text-primary,#ddd);border:1px solid var(--border,#444)}",
    ".pd-hist{display:flex;flex-direction:column;gap:4px;font-size:var(--font-sm,12px)}",
    ".pd-hist a{color:var(--accent,#3af)}",
    ".pd-tag{margin-right:4px}",
    ".pd-tree{height:100%;display:flex;flex-direction:column}",
    ".pd-drow{display:flex;gap:6px;align-items:center;padding:2px 0;font-size:var(--font-sm,12px)}",
    ".pd-dname{min-width:180px;white-space:nowrap}.pd-ddesc{flex:2}.pd-dkw{flex:1}",
    ".pd-drow input{padding:3px 6px;background:var(--bg-primary,#1e1e1e);color:var(--text-primary,#ddd);",
    "border:1px solid var(--border,#444);border-radius:3px;font:inherit}"
  ].join("");

  function render(host) {
    var st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);
    host.innerHTML =
      '<div class="pd-wrap">' +
      '  <div class="pd-card" id="pd-detail" style="display:none"></div>' +
      '  <div class="pd-bar"><span>Target: <span class="pd-root" id="pd-root">My Drive / Documents</span></span>' +
      '    <span id="pd-auth" class="appui-badge muted">checking Drive…</span>' +
      '    <label><input type="checkbox" id="pd-auto" checked> AI suggestions (folder, name, summary)</label>' +
      '    <input id="pd-hint" placeholder="optional hint for the AI, e.g. for my 2026 tax return" style="flex:1;min-width:220px">' +
      '    <button class="appui-btn" id="pd-all">Upload all</button></div>' +
      '  <div class="pd-drop" id="pd-drop">Drop documents here (pdf, docx, xlsx, pptx, images…) or click to choose' +
      '    <input type="file" id="pd-file" multiple style="display:none"></div>' +
      '  <div id="pd-items" style="display:flex;flex-direction:column;gap:10px"></div>' +
      '  <div><div class="appui-section-header">Recently filed</div><div class="pd-hist" id="pd-hist"></div></div>' +
      '  <div><div class="appui-section-header">Folder directory <span class="pd-muted">- the AI routes by these ' +
      'descriptions, level by level</span></div>' +
      '    <div class="pd-bar" style="margin:6px 0"><button class="appui-btn pd-btn2" id="pd-sync">Sync from Drive</button>' +
      '      <button class="appui-btn pd-btn2" id="pd-describe">AI-describe empty folders</button>' +
      '      <input id="pd-newpath" placeholder="new folder path, e.g. 부동산서류/2020봉천" style="flex:1;min-width:200px">' +
      '      <button class="appui-btn" id="pd-add">Add</button><span class="pd-muted" id="pd-dirstate"></span></div>' +
      '    <div id="pd-dir" class="pd-dir"></div></div>' +
      '  <datalist id="pd-folders"></datalist>' +
      "</div>";
    ["root", "auth", "auto", "hint", "all", "drop", "file", "items", "hist", "folders", "sync", "describe", "newpath",
     "add", "dirstate", "dir", "detail"].forEach(function (k) {
      el[k] = host.querySelector("#pd-" + k);
    });
    el.drop.addEventListener("click", function (e) { if (e.target !== el.file) el.file.click(); });
    el.file.addEventListener("change", function () { addFiles(el.file.files); el.file.value = ""; });
    if (window.AppUIDnD && window.AppUIDnD.onExternalDrop) {
      window.AppUIDnD.onExternalDrop(el.drop, function (files) { addFiles(files); });
    } else {
      el.drop.addEventListener("dragover", function (e) { e.preventDefault(); });
      el.drop.addEventListener("drop", function (e) { e.preventDefault(); addFiles(e.dataTransfer.files); });
    }
    el.auto.addEventListener("change", function () { S.auto = el.auto.checked; });
    el.sync.addEventListener("click", function () { dirSync({}); });
    el.describe.addEventListener("click", function () { dirSync({ describe: true, push: true }); });
    el.add.addEventListener("click", function () {
      var p = el.newpath.value.trim();
      if (!p) return;
      folderSet(p, "").then(function () { el.newpath.value = ""; });
    });
    el.all.addEventListener("click", function () {
      S.items.filter(function (it) { return it.state === "ready"; }).reduce(function (p, it) {
        return p.then(function () { return upload(it); });
      }, Promise.resolve());
    });
  }

  function loadStatus() {
    return api("status", {}).then(function (j) {
      if (j.drive_root && j.drive_root !== S.root && S.tree) {   // a configured root other than the default
        S.root = j.drive_root; if (S.leftEl) mountTree(S.leftEl);
      }
      S.root = j.drive_root || "Documents";
      el.root.textContent = "My Drive / " + S.root + (j.root_exists === false ? " (created on first upload)" : "");
      var g = j.gdrive || {};
      var ok = !j.drive_error && g.ok !== false;
      el.auth.className = "appui-badge " + (ok ? "" : "error");
      el.auth.innerHTML = ok ? "Drive connected"
        : 'Drive not ready: ' + esc(j.drive_error || err(g)) + ' - <a href="/apps/file/gdrive/" target="_blank">set up Google Drive</a>';
      (j.staged || []).forEach(function (s) {        // files staged earlier but not uploaded
        if (!S.items.some(function (it) { return it.path === s.path; })) {
          var it = newItem(s.name, s.size); it.path = s.path; it.state = "staged"; draw(it);
          if (S.auto) analyze(it); else ready(it);
        }
      });
    }).catch(function (e) { el.auth.className = "appui-badge error"; el.auth.textContent = "status failed: " + e.message; });
  }

  function loadDirectory() {
    return api("folders", {}).then(function (j) {
      var rows = j.folders || [];
      el.dirstate.textContent = rows.length + " folders" + (j.synced ? " · synced " +
        new Date(j.synced * 1000).toLocaleString() : " · never synced with Drive") +
        (j.sync_error ? " · sync failed: " + j.sync_error : "");
      el.dir.innerHTML = rows.length ? rows.map(function (r, i) {
        var depth = r.path.split("/").length - 1, leaf = r.path.split("/").pop();
        return '<div class="pd-drow" style="padding-left:' + (depth * 18) + 'px" title="' + esc(r.path) + '">' +
          '<span class="pd-dname">📁 ' + esc(leaf) + (r.on_drive === false ? ' <span class="appui-badge warning">not on Drive</span>' : "") +
          (r.source === "ai" ? ' <span class="appui-badge muted">AI draft</span>' : "") + "</span>" +
          '<input class="pd-ddesc" data-i="' + i + '" value="' + esc(r.description || "") + '" placeholder="what belongs here…">' +
          '<input class="pd-dkw" data-i="' + i + '" value="' + esc((r.keywords || []).join(", ")) + '" placeholder="keywords"' +
          (r.learned && r.learned.length ? ' title="learned from filed documents: ' + esc(r.learned.join(", ")) + '"' : "") + ">" +
          '<button class="appui-btn pd-btn2 pd-dsave" data-i="' + i + '">Save</button></div>';
      }).join("") : '<div class="appui-empty pd-muted">No folders yet - Sync from Drive, or add one.</div>';
      el.dir.querySelectorAll(".pd-dsave").forEach(function (b) {
        b.onclick = function () {
          var i = +b.getAttribute("data-i"), row = b.parentNode;
          folderSet(rows[i].path, row.querySelector(".pd-ddesc").value, row.querySelector(".pd-dkw").value);
        };
      });
      S.folders = rows.map(function (r) { return r.path; });
      el.folders.innerHTML = S.folders.map(function (f) { return '<option value="' + esc(f) + '">'; }).join("");
    });
  }

  function folderSet(path, desc, kw) {
    var args = { path: path, description: desc, confirm: true };
    if (kw != null) args.keywords = kw.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    return api("folder_set", args, true).then(function (j) {
      if (!j.ok) throw new Error(err(j));
      toast("success", "Saved " + j.path + (j.drive && j.drive !== true ? " (" + j.drive + ")" : ""));
      return loadDirectory();
    }).catch(function (e) { toast("error", e.message); });
  }

  function dirSync(opts) {
    el.dirstate.textContent = opts.describe ? "AI is describing folders…" : "syncing…";
    return api("folders_sync", Object.assign({ confirm: true }, opts), true).then(function (j) {
      var msg = j.pull ? (j.pull.drive_folders + " Drive folders, " + j.pull.added + " new") : (j.pull_error || "");
      if (j.describe) msg += " · described " + j.describe.described;
      toast(j.ok ? "success" : "error", msg || err(j));
      return loadDirectory();
    }).catch(function (e) { toast("error", e.message); loadDirectory(); });
  }

  function loadHistory() {
    return api("history", { limit: 15 }).then(function (j) {
      S.history = j.entries || [];
      el.hist.innerHTML = S.history.length ? S.history.map(function (h) {
        return "<div>" + esc((h.at || "").replace("T", " ").slice(0, 16)) + " &nbsp; " +
          (h.web_link ? '<a href="' + esc(h.web_link) + '" target="_blank">' + esc(h.drive_path) + "</a>" : esc(h.drive_path)) +
          (h.file_id ? ' <button class="appui-btn pd-btn2 pd-hc" data-id="' + esc(h.file_id) + '" title="comment on how this was filed">💬</button>' : "") +
          (h.summary ? '<div class="pd-muted">' + esc(h.summary) + "</div>" : "") + "</div>";
      }).join("") : '<div class="appui-empty pd-muted">Nothing filed yet.</div>';
      el.hist.querySelectorAll(".pd-hc").forEach(function (b) {
        b.onclick = function () {
          var row = b.parentNode, box = row.querySelector(".pd-hcbox");
          if (box) { box.remove(); return; }
          box = document.createElement("div"); box.className = "pd-hcbox pd-bar";
          box.innerHTML = '<input placeholder="what was wrong / the rule to follow" style="flex:1">' +
            '<input placeholder="right folder (optional)" list="pd-folders" style="flex:1">' +
            '<button class="appui-btn">Save lesson</button>';
          row.appendChild(box);
          box.querySelector("button").onclick = function () {
            var ins = box.querySelectorAll("input");
            if (!ins[0].value.trim()) return;
            api("feedback", { comment: ins[0].value.trim(), final_folder: ins[1].value.trim() || undefined,
                              file_id: b.getAttribute("data-id"), confirm: true }, true).then(function (j) {
              toast(j.ok ? "success" : "error", j.ok ? "Lesson saved - routing will follow it" : err(j));
              if (j.ok) box.remove();
            });
          };
        };
      });
    });
  }

  function newItem(name, bytes) {
    var it = { id: "i" + Math.random().toString(36).slice(2, 9), name: name, size: bytes, state: "staging",
               path: null, a: null, folder: "", fname: name, msg: "" };
    S.items.unshift(it);
    return it;
  }

  function addFiles(list) {
    Array.prototype.forEach.call(list || [], function (file) {
      var it = newItem(file.name, file.size);
      draw(it);
      fetch(STAGE + encodeURIComponent(file.name), { method: "PUT", credentials: "same-origin", body: file })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j.ok) throw new Error(err(j));
          it.path = j.path;
          if (S.auto) analyze(it); else ready(it);
        })
        .catch(function (e) { it.state = "error"; it.msg = "upload to server failed: " + e.message; draw(it); });
    });
  }

  function ready(it) { it.state = "ready"; draw(it); }

  function analyze(it) {
    it.state = "analyzing"; it.msg = ""; draw(it);
    return api("analyze", { path: it.path, hint: el.hint.value || undefined }).then(function (j) {
      if (j.ok) {
        it.a = j.analysis; it.folder = j.analysis.folder; it.fname = j.analysis.filename; it.extract = j.extract;
      } else {
        it.msg = "AI suggestion unavailable: " + err(j);
      }
      ready(it);
    }).catch(function (e) { it.msg = "analyze failed: " + e.message; ready(it); });
  }

  function upload(it) {
    var card = document.getElementById(it.id);
    if (card) {
      it.folder = card.querySelector(".pd-folder").value;
      it.fname = card.querySelector(".pd-fname").value;
      var c = card.querySelector(".pd-comment");
      it.comment = c ? c.value : "";
    }
    it.state = "uploading"; draw(it);
    return api("upload", { path: it.path, folder: it.folder, name: it.fname, auto: false, confirm: true,
                           analysis: it.a || undefined, comment: it.comment || undefined }, true)
      .then(function (j) {
        if (!j.ok) throw new Error(err(j));
        it.state = "done"; it.link = j.web_link; it.dest = j.drive_path; it.lesson = !!j.lesson; draw(it);
        toast("success", "Filed " + j.drive_path + (j.lesson ? " - your correction was kept as a lesson" : ""));
        if (S.tree && S.tree.refresh) S.tree.refresh();
        loadHistory();
        if (it.folder && S.folders.indexOf(it.folder) < 0) { S.folders.push(it.folder); loadStatus(); }
      })
      .catch(function (e) { it.state = "ready"; it.msg = "upload failed: " + e.message; draw(it); });
  }

  function discard(it) {
    S.items = S.items.filter(function (x) { return x !== it; });
    var c = document.getElementById(it.id); if (c) c.remove();
    if (it.path && it.state !== "done") api("discard", { path: it.path, confirm: true }, true);
  }

  function draw(it) {
    var c = document.getElementById(it.id);
    if (!c) {
      c = document.createElement("div"); c.className = "pd-card"; c.id = it.id;
      el.items.insertBefore(c, el.items.firstChild);
    }
    var a = it.a || {};
    var badge = { staging: "sending…", staged: "staged", analyzing: "AI reading…", ready: "ready",
                  uploading: "uploading…", done: "filed", error: "error" }[it.state];
    var h = '<div class="pd-head"><span class="pd-name">' + esc(it.name) + '</span><span class="pd-muted">' +
      size(it.size) + '</span><span class="appui-badge ' + (it.state === "error" ? "error" : it.state === "done" ? "" : "muted") +
      '">' + badge + "</span></div>";
    if (it.state === "done") {
      h += '<div class="pd-sum">→ ' + (it.link ? '<a href="' + esc(it.link) + '" target="_blank">' + esc(it.dest) + "</a>" : esc(it.dest)) + "</div>";
    } else if (it.state === "ready" || it.state === "uploading") {
      h += '<div class="pd-grid"><span>Folder</span><span style="display:flex;gap:6px;align-items:center">' +
        '<span class="pd-muted">' + esc(S.root) + " /</span>" +
        '<input class="pd-folder" list="pd-folders" value="' + esc(it.folder) + '" placeholder="(directly in ' + esc(S.root) + ')">' +
        (a.new_folder && it.folder ? '<span class="appui-badge warning">new</span>' : "") + "</span>" +
        '<span>File name</span><input class="pd-fname" value="' + esc(it.fname) + '"></div>';
      if (a.summary) {
        h += '<div class="pd-sum">' + esc(a.summary) + "</div>";
        var meta = [a.doc_type, a.date].filter(Boolean).join(" · ");
        if (a.route && a.route.length > 1) meta += " · routed " + a.route.join(" → ");
        h += '<div class="pd-muted">' + esc(meta) + " " + (a.tags || []).map(function (t) {
          return '<span class="appui-badge muted pd-tag">#' + esc(t) + "</span>"; }).join("") +
          (it.extract && it.extract.method ? " · text via " + esc(it.extract.method) : "") + "</div>";
      }
      if (it.a) {
        h += '<div class="pd-grid"><span>💬 Comment</span><input class="pd-comment" value="' + esc(it.comment || "") +
          '" placeholder="tell the AI what was wrong - e.g. 원천징수영수증 goes to Certification_Gov/원징 (kept as a lesson)"></div>';
      }
      h += '<div class="pd-acts"><button class="appui-btn pd-btn2 pd-redo">Re-suggest</button>' +
        '<button class="appui-btn pd-btn2 pd-drop-it">Discard</button>' +
        '<button class="appui-btn pd-go"' + (it.state === "uploading" ? " disabled" : "") + ">Upload to Drive</button></div>";
    } else if (it.state === "error") {
      h += '<div class="pd-acts"><button class="appui-btn pd-btn2 pd-drop-it">Remove</button></div>';
    }
    if (it.msg) h += '<div class="pd-muted" style="color:var(--color-warning)">' + esc(it.msg) + "</div>";
    c.innerHTML = h;
    var b;
    if ((b = c.querySelector(".pd-go"))) b.onclick = function () { upload(it); };
    if ((b = c.querySelector(".pd-redo"))) b.onclick = function () {
      var cm = c.querySelector(".pd-comment"), txt = cm ? cm.value.trim() : "";
      if (!txt) { analyze(it); return; }
      it.comment = "";
      api("feedback", { comment: txt, suggested_folder: it.folder, doc_type: (it.a || {}).doc_type, confirm: true }, true)
        .then(function () { toast("info", "Lesson saved - asking again"); analyze(it); });
    };
    if ((b = c.querySelector(".pd-drop-it"))) b.onclick = function () { discard(it); };
  }

  // ---- left sidebar: the Drive documents folder as a file tree (AppUIFileExplorer over documents.browse) ----
  function driveBackend() {
    var meta = {};
    function rel(p) {                       // tolerate a root-prefixed tree path
      p = String(p || "");
      while (p && !(p in meta)) { var i = p.indexOf("/"); p = i < 0 ? "" : p.slice(i + 1); }
      return p;
    }
    return {
      __id: "pd-drive-documents",
      caps: { rename: false, mkdir: false, upload: false, multiUser: false },
      meta: meta, rel: rel,
      roots: function () {
        return Promise.resolve([{ name: "My Drive / " + S.root, path: "", icon: "☁️", writable: false }]);
      },
      list: function (path) {
        var r = rel(path);
        return api("browse", { folder: r }).then(function (j) {
          if (!j.ok) throw new Error(err(j));
          j.entries.forEach(function (e) { meta[e.path] = e; });
          return { entries: j.entries.map(function (e) {
            return { name: e.name, type: e.type, path: e.path, id: e.id };
          }) };
        });
      },
      read: function () { return Promise.resolve({ content: "", encoding: "text" }); },
      fileMeta: function (node) {
        var e = meta[rel(node && (node.path || (node.data && node.data.file && node.data.file.path)))] || {};
        return Promise.resolve({ size: e.size, created: e.modified, content_type: e.mime, id: e.id });
      },
    };
  }

  function mountTree(el) {
    S.be = driveBackend();
    el.innerHTML = '<div id="pd-tree" class="pd-tree"></div>';
    var host = el.querySelector("#pd-tree");
    AppUIAssets.load("tree", "contextMenu", "fileExplorer").then(function () {
      S.tree = AppUIFileExplorer.create({
        container: host,
        roots: [{ name: "My Drive / " + S.root, path: "", icon: "☁️", writable: false, expanded: true, backend: S.be }],
        storageKey: "pd-drive-documents-tree",
        routeKey: null, routeId: "pd_drive_documents", headerTitle: "",
        tree: { order: "folders-first" },
        onSelect: function (file) { showDetail(S.be.meta[S.be.rel(file.path)]); },
        onFolderSelect: function (node) { showDetail(S.be.meta[S.be.rel(node.path)]); },
        decorateRow: function (node, rowEl) {
          var e = S.be.meta[S.be.rel(node.path)];
          if (e && e.description) rowEl.title = e.description;
        },
        onNotice: function (msg, type) { if (type === "warn" || type === "error") toast("error", msg); },
      });
    }).catch(function (e) { host.innerHTML = '<div class="pd-muted">tree unavailable: ' + esc(e.message) + "</div>"; });
  }

  function showDetail(e) {
    if (!e || !el.detail) return;
    var h = '<div class="pd-head"><span class="pd-name">' + (e.type === "dir" ? "📂 " : "📄 ") + esc(S.root + "/" + e.path) +
      '</span><button class="appui-btn pd-btn2" id="pd-dclose">✕</button></div>';
    if (e.type === "dir") {
      h += '<div class="pd-grid"><span>Description</span><input id="pd-ddesc1" value="' + esc(e.description || "") +
        '" placeholder="what belongs here - the AI routes by this"><span>Keywords</span><input id="pd-dkw1" value="' +
        esc((e.keywords || []).join(", ")) + '"></div><div class="pd-acts">' +
        (e.web_link ? '<a class="appui-btn pd-btn2" href="' + esc(e.web_link) + '" target="_blank">Open in Drive</a>' : "") +
        '<button class="appui-btn pd-btn2" id="pd-dtarget">Use as folder for ready documents</button>' +
        '<button class="appui-btn" id="pd-dsave1">Save description</button></div>';
    } else {
      h += '<div class="pd-muted">' + [e.size != null ? size(e.size) : "", (e.modified || "").replace("T", " ").slice(0, 16),
        e.mime || ""].filter(Boolean).map(esc).join(" · ") + "</div>" +
        (e.description ? '<div class="pd-sum">' + esc(e.description) + "</div>" : "") +
        '<div class="pd-acts">' + (e.web_link ? '<a class="appui-btn" href="' + esc(e.web_link) + '" target="_blank">Open in Drive</a>' : "") + "</div>";
    }
    el.detail.innerHTML = h;
    el.detail.style.display = "";
    el.detail.querySelector("#pd-dclose").onclick = function () { el.detail.style.display = "none"; };
    var b = el.detail.querySelector("#pd-dsave1");
    if (b) b.onclick = function () {
      folderSet(e.path, el.detail.querySelector("#pd-ddesc1").value, el.detail.querySelector("#pd-dkw1").value)
        .then(function () { e.description = el.detail.querySelector("#pd-ddesc1").value; });
    };
    b = el.detail.querySelector("#pd-dtarget");
    if (b) b.onclick = function () {
      var n = 0;
      S.items.forEach(function (it) { if (it.state === "ready") { it.folder = e.path; it.a = it.a || {}; it.a.new_folder = false; draw(it); n++; } });
      toast("info", n ? n + " document(s) now go to " + e.path : "no ready documents on the page");
    };
  }

  function mountAssistant() {
    if (window.AppUIHostHooks && window.AppUIHostHooks.register) {
      window.AppUIHostHooks.register("documents.assistant", {
        context: function () {
          var lines = ["Drive documents folder: My Drive/" + S.root,
                       "Existing subfolders: " + (S.folders.join(", ") || "(none)")];
          S.items.forEach(function (it) {
            lines.push("Staged on this page: " + it.name + " [" + it.state + "]" + (it.path ? " path=" + it.path : "") +
              (it.a ? " suggested=" + S.root + "/" + it.folder + "/" + it.fname + " summary=" + (it.a.summary || "") : ""));
          });
          return lines.join("\n");
        },
      });
    }
    if (window.AppUIAssets && window.AppUIAssets.load) {
      window.AppUIAssets.load("feedback", "aiSidebar").then(function () {
        if (window.AppUIPanelApp && window.AppUIPanelApp.mountDeclaredSidebars) {
          return window.AppUIPanelApp.mountDeclaredSidebars({ appId: APP });
        }
      }).catch(function () {});
    }
  }

  window.AppUIReady.then(function () {
    var host = null;
    AppUI.createApp({
      id: "personal-documents",
      title: "Documents",
      leftSidebar: { width: 320, render: function (node) { S.leftEl = node; } },
      content: { render: function (node) { host = node; render(node); } },
    });
    (function wire() {
      if (!host) { setTimeout(wire, 20); return; }
      if (S.leftEl) mountTree(S.leftEl);       // the tree does not wait for the Drive status
      loadStatus();
      loadHistory();
      loadDirectory();
      mountAssistant();
    })();
  });
})();
