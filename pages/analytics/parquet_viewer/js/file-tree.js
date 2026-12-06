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

