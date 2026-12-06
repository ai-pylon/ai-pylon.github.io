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
