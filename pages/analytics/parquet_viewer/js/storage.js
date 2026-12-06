// Storage management
function saveToLocalStorage(silent = false) {
  const data = {
    customColumns: typeof customColumns !== 'undefined' ? customColumns : [],
    hiddenColumns: typeof hiddenColumns !== 'undefined' ? hiddenColumns : [],
    columnRenames: typeof columnRenames !== 'undefined' ? columnRenames : [],
    columnFilters: typeof columnFilters !== 'undefined' ? columnFilters : [],
    columnOrders: typeof columnOrders !== 'undefined' ? columnOrders : [],
    plotCharts: typeof plotCharts !== 'undefined' ? plotCharts : [],
    activeChartId: typeof activeChartId !== 'undefined' ? activeChartId : 0,
    nextChartId: typeof nextChartId !== 'undefined' ? nextChartId : 1,
    pmEventMap: typeof window.PM_EVENT_MAP !== 'undefined' ? window.PM_EVENT_MAP : {}
  };
  
  try {
    localStorage.setItem('parquetViewerData', JSON.stringify(data));
    if (!silent) showInfo('Saved to localStorage');
  } catch (e) {
    showInfo('Error saving to localStorage: ' + e.message, true);
  }
}

function loadFromLocalStorage() {
  try {
    const stored = localStorage.getItem('parquetViewerData');
    if (!stored) {
      showInfo('No saved data found', true);
      return;
    }
    
    const data = JSON.parse(stored);
    
    if (data.customColumns) customColumns = data.customColumns;
    if (data.hiddenColumns) hiddenColumns = data.hiddenColumns;
    if (data.columnRenames) columnRenames = data.columnRenames;
    if (data.columnFilters) columnFilters = data.columnFilters;
    if (data.columnOrders) columnOrders = data.columnOrders;
    if (data.plotCharts) plotCharts = data.plotCharts;
    if (data.activeChartId !== undefined) activeChartId = data.activeChartId;
    if (data.nextChartId !== undefined) nextChartId = data.nextChartId;
    if (data.pmEventMap) window.PM_EVENT_MAP = data.pmEventMap;
    
    if (typeof renderCustomColumns === 'function') renderCustomColumns();
    if (typeof renderHiddenColumns === 'function') renderHiddenColumns();
    if (typeof renderColumnRenames === 'function') renderColumnRenames();
    if (typeof renderFilterList === 'function') renderFilterList();
    if (typeof renderColumnOrderList === 'function') renderColumnOrderList();
    if (typeof renderChartList === 'function') renderChartList();
    
    showInfo('Loaded from localStorage');
  } catch (e) {
    showInfo('Error loading from localStorage: ' + e.message, true);
  }
}

function clearLocalStorage() {
  if (confirm('Clear all saved data from localStorage?')) {
    localStorage.removeItem('parquetViewerData');
    showInfo('localStorage cleared');
  }
}

let currentStorageTab = 'column';

function renderStorageView() {
  const view = document.getElementById('storageView');
  if (!view) return;
  
  const stored = localStorage.getItem('parquetViewerData');
  const data = stored ? JSON.parse(stored) : null;
  
  let html = `
    <div style="padding:20px;">
      <h2>Storage Management</h2>
      <div style="margin:20px 0;padding:15px;background:#d1ecf1;border:1px solid #bee5eb;border-radius:4px;">
        <strong>ℹ️ Auto-Save Enabled:</strong> All changes to columns and plots are automatically saved to localStorage.
      </div>
      <div style="margin:20px 0;">
        <button onclick="loadAllPresets()" style="padding:10px 20px;background:#28a745;color:white;border:none;border-radius:3px;cursor:pointer;margin-right:10px;">📥 Load All Presets</button>
        <button onclick="clearLocalStorage()" style="padding:10px 20px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;">🗑️ Clear Storage</button>
      </div>
      
      <h3>Preset Management</h3>
      <div style="margin:20px 0;border:1px solid #dee2e6;border-radius:4px;">
        <div style="display:flex;border-bottom:1px solid #dee2e6;background:#f8f9fa;">
          <button onclick="switchStorageTab('column')" style="flex:1;padding:10px;background:${currentStorageTab === 'column' ? '#007bff' : 'transparent'};color:${currentStorageTab === 'column' ? 'white' : '#333'};border:none;cursor:pointer;border-right:1px solid #dee2e6;">📊 Column</button>
          <button onclick="switchStorageTab('plot')" style="flex:1;padding:10px;background:${currentStorageTab === 'plot' ? '#007bff' : 'transparent'};color:${currentStorageTab === 'plot' ? 'white' : '#333'};border:none;cursor:pointer;border-right:1px solid #dee2e6;">📈 Plot</button>
          <button onclick="switchStorageTab('event')" style="flex:1;padding:10px;background:${currentStorageTab === 'event' ? '#007bff' : 'transparent'};color:${currentStorageTab === 'event' ? 'white' : '#333'};border:none;cursor:pointer;">📋 Event</button>
        </div>
        <div id="storageTabContent" style="padding:20px;"></div>
      </div>
  `;
  
  html += `</div>`;
  view.innerHTML = html;
  renderStorageTabContent();
}

function switchStorageTab(tab) {
  currentStorageTab = tab;
  renderStorageView();
}

function renderStorageTabContent() {
  const container = document.getElementById('storageTabContent');
  if (!container) return;
  
  const stored = localStorage.getItem('parquetViewerData');
  const data = stored ? JSON.parse(stored) : null;
  
  let html = '';
  let statusHtml = '';
  let rawData = '';
  
  if (currentStorageTab === 'column') {
    if (data) {
      statusHtml = `
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:10px 0;">
          <div style="padding:10px;background:#f8f9fa;border-radius:3px;"><strong>${data.customColumns?.length || 0}</strong> Custom Columns</div>
          <div style="padding:10px;background:#f8f9fa;border-radius:3px;"><strong>${data.hiddenColumns?.length || 0}</strong> Hidden Columns</div>
          <div style="padding:10px;background:#f8f9fa;border-radius:3px;"><strong>${data.columnRenames?.length || 0}</strong> Column Renames</div>
          <div style="padding:10px;background:#f8f9fa;border-radius:3px;"><strong>${data.columnFilters?.length || 0}</strong> Column Filters</div>
        </div>
      `;
      rawData = `window.presetCustomColumns = ${JSON.stringify(data.customColumns || [], null, 2)};

window.presetHiddenColumns = ${JSON.stringify(data.hiddenColumns || [], null, 2)};

window.presetColumnRenames = ${JSON.stringify(data.columnRenames || [], null, 2)};

window.presetColumnFilters = ${JSON.stringify(data.columnFilters || [], null, 2)};

window.presetColumnOrders = ${JSON.stringify(data.columnOrders || {}, null, 2)};`;
    }
  } else if (currentStorageTab === 'plot') {
    if (data && data.plotCharts) {
      statusHtml = `
        <div style="padding:10px;background:#f8f9fa;border-radius:3px;margin:10px 0;">
          <strong>${data.plotCharts.length}</strong> Charts with <strong>${data.plotCharts.reduce((sum, c) => sum + c.traces.length, 0)}</strong> total traces
        </div>
        <div style="max-height:200px;overflow-y:auto;">
          ${data.plotCharts.map(c => `<div style="padding:8px;margin:5px 0;background:white;border:1px solid #ddd;border-radius:3px;"><strong>${c.name}</strong> (${c.traces.length} traces)</div>`).join('')}
        </div>
      `;
      rawData = `window.presetPlotCharts = ${JSON.stringify(data.plotCharts, null, 2)};

window.presetActiveChartId = ${data.activeChartId || 0};

window.presetNextChartId = ${data.nextChartId || 1};`;
    }
  } else if (currentStorageTab === 'event') {
    const eventCount = typeof window.PM_EVENT_MAP !== 'undefined' ? Object.keys(window.PM_EVENT_MAP).length : 0;
    statusHtml = `
      <div style="padding:15px;background:#fff3cd;border:1px solid #ffc107;border-radius:4px;margin-bottom:10px;">
        <strong>ℹ️ Note:</strong> Event preset defines PM_EVENT_MAP for Event Information tab descriptions.
      </div>
      <div style="padding:10px;background:#f8f9fa;border-radius:3px;margin:10px 0;">
        <strong>${eventCount}</strong> Event Definitions Loaded
      </div>
      ${eventCount > 0 ? `<div style="max-height:200px;overflow-y:auto;">
        ${Object.entries(window.PM_EVENT_MAP).slice(0, 10).map(([id, info]) => 
          `<div style="padding:8px;margin:5px 0;background:white;border:1px solid #ddd;border-radius:3px;">
            <strong>${id}</strong>: ${info.name} (${Object.keys(info.columns || {}).length} columns)
          </div>`
        ).join('')}
        ${eventCount > 10 ? `<div style="padding:8px;color:#666;text-align:center;">... and ${eventCount - 10} more</div>` : ''}
      </div>` : ''}
    `;
    rawData = eventCount > 0 ? `// Event preset for static/preset/event.js\n\nwindow.PM_EVENT_MAP = ${JSON.stringify(window.PM_EVENT_MAP, null, 2)};` : '// No event data loaded\n// Load preset/event.js to see event descriptions';
  }
  
  html = `
    <div style="margin:15px 0;">
      <button onclick="loadPresetFile('${currentStorageTab}')" style="padding:10px 20px;background:#28a745;color:white;border:none;border-radius:3px;cursor:pointer;margin-right:10px;">📥 Load from preset/${currentStorageTab}.js</button>
      <button onclick="export${currentStorageTab.charAt(0).toUpperCase() + currentStorageTab.slice(1)}Preset()" style="padding:10px 20px;background:#17a2b8;color:white;border:none;border-radius:3px;cursor:pointer;margin-right:10px;">📤 Export</button>
      <button onclick="clear${currentStorageTab.charAt(0).toUpperCase() + currentStorageTab.slice(1)}Preset()" style="padding:10px 20px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;">🗑️ Clear ${currentStorageTab.charAt(0).toUpperCase() + currentStorageTab.slice(1)}</button>
    </div>
    
    <h5>Current Status:</h5>
    ${statusHtml}
    
    ${rawData ? `
      <h5 style="margin-top:20px;">Raw JavaScript:</h5>
      <div style="position:relative;">
        <button onclick="copyPresetToClipboard('${currentStorageTab}')" style="position:absolute;top:5px;right:5px;padding:5px 10px;background:#6c757d;color:white;border:none;border-radius:3px;cursor:pointer;z-index:1;">📋 Copy</button>
        <textarea id="${currentStorageTab}PresetText" readonly style="width:100%;height:300px;padding:10px;border:1px solid #ddd;border-radius:3px;font-family:monospace;font-size:11px;background:#f8f9fa;">${rawData}</textarea>
      </div>
    ` : ''}
  `;
  
  container.innerHTML = html;
}
