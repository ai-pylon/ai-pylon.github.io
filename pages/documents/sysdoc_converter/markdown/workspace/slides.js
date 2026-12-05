import {dialog, input, button, closeDialog} from './helpers.js';
export function showSlides(ctx) {
      const body=dialog(ctx, 'Slide properties');
      const idx=input(ctx, body,'Slide number','1'),layout=input(ctx, body,'Layout name'),notes=input(ctx, body,'Speaker notes');
      button(ctx, 'Read notes',()=>{notes.value=MarpDocument.getSlideNotes(ctx.editor.getValue(),Number(idx.value)-1);},body);
      button(ctx, 'Apply notes',()=>{ctx.editor.setValue(MarpDocument.setSlideNotes(ctx.editor.getValue(),Number(idx.value)-1,notes.value));},body);
      button(ctx, 'Apply layout',()=>{const offset=/^---\r?\n/.test(ctx.editor.getValue())?1:0;ctx.editor.setValue(MarpDocument.updateSlideLayout(ctx.editor.getValue(),Number(idx.value)-1+offset,layout.value));},body);
      button(ctx, 'Insert slide',()=>{ctx.editor.replaceSelection('\n\n---\n\n## New slide\n\n');closeDialog(ctx, body);},body);
      const key=input(ctx, body,'Frontmatter key','title'),value=input(ctx, body,'Frontmatter value');
      button(ctx, 'Set property',()=>{
        let text=ctx.editor.getValue();if(!/^---\n/.test(text))text='---\nmarp: true\n---\n'+text;
        if(!/^[a-zA-Z_][\w-]*$/.test(key.value))throw new Error('Enter a valid property name.');
        ctx.editor.setValue(MarpDocument.updateFrontmatter(text,key.value,JSON.stringify(value.value)));
      },body);
    }
