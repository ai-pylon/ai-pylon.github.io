/* Gallery demo for i18n.js - shown by the AppUI Guide (platform/appui_guide) Components gallery. */
(function () {
  AppUIDemos.register({
    name: "UI strings (English / Korean)",
    global: "AppUII18n",
    what: "A small message catalog: t(key, {params}) with an English fallback, a remembered locale choice and [data-i18n] binding.",
    code: "const i18n = AppUII18n.create({messages: {en: {hi: 'Hello {name}'}, ko: {hi: '안녕하세요 {name}'}}, storageKey: 'my.locale'});\ni18n.t('hi', {name: 'Kim'});\ni18n.setLocale('ko');",
    demo: function (host) {
      var i18n = AppUII18n.create({messages: {en: {hi: "Hello {name}", n: "{n} answered"}, ko: {hi: "안녕하세요 {name}", n: "{n}개 응답"}}, locale: "en"});
      var out = document.createElement("span"), sel = document.createElement("select");
      sel.setAttribute("aria-label", "Language");
      i18n.locales().forEach(function (l) { sel.appendChild(new Option(l, l)); });
      function paint() { out.textContent = i18n.t("hi", {name: "Kim"}) + " \u00b7 " + i18n.t("n", {n: 2}); }
      sel.addEventListener("change", function () { i18n.setLocale(sel.value); });
      var off = i18n.onChange(paint); paint();
      host.append(sel, out);
      return {destroy: function () { off(); }};
    },
  });
})();
