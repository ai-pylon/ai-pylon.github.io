// Teams exports feature. Shared state and cross-feature actions are page-owned.
import { localTs, tzOffset, callOp, download } from './helpers.js';
import { createExportFolders, normFolder, workspaceList } from './export-folders.js';

export function createExports({state, actions}) {
  // Dump all: walk the conversation back to its FIRST message into the saved copy (a background job - a long chat
  // takes minutes; a stopped run resumes where it left off), then download the whole history as one Markdown file.
  async function dumpAll() {
    if (!state.curConv) { state.app.setStatus("Pick a conversation first."); return; }
    if (state.dumping) { state.app.setStatus("A dump is already running."); return; }
    var conv = state.curConv, t0 = Date.now();
    state.dumping = true;
    state.app.setStatus("Dump all: fetching the whole history...");
    var args = { conversation_id: conv.id, topic: conv.topic || "", max_pages: 5000 };
    var r;
    try {
      r = (window.AppUIApi && AppUIApi.runJob)
        ? await AppUIApi.runJob("office/teams", "dump_all", args, { timeout: 7200, label: "Teams dump all", onProgress: function (p) {
            state.app.setStatus("Dump all: " + ((p && p.detail) || "working") + " - " + Math.round((Date.now() - t0) / 1000) + " s"); } })
        : await callOp("dump_all", args);
    } finally { state.dumping = false; }
    if (!r || !r.ok) { state.app.setStatus("Dump all failed: " + ((r && (r.error || r.stopped)) || "?")); return; }
    var span = localTs(r.first_ts).slice(0, 10) + " .. " + localTs(r.last_ts).slice(0, 10);
    if (!r.complete) {
      state.app.setStatus("Dump all stopped at " + r.count + " messages (" + span + ") - " + (r.stopped || "not at the first message yet") + ". Run Dump all again to continue.");
      return;
    }
    if (state.curConv && state.curConv.id === conv.id && actions && actions.loadMsgs) actions.loadMsgs();
    var e = await callOp("export", { conversation_id: conv.id, topic: conv.topic, tz_offset_min: tzOffset() });
    if (!e || !e.ok) { state.app.setStatus("Dumped " + r.count + " messages, but the export failed: " + ((e && e.error) || "?")); return; }
    var name = ((conv.topic || conv.last_sender || "teams-conversation") + " " + span.replace(" .. ", "..") + " (all)").replace(/[^\w.\- ]+/g, "_").slice(0, 110).trim() + ".md";
    download(name, e.content || "", "text/markdown");
    state.app.setStatus("Dumped all " + r.count + " messages (" + span + ", " + r.pages + " page(s), +" + r.new + " new) -> " + name);
  }

  async function exportFile() {
    if (!state.curConv) { state.app.setStatus("Pick a conversation first."); return; }
    state.app.setStatus("Exporting…");
    var r = await callOp("export", { conversation_id: state.curConv.id, topic: state.curConv.topic, page_size: 50, tz_offset_min: tzOffset() });
    if (!r || !r.ok) { state.app.setStatus("Export failed: " + ((r && r.error) || "?")); return; }
    download(r.filename || "teams.md", r.content || "", "text/markdown");
    state.app.setStatus("Downloaded " + (r.filename || "teams.md"));
  }

  // Time range of the currently-loaded messages → a filename suffix like
  // " 2026-11-02..11-04". Uses loaded msgs (ascending), falls back to the
  // conversation's last-message date.
  function chatTimeRange() {
    var ts = (state.curMessages || []).map(function (m) { return localTs(m.ts).slice(0, 10); }).filter(Boolean);
    if (!ts.length) {
      var d = localTs(state.curConv && state.curConv.last_message_ts).slice(0, 10);
      return d ? (" " + d) : "";
    }
    var a = ts[0], b = ts[ts.length - 1];
    if (a === b) return " " + a;
    // compact end if same month/year: 2026-11-02..11-04
    var end = (b.slice(0, 7) === a.slice(0, 7)) ? b.slice(8) : (b.slice(0, 4) === a.slice(0, 4) ? b.slice(5) : b);
    return " " + a + ".." + end;
  }

  function defaultExportName() {
    var base = (state.curConv.topic || state.curConv.last_sender || "teams-conversation");
    return (base + chatTimeRange()).replace(/[^\w.\- ]+/g, "_").slice(0, 110).trim() + ".md";
  }

  function exportVfs(selectedOnly) {
    if (!state.curConv) { state.app.setStatus("Pick a conversation first."); return; }
    if (!(window.AppUIDialog && AppUIDialog.show)) { exportVfsPrompt(); return; }
    var selIds = selectedOnly === true
      ? Object.keys(state.selected).map(function (i) { return (state.curMessages[+i] || {}).id; }).filter(Boolean)
      : null;

    var safeName = defaultExportName();

    var body = document.createElement("div");
    body.className = "tm-exp";
    body.innerHTML =
      (selIds ? '<div class="tm-exp-sel">Exporting <b>' + selIds.length + '</b> selected message(s).</div>' : '') +
      '<div class="tm-exp-row"><label>Format</label>' +
        '<select id="exp-fmt"><option value="md">Markdown (.md)</option>' +
        '<option value="html">HTML (.html)</option><option value="json">JSON (.json)</option></select></div>' +
      '<div class="tm-exp-row"><label>Workspaces</label><div class="tm-exp-ws" id="exp-ws">loading…</div></div>' +
      '<div class="tm-exp-row"><label>Folder (or a vfs:// url)</label>' +
        '<div class="tm-exp-path"><input id="exp-path" spellcheck="false" placeholder="pick a workspace above, or type/browse a path"></div></div>' +
      '<div class="tm-exp-list" id="exp-list"></div>' +
      '<div class="tm-exp-row"><label>File name</label>' +
        '<input id="exp-name" spellcheck="false"></div>' +
      '<div class="tm-exp-dest" id="exp-dest"></div>' +
      '<label class="tm-exp-open"><input type="checkbox" id="exp-open" checked> Open in workspace after export</label>';

    var pathEl = body.querySelector("#exp-path");
    var nameEl = body.querySelector("#exp-name");
    var destEl = body.querySelector("#exp-dest");
    var fmtEl = body.querySelector("#exp-fmt");
    nameEl.value = safeName;

    function curExt() { return fmtEl.value === "html" ? ".html" : fmtEl.value === "json" ? ".json" : ".md"; }
    function retagName() {
      nameEl.value = nameEl.value.replace(/\.(md|markdown|txt|html|json)$/i, "") + curExt();
      updateDest();
    }
    fmtEl.addEventListener("change", retagName);

    function destPath() { return normFolder(pathEl.value) + "/" + (nameEl.value || "teams.md"); }
    function updateDest() { destEl.textContent = pathEl.value ? ("→ " + destPath()) : "(choose a workspace or folder)"; }

    createExportFolders({body, updateDest});
    nameEl.addEventListener("input", updateDest);
    updateDest();

    var overlay = AppUIDialog.show({
      title: "Export conversation to workspace", body: body, width: "560px",
      buttons: [
        { text: "Export here", primary: true, action: function () { doExport(); } },
        { text: "Cancel" },
      ],
    });

    async function doExport() {
      var folder = normFolder(pathEl.value);
      if (!folder) { state.app.setStatus("Pick a workspace or type a folder first."); return; }
      var ext = curExt();
      var fname = (nameEl.value || safeName).replace(/[\\/]+/g, "_");
      if (!/\.(md|markdown|txt|html|json)$/i.test(fname)) fname += ext;
      state.app.setStatus("Writing to " + folder + " …");
      var payload = { conversation_id: state.curConv.id, topic: state.curConv.topic,
        vfs_url: folder, filename: fname, format: fmtEl.value, page_size: 50, tz_offset_min: tzOffset() };
      if (selIds) payload.selected_ids = selIds;
      var r = await callOp("export", payload);
      try { if (overlay && AppUIDialog.close) AppUIDialog.close(overlay); } catch (e) {}
      if (!r || !r.ok) { state.app.setStatus("Export failed: " + ((r && r.error) || "?")); return; }
      state.app.setStatus("Wrote " + r.written);
      if (body.querySelector("#exp-open").checked)
        window.open("/apps/knowledge/workspace/?vfs=" + encodeURIComponent(folder + "/"), "_blank");
    }
  }

  // Fallback when AppUIDialog isn't present.
  async function exportVfsPrompt() {
    var j = await workspaceList();
    var dflt = (j && j.current) || (j && j.options && j.options[0] && j.options[0].path) || "";
    var dest = window.prompt("Export to which folder? (local path or vfs:// url)", dflt);
    if (!dest) return;
    var folder = normFolder(dest);
    state.app.setStatus("Writing to " + folder + " …");
    var r = await callOp("export", { conversation_id: state.curConv.id, topic: state.curConv.topic,
      vfs_url: folder, filename: defaultExportName(), page_size: 50, tz_offset_min: tzOffset() });
    if (!r || !r.ok) { state.app.setStatus("Export failed: " + ((r && r.error) || "?")); return; }
    state.app.setStatus("Wrote " + r.written);
    if (window.confirm("Wrote " + r.written + "\n\nOpen the workspace here?"))
      window.open("/apps/knowledge/workspace/?vfs=" + encodeURIComponent(folder + "/"), "_blank");
  }
  return { exportFile, exportVfs, dumpAll };
}
