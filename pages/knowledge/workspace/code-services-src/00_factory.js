// code-services — lazy feature (WORKSPACE_IMPROVEMENTS_NEXT2 #7 code-split).
// The "Code & Trackers" dialog (codeServicePicker's body render: the service +
// path form, the FPT keyword-search panel, fetch/save/toggle, and the FPT
// formatted-view hook) was ~177 lines EAGER in src/43_source_services.js, parsed
// at page load even though it only runs when the user opens the Code & Trackers
// dialog. It now loads ON FIRST USE via AppUILazyFeature. The thin opener stays
// in src/43_source_services.js; the SYNC-RETURN program picker
// (_createFptProgramPicker) stays EAGER (its return object is used synchronously
// inside the dialog) and is INJECTED here.
//
// All closure helpers the body needs are INJECTED (the single-IIFE scope doesn't
// cross the module boundary): esc / status / jget / state / _dlgOpen /
// _workspaceReady / _codeIds / _codeSvc / _createFptProgramPicker / _mkMatcher /
// _fptItemUrl / _saveToWorkspace / _suggestName / _fptView. Build/check/precommit
// cover the artifact; bump the feature URL (code-services.js?v=N) when the output
// changes.
export function createCodeServices(deps) {
  var esc = deps.esc, status = deps.status, jget = deps.jget, state = deps.state,
      _dlgOpen = deps._dlgOpen, _workspaceReady = deps._workspaceReady,
      _codeIds = deps._codeIds, _codeSvc = deps._codeSvc,
      _createFptProgramPicker = deps._createFptProgramPicker, _mkMatcher = deps._mkMatcher,
      _fptItemUrl = deps._fptItemUrl, _saveToWorkspace = deps._saveToWorkspace,
      _suggestName = deps._suggestName, _fptView = deps._fptView;

  function open(preselect) {
    if (!_workspaceReady()) { status("workspace not available"); return; }
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    var programPicker = null;
    _dlgOpen({
      title: "Code & Trackers", width: 640,
      render: function (body) {
        var ids = _codeIds();
        var _localSso = !!(state.selfFs && state.selfFs.enabled) && !state.vfs;
        body.innerHTML =
          '<div class="ws-hint" style="margin-bottom:8px">' + (_localSso
            ? 'Query with your <b>local Windows session</b> (SSO via your signed-in Edge) — no personal-access-token, nothing stored.'
            : 'Query with your <b>connected AD login</b> (HTTP Basic / NTLM / Kerberos on the remote) — no personal-access-token, nothing stored.') + '</div>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Service</span>' +
          '<select id="code-svc" class="ai-input">' + ids.map(function (id) {
            return '<option value="' + esc(id) + '">' + esc((_codeSvc(id) || {}).label || id) + '</option>'; }).join("") + '</select></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Path</span>' +
          '<input id="code-path" class="ai-input" placeholder="' + esc((_codeSvc(ids[0]) || {}).placeholder || "") + '" value="' + esc((_codeSvc(ids[0]) || {}).example || "") + '"></label>' +
          // FPT keyword-search panel (shown only when service=fpt). Program is
          // required (FPT's full item set is too large to scan unscoped); the
          // select nests sub-programs under their parent.
          '<div id="fpt-search" style="display:none;border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;margin:0 0 8px">' +
            '<div style="font-size:12px;font-weight:600;margin-bottom:6px">🔎 Search FPT by keyword</div>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Program(s)</span>' +
            '<input id="fpt-prog-filter" class="ai-input" placeholder="type to filter programs…"></label>' +
            '<div id="fpt-prog-suggest" style="max-height:200px;overflow:auto;border:1px solid var(--border,#2a2c31);border-radius:5px;margin:3px 0"></div>' +
            '<div id="fpt-prog-selected" style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0"></div>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Keyword</span>' +
            '<input id="fpt-kw" class="ai-input" placeholder="e.g. RRP  (use | for OR: RRP|slice)"></label>' +
            '<button id="fpt-search-go" class="ai-btn ai-btn-primary" style="margin:4px 0 2px">Search</button>' +
            '<div id="fpt-search-stat" class="ws-hint" style="margin:4px 0"></div>' +
            '<div id="fpt-search-results" style="max-height:220px;overflow:auto;margin-top:4px"></div>' +
          '</div>' +
          '<button id="code-go" class="ai-btn ai-btn-primary" style="margin:4px 0 8px">Fetch</button>' +
          '<button id="code-save" class="ai-btn" style="margin:4px 0 8px 6px;display:none" title="Save the fetched content into the selected workspace folder">💾 Save to folder</button>' +
          '<button id="code-toggle" class="ai-btn" style="margin:4px 0 8px 6px;display:none" title="Toggle between the formatted view and the raw JSON">⇆ Raw</button>' +
          '<div id="code-stat" class="ws-hint" style="margin-bottom:6px"></div>' +
          '<div id="code-fmt" style="max-height:360px;overflow:auto;margin:0;display:none"></div>' +
          '<pre id="code-out" style="max-height:340px;overflow:auto;background:var(--bg-elevated,#1e1f22);border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;font:12px/1.5 monospace;white-space:pre-wrap;word-break:break-word;margin:0;display:none"></pre>';
        var svcEl = body.querySelector("#code-svc");
        var pathEl = body.querySelector("#code-path");
        var goBtn = body.querySelector("#code-go");
        var statEl = body.querySelector("#code-stat");
        var outEl = body.querySelector("#code-out");
        var fmtEl = body.querySelector("#code-fmt");
        var toggleBtn = body.querySelector("#code-toggle");
        var saveBtn = body.querySelector("#code-save");
        var fptSearch = body.querySelector("#fpt-search");
        var fptFilter = body.querySelector("#fpt-prog-filter");
        var fptSuggest = body.querySelector("#fpt-prog-suggest");
        var fptSelectedEl = body.querySelector("#fpt-prog-selected");
        var fptKw = body.querySelector("#fpt-kw");
        var fptGo = body.querySelector("#fpt-search-go");
        var fptStat = body.querySelector("#fpt-search-stat");
        var fptResults = body.querySelector("#fpt-search-results");
        programPicker = _createFptProgramPicker({
          fptFilter: fptFilter, fptSuggest: fptSuggest, fptSelectedEl: fptSelectedEl,
          esc: esc, _mkMatcher: _mkMatcher,
          loadPrograms: function () { return jget("/v1/ws/fpt/programs"); }
        });
        function _loadPrograms() { return programPicker.load(); }
        var lastPayload = "", lastExt = "json", lastJson = null;
        saveBtn.onclick = function () {
          _saveToWorkspace(_suggestName(svcEl.value, pathEl.value.trim(), lastExt, lastJson), lastPayload, statEl);
        };
        toggleBtn.onclick = function () {
          if (toggleBtn.dataset.mode === "fmt") {
            fmtEl.style.display = "none"; outEl.style.display = "block";
            toggleBtn.textContent = "⇆ Formatted"; toggleBtn.dataset.mode = "raw";
          } else {
            outEl.style.display = "none"; fmtEl.style.display = "block";
            toggleBtn.textContent = "⇆ Raw"; toggleBtn.dataset.mode = "fmt";
          }
        };
        svcEl.onchange = function () {
          var c = _codeSvc(svcEl.value) || {}; pathEl.placeholder = c.placeholder || ""; pathEl.value = c.example || "";
          saveBtn.style.display = "none"; toggleBtn.style.display = "none"; fmtEl.style.display = "none"; outEl.style.display = "none";
          // FPT: reveal the keyword-search panel + lazy-load the nested programs.
          if (svcEl.value === "fpt") { fptSearch.style.display = "block"; _loadPrograms(); }
          else { fptSearch.style.display = "none"; }
        };
        // Preselect a service (from the ⬇ Download-a-file picker) + sync the UI.
        if (preselect && _codeSvc(preselect)) {
          svcEl.value = preselect;
          try { svcEl.onchange(); } catch (e) {}
        }

        // Run a keyword search across the selected program(s) → clickable results.
        function _fptRunSearch() {
          var prog = programPicker.getSelected().map(function (p) { return String(p.id); }).join("-");
          var kw = fptKw.value.trim();
          if (!prog) { fptStat.style.color = "var(--color-danger,#ed4245)"; fptStat.textContent = "select at least one program"; return; }
          fptGo.disabled = true; fptStat.style.color = ""; fptStat.textContent = "searching…"; fptResults.innerHTML = "";
          jget("/v1/ws/fpt/search?program=" + encodeURIComponent(prog) + "&q=" + encodeURIComponent(kw)).then(function (r) {
            fptGo.disabled = false;
            var j = r.j || {};
            if (!j.ok) { fptStat.style.color = "var(--color-danger,#ed4245)"; fptStat.textContent = j.error || ("HTTP " + r.status); return; }
            fptStat.style.color = "var(--color-success,#43b581)";
            fptStat.textContent = "✓ " + j.count + " result" + (j.count === 1 ? "" : "s") + " in " + ((j.programs || []).join(", ") || "program(s)");
            var rows = (j.results || []).map(function (it) {
              return '<div class="fpt-hit" data-id="' + esc(String(it.id)) + '" ' +
                'style="padding:5px 7px;border:1px solid var(--border,#2a2c31);border-radius:5px;margin:3px 0;cursor:pointer;font-size:12px;display:flex;align-items:center;gap:6px" ' +
                'title="Open this item">' +
                '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                '<span style="color:var(--accent,#7aa2f7)">' + esc(it.mainReqIdentity || String(it.id)) + '</span> · ' +
                esc(it.itemName || "") +
                '<span style="color:var(--text-muted,#9aa0a6)"> · ' + esc(it.backlogItemType || "") + " · " + esc(it.kanbanStatus || "") + "</span></span>" +
                '<a class="fpt-open-ext" data-id="' + esc(String(it.id)) + '" href="#" title="Open in FPT (new tab)" ' +
                'style="color:var(--text-muted,#9aa0a6);text-decoration:none;font-size:11px;flex:none">↗ FPT</a></div>';
            }).join("");
            fptResults.innerHTML = rows || '<div class="ws-hint">no matches</div>';
            [].forEach.call(fptResults.querySelectorAll(".fpt-hit"), function (el) {
              el.onclick = function () { pathEl.value = el.getAttribute("data-id"); run(); };
            });
            [].forEach.call(fptResults.querySelectorAll(".fpt-open-ext"), function (a) {
              a.onclick = function (ev) {
                ev.preventDefault(); ev.stopPropagation();
                try { window.open(_fptItemUrl({ id: a.getAttribute("data-id") }), "_blank"); } catch (e) {}
              };
            });
          }).catch(function (e) { fptGo.disabled = false; fptStat.style.color = "var(--color-danger,#ed4245)"; fptStat.textContent = "failed: " + e.message; });
        }
        fptGo.onclick = _fptRunSearch;
        fptKw.addEventListener("keydown", function (e) { if (e.key === "Enter") _fptRunSearch(); });

        function run() {
          var svc = svcEl.value, path = pathEl.value.trim();
          if (!path) { statEl.textContent = "enter a path"; return; }
          goBtn.disabled = true; statEl.style.color = ""; statEl.textContent = _localSso ? "fetching via your local Edge session…" : "fetching on the remote with your AD login…"; outEl.style.display = "none";
          jget("/v1/ws/code/fetch?svc=" + encodeURIComponent(svc) + "&path=" + encodeURIComponent(path)).then(function (r) {
            goBtn.disabled = false;
            var j = r.j || {};
            if (!j.ok) {
              statEl.style.color = "var(--color-danger,#ed4245)";
              statEl.textContent = (j.error || ("HTTP " + r.status)) + (j.need_connect ? " — Connect to the remote first." : "");
              return;
            }
            statEl.style.color = "var(--color-success,#43b581)";
            statEl.textContent = "✓ HTTP " + (j.status || "200");
            var isJson = (j.json !== undefined && j.json !== null);
            lastPayload = isJson ? JSON.stringify(j.json, null, 2) : (j.text || "(empty)");
            lastExt = isJson ? "json" : "txt";
            lastJson = isJson ? j.json : null;
            outEl.textContent = lastPayload;
            // FORMATTED VIEW: for FPT (and any JSON object), render a readable
            // table view with the Item Hierarchy + key fields + estimate. Toggle
            // to raw JSON via ⇆. Non-JSON (text) stays raw-only.
            var canFormat = (svc === "fpt" && lastJson && typeof lastJson === "object");
            if (canFormat) {
              // #4: the FPT render group is lazy — await it, then render the
              // formatted view (fmtEl is already in the DOM; fill it on resolve).
              fmtEl.innerHTML = '<div class="ws-hint" style="padding:8px">Loading FPT view…</div>';
              _fptView().then(function (_f) {
                try { fmtEl.innerHTML = _f.renderFptItem(lastJson); } catch (e) { fmtEl.innerHTML = ""; }
                try { _f.wireFptHierButtons(fmtEl); } catch (e) {}
              }).catch(function () { fmtEl.innerHTML = ""; });
            }
            if (canFormat) {
              fmtEl.style.display = "block"; outEl.style.display = "none";
              toggleBtn.style.display = "inline-block"; toggleBtn.textContent = "⇆ Raw"; toggleBtn.dataset.mode = "fmt";
            } else {
              outEl.style.display = "block"; fmtEl.style.display = "none"; toggleBtn.style.display = "none";
            }
            saveBtn.style.display = "inline-block";
          }).catch(function (e) { goBtn.disabled = false; statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "failed: " + e.message; });
        }
        goBtn.onclick = run;
        pathEl.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
      },
      onClose: function () { if (programPicker) programPicker.destroy(); },
      actions: [{ label: "Close" }]
    });
  }

  return { open: open };
}
