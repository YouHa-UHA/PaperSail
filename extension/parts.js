// A personal component is a recipe, never a snapshot of the source draft.
// Only a deliberate per-field choice retains a value. Photos always start empty.
window.paperParts=(()=>{
  'use strict';
  const key='papersail.personal.parts.v1',format='papersail.part/1';
  const types={h2:'章节标题',h3:'小标题',p:'正文',image:'图片',profile:'人物卡',quote:'引文',interactive:'组图'};
  const design=papersailCore.design;
  const hasPhoto=s=>['image','profile','interactive'].includes(s.type);
  const hasFixed=f=>!!f&&Object.hasOwn(f,'fixed');
  const fixedCount=item=>(item.fields||[]).reduce((n,fields)=>n+Object.values(fields).filter(hasFixed).length,0);
  const fields=s=>{
    if(s.type==='layout')return papersailLayouts.find(s.preset).fields;
    const text={key:'text',label:s.type==='image'?'图注':s.type==='interactive'?'组图标题':s.type==='profile'?'人物介绍':label(s),multiline:true};
    return hasPhoto(s)?[{key:'photo',label:s.type==='interactive'?'组图照片':s.type==='profile'?'人物照片':'图片'},text]:[text];
  };
  const list=()=>{
    const value=JSON.parse(localStorage.getItem(key)||'[]');
    if(!Array.isArray(value)||value.length>160)throw Error('个人组件数据无法读取。');
    return value;
  };
  function read(){
    try{return list()}catch{toast('暂时无法读取组件库，原有数据已保留。');return null}
  }
  function persist(items){
    try{localStorage.setItem(key,JSON.stringify(items));}
    catch{throw Error('本机空间不足或无法写入，原有组件已保留。');}
  }
  // Always re-read on a write. A delayed import or a second editor must not
  // overwrite an item that changed while this dialog was open.
  function store(item,previous){
    const items=list();
    if(!previous&&items.length>=160)throw Error('已达到 160 个个人组件的上限。');
    const clean=recipe(item);
    if(items.some(p=>(p.name===clean.name||p.id===item.id)&&p.id!==previous?.id))throw Error('同名组件已存在，请换一个名字。');
    const index=previous?items.findIndex(p=>p.id===previous.id):-1;
    if(previous&&(index<0||JSON.stringify(previous)!==JSON.stringify(items[index])))throw Error('组件已更改，请重新打开后再试。');
    const next={id:item.id,...clean};
    // These two values are for AI retry detection on the current machine only.
    for(const k of ['requestId','fingerprint'])if(item[k]!=null)next[k]=item[k];
    if(previous)items.splice(index,1,next);else items.unshift(next);
    persist(items);
    return next;
  }
  function only(obj,keys){
    if(!obj||Array.isArray(obj)||typeof obj!=='object'||Object.keys(obj).some(k=>!keys.includes(k)))
      throw Error('组件包含无法识别的字段，请检查文件格式。');
  }
  function short(value,title,limit=30){
    if(typeof value!=='string'||value.length>limit||!value.trim()||/[\u0000-\u001f]/.test(value))
      throw Error('请使用 1 到 '+limit+' 个字符的'+title+'。');
    return value.trim();
  }
  function checkSlot(s){
    if(s?.type==='layout'){
      only(s,['type','preset','color']);
      if(!papersailLayouts.find(s.preset)||typeof s.color!=='string'||!/^#[a-f0-9]{6}$/i.test(s.color))
        throw Error('组件版式或颜色无效。');
      return {type:s.type,preset:s.preset,color:s.color};
    }
    if(s?.type==='interactive'){
      only(s,['type','effect']);papersailEffects.requireAllowed(s.effect);
      return {type:s.type,effect:s.effect};
    }
    if(typeof s?.type!=='string'||!Object.hasOwn(types,s.type))throw Error('请选择可复用的文字、图片或排版组件。');
    only(s,['type','custom','center','right','decoration','arrangement','album','photoLeft']);
    if(s.photoLeft!==undefined&&(s.type!=='profile'||s.photoLeft!==true))throw Error('图片位置无效。');
    if(s.custom!==undefined){
      if(s.type!=='p')throw Error('段落格式无效。');
      only(s.custom,['size','line','gap','indent']);
      for(const [k,v] of Object.entries(s.custom)){
        if(k==='indent'?typeof v!=='boolean':!Number.isFinite(v)||v<ranges[k][1]||v>ranges[k][2])throw Error('段落格式超出范围。');
      }
    }
    for(const k of ['center','right'])if(s[k]!==undefined&&typeof s[k]!=='boolean')throw Error('段落对齐方式无效。');
    const slot=sample({...s,text:''},{});
    if(s.arrangement!==undefined){
      only(s.arrangement,['kind','group']);slot.arrangement=safeArrangement(s);
    }
    if(s.album!==undefined){
      if(s.type!=='image'||s.arrangement)throw Error('组图格式不正确。');
      slot.album=paperPhotoLayout.recipe(s.album);
    }
    return slot;
  }
  function recipe(item){
    const name=short(item.name,'组件名称');
    if(!Array.isArray(item.slots)||!item.slots.length||item.slots.length>12)
      throw Error('请选择 1 至 12 项可复用的内容。');
    const slots=item.slots.map(checkSlot),out={name,slots};
    if(item.category!==undefined)out.category=short(item.category,'分类名',16);
    if(item.fields!==undefined){
      if(!Array.isArray(item.fields)||item.fields.length!==slots.length)throw Error('组件字段未能匹配内容。');
      const specs=slots.map((s,i)=>{
        const spec=item.fields[i],known=fields(s);
        only(spec,known.map(f=>f.key));
        const clean={};
        for(const f of known){
          const choice=spec[f.key];
          if(choice===undefined)continue;
          only(choice,f.key==='photo'?['name']:['name','fixed']);
          const next={};
          if(choice.name!==undefined)next.name=short(choice.name,'字段名',24);
          if(hasFixed(choice)){
            const value=choice.fixed;
            if(typeof value!=='string'||value.length>5000||value.includes('\0')||/data:image\//i.test(value))
              throw Error('固定内容请使用 5000 字以内的纯文字。');
            if(!value.trim()&&isText(s))throw Error('第 '+(i+1)+' 项的固定文字不能为空。');
            next.fixed=value;
          }
          if(Object.keys(next).length)clean[f.key]=next;
        }
        return clean;
      });
      if(specs.some(spec=>Object.keys(spec).length))out.fields=specs;
    }
    // Rebuild using safe examples to validate relationships, timelines and
    // percentages before any imported data becomes visible to other clients.
    example(out);
    return out;
  }
  function sample(b,style=draft.style){
    const layout=papersailLayouts.source(b);
    if(layout)return {type:'layout',preset:layout.preset,color:layout.color};
    if(!Object.hasOwn(types,b.type)||photoSlot(b))return null;
    if(b.type==='interactive'){
      if(!papersailEffects.allowed(b.effect))return null;
      return {type:b.type,effect:b.effect};
    }
    const decoration=design.paint({...style.classes?.[b.type],...b.decoration});
    if(b.type==='p')for(const key of ['size','gap']){
      if(b.custom?.[key]!=null&&b.decoration?.[key]==null)delete decoration[key];
    }
    return {type:b.type,decoration,...(b.type==='profile'&&b.photoLeft===true?{photoLeft:true}:{}),...(b.center?{center:true}:b.right?{right:true}:{}),
      ...(b.type==='p'&&b.custom?{custom:{...b.custom}}:{})};
  }
  // The personal library only needs sequential group numbers. Article-specific
  // ids, text, links, pictures and original image names must never be retained.
  function safeArrangement(slot){
    if(slot.arrangement===undefined)return;
    const {kind,group}=slot.arrangement||{};
    if(typeof kind!=='string'||!window.paperTransform?.label(kind)||
       !Number.isSafeInteger(group)||group<1||group>12||
       (!isText(slot)&&slot.type!=='image'))throw Error('个人组件的组合排版信息无效。');
    return {kind,group};
  }
  function validShape(slots,kind){
    if(slots.length<2||!slots.every(s=>s&&(isText(s)||s.type==='image')))return false;
    const photos=slots.filter(s=>s.type==='image').length;
    return photos===(['portrait','story','photoLeft','photoRight'].includes(kind)?1:0);
  }
  function sampleGroup(blocks,style=draft.style){
    const slots=blocks.map(b=>sample(b,style));
    let group=0;
    for(let i=0;i<blocks.length;){
      const key=window.paperTransform?.groupKey(blocks[i]);
      if(!key){i++;continue;}
      let end=i+1;
      while(end<blocks.length&&window.paperTransform.groupKey(blocks[end])===key)end++;
      const range=slots.slice(i,end),kind=blocks[i].arrangement.kind;
      if(validShape(range,kind)){
        group++;
        for(const s of range)s.arrangement={kind,group};
      }
      i=end;
    }
    if(blocks.some(b=>b.album))paperPhotoLayout.sample(blocks,slots);
    return slots;
  }
  function materializeGroup(slots,fieldsByIndex=[],idsByIndex=[]){
    if(!Array.isArray(slots)||!slots.length||slots.length>12)throw Error('请选择 1 至 12 项内容。');
    const blocks=slots.map((s,i)=>materialize(s,fieldsByIndex[i],idsByIndex[i],i));
    let count=0;
    for(let i=0;i<slots.length;){
      const info=safeArrangement(slots[i]);
      if(!info){i++;continue;}
      if(info.group!==++count)throw Error('个人组件的组合顺序无效。');
      let end=i+1;
      while(end<slots.length){
        const next=safeArrangement(slots[end]);
        if(next?.group!==info.group||next.kind!==info.kind)break;
        end++;
      }
      const range=blocks.slice(i,end);
      if(!validShape(range,info.kind))throw Error('个人组件缺少相邻的文字或图片。');
      const group=uid();
      for(const b of range)b.arrangement={kind:info.kind,group};
      i=end;
    }
    if(slots.some(s=>s.album))paperPhotoLayout.restore(slots,blocks);
    return blocks;
  }
  function label(slot){
    return slot.type==='layout'?papersailLayouts.find(slot.preset).name:slot.type==='interactive'?labEffects[slot.effect][0]:types[slot.type];
  }
  function describe(slots){
    const names=[];
    for(let i=0;i<slots.length;){
      if(slots[i].album){
        const {end}=paperPhotoLayout.span(slots,i);
        names.push(paperPhotoLayout.title(slots[i].album.effect)+'（'+(1+end-i)+' 张）');
        i=end+1;continue;
      }
      const info=safeArrangement(slots[i]);
      if(!info){names.push(label(slots[i++]));continue;}
      let end=i+1;
      while(end<slots.length&&slots[end].arrangement?.group===info.group)end++;
      names.push(window.paperTransform.label(info.kind)+'（'+(end-i)+' 项）');
      i=end;
    }
    return names.join(' › ');
  }
  function materialize(s,fields={},ids=[],i=0){
    const value=k=>fields[k]??'';
    if(s.type==='layout'){
      const values=Object.fromEntries(papersailLayouts.find(s.preset).fields.map(f=>[f.key,value(f.key)]));
      return papersailLayouts.make({preset:s.preset,color:s.color,values});
    }
    if(!Object.hasOwn(types,s.type))throw Error('无法识别组件类型。');
    if(['image','interactive','profile'].includes(s.type)&&!ids.length)throw Error('请添加第 '+(i+1)+' 项图片。');
    if(s.type==='interactive'){
      papersailEffects.requireAllowed(s.effect);
      const msg=labPictureIssue(s.effect,ids.length);if(msg)throw Error(msg);
      return {id:uid(),type:s.type,text:value('text'),pictures:ids,effect:s.effect};
    }
    const b=block(s.type,value('text'),ids[0]);
    if(!b.text.trim()&&!b.asset)throw Error('请填写第 '+(i+1)+' 项内容。');
    if(Object.keys(s.decoration||{}).length)b.decoration=design.paint(s.decoration);
    if(s.custom&&s.type==='p')b.custom=structuredClone(s.custom);
    if(s.type==='profile'&&s.photoLeft===true)b.photoLeft=true;
    if(s.center)b.center=true;else if(s.right)b.right=true;
    return b;
  }
  function example(item,values=[],files=[]){
    const assets={},ids=[],data=item.slots.map((s,i)=>{
      const result={};
      const spec=item.fields?.[i]||{};
      for(const f of fields(s)){
        const setting=spec[f.key];
        const name=setting?.name||f.label;
        if(f.key==='photo'){
          const photos=files[i]?.length?files[i]:s.type==='interactive'?[placeholder(name),placeholder(name,2)]:[placeholder(name)];
          ids[i]=photos.map(pic=>{
            const id=uid();assets[id]=pic;return id;
          });
        }else{
          const fallback=['percent','rows'].includes(f.key)?f.sample:name;
          const typed=values[i]?.[f.key];
          result[f.key]=hasFixed(setting)?setting.fixed:
            typed?.trim()|| (values[i]&&(s.type==='layout'||hasPhoto(s))&& !['percent','rows'].includes(f.key)?'':fallback);
        }
      }
      return result;
    });
    return {blocks:materializeGroup(item.slots,data,ids),assets};
  }
  const placeholders=new Map();
  function placeholder(name,n=1){
    if(!placeholders.has(n)){
      const canvas=document.createElement('canvas');
      canvas.width=600;canvas.height=350;
      const c=canvas.getContext('2d');
      c.fillStyle=n===1?'#ebf2ed':'#f7efe2';c.fillRect(0,0,600,350);
      c.fillStyle='#dfba88';c.beginPath();c.arc(413,108,34,0,2*Math.PI);c.fill();
      c.fillStyle='#b6cec0';c.beginPath();c.moveTo(0,290);c.quadraticCurveTo(170,40,345,212);c.lineTo(560,350);c.lineTo(0,350);c.fill();
      c.fillStyle='#7ca396';c.beginPath();c.moveTo(600,133);c.quadraticCurveTo(447,163,160,350);c.lineTo(600,350);c.fill();
      placeholders.set(n,canvas.toDataURL());
    }
    return {name,width:600,height:350,dataUrl:placeholders.get(n)};
  }
  function showExample(doc){
    const page=$('psPartPaper');
    page.innerHTML=renderArticle({...doc,style:draft.style});
  }
  function preview(message,original=false){
    return `<section class="pr-proof"><header>${original?'<button id="psPartPreview" aria-pressed="true">复用预览</button><button id="psPartOriginal" aria-pressed="false">对照原稿</button>':'<strong>插入预览</strong>'}</header>
      <article id="psPartPaper" tabindex="0"></article><small id="psPreviewHint">${e(message)}</small></section>`;
  }
  const status=(message,problem=true)=>{
    const el=$('psPartStatus');
    el.textContent=message;el.classList.toggle('problem',problem);
  };
  const statusBar='<p id="psPartStatus" role="status"></p>';
  function originalText(b,k){
    return b?(papersailLayouts.source(b)?.values[k]??(k==='text'?b.text:'')):'';
  }
  function rangeAt(index){
    const a=window.paperTransform?.span(draft.blocks,index)||{start:index,end:index};
    const b=window.paperPhotoLayout?.span(draft.blocks,index)||a;
    return {start:Math.min(a.start,b.start),end:Math.max(a.end,b.end)};
  }
  function verifyCurrent(doc,serial){
    if(draft!==doc||serial!==editSerial||switching||storageError||shelf.visible())
      throw Error('稿件有变动，请关闭窗口并重新选择内容。');
  }
  function designControls(s){
    const pick=(key,title,current,values)=>
      '<label>'+title+'<select data-pr-style="'+key+'">'+values.map(([value,name])=>
        '<option value="'+value+'" '+(value===current?'selected':'')+'>'+e(name)+'</option>').join('')+'</select></label>';
    const text=s.type!=='image';
    const base=draft.style,paint={...base.classes?.[s.type],...s.custom,...s.decoration};
    const color=s.color||paint.color||(s.type==='p'?'#2b3b42':base.color);
    const hue='<label>颜色<input type="color" data-pr-style="color" value="'+e(color)+'"></label>';
    const size=(key,title,fallback,min,max)=>'<label>'+title+
      '<input class="input" type="number" required data-pr-style="'+key+'" min="'+min+'" max="'+max+'" value="'+(paint[key]??fallback)+'"></label>';
    if(s.type==='layout')return hue;
    if(s.type==='interactive')return pick('effect','互动效果',s.effect,papersailEffects.stable.map(k=>[k,labEffects[k][0]]));
    if(!text)return size('width','图宽 %',100,30,100)+size('radius','圆角',0,0,48)+size('gap','段后',base.gap+3,0,60);
    return hue+size('size','字号',s.type==='profile'?15:base.size+(s.type==='h2'?5:0),12,40)+
      pick('face','字体',paint.face||'',[['','跟随'],['sans','系统'],['song','宋体']])+
      pick('rule','装饰',paint.rule||'',[['','跟随'],['plain','素净'],['side','侧线'],['bar','底线'],['framed','双线'],['tint','色块']])+
      size('gap','段后',base.gap,0,60)+size('tracking','字距',0,0,8);
  }
  function open(blockIds,session={}){
    const items=read();if(!items||!draft)return;
    const origin=draft,serial=editSerial;
    const selection=Array.isArray(blockIds)&&blockIds.length?blockIds:paperStudio.selection().blockIds;
    const first=Math.max(0,draft.blocks.findIndex(b=>b.id===selection[0]));
    if(selection.some((id,i)=>draft.blocks[first+i]?.id!==id)){toast('请按原文顺序选择连续的内容。');return;}
    const last=first+Math.max(0,selection.length-1);
    const {start}=rangeAt(first),{end}=rangeAt(last);
    const old=session.item;
    const creating=!old;
    let from=start,slots=[],inputs=[],showOriginal=false;
    const settings=new Map(),changes=new Map();
    const heading=session.copy?'复制组件':session.importing?'导入组件':old?'编辑组件':'从正文创建';
    const host=dialog('我的组件',`<div class="pr-grid">
      <div class="pr-library">
        <div class="pr-library-head"><button id="psPartNew" class="outline">${icon('Plus')}从正文创建</button>
          <button id="psPartImport" class="outline" title="导入组件" aria-label="导入组件">${icon('Import')}</button>
          <input hidden type="file" accept=".json" id="psPartPick"></div>
        <label class="pr-search">${icon('Search')}<input id="psPartSearch" type="search" aria-label="查找组件" placeholder="查找组件"></label>
        <div class="pr-filter"><select id="psPartFilter" aria-label="按分类筛选"></select>
          <button id="psPartManage" class="flat" title="管理分类" aria-label="管理分类" hidden>${icon('Pencil')}</button></div>
        <div id="psPartOrganize" hidden>
          <input class="input" id="psCategoryName" maxlength="16" aria-label="修改分类名">
          <div><button id="psCategoryClear">取消分类</button><button id="psCategoryRename">改名</button></div></div>
        <div id="psPartList"></div>
      </div>
      <section class="pr-editor">
        <h3>${heading}${old?'<button id="psPartReset" class="flat">返回</button>':''}</h3>
        <div class="pr-pair pr-names">
          <label>组件名称<input id="psPartName" class="input" maxlength="30" placeholder="例如，讲座开场" autocomplete="off"></label>
          <label>分类<input id="psPartCategory" class="input" maxlength="16" placeholder="选择或新建" list="psPartCategories" autocomplete="off"></label>
          <datalist id="psPartCategories"></datalist>
        </div>
        ${creating?`<div class="pr-pair">
          <label>开始位置<select id="psPartStart">${draft.blocks.map((b,i)=>`<option value="${i}">${i+1} · ${e((b.text.trim()||types[b.type]||'排版组件').slice(0,24))}</option>`).join('')}</select></label>
          <label>结束位置<select id="psPartLength"></select></label></div>`:''}
        <p id="psPartShape"></p>
        <div id="psFieldHead"><span>字段名称</span><span>复用方式</span></div>
        <section id="psFieldEditor"></section>
      </section>
      ${preview('示例文字和示意图仅用于预览',creating)}
    </div>`,`${statusBar}<button id="psSavePart" class="primary">${creating?'存为组件':session.importing?'确认导入':session.copy?'另存副本':'保存修改'}</button>`,'ps-part-editor');
    const back=()=>open(selection);
    if(old){
      $('psPartName').value=session.copy?unusedName(old.name,items):old.name;
      $('psPartCategory').value=old.category||'';
      on('psPartReset',back);
    }
    on('psPartNew',back);
    const picker=$('psPartFilter');
    function categories(){
      const names=[...new Set(items.map(i=>i.category).filter(Boolean))];
      const options=names.map(name=>`<option value="${e(name)}">${e(name)}</option>`).join('');
      $('psPartCategories').innerHTML=options;
      picker.innerHTML=`<option value="">全部组件 · ${items.length}</option>`+options+
        (items.some(i=>!i.category)?'<option value="" data-uncategorized>未分类</option>':'');
    }
    categories();
    on('psPartManage',()=>{
      const box=$('psPartOrganize');
      box.hidden=!box.hidden;
      if(!box.hidden){
        $('psCategoryName').value=picker.value;$('psCategoryName').select();
        $('psCategoryClear').textContent='取消分类';
      }
    });
    function changeCategory(remove){
      const previous=picker.value;
      if(!previous)return;
      const members=items.filter(item=>item.category===previous);
      if(remove&&$('psCategoryClear').textContent==='取消分类'){
        $('psCategoryClear').textContent='确认取消';
        status('将把这个分类的 '+members.length+' 个组件移至未分类。');return;
      }
      try{
        const next=remove?'':short($('psCategoryName').value,'分类名',16);
        if(next!==previous&&items.some(item=>item.category===next))throw Error('已有此分类，请使用其他名称。');
        if(JSON.stringify(list())!==JSON.stringify(items))throw Error('组件库已变动，请重新打开。');
        const update=item=>{if(next)item.category=next;else delete item.category;};
        const changed=structuredClone(items);
        changed.filter(item=>item.category===previous).forEach(update);
        persist(changed);
        members.forEach(update);
        if($('psPartCategory').value===previous)$('psPartCategory').value=next;
        categories();picker.value=next;picker.onchange();
        status('已更新 '+members.length+' 个组件的分类。',false);
      }catch(error){status(error.message);}
    }
    on('psCategoryRename',()=>changeCategory(false));on('psCategoryClear',()=>changeCategory(true));
    function display(){
      const q=$('psPartSearch').value.trim().toLowerCase(),filter=picker.value;
      const unclassified=picker.selectedOptions[0].hasAttribute('data-uncategorized');
      $('psPartList').innerHTML=items.map((item,i)=>{
        if(q&&!(item.name+' '+(item.category||'')).toLowerCase().includes(q)||
           (unclassified?item.category:filter&&filter!==item.category))return '';
        const desc=describe(item.slots);
        const title=(item.category?item.category+' · ':'')+desc;
        return `<div class="pr-card${item.id===old?.id?' active':''}">
          <div><button data-use-part="${i}" title="填写并插入「${e(item.name)}」">
            <span>${e(item.name)}</span><small title="${e(title)}">${e(title)}</small></button>
            <button class="flat" data-part-actions="${i}" title="管理组件" aria-label="管理 ${e(item.name)}" aria-expanded="false">${icon('Ellipsis')}</button>
          </div>
          <div class="pr-actions" hidden>
            <button data-edit-part="${i}">编辑</button><button data-copy-part="${i}">复制</button>
            <button data-export-part="${i}">分享</button><button class="danger" data-remove-part="${i}">移除</button>
          </div></div>`;
      }).join('')||`<p class="pr-empty">${items.length?'没有找到匹配的组件。':'把常用的标题、配图和段落存成组件，下次点这里填写新内容。'}</p>`;
    }
    $('psPartSearch').oninput=display;
    picker.onchange=()=>{
      $('psPartManage').hidden=!picker.value;
      $('psPartOrganize').hidden=true;display();
    };
    on('psPartList',ev=>{
      const button=ev.target.closest('button');if(!button)return;
      const [action]=Object.keys(button.dataset),item=items[Number(button.dataset[action])];
      if(!item)return;
      try{
        switch(action){
          case 'partActions':{
            const box=button.closest('.pr-card').querySelector('.pr-actions');
            box.hidden=!box.hidden;button.setAttribute('aria-expanded',String(!box.hidden));break;
          }
          case 'usePart':fill(recipe(item),back);break;
          case 'editPart':open(selection,{item});break;
          case 'copyPart':open(selection,{item,copy:true});break;
          case 'exportPart':share(item,back);break;
          case 'removePart':{
            if(!button.dataset.confirm){
              button.dataset.confirm='1';button.textContent='确认移除';
              status('再次点击将移除「'+item.name+'」。已插入的正文不受影响。');return;
            }
            const current=list();
            if(!current.some(x=>JSON.stringify(x)===JSON.stringify(item)))throw Error('组件有变动，请重新打开。');
            persist(current.filter(x=>x.id!==item.id));back();break;
          }
        }
      }catch(error){status(error.message);}
    });
    display();
    on('psPartImport',()=>$('psPartPick').click());
    $('psPartPick').onchange=async ev=>{
      const file=ev.target.files?.[0];if(!file)return;
      ev.target.value='';
      try{
        if(file.size>2*1024*1024)throw Error('组件文件不能超过 2 MB。');
        let data;
        try{data=JSON.parse(await file.text());}catch{throw Error('无法读取文件，请选择 .part.json 组件。');}
        if(!host.active())return;
        if(data?.format!==format)throw Error('请选择纸帆导出的 .part.json 组件。');
        only(data,['format','name','category','slots','fields']);
        const item=recipe(data);
        if(items.some(v=>v.name===item.name))item.name=unusedName(item.name,items);
        open(selection,{item,importing:true});
      }catch(error){if(host.active())status(error.message);}
    };
    function updatePreview(){
      const item={slots,fields:inputs};
      const fixed=fixedCount(item);
      $('psSavePart').disabled=!slots.length;
      $('psPartPaper').replaceChildren();
      if(!slots.length){
        $('psPreviewHint').textContent='请选择可复用的内容。';return;
      }
      try{
        showExample(showOriginal?{...origin,blocks:origin.blocks.slice(from,from+slots.length)}:example(item));
        $('psPreviewHint').textContent=showOriginal?'对照原稿时显示本次选中的内容。':
          fixed?'保存 '+fixed+' 处固定文字，照片每篇重新选择。':'仅存版式和字段名，文字与图片每篇替换。';
      }catch(error){
        $('psPreviewHint').textContent=error.message;
      }
    }
    function renderFields(){
      const panel=$('psFieldEditor');
      $('psFieldHead').hidden=!slots.length;
      for(const [i,s] of slots.entries())Object.assign(s,changes.get(from+i));
      inputs=slots.map((s,i)=>{
        if(!settings.has(from+i))settings.set(from+i,structuredClone(old?.fields?.[i]||{}));
        return settings.get(from+i);
      });
      panel.innerHTML=slots.map((s,i)=>{
        const entries=fields(s);
        return `<fieldset class="pr-slots"><legend>${String(i+1).padStart(2,'0')}　<span id="psLegend-${i}">${e(label(s))}</span>
          <button class="flat" data-pr-tune="${i}" aria-expanded="false" aria-controls="psTune-${i}" aria-label="修改第 ${i+1} 项样式">${icon('Settings2')}样式</button></legend>
          <div class="pr-tune" id="psTune-${i}" hidden>${designControls(s)}<button class="flat" data-pr-restore="${i}">还原样式</button></div>
          ${entries.map(f=>{
            const k=f.key,choice=inputs[i][k],fixed=hasFixed(choice);
            const id=i+'-'+k;
            return `<div class="pr-choice"><div>
              <input class="input" id="psField-${id}" aria-label="第${i+1}项 · ${e(f.label)}字段名" maxlength="24" value="${e(choice?.name||f.label)}" placeholder="${e(f.label)}">
              ${k==='photo'?'<small>每篇换图</small>':`<select aria-label="第${i+1}项 · ${e(f.label)}使用方式" id="psMode-${id}">
                <option value="replace">每篇替换</option><option value="fixed" ${fixed?'selected':''}>固定文字</option></select>`}
              </div>${k!=='photo'?`<textarea rows="2" maxlength="5000" id="psFixed-${id}" class="input" aria-label="第${i+1}项 · ${e(f.label)}固定文字" ${fixed?'':'hidden'}></textarea>`:''}</div>`;
          }).join('')}</fieldset>`;
      }).join('');
      panel.onclick=event=>{
        const button=event.target.closest('[data-pr-tune],[data-pr-restore]');
        if(!button)return;
        const i=Number(button.dataset.prTune??button.dataset.prRestore),box=$('psTune-'+i);
        if(button.dataset.prTune!==undefined){
          box.hidden=!box.hidden;button.setAttribute('aria-expanded',String(!box.hidden));return;
        }
        const original=creating?sample(origin.blocks[from+i]):old.slots[i];
        changes.delete(from+i);
        const key=original.type==='layout'?'color':original.type==='interactive'?'effect':'decoration';
        slots[i][key]=structuredClone(original[key]||{});
        box.innerHTML=designControls(slots[i])+button.outerHTML;
        $('psLegend-'+i).textContent=label(slots[i]);
        $('psPartShape').textContent=describe(slots);
        updatePreview();
      };
      panel.onchange=event=>{
        const field=event.target.closest('[data-pr-style]');if(!field)return;
        if(!field.checkValidity()){field.reportValidity();return;}
        const i=Number(field.closest('.pr-tune').id.split('-')[1]),s=slots[i],k=field.dataset.prStyle;
        let update;
        if(s.type==='layout'||s.type==='interactive')update={[k]:field.value};
        else{
          const paint={...s.decoration};
          if(!field.value)delete paint[k];
          else paint[k]=field.type==='number'?Number(field.value):field.value;
          update={decoration:design.paint(paint)};
        }
        changes.set(from+i,update);Object.assign(s,update);
        $('psLegend-'+i).textContent=label(s);
        $('psPartShape').textContent=describe(slots);
        updatePreview();
      };
      for(const [i,s] of slots.entries())for(const f of fields(s)){
        const id=i+'-'+f.key;
        const input=$('psField-'+id),mode=$('psMode-'+id),fixed=$('psFixed-'+id);
        const saveChoice=()=>{
          const value=input.value.trim(),choice={};
          if(value&&value!==f.label)choice.name=value;
          if(mode?.value==='fixed')choice.fixed=fixed.value;
          inputs[i][f.key]=choice;
          updatePreview();
        };
        input.oninput=saveChoice;
        if(mode){
          if(mode.value==='fixed')fixed.value=inputs[i][f.key].fixed;
          let initialized=!fixed.hidden;
          mode.onchange=()=>{
            fixed.hidden=mode.value!=='fixed';
            if(!fixed.hidden&&!initialized){
              fixed.value=creating?originalText(origin.blocks[from+i],f.key):'';
              initialized=true;
            }
            saveChoice();
            if(!fixed.hidden)fixed.focus();
          };
          fixed.oninput=saveChoice;
        }
      }
      updatePreview();
    }
    function chooseLength(){
      const count=Number($('psPartLength').value);
      slots=sampleGroup(origin.blocks.slice(from,from+count));
      $('psPartShape').textContent=count?describe(slots):'此处含自由 HTML、实验效果、占位文字或超过 12 项的组合。请选择其他位置。';
      renderFields();
    }
    function chooseStart(initialEnd){
      const requested=Number($('psPartStart').value);
      from=rangeAt(requested).start;
      $('psPartStart').value=String(from);
      let options='',count=0;
      for(let i=from;i<Math.min(from+12,origin.blocks.length);i++){
        const slot=sample(origin.blocks[i]);if(!slot)break;
        if(rangeAt(i).end!==i)continue;
        const n=i-from+1;
        options+=`<option value="${n}">${i+1} · ${e(label(slot))}</option>`;
        if(!count||i<=initialEnd)count=n;
      }
      $('psPartLength').innerHTML=options||'<option value="0">无法选取</option>';
      $('psPartLength').value=String(count);
      chooseLength();
      status(initialEnd>=from+count?'只带入前 '+count+' 项连续内容，每次最多 12 项。':'',false);
    }
    if(creating){
      $('psPartStart').value=String(start);
      $('psPartStart').onchange=()=>chooseStart();
      $('psPartLength').onchange=()=>{chooseLength();status('');};
      for(const id of ['psPartOriginal','psPartPreview'])on(id,()=>{
        showOriginal=id==='psPartOriginal';
        $('psPartOriginal').setAttribute('aria-pressed',String(showOriginal));
        $('psPartPreview').setAttribute('aria-pressed',String(!showOriginal));
        updatePreview();
      });
      chooseStart(end);
    }else{
      slots=structuredClone(old.slots);
      $('psPartShape').textContent=describe(slots);
      renderFields();
      if(session.importing&&fixedCount(old))status('文件内有 '+fixedCount(old)+' 处固定文字，请核对后再导入。');
    }
    if(session.saved)status('已保存「'+session.saved+'」。在左侧选择组件即可填写。',false);
    on('psSavePart',()=>{
      const name=$('psPartName').value.trim(),category=$('psPartCategory').value.trim();
      if(!name){$('psPartName').focus();status('请输入组件名称。');return;}
      const bad=$('psFieldEditor').querySelector('[data-pr-style]:invalid');
      if(bad){
        const box=bad.closest('.pr-tune');
        if(box.hidden)box.parentElement.querySelector('[data-pr-tune]').click();
        bad.reportValidity();return;
      }
      try{
        verifyCurrent(origin,serial);
        const previous=old&&!session.copy&&!session.importing?old:undefined;
        const item={...(previous||{id:uid()}),name,category:category||undefined,slots,fields:inputs};
        store(item,previous);
        open(selection,{saved:name});
      }catch(error){status(error.message);}
    });
  }
  function unusedName(name,items){
    for(let i=1;;i++){
      const suffix=' 副本'+(i>1?i:'');
      const candidate=name.slice(0,30-suffix.length)+suffix;
      if(!items.some(v=>v.name===candidate))return candidate;
    }
  }
  function share(item,back){
    const clean=recipe(item),count=fixedCount(clean);
    const sanitized=structuredClone(clean);
    for(const spec of sanitized.fields||[])for(const f of Object.values(spec))delete f.fixed;
    const safe=recipe(sanitized);
    dialog('分享组件',`<div class="pr-grid pr-two">
      <section class="pr-editor"><h3>${e(item.name)}</h3>
        <p class="pr-note">文件会带上组件名称、分类、字段名与版式。照片留在原稿里。</p>
        ${count?`<label class="pr-include"><input type="checkbox" id="psKeepFixed">同时分享 ${count} 处固定文字</label>
          <p class="pr-note">不勾选时，这些位置会改为每篇替换。</p>`:''}
      </section>${preview('只导出本地文件，需自行发给他人。')}</div>`,
      `${statusBar}<button id="psPartBack">返回</button><button class="primary" id="psPartDownload">${icon('Download')}导出组件</button>`,'ps-part-editor');
    const shared=()=>$('psKeepFixed')?.checked?clean:safe;
    const show=()=>{showExample(example(shared()));$('psPreviewHint').textContent='示意图与占位文字不会写入文件。';};
    $('psPartPaper').previousElementSibling.textContent='分享预览';
    if(count)$('psKeepFixed').onchange=show;
    on('psPartBack',back);
    on('psPartDownload',()=>{
      downloadText(item.name+'.part.json',JSON.stringify({format,...shared()},null,2),'application/json');
      status('已发起导出。请在下载位置查看组件文件。',false);
    });
    show();
  }
  function fill(item,back){
    const serial=editSerial,source=draft,assets={};
    const anchor=position(),anchorId=selected,end=rangeAt(anchor).end;
    let loading=0;
    const win=dialog(item.name,`<div class="pr-grid pr-two"><div class="pr-editor ps-parts-form">${item.slots.map((s,i)=>{
      return `<fieldset><legend>${i+1}　${e(label(s))}</legend>
        ${fields(s).map(f=>{
          const choice=item.fields?.[i][f.key];
          const name=e(choice?.name||f.label);
          if(f.key==='photo')return `<label>${name}${s.type==='interactive'?'（至少 2 张）':''}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="上传${name}" ${s.type==='interactive'?'multiple':''} data-photo="${i}"></label>`;
          if(hasFixed(choice))return `<div class="pr-constant"><small>${name} · 固定</small><p>${e(choice.fixed||'留空')}</p></div>`;
          const id='psSlot-'+i+'-'+f.key;
          return `<label>${name}${hasPhoto(s)?'（选填）':''}${f.multiline?`<textarea class="input" id="${id}" rows="2" placeholder="${f.key==='rows'?'每行填写 左列｜右列':''}"></textarea>`:`<input class="input" id="${id}">`}</label>`;
        }).join('')}</fieldset>`;
    }).join('')}</div>${preview('未填写的内容以示例代替。')}</div>`,`${statusBar}<button id="psPartBack">返回</button><button class="primary" id="psInsertPart">插入正文</button>`,'ps-part-editor');
    on('psPartBack',back);
    const values=()=>item.slots.map((s,i)=>Object.fromEntries(fields(s).filter(f=>f.key!=='photo').map(f=>{
      const choice=item.fields?.[i][f.key];
      return [f.key,hasFixed(choice)?choice.fixed:$('psSlot-'+i+'-'+f.key).value];
    })));
    function trial(){
      try{
        const data=values();
        const complete=data.every((v,i)=>!hasPhoto(item.slots[i])||assets[i]?.length);
        if(complete){
          try{showExample(material(data));$('psPreviewHint').textContent='插入后仍可在正文里单独编辑。';return;}
          catch{/* Use examples while part of a required field is being entered. */}
        }
        showExample(example(item,data,assets));
        $('psPreviewHint').textContent='尚未填完，预览中包含示例内容。';
      }catch(error){$('psPartPaper').replaceChildren();$('psPreviewHint').textContent=error.message;}
    }
    function material(data){
      const media={};
      const files=item.slots.map((s,i)=>(assets[i]||[]).map(pic=>{const id=uid();media[id]=pic;return id;}));
      return {blocks:materializeGroup(item.slots,data,files),assets:media};
    }
    document.querySelector('.ps-parts-form').oninput=ev=>{if(ev.target.type!=='file')trial();};
    for(const input of $$('[data-photo]'))input.onchange=async()=>{
      const i=input.dataset.photo;
      input.disabled=true;loading++;delete assets[i];$('psInsertPart').disabled=true;
      try{
        const photos=await Promise.all([...input.files].map(readImage));
        if(win.active()){assets[i]=photos;status('');}
      }catch(error){if(win.active())status(error.message);}
      finally{
        input.disabled=false;loading--;
        if(win.active()){$('psInsertPart').disabled=!!loading;trial();}
      }
    };
    trial();
    on('psInsertPart',()=>{
      if(loading)return;
      try{
        verifyCurrent(source,serial);
        if(selected!==anchorId)throw Error('插入位置已经变化，请重新选择。');
        const {blocks,assets:media}=material(values());
        validateProject(createDraft({blocks,assets:media}),papersailCore.projectFormat);
        modal.close();
        window.paperSelection?.clear();
        mutate(()=>{
          if(end>anchor)selected=source.blocks[end].id;
          Object.assign(draft.assets,media);
          placeBlocks(blocks);
        });
        jump(selected);
      }catch(error){status(error.message);}
    });
  }
  return {open,quick:item=>fill(recipe(item),()=>modal.close()),arrange:(...args)=>paperPhotoLayout.arrange(...args),list,sample,store,materialize,sampleGroup,safeArrangement,materializeGroup};
})();
