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
