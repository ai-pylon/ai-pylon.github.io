/* Lazily compose a separate, owned comparison for each dialog. */
window.SysDocDiff = {mount: async (...args) => {
  await AppUI.load('textDiff');
  const module = await import('./diff/mount.js');
  return module.mount(...args);
}};
