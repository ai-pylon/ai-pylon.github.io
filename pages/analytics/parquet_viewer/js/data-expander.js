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
