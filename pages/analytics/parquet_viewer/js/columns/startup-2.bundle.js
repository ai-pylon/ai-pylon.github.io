// Custom column management
let customColumns = [];
const customColumnErrors = new Set();

function addCustomColumn() {
  const name = document.getElementById('customColName').value.trim();
  const formula = document.getElementById('customColFormula').value.trim();
  const description = document.getElementById('customColDescription').value.trim();
  const filter = document.getElementById('customColFilter').value.trim();
  
  if (!name || !formula) return;
  if (customColumns.find(c => c.name === name)) return;
  
  const newCol = { name, formula, description: description || null, filter: filter || null };
  customColumns.push(newCol);
  document.getElementById('customColName').value = '';
  document.getElementById('customColFormula').value = '';
  document.getElementById('customColDescription').value = '';
  document.getElementById('customColFilter').value = '';
  renderCustomColumns();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
  
  try {
    if (window.processedData) {
      Object.keys(window.processedData).forEach(fileKey => {
        const fileName = fileKey.split('_').pop();
        if (newCol.filter && !fileName.includes(newCol.filter)) return;
        
        const expanded = window.processedData[fileKey];
        const rowCount = Object.keys(expanded).length > 0 ? expanded[Object.keys(expanded)[0]].length : 0;
        const newColData = [];
        const availableCols = Object.keys(expanded);
        
        for (let i = 0; i < rowCount; i++) {
          const context = {};
          availableCols.forEach(key => { context[key] = expanded[key][i]; });
          const result = new Function(...Object.keys(context), `return ${newCol.formula}`)(...Object.values(context));
          newColData.push(result);
        }
        expanded[newCol.name] = newColData;
      });
    }
    if (currentView === 'preview') renderPreviewTables();
    if (currentView === 'plot' && typeof renderPlot === 'function') renderPlot();
  } catch (e) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).error('Error computing custom column:', e);
    showInfo('Custom column added but error computing values: ' + e.message, true);
  }
}

function removeCustomColumn(name) {
  const idx = customColumns.findIndex(c => c.name === name);
  if (idx > -1) {
    customColumns.splice(idx, 1);
    for (const key of customColumnErrors) {
      if (key.startsWith(name + '_')) customColumnErrors.delete(key);
    }
  }
  renderCustomColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function clearCustomColumns() {
  customColumns.length = 0;
  customColumnErrors.clear();
  renderCustomColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function renderCustomColumns() { renderCustomColumnsList(); }

function renderCustomColumnsList() {
  const container = document.getElementById('customColList');
  if (!container) return;
  if (customColumns.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No custom columns defined. Add one above.</div>';
    return;
  }
  container.innerHTML = '<div style="margin-bottom:10px;padding:10px;background:#fff3cd;border:1px solid #ffc107;border-radius:3px;font-size:12px;"><strong>⚠️ Note:</strong> Custom column formulas must use column names that exist in the target file type. Use "Apply to" field to specify which file types (e.g., "2005") should have this column.</div><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:15%;">Column Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:45%;">Formula</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:15%;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:25%;">Action</th></tr></thead><tbody>' + customColumns.map((c, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;word-wrap:break-word;">${c.name}</td><td style="padding:8px;border:1px solid #ddd;font-family:monospace;font-size:11px;word-wrap:break-word;max-width:0;overflow:hidden;">${c.formula}</td><td style="padding:8px;border:1px solid #ddd;word-wrap:break-word;">${c.filter || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editCustomColumn(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeCustomColumn('${c.name}')" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editCustomColumn(idx) {
  const col = customColumns[idx];
  document.getElementById('customColName').value = col.name;
  document.getElementById('customColFormula').value = col.formula;
  document.getElementById('customColDescription').value = col.description || '';
  document.getElementById('customColFilter').value = col.filter || '';
  removeCustomColumn(col.name);
}

function applyCustomColumns(expanded, fileName) {
  customColumns.forEach(col => {
    if (col.filter && !fileName.includes(col.filter)) return;
    try {
      const rowCount = Object.keys(expanded).length > 0 ? expanded[Object.keys(expanded)[0]].length : 0;
      const newCol = [];
      const availableCols = Object.keys(expanded);
      for (let i = 0; i < rowCount; i++) {
        const context = {};
        availableCols.forEach(key => { context[key] = expanded[key][i]; });
        const result = new Function(...Object.keys(context), `return ${col.formula}`)(...Object.values(context));
        newCol.push(result);
      }
      expanded[col.name] = newCol;
    } catch (e) {
      const errorKey = `${col.name}_${fileName}`;
      (window.AppUILogger?.console('analytics/parquet_viewer') || console).error(`Error computing custom column ${col.name} for file ${fileName}:`, e.message);
      if (typeof showInfo === 'function' && !customColumnErrors.has(errorKey)) {
        customColumnErrors.add(errorKey);
        showInfo(`Custom column "${col.name}" failed for file ${fileName}. Go to Column Management tab and edit it to set "Apply to" field to a specific file type.`, true);
      }
    }
  });
  return expanded;
}

function isColumnCustom(columnName, fileName) {
  return customColumns.some(c => c.name === columnName && (!c.filter || fileName.includes(c.filter)));
}

function getColumnDescription(columnName, fileName) {
  const customCol = customColumns.find(c => c.name === columnName && (!c.filter || fileName.includes(c.filter)));
  if (customCol && customCol.description) return customCol.description;
  if (typeof PM_EVENT_MAP !== 'undefined' && PM_EVENT_MAP[fileName] && PM_EVENT_MAP[fileName].columns && PM_EVENT_MAP[fileName].columns[columnName]) {
    return PM_EVENT_MAP[fileName].columns[columnName];
  }
  return '';
}

;
// Hidden column management
let hiddenColumns = [];

function addHiddenColumn() {
  const name = document.getElementById('hiddenColName').value.trim();
  const filter = document.getElementById('hiddenColFilter').value.trim();
  if (!name) return;
  if (hiddenColumns.find(c => c.name === name && c.filter === (filter || null))) return;
  hiddenColumns.push({ name, filter: filter || null });
  document.getElementById('hiddenColName').value = '';
  document.getElementById('hiddenColFilter').value = '';
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function removeHiddenColumn(name, filter) {
  const idx = hiddenColumns.findIndex(c => c.name === name && c.filter === filter);
  if (idx > -1) hiddenColumns.splice(idx, 1);
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function clearHiddenColumns() {
  hiddenColumns.length = 0;
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
}

function renderHiddenColumns() {
  const container = document.getElementById('hiddenColList');
  if (!container) return;
  if (hiddenColumns.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No hidden columns defined.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + hiddenColumns.map((c, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${c.name}</td><td style="padding:8px;border:1px solid #ddd;">${c.filter || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editHiddenColumn(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeHiddenColumn('${c.name}', ${c.filter ? `'${c.filter}'` : 'null'})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editHiddenColumn(idx) {
  const col = hiddenColumns[idx];
  document.getElementById('hiddenColName').value = col.name;
  document.getElementById('hiddenColFilter').value = col.filter || '';
  removeHiddenColumn(col.name, col.filter);
}

function applyHiddenColumns(expanded, fileName) {
  hiddenColumns.forEach(col => {
    if (col.filter && !fileName.includes(col.filter)) return;
    if (expanded[col.name]) delete expanded[col.name];
  });
  return expanded;
}

function hideColumn(columnName, fileName) {
  if (!hiddenColumns.find(c => c.name === columnName && c.filter === fileName)) {
    hiddenColumns.push({ name: columnName, filter: fileName });
  }
  renderPreviewTables();
}

;
// Column rename management
let columnRenames = [];

function addColumnRename() {
  const oldName = document.getElementById('renameColOldName').value.trim();
  const newName = document.getElementById('renameColNewName').value.trim();
  const filter = document.getElementById('renameColFilter').value.trim();
  if (!oldName || !newName) return;
  if (columnRenames.find(r => r.oldName === oldName && r.filter === (filter || null))) return;
  columnRenames.push({ oldName, newName, filter: filter || null });
  document.getElementById('renameColOldName').value = '';
  document.getElementById('renameColNewName').value = '';
  document.getElementById('renameColFilter').value = '';
  renderColumnRenames();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function renameColumn(columnName, fileName) {
  const newName = prompt(`Rename column "${columnName}" to:`, columnName);
  if (!newName || newName === columnName) return;
  const existing = columnRenames.find(r => r.oldName === columnName && r.filter === fileName);
  if (existing) {
    existing.newName = newName;
  } else {
    columnRenames.push({ oldName: columnName, newName, filter: fileName });
  }
  renderColumnRenames();
  renderPreviewTables();
}

function removeColumnRename(oldName, filter) {
  const idx = columnRenames.findIndex(r => r.oldName === oldName && r.filter === filter);
  if (idx > -1) columnRenames.splice(idx, 1);
  renderColumnRenames();
  renderPreviewTables();
}

function clearColumnRenames() {
  columnRenames.length = 0;
  renderColumnRenames();
  renderPreviewTables();
}

function renderColumnRenames() {
  const container = document.getElementById('renameColList');
  if (!container) return;
  if (columnRenames.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No renamed columns.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Original Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">New Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + columnRenames.map((r, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${r.oldName}</td><td style="padding:8px;border:1px solid #ddd;">${r.newName}</td><td style="padding:8px;border:1px solid #ddd;">${r.filter || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editColumnRename(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeColumnRename('${r.oldName}', ${r.filter ? `'${r.filter}'` : 'null'})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editColumnRename(idx) {
  const rename = columnRenames[idx];
  const newName = prompt(`Rename column "${rename.oldName}" to:`, rename.newName);
  if (newName && newName !== rename.oldName) {
    columnRenames[idx].newName = newName;
    renderColumnRenames();
    renderPreviewTables();
  }
}

function applyColumnRenames(columns, fileName) {
  return columns.map(col => {
    const rename = columnRenames.find(r => r.oldName === col && (!r.filter || fileName.includes(r.filter)));
    return rename ? rename.newName : col;
  });
}

function getOriginalColumnName(displayName, fileName) {
  const rename = columnRenames.find(r => r.newName === displayName && (!r.filter || fileName.includes(r.filter)));
  return rename ? rename.oldName : displayName;
}

function isColumnRenamed(columnName, fileName) {
  return columnRenames.some(r => r.oldName === columnName && (!r.filter || fileName.includes(r.filter)));
}

;
// Column order management
let columnOrders = {};
let reorderContext = null;

function reorderColumn(columnName, fileName, tableIdx) {
  const file = window.parquetIndex ? Object.values(window.parquetIndex).flat().find(f => f.name === fileName) : null;
  if (!file || !window.parquetData || !window.parquetData[file.key]) return;
  const data = window.parquetData[file.key];
  let expanded = expandData(data);
  expanded = applyCustomColumns(expanded, fileName);
  expanded = applyHiddenColumns(expanded, fileName);
  let columns = Object.keys(expanded);
  columns = applyColumnOrder(columns, fileName, tableIdx);
  reorderContext = { columnName, fileName, tableIdx, columns };
  document.getElementById('reorderColName').textContent = columnName;
  const list = document.getElementById('reorderColList');
  list.innerHTML = `<div style="padding:10px;border:1px solid #ddd;margin:5px 0;cursor:pointer;background:#f0f0f0;" onclick="applyReorder('__first__')"><strong>[Move to First]</strong></div>` + columns.filter(c => c !== columnName).map(c => `<div style="padding:10px;border:1px solid #ddd;margin:5px 0;cursor:pointer;" onmouseover="this.style.background='#f0f0f0'" onmouseout="this.style.background='white'" onclick="applyReorder('${c}')">${c}</div>`).join('');
  document.getElementById('reorderDialog').style.display = 'block';
  document.getElementById('reorderDialogOverlay').style.display = 'block';
}

function closeReorderDialog() {
  document.getElementById('reorderDialog').style.display = 'none';
  document.getElementById('reorderDialogOverlay').style.display = 'none';
  reorderContext = null;
}

function applyReorder(targetCol) {
  if (!reorderContext) return;
  const { columnName, fileName, tableIdx, columns } = reorderContext;
  const key = fileName;
  if (!columnOrders[key]) columnOrders[key] = [...columns];
  const currentOrder = columnOrders[key];
  const fromIdx = currentOrder.indexOf(columnName);
  if (fromIdx === -1) return;
  currentOrder.splice(fromIdx, 1);
  if (targetCol === '__first__') {
    currentOrder.unshift(columnName);
  } else {
    const toIdx = currentOrder.indexOf(targetCol);
    if (toIdx === -1) return;
    currentOrder.splice(toIdx + 1, 0, columnName);
  }
  closeReorderDialog();
  renderColumnOrderList();
  renderPreviewTables();
}

function clearColumnOrders() {
  if (!confirm('Clear all column orders?')) return;
  for (let key in columnOrders) delete columnOrders[key];
  renderColumnOrderList();
  renderPreviewTables();
}

function removeColumnOrder(fileName) {
  delete columnOrders[fileName];
  renderColumnOrderList();
  renderPreviewTables();
}

function renderColumnOrderList() {
  const container = document.getElementById('columnOrderList');
  if (!container) return;
  const orders = Object.entries(columnOrders);
  if (orders.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No custom column orders defined.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">File</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column Order</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:100px;">Action</th></tr></thead><tbody>' + orders.map(([file, order]) => {
    const orderDisplay = Array.isArray(order) ? order.join(', ') : (typeof order === 'object' ? JSON.stringify(order) : String(order));
    return `<tr><td style="padding:8px;border:1px solid #ddd;">${file}</td><td style="padding:8px;border:1px solid #ddd;font-size:11px;">${orderDisplay}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="removeColumnOrder('${file}')" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`;
  }).join('') + '</tbody></table>';
}

function applyColumnOrder(columns, fileName, tableIdx) {
  const key = fileName;
  if (!columnOrders[key]) return columns;
  const order = columnOrders[key];
  if (Array.isArray(order)) {
    return order.filter(c => columns.includes(c)).concat(columns.filter(c => !order.includes(c)));
  }
  if (typeof order !== 'object') return columns;
  const result = [...columns];
  Object.entries(order).forEach(([col, config]) => {
    if (config && config.after && columns.includes(col)) {
      const currentIdx = result.indexOf(col);
      if (currentIdx > -1) result.splice(currentIdx, 1);
      const afterIdx = result.indexOf(config.after);
      if (afterIdx > -1) {
        result.splice(afterIdx + 1, 0, col);
      } else {
        result.push(col);
      }
    }
  });
  return result;
}

;
// Column filter management
let columnFilters = [];
let filterPanelExpanded = false;
let currentFilterFile = null;
let plotConfigPanelExpanded = true;

function toggleFilterPanel() {
  filterPanelExpanded = !filterPanelExpanded;
  const content = document.getElementById('filterPanelContent');
  const toggle = document.getElementById('filterPanelToggle');
  content.style.display = filterPanelExpanded ? 'block' : 'none';
  toggle.textContent = filterPanelExpanded ? '▼' : '▶';
}

function togglePlotConfigPanel() {
  plotConfigPanelExpanded = !plotConfigPanelExpanded;
  const content = document.getElementById('plotConfigContent');
  const toggle = document.getElementById('plotConfigToggle');
  content.style.display = plotConfigPanelExpanded ? 'block' : 'none';
  toggle.textContent = plotConfigPanelExpanded ? '▼' : '▶';
}

function showFilterDialog(columnName, fileName) {
  currentFilterFile = fileName;
  const colInput = document.getElementById('filterColumn');
  const valInput = document.getElementById('filterValue');
  const panel = document.getElementById('filterPanel');
  if (!colInput || !valInput || !panel) return;
  panel.style.display = 'block';
  colInput.value = columnName;
  valInput.value = '';
  updateFilterValueSuggestions(columnName, fileName);
  valInput.focus();
  if (!filterPanelExpanded) toggleFilterPanel();
}

function updateFilterValueSuggestions(columnName, fileName) {
  const valInput = document.getElementById('filterValue');
  if (!valInput) return;
  let datalist = document.getElementById('filterValueList');
  if (!datalist) {
    datalist = document.createElement('datalist');
    datalist.id = 'filterValueList';
    document.body.appendChild(datalist);
  }
  valInput.setAttribute('list', 'filterValueList');
  const uniqueValues = new Set();
  if (window.processedData) {
    Object.keys(window.processedData).forEach(key => {
      const data = window.processedData[key];
      if (data[columnName]) {
        data[columnName].slice(0, 100).forEach(v => uniqueValues.add(v));
      }
    });
  }
  datalist.innerHTML = Array.from(uniqueValues).slice(0, 50).map(v => `<option value="${v}">`).join('');
}

function addColumnFilter() {
  const column = document.getElementById('filterColumn').value.trim();
  const operator = document.getElementById('filterOperator').value;
  const value = document.getElementById('filterValue').value.trim();
  const scope = document.getElementById('filterScope').value;
  if (!column || !value) return;
  const file = scope === 'all' ? null : currentFilterFile;
  columnFilters.push({ column, operator, value, file });
  document.getElementById('filterColumn').value = '';
  document.getElementById('filterValue').value = '';
  renderFilterList();
  renderPreviewTables();
}

function removeColumnFilter(idx) {
  columnFilters.splice(idx, 1);
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
}

function clearColumnFilters() {
  columnFilters = [];
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
}

function addColumnFilterFromTab() {
  const column = document.getElementById('filterColName').value.trim();
  const operator = document.getElementById('filterColOperator').value;
  const value = document.getElementById('filterColValue').value.trim();
  const filter = document.getElementById('filterColFilter').value.trim();
  if (!column || !value) return;
  columnFilters.push({ column, operator, value, file: filter || null });
  document.getElementById('filterColName').value = '';
  document.getElementById('filterColValue').value = '';
  document.getElementById('filterColFilter').value = '';
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function renderFilterColList() {
  const container = document.getElementById('filterColList');
  if (!container) return;
  if (columnFilters.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No filters defined.</div>';
    return;
  }
  const opLabels = { includes: 'Includes', excludes: 'Excludes', equals: 'Equals', gt: '>', lt: '<', gte: '≥', lte: '≤' };
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Operator</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Value</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + columnFilters.map((f, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${f.column}</td><td style="padding:8px;border:1px solid #ddd;">${opLabels[f.operator]}</td><td style="padding:8px;border:1px solid #ddd;">${f.value}</td><td style="padding:8px;border:1px solid #ddd;">${f.file || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editColumnFilter(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeColumnFilter(${idx})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editColumnFilter(idx) {
  const filter = columnFilters[idx];
  document.getElementById('filterColName').value = filter.column;
  document.getElementById('filterColOperator').value = filter.operator;
  document.getElementById('filterColValue').value = filter.value;
  document.getElementById('filterColFilter').value = filter.file || '';
  removeColumnFilter(idx);
}

function renderFilterList() {
  const list = document.getElementById('filterList');
  const count = document.getElementById('filterCount');
  if (!list) return;
  count.textContent = columnFilters.length > 0 ? `(${columnFilters.length} active)` : '';
  if (columnFilters.length === 0) {
    list.innerHTML = '<div style="color:#666;font-size:12px;padding:5px;">No filters applied</div>';
    return;
  }
  const opLabels = { includes: '⊃', excludes: '⊅', equals: '=', gt: '>', lt: '<', gte: '≥', lte: '≤' };
  list.innerHTML = columnFilters.map((f, idx) => `<span style="display:inline-block;background:#17a2b8;color:white;padding:5px 10px;margin:2px;border-radius:3px;cursor:pointer;font-size:12px;" onclick="editColumnFilterFromTag(${idx})" title="Click to edit">${f.column} ${opLabels[f.operator]} "${f.value}" ${f.file ? `[${f.file}]` : '[All]'} <span onclick="event.stopPropagation();removeColumnFilter(${idx})">×</span></span>`).join('');
}

function editColumnFilterFromTag(idx) {
  const filter = columnFilters[idx];
  document.getElementById('filterColumn').value = filter.column;
  document.getElementById('filterOperator').value = filter.operator;
  document.getElementById('filterValue').value = filter.value;
  const panel = document.getElementById('filterPanel');
  if (panel) panel.style.display = 'block';
  if (!filterPanelExpanded) toggleFilterPanel();
  removeColumnFilter(idx);
}

function renderFilterPane() {
  renderFilterList();
}

function applyColumnFilters(expanded, fileName) {
  columnFilters.forEach(filter => {
    if (filter.file && filter.file !== fileName) return;
    if (expanded[filter.column]) {
      const indices = [];
      for (let i = 0; i < expanded[filter.column].length; i++) {
        const val = expanded[filter.column][i];
        const filterVal = filter.value;
        let match = false;
        switch (filter.operator) {
          case 'includes': match = String(val).includes(filterVal); break;
          case 'excludes': match = !String(val).includes(filterVal); break;
          case 'equals': match = String(val) === filterVal; break;
          case 'gt': match = Number(val) > Number(filterVal); break;
          case 'lt': match = Number(val) < Number(filterVal); break;
          case 'gte': match = Number(val) >= Number(filterVal); break;
          case 'lte': match = Number(val) <= Number(filterVal); break;
        }
        if (match) indices.push(i);
      }
      Object.keys(expanded).forEach(col => {
        expanded[col] = indices.map(i => expanded[col][i]);
      });
    }
  });
  return expanded;
}

;
// Column context menu and utilities
let columnSortState = {};

function showColumnMenu(event, columnName, fileName, tableIdx) {
  event.preventDefault();
  const position = {x: event.clientX ?? event.pageX, y: event.clientY ?? event.pageY};
  const items = [
    {label: 'Add Column...', action: () => addColumnFromContext(columnName, fileName)},
    {label: 'Rename Column', action: () => renameColumn(columnName, fileName)},
    {label: 'Hide Column', action: () => hideColumn(columnName, fileName)},
    {label: 'Sort Ascending', action: () => sortColumn(columnName, tableIdx, 'asc')},
    {label: 'Sort Descending', action: () => sortColumn(columnName, tableIdx, 'desc')},
    {label: 'Filter...', action: () => showFilterDialog(columnName, fileName)},
    {label: 'Reorder...', action: () => reorderColumn(columnName, fileName, tableIdx)},
  ];
  return window.AppUIReady.then(() => AppUIContextMenu.show(position, items));
}

function addColumnFromContext(columnName, fileName) {
  if (typeof switchView === 'function') switchView('columns');
  document.getElementById('customColName').value = '';
  document.getElementById('customColFormula').value = columnName;
  document.getElementById('customColDescription').value = '';
  document.getElementById('customColFilter').value = fileName;
  document.getElementById('customColName').focus();
}

function sortColumn(columnName, tableIdx, direction) {
  columnSortState[tableIdx] = { column: columnName, direction };
  renderPreviewTables();
}

function showColumnsByFileType() {
  if (!window.processedData) {
    alert('No data loaded. Please load files first.');
    return;
  }
  const fileTypeColumns = {};
  Object.keys(window.processedData).forEach(key => {
    const fileName = key.split('_').pop();
    if (!fileTypeColumns[fileName]) {
      fileTypeColumns[fileName] = Object.keys(window.processedData[key]);
    }
  });
  const container = document.getElementById('columnsByFileTypeContent');
  container.innerHTML = Object.entries(fileTypeColumns).sort((a, b) => a[0].localeCompare(b[0])).map(([fileType, columns]) => `<div style="margin-bottom:15px;padding:10px;background:white;border:1px solid #ddd;border-radius:3px;"><strong style="color:#007bff;font-size:14px;">${fileType}</strong><div style="margin-top:8px;font-size:12px;">${columns.map(col => `<span style="display:inline-block;margin:3px;padding:3px 8px;background:#e9ecef;border-radius:3px;">${col}</span>`).join('')}</div></div>`).join('');
  document.getElementById('columnsByFileType').style.display = 'block';
}

function exportCustomColumns() {
  let code = `// Column preset\n// Load this file in HTML: <script src="js/column-preset.js"></script>\n\n`;
  if (customColumns.length > 0) code += `if (typeof customColumns !== 'undefined') {\n  customColumns.push(\n${customColumns.map(c => `    ${JSON.stringify(c)}`).join(',\n')}\n  );\n  if (typeof renderCustomColumns === 'function') renderCustomColumns();\n}\n\n`;
  if (hiddenColumns.length > 0) code += `if (typeof hiddenColumns !== 'undefined') {\n  hiddenColumns.push(\n${hiddenColumns.map(c => `    ${JSON.stringify(c)}`).join(',\n')}\n  );\n  if (typeof renderHiddenColumns === 'function') renderHiddenColumns();\n}\n\n`;
  if (columnRenames.length > 0) code += `if (typeof columnRenames !== 'undefined') {\n  columnRenames.push(\n${columnRenames.map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  );\n  if (typeof renderColumnRenames === 'function') renderColumnRenames();\n}\n\n`;
  if (columnFilters.length > 0) code += `if (typeof columnFilters !== 'undefined') {\n  columnFilters.push(\n${columnFilters.map(f => `    ${JSON.stringify(f)}`).join(',\n')}\n  );\n  if (typeof renderFilterList === 'function') renderFilterList();\n}\n\n`;
  if (Object.keys(columnOrders).length > 0) code += `if (typeof columnOrders !== 'undefined') {\n${Object.entries(columnOrders).map(([k, v]) => `  columnOrders[${JSON.stringify(k)}] = ${JSON.stringify(v)};`).join('\n')}\n}`;
  document.getElementById('exportText').value = code;
  document.getElementById('exportDialog').style.display = 'block';
}

function showImportDialog() {
  const code = prompt('Paste the custom columns preset code:');
  if (!code) return;
  try {
    eval(code);
    renderCustomColumns();
    if (currentView === 'preview') renderPreviewTables();
    alert('Preset imported successfully!');
  } catch (e) {
    alert('Error importing preset: ' + e.message);
  }
}

function copyExport() {
  const text = document.getElementById('exportText');
  text.select();
  document.execCommand('copy');
  alert('Copied to clipboard!');
}
