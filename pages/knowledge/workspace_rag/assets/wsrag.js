// Workspace RAG private modules; the manifest owns the assistant configuration.
import('./wsrag/main.js').catch(function (error) {
  (window.AppUILogger?.console('knowledge/workspace_rag') || console).error('Workspace RAG failed to load', error);
});
