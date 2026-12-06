// 3GPP Messages / IEs view — structured protocol-spec IE/message browser.
// Drives knowledge/3gpp specs.ie (tool3rd-style structured elementList) +
// specs.section. Lets you pick an interface spec (NGAP 38.413, XnAP 38.423,
// F1AP 38.473, RRC 38.331), look up a message/IE by name or section, see its
// field table (presence/range/type/criticality/depth), and CLICK a referenced
// IE to drill into the message→IE→sub-IE tree (or expand it all at once).
(function () {
  "use strict";

  var INTERFACE_SPECS = [
    { id: "38.413", label: "NGAP (38.413) — gNB↔AMF / N2" },
    { id: "38.423", label: "XnAP (38.423) — gNB↔gNB / Xn" },
    { id: "38.473", label: "F1AP (38.473) — CU↔DU / F1" },
    { id: "38.463", label: "E1AP (38.463) — CU-CP↔CU-UP / E1" },
    { id: "38.331", label: "RRC (38.331) — ASN.1 IEs" },
    { id: "24.501", label: "NAS-5GS (24.501) — UE↔AMF / N1" },
    { id: "24.301", label: "NAS-EPS (24.301) — UE↔MME" },
  ];

  function create(opts) {
    var api = opts.api, esc = opts.esc, getContent = opts.getContent;
    var onNavigate = opts.onNavigate || function () {};
    var copyDeeplink = opts.copyDeeplink || function () {};
    var _stack = [];   // breadcrumb of {spec, section, name} for drill-down back-nav

    function panelHtml() {
      // The content TOP message-selection bar (spec dropdown + free-text query +
      // Open) was removed — navigation is now via the LEFT TREE + deep links, so
      // that bar was invalid/redundant. We keep a HIDDEN spec + expand state so
      // the rest of the controller (ref navigation, deep-link spec context,
      // recursive-expand toggle) keeps working without the visible controls.
      return '' +
        '<input type="hidden" id="ie-spec" value="38.413">' +
        '<input type="hidden" id="ie-expand">' +
        '<div class="ie-crumb" id="ie-crumb"></div>' +
        '<div class="g-detail ie-detail" id="ie-detail">' +
          '<div class="empty">Pick a message or IE from the left tree. Click any referenced IE to drill into it.</div>' +
        '</div>';
    }

    function wire(el) {
      // delegated click: a per-row TREE toggle expands that IE inline; a
      // referenced IE chip (the ↗ link) navigates INTO it (replaces the view).
      el.querySelector("#ie-detail").addEventListener("click", function (e) {
        var lk = e.target.closest("[data-deeplink]");
        if (lk) { e.stopPropagation(); copyDeeplink(lk); return; }
        var tog = e.target.closest("[data-toggle]");
        if (tog) { e.stopPropagation(); toggleRow(tog); return; }
        var ref = e.target.closest("a.ie-ref[data-ref]"); if (!ref) return;
        var sec = ref.getAttribute("data-ref");
        if (sec) openSection(ref.getAttribute("data-spec") || curSpec(), sec, false);
      });
      el.querySelector("#ie-crumb").addEventListener("click", function (e) {
        var b = e.target.closest("[data-crumb]"); if (!b) return;
        var i = parseInt(b.getAttribute("data-crumb"), 10);
        var item = _stack[i]; _stack = _stack.slice(0, i);
        if (item) openSection(item.spec, item.section, false, item.name);
      });
    }

    // Lazy per-row tree expand: resolve a referenced IE's OWN definition and
    // render its fields inline under the row (collapsible). Works for RAN3
    // (ref = section) and RRC/NAS ASN.1 (ref = type name) via specs.ie_expand.
    async function toggleRow(tog) {
      var spec = tog.getAttribute("data-spec") || curSpec();
      var ref = tog.getAttribute("data-ref");
      if (!ref) return;
      // the mount is the .ie-children div right after this row's .ie-el
      var row = tog.closest(".ie-el");
      var mount = row && row.nextElementSibling;
      if (!mount || !mount.classList.contains("ie-children")) return;
      if (mount.getAttribute("data-open") === "1") {    // collapse
        mount.innerHTML = ""; mount.removeAttribute("data-open");
        tog.textContent = "▶"; return;
      }
      tog.textContent = "▽"; mount.setAttribute("data-open", "1");
      if (mount.getAttribute("data-loaded") === "1") {   // already fetched once
        mount.style.display = ""; return;
      }
      mount.innerHTML = '<div class="empty">expanding ' + esc(ref) + '…</div>';
      // section-number ref vs ASN.1 type-name ref
      var args = { spec: spec };
      if (/^\d+(\.\d+)+$/.test(ref)) args.section = ref; else args.name = ref;
      var r = await api("specs.ie_expand", args);
      if (!r.ok || !r.definition) {
        mount.innerHTML = '<div class="empty">' + esc((r && r._error) || "no sub-definition") + '</div>';
        return;
      }
      var sub = [];
      var kids = r.definition.elementList || [];
      if (!kids.length) { mount.innerHTML = '<div class="empty">(no fields)</div>'; }
      else { renderElements(spec, kids, sub, 0); mount.innerHTML = sub.join(''); }
      mount.setAttribute("data-loaded", "1");
    }

    function curSpec() {
      var el = getContent(); var s = el && el.querySelector("#ie-spec");
      return s ? s.value : "38.413";
    }

    async function openByName(spec, name) {
      var det = getContent().querySelector("#ie-detail");
      det.innerHTML = '<div class="empty">Looking up “' + esc(name) + '” in ' + esc(spec) + '…</div>';
      var expand = getContent().querySelector("#ie-expand").checked;
      var r = await api("specs.ie", { spec: spec, name: name, expand: expand });
      if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error || "not found") + '</div>'; return; }
      _stack = [{ spec: spec, section: r.definition.sectionNumber, name: r.definition.name }];
      renderDef(r.definition);
    }

    async function openSection(spec, section, resetStack, name) {
      var det = getContent().querySelector("#ie-detail");
      det.innerHTML = '<div class="empty">Loading ' + esc(spec) + ' §' + esc(section) + '…</div>';
      var expand = getContent().querySelector("#ie-expand").checked;
      var r = await api("specs.ie", { spec: spec, section: section, expand: expand });
      if (!r.ok) {
        // not an IE table — fall back to the plain section view (prose/parent/siblings)
        return openProse(spec, section);
      }
      if (resetStack) _stack = [];
      // push breadcrumb unless we're re-opening a crumb
      var top = _stack[_stack.length - 1];
      if (!top || top.section !== section) {
        _stack.push({ spec: spec, section: section, name: r.definition.name });
      }
      renderDef(r.definition);
    }

    async function openProse(spec, section) {
      var det = getContent().querySelector("#ie-detail");
      var r = await api("specs.section", { spec: spec, section: section });
      if (!r.ok) {
        // NAS IE coding (24.x clause 9.x) isn't always ingested — give a helpful
        // pointer instead of a bare "not found".
        var hint = /^9\./.test(section)
          ? 'IE <b>§' + esc(section) + '</b> — its coding is defined in clause 9 of ' +
            esc(spec) + ' (not in the ingested corpus; see the spec directly).'
          : esc(r._error || "not found");
        det.innerHTML = '<div class="empty">' + hint + '</div>';
        return;
      }
      var f = r.focus || {};
      det.innerHTML =
        '<div class="ie-head"><span class="g-id">' + esc(spec) + ' §' + esc(f.section_number) + '</span> ' +
          '<b>' + esc(f.heading || "") + '</b></div>' +
        (r.parent ? '<div class="ie-nav">▲ parent: <a data-ref="' + esc(r.parent.section_number) +
            '" data-spec="' + esc(spec) + '">§' + esc(r.parent.section_number) + ' ' + esc(r.parent.heading) + '</a></div>' : '') +
        '<pre class="g-text ie-body">' + esc((f.body || "").slice(0, 6000)) + '</pre>' +
        (r.children && r.children.length ? '<div class="ie-nav">▼ sub-clauses: ' + r.children.map(function (c) {
            return '<a data-ref="' + esc(c.section_number) + '" data-spec="' + esc(spec) + '">§' + esc(c.section_number) + '</a>';
          }).join(' · ') + '</div>' : '');
      renderCrumb();
    }

    function renderCrumb() {
      var el = getContent().querySelector("#ie-crumb");
      if (!_stack.length) { el.innerHTML = ""; return; }
      el.innerHTML = _stack.map(function (s, i) {
        return '<a data-crumb="' + i + '">' + esc(s.name || ("§" + s.section)) + '</a>';
      }).join(' <span class="ie-sep">›</span> ');
    }

    function presenceBadge(p) {
      p = (p || "").trim();
      var cls = p === "M" ? "ie-m" : (p === "O" ? "ie-o" : "ie-c");
      return p ? '<span class="ie-badge ' + cls + '">' + esc(p) + '</span>' : '';
    }

    function renderElements(spec, els, out, depth0) {
      els.forEach(function (e) {
        var indent = (e.depth || 0) * 18;
        var refHtml = e.reference
          ? '<a class="ie-ref" data-ref="' + esc(e.reference) + '" data-spec="' + esc(spec) + '">' +
              (/^\d+(\.\d+)+$/.test(e.reference) ? '§' + esc(e.reference) : esc(e.reference)) + ' ↗</a>'
          : '';
        // a per-row TREE toggle when this element references another def: lazily
        // expands that child inline on click (tree the contents). expandable is
        // set by specs.ie_expand; if the field has a ref but we don't yet know,
        // offer the toggle anyway (it resolves on click).
        var canToggle = e.reference && (e.expandable !== false);
        var toggle = canToggle
          ? '<span class="ie-toggle" data-toggle="1" data-spec="' + esc(spec) +
              '" data-ref="' + esc(e.reference) + '">▶</span>'
          : '<span class="ie-toggle ie-toggle-none"></span>';
        out.push(
          '<div class="ie-el" data-elrow="1" style="margin-left:' + indent + 'px">' +
            toggle +
            presenceBadge(e.presence) +
            '<span class="ie-name">' + esc(e.name) + '</span>' +
            (e.type ? '<span class="ie-type">' + esc(e.type) + '</span>' : '') +
            (e.format ? '<span class="ie-type" title="format">' + esc(e.format) + '</span>' : '') +
            (e.range ? '<span class="ie-range">' + esc(e.range) + '</span>' : '') +
            refHtml +
            (e.criticality ? '<span class="ie-crit">crit: ' + esc(e.criticality) +
              (e.assignedCriticality ? "/" + esc(e.assignedCriticality) : "") + '</span>' : '') +
            (e.description ? '<span class="ie-sem" style="flex-basis:100%">' + esc(e.description) + '</span>' : '') +
          '</div>');
        // a mount point for lazily-expanded children of THIS row
        out.push('<div class="ie-children" data-children-for="' +
          esc(spec) + '|' + esc(e.reference || "") + '" style="margin-left:' + (indent + 18) + 'px"></div>');
        if (e.expanded && e.expanded.elementList) {
          var sub = [];
          renderElements(spec, e.expanded.elementList, sub, (e.depth || 0) + 1);
          // when pre-expanded (recursive expand mode), render inline immediately
          out.push('<div class="ie-expanded">' + sub.join('') + '</div>');
        }
      });
    }

    function renderDef(d) {
      var det = getContent().querySelector("#ie-detail");
      var spec = d.spec;
      var out = [];
      var kindLabel = d.asn1 ? ("ASN.1 " + esc(d.asn1Kind || "")) : (d.kind === "message" ? "MESSAGE" : "IE");
      out.push('<div class="ie-head"><span class="ie-kind ie-kind-' + esc(d.kind) + '">' +
        kindLabel + '</span> ' +
        '<span class="g-id">' + esc(spec) + ' §' + esc(d.sectionNumber) + '</span> ' +
        '<b>' + esc(d.name) + '</b>' +
        ' <a class="ie-link" title="Copy deep link" data-deeplink="1">🔗</a></div>');
      if (d.direction) out.push('<div class="ie-dir">' + esc(d.direction) + '</div>');
      (d.descriptionList || []).forEach(function (p) {
        out.push('<div class="ie-desc">' + esc(p) + '</div>'); });
      out.push('<div class="ie-table">');
      if (d.elementList && d.elementList.length) renderElements(spec, d.elementList, out, 0);
      else out.push('<div class="empty">(no ' + (d.asn1 ? "ASN.1 fields" : "IE rows") + ' parsed)</div>');
      out.push('</div>');
      var bounds = (d.rangeBounds && d.rangeBounds.rangeBoundList) || [];
      if (bounds.length) {
        out.push('<div class="ie-h">Range bounds</div>');
        bounds.forEach(function (b) {
          out.push('<div class="ie-bound"><b>' + esc(b.name) + '</b>: ' + esc(b.explanation) + '</div>'); });
      }
      // ASN.1 definitions: show the raw ASN.1 block too (the authoritative form).
      if (d.asn1 && d.asn1Text) {
        out.push('<div class="ie-h">ASN.1</div>' +
          '<pre class="g-text ie-asn1">' + esc(d.asn1Text) + '</pre>');
      }
      det.innerHTML = out.join('');
      renderCrumb();
      // deeplink: report this definition so the page updates the URL hash.
      // ASN.1 defs are looked up by NAME (no stable clause section); others by section.
      if (d.asn1) onNavigate(spec, null, d.name, true);
      else onNavigate(spec, d.sectionNumber, d.name, false);
    }

    return {
      panelHtml: panelHtml,
      wire: wire,
      // allow other views (incl. deeplink routing) to jump here
      openSection: openSection,
      openByName: openByName,
    };
  }

  window.ThreeGppIE = { create: create };
})();
