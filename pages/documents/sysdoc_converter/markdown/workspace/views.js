import {dialog} from './helpers.js';
export function showGraph(ctx) {const body=dialog(ctx, 'Document relationships');const graph=document.createElement('div');graph.id='sidebar-graph';graph.style.cssText='height:440px;display:flex;flex-direction:column';body.append(graph);DocEditorGraph.render(ctx.context);}

export function showCompare(ctx) {SysDocDiff.mount(dialog(ctx, 'Compare Markdown'),ctx.state.snapshot,ctx.editor.getValue());}
