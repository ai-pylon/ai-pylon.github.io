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
