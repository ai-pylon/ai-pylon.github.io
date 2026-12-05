SDE.renderAIChat = function(el,parent) {
  const scope=SDE.RightSidebarUI.begin(el,parent);let generation=null,editor=null;
  if (!AppUI.features.aiSidebar) {
    el.innerHTML = '<div style="padding:12px;color:#888;font-size:12px">AI assistant requires aiSidebar bundle</div>';
    return ()=>scope.destroy();
  }
  // The STATIC half (system prompt, backend, title, placeholder) now lives in
  // the manifest CHAT PROFILE "documents/sysdoc_converter.editor" — fetch it so
  // there's ONE server-side source, not a hardcoded prompt here. The LIVE half
  // (context/onResponse/apply hostActions, all referencing the live editor)
  // stays in page JS below. Falls back to sane defaults if the fetch fails.
  const PROFILE_ID = 'documents/sysdoc_converter.editor';
  function mountWith(prof) {
    if (!scope.current()) return;
    prof = prof || {};
    const sidebar=AppUI.features.aiSidebar.create({
      surface: true,                 // Phase-2: use the unified AppUIChatSurface
      container: el,
      system: prof.system || '',
      backend: prof.backend || 'kiro',
      context: () => {
        if(!scope.current())return '';generation=SDE._openGeneration;editor=SDE._cm;
        if (!SDE._cm) return `File: ${SDE.STATE.filename || 'none'}\nNo content loaded.`;
        const text = SDE._cm.getValue();
        // Provide current slide context like marp_editor
        let contentStart = 0;
        if (text.startsWith('---')) {
          const endFm = text.indexOf('\n---\n', 3);
          if (endFm > 0) contentStart = endFm + 5;
        }
        const slides = text.substring(contentStart).split('\n---\n');
        const cursor = SDE._cm.getCursor();
        const cursorPos = SDE._cm.indexFromPos(cursor);
        // Find which slide cursor is in
        let slideIdx = 0;
        let pos = contentStart;
        for (let i = 0; i < slides.length; i++) {
          if (cursorPos <= pos + slides[i].length) { slideIdx = i; break; }
          pos += slides[i].length + 5;
          slideIdx = i + 1;
        }
        const currentSlide = slides[Math.min(slideIdx, slides.length - 1)] || '';
        return `File: ${SDE.STATE.filename || 'untitled'} (${SDE.STATE.format})\nTotal slides: ${slides.length}\nCurrent slide (${slideIdx + 1}):\n${currentSlide}`;
      },
      placeholder: prof.placeholder || 'Generate content, refine slides...',
      title: prof.title || 'AI Assistant',
      hideHeader: true,
      configKey: 'pages/sysdoc_editor',
      // #10: generalized apply affordances. Instead of ONLY auto-inserting on a
      // qualifying reply, expose user-clicked "apply" buttons on the surface
      // (via CAP.hostActions) so the apply UX is consistent with other
      // editors/builders. Each hostAction's run(ctx) pulls the latest assistant
      // reply from ctx.getHistory() and applies it through the existing editor
      // helpers. Opt-in + no-op when the editor isn't loaded.
      capabilities: {
        hostActions: [
          {
            icon: '🧩', label: 'Insert slide', title: 'Insert the latest reply as a new slide after the cursor',
            run: (ctx) => {
              const text = SDE._lastAssistantText(ctx);
              if (!text) { ctx.setStatus && ctx.setStatus('No assistant reply to insert yet.'); return; }
              if (!SDE._cm) { ctx.setStatus && ctx.setStatus('No editor loaded.'); return; }
              SDE._insertGeneratedContent(text);
            },
          },
          {
            icon: '↔', label: 'Replace selection', title: 'Replace the current editor selection with the latest reply',
            run: (ctx) => {
              const text = SDE._lastAssistantText(ctx);
              if (!text) { ctx.setStatus && ctx.setStatus('No assistant reply to apply yet.'); return; }
              SDE._replaceSelectionWith(text);
            },
          },
        ],
      },
      onResponse: (response) => {
        // Backward-compat auto-insert: if a reply is clearly Marp slides and the
        // editor is live, still offer the quick auto-insert (the explicit buttons
        // above are the generalized path for everything else).
        if (scope.current() && generation===SDE._openGeneration && editor===SDE._cm && response && response.match(/^##\s/m) && SDE._cm) {
          SDE._insertGeneratedContent(response);
        }
      }
    });
    scope.add(()=>sidebar.destroy());
  }
  // Fetch the profile, then mount; a failure still mounts with defaults. The
  // llm app is mounted same-origin at the absolute /v1/apps/ai/llm_server on the
  // platform host, so that's the profile endpoint.
  const base = '/v1/apps/ai/llm_server';
  fetch(base + '/profile', {method:'POST', headers:{'content-type':'application/json'},
                            body: JSON.stringify({id: PROFILE_ID, resolve: false})})
    .then(r => r.json())
    .then(j => mountWith((j && (j.profile || (j.result && j.result.profile))) || null))
    .catch(() => mountWith(null));
  return ()=>scope.destroy();
};

SDE._insertGeneratedContent = function(markdown) {
  if (!SDE._cm) return;
  const text = SDE._cm.getValue();
  let contentStart = 0;
  if (text.startsWith('---')) {
    const endFm = text.indexOf('\n---\n', 3);
    if (endFm > 0) contentStart = endFm + 5;
  }
  const slides = text.substring(contentStart).split('\n---\n');
  // Insert after current cursor position's slide
  const cursor = SDE._cm.getCursor();
  const cursorPos = SDE._cm.indexFromPos(cursor);
  let slideIdx = 0;
  let pos = contentStart;
  for (let i = 0; i < slides.length; i++) {
    if (cursorPos <= pos + slides[i].length) { slideIdx = i; break; }
    pos += slides[i].length + 5;
    slideIdx = i + 1;
  }
  slides.splice(Math.min(slideIdx + 1, slides.length), 0, markdown.trim());
  const newContent = text.substring(0, contentStart) + slides.join('\n---\n');
  SDE._cm.setValue(newContent);
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
  AppUI.components.Toast?.success(`Inserted content after slide ${slideIdx + 1}`);
};

// #10: pull the latest assistant reply text from the chat surface's history
// (the ctx passed to a hostAction's run()). Scans backward for the last
// assistant/ai message with content. Returns '' if none.
SDE._lastAssistantText = function(ctx) {
  const hist = (ctx && ctx.getHistory && ctx.getHistory()) || [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const m = hist[i];
    if (m && (m.role === 'assistant' || m.role === 'ai') && m.content) return String(m.content);
  }
  return '';
};

// #10: replace the current editor selection (or insert at cursor if nothing is
// selected) with the given text — the generalized "replaceSelection" apply
// affordance, reusing CodeMirror like the other sysdoc editing actions.
SDE._replaceSelectionWith = function(text) {
  if (!SDE._cm) { AppUI.components.Toast?.error('No editor loaded.'); return; }
  SDE._cm.replaceSelection(String(text).trim());
  SDE._cm.focus();
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
  AppUI.components.Toast?.success('Applied reply to the editor');
};
