// Continuous range shared by the human tools and the local AI bridge.
// Paint lives outside the ProseMirror tree so selection cannot edit the article.
window.paperSelection=(()=>{
  'use strict';
  const toggle=$('selectBlocks'),tools=$('rangeTools'),panel=$('contextStyle');
  const highlight=document.createElement('style');
  document.head.append(highlight);
  let range=null,signature='';
  function ids(){
    if(!range||!draft||draft.id!==range.doc||!range.items.length)return null;
    const n=draft.blocks.findIndex(b=>b.id===range.items[0]);
    return n>=0&&range.items.every((id,i)=>draft.blocks[n+i]?.id===id)?[...range.items]:null;
  }
  function paint(){
    if(!range)return;
    const chosen=ids();
    if(range.doc!==draft?.id||range.items.length&&!chosen){clear();return;}
    const list=chosen||[];
    const photos=list.length>1&&list.every(id=>draft.blocks.some(b=>b.id===id&&b.type==='image'&&b.asset));
    if(list.length>1)choices(draft.blocks.filter(b=>list.includes(b.id)),true);
    $('rangeLabel').textContent=list.length===0?'点选起点和终点':list.length===1?'再选终点':photos?list.length+' 张照片':'已选 '+list.length+' 项';
    $('rangeApply').textContent=photos?'组图试排':'组合排版';
    $('rangeApply').disabled=list.length<2;
    $('rangeSave').disabled=!list.length||list.length>12;
    $('rangeSave').title=list.length>12?'最多保存连续 12 项':'保存为我的组件';
    const css=list.map(id=>'[data-id="'+CSS.escape(id)+'"]').join(',');
    highlight.textContent=css?`#outline .entry:is(${css}){background:#ddf1ea;color:#105c50}
      #article .block:is(${css}){outline:1px solid #26847377;outline-offset:2px;border-radius:4px;background:#def1ec80}
      #article .block:is(${css})::before{content:"";position:absolute;left:-10px;top:1px;bottom:1px;width:3px;background:var(--green);border-radius:2px}`:'';
  }
  function clear(){
    scheduleBrush();
    range=null;tools.hidden=true;highlight.textContent='';
    toggle.setAttribute('aria-pressed','false');
    if(draft&&!shelf.visible())context(current());else choices([]);
  }
  function start(from,to){
    scheduleBrush();
    const a=draft.blocks.findIndex(b=>b.id===from),z=draft.blocks.findIndex(b=>b.id===to);
    const picked=a<0||z<0?[]:draft.blocks.slice(Math.min(a,z),Math.max(a,z)+1);
    range={doc:draft.id,anchor:from,end:to,items:picked.map(b=>b.id)};
    tools.hidden=false;toggle.setAttribute('aria-pressed','true');
    if(picked.length)selectBlock(to);
    paint();
  }
  tools.innerHTML=`<strong id="rangeLabel" role="status"></strong><button id="rangeApply"></button>
    <button id="rangeSave">存为组件</button><button id="rangeDone" title="退出多选 (Esc)" aria-label="退出多选">${icon('X')}</button>`;
  on('rangeDone',clear);
  on('rangeApply',()=>{
    const list=ids();if(!list)return;
    const group=draft.blocks.filter(b=>list.includes(b.id));
    if(group.every(b=>b.type==='image'&&b.asset))paperParts.arrange(group.map(b=>b.asset),group[0].id);
    else paperTransform.open();
  });
  on('rangeSave',()=>{const list=ids();if(list)paperParts.open(list);});
  toggle.onclick=()=>{if(range)clear();else start();};
  for(const type of ['pointerdown','mousedown','click']){
    document.addEventListener(type,event=>{
      if(!draft||shelf.visible()||$('psComparison')||event.button!==0||document.querySelector('dialog[open]'))return;
      const node=event.target.closest('#article .block[data-id],#outline .entry[data-id]');
      if(!node){
        if(range&&type==='pointerdown'&&event.target.closest('#headline,.tools button:not(#selectBlocks),#append,#drafts,#focusMode'))clear();
        return;
      }
      if(!range&&(!event.shiftKey||event.target.closest('.edit,[contenteditable=true]:not(#article)')))return;
      event.preventDefault();event.stopImmediatePropagation();
      if(type!=='click')return;
      const id=node.dataset.id;
      start(range?range.anchor||id:selected,id);
      if(node.closest('#outline'))part(id)?.scrollIntoView({block:'nearest'});
    },true);
  }
  document.addEventListener('keydown',event=>{
    if(!range||document.querySelector('dialog[open],#psComparison'))return;
    if(event.key==='Escape'){event.preventDefault();clear();}
    else if(event.shiftKey&&['ArrowUp','ArrowDown'].includes(event.key)&&!event.target.matches('input,textarea,select')){
      event.preventDefault();
      const next=draft.blocks[position()+(event.key==='ArrowUp'?-1:1)];
      if(next){start(range.anchor||selected,next.id);part(next.id)?.scrollIntoView({block:'nearest'});}
    }
  },true);
  const key='papersail.style.favorites.1',core=papersailCore.design;
  const recipes={
    p:[['常规',{rule:'plain',face:'sans',tracking:0}],['书页',{rule:'plain',face:'song',tracking:1}],['摘录',{rule:'tint',face:'sans',tracking:0}]],
    h2:[['侧线',{rule:'side',size:21,tracking:1}],['刊头',{rule:'framed',face:'song',size:22,tracking:3}],['下划线',{rule:'bar',size:24,tracking:0}]],
    h3:[['素净',{rule:'plain',tracking:1}],['色块',{rule:'tint',tracking:0}],['侧线',{rule:'side',tracking:1}]],
    quote:[['竖线',{rule:'side',tracking:0}],['摘录',{rule:'tint',tracking:1}],['题记',{rule:'framed',face:'song',tracking:2}]],
    image:[['直角',{width:100,radius:0}],['圆角',{width:100,radius:12}],['留白',{width:84,radius:2}]]
  };
  function favorites(){
    try{
      const rows=JSON.parse(localStorage.getItem(key)||'[]');
      return rows.slice(0,60).map(r=>({kind:r.kind,name:String(r.name).slice(0,16),style:core.paint(r.style)}));
    }catch{return [];}
  }
  function save(rows){
    try{localStorage.setItem(key,JSON.stringify(rows));signature='';sync(current());return true;}
    catch{toast('没有足够空间保存样式');return false;}
  }
  const nouns={p:'正文',quote:'引文',h2:'章节标题',h3:'小标题',image:'图片'};
  function sync(b){
    scheduleBrush();
    stopPreview();
    paint();
    if((ids()?.length||0)<2)context(b);
    if(!b||!recipes[b.type]||photoSlot(b)){panel.hidden=true;signature='';return;}
    const kind=b.type, data=JSON.stringify([draft.id,b.id,kind,draft.style,b.decoration,b.custom,b.album]);
    if(signature===data&&!panel.hidden)return;
    signature=data;
    const image=kind==='image',saved=favorites().filter(r=>r.kind===kind);
    const choices=recipes[kind];
    const d={...draft.style.classes?.[kind],...(kind==='p'?paragraphPaint(b.custom):{}),...b.decoration};
    const preview=([name,style],i)=>{
      const rule=style.rule||'photo';
      const selected=Object.keys(style).every(k=>d[k]===style[k]);
      return `<button data-recipe="${i}" aria-pressed="${selected}"><span class="ps-swatch-${rule}" style="--trial-width:${style.width||100}%;--trial-radius:${(style.radius||0)/3}px">${image?icon('ImagePlus'):'Aa'}</span>${name}</button>`;
    };
    panel.hidden=false;
    panel.style.setProperty('--ps-tone',draft.style.color);
    const rgb=draft.style.color.slice(1).match(/../g);
    const lum=rgb.reduce((sum,c,i)=>{const x=parseInt(c,16)/255;return sum+(x<=0.04045?x/12.92:((x+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];},0);
    panel.style.setProperty('--ps-ink',lum>.142?'#254640':draft.style.color);
    panel.innerHTML=`${isHeading(b)?'':'<div class="ps-swatch-row">'+choices.map(preview).join('')+'</div>'}
      <div class="ps-personal">${saved.length?'<select aria-label="我的'+nouns[kind]+'样式"><option value="">我的样式</option>'+saved.map((r,i)=>'<option value="'+i+'">'+e(r.name)+'</option>').join('')+'</select>':'<span>仅应用于当前'+nouns[kind]+'</span>'}
      <button id="keepRecipe">${saved.length?'管理样式':'收藏样式'}</button></div>`;
    function apply(style,replace){
      if(current()?.id!==b.id||current().type!==kind)return;
      const next=core.paint(replace?style:{...current().decoration,...style});
      paperStudio.adjust(b.id,next,true);
    }
    for(const btn of panel.querySelectorAll('[data-recipe]')){
      const [name,style]=choices[+btn.dataset.recipe];
      btn.title='预览'+name+'，点击应用';
      btn.onpointerenter=btn.onfocus=()=>showPreview(b,style);
      btn.onpointerleave=btn.onblur=stopPreview;
      btn.onclick=()=>{stopPreview();apply(style);};
    }
    const menu=panel.querySelector('select');
    if(menu)menu.onchange=()=>{if(menu.value!=='')apply(saved[+menu.value].style,true);};
    on('keepRecipe',()=>{
      const paint=core.paint(image?{width:100,radius:0,gap:draft.style.gap,...d}:{
        size:draft.style.size+(kind==='h2'?5:kind==='h3'?2:0),gap:draft.style.gap,face:draft.style.face||'sans',...d});
      dialog('我的'+nouns[kind]+'样式',`<div class="ps-favorites"><label>收藏当前样式<input id="recipeName" class="input" maxlength="16" placeholder="给样式取个名字"></label>
        ${saved.map((r,i)=>'<div><span>'+e(r.name)+'</span><button class="flat danger" data-forget="'+i+'">移除</button></div>').join('')}</div>`,'<button id="addRecipe" class="primary">收藏</button>');
      const field=$('recipeName');
      field.focus();
      on('addRecipe',()=>{
        const name=field.value.trim(),rows=favorites();
        if(!name||saved.some(row=>row.name===name)||rows.length>=60){
          field.setCustomValidity(rows.length>=60?'最多收藏 60 个样式，请先移除旧样式。':name?'名称已使用，请换一个。':'请填写名称。');field.reportValidity();return;
        }
        if(save([{kind,name,style:paint},...rows]))modal.close();
      });
      field.oninput=()=>field.setCustomValidity('');
      for(const btn of modal.querySelectorAll('[data-forget]'))btn.onclick=()=>{
        if(save(favorites().filter(r=>r.kind!==kind||r.name!==saved[+btn.dataset.forget].name)))modal.close();
      };
    });
  }
  const transient=document.createElement('style'),quick=$('quickChoices');
  document.head.append(transient);
  let previewTimer,previewTarget,quickKey='';
  function preserveLine(id,change){
    const node=id&&part(id)?.querySelector('.edit');
    if(!node){change();return;}
    const range=document.createRange();
    range.selectNodeContents(node);
    const first=()=>range.getClientRects()[0]?.top??node.getBoundingClientRect().top;
    const y=first();
    change();
    scroller.scrollTop+=first()-y;
  }
  function stopPreview(){
    clearTimeout(previewTimer);
    if(transient.textContent)preserveLine(previewTarget,()=>{transient.textContent='';});
    previewTarget=undefined;
  }
  // A stylesheet gives an in-place preview without mutating ProseMirror,
  // changing selection, or putting transient styles in exports.
  function showPreview(b,style,delay=110){
    stopPreview();
    previewTimer=setTimeout(()=>{
      if(!draft||b.id!==selected||document.querySelector('dialog[open],#psComparison'))return;
      const wrap=document.createElement('template');
      const probe={...b,decoration:{...b.decoration,...style}};
      wrap.innerHTML=renderBlock(draft,probe,'edit');
      const elem=wrap.content.firstElementChild;
      if(!elem)return;
      const match='#article .block[data-id="'+CSS.escape(b.id)+'"]';
      const props=node=>Array.from(node.style).map(k=>k+':'+node.style.getPropertyValue(k)+'!important;').join('');
      if(b.type==='image')transient.textContent=match+' img{border-radius:'+(style.radius||0)+'px!important;width:'+style.width+'%!important;margin-inline:auto!important;}';
      else {
        const edit=elem.matches('.edit')?elem:elem.querySelector('.edit');
        previewTarget=isHeading(b)&&b.id;
        if(edit)preserveLine(previewTarget,()=>{
          transient.textContent=match+' .edit{background-image:none!important;'+props(edit)+'}';
        });
      }
    },delay);
  }
  // Keep both the brush and its menu outside the editable document. A style
  // preview uses CSS only, so neither the clipboard nor an undo entry sees it.
  const brush=document.createElement('button');
  brush.id='psHeadingBrush';
  brush.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 13 10-10a2.1 2.1 0 0 1 3 3L11 16z"/><path d="M9 16c-3-3-6-1-6 3l-1 3c4-1 10-1 7-6z"/></svg>';
  brush.setAttribute('aria-haspopup','menu');
  brush.setAttribute('aria-expanded','false');
  brush.hidden=true;
  document.body.append(brush);
  const scroller=$('scroll'),sheet=scroller.querySelector('.sheet');
  let picker,brushFrame;
  const isHeading=b=>b?.type==='h2'||b?.type==='h3';
  function placeBrush(){
    const item=draft&&!shelf.visible()&&current();
    const el=isHeading(item)&&part(item.id)?.querySelector('.edit');
    const ctx=el&&papersailWriting.context();
    brush.hidden=true;
    if(!el||range||!ctx?.empty||ctx.composing||papersailWorkspace.composing()||
       document.querySelector('dialog[open],#writingSlash,#psComparison')||document.activeElement===$('headline')||
       document.body.classList.contains('browsing')){
      closePicker();return;
    }
    const rect=el.getBoundingClientRect(),area=scroller.getBoundingClientRect();
    const y=rect.top+Math.min(rect.height,parseFloat(getComputedStyle(el).lineHeight)||rect.height)/2;
    if(!rect.height||y<area.top+10||y>area.bottom-10){closePicker();return;}
    brush.hidden=false;
    const name=nouns[item.type]+'样式';
    brush.title=name+(window.papersail?.windows?' (Alt+F10)':' (⌥ F10)');
    brush.setAttribute('aria-label',name);
    brush.style.left=Math.min(area.right-33,sheet.getBoundingClientRect().right-19)+'px';
    brush.style.top=Math.round(y-14)+'px';
    if(picker&&picker.id!==item.id)closePicker();
  }
  function scheduleBrush(){
    cancelAnimationFrame(brushFrame);
    brushFrame=requestAnimationFrame(placeBrush);
  }
  function closePicker(focus=false){
    if(!picker)return;
    const {menu,id,mark,doc,sideTop}=picker;
    picker=null;
    stopPreview();
    menu.remove();
    if(sideTop!=null)$('design').scrollTop=sideTop;
    brush.setAttribute('aria-expanded','false');
    brush.removeAttribute('aria-controls');
    if(focus&&doc===draft&&id===selected){
      if(mark)papersailWriting.restore(mark,false);
      else papersailWriting.focus(id);
      $('article').focus({preventScroll:true});
    }
    scheduleBrush();
  }
  function openPicker(){
    if(picker){closePicker(true);return;}
    placeBrush();
    if(brush.hidden)return;
    const b=current(),d={...draft.style.classes?.[b.type],...b.decoration};
    const names={plain:'素净',side:'侧线',bookends:'居中短线',bar:'底线',tint:'色块',framed:'上下双线'};
    const defaultRule=b.type==='h2'?({classic:'bar',essay:'framed',event:'side'})[draft.style.theme]:
      draft.style.theme==='essay'?'plain':'tint';
    const rule=d.rule||defaultRule;
    const choices=['plain','side','bookends'];
    const menu=document.createElement('div');
    const title=b.text.replace(/\*\*/g,'').trim()||nouns[b.type];
    menu.id='psHeadingMenu';
    menu.setAttribute('role','menu');
    menu.setAttribute('aria-label',nouns[b.type]+'样式');
    menu.style.setProperty('--heading-tone',d.accent||d.color||draft.style.color);
    menu.style.setProperty('--heading-ink',d.color||draft.style.color);
    const state=picker={id:b.id,serial:editSerial,doc:draft,mark:papersailWriting.bookmark(),menu};
    menu.innerHTML='<strong>'+nouns[b.type]+'样式</strong>'+choices.map((r,i)=>
      '<button role="menuitemradio" aria-label="'+names[r]+'" aria-checked="'+(rule===r)+'" '+
      'data-heading-style="'+r+'" tabindex="'+(i===0?0:-1)+'" title="'+e(names[r]+' · '+title)+'">'+
      '<span>'+e(title)+'</span>'+(rule===r?icon('Check'):'')+'</button>').join('');
    document.body.append(menu);
    brush.setAttribute('aria-controls',menu.id);
    brush.setAttribute('aria-expanded','true');
    const area=scroller.getBoundingClientRect(),anchor=brush.getBoundingClientRect();
    const space=area.right-anchor.right-15;
    const side=document.querySelector('aside.right').getBoundingClientRect();
    const dock=space<165 && side.width>216;
    menu.classList.toggle('ps-docked',dock);
    const room=dock?side.width-24:space<165?Math.min(258,area.width-28):space;
    menu.style.width=(dock?room:Math.min(260,room))+'px';
    menu.classList.toggle('ps-narrow',room<210);
    const inline=!dock&&space>=165;
    const x=dock?side.left+12:inline?anchor.right+10:area.right-menu.offsetWidth-12;
    const y=dock||inline?anchor.top-menu.offsetHeight/2+14:
      anchor.bottom+menu.offsetHeight+12<innerHeight?anchor.bottom+8:anchor.top-menu.offsetHeight-8;
    const top=Math.max(area.top+4,Math.min(y,innerHeight-menu.offsetHeight-9));
    menu.classList.toggle('ps-floating',inline);
    menu.style.left=x+'px';
    menu.style.top=top+'px';
    menu.style.setProperty('--pointer',Math.max(15,Math.min(menu.offsetHeight-15,anchor.top-top+13))+'px');
    // On a small display the chooser takes a real slot in the inspector,
    // without covering a field or changing the document's writing measure.
    if(dock&&!$('design').hidden){
      const design=$('design');
      state.sideTop=design.scrollTop;
      menu.classList.add('ps-inline-picker');
      menu.style.cssText='';
      menu.style.setProperty('--heading-tone',d.accent||d.color||draft.style.color);
      menu.style.setProperty('--heading-ink',d.color||draft.style.color);
      const nearTop=anchor.top<area.top+200;
      (nearTop?$('paintSettings'):$('globalSettings')).before(menu);
      const offset=menu.getBoundingClientRect().top-top;
      design.scrollTop+=offset;
    }
    const items=[...menu.querySelectorAll('button')];
    const active=items.findIndex(x=>x.getAttribute('aria-checked')==='true');
    const fresh=()=>picker===state&&draft===state.doc&&editSerial===state.serial&&selected===b.id&&current()?.type===b.type;
    items.forEach((btn,i)=>{
      const style={rule:choices[i]};
      btn.onpointerenter=()=>{if(fresh()&&i!==active)showPreview(b,style,60);else stopPreview();};
      btn.onpointerleave=stopPreview;
      btn.onclick=()=>{
        if(!fresh()){closePicker();return;}
        closePicker();
        if(i!==active)paperStudio.adjust(b.id,style);
        if(state.mark)papersailWriting.restore(state.mark,false);
        else papersailWriting.focus(b.id);
        $('article').focus({preventScroll:true});
      };
    });
    let index=Math.max(0,active);
    function focus(i){
      index=(i+items.length)%items.length;
      items.forEach((node,k)=>node.tabIndex=index===k?0:-1);
      items[index].focus({preventScroll:true});
    }
    focus(index);
    menu.onkeydown=ev=>{
      if(!fresh()){closePicker();return;}
      const move={ArrowDown:1,ArrowUp:-1,ArrowLeft:-1,ArrowRight:1};
      if(ev.key==='Tab')return closePicker();
      if(!(ev.key in move)&&ev.key!=='Home'&&ev.key!=='End')return;
      ev.preventDefault();ev.stopPropagation();
      focus(ev.key==='Home'?0:ev.key==='End'?items.length-1:index+move[ev.key]);
      if(index===active)stopPreview();
      else showPreview(b,{rule:choices[index]},0);
    };
  }
  brush.onmousedown=event=>event.preventDefault();
  brush.onclick=openPicker;
  document.addEventListener('pointerdown',event=>{
    if(picker&&!picker.menu.contains(event.target)&&!brush.contains(event.target))closePicker();
  },true);
  document.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(picker&&event.key==='Escape'){
      event.stopImmediatePropagation();event.preventDefault();closePicker(true);
    }else if(event.altKey&&event.key==='F10'&&!brush.hidden&&event.target===$('article')){
      event.stopImmediatePropagation();event.preventDefault();openPicker();
    }
  },true);
  window.addEventListener('resize',()=>{closePicker();scheduleBrush();});
  window.addEventListener('blur',()=>closePicker());
  scroller.addEventListener('scroll',scheduleBrush,{passive:true});
  new ResizeObserver(scheduleBrush).observe(scroller);
  new ResizeObserver(scheduleBrush).observe(sheet);
  window.addEventListener('blur',stopPreview);
  document.addEventListener('keydown',stopPreview,true);
  function choices(group,manual=false){
    const many=manual&&group.length>=2;
    $('design').classList.toggle('multiple',many);
    const key=group.length>=2?JSON.stringify([manual,draft?.id,group.map(b=>[b.id,b.type,b.asset,b.album?.effect,b.arrangement?.kind])]):'';
    if(key===quickKey)return;
    quickKey=key;
    if(!key){quick.hidden=true;quick.replaceChildren();return;}
    const photos=group.filter(b=>b.type==='image'&&b.asset);
    const all=photos.length===group.length;
    const mix=photos.length===1&&group.every(b=>b.type==='image'||isText(b)&&!photoSlot(b));
    const textOnly=group.every(b=>isText(b)&&!photoSlot(b));
    const options=all?(photos.length===2?['pair','static']:['magazine','pair','grid']):mix?['portrait','story','photoLeft','photoRight']:textOnly?['timeline','chapters','cards']:[];
    const labels={portrait:'人物名片',story:'图文特写',timeline:'时间轴',chapters:'编号章节',cards:'重点卡片',photoLeft:'图左文右',photoRight:'文左图右'};
    const makeTile=kind=>{
      const img=photos.slice(0,kind==='magazine'?3:kind==='grid'?6:4).map((_,i)=>'<img alt="" data-idx="'+i+'">').join('');
      const bars=all?'':'<span><i></i><i></i><i></i></span>';
      return '<button data-suggest="'+kind+'"><span class="ps-composition">'+img+bars+'</span>'+(labels[kind]||paperPhotoLayout.title(kind))+'</button>';
    };
    quick.hidden=false;
    quick.innerHTML='<h3>'+(all?'组图试排':mix?'图文试排':'组合排版')+'</h3><div class="ps-compositions">'+options.map(makeTile).join('')+'</div>'+
      '<p>'+(options.length?'点击查看实际效果，确认后应用。':'可以把所选内容存为组件。排版时，请选相邻照片、连续文字或一张图和文字。')+'</p>';
    for(const img of quick.querySelectorAll('img'))img.src=assetPreview(draft.assets[photos[+img.dataset.idx].asset]);
    for(const btn of quick.querySelectorAll('button'))btn.onclick=()=>{
      if(!draft||shelf.visible()||quickKey!==key)return;
      const kind=btn.dataset.suggest;
      if(all)paperParts.arrange(photos.map(b=>b.asset),group[0].id,kind);
      else paperTransform.open(kind);
    };
    if(manual&&window.papersail?.connections){
      const ask=document.createElement('button');
      ask.className='flat';ask.id='askForDesign';
      ask.innerHTML=icon('Sparkles')+'复制 AI 试排指令';
      ask.onclick=async()=>{
        const latest=ids();
        if(latest?.length!==group.length||!group.every((b,i)=>b.id===latest[i]))return toast('选区有变动，请重新选择。');
        const prompt='请用 '+papersailCore.connector+' 的 get_selection 读取我在纸帆里选中的'+group.length+(all?'张照片':'项内容')+'，根据实际素材和支持的操作，通过 propose_layouts 提供三种排版建议。只调整选区，保留文字、原图、图注和裁切。若选区不匹配请停下。由我在纸帆里选择应用。';
        try{await navigator.clipboard.writeText(prompt);toast('已复制，发给已连接的 AI 即可。请保留当前选区。');}
        catch{toast('无法复制，请检查剪贴板权限。');}
      };
      quick.append(ask);
    }
    if(!$('design').hidden)$('design').scrollTop=0;
  }
  function pictures(assets,first){
    if(range||!draft)return;
    const start=draft.blocks.findIndex(b=>b.id===first);
    const group=draft.blocks.slice(start,start+assets.length);
    if(group.length===assets.length&&group.every((b,i)=>b.type==='image'&&b.asset===assets[i]))choices(group);
  }
  function context(b){
    const group=b?.type==='image'&&paperPhotoLayout.run(draft,b);
    choices(group?draft.blocks.slice(group.start,group.end+1):[]);
  }
  return {clear,ids,paint,sync,pictures,scheduleBrush,closePicker};
})();
