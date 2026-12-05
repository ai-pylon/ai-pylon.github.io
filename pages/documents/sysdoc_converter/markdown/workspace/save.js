import {promptValue} from './helpers.js';
import {api} from './services.js';
export async function saveCopy(ctx) {
      const path=await promptValue(ctx, 'Markdown copy path',document.getElementById('md-path').value);if(!path)return;
      const destination=ctx.host.normalizePath(path);
      await api(ctx, 'file.write',{path:destination,content:ctx.editor.getValue()});ctx.status('Saved copy '+destination);
    }
