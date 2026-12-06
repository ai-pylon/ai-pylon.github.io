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
