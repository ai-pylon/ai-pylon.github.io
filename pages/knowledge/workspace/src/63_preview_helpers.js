  function _installPreviewImgRetry(box) {
    if (!box || box._imgRetryHooked) return;
    box._imgRetryHooked = true;
    box.addEventListener("error", function (ev) {
      var img = ev && ev.target;
      if (!img || img.tagName !== "IMG") return;
      var src = img.getAttribute("src") || "";
      if (!/v1\/vfs\/raw|v1\/ws\/asset|_files\//.test(src)) return;   // only our twin assets
      var n = (img._retry || 0);
      if (n >= 7) return;                                             // give up after 7
      img._retry = n + 1;
      // On a FIRST-TIME convert the asset bytes land within tens of ms AFTER the
      // page frame mounts (the `asset` SSE event can trail its `page`), so the
      // first retry is FAST (120ms) to close the visible broken-image flash;
      // later retries back off (240,480,…) in case the write is genuinely slow.
      var delay = n === 0 ? 120 : 240 * n;
      // Observe retry frequency so a regression in asset-write ordering is
      // visible (not silent): record client.img_retry with the attempt# as the
      // "ms" field (a count proxy). A healthy warm re-open never fires this.
      try { _recordClientMetric("img_retry", img._retry, true); } catch (e) {}
      // While retrying, suppress the browser's broken-image glyph so the slot
      // reads as "loading" (faint pulse) instead of a broken picture icon.
      try { img.classList.add("ws-img-loading"); } catch (e) {}
      setTimeout(function () {
        try {
          var base = src.split("#")[0].replace(/[?&]_r=\d+/, "");
          img.src = base + (base.indexOf("?") >= 0 ? "&" : "?") + "_r=" + Date.now();
        } catch (e) {}
      }, delay);
    }, true);   // capture — <img> error doesn't bubble
    // Clear the loading class once an image successfully (re)loads.
    box.addEventListener("load", function (ev) {
      var img = ev && ev.target;
      if (img && img.tagName === "IMG") {
        try { img.classList.remove("ws-img-loading"); } catch (e) {}
        // A previously-retried image that finally loaded → record the recovery
        // (attempt count) so retry-needed vs retry-succeeded are both visible.
        if (img._retry) { try { _recordClientMetric("img_retry_recovered", img._retry, true); } catch (e) {} img._retry = 0; }
      }
    }, true);
  }

  // Open the ISOLATED email render in a fresh window and trigger its print
  // dialog, so the user can "Save as PDF" a clean email-only copy (no app
  // chrome). Clones the live .ws-email subtree (styles + resolved image src's)
  // into a minimal standalone document; prints after images settle. Falls back
  // to printing nothing destructive on any failure (never touches the pane).
  function _printEmailCopy(box, title) {
    try {
      var email = box && box.querySelector(".ws-email");
      if (!email) return;
      // Clone and strip the in-pane print button from the copy.
      var clone = email.cloneNode(true);
      try { var b = clone.querySelector(".ws-email-print"); if (b) b.remove(); } catch (e) {}
      // Pull the scoped <style> the pane injected (it lives as a sibling or in
      // box) so the printed copy renders identically. Grab the first <style> in
      // box that mentions .ws-email.
      var css = "";
      try {
        var styles = box.querySelectorAll("style");
        for (var i = 0; i < styles.length; i++) {
          if (/\.ws-email\b/.test(styles[i].textContent || "")) { css = styles[i].textContent; break; }
        }
      } catch (e) {}
      var w = window.open("", "_blank", "noopener,width=820,height=900");
      if (!w) return;   // popup blocked — do nothing (no pane disruption)
      var safeTitle = String(title || "email").replace(/[<>&]/g, "");
      var doc = w.document;
      doc.open();
      doc.write('<!doctype html><html><head><meta charset="utf-8">' +
        '<title>' + safeTitle + '</title><style>' + css +
        // Make the printed copy fill the page (strip the pane-fit max-width desk).
        '.ws-email{max-width:none !important;margin:0 !important;padding:16px 20px !important}' +
        'body{margin:0}</style></head><body>' + clone.outerHTML + '</body></html>');
      doc.close();
      // Print once images have loaded (or after a short cap) so nothing prints
      // blank. Close the helper window after the print dialog is dismissed.
      var done = false;
      var fire = function () {
        if (done) return; done = true;
        try { w.focus(); w.print(); } catch (e) {}
        try { setTimeout(function () { w.close(); }, 300); } catch (e) {}
      };
      try {
        var imgs = doc.images || [];
        var pending = 0;
        for (var k = 0; k < imgs.length; k++) {
          if (!imgs[k].complete) {
            pending++;
            imgs[k].addEventListener("load", function () { if (--pending <= 0) fire(); });
            imgs[k].addEventListener("error", function () { if (--pending <= 0) fire(); });
          }
        }
        if (pending === 0) setTimeout(fire, 150);
        else setTimeout(fire, 2500);   // hard cap so a stuck image never blocks print
      } catch (e) { setTimeout(fire, 300); }
    } catch (e) { /* never disrupt the preview on a print failure */ }
  }

