SDE._runDesktopFileAction = async function(tool, path, successMessage) {
  const result = await SDE.callTool(tool, { path });
  const error = result?._error || result?.error;
  if (error) {
    AppUI.components.Toast.error(error);
    return false;
  }
  AppUI.components.Toast.success(successMessage);
  return true;
};

SDE._openExternally = function(path) {
  return SDE._runDesktopFileAction('file.open_external', path, 'Opened in the default application');
};

SDE._revealInExplorer = function(path) {
  return SDE._runDesktopFileAction('file.reveal_in_explorer', path, 'Opened in Explorer');
};

SDE._treeContextMenuItems = function(path, name, type) {
  if (typeof AppUIContextMenu === 'undefined') return;

  const items = [];
  if (type === 'file') {
    const ext = name.match(/\.(\w+)$/)?.[1]?.toLowerCase() || '';
    items.push({ label: 'Open', action: () => SDE.openFile(path) });
    items.push({ label: 'Open externally', action: () => SDE._openExternally(path) });
    items.push({ label: 'Open in Explorer', action: () => SDE._revealInExplorer(path) });
    items.push({ separator: true });

    // Convert submenu for supported formats
    const convertFormats = {
      'docx': ['html', 'pdf', 'pptx'],
      'pptx': ['html', 'pdf', 'docx'],
      'xlsx': ['html', 'pdf'],
      'md': ['html', 'pdf', 'pptx', 'docx'],
    };
    const formats = convertFormats[ext];
    if (formats) {
      items.push({
        label: 'Convert to',
        submenu: formats.map(fmt => ({
          label: fmt.toUpperCase(),
          action: () => {
            AppUI.components.Toast.info(`Converting to ${fmt.toUpperCase()}...`);
            SDE.callTool('sysdoc_converter.convert', { input: path, format: fmt }).then(r => {
              if (r && (r.ok || r.file)) {
                AppUI.components.Toast.success(`Converted: ${name} -> ${fmt}`);
                SDE._refreshFileTree();
              } else {
                AppUI.components.Toast.error('Convert failed: ' + (r?._error || 'unknown'));
              }
            });
          }
        })),
      });
    }

    items.push({ separator: true });
    items.push({ label: 'Copy path', action: () => {
      navigator.clipboard?.writeText(path);
      AppUI.components.Toast.info('Path copied');
    }});
  } else {
    // Directory
    items.push({ label: 'Refresh', action: () => SDE._refreshFileTree() });
    items.push({ label: 'Open in Explorer', action: () => SDE._revealInExplorer(path) });
    items.push({ separator: true });
    items.push({ label: 'Copy path', action: () => {
      navigator.clipboard?.writeText(path);
      AppUI.components.Toast.info('Path copied');
    }});
    items.push({ label: 'Set as root', action: () => SDE.setFileRoot(path) });
  }

  return items;
};
SDE._showTreeContextMenu=function(event,path,name,type){AppUI.components.ContextMenu.show(event,SDE._treeContextMenuItems(path,name,type));};
