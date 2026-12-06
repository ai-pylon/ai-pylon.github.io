function updateTablePreview() {
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  if (selected.length === 0) {
    document.getElementById('dataTable').style.display = 'none';
    document.getElementById('stats').style.display = 'none';
    showInfo('Select files to preview.');
    return;
  }
  
  let loaded = 0;
  const toLoad = [];
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    if (file && (!window.parquetData || !window.parquetData[file.key])) {
      toLoad.push(file);
    }
  });
  
  if (toLoad.length > 0) {
    toLoad.forEach(file => {
      const script = document.createElement('script');
      script.src = file.path;
      script.dataset.parquet = 'true';
      script.onload = () => {
        loaded++;
        if (loaded === toLoad.length) renderTablePreview(selected);
      };
      document.head.appendChild(script);
    });
  } else {
    renderTablePreview(selected);
  }
}

function renderTablePreview(selected) {
  const allRows = [];
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    if (file && window.processedData && window.processedData[file.key]) {
      const expanded = window.processedData[file.key];
      const columns = Object.keys(expanded);
      const rowCount = columns.length > 0 ? expanded[columns[0]].length : 0;
      const previewRows = Math.min(10, rowCount);
      
      for (let i = 0; i < previewRows; i++) {
        const row = { _source: `${item.folder}/${item.name}` };
        columns.forEach(col => {
          row[col] = expanded[col][i];
        });
        allRows.push(row);
      }
    }
  });
  
  if (allRows.length === 0) return;
  
  const columnSet = new Set(['_source']);
  allRows.forEach(row => Object.keys(row).forEach(k => columnSet.add(k)));
  const allColumns = Array.from(columnSet);
  
  document.getElementById('rowCount').textContent = allRows.length;
  document.getElementById('colCount').textContent = allColumns.length - 1;
  document.getElementById('fileCount').textContent = selected.length;
  document.getElementById('stats').style.display = 'flex';
  
  const thead = document.getElementById('tableHead');
  const tbody = document.getElementById('tableBody');
  // #28: escape via the shared helper (table.js) instead of raw String(val)
  // interpolation — same unescaped-cell bug as displayData, same fix.
  _pqFillTable(thead, tbody, allColumns, allRows);
  
  document.getElementById('dataTable').style.display = 'table';
  showInfo(`Previewing ${selected.length} file(s) with ${allRows.length} rows (10 per file).`);
}

function renderPreviewTables() {
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  if (selected.length === 0) {
    document.getElementById('previewView').innerHTML = '<div style="padding:20px;text-align:center;color:#666;">Select files to preview.</div>';
    return;
  }
  
  let loaded = 0;
  const toLoad = [];
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    if (file && (!window.parquetData || !window.parquetData[file.key])) {
      toLoad.push(file);
    }
  });
  
  if (toLoad.length > 0) {
    toLoad.forEach(file => {
      const script = document.createElement('script');
      script.src = file.path;
      script.dataset.parquet = 'true';
      script.onload = () => {
        loaded++;
        if (loaded === toLoad.length) buildPreviewTables(selected);
      };
      document.head.appendChild(script);
    });
  } else {
    buildPreviewTables(selected);
  }
}

function buildPreviewTables(selected) {
  showInfo('Processing data...');
  setTimeout(() => buildPreviewTablesAsync(selected), 10);
}

function buildPreviewTablesAsync(selected) {
  renderFilterList();
  if (!window.processedData) window.processedData = {};
  
  const byFolder = {};
  selected.forEach(item => {
    if (!byFolder[item.folder]) byFolder[item.folder] = [];
    byFolder[item.folder].push(item);
  });
  
  let html = '';
  let globalIdx = 0;
  
  // Build Quick Navigation
  const allFiles = [];
  Object.keys(byFolder).sort().forEach(folder => {
    byFolder[folder].forEach(item => {
      allFiles.push(item.name);
    });
  });
  
  if (allFiles.length > 0) {
    const checkbox = document.getElementById('showEventNamesPreview');
    const savedState = localStorage.getItem('showEventNamesPreview');
    const isChecked = checkbox ? checkbox.checked : (savedState === 'true');
    html += '<div id="quickNavContainer" style="position:sticky;top:0;z-index:100;margin:10px;padding:10px;background:#f8f9fa;border:1px solid #dee2e6;border-radius:4px;box-shadow:0 2px 4px rgba(0,0,0,0.1);">';
    html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">';
    html += '<strong>Quick Navigation:</strong>';
    html += `<label style="font-size:12px;font-weight:normal;"><input type="checkbox" id="showEventNamesPreview" onchange="toggleEventNames()"${isChecked ? ' checked' : ''}> Show Event Names</label>`;
    html += '</div>';
    allFiles.forEach(fileName => {
      const displayName = getDisplayName(fileName);
      const tooltipText = displayName !== fileName ? `${displayName} (${fileName})` : fileName;
      html += `<button class="quick-nav-btn" data-filename="${fileName.replace(/"/g, '&quot;')}" title="${tooltipText}">${displayName}</button>`;
    });
    html += '</div>';
  }
  
  Object.keys(byFolder).sort().forEach(folder => {
    html += `<div style="margin:10px;">`;
    html += `<h2 style="margin:0 0 10px 0;padding:8px;background:#e9ecef;border-radius:4px;cursor:pointer;" onclick="toggleFolderPreview('${folder}')">`;
    html += `<span id="folderToggle_${folder}">▼</span> ${folder}</h2>`;
    html += `<div id="folderPreview_${folder}" style="margin-left:15px;">`;
    
    byFolder[folder].forEach(item => {
      const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
      if (file && window.parquetData && window.parquetData[file.key]) {
        const expanded = getOrExpandDataPreview(file.key, item.name, 10);
        if (!expanded) return;
        
        if (columnSortState[globalIdx]) {
          const sortCol = columnSortState[globalIdx].column;
          const sortDir = columnSortState[globalIdx].direction;
          if (expanded[sortCol]) {
            const indices = Array.from({length: expanded[sortCol].length}, (_, i) => i);
            indices.sort((a, b) => {
              const valA = expanded[sortCol][a];
              const valB = expanded[sortCol][b];
              if (valA < valB) return sortDir === 'asc' ? -1 : 1;
              if (valA > valB) return sortDir === 'asc' ? 1 : -1;
              return 0;
            });
            Object.keys(expanded).forEach(col => {
              expanded[col] = indices.map(i => expanded[col][i]);
            });
          }
        }
        
        let columns = Object.keys(expanded);
        columns = applyColumnOrder(columns, item.name, globalIdx);
        const displayColumns = applyColumnRenames(columns, item.name);
        const rowCount = columns.length > 0 ? expanded[columns[0]].length : 0;
        const previewRows = Math.min(10, rowCount);
        const displayName = getDisplayName(item.name);
        const titleText = displayName !== item.name ? `${displayName} (${item.name})` : item.name;
        
        html += `<div id="preview_${item.name}" style="margin:10px 0;padding:10px;background:white;border-radius:4px;scroll-margin-top:150px;">`;
        html += `<h3 style="margin:0 0 10px 0;color:#007bff;cursor:pointer;" onclick="togglePreviewTable(${globalIdx})">`;
        html += `<span id="previewToggle${globalIdx}">▼</span> ${titleText} <span style="font-size:14px;color:#666;">(${rowCount} rows, ${columns.length} columns)</span></h3>`;
        html += `<div id="previewTable${globalIdx}">`;
        html += `<table style="width:100%;border-collapse:collapse;">`;
        html += '<thead>';
        html += '<tr>' + columns.map((c, colIdx) => {
          const displayName = displayColumns[colIdx];
          const isCustom = isColumnCustom(c, item.name);
          const isRenamed = isColumnRenamed(c, item.name);
          let label = displayName;
          let bgClass = '';
          if (isCustom) {
            bgClass = 'custom-column';
          } else if (isRenamed) {
            bgClass = 'renamed-column';
          }
          if (columnSortState[globalIdx] && columnSortState[globalIdx].column === c) {
            label += columnSortState[globalIdx].direction === 'asc' ? ' ▲' : ' ▼';
          }
          return `<th class="${bgClass}" style="padding:8px;border:1px solid #ddd;color:white;cursor:pointer;" data-col="${c.replace(/"/g, '&quot;')}" data-file="${item.name}" onmouseover="showColumnTooltip(event)" onmouseout="hideTooltip()" oncontextmenu="showColumnMenu(event, '${c}', '${item.name}', ${globalIdx})">${label}</th>`;
        }).join('') + '</tr>';
        
        const showStats = document.getElementById('showStatsRow') && document.getElementById('showStatsRow').checked;
        if (showStats) {
          const stats = columns.map((c, colIdx) => {
            const colData = expanded[c];
            const unique = new Set(colData).size;
            const isNumeric = colData.every(v => typeof v === 'number');
            const isCustom = isColumnCustom(c, item.name);
            const isRenamed = isColumnRenamed(c, item.name);
            let bgColor = '#e7f3ff';
            if (isCustom) bgColor = '#b3e5fc';
            else if (isRenamed) bgColor = '#c8e6c9';
            if (isNumeric) {
              const avg = (colData.reduce((a, b) => a + b, 0) / colData.length).toFixed(2);
              return `<th style="padding:4px;border:1px solid #ddd;background:${bgColor};color:#333;font-size:11px;font-weight:normal;">Avg: ${avg}, Uniq: ${unique}</th>`;
            }
            return `<th style="padding:4px;border:1px solid #ddd;background:${bgColor};color:#333;font-size:11px;font-weight:normal;">Uniq: ${unique}</th>`;
          });
          html += '<tr>' + stats.join('') + '</tr>';
        }
        html += '</thead>';
        html += '<tbody>';
        
        for (let i = 0; i < previewRows; i++) {
          html += '<tr>' + columns.map(c => {
            let val = expanded[c][i];
            if (val && typeof val === 'object' && '_const' in val) {
              val = val._const;
            }
            const display = val === undefined || val === null ? '' : (Array.isArray(val) ? JSON.stringify(val) : String(val));
            return `<td style="padding:8px;border:1px solid #ddd;">${display}</td>`;
          }).join('') + '</tr>';
        }
        
        html += '</tbody></table></div></div>';
        globalIdx++;
      }
    });
    
    html += `</div></div>`;
  });
  
  document.getElementById('previewView').innerHTML = html;
  
  // Add event delegation for quick nav buttons
  setTimeout(() => {
    const buttons = document.querySelectorAll('.quick-nav-btn');
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Found', buttons.length, 'quick nav buttons');
    buttons.forEach(btn => {
      btn.onclick = function(e) {
        e.preventDefault();
        const filename = this.dataset.filename;
        (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Navigating to:', filename);
        navigateToFile(filename);
      };
    });
  }, 100);
  
  showInfo(`Preview ready: ${selected.length} file(s) loaded.`);
}

function toggleFolderPreview(folder) {
  const content = document.getElementById(`folderPreview_${folder}`);
  const toggle = document.getElementById(`folderToggle_${folder}`);
  if (content.style.display === 'none') {
    content.style.display = 'block';
    toggle.textContent = '▼';
  } else {
    content.style.display = 'none';
    toggle.textContent = '▶';
  }
}

function togglePreviewTable(idx) {
  const table = document.getElementById(`previewTable${idx}`);
  const toggle = document.getElementById(`previewToggle${idx}`);
  if (table.style.display === 'none') {
    table.style.display = 'block';
    toggle.textContent = '▼';
  } else {
    table.style.display = 'none';
    toggle.textContent = '▶';
  }
}

function navigateToFile(fileName) {
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('navigateToFile called with:', fileName);
  const elementId = `preview_${fileName}`;
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Looking for element:', elementId);
  const element = document.getElementById(elementId);
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Element found:', element);
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    element.style.boxShadow = '0 0 10px rgba(0,123,255,0.5)';
    setTimeout(() => { element.style.boxShadow = ''; }, 2000);
  } else {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).error('Element not found:', elementId);
  }
}

function toggleEventNames() {
  const checkbox = document.getElementById('showEventNamesPreview');
  if (!checkbox) return;
  const showEventNames = checkbox.checked;
  localStorage.setItem('showEventNamesPreview', showEventNames);
  renderPreviewTables();
}

function getEventName(eventId) {
  if (window.PM_EVENT_MAP && window.PM_EVENT_MAP[eventId]) {
    return window.PM_EVENT_MAP[eventId].name;
  }
  return eventId;
}

function getDisplayName(fileName) {
  const checkbox = document.getElementById('showEventNamesPreview');
  const showEventNames = checkbox ? checkbox.checked : false;
  if (showEventNames) {
    return getEventName(fileName);
  }
  return fileName;
}

