  // FPT program hierarchy, typeahead and selected chips, with injected reads.
  function _createFptProgramPicker({fptFilter, fptSuggest, fptSelectedEl, esc, _mkMatcher, loadPrograms}) {
    var scope = AppUILifecycle.createScope();
    var _fptProgsLoaded = false, _fptAllProgs = [], _fptSelected = [];
        // Load the program list ONCE into a flat, hierarchy-labeled array for the
        // filter typeahead. Sub-programs keep an indented label.
        function _loadPrograms() {
          if (scope.destroyed || _fptProgsLoaded) return;
          _fptProgsLoaded = true;
          Promise.resolve().then(function () { return scope.destroyed ? null : loadPrograms(); }).then(function (r) {
            if (scope.destroyed) return;
            var progs = (r.j && r.j.programs) || [];
            if (!progs.length) { fptFilter.placeholder = "(could not load programs)"; return; }
            var byParent = Object.create(null);
            progs.forEach(function (p) { (byParent[p.parentProgramId || 0] = byParent[p.parentProgramId || 0] || []).push(p); });
            function walk(p, depth, ancestors) {
              if (ancestors.has(p)) return;
              var lineage = new Set(ancestors); lineage.add(p);
              var pad = depth ? ("\u00a0\u00a0\u00a0\u00a0").repeat(depth) : "";
              _fptAllProgs.push({ id: p.id, name: p.name, depth: depth, label: pad + p.name });
              (byParent[p.id] || []).sort(function (a, b) { return String(a.name).localeCompare(b.name); })
                .forEach(function (k) { walk(k, depth + 1, lineage); });
            }
            (byParent[0] || []).sort(function (a, b) { return String(a.name).localeCompare(b.name); })
              .forEach(function (p) { walk(p, 0, new Set()); });
            fptFilter.placeholder = "type to filter… (" + _fptAllProgs.length + " programs)";
            _renderSuggest("");   // show the full browseable list immediately
          }).catch(function () { if (scope.destroyed) return; fptFilter.placeholder = "(could not load programs)"; });
        }

        function _renderSelected() {
          if (scope.destroyed) return;
          if (!_fptSelected.length) { fptSelectedEl.innerHTML = '<span style="font-size:11px;color:var(--text-muted,#9aa0a6)">no program selected</span>'; return; }
          fptSelectedEl.innerHTML = _fptSelected.map(function (p) {
            return '<span class="fpt-chip" data-id="' + esc(String(p.id)) + '" ' +
              'style="display:inline-flex;align-items:center;gap:4px;background:var(--accent-bg,rgba(79,195,247,.15));' +
              'border:1px solid var(--accent,#4fc3f7);border-radius:12px;padding:1px 4px 1px 9px;font-size:11px">' +
              esc(p.name) + '<button class="fpt-chip-x" data-id="' + esc(String(p.id)) + '" ' +
              'style="background:none;border:none;color:var(--text-muted,#9aa0a6);cursor:pointer;font-size:13px;line-height:1;padding:0 2px" title="Remove">×</button></span>';
          }).join("");
          [].forEach.call(fptSelectedEl.querySelectorAll(".fpt-chip-x"), function (b) {
            b.onclick = function () { _removeProg(b.getAttribute("data-id")); };
          });
        }
        function _renderSuggest(q) {
          if (scope.destroyed) return;
          var sel = Object.create(null); _fptSelected.forEach(function (p) { sel[p.id] = 1; });
          // Empty query → show the WHOLE list (browseable); else filter by
          // regex-or-substring (regex when the query has metachars).
          var _m = _mkMatcher(q);
          var hits = _fptAllProgs.filter(function (p) {
            if (sel[p.id]) return false;
            return _m(p.name);
          });
          var capped = hits.slice(0, 300);
          fptSuggest.style.display = "block";
          if (!hits.length) { fptSuggest.innerHTML = '<div style="padding:6px;font-size:11px;color:var(--text-muted,#9aa0a6)">no match</div>'; return; }
          fptSuggest.innerHTML = capped.map(function (p) {
            return '<div class="fpt-prog-opt" data-id="' + esc(String(p.id)) + '" ' +
              'style="padding:4px 8px;cursor:pointer;font-size:12px;white-space:pre">' + esc(p.label) + "</div>";
          }).join("") + (hits.length > capped.length
            ? '<div style="padding:4px 8px;font-size:11px;color:var(--text-muted,#9aa0a6)">…' + (hits.length - capped.length) + ' more — type to narrow</div>' : "");
          [].forEach.call(fptSuggest.querySelectorAll(".fpt-prog-opt"), function (el) {
            el.onmouseenter = function () { el.style.background = "var(--bg-hover,#2a2c31)"; };
            el.onmouseleave = function () { el.style.background = ""; };
            el.onclick = function () { _addProg(el.getAttribute("data-id")); };
          });
        }
        function _addProg(id) {
          if (scope.destroyed) return;
          id = parseInt(id, 10);
          if (_fptSelected.some(function (p) { return p.id === id; })) return;
          var p = _fptAllProgs.filter(function (x) { return x.id === id; })[0];
          if (!p) return;
          _fptSelected.push({ id: p.id, name: p.name });
          _renderSuggest(fptFilter.value); _renderSelected();   // keep list + query
        }
        function _removeProg(id) {
          if (scope.destroyed) return;
          id = parseInt(id, 10);
          _fptSelected = _fptSelected.filter(function (p) { return p.id !== id; });
          _renderSuggest(fptFilter.value); _renderSelected();   // removed prog reappears
        }
        scope.listen(fptFilter, "input", function () { _renderSuggest(fptFilter.value); });
        scope.listen(fptFilter, "focus", function () { _renderSuggest(fptFilter.value); });
        _renderSelected();

    return {load: _loadPrograms,
      getSelected: function () { return _fptSelected.map(function (program) { return Object.assign({}, program); }); },
      destroy: function () { scope.destroy(); }
    };
  }
