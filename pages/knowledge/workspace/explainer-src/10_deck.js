  // Converter deck DOM, scaling and paragraph motion, independent of playback.
  function _createExplainerDeck({html, rawUrl}) {
    var elScaler = null, elStage = null, scope = null;
    var highlightTimers = new Set();
      var doc = new DOMParser().parseFromString(html, "text/html");
      var pageByNum = Object.create(null), bodyParas = Object.create(null), titleByNum = Object.create(null), chromeMax = Object.create(null), order = [];
      [].forEach.call(doc.querySelectorAll(".page[data-page]"), function (pg) {
        var num = parseInt(pg.getAttribute("data-page") || "0", 10);
        pageByNum[num] = pg; order.push(num);
        var tt = pg.querySelector('[data-zone="title"]');
        titleByNum[num] = tt ? (tt.textContent || "").replace(/\s+/g, " ").trim() : ("Slide " + num);
        bodyParas[num] = [].slice.call(pg.querySelectorAll('[data-para]'));
      });

    function mount(scaler, stage) {
      if (scope) scope.destroy();
      elScaler = scaler; elStage = stage;
      scope = AppUILifecycle.createViewScope({host: scaler});
      scope.add(function () { highlightTimers.forEach(clearTimeout); highlightTimers.clear(); });
      // Lift the converter's <style> into the pane (scoped enough: its selectors
      // target .page/[data-zone] which only exist inside our scaler), resolve the
      // deck's relative image refs to /v1/vfs/raw, and mount every .page absolutely
      // stacked inside the scaler (only the active one shown).
      [].forEach.call(doc.querySelectorAll("style"), function (st) { elScaler.appendChild(st.cloneNode(true)); });
      function _fixImgs(root) {
        [].forEach.call(root.querySelectorAll("img[src],image[*|href]"), function (im) {
          var a = im.getAttribute("src") || im.getAttribute("xlink:href") || im.getAttribute("href") || "";
          if (!a || /^(data:|https?:|blob:|#|\/)/i.test(a)) return;
          var u = rawUrl(a);
          if (im.hasAttribute("src")) im.setAttribute("src", u); else im.setAttribute("xlink:href", u);
        });
      }
      order.forEach(function (num) {
        var node = document.importNode(pageByNum[num], true);
        node.style.position = "absolute"; node.style.left = "0"; node.style.top = "0";
        node.style.margin = "0"; node.style.boxShadow = "none"; node.style.display = "none";
        node.setAttribute("data-xp-page", num);
        _fixImgs(node);
        // re-point the live bodyParas/pageByNum at the MOUNTED clone.
        // Cue indices in the sidecar are authored against the FLAT, document-order
        // list of ALL [data-para] nodes on the page (title/chrome included) — the
        // same index space the explainer's vision-realignment targets. So motion
        // targets must be that same flat list, NOT a body-zone-only subset, or the
        // reveal/highlight indices land on the wrong (or no) paragraph.
        pageByNum[num] = node;
        bodyParas[num] = [].slice.call(node.querySelectorAll('[data-para]'));
        // Highest flat index that is NOT body content (title/footer/chrome). A
        // reveal/title cue must never hide these, so they define a floor below
        // which paragraphs always stay visible.
        chromeMax[num] = -1;
        bodyParas[num].forEach(function (pp, i) {
          var z = pp.closest ? pp.closest('[data-zone]') : null;
          var zn = z ? z.getAttribute("data-zone") : null;
          if (zn !== "body") chromeMax[num] = i;
        });
        elScaler.appendChild(node);
      });


      try {
        var observer = new ResizeObserver(fit);
        observer.observe(elStage);
        scope.add(function () { observer.disconnect(); });
      } catch (_) {}
    }
      function fit() {
        if (!scope || !scope.current()) return;
        var r = elStage.getBoundingClientRect();
        var pad = 28;
        var sc = Math.min((r.width - pad) / 1280, (r.height - pad) / 720);
        if (!(sc > 0) || !isFinite(sc)) sc = 0.3;
        elScaler.style.transform = "scale(" + sc + ")";
      }
      function showSlide(num) {
        if (!scope || !scope.current()) return;
        order.forEach(function (n) { if (pageByNum[n]) pageByNum[n].style.display = (n === num) ? "block" : "none"; });
        fit();
      }
      function applyMotion(c, motionEnabled) {
        if (!scope || !scope.current()) return;
        var paras = bodyParas[c.slide] || [];
        var floor = (chromeMax[c.slide] == null ? -1 : chromeMax[c.slide]);
        var act = c.action || "none", m = act.match(/^(reveal|highlight):(\d+)$/);
        function setPend(el, pend) { if (!el) return; el.style.transition = "opacity .4s,transform .4s,background-color .4s"; el.style.opacity = pend ? "0" : "1"; el.style.transform = pend ? "translateY(8px)" : "none"; }
        // Reveal up to (and including) index `up`; chrome/title paras (index
        // <= floor) are ALWAYS visible so a reveal/title cue never hides them.
        function revealUpTo(up) { paras.forEach(function (el, i) { setPend(el, !(i <= floor || i <= up)); }); }
        if (!motionEnabled) { paras.forEach(function (el) { setPend(el, false); }); }
        else if (m && m[1] === "reveal") { revealUpTo(+m[2]); }
        else if (m && m[1] === "highlight") { revealUpTo(+m[2]); }
        else if (act === "title") { revealUpTo(floor); }
        else { paras.forEach(function (el) { setPend(el, false); }); }
        if (m && m[1] === "highlight") { var t = paras[+m[2]]; if (t) { setPend(t, false); t.style.background = "rgba(88,101,242,.28)"; var timer = setTimeout(function () { highlightTimers.delete(timer); if (scope.current()) t.style.background = "transparent"; }, 1400); highlightTimers.add(timer); } }
      }

    return {order: order, titles: titleByNum, mount: mount, fit: fit,
      showSlide: showSlide, applyMotion: applyMotion,
      destroy: function () { if (scope) scope.destroy(); }};
  }
