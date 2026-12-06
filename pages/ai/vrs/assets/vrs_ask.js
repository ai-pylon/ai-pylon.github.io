/* ai/vrs - ONE ask, with progress: shared by the VRS page (vrs.js) and the VRS sidebar (vrs_sidebar.js).
 *
 *   VrsAsk.ask(collection, question, conversationId, onProgress) -> Promise<ask result>
 *   VrsAsk.liveText(collection, phase, partial, ms)              -> markdown shown while it works
 *   VrsAsk.stopButton() / VrsAsk.stopAll()                       -> stop running job-backed asks (ai/vrs ask_cancel)
 *
 * A collection whose provider declares capabilities.streaming runs as a job (ai/vrs ask_start / ask_status): the
 * provider reports a phase and the answer built so far, delivered to onProgress({phase, partial, elapsed_s}) about
 * twice a second until the final result. Any other provider is one blocking ask. The caller shows the live text and
 * replaces it with the final answer. Contract: apps/ai/vrs/VRS.md ("Progress and streaming").
 */
(function () {
  "use strict";
  var APP = "ai/vrs";
  function op(name, body) {
    return fetch("/v1/apps/" + APP + "/" + name, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function secs(ms) { return Math.max(0, Math.round(ms / 1000)) + " s"; }
  function streaming(c) { return !!((c && c.capabilities) || {}).streaming; }

  // Asks running as a job can be stopped (ai/vrs ask_cancel). A blocking (non-streaming) ask cannot, so it is not listed.
  var active = [], listeners = [];
  function changed() { listeners.forEach(function (fn) { try { fn(active.length); } catch (e) { /* listener */ } }); }
  function drop(h) { var i = active.indexOf(h); if (i >= 0) active.splice(i, 1); changed(); }
  function stopAll() { active.slice().forEach(function (h) { h.stop(); }); }
  function stoppable(fn) { listeners.push(fn); fn(active.length); }

  // Every ask runs as a job (ask_start / ask_status) so it can be stopped and shows what it waits for; a provider without
  // phases (Gemini, Glean) reports "Waiting for <service> (usually ~N s)" from ai/vrs. A host without ask_start: blocking ask.
  // a STRUCTURED request ({"vrs": uri, "request": {...}} - what the Form-a-request dialog puts in the composer): sent as
  // `request` to the collection it names (answered as is, no LLM); every other collection gets the request's
  // `question`, or - when it has none - a clear "not for this collection" instead of the JSON as a question
  function structuredOf(text) {
    var s = String(text || "").trim(), m = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(s);
    if (m) s = m[1];
    if (s.charAt(0) !== "{") return null;
    try { var v = JSON.parse(s); } catch (e) { return null; }
    return v && typeof v === "object" && v.request && typeof v.request === "object" && typeof (v.vrs || v.uri) === "string" ? v : null;
  }
  // onHandle(h) (optional) gets the ask's handle at once: h.stop() stops THIS ask (a Stop per row of a compare) - its
  // promise then resolves at once with {ok:false, cancelled:true}; the job is cancelled on the host.
  function ask(c, text, convoId, onProgress, onHandle) {
    var args = { uri: c.uri, question: text, conversation_id: convoId || null }, sr = structuredOf(text);
    if (sr) {
      if (((c && c.capabilities) || {}).structured && window.AppUIProviderUri.same(sr.vrs || sr.uri, c.uri)) { args.request = sr.request; args.conversation_id = null; }   // question stays the JSON text (ask_start needs one)
      else if (sr.request.question) args.question = String(sr.request.question);
      else return Promise.resolve({ ok: false, _error: "this collection does not take a structured request (it is for " + (sr.vrs || sr.uri) + ") - ask it in words" });
    }
    if (window.VrsAsk && window.VrsAsk.blocking) return op("ask", args);
    return jobAsk(ASK_JOB, args, onProgress, onHandle);
  }
  // the job-backed ask shared by Ask and Answer: start (a quick / cached result comes back inline), poll ask_status for the phase and the
  // growing partial text, Stop cancels the job. cfg = the op names: {start, cancel, direct (the blocking op when start is unknown)}
  var ASK_JOB = { start: "ask_start", cancel: "ask_cancel", direct: "ask" };
  var ANSWER_JOB = { start: "answer_start", cancel: "answer_cancel", direct: "answer" };
  function jobAsk(cfg, args, onProgress, onHandle) {
    var h = { job_id: null, stopped: false, end: null };
    h.stop = function () {
      if (h.stopped) return;
      h.stopped = true;
      if (h.job_id) op(cfg.cancel, { job_id: h.job_id, confirm: true });
      if (h.end) h.end({ ok: false, cancelled: true, _error: "Stopped." });
    };
    active.push(h); changed();
    if (onHandle) { try { onHandle(h); } catch (e) { /* caller hook */ } }
    return op(cfg.start, args).then(function (s) {
      if (!s.ok && /unknown op|not found|404/i.test(String(s._error || s.error || ""))) { drop(h); return op(cfg.direct, args); }
      if (!s.ok) { drop(h); return s; }
      if (h.stopped) { drop(h); if (s.job_id) op(cfg.cancel, { job_id: s.job_id, confirm: true }); return { ok: false, cancelled: true, _error: "Stopped." }; }
      // a quick (saved) answer comes back from ask_start itself - no job, no polling
      if (s.done) { drop(h); return s.state === "done" && s.result ? s.result : { ok: false, _error: s.error || "the ask failed" }; }
      h.job_id = s.job_id;
      return new Promise(function (resolve) {
        var over = false;
        function end(v) { if (over) return; over = true; drop(h); resolve(v); }
        h.end = end;
        var acc = "";     // the partial answer so far; the server sends only what grew (since / tail)
        var phase = "";   // the phase shown: the server long-polls (wait_s) until it or the answer changes
        (function poll() {
          var q = { job_id: s.job_id, wait_s: 8, phase: phase };
          if (acc) { q.since = acc.length; q.tail = acc.slice(-32); }
          op("ask_status", q).then(function (r) {
            if (over) return;
            if (r.ok && typeof r.phase === "string") phase = r.phase;
            if (r.ok && typeof r.partial_delta === "string") acc += r.partial_delta;
            else if (r.ok && typeof r.partial === "string") acc = r.partial;
            if (r.ok) r.partial = acc || r.partial;
            if (h.stopped && (r.state === "running" || r.state === "queued" || r.state === "cancelled" || !r.ok))
              return end({ ok: false, cancelled: true, _error: "Stopped." });
            if (!r.ok) return end(r);
            // a long-polling server (r.waited) answered when something changed: ask again at once; an older one: every 500 ms
            if (r.state === "running" || r.state === "queued") { if (onProgress) onProgress(r); return setTimeout(poll, r.waited ? 0 : 500); }
            end(r.state === "done" && r.result ? r.result : { ok: false, cancelled: r.state === "cancelled", _error: r.error || ("the ask " + r.state) });
          });
        })();
      });
    });
  }

  // A "Stop" button that is visible only while a job-backed ask is running; the caller places it.
  function stopButton() {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = "\u25a0 Stop"; b.title = "Stop the running ask"; b.hidden = true;
    b.style.cssText = "margin:4px 8px;padding:2px 10px;cursor:pointer";
    b.addEventListener("click", stopAll);
    stoppable(function (n) { b.hidden = n === 0; });
    return b;
  }

  function liveText(c, phase, partial, ms) {
    return "_" + (phase ? phase : "Asking " + (c.title || c.uri)) + " \u00b7 " + secs(ms) + "_" + (partial ? "\n\n" + partial : "");
  }

  // what an answer was built from (provider data_version: index commit, code version, when) as one short line, or ""
  function builtFrom(r) {
    var v = (r && r.data_version) || null;
    if (!v) return "";
    var links = (r && r.data_version_links) || {};
    // a part the provider gave a page for (data_version_links: the index file, the repo folder ...) is a link to it
    var parts = Object.keys(v).map(function (k) {
      var label = k.replace(/_/g, " ") + " " + String(v[k]).replace(/[\[\]]/g, "");
      var u = links[k];
      return (typeof u === "string" && /^(\/|https?:)/.test(u)) ? "[" + label + "](" + u.replace(/\)/g, "%29") + ")" : label;
    });
    return parts.length ? "Built from: " + parts.join(" \u00b7 ") : "";
  }

  // A STRUCTURED answer carries its result as data too (r.table = {columns: [{id, label}], rows: [{id: value}], total, title}):
  // tableLink(r) returns a markdown link that opens it in a dialog as an AppUIDataTable (sort, filter, find, CSV / XLSX
  // export), or "" when the answer has none. Tables are kept for this page only (a saved chat keeps the markdown answer).
  var tables = {}, from = {}, tableSeq = 0, pageId = Date.now().toString(36);   // ids unique per page load: a saved chat's old link never opens a new table
  function tableLink(r) {
    var t = r && r.table;
    if (!t || !t.columns || !t.rows || !t.rows.length) return "";
    var id = pageId + "-" + (++tableSeq);
    tables[id] = t;
    from[id] = { uri: r.uri || null, request: r.request || null };
    return "[\u25a6 Open as a table (" + t.rows.length + (t.total > t.rows.length ? " of " + t.total : "") + " rows) \u00b7 CSV / XLSX](#vrs-table-" + id + ")";
  }
  function loadTable() {
    if (window.AppUIDataTable) return Promise.resolve();
    var B = window.APPUI_BUNDLES = window.APPUI_BUNDLES || {};
    if (!B.dataTable) B.dataTable = "/appui/bundle/dataTable.js";
    return window.AppUIAssets ? AppUIAssets.load("dataTable") : Promise.reject(new Error("AppUIAssets missing"));
  }
  function fileName(t) { return String(t.title || "vrs-answer").replace(/[^\w.-]+/g, "_").slice(0, 80) || "vrs-answer"; }
  function openTable(id) {
    var t = tables[id];
    if (!window.AppUIDialog) return;
    if (!t) { AppUIDialog.show({ title: "Table", body: "<p>This table is no longer kept on the page (a saved chat keeps only the answer) - ask again to get it.</p>", buttons: [{ text: "Close" }] }); return; }
    loadTable().then(function () {
      var box = document.createElement("div"), grid = document.createElement("div"), table = null;
      box.style.cssText = "display:flex;flex-direction:column;gap:8px;min-height:60vh";
      grid.className = "vrs-table"; grid.style.cssText = "flex:1;min-height:0;overflow:auto";
      box.appendChild(grid);
      var cols = t.columns.map(function (c) {
        var col = { id: c.id, label: c.label || c.id, sortable: true, filterable: true };
        if (c.id === "url") { col.render = function (row) { var a = document.createElement("a"); a.href = row.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "open"; return a; };
          col.exportLink = function (row) { return row.url; }; }
        return col;
      });
      AppUIDialog.show({ title: (t.title || "Answer") + " \u00b7 " + t.rows.length + " rows", body: box, width: "min(1200px, 92vw)",
        buttons: [{ text: "Export CSV", action: function () { table.exportCsv({ filename: fileName(t) }); return false; } },
                  { text: "Export XLSX", action: function () { table.exportXlsx({ filename: fileName(t), sheetName: "Answer" }); return false; } },
                  { text: "\u2913 Save to workspace (CSV)", action: function () { saveToWorkspace("csv"); return false; } },
                  { text: "XLSX", action: function () { saveToWorkspace("xlsx"); return false; } },
                  { text: "Close" }] });
      var note = document.createElement("div");
      note.className = "vrs-table-saved"; note.setAttribute("role", "status"); note.style.cssText = "font-size:11px;color:var(--text-muted);min-height:1.2em";
      box.insertBefore(note, grid);
      // the rows as shown (sorted / filtered) as a file in the active workspace's Exports folder (ai/vrs.save_table)
      function saveToWorkspace(fmt) {
        note.textContent = "saving " + fmt.toUpperCase() + " to the workspace\u2026";
        var made = fmt === "csv" ? table.exportCsv({ filename: fileName(t), download: false }) : table.exportXlsx({ filename: fileName(t), sheetName: "Answer", download: false });
        var reader = new FileReader();
        reader.onload = function () {
          var b64 = String(reader.result || "").replace(/^data:[^,]*,/, "");
          var src = from[id] || {};
          fetch("/v1/apps/ai/vrs/save_table", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
            body: JSON.stringify({ format: fmt, content_b64: b64, title: t.title || "answer", uri: src.uri, request: src.request, rows: made.rows, confirm: true }) })
            .then(function (x) { return x.json(); })
            .then(function (res) {
              note.textContent = res && res.ok ? "\u2713 saved " + made.rows + " rows as Exports/" + res.name + " in the workspace" : "\u2717 not saved: " + ((res && (res._error || res.error)) || "failed");
            }, function (e) { note.textContent = "\u2717 not saved: " + e; });
        };
        reader.readAsDataURL(made.blob);
      }
      table = AppUIDataTable.create({ container: grid, columns: cols, items: t.rows, maxRows: t.rows.length, stickyHeader: true,
        empty: "No rows" });
    }, function (e) { AppUIDialog.show({ title: "Table", body: "<p>The table component failed to load: " + String(e && e.message || e) + "</p>", buttons: [{ text: "Close" }] }); });
  }
  document.addEventListener("click", function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a[href^="#vrs-table-"]');
    if (!a) return;
    ev.preventDefault();
    openTable((a.getAttribute("href") || "").slice("#vrs-table-".length));
  });

  // ---- SEARCH (no LLM): the provider's OWN search (ai/vrs.search -> its manifest search_op), one call per collection, hits merged ----
  // A hit is {title, snippet?, source_id?, uri?, url?, score?, status?, collection?}. The reply has the same shape as an ask
  // result ({ok, answer, table, showing}) so the shared retrieval chat shows it: a short markdown list + "Open as a table".
  function hitLink(h) { var u = h.url || h.uri || ""; return /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : ""; }
  function oneLine(s, n) { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "\u2026" : s; }
  function mdText(s) { return String(s == null ? "" : s).replace(/([\\`*_\[\]])/g, "\\$1"); }
  // "type:Solution Package, status:New; include:*.py" -> {type: ["Solution Package"], status: ["New"], include: ["*.py"]}: the Search filters line;
  // a provider takes the keys it knows (its request_schema / `filters` capability), others ignore them
  // Search / Answer texts in the page's language (vrs.uiLocale, or the browser's): English literals + a Korean table; {n} style params
  var KO = {
    "mode_search": "\uac80\uc0c9", "mode_ask": "\uc9c8\ubb38", "mode_answer": "\ub2f5\ubcc0",
    "mode_search_tip": "\uc81c\uacf5\uc790\uc758 \uc790\uccb4 \uac80\uc0c9: \uc21c\uc704\uac00 \ub9e4\uaca8\uc9c4 \uacb0\uacfc\uc640 \ub9c1\ud06c, LLM \uc5c6\uc74c",
    "mode_ask_tip": "\uc81c\uacf5\uc790\uc758 \uc790\uccb4 \ub2f5\ubcc0(\ucd9c\ucc98 \ud3ec\ud568)",
    "mode_answer_tip": "\uac80\uc0c9\ub41c \ubcf8\ubb38\uc73c\ub85c LLM\uc774 \ucd9c\ucc98\uac00 \ub2ec\ub9b0 \ub2f5\ubcc0\uc744 \uc791\uc131",
    "instructions": "\uc9c0\uce68", "filters_ph": "\ud544\ud130 \uc608: type:Solution Package; status:New; include:*.py",
    "hits_for": "\uac74 \uac80\uc0c9 \uacb0\uacfc", "provider_search_note": "\uc81c\uacf5\uc790 \uac80\uc0c9, LLM \uc5c6\uc74c",
    "nothing_found": "\ucc3e\uc740 \ud56d\ubaa9\uc774 \uc5c6\uc2b5\ub2c8\ub2e4.", "exact_match": "\uc815\ud655\ud788 \uc77c\uce58 - \ubcf8\ubb38\uc744 \uadf8\ub300\ub85c \uc778\uc6a9\ud588\uc73c\uba70 LLM\uc744 \uc0ac\uc6a9\ud558\uc9c0 \uc54a\uc558\uc2b5\ub2c8\ub2e4",
    "big_ask": "{n}\uac1c \ucee8\ub809\uc158\uc744 \uba3c\uc800 \ubaa8\ub450 \uc870\ud68c\ud55c \ub4a4 \ud558\ub098\uc758 \ub2f5\ubcc0\uc744 \uc791\uc131\ud569\ub2c8\ub2e4(\ub290\ub9bc, LLM \uc0ac\uc6a9). \uacc4\uc18d\ud560\uae4c\uc694?", "cancelled": "\ucde8\uc18c\ub428", "model": "\ubaa8\ub378",
    "unavailable": "\uc0ac\uc6a9\ud560 \uc218 \uc5c6\uc74c", "failed_first": "\uba3c\uc800 \uc2e4\ud328"
  };
  function uiLang() {
    try { var l = localStorage.getItem("vrs.uiLocale"); if (l) return l; } catch (e) { /* optional */ }
    return /^ko/i.test((typeof navigator !== "undefined" && navigator.language) || "") ? "ko" : "en";
  }
  function T(key, en) {
    if (window.VrsUx && window.VrsUx.t) { try { var v = window.VrsUx.t(key); if (v && v !== key) return v; } catch (e) { /* fall through */ } }
    return uiLang() === "ko" && KO[key] ? KO[key] : en;
  }
  var FKEY = "vrs.search.filters";
  function filtersOf(line) {
    var out = {};
    String(line || "").split(/;|\n/).forEach(function (part) {
      var m = /^\s*([A-Za-z_][\w-]*)\s*[:=]\s*(.+?)\s*$/.exec(part);
      if (!m) return;
      var vals = m[2].split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      if (m[1].toLowerCase() === "gitignore") out.gitignore = !/^(false|0|no)$/i.test(vals[0] || "");
      else if (vals.length) out[m[1]] = vals;
    });
    return out;
  }
  function filtersLine(v) {
    try { if (v === undefined) return localStorage.getItem(FKEY) || ""; v ? localStorage.setItem(FKEY, String(v).slice(0, 500)) : localStorage.removeItem(FKEY); } catch (e) { /* optional */ }
    return v === undefined ? "" : String(v || "");
  }
  function search(cs, text, opts) {
    cs = (cs || []).filter(Boolean);
    var flt = filtersOf(opts && opts.filters !== undefined ? opts.filters : filtersLine());
    var limit = (opts && opts.limit) || 100, shownMax = (opts && opts.show) || 15;
    return Promise.all(cs.map(function (c) {
      return op("search", Object.assign({ uri: c.uri, query: text, limit: limit }, Object.keys(flt).length ? { filters: flt } : {})).then(function (r) { return { c: c, r: r || {} }; });
    })).then(function (list) {
      var hits = [], notes = [];
      list.forEach(function (x) {
        var errs = x.r.errors || [];
        if (x.r.ok === false && !errs.length) errs = [{ error: x.r._error || x.r.error || "search failed" }];
        if (errs.length) notes.push((x.c.title || x.c.uri) + ": " + errs.map(function (e) { return e.error; }).join("; "));
        (x.r.hits || []).forEach(function (h, i) { hits.push({ h: h, c: x.c, rank: i }); });
      });
      if (list.length > 1) hits.sort(function (a, b) {      // best score first; hits without a score keep each provider's own order
        var sa = typeof a.h.score === "number", sb = typeof b.h.score === "number";
        return sa !== sb ? (sa ? -1 : 1) : sa && sb && a.h.score !== b.h.score ? b.h.score - a.h.score : a.rank - b.rank;
      });
      if (!hits.length && notes.length && notes.length === list.length) return { ok: false, _error: notes.join("; ") };
      var head = "**" + hits.length + (uiLang() === "ko" ? T("hits_for", "") + "**" : " hit" + (hits.length === 1 ? "" : "s") + "** for") + " \u201c" + mdText(text) + "\u201d \u00b7 " + T("provider_search_note", "provider search, no LLM") +
        (cs.length > 1 ? " \u00b7 " + cs.length + " collections" : "");
      var lines = hits.slice(0, shownMax).map(function (x, i) {
        var h = x.h, link = hitLink(h), title = mdText(oneLine(h.title || h.source_id || "(untitled)", 140));
        return (i + 1) + ". **" + (link ? "[" + title + "](" + link.replace(/\)/g, "%29") + ")" : title) + "**" +
          (h.status ? " [" + mdText(h.status) + "]" : "") + (h.snippet ? " \u2014 " + mdText(oneLine(h.snippet, 200)) : "") +
          (cs.length > 1 ? " _(" + mdText(x.c.title || x.c.uri) + ")_" : "");
      });
      var answer = head + (lines.length ? "\n\n" + lines.join("\n") : "\n\n" + T("nothing_found", "Nothing found.")) +
        (hits.length > lines.length ? "\n\n_" + (hits.length - lines.length) + " more - open the table for every hit._" : "") +
        (list.some(function (x) { return (x.r.hits || []).length >= limit; }) ? "\n\n_A collection returned its first " + limit + " hits - narrow the query for others._" : "") +
        (notes.length ? "\n\n\u26a0 " + notes.map(mdText).join("\n\u26a0 ") : "");
      var table = hits.length ? { title: "Search: " + oneLine(text, 60),
        columns: [{ id: "title", label: "Title" }, { id: "collection", label: "Collection" }, { id: "status", label: "Status" },
                  { id: "score", label: "Score" }, { id: "snippet", label: "Snippet" }, { id: "source_id", label: "Id" }, { id: "url", label: "Link" }],
        rows: hits.slice(0, 1000).map(function (x) {
          return { title: x.h.title || "", collection: x.c.title || x.c.uri, status: x.h.status || "", score: typeof x.h.score === "number" ? x.h.score : null,
            snippet: oneLine(x.h.snippet, 1000), source_id: x.h.source_id == null ? "" : String(x.h.source_id), url: hitLink(x.h) };
        }), total: hits.length } : null;
      return { ok: true, answer: answer, citations: [], showing: hits.length, search: true, uri: cs.length === 1 ? cs[0].uri : null, table: table };
    });
  }

  // ---- ANSWER (LLM): the collections are asked, then ONE LLM pass writes a grounded, cited answer from the passages they returned
  // (ai/vrs.answer). `system` = the user's instructions (tone / format / focus), saved in this browser and sent with every answer.
  var INS_KEY = "vrs.answer.system", MODEL_KEY = "vrs.answer.model", BIG_ASK = 10;
  function answerModel(v) {                 // the per-user model for Answer (empty = the default backend's own model)
    try { if (v === undefined) return localStorage.getItem(MODEL_KEY) || ""; v ? localStorage.setItem(MODEL_KEY, String(v).trim().slice(0, 200)) : localStorage.removeItem(MODEL_KEY); } catch (e) { /* optional */ }
    return v === undefined ? "" : String(v || "");
  }
  var TURNS = {};            // collections key -> the chat's earlier [{q, a}] answers (in memory: a reload starts a new conversation)
  function instructions(v) {
    try { if (v === undefined) return localStorage.getItem(INS_KEY) || ""; v ? localStorage.setItem(INS_KEY, String(v).slice(0, 4000)) : localStorage.removeItem(INS_KEY); } catch (e) { /* optional */ }
    return v === undefined ? "" : String(v || "");
  }
  function answer(cs, text, opts, onProgress, onHandle) {
    cs = (cs || []).filter(Boolean); opts = opts || {};
    var args = { uris: cs.map(function (c) { return c.uri; }), question: text, titles: {} };
    var sys = opts.system !== undefined ? opts.system : instructions();
    cs.forEach(function (c) { if (c.title) args.titles[c.uri] = String(c.title).slice(0, 200); });   // the titles the page has: the server skips reading the collection lists
    if (sys && String(sys).trim()) args.system = String(sys);
    if (opts.language) args.language = opts.language;
    var mdl = opts.model !== undefined ? opts.model : answerModel();
    if (mdl && /^[A-Za-z0-9_.\/:+-]{1,200}$/.test(mdl)) args.model = mdl;
    // an Answer over many collections asks EVERY one first, then pays for one big prompt: say so before it starts
    if (cs.length >= BIG_ASK && !opts.confirmed && typeof window.confirm === "function" &&
        !window.confirm(T("big_ask", "This asks {n} collections first and then writes one answer from their passages (slow, uses the LLM). Continue?").replace("{n}", cs.length))) {
      return Promise.resolve({ ok: false, cancelled: true, _error: T("cancelled", "cancelled") });
    }
    if (cs.length === 1 && /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+$/.test(String(text).trim())) args.fast = true;   // the question IS an id: the quoted passage answers at once
    var tkey = args.uris.slice().sort().join("|"), turns = TURNS[tkey] = TURNS[tkey] || [];
    if (turns.length) args.history = turns.slice(-3);                      // a follow-up ("and SP2?") sees the chat's last answers
    var run = window.VrsAsk && window.VrsAsk.blocking ? op("answer", args) : jobAsk(ANSWER_JOB, args, onProgress, onHandle);
    return run.then(function (r) {
      if (!r || r.ok === false) return r && r.cancelled ? r : { ok: false, _error: (r && (r._error || r.error)) || "answer failed" };
      var body = String(r.answer || "").trim() || "(no answer)";
      if (r.fast) body += "\n\n_" + T("exact_match", "exact match - the passage is quoted as it is, no LLM was used") + "_";
      else if (r.llm === false) body = "\u26a0 The LLM is unavailable" + (r.llm_error ? " (" + oneLine(r.llm_error, 120) + ")" : "") + " - the retrieved passages instead:\n\n" + body;
      var foot = r.llm === false || r.fast ? "" : "\n\n_" + [r.model, runInfo(r), r.instructions ? "your instructions applied" : "", r.guidance ? "provider guidance applied" : ""].filter(Boolean).join(" \u00b7 ") + "_";
      if (r.llm !== false) { turns.push({ q: text, a: String(r.answer || "").slice(0, 1500) }); if (turns.length > 6) turns.shift(); }
      return { ok: true, answer: body + foot, citations: r.citations || [], answered: true, uri: cs.length === 1 ? cs[0].uri : null };
    });
  }

  // what an Answer cost, so a slow one explains itself: seconds, tokens, and a backend that failed before the one that wrote it
  function runInfo(r) {
    var t = r.timing || {}, u = r.usage || {}, parts = [];
    if (t.total_ms) parts.push((t.total_ms / 1000).toFixed(1) + " s");
    var tok = (u.prompt_tokens || 0) + (u.completion_tokens || 0);
    if (tok) parts.push(tok.toLocaleString() + " tokens");
    var failed = (t.attempts || []).filter(function (a) { return a.error; }).map(function (a) { return a.backend; });
    if (failed.length) parts.push(failed.join(", ") + " " + T("failed_first", "failed first"));
    return parts.join(" \u00b7 ");
  }

  window.VrsAsk = { structuredOf: structuredOf, ask: ask, search: search, answer: answer, instructions: instructions, model: answerModel, filtersOf: filtersOf, filters: filtersLine, t: T, builtFrom: builtFrom, tableLink: tableLink, openTable: openTable, stopAll: stopAll, stopButton: stopButton, active: function () { return active.length; }, liveText: liveText, secs: secs, streaming: streaming };
})();
