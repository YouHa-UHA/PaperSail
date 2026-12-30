const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.iconPaths[name] || ''}</svg>`;
const e = escapeHTML;
const current = () => draft.blocks.find(b=>b.id === selected);
const position = () => draft.blocks.findIndex(b=>b.id === selected);
const part = id => document.querySelector(`.block[data-id="${id}"]`);
const on = (name,fn) => $(name).addEventListener('click',fn);
const modal = $('modal');
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(()=> $('toast').hidden=true,3200);
}
const dialog=papersailCore.createDialogHost({
  modal,close:$('close'),heading:$('dialogTitle'),body:$('dialogBody'),footer:$('dialogFoot')
});
function menu(id,symbol,label,description='',size='') {
  const extra=size?`<span class="package-size">${e(size)}</span>${icon('Download')}`:'';
  return `<button class="menu${size?' package-choice':''}" id="${e(id)}">${icon(symbol)}<span>${e(label)}<small>${e(description)}</small></span>${extra}</button>`;
}
function download(filename,href) {
  const a = document.createElement('a');
  a.download = filename.replace(/[\\/:*?"<>|]/g,'-');
  a.href = href;
  a.click();
}
function downloadText(filename,contents,type) {
  const url = URL.createObjectURL(new Blob([contents],{type}));
  download(filename,url);
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function updateMeta() {
  const name = shelf.alias() || draft.title || '未命名推文';
  $('draftName').textContent = name;
  $('draftName').title = name;
  document.title = name+' · 纸帆';
  const letters = draft.blocks.map(b=>b.text).join('').replace(/[\s*]/g,'').length;
  $('stats').textContent = `${letters} 字 · ${articleAssets(draft).length} 张图`;
  $('digestCount').textContent = draft.digest.length + ' 字';
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}

// Keep DOM nodes, not a serialized copy of every original data URL, on keystrokes.
const outlineRecords=new WeakMap();
const galleryRecords=new WeakMap();
function drawOutline() {
  const parent=$('outline');
  const nodes=new Map([...parent.children].map(node=>[node.dataset.id,node]));
  let index=0;
  let includeIntro = true;
  let counter = 0;
  for (const b of draft.blocks) {
    let title = b.text.replace(/\*/g,'').split('\n')[0];
    let marker,photo;
    if (photoSlot(b)) {
      marker=icon('ImagePlus');
      title=b.text.trim().slice(1,-1);
    } else if (b.type === 'p') {
      if (!includeIntro && b.id!==selected) continue;
      includeIntro = false;
      marker = icon('AlignLeft');
      title = title || '空白段落';
    } else if (b.type === 'h3') {
      counter++;
      const prefix = title.match(/^\d+[.、\s]+/);
      marker = `<em>${prefix ? e(prefix[0].trim()) : String(counter).padStart(2,'0')}</em>`;
      title = title.replace(/^\d+[.、\s]+/,'') || '小标题';
    } else if (b.type==='html') {
      const layout=papersailLayouts.source(b);
      marker=icon(layout?'LayoutTemplate':'FileCode2');
      title=layout?papersailLayouts.find(layout.preset).name+' · '+title.slice(0,60):title.slice(0,60)||'HTML 版式';
    } else if (b.type==='interactive') {
      marker=icon(window.papersailEffects.experimental.includes(b.effect)?'CircleAlert':'Files');
      title=title || labEffects[b.effect][0];
    } else if (b.asset) {
      const asset = draft.assets[b.asset];
      photo=asset.dataUrl;
      marker = '<img alt="">';
      title = title || asset.name.replace(/\.[^.]+$/,'');
    } else {
      if (b.type === 'h2') counter = 0;
      marker = icon(b.type==='h2'?'Heading2':'Quote');
      title = title || (b.type==='quote'?'引文':'章节标题');
    }
    const node=nodes.get(b.id)||document.createElement('button');
    const old=outlineRecords.get(node);
    if(!old){
      node.draggable=true;node.dataset.id=b.id;
    }
    if(!old||old.marker!==marker||old.photo!==photo){
      node.innerHTML=marker+'<span></span>';
      if(photo)node.querySelector('img').src=assetPreview(draft.assets[b.asset]);
    }
    if(!old||old.title!==title||old.marker!==marker||old.photo!==photo){
      node.title=title;
      node.lastElementChild.textContent=title;
      outlineRecords.set(node,{title,marker,photo});
    }
    const state='entry '+b.type+(b.id===selected?' selected':'');
    if(node.className!==state)node.className=state;
    if(parent.children[index]!==node)parent.insertBefore(node,parent.children[index]||null);
    index++;
  }
  while(parent.children.length>index)parent.lastElementChild.remove();
  window.paperSelection?.paint();
}
function drawGallery() {
  const grid=$('gallery').querySelector('.grid');
  const rows=Object.entries(draft.assets);
  const cached=grid&&galleryRecords.get(grid);
  if(cached&&cached.length===rows.length&&rows.every(([id,a],i)=>id===cached[i].id&&a.name===cached[i].name&&a.dataUrl===cached[i].source))return;
  $('gallery').innerHTML = `<button id="upload" class="outline wide">${icon('ImagePlus')}添加到本稿</button>
    <div class="asset-actions"><button id="fromVault" class="outline">${icon('Images')} 从素材库插入</button></div>
    <div class="grid">${Object.entries(draft.assets).map(([id,a])=>`<div class="asset">
      <button data-add="${id}" title="插入 ${e(a.name)}"><img alt="${e(a.name)}"></button>
      <div class="pair"><button data-add="${id}" title="插入 ${e(a.name)}">${e(a.name)}</button>
      <button class="download" data-keep="${id}" aria-label="存入素材库" title="存入素材库">${icon('FolderPlus')}</button>
      <button class="download" data-download="${id}" title="下载原图">${icon('Download')}</button></div></div>`).join('')}</div>
    <p class="hint">点图片插入正文。点文件夹加号存进素材库，其他稿件也能用。</p>`;
  const next=$('gallery').querySelector('.grid');
  next.querySelectorAll('img').forEach((img,i)=>img.src=assetPreview(rows[i][1]));
  galleryRecords.set(next,rows.map(([id,a])=>({id,name:a.name,source:a.dataUrl})));
  on('upload',()=>pickImages('library'));
  on('fromVault',()=>paperCollection.open(true));
}
function selectBlock(id,mark=true) {
  selected=id;
  const b=current();
  const layout=papersailLayouts.source(b);
  $('kind').value=layout?'layout':b.type;
  $('kind').disabled=!isText(b)||photoSlot(b);
  for (const name of ['bold','italic','underline','highlight','bullet','align']) {
    if ($(name)) $(name).disabled=!isText(b)||photoSlot(b);
  }
  $('replacePic').hidden=!b.asset;
  $('current').querySelector('h3').textContent=layout?'当前组件':b.type==='html'?'当前 HTML 版式':b.type==='interactive'?'当前组件':b.asset?'当前图片':'当前段落';
  const row=position(), group=paperPhotoLayout.span(draft.blocks,row);
  document.querySelector('[data-op="up"]').disabled=row===0||group.end>row&&group.start===row;
  document.querySelector('[data-op="down"]').disabled=row===draft.blocks.length-1||group.start<row&&group.end===row;
  $$('.block.focused').forEach(node=>node.classList.remove('focused'));
  if (mark||b.asset) part(id)?.classList.add('focused');
  if (!document.querySelector(`.entry[data-id="${id}"]`)) drawOutline();
  $$('.entry').forEach(item=>item.classList.toggle('selected',item.dataset.id===id));
  papersailWriting.updateToolbar();
  window.papersailWorkspace?.selected(b,mark);
  window.paperStudio?.inspect(b,mark);
  window.paperSelection?.sync(b,mark);
  window.paperDesk?.inspect(b,mark);
}
function jump(id,focus=false) {
  selectBlock(id);
  const el=part(id);
  el.scrollIntoView({block:'nearest',behavior:'instant'});
  if (focus && el.querySelector('.edit')) papersailWriting.focus(id);
}
function drawArticle() {
  const top=$('scroll').scrollTop;
  $('headline').textContent=draft.title;
  papersailWriting.draw();
  selectBlock(selected,false);
  $('scroll').scrollTop=top;
}
function drawSettings() {
  $('fillSampleSlots').hidden=!lectureDesign.missing(draft).length;
  const s=draft.style;
  $('templates').innerHTML=Object.entries(themes).map(([id,theme])=>{
    const active=s.theme===id;
    return `<button class="template ${active?'active':''}" data-theme="${id}" aria-pressed="${active}">
      <span class="mini ${id}" style="--tone:${theme.color}"><b>Aa</b><i></i><i></i><i></i>${active?icon('Check'):''}</span>${theme.name}</button>`;
  }).join('');
  const colors=['#245e83','#19785f','#a9533b','#af8239','#76639b','#323c46'];
  const swatches=colors.map(value=>`<button style="--tone:${value}" class="swatch ${value===s.color?'active':''}" data-color="${value}" title="${value}">${value===s.color?icon('Check'):''}</button>`);
  $('tones').innerHTML=swatches.join('')+`<label id="customLabel" title="自定义主题色"><input aria-label="自定义主题色" id="custom" type="color" value="${s.color}"></label>`;
  $('custom').onchange=event=>changeStyle({color:event.target.value});
  window.papersailWorkspace?.settings();
}
function drawCovers() {
  $('digest').value=draft.digest;
  const invalid=!draft.edition||!!window.paperEditions?.problem(draft);
  $('redrawLecture').hidden=invalid;
  $('editionTrial').hidden=invalid;
  $('coverSlots').innerHTML=['wide','square'].map(key=>{
    const url=coverData(draft,key);
    return `<div class="slot ${key}" data-key="${key}"><p class="hint">${coverName(key)}</p>
      ${url?`<img src="${url}" alt="${coverName(key)}封面">`:''}
      <div class="pair"><button class="outline" data-cover="pick">${icon('ImageUp')}${url?'换图':'上传图片'}</button>
      ${url?`<button data-cover="crop">${icon('Crop')}${draft.covers[key]?.design?'编辑':'裁切'}</button><button data-cover="download">${icon('Download')}导出</button>`:''}</div></div>`;
  }).join('');
}
function redraw() {
  updateMeta();
  drawOutline();
  drawArticle();
  drawGallery();
  drawSettings();
  drawCovers();
  window.paperStudio?.refresh();
}
function changeStyle(patch) {
  const caret=papersailWriting.bookmark();
  checkpoint();
  draft.style=papersailCore.design.patchStyle(draft.style,patch);
  changed();
  drawSettings();
  drawArticle();
  papersailWriting.restore(caret,document.activeElement===$('article'));
}
function changeTab(button) {
  for (const node of button.parentElement.querySelectorAll('button')) {
    node.classList.toggle('active',node===button);
    node.setAttribute('aria-pressed',String(node===button));
    $(node.dataset.pane).hidden=node!==button;
  }
}
function insertionRange(at=position()){
  const a=paperPhotoLayout.span(draft.blocks,at), b=paperTransform.span(draft.blocks,at);
  return {start:Math.min(a.start,b.start),end:Math.max(a.end,b.end)};
}
function placement(items) {
  const {start,end}=insertionRange();
  const replace=start===end && ((current().type==='p' && !current().text && !current().role) || (items[0].type==='image' && photoSlot(current())));
  return {at:end+(replace?0:1),count:replace?1:0};
}
function placeBlocks(items){
  const {at,count}=placement(items);
  draft.blocks.splice(at,count,...items);
  selected=items[0].id;
}
function insert(items,focus=true) {
  mutate(()=>{
    placeBlocks(items);
  });
  jump(selected,focus);
}
function moveTo(from,to) {
  if (from===to || from<0 || to<0 || to>=draft.blocks.length) return;
  mutate(()=>{
    const a=insertionRange(from),b=insertionRange(to);
    if(a.start===b.start) {
      const [moved]=draft.blocks.splice(from,1);
      draft.blocks.splice(to,0,moved);
      selected=moved.id;
    }else{
      const moved=draft.blocks.splice(a.start,a.end-a.start+1);
      draft.blocks.splice(from<to?b.end+1-moved.length:b.start,0,...moved);
      selected=moved[from-a.start].id;
    }
  });
  jump(selected);
}
function operate(op) {
  const n=position();
  if (op==='up' || op==='down') return moveTo(n,n+(op==='up'?-1:1));
  if (op==='duplicate') {
    const copy={...structuredClone(current()),id:uid()};
    // Copies are independent; never give a second date card the same binding.
    delete copy.role;
    delete copy.sampleSlot;
    mutate(()=>{
      delete copy.album;delete copy.arrangement;
      draft.blocks.splice(insertionRange(n).end+1,0,copy);
      selected=copy.id;
    });
  } else if (op==='delete') {
    mutate(()=>{
      const {start,end}=paperPhotoLayout.span(draft.blocks,n);
      draft.blocks.splice(n,1);
      if(end===start+1)delete draft.blocks[start].album;
      if (!draft.blocks.length) draft.blocks.push(block());
      selected=draft.blocks[Math.min(n,draft.blocks.length-1)].id;
    });
  }
  jump(selected);
}

function insertMenu() {
  const options=[['p','Pilcrow','正文'],['h2','Heading2','章节标题'],['h3','Heading3','小标题'],['quote','Quote','引文'],['date','CalendarDays','日期卡片'],['image','ImagePlus','本地图片'],['interactive','LayoutTemplate','组件库'],['html','FileCode2','HTML 版式']];
  dialog('插入内容',options.map(([type,symbol,label])=>menu('insert-'+type,symbol,label)).join(''));
  for (const [type] of options) on('insert-'+type,()=>{
    modal.close();
    if (type==='date') papersailWorkspace.dateCard();
    else if (type==='interactive') openLab();
    else if (type==='html') openHtmlImport();
    else if (type==='image') pickImages('insert');
    else insert([block(type)]);
  });
}
// Native text fields show their own preedit. Capture the pre-selection once,
// and leave earlier confirmed edits available to save during a long pause.
function bindDraftField(id,commit) {
  const el=$(id);
  const read=()=>id==='headline' ? el.innerText.replace(/\n/g,' ').trim() : el.value;
  let session,before;
  el.addEventListener('compositionstart',()=>{
    session={article:draft,selected,position:fieldPosition(),text:id==='headline'?el.textContent:el.value};
  });
  el.addEventListener('beforeinput',()=>{if (!session) before=fieldPosition();});
  el.addEventListener('input',event=>{
    if (session || event.isComposing) return;
    commit(read(),before,false);
    before=undefined;
  });
  el.addEventListener('compositionend',event=>{
    const start=session;
    session=before=undefined;
    if (!start || draft!==start.article || (id==='caption' && selected!==start.selected)) return;
    if (event.data==='') {
      if (id==='headline') el.textContent=start.text;
      else el.value=start.text;
      if (document.activeElement===el) restoreField(start.position);
    } else {
      commit(read(),start.position,true);
    }
  });
}
function attachEvents() {
  $$('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
  $$('button[title]').forEach(button=>{if(!button.textContent.trim()) button.setAttribute('aria-label',button.title)});
  $$('.tabs button').forEach(btn=>btn.onclick=()=>changeTab(btn));
  document.addEventListener('pointerdown',ev=>{
    for (const panel of $$('aside.open')) {
      if (!panel.contains(ev.target) && !ev.target.closest('#toggleLeft,#toggleRight')) panel.classList.remove('open');
    }
  });
  on('undo',()=>historyStep(past,future));
  on('redo',()=>historyStep(future,past));
  on('templates',event=>{
    const key=event.target.closest('[data-theme]')?.dataset.theme;
    if(key && Object.hasOwn(themes,key))window.paperStudio.compare(null,null,key);
  });
  on('tones',event=>{
    const color=event.target.closest('[data-color]')?.dataset.color;
    if (color) changeStyle({color});
  });
  $('kind').onchange=()=>papersailWriting.blockCommand('kind',$('kind').value);
  for (const key of ['undo','redo','bold','italic','underline','highlight','bullet','align']) {
    const button=$(key);
    if (!button) continue;
    button.onmousedown=event=>event.preventDefault();
    if (key==='undo' || key==='redo') continue;
    on(key,()=>['bullet','align'].includes(key) ? papersailWriting.blockCommand(key) : papersailWriting.format(key));
  }
  on('article',event=>{
    const parent=event.target.closest('.block');
    if (parent && !event.target.closest('[data-paint-heading]')) {
      selectBlock(parent.dataset.id);
      if (event.target.closest('img') && current()?.type==='image')papersailWriting.focusPhoto(parent.dataset.id);
      else if (parent.contentEditable==='false' && !event.target.closest('button,input,textarea,select,.layout-card,.html-card [contenteditable],a') &&
          window.getSelection().isCollapsed) papersailWriting.focus(parent.dataset.id);
    }
    if (event.target.closest('.lab-card,[data-layout-edit]')) openLab(current());
    if (event.target.closest('[data-html-edit]')) openHtmlImport(current());
    if (event.target.closest('.photo-slot')) pickImages('insert');
  });
  $('headline').onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing || event.keyCode===229) return;
    event.preventDefault();
    const first=draft.blocks[0];
    if (!isText(first) || photoSlot(first)) {
      mutate(()=>{
        const line=block();
        draft.blocks.unshift(line);
        selected=line.id;
      });
    }
    jump(draft.blocks[0].id,true);
  };
  for (const [id,key] of [['headline','title'],['digest','digest']]) {
    bindDraftField(id,(text,position,composed)=>{
      if (draft[key]===text) return;
      checkpoint(composed?'':id,position);
      draft[key]=text;
      changed();
    });
  }
  on('outline',event=>{
    const id=event.target.closest('.entry')?.dataset.id;
    if (!id) return;
    jump(id);
    document.querySelector('.left').classList.remove('open');
  });
  $('outline').ondragstart=event=>{
    const entry=event.target.closest('.entry');
    if (entry) {
      event.dataTransfer.setData('application/x-papersail-block',entry.dataset.id);
      if(!event.altKey) event.dataTransfer.setData('application/x-papersail-section','1');
    }
  };
  $('outline').ondragover=event=>{
    event.preventDefault();
    event.target.closest('.entry')?.classList.add('drag-over');
  };
  $('outline').ondragleave=event=>event.target.closest('.entry')?.classList.remove('drag-over');
  $('outline').ondrop=event=>{
    event.preventDefault();
    const from=event.dataTransfer.getData('application/x-papersail-block');
    const to=event.target.closest('.entry')?.dataset.id;
    $$('.drag-over').forEach(node=>node.classList.remove('drag-over'));
    if(event.dataTransfer.getData('application/x-papersail-section') && window.paperStudio?.reorder(from,to))return;
    moveTo(draft.blocks.findIndex(b=>b.id===from),draft.blocks.findIndex(b=>b.id===to));
  };
  $$('[data-op]').forEach(btn=>btn.onclick=()=>operate(btn.dataset.op));
  on('addBlock',insertMenu);
  on('append',()=>{ selectBlock(draft.blocks.at(-1).id);insertMenu(); });
  on('addPic',()=>pickImages('insert'));
  on('replacePic',()=>pickImages('replace'));
  on('labEntry',()=>openLab());
  on('preview',papersailDesign.preview);
  on('ai',()=>manuscriptDialog(false));
  on('retrySave',()=>save());
  on('drafts',()=>shelf.home());
  on('export',exportDialog);
  on('help',helpDialog);
  on('send',wechatDialog);
  document.addEventListener('keydown',event=>{
    if (shelf.visible() || document.querySelector('dialog[open]') || !(event.ctrlKey||event.metaKey) ||
        event.isComposing || event.keyCode===229 || papersailWorkspace.composing()) return;
    const key=event.key.toLowerCase();
    if (key==='z' || key==='y') {
      const form=event.target.closest('input,textarea,select,[contenteditable="true"]');
      if(event.defaultPrevented||form&&form!==$('headline')&&form!==$('digest')&&form!==$('caption')&&!$('article').contains(form))return;
      event.preventDefault();
      $(event.shiftKey||key==='y'?'redo':'undo').click();
    } else if (key==='s') {
      event.preventDefault();
      save();
    }
  });
  bindFiles();
}
attachEvents();
start();
