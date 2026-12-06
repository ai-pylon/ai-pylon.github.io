// Filter system
const activeFilters = { include: [], exclude: [] };

function previewFilter() {
  const input = document.getElementById('filterText');
  const filter = input.value.trim().toLowerCase();
  const preview = document.getElementById('previewCount');
  
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.parentElement.style.backgroundColor = '';
  });
  
  if (!filter || !window.parquetIndex) {
    preview.textContent = '';
    return;
  }
  
  let count = 0;
  const matchedFolders = new Set();
  
  Object.keys(window.parquetIndex).forEach(folder => {
    if (folder.toLowerCase().includes(filter)) {
      matchedFolders.add(folder);
      const folderCheck = document.getElementById(`folder_${folder}`);
      if (folderCheck) folderCheck.parentElement.style.backgroundColor = '#ffffcc';
      count += window.parquetIndex[folder].length;
    }
  });
  
  document.querySelectorAll('input[type="checkbox"][data-name]').forEach(cb => {
    if (!matchedFolders.has(cb.dataset.folder) && cb.dataset.name.toLowerCase().includes(filter)) {
      count++;
      cb.parentElement.style.backgroundColor = '#ffffcc';
    }
  });
  
  preview.textContent = `(${count} file${count !== 1 ? 's' : ''} match)`;
}

function addFilter() {
  const input = document.getElementById('filterText');
  const filterText = input.value.trim();
  const type = document.querySelector('input[name="filterType"]:checked').value;
  
  if (!filterText) return;
  
  const filters = filterText.split(',').map(f => f.trim()).filter(f => f && !activeFilters[type].includes(f));
  if (filters.length === 0) return;
  
  activeFilters[type].push(...filters);
  input.value = '';
  document.getElementById('previewCount').textContent = '';
  renderFilters();
  applyFilters();
}

function removeFilter(type, filter) {
  const idx = activeFilters[type].indexOf(filter);
  if (idx > -1) activeFilters[type].splice(idx, 1);
  renderFilters();
  applyFilters();
}

function clearFilters() {
  activeFilters.include = [];
  activeFilters.exclude = [];
  renderFilters();
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
  window.parquetData = {};
  window.processedData = {};
  document.querySelectorAll('script[data-parquet]').forEach(s => s.remove());
  if (currentView === 'preview') renderPreviewTables();
}

function renderFilters() {
  const container = document.getElementById('filterTags');
  const includeTags = activeFilters.include.map(f => 
    `<span style="display:inline-block;background:#28a745;color:white;padding:5px 10px;margin:2px;border-radius:3px;cursor:pointer;" onclick="removeFilter('include','${f}')">+${f} ×</span>`
  );
  const excludeTags = activeFilters.exclude.map(f => 
    `<span style="display:inline-block;background:#dc3545;color:white;padding:5px 10px;margin:2px;border-radius:3px;cursor:pointer;" onclick="removeFilter('exclude','${f}')">-${f} ×</span>`
  );
  container.innerHTML = [...includeTags, ...excludeTags].join('');
}

function applyFilters() {
  if (activeFilters.include.length === 0 && activeFilters.exclude.length === 0) return;
  
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
  
  activeFilters.include.forEach(filter => {
    const f = filter.toLowerCase();
    
    Object.keys(window.parquetIndex).forEach(folder => {
      if (folder.toLowerCase().includes(f)) {
        const folderCheck = document.getElementById(`folder_${folder}`);
        folderCheck.checked = true;
        toggleFolder(folder);
      }
    });
    
    document.querySelectorAll('input[type="checkbox"][data-name]').forEach(cb => {
      if (cb.dataset.name.toLowerCase().includes(f) || cb.dataset.folder.toLowerCase().includes(f)) {
        cb.checked = true;
        if (cb.onchange) cb.onchange();
      }
    });
  });
  
  activeFilters.exclude.forEach(filter => {
    const f = filter.toLowerCase();
    
    Object.keys(window.parquetIndex).forEach(folder => {
      if (folder.toLowerCase().includes(f)) {
        const folderCheck = document.getElementById(`folder_${folder}`);
        folderCheck.checked = false;
        toggleFolder(folder);
      }
    });
    
    document.querySelectorAll('input[type="checkbox"][data-name]').forEach(cb => {
      if (cb.dataset.name.toLowerCase().includes(f) || cb.dataset.folder.toLowerCase().includes(f)) {
        cb.checked = false;
        if (cb.onchange) cb.onchange();
      }
    });
  });
  
  if (currentView === 'preview') renderPreviewTables();
}

;
// File loading and tree building
let basePath = '';



function loadIndex() {
  let inputPath = document.getElementById('basePath').value;
  if (!inputPath) {
    showInfo('Please enter a path to the index file.', true);
    return;
  }
  
  let indexPath = inputPath;
  
  // If path doesn't end with .js, assume it's a directory and append /total.parquet.js
  if (!inputPath.endsWith('.js')) {
    indexPath = inputPath.replace(/[\\/]+$/, '') + '/total.parquet.js';
  }
  
  // Extract base path (directory containing the .js file)
  const lastSlash = Math.max(indexPath.lastIndexOf('/'), indexPath.lastIndexOf('\\'));
  basePath = lastSlash > 0 ? indexPath.substring(0, lastSlash) : '.';
  
  showInfo('Loading index...');
  const script = document.createElement('script');
  script.src = indexPath;
  script.onload = () => {
    if (!window.parquetIndex) {
      showInfo('Error: Index file not found or invalid.', true);
      return;
    }
    
    Object.keys(window.parquetIndex).forEach(folder => {
      window.parquetIndex[folder].forEach(file => {
        file.path = basePath + '/' + file.path.replace('./', '');
      });
    });
    
    buildFileTree();
    applyFilters();
    renderPreviewTables();
    showInfo('Index loaded. Select files to preview.');
    setTimeout(() => document.getElementById('filterText').focus(), 0);
  };
  script.onerror = () => {
    showInfo('Error: Could not load index file from specified path.', true);
  };
  document.head.appendChild(script);
}

function loadFileCompressed(folder, file) {
  if (window.parquetData && window.parquetData[file.key]) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('File already loaded:', file.key);
    return;
  }
  
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Loading file:', file.path);
  const script = document.createElement('script');
  script.src = file.path;
  script.dataset.parquet = 'true';
  script.onload = () => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Script loaded:', file.path);
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('parquetData keys:', window.parquetData ? Object.keys(window.parquetData) : 'undefined');
  };
  script.onerror = (e) => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).error('Failed to load:', file.path, e);
  };
  document.head.appendChild(script);
}

function loadFiles(selected) {
  showInfo(`Loading ${selected.length} file(s)...`);
  let loaded = 0;
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    if (file) {
      const script = document.createElement('script');
      script.src = file.path;
      script.dataset.parquet = 'true';
      script.onload = () => {
        loaded++;
        if (loaded === selected.length) {
          const datasets = [];
          const names = [];
          
          selected.forEach(item => {
            const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
            if (file && window.parquetData && window.parquetData[file.key]) {
              datasets.push(window.parquetData[file.key]);
              names.push(`${item.folder}/${item.name}`);
            }
          });
          
          if (datasets.length > 0) {
            loadedData = { datasets, names };
            displayData(datasets, names);
          } else {
            showInfo('No data loaded.', true);
          }
        }
      };
      document.head.appendChild(script);
    }
  });
}

;
function buildFileTree() {
  const tree = document.getElementById('fileTree');
  tree.innerHTML = '';
  
  Object.keys(window.parquetIndex).sort().forEach(folder => {
    const folderDiv = document.createElement('div');
    folderDiv.style.marginBottom = '5px';
    
    const folderHeader = document.createElement('div');
    folderHeader.style.cssText = 'display:flex;align-items:center;padding:3px;background:#e9ecef;border-radius:3px;cursor:pointer;';
    
    const expandIcon = document.createElement('span');
    expandIcon.textContent = '▼';
    expandIcon.id = `expand_${folder}`;
    expandIcon.style.cssText = 'display:inline-block;width:16px;font-size:10px;';
    
    const folderCheck = document.createElement('input');
    folderCheck.type = 'checkbox';
    folderCheck.id = `folder_${folder}`;
    folderCheck.style.margin = '0 5px';
    folderCheck.onclick = (e) => e.stopPropagation();
    folderCheck.onchange = () => toggleFolder(folder);
    
    const folderLabel = document.createElement('strong');
    folderLabel.textContent = folder;
    folderLabel.style.flex = '1';
    
    folderHeader.onclick = () => toggleFolderExpand(folder);
    folderHeader.appendChild(expandIcon);
    folderHeader.appendChild(folderCheck);
    folderHeader.appendChild(folderLabel);
    
    const filesDiv = document.createElement('div');
    filesDiv.id = `files_${folder}`;
    filesDiv.style.marginLeft = '20px';
    filesDiv.style.marginTop = '3px';
    
    window.parquetIndex[folder].forEach(file => {
      const fileDiv = document.createElement('div');
      fileDiv.style.padding = '2px 0';
      
      const fileCheck = document.createElement('input');
      fileCheck.type = 'checkbox';
      fileCheck.id = `file_${folder}_${file.name}`;
      fileCheck.dataset.folder = folder;
      fileCheck.dataset.name = file.name;
      fileCheck.style.marginRight = '5px';
      
      const fileLabel = document.createElement('label');
      fileLabel.textContent = file.name;
      fileLabel.style.cursor = 'pointer';
      
      fileCheck.onchange = () => {
        if (fileCheck.checked) {
          loadFileCompressed(folder, file);
          setTimeout(() => {
            if (currentView === 'plot') { 
              if (typeof previewColumns === 'function') previewColumns(); 
              if (typeof previewTrace === 'function') previewTrace(); 
            } else if (currentView === 'table') {
              updateTablePreview();
            } else if (currentView === 'preview') {
              renderPreviewTables();
            } else if (currentView === 'columnInfo') {
              if (typeof loadColumnInfo === 'function') loadColumnInfo();
            } else if (currentView === 'memory') {
              if (typeof renderMemoryView === 'function') renderMemoryView();
            }
          }, 200);
        }
      };
      
      fileLabel.onclick = () => { 
        fileCheck.checked = !fileCheck.checked; 
        fileCheck.onchange();
      };
      
      fileDiv.appendChild(fileCheck);
      fileDiv.appendChild(fileLabel);
      filesDiv.appendChild(fileDiv);
    });
    
    folderDiv.appendChild(folderHeader);
    folderDiv.appendChild(filesDiv);
    tree.appendChild(folderDiv);
  });
}

function toggleFolderExpand(folder) {
  const filesDiv = document.getElementById(`files_${folder}`);
  const expandIcon = document.getElementById(`expand_${folder}`);
  if (filesDiv.style.display === 'none') {
    filesDiv.style.display = 'block';
    expandIcon.textContent = '▼';
  } else {
    filesDiv.style.display = 'none';
    expandIcon.textContent = '▶';
  }
}

function toggleFolder(folder) {
  const folderCheck = document.getElementById(`folder_${folder}`);
  const checkboxes = document.querySelectorAll(`input[data-folder="${folder}"]`);
  checkboxes.forEach(cb => {
    cb.checked = folderCheck.checked;
    if (cb.checked) {
      const file = window.parquetIndex[cb.dataset.folder].find(f => f.name === cb.dataset.name);
      if (file) loadFileCompressed(cb.dataset.folder, file);
    }
  });
  if (currentView === 'plot') { 
    previewColumns(); 
    previewTrace(); 
  } else if (currentView === 'table') {
    updateTablePreview();
  } else if (currentView === 'preview') {
    renderPreviewTables();
  } else if (currentView === 'columnInfo') {
    loadColumnInfo();
  } else if (currentView === 'memory') {
    setTimeout(() => { if (typeof renderMemoryView === 'function') renderMemoryView(); }, 100);
  }
}

function loadSelected() {
  const filterText = document.getElementById('filterText').value.trim();
  if (filterText) addFilter();
  
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  if (selected.length === 0) {
    showInfo('Please select at least one file.', true);
    return;
  }
  
  window.parquetData = {};
  document.querySelectorAll('script[data-parquet]').forEach(s => s.remove());
  loadedData = { datasets: [], names: [] };
  if (typeof customColumnErrors !== 'undefined') customColumnErrors.clear();
  
  loadFiles(selected);
}


;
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


;
// Sidebar functionality
let sidebarWidth = 350;
let isResizing = false;

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const collapseBtn = document.getElementById('collapseBtn');
  const isCollapsed = sidebar.classList.contains('collapsed');
  
  if (isCollapsed) {
    sidebar.classList.remove('collapsed');
    sidebar.style.width = sidebarWidth + 'px';
    collapseBtn.textContent = '◀';
  } else {
    const computedWidth = sidebar.offsetWidth;
    if (computedWidth > 0) {
      sidebarWidth = computedWidth;
    }
    sidebar.classList.add('collapsed');
    collapseBtn.textContent = '▶';
  }
  
  setTimeout(() => {
    if (currentView === 'plot') {
      const containerId = `plotContainer_${activeChartId}`;
      const container = document.getElementById(containerId);
      if (container && typeof Plotly !== 'undefined') {
        Plotly.Plots.resize(containerId);
      }
    }
  }, 300);
}

function initResize() {
  const resizeHandle = document.getElementById('resizeHandle');
  const sidebar = document.getElementById('sidebar');
  
  if (!resizeHandle || !sidebar) return;
  
  resizeHandle.addEventListener('mousedown', (e) => {
    if (e.target.id === 'collapseBtn' || e.target.closest('#collapseBtn')) return;
    isResizing = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const newWidth = e.clientX;
    if (newWidth >= 200 && newWidth <= 800) {
      sidebar.style.width = newWidth + 'px';
      sidebarWidth = newWidth;
    }
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (currentView === 'plot') {
        const containerId = `plotContainer_${activeChartId}`;
        const container = document.getElementById(containerId);
        if (container && typeof Plotly !== 'undefined') {
          Plotly.Plots.resize(containerId);
        }
      }
    }
  });
}

;
// Plot-data transformation, independent of Plotly layout and page mounting.
function buildPlotDataTraces(plotTraces, {getColumn, getOrExpandData}) {
  const traces = [];
  
  plotTraces.forEach(trace => {
    if (!trace.visible) return;
    
    const xCol = trace.xCol || getColumn('xColumn');
    const yCol = trace.yCol || getColumn('yColumn');
    const groupCol = trace.groupCol || getColumn('groupColumn');
    
    const columnsNeeded = [xCol, yCol];
    if (groupCol) columnsNeeded.push(groupCol);
    if (trace.hoverCols) columnsNeeded.push(...trace.hoverCols);
    
    let expanded;
    if (trace.mergeFiles && Array.isArray(trace.mergeFiles)) {
      expanded = {};
      trace.mergeFiles.forEach(fileKey => {
        const parts = trace.name.split('/');
        const fileName = parts[1] || fileKey.split('_').pop();
        const fileData = getOrExpandData(fileKey, fileName, columnsNeeded);
        if (fileData) {
          columnsNeeded.forEach(col => {
            if (fileData[col]) {
              if (!expanded[col]) expanded[col] = [];
              expanded[col] = expanded[col].concat(fileData[col]);
            }
          });
        }
      });
      if (Object.keys(expanded).length === 0) return;
    } else {
      const parts = trace.name.split('/');
      const fileName = parts[1] || trace.fileKey.split('_').pop();
      expanded = getOrExpandData(trace.fileKey, fileName, columnsNeeded);
      (window.AppUILogger?.console('analytics/parquet_viewer') || console).log(`renderPlotAsync: trace=${trace.name}, expanded=`, expanded, `xCol=${xCol}, yCol=${yCol}`);
      if (!expanded) {
        (window.AppUILogger?.console('analytics/parquet_viewer') || console).log(`renderPlotAsync: expanded is null/undefined for ${trace.name}`);
        return;
      }
    }
    
    if (!expanded[xCol] || !expanded[yCol]) {
      (window.AppUILogger?.console('analytics/parquet_viewer') || console).log(`renderPlotAsync: missing columns for ${trace.name}: xCol=${xCol} exists=${!!expanded[xCol]}, yCol=${yCol} exists=${!!expanded[yCol]}`);
      return;
    }
    
    const traceType = trace.traceType || 'scatter';
    const yaxis = trace.yaxis || 'y';
    const stackgroup = traceType === 'bar' ? (trace.stackGroup || yaxis) : undefined;
    
    if (groupCol && expanded[groupCol]) {
      const groups = Object.create(null);
      for (let i = 0; i < expanded[xCol].length; i++) {
        const groupVal = expanded[groupCol][i];
        if (!groups[groupVal]) groups[groupVal] = { x: [], y: [], text: [] };
        groups[groupVal].x.push(expanded[xCol][i]);
        groups[groupVal].y.push(expanded[yCol][i]);
        const rowText = (trace.hoverCols || Object.keys(expanded)).map(col => `${col}: ${expanded[col][i]}`).join('<br>');
        groups[groupVal].text.push(rowText);
      }
      
      Object.keys(groups).forEach(g => {
        if (!trace.visibleGroups || trace.visibleGroups.includes(String(g))) {
          const parts = trace.name.split('/');
          const folder = parts[0];
          const fileType = parts[1];
          const displayName = trace.legendName || `${folder}/${fileType}:${yCol}`;
          const traceObj = {
            x: groups[g].x,
            y: groups[g].y,
            name: `${displayName}_${g}`,
            type: traceType === 'bar' ? 'bar' : 'scatter',
            mode: traceType === 'scatter' ? 'lines+markers' : undefined,
            yaxis
          };
          if (stackgroup) traceObj.stackgroup = stackgroup;
          if (trace.hoverCols) {
            traceObj.text = groups[g].text;
            traceObj.hovertemplate = '%{text}<extra></extra>';
          } else {
            traceObj.hovertemplate = `${xCol}: %{x}<br>${yCol}: %{y}<br>Total: %{y}<extra></extra>`;
          }
          if (trace.color) {
            traceObj.marker = { color: trace.color };
            if (traceType === 'scatter') traceObj.line = { color: trace.color };
          }
          traces.push(traceObj);
        }
      });
    } else {
      const parts = trace.name.split('/');
      const folder = parts[0];
      const fileType = parts[1];
      const displayName = trace.legendName || `${folder}/${fileType}:${yCol}`;
      const traceObj = {
        x: expanded[xCol],
        y: expanded[yCol],
        name: displayName,
        type: traceType === 'bar' ? 'bar' : 'scatter',
        mode: traceType === 'scatter' ? 'lines+markers' : undefined,
        yaxis
      };
      if (stackgroup) traceObj.stackgroup = stackgroup;
      if (trace.hoverCols) {
        traceObj.text = expanded[xCol].map((_, i) => trace.hoverCols.map(col => `${col}: ${expanded[col][i]}`).join('<br>'));
        traceObj.hovertemplate = '%{text}<extra></extra>';
      } else {
        if (traceType === 'bar') {
          traceObj.hovertemplate = `${xCol}: %{x}<br>${yCol}: %{y}<extra></extra>`;
        } else {
          traceObj.hovertemplate = `${xCol}: %{x}<br>${yCol}: %{y}<extra></extra>`;
        }
      }
      if (trace.color) {
        traceObj.marker = { color: trace.color };
        if (traceType === 'scatter') traceObj.line = { color: trace.color };
      }
      traces.push(traceObj);
    }
  });
  
  return traces;
}

;
// Plot functionality
let plotCharts = [{ id: 0, name: 'New Chart', traces: [] }];
let activeChartId = 0;
let nextChartId = 1;
let presetChartsLoaded = false;
let colorPickerState = { idx: null, originalColor: null };

function getActiveChart() {
  return plotCharts.find(c => c.id === activeChartId) || plotCharts[0];
}

function getPlotTraces() {
  return getActiveChart().traces;
}

function setPlotTraces(traces) {
  getActiveChart().traces = traces;
}

function updatePlotControls() {
  const plotTraces = getPlotTraces();
  if (plotTraces.length === 0) {
    previewColumns();
    return;
  }
  
  if (!window.parquetData || !window.parquetData[plotTraces[0].fileKey]) {
    previewColumns();
    return;
  }
  const data = window.parquetData[plotTraces[0].fileKey];
  let columns = Object.keys(data);
  const fileName = plotTraces[0].name.split('/')[1];
  columns = applyColumnOrder(columns, fileName, 0);
  const displayColumns = applyColumnRenames(columns, fileName);
  const xSelect = document.getElementById('xColumn');
  const ySelect = document.getElementById('yColumn');
  const groupSelect = document.getElementById('groupColumn');
  const currentX = xSelect.value;
  const currentY = ySelect.value;
  const currentGroup = groupSelect.value;
  
  if (columns.length === 0) return;
  
  xSelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  ySelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  groupSelect.innerHTML = '<option value="">None</option>' + columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  
  if (currentX && columns.includes(currentX)) xSelect.value = currentX;
  if (currentY && columns.includes(currentY)) ySelect.value = currentY;
  else if (columns.length >= 2) ySelect.selectedIndex = 1;
  if (currentGroup && columns.includes(currentGroup)) groupSelect.value = currentGroup;
}

function renderPlot() {
  const plotTraces = getPlotTraces();
  if (plotTraces.length === 0) return;
  
  showInfo('Rendering plot...');
  setTimeout(() => renderPlotAsync(), 10);
}

function renderPlotAsync() {
  const plotTraces = getPlotTraces();
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: plotTraces=', plotTraces);
  if (plotTraces.length === 0) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: no traces, returning');
    return;
  }
  
  const chart = getActiveChart();
  
  const traces = buildPlotDataTraces(plotTraces, {
    getColumn: id => document.getElementById(id).value,
    getOrExpandData
  });

  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: generated traces=', traces.length);
  if (traces.length === 0) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: no traces generated, returning');
    const containerId = `plotContainer_${activeChartId}`;
    const container = document.getElementById(containerId);
    if (container) {
      const reasons = [];
      if (plotTraces.length === 0) reasons.push('No traces added to chart');
      else if (plotTraces.every(t => !t.visible)) reasons.push('All traces are hidden');
      else {
        const missingData = plotTraces.filter(t => t.visible && (!window.parquetData || !window.parquetData[t.fileKey]));
        if (missingData.length > 0) reasons.push(`${missingData.length} trace(s) missing data files`);
        const missingCols = plotTraces.filter(t => t.visible && window.parquetData && window.parquetData[t.fileKey] && (!window.parquetData[t.fileKey][t.xCol] || !window.parquetData[t.fileKey][t.yCol]));
        if (missingCols.length > 0) reasons.push(`${missingCols.length} trace(s) have invalid columns`);
      }
      const msg = reasons.length > 0 ? reasons.join(', ') : 'No traces generated';
      container.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;color:#666;padding:20px;text-align:center;"><div style="font-size:18px;margin-bottom:10px;">⚠️ No Plot Data</div><div style="font-size:14px;">${msg}</div><div style="font-size:12px;margin-top:10px;color:#999;">Load files from sidebar or add traces in Plot Configuration</div></div>`;
    }
    return;
  }
  
  const containerId = `plotContainer_${activeChartId}`;
  const container = document.getElementById(containerId);
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: containerId=', containerId, 'container=', container);
  if (!container) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: container not found!');
    return;
  }
  
  const xCol = plotTraces[0].xCol || document.getElementById('xColumn').value;
  const yCol = plotTraces[0].yCol || document.getElementById('yColumn').value;
  const fileName = plotTraces[0].name.split('/')[1];
  const cols = window.parquetData && window.parquetData[plotTraces[0].fileKey] ? Object.keys(window.parquetData[plotTraces[0].fileKey]) : [];
  const displayCols = applyColumnRenames(cols, fileName);
  const xLabel = displayCols[cols.indexOf(xCol)] || xCol;
  const yLabel = displayCols[cols.indexOf(yCol)] || yCol;
  const showLegend = chart.showLegend !== false;
  const unifiedHover = chart.unifiedHover !== false;
  const hasBarTraces = plotTraces.some(t => t.visible && t.traceType === 'bar');
  const layout = {
    title: { text: chart.name, font: { size: 16 } },
    xaxis: { title: xLabel },
    yaxis: { title: yLabel },
    height: container.offsetHeight,
    margin: { r: 80, t: 50 },
    showlegend: showLegend,
    legend: { x: 0.98, y: 0.98, xanchor: 'right', yanchor: 'top', bgcolor: 'rgba(255,255,255,0.8)', bordercolor: '#ddd', borderwidth: 1 },
    hovermode: unifiedHover ? 'x unified' : 'closest'
  };
  
  if (hasBarTraces) {
    layout.barmode = 'stack';
  }
  
  const hasY2 = plotTraces.some(t => t.visible && t.yaxis === 'y2');
  if (hasY2) {
    const y2Trace = plotTraces.find(t => t.visible && t.yaxis === 'y2');
    const y2Col = y2Trace.yCol;
    const y2FileKey = y2Trace.fileKey;
    const y2FileName = y2Trace.name.split('/')[1];
    const y2Cols = y2FileKey && window.parquetData && window.parquetData[y2FileKey] ? Object.keys(window.parquetData[y2FileKey]) : [];
    const y2DisplayCols = applyColumnRenames(y2Cols, y2FileName);
    const y2Label = y2DisplayCols[y2Cols.indexOf(y2Col)] || y2Col;
    layout.yaxis2 = { title: y2Label, overlaying: 'y', side: 'right' };
  }
  
  if (chart.yaxisRange) {
    const range = chart.yaxisRange.split(',').map(v => parseFloat(v.trim()));
    if (range.length === 2 && !isNaN(range[0]) && !isNaN(range[1])) {
      layout.yaxis.range = range;
    }
  }
  if (chart.yaxis2Range) {
    const range = chart.yaxis2Range.split(',').map(v => parseFloat(v.trim()));
    if (range.length === 2 && !isNaN(range[0]) && !isNaN(range[1])) {
      if (!layout.yaxis2) layout.yaxis2 = { overlaying: 'y', side: 'right' };
      layout.yaxis2.range = range;
    }
  }
  
  if (traces.length > 0 && traces[0].x.length > 0) {
    const firstX = traces[0].x[0];
    if (typeof firstX === 'string' && (firstX.includes('-') || firstX.includes(':'))) {
      layout.xaxis.type = 'date';
    }
  }
  
  const config = { responsive: true };
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: calling Plotly.react with', traces.length, 'traces');
  Plotly.react(containerId, traces, layout, config).then(() => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: Plotly.react completed');
    showInfo('Plot ready.');
  }).catch(err => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).error('renderPlotAsync: Plotly.react error:', err);
  });
}

let resizeTimeout;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimeout);
  resizeTimeout = setTimeout(() => {
    if (currentView === 'plot') {
      const containerId = `plotContainer_${activeChartId}`;
      if (document.getElementById(containerId) && typeof Plotly !== 'undefined') {
        Plotly.Plots.resize(containerId);
      }
    }
  }, 250);
});

;

function updateTraceList() {
  renderChartList();
}

let editingTraceIdx = null;
let traceEditPanelExpanded = true;

function toggleTraceEditPanel() {
  traceEditPanelExpanded = !traceEditPanelExpanded;
  const content = document.getElementById('traceEditContent');
  const toggle = document.getElementById('traceEditToggle');
  content.style.display = traceEditPanelExpanded ? 'block' : 'none';
  toggle.textContent = traceEditPanelExpanded ? '▼' : '▶';
}

function editTrace(idx) {
  editingTraceIdx = idx;
  const plotTraces = getPlotTraces();
  const trace = plotTraces[idx];
  
  const traceName = trace.mergeFiles ? `${trace.name} [Merged: ${trace.mergeFiles.join(', ')}]` : trace.name;
  document.getElementById('editTraceName').textContent = traceName;
  document.getElementById('editTraceColor').value = trace.color || '#1f77b4';
  document.getElementById('editTraceVisible').checked = trace.visible !== false;
  document.getElementById('editVisibleGroups').value = trace.visibleGroups ? trace.visibleGroups.join(',') : '';
  document.getElementById('editLegendName').value = trace.legendName || '';
  document.getElementById('editHoverCols').value = trace.hoverCols ? trace.hoverCols.join(',') : '';
  document.getElementById('editYAxis').value = trace.yaxis || 'y';
  document.getElementById('editYAxisRange').value = trace.yaxisRange || '';
  document.getElementById('editTraceType').value = trace.traceType || 'scatter';
  document.getElementById('editMergeFiles').value = trace.mergeFiles ? trace.mergeFiles.join(', ') : '';
  
  const fileName = trace.name.split('/')[1];
  
  const fileTypes = new Set();
  if (window.parquetData) {
    Object.keys(window.parquetData).forEach(key => {
      const ft = key.split('_').pop();
      fileTypes.add(ft);
    });
  }
  
  const editFileTypeSelect = document.getElementById('editFileTypeSelect');
  editFileTypeSelect.innerHTML = Array.from(fileTypes).sort().map(ft => `<option value="${ft}">${ft}</option>`).join('');
  editFileTypeSelect.value = fileName;
  
  updateEditTraceColumns();
  
  document.getElementById('editXColumn').value = trace.xCol || '';
  document.getElementById('editYColumn').value = trace.yCol || '';
  document.getElementById('editGroupColumn').value = trace.groupCol || '';
  
  if (!trace.hoverCols && trace.yCol) {
    document.getElementById('editHoverCols').value = trace.yCol;
  }
  
  document.getElementById('traceEditPanel').style.display = 'block';
}

function updateEditTraceColumns() {
  const fileType = document.getElementById('editFileTypeSelect').value;
  if (!fileType || !window.parquetData) return;
  
  const fileKey = Object.keys(window.parquetData).find(key => key.endsWith('_' + fileType));
  if (!fileKey) return;
  
  const columns = Object.keys(window.parquetData[fileKey]);
  const displayColumns = applyColumnRenames(columns, fileType);
  
  document.getElementById('editAvailableColumns').innerHTML = columns.map((c, i) => 
    `<span style="display:inline-block;margin:2px 5px 2px 0;padding:2px 6px;background:#e9ecef;border-radius:3px;cursor:pointer;" onclick="addToHoverCols('${c}')" title="Click to add to hover columns">${displayColumns[i]}</span>`
  ).join('');
  
  const xSelect = document.getElementById('editXColumn');
  const ySelect = document.getElementById('editYColumn');
  const groupSelect = document.getElementById('editGroupColumn');
  
  const currentX = xSelect.value;
  const currentY = ySelect.value;
  const currentGroup = groupSelect.value;
  
  xSelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  ySelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  groupSelect.innerHTML = '<option value="">None</option>' + columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  
  if (currentX && columns.includes(currentX)) xSelect.value = currentX;
  if (currentY && columns.includes(currentY)) ySelect.value = currentY;
  else if (columns.length >= 2) ySelect.selectedIndex = 1;
  if (currentGroup && columns.includes(currentGroup)) groupSelect.value = currentGroup;
}

function cancelTraceEdit() {
  editingTraceIdx = null;
  document.getElementById('traceEditPanel').style.display = 'none';
}

function applyTraceEdit() {
  if (editingTraceIdx === null) return;
  
  const plotTraces = getPlotTraces();
  const trace = plotTraces[editingTraceIdx];
  
  trace.xCol = document.getElementById('editXColumn').value;
  trace.yCol = document.getElementById('editYColumn').value;
  trace.groupCol = document.getElementById('editGroupColumn').value;
  trace.color = document.getElementById('editTraceColor').value;
  trace.visible = document.getElementById('editTraceVisible').checked;
  trace.yaxis = document.getElementById('editYAxis').value;
  trace.traceType = document.getElementById('editTraceType').value;
  
  const mergeFilesInput = document.getElementById('editMergeFiles').value.trim();
  if (mergeFilesInput) {
    trace.mergeFiles = mergeFilesInput.split(',').map(f => f.trim()).filter(f => f);
    delete trace.fileKey;
  } else {
    delete trace.mergeFiles;
    if (!trace.fileKey && trace.mergeFiles) {
      trace.fileKey = trace.mergeFiles[0];
    }
  }
  
  const yaxisRange = document.getElementById('editYAxisRange').value.trim();
  if (yaxisRange) {
    trace.yaxisRange = yaxisRange;
  } else {
    delete trace.yaxisRange;
  }
  
  const visibleGroupsInput = document.getElementById('editVisibleGroups').value.trim();
  if (visibleGroupsInput) {
    trace.visibleGroups = visibleGroupsInput.split(',').map(g => g.trim()).filter(g => g);
  } else {
    delete trace.visibleGroups;
  }
  
  const legendName = document.getElementById('editLegendName').value.trim();
  if (legendName) {
    trace.legendName = legendName;
  } else {
    delete trace.legendName;
  }
  
  const hoverCols = document.getElementById('editHoverCols').value.trim();
  if (hoverCols) {
    trace.hoverCols = hoverCols.split(',').map(c => c.trim()).filter(c => c);
  } else {
    delete trace.hoverCols;
  }
  
  cancelTraceEdit();
  updateTraceList();
  renderPlot();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function showColorButtons(idx) {
  if (colorPickerState.idx === null) {
    colorPickerState.idx = idx;
    colorPickerState.originalColor = plotTraces[idx].color || '#1f77b4';
  }
  document.getElementById(`colorButtons_${idx}`).style.display = 'inline';
}

function applyTraceColor(idx) {
  const color = document.getElementById(`colorPicker_${idx}`).value;
  plotTraces[idx].color = color;
  document.getElementById(`colorButtons_${idx}`).style.display = 'none';
  colorPickerState = { idx: null, originalColor: null };
  renderPlot();
}

function cancelTraceColor(idx) {
  document.getElementById(`colorPicker_${idx}`).value = colorPickerState.originalColor;
  document.getElementById(`colorButtons_${idx}`).style.display = 'none';
  colorPickerState = { idx: null, originalColor: null };
}

function toggleTrace(idx) {
  const plotTraces = getPlotTraces();
  plotTraces[idx].visible = !plotTraces[idx].visible;
  renderPlot();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function removeTrace(idx) {
  const plotTraces = getPlotTraces();
  plotTraces.splice(idx, 1);
  updateTraceList();
  renderPlot();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function clearPlot() {
  setPlotTraces([]);
  updateTraceList();
  const containerId = `plotContainer_${activeChartId}`;
  const container = document.getElementById(containerId);
  if (container) Plotly.purge(containerId);
  showInfo('Plot cleared.');
}


;
function addChartFromTemplate() {
  if (!window.plotTemplates || window.plotTemplates.length === 0) {
    alert('No templates available. Define templates in plot-preset.js first.');
    return;
  }
  
  const name = prompt('Enter chart name:', `Chart ${nextChartId + 1}`);
  if (!name) return;
  
  const templatesByType = {};
  window.plotTemplates.forEach((t, idx) => {
    if (!templatesByType[t.fileType]) templatesByType[t.fileType] = [];
    templatesByType[t.fileType].push({ ...t, idx });
  });
  
  const html = Object.entries(templatesByType).map(([fileType, templates]) => 
    `<div style="margin:10px 0;padding:10px;border:1px solid #ddd;border-radius:3px;">
      <strong>${fileType}</strong> (${templates.length} traces)
      <div style="margin-top:5px;">
        ${templates.map(t => 
          `<label style="display:block;margin:3px 0;font-size:12px;">
            <input type="checkbox" value="${t.idx}" checked> ${t.legendName || t.yCol}
          </label>`
        ).join('')}
      </div>
    </div>`
  ).join('');
  
  const dialog = document.createElement('div');
  dialog.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border:1px solid #ddd;box-shadow:0 4px 10px rgba(0,0,0,0.3);z-index:2000;padding:20px;border-radius:4px;min-width:400px;max-height:80vh;overflow-y:auto;';
  dialog.innerHTML = `<h3 style="margin:0 0 15px 0;">Select Templates</h3>
    <div>${html}</div>
    <div style="margin-top:15px;text-align:right;">
      <button onclick="this.parentElement.parentElement.remove();document.getElementById('templateDialogOverlay').remove();" style="padding:8px 15px;background:#6c757d;color:white;border:none;border-radius:3px;margin-right:5px;">Cancel</button>
      <button onclick="applySelectedTemplates('${name}')" style="padding:8px 15px;background:#28a745;color:white;border:none;border-radius:3px;">Create</button>
    </div>`;
  
  const overlay = document.createElement('div');
  overlay.id = 'templateDialogOverlay';
  overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:1999;';
  overlay.onclick = () => { dialog.remove(); overlay.remove(); };
  
  document.body.appendChild(overlay);
  document.body.appendChild(dialog);
}

function applySelectedTemplates(chartName) {
  const selected = Array.from(document.querySelectorAll('#templateDialogOverlay ~ div input[type="checkbox"]:checked')).map(cb => parseInt(cb.value));
  document.querySelector('#templateDialogOverlay ~ div').remove();
  document.getElementById('templateDialogOverlay').remove();
  
  plotCharts.push({ id: nextChartId, name: chartName, traces: [] });
  activeChartId = nextChartId;
  nextChartId++;
  renderChartList();
  renderPlotContainers();
  
  selected.forEach(idx => {
    if (window.plotTemplates[idx]) {
      applyTraceTemplate(window.plotTemplates[idx]);
    }
  });
  
  updatePlotControls();
  showInfo(`Created chart "${chartName}" with ${selected.length} template(s) applied.`);
}

;
function addToHoverCols(colName) {
  const input = document.getElementById('editHoverCols');
  const current = input.value.trim();
  const cols = current ? current.split(',').map(c => c.trim()) : [];
  if (!cols.includes(colName)) {
    cols.push(colName);
    input.value = cols.join(',');
  }
}

function toggleLegend() {
  const chart = getActiveChart();
  chart.showLegend = chart.showLegend === false ? true : false;
  renderChartList();
  const plotTraces = getPlotTraces();
  if (plotTraces.length > 0) {
    renderPlot();
  } else {
    previewTrace();
  }
}

function toggleUnifiedHover() {
  const chart = getActiveChart();
  chart.unifiedHover = chart.unifiedHover === false ? true : false;
  renderChartList();
  const plotTraces = getPlotTraces();
  if (plotTraces.length > 0) {
    renderPlot();
  } else {
    previewTrace();
  }
}

function toggleTraceList(chartId) {
  const container = document.getElementById(`traceList_${chartId}`);
  const toggle = document.getElementById(`traceListToggle_${chartId}`);
  if (container.style.display === 'none') {
    container.style.display = 'block';
    toggle.textContent = '▼';
  } else {
    container.style.display = 'none';
    toggle.textContent = '▶';
  }
}

function renderTraceListForChart(chartId) {
  const chart = plotCharts.find(c => c.id === chartId);
  if (!chart) return;
  
  const container = document.getElementById(`traceList_${chartId}`);
  if (!container) return;
  
  const plotTraces = chart.traces;
  container.innerHTML = plotTraces.map((t, idx) => {
    const details = [];
    if (t.xCol) details.push(`X:${t.xCol}`);
    if (t.yCol) details.push(`Y:${t.yCol}`);
    if (t.groupCol) details.push(`G:${t.groupCol}`);
    if (t.visibleGroups) details.push(`[${t.visibleGroups.join(',')}]`);
    if (t.mergeFiles) details.push(`Merged:${t.mergeFiles.length}`);
    const detailStr = details.length > 0 ? `<br><span style="font-size:10px;color:#666;">${details.join(', ')}</span>` : '';
    const yAxisPrefix = t.yaxis === 'y2' ? 'Y2: ' : '';
    return `<div style="margin:3px 0;font-size:11px;">
      <input type="checkbox" class="trace-select" data-idx="${idx}" ${t.visible ? 'checked' : ''} onchange="toggleTrace(${idx})">
      <input type="color" id="colorPicker_${idx}" value="${t.color || '#1f77b4'}" onchange="showColorButtons(${idx})" style="width:16px;height:16px;border:none;cursor:pointer;">
      <span id="colorButtons_${idx}" style="display:none;">
        <button onclick="applyTraceColor(${idx})" style="padding:1px 4px;font-size:9px;background:#28a745;">✓</button>
        <button onclick="cancelTraceColor(${idx})" style="padding:1px 4px;font-size:9px;background:#6c757d;">×</button>
      </span>
      <span style="font-size:11px;">${yAxisPrefix}${t.name}${detailStr}</span>
      <button onclick="editTrace(${idx})" style="padding:1px 4px;font-size:9px;background:#ffc107;margin-left:3px;">Edit</button>
      <button onclick="removeTrace(${idx})" style="padding:1px 4px;font-size:9px;background:#dc3545;">×</button>
    </div>`;
  }).join('');
}

function mergeSelectedTraces() {
  const plotTraces = getPlotTraces();
  const selected = Array.from(document.querySelectorAll('.trace-select:checked')).map(cb => parseInt(cb.dataset.idx));
  
  if (selected.length < 2) {
    alert('Select at least 2 traces to merge');
    return;
  }
  
  const firstTrace = plotTraces[selected[0]];
  if (!firstTrace.xCol || !firstTrace.yCol) {
    alert('Selected traces must have X and Y columns');
    return;
  }
  
  const mergeFiles = [];
  for (const idx of selected) {
    const trace = plotTraces[idx];
    if (trace.xCol !== firstTrace.xCol || trace.yCol !== firstTrace.yCol) {
      alert('All selected traces must have the same X and Y columns');
      return;
    }
    if (trace.mergeFiles) {
      mergeFiles.push(...trace.mergeFiles);
    } else if (trace.fileKey) {
      mergeFiles.push(trace.fileKey);
    }
  }
  
  const name = prompt('Enter name for merged trace:', `${firstTrace.yCol} (merged)`);
  if (!name) return;
  
  const mergedTrace = {
    name,
    mergeFiles,
    visible: true,
    xCol: firstTrace.xCol,
    yCol: firstTrace.yCol,
    groupCol: firstTrace.groupCol || '',
    traceType: firstTrace.traceType || 'scatter',
    yaxis: firstTrace.yaxis || 'y'
  };
  
  if (firstTrace.color) mergedTrace.color = firstTrace.color;
  if (firstTrace.stackGroup) mergedTrace.stackGroup = firstTrace.stackGroup;
  
  selected.sort((a, b) => b - a).forEach(idx => plotTraces.splice(idx, 1));
  plotTraces.push(mergedTrace);
  
  updateTraceList();
  renderPlot();
  showInfo(`Merged ${selected.length} traces into "${name}"`);
}

;
function addNewChart() {
  const name = prompt('Enter chart name:', `Chart ${nextChartId + 1}`);
  if (!name) return;
  plotCharts.push({ id: nextChartId, name, traces: [] });
  activeChartId = nextChartId;
  nextChartId++;
  renderChartList();
  renderPlotContainers();
  updateTraceList();
  previewColumns();
  previewTrace();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function removeChart(chartId) {
  if (plotCharts.length === 1) {
    alert('Cannot remove the last chart.');
    return;
  }
  if (!confirm('Remove this chart?')) return;
  const idx = plotCharts.findIndex(c => c.id === chartId);
  if (idx > -1) {
    plotCharts.splice(idx, 1);
    if (activeChartId === chartId) activeChartId = plotCharts[0].id;
    renderChartList();
    renderPlotContainers();
    updateTraceList();
  }
}

function switchChart(chartId) {
  const prevChartId = activeChartId;
  activeChartId = chartId;
  
  const activeContainer = document.getElementById(`plotContainer_${chartId}`);
  if (!activeContainer) {
    renderPlotContainers();
  } else {
    plotCharts.forEach(chart => {
      const container = document.getElementById(`plotContainer_${chart.id}`);
      if (container) {
        container.style.display = chart.id === activeChartId ? 'block' : 'none';
      }
    });
  }
  
  renderChartList();
  updateTraceList();
  const plotTraces = getPlotTraces();
  if (plotTraces.length > 0) {
    if (prevChartId !== chartId) {
      const containerId = `plotContainer_${activeChartId}`;
      const container = document.getElementById(containerId);
      if (container) Plotly.purge(containerId);
    }
    
    const filesToLoad = new Set();
    plotTraces.forEach(trace => {
      if (trace.mergeFiles) {
        trace.mergeFiles.forEach(fk => filesToLoad.add(fk));
      } else if (trace.fileKey) {
        filesToLoad.add(trace.fileKey);
      }
    });
    
    const missingFiles = Array.from(filesToLoad).filter(fk => !window.parquetData || !window.parquetData[fk]);
    if (missingFiles.length > 0) {
      showInfo(`Loading ${missingFiles.length} file(s) for chart...`);
      loadMissingFilesForPlot(missingFiles, () => renderPlot());
    } else {
      renderPlot();
    }
  } else {
    previewColumns();
    previewTrace();
  }
}

function loadMissingFilesForPlot(fileKeys, callback) {
  let loaded = 0;
  fileKeys.forEach(fileKey => {
    let found = false;
    Object.keys(window.parquetIndex || {}).forEach(folder => {
      const file = window.parquetIndex[folder].find(f => f.key === fileKey);
      if (file && !found) {
        found = true;
        const script = document.createElement('script');
        script.src = file.path;
        script.dataset.parquet = 'true';
        script.onload = () => {
          loaded++;
          if (loaded === fileKeys.length) callback();
        };
        document.head.appendChild(script);
      }
    });
    if (!found) {
      loaded++;
      if (loaded === fileKeys.length) callback();
    }
  });
}

function renderChartList() {
  if (!presetChartsLoaded && typeof window.presetPlotCharts !== 'undefined') {
    plotCharts.push(...window.presetPlotCharts);
    if (window.presetNextChartId !== undefined) nextChartId = window.presetNextChartId;
    presetChartsLoaded = true;
  }
  const container = document.getElementById('chartList');
  if (!container) return;
  
  const blankCharts = plotCharts.filter(c => c.traces.length === 0);
  const loadedCharts = plotCharts.filter(c => c.traces.length > 0);
  const sortedCharts = [...blankCharts, ...loadedCharts];
  
  container.innerHTML = sortedCharts.map(c => {
    const isActive = c.id === activeChartId;
    return `<div style="margin-bottom:8px;">
      <div style="padding:10px;background:${isActive ? '#007bff' : 'white'};color:${isActive ? 'white' : '#333'};border:1px solid ${isActive ? '#007bff' : '#ddd'};border-radius:4px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;box-shadow:${isActive ? '0 2px 4px rgba(0,123,255,0.3)' : 'none'};" onclick="switchChart(${c.id})" ondblclick="event.stopPropagation();renameChart(${c.id})" title="Double-click to rename">
        <div style="flex:1;min-width:0;">
          <div style="font-weight:${isActive ? 'bold' : 'normal'};font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div>
          <div style="font-size:11px;opacity:0.8;margin-top:2px;">${c.traces.length} trace${c.traces.length !== 1 ? 's' : ''}</div>
        </div>
        <div style="display:flex;gap:3px;">
          <button onclick="event.stopPropagation();renameChart(${c.id})" style="padding:4px 6px;background:${isActive ? 'rgba(255,255,255,0.2)' : '#ffc107'};color:${isActive ? 'white' : 'black'};border:none;border-radius:3px;cursor:pointer;font-size:11px;" title="Rename">✎</button>
          ${plotCharts.length > 1 ? `<button onclick="event.stopPropagation();removeChart(${c.id})" style="padding:4px 6px;background:${isActive ? 'rgba(255,255,255,0.2)' : '#dc3545'};color:white;border:none;border-radius:3px;cursor:pointer;font-size:11px;" title="Remove">×</button>` : ''}
        </div>
      </div>
      ${isActive ? `<div style="margin-left:10px;margin-top:5px;">
        <button onclick="toggleLegend()" style="width:100%;padding:5px;margin-bottom:5px;background:#17a2b8;color:white;border:none;border-radius:3px;cursor:pointer;">${c.showLegend !== false ? '🔲 Hide Legend' : '☑ Show Legend'}</button>
        <button onclick="toggleUnifiedHover()" style="width:100%;padding:5px;margin-bottom:5px;background:#20c997;color:white;border:none;border-radius:3px;cursor:pointer;">${c.unifiedHover !== false ? '📍 Unified Hover' : '🎯 Point Hover'}</button>
        <button onclick="mergeSelectedTraces()" style="width:100%;padding:5px;margin-bottom:5px;background:#6f42c1;color:white;border:none;border-radius:3px;cursor:pointer;">🔗 Merge Selected</button>
        <div style="display:flex;align-items:center;cursor:pointer;padding:5px;background:#f8f9fa;border-radius:3px;margin-bottom:5px;" onclick="toggleTraceList(${c.id})" ondblclick="event.stopPropagation();renameChart(${c.id})" title="Click to collapse/expand, double-click to rename">
          <span id="traceListToggle_${c.id}" style="margin-right:5px;">▼</span>
          <strong>Traces (${c.traces.length})</strong>
        </div>
        <div id="traceList_${c.id}"></div>
      </div>` : ''}
    </div>`;
  }).join('');
  
  if (activeChartId !== null) {
    renderTraceListForChart(activeChartId);
  }
}

function renameChart(chartId) {
  const chart = plotCharts.find(c => c.id === chartId);
  if (!chart) return;
  
  const newName = prompt('Enter new chart name:', chart.name);
  if (newName && newName.trim()) {
    chart.name = newName.trim();
    renderChartList();
  }
}

function renderPlotContainers() {
  const container = document.getElementById('plotContainersWrapper');
  if (!container) return;
  container.innerHTML = plotCharts.map(c => 
    `<div id="plotContainer_${c.id}" style="width:100%;height:100%;display:${c.id === activeChartId ? 'block' : 'none'};"></div>`
  ).join('');
  
  setTimeout(() => {
    plotCharts.forEach(chart => {
      if (chart.traces.length > 0) {
        const oldActive = activeChartId;
        activeChartId = chart.id;
        renderPlot();
        activeChartId = oldActive;
      }
    });
  }, 100);
}


;
function exportPlotTraces() {
  if (plotCharts.every(c => c.traces.length === 0)) {
    alert('No traces to export.');
    return;
  }
  const code = `// Plot preset
// Load this file in HTML: <script src="js/plot-preset.js"></script>

if (typeof plotCharts !== 'undefined') {
  plotCharts = ${JSON.stringify(plotCharts, null, 2)};
  activeChartId = ${activeChartId};
  nextChartId = ${nextChartId};
  if (typeof renderChartList === 'function') {
    renderChartList();
    renderPlotContainers();
    updateTraceList();
  }
}`;
  document.getElementById('plotExportText').value = code;
  document.getElementById('plotExportDialog').style.display = 'block';
}

function copyPlotExport() {
  const text = document.getElementById('plotExportText');
  text.select();
  document.execCommand('copy');
  alert('Copied to clipboard!');
}

function importPlotPreset() {
  const code = prompt('Paste the plot preset code:');
  if (!code) return;
  try {
    eval(code);
    if (typeof renderChartList === 'function') {
      renderChartList();
      renderPlotContainers();
      updateTraceList();
    }
    showInfo('Plot preset imported successfully!');
  } catch (e) {
    showInfo('Error importing plot preset: ' + e.message, true);
  }
}

function applyTraceTemplate(template) {
  if (!template.fileType || !window.parquetData) return;
  
  const plotTraces = getPlotTraces();
  const matchingFiles = Object.keys(window.parquetData).filter(key => key.endsWith('_' + template.fileType));
  
  matchingFiles.forEach(fileKey => {
    const folderName = fileKey.replace('_' + template.fileType, '').replace(/_/g, '.');
    const name = `${folderName}/${template.fileType}`;
    
    if (plotTraces.some(t => t.fileKey === fileKey)) return;
    
    const trace = {
      name,
      fileKey,
      visible: true,
      xCol: template.xCol,
      yCol: template.yCol,
      groupCol: template.groupCol || ''
    };
    
    if (template.legendName) trace.legendName = template.legendName;
    if (template.hoverCols) trace.hoverCols = template.hoverCols;
    if (template.color) trace.color = template.color;
    
    plotTraces.push(trace);
  });
  
  setPlotTraces(plotTraces);
  updateTraceList();
  renderPlot();
}

;
// Table display functionality
// #28: escape cell/header text (the table previously interpolated String(val)
// straight into <td>/<th> — an XSS + correctness bug on values containing
// </td>, &, <, etc.). Reuse the shared AppUIPreviewTable.escCell when the
// foundation bundle is present (it always is here — the pages load 'foundation'),
// with a local fallback so a standalone/vendored page still escapes.
function _pqEscCell(s) {
  try {
    if (window.AppUIPreviewTable && typeof window.AppUIPreviewTable.escCell === 'function') {
      return window.AppUIPreviewTable.escCell(s);
    }
  } catch (e) {}
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;';
  });
}

// Render the header + rows into the fixed #tableHead/#tableBody, with escaping.
// Keeps the page's existing table DOM contract (shared with file-previews.js's
// renderTablePreview) while fixing the unescaped interpolation in ONE place.
function _pqFillTable(thead, tbody, allColumns, allRows) {
  thead.innerHTML = '<tr>' + allColumns.map(function (col) {
    return '<th>' + _pqEscCell(col) + '</th>';
  }).join('') + '</tr>';
  tbody.innerHTML = allRows.map(function (row) {
    return '<tr>' + allColumns.map(function (col) {
      var val = row[col];
      var display = (val === undefined || val === null) ? ''
        : (Array.isArray(val) ? JSON.stringify(val) : String(val));
      return '<td>' + _pqEscCell(display) + '</td>';
    }).join('') + '</tr>';
  }).join('');
}

function displayData(datasets, names) {
  const allRows = [];
  datasets.forEach((data, idx) => {
    const expanded = expandData(data);
    const columns = Object.keys(expanded).filter(c => expanded[c] && expanded[c].length > 0);
    if (columns.length === 0) return;
    
    const rowCount = expanded[columns[0]].length;
    for (let i = 0; i < rowCount; i++) {
      const row = { _source: names[idx], _file: names[idx], _row: i };
      columns.forEach(col => {
        row[col] = expanded[col][i];
      });
      allRows.push(row);
    }
  });

  if (allRows.length === 0) {
    showInfo('No data to display.', true);
    return;
  }

  const columnSet = new Set(['_source']);
  allRows.forEach(row => {
    Object.keys(row).forEach(k => columnSet.add(k));
  });
  const allColumns = Array.from(columnSet);
  
  document.getElementById('rowCount').textContent = allRows.length;
  document.getElementById('colCount').textContent = allColumns.length - 1;
  document.getElementById('fileCount').textContent = datasets.length;
  document.getElementById('stats').style.display = 'flex';

  const thead = document.getElementById('tableHead');
  const tbody = document.getElementById('tableBody');
  _pqFillTable(thead, tbody, allColumns, allRows);

  document.getElementById('dataTable').style.display = 'table';
  showInfo(`Loaded ${datasets.length} file(s) with ${allRows.length} total rows.`);
}

;
// Preview functionality
function previewColumns() {
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  populateFileTypeSelector(selected);
  
  if (selected.length === 0) {
    document.getElementById('xColumn').innerHTML = '';
    document.getElementById('yColumn').innerHTML = '';
    document.getElementById('groupColumn').innerHTML = '<option value="">None</option>';
    return;
  }
  
  const first = selected[0];
  const file = window.parquetIndex[first.folder].find(f => f.name === first.name);
  
  if (!file) return;
  
  if (window.processedData && window.processedData[file.key]) {
    populateColumnDropdowns(file.key, first.name);
  }
}

function populateFileTypeSelector(selected) {
  const fileTypeSelect = document.getElementById('fileTypeSelect');
  if (!fileTypeSelect) return;
  
  const fileTypes = new Set();
  selected.forEach(item => {
    fileTypes.add(item.name);
  });
  
  const currentValue = fileTypeSelect.value;
  fileTypeSelect.innerHTML = '<option value="">Select file type...</option>' + 
    Array.from(fileTypes).sort().map(ft => `<option value="${ft}">${ft}</option>`).join('');
  
  if (currentValue && fileTypes.has(currentValue)) {
    fileTypeSelect.value = currentValue;
  } else if (fileTypes.size === 1) {
    fileTypeSelect.value = Array.from(fileTypes)[0];
    updateColumnsForFileType();
  }
}

function updateColumnsForFileType() {
  const fileType = document.getElementById('fileTypeSelect').value;
  const xSelect = document.getElementById('xColumn');
  const ySelect = document.getElementById('yColumn');
  const groupSelect = document.getElementById('groupColumn');
  
  if (!fileType) {
    xSelect.innerHTML = '';
    ySelect.innerHTML = '';
    groupSelect.innerHTML = '<option value="">None</option>';
    return;
  }
  
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    if (cb.dataset.name === fileType) {
      selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
    }
  });
  
  if (selected.length === 0) {
    xSelect.innerHTML = '';
    ySelect.innerHTML = '';
    groupSelect.innerHTML = '<option value="">None</option>';
    return;
  }
  
  const first = selected[0];
  const file = window.parquetIndex[first.folder].find(f => f.name === first.name);
  
  if (!file) return;
  
  const currentX = xSelect.value;
  const currentY = ySelect.value;
  const currentGroup = groupSelect.value;
  
  if (!window.parquetData || !window.parquetData[file.key]) {
    const script = document.createElement('script');
    script.src = file.path;
    script.dataset.parquet = 'true';
    script.onload = () => {
      if (window.parquetData && window.parquetData[file.key]) {
        updateColumnDropdowns(file.key, first.name, currentX, currentY, currentGroup);
      }
    };
    document.head.appendChild(script);
    return;
  }
  
  updateColumnDropdowns(file.key, first.name, currentX, currentY, currentGroup);
}

function updateColumnDropdowns(fileKey, fileName, currentX, currentY, currentGroup) {
  if (!window.parquetData || !window.parquetData[fileKey]) return;
  const columns = Object.keys(window.parquetData[fileKey]);
  const displayColumns = applyColumnRenames(columns, fileName);
  
  const xSelect = document.getElementById('xColumn');
  const ySelect = document.getElementById('yColumn');
  const groupSelect = document.getElementById('groupColumn');
  
  xSelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  ySelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  groupSelect.innerHTML = '<option value="">None</option>' + columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  
  if (currentX && columns.includes(currentX)) xSelect.value = currentX;
  if (currentY && columns.includes(currentY)) ySelect.value = currentY;
  else if (columns.length >= 2) ySelect.selectedIndex = 1;
  if (currentGroup && columns.includes(currentGroup)) groupSelect.value = currentGroup;
  
  if (typeof previewTrace === 'function') previewTrace();
}

function populateColumnDropdowns(fileKey, fileName) {
  if (!window.parquetData || !window.parquetData[fileKey]) return;
  let columns = Object.keys(window.parquetData[fileKey]);
  columns = applyColumnOrder(columns, fileName, 0);
  const displayColumns = applyColumnRenames(columns, fileName);
  
  const xSelect = document.getElementById('xColumn');
  const ySelect = document.getElementById('yColumn');
  const groupSelect = document.getElementById('groupColumn');
  
  xSelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  ySelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  groupSelect.innerHTML = '<option value="">None</option>' + columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  
  if (columns.length >= 2) ySelect.selectedIndex = 1;
}

function applyTraceTemplate(template) {
  const plotTraces = getPlotTraces();
  const fileType = template.fileType;
  
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    if (cb.dataset.name === fileType) {
      selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
    }
  });
  
  let added = 0;
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    const traceName = `${item.folder}/${item.name}`;
    
    if (file && window.processedData && window.processedData[file.key]) {
      const existingTrace = plotTraces.find(t => 
        t.name === traceName && 
        t.xCol === template.xCol && 
        t.yCol === template.yCol && 
        t.groupCol === (template.groupCol || '')
      );
      if (!existingTrace) {
        plotTraces.push({
          name: traceName,
          fileKey: file.key,
          visible: true,
          xCol: template.xCol,
          yCol: template.yCol,
          groupCol: template.groupCol || '',
          color: template.color
        });
        added++;
      }
    }
  });
  
  if (added > 0) {
    setPlotTraces(plotTraces);
    updatePlotControls();
    updateTraceList();
    renderPlot();
    showInfo(`Added ${added} trace(s) from template. Total: ${plotTraces.length}`);
  }
}

;
// Commit selected preview traces to the active chart.
function addTracesToPlot() {
  const plotDiv = document.getElementById(`plotContainer_${activeChartId}`);
  if (!plotDiv) {
    showInfo('Plot container not found.', true);
    return;
  }
  
  const xCol = document.getElementById('xColumn').value;
  const ySelect = document.getElementById('yColumn');
  const yCols = Array.from(ySelect.selectedOptions).map(opt => opt.value);
  const groupCol = document.getElementById('groupColumn').value;
  const traceType = document.getElementById('traceTypeSelect') ? document.getElementById('traceTypeSelect').value : 'scatter';
  
  if (!xCol || yCols.length === 0) {
    showInfo('Please select X and Y columns.', true);
    return;
  }
  
  const visiblePreviewTraces = new Set();
  const fileToGroups = new Map();
  
  if (plotDiv.data) {
    plotDiv.data.forEach(trace => {
      const visible = trace.visible === undefined || trace.visible === true || trace.visible === 'true';
      
      if (trace.name && trace.name.startsWith('[Preview]') && visible) {
        const fullName = trace.name.replace('[Preview] ', '');
        const lastUnderscore = fullName.lastIndexOf('_');
        const slashPos = fullName.indexOf('/');
        
        if (lastUnderscore > slashPos) {
          const fileName = fullName.substring(0, lastUnderscore);
          const groupValue = fullName.substring(lastUnderscore + 1);
          if (!fileToGroups.has(fileName)) fileToGroups.set(fileName, new Set());
          fileToGroups.get(fileName).add(groupValue);
        } else {
          visiblePreviewTraces.add(fullName);
        }
      }
    });
  }
  
  let added = 0;
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  const plotTraces = getPlotTraces();
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    const traceName = `${item.folder}/${item.name}`;
    
    if (file && window.processedData && window.processedData[file.key]) {
      yCols.forEach(yCol => {
        const unrestricted = visiblePreviewTraces.size === 0 && fileToGroups.size === 0;
        const wholeFileVisible = visiblePreviewTraces.has(traceName);
        if (!unrestricted && !wholeFileVisible && !fileToGroups.has(traceName)) return;
        const existingTrace = plotTraces.find(t =>
          t.name === traceName && t.xCol === xCol && t.yCol === yCol && t.groupCol === groupCol
        );
        if (existingTrace) return;
        const trace = { name: traceName, fileKey: file.key, visible: true,
          xCol, yCol, groupCol, traceType };
        if (!unrestricted && !wholeFileVisible) {
          trace.visibleGroups = Array.from(fileToGroups.get(traceName));
        }
        plotTraces.push(trace);
        added++;
      });
    }
  });
  
  if (added > 0) {
    setPlotTraces(plotTraces);
    updatePlotControls();
    updateTraceList();
    renderPlot();
    showInfo(`Added ${added} trace(s). Total: ${plotTraces.length}`);
  } else {
    showInfo('No new traces to add.', true);
  }
}

;
// Preview trace rendering and legend visibility.
function previewTrace() {
  const xCol = document.getElementById('xColumn').value;
  const yCol = document.getElementById('yColumn').value;
  const groupCol = document.getElementById('groupColumn').value;
  
  if (!xCol || !yCol) return;
  
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  if (selected.length === 0) {
    const plotTraces = getPlotTraces();
    if (plotTraces.length > 0) renderPlot();
    return;
  }
  
  showInfo('Processing preview...');
  
  const previewTraces = [];
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    if (file) {
      const columnsNeeded = [xCol, yCol];
      if (groupCol) columnsNeeded.push(groupCol);
      const expanded = getOrExpandData(file.key, item.name, columnsNeeded);
      if (!expanded) return;
      
      if (!expanded[xCol] || !expanded[yCol]) return;
      
      if (groupCol && expanded[groupCol]) {
        const groups = {};
        for (let i = 0; i < expanded[xCol].length; i++) {
          const groupVal = expanded[groupCol][i];
          if (!groups[groupVal]) groups[groupVal] = { x: [], y: [], text: [] };
          groups[groupVal].x.push(expanded[xCol][i]);
          groups[groupVal].y.push(expanded[yCol][i]);
          const rowText = Object.keys(expanded).map(col => `${col}: ${expanded[col][i]}`).join('<br>');
          groups[groupVal].text.push(rowText);
        }
        
        Object.keys(groups).forEach(g => {
          previewTraces.push({
            x: groups[g].x,
            y: groups[g].y,
            name: `[Preview] ${item.folder}/${item.name}_${g}`,
            type: 'scatter',
            mode: 'lines+markers',
            hovertemplate: `${xCol}: %{x}<br>${yCol}: %{y}<extra></extra>`,
            line: { dash: 'dot' },
            opacity: 0.6
          });
        });
      } else {
        previewTraces.push({
          x: expanded[xCol],
          y: expanded[yCol],
          name: `[Preview] ${item.folder}/${item.name}`,
          type: 'scatter',
          mode: 'lines+markers',
          hovertemplate: `${xCol}: %{x}<br>${yCol}: %{y}<extra></extra>`,
          line: { dash: 'dot' },
          opacity: 0.6
        });
      }
    }
  });
  
  const allTraces = [];
  const plotTraces = getPlotTraces();
  
  plotTraces.forEach(trace => {
    if (!trace.visible) return;
    if (!window.processedData || !window.processedData[trace.fileKey]) return;
    const expanded = window.processedData[trace.fileKey];
    const traceXCol = trace.xCol;
    const traceYCol = trace.yCol;
    const traceGroupCol = trace.groupCol;
    
    if (!expanded[traceXCol] || !expanded[traceYCol]) return;
    
    if (traceGroupCol && expanded[traceGroupCol]) {
      const groups = {};
      for (let i = 0; i < expanded[traceXCol].length; i++) {
        const groupVal = expanded[traceGroupCol][i];
        if (!groups[groupVal]) groups[groupVal] = { x: [], y: [], text: [] };
        groups[groupVal].x.push(expanded[traceXCol][i]);
        groups[groupVal].y.push(expanded[traceYCol][i]);
        const rowText = Object.keys(expanded).map(col => `${col}: ${expanded[col][i]}`).join('<br>');
        groups[groupVal].text.push(rowText);
      }
      Object.keys(groups).forEach(g => {
        if (!trace.visibleGroups || trace.visibleGroups.includes(String(g))) {
          const traceObj = {
            x: groups[g].x,
            y: groups[g].y,
            name: `${trace.name}_${g}`,
            type: 'scatter',
            mode: 'lines+markers'
          };
          if (trace.hoverCols) {
            traceObj.text = groups[g].x.map((_, i) => trace.hoverCols.map(col => `${col}: ${expanded[col][i]}`).join('<br>'));
            traceObj.hovertemplate = '%{text}<extra></extra>';
          } else {
            traceObj.hovertemplate = `${traceXCol}: %{x}<br>${traceYCol}: %{y}<extra></extra>`;
          }
          allTraces.push(traceObj);
        }
      });
    } else {
      const traceObj = {
        x: expanded[traceXCol],
        y: expanded[traceYCol],
        name: trace.name,
        type: 'scatter',
        mode: 'lines+markers'
      };
      if (trace.hoverCols) {
        traceObj.text = expanded[traceXCol].map((_, i) => trace.hoverCols.map(col => `${col}: ${expanded[col][i]}`).join('<br>'));
        traceObj.hovertemplate = '%{text}<extra></extra>';
      } else {
        traceObj.hovertemplate = `${traceXCol}: %{x}<br>${traceYCol}: %{y}<extra></extra>`;
      }
      allTraces.push(traceObj);
    }
  });
  
  allTraces.push(...previewTraces);
  
  const plotDiv = document.getElementById(`plotContainer_${activeChartId}`);
  if (!plotDiv) return;
  
  const chart = getActiveChart();
  const showLegend = chart.showLegend !== false;
  const unifiedHover = chart.unifiedHover !== false;
  
  const layout = {
    xaxis: { title: xCol },
    yaxis: { title: yCol },
    height: plotDiv.offsetHeight,
    margin: { r: 20 },
    showlegend: showLegend,
    legend: { x: 0.98, y: 0.98, xanchor: 'right', yanchor: 'top', bgcolor: 'rgba(255,255,255,0.8)', bordercolor: '#ddd', borderwidth: 1 },
    hovermode: unifiedHover ? 'x unified' : 'closest'
  };
  
  if (allTraces.length > 0 && allTraces[0].x.length > 0) {
    const firstX = allTraces[0].x[0];
    if (typeof firstX === 'string' && (firstX.includes('-') || firstX.includes(':'))) {
      layout.xaxis.type = 'date';
    }
  }
  
  const visibilityMap = new Map();
  const hiddenFileGroups = new Map();
  
  if (plotDiv && plotDiv.data) {
    plotDiv.data.forEach(trace => {
      if (trace.name && trace.name.startsWith('[Preview]')) {
        visibilityMap.set(trace.name, trace.visible);
        
        if (trace.visible === 'legendonly') {
          const cleanName = trace.name.replace('[Preview] ', '');
          const lastUnderscore = cleanName.lastIndexOf('_');
          const slashPos = cleanName.indexOf('/');
          
          if (lastUnderscore > slashPos) {
            const fileKey = cleanName.substring(0, lastUnderscore);
            const groupVal = cleanName.substring(lastUnderscore + 1);
            if (!hiddenFileGroups.has(fileKey)) {
              hiddenFileGroups.set(fileKey, new Set());
            }
            hiddenFileGroups.get(fileKey).add(groupVal);
          } else {
            hiddenFileGroups.set(cleanName, 'all');
          }
        }
      }
    });
  }
  
  allTraces.forEach(trace => {
    if (visibilityMap.has(trace.name)) {
      trace.visible = visibilityMap.get(trace.name);
    } else if (trace.name.startsWith('[Preview]')) {
      const cleanName = trace.name.replace('[Preview] ', '');
      const lastUnderscore = cleanName.lastIndexOf('_');
      const slashPos = cleanName.indexOf('/');
      
      if (lastUnderscore > slashPos) {
        const fileKey = cleanName.substring(0, lastUnderscore);
        const groupVal = cleanName.substring(lastUnderscore + 1);
        
        if (hiddenFileGroups.has(fileKey)) {
          const hiddenGroups = hiddenFileGroups.get(fileKey);
          if (hiddenGroups === 'all' || hiddenGroups.has(groupVal)) {
            trace.visible = 'legendonly';
          }
        }
      } else {
        if (hiddenFileGroups.has(cleanName) && hiddenFileGroups.get(cleanName) === 'all') {
          trace.visible = 'legendonly';
        }
      }
    }
  });
  
  if (plotDiv) {
    Plotly.newPlot(plotDiv, allTraces, layout).then(() => {
      showInfo('Preview ready.');
    });
  }
}

;
// Event information display
let columnInfoCache = {};

function loadColumnInfo() {
  if (!window.parquetIndex) return;
  
  const uniqueFiles = new Set();
  Object.values(window.parquetIndex).forEach(files => {
    files.forEach(file => uniqueFiles.add(file.name));
  });
  
  let loaded = 0;
  const toLoad = Array.from(uniqueFiles).filter(name => !columnInfoCache[name]);
  
  if (toLoad.length === 0) {
    if (typeof renderColumnInfo === 'function') renderColumnInfo();
    return;
  }
  
  toLoad.forEach(fileName => {
    const file = Object.values(window.parquetIndex).flat().find(f => f.name === fileName);
    if (!file) return;
    
    const script = document.createElement('script');
    script.src = file.path;
    script.onload = () => {
      if (window.parquetData && window.parquetData[file.key]) {
        const data = window.parquetData[file.key];
        let expanded = expandData(data);
        expanded = applyCustomColumns(expanded, fileName);
        const columns = Object.keys(expanded);
        const info = { columns: [], types: {}, samples: {}, customColumns: [] };
        
        columns.forEach(col => {
          info.columns.push(col);
          const val = expanded[col][0];
          info.types[col] = val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val;
          info.samples[col] = val;
          if (isColumnCustom(col, fileName)) {
            info.customColumns.push(col);
          }
        });
        
        columnInfoCache[fileName] = info;
      }
      
      loaded++;
      if (loaded === toLoad.length && typeof renderColumnInfo === 'function') renderColumnInfo();
    };
    document.head.appendChild(script);
  });
}

function renderColumnInfo() {
  const container = document.getElementById('columnInfoContent');
  if (!container) return;
  
  if (!window.parquetIndex) {
    container.innerHTML = '<div style="text-align:center;color:#666;padding:40px;">No index loaded. Please click "Load Index" first.</div>';
    return;
  }
  
  if (Object.keys(columnInfoCache).length === 0) {
    container.innerHTML = '<div style="text-align:center;color:#666;padding:40px;">Loading column information...</div>';
    loadColumnInfo();
    return;
  }
  
  const entries = Object.entries(columnInfoCache).sort((a, b) => a[0].localeCompare(b[0]));
  
  const existingCheckbox = document.getElementById('showEventNames');
  const savedState = localStorage.getItem('showEventNames');
  const showEventNames = existingCheckbox ? existingCheckbox.checked : (savedState === 'true');
  
  const index = entries.map(([fileType]) => {
    const eventId = fileType.replace(/\D/g, '');
    const eventInfo = window.PM_EVENT_MAP ? window.PM_EVENT_MAP[eventId] : null;
    const displayText = showEventNames && eventInfo ? eventInfo.name : fileType;
    const tooltipText = eventInfo ? `<strong>${eventInfo.name}</strong> (${fileType})<br>${eventInfo.description}` : fileType;
    const escapedTooltip = tooltipText.replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    return `<a href="#event_${fileType}" onclick="scrollToEvent('${fileType}'); return false;" onmouseover="showTooltip(event, '${escapedTooltip}')" onmouseout="hideTooltip()" style="display:inline-block;margin:5px;padding:5px 10px;background:#007bff;color:white;text-decoration:none;border-radius:3px;font-size:12px;cursor:pointer;">${displayText}</a>`;
  }).join('');
  
  const content = entries.map(([fileType, info]) => {
      const columns = info.columns;
      const eventId = fileType.replace(/\D/g, '');
      const eventInfo = window.PM_EVENT_MAP ? window.PM_EVENT_MAP[eventId] : null;
      
      return `<div id="event_${fileType}" style="margin-bottom:20px;padding:15px;background:white;border:1px solid #ddd;border-radius:4px;">
        <h3 style="margin:0 0 15px 0;color:#007bff;">${fileType} <span style="font-size:14px;color:#666;">(${columns.length} columns)</span></h3>
        ${eventInfo ? `<div style="margin-bottom:10px;padding:8px;background:#f8f9fa;border-left:3px solid #007bff;font-size:13px;color:#666;">
          <strong>${eventInfo.name}</strong> - ${eventInfo.description}
        </div>` : ''}
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr>
              <th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;text-align:left;">Column Name</th>
              <th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;text-align:left;">Type</th>
              <th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;text-align:left;">Sample Value</th>
              <th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;text-align:left;">Description</th>
            </tr>
          </thead>
          <tbody>
            ${columns.map(col => {
              const type = info.types[col];
              const sample = info.samples[col];
              const sampleStr = sample === null ? 'null' : Array.isArray(sample) ? JSON.stringify(sample) : String(sample);
              const isCustom = info.customColumns && info.customColumns.includes(col);
              let desc = eventInfo && eventInfo.columns ? eventInfo.columns[col] : null;
              
              if (isCustom && !desc) {
                const customCol = customColumns.find(c => c.name === col && (!c.filter || c.filter === fileType));
                desc = customCol && customCol.description ? customCol.description : 'Custom column';
              }
              
              const descStr = desc || '';
              const bgColor = isCustom ? 'background:#e0f7fa;' : '';
              return `<tr style="${bgColor}">
                <td style="padding:8px;border:1px solid #ddd;font-family:monospace;">${col}</td>
                <td style="padding:8px;border:1px solid #ddd;"><span style="padding:2px 6px;background:#e9ecef;border-radius:3px;font-size:11px;">${type}</span></td>
                <td style="padding:8px;border:1px solid #ddd;font-family:monospace;font-size:12px;color:#666;max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sampleStr}</td>
                <td style="padding:8px;border:1px solid #ddd;font-size:12px;color:#666;">${typeof descStr === 'string' && descStr.startsWith('<') ? descStr : (Array.isArray(descStr) ? descStr.join(' ') : descStr)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    }).join('');
  
  container.innerHTML = `<div style="position:sticky;top:0;background:#f5f5f5;padding:10px;margin:-20px -20px 20px -20px;border-bottom:2px solid #007bff;z-index:100;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong>Quick Navigation:</strong>
      <label style="font-size:12px;font-weight:normal;">
        <input type="checkbox" id="showEventNames" onchange="localStorage.setItem('showEventNames', this.checked); renderColumnInfo();"${showEventNames ? ' checked' : ''}> Show Event Names
      </label>
    </div>
    ${index}
  </div>${content}`;
}

function scrollToEvent(fileType) {
  const element = document.getElementById(`event_${fileType}`);
  if (element) {
    const container = document.getElementById('columnInfoView');
    const header = container.querySelector('[style*="position:sticky"]');
    const offset = header ? header.offsetHeight + 10 : 90;
    const top = element.offsetTop - offset;
    container.scrollTop = top;
    element.style.boxShadow = '0 0 15px rgba(0,123,255,0.6)';
    setTimeout(() => { element.style.boxShadow = ''; }, 2000);
  }
}

window.renderColumnInfo = renderColumnInfo;
window.scrollToEvent = scrollToEvent;

;
// Memory Management functionality
function getMemoryStats() {
  const stats = {
    totalFiles: 0,
    loadedFiles: 0,
    previewFiles: 0,
    compressedFiles: 0,
    totalSize: 0,
    previewSize: 0,
    compressedSize: 0,
    files: []
  };

  if (window.processedData) {
    stats.loadedFiles = Object.keys(window.processedData).length;
    Object.entries(window.processedData).forEach(([key, data]) => {
      const result = estimateDataSize(data);
      stats.totalSize += result.size;
      stats.files.push({ key, size: result.size, details: result.details, loaded: true, compressed: false, preview: false });
    });
  }

  if (window.previewData) {
    stats.previewFiles = Object.keys(window.previewData).length;
    Object.entries(window.previewData).forEach(([key, data]) => {
      if (!stats.files.find(f => f.key === key)) {
        const result = estimateDataSize(data);
        stats.previewSize += result.size;
        stats.files.push({ key: key + ' (preview)', size: result.size, details: result.details, loaded: false, compressed: false, preview: true });
      }
    });
  }

  if (window.parquetData) {
    Object.entries(window.parquetData).forEach(([key, data]) => {
      if (!stats.files.find(f => f.key === key)) {
        const result = estimateCompressedSize(data);
        stats.compressedSize += result.size;
        stats.compressedFiles++;
        stats.files.push({ key, size: result.size, details: result.details, loaded: false, compressed: true });
      }
    });
  }

  stats.totalFiles = stats.loadedFiles + stats.compressedFiles;

  return stats;
}

function estimateDataSize(data) {
  let size = 0;
  const details = [];
  for (const key in data) {
    const arr = data[key];
    if (Array.isArray(arr)) {
      let colSize = 0;
      let isNested = false;
      const sampleData = [];
      for (let i = 0; i < Math.min(3, arr.length); i++) {
        if (typeof arr[i] === 'string') {
          sampleData.push(arr[i]);
          if (arr[i].startsWith('[')) isNested = true;
        } else if (Array.isArray(arr[i])) {
          sampleData.push(JSON.stringify(arr[i]));
          isNested = true;
        } else {
          sampleData.push(arr[i]);
        }
      }
      for (let i = 0; i < arr.length; i++) {
        if (typeof arr[i] === 'string') {
          colSize += arr[i].length * 2;
        } else if (Array.isArray(arr[i])) {
          colSize += arr[i].length * 8;
        } else {
          colSize += 8;
        }
      }
      size += colSize;
      details.push({ col: key, rows: arr.length, size: colSize, isNested, sample: sampleData });
    }
  }
  return { size, details };
}

function estimateCompressedSize(data) {
  const json = JSON.stringify(data);
  const details = [];
  for (const key in data) {
    const colData = data[key];
    const colJson = JSON.stringify(colData);
    const compressed = !!colData._const || !!colData._rle || !!colData._base || !!colData._zero_array;
    let compressionType = '';
    if (colData._const) compressionType = 'const';
    else if (colData._rle) compressionType = 'rle';
    else if (colData._base) compressionType = 'offset';
    else if (colData._zero_array) compressionType = 'zero_array';
    details.push({ col: key, size: colJson.length, compressed, compressionType, sample: colData });
  }
  return { size: json.length, details };
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}


;
// Memory details dialog; uses shared page statistics and formatting.
function showMemoryDetails(fileKey) {
  currentMemoryStats = getMemoryStats();
  const file = currentMemoryStats.files.find(f => f.key === fileKey);
  if (!file || !file.details) return;
  
  const modal = document.getElementById('memoryDetailsModal');
  const overlay = document.getElementById('memoryDetailsOverlay');
  const content = document.getElementById('memoryDetailsContent');
  
  let html = `<div style="margin-bottom:10px;"><strong>File:</strong> ${fileKey}</div>`;
  html += `<div style="margin-bottom:10px;"><strong>Total:</strong> ${formatBytes(file.size)}</div>`;
  html += `<table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:12px;">`;
  html += `<thead><tr style="background:#f5f5f5;">`;
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:left;">Column</th>`;
  if (file.loaded) {
    html += `<th style="padding:8px;border:1px solid #ddd;text-align:right;">Rows</th>`;
  }
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:right;">Size</th>`;
  if (file.compressed) {
    html += `<th style="padding:8px;border:1px solid #ddd;text-align:center;">Type</th>`;
  }
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:left;">Sample</th>`;
  html += `</tr></thead><tbody>`;
  
  file.details.forEach((d, idx) => {
    html += `<tr>`;
    html += `<td style="padding:6px;border:1px solid #ddd;">${d.col}</td>`;
    if (file.loaded) {
      html += `<td style="padding:6px;border:1px solid #ddd;text-align:right;">${d.rows.toLocaleString()}</td>`;
    }
    html += `<td style="padding:6px;border:1px solid #ddd;text-align:right;">${formatBytes(d.size)}</td>`;
    if (file.compressed) {
      html += `<td style="padding:6px;border:1px solid #ddd;text-align:center;font-size:10px;">${d.compressionType || '-'}</td>`;
    }
    
    let sampleText = '';
    if (file.loaded && d.sample && Array.isArray(d.sample)) {
      sampleText = d.sample.map(s => {
        if (typeof s === 'string') {
          return s.length > 25 ? s.substring(0, 25) + '...' : s;
        }
        return String(s);
      }).join(', ');
      if (sampleText.length > 60) sampleText = sampleText.substring(0, 60) + '...';
    } else if (file.compressed && d.sample) {
      if (d.sample._const !== undefined) {
        sampleText = `const: ${JSON.stringify(d.sample._const).substring(0, 40)} × ${d.sample._len}`;
      } else if (d.sample._rle) {
        sampleText = `rle: ${d.sample._rle.length} runs`;
      } else if (d.sample._base !== undefined) {
        sampleText = `base: ${d.sample._base} + ${d.sample._offsets.length} offsets`;
      } else if (d.sample._zero_array !== undefined) {
        sampleText = `zero_array[${d.sample._zero_array}] × ${d.sample._len}`;
      } else {
        sampleText = JSON.stringify(d.sample).substring(0, 50);
      }
    }
    html += `<td style="padding:6px;border:1px solid #ddd;font-family:monospace;font-size:10px;">${sampleText}</td>`;
    html += `</tr>`;
  });
  
  html += `</tbody></table>`;
  html += `<div style="margin-top:15px;padding:10px;background:#f8f9fa;border-radius:4px;font-size:11px;color:#666;">`;
  if (file.loaded) {
    html += `<strong>Calculation:</strong> Arrays count nested items. Strings use 2 bytes/char. Numbers use 8 bytes.`;
  } else {
    html += `<strong>Calculation:</strong> JSON string length. Compression reduces size 80-95%.`;
  }
  html += `</div>`;
  
  content.innerHTML = html;
  modal.style.display = 'block';
  overlay.style.display = 'block';
}

function closeMemoryDetails() {
  document.getElementById('memoryDetailsModal').style.display = 'none';
  document.getElementById('memoryDetailsOverlay').style.display = 'none';
}


;
// Memory view rendering, refresh and unload controls.
function unloadFile(fileKey) {
  if (window.processedData && window.processedData[fileKey]) {
    delete window.processedData[fileKey];
    if (typeof addNotification === 'function') addNotification(`Unloaded expanded data: ${fileKey}`, 'info');
    renderMemoryView();
  }
  if (window.previewData && window.previewData[fileKey]) {
    delete window.previewData[fileKey];
    renderMemoryView();
  }
}

function unloadCompressed(fileKey) {
  if (window.parquetData && window.parquetData[fileKey]) {
    delete window.parquetData[fileKey];
    if (window.processedData && window.processedData[fileKey]) {
      delete window.processedData[fileKey];
    }
    if (window.previewData && window.previewData[fileKey]) {
      delete window.previewData[fileKey];
    }
    if (typeof addNotification === 'function') addNotification(`Unloaded compressed data: ${fileKey}`, 'info');
    renderMemoryView();
  }
}

function unloadAll() {
  if (confirm('Unload all expanded data from memory?')) {
    clearExpandedCache();
    if (typeof addNotification === 'function') addNotification('All expanded data unloaded', 'info');
    renderMemoryView();
  }
}

function unloadAllCompressed() {
  if (confirm('Unload all data (compressed + expanded)?')) {
    window.processedData = {};
    window.previewData = {};
    window.parquetData = {};
    if (typeof addNotification === 'function') addNotification('All data unloaded', 'warning');
    renderMemoryView();
  }
}

function renderMemoryView() {
  currentMemoryStats = getMemoryStats();
  const stats = currentMemoryStats;
  const view = document.getElementById('memoryView');
  if (!view) return;

  const totalMemory = stats.totalSize + stats.compressedSize;
  const savingsPercent = stats.totalSize > 0 ? (((stats.totalSize - stats.compressedSize) / stats.totalSize) * 100).toFixed(1) : 0;

  let html = `
    <div style="margin-bottom:20px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h2 style="margin:0;">Memory Management</h2>
        <button onclick="refreshMemoryView()" style="padding:8px 15px;background:#007bff;color:white;border:none;border-radius:3px;cursor:pointer;">🔄 Refresh</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:15px;margin:20px 0;">
        <div style="padding:15px;background:#e3f2fd;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#1976d2;">${stats.loadedFiles}</div>
          <div style="color:#666;">Expanded</div>
        </div>
        <div style="padding:15px;background:#e1f5fe;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#0288d1;">${stats.previewFiles}</div>
          <div style="color:#666;">Preview</div>
        </div>
        <div style="padding:15px;background:#fff3e0;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#f57c00;">${stats.compressedFiles}</div>
          <div style="color:#666;">Compressed</div>
        </div>
        <div style="padding:15px;background:#e8f5e9;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#388e3c;">${formatBytes(totalMemory)}</div>
          <div style="color:#666;">Total Memory</div>
        </div>
        <div style="padding:15px;background:#f3e5f5;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#7b1fa2;">${savingsPercent}%</div>
          <div style="color:#666;">Compression</div>
        </div>
      </div>
      <div style="margin:15px 0;display:flex;gap:10px;">
        <button onclick="unloadAll()" style="padding:10px 20px;background:#ff9800;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          Clear Expanded (${formatBytes(stats.totalSize)})
        </button>
        <button onclick="unloadAllCompressed()" style="padding:10px 20px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          Clear All (${formatBytes(totalMemory)})
        </button>
        <button onclick="refreshMemoryView()" style="padding:10px 20px;background:#28a745;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          🔄 Refresh
        </button>
      </div>
      <div style="padding:10px;background:${stats.totalSize > 100000000 ? '#fff3cd' : '#e8f5e9'};border:1px solid ${stats.totalSize > 100000000 ? '#ffc107' : '#4caf50'};border-radius:4px;margin:10px 0;font-size:13px;">
        <strong>${stats.totalSize > 100000000 ? '⚠️ High Memory:' : '✓ Optimized:'}</strong> ${stats.totalSize > 100000000 ? 'Click Clear Expanded then reload files to apply optimization.' : 'Arrays stored as strings.'}
      </div>
    </div>
    <div style="margin-top:20px;">
      <h3>Files in Memory</h3>
      <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:13px;">
        <thead>
          <tr style="background:#f5f5f5;">
            <th style="padding:8px;text-align:left;border:1px solid #ddd;">File</th>
            <th style="padding:8px;text-align:center;border:1px solid #ddd;">State</th>
            <th style="padding:8px;text-align:right;border:1px solid #ddd;">Size</th>
            <th style="padding:8px;text-align:center;border:1px solid #ddd;">Action</th>
          </tr>
        </thead>
        <tbody>
  `;

  stats.files.sort((a, b) => {
    if (a.loaded !== b.loaded) return a.loaded ? -1 : 1;
    if (a.preview !== b.preview) return a.preview ? -1 : 1;
    if (a.compressed !== b.compressed) return a.compressed ? -1 : 1;
    return b.size - a.size;
  }).forEach(file => {
    let statusColor, statusText, statusBg;
    if (file.loaded) {
      statusColor = '#1976d2';
      statusText = '🔵 Expanded';
      statusBg = '#e3f2fd';
    } else if (file.preview) {
      statusColor = '#0288d1';
      statusText = '🔷 Preview';
      statusBg = '#e1f5fe';
    } else if (file.compressed) {
      statusColor = '#f57c00';
      statusText = '🟠 Compressed';
      statusBg = '#fff3e0';
    } else {
      statusColor = '#999';
      statusText = '○ Not Loaded';
      statusBg = '#fafafa';
    }
    
    const detailsBtn = file.details ? `<button onclick="showMemoryDetails('${file.key.replace(/'/g, "\\'")}')">Details</button>` : '';
    const detailsBtnStyle = 'padding:4px 8px;background:#17a2b8;color:white;border:none;border-radius:3px;cursor:pointer;font-size:11px;margin-left:5px;';
    const detailsBtnFinal = detailsBtn ? detailsBtn.replace('<button', `<button style="${detailsBtnStyle}"`) : '';
    html += `
      <tr style="background:${statusBg};">
        <td style="padding:8px;border:1px solid #ddd;">${file.key}</td>
        <td style="padding:8px;border:1px solid #ddd;color:${statusColor};font-weight:bold;text-align:center;">${statusText}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${formatBytes(file.size)}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:center;">
          ${file.loaded ? `<button onclick="unloadFile('${file.key}')" style="padding:4px 10px;background:#ff9800;color:white;border:none;border-radius:3px;cursor:pointer;font-size:12px;">Unload</button>` : 
            file.compressed ? `<button onclick="unloadCompressed('${file.key}')" style="padding:4px 10px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;font-size:12px;">Remove</button>` : '-'}
          ${detailsBtnFinal}
        </td>
      </tr>
    `;
  });

  html += `
        </tbody>
      </table>
    </div>
    <div id="memoryDetailsModal" style="display:none;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border:2px solid #ddd;box-shadow:0 4px 20px rgba(0,0,0,0.3);z-index:2000;padding:20px;border-radius:8px;min-width:500px;max-width:80%;max-height:80vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;">
        <h3 style="margin:0;">Memory Breakdown</h3>
        <button onclick="closeMemoryDetails()" style="padding:5px 10px;background:#6c757d;color:white;border:none;border-radius:3px;cursor:pointer;">Close</button>
      </div>
      <div id="memoryDetailsContent"></div>
    </div>
    <div id="memoryDetailsOverlay" style="display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:1999;" onclick="closeMemoryDetails()"></div>
  `;

  const rawDataHtml = `
    <div style="margin-top:30px;padding:15px;background:#f8f9fa;border:1px solid #dee2e6;border-radius:4px;">
      <h3>Raw Variables</h3>
      <div style="margin:10px 0;">
        <strong>window.parquetData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.parquetData ? JSON.stringify(Object.keys(window.parquetData), null, 2) : 'undefined'}</pre>
      </div>
      <div style="margin:10px 0;">
        <strong>window.processedData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.processedData ? JSON.stringify(Object.keys(window.processedData), null, 2) : 'undefined'}</pre>
      </div>
      <div style="margin:10px 0;">
        <strong>window.previewData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.previewData ? JSON.stringify(Object.keys(window.previewData), null, 2) : 'undefined'}</pre>
      </div>
    </div>
  `;
  
  if (stats.files.length === 0) {
    view.innerHTML = `
      <div style="padding:40px;text-align:center;color:#666;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
          <h2 style="margin:0;">No Files in Memory</h2>
          <button onclick="refreshMemoryView()" style="padding:8px 15px;background:#007bff;color:white;border:none;border-radius:3px;cursor:pointer;">🔄 Refresh</button>
        </div>
        <p>Check files in the sidebar and click Refresh.</p>
        <p style="font-size:12px;margin-top:20px;">Debug: parquetData=${window.parquetData ? Object.keys(window.parquetData).length : 0}, processedData=${window.processedData ? Object.keys(window.processedData).length : 0}, previewData=${window.previewData ? Object.keys(window.previewData).length : 0}</p>
      </div>
      ${rawDataHtml}
    `;
  } else {
    view.innerHTML = html + rawDataHtml;
  }
}

let currentMemoryStats = null;

function refreshMemoryView() {
  if (!window.parquetData) window.parquetData = {};
  
  const checkedBoxes = document.querySelectorAll('input[type="checkbox"][data-name]:checked');
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Checked boxes:', checkedBoxes.length);
  
  checkedBoxes.forEach(cb => {
    const folder = cb.dataset.folder;
    const name = cb.dataset.name;
    const file = window.parquetIndex[folder].find(f => f.name === name);
    if (file && !window.parquetData[file.key]) {
      (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Loading:', file.path);
      const script = document.createElement('script');
      script.src = file.path;
      script.dataset.parquet = 'true';
      document.head.appendChild(script);
    }
  });
  
  setTimeout(() => {
    const compressedCount = window.parquetData ? Object.keys(window.parquetData).length : 0;
    const expandedCount = window.processedData ? Object.keys(window.processedData).length : 0;
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Refresh - Compressed:', compressedCount, 'Expanded:', expandedCount);
    renderMemoryView();
    if (typeof addNotification === 'function') {
      const stats = currentMemoryStats;
      addNotification(`Memory refreshed: ${stats.loadedFiles} expanded, ${stats.compressedFiles} compressed`, 'info');
    }
  }, 200);
}

;
// Configuration JSON transfer and file downloads.
function downloadTextFile(filename, text) {
  AppUICore.downloadText(text, filename, 'text/javascript');
}

function copyStorageToClipboard() {
  const stored = localStorage.getItem('parquetViewerData');
  if (!stored) {
    showInfo('No data to copy', true);
    return;
  }
  
  const data = JSON.parse(stored);
  const jsonStr = JSON.stringify(data, null, 2);
  
  navigator.clipboard.writeText(jsonStr).then(() => {
    showInfo('Copied to clipboard!');
  }).catch(err => {
    showInfo('Failed to copy: ' + err.message, true);
  });
}

function downloadStorage() {
  const stored = localStorage.getItem('parquetViewerData');
  if (!stored) {
    showInfo('No data to download', true);
    return;
  }
  
  const data = JSON.parse(stored);
  AppUICore.downloadJson(data, 'parquet-viewer-config.json');
  showInfo('Downloaded configuration file');
}

function importStorage() {
  const text = document.getElementById('importStorageText').value.trim();
  if (!text) {
    showInfo('Please paste JSON data first', true);
    return;
  }
  
  try {
    const data = JSON.parse(text);
    localStorage.setItem('parquetViewerData', JSON.stringify(data));
    loadFromLocalStorage();
    renderStorageView();
    showInfo('Imported and loaded configuration');
  } catch (e) {
    showInfo('Invalid JSON: ' + e.message, true);
  }
}


;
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

;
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
