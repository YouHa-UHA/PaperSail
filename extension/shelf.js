// The library is a sibling of the editor. File names and folders stay local.
const shelf=(()=>{
  let view='all',order='newest',rows=[],folders=[],loadId=0,scroll=0,origin='',popupOwner;
  let settings={start:'all',summary:true,images:true};
  let selecting=false;
  const visible=()=>document.body.classList.contains('in-library');
  const folder=id=>folders.find(f=>f.id===id);
  const destination=()=>folder(view)?.id || '';
  let activeAlias='';
  const alias=()=>activeAlias;
  const title=papersailCore.draftName;
  const search=papersailCore.createSearch();
  let shown=[],searchText,loadingText,failedSearch=false,queryActive=false;
  const viewTops=new Map();
  const recentKey='papersail-authored-3';
  const foldedKey='papersail-resume-collapsed';
  let recent=[],folded=false,authored='',popupTop=0;
  try {
    const saved=JSON.parse(localStorage.getItem(recentKey));
    if (Array.isArray(saved)) recent=saved.filter(id=>typeof id==='string').slice(0,20);
    folded=localStorage.getItem(foldedKey)==='yes';
  } catch {}
  function remember(ids) {
    recent=ids;
    try {localStorage.setItem(recentKey,JSON.stringify(ids));} catch {}
  }
  // Navigation, AI imports, copy and export never call this hook. Keep just
  // the identifiers, so an edit of a different draft can be rolled back on
  // its deletion without retaining any text or artwork.
  window.paperShelfV3={
    edited(doc) {
      if (!doc?.id) return;
      authored=doc.id;
      if (recent[0]!==doc.id) remember([doc.id,...recent.filter(id=>id!==doc.id)].slice(0,20));
    }
  };
  const labels={all:'全部稿件',recent:'最近编辑',loose:'未分类',trash:'回收站'};
  const orders={newest:'最近修改',oldest:'最早修改',name:'按稿名排序'};
  const displayTime=t=>{
    const date=new Date(t),now=new Date(),yesterday=new Date(now);
    yesterday.setDate(now.getDate()-1);
    const pad=n=>String(n).padStart(2,'0');
    const hm=pad(date.getHours())+':'+pad(date.getMinutes());
    if (date.toDateString()===now.toDateString()) return '今天 '+hm;
    if (date.toDateString()===yesterday.toDateString()) return '昨天 '+hm;
    return (date.getFullYear()===now.getFullYear()?'':date.getFullYear()+'/')+pad(date.getMonth()+1)+'/'+pad(date.getDate())+' '+hm;
  };
  const fail=err=>toast(err?.message || '操作失败，请重试');
  function rememberTop(){
    if (!queryActive && !selecting) viewTops.set(view,$('shelfScroll').scrollTop);
  }
  function select(id) {
    rememberTop();
    view=id;
    $('findDraft').value='';
    queryActive=false;
    scroll=viewTops.get(view)||0;
    render();
    $('shelfScroll').scrollTop=scroll;
  }
  function nav() {
    function link(id,symbol,name,more=false) {
      return `<div class="shelf-nav-item ${view===id?'active':''}">
        <button class="shelf-link" data-view-id="${e(id)}" ${view===id?'aria-current="page"':''} title="${e(name)}">
          ${icon(symbol)}<span>${e(name)}</span>
        </button>
        ${more?`<button class="folder-more" data-folder-menu="${e(id)}" aria-haspopup="menu" aria-label="${e(name)}的文件夹菜单">${icon('Ellipsis')}</button>`:''}
      </div>`;
    }
    $('collections').innerHTML=link('all','List',labels.all)+link('recent','Clock3',labels.recent)+link('loose','FolderOpen',labels.loose);
    $('folders').innerHTML=folders.map(f=>link(f.id,'Folder',f.name,true)).join('')||
      '<button id="firstFolder">'+icon('FolderPlus')+'新建文件夹</button>';
    $('binNav').innerHTML=link('trash','Trash2',labels.trash);
  }
  function render() {
    if (!visible()) return;
    if (!labels[view] && !folder(view)) view='all';
    nav();
    $('collectionTitle').textContent=labels[view]||folder(view).name;
    $('collectionTitle').title=$('collectionTitle').textContent;
    $('createActions').hidden=view==='trash';
    $('dateLabel').textContent=view==='trash'?'移入时间':'修改时间';
    $('libraryPage').classList.toggle('no-summary',!settings.summary);
    $('libraryPage').classList.toggle('no-images',!settings.images);
    drawList();
  }
  let observer,queue=[],running=0;
  const cache=new Map();
  function previewSource(doc) {
    // A body photograph is never an implicit cover, including in older drafts.
    const dataUrl=coverData(doc,'wide')||coverData(doc,'square');
    return dataUrl && assetPreview({dataUrl});
  }
  async function thumbnail(src) {
    if (!src) return '';
    // Packaged illustrations already have local JPEG thumbnails. Reading
    // pixels back from a file URL also taints the canvas in browser previews.
    if (/^union\/isle-\d+-\d+-preview\.jpg$/.test(src)) return src;
    if (!imageURL.test(src)) return '';
    const img=new Image();
    img.src=src;
    await img.decode();
    const c=document.createElement('canvas');
    c.width=846;c.height=360;
    const scale=Math.max(c.width/img.naturalWidth,c.height/img.naturalHeight);
    const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
    c.getContext('2d').drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);
    return c.toDataURL('image/jpeg',.88);
  }
  function cachePreview(key,value) {
    if (!cache.has(key) && cache.size>=100) cache.delete(cache.keys().next().value);
    cache.set(key,value);
  }
  // Reuse the just-saved draft. Only a single source is needed until decode
  // completes. The cache retains a small thumbnail keyed by exact revision.
  function rememberPreview(doc) {
    if (!doc?.revision || !settings.images) return;
    const key=doc.id+'-'+doc.revision;
    if (cache.has(key)) return;
    const text=library.summary(doc);
    cachePreview(key,thumbnail(previewSource(doc)).catch(()=>'').then(image=>({text,image})));
  }
  async function fillPreview(el) {
    const key=el.dataset.row+'-'+el.dataset.revision;
    let preview=await cache.get(key);
    if (!preview) {
      if ((!settings.images || el.dataset.preview==='none') && el.querySelector('.shelf-desc').textContent) return;
      const doc=await library.read(el.dataset.row,true);
      if (!doc || !el.isConnected || String(doc.revision)!==el.dataset.revision) return;
      preview={text:library.summary(doc),image:settings.images?await thumbnail(previewSource(doc)).catch(()=>''):''};
      if (settings.images && el.isConnected) cachePreview(key,preview);
    }
    if (!el.isConnected) return;
    if (preview.image) {
      const img=new Image();img.alt='';img.src=preview.image;
      el.querySelector('.shelf-thumb').replaceChildren(img);
    } else el.dataset.preview='none';
    const summary=el.querySelector('.shelf-desc');
    if (!summary.textContent) summary.textContent=preview.text;
  }
  function drain() {
    while (running<2 && queue.length) {
      const el=queue.shift();
      if (!el.isConnected) continue;
      running++;
      fillPreview(el).catch(()=>{}).finally(()=>{running--;drain();});
    }
  }
  function picks() {
    return $$('.shelf-entry[data-picked=true]').map(el=>el.dataset.row);
  }
  function mark(row,on) {
    row.dataset.picked=String(on);
    row.querySelector('.entry-main').setAttribute('aria-pressed',on);
  }
  function displayCount() {
    const n=picks().length,total=$('shelfItems').childElementCount;
    $('pickAll').checked=n>0 && n===total;
    $('pickAll').indeterminate=n>0 && n<total;
    $('pickedCount').textContent=n?'已选 '+n+' 篇':'全选';
    for (const btn of ['batchMove','batchTrash','batchRestore','batchPurge']) $(btn).disabled=n===0;
  }
  function batch(active) {
    selecting=active;
    const empty=!shown.length;
    $('libraryPage').classList.toggle('selecting',active);
    $('batchBar').hidden=!active;
    $('shelfHead').hidden=active||!$('shelfItems').childElementCount;
    $('batchStart').hidden=active||empty;
    $('batchMove').hidden=$('batchTrash').hidden=view==='trash';
    $('batchRestore').hidden=$('batchPurge').hidden=view!=='trash';
    updateEmptyTrash();
    $('createActions').hidden=active||view==='trash';
    for (const el of $$('.shelf-entry')) {
      const button=el.querySelector('.entry-main');
      button.disabled=!active && view==='trash';
      el.draggable=!active && view!=='trash';
      if (active) mark(el,false);
      else {delete el.dataset.picked;button.removeAttribute('aria-pressed');}
    }
    if (active) displayCount();
  }
  function updateEmptyTrash() {
    $('emptyTrash').hidden=view!=='trash' || selecting || !shown.length || !!$('findDraft').value.trim();
  }
  // Read only the text range, once per inventory. Older revisions without an
  // index are repaired in the background and the active query is reapplied.
  function ensureSearchText(rebuild=false) {
    const current=rows;
    const valid=()=>rows===current && visible() && loadingText===request;
    const request=library.searchIndex(current,()=>rows===current && visible(),rebuild);
    loadingText=request;
    failedSearch=false;
    request.then(body=>{
      if (!valid()) return;
      searchText=body;
    },()=>{
      if (!valid()) return;
      failedSearch=true;
      toast('正文索引暂不可用，仍可搜索稿名。在设置中可以重建索引。');
    }).finally(()=>{
      if (!valid()) return;
      loadingText=null;
      if ($('findDraft').value.trim()) drawList(true);
    });
    return request;
  }
  function featuredRow(filtered) {
    if (view!=='all' || order!=='newest' || !recent.length) return;
    const byId=new Map(filtered.map(r=>[r.id,r]));
    for (const id of recent) if (byId.has(id)) return byId.get(id);
  }
  function feature(row) {
    const box=$('shelfResume');
    box.hidden=!row;
    if (!row) {box.replaceChildren();return;}
    const id=e(row.id),name=e(title(row));
    const label=folded?'展开上次编辑的稿件':'收起上次编辑的稿件';
    box.innerHTML=`<article class="shelf-entry shelf-feature${folded?' is-compact':''}" data-row="${id}" data-revision="${e(row.revision)}" data-preview="${row.hasPreview===false?'none':'auto'}" draggable="true">
      <span class="shelf-thumb"></span>
      <div class="feature-copy">
        <span class="feature-label">继续上次</span>
        <h2 title="${name}">${name}</h2>
        <p class="shelf-desc">${e(row.snippet||'')}</p>
        <div class="feature-actions">
          <button class="entry-main" data-open="${id}" aria-label="继续编辑《${name}》">继续编辑${icon('ArrowRight')}</button>
          <button id="useDesign" data-design="${id}">${icon('Copy')}用这篇的设计</button>
        </div>
      </div>
      <div class="feature-options">
        <button id="resumeToggle" aria-expanded="${!folded}" aria-label="${label}" title="${label}">${icon('ChevronDown')}</button>
        <button class="entry-more" data-row-menu="${id}" aria-haspopup="menu" aria-label="${name}的稿件菜单">${icon('Ellipsis')}</button>
      </div>
    </article>`;
  }
  function drawList(searchOnly=false,multi=false) {
    updateEmptyTrash();
    const query=$('findDraft').value.trim().toLowerCase(),bin=view==='trash';
    const date=r=>bin?r.trashedAt:r.updated;
    if (query && !searchText && !loadingText && !failedSearch) ensureSearchText();
    const filtered=search(rows,view,order,query,searchText);
    const hero=(!multi && !query) ? featuredRow(filtered) : null;
    const list=hero ? filtered.filter(r=>r!==hero) : filtered;
    const items=$('shelfItems');
    const status=query && loadingText?'正在检索正文…':query && failedSearch?'仅搜索标题':'';
    $('collectionCount').textContent=status || (query ? filtered.length+' 篇' : '');
    $('shelfScroll').setAttribute('aria-busy',String(!!query && !!loadingText));
    // Only a query change can reuse this scope. Inventory/view/settings
    // changes always rebuild so an old revision can never supply a thumbnail.
    const reuse=searchOnly && !hero && !selecting && shown.length && items.childElementCount===shown.length;
    if (reuse && shown.length===filtered.length && shown.every((row,i)=>filtered[i]===row)) return;
    shown=filtered;
    feature(hero);
    const method=bin && order!=='name'?(order==='newest'?'最近移入':'最早移入'):orders[order];
    $('sortDrafts').innerHTML=icon('ArrowDownWideNarrow')+method+icon('ChevronDown');
    $('shelfHead').hidden=!list.length;
    $('noDraft').hidden=!!filtered.length;
    observer?.disconnect();
    queue=[];
    const markup=r=>{
      const name=title(r),path=folder(r.folderId)?.name||'未分类';
      const desc=r.alias && r.title && r.alias!==r.title?r.title:r.snippet||'';
      return `<div class="shelf-entry shelf-columns" data-row="${e(r.id)}" data-revision="${e(r.revision)}" data-preview="${r.hasPreview===false?'none':'auto'}" role="listitem" draggable="${!bin}">
        <button class="entry-main" data-open="${e(r.id)}" ${bin?'disabled':''} title="${e(name)}">
          <span class="shelf-thumb">${icon('FileText')}</span>
          <span class="entry-copy"><strong>${e(name)}</strong><span class="shelf-desc">${e(desc)}</span></span>
        </button>
        <span class="entry-path" title="${e(path)}">${e(path)}</span>
        <time title="${e(new Date(date(r)).toLocaleString('zh-CN'))}">${displayTime(date(r))}</time>
        <button class="entry-more" data-row-menu="${e(r.id)}" aria-haspopup="menu" aria-label="${e(name)}的稿件菜单">${icon('Ellipsis')}</button>
      </div>`;
    };
    if (reuse && filtered.length) {
      const ids=new Set(filtered.map(r=>r.id));
      for (const child of Array.from(items.children)) {
        if (!ids.has(child.dataset.row)) child.remove();
      }
      // Query changes retain relative order. Insert only missing runs.
      let cursor=items.firstElementChild, pending='';
      for (const row of filtered) {
        if (cursor?.dataset.row!==row.id) {pending+=markup(row);continue;}
        if (pending) {cursor.insertAdjacentHTML('beforebegin',pending);pending='';}
        cursor=cursor.nextElementSibling;
      }
      if (pending) items.insertAdjacentHTML('beforeend',pending);
    } else {
      items.innerHTML=list.map(markup).join('');
      batch(multi);
    }
    if (!filtered.length) {
      const first=!query && view==='all';
      if (first && window.paperGuide?.welcome(drawList)) return;
      const msg=query?(loadingText?'正在检索正文…':'没有找到匹配的稿件'):bin?'回收站是空的':view==='recent'?'还没有最近编辑的稿件':view==='all'?'还没有稿件':'这里还没有稿件';
      $('noDraft').innerHTML=`<div class="empty-icon">${icon(bin?'Trash2':query?'Search':'FilePenLine')}</div>
        <strong>${msg}</strong>
        <p>${query?(loadingText?'':'试试其他标题或正文里的词。'):bin?'移入回收站的稿件可在这里恢复。':first?'点击「新建推文」开始写作，或用示例试排。':'可在这里新建推文，或从其他文件夹移入稿件。'}</p>
        ${first?`<button id="trySample"><img src="${coverData(window.sampleArticle,'wide')}" alt=""><span>用示例试排<small>海岸观察课</small></span>${icon('ChevronRight')}</button>`:''}`;
      if (first) on('trySample',()=>openDraft(window.paperLesson(),{practice:true}));
      return;
    }
    $('noDraft').replaceChildren();
    if (settings.images || settings.summary) {
      observer=new IntersectionObserver((entries,source)=>{
        for (const {target,isIntersecting} of entries) {
          if (!isIntersecting) continue;
          source.unobserve(target);
          queue.push(target);
        }
        drain();
      },{root:$('shelfScroll'),rootMargin:'120px'});
      for (const el of $$('.shelf-entry')) observer.observe(el);
    }
  }
  // The first refresh can fail or be superseded. Only the current view can signal readiness.
  let firstRender;
  async function refresh() {
    const seq=++loadId;
    const current=()=>seq===loadId && visible();
    try {
      const data=await library.inventory();
      if (!current()) return;
      ({rows,folders}=data);
      searchText=null;loadingText=null;failedSearch=false;
      window.paperGuide?.libraryReady(rows,folders);
      const top=$('shelfScroll').scrollTop;
      render();
      $('shelfScroll').scrollTop=top;
    } catch {
      if (!current()) return;
      $('noDraft').hidden=false;
      $('noDraft').innerHTML='<strong>无法载入本机稿件</strong><p>请关闭其他版本的纸帆后重试。</p><button class="outline" id="retryShelf">重新载入</button>';
      // The desktop shell blocks renderer navigation. Retry the library read
      // in place, without reloading the window or registering the agent twice.
      on('retryShelf',async event=>{
        const button=event.currentTarget;
        button.disabled=true;
        try{await refresh();}finally{button.disabled=false;}
      });
      return;
    }
    if (firstRender && current()) {
      const notify=firstRender;
      firstRender=undefined;
      notify();
    }
  }
  function enter() {
    activeAlias=rows.find(r=>r.id===draft.id)?.alias||'';
    if (visible()) {
      scroll=$('shelfScroll').scrollTop;
      observer?.disconnect();queue=[];
      shown=[];
      $('shelfItems').replaceChildren();
      $('shelfResume').replaceChildren();
      searchText=null;loadingText=null;
      $('noDraft').replaceChildren();
    }
    document.body.classList.remove('in-library');
    document.querySelector('.left').classList.remove('open');
    document.querySelector('.right').classList.remove('open');
    changeTab(document.querySelector('[data-pane="outline"]'));
  }
  async function home() {
    if (switching || visible()) return;
    switching=true;
    try {
      if (!await flushForSwitch()) return;
      if (document.body.classList.contains('is-writing')) $('focusMode').click();
      origin=draft?.id;
      rememberPreview(draft);
      papersailWorkspace.release();
      draft=undefined;selected=undefined;past=[];future=[];
      document.body.classList.add('in-library');
      document.title='稿件库 · 纸帆';
      await refresh();
      if (authored===origin && $('shelfResume').querySelector('[data-row]')?.dataset.row===origin) scroll=0;
      authored='';
      $('shelfScroll').scrollTop=scroll;
      const button=$$('[data-open]').find(n=>n.dataset.open===origin);
      (button||$('collectionTitle')).focus({preventScroll:true});
    } finally {switching=false;}
  }
  function popup(anchor,actions) {
    const box=$('shelfMenu');
    if (box.matches(':popover-open')) box.hidePopover();
    popupOwner=anchor;
    anchor.setAttribute('aria-expanded','true');
    box.innerHTML=actions.map(([id,symbol,label,,style])=>
      `<button role="menuitem" id="${id}" class="${style||''}">${icon(symbol)}${e(label)}</button>`).join('');
    box.showPopover();
    const rect=anchor.getBoundingClientRect();
    popupTop=rect.top;
    box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-8,rect.right-box.offsetWidth))+'px';
    box.style.top=(rect.bottom+box.offsetHeight+12<=innerHeight?rect.bottom+5:Math.max(8,rect.top-box.offsetHeight-5))+'px';
    const items=Array.from(box.children);
    items[0].focus({preventScroll:true});
    box.onclick=async ev=>{
      const button=ev.target.closest('button');
      if (!button) return;
      box.hidePopover();
      anchor.focus({preventScroll:true});
      try {await actions[items.indexOf(button)][3]();} catch (err) {fail(err);}
    };
    box.onkeydown=ev=>{
      const i=items.indexOf(document.activeElement);
      if (['ArrowUp','ArrowDown'].includes(ev.key)) {
        ev.preventDefault();
        items[(i+(ev.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
      } else if (ev.key==='Home'||ev.key==='End') {
        ev.preventDefault();
        items.at(ev.key==='Home'?0:-1).focus();
      } else if (ev.key==='Escape'||ev.key==='Tab') {
        if (ev.key==='Escape') ev.preventDefault();
        box.hidePopover();
        anchor.focus({preventScroll:true});
      }
    };
  }
  function form(heading,body,action,apply,danger=false) {
    const anchor=document.activeElement;
    const {rowMenu,folderMenu}=anchor.dataset;
    const nameField=typeof body!=='string';
    const panel=dialog(heading,`<form id="shelfForm">${nameField?'<div id="nameField"></div>':body}<div id="formError" role="alert" hidden></div></form>`,
      `<button id="dismiss">取消</button><button id="commitShelf" type="submit" form="shelfForm" class="${danger?'danger outline':'primary'}">${e(action)}</button>`,'shelf-dialog');
    if (nameField) panel.onDispose(papersailCore.mountNameField($('nameField'),body));
    if (danger) $('dismiss').focus();
    on('dismiss',()=>modal.close());
    papersailCore.bindDialogForm({
      form:$('shelfForm'),submit:$('commitShelf'),error:$('formError'),active:panel.active,apply,
      done(){
        modal.close();
        // Refresh may have replaced the original row or removed it from the filter.
        if (anchor.isConnected && anchor.getClientRects().length) return;
        const target=rowMenu?$$('[data-row-menu]').find(el=>el.dataset.rowMenu===rowMenu):
          folderMenu?$$('[data-folder-menu]').find(el=>el.dataset.folderMenu===folderMenu):null;
        (target||$('collectionTitle')).focus({preventScroll:true});
      }
    });
  }
  async function change(kind,id,value,message='') {
    await library.organize(kind,id,value);
    await refresh();
    if (message) toast(message);
  }
  function confirmPurge(targets,all=false) {
    if (view!=='trash' || !targets.length || targets.some(r=>!r.trashedAt)) return;
    const n=targets.length;
    const subject=all?'回收站中的全部 '+n+' 篇稿件':n===1?'「'+e(title(targets[0]))+'」':'选中的 '+n+' 篇稿件';
    const heading=all?'清空回收站？':n===1?'永久删除这篇稿件？':'永久删除选中的稿件？';
    form(heading,'<p>将永久删除'+subject+'，包括稿件内的图片、历史版本和本地诊断记录。此操作无法撤销。</p>',
      all?'确认清空':'永久删除',async()=>{
        const cancel=$('dismiss'),submit=$('commitShelf'),close=$('close');
        cancel.disabled=close.disabled=true;
        modal.oncancel=event=>event.preventDefault();
        submit.textContent='正在删除…';
        try {
          await library.organize('purge',targets.map(r=>r.id),targets);
          const removed=new Set(targets.map(r=>r.id));
          remember(recent.filter(id=>!removed.has(id)));
          cache.clear();
          $('agentNotice').hidden=true;
          const pending=await retryReportCleanup();
          await refresh();
          toast(pending?'稿件已删除，仍有本机诊断待清理。可在设置中重试':'已永久删除 '+n+' 篇稿件');
        } catch (err) {
          await refresh();
          throw err instanceof Error?err:Error('删除失败，请关闭后重试。');
        } finally {
          cancel.disabled=close.disabled=false;
          modal.oncancel=null;
          submit.textContent=all?'确认清空':'永久删除';
        }
      },true);
  }
  function nameFolder(f) {
    const id=f?.id||uid();
    form(f?'重命名文件夹':'新建文件夹',{
      id:'folderInput',label:'文件夹名称',value:f?.name||'',placeholder:'例如，活动预告',maxLength:60,required:true
    },f?'保存':'新建',async value=>{
      if (!value) throw Error('请输入文件夹名称');
      await change(f?'renameFolder':'addFolder',id,value);
      if (!f) select(id);
    });
  }
  function folderActions(button,f) {
    popup(button,[
      ['renameFolder','Pencil','重命名',()=>nameFolder(f)],
      ['removeFolder','FolderMinus','移除文件夹',()=>form('移除文件夹？',`<p>「${e(f.name)}」中的稿件会移到「未分类」，所有内容都会保留。</p>`,'移除',()=>change('removeFolder',f.id),true),'danger']
    ]);
  }
  function rename(row) {
    form('重命名稿件',{
      id:'aliasInput',label:'稿件名称',value:row.alias||row.title||'',maxLength:160,
      placeholder:'跟随微信标题',hint:'仅在稿件库内使用。清空后恢复跟随微信标题。'
    },'保存',value=>change('rename',row.id,value));
  }
  function move(row,ids) {
    const options=[{id:'',name:'未分类'},...folders];
    form('移动到文件夹',`<p>${ids?'已选 '+ids.length+' 篇稿件':e(title(row))}</p><select id="targetFolder" class="input" aria-label="目标文件夹">${options.map(f=>
      `<option value="${e(f.id)}" ${f.id===(row?.folderId||'')?'selected':''}>${e(f.name)}</option>`).join('')}</select>`,'移动',id=>change('move',ids||row.id,id,'已移至'+(folder(id)?.name||'未分类')));
  }
  async function fetchRow(row) {
    const doc=await library.read(row.id);
    if (!doc) throw Error('稿件已移除，请重新选择');
    return doc;
  }
  async function duplicate(row,previous=false) {
    const copy=previous?await library.previous(row.id):await fetchRow(row);
    if (!copy) throw Error('找不到修改前的版本');
    for (const key of ['revision','previous','agentArrival','agentWarnings','fromAgent']) delete copy[key];
    const base=title(row)+(previous?' · AI 修改前':' · 副本');
    let name=base,n=1;
    while (rows.some(r=>title(r)===name)) name=base+' '+(++n);
    copy.id=uid();copy.updated=Date.now();
    await library.put(copy,{alias:name,folderId:row.folderId});
    await refresh();
    const el=$$('[data-row]').find(r=>r.dataset.row===copy.id);
    el?.scrollIntoView({block:'nearest'});
    toast('已创建副本');
  }
  async function useDesign(row) {
    const source=await fetchRow(row);
    if (!visible() || switching || modal.open) return;
    if (source.revision!==row.revision) {
      await refresh();
      throw Error('稿件刚刚发生了变化，请核对后再试');
    }
    // Restrict the copy to editable, known style fields. Never carry article
    // metadata, raw HTML, signatures, linked images or old issue numbers over.
    const style=Object.fromEntries([...Object.keys(defaults),'face','classes']
      .filter(key=>Object.hasOwn(source.style,key)).map(key=>[key,source.style[key]]));
    const blank=createDraft({style});
    const masthead=source.blocks.filter(b=>b.layout?.preset==='masthead')
      .map(b=>papersailLayouts.source(b)).find(layout=>layout?.values.series);
    if (!masthead) {
      await openDraft(blank);
      if (draft?.id===blank.id) toast('已沿用全文版式，原文和图片留在原稿');
      return;
    }
    const {series}=masthead.values;
    form('用这篇的设计',`<p>新稿沿用全文版式和各级标题样式。原文、期号、封面和图片留在原稿。</p>
      <div class="pref-checks"><label><input type="checkbox" id="includeSeries">
      <span>保留栏目题头「${e(series)}」</span></label></div>`,'新建推文',async()=>{
      if ($('includeSeries').checked) {
        blank.blocks.unshift(papersailLayouts.make({preset:'masthead',color:masthead.color,values:{series}}));
      }
      await openDraft(blank,{practice:true});
    });
  }
  function rowActions(button,r) {
    const id=r.id;
    popup(button,r.trashedAt?[
      ['restoreDraft','ArchiveRestore','恢复稿件',()=>change('restore',id,null,'已恢复至'+(folder(r.folderId)?.name||'未分类'))],
      ['purgeDraft','Trash2','永久删除',()=>confirmPurge([r]),'danger']
    ]:[
      ['renameDraft','Pencil','重命名',()=>rename(r)],
      ['borrowDesign','LayoutTemplate','用这篇的设计',()=>useDesign(r)],
      ['copyDraft','Copy','复制整篇',()=>form('复制整篇？',`<p>副本会保留「${e(title(r))}」的全部原文、图片、封面和版式。</p>`,'复制整篇',()=>duplicate(r))],
      ...(r.previous?[['previousCopy','RotateCcw','另存 AI 修改前的版本',()=>duplicate(r,true)]]:[]),
      ['moveDraft','FolderInput','移动到…',()=>move(r)],
      ['exportDraft','Download','导出稿件包',async()=>packageDialog(await fetchRow(r),r.alias)],
      ['trashDraft','Trash2','移至回收站',()=>change('trash',id,null,'已移至回收站'),'danger separated']
    ]);
  }
  function preferences() {
    let saveUpdates;
    form('设置',`<label>启动时打开<select class="input" id="defaultCollection">
      ${['all','recent','loose'].map(k=>`<option value="${k}" ${settings.start===k?'selected':''}>${labels[k]}</option>`).join('')}</select></label>
      <div class="pref-checks"><label><input id="showThumb" type="checkbox" ${settings.images?'checked':''}>显示封面缩略图</label>
      <label><input id="showSnippet" type="checkbox" ${settings.summary?'checked':''}>显示摘要或正文首句</label></div>
      ${visible()?'<div class="cleanup-row"><span id="indexStatus" role="status">本机正文搜索</span><button type="button" id="rebuildText" class="outline">重建索引</button></div>':''}
      <div class="cleanup-row" id="reportCleanup" hidden>
        <span id="cleanupStatus" role="status"></span>
        <button type="button" id="retryReports" class="outline">重试清理</button>
      </div>
      ${!visible()&&draft?'<button type="button" class="outline wide" id="labWechat">'+icon('FileCode2')+'查看本稿微信诊断</button>':''}`,'保存',async value=>{
      const next={start:value,images:$('showThumb').checked,summary:$('showSnippet').checked};
      if (saveUpdates) await saveUpdates();
      localStorage.setItem('papersail-library-options',JSON.stringify(next));
      settings=next;render();
    });
    saveUpdates=window.paperUpdates?.preferences();
    const panel=$('reportCleanup'),retry=$('retryReports'),status=$('cleanupStatus');
    const rebuild=$('rebuildText'),notice=$('indexStatus');
    if (rebuild) rebuild.onclick=async()=>{
      rebuild.disabled=true;
      notice.textContent='正在重建正文索引…';
      try{
        const records=await ensureSearchText(true);
        notice.textContent='已重建 '+records.size+' 篇稿件的正文索引';
      } catch {notice.textContent='重建失败，请检查存储空间';}
      finally {rebuild.disabled=false;}
    };
    const showPending=count=>{
      if (!panel.isConnected || !modal.open) return;
      panel.hidden=false;
      retry.hidden=!count;
      retry.disabled=false;
      status.textContent=count<0?'无法读取清理进度':count?count+' 篇已删除稿件的诊断记录待清理':'已清理本机诊断记录';
    };
    library.pendingReports().then(rows=>{if(rows.length) showPending(rows.length);},()=>showPending(-1));
    retry.onclick=async()=>{
      retry.disabled=true;
      status.textContent='正在清理本机诊断记录…';
      showPending(await retryReportCleanup());
    };
    if ($('labWechat')) on('labWechat',()=>{modal.close();labReport.show(draft.id).catch(()=>toast('本机诊断暂不可用，请稍后再试'));});
  }
  function bind(onFirstRender) {
    try {
      const prefs=JSON.parse(localStorage.getItem('papersail-library-options'));
      if (prefs && ['all','recent','loose'].includes(prefs.start)) settings={...settings,...prefs};
    } catch {}
    view=settings.start;
    $('shelfScroll').prepend($('shelfHead'));
    $('shelfHead').insertAdjacentHTML('beforebegin','<section id="shelfResume" aria-label="上次编辑" hidden></section>');
    $('collectionCount').setAttribute('role','status');
    $('shelfMenu').addEventListener('beforetoggle',ev=>{
      if (ev.newState==='closed') popupOwner?.setAttribute('aria-expanded','false');
    });
    const hidePopup=event=>{
      if (event.type==='scroll' && popupOwner?.getBoundingClientRect().top===popupTop) return;
      if ($('shelfMenu').matches(':popover-open')) $('shelfMenu').hidePopover();
    };
    window.addEventListener('resize',hidePopup);
    $('shelfScroll').addEventListener('scroll',hidePopup);
    $('folders').addEventListener('scroll',hidePopup);
    for (const el of $$('.shelf-settings')) el.onclick=preferences;
    on('shelfHelp',()=>$('help').click());
    if (window.papersail?.connections) {
      $('shelfConnect').hidden=false;
      on('shelfConnect',()=>openConnectionCenter());
    }
    papersailCore.mountSearch($('draftSearch'),'findDraft','搜索标题或正文',query=>{
      if (query.trim()) rememberTop();
      queryActive=!!query.trim();
      drawList(true);
      $('shelfScroll').scrollTop=queryActive?0:viewTops.get(view)||0;
    });
    on('sortDrafts',ev=>popup(ev.currentTarget,Object.entries(orders).map(([k,label])=>[
      'sort-'+k,k===order?'Check':'',view==='trash'?label.replace('修改','移入'):label,()=>{order=k;drawList();$('shelfScroll').scrollTop=0;}
    ])));
    on('batchStart',()=>{drawList(false,true);$('pickAll').focus()});
    on('batchEnd',()=>{drawList();$('batchStart').focus()});
    $('pickAll').onchange=event=>{
      for (const el of $$('.shelf-entry')) mark(el,event.target.checked);
      displayCount();
    };
    on('batchMove',()=>move(null,picks()));
    on('batchTrash',()=>{
      const ids=picks();
      form('移至回收站？','<p>已选 '+ids.length+' 篇稿件，可从回收站恢复。</p>','移至回收站',
        ()=>change('trash',ids,null,'已将 '+ids.length+' 篇稿件移至回收站'),true);
    });
    on('emptyTrash',()=>{
      if (!selecting && !$('findDraft').value.trim()) confirmPurge(rows.filter(r=>r.trashedAt),true);
    });
    on('batchPurge',()=>{
      const ids=new Set(picks());
      confirmPurge(shown.filter(r=>ids.has(r.id)));
    });
    on('batchRestore',()=>change('restore',picks(),null,'已恢复到原文件夹').catch(fail));
    on('libraryNew',()=>openDraft(createDraft()));
    on('shelfPaste',()=>manuscriptDialog(true));
    on('editionShelf',()=>paperEditions.browse().catch(error=>toast(error.message)));
    on('fillSampleSlots',()=>paperEditions.fillSlots().catch(error=>toast(error.message)));
    on('redrawLecture',()=>paperEditions.updateCovers().catch(error=>toast(error.message)));
    on('editionTrial',()=>paperEditions.tryCurrent().catch(error=>toast(error.message)));
    on('moreNew',ev=>popup(ev.currentTarget,[
      ['openProject','FileArchive','打开稿件包',()=>{$('openFile').value='';$('openFile').click();}],
      ['importStyle','LayoutTemplate','导入版式试排',()=>window.paperStudio.importStyle()],
      ['htmlNew','FileCode2','导入 HTML',()=>openHtmlImport()],
      ['showcase','LayoutTemplate','浏览创作示例',()=>paperShowcase.browse(),'separated'],
      ['lecture','LayoutTemplate','讲座预告 · 默认样刊',()=>paperEditions.find().then(openLecture).catch(error=>toast(error.message))],
      ['sample','FileText','用海岸观察课试排',()=>openDraft(window.paperLesson(),{practice:true})],
      ['sampleUnion','Images','用图册样稿试排',()=>openDraft(unionDraft(),{practice:true})]
    ]));
    const sidebar=document.querySelector('.shelf-nav');
    sidebar.onclick=ev=>{
      const button=ev.target.closest('button');
      if (!button) return;
      if (button.dataset.viewId) select(button.dataset.viewId);
      else if (button.dataset.folderMenu) folderActions(button,folder(button.dataset.folderMenu));
      else if (['folderNew','firstFolder'].includes(button.id)) nameFolder();
    };
    on('shelfScroll',async ev=>{
      const button=ev.target.closest('button');
      const item=button?.closest('[data-row]');
      if (!item) return;
      const row=rows.find(r=>r.id===item.dataset.row);
      if (!row) return;
      if (selecting) {
        mark(item,item.dataset.picked!=='true');
        displayCount();
        return;
      }
      if (button.dataset.rowMenu) rowActions(button,row);
      else if (button.id==='resumeToggle') {
        folded=!folded;
        try {localStorage.setItem(foldedKey,folded?'yes':'no');} catch {}
        drawList();
        $('resumeToggle')?.focus({preventScroll:true});
      } else if (button.dataset.design) await useDesign(row).catch(fail);
      else if (!row.trashedAt) {
        await openDraft({id:row.id},{stored:true});
      }
    });
    const dragType='application/x-papersail-library-row';
    $('shelfScroll').ondragstart=ev=>{
      const item=ev.target.closest('[data-row]');
      if (!item || view==='trash') return ev.preventDefault();
      ev.dataTransfer.effectAllowed='move';
      ev.dataTransfer.setData(dragType,item.dataset.row);
    };
    const clear=()=>$$('.shelf-drop').forEach(el=>el.classList.remove('shelf-drop'));
    $('shelfScroll').ondragend=clear;
    sidebar.ondragover=ev=>{
      const el=ev.target.closest('[data-view-id]');
      clear();
      if (!el || !ev.dataTransfer.types.includes(dragType)) return;
      const id=el.dataset.viewId;
      if (!folder(id) && id!=='loose') return;
      ev.preventDefault();
      el.classList.add('shelf-drop');
    };
    sidebar.ondragleave=clear;
    sidebar.ondrop=ev=>{
      clear();
      const folderId=ev.target.closest('[data-view-id]')?.dataset.viewId;
      const id=ev.dataTransfer.getData(dragType);
      if (!rows.some(r=>r.id===id&&!r.trashedAt) || (!folder(folderId)&&folderId!=='loose')) return;
      ev.preventDefault();
      change('move',id,folder(folderId)?.id||'','稿件已移动').catch(fail);
    };
    document.addEventListener('keydown',ev=>{
      if (!visible() || document.querySelector('dialog[open]') || ev.isComposing) return;
      if (selecting && ev.key==='Escape') drawList();
      if ((ev.metaKey||ev.ctrlKey) && ev.key.toLowerCase()==='f') {
        ev.preventDefault();$('findDraft').focus();$('findDraft').select();
      }
    });
    firstRender=onFirstRender;
  }
  async function syncLibrary() {
    if(visible()) return refresh();
    const data=await library.inventory();
    if (visible()) return refresh();
    ({rows,folders}=data);
    activeAlias=rows.find(r=>r.id===draft?.id)?.alias||'';
    if(draft) updateMeta();
  }
  return {bind,home,enter,refresh,syncLibrary,visible,destination,alias};
})();
