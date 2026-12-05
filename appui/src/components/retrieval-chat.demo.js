AppUIDemos.register({global: 'AppUIRetrievalChat', name: 'Retrieval chat',
  what: 'One chat over one or several retrieval collections: per-collection progress rows with Stop, a merged summary, reply-footer and templates slots.',
  code: "await AppUIAssets.load('retrievalChat');\nAppUIRetrievalChat.create({container: host, targets: [{uri:'vrs://p/a', title:'A'}, {uri:'vrs://p/b', title:'B'}],\n  ask: (c, q, id, onProgress) => ..., synthesize: p => ..., replyFooter: info => '...', templates: (el, api) => ...});",
  demo(host) {
    host.style.height = '360px';
    const targets = [{uri: 'vrs://demo/a', title: 'Spec A', capabilities: {streaming: true}}, {uri: 'vrs://demo/b', title: 'Spec B'}];
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const rc = AppUIRetrievalChat.create({container: host, targets,
      ask: (c, q, id, onProgress) => wait(600).then(() => { onProgress({phase: 'Searching ' + c.title}); return wait(c.title === 'Spec A' ? 1000 : 1800); })
        .then(() => ({ok: true, answer: 'Answer from **' + c.title + '** to "' + q + '".', citations: [{n: 1, title: c.title + ' §1'}]})),
      synthesize: p => wait(500).then(() => ({ok: true, model: 'demo', summary: 'Merged: ' + p.answers.map((a, i) => '[C' + (i + 1) + '] ' + a.answer).join(' ')})),
      rowActions: row => [{label: 'Retry', run: () => AppUIToast && AppUIToast.info('Retry ' + row.title)}],
      replyFooter: info => '_' + info.kind + ' reply \u00b7 \ud83d\udc4d \ud83d\udc4e \u00b7 pin_',
      templates: (el, api) => { ['Summarize', 'List the requirements'].forEach(t => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.style.marginRight = '4px';
        b.onclick = () => api.setInput(t); el.appendChild(b); }); }});
    return rc;
  }
});
