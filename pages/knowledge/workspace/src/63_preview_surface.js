  // Mount a per-file preview surface, preserving fixed header and live tabs.
  function _mountPreviewSurface({ name, path, state, host, _tb, _contentBody, _contentTabs, isText, isOffice, isArchive, apps, curPrev, _layoutPref, splitPct, esc, _PREVIEWER_LABELS, backendLabel, _loadingHtml }) {
    function _layoutOpt(v, label) {
      return '<option value="' + v + '"' + (v === _layoutPref ? " selected" : "") + '>' + label + '</option>';
    }
    // #42: the <option> set depends ONLY on the applicable ids + the current
    // selection, so cache the rendered fragment by that signature — repeated
    // opens of the same file type reuse it instead of re-building the option
    // HTML (the applicable set itself is already memoized upstream).
    var _prevOptsSig = apps.join(",") + "|" + curPrev;
    var prevOpts;
    if (state._prevOptsCache && state._prevOptsCache.sig === _prevOptsSig) {
      prevOpts = state._prevOptsCache.html;
    } else {
      prevOpts = apps.map(function (p) {
        return '<option value="' + p + '"' + (p === curPrev ? " selected" : "") + '>' + esc(_PREVIEWER_LABELS[p] || p) + '</option>';
      }).join("");
      state._prevOptsCache = { sig: _prevOptsSig, html: prevOpts };
    }
    var _headerHtml =
        '<div id="ws-header" style="display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border,#3f4147);background:var(--bg-elevated,#2b2d31)">' +
          '<span title="' + esc(path) + '" style="font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(name) + '</span>' +
          '<a href="#" id="ws-prevopts" class="ai-btn" title="Preview options" style="font-size:11px;padding:2px 6px">⚙</a>' +
          ((isText || ((isOffice || isArchive) && apps.length > 1)) ? '<select id="ws-prevsel" class="ai-input" title="Previewer" style="font-size:11px;padding:2px 4px">' + prevOpts + '</select>' : '') +
          (isText ? '<select id="ws-layout" class="ai-input" title="Layout" style="font-size:11px;padding:2px 4px">' +
                      _layoutOpt("split", "Split") + _layoutOpt("source", "Source") + _layoutOpt("rendered", "Preview") +
                    '</select>' +
                    '<a href="#" id="ws-save" class="ai-btn ai-btn-primary" style="font-size:11px">💾 Save</a>' : '') +
          '<a href="#" id="ws-openwith" class="ai-btn" style="font-size:11px">Open with ▾</a>' +
          '<a href="#" id="ws-info" class="ai-btn" title="Document details" style="font-size:11px;padding:2px 6px">ⓘ</a>' +
          '<a href="#" id="ws-popout" class="ai-btn" title="Open this file in a new browser tab (focus on just this content)" style="font-size:11px;padding:2px 6px">⧉</a>' +
          '<a href="#" id="ws-ask-this" class="ai-btn" style="font-size:11px">📎 Ask ' + backendLabel() + '</a>' +
          '<a href="#" id="ws-dl" class="ai-btn" style="font-size:11px">⬇ Download</a>' +
        '</div>';
    var _bodyHtml =
        '<div id="ws-split" style="height:100%;min-height:0;display:flex">' +
          (isText ? '<div id="ws-src" style="width:' + splitPct + '%;min-width:0;overflow-x:hidden;overflow-y:auto;border-right:1px solid var(--border,#3f4147)"></div>' +
                    '<div id="ws-resizer" style="width:6px;cursor:col-resize;background:var(--border,#3f4147);flex:0 0 auto"></div>' : '') +
          '<div id="ws-prevbox" style="flex:1;min-width:0;min-height:0;overflow:auto;background:var(--bg-elevated,#313338)">' +
            _loadingHtml("Loading " + esc(name) + "…") + '</div>' +
        '</div>';
    // TRUE region split: the per-file HEADER goes into the FIXED #app-content-top
    // (state._contentTop); the preview/editor BODY goes into the SCROLL
    // #app-content-body (host). Header controls are looked up by unique id via
    // document.getElementById below, so splitting them across regions is safe.
    // Fallback (no top region): render both into host (header stays via flex).
    // RE-VALIDATE the body host: writing the header into #app-content-top can
    // trigger a shell reflow that REPLACES #app-content (detaching the tab body
    // ensure() returned) — then the body write landed in an orphaned node and
    // #app-content-body stayed empty (the reported "no preview"). So write the
    // header FIRST, THEN re-resolve the live tab body before writing the body.
    if (state._contentTop) {
      state._contentTop.innerHTML = _headerHtml;
      // Re-resolve the LIVE body: the header write above may have reflowed the
      // content region. Re-ensure against the fresh #app-content-body and use its
      // body; only if that's unavailable fall back to the (possibly detached)
      // host. This guarantees the body renders into the connected region.
      try {
        if (_tb) {
          var _liveHost = (typeof _contentBody === "function" && _contentBody()) || state._contentHost;
          var _re = (_liveHost && _contentTabs && _contentTabs.ensure) ? _contentTabs.ensure(_liveHost) : null;
          if (_re && _re.body && _re.body.isConnected) host = _re.body;
        }
      } catch (e) {}
      host.innerHTML = '<div style="height:100%;display:flex;flex-direction:column;min-height:0">' + _bodyHtml + '</div>';
      // Tabs ON: the file-tabs strip is a live AppUITabs-managed node that
      // ensure() built inside the body. Relocate it into #app-content-top ABOVE
      // the header so the fixed region reads tabs-then-header (the natural
      // order). Moving the node preserves AppUITabs' handlers/refs.
      try {
        if (_tb && state._contentTabs && state._contentTabs.barEl) {
          var _bar = state._contentTabs.barEl();
          if (_bar) {
            [].forEach.call(state._contentTop.querySelectorAll(".ws-content-tabs"), function (el) {
              if (el !== _bar) { try { el.parentNode.removeChild(el); } catch (e) {} }
            });
            state._contentTop.insertBefore(_bar, state._contentTop.firstChild);
          }
        }
      } catch (e) {}
    } else {
      host.innerHTML =
        '<div style="height:100%;box-sizing:border-box;display:flex;flex-direction:column;min-height:0">' +
          _headerHtml + _bodyHtml +
        '</div>';
    }
    var box = host.querySelector("#ws-prevbox");
    var srcEl = host.querySelector("#ws-src");
    // Show the loading indicator in the SOURCE pane too (text files fetch their
    // source async; office/pdf render in the preview pane).
    if (srcEl) srcEl.innerHTML = _loadingHtml("Loading source…");
    return { host, box, srcEl };
  }
