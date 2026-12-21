/* Page templates compose a full AppUI config. The shell owns its lifetime. */
(() => {
  'use strict';
  const templates = new Map();

  function register(name, factory) {
    if (!name || typeof factory !== 'function') throw new TypeError('A page template needs a name and factory');
    if (templates.has(name)) throw new Error('Duplicate page template: ' + name);
    templates.set(name, factory);
  }

  function shellRegions() {
    // Existing static pages may opt in. Do not patch a partially defined shell.
    if (AppUI.template.REQUIRED_REGIONS.some(id => document.getElementById(id))) return;
    const fragment = document.createDocumentFragment();
    function region(parent, tag, name, cls, label) {
      const el = document.createElement(tag);
      el.id = 'app-' + name;
      el.className = cls;
      if (label) el.setAttribute('aria-label', label);
      parent.append(el);
      return el;
    }
    region(fragment, 'nav', 'menubar', 'ai-app-menu', 'Application menu');
    const main = region(fragment, 'div', 'main', 'ai-app-main');
    region(main, 'aside', 'left', 'ai-app-left', 'Left sidebar');
    const content = region(main, 'main', 'content', 'ai-app-content content-layout', 'Application content');
    for (const slot of ['top', 'body', 'bottom']) region(content, 'div', 'content-' + slot, 'content-' + slot);
    region(main, 'aside', 'right', 'ai-app-right', 'Right sidebar');
    region(fragment, 'footer', 'statusbar', 'ai-app-status', 'Application status');
    document.body.prepend(fragment);
  }

  async function mount(name, options = {}) {
    const factory = templates.get(name);
    if (!factory) throw new Error('Unknown page template: ' + name);
    const config = await factory(options);
    if (!config?.id || !config.title) throw new Error('A page template must supply id and title');
    shellRegions();
    document.body.dataset.pageId = config.id;
    document.body.dataset.pageTitle = config.title;
    document.title = config.title;
    return AppUI.createApp(config);
  }

  window.AppUIPageTemplates = Object.freeze({register, mount, names: () => [...templates.keys()]});
})();
