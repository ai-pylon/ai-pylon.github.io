  // Preview-owned controller: keeps slide tracking/editor synchronization out of previewFile.
  function _createPreviewSlideSync({ box, getEditor, getSource, readOptions, getUrlParam, setUrlParam }) {
    var _io = null;            // IntersectionObserver on mounted pages
          var _lockUntil = 0;        // suppress one direction's reaction after we move the other
          var _lastUrlSlide = -1;    // last value written to ?slide (avoid redundant writes)
          function _enabled() {
            try { return !!readOptions().scroll_sync; } catch (e) { return false; }
          }
          function _pages() {
            return box ? [].slice.call(box.querySelectorAll(".fs-doc-page")) : [];
          }
          // Map a 0-based editor line to a slide index by counting marp slide
          // separators (`---` on their own line, trailing spaces tolerated) at or
          // above that line. The source's leading frontmatter block is bounded by
          // the FIRST two `---`; those don't start content slides, so we skip them.
          function _lineToSlide(line) {
            var text = getSource() || (getEditor() && getEditor().getValue()) || "";
            var lines = text.split("\n");
            var seps = 0, inFm = false, fmCount = 0;
            var _isSep = function (s) { return /^[ \t]*-{3,}[ \t]*\r?$/.test(s); };
            for (var i = 0; i <= line && i < lines.length; i++) {
              if (_isSep(lines[i])) {
                // Count a frontmatter fence (first fence at line 0..n, closed by the
                // 2nd) separately so it doesn't inflate the slide index.
                if (i === 0 && !inFm) { inFm = true; fmCount = 1; continue; }
                if (inFm && fmCount === 1) { inFm = false; fmCount = 2; continue; }
                seps++;
              }
            }
            return seps;   // 0-based slide index
          }
          // Build an OFFSET-PROOF map: rendered page index → source start line, by
          // matching each page's leading TEXT to the source heading lines. This
          // survives front-slide promotion (front_as_title), appended end slides,
          // and content slides that paginate into multiple rendered pages (a split
          // continuation has no heading → it inherits the previous page's line).
          // The naive `---`-block index map breaks exactly in those cases (rendered
          // page index ≠ source block index), which is the slide↔editor misalignment.
          function _norm(s) { return (s || "").replace(/[\s\u00A0‑–—]+/g, " ").trim().toLowerCase(); }
          function _buildPageLineMap() {
            // PREFERRED: the converter injects an EXACT per-rendered-page source
            // line array (#sysdoc-src-lines data-lines) built from its real page
            // pipeline — correct through front/end-slide promotion AND content
            // pagination (a split slide's 2nd page repeats its source line). Use it
            // verbatim when present; it survives the previewer's <script> stripping
            // because it's a data attribute, not a script.
            try {
              var el = (box && box.querySelector('#sysdoc-src-lines')) || document.getElementById('sysdoc-src-lines');
              if (el) {
                var raw = el.getAttribute('data-lines') || '';
                var arr = JSON.parse(raw.replace(/&quot;/g, '"'));
                if (arr && arr.length) return arr;
              }
            } catch (e) {}
            // FALLBACK (no backend map): heading-match heuristic.
            var text = getSource() || (getEditor() && getEditor().getValue()) || "";
            var lines = text.split("\n");
            // source headings in document order: [{line, norm}]
            var heads = [];
            for (var i = 0; i < lines.length; i++) {
              var m = /^#{1,6}\s+(.*\S)/.exec(lines[i]);
              if (m) heads.push({ line: i, norm: _norm(m[1]) });
            }
            var pgs = _pages();
            var map = [];
            var hUsed = 0;   // next unconsumed heading (preserves document order)
            for (var p = 0; p < pgs.length; p++) {
              // The rendered page may carry a leading page-number / footer / crumb
              // before the heading text, so DON'T require the heading at index 0 —
              // accept it if it appears NEAR the start (within ~48 normalized chars).
              var ptxt = _norm((pgs[p].innerText || "").slice(0, 160));
              var found = -1;
              for (var h = hUsed; h < heads.length; h++) {
                var hn = heads[h].norm;
                if (!hn) continue;
                var probe = hn.slice(0, Math.min(hn.length, 28));
                var at = ptxt.indexOf(probe);
                if (at >= 0 && at <= 48) { found = h; break; }
              }
              if (found >= 0) {
                map[p] = heads[found].line;
                hUsed = found + 1;            // consume up to this heading
              } else {
                // No NEW heading on this page → it's a split continuation (or a
                // heading-less slide): inherit the previous page's source line.
                map[p] = p > 0 ? map[p - 1] : 0;
              }
            }
            return map;
          }
          function _slideToLineRange() {
            // Precompute [startLine] for each slide index (for preview→editor, future).
            var text = getSource() || (getEditor() && getEditor().getValue()) || "";
            var lines = text.split("\n"), starts = [0], inFm = false, fmCount = 0;
            var _isSep = function (s) { return /^[ \t]*-{3,}[ \t]*\r?$/.test(s); };
            for (var i = 0; i < lines.length; i++) {
              if (_isSep(lines[i])) {
                if (i === 0 && !inFm) { inFm = true; fmCount = 1; continue; }
                if (inFm && fmCount === 1) { inFm = false; fmCount = 2; starts = [i + 1]; continue; }
                starts.push(i + 1);
              }
            }
            return starts;
          }
          function scrollToSlide(idx, smooth) {
            var pgs = _pages();
            if (!pgs.length) return;
            idx = Math.max(0, Math.min(idx, pgs.length - 1));
            var el = box.querySelector('.fs-doc-page[data-pi="' + idx + '"]') || pgs[idx];
            if (!el) return;
            _lockUntil = Date.now() + 400;   // ignore the scroll-driven active-slide reaction briefly
            try { el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }); }
            catch (e) { if (box) box.scrollTop = el.offsetTop; }
          }
          function _setUrlSlide(idx1) {
            if (idx1 === _lastUrlSlide) return;
            _lastUrlSlide = idx1;
            try { setUrlParam("slide", idx1 > 1 ? idx1 : ""); } catch (e) {}
          }
          // Preview → editor: scroll the source editor to the active slide's START
          // line (so moving through the slides moves the editor too). Gated behind
          // scroll_sync; uses the slide→line map; sets the lock so the editor's own
          // cursorActivity reaction can't bounce back.
          var _lastEdSlide = -1;
          function _editorToSlide(idx0, force) {
            if (!getEditor()) return;
            if (!force && !_enabled()) return;   // continuous sync is gated; explicit nav is not
            if (idx0 === _lastEdSlide) return;
            _lastEdSlide = idx0;
            // Prefer the offset-proof page→source-line map (heading-matched); fall
            // back to the `---`-block index map only if the page map is unavailable.
            var line;
            try {
              var pm = _buildPageLineMap();
              if (pm && pm.length) line = pm[Math.max(0, Math.min(idx0, pm.length - 1))];
            } catch (e) {}
            if (typeof line !== "number") {
              var starts = _slideToLineRange();
              line = starts[Math.max(0, Math.min(idx0, starts.length - 1))];
            }
            if (typeof line !== "number") return;
            _lockUntil = Date.now() + 400;
            try {
              // Put the slide's START line at the TOP of the editor viewport (the
              // user expects the new chapter pinned to the top, not merely in view).
              // charCoords(...,"local") gives the line's y offset inside the scroll
              // document; scrollTo pins that offset to the top. A tiny -4px bleed
              // keeps the line fully visible under any top padding.
              getEditor().setCursor({ line: line, ch: 0 });
              var top = getEditor().charCoords({ line: line, ch: 0 }, "local").top;
              getEditor().scrollTo(null, Math.max(0, top - 4));
            } catch (e) {
              try { getEditor().scrollIntoView({ line: line, ch: 0 }, 40); } catch (_e) {}
            }
          }
          // Determine the active slide by GEOMETRY (most of the box viewport covered)
          // on every preview scroll. This replaces an IntersectionObserver, which
          // proved unreliable here (its callback never fired under this container /
          // automation). A plain scroll handler is synchronous and dependable.
          var _io = null, _scrollEls = null, _scrollH = null;
          function _activeSlideByGeometry() {
            var pgs = _pages();
            if (!pgs.length || !box) return -1;
            var br = box.getBoundingClientRect();
            // The ACTIVE slide is the one occupying the TOP of the viewport: the
            // LAST page whose top edge has reached (scrolled to or above) the
            // viewport top line. So slide N only becomes active once slide N's top
            // crosses the top of the screen — it does NOT flip to N+1 while slide N
            // still fills the top area. A small tolerance absorbs sub-pixel/scroll
            // rounding so the switch lands right as the next slide's top arrives.
            var topLine = br.top + 2;   // viewport top (+2px tolerance)
            var best = 0;
            for (var i = 0; i < pgs.length; i++) {
              var r = pgs[i].getBoundingClientRect();
              if (r.top <= topLine) best = i;   // this slide's top is at/above the top line
              else break;                        // pages are in order; stop at the first below
            }
            return best;
          }
          function _onPreviewScroll() {
            if (Date.now() < _lockUntil) return;
            var idx = _activeSlideByGeometry();
            if (idx < 0) return;
            _setUrlSlide(idx + 1);
            _editorToSlide(idx);
          }
          function _watchActive() {
            // Unbind any previous listeners.
            if (_scrollEls && _scrollH) {
              _scrollEls.forEach(function (el) { try { el.removeEventListener("scroll", _scrollH); } catch (e) {} });
            }
            if (!box) return;
            var _t = null;
            _scrollH = function () {
              if (_t) clearTimeout(_t);
              _t = setTimeout(_onPreviewScroll, 80);   // debounce
            };
            // The actual scroller may be `box` OR a scrollable ANCESTOR (e.g.
            // #app-content-body / the content wrapper) depending on the render +
            // layout — bind ALL of them so scroll→?slide fires no matter which one
            // scrolls. (Geometry detection is viewport-relative, so any of them
            // triggering the handler computes the right active slide.)
            _scrollEls = [];
            var el = box;
            for (var hop = 0; el && hop < 6; hop++) {
              _scrollEls.push(el);
              el = el.parentElement;
            }
            _scrollEls.forEach(function (e2) { try { e2.addEventListener("scroll", _scrollH, { passive: true }); } catch (e) {} });
          }
          // Editor movement → preview (gated behind scroll_sync).
          var _boundCm = null, _edTimer = null;
          function _bindEditor() {
            // Bind to the current editor. The editor is RECREATED on every file load
            // (a fresh window.CodeMirror(...) → new editor), so a one-shot guard would
            // leave the handler on a stale instance; (re)bind whenever the editor changes.
            if (!getEditor() || getEditor() === _boundCm) return;
            _boundCm = getEditor();
            var react = function () {
              if (!_enabled()) return;
              if (Date.now() < _lockUntil) return;   // we just drove the editor; skip
              if (_edTimer) clearTimeout(_edTimer);
              _edTimer = setTimeout(function () {
                try {
                  var line = getEditor().getCursor().line;
                  // Instant scroll: smooth scrollIntoView no-ops in this preview
                  // container (verified), so the editor-drive would silently not move.
                  scrollToSlide(_lineToSlide(line), false);
                } catch (e) {}
              }, 60);
            };
            try { getEditor().on("cursorActivity", react); } catch (e) {}
          }
          // Jump to a slide index: scroll the preview AND relocate the editor, and
          // record it in the URL. Used by resume + arrow-key navigation.
          function goToSlide(idx0) {
            var pgs = _pages();
            if (!pgs.length) return;
            idx0 = Math.max(0, Math.min(idx0, pgs.length - 1));
            _lastUrlSlide = -1;                 // force the URL write
            _lastEdSlide = -1;                  // force the editor relocation
            _lockUntil = Date.now() + 600;      // suppress the scroll/cursor reactions
            scrollToSlide(idx0, false);         // preview → slide
            _editorToSlide(idx0, true);         // editor → slide's source line (top), forced
            _curSlide = idx0;
            try { setUrlParam("slide", idx0 + 1 > 1 ? idx0 + 1 : ""); } catch (e) {}
            _lastUrlSlide = idx0 + 1;
          }
          var _curSlide = 0;
          function navigate(delta) {
            var pgs = _pages();
            if (!pgs.length) return;
            // Base nav on the TRACKED counter _curSlide (kept authoritative by
            // goToSlide + the resume), NOT _activeSlideByGeometry — the geometry
            // probe could return a STALE index (e.g. always 0 if the measured
            // scroll didn't register), which made every right-press recompute
            // 0→1 and cap at slide 2. Reconcile with geometry only when it gives a
            // DIFFERENT, plausible value AND we're not mid-programmatic-scroll.
            var cur = (typeof _curSlide === "number" && _curSlide >= 0) ? _curSlide : 0;
            try {
              if (Date.now() >= _lockUntil) {
                var g = _activeSlideByGeometry();
                // Only trust geometry if it's ahead/behind by 1 of our counter (a
                // real user scroll); ignore a 0-stuck reading that disagrees wildly.
                if (g >= 0 && Math.abs(g - cur) <= 1) cur = g;
              }
            } catch (e) {}
            goToSlide(cur + delta);
          }
          return {
            // Called after a successful preview mount.
            attach: function () {
              _bindEditor();
              // Resume FIRST: honor ?slide=N (1-based). Read the target BEFORE the
              // active-slide observer starts, and hold a lock across the resume so
              // the observer can't clobber ?slide with the initially-visible slide 1.
              var want = parseInt(getUrlParam("slide") || "0", 10);
              if (want > 1) {
                _lastUrlSlide = want;            // seed so the observer won't rewrite it
                _lockUntil = Date.now() + 1400;  // suppress tracking during the resume
                setTimeout(function () {
                  scrollToSlide(want - 1, false);
                  _curSlide = want - 1;
                  // RELOCATE THE EDITOR on resume too — but the editor loads async
                  // and may not exist yet at this tick, so retry until the editor is ready.
                  (function _relocEditor(tries) {
                    if (getEditor()) { _lastEdSlide = -1; _editorToSlide(want - 1, true); return; }
                    if (tries > 0) setTimeout(function () { _relocEditor(tries - 1); }, 150);
                  })(30);
                  // Start tracking only AFTER the resume scroll has settled.
                  setTimeout(function () { _lockUntil = Date.now(); _watchActive(); }, 600);
                }, 120);
              } else {
                _watchActive();
              }
            },
            scrollToSlide: scrollToSlide,
            goToSlide: goToSlide,
            navigate: navigate,
            bindEditor: _bindEditor,
            enabled: _enabled
          };
  }
