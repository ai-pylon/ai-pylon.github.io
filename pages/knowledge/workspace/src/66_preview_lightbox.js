  var _imgLightboxInstalled = false;
  function _installPreviewImgLightbox() {
    if (_imgLightboxInstalled) return;
    _imgLightboxInstalled = true;
    document.addEventListener("click", function (ev) {
      try {
        var t = ev.target;
        if (!(t && t.closest)) return;
        if (!t.closest("#ws-prevbox")) return;          // only inside the preview
        // SKIP the interactive EXPLAINER player: its slides render as <img> inside
        // #ws-prevbox (via .xp-wrap / .xp-stage / .xp-scaler), and clicking a slide
        // — including the click that EXITS fullscreen — must drive the player, NOT
        // pop an image lightbox dialog (the reported "exit fullscreen → stray image
        // dialog"). Any image owned by the player is off-limits to the lightbox.
        if (t.closest(".xp-wrap, .xp-stage, .xp-scaler, .xp-chapters")) return;
        var img = t.closest("img");
        if (!img) return;
        if (img.closest("a[href]")) return;             // image is a link → navigate
        // Skip trivial spacer/icon images. Use the RENDERED size (naturalWidth is
        // 0 for a not-yet-decoded image, which must NOT exclude it). A real
        // content image is at least ~24px on a side on screen.
        var r = img.getBoundingClientRect();
        if ((r.width && r.width < 24) && (r.height && r.height < 24)) return;
        var src = img.currentSrc || img.getAttribute("src") || "";
        if (!src) return;
        ev.preventDefault();
        ev.stopPropagation();
        _openImageLightbox(src, img.getAttribute("alt") || img.getAttribute("title") || "", img);
      } catch (e) { /* never break a normal click on error */ }
    }, true);
  }

  // Collect the ordered list of ENLARGEABLE preview images (same eligibility as
  // the click handler: inside #ws-prevbox, not a link, not a tiny icon). Used by
  // the lightbox's ←/→ navigation so a deck's images can be stepped through.
  function _lightboxImages() {
    var out = [];
    try {
      var box = document.getElementById("ws-prevbox");
      if (!box) return out;
      var imgs = box.querySelectorAll("img");
      for (var i = 0; i < imgs.length; i++) {
        var im = imgs[i];
        if (im.closest("a[href]")) continue;
        var r = im.getBoundingClientRect();
        if ((r.width && r.width < 24) && (r.height && r.height < 24)) continue;
        var s = im.currentSrc || im.getAttribute("src") || "";
        if (!s) continue;
        out.push(im);
      }
    } catch (e) {}
    return out;
  }

  // Open ``src`` in an AppUIDialog as a large, centered image. Clicking the image
  // toggles between fit-to-window and native (1:1 scrollable) size. ←/→ step to
  // the previous/next enlargeable image in the preview (wraps); Esc closes via
  // the dialog. The dialog is wide (90vw) so even a big screenshot/diagram is
  // readable. Falls back to a new tab when no dialog component is available.
  // ``originImg`` (optional) is the clicked <img>, used to seed the ←/→ index.
  function _openImageLightbox(src, alt, originImg) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) {
      try { window.open(src, "_blank", "noopener"); } catch (e) {}
      return;
    }
    // Snapshot the navigable image set + the starting index at OPEN time.
    var _imgs = _lightboxImages();
    var _idx = originImg ? _imgs.indexOf(originImg) : -1;
    if (_idx < 0) {
      // Fall back to matching by src (originImg may be detached/re-rendered).
      for (var _k = 0; _k < _imgs.length; _k++) {
        var _s = _imgs[_k].currentSrc || _imgs[_k].getAttribute("src") || "";
        if (_s === src) { _idx = _k; break; }
      }
    }
    _dlgOpen({
      title: alt ? ("Image — " + alt) : "Image",
      width: "90vw",
      render: function (body) {
        body.style.cssText = "display:flex;align-items:center;justify-content:center;" +
          "background:#1b1b1f;max-height:82vh;overflow:auto;padding:4px;margin:-4px";
        var im = document.createElement("img");
        var _fit = true;
        function _applyFit() {
          im.style.cssText = _fit
            ? "max-width:100%;max-height:78vh;height:auto;width:auto;cursor:zoom-in;display:block"
            : "max-width:none;max-height:none;cursor:zoom-out;display:block";
        }
        function _show(s, a) {
          im.src = s;
          if (a) im.alt = a; else im.removeAttribute("alt");
          im.title = (_imgs.length > 1 ? "\u2190/\u2192 prev/next \u00b7 " : "") +
            "click to toggle fit \u2194 actual size";
          _fit = true; _applyFit();
        }
        // Step to another image (dir = -1 prev, +1 next); wraps around.
        function _step(dir) {
          if (_imgs.length < 2 || _idx < 0) return;
          _idx = (_idx + dir + _imgs.length) % _imgs.length;
          var ni = _imgs[_idx];
          var ns = ni.currentSrc || ni.getAttribute("src") || "";
          if (ns) _show(ns, ni.getAttribute("alt") || ni.getAttribute("title") || "");
        }
        _show(src, alt);
        im.addEventListener("click", function (e) { e.stopPropagation(); _fit = !_fit; _applyFit(); });
        // ←/→ navigation. Scoped to this dialog's lifetime: bound on document
        // (capture) and removed when the dialog body is detached.
        function _onKey(e) {
          if (e.key === "ArrowLeft") { e.preventDefault(); _step(-1); }
          else if (e.key === "ArrowRight") { e.preventDefault(); _step(1); }
        }
        if (_imgs.length > 1) {
          document.addEventListener("keydown", _onKey, true);
          // Self-remove once the lightbox image leaves the DOM (dialog closed).
          var _mo = new MutationObserver(function () {
            if (!document.body.contains(im)) {
              try { document.removeEventListener("keydown", _onKey, true); } catch (e) {}
              try { _mo.disconnect(); } catch (e) {}
            }
          });
          try { _mo.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
        }
        body.appendChild(im);
      },
      actions: [
        { label: "Open in new tab", onClick: function () { try { window.open(src, "_blank", "noopener"); } catch (e) {} return false; } },
        { label: "Close" }
      ]
    });
  }

  // http): an docstore/erilink URL opens the Add-source dialog on the 'docstore'
  // kind with the id prefilled; any other URL opens on 'http'. document store works both
  // connected (fetched on the remote) and as a guest (fetched on the pod), so it
  // is NOT gated behind a connection; a plain http link still needs a remote and
  // falls back to scrap.md when not connected.
