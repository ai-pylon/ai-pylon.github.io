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
