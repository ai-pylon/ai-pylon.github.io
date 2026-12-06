/* ai/vrs - target helpers bar (minimal hook; a later pass does the broader UX).
 *  - Preset: one-click selection ('All 3GPP', saved presets) -> ai/vrs.presets.resolve
 *  - + family: add the overflow notebooks ('... (2)') of the ticked collections -> ai/vrs.targets.expand
 *  - Save: keep the ticked collections as a named preset -> ai/vrs.presets.save
 *  - Suggest: no explicit targets? type the question and let the router propose EDITABLE collection chips -> ai/vrs.route
 * Needs window.VrsPage {current(), adopt(collections), status(msg)} from vrs.js.
 */
(function () {
  "use strict";
  function call(op, body) {
    return fetch("/v1/apps/ai/vrs/" + op, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function el(tag, text, css) { var e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; }
  // UI strings follow the page language (VrsUx.t / AppUII18n); English defaults when vrs_ux.js is absent
  function L(k, d) { var v = window.VrsUx ? window.VrsUx.t(k) : k; return v && v !== k ? v : d; }
  var current = null;
  function relabel() {
    if (!current) return;
    var c = current;
    c.preset.setAttribute("aria-label", L("preset_aria", "Selection preset"));
    if (c.preset.options.length) c.preset.options[0].text = L("preset", "Preset\u2026");
    c.family.textContent = L("family", "+ family"); c.family.title = L("family_title", "Also pick the overflow notebooks ('\u2026 (2)') of the ticked collections");
    c.save.textContent = L("save_preset", "Save as preset"); c.save.title = L("save_preset_title", "Keep the ticked collections as a named preset");
    c.ask.placeholder = L("route_ph", "Not sure which? Type the question\u2026"); c.ask.setAttribute("aria-label", L("route_aria", "Question to route"));
    c.suggest.textContent = L("suggest", "Suggest collections");
  }
  function create(page) {
    var bar = el("div", "", "display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:4px 8px;border-bottom:1px solid var(--border,#ddd);font-size:12px");
    bar.setAttribute("data-role", "vrs-targets-bar");
    var preset = el("select"); preset.setAttribute("aria-label", L("preset_aria", "Selection preset"));
    var family = el("button", L("family", "+ family")), save = el("button", L("save_preset", "Save as preset"));
    family.title = "Also pick the overflow notebooks ('… (2)') of the ticked collections";
    save.title = "Keep the ticked collections as a named preset";
    var ask = el("input"); ask.type = "text"; ask.placeholder = L("route_ph", "Not sure which? Type the question\u2026"); ask.style.cssText = "flex:1;min-width:160px";
    ask.setAttribute("aria-label", "Question to route");
    var suggest = el("button", L("suggest", "Suggest collections"));
    var chips = el("div", "", "display:none;flex-basis:100%;gap:6px;flex-wrap:wrap;align-items:center");
    bar.append(preset, family, save, ask, suggest, chips);

    function byUri(uris) {
      return call("collections", {}).then(function (r) {
        var by = {}; (r.collections || []).forEach(function (c) { by[c.uri] = c; });
        return uris.map(function (u) { return by[u]; }).filter(Boolean);
      });
    }
    function loadPresets() {
      return call("presets.list", {}).then(function (r) {
        preset.replaceChildren(new Option(L("preset", "Preset\u2026"), ""));
        (r.presets || []).forEach(function (p) { preset.appendChild(new Option(p.name, p.name)); });
      });
    }
    preset.addEventListener("change", function () {
      var name = preset.value; if (!name) return;
      call("presets.resolve", { name: name }).then(function (r) {
        preset.value = "";
        if (!r.ok) return page.status("Preset: " + (r._error || "failed"));
        page.adopt(r.collections || []);
        page.status(name + ": " + (r.collections || []).length + " collections" +
          (r.over_limit ? " - more than 20, untick some" : "") + ((r.unresolved || []).length ? " (" + r.unresolved.length + " not found)" : ""));
      });
    });
    family.addEventListener("click", function () {
      var t = page.current(); if (!t.length) return page.status("Tick a collection first");
      call("targets.expand", { uris: t.map(function (c) { return c.uri; }) }).then(function (r) {
        if (!r.ok) return page.status(r._error || "failed");
        if (!(r.added || []).length) return page.status("No overflow notebooks to add");
        byUri(r.uris).then(function (cols) { page.adopt(cols); page.status("Added " + r.added.map(function (a) { return a.title; }).join(", ")); });
      });
    });
    save.addEventListener("click", function () {
      var t = page.current(); if (!t.length) return page.status("Tick collections first");
      var name = window.prompt("Preset name", ""); if (!name) return;
      call("presets.save", { name: name, uris: t.map(function (c) { return c.uri; }), confirm: true }).then(function (r) {
        page.status(r.ok ? "Saved preset " + name : "Preset not saved: " + (r._error || "failed")); if (r.ok) loadPresets();
      });
    });
    function showChips(r) {
      chips.replaceChildren(); chips.style.display = "flex";
      if (!r.ok || !(r.suggestions || []).length) { chips.appendChild(el("span", r._error || "No collection looks relevant")); return; }
      chips.appendChild(el("span", "Suggested (" + r.via + ") - untick to drop:"));
      (r.suggestions || []).forEach(function (s) {
        var label = el("label", "", "display:inline-flex;gap:3px;align-items:center;border:1px solid var(--border,#ccc);border-radius:10px;padding:1px 8px");
        var cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.value = s.uri;
        label.title = (s.reason || "") + " [" + s.uri + "]";
        label.append(cb, document.createTextNode((s.title || s.uri) + " · " + (s.provider || "")));
        chips.appendChild(label);
      });
      var use = el("button", "Use these");
      use.addEventListener("click", function () {
        var picked = Array.prototype.filter.call(chips.querySelectorAll("input:checked"), function (i) { return i; }).map(function (i) { return i.value; });
        byUri(picked).then(function (cols) { if (cols.length) page.adopt(cols); chips.style.display = "none"; });
      });
      chips.appendChild(use);
    }
    suggest.addEventListener("click", function () {
      var q = ask.value.trim(); if (!q) return page.status("Type the question to route first");
      suggest.disabled = true; page.status("Choosing collections…");
      call("route", { question: q }).then(function (r) { suggest.disabled = false; page.status(""); showChips(r); });
    });
    loadPresets();
    current = {preset: preset, family: family, save: save, ask: ask, suggest: suggest}; relabel();
    return bar;
  }
  window.VrsTargetsBar = { create: create, relabel: relabel };
})();
