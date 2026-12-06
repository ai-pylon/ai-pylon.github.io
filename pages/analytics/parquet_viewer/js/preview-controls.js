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
