  // Kind-specific source fields, URL/account hints and browser file buffers.
  function _createSourceFields({ body, fieldsEl, SOURCE_KINDS, connected, _credAlwaysConfirm, state, opts, presetOrigin, esc, jget, status }) {
        var fileData = { name: "", b64: "" };
        var folderFiles = [];   // [{rel, b64}] for a folder upload
        function renderFields() {
          var k = SOURCE_KINDS.filter(function (x) { return x.v === body.querySelector("#src-kind").value; })[0] || SOURCE_KINDS[0];
          // Show the kind's description so it's clear what to provide — in
          // particular, the fetch/path kinds (git/http/docstore/fpt/wiki/path/web)
          // reveal the ORIGIN field below, while upload/folder show a file picker.
          try { var _de = body.querySelector("#src-desc"); if (_de) _de.textContent = k.desc || ""; } catch (e) {}
          var html = "";
          if (k.folder) {
            // A folder picker: webkitdirectory makes the browser hand us every
            // file under the chosen folder, each with a webkitRelativePath that
            // preserves the subfolder structure.
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Folder</span>' +
                    '<input type="file" id="src-file" class="ai-input" webkitdirectory directory multiple></label>' +
                    '<div id="src-folder-info" class="ai-dialog-hint"></div>';
          } else if (k.upload) {
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">File</span><input type="file" id="src-file" class="ai-input"></label>';
          } else {
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">' + esc(k.originLabel || "Origin") + '</span>' +
                    '<input type="text" id="src-origin" class="ai-input" autocomplete="off" placeholder="' + esc(k.originPh || "") + '"></label>';
          }
          if (k.ref) html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Branch / ref (optional)</span><input type="text" id="src-ref" class="ai-input" autocomplete="off" placeholder="main"></label>';
          if (k.auth) html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Auth header (optional — overrides the resolved account, not stored)</span><input type="text" id="src-auth" class="ai-input" autocomplete="off" placeholder="Authorization: Bearer …"></label>';
          // ACCOUNT HINT (#3): for an origin-based fetch, show WHICH account will
          // authenticate it (auto-resolved by URL via /v1/ws/accounts/resolve) so
          // the user sees what's used before adding — populated on origin change.
          if (!k.upload && !k.folder) {
            html += '<div id="src-authinfo" class="ai-dialog-hint" style="font-size:11px;margin:-2px 0 8px;min-height:1.1em"></div>';
          }
          // The kind's credential field (`cred`, e.g. the document-store kind's). Shown when NOT connected (a guest
          // supplies user:password) OR when the 'always confirm credential' setting is ON — so a connected user
          // EXPLICITLY approves/overrides before their signed-in id/pw is sent, rather than it being reused
          // silently. Used IN MEMORY for the one fetch — never stored.
          if (k.cred && (!connected || _credAlwaysConfirm())) {
            var _ph = connected ? ((state.user || "user") + ":password") : "user:password";
            var _cl = (k.cred && k.cred.label) || ((k.label || k.v) + " credential");
            var _hint = connected
              ? "Your signed-in id/pw is reused by default — leave the username and type your password to confirm, or enter a different " + esc(_cl) + ". (Turn off in Settings ▸ Credentials.)"
              : "Tip: <b>Connect</b> (sign in) once and your id/pw is reused automatically.";
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">' + esc(_cl) + ' (user:password, not stored)</span>' +
                    '<input type="password" id="src-kind-cred" class="ai-input" placeholder="' + esc(_ph) + '" autocomplete="new-password"></label>' +
                    '<div class="ai-dialog-hint" style="font-size:11px">' + _hint + '</div>';
          }
          html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Name (optional)</span><input type="text" id="src-name" class="ai-input" autocomplete="off" placeholder="auto from origin"></label>';
          // Comment (optional): a free-text note the user attaches to this source
          // (why it was added / what it is). Stored on the source record in the
          // workspace manifest + surfaced in the Sources list and the memo view.
          html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Comment (optional)</span>' +
                  '<textarea id="src-comment" class="ai-input" rows="2" placeholder="a note about this source…" style="resize:vertical"></textarea></label>';
          // IMPORTED FROM: when this add was triggered from a link INSIDE a file
          // (right-click → Import current link), show the referring file's full
          // vfs path so the source records WHERE it came from. EDITABLE (you can
          // set/correct it, or enter a vfs path manually for a non-right-click
          // add). Stored on the record as `imported_from`. Always shown; prefilled
          // when a referrer was passed in.
          html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Imported from (optional)</span>' +
                  '<input type="text" id="src-imported-from" class="ai-input" autocomplete="off" ' +
                  'value="' + esc(String(opts.importedFrom || "")) + '" ' +
                  'placeholder="vfs://… path of the referring file" ' +
                  'title="' + esc(String(opts.importedFrom || "")) + '" ' +
                  'style="font-family:monospace;font-size:11px"></label>';
          // WIKI: choose the fetched form. "Wiki source" (default) saves the page's
          // MediaWiki markup as <stem>.wiki (the editable source of truth) PLUS the
          // wiki's own rendered HTML as its <stem>.htm twin and the images under
          // <stem>_files/ (a self-FS workspace; the twin is what the preview shows).
          // "Rendered HTML" saves only the rendered page as .html (+ its images).
          if (k.v === "wiki") {
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Fetch as</span>' +
                    '<select id="src-wiki-render" class="ai-input">' +
                      '<option value="wikitext" selected>Wiki source (.wiki) + rendered twin + images</option>' +
                      '<option value="html">Rendered HTML only (.html + images)</option>' +
                    '</select></label>' +
                    '<div class="ai-dialog-hint" style="font-size:11px">Text comes through your wiki bot password. Images need the managed browser signed in to the wiki (Credentials: Wiki login → Sign in).</div>';
          }
          // CONNECTOR — which tier performs a WEB fetch. Remote is RECOMMENDED
          // (the enrolled/imported session on the remote has all the auth). Local
          // uses your live Edge via the daemon (good when the remote lacks the
          // session, or for a quick signed-in page). Pod = unauthenticated/public.
          if (k.v === "http" || k.v === "webedge") {
            var _conn = (state.user && state.user !== "guest" && state.vfs);
            // Precedence: Local Edge FIRST (your signed-in browser session — works
            // for sites you're logged into, no remote needed) → Remote (full auth
            // on your host) → Pod (public web). Local is the DEFAULT.
            html += '<label class="ai-dialog-field"><span class="ai-dialog-label">Connector</span>' +
                    '<select id="src-connector" class="ai-input">' +
                      '<option value="local" selected>1 · Local Edge (your signed-in browser session)</option>' +
                      '<option value="remote"' + (_conn ? '' : ' disabled') + '>2 · Remote (full auth on your host)' + (_conn ? '' : ' — connect first') + '</option>' +
                      '<option value="pod">3 · Pod (public web / no auth)</option>' +
                    '</select></label>' +
                    '<div class="ai-dialog-hint" style="font-size:11px">Preferred order: <b>Local Edge</b> (fetches through your signed-in browser via the cookie daemon — works for sites you\'re logged into, no remote needed) → <b>Remote</b> (reuses the session on your host) → <b>Pod</b> (unauthenticated).</div>';
          }
          if (!fieldsEl) return;   // the dialog body is gone / has no #src-fields (a late change event): nothing to render into
          fieldsEl.innerHTML = html;
          // #25 PASTE SNIFF: when a URL is pasted/typed into the origin box, ask
          // the SourceRegistry which source it belongs to (sniffUrl) and, if that
          // kind is available in THIS dialog, auto-switch the Source-type select —
          // so the user doesn't have to pick the kind by hand.
          var originEl = fieldsEl.querySelector("#src-origin");
          // ACCOUNT HINT (#3): resolve + show which account authenticates this
          // origin URL (debounced). Non-secret label from /v1/ws/accounts/resolve.
          var _authInfoTimer = null;
          function _showAuthInfo() {
            var el = body.querySelector("#src-authinfo");
            if (!el) return;
            var u = (originEl && originEl.value || "").trim();
            if (!/^https?:\/\//i.test(u)) { el.textContent = ""; return; }
            // A hand-typed auth header overrides the resolved account.
            var manual = (fieldsEl.querySelector("#src-auth") || {}).value;
            if (manual && manual.trim()) { el.innerHTML = "🔑 using the auth header you entered (overrides any account)"; return; }
            el.style.color = "var(--text-muted,#9aa0a6)"; el.textContent = "resolving account…";
            jget("/v1/ws/accounts/resolve?target=" + encodeURIComponent(u)).then(function (r) {
              var j = r.j || {};
              if (!j.ok) { el.textContent = ""; return; }
              if (j.matched) {
                el.style.color = "var(--color-success,#43b581)";
                el.innerHTML = "🔑 auth: " + esc(j.label) + (j.detail ? ' <span class="ws-hint" style="font-size:10px">(' + esc(j.detail) + ")</span>" : "");
              } else {
                el.style.color = "var(--text-muted,#9aa0a6)";
                el.innerHTML = "🔓 " + esc(j.label) + " — add one in <b>Accounts</b> if this URL needs auth";
              }
            }).catch(function () { el.textContent = ""; });
          }
          var _debouncedAuthInfo = function () { if (_authInfoTimer) clearTimeout(_authInfoTimer); _authInfoTimer = setTimeout(_showAuthInfo, 300); };
          var _sniffSwitch = function () {
            try {
              if (!originEl) return;
              var u = (originEl.value || "").trim();
              if (!/^https?:\/\//i.test(u) || !(window.RemoteWsSources && window.RemoteWsSources.sniffUrl)) return;
              var hit = window.RemoteWsSources.sniffUrl(u);
              if (!hit || !hit.kind) return;
              var sk = body.querySelector("#src-kind");
              if (!sk || sk.value === hit.kind) return;
              var has = false;
              for (var i = 0; i < sk.options.length; i++) { if (sk.options[i].value === hit.kind) { has = true; break; } }
              if (has) { sk.value = hit.kind; var keep = originEl.value; renderFields(); var o2 = fieldsEl.querySelector("#src-origin"); if (o2) o2.value = keep; try { status("detected " + hit.kind + " source"); } catch (e) {} }
            } catch (e) { /* best-effort */ }
          };
          if (originEl) {
            originEl.addEventListener("paste", function () { setTimeout(_sniffSwitch, 0); setTimeout(_debouncedAuthInfo, 0); });
            originEl.addEventListener("change", function () { _sniffSwitch(); _debouncedAuthInfo(); });
            originEl.addEventListener("input", _debouncedAuthInfo);
            // E4: prefill the Origin from a right-click "add" (presetOrigin) so the
            // originating file/link is carried in without retyping — then sniff it
            // so a prefilled FPT/docstore/etc URL auto-switches the kind. Only sets
            // an empty field (doesn't clobber a value the user already typed).
            try {
              if (presetOrigin && !originEl.value) { originEl.value = String(presetOrigin); setTimeout(_sniffSwitch, 0); setTimeout(_debouncedAuthInfo, 0); }
              else { setTimeout(_debouncedAuthInfo, 0); }
            } catch (e) { /* best-effort */ }
          }
          // Re-resolve the account hint when a manual auth header is typed (so it
          // flips to "using the header you entered").
          try {
            var _authEl = fieldsEl.querySelector("#src-auth");
            if (_authEl) _authEl.addEventListener("input", _debouncedAuthInfo);
          } catch (e) {}
          var fileInp = fieldsEl.querySelector("#src-file");
          if (fileInp && k.folder) {
            fileInp.onchange = function () {
              folderFiles = [];
              var files = Array.prototype.slice.call(fileInp.files || []);
              var info = fieldsEl.querySelector("#src-folder-info");
              if (!files.length) { if (info) info.textContent = ""; return; }
              // Derive the folder name from the first file's relative path root.
              var root = (files[0].webkitRelativePath || files[0].name).split("/")[0];
              fileData.name = root;
              if (info) info.textContent = "Reading " + files.length + " file(s)…";
              var done = 0;
              files.forEach(function (f) {
                AppUIFileUtils.readBase64(f).then(function (b64) {
                  var rel = f.webkitRelativePath || f.name;
                  folderFiles.push({ rel: rel, b64: b64 });
                  done++;
                  if (info) info.textContent = done + " / " + files.length + " file(s) ready — folder: " + root;
                }, function () { done++; });
              });
            };
          } else if (fileInp) {
            fileInp.onchange = function () {
              var f = fileInp.files && fileInp.files[0]; if (!f) return;
              AppUIFileUtils.readBase64(f).then(function (b64) {
                fileData.name = f.name; fileData.b64 = b64;
              }, function () { /* Retain the previous selection on a read error. */ });
            };
          }
        }
    return { renderFields, get fileData() { return fileData; }, get folderFiles() { return folderFiles; } };
  }
