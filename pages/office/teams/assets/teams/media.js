// Teams media rendering, image cache and lazy loading; owns no page state.
import { esc, callOp } from './helpers.js';

export function createMedia() {
  function attachHtml(files) {
    if (!files || !files.length) return "";
    return '<div class="tm-files">' + files.map(function (f) {
      var icon = f.kind === "recording" ? "📹" : f.kind === "image" ? "🖼" : "📎";
      var meta = (f.meta && (f.meta.duration || f.meta.organizer))
        ? ' <span class="tm-file-meta">' +
          (f.meta.duration ? esc(f.meta.duration) : "") +
          (f.meta.organizer ? (f.meta.duration ? " · " : "") + esc(f.meta.organizer) : "") + '</span>' : "";
      var inner = icon + " " + esc(f.name || "attachment") + meta;
      return f.url ? '<a class="tm-file" href="' + esc(f.url) + '" target="_blank" rel="noopener">' + inner + '</a>'
                   : '<span class="tm-file">' + inner + '</span>';
    }).join("") + '</div>';
  }

  function imagesHtml(images) {
    if (!images || !images.length) return "";
    return '<div class="tm-imgs">' + images.map(function (im) {
      if (im.mode === "url") {
        // Public image (giphy/CDN) — load directly by URL.
        return '<img class="tm-img" src="' + esc(im.src) + '" alt="image" loading="lazy">';
      }
      // Local cached (auth) image — resolved to a data URI after render.
      var id = (im.src || "").replace(/^img\//, "");
      return '<img class="tm-img" data-img="' + esc(id) + '" alt="image" loading="lazy">';
    }).join("") + '</div>';
  }

  // Bounded (LRU) data-URI cache so a long session browsing many image chats
  // doesn't grow the JS heap without limit (TODO Perf — Client [P3]).
  var _imgCache = {}, _imgOrder = [], _IMG_CACHE_MAX = 120;
  function imgCacheSet(id, uri) {
    if (!_imgCache[id]) _imgOrder.push(id);
    _imgCache[id] = uri;
    while (_imgOrder.length > _IMG_CACHE_MAX) {
      var ev = _imgOrder.shift(); if (ev !== id) delete _imgCache[ev];
    }
  }

  // Lazy-resolve images: only fetch bytes for images scrolled into view
  // (TODO Perf — Images [P3]) and BATCH the fetch into a single teams.images op
  // (TODO Perf — Images [P1]) instead of one teams.image op per image.
  var _imgObserver = null;
  function imgObserver() {
    if (_imgObserver || !("IntersectionObserver" in window)) return _imgObserver;
    _imgObserver = new IntersectionObserver(function (ents) {
      var ready = [];
      ents.forEach(function (e) {
        if (e.isIntersecting) { ready.push(e.target); _imgObserver.unobserve(e.target); }
      });
      if (ready.length) fetchImageBatch(ready);
    }, { rootMargin: "300px" });
    return _imgObserver;
  }

  async function fetchImageBatch(els) {
    var need = [], map = {};
    els.forEach(function (el) {
      var id = el.getAttribute("data-img");
      if (!id || el.getAttribute("data-done")) return;
      el.setAttribute("data-done", "1");
      if (_imgCache[id]) { el.src = _imgCache[id]; return; }
      (map[id] = map[id] || []).push(el);
      need.push(id);
    });
    if (!need.length) return;
    var r = await callOp("images", { ids: need });
    var imgs = (r && r.ok && r.images) || {};
    need.forEach(function (id) {
      var got = imgs[id];
      (map[id] || []).forEach(function (el) {
        if (got && got.content_b64) {
          var uri = "data:" + (got.content_type || "image/jpeg") + ";base64," + got.content_b64;
          imgCacheSet(id, uri); el.src = uri;
        } else { el.alt = "(image unavailable)"; el.classList.add("tm-img-err"); }
      });
    });
  }

  function resolveImages(root) {
    var ob = imgObserver();
    var pend = root.querySelectorAll("img.tm-img[data-img]:not([data-done])");
    if (ob) {
      // Observe; the batch fetch fires as each image nears the viewport.
      pend.forEach(function (el) {
        if (_imgCache[el.getAttribute("data-img")]) {
          el.src = _imgCache[el.getAttribute("data-img")]; el.setAttribute("data-done", "1");
        } else { ob.observe(el); }
      });
    } else {
      fetchImageBatch(Array.prototype.slice.call(pend));   // no IO support → batch all
    }
    // Click any image → full-size lightbox.
    root.querySelectorAll("img.tm-img:not([data-lb])").forEach(function (el) {
      el.setAttribute("data-lb", "1");
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        if (el.src) openLightbox(el.src, el.alt);
      });
    });
  }

  function openLightbox(src, alt) {
    var ov = document.getElementById("tm-lightbox");
    if (ov) ov.remove();
    ov = document.createElement("div");
    ov.id = "tm-lightbox"; ov.className = "tm-lightbox";
    ov.innerHTML =
      '<div class="tm-lb-bar">' +
        '<span class="tm-lb-name">' + esc(alt || "image") + '</span>' +
        '<a class="tm-lb-dl" download="image" href="' + esc(src) + '" title="Download">⤓</a>' +
        '<a class="tm-lb-open" target="_blank" rel="noopener" href="' + esc(src) + '" title="Open in new tab">↗</a>' +
        '<button class="tm-lb-x" title="Close (Esc)">✕</button>' +
      '</div>' +
      '<img class="tm-lb-img" src="' + esc(src) + '" alt="' + esc(alt || "") + '">';
    function close() { ov.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") close(); }
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
    ov.querySelector(".tm-lb-x").addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    document.body.appendChild(ov);
  }
  return { attachHtml, imagesHtml, resolveImages };
}
