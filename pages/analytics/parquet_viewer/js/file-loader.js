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
