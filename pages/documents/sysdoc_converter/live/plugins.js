/* SysDoc Live Editor — Plugin system: registry and lifecycle */
window.SDE = window.SDE || {};

SDE.plugins = [];

SDE.registerPlugin = function(plugin) {
  SDE.plugins.push(plugin);
  if (plugin.init) plugin.init();
};
