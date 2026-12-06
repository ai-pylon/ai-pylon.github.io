  // Document/image rendering is independent of source-editor and fetch orchestration.
  function _createDocumentPreview({ box, name, path, state, api, sshUrl, esc,
    jpost, fail, getPreviewKey, attachSlideSync, _printEmailCopy, _installPreviewImgRetry, _fmtBytes }) {
    // #2 SHEET TABS for a converted spreadsheet: the sysdoc HTML tags each page
    // with data-sheet="<sheetName>" (xlsx pages). Build a tab bar from the
    // distinct sheet names; clicking a tab shows only that sheet's pages. No
    // data-sheet (docx/pptx/pdf) → no tabs (no-op).
    function _wireSheetTabs() {
      try {
        if (!box || box.querySelector(".ws-sheet-tabs")) return;   // once
        var pages = [].slice.call(box.querySelectorAll(".page[data-sheet], .docx-page-frame .page[data-sheet]"));
        if (!pages.length) pages = [].slice.call(box.querySelectorAll("[data-sheet]"));
        if (!pages.length) return;
        // Distinct sheet names in document order + map name → its page frames.
        var order = [], byName = {};
        pages.forEach(function (pg) {
          var nm = pg.getAttribute("data-sheet") || "";
          if (!nm) return;
          if (!(nm in byName)) { byName[nm] = []; order.push(nm); }
          // the user-visible page box is the .docx-page-frame wrapper (if any).
          var frame = pg.closest ? (pg.closest(".docx-page-frame") || pg) : pg;
          byName[nm].push(frame);
        });
        if (order.length < 2) return;   // single sheet → tabs add no value
        var bar = document.createElement("div");
        bar.className = "ws-sheet-tabs";
        bar.style.cssText = "position:sticky;top:0;z-index:5;display:flex;gap:4px;flex-wrap:wrap;" +
          "padding:6px 10px;background:var(--bg-elevated,#2b2d31);border-bottom:1px solid var(--border,#3f4147)";
        bar.innerHTML = order.map(function (nm, i) {
          return '<button type="button" class="ws-sheet-tab" data-sheet="' + esc(nm) + '" style="font-size:11px;' +
            'padding:3px 11px;cursor:pointer;border:1px solid var(--border,#3f4147);border-radius:4px 4px 0 0;' +
            'background:' + (i === 0 ? "var(--accent,#5865f2)" : "var(--bg-primary,#1e1f22)") +
            ';color:var(--text-primary,#e3e5e8);white-space:nowrap">' + esc(nm) + '</button>';
        }).join("");
        box.insertBefore(bar, box.firstChild);
        function show(nm) {
          order.forEach(function (o) {
            var on = (o === nm);
            byName[o].forEach(function (fr) { fr.style.display = on ? "" : "none"; });
          });
          [].slice.call(bar.querySelectorAll(".ws-sheet-tab")).forEach(function (b) {
            b.style.background = (b.getAttribute("data-sheet") === nm) ? "var(--accent,#5865f2)" : "var(--bg-primary,#1e1f22)";
          });
        }
        [].slice.call(bar.querySelectorAll(".ws-sheet-tab")).forEach(function (b) {
          b.onclick = function () { show(b.getAttribute("data-sheet")); };
        });
        show(order[0]);   // start on the first sheet
      } catch (e) { /* best-effort: no tabs, full doc still shows */ }
    }

    function showDocHtml(html) {
      box.innerHTML = "";
      // Expose a reloader for the convert-on-visit completion: a first-convert can
      // finish writing <stem>_files/ images AFTER this html rendered + fired its
      // image GETs (which then 404'd → broken). When convert-save reports it wrote
      // files, 00_head calls this to re-fire any broken/not-yet-loaded images in
      // THIS box (cache-busting so the browser refetches). Only touches our twin
      // asset URLs; idempotent; a loaded image is left alone.
      try {
        state._reloadPreviewImages = function () {
          try {
            var imgs = box.querySelectorAll("img");
            [].forEach.call(imgs, function (im) {
              var s = im.getAttribute("src") || "";
              if (!/v1\/vfs\/raw|v1\/ws\/asset|_files\//.test(s)) return;   // only our twin assets
              // Reload if it never loaded OR is a broken (0-natural-size) image.
              if (im.complete && im.naturalWidth > 0) return;
              var base = s.split("#")[0].replace(/[?&]_r=\d+/, "");
              im.src = base + (base.indexOf("?") >= 0 ? "&" : "?") + "_r=" + Date.now();
            });
          } catch (e) {}
        };
      } catch (e) {}
      // RESOLVE RELATIVE ASSET REFS: a converted HTML (e.g. a docx→html twin)
      // references its images as RELATIVE sibling paths ("<stem>_files/imageN.png").
      // Rendered inline under the app origin those 404 ("missing images"). Rewrite
      // each relative <img src>/<img/link href> to the raw-bytes endpoint for the
      // file's OWN folder so they load from the workspace. Skips data:, absolute
      // http(s):, protocol-relative //, root-relative /, and anchors (#…).
      try {
        var _folderUrl = "";
        var _pk = getPreviewKey() || sshUrl(path);
        _pk = String(_pk);
        var _slash = _pk.lastIndexOf("/");
        if (_slash > 0) _folderUrl = _pk.slice(0, _slash);   // vfs://…/<folder>
        if (_folderUrl) {
          var _rawFor = function (rel) {
            // strip a leading "./"; join under the file's folder; encode once.
            rel = String(rel).replace(/^\.\//, "");
            var abs = _folderUrl + "/" + rel.replace(/^\/+/, "");
            return api("/v1/vfs/raw") + "?url=" + encodeURIComponent(abs);
          };
          var _isRelative = function (u) {
            u = String(u || "");
            // cid: is an EMAIL inline-image Content-ID, NOT a file path — never
            // turn it into a /v1/vfs/raw URL (that 502s). It's handled (inlined
            // as data: or dropped) by the converter; treat it as non-relative
            // here so this rewrite leaves it alone.
            // v1/… refs were already resolved by the SERVER (the preview stream rewrites a bundle twin's
            // <stem>_files/… to v1/vfs/raw?url=…); wrapping them again under the folder broke every image of a
            // bundle twin on the buffered mount path (NEXT_ROUND #4).
            return u && !/^(data:|https?:|blob:|#|mailto:|cid:|v1\/)/i.test(u) && u.charAt(0) !== "/" && u.slice(0, 2) !== "//";
          };
          html = String(html || "").replace(
            /(<(?:img|source|link|image)\b[^>]*?\s(?:src|href|xlink:href)\s*=\s*)(["'])(.*?)\2/gi,
            function (m, pre, q, u) {
              return _isRelative(u) ? (pre + q + _rawFor(u) + q) : m;
            });
        }
      } catch (e) { /* best-effort; unresolved refs just stay as-is */ }
      // EMAIL (converted .msg/.rtf): render INLINE (no iframe). The user prefers
      // not to use an iframe, and a sandboxed iframe also emitted a noisy
      // "Blocked script execution … sandboxed" warning. An email is a single
      // flowing HTML doc carrying its own (Word) <style>; to isolate it WITHOUT
      // an iframe we (1) drop the email's embedded <style>/<link> (Word's global
      // MsoNormal boilerplate — it would leak app-wide, and the content renders
      // fine on inline styles), (2) strip <script>/on*=/javascript: (defence in
      // depth), and (3) mount the body inside a SCOPED container with sane
      // defaults (fit images/tables to the pane). Links open in a new tab; the
      // existing #ws-prevbox contextmenu handler provides right-click actions.
      if (/class="msg-email"|class='msg-email'/.test(html) && !/\bclass="(fs-doc-page|docx-page-frame|pdf-page-frame)"/.test(html)) {
        try {
          var _inner = html;
          // body only, if present
          var _bm = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(_inner);
          if (_bm) _inner = _bm[1];
          _inner = _inner
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")        // drop Word's global stylesheet (leaks app-wide)
            .replace(/<link\b[^>]*>/gi, "")
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<script\b[^>]*\/>/gi, "")
            .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
            .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
            .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "$1=$2#$2")
            // Drop any <img> still pointing at an unresolved cid: Content-ID
            // (the converter normally inlines these as data: URIs; a leftover
            // cid: can't load and must not become a /v1/vfs/raw 502).
            .replace(/<img\b[^>]*\bsrc\s*=\s*(["'])cid:[^"']*\1[^>]*>/gi, "");
          box.style.background = "#fff";
          // Scoped container: a class namespace + a scoped <style> that ONLY
          // targets inside .ws-email (so nothing leaks to the app), fitting wide
          // Word tables/images to the pane. No global selectors.
          box.innerHTML =
            '<style>' +
            '.ws-email{box-sizing:border-box;padding:14px 18px;max-width:900px;margin:0 auto;color:#222;background:#fff;' +
              'font-family:"Segoe UI",Arial,sans-serif;font-size:14px;line-height:1.5;word-break:break-word;overflow-x:hidden}' +
            // Word emails carry 100+ fixed width="NNN" attrs + nowrap cells +
            // nested tables; those overflow the pane (horizontal scrollbar, and
            // the content eats the side padding → "missing margins"). Force every
            // table/cell/image to FIT the pane and allow wrapping, overriding the
            // inline width= attributes and mso nowrap. !important beats the HTML
            // presentational width attribute + inline styles.
            '.ws-email table{max-width:100% !important;width:auto !important;table-layout:auto !important;border-collapse:collapse}' +
            '.ws-email td,.ws-email th{max-width:100% !important;white-space:normal !important;word-break:break-word;overflow-wrap:anywhere}' +
            '.ws-email img{max-width:100% !important;height:auto !important}' +
            '.ws-email [width]{max-width:100% !important}' +
            '.ws-email [nowrap]{white-space:normal !important}' +
            '.ws-email pre{white-space:pre-wrap;word-wrap:break-word}' +
            '.ws-email a{color:#2563eb;word-break:break-all}' +
            // A genuinely un-shrinkable block (e.g. a fixed-layout table) scrolls
            // INSIDE this wrapper so the page itself never grows a horizontal
            // scrollbar and the .ws-email side margins stay intact.
            '.ws-email .ws-email-scroll{overflow-x:auto;max-width:100%}' +
            '.ws-email .msg-headers{margin-bottom:12px;color:#222}' +
            // A small print/export control pinned to the top-right of the pane.
            '.ws-email-print{position:sticky;top:0;float:right;z-index:3;margin:-4px 0 0 0;' +
              'font-size:12px;padding:3px 9px;border:1px solid #d0d0d6;border-radius:5px;' +
              'background:#fff;color:#2563eb;cursor:pointer}' +
            '.ws-email-print:hover{background:#f3f6ff}' +
            '@media print{.ws-email-print{display:none}}' +
            '</style>' +
            '<div class="ws-email"><button type="button" class="ws-email-print" ' +
              'title="Open a clean copy and print / save as PDF">\u21a7 Print / PDF</button>' +
              '<div class="ws-email-scroll">' + _inner + '</div></div>';
          // Links open in a new tab (no in-app navigation hijack).
          try {
            [].forEach.call(box.querySelectorAll(".ws-email a[href]"), function (a) {
              var h = a.getAttribute("href") || "";
              if (/^https?:|^mailto:/i.test(h)) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
            });
          } catch (e) {}
          // Print / Save-as-PDF: open the ISOLATED email HTML in a fresh window
          // and trigger its print dialog (the browser's "Save as PDF" target
          // produces a clean email-only PDF — no app chrome). Self-contained; no
          // server round-trip. The new window inherits the same scoped styles so
          // it renders identically to the pane.
          try {
            var _pbtn = box.querySelector(".ws-email-print");
            if (_pbtn) _pbtn.addEventListener("click", function () {
              try { _printEmailCopy(box, name || "email"); } catch (e) {}
            });
          } catch (e) {}
          return;
        } catch (e) { box.innerHTML = ""; /* fall through to the normal renderer */ }
      }
      if (window.renderSysdocHtml) {
        try {
          window.renderSysdocHtml(box, html, "");
          // IMAGE LOAD RETRY (belt-and-suspenders): externalized twin images are
          // written to <stem>_files/ BEFORE the frame is streamed, so they're
          // normally present when the browser requests them. But on a fresh
          // on-the-fly conversion a lazy image can still be requested a beat
          // before its write lands → a transient 404 + broken <img>. Install a
          // ONE-TIME delegated error handler that retries such images (vfs/raw,
          // ws/asset, _files/) a few times with backoff by cache-busting the src.
          try { _installPreviewImgRetry(box); } catch (e) {}
          // The elevated/"desk" grey behind the pages is only meaningful for
          // PAGINATED formats (slides/pdf/docx) that draw white page frames on
          // top of it. A flowing HTML/markdown doc has NO page frames, so the
          // grey just shows as an unneeded silver backdrop around the white
          // content — use a plain surface for those. Decide from the rendered DOM.
          var paged = box.querySelector(
            ".fs-doc-page, .page, .docx-page-frame, .pdf-page-frame");
          box.style.background = paged
            ? "var(--bg-elevated,#313338)"            // grey desk behind pages
            : "#fff";                                  // flowing doc: its own white surface
          // Wire editor↔slide scroll sync + ?slide resume. Pages mount
          // PROGRESSIVELY (sysdoc-html.js builds them in rAF batches), so the
          // synchronous `paged` check above can miss them — poll briefly until
          // the pages exist, THEN attach (binds the preview-scroll listener +
          // resume). Without this, _slideSync.attach()/_watchActive() silently
          // never ran and the preview→editor follow didn't work.
          (function _attachWhenPaged(tries) {
            if (!box) return;
            if (box.querySelector(".fs-doc-page, .page, .docx-page-frame, .pdf-page-frame")) {
              try { attachSlideSync(); } catch (e) {}
              try { _wireSheetTabs(); } catch (e) {}
              return;
            }
            if (tries > 0) setTimeout(function () { _attachWhenPaged(tries - 1); }, 120);
          })(20);
          return;
        } catch (e) {}
      }
      box.style.background = "#fff";
      // FALLBACK (renderSysdocHtml unavailable): render the HTML INLINE in a
      // scoped container — NO iframe (per user preference; also avoids the
      // sandboxed-iframe "Blocked script execution" warning). Strip
      // <script>/on*=/javascript: and the doc's own <style>/<link> (so it can't
      // leak app-wide), then mount the body inside .ws-rawhtml with fit-to-pane
      // defaults scoped to that class.
      var _body = String(html || "");
      var _bm2 = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(_body);
      if (_bm2) _body = _bm2[1];
      _body = _body
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<link\b[^>]*>/gi, "")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<script\b[^>]*\/>/gi, "")
        .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
        .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
        .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "$1=$2#$2");
      box.innerHTML =
        '<style>' +
        '.ws-rawhtml{padding:14px 16px;max-width:900px;margin:0 auto;color:#222;background:#fff;' +
          'font-family:"Segoe UI",Arial,sans-serif;font-size:14px;line-height:1.5;word-break:break-word}' +
        '.ws-rawhtml img{max-width:100% !important;height:auto}' +
        '.ws-rawhtml table{max-width:100% !important}' +
        '.ws-rawhtml pre{white-space:pre-wrap;word-wrap:break-word}' +
        '.ws-rawhtml a{color:#2563eb}' +
        '</style>' +
        '<div class="ws-rawhtml">' + _body + '</div>';
      try {
        [].forEach.call(box.querySelectorAll(".ws-rawhtml a[href]"), function (a) {
          var h = a.getAttribute("href") || "";
          if (/^https?:|^mailto:/i.test(h)) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
        });
      } catch (e) {}
    }
    function showImage(b64, e2) {
      var mime = e2 === "svg" ? "image/svg+xml" : ("image/" + (e2 === "jpg" ? "jpeg" : e2));
      box.innerHTML = '<div style="padding:10px;text-align:center"><img id="ws-img" style="max-width:100%" src="data:' + mime + ';base64,' + b64 + '">' +
        '<div id="ws-img-meta" style="margin-top:8px;font-size:11px;color:var(--text-muted,#949ba4)"></div></div>';
      _wireImageMeta(box, (e2 || "").toUpperCase(), b64 ? Math.round(b64.length * 3 / 4) : 0);
    }
    // #15 Populate a small metadata panel from the loaded image: pixel dimensions
    // (naturalWidth×Height), format, and approx byte size. (Full EXIF — camera/
    // GPS — would need a vendored parser; this is the dependency-free core.)
    function _wireImageMeta(box, fmt, bytes) {
      try {
        var im = box.querySelector("#ws-img"), meta = box.querySelector("#ws-img-meta");
        if (!im || !meta) return;
        function fill() {
          var dim = (im.naturalWidth && im.naturalHeight) ? (im.naturalWidth + " × " + im.naturalHeight + " px") : "";
          var parts = [];
          if (dim) parts.push(dim);
          if (fmt) parts.push(fmt);
          if (bytes) { try { parts.push(_fmtBytes(bytes)); } catch (e) {} }
          meta.textContent = parts.join("  ·  ");
        }
        if (im.complete && im.naturalWidth) fill(); else im.addEventListener("load", fill);
      } catch (e) {}
    }
    // Render an image by STREAMING its bytes via GET /v1/vfs/raw (browser-native
    // decode + HTTP caching via ETag/304) instead of base64-inlining a ~33%-
    // larger `data:` URI that also blocks the main thread on atob. The raw route
    // already serves correct Content-Type + ETag. On any load error (route
    // unavailable on an old pod, odd MIME) fall back to the base64 path so the
    // image still shows. `imgPath` is the file's VFS path.
    function showImageUrl(imgPath, e2) {
      var raw = api("/v1/vfs/raw") + "?url=" + encodeURIComponent(sshUrl(imgPath));
      box.innerHTML = '<div style="padding:10px;text-align:center"><img id="ws-img" style="max-width:100%" alt="' + esc(String(imgPath).split("/").pop() || "image") + '" src="' + esc(raw) + '">' +
        '<div id="ws-img-meta" style="margin-top:8px;font-size:11px;color:var(--text-muted,#949ba4)"></div></div>';
      _wireImageMeta(box, (e2 || "").toUpperCase(), 0);
      var im = box.querySelector("#ws-img");
      if (im) im.onerror = function () {
        im.onerror = null;   // avoid a loop if the fallback also fails
        jpost("/v1/vfs/read_b64", { url: sshUrl(imgPath) }).then(function (b) {
          if (b.ok && b.j.ok) showImage(b.j.b64, e2); else fail("Error: " + ((b.j && b.j.error) || b.status));
        }).catch(function (e) { fail("Error: " + e.message); });
      };
    }
    return { showDocHtml: showDocHtml, showImage: showImage, showImageUrl: showImageUrl };
  }
