/* Provider page. Applications own identity, related links and API operations. */
(() => {
  'use strict';
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(label, action, primary = false) {
    const el = node('button', label, primary ? 'btn primary' : 'btn');
    el.type = 'button';
    el.onclick = action;
    return el;
  }

  function render(host, options) {
    const {title, appId, links = [], statusOp = 'status', generateOp = 'generate'} = options;
    const root = node('div', null, 'provider-page');
    const header = node('header');
    const identity = node('div');
    identity.append(node('div', 'AI provider', 'pp-eyebrow'), node('h1', title));
    const nav = node('nav');
    nav.setAttribute('aria-label', 'Related apps');
    for (const [label, url] of links) {
      const link = node('a', label);
      link.href = url;
      nav.append(link);
    }
    header.append(identity, nav);

    const connection = node('section', null, 'pp-connection');
    connection.setAttribute('aria-label', 'Connection');
    const state = node('strong', 'Checking', 'pp-state');
    const detail = node('span');
    const refresh = button('Check again', check);
    connection.append(state, detail, refresh);

    const grid = node('div', null, 'pp-grid');
    const request = node('section');
    const prompt = node('textarea');
    prompt.id = 'provider-prompt';
    prompt.placeholder = 'Enter a prompt for ' + title;
    const label = node('label', 'Prompt');
    label.htmlFor = prompt.id;
    const promptHead = node('div', null, 'pp-row');
    const clear = button('Clear', () => {
      prompt.value = '';
      message.textContent = '';
      update();
      prompt.focus();
    });
    promptHead.append(label, clear);
    const model = node('input');
    model.id = 'provider-model';
    model.placeholder = 'Provider default';
    model.maxLength = 160;
    model.autocomplete = 'off';
    const modelLabel = node('label', 'Model');
    modelLabel.htmlFor = model.id;
    const modelRow = node('div', null, 'pp-model');
    modelRow.append(modelLabel, model);
    const send = button('Send to ' + title, generate, true);
    const actions = node('div', null, 'pp-row');
    actions.append(node('span', 'Each request starts a new conversation.'), send);
    request.append(promptHead, prompt, modelRow, actions);

    const response = node('section');
    const output = node('pre', 'Your response will appear here.');
    output.className = 'pp-empty';
    output.tabIndex = 0;
    const copy = button('Copy', null);
    copy.disabled = true;
    AppUICopyButton.bind(copy, () => output.textContent);
    const responseHead = node('div', null, 'pp-row');
    responseHead.append(node('h2', 'Response'), copy);
    const meta = node('div', '', 'pp-meta');
    response.append(responseHead, output, meta);
    grid.append(request, response);
    const message = node('div', '', 'pp-message');
    message.setAttribute('role', 'status');
    root.append(header, connection, grid, message);
    host.replaceChildren(root);

    let busy = false, ready = false;
    function update() {
      send.disabled = !ready || busy || !prompt.value.trim();
      refresh.disabled = prompt.disabled = model.disabled = busy;
      clear.disabled = busy || !prompt.value;
      root.setAttribute('aria-busy', String(busy));
    }
    async function call(op, args) {
      const result = await AppUIApi.operation(appId, op, args, {timeout: 150000});
      if (!result?.ok) throw new Error(result?.error || result?._error || 'Request failed');
      return result;
    }
    async function check() {
      if (busy) return;
      busy = true;
      ready = false;
      update();
      state.textContent = 'Checking';
      state.dataset.state = 'pending';
      detail.textContent = '';
      try {
        const result = await call(statusOp, {});
        ready = result.ready === true;
        state.textContent = ready ? 'Connected' : result.installed ? 'Sign in required' : 'CLI unavailable';
        detail.textContent = result.detail || '';
      } catch (error) {
        state.textContent = 'Check failed';
        detail.textContent = error.message;
      } finally {
        state.dataset.state = ready ? 'ready' : 'offline';
        busy = false;
        update();
      }
    }
    async function generate() {
      if (send.disabled || busy) return;
      const args = {prompt: prompt.value, confirm: true};
      if (model.value.trim()) args.model = model.value.trim();
      busy = true;
      update();
      message.textContent = '';
      try {
        const question = node('p', 'Send this prompt to ' + title + '? Check for sensitive information before sharing.');
        if (!await AppUIDialog.confirmAsync(question) || !root.isConnected) return;
        message.textContent = 'Waiting for ' + title + '...';
        const start = performance.now();
        const result = await call(generateOp, args);
        if (typeof result.content !== 'string') throw new Error('No text returned');
        AppUICopyButton.reset(copy);
        output.className = '';
        output.textContent = result.content;
        output.scrollTop = 0;
        copy.disabled = false;
        meta.textContent = [result.model || args.model || 'Default model',
          ((performance.now() - start) / 1000).toFixed(1) + ' s'].join(' / ');
        message.textContent = 'Response received.';
      } catch (error) {
        message.textContent = error.message + (copy.disabled ? '' : ' Previous response retained.');
      } finally {
        busy = false;
        update();
      }
    }
    prompt.oninput = update;
    prompt.onkeydown = event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
        event.preventDefault();
        void generate();
      }
    };
    void check();
  }

  AppUI.pages.register('provider', async options => {
    if (!options.appId || !options.title) throw new Error('Provider requires appId and title');
    await AppUIAssets.loadStyle('/appui/ui/page-templates/provider/provider.css');
    return {id: options.appId.replaceAll('/', '-'), title: options.title,
      content: {render: host => render(host, options)}};
  });
})();
