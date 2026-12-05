/* Markdown outline domain adapter; AppUI Tree owns rows and keyboard controls. */
window.SysDocOutline = (() => {
  function collectHeadings(source) {
    const headings=[];let front=false,fence=null;
    String(source||'').split(/\r?\n/).forEach((text,line)=>{
      if(line===0&&text==='---'){front=true;return;}
      if(front){if(text==='---')front=false;return;}
      const marker=text.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if(marker){
        if(!fence)fence={character:marker[1][0],length:marker[1].length};
        else if(marker[1][0]===fence.character&&marker[1].length>=fence.length&&!marker[2].trim())fence=null;
        return;
      }
      if(fence)return;
      const match=text.match(/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/);
      if(match)headings.push({line,level:match[1].length,title:match[2].replace(/<[^>]*>/g,''),index:headings.length});
    });
    return headings;
  }
  function create({getEditor,onHeadingActive}={}) {
    let tree,scope,list,empty,headings=[],query='',knownPaths=new Set();
    function destroy(){scope?.destroy();scope=null;tree=null;}
    function filter(value){
      query=String(value||'');tree?.setFilter(query);
      const matches=headings.filter(heading=>heading.title.toLowerCase().includes(query.trim().toLowerCase())).length;
      if(empty){empty.textContent=query.trim()?'No headings match.':'No headings yet.';empty.hidden=query.trim()?matches>0:headings.length>0;}
    }
    function highlight(line){
      if(!tree)return;
      let active=null;for(const heading of headings){if(heading.line<=line)active=heading;else break;}
      if(!active){tree.setActive('');return;}
      if(!query.trim()&&!list.querySelector('[data-path="'+active.path+'"]'))tree.expandTo(active.path);
      else tree.setActive(active.path);
      onHeadingActive?.(active.index);
    }
    function update(source){
      headings=collectHeadings(source);const roots=[],stack=[];
      const expanded=tree?.getExpanded()||{};const paths=new Set();
      for(const heading of headings){
        while(stack.length&&stack.at(-1).level>=heading.level)stack.pop();
        const parent=stack.at(-1);heading.path=(parent?parent.node.path+'/':'')+'line-'+heading.line;
        const node={name:heading.title,path:heading.path,icon:'#',hasChildren:false,data:{line:heading.line,children:[]}};
        if(parent){parent.node.data.children.push(node);parent.node.hasChildren=true;}
        else roots.push(node);
        stack.push({level:heading.level,node});paths.add(node.path);
      }
      function expandNew(nodes){for(const node of nodes){if(node.hasChildren&&!knownPaths.has(node.path))expanded[node.path]=true;expandNew(node.data.children);}}
      expandNew(roots);
      for(const path of Object.keys(expanded))if(!paths.has(path))delete expanded[path];
      knownPaths=paths;
      tree?.setExpanded(expanded);tree?.setRoots(roots);filter(query);
    }
    function mount(container){
      destroy();list=container.querySelector('#nds-chapters-list');
      const search=container.querySelector('#md-outline-search');query=search?.value||'';
      const ownedEmpty=document.createElement('div');empty=ownedEmpty;knownPaths=new Set();empty.id='md-outline-empty';empty.className='md-outline-empty';empty.hidden=true;container.append(empty);
      const ownedScope=AppUI.services.lifecycle.createScope();scope=ownedScope;
      const ownedTree=AppUI.components.Tree.create({container:list,indent:10,onExpand:(node,done)=>done(node.data.children),onSelect(node){
        const editor=getEditor?.();if(!editor)return;
        editor.setCursor(node.data.line,0);editor.scrollIntoView({line:node.data.line,ch:0},60);editor.focus();
      }});tree=ownedTree;
      ownedScope.add(()=>ownedTree.destroy());ownedScope.add(()=>ownedEmpty.remove());
      if(search)ownedScope.listen(search,'input',()=>filter(search.value));
      update(getEditor?.()?.getValue()||'');
      return()=>{ownedScope.destroy();if(scope===ownedScope){scope=null;tree=null;}};
    }
    return {mount,update,filter,highlight,destroy};
  }
  return {create,collectHeadings};
})();
