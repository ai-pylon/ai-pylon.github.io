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

