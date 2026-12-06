// -------------------------------------------------------------- content ---
// The content region is split: a fixed HEADER lives in the content-TOP region
// (breadcrumb + IOC/IE title + actions), the scrollable detail in the BODY.
function topShell(el) {
  el.classList.add("g-content-top");
  _els.contentTop = el;
  el.innerHTML = "";   // populated by showIoc; cleared when the IE view is active
  return el;
}

function contentShell(el) {
  el.classList.add("g-content");
  _els.content = el;
  if (window.ThreeGppIE) {
    ie = ThreeGppIE.create({
      api: api, esc: esc, getContent: function () { return el; },
      // deeplink: the IE controller reports each navigation so the page can
      // rewrite the URL hash + offer a copy-link affordance. The IE view keeps
      // its own header in the body; clear any stale NRM header in the top.
      onNavigate: function (spec, section, name, byName) {
        if (_els.contentTop) _els.contentTop.innerHTML = "";
        setDeeplink("ie", spec, byName ? name : section, byName);
      },
      deeplinkUrl: deeplinkUrl, copyDeeplink: copyDeeplink,
    });
    el.innerHTML = ie.panelHtml();
    ie.wire(el);
  } else {
    el.innerHTML = '<div class="empty">IE viewer failed to load.</div>';
  }
  return el;
}

