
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

