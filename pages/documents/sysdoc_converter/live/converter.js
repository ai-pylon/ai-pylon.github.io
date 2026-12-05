/* Converter-backed workspace actions. Keep source selection shared by every export entry point. */
SDE.exportInput = () => SDE._isConvertedSource() ? SDE.STATE.draftPath : SDE.STATE.currentPath;
SDE._conversion = { input: '', targets: [], loading: false, busy: false, message: '', warnings: [], artifacts: [] };
SDE._conversionText = value => typeof value === 'string' ? value : (value?.message || JSON.stringify(value));
SDE._conversionEscape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

SDE.loadConversionTargets = async function(force = false) {
  const input = SDE.exportInput();
  const state = SDE._conversion;
  if (!force && state.input === input) return;
  const request = (SDE._capabilityRequest || 0) + 1;
  SDE._capabilityRequest = request;
  Object.assign(state, { input, targets: [], loading: !!input, error: '', message: '', warnings: [], artifacts: [] });
  if (!input) return;
  const result = await SDE.callTool('sysdoc_converter.capabilities', { input });
  if (request !== SDE._capabilityRequest || input !== SDE.exportInput()) return;
  state.loading = false;
  if (Array.isArray(result?.targets)) state.targets = result.targets;
  else state.error = SDE._conversionText(result?.error || result?._error || 'Could not load converter capabilities');
  SDE._refreshUI?.();
};

SDE.refreshDocumentPreview = function() {
  if (!SDE.STATE.currentPath) return;
  if (SDE.isLiveEditMode?.()) return SDE.mountLiveEditWorkspace?.();
  if (SDE._isNativeDocx() || SDE._isNativePptx()) return SDE.loadPreview(-1);
  return SDE._renderPreview();
};

SDE.conversionControls = function() {
  const state = SDE._conversion;
  const esc = SDE._conversionEscape;
  const input = SDE.exportInput();
  const ready = input && input === state.input && !state.loading;
  const options = ready ? state.targets.map(target => {
    const reason = target.available ? '' : ' — unavailable';
    return `<option value="${esc(target.format)}" ${target.available ? '' : 'disabled'}>${esc(target.format.toUpperCase() + reason)}</option>`;
  }).join('') : '';
  const available = ready && state.targets.some(target => target.available);
  const summary = !input ? 'Select a document from Files to begin.' : state.loading ? 'Checking available outputs…' : state.error || (!available ? 'No executable export targets for this source.' : 'Export uses the saved document shown below.');
  const unavailable = ready ? state.targets.filter(t => !t.available) : [];
  return `<section class="sde-conversion" aria-label="Document export" aria-busy="${state.busy}">
    <div class="sde-export-controls"><label for="sde-target">Export as</label>
      <select id="sde-target" ${!available || state.busy ? 'disabled' : ''}>${options || '<option>No outputs available</option>'}</select>
      <button type="button" data-converter-export ${!available || state.busy ? 'disabled' : ''}>${state.busy ? 'Exporting…' : 'Export…'}</button>
      <button type="button" data-converter-retry ${!input || state.busy ? 'disabled' : ''}>Refresh outputs</button>
      <span class="sde-conversion-hint">${esc(summary)}</span></div>
    ${input ? `<div class="sde-export-source">Source: <code>${esc(input)}</code></div>` : ''}
    ${unavailable.length ? `<details><summary>Unavailable outputs (${unavailable.length})</summary><ul>${unavailable.map(t => `<li>${esc(t.format.toUpperCase())}: ${esc(SDE._conversionText(t.availability_error || (t.missing_dependencies || []).join(', ') || 'Required backend unavailable'))}</li>`).join('')}</ul></details>` : ''}
    <div class="sde-conversion-feedback" role="status" aria-live="polite">${esc(state.message)}</div>
    ${state.warnings.length ? `<ul class="sde-conversion-warnings">${state.warnings.map(w => `<li>${esc(SDE._conversionText(w))}</li>`).join('')}</ul>` : ''}
    ${state.artifacts.length ? `<details open><summary>Exported files (${state.artifacts.length})</summary><ul>${state.artifacts.map(a => `<li><code>${esc(a.path)}</code></li>`).join('')}</ul></details>` : ''}
  </section>`;
};

SDE.bindConversionControls = function(el) {
  const select = el.querySelector('#sde-target');
  if (select) {
    const preferred = SDE._conversion.selected;
    const target = SDE._conversion.targets.find(t => t.format === preferred && t.available)
      || SDE._conversion.targets.find(t => t.available);
    if (target) select.value = target.format;
    select.addEventListener('change', () => { SDE._conversion.selected = select.value; });
  }
  el.querySelector('[data-converter-export]')?.addEventListener('click', () => SDE.showExportWizard(select.value));
  el.querySelector('[data-converter-retry]')?.addEventListener('click', () => {
    SDE.loadConversionTargets(true);
    SDE._refreshUI?.();
  });
};

SDE.showExportWizard = function(format) {
  const state = SDE._conversion;
  const input = SDE.exportInput();
  const target = state.targets.find(t => t.format === (format || state.selected) && t.available)
    || (!format && state.targets.find(t => t.available));
  if (!input || state.input !== input || !target || state.busy) return;
  const esc = SDE._conversionEscape;
  const extension = target.format.startsWith('md') ? 'md' : target.format;
  const output = input.replace(/(?:\.marp)?\.[^/.]+$/, '') + '-export.' + extension;
  SDE._exportDialog = { input, format: target.format, generation: SDE._openGeneration };
  AppUIDialog.show({ title: 'Export document', body: `<div class="sde-export-dialog">
    <p>Save edits and export as <strong>${esc(target.format.toUpperCase())}</strong>.</p>
    <p class="sde-export-source">Source: <code>${esc(input)}</code></p>
    <p>Fidelity: ${esc(target.fidelity || 'unspecified')}</p>
    <label for="sde-export-path">Output path (including extension)</label>
    <input id="sde-export-path" value="${esc(output)}">
    <p id="sde-export-error" role="alert"></p>
    <button id="sde-export-btn" type="button" onclick="SDE._doExportWizard()">Save and export</button>
  </div>` });
};

SDE._doExportWizard = async function() {
  const dialog = SDE._exportDialog;
  const output = document.getElementById('sde-export-path')?.value.trim();
  const error = document.getElementById('sde-export-error');
  if (!dialog || !output) { if (error) error.textContent = 'Enter an output path.'; return; }
  if (dialog.input !== SDE.exportInput() || dialog.generation !== SDE._openGeneration) {
    if (error) error.textContent = 'The open document changed. Reopen Export.';
    return;
  }
  const normalize = path => SDE._normalizePath(path).toLowerCase();
  if ([SDE.STATE.currentPath, dialog.input].some(path => normalize(path) === normalize(output))) {
    if (error) error.textContent = 'Choose a separate output path to preserve the source.';
    return;
  }
  AppUIDialog.close?.();
  await SDE.exportAs(dialog.format, output);
};

SDE.exportAs = async function(format, output) {
  if (!output) return SDE.showExportWizard(format);
  const state = SDE._conversion;
  const input = SDE.exportInput();
  const generation = SDE._openGeneration;
  if (state.busy || state.input !== input || !state.targets.some(t => t.format === format && t.available)) return;
  const current = () => input === SDE.exportInput() && generation === SDE._openGeneration;
  Object.assign(state, { busy: true, message: 'Saving document…', warnings: [], artifacts: [] });
  SDE._refreshUI?.();
  try {
    if (SDE.STATE.dirty || (SDE._isConvertedSource() && !SDE.STATE.draftSaved)) await SDE.save();
    if (!current()) return;
    if (SDE.STATE.dirty || (SDE._isConvertedSource() && !SDE.STATE.draftSaved)) throw new Error('Save failed. Export was stopped.');
    state.message = `Converting to ${format.toUpperCase()}…`;
    SDE._refreshUI?.();
    const response = await SDE.callTool('sysdoc_converter.convert', { input, format, output });
    if (!current()) return;
    const result = response?.result;
    state.warnings = result?.warnings || [];
    state.artifacts = result?.artifacts || (typeof response?.file === 'string' ? [{path: response.file}] : []);
    if (result?.errors?.length) state.warnings = state.warnings.concat(result.errors);
    if (result?.status === 'partial') state.message = 'Export partially completed. Review the reported issues and files.';
    else if (response?.error || response?._error || response?.ok === false || result?.status === 'failed') {
      throw new Error(SDE._conversionText(response?.error || response?._error || result?.errors?.[0] || 'Conversion failed'));
    } else if (response?.ok || state.artifacts.length) state.message = 'Export completed.';
    else throw new Error('The converter returned no output.');
  } catch (error) {
    if (current()) state.message = `Export failed: ${error.message}`;
  } finally {
    state.busy = false;
    SDE._refreshUI?.();
  }
};
