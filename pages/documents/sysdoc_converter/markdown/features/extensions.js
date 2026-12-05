/** Plugin and document-variation dialogs for the Document Editor. */
(function() {
  'use strict';

  var pluginsCache = null;

  async function showPluginMenu(context, rect, targetNodeId) {
    var plugins = await loadPlugins(context.api);
    if (!plugins.length) {
      context.flash('No plugins available');
      return;
    }
    removeElement('plugin-menu');
    var menu = document.createElement('div');
    menu.id = 'plugin-menu';
    menu.style.cssText = 'position:fixed;z-index:9999;background:#fff;border:1px solid #ddd;border-radius:6px;padding:4px 0;box-shadow:0 4px 16px rgba(0,0,0,0.15);font-size:13px;min-width:160px;color:#333;max-height:300px;overflow-y:auto';
    menu.style.left = rect ? rect.left + 'px' : '200px';
    menu.style.top = rect ? rect.bottom + 4 + 'px' : '200px';

    plugins.forEach(function(plugin) {
      var row = document.createElement('div');
      row.style.cssText = 'padding:6px 14px;cursor:pointer';
      row.textContent = plugin.label;
      row.title = plugin.edge_type + ' (' + plugin.structure + ')';
      row.onmouseenter = function() { row.style.background = '#f0f4ff'; };
      row.onmouseleave = function() { row.style.background = ''; };
      row.onclick = function() {
        menu.remove();
        runPluginWithParams(context, plugin, targetNodeId || context.currentNodeId());
      };
      menu.appendChild(row);
    });
    document.body.appendChild(menu);
    setTimeout(function() {
      document.addEventListener('click', function close() {
        menu.remove();
        document.removeEventListener('click', close);
      });
    }, 50);
  }

  async function loadPlugins(api) {
    if (pluginsCache) return pluginsCache;
    try {
      var data = await api('doc_structure.list_plugins', {});
      pluginsCache = data.plugins || [];
      return pluginsCache;
    } catch (error) {
      return [];
    }
  }

  function runPluginWithParams(context, plugin, nodeId) {
    if (!nodeId) {
      context.flash('Select a chapter first');
      return;
    }
    var params = plugin.params || {};
    var keys = Object.keys(params);
    if (!keys.length) {
      executePlugin(context, plugin.name, nodeId, {});
      return;
    }

    removeElement('plugin-params-modal');
    var modal = createOverlay('plugin-params-modal');
    var box = document.createElement('div');
    box.style.cssText = 'background:#fff;border-radius:8px;padding:20px;min-width:300px;box-shadow:0 8px 32px rgba(0,0,0,0.2);color:#333';
    box.innerHTML = '<h3 style="margin:0 0 12px;font-size:15px">'
      + context.escapeHtml(plugin.label) + '</h3>';
    keys.forEach(function(key) {
      var spec = params[key];
      var label = document.createElement('label');
      label.style.cssText = 'display:block;margin-bottom:8px;font-size:12px';
      label.textContent = spec.prompt || key;
      var input = document.createElement('input');
      input.id = 'plugin-param-' + key;
      input.value = spec.default || '';
      input.style.cssText = 'width:100%;padding:6px;border:1px solid #ddd;border-radius:4px;margin-top:2px;box-sizing:border-box';
      label.appendChild(input);
      box.appendChild(label);
    });
    var buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px';
    buttons.innerHTML = '<button id="plugin-cancel" style="padding:6px 12px;border:1px solid #ddd;border-radius:4px;background:#f5f5f5;cursor:pointer">Cancel</button>'
      + '<button id="plugin-run" style="padding:6px 12px;border:none;border-radius:4px;background:#4fc3f7;color:#fff;cursor:pointer;font-weight:500">Run</button>';
    box.appendChild(buttons);
    modal.appendChild(box);
    document.body.appendChild(modal);
    modal.querySelector('#plugin-cancel').onclick = function() { modal.remove(); };
    modal.onclick = function(event) { if (event.target === modal) modal.remove(); };
    modal.querySelector('#plugin-run').onclick = function() {
      var collected = {};
      keys.forEach(function(key) {
        var input = document.getElementById('plugin-param-' + key);
        if (input) collected[key] = input.value;
      });
      modal.remove();
      executePlugin(context, plugin.name, nodeId, collected);
    };
  }

  async function executePlugin(context, pluginName, nodeId, params) {
    context.flash('Running ' + pluginName + '...');
    try {
      var result = await context.api('doc_structure.run_plugin', {
        plugin_name: pluginName,
        node_id: nodeId,
        params: params
      });
      if (result.error) context.flash('Plugin error: ' + result.error);
      else if (result.output_document_id) {
        context.flash(pluginName + ' complete → doc #' + result.output_document_id);
        context.loadDocList();
      } else context.flash(pluginName + ' complete');
    } catch (error) {
      context.flash('Plugin failed: ' + error);
    }
  }

  async function showVariationDialog(context) {
    var documentId = context.currentDocId();
    if (!documentId) {
      context.flash('Open a document first');
      return;
    }
    removeElement('variation-modal');
    var modal = createOverlay('variation-modal');
    var box = document.createElement('div');
    box.style.cssText = 'background:#fff;border-radius:8px;padding:20px;min-width:320px;box-shadow:0 8px 32px rgba(0,0,0,0.2);color:#333';
    box.innerHTML = '<h3 style="margin:0 0 12px;font-size:15px">Create Variation</h3>'
      + '<label style="display:block;margin-bottom:8px;font-size:12px">Style:'
      + '<select id="var-style" style="width:100%;padding:6px;border:1px solid #ddd;border-radius:4px;margin-top:2px">'
      + '<option value="training">Training (simplified for learners)</option>'
      + '<option value="simplified">Simplified (non-technical)</option>'
      + '<option value="formal">Formal (spec language)</option>'
      + '<option value="test_spec">Test Spec (test cases)</option>'
      + '<option value="executive">Executive Summary</option></select></label>'
      + '<label style="display:block;margin-bottom:8px;font-size:12px">Title (optional):'
      + '<input id="var-title" style="width:100%;padding:6px;border:1px solid #ddd;border-radius:4px;margin-top:2px;box-sizing:border-box" placeholder="Auto-generated if empty"></label>'
      + '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">'
      + '<button id="var-cancel" style="padding:6px 12px;border:1px solid #ddd;border-radius:4px;background:#f5f5f5;cursor:pointer">Cancel</button>'
      + '<button id="var-create" style="padding:6px 12px;border:none;border-radius:4px;background:#4fc3f7;color:#fff;cursor:pointer">Create (empty)</button>'
      + '<button id="var-generate" style="padding:6px 12px;border:none;border-radius:4px;background:#66bb6a;color:#fff;cursor:pointer">Generate (LLM)</button></div>';
    modal.appendChild(box);
    document.body.appendChild(modal);
    modal.onclick = function(event) { if (event.target === modal) modal.remove(); };
    box.querySelector('#var-cancel').onclick = function() { modal.remove(); };
    box.querySelector('#var-create').onclick = function() {
      runVariation(context, modal, documentId, false);
    };
    box.querySelector('#var-generate').onclick = function() {
      runVariation(context, modal, documentId, true);
    };
  }

  async function runVariation(context, modal, documentId, generate) {
    var style = document.getElementById('var-style').value;
    var title = document.getElementById('var-title').value;
    modal.remove();
    context.flash(generate ? 'Generating variation with LLM (may take a while)...' : 'Creating variation...');
    var tool = generate ? 'doc_structure.doc_to_variation' : 'doc_structure.create_variation';
    var result = await context.api(tool, {doc_id: documentId, title: title || '', style: style});
    if (result.variation_id) {
      context.flash(generate
        ? 'Generated ' + result.chapters_generated + ' chapters in variation #' + result.variation_id
        : 'Created variation #' + result.variation_id);
      context.loadDocList();
    } else context.flash('Error: ' + (result.error || 'unknown'));
  }

  function createOverlay(id) {
    var modal = document.createElement('div');
    modal.id = id;
    modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.4);z-index:9999;display:flex;align-items:center;justify-content:center';
    return modal;
  }

  function removeElement(id) {
    var element = document.getElementById(id);
    if (element) element.remove();
  }

  window.DocEditorExtensions = {
    showPluginMenu: showPluginMenu,
    showVariationDialog: showVariationDialog
  };
})();
