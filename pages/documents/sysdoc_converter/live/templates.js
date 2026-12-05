/* Public aliases retain the editor's template command interface. */
Object.assign(SDE, SDE.TemplateCatalog, SDE.TemplateManagement, SDE.TemplatePublish, SDE.TemplateCreate, {
  openCommandPalette: SDE.TemplatePalette.openCommandPalette
});
