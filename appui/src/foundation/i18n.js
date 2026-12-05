/* AppUII18n - a small generic UI-string catalog (English default, any other locale added as a message table).
 *
 *   const i18n = AppUII18n.create({
 *     messages: {en: {'send': 'Send', 'n_answered': '{n}/{total} answered'}, ko: {'send': '보내기', 'n_answered': '{n}/{total} 응답'}},
 *     locale: 'ko' | '' ,                  // '' (default): the saved choice, else the browser language (en / ko ...), else 'en'
 *     storageKey: 'vrs.uiLocale',          // where the user's choice is remembered (optional)
 *   });
 *   i18n.t('n_answered', {n: 2, total: 3})   // {name} placeholders; a key missing in the locale falls back to en, then to the key
 *   i18n.locale() · i18n.setLocale('ko') · i18n.locales() · i18n.onChange(fn) -> off() · i18n.add('ko', {...})
 *   i18n.apply(root)                         // sets textContent / title / placeholder / aria-label of [data-i18n], [data-i18n-title],
 *                                            // [data-i18n-placeholder], [data-i18n-aria] under root (default document)
 * AppUII18n.detect(supported) -> the browser language reduced to one of `supported` (or 'en'). */
const AppUII18n = (() => {
  function detect(supported) {
    const list = (supported && supported.length) ? supported : ['en'];
    const langs = (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [];
    for (const l of langs) {
      const base = String(l || '').toLowerCase().split('-')[0];
      if (list.indexOf(base) >= 0) return base;
    }
    return list.indexOf('en') >= 0 ? 'en' : list[0];
  }
  function create(o = {}) {
    const messages = {};
    Object.keys(o.messages || {}).forEach(k => { messages[k] = Object.assign({}, o.messages[k]); });
    const listeners = [];
    const supported = () => Object.keys(messages);
    const stored = () => { try { return o.storageKey ? localStorage.getItem(o.storageKey) || '' : ''; } catch (_e) { return ''; } };
    let current = o.locale || stored();
    if (supported().indexOf(current) < 0) current = detect(supported());
    function t(key, params) {
      const row = messages[current] && messages[current][key] != null ? messages[current][key]
        : (messages.en && messages.en[key] != null ? messages.en[key] : key);
      return String(row).replace(/\{(\w+)\}/g, (m, n) => (params && params[n] != null ? String(params[n]) : m));
    }
    const api = {
      t,
      locale: () => current,
      locales: supported,
      add(locale, table) { messages[locale] = Object.assign(messages[locale] || {}, table || {}); },
      setLocale(locale) {
        if (supported().indexOf(locale) < 0 || locale === current) return false;
        current = locale;
        try { if (o.storageKey) localStorage.setItem(o.storageKey, locale); } catch (_e) { /* optional preference */ }
        listeners.slice().forEach(fn => { try { fn(current); } catch (_e) { /* listener */ } });
        return true;
      },
      onChange(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
      apply(root) {
        const r = root || document;
        [['data-i18n', (e, v) => { e.textContent = v; }], ['data-i18n-title', (e, v) => { e.title = v; }],
         ['data-i18n-placeholder', (e, v) => { e.placeholder = v; }], ['data-i18n-aria', (e, v) => { e.setAttribute('aria-label', v); }]]
          .forEach(([attr, set]) => r.querySelectorAll('[' + attr + ']').forEach(e => set(e, t(e.getAttribute(attr)))));
      }
    };
    return api;
  }
  return {create, detect};
})();
window.AppUII18n = AppUII18n;
