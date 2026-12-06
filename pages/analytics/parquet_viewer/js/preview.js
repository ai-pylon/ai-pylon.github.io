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
