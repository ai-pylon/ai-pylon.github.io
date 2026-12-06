// Preset import, export, clipboard and reset actions.
function copyPresetToClipboard(type) {
  const textarea = document.getElementById(`${type}PresetText`);
  if (!textarea) return;
  
  textarea.select();
  navigator.clipboard.writeText(textarea.value).then(() => {
    showInfo('Copied to clipboard!');
  }).catch(err => {
    document.execCommand('copy');
    showInfo('Copied to clipboard!');
  });
}

function exportColumnPreset() {
  const code = `// Column preset for static/preset/column.js

window.presetCustomColumns = ${JSON.stringify(customColumns, null, 2)};

window.presetHiddenColumns = ${JSON.stringify(hiddenColumns, null, 2)};

window.presetColumnRenames = ${JSON.stringify(columnRenames, null, 2)};

window.presetColumnFilters = ${JSON.stringify(columnFilters, null, 2)};

window.presetColumnOrders = ${JSON.stringify(columnOrders, null, 2)};
`;
  
  downloadTextFile('column.js', code);
  showInfo('Column preset exported as column.js');
}

function exportPlotPreset() {
  const code = `// Plot preset for static/preset/plot.js

window.presetPlotCharts = ${JSON.stringify(plotCharts, null, 2)};

window.presetActiveChartId = ${activeChartId};

window.presetNextChartId = ${nextChartId};
`;
  
  downloadTextFile('plot.js', code);
  showInfo('Plot preset exported as plot.js');
}

function loadPresetFile(type) {
  const src = `preset/${type}.js`;
  
  showInfo(`Loading ${type} preset...`);
  
  const script = document.createElement('script');
  script.src = src;
  script.onload = () => {
    let loaded = false;
    
    if (type === 'column') {
      if (typeof window.presetCustomColumns !== 'undefined') {
        customColumns.length = 0;
        customColumns.push(...window.presetCustomColumns);
        loaded = true;
      }
      if (typeof window.presetHiddenColumns !== 'undefined') {
        hiddenColumns.length = 0;
        hiddenColumns.push(...window.presetHiddenColumns);
        loaded = true;
      }
      if (typeof window.presetColumnRenames !== 'undefined') {
        columnRenames.length = 0;
        columnRenames.push(...window.presetColumnRenames);
        loaded = true;
      }
      if (typeof window.presetColumnFilters !== 'undefined') {
        columnFilters.length = 0;
        columnFilters.push(...window.presetColumnFilters);
        loaded = true;
      }
      if (typeof window.presetColumnOrders !== 'undefined') {
        for (let key in columnOrders) delete columnOrders[key];
        Object.assign(columnOrders, window.presetColumnOrders);
        loaded = true;
      }
      
      if (loaded) {
        if (typeof renderCustomColumns === 'function') renderCustomColumns();
        if (typeof renderHiddenColumns === 'function') renderHiddenColumns();
        if (typeof renderColumnRenames === 'function') renderColumnRenames();
        if (typeof renderFilterList === 'function') renderFilterList();
        if (typeof renderFilterColList === 'function') renderFilterColList();
        if (typeof renderColumnOrderList === 'function') renderColumnOrderList();
      }
    } else if (type === 'plot') {
      if (typeof window.presetPlotCharts !== 'undefined') {
        plotCharts.length = 0;
        plotCharts.push(...window.presetPlotCharts);
        if (window.presetActiveChartId !== undefined) activeChartId = window.presetActiveChartId;
        if (window.presetNextChartId !== undefined) nextChartId = window.presetNextChartId;
        loaded = true;
        
        if (typeof renderChartList === 'function') renderChartList();
        if (typeof renderPlotContainers === 'function') renderPlotContainers();
      }
    } else if (type === 'event') {
      if (typeof window.PM_EVENT_MAP !== 'undefined') {
        loaded = true;
      }
    }
    
    if (!loaded) {
      showInfo(`No ${type} preset data found in file`, true);
      return;
    }
    
    saveToLocalStorage(true);
    renderStorageView();
    showInfo(`Loaded ${type} preset and saved to localStorage`);
  };
  
  script.onerror = () => {
    showInfo(`Failed to load ${type} preset file (preset/${type}.js not found)`, true);
  };
  
  document.head.appendChild(script);
}

function clearColumnPreset() {
  if (!confirm('Clear all column configurations?')) return;
  customColumns.length = 0;
  hiddenColumns.length = 0;
  columnRenames.length = 0;
  columnFilters.length = 0;
  for (let key in columnOrders) delete columnOrders[key];
  if (typeof renderCustomColumns === 'function') renderCustomColumns();
  if (typeof renderHiddenColumns === 'function') renderHiddenColumns();
  if (typeof renderColumnRenames === 'function') renderColumnRenames();
  if (typeof renderFilterList === 'function') renderFilterList();
  if (typeof renderFilterColList === 'function') renderFilterColList();
  if (typeof renderColumnOrderList === 'function') renderColumnOrderList();
  saveToLocalStorage(true);
  renderStorageView();
  showInfo('Column preset cleared');
}

function clearPlotPreset() {
  if (!confirm('Clear all plot configurations?')) return;
  plotCharts.length = 0;
  activeChartId = 0;
  nextChartId = 1;
  if (typeof renderChartList === 'function') renderChartList();
  if (typeof renderPlotContainers === 'function') renderPlotContainers();
  saveToLocalStorage(true);
  renderStorageView();
  showInfo('Plot preset cleared');
}

function exportEventPreset() {
  const code = `// Event preset for static/preset/event.js\n\nwindow.PM_EVENT_MAP = ${JSON.stringify(window.PM_EVENT_MAP || {}, null, 2)};\n`;
  downloadTextFile('event.js', code);
  showInfo('Event preset exported as event.js');
}

function clearEventPreset() {
  if (!confirm('Clear event map data?')) return;
  window.PM_EVENT_MAP = {};
  saveToLocalStorage(true);
  renderStorageView();
  showInfo('Event preset cleared');
}

function loadAllPresets() {
  if (!confirm('Load all presets (column, plot, event)?')) return;
  let loaded = 0;
  const total = 3;
  const onComplete = () => {
    loaded++;
    if (loaded === total) {
      showInfo('All presets loaded successfully');
      renderStorageView();
    }
  };
  loadPresetFile('column');
  setTimeout(() => loadPresetFile('plot'), 100);
  setTimeout(() => loadPresetFile('event'), 200);
}
