// One revision, multiple views. Trials never enter history until the editor applies one.
window.paperStudio=(()=>{
  'use strict';
  const core=papersailCore.design;
  const labels={p:'正文',h2:'章节标题',h3:'小标题',quote:'引文',image:'图片'};
  let pending,album,inspected='',lastDoc;


  const idle=()=>!!draft && !shelf.visible() && !dirty && !switching && !storageError &&
    editSerial===committedSerial && !papersailWorkspace.composing();
  const matches=req=>idle() && req.id===draft.id && req.revision===draft.revision;
  function selection(){
    if(!draft||shelf.visible())return {blockIds:[]};
    const range=window.paperSelection?.ids();
    if(range?.length)return {blockIds:range,text:''};
    const ctx=papersailWriting.context?.();
    return ctx?.articleId===draft.id && ctx.blockIds?.includes(selected)
      ? {blockIds:[...ctx.blockIds],text:ctx.text||''}
      : {blockIds:current()?[selected]:[]};
  }
  function invalidate(){
    if(!pending)return;
    const id=pending.proposalId;
    pending=null;
    $('layoutNotice').hidden=true;
    window.paperLayoutProposals?.dismiss(id);
  }
  function propose(req){
    if(!matches(req)||pending||trial||req.variants.length<1||req.variants.length>3)return false;
    pending=req;
    $('layoutNotice').innerHTML=icon('Sparkles')+'查看 AI 试排 · '+req.variants.length+' 版 '+icon('ChevronRight');
    $('layoutNotice').hidden=false;
    return true;
  }
  function revisionOk(source,serial){
    return source===draft && !switching && editSerial===serial && !storageError && !shelf.visible();
  }
  // The portable format is visual data only. Validate it through the common style
  // allowlist, never through an editor snapshot or user-supplied HTML.
  const styleKey='papersail.style.library.1', styleFormat='papersail.style/1';
  function validatedLook(value){
    if(typeof value?.format==='string'&&value.format.startsWith('papersail.style/')&&value.format!==styleFormat)
      throw Error('当前仅支持第 1 版版式文件。请使用兼容版本重新导出。');
    if(value?.format!==styleFormat||Object.keys(value).some(k=>!['format','style','name'].includes(k)))
      throw Error('请选择纸帆导出的 .style.json 版式文件。');
    try{
      const {name,style}=papersailCore.editions.readEdition({
        ...papersailCore.editions.builtins()[0].design,name:value.name,style:value.style
      });
      return {format:styleFormat,name,style};
    }catch(err){throw Error(err.message.replaceAll('样刊','版式'));}
  }
  async function readLook(file){
    if(file.size>8192)throw Error('版式文件应小于 8 KB。请选择 .style.json 文件。');
    let value;
    try{value=JSON.parse(await file.text());}
    catch{throw Error('未能读取版式文件，请检查格式。');}
    return {...validatedLook(value),external:true};
  }
  // The library has no current paper. Let the author audition the file on a
  // disposable practice copy, only bringing visual fields to their own draft.
  function importStyle(){
    if(!shelf.visible()||switching||modal.open)return;
    const picker=document.createElement('input');
    picker.type='file';picker.accept='.json';
    picker.onchange=async()=>{
      const file=picker.files[0];
      if(!file)return;
      try{
        const look=await readLook(file);
        if(!shelf.visible()||switching||modal.open)return;
        $('toast').hidden=true;
        const sample=window.paperLesson();
        await openDraft(sample,{practice:true});
        if(draft===sample&&!dirty&&!sample.revision)compare(null,look,null,true);
      }catch(err){toast(err.message);}
    };
    picker.click();
  }
  function looks(){
    try{
      const all=JSON.parse(localStorage.getItem(styleKey)||'[]');
      if(Array.isArray(all)&&all.length<=60)return all.map(validatedLook);
    }catch{}
    throw Error('无法读取我的版式。已保留本机数据。');
  }
  function styleLibrary(imported){
    if(!imported?.external)imported=null;
    let items;
    try{items=looks()}catch(error){toast(error.message);return;}
    const source=draft,serial=editSerial;
    const win=dialog('我的版式',`<div class="ps-style-save">
        <label for="psLookName">保存${imported?"试排中的":"当前稿的"}全文版式</label>
        <div><input id="psLookName" class="input" maxlength="30" placeholder="版式名称，例如 周末手记">
          <button id="psLookSave" class="primary">保存版式</button></div>
        <p class="hint">保存全局和同类样式。单独调整过的段落、正文、照片和封面留在原稿。</p>
      </div>
      <p role="status" id="psLookStatus" hidden></p>
      <div id="psLookList"></div>
      <input type="file" accept=".json" id="psLookPick" hidden>`,
      `<button id="psLookImport" class="outline">${icon('Import')}导入版式</button><div class="push"></div>
        <button id="psBackToCompare" class="flat">返回试排</button>`,'ps-looks');
    const note=(message,error=false)=>{
      const s=$('psLookStatus');s.hidden=false;s.classList.toggle('problem',error);s.textContent=message;
    };
    function sync(next){
      try{localStorage.setItem(styleKey,JSON.stringify(next));}
      catch{throw Error('本机空间不足，原有版式保留。');}
      items=next;display();
    }
    function add(data){
      const item=validatedLook(data);
      if(items.some(v=>v.name===item.name))throw Error('已有同名版式。请换个名称再试。');
      if(items.length>=60)throw Error('本机已存 60 套版式，请先移除不用的版式。');
      sync([item,...items]);note('已保存「'+item.name+'」。点击试排查看效果。');
      $('psLookName').value='';
    }
    function finish(style){
      if(!revisionOk(source,serial)){modal.close();toast('稿件有变化，请重新试排');return;}
      modal.close();if(style)compare(null,style);
    }
    function display(){
      $('psLookList').innerHTML=items.map(({name,style},i)=>{
        const body=core.bodyMetrics(style);
        return `<div class="ps-look">
        <span class="ps-look-chip" style="color:${style.color};font-family:${style.face==='song'?'Georgia,STSong,serif':'inherit'}">Aa</span>
        <span><strong>${e(name)}</strong><small>${body.size} px　行距 ${body.line}　段距 ${body.gap} px</small></span>
        <button class="outline" data-view-look="${i}">试排</button>
        <button class="flat" data-export-look="${i}" title="导出版式" aria-label="导出 ${e(name)}">${icon('Download')}</button>
        <button class="flat" data-del-look="${i}" title="移除" aria-label="移除 ${e(name)}">${icon('Trash2')}</button></div>`;
      }).join('')||
        '<p class="hint">保存第一套版式，下一篇就能直接试排。</p>';
      for(const b of $$('[data-view-look]'))b.onclick=()=>finish(items[+b.dataset.viewLook]);
      for(const b of $$('[data-export-look]'))b.onclick=()=>{
        const item=items[+b.dataset.exportLook];
        downloadText(item.name+'.style.json',JSON.stringify(item,null,2),'application/json');
      };
      for(const b of $$('[data-del-look]'))b.onclick=()=>{
        if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='确认移除';return;}
        try{sync(items.filter((_,i)=>i!==+b.dataset.delLook));note('已从本机移除，已排好的稿件不受影响。');}
        catch(error){note(error.message,true);}
      };
    }
    if(imported)$('psLookName').value=imported.name;
    on('psLookSave',()=>{
      if(!revisionOk(source,serial))return note('稿件有变化，请重新打开。',true);
      try{add({format:styleFormat,name:$('psLookName').value,style:imported?.style||paperEditions.currentDesign(source).style});}
      catch(error){note(error.message,true);}
    });
    $('psLookName').onkeydown=ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();$('psLookSave').click();}};
    on('psLookImport',()=>{$('psLookPick').value='';$('psLookPick').click();});
    $('psLookPick').onchange=async event=>{
      const file=event.target.files?.[0];if(!file)return;
      try{
        const value=await readLook(file);
        if(win.active())finish(value);
      }catch(err){if(win.active())note(err.message,true);}
    };
    on('psBackToCompare',()=>finish());display();
  }
  async function borrow(){
    const owner=trial;
    const win=dialog('借用其他稿件的版式',
      '<p class="hint">仅取用版式和同类样式，文字、封面与照片都留在原稿。</p>'+
      '<input id="psBorrowSearch" class="input" aria-label="搜索稿件" placeholder="搜索稿件"><div id="psBorrowList" role="status">正在读取本机稿件…</div>');
    const live=()=>win.active()&&owner===trial;
    try{
      const rows=(await library.inventory()).rows.filter(r=>!r.trashedAt&&r.id!==draft?.id);
      if(!live())return;
      const search=$('psBorrowSearch'),list=$('psBorrowList');
      const display=()=>{
        const q=search.value.trim().toLowerCase();
        list.innerHTML=rows.filter(r=>[r.alias,r.title].join(' ').toLowerCase().includes(q)).map(r=>
          '<button data-borrow="'+e(r.id)+'"><span>'+e(r.alias||r.title||'未命名稿件')+'</span><small>试排</small></button>'
        ).join('')||'<p class="hint">'+(q?'没有匹配的稿件':'还没有其他稿件。可以先试试内置版式。')+'</p>';
      };
      search.oninput=display;
      display();search.focus();
      list.onclick=async event=>{
        const pick=event.target.closest('[data-borrow]');
        if(!pick)return;
        try{
          const source=await library.read(pick.dataset.borrow);
          if(!live())return;
          if(!source)throw Error('稿件已移除，请重新选择');
          const style=paperEditions.currentDesign(source).style;
          modal.close();
          owner.add({name:'借用版式',style,external:true});
        }catch(err){if(live())list.textContent=err.message;}
      };
    }catch{if(live())$('psBorrowList').textContent='无法读取稿件，请稍后重试';}
  }
  // The visible paper has two states. The ProseMirror tree stays mounted and
  // untouched until the user explicitly commits. Browsing another passage in
  // the trial never replaces the return position or the selection bookmark.
  let trial;
  const scroller=$('scroll');
  function readPosition(root,preferred){
    const area=scroller.getBoundingClientRect();
    const fallback={y:scroller.scrollTop};
    if(fallback.y<1&&!preferred)return fallback;
    const nodes=[...root.children],locate=n=>n.dataset.id||n.dataset.line;
    const visible=n=>{const r=n.getBoundingClientRect();return r.height&&r.bottom>area.top&&r.top<area.bottom;};
    const node=nodes.find(n=>locate(n)===preferred&&visible(n))||nodes.find(visible);
    return node?{...fallback,id:locate(node),offset:node.getBoundingClientRect().top-area.top}:fallback;
  }
  function position(root,place){
    const at=place.id&&[...root.children].find(n=>n.dataset.id===place.id||n.dataset.line===place.id);
    if(!at)scroller.scrollTop=place.y;
    else scroller.scrollTop+=at.getBoundingClientRect().top-scroller.getBoundingClientRect().top-place.offset;
  }
  function anchor(root,place){
    position(root,place);
    const observer=new ResizeObserver(()=>{if(root.isConnected&&root.offsetHeight)position(root,place);});
    const events=new AbortController();
    const done=()=>{observer.disconnect();events.abort();clearTimeout(timer);};
    const timer=setTimeout(done,2400);
    for(const name of ['wheel','touchstart','pointerdown','keydown'])
      document.addEventListener(name,done,{capture:true,signal:events.signal,once:true});
    observer.observe(root);
    return done;
  }
  const reading=()=>readPosition($('article'),selected);
  const restoreReading=place=>anchor($('article'),place);
  // Apply an AI proposal as a per-ID formatting patch, never a document swap.
  // An explicitly approved photo grouping is the sole structural replacement.
  function applyAI(blocks,proposal,targets){
    const selected=new Set(targets);
    const byId=new Map(blocks.map(b=>[b.id,b]));
    const ordered=proposal.blocks.filter(b=>selected.has(b.id));
    if(ordered.length!==selected.size){
      const start=blocks.findIndex(b=>b.id===targets[0]),item=ordered[0];
      if(ordered.length!==1||item?.type!=='interactive'||start<0||
        !targets.every((id,i)=>blocks[start+i]?.id===id&&blocks[start+i].type==='image'))throw Error('所选图片已变化');
      const result=blocks.slice();
      result.splice(start,targets.length,structuredClone(item));
      return result;
    }
    let i=0;
    return blocks.map(origin=>{
      if(!selected.has(origin.id))return origin;
      const pick=ordered[i++],now=byId.get(pick.id);
      if(!now)throw Error('选区已变化');
      const out={...now};
      for(const k of ['type','decoration','custom','center','right','effect','pictures','layout','html']){
        if(Object.hasOwn(pick,k))out[k]=structuredClone(pick[k]);
        else delete out[k];
      }
      return out;
    });
  }
  // A proposal can change only formatting. Keep a conflicting hand-set value
  // until the author opts in to replacing it, even across the two ways of
  // setting paragraph size/spacing. New, non-conflicting details still apply.
  function protectManual(original,next){
    if(original.type!==next.type)return original;
    const kept={...next};
    for(const kind of ['custom','decoration']){
      const other=kind==='custom'?'decoration':'custom';
      const values={...kept[kind],...original[kind]};
      for(const key in original[other])if(!Object.hasOwn(original[kind]||{},key))delete values[key];
      if(Object.keys(values).length)kept[kind]=values;
      else delete kept[kind];
    }
    return kept;
  }
  // Use the same short passage for every card. Only native text is copied,
  // so embedded HTML, images and interactive controls never enter a button.
  function excerpts(doc,from){
    const start=Math.max(0,doc.blocks.findIndex(b=>b.id===from));
    const text=b=>isText(b)&&!photoSlot(b)&&cleanMediaText(b.text).trim();
    const around=doc.blocks.slice(start).concat(doc.blocks.slice(0,start));
    const title=around.find(b=>['h2','h3'].includes(b.type)&&text(b));
    const paragraph=around.find(b=>b.type==='p'&&text(b))||around.find(b=>b.type==='quote'&&text(b));
    return [title,paragraph].filter(Boolean).map(b=>({...b,text:cleanMediaText(b.text).replace(/\s+/g,' ').trim().slice(0,100),rich:undefined}));
  }
  function compare(req,personal,theme,samplePreview=false){
    if(!draft||shelf.visible()||switching||papersailWorkspace.composing())return;
    if(storageError){toast('请先重试本机保存，再试排版式');return;}
    if(req&&!matches(req)){invalidate();toast('稿件已变化，请重新试排');return;}
    if(trial){if(personal)trial.add(personal);return;}
    const source=draft,serial=editSerial,docId=draft.id,base=draft.style;
    const mark=papersailWriting.bookmark(),origin=reading();
    const originalFocus=document.activeElement;
    const primary=req?.blockIds?.[0]||selected;
    const affected=new Set(req?.blockIds||[]);
    const start=req?source.blocks.findIndex(b=>b.id===primary):-1;
    const photos=start>=0&&affected.size>1&&req.blockIds.every((id,i)=>{
      const b=source.blocks[start+i];
      return b?.id===id&&b.type==='image'&&!b.album&&!b.arrangement;
    });
    const schemes=Object.values(core.schemes).sort((a,b)=>Object.keys(themes).indexOf(a.style.theme)-Object.keys(themes).indexOf(b.style.theme));
    const options=req?req.variants:schemes.slice();
    if(personal&&!req)options.unshift(personal);
    let chosen=Math.max(0,options.findIndex(v=>v.style?.theme===theme));
    let tracked=origin.id;
    let scope='all',keep=true,showOriginal=false,resetScroll=()=>{},loading=false;
    const panel=document.createElement('section'),bar=document.createElement('div'),paper=document.createElement('article');
    panel.id='psComparison';
    panel.setAttribute('aria-label',req?'AI 局部试排':'试排版式');
    bar.id='psCompareBar';
    paper.id='psReading';
    paper.tabIndex=0;
    const blocked=$$('.topbar,.left,.desk .tools,#rightTabs,#design,#covers,#headline,#article,#append,#rangeTools').filter(el=>!el.inert);
    const suspended=['hide-right','is-writing'].filter(name=>document.body.classList.contains(name));
    const sidebar=document.querySelector('.right'),sideTop=$('design').scrollTop;
    const controls=new AbortController(),listen=(node,event,handler,opts={})=>
      node.addEventListener(event,handler,{...opts,signal:controls.signal});
    const isCurrent=()=>trial?.panel===panel;
    const fresh=()=>isCurrent()&&revisionOk(source,serial)&&draft.id===docId&&(!req||(matches(req)&&pending===req));
    const originalRows=new Map(),styles=new Map(),probe=document.createElement('div').style;
    // A manual color can mask the base color declared earlier in the same
    // style. Count the effective declarations rather than the hidden defaults.
    function appearance(doc,b){
      return renderBlock(doc,b,'transfer').replace(/ style="([^"]*)"/g,(_,css)=>{
        if(!styles.has(css)){
          probe.cssText=css;
          styles.set(css,Array.from(probe).sort().map(k=>k+':'+probe.getPropertyValue(k)).join(';'));
        }
        return ' style="'+styles.get(css)+'"';
      });
    }
    const passage=req?[]:excerpts(source,origin.id);
    const drawSamples=()=>{
      if(req)return;
      for(const row of panel.querySelectorAll('.ps-trial')){
        const v=options[+row.dataset.choice],style=core.mergeScheme(base,v.style,scope);
        const sample=row.querySelector('.ps-sample');
        const key=scope+keep;
        if(sample.dataset.key===key)continue;
        sample.dataset.key=key;
        sample.style.setProperty('--tone',style.color);
        const text=scope==='body'&&passage.some(b=>b.type==='p')?passage.filter(b=>b.type==='p'):passage;
        if(!text.length){
          sample.textContent=source.title||v.name;
          sample.classList.add('ps-sample-name');
          return;
        }
        sample.innerHTML=text.map(b=>renderBlock({...source,style},keep?b:core.inherit(b,scope),'read')).join('');
      }
    };
    const choices=()=>{
      $('psVariants').innerHTML=options.map((v,i)=>{
        const box=v.style?'<span aria-hidden="true" class="ps-thumbnail"><span class="ps-sample"></span></span>':'';
        const first=v.blocks?.[start];
        const sub=photos?(first.type==='interactive'?labEffects[first.effect][0]:affected.size+' 张单图'):'';
        return '<div class="ps-trial" data-choice="'+i+'"><button class="ps-variant" title="'+e(v.name)+'">'+
          '<span class="ps-choice-name">'+e(v.name)+'</span>'+box+(sub?'<small>'+e(sub)+'</small>':'')+'</button>'+
          (photos?'<div class="ps-trial-order"></div>':'')+'</div>';
      }).join('');
      for(const entry of panel.querySelectorAll('.ps-trial')){
        const i=+entry.dataset.choice;
        const v=options[i];
        entry.querySelector('button').onclick=()=>{if(!loading){chosen=i;showOriginal=false;render();}};
        if(!photos)continue;
        const sequence=v.imageOrder||v.blocks.slice(start,start+affected.size).map(b=>b.id);
        for(const id of sequence){
          const n=req.blockIds.indexOf(id),img=new Image();
          const asset=source.assets[source.blocks[start+n].asset];
          img.alt='原第 '+(n+1)+' 张';img.title=img.alt+' · '+asset.name;
          img.src=assetPreview(asset);
          entry.querySelector('.ps-trial-order').append(img);
        }
      }
    };
    function add(data){
      if(!fresh()||req)return;
      if(options.length>3)options.splice(0,options.length-3);
      options.unshift(data);
      chosen=0;showOriginal=false;
      choices();render();
      panel.querySelector('.ps-variant').focus({preventScroll:true});
    }
    function stop(restore=true){
      if(!isCurrent())return;
      trial=null;
      controls.abort();resetScroll();
      document.body.classList.remove('ps-comparing');
      if(suspended.length)document.body.classList.add(...suspended);
      blocked.forEach(el=>el.inert=false);
      panel.remove();bar.remove();paper.remove();
      if(req&&pending===req)invalidate();
      $('design').scrollTop=sideTop;
      if(restore&&draft===source&&editSerial===serial){
        if(mark)papersailWriting.restore(mark,true);
        else (originalFocus?.isConnected&&originalFocus!==document.body?originalFocus:$('article')).focus({preventScroll:true});
        restoreReading(origin);
      }
      window.paperContextWriting?.refresh();
    }
    const targets=source.blocks.filter(b=>core.roles.includes(b.type)&&!photoSlot(b));
    const local=new Map();
    if(req)for(const b of targets)if(affected.has(b.id)&&core.exception(b,'all'))local.set(b.id,b);
    const proposalExceptions=req?options.map(v=>{
      const conflicts=new Map();
      for(const next of v.blocks){
        const original=local.get(next.id);
        if(!original)continue;
        if(original.type!==next.type||['custom','decoration'].some(k=>
          Object.entries(original[k]||{}).some(([key,value])=>next[k]?.[key]!==value)))conflicts.set(next.id,original);
      }
      return conflicts;
    }):[];
    function variants(doc){
      if(req){
        const blocks=applyAI(doc.blocks,options[chosen],req.blockIds);
        const exceptions=proposalExceptions[chosen];
        return {...doc,blocks:!keep||!exceptions.size?blocks:blocks.map(b=>
          exceptions.has(b.id)?protectManual(exceptions.get(b.id),b):b)};
      }
      return {...doc,style:core.mergeScheme(doc.style,options[chosen].style,scope),
        blocks:keep?doc.blocks:doc.blocks.map(b=>photoSlot(b)?b:core.inherit(b,scope))};
    }
    // Compare the common renderer without encoding or copying original images.
    // Only text and image presentation is re-evaluated after a scope change.
    function differences(after){
      if(req)return source.blocks.filter((b,i)=>affected.has(b.id)&&JSON.stringify(after.blocks[i])!==JSON.stringify(b)).map(b=>b.id);
      const next=new Map(after.blocks.map(b=>[b.id,b]));
      return targets.filter(b=>{
        if(!core.inScope(b.type,scope))return false;
        if(!originalRows.has(b.id))originalRows.set(b.id,appearance(source,b));
        return appearance(after,next.get(b.id))!==originalRows.get(b.id);
      }).map(b=>b.id);
    }
    function jumpTo(id){
      const target=paper.querySelector('[data-line="'+CSS.escape(id)+'"]');
      if(!target)return;
      resetScroll();
      tracked=id;
      resetScroll=anchor(paper,{id,offset:Math.min(105,scroller.clientHeight*.22),y:0});
      paper.querySelector('.ps-located')?.classList.remove('ps-located');
      target.classList.add('ps-located');
    }
    function render(place){
      if(!fresh()){if(isCurrent())stale();return;}
      const currentPosition=place||(paper.children.length?readPosition(paper,tracked):origin);
      const v=options[chosen],after=variants(source),doc=showOriginal?source:after;
      const changes=differences(after),changedIds=new Set(changes);
      const grouped=photos&&after.blocks[start]?.type==='interactive';
      const locations=grouped?[primary]:changes;
      const exceptions=req?[...proposalExceptions[chosen].values()]:targets.filter(b=>core.exception(b,scope));
      const except=new Set(exceptions.map(b=>b.id));
      drawSamples();
      for(const el of panel.querySelectorAll('.ps-trial')){
        const active=chosen===+el.dataset.choice;
        el.classList.toggle('ps-chosen',active);
        el.querySelector('button').setAttribute('aria-pressed',String(active));
      }
      $('psCurrentView').textContent=showOriginal?'原稿':'试排中';
      $('psCompareTitle').textContent=v.name;
      $('psOriginal').textContent=showOriginal?'看试排':'看原稿';
      $('psOriginal').setAttribute('aria-pressed',String(showOriginal));
      paper.setAttribute('aria-label',showOriginal?'原稿':v.name+'试排');
      const summary=$('psDifference');
      summary.textContent=grouped?'查看组图 · '+affected.size+' 张':changes.length?'查看 '+changes.length+' 处变化':'当前范围无变化';
      summary.disabled=!changes.length;
      let at=0;
      summary.onclick=()=>{
        const i=at++%locations.length;
        jumpTo(locations[i]);if(!grouped)summary.textContent='下一处变化 · '+(i+1)+' / '+locations.length;
      };
      if(!req)$('psLookKeep').hidden=!v.external;
      const exc=$('psExceptions');
      exc.hidden=!exceptions.length;
      $('psKeepLine').hidden=!exceptions.length;
      $('psKeepLabel').textContent='保留手调 · '+exceptions.length+' 处';
      exc.textContent='定位手调';
      let n=0;
      exc.onclick=()=>{
        if(!exceptions.length)return;
        const i=n++%exceptions.length;
        jumpTo(exceptions[i].id);exc.textContent='手调 '+(i+1)+' / '+exceptions.length;
      };
      $('psApply').disabled=showOriginal||(req?!changes.length:!samplePreview&&JSON.stringify(base)===JSON.stringify(after.style)&&(!exceptions.length||keep));
      $('psApply').textContent=samplePreview?'换成我的文稿':req?'应用到选区':({all:'应用到整篇',headings:'仅应用到标题',body:'仅应用到正文',palette:'仅应用配色'})[scope];
      resetScroll();
      const existing=new Map([...paper.children].map(n=>[n.dataset.line,n]));
      // Keep an existing row where possible. Ordinary image nodes keep their
      // decoded data across switches, while changed widths/radii still redraw.
      const pictures=new Map(doc.blocks.filter(b=>b.asset).map(b=>[b.id,doc.assets[b.asset]]));
      const entries=doc.blocks.map(b=>{
        const old=existing.get(b.id);
        const unchanged=old&&!req&&!changedIds.has(b.id)&&!old.dataset.changed&&!b.album&&!b.arrangement&&!b.role&&
          !['profile','html','interactive'].includes(b.type);
        const row=unchanged?old:document.createElement('div');
        if(!unchanged){
          row.dataset.line=b.id;
          const simple=b.type==='image'&&!b.arrangement&&!b.album;
          row.innerHTML=articleBlock(doc,b,simple?'trial':'read');
          for(let img of row.querySelectorAll('img[data-papersail-id]')){
            const asset=pictures.get(img.dataset.papersailId);
            if(simple){
              const reusable=old?.querySelector('img[data-papersail-id]');
              if(reusable?.dataset.papersailId===b.id){
                reusable.style.cssText=img.style.cssText;
                img.replaceWith(reusable);img=reusable;
              }else img.src=asset.dataUrl;
            }
            if(asset?.width>0&&asset?.height>0)img.style.aspectRatio='auto '+asset.width+' / '+asset.height;
          }
        }
        row.className='ps-compare-block'+(req&&affected.has(b.id)?' ps-affected':'')+
          (except.has(b.id)?' ps-exception':'');
        if(!showOriginal&&changedIds.has(b.id))row.dataset.changed='1';else delete row.dataset.changed;
        return row;
      });
      entries.forEach((row,i)=>{if(paper.children[i]!==row)paper.insertBefore(row,paper.children[i]||null);});
      while(paper.childElementCount>entries.length)paper.lastElementChild.remove();
      resetScroll=anchor(paper,currentPosition);
    }
    function stale(){
      if(!isCurrent())return;
      stop(false);
      if(draft?.id===docId)position($('article'),origin);
      toast('稿件已变化，请核对最新内容后重新试排');
    }
    function cancel(){
      if(!samplePreview)return stop();
      if(!fresh())return stale();
      stop(false);shelf.home();
    }
    async function apply(){
      if(loading||showOriginal)return;
      if(!fresh())return stale();
      loading=true;
      panel.inert=true;
      $('psApply').disabled=true;
      try{
        await save();
        if(!fresh())return stale();
        if(source.revision){
          const revision=source.revision;
          const row=(await library.inventory()).rows.find(r=>r.id===docId);
          if(!fresh()||row?.revision!==revision||row?.trashedAt||source.revision!==revision)return stale();
        }
        // Recalculate against the verified current document. No trial snapshot
        // (including a stale selection or cached image) can overwrite new text.
        if(samplePreview){
          const blank=createDraft({style:core.mergeScheme(defaults,options[chosen].style,scope)});
          stop(false);
          await openDraft(blank);
          if(draft===blank&&!hasMaterial(blank)&&!shelf.visible())manuscriptDialog(false);
          return;
        }
        const next=variants(draft);
        const name=options[chosen].name;
        stop(false);
        mutate(()=>{
          if(!req)draft.style=next.style;
          if(req||!keep)draft.blocks=next.blocks;
          if(photos)selected=draft.blocks[start].id;
        },origin);
        if(photos)window.paperSelection?.clear();
        // Redraw replaced the old DOM. Focus through ProseMirror so the
        // browser cannot reinterpret that detached selection as end-of-text.
        if(!photos&&mark)papersailWriting.restore(mark,true);
        else $('article').focus({preventScroll:true});
        restoreReading(photos&&!next.blocks.some(b=>b.id===origin.id)?{...origin,id:selected}:origin);
        toast('已应用「'+name+'」，可撤销');
      }catch(error){
        if(isCurrent()){loading=false;panel.inert=false;$('psApply').disabled=false;toast('未能核对稿件，请稍后重试');}
        else throw error;
      }
    }

    window.paperContextWriting?.close();
    window.paperSelection?.closePicker();
    panel.innerHTML='<h2>'+(req?'AI 局部试排':samplePreview?'用示例试排':'全文版式')+'</h2>'+
      '<div id="psVariants" class="'+(req?'ps-ai':'ps-schemes')+'"></div>'+
      (req?'':'<div class="ps-look-actions"><button class="flat" id="psMyLooks">我的版式</button><button class="flat" id="psBorrow">借用其他稿件</button></div>'+
      '<button class="outline wide" id="psLookKeep" hidden>存入我的版式</button>'+
      '<label class="ps-scope-line">应用范围<select id="psScope" aria-label="应用范围"><option value="all">整篇</option><option value="headings">仅正文内的标题</option><option value="body">仅正文段落</option><option value="palette">仅配色</option></select></label>')+
      '<div id="psKeepLine"><label><input type="checkbox" checked id="psKeep"><span id="psKeepLabel">保留手调</span></label><button class="flat" id="psExceptions">定位手调</button></div>'+
      '<button id="psDifference" class="flat"></button>'+
      (samplePreview?'<p class="hint">只带走所选版式，示例文字和图片不会保存到新稿。</p>':'')+
      '<div class="ps-finish"><button id="psCancel">取消</button><button id="psApply" class="primary"></button></div>';
    bar.innerHTML='<strong id="psCurrentView" role="status"></strong><span id="psCompareTitle"></span>'+
      '<button id="psOriginal" aria-pressed="false" class="outline" title="点按切换，也可按住临时查看原稿">看原稿</button>';
    sidebar.append(panel);
    scroller.before(bar);
    $('article').after(paper);
    trial={panel,add,stop};
    for(const name of suspended)document.body.classList.remove(name);
    document.body.classList.add('ps-comparing');
    blocked.forEach(el=>el.inert=true);
    choices();render();
    const toggle=$('psOriginal'),holdMs=240;
    let press=null,skipClickFor=null;
    const flip=()=>{if(!loading&&fresh()){showOriginal=!showOriginal;render();}};
    function startHold(ev){
      if(press||loading)return;
      const current={id:ev.pointerId,start:ev.timeStamp,preview:!showOriginal,held:false};
      press=current;
      if(current.preview)current.timer=setTimeout(()=>{
        cancelIfUncaptured(current.id);
        if(press===current&&isCurrent()&&!showOriginal){current.held=true;flip();}
      },holdMs);
    }
    // Revoking a pending capture can produce neither got nor lostpointercapture.
    function cancelIfUncaptured(id){
      if(id!=null&&press?.id===id&&!toggle.hasPointerCapture(id))endHold();
    }
    // No release event means cancellation. A busy renderer may deliver the
    // release before the overdue timer, so only a real short press is a tap.
    function endHold(ev){
      const current=press;
      if(!current||(ev&&ev.pointerId!==current.id))return false;
      press=null;clearTimeout(current.timer);
      if(current.held&&showOriginal)flip();
      // Capture routes pointerup and click to the button even when released outside.
      const tap=!!ev&&!current.held&&(!current.preview||ev.timeStamp-current.start<holdMs)&&
        (current.id==null||toggle.contains(document.elementFromPoint(ev.clientX,ev.clientY)));
      if(!tap&&current.id!=null)skipClickFor=current.id;
      return tap;
    }
    toggle.onpointerdown=ev=>{
      if(!ev.isPrimary||ev.button!==0||press||loading)return;
      skipClickFor=null;toggle.setPointerCapture(ev.pointerId);startHold(ev);
    };
    toggle.onpointerup=ev=>{endHold(ev);};
    toggle.onpointercancel=toggle.onlostpointercapture=ev=>{if(ev.pointerId===press?.id)endHold();};
    for(const type of ['pointermove','pointerup'])listen(window,type,ev=>cancelIfUncaptured(ev.pointerId));
    toggle.onclick=ev=>{
      if(skipClickFor!=null&&ev.pointerId===skipClickFor){skipClickFor=null;return;}
      if(!press)flip();
    };
    listen(window,'blur',()=>endHold());
    for(const el of [toggle,paper])listen(el,'blur',()=>{if(press&&press.id==null)endHold();});
    controls.signal.addEventListener('abort',()=>endHold(),{once:true});
    listen(document,'keydown',ev=>{
      if(ev.isComposing||document.querySelector('dialog[open]'))return;
      if(ev.target.closest('.ps-variant')&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(ev.key)){
        ev.preventDefault();ev.stopImmediatePropagation();
        if(loading)return;
        const list=[...panel.querySelectorAll('.ps-variant')];
        const direction=['ArrowUp','ArrowLeft'].includes(ev.key)?-1:1;
        const item=list[(list.indexOf(ev.target)+direction+list.length)%list.length];
        item.focus();item.click();return;
      }
      if(ev.key==='Escape'){
        ev.preventDefault();ev.stopImmediatePropagation();cancel();return;
      }
      if(ev.key===' '&&[toggle,paper].includes(ev.target)){
        ev.preventDefault();if(!ev.repeat)startHold(ev);
      }
      if((ev.metaKey||ev.ctrlKey)&&['y','z'].includes(ev.key.toLowerCase())){
        ev.preventDefault();ev.stopImmediatePropagation();
      }
    },{capture:true});
    listen(document,'keyup',ev=>{
      if(ev.key===' '&&[toggle,paper].includes(ev.target)){ev.preventDefault();if(endHold(ev))flip();}
    });
    if(!req){
      on('psMyLooks',styleLibrary);
      on('psBorrow',borrow);
      on('psLookKeep',()=>styleLibrary(options[chosen]));
      $('psScope').onchange=event=>{scope=event.target.value;showOriginal=false;render();};
    }
    $('psKeep').onchange=event=>{keep=event.target.checked;showOriginal=false;render();};
    on('psCancel',cancel);
    on('psApply',apply);
    panel.querySelector('.ps-variant[aria-pressed=true]')?.focus({preventScroll:true});
    if(req&&primary&&readPosition(paper,primary).id!==primary)jumpTo(primary);
  }
  function adjust(id,patch,replace=false){
    if(!draft||selected!==id||!current()||trial||papersailWorkspace.composing())return;
    const b=current(),mark=papersailWriting.bookmark(),at=readPosition($('article'),id);
    const next=replace?{}:{...b.decoration};
    for(const [k,v] of Object.entries(patch)){
      if(v==null)delete next[k];else next[k]=v;
    }
    if(JSON.stringify(next)===JSON.stringify(b.decoration||{}))return;
    const safe=core.paint(next);
    mutate(()=>{
      if(b.type==='p'&&b.custom){
        b.custom={...b.custom};
        for(const key of Object.keys(safe))delete b.custom[key];
        if(!Object.keys(b.custom).length)delete b.custom;
      }
      if(Object.keys(safe).length)b.decoration=safe;
      else delete b.decoration;
    });
    if(mark)papersailWriting.restore(mark,false);
    position($('article'),at);
  }
  function bodyStyle(values){
    const mark=papersailWriting.bookmark(),at=readPosition($('article'),selected);
    const next=core.bodyStyle(draft.style,values);
    mutate(()=>{draft.style=next;});
    if(mark)papersailWriting.restore(mark,false);
    position($('article'),at);
  }
  function spread(b){
    const source=draft,serial=editSerial,kind=b.type,paragraph=kind==='p';
    const family=source.blocks.filter(item=>item.type===kind&&!photoSlot(item));
    const others=family.filter(item=>item!==b&&core.exception(item,'all'));
    const title=kind==='h2'||kind==='h3'?'用于同级标题':'用于全部'+labels[kind];
    const amount=family.length-others.length;
    const win=dialog(title,'<p class="ps-exceptions">本稿共有 '+family.length+' 处'+labels[kind]+
      '，包括当前这一处。'+(others.length?'另有 '+others.length+' 处手调过，默认保留。':'将统一使用这一处的样式。')+'</p>',
      (others.length?'<button id="psOverwrite">统一全部 '+family.length+' 处</button>':'<button id="psStopSpread">取消</button>')+
      '<button id="psRespect" class="primary">'+(others.length?'保留手调，':'')+'应用到 '+amount+' 处</button>');
    const apply=reset=>{
      if(!win.active())return;
      modal.close();
      if(!revisionOk(source,serial)||current()?.id!==b.id){toast('稿件已变动，请重新选择');return;}
      const mark=papersailWriting.bookmark(),at=readPosition($('article'),b.id);
      mutate(()=>{
        const style=draft.style;
        const fields=core.paint({...style.classes?.[kind],...(paragraph?paragraphPaint(b.custom):{}),...b.decoration});
        if(paragraph&&b.custom?.line!=null)fields.line=b.custom.line;
        draft.style=paragraph?core.bodyStyle(style,{...fields,indent:b.custom?.indent??style.indent}):
          {...style,classes:{...style.classes,[kind]:fields}};
        draft.blocks=draft.blocks.map(item=>item.id===b.id||reset&&item.type===kind&&!photoSlot(item)?core.inherit(item,'all'):item);
      });
      if(mark)papersailWriting.restore(mark,false);
      position($('article'),at);
      toast('已更新 '+(reset?family.length:amount)+' 处'+labels[kind]+'，可一次撤销');
    };
    on('psRespect',()=>apply(false));
    if(others.length)on('psOverwrite',()=>apply(true));else on('psStopSpread',()=>modal.close());
  }
  function inspect(b){
    if(!draft||!b)return;
    if(lastDoc!==draft.id){release();lastDoc=draft.id;}
    inspectAlbum(b);
    const panel=$('paintSettings');
    const ctx=papersailWriting.context();
    const hasSelection=!window.paperSelection?.ids()&&ctx&&!ctx.empty&&ctx.articleId===draft.id&&ctx.blockIds.includes(selected);
    const multi=hasSelection&&ctx.blockIds.length>1;
    const text=hasSelection&&ctx.textOnly&&ctx.text.length;
    $('design').classList.toggle('ps-text-selection',!!text||!!multi);
    if(!core.roles.includes(b.type)||photoSlot(b)||multi&&!text){
      panel.hidden=true;inspected='';return;
    }
    const kind=b.type,group=draft.style.classes?.[kind]||{},self=b.decoration||{};
    const paragraph=kind==='p',heading=kind==='h2'||kind==='h3',image=kind==='image',name=labels[kind];
    const own=core.exception(b,'all');
    const d={...group,...(paragraph?paragraphPaint(b.custom):{}),...self};
    const selectedSize=text?papersailWriting.selectedSize?.():undefined;
    const sig=JSON.stringify([draft.id,b.id,kind,b.custom,d,draft.style,own,text&&[ctx.from,ctx.to,selectedSize]]);
    if(sig===inspected&&!panel.hidden)return;
    const previous=panel.querySelector('#psInspector');
    const same=previous?.dataset.kind===kind;
    const advanced=same&&previous.querySelector('details[open]');
    const focus=panel.contains(document.activeElement)?document.activeElement.dataset.paint:null;
    const base=kind==='h2'?draft.style.size+5:(image?13:b.custom?.size||draft.style.size);
    const hue=d.color||(paragraph?'#2b3b42':draft.style.color);
    const number=(key,label,val,min,max,unit='px')=>`<label>${label}<span><input type="number" inputmode="numeric" aria-label="${label}" min="${min}" max="${max}" data-paint="${key}" value="${val}" placeholder="混合">${unit}</span></label>`;
    const select=(key,label,value,options)=>`<label>${label}<select data-paint="${key}">${options.map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${v}</option>`).join('')}</select></label>`;
    const color=(key,label,value)=>`<label>${label}<input type="color" value="${value}" data-paint="${key}"></label>`;
    inspected=sig;
    panel.hidden=false;
    if(text){
      const mark=papersailWriting.bookmark();
      const size=selectedSize??(multi?'':d.size??base);
      panel.innerHTML='<div id="psInspector" data-kind="selection"><h3>选中文字<small>'+Array.from(ctx.text).length+' 字</small></h3>'+
        '<div class="ps-field-grid">'+number('size','字号',size,10,72)+'</div>'+
        '<button class="flat" id="psClearSize" title="移除选中文字的独立字号">跟随段落字号</button></div>';
      on('psClearSize',()=>{if(papersailWriting.size(null,mark)){inspected='';inspect(current());}});
      panel.onchange=event=>{
        const field=event.target.closest('[data-paint="size"]');
        if(!field||!field.value||!field.checkValidity()||!papersailWriting.size(+field.value,mark)){
          inspected='';inspect(current());return;
        }
        inspect(current());
      };
      return;
    }
    const intro=heading?'仅此标题':paragraph?'仅此段落':image?'仅此图片':'仅此引文';
    const before=kind==='h2'?12:kind==='h3'?6:0;
    const after=kind==='h3'?8:draft.style.gap+(image?3:0);
    panel.innerHTML=`<div id="psInspector" data-kind="${kind}">
      <h3>${name}<button id="psInherit" class="flat" title="恢复跟随全文" ${own?'':'hidden'}>${icon('RotateCcw')}还原</button></h3>
      <div class="ps-field-caption">${intro}${own?' · 已单独调整':''}</div>
      <div class="ps-field-grid">
        ${image?number('width','图宽',d.width??100,30,100,'%')+number('radius','圆角',d.radius??0,0,48):
          number('size','字号',d.size??base,12,40)+
          select('weight','字重',d.weight??(kind==='h2'?700:kind==='h3'?600:400),[[400,'常规'],[500,'中等'],[600,'半粗'],[700,'加粗'],[800,'特粗']])+
          number('before','段前',d.before??before,0,60)}
        ${number('gap','段后',d.gap??after,0,60)}
      </div>
      ${image?'':`<details ${advanced?'open':''}><summary>颜色与细节 ${icon('ChevronDown')}</summary>
        <div class="ps-field-grid">
          ${color('color','文字颜色',hue)}
          ${color('accent','装饰色',d.accent||d.color||draft.style.color)}
          ${number('tracking','字距',d.tracking??0,0,8)}
          ${select('rule','装饰',d.rule||'',[['','跟随'],['plain','极简'],['side','竖线'],['bookends','居中短线'],['bar','底线'],['framed','上下双线'],['tint','色块']])}
          ${select('face','字体',d.face||'',[['','跟随'],['sans','系统'],['song','宋体']])}
        </div>
      </details>`}
      <button id="psSpread" class="outline wide">${heading?'用于同级标题':'用于全部'+name}</button>
    </div>`;
    if(same&&focus)panel.querySelector('[data-paint="'+focus+'"]')?.focus({preventScroll:true});
    panel.onchange=event=>{
      const field=event.target.closest('[data-paint]');
      if(!field||selected!==b.id||current()?.type!==kind)return;
      if(!field.checkValidity()||(!field.value&&field.type==='number')){inspected='';inspect(current());return;}
      const key=field.dataset.paint;
      const value=!field.value?null:field.type==='number'||key==='weight'?Number(field.value):field.value;
      adjust(b.id,{[key]:value});
    };
    on('psInherit',()=>{
      if(current()?.id!==b.id)return;
      const mark=papersailWriting.bookmark(),at=readPosition($('article'),b.id);
      mutate(()=>{delete current().decoration;if(paragraph)delete current().custom;});
      if(mark)papersailWriting.restore(mark,false);
      position($('article'),at);
    });
    on('psSpread',()=>{if(current()?.id===b.id)spread(current());});
  }
  function reorder(from,to){
    const a=draft.blocks.findIndex(b=>b.id===from),z=draft.blocks.findIndex(b=>b.id===to);
    const next=core.sectionMove(draft.blocks,a,z);
    if(next===draft.blocks)return false;
    mutate(()=>{draft.blocks=next;selected=from;});
    jump(from);
    toast('已移动整节，按住 '+(window.papersail?.windows?'Alt':'Option')+' 拖动可只移动标题');
    return true;
  }
  function suggestAlbum(ids,first=selected,batch=true){
    album={ids,article:draft.id,first,batch};
    const b=$('psArrangePhotos');
    if(batch){
      $('objectSettings').hidden=false;
      window.paperSelection?.pictures(ids,first);
    }
    b.hidden=false;b.textContent=ids.length===1?'还原为独立图片':(current()?.album?'调整组图 · ':'试排这 ')+ids.length+' 张照片';
  }
  function inspectAlbum(b){
    const range=window.paperPhotoLayout?.run(draft,b);
    if(!range){album=null;$('psArrangePhotos').hidden=true;return;}
    const {start,end}=range;
    const group=draft.blocks.slice(start,end+1);
    // A newly inserted batch takes priority over adjacent existing images.
    if(album?.batch&&album.article===draft.id&&group.some(item=>item.id===album.first)){
      const at=group.findIndex(item=>item.id===album.first);
      const i=group.indexOf(b);
      if(!b.album&&i>=at&&i<at+album.ids.length&&album.ids.every((id,n)=>group[at+n]?.asset===id)){
        $('psArrangePhotos').hidden=false;
        return;
      }
    }
    suggestAlbum(group.map(item=>item.asset),group[0].id,false);
  }
  function refresh(){
    if(album && (!draft||album.article!==draft.id||!album.ids.every(id=>draft.blocks.some(b=>b.type==='image'&&b.asset===id)))){album=null;$('psArrangePhotos').hidden=true;}
    if(draft)inspect(current());
  }
  function release(){
    trial?.stop(false);
    window.paperSelection?.closePicker();
    window.paperSelection?.clear();
    invalidate();album=null;inspected='';lastDoc=null;
    $('psArrangePhotos').hidden=true;
    $('paintSettings').hidden=true;$('paintSettings').replaceChildren();$('paintSettings').onchange=null;
  }
  on('transformSelection',()=>window.paperTransform.open());
  on('compareDesign',()=>compare());
  on('designCovers',()=>window.paperCoverDesigner.open());
  on('myParts',()=>window.paperParts.open(window.paperSelection?.ids()||undefined));
  on('layoutNotice',()=>{if(pending)compare(pending);});
  on('psArrangePhotos',()=>{
    if(!album||album.article!==draft?.id)return;
    if(album.ids.length===1){
      const b=current(),range=window.paperPhotoLayout.run(draft,b);
      if(b?.album&&b.id===album.first&&range?.start===range?.end)mutate(()=>{delete b.album;});
      return;
    }
    window.paperParts.arrange(album.ids,album.first);
  });
  return {compare,importStyle,selection,adjust,bodyStyle,inspect,refresh,release,propose,invalidate,reorder,suggestAlbum,reading,restoreReading,parts:()=>window.paperParts.open()};
})();
