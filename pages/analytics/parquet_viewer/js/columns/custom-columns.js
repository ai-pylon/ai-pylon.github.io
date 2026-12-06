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
