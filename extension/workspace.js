// Inspect the selected block without moving the insertion point or changing the article.
window.papersailWorkspace=(()=>{
  let local=false, signature='', lastDoc, lastObject, inspecting=false;
  const canAdjust=b=>b?.type==='p' && !photoSlot(b);
  const style=()=>{
    const s={...draft.style,...draft.style.classes?.p};
    return local?{...s,...current().custom,...current().decoration}:s;
  };
  function settings() {
    if (!draft) return;
    const b=current();
    if (!canAdjust(b)) local=false;
    const s=style();
    $('localScope').disabled=!canAdjust(b);
    $('localScope').textContent=canAdjust(b)&&(b.custom||b.decoration)?'本段 · 已调整':'本段';
    $('localScope').title=canAdjust(b)?'只修改当前正文段落':'选中正文段落后可单独设置';
    $('fullScope').setAttribute('aria-pressed',!local);
    $('localScope').setAttribute('aria-pressed',local);
    $('fontRow').hidden=local;
    $('fontFace').value=s.face || (s.theme==='essay'?'song':'sans');
    $('settingLabel').textContent=local?'本段设置':'正文设置';
    $('reset').title=local?'恢复继承全文设置':'还原全文默认版式';
    $('indent').checked=s.indent;
    $('typography').innerHTML=Object.entries(ranges).filter(([key])=>!local||key!=='inset')
      .map(([key,[label,min,max,step,unit]])=>{
        const control=(amount,symbol,disabled)=>`<button data-step="${amount}" data-key="${key}" title="${amount>0?'增大':'减小'}${label}" ${disabled?'disabled':''}>${icon(symbol)}</button>`;
        return `<div class="row"><span>${label}</span><div class="stepper">${control(-step,'Minus',s[key]<=min)}<output>${s[key]}${unit?' '+unit:''}</output>${control(step,'Plus',s[key]>=max)}</div></div>`;
      }).join('');
  }
  function selectedBlock(b,mark=false) {
    const asset=draft.assets[b.asset];
    if (lastDoc!==draft.id) inspecting=false;
    if (mark || b?.asset) inspecting=true;
    const object=inspecting && ['image','profile','interactive','html'].includes(b.type);
    const objectChanged=lastDoc!==draft.id || lastObject!==b.id;
    const nextSignature=JSON.stringify([draft.id,b.id,b.type,b.asset,b.frame,b.cropSettings,b.album,b.album&&position(),b.album&&draft.blocks.length,papersailLayouts.source(b)?.preset,!!photoSlot(b),b.effect,b.pictures,b.custom,object]);
    const refresh=signature!==nextSignature;
    if (lastDoc!==draft.id) local=false;
    lastDoc=draft.id;
    lastObject=b.id;
    if (refresh) {
      signature=nextSignature;
      $('objectSettings').hidden=!object;
      if (object) {
        const layout=papersailLayouts.source(b);
        $('objectTitle').textContent=layout?papersailLayouts.find(layout.preset).name:{image:'图片',profile:'人物卡',interactive:'图文组件',html:'HTML 版式'}[b.type];
        const media=asset || draft.assets[b.pictures?.[0]];
        $('objectPreview').innerHTML=media?`<img alt="" src="${assetPreview(media)}"><span>${e(asset?media.name:((labEffects[b.effect]?.[0]||'HTML')+' · '+b.pictures.length+' 张图'))}</span>`:'';
        $('frameRow').hidden=b.type!=='image' || asset?.dataUrl.startsWith('data:image/gif');
        $('picFrame').value=b.frame||'full';
        $('photoActions').hidden=!asset;
        $('cropPhoto').hidden=$('frameRow').hidden;
        $('restoreOriginal').hidden=$('frameRow').hidden||!b.frame;
        if(b.type==='profile'&&b.photoLeft)$('objectTitle').textContent='左图右文';
        $('captionField').hidden=!asset;
        $('captionField').querySelector('span').textContent=b.type==='profile'?(b.photoLeft?'右侧文字':'人物介绍'):'图注';
        $('editObject').hidden=!!asset;
        $('editObject').textContent=layout||b.type==='interactive'?'编辑组件':'修改 HTML';
      }
      if (objectChanged && !$('design').hidden) $('design').scrollTop=0;
      settings();
    }
    if (asset && $('caption').value!==b.text) $('caption').value=b.text;
    const align=b.center?'AlignCenter':b.right?'AlignRight':'AlignLeft';
    if ($('align').dataset.iconName!==align) {
      $('align').dataset.iconName=align;
      $('align').innerHTML=icon(align);
    }
  }
  function patch(values) {
    if (!local) return window.paperStudio?.bodyStyle ? paperStudio.bodyStyle(values) : changeStyle(values);
    if (!canAdjust(current())) return;
    const mark=papersailWriting.bookmark();
    mutate(()=>{
      const b=current();
      if (values){
        b.custom={...b.custom,...values};
        if(b.decoration){
          b.decoration={...b.decoration};
          for(const k of Object.keys(values))delete b.decoration[k];
          if(!Object.keys(b.decoration).length)delete b.decoration;
        }
      }else{delete b.custom;delete b.decoration;}
    });
    papersailWriting.restore(mark);
  }
  on('localScope',()=>{local=canAdjust(current());settings()});
  on('fullScope',()=>{local=false;settings()});
  on('reset',()=>local?patch(null):changeStyle({...defaults,face:'sans',classes:{}}));
  $('indent').onchange=()=>patch({indent:$('indent').checked});
  $('fontFace').onchange=()=>patch({face:$('fontFace').value});
  on('typography',event=>{
    const button=event.target.closest('[data-step]');
    if (!button) return;
    const {step,key}=button.dataset;
    const [,min,max]=ranges[key];
    patch({[key]:Math.min(max,Math.max(min,+(style()[key]+Number(step)).toFixed(2)))});
  });
  bindDraftField('caption',(text,position,composed)=>{
    const b=current();
    if (!b.asset || b.text===text) return;
    checkpoint(composed?'':'caption-'+b.id,position);
    b.text=text;
    delete b.rich;
    changed(); drawArticle();
  });
  function dateCard() {
    papersailComponents.edit('event');
  }
  async function reframeCurrent(frame){
    const b=current();
    if (!b || b.type!=='image') return;
    const sourceId=b.originalAsset||b.asset,original=draft.assets[sourceId];
    const target=imageTarget('replace');
    if(frame==='full'){
      if(!b.frame)return;
      mutate(()=>{
        b.asset=sourceId;
        delete b.frame;delete b.originalAsset;delete b.cropSettings;
      });
      return;
    }
    try{
      const crop=await paperPhotoCrop.bodyCrop(original,frame,b.cropSettings,{check:target});
      if(!crop)return;
      const block=target();
      if(block.frame===frame&&['x','y','zoom'].every(key=>block.cropSettings?.[key]===crop.settings[key]))return;
      mutate(()=>paperPhotoCrop.installCrop(block,sourceId,frame,crop));
    }catch(error){toast(error.message)}
    finally{$('picFrame').value=draft&&current()?.frame||'full'}
  }
  $('picFrame').onchange=()=>reframeCurrent($('picFrame').value);
  on('cropPhoto',()=>reframeCurrent(current()?.frame||'square'));
  on('restoreOriginal',()=>reframeCurrent('full'));
  on('editObject',()=>{
    const b=current();
    if (b.type==='html'||b.type==='interactive') openLab(b);
  });
  on('insertPane',event=>{
    const type=event.target.closest('[data-insert]')?.dataset.insert;
    if (!type) return;
    document.querySelector('.left').classList.remove('open');
    if (type==='date') return dateCard();
    if(type==='profile')return papersailComponents.edit('profile');
    if(type==='pair'||type==='photoText')return pickImages(type);
    if (type==='image') return pickImages('insert');
    if (type==='interactive') return openLab();
    if (type==='html') return openHtmlImport();
    insert([block(type)]);
  });
  for (const side of ['left','right']) {
    const button=$('toggle'+side[0].toUpperCase()+side.slice(1));
    const compact=matchMedia(side==='left'?'(max-width:1080px)':'(max-width:785px)');
    const panel=document.querySelector('aside.'+side);
    button.onclick=()=>{
      if (compact.matches) panel.classList.toggle('open');
      else {
        const hidden=document.body.classList.toggle('hide-'+side);
        try{localStorage.setItem('papersail:hide-'+side,hidden?'1':'0')}catch{}
      }
      window.paperDesk?.panels();
    };
    compact.addEventListener('change',()=>panel.classList.remove('open'));
  }
  function focusMode() {
    const active=document.body.classList.toggle('is-writing');
    const button=$('focusMode');
    button.setAttribute('aria-pressed',active);
    button.setAttribute('aria-label',active?'退出专注写作':'专注写作');
    button.title=active?'退出专注写作（Esc）':'专注写作';
    button.innerHTML=icon(active?'Minimize':'Scan')+'<span>'+(active?'退出专注':'专注')+'</span>';
    for (const panel of $$('aside.open')) panel.classList.remove('open');
  }
  $('focusMode').onmousedown=event=>event.preventDefault();
  on('focusMode',focusMode);
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !event.isComposing && !event.defaultPrevented &&
      !document.querySelector('dialog[open]') && document.body.classList.contains('is-writing')) focusMode();
  });
  if (draft) selectedBlock(current());
  let composing=false;
  const desk=document.querySelector('.workspace');
  desk.addEventListener('compositionstart',()=>{composing=true},true);
  desk.addEventListener('compositionend',()=>{composing=false},true);
  function release() {
    window.paperDesk?.release();
    window.paperStudio?.release();
    papersailWriting.release();
    signature='';lastDoc=lastObject=undefined;local=inspecting=false;
    for (const id of ['outline','gallery','objectPreview','coverSlots','headline','draftName','stats']) {
      $(id).replaceChildren();
    }
    $('draftName').removeAttribute('title');
    $('digest').value='';
    $('objectSettings').hidden=true;
  }
  return {selected:selectedBlock,settings,dateCard,release,composing:()=>composing};
})();
