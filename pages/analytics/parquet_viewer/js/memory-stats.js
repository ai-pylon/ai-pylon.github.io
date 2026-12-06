// Memory Management functionality
function getMemoryStats() {
  const stats = {
    totalFiles: 0,
    loadedFiles: 0,
    previewFiles: 0,
    compressedFiles: 0,
    totalSize: 0,
    previewSize: 0,
    compressedSize: 0,
    files: []
  };

  if (window.processedData) {
    stats.loadedFiles = Object.keys(window.processedData).length;
    Object.entries(window.processedData).forEach(([key, data]) => {
      const result = estimateDataSize(data);
      stats.totalSize += result.size;
      stats.files.push({ key, size: result.size, details: result.details, loaded: true, compressed: false, preview: false });
    });
  }

  if (window.previewData) {
    stats.previewFiles = Object.keys(window.previewData).length;
    Object.entries(window.previewData).forEach(([key, data]) => {
      if (!stats.files.find(f => f.key === key)) {
        const result = estimateDataSize(data);
        stats.previewSize += result.size;
        stats.files.push({ key: key + ' (preview)', size: result.size, details: result.details, loaded: false, compressed: false, preview: true });
      }
    });
  }

  if (window.parquetData) {
    Object.entries(window.parquetData).forEach(([key, data]) => {
      if (!stats.files.find(f => f.key === key)) {
        const result = estimateCompressedSize(data);
        stats.compressedSize += result.size;
        stats.compressedFiles++;
        stats.files.push({ key, size: result.size, details: result.details, loaded: false, compressed: true });
      }
    });
  }

  stats.totalFiles = stats.loadedFiles + stats.compressedFiles;

  return stats;
}

function estimateDataSize(data) {
  let size = 0;
  const details = [];
  for (const key in data) {
    const arr = data[key];
    if (Array.isArray(arr)) {
      let colSize = 0;
      let isNested = false;
      const sampleData = [];
      for (let i = 0; i < Math.min(3, arr.length); i++) {
        if (typeof arr[i] === 'string') {
          sampleData.push(arr[i]);
          if (arr[i].startsWith('[')) isNested = true;
        } else if (Array.isArray(arr[i])) {
          sampleData.push(JSON.stringify(arr[i]));
          isNested = true;
        } else {
          sampleData.push(arr[i]);
        }
      }
      for (let i = 0; i < arr.length; i++) {
        if (typeof arr[i] === 'string') {
          colSize += arr[i].length * 2;
        } else if (Array.isArray(arr[i])) {
          colSize += arr[i].length * 8;
        } else {
          colSize += 8;
        }
      }
      size += colSize;
      details.push({ col: key, rows: arr.length, size: colSize, isNested, sample: sampleData });
    }
  }
  return { size, details };
}

function estimateCompressedSize(data) {
  const json = JSON.stringify(data);
  const details = [];
  for (const key in data) {
    const colData = data[key];
    const colJson = JSON.stringify(colData);
    const compressed = !!colData._const || !!colData._rle || !!colData._base || !!colData._zero_array;
    let compressionType = '';
    if (colData._const) compressionType = 'const';
    else if (colData._rle) compressionType = 'rle';
    else if (colData._base) compressionType = 'offset';
    else if (colData._zero_array) compressionType = 'zero_array';
    details.push({ col: key, size: colJson.length, compressed, compressionType, sample: colData });
  }
  return { size: json.length, details };
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}

