/* Native PPTX structure. */
SDE.PptxStructure = (() => ({
_focusPptxRun: function(focus) {
  if (!focus) return;
  const target = Array.from(document.querySelectorAll('.sde-pptx-run')).find((element) => (
    Number(element.dataset.sourceSlide) === Number(focus.slide)
    && element.dataset.sourceShape === String(focus.shape)
    && Number(element.dataset.sourceParagraph) === Number(focus.paragraph)
    && Number(element.dataset.sourceRun) === Number(focus.run)
  ));
  if (!target) return;
  target.focus();
  const range = document.createRange();
  let remaining = Math.max(0, Number(focus.offset || 0));
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  let textNode = walker.nextNode();
  let lastTextNode = null;
  while (textNode) {
    lastTextNode = textNode;
    if (remaining <= textNode.length) {
      range.setStart(textNode, remaining);
      range.collapse(true);
      break;
    }
    remaining -= textNode.length;
    textNode = walker.nextNode();
  }
  if (!textNode) {
    if (lastTextNode) {
      range.setStart(lastTextNode, lastTextNode.length);
      range.collapse(true);
    } else {
      range.selectNodeContents(target);
      range.collapse(true);
    }
  }
  const selection = window.getSelection?.();
  selection?.removeAllRanges();
  selection?.addRange(range);
},

_applyPptxStructure: async function(runEl, operation, value) {
  const sessionId = SDE.STATE.sessionId, generation = SDE._openGeneration;
  const current = () => sessionId === SDE.STATE.sessionId && generation === SDE._openGeneration;
  if (SDE._pptxStructureBusy) return;
  const slide = Number(runEl.dataset.sourceSlide);
  const shape = runEl.dataset.sourceShape;
  const paragraph = Number(runEl.dataset.sourceParagraph);
  const run = Number(runEl.dataset.sourceRun);
  const caretOffset = operation === 'level' ? SDE._caretOffsetInPptxRun(runEl) : 0;
  if (!Number.isInteger(slide) || !shape || !Number.isInteger(paragraph) || !Number.isInteger(run)) return;
  SDE._pptxStructureBusy = true;
  try {
    // A preceding keystroke may still be in the debounced text queue. Flush
    // it before mutating paragraph XML so the split happens at the text the
    // user can actually see.
    await SDE._flushPptxEdits();
    if (!current()) return;
    const type = operation === 'split'
      ? 'editor.split_pptx_run'
      : (operation === 'break' ? 'editor.insert_pptx_break' : 'editor.set_pptx_paragraph_level');
    const params = {
      session_id: sessionId, slide, shape, paragraph, run,
      ...(operation === 'level' ? { delta: value } : { offset: value }),
    };
    const result = await SDE.callTool(type, params);
    if (!current()) return;
    if (!result?.ok) {
      AppUI.components.Toast?.error?.(result?.error || 'Could not update PPTX structure');
      return;
    }
    if (!result.changed) return;
    SDE.STATE.dirty = true;
    const [model, renderModel] = await SDE.pptxState(sessionId);
    if (!current()) return;
    if (!model?.ok || !Array.isArray(model.slides)) {
      AppUI.components.Toast?.error?.(model?.error || 'Could not rebuild the PPTX editor');
      return;
    }
    SDE._pptxRenderModel = renderModel?.ok && renderModel.document?.attrs?.format === 'presentation'
      ? renderModel.document
      : null;
    const focus = {
      ...(result.focus || { slide, shape, paragraph, run, offset: 0 }),
      ...(operation === 'level' ? { offset: caretOffset } : {}),
    };
    SDE._pptxVisualSlide = Number(focus.slide);
    await SDE._refreshPptxSlidePreview(focus.slide);
    if (!current()) return;
    // Live edit owns its own PPTX stage. Rebuild that stage after structural
    // edits (Enter/Tab) so a newly created paragraph immediately becomes a
    // selectable navigation item instead of updating the hidden Visual pane.
    const pane = SDE.isLiveEditMode?.()
      ? SDE._liveEditRoot?.querySelector('.sde-live-edit-surface')
      : document.getElementById('sde-visual-editor');
    if (pane) SDE._renderNativePptxEditor(pane, model.slides);
    SDE._refreshPreviewJson?.();
    SDE._refreshUI?.();
    requestAnimationFrame(() => {if (current()) SDE._focusPptxRun(focus);});
  } finally {
    SDE._pptxStructureBusy = false;
  }
},

// Slide-level structure of a native deck: duplicate / move / delete (editor.pptx_slide). The whole deck is re-read
// afterwards - slide indexes shift, so a per-slide refresh would show the wrong pages. Slide work is QUEUED, not dropped:
// a second click (or an undo) while the deck is still reloading runs after it, in order.
_enqueuePptx: function(job) {
  const run = async () => {
    for (let i = 0; SDE._pptxStructureBusy && i < 200; i++) await new Promise((r) => setTimeout(r, 50));   // a run-level edit in flight
    SDE._pptxStructureBusy = true;
    try { return await job(); } finally { SDE._pptxStructureBusy = false; }
  };
  SDE._pptxSlideQueue = (SDE._pptxSlideQueue || Promise.resolve()).then(run, run);
  return SDE._pptxSlideQueue;
},

_applyPptxSlideOp: function(action, index, to, extra) {
  const sessionId = SDE.STATE.sessionId, generation = SDE._openGeneration;
  const current = () => sessionId === SDE.STATE.sessionId && generation === SDE._openGeneration;
  if (!sessionId) return Promise.resolve();
  return SDE._enqueuePptx(async () => {
    await SDE._flushPptxEdits();
    if (!current()) return;
    const result = await SDE.callTool('editor.pptx_slide', {
      session_id: sessionId, action, ...(index == null ? {} : { index }), ...(to == null ? {} : { to }), ...(extra || {}),
    });
    if (!current()) return;
    if (!result?.ok) {
      AppUI.components.Toast?.error?.(result?.error || 'Could not change the slides');
      return;
    }
    SDE.STATE.dirty = true;
    await SDE._reloadNativePptx(result.slide);
  });
},

// After a slide-level change (or its undo / redo): full preview + the slide editor, on ``slide``.
_reloadNativePptx: async function(slide) {
  if (Number.isInteger(Number(slide))) SDE._pptxVisualSlide = Number(slide);
  await SDE.loadPreview(-1);
  await SDE._loadNativePptxEditor();
  // live edit has its own stage (a second slide picker): rebuild it from the model just loaded
  const live = SDE.isLiveEditMode?.() ? SDE._liveEditRoot?.querySelector('.sde-live-edit-surface') : null;
  if (live && SDE._pptxVisualModel) SDE._renderNativePptxEditor(live, SDE._pptxVisualModel);
  SDE._refreshPreviewJson?.();
  SDE._refreshUI?.();
},

_showPptxSlideMenu: function(event, index, count) {
  event.preventDefault();
  const run = (action, to) => () => SDE._applyPptxSlideOp(action, index, to);
  const layouts = SDE._pptxLayoutsFor === SDE.STATE.sessionId ? (SDE._pptxLayouts || []) : [];
  const items = [
    { label: 'New slide', action: () => SDE._applyPptxSlideOp('insert', null, index + 1) },
    ...(layouts.length ? [{ label: 'New slide from layout\u2026', action: () => SDE._openPptxLayoutPicker(index + 1) }] : []),
    ...(layouts.length ? [{ label: 'New slide from layout', submenu: layouts.map((l) => ({
      label: l.name, action: () => SDE._applyPptxSlideOp('insert', null, index + 1, { layout: l.index }) })) }] : []),
    { label: 'Duplicate slide', action: run('duplicate') },
    { label: 'Move left', action: run('move', index - 1), disabled: index <= 0 },
    { label: 'Move right', action: run('move', index + 1), disabled: index >= count - 1 },
    { label: 'Delete slide', danger: true, disabled: count <= 1, action: () => SDE._confirmPptxSlideDelete(index) },
  ];
  return AppUI.components.ContextMenu.show(event, items);
},

// The layout picker: every layout of the deck as a labelled thumbnail (editor.pptx_layout_sheet renders ONE grid
// image and says where each cell is); a click inserts a new slide from that layout at ``to``.
_openPptxLayoutPicker: async function(to) {
  const sid = SDE.STATE.sessionId;
  const Dialog = AppUI.components.Dialog;
  const box = document.createElement('div');
  box.className = 'sde-layout-picker';
  box.style.cssText = 'max-height:70vh;overflow:auto;position:relative';
  box.textContent = 'Rendering the layouts\u2026';
  const dialog = Dialog.show({ title: 'New slide from layout', body: box, width: '920px', buttons: [{ text: 'Cancel' }] });
  const r = await SDE.callTool('editor.pptx_layout_sheet', { session_id: sid, columns: 4, width: 200 });
  if (sid !== SDE.STATE.sessionId || !box.isConnected) return;
  if (!r?.ok) { box.textContent = 'Could not render the layouts: ' + (r?.error || 'unknown error'); return; }
  box.textContent = '';
  const wrap = document.createElement('div');
  wrap.style.cssText = `position:relative;width:${r.width}px;height:${r.height}px`;
  const img = document.createElement('img');
  img.src = 'data:image/png;base64,' + r.png_b64;
  img.alt = 'Slide layouts';
  img.style.cssText = `width:${r.width}px;height:${r.height}px;display:block`;
  wrap.appendChild(img);
  const g = r.grid;
  (r.layouts || []).forEach((lay, i) => {
    const col = i % g.columns, row = Math.floor(i / g.columns);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sde-layout-cell';
    b.dataset.layout = String(lay.index);
    b.title = lay.name;
    b.setAttribute('aria-label', 'New slide from layout ' + lay.name);
    b.style.cssText = `position:absolute;left:${g.gap + col * (g.cell_w + g.gap)}px;top:${g.gap + row * (g.thumb_h + g.label_h + g.gap)}px;`
      + `width:${g.cell_w}px;height:${g.thumb_h + g.label_h}px;background:transparent;border:2px solid transparent;cursor:pointer;padding:0`;
    b.addEventListener('mouseenter', () => { b.style.borderColor = 'var(--accent, #2563eb)'; });
    b.addEventListener('mouseleave', () => { b.style.borderColor = 'transparent'; });
    b.addEventListener('focus', () => { b.style.borderColor = 'var(--accent, #2563eb)'; });
    b.addEventListener('blur', () => { b.style.borderColor = 'transparent'; });
    b.addEventListener('click', () => {
      Dialog.close(dialog);
      SDE._applyPptxSlideOp('insert', null, to, { layout: lay.index });
    });
    wrap.appendChild(b);
  });
  box.appendChild(wrap);
  wrap.querySelector('button')?.focus();
},

_confirmPptxSlideDelete: function(index) {
  AppUI.components.Dialog.confirm('Delete slide ' + (index + 1) + '?', () => SDE._applyPptxSlideOp('delete', index));
},

// Visible slide tools next to the picker (duplicate / move / delete the SELECTED slide), drag a slide number onto
// another to move it there, and keyboard shortcuts on the picker: Ctrl+D duplicate, Alt+Left/Right move, Delete.
_bindPptxSlideTools: function(scope, header, picker, selectedIndex, count) {
  const tools = document.createElement('span');
  tools.className = 'sde-pptx-slide-tools';
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', 'Slide');
  const defs = [
    ['insert', '+ New', 'New slide after this one (Ctrl+M) - right-click a slide number to pick a layout', () => false],
    ['duplicate', 'Duplicate', 'Duplicate this slide (Ctrl+D)', () => false],
    ['left', '\u25C0 Move', 'Move this slide left (Alt+Left)', (i) => i <= 0],
    ['right', 'Move \u25B6', 'Move this slide right (Alt+Right)', (i) => i >= count - 1],
    ['delete', 'Delete', 'Delete this slide (Delete)', () => count <= 1],
  ];
  const run = (what, at) => {
    const i = Number.isInteger(at) ? at : selectedIndex();
    if (what === 'insert') return SDE._applyPptxSlideOp('insert', null, i + 1);
    if (what === 'duplicate') return SDE._applyPptxSlideOp('duplicate', i);
    if (what === 'left' && i > 0) return SDE._applyPptxSlideOp('move', i, i - 1);
    if (what === 'right' && i < count - 1) return SDE._applyPptxSlideOp('move', i, i + 1);
    if (what === 'delete' && count > 1) return SDE._confirmPptxSlideDelete(i);
  };
  const buttons = defs.map(([what, label, title]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.slideTool = what; b.textContent = label; b.title = title;
    b.setAttribute('aria-label', title);
    if (what === 'delete') b.classList.add('danger');
    scope.listen(b, 'click', () => {if (scope.current()) run(what);});
    tools.appendChild(b);
    return b;
  });
  const sync = () => {
    const i = selectedIndex();
    buttons.forEach((b, k) => {b.disabled = defs[k][3](i);});
  };
  sync();
  // the selection changes through the picker tabs (click or arrow keys): refresh the enabled state after each switch
  const later = () => requestAnimationFrame(() => {if (scope.current()) sync();});
  scope.listen(picker, 'click', later);
  scope.listen(picker, 'keyup', later);
  header.appendChild(tools);
  // the layout list for 'New slide from layout' (once per session; the menu shows it when it has arrived)
  if (SDE._pptxLayoutsFor !== SDE.STATE.sessionId) {
    const sid = SDE.STATE.sessionId;
    SDE._pptxLayoutsFor = sid;
    SDE._pptxLayouts = [];
    SDE.callTool('editor.pptx_slide', { session_id: sid, action: 'layouts' })
      .then((r) => {if (SDE._pptxLayoutsFor === sid && r?.ok) SDE._pptxLayouts = r.layouts || [];})
      .catch(() => {});
  }

  scope.listen(picker, 'keydown', (event) => {
    if (!scope.current()) return;
    const key = event.key.toLowerCase();
    const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
    const what = mod && key === 'd' ? 'duplicate' : mod && key === 'm' ? 'insert'
      : event.altKey && event.key === 'ArrowLeft' ? 'left'
      : event.altKey && event.key === 'ArrowRight' ? 'right'
      : event.key === 'Delete' ? 'delete' : null;
    if (!what) return;
    event.preventDefault();
    event.stopPropagation();          // keep the tab list's own arrow navigation out of it
    // a shortcut acts on the slide number that has the keyboard focus (the selected one when focus is elsewhere)
    const focused = event.target.closest?.('button[data-tab]');
    run(what, focused ? Number(focused.dataset.tab) : undefined);
  }, true);

  let from = null;
  picker.querySelectorAll('button[data-tab]').forEach((b) => {b.draggable = true;});
  scope.listen(picker, 'dragstart', (event) => {
    const b = event.target.closest?.('button[data-tab]');
    if (!b) return;
    from = Number(b.dataset.tab);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(from));
    b.classList.add('dragging');
  });
  const target = (event) => event.target.closest?.('button[data-tab]');
  const clearMarks = () => picker.querySelectorAll('.drop-target, .dragging').forEach((el) => el.classList.remove('drop-target', 'dragging'));
  scope.listen(picker, 'dragover', (event) => {
    const b = target(event);
    if (from == null || !b) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    picker.querySelectorAll('.drop-target').forEach((el) => {if (el !== b) el.classList.remove('drop-target');});
    b.classList.add('drop-target');
  });
  scope.listen(picker, 'dragend', () => {from = null; clearMarks();});
  scope.listen(picker, 'drop', (event) => {
    const b = target(event);
    const src = from;
    from = null;
    clearMarks();
    if (!b || src == null || !scope.current()) return;
    event.preventDefault();
    const to = Number(b.dataset.tab);
    if (to !== src) SDE._applyPptxSlideOp('move', src, to);
  });
  return tools;
}
}))();
