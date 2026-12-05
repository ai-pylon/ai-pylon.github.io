/* The menu remains the source of commands; AppUI owns palette interaction. */
SDE.TemplatePalette = (() => {
  let owned = false;
  function openCommandPalette() {
    const palette = AppUI.components.Palette;
    if (!palette || !SDE._menu || SDE.TemplateUI.root().destroyed) return;
    const commands = [];
    for (const [group,items] of Object.entries(SDE._menu)) for (const item of items) {
      if (!item || item.separator || !item.id || item.enabled === false || typeof item.enabled === 'function' && !item.enabled()) continue;
      commands.push({name:(item.label || item.id).replace(/\.\.\.$|\u2026$/,''),category:group,shortcut:item.shortcut || '',action:() => {
        if (item.enabled === false || typeof item.enabled === 'function' && !item.enabled()) return;
        Promise.resolve().then(() => SDE._runCommand(item.id)).catch(error => SDE.TemplateUI.notify('Command failed: ' + error.message,'error'));
      }});
    }
    palette.init({commands,bindShortcut:false}); palette.setCommands(commands);
    if (!owned) {owned = true; SDE.TemplateUI.root().add(() => {palette.destroy(); owned = false;});}
    palette.open();
  }
  return {openCommandPalette};
})();
