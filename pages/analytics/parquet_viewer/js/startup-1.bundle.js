// Main application state and initialization
let currentView = 'preview';
let loadedData = { datasets: [], names: [] };

function init() {
  const plotView = document.getElementById('plotView');
  const filterPanel = document.getElementById('filterPanel');
  const plotConfigPanel = document.getElementById('plotConfigPanel');
  if (plotView) plotView.style.display = 'none';
  if (filterPanel) filterPanel.style.display = 'block';
  if (plotConfigPanel) plotConfigPanel.style.display = 'none';
  initResize();
  
  if (typeof loadFromLocalStorage === 'function') {
    const stored = localStorage.getItem('parquetViewerData');
    if (stored) loadFromLocalStorage();
  }
  
  const basePath = document.getElementById('basePath').value;
  if (basePath && basePath.trim()) {
    loadIndex();
  } else {
    showInfo('Enter base path and click "Load Index" to start.');
    document.getElementById('basePath').focus();
  }
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll('.view-tabs button').forEach(b => b.classList.remove('active'));
  if (event && event.target) event.target.classList.add('active');
  
  const tableView = document.getElementById('tableView');
  const previewView = document.getElementById('previewView');
  const columnsView = document.getElementById('columnsView');
  const columnInfoView = document.getElementById('columnInfoView');
  const plotView = document.getElementById('plotView');
  const memoryView = document.getElementById('memoryView');
  const notificationsView = document.getElementById('notificationsView');
  const storageView = document.getElementById('storageView');
  const filterPanel = document.getElementById('filterPanel');
  const plotConfigPanel = document.getElementById('plotConfigPanel');
  
  if (tableView) tableView.style.display = 'none';
  if (previewView) previewView.style.display = 'none';
  if (columnsView) columnsView.style.display = 'none';
  if (columnInfoView) columnInfoView.style.display = 'none';
  if (plotView) plotView.style.display = 'none';
  if (memoryView) memoryView.style.display = 'none';
  if (notificationsView) notificationsView.style.display = 'none';
  if (storageView) storageView.style.display = 'none';
  
  if (view === 'table') {
    if (tableView) tableView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    updateTablePreview();
  } else if (view === 'preview') {
    if (previewView) previewView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'block';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderPreviewTables();
  } else if (view === 'columns') {
    if (columnsView) columnsView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderCustomColumnsList();
    renderHiddenColumns();
    renderColumnRenames();
    renderFilterColList();
    renderColumnOrderList();
  } else if (view === 'plot') {
    if (plotView) plotView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'block';
    if (typeof renderPlotContainers === 'function') renderPlotContainers();
    if (typeof updatePlotControls === 'function') updatePlotControls();
    if (typeof updateTraceList === 'function') updateTraceList();
    if (typeof previewColumns === 'function') previewColumns();
    const plotTraces = typeof getPlotTraces === 'function' ? getPlotTraces() : [];
    if (plotTraces.length > 0 && typeof renderPlot === 'function') {
      renderPlot();
    } else if (typeof previewTrace === 'function') {
      previewTrace();
    }
  } else if (view === 'columnInfo') {
    if (columnInfoView) columnInfoView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderColumnInfo === 'function') renderColumnInfo();
  } else if (view === 'memory') {
    if (memoryView) memoryView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderMemoryView === 'function') renderMemoryView();
  } else if (view === 'notifications') {
    if (notificationsView) notificationsView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderNotifications();
  } else if (view === 'storage') {
    if (storageView) storageView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderStorageView === 'function') renderStorageView();
  }
}

window.addEventListener('DOMContentLoaded', init);

;
// Tooltip functionality
function showTooltip(event, text) {
  let tooltip = document.getElementById('customTooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'customTooltip';
    tooltip.style.cssText = 'position:fixed;background:rgba(0,0,0,0.85);color:white;padding:8px 12px;border-radius:4px;font-size:12px;z-index:10000;pointer-events:none;max-width:300px;word-wrap:break-word;';
    document.body.appendChild(tooltip);
  }
  
  tooltip.innerHTML = text;
  tooltip.style.display = 'block';
  
  let left = event.pageX + 10;
  let top = event.pageY + 10;
  
  setTimeout(() => {
    const rect = tooltip.getBoundingClientRect();
    if (left + rect.width > window.innerWidth) left = event.pageX - rect.width - 10;
    if (top + rect.height > window.innerHeight) top = event.pageY - rect.height - 10;
    
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }, 0);
}

function showColumnTooltip(event) {
  const col = event.target.dataset.col;
  const file = event.target.dataset.file;
  const desc = getColumnDescription(col, file);
  const text = desc ? `${desc}<br><br><strong>${col}</strong>` : col;
  showTooltip(event, text);
}

function hideTooltip() {
  const tooltip = document.getElementById('customTooltip');
  if (tooltip) tooltip.style.display = 'none';
}

window.showTooltip = showTooltip;
window.hideTooltip = hideTooltip;
window.showColumnTooltip = showColumnTooltip;

;
// Data expansion utilities
function expandColumn(col) {
  if (col && typeof col === 'object' && '_const' in col) {
    const val = col._const;
    if (Array.isArray(val)) {
      return col;
    }
    return Array(col._len).fill(val);
  }
  if (col && typeof col === 'object' && '_zero_array' in col) {
    const zeroArray = new Array(col._zero_array).fill(0);
    const result = [];
    for (let i = 0; i < col._len; i++) {
      result.push([...zeroArray]);
    }
    return result;
  }
  if (Array.isArray(col) && col.length > 0 && typeof col[0] === 'string' && col[0].startsWith('[')) {
    return col;
  }
  if (col && typeof col === 'object' && '_base' in col && '_offsets' in col) {
    if (typeof col._base === 'number') {
      return col._offsets.map(offset => col._base + offset);
    } else {
      try {
        const baseMs = new Date(col._base.replace(' ', 'T')).getTime();
        return col._offsets.map(offset => {
          const d = new Date(baseMs + offset);
          const iso = d.toISOString();
          return iso.replace('T', ' ').replace('Z', '').substring(0, 23);
        });
      } catch (e) {
        return col._offsets.map(() => col._base);
      }
    }
  }
  if (col && typeof col === 'object' && '_rle' in col) {
    const hasArrays = col._rle.some(item => 
      Array.isArray(item) && Array.isArray(item[0])
    );
    if (hasArrays) {
      return col;
    }
    const result = [];
    for (const item of col._rle) {
      if (Array.isArray(item)) {
        const count = Number(item[1]);
        if (count > 0 && count < 1000000) {
          for (let i = 0; i < count; i++) {
            result.push(item[0]);
          }
        }
      } else {
        result.push(item);
      }
    }
    return result;
  }
  return col;
}

function expandData(data) {
  const expanded = {};
  for (const [key, value] of Object.entries(data)) {
    expanded[key] = expandColumn(value);
  }
  return expanded;
}

function expandColumnLimited(col, maxRows) {
  if (col && typeof col === 'object' && '_const' in col) {
    const val = col._const;
    if (Array.isArray(val)) {
      return col;
    }
    return Array(Math.min(col._len, maxRows)).fill(val);
  }
  if (col && typeof col === 'object' && '_zero_array' in col) {
    const zeroArray = new Array(col._zero_array).fill(0);
    const result = [];
    for (let i = 0; i < Math.min(col._len, maxRows); i++) {
      result.push([...zeroArray]);
    }
    return result;
  }
  if (Array.isArray(col) && col.length > 0 && typeof col[0] === 'string' && col[0].startsWith('[')) {
    return col.slice(0, maxRows);
  }
  if (col && typeof col === 'object' && '_base' in col && '_offsets' in col) {
    const offsets = col._offsets.slice(0, maxRows);
    if (typeof col._base === 'number') {
      return offsets.map(offset => col._base + offset);
    } else {
      try {
        const baseMs = new Date(col._base.replace(' ', 'T')).getTime();
        return offsets.map(offset => {
          const d = new Date(baseMs + offset);
          const iso = d.toISOString();
          return iso.replace('T', ' ').replace('Z', '').substring(0, 23);
        });
      } catch (e) {
        return offsets.map(() => col._base);
      }
    }
  }
  if (col && typeof col === 'object' && '_rle' in col) {
    const hasArrays = col._rle.some(item => 
      Array.isArray(item) && Array.isArray(item[0])
    );
    if (hasArrays) {
      return col;
    }
    const result = [];
    for (const item of col._rle) {
      if (result.length >= maxRows) break;
      if (Array.isArray(item)) {
        const count = Number(item[1]);
        if (count > 0 && count < 1000000) {
          for (let i = 0; i < count && result.length < maxRows; i++) {
            result.push(item[0]);
          }
        }
      } else {
        result.push(item);
      }
    }
    return result;
  }
  return Array.isArray(col) ? col.slice(0, maxRows) : col;
}

function getExpandedData(fileKey, columnsNeeded = null) {
  if (!window.parquetData || !window.parquetData[fileKey]) return null;
  
  if (!window.processedData) window.processedData = {};
  
  if (!window.processedData[fileKey]) {
    const data = window.parquetData[fileKey];
    const expanded = {};
    const cols = columnsNeeded || Object.keys(data);
    
    for (const key of cols) {
      if (data[key]) expanded[key] = expandColumn(data[key]);
    }
    
    window.processedData[fileKey] = expanded;
  }
  
  return window.processedData[fileKey];
}

function getExpandedDataPreview(fileKey, columnsNeeded = null, maxRows = 10) {
  if (!window.parquetData || !window.parquetData[fileKey]) return null;
  
  if (!window.previewData) window.previewData = {};
  
  if (!window.previewData[fileKey]) {
    const data = window.parquetData[fileKey];
    const expanded = {};
    const cols = columnsNeeded || Object.keys(data);
    
    for (const key of cols) {
      if (data[key]) expanded[key] = expandColumnLimited(data[key], maxRows);
    }
    
    window.previewData[fileKey] = expanded;
  }
  
  return window.previewData[fileKey];
}

function expandDataSelective(data, fileName) {
  const columnsToHide = new Set();
  if (typeof hiddenColumns !== 'undefined') {
    hiddenColumns.forEach(col => {
      if (!col.filter || fileName.includes(col.filter)) {
        columnsToHide.add(col.name);
      }
    });
  }
  
  const columnsNeeded = new Set();
  if (typeof customColumns !== 'undefined') {
    customColumns.forEach(col => {
      if (!col.filter || fileName.includes(col.filter)) {
        const matches = col.formula.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g);
        if (matches) matches.forEach(m => columnsNeeded.add(m));
      }
    });
  }
  
  const expanded = {};
  for (const [key, value] of Object.entries(data)) {
    if (!columnsToHide.has(key) || columnsNeeded.has(key)) {
      expanded[key] = expandColumn(value);
    }
  }
  return expanded;
}

;
// Lazy data loading - only expand when needed
function clearExpandedCache() {
  if (window.processedData) {
    const keys = Object.keys(window.processedData);
    keys.forEach(key => delete window.processedData[key]);
  }
  window.processedData = {};
  if (window.previewData) {
    const keys = Object.keys(window.previewData);
    keys.forEach(key => delete window.previewData[key]);
  }
  window.previewData = {};
}

function getOrExpandData(fileKey, fileName, columnsNeeded = null) {
  if (!window.parquetData || !window.parquetData[fileKey]) return null;
  
  if (!window.processedData) window.processedData = {};
  
  if (columnsNeeded && columnsNeeded.length > 0) {
    if (!window.processedData[fileKey]) window.processedData[fileKey] = {};
    const data = window.parquetData[fileKey];
    const existing = window.processedData[fileKey];
    
    const allNeededCols = new Set(columnsNeeded);
    const customColsToCompute = [];
    
    if (typeof customColumns !== 'undefined') {
      const resolveCustomColDeps = (colName, visited = new Set()) => {
        if (visited.has(colName)) return;
        visited.add(colName);
        
        const customCol = customColumns.find(c => c.name === colName && (!c.filter || fileName.includes(c.filter)));
        if (customCol) {
          const matches = customCol.formula.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g);
          if (matches) {
            matches.forEach(m => {
              allNeededCols.add(m);
              resolveCustomColDeps(m, visited);
            });
          }
          customColsToCompute.push(customCol);
        }
      };
      
      columnsNeeded.forEach(col => resolveCustomColDeps(col));
    }
    
    const columnsToExpand = Array.from(allNeededCols).filter(col => !existing[col] && data[col]);
    
    const columnsToHide = new Set();
    if (typeof hiddenColumns !== 'undefined') {
      hiddenColumns.forEach(col => {
        if (!col.filter || fileName.includes(col.filter)) {
          columnsToHide.add(col.name);
        }
      });
    }
    
    columnsToExpand.forEach(col => {
      if (!columnsToHide.has(col)) {
        existing[col] = expandColumn(data[col]);
      }
    });
    
    customColsToCompute.forEach(col => {
      if (!existing[col.name]) {
        try {
          const rowCount = Object.keys(existing).length > 0 ? existing[Object.keys(existing)[0]].length : 0;
          const newCol = [];
          const availableCols = Object.keys(existing);
          for (let i = 0; i < rowCount; i++) {
            const context = {};
            availableCols.forEach(key => { context[key] = existing[key][i]; });
            const result = new Function(...Object.keys(context), `return ${col.formula}`)(...Object.values(context));
            newCol.push(result);
          }
          existing[col.name] = newCol;
        } catch (e) {
          (window.AppUILogger?.console('analytics/parquet_viewer') || console).error(`Error computing custom column ${col.name}:`, e.message);
        }
      }
    });
    
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log(`getOrExpandData(${fileKey}, ${fileName}): expanded ${Object.keys(existing).length} columns:`, Object.keys(existing));
    return existing;
  }
  
  if (!window.processedData[fileKey]) {
    const data = window.parquetData[fileKey];
    let expanded = expandDataSelective(data, fileName);
    expanded = applyCustomColumns(expanded, fileName);
    expanded = applyColumnFilters(expanded, fileName);
    window.processedData[fileKey] = expanded;
  }
  
  return window.processedData[fileKey];
}

function getOrExpandDataPreview(fileKey, fileName, maxRows = 10) {
  if (!window.parquetData || !window.parquetData[fileKey]) return null;
  
  if (!window.previewData) window.previewData = {};
  
  if (!window.previewData[fileKey]) {
    const data = window.parquetData[fileKey];
    const expanded = {};
    const columnsToHide = new Set();
    if (typeof hiddenColumns !== 'undefined') {
      hiddenColumns.forEach(col => {
        if (!col.filter || fileName.includes(col.filter)) {
          columnsToHide.add(col.name);
        }
      });
    }
    
    const columnsNeeded = new Set();
    if (typeof customColumns !== 'undefined') {
      customColumns.forEach(col => {
        if (!col.filter || fileName.includes(col.filter)) {
          const matches = col.formula.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g);
          if (matches) matches.forEach(m => columnsNeeded.add(m));
        }
      });
    }
    
    for (const [key, value] of Object.entries(data)) {
      if (!columnsToHide.has(key) || columnsNeeded.has(key)) {
        expanded[key] = expandColumnLimited(value, maxRows);
      }
    }
    
    let result = applyCustomColumns(expanded, fileName);
    result = applyColumnFilters(result, fileName);
    window.previewData[fileKey] = result;
  }
  
  return window.previewData[fileKey];
}

;
// Notification management
let notificationLog = [];

function showInfo(message, isError = false) {
  notificationLog.push({
    message,
    isError,
    timestamp: new Date().toLocaleString()
  });
  
  if (typeof currentView !== 'undefined' && currentView === 'notifications') renderNotifications();
  
  return window.AppUIReady.then(() => {
    AppUIToast[isError ? 'error' : 'info'](message, 5000);
  });
}

function renderNotifications() {
  const container = document.getElementById('notificationsList');
  if (!container) return;
  
  if (notificationLog.length === 0) {
    container.innerHTML = '<div style="text-align:center;color:#666;padding:40px;">No notifications yet.</div>';
    return;
  }
  
  container.innerHTML = notificationLog.slice().reverse().map((n, idx) => 
    `<div style="padding:12px;margin-bottom:8px;background:${n.isError ? '#f8d7da' : '#d1ecf1'};border:1px solid ${n.isError ? '#f5c6cb' : '#bee5eb'};border-radius:4px;">
      <div style="display:flex;justify-content:space-between;align-items:start;">
        <div style="flex:1;">
          <div style="font-size:11px;color:#666;margin-bottom:4px;">${n.timestamp}</div>
          <div style="color:${n.isError ? '#721c24' : '#0c5460'};">${n.message}</div>
        </div>
        <span style="font-size:20px;margin-left:10px;">${n.isError ? '❌' : 'ℹ️'}</span>
      </div>
    </div>`
  ).join('');
}

function clearNotifications() {
  if (confirm('Clear all notifications?')) {
    notificationLog = [];
    renderNotifications();
  }
}
