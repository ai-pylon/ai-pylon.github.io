AppUIDemos.register({global: 'AppUIChatView', name: 'Chat view',
  what: 'Incremental messages, progressively revealed history and lazy source details.',
  demo(host) {
    host.style.height = '300px';
    const chat = AppUIChatView.create({container: host, markdown: true, lazyDetails: true, historyWindow: 5,
      onSend(text) { chat.appendMessage({role: 'user', content: text}); }});
    chat.setMessages([{role: 'assistant', content: 'Open a source to render its answer.',
      details: [{title: 'Source C1', content: '**Evidence** is rendered only after expanding this section.'}]}]);
    return chat;
  }
});
