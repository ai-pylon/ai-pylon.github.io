// explainer.js — the sysdoc-video-explainer previewer, LAZY-LOADED on demand
// (IMPROVEMENTS_NEXT #1). This is a specialized previewer for a .explainer.json
// sidecar (a narrated slide-deck player). It used to be ~28 KB of body compiled
// EAGERLY into the core app.js (src/18_preview_explainer_*.js +
// src/19_preview2_explainer.js); now the core keeps only a tiny DECLARATIVE
// registration (id/match/sniff + renderUrl) and this script is fetched the
// first time a .explainer.json is actually previewed. On load it attaches the
// real render fn via the previewer registry's renderUrl seam
// (src/15_preview2c_dispatch.js): window.RemoteWsPreviewers.register({id},fn).
//
// Built from explainer-src/*.js by build_app_js.py (page_assets) into a plain
// self-registering IIFE — NOT an ES module (renderUrl scripts are <script>
// loads, unlike the AppUILazyFeature dialog bundles). Deps are globals already
// present when a preview runs: window.RemoteWsPreviewers, AppUILifecycle,
// DOMParser, fetch. `esc` is defined locally here (the core partial's `esc` is
// not in this script's scope).
(function () {
  "use strict";
  var registry = (typeof window !== "undefined") && window.RemoteWsPreviewers;
  if (!registry || typeof registry.register !== "function") return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;";
    });
  }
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
  // Own one cue's audio/fallback timer; stopped cues cannot advance a new one.
  function _createExplainerPlayback({rawUrl, onAdvance, createAudio = source => new Audio(source),
    schedule = setTimeout, unschedule = clearTimeout}) {
    var audio = null, timer = null, generation = 0, destroyed = false;
    function stop() {
      generation++;
      if (audio) {
        audio.onended = null;
        try { audio.pause(); } catch (_) {}
        audio = null;
      }
      if (timer !== null) unschedule(timer);
      timer = null;
    }
    function play(cue, enabled) {
      stop();
      if (destroyed) return;
      var version = generation;
      function current() { return !destroyed && version === generation; }
      function advance() {
        if (!current()) return;
        stop();
        onAdvance();
      }
      function fallback() {
        if (!current()) return;
        if (timer !== null) unschedule(timer);
        var duration = (cue ? cue.dur : 2) * 1000;
        timer = schedule(function () { if (!current()) return; timer = null; advance(); }, Math.max(500, duration));
      }
      if (enabled && cue && cue.file) {
        try {
          audio = createAudio(rawUrl(cue.file));
          audio.onended = advance;
          Promise.resolve(audio.play()).catch(fallback);
        } catch (_) { fallback(); }
      } else fallback();
    }
    return {play: play, stop: stop, destroy: function () { destroyed = true; stop(); }};
  }
  // A minimal raw-text fallback (the core's _rawFallback is not in this script's
  // scope). Used when the sidecar can't be parsed / is incomplete, matching the
  // original behaviour (show the JSON as text).
  function _rawFallback(ctx) {
    try {
      ctx.box.innerHTML = "";
      var pre = document.createElement("pre");
      pre.style.cssText = "white-space:pre-wrap;word-break:break-word;padding:10px;margin:0;font:12px ui-monospace,monospace";
      pre.textContent = String(ctx.src == null ? "" : ctx.src);
      ctx.box.appendChild(pre);
    } catch (e) {
      try { ctx.box.textContent = String(ctx.src || ""); } catch (_) {}
    }
  }

  // ---------- sysdoc-video-explainer sidecar (.explainer.json) -----------
  // A loose JSON sidecar that augments a sibling .md "base" with a cue timeline
  // (schema 3: cues[lang] structure + audio[lang] voice/timing, separated). We
  // render an inline NARRATED PLAYER. The SLIDE itself is rendered by the
  // sysdoc-converter (POST /v1/vfs/preview on the sibling .md → real per-slide
  // HTML with .page[data-page] + [data-para] anchors), NOT by a home-grown md
  // parser — so the slide looks exactly like the deck. The cue engine then
  // drives that real DOM: show the slide for cue.slide, reveal/highlight the
  // converter's [data-para] body nodes by 0-based index, show the subtitle, and
  // stream the per-cue mp3 (sibling via /v1/vfs/raw). Language switch is in-file.
  function _expEsc(s) { return esc(s); }
  // normalize ANY sidecar schema to v3 { cues:{lang:[]}, audio:{lang:{...}} }
  function _expNormalize(man) {
    if (man && man.cues && !Array.isArray(man.cues)) return man;
    var cues = {}, audio = {};
    function fromTrack(lang, tr) {
      cues[lang] = (tr.cues || []).map(function (c) { return { slide: c.slide, action: c.action || "none", say: c.say || "" }; });
      var timing = (tr.cues || []).map(function (c) { return { file: c.file || "", start: c.start || 0, end: c.end || 0, dur: c.dur || 0 }; });
      if (timing.some(function (e) { return e.file; })) audio[lang] = { voice: tr.voice || "", dir: tr.audio_dir || "", total: tr.total || 0, timing: timing };
    }
    if (man && man.tracks) { Object.keys(man.tracks).forEach(function (l) { fromTrack(l, man.tracks[l]); }); }
    else { var l = (man && man.lang) || "en"; fromTrack(l, man || {}); }
    return { base: man && man.base, title: man && man.title,
             default_lang: (man && man.default_lang) || (man && man.lang) || Object.keys(cues)[0] || "en",
             langs: Object.keys(cues), cues: cues, audio: audio };
  }
  registry.register({
    id: "explainer", label: "Explainer",
    match: function (n) { return /\.explainer\.json$/i.test(String(n || "")); },
    applies: { ext: ["json"] },
    sniff: function (text, n) {
      if (!/\.json$/i.test(String(n || ""))) return false;
      var s = String(text || "");
      return s.indexOf('"sysdoc-video-explainer"') >= 0 && (/"cues"\s*:/.test(s) || /"tracks"\s*:/.test(s));
    }
  }, function (ctx) {
    var man;
    try { man = _expNormalize(JSON.parse(ctx.src)); } catch (e) { return _rawFallback(ctx); }
    if (!man.base || !man.cues || !Object.keys(man.cues).length) { return _rawFallback(ctx); }
    // resolve siblings relative to the sidecar's own directory
    var p = String(ctx.path || "");
    var dir = p.indexOf("/") >= 0 ? p.slice(0, p.lastIndexOf("/")) : "";
    function sib(rel) { return dir ? (dir + "/" + String(rel || "")) : String(rel || ""); }
    function rawUrl(rel) { return ctx.api("/v1/vfs/raw") + "?url=" + encodeURIComponent(ctx.sshUrl(sib(rel))); }
    // Render the SLIDE deck via the sysdoc-converter (same endpoint the sysdoc
    // previewer uses) so the slide looks like the real deck.
    ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Rendering slides via sysdoc-converter…</div>';
    fetch(ctx.api("/v1/vfs/preview"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: ctx.sshUrl(sib(man.base)) }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok || !j.html) throw new Error((j && j.error) || "converter returned no slide HTML (is the sysdoc_editor daemon running?)");
        _expBuildPlayer(ctx, man, j.html, rawUrl);
      })
      .catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">explainer: ' + esc(String(e.message || e)) + '</div>'; });
  });

  function _expFmt(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function _expBuildPlayer(ctx, man, deckHtml, rawUrl) {
    // Bounded flex column so the scaled slide + bar get a real height.
    try { if (ctx.box && ctx.box.style) { ctx.box.style.display = "flex"; ctx.box.style.flexDirection = "column"; ctx.box.style.overflow = "hidden"; } } catch (e) {}
    // Parse the converter HTML into a detached document; lift its <style> into
    // the pane and collect the .page[data-page] nodes + per-page [data-para]
    // body nodes (the cue motion targets, 0-based within data-zone="body").
    var deck = _createExplainerDeck({html: deckHtml, rawUrl: rawUrl});
    var order = deck.order, titleByNum = deck.titles;

    var langs = man.langs, curLang = man.default_lang;
    function cuesFor(lang) {
      var struct = man.cues[lang] || [], aud = man.audio[lang] || null, timing = (aud && aud.timing) || [], t = 0;
      return struct.map(function (c, i) {
        var tm = timing[i];
        if (!tm) { var w = Math.max(1, (c.say || "").split(/\s+/).length); var d = Math.max(1.5, w / 165 * 60); tm = { file: "", start: t, end: t + d, dur: d }; t += d + 0.5; }
        return { slide: c.slide, action: c.action || "none", say: c.say || "", file: tm.file || "", start: tm.start, end: tm.end, dur: tm.dur };
      });
    }
    function totalFor(lang) { var a = man.audio[lang]; if (a && a.total) return a.total; var cc = cuesFor(lang); return cc.length ? cc[cc.length - 1].end : 0; }
    var cues = cuesFor(curLang), ci = 0, playing = false, shownSlide = null;

    var langSel = langs.length > 1 ? ('<label style="color:var(--text-muted,#949ba4);font-size:12px">Lang <select class="xp-lang" style="background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);border:1px solid var(--border,#3f4147);border-radius:4px;padding:2px 4px">' +
      langs.map(function (l) { return '<option value="' + _expEsc(l) + '"' + (l === curLang ? " selected" : "") + ">" + _expEsc(l.toUpperCase()) + "</option>"; }).join("") + "</select></label>") : "";
    ctx.box.innerHTML =
      '<div class="xp-wrap" style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column;background:var(--bg-primary,#1e1f22)">' +
        '<div class="xp-head" style="flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--border,#3f4147);font-size:13px">' +
          '<button class="xp-btn xp-prev" title="Prev">⏮</button><button class="xp-btn xp-play" title="Play/Pause">▶</button><button class="xp-btn xp-next" title="Next">⏭</button>' +
          '<span class="xp-time" style="font-family:ui-monospace,monospace;color:var(--text-muted,#949ba4)">0:00 / ' + _expFmt(totalFor(curLang)) + '</span>' +
          '<span class="xp-title" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-primary,#e3e5e8)">' + _expEsc(man.title || titleByNum[order[0]] || "") + '</span>' +
          langSel +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px"><input type="checkbox" class="xp-audio" checked> Audio</label>' +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px"><input type="checkbox" class="xp-motion" checked> Motion</label>' +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px"><input type="checkbox" class="xp-slides" checked> Slides</label>' +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px"><input type="checkbox" class="xp-cap-side" checked> Captions</label>' +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px"><input type="checkbox" class="xp-cap-over" checked> Caption overlay</label>' +
          '<label style="color:var(--text-muted,#949ba4);font-size:12px" title="Auto-hide this bar in fullscreen after a few seconds idle"><input type="checkbox" class="xp-autohide"> Auto-hide bar</label>' +
          '<button class="xp-btn xp-full" title="Fullscreen">⛶</button>' +
        '</div>' +
        '<div class="xp-body" style="flex:1 1 auto;min-height:0;display:flex">' +
          '<div class="xp-chapters" style="width:180px;flex:0 0 auto;overflow-y:auto;border-right:1px solid var(--border,#3f4147);padding:6px 0"></div>' +
          '<div class="xp-stage" style="flex:1 1 auto;min-width:0;position:relative;display:flex;align-items:center;justify-content:center;padding:14px;overflow:hidden;background:#333">' +
            '<div class="xp-scaler" style="position:relative;width:1280px;height:720px;flex:0 0 auto;transform-origin:center center;background:#fff;box-shadow:0 10px 40px rgba(0,0,0,.5)"></div>' +
            '<div class="xp-sub" style="position:absolute;left:14px;right:14px;bottom:10px;display:flex;justify-content:center;pointer-events:none"><span style="max-width:92%;padding:8px 14px;border-radius:8px;background:rgba(0,0,0,.82);color:#fff;font-size:14px;text-align:center;opacity:0;transition:opacity .25s"></span></div>' +
          '</div>' +
          '<div class="xp-script" style="width:240px;flex:0 0 auto;overflow-y:auto;border-left:1px solid var(--border,#3f4147);padding:6px 0"></div>' +
        '</div>' +
      '</div>';
    [].forEach.call(ctx.box.querySelectorAll(".xp-btn"), function (b) { b.style.cssText = "background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);border:1px solid var(--border,#3f4147);border-radius:6px;padding:4px 9px;cursor:pointer;font-size:13px"; });

    var elScaler = ctx.box.querySelector(".xp-scaler"), elStage = ctx.box.querySelector(".xp-stage");
    var elSub = ctx.box.querySelector(".xp-sub"), elSubTx = elSub.querySelector("span");
    var elTime = ctx.box.querySelector(".xp-time"), elPlay = ctx.box.querySelector(".xp-play");
    var elChap = ctx.box.querySelector(".xp-chapters"), elScript = ctx.box.querySelector(".xp-script");
    var cbAudio = ctx.box.querySelector(".xp-audio"), cbMotion = ctx.box.querySelector(".xp-motion"), selLang = ctx.box.querySelector(".xp-lang");
    var cbSlides = ctx.box.querySelector(".xp-slides"), cbCapSide = ctx.box.querySelector(".xp-cap-side"), cbCapOver = ctx.box.querySelector(".xp-cap-over");
    var cbAutoHide = ctx.box.querySelector(".xp-autohide");

    deck.mount(elScaler, elStage);
    var playerScope = AppUILifecycle.createViewScope({host: ctx.box.querySelector(".xp-wrap")});
    playerScope.add(deck);
    var playback = _createExplainerPlayback({rawUrl: rawUrl,
      onAdvance: function () { if (playing && playerScope.current()) step(1); }
    });
    playerScope.add(playback);
    playerScope.add(function () { playing = false; });
    var fit = deck.fit;
    function showSlide(num) { deck.showSlide(num); shownSlide = num; }
    function applyMotion(cue) { deck.applyMotion(cue, cbMotion.checked); }
    function show(i, seek) {
      if (!playerScope.current()) return;
      if (i < 0 || i >= cues.length) return;
      ci = i; var c = cues[i];
      if (c.slide !== shownSlide) showSlide(c.slide);
      applyMotion(c);
      elSubTx.textContent = c.say || ""; elSubTx.style.opacity = "1";
      elTime.textContent = _expFmt(c.start) + " / " + _expFmt(totalFor(curLang));
      [].forEach.call(ctx.box.querySelectorAll(".xp-sc"), function (e) { e.style.background = e.getAttribute("data-i") === String(i) ? "rgba(88,101,242,.18)" : "transparent"; });
      [].forEach.call(ctx.box.querySelectorAll(".xp-ch"), function (e) { e.style.background = e.getAttribute("data-slide") === String(c.slide) ? "rgba(88,101,242,.18)" : "transparent"; });
      if (seek) { stopAudio(); if (playing) playFrom(i); }
    }
    function stopAudio() { playback.stop(); }
    function playFrom(i) { playback.play(cues[i], cbAudio.checked); }
    function step(d) { if (!playerScope.current()) return; var n = ci + d; if (n >= cues.length) { pause(); return; } if (n < 0) return; show(n, true); }
    function play() { if (!playerScope.current()) return; if (playing) return; playing = true; elPlay.textContent = "⏸"; playFrom(ci); }
    function pause() { playing = false; elPlay.textContent = "▶"; stopAudio(); }
    function rebuild() {
      elChap.innerHTML = ""; elScript.innerHTML = "";
      var nums = []; cues.forEach(function (c) { if (nums.indexOf(c.slide) < 0) nums.push(c.slide); });
      nums.forEach(function (num) {
        var fc = cues.findIndex(function (c) { return c.slide === num; });
        var d = document.createElement("div"); d.className = "xp-ch"; d.setAttribute("data-slide", num);
        d.style.cssText = "display:flex;gap:7px;padding:5px 9px;cursor:pointer;font-size:12px;color:var(--text-primary,#e3e5e8)";
        d.innerHTML = '<span style="font-family:ui-monospace,monospace;font-size:10px;color:var(--text-muted,#949ba4);min-width:15px;text-align:right">' + num + "</span><span>" + _expEsc(titleByNum[num] || ("Slide " + num)) + "</span>";
        d.onclick = function () { show(fc, true); };
        elChap.appendChild(d);
      });
      var last = null;
      cues.forEach(function (c, i) {
        if (c.slide !== last) { var hd = document.createElement("div"); hd.style.cssText = "color:var(--accent,#7aa2f7);font-size:10px;font-family:ui-monospace,monospace;padding:9px 12px 2px;text-transform:uppercase"; hd.textContent = "▸ Slide " + c.slide; elScript.appendChild(hd); last = c.slide; }
        var d = document.createElement("div"); d.className = "xp-sc"; d.setAttribute("data-i", i);
        d.style.cssText = "padding:5px 12px;cursor:pointer;font-size:12px;color:var(--text-primary,#e3e5e8)";
        d.innerHTML = '<div style="font-family:ui-monospace,monospace;font-size:10px;color:var(--text-muted,#949ba4)">' + _expFmt(c.start) + " · " + _expEsc(c.action) + "</div><div>" + _expEsc(c.say) + "</div>";
        d.onclick = function () { show(i, true); };
        elScript.appendChild(d);
      });
      var hasAudio = cues.some(function (c) { return c.file; });
      cbAudio.disabled = !hasAudio; if (!hasAudio) cbAudio.checked = false;
    }
    function useTrack(lang) {
      if (!man.cues[lang]) return;
      pause(); curLang = lang; cues = cuesFor(lang); shownSlide = null; rebuild(); show(Math.min(ci, cues.length - 1), true);
    }
    ctx.box.querySelector(".xp-play").onclick = function () { playing ? pause() : play(); };
    ctx.box.querySelector(".xp-prev").onclick = function () { step(-1); };
    ctx.box.querySelector(".xp-next").onclick = function () { step(1); };
    cbMotion.onchange = function () { if (cues[ci]) applyMotion(cues[ci]); };
    function applyChrome() {
      if (elChap) elChap.style.display = cbSlides.checked ? "" : "none";
      if (elScript) elScript.style.display = cbCapSide.checked ? "" : "none";
      if (elSub) elSub.style.display = cbCapOver.checked ? "" : "none";
      fit();
    }
    cbSlides.onchange = applyChrome;
    cbCapSide.onchange = applyChrome;
    cbCapOver.onchange = applyChrome;
    if (selLang) selLang.onchange = function () { useTrack(selLang.value); };
    // Fullscreen the whole player (slide + bar). Re-fit the scaler on enter/exit.
    var elWrap = ctx.box.querySelector(".xp-wrap"), elFull = ctx.box.querySelector(".xp-full");
    var elHead = ctx.box.querySelector(".xp-head");
    var _isFs = function () { return document.fullscreenElement === elWrap; };

    // --- Toolbar auto-hide (fullscreen only, opt-in) ------------------------
    // When enabled AND fullscreen, the top bar fades out after a few seconds of
    // no pointer movement and reappears on any mouse move / key. A subtle
    // transition avoids a jarring pop. Never hides outside fullscreen.
    var _hideTimer = null;
    playerScope.add(function () { clearTimeout(_hideTimer); });
    function _barShow() {
      if (!playerScope.current()) return;
      if (!elHead) return;
      elHead.style.transition = "opacity .25s,transform .25s";
      elHead.style.opacity = "1"; elHead.style.transform = "none"; elHead.style.pointerEvents = "";
      // Restore the bar's LAYOUT space (see _barHide): clear the collapse so it
      // re-occupies its row again.
      elHead.style.height = ""; elHead.style.minHeight = ""; elHead.style.paddingTop = "";
      elHead.style.paddingBottom = ""; elHead.style.marginBottom = ""; elHead.style.overflow = "";
      elHead.style.borderBottomWidth = "";
    }
    function _barHide() {
      if (!playerScope.current()) return;
      if (!elHead) return;
      elHead.style.transition = "opacity .4s,transform .4s,height .4s,padding .4s";
      elHead.style.opacity = "0"; elHead.style.transform = "translateY(-100%)"; elHead.style.pointerEvents = "none";
      // COLLAPSE the bar's LAYOUT too — fading alone left a ~40px empty gap at
      // the top (the bar is flex:0 0 auto, so opacity:0 still reserves its
      // height). Zero the box so the slide reclaims the full viewport in
      // fullscreen (the reported "auto-hide bar not removing bar space"). The
      // slide re-fits via the mousemove/fullscreenchange `fit()` calls.
      elHead.style.height = "0"; elHead.style.minHeight = "0"; elHead.style.paddingTop = "0";
      elHead.style.paddingBottom = "0"; elHead.style.marginBottom = "0"; elHead.style.overflow = "hidden";
      elHead.style.borderBottomWidth = "0";
      try { setTimeout(function () { if (typeof fit === "function") fit(); }, 420); } catch (e) {}
    }
    function _armAutoHide() {
      if (!playerScope.current()) return;
      clearTimeout(_hideTimer);
      if (cbAutoHide && cbAutoHide.checked && _isFs()) {
        _hideTimer = setTimeout(_barHide, 2600);
      }
    }
    function _wakeBar() { _barShow(); _armAutoHide(); }
    // Pointer activity inside the player wakes the bar and re-arms the timer.
    if (elWrap) playerScope.listen(elWrap, "mousemove", _wakeBar);
    if (cbAutoHide) cbAutoHide.onchange = function () {
      if (cbAutoHide.checked) { _armAutoHide(); } else { clearTimeout(_hideTimer); _barShow(); }
    };

    // --- Arrow-key navigation ----------------------------------------------
    // ←/PageUp = previous cue, →/PageDown/Space = next cue, Home/End = first/
    // last. Only acts when THIS player is fullscreen (so it never hijacks keys
    // while the user is elsewhere on the page). Also wakes the auto-hidden bar.
    function _onKey(e) {
      if (!_isFs()) return;
      var k = e.key;
      if (k === "ArrowRight" || k === "PageDown") { e.preventDefault(); step(1); _wakeBar(); }
      else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); step(-1); _wakeBar(); }
      else if (k === " " || k === "Spacebar") { e.preventDefault(); playing ? pause() : play(); _wakeBar(); }
      else if (k === "Home") { e.preventDefault(); show(0, true); _wakeBar(); }
      else if (k === "End") { e.preventDefault(); show(cues.length - 1, true); _wakeBar(); }
      else if (k === "Escape") { /* browser exits fullscreen itself */ }
    }
    playerScope.listen(document, "keydown", _onKey);

    // --- Mouse-wheel navigation --------------------------------------------
    // Scrolling the wheel over the SLIDE stage steps cues (down/right = next,
    // up/left = prev), matching the ←/→ keys — a natural "flip through slides"
    // gesture, especially in fullscreen. Debounced so one physical notch = one
    // step (trackpads/precise wheels emit many small deltas). Bound to the
    // stage/scaler so wheeling over the chapters sidebar still scrolls it.
    var _wheelAccum = 0, _wheelLock = 0;
    var _elStage = ctx.box.querySelector(".xp-stage") || elWrap;
    if (_elStage) {
      playerScope.listen(_elStage, "wheel", function (e) {
        var d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) ? e.deltaY : e.deltaX;
        if (!d) return;
        e.preventDefault();                 // don't scroll the pane; we navigate
        var now = Date.now();
        if (now < _wheelLock) return;       // one step per ~250ms burst
        _wheelAccum += d;
        if (Math.abs(_wheelAccum) < 12) return;   // ignore tiny jitter
        var dir = _wheelAccum > 0 ? 1 : -1;
        _wheelAccum = 0; _wheelLock = now + 250;
        try { step(dir); } catch (x) {}
        _wakeBar();
      }, { passive: false });
    }

    if (elFull && elWrap) {
      elFull.onclick = function () {
        try {
          if (document.fullscreenElement) { document.exitFullscreen(); }
          else if (elWrap.requestFullscreen) { elWrap.requestFullscreen(); }
          else if (elWrap.webkitRequestFullscreen) { elWrap.webkitRequestFullscreen(); }
        } catch (e) {}
      };
      var _onFsChange = function () {
        var on = _isFs();
        elFull.textContent = on ? "✕" : "⛶";
        // in fullscreen the wrap IS the viewport, so give it a solid bg
        elWrap.style.background = "var(--bg-primary,#1e1f22)";
        if (on) { _wakeBar(); } else { clearTimeout(_hideTimer); _barShow(); }
        setTimeout(fit, 60);
      };
      playerScope.listen(document, "fullscreenchange", _onFsChange);
    }
    rebuild(); show(0, false); applyChrome(); setTimeout(fit, 60);
  }
})();
