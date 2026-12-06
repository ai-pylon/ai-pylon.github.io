  function pickElement(cb) {
    var box = document.createElement("div");
    box.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;border:2px solid var(--accent,#5865f2);background:color-mix(in srgb,var(--accent,#5865f2) 15%,transparent);border-radius:3px;transition:all .03s";
    var tip = document.createElement("div");
    tip.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;background:#111;color:#fff;font:11px/1.4 monospace;padding:2px 6px;border-radius:4px;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    document.body.appendChild(box); document.body.appendChild(tip);
    var cur = null;
    function cssSelector(el) {
      // Prefer an id; else a short path of tag + nth-of-type up to 4 levels,
      // using a class token when present (first class only, to stay stable).
      if (el.id) return "#" + el.id;
      var parts = [], node = el, depth = 0;
      while (node && node.nodeType === 1 && node !== document.body && depth < 4) {
        var sel = node.tagName.toLowerCase();
        var cls = (node.className && typeof node.className === "string")
          ? node.className.trim().split(/\s+/)[0] : "";
        if (cls) sel += "." + cls;
        var parent = node.parentNode;
        if (parent) {
          var sibs = [].slice.call(parent.children).filter(function (c) { return c.tagName === node.tagName; });
          if (sibs.length > 1) sel += ":nth-of-type(" + (sibs.indexOf(node) + 1) + ")";
        }
        parts.unshift(sel);
        if (node.id) { parts[0] = "#" + node.id; break; }
        node = node.parentNode; depth++;
      }
      return parts.join(" > ");
    }
    function onMove(e) {
      var el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === box || el === tip) return;
      cur = el;
      var r = el.getBoundingClientRect();
      box.style.left = r.left + "px"; box.style.top = r.top + "px";
      box.style.width = r.width + "px"; box.style.height = r.height + "px";
      var sel = cssSelector(el);
      var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
      tip.textContent = sel + (txt ? ("  “" + (txt.length > 50 ? txt.slice(0, 50) + "…" : txt) + "”") : "");
      tip.style.left = Math.min(window.innerWidth - 10 - tip.offsetWidth, r.left) + "px";
      tip.style.top = Math.max(2, r.top - 20) + "px";
    }
    function cleanup() {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      box.remove(); tip.remove();
    }
    function onClick(e) {
      e.preventDefault(); e.stopPropagation();
      var el = cur || document.elementFromPoint(e.clientX, e.clientY);
      cleanup();
      if (!el) { cb(null); return; }
      var r = el.getBoundingClientRect();
      cb({
        selector: cssSelector(el),
        text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200),
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
      });
    }
    function onKey(e) { if (e.key === "Escape") { cleanup(); cb(null); } }
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  }
