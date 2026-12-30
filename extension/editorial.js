// Desktop interaction state. Never persisted inside articles, recipes or exports.
window.paperDesk=(()=>{
  'use strict';
  const scroll=$('scroll'),tools=$('groupTools'),line=$('insertionLine');
  const busy=()=>!draft||shelf.visible()||document.body.matches('.is-writing,.browsing,.ps-comparing');
  const anchorKey='papersail:positions';
  let ticker,restoreFrame,positionFrame,album,showLine=false;
  function readPositions(){
    try{const entries=JSON.parse(localStorage.getItem(anchorKey));return Array.isArray(entries)?entries:[];}catch{return [];}
  }
  function remember(){
    clearTimeout(ticker);
    if(!draft||!hasMaterial(draft)||shelf.visible()||$('psComparison')||!scroll.clientWidth)return;
    const top=scroll.getBoundingClientRect().top;
    const first=[...$('article').children].find(n=>n.dataset.id&&n.getBoundingClientRect().bottom>top);
    const entry={id:draft.id,revision:draft.revision,selected,top:scroll.scrollTop,mark:papersailWriting.bookmark(),
      first:first?.dataset.id,offset:first&&Math.round(first.getBoundingClientRect().top-top)};
    try{localStorage.setItem(anchorKey,JSON.stringify([entry,...readPositions().filter(r=>r?.id!==entry.id)].slice(0,80)));}catch{}
  }
  function later(){
    clearTimeout(ticker);
    if(draft&&!switching)ticker=setTimeout(remember,440);
  }
  function restore(){
    clearTimeout(ticker);cancelAnimationFrame(restoreFrame);
    $('insertSearch').value='';
    const empty=!hasMaterial(draft);
    changeTab(document.querySelector(empty?'[data-pane="insertPane"]':'[data-pane="outline"]'));
    savedParts();panels();
    const id=draft.id,mark=readPositions().find(r=>r?.id===id);
    if(!mark||!draft.revision)return;
    if(draft.blocks.some(b=>b.id===mark.selected)){
      selectBlock(mark.selected);
      if(mark.revision===draft.revision && mark.mark){
        papersailWriting.restore(mark.mark,false);
        if(mark.mark.selection?.type==='text')$('article').focus({preventScroll:true});
      }
      const node=$('outline').querySelector('.selected');
      if(node)node.scrollIntoView({block:'nearest'});
    }
    let canceled=false;
    const ctrl=new AbortController();
    const stop=()=>{canceled=true;ctrl.abort();};
    for(const type of ['wheel','pointerdown','touchstart','keydown'])document.addEventListener(type,stop,{capture:true,signal:ctrl.signal});
    const serial=editSerial;
    const pin=()=>{
      if(canceled||draft?.id!==id||serial!==editSerial||$('psComparison'))return;
      const start=mark.first&&part(mark.first);
      if(start&&Number.isFinite(mark.offset))
        scroll.scrollTop+=start.getBoundingClientRect().top-scroll.getBoundingClientRect().top-mark.offset;
      else scroll.scrollTop=mark.top||0;
    };
    pin();
    restoreFrame=requestAnimationFrame(pin);
    const images=[...$('article').querySelectorAll('img')].filter(img=>!img.complete);
    Promise.allSettled(images.map(img=>img.decode())).then(()=>{pin();stop();});
  }
  function panels(){
    for(const side of ['left','right']){
      const name=side==='left'?'Left':'Right';
      $('toggle'+name).setAttribute('aria-expanded',String(!!document.querySelector('aside.'+side).offsetWidth));
    }
    place();
  }
  function release(){
    remember();clearTimeout(ticker);
    cancelAnimationFrame(restoreFrame);
    album=null;showLine=false;tools.hidden=line.hidden=true;
    $('insertAnchor').hidden=true;
  }
  for(const name of ['left','right']){
    try{if(localStorage.getItem('papersail:hide-'+name)==='1')document.body.classList.add('hide-'+name);}catch{}
  }
  on('deskFocus',()=>$('focusMode').click());
  on('deskSettings',()=>document.querySelector('.workspace .shelf-settings').click());
  $('deskMenu').addEventListener('click',event=>{
    if(event.target.closest('button')&&$('deskMenu').matches(':popover-open'))$('deskMenu').hidePopover();
  },true);
  document.addEventListener('selectionchange',()=>{if(document.activeElement===$('article'))later();});
  scroll.addEventListener('scroll',()=>{later();place();},{passive:true});
  window.addEventListener('resize',panels);
  const resize=new ResizeObserver(()=>place());
  resize.observe($('article'));resize.observe(scroll);
  new MutationObserver(()=>place()).observe(document.body,{attributes:true,attributeFilter:['class']});

  // Group controls and the insertion marker live outside ProseMirror. Never
  // reserve line height in the actual article or cover the selected caption.
  function inspect(b){
    if(!draft||!b)return;
    album=b.type==='image'?paperPhotoLayout.run(draft,b):null;
    const at=position(),n=album?album.end-album.start+1:0;
    const isPair=n>1&&!!b.album;
    $('current').classList.toggle('single-photo',isPair);
    document.querySelector('[data-op="up"]').title=isPair&&at>album.start?'与前一张换位':'上移';
    document.querySelector('[data-op="down"]').title=isPair&&at<album.end?'与后一张换位':'下移';
    if(b.asset){
      const heading=$('objectTitle');
      if(n>1){
        heading.innerHTML='<span>'+(b.album?'组图':'相邻照片')+' '+n+' 张</span>'+icon('ChevronRight')+'<strong>第 '+(at-album.start+1)+' 张</strong>';
        heading.classList.add('photo-path');
      }else{
        heading.classList.remove('photo-path');
        heading.textContent=b.type==='image'?'图片':b.photoLeft?'左图右文':'人物卡';
      }
    }else $('objectTitle').classList.remove('photo-path');
    $('insertAnchor').hidden=!(b.album||b.arrangement);
    $('insertAnchor').textContent=b.album?'在组图下方插入':'在组合下方插入';
    document.body.classList.toggle('photo-active',!!b.asset);
    if(b.asset)$('current').querySelector('h3').textContent=b.type==='image'?'单张操作':'图文操作';
    place();
  }
  function place(){
    if(positionFrame)return;
    positionFrame=requestAnimationFrame(()=>{
      positionFrame=null;
      tools.hidden=line.hidden=true;
      if(busy()||!current()||!$('rangeTools').hidden)return;
      const bound=scroll.getBoundingClientRect(),sheet=$('article').getBoundingClientRect();
      const range=insertionRange(),last=part(draft.blocks[range.end].id)?.getBoundingClientRect();
      if(!last||!last.width)return;
      if(showLine&&last.bottom>bound.top&&last.bottom<bound.bottom){
        Object.assign(line.style,{top:last.bottom+'px',left:sheet.left+'px',width:sheet.width+'px'});
        line.hidden=false;
      }
      if(!album||album.start===album.end||$('objectSettings').hidden)return;
      const rect=part(selected)?.querySelector('img')?.getBoundingClientRect();
      if(!rect||rect.bottom<bound.top+12||rect.top>bound.bottom-12)return;
      // Float in the page margin, never above image pixels or captions.
      // Narrow desks retain the inspector's full-size group action.
      const room=bound.right-sheet.right-16;
      if(room<55)return;
      tools.classList.toggle('compact',room<128);
      tools.hidden=false;
      const top=Math.min(bound.bottom-tools.offsetHeight-6,Math.max(bound.top+5,rect.top+(rect.height-tools.offsetHeight)/2));
      Object.assign(tools.style,{top:top+'px',left:sheet.right+16+Math.min(14,(room-tools.offsetWidth)/2)+'px'});
    });
  }
  on('arrangeHere',()=>$('psArrangePhotos').click());
  on('orderHere',()=>{
    $('psArrangePhotos').click();
    document.querySelector('.ps-photo-order button:enabled')?.focus();
  });
  on('keepComponent',()=>$('myParts').click());
  function filter(){
    const q=$('insertSearch').value.trim().toLowerCase();
    let any=false;
    const results=$('matchingParts');
    results.replaceChildren();
    const add=(name,category,action)=>{
      if(!(name+' '+category).toLowerCase().includes(q))return;
      const btn=document.createElement('button');
      btn.innerHTML=icon('LayoutTemplate')+e(name);
      btn.title=name;btn.dataset.tags=category;btn.onclick=action;
      btn.setAttribute('aria-haspopup','dialog');results.append(btn);
    };
    if(q){
      for(const spec of papersailLayouts.all){
        if(spec.id!=='event')add(spec.name,spec.group,()=>papersailComponents.edit(spec.id));
      }
      const {stable,manual}=window.papersailEffects;
      for(const id of [...stable,...manual]){
        if(id!=='magazine')add(labEffects[id][0],'图片 组图 互动',()=>openPictureEditor(null,id));
      }
    }
    for(const section of $$('#insertPane .insert-set')){
      let visible=false;
      for(const button of section.querySelectorAll('button')){
        const words=button.textContent+' '+(button.title||'')+' '+(button.dataset.tags||'');
        button.hidden=!!q&&!words.toLowerCase().includes(q)&&!section.querySelector('h3').textContent.includes(q);
        if(!button.hidden)visible=true;
      }
      section.hidden=!visible;any||=visible;
    }
    $('noComponent').hidden=any;
  }
  function savedParts(){
    const container=$('savedParts');
    try{
      const list=paperParts.list();
      container.replaceChildren(...list.map(item=>{
        const button=document.createElement('button');
        button.innerHTML=icon('LayoutTemplate')+'<span>'+e(item.name)+'</span>';
        button.title=item.name;button.dataset.tags=item.category||'';
        button.onclick=()=>{try{paperParts.quick(item);}catch(error){toast(error.message);}};
        return button;
      }));
    }catch{container.textContent='读取组件失败，请重新打开。';}
    filter();
  }
  $('insertSearch').oninput=filter;
  $('insertSearch').onkeydown=ev=>{
    if(ev.isComposing)return;
    if(ev.key==='Escape'){$('insertSearch').value='';filter();ev.stopPropagation();}
    if(ev.key==='Enter')document.querySelector('#insertPane .insert-set:not([hidden]) button:not([hidden])')?.click();
  };
  on('leftTabs',savedParts);
  modal.addEventListener('close',()=>{if(draft)savedParts();});
  for(const type of ['pointerover','focusin','focusout','pointerleave']){
    $('insertPane').addEventListener(type,ev=>{
      showLine=!['focusout','pointerleave'].includes(type)&&!!ev.target.closest('[data-insert],#savedParts button,#matchingParts button,#insertFromShelf,#labEntry,#htmlImport');
      place();
    });
  }
  function photoText(assets,target){
    const id=Object.keys(assets)[0],serial=editSerial;
    dialog('左图右文','<div class="photo-text"><img alt="本次选图"><textarea class="input" rows="5" id="alongText" placeholder="在图片右边写几句话" aria-label="右侧文字"></textarea></div><p id="alongError" role="status"></p>',
      '<button id="alongApply" class="primary">'+(current().album?'在下方插入':'插入图文')+'</button>');
    document.querySelector('.photo-text img').src=assetPreview(assets[id]);
    $('alongText').focus();
    on('alongApply',()=>{
      try{
        target();
        if(serial!==editSerial)throw Error('稿件已变化，请重新选择插入位置。');
        const text=$('alongText').value.trim();
        if(!text)throw Error('请填写右侧文字。');
        modal.close();
        mutate(()=>{Object.assign(draft.assets,assets);placeBlocks([{...block('profile',text,id),photoLeft:true}]);});
        jump(selected);
      }catch(error){$('alongError').textContent=error.message;}
    });
  }
  return {remember,restore,panels,release,inspect,photoText};
})();
