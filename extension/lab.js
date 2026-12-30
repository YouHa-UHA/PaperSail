// Resolve bundled paths to original bytes only for transfer and portable exports.
const labEffects = {
  open:['点击展开','轻触封面一次，向下展开全部图片。','M4 9V4h16v5H4Zm3 4h10m-8 4 3 3 3-3'],
  tapFold:['展开与收起','轻触封面可展开或收起。等动画结束再点，第 5 次后保持展开。','M5 12h14M8 7l4-4 4 4m-8 10 4 4 4-4'],
  tapPage:['点击切换','轻触图片向后翻一张，最后停在末张。点击重播可从头预览。','M3 5h14v11H3zm4 15h14V9M9 8l3 2.5L9 13'],
  tapStack:['轻触叠放','每次叠上下一张，叠完后保留最后的画面。点击重播可重新预览。','M5 3l15 3-3 14-15-3zM7 8l14-2 1 14-13 2z'],
  toggle:['展开与收起','轻触封面展开，再点封面收起。','M5 12h14M8 7l4-4 4 4m-8 10 4 4 4-4'],
  gallery:['左右滑动','在图上横滑或按住 Shift 滚动。','M6 5h12v14H6zM2 7v10M22 7v10'],
  switch:['点击切换','轻触图片逐张翻看，末张回到首张。','M3 5h14v11H3zm4 15h14V9M9 8l3 2.5L9 13'],
  overlay:['相片叠放','轻触相片叠上下一张，末张回到首张。','M5 3l15 3-3 14-15-3zM7 8l14-2 1 14-13 2z'],
  carousel:['自动轮播','自动横向轮换，重播可从第一张开始。','M3 4h18v13H3zM9 8l5 2.5L9 13M8 21h1m3 0h1m3 0h1'],
  fade:['淡入淡出','图片自动交替，适合相同比例的照片。','M4 4h16v16H4zM8 8v8m4-10v12m4-11v10'],
  magazine:['双栏画册','首图通栏，后续照片两列排列。','M3 4h18v6H3zM3 14h7v6H3zm11 0h7v6h-7z'],
  static:['纵向原图','所有图片依次铺开，适合保留完整内容。','M4 3h16v7H4zm0 11h16v7H4z']
};
const catalog = new Map(window.papersailUnion.departments.flatMap(dept=>dept.photos.map(p=>[p.path,p])));
function assetPreview(pic) {
  return catalog.get(pic.dataUrl)?.preview || pic.dataUrl;
}
async function withOriginals(doc) {
  const assets={...doc.assets};
  const loads=new Map();
  for (const [id,pic] of Object.entries(assets)) {
    if (!catalog.has(pic.dataUrl)) continue;
    const path=pic.dataUrl;
    if (!loads.has(path)) {
      try {
        const response=await fetch(path);
        if (!response.ok) throw Error();
        const file=await response.blob();
        const data=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);
          reader.onerror=reject;
          reader.readAsDataURL(file);
        });
        if (!imageURL.test(data)) throw Error();
        loads.set(path,data);
      } catch {
        throw Error('未能读取原图“'+pic.name+'”，请用纸帆客户端或扩展打开完整样稿。');
      }
    }
    assets[id]={...pic,dataUrl:loads.get(path)};
  }
  return {...doc,assets};
}
function labItems(group) {
  return group.photos.map(p=>({id:uid(),photo:{name:p.name+'.png',width:p.width,height:p.height,dataUrl:p.path}}));
}
function labBlock(id,text,effect,items,assets) {
  const pictures=items.map(({id,photo})=>{assets[id]=photo;return id;});
  return {type:'interactive',id,text,effect,pictures};
}
function unionDraft(effect='open') {
  const {title,digest,intro,departments}=window.papersailUnion;
  const doc=createDraft({title,digest,blocks:[block('p',intro)]});
  for (const dept of departments) {
    doc.blocks.push(labBlock(uid(),dept.name,effect,labItems(dept),doc.assets));
  }
  return doc;
}

async function recordWrite(result) {
  if (!result.source) return '';
  try {
    await labReport.record({...result.source,id:draft.id});
    return '';
  } catch { return '正文诊断未能保存在本机，请检查可用空间。'; }
}
// Keep checks next to the existing confirmation. A return to editing always
// discards the old target confirmation, including when the editor cancels.
function pictureReview(doc,returnToEditor) {
  const groups=doc.blocks.filter(b=>b.type==='interactive');
  if (!groups.length) return null;
  const {experimental,upgrades,alternatives,photoAdvice}=papersailEffects;
  const panel=document.createElement('div');
  panel.className='picture-review';
  const list=document.createElement('details');
  const summary=document.createElement('summary');
  list.append(summary);
  let legacy=0,mixed=0;
  groups.forEach((b,index)=>{
    const old=experimental.includes(b.effect);
    const advice=photoAdvice(b.effect,b.pictures.map(id=>doc.assets[id]));
    const effect=labEffects[b.effect][0];
    const name=b.text.trim()||effect;
    const line=document.createElement('button');
    line.type='button';
    line.dataset.reviewPicture=b.id;
    const caption=document.createElement('b');
    caption.textContent=b.text.trim()||'第 '+(index+1)+' 组 · '+effect;
    caption.title=name;
    const meta=document.createElement('small');
    const prefix=(name===effect?'':effect+' · ')+b.pictures.length+' 张';
    if (old) {
      legacy++;
      const key=labPictureIssue(upgrades[b.effect],b.pictures.length)?alternatives[b.effect]:upgrades[b.effect];
      meta.textContent=prefix+' · 旧版失效，可改用'+(key===upgrades[b.effect]?'新版':'')+'「'+labEffects[key][0]+'」';
    } else {
      if (advice) mixed++;
      meta.textContent=prefix+(advice?' · 画幅差异大，可能留白':'');
    }
    if (old || advice) line.classList.add('attention');
    line.append(caption,meta);
    line.insertAdjacentHTML('beforeend',icon('ChevronRight'));
    line.setAttribute('aria-label','编辑第 '+(index+1)+' 组 '+name+'，'+meta.textContent);
    line.onclick=async()=>{
      if (!line.isConnected || !await returnToEditor()) return;
      const block=draft?.blocks.find(item=>item.id===b.id);
      if (draft?.id!==doc.id || block?.type!=='interactive' || !part(b.id)) {
        toast('稿件已改变，请重新选择组件。');return;
      }
      jump(b.id);
      openLab(block);
    };
    list.append(line);
  });
  const notes=[];
  if (legacy) notes.push(legacy+' 组旧版互动在微信保存重开后实测失效。');
  if (mixed) notes.push(mixed+' 组图片比例差异较大，可能留白。');
  if (notes.length) {
    const warning=document.createElement('p');
    warning.className='attention';
    warning.textContent=notes.join('');
    panel.append(warning);
    list.open=true;
  }
  const note=document.createElement('p');
  note.textContent=manualEffectNote(doc)||'保存草稿并重新打开后，请用手机预览组图。';
  summary.textContent='查看或调整 '+groups.length+' 组图片';
  panel.append(note,list);
  return panel;
}

function openLab(existing) {papersailComponents.open(existing);}
// A drag is local to this open editor. Never consume another window's drag as a reorder.
function bindPictureDrag(container,list,move,append) {
  let source=null,marker=null;
  const clear=()=>{
    marker?.classList.remove('before','after');
    marker=null;
  };
  function end(){
    clear();
    source?.classList.remove('dragging');
    source=null;
    container.classList.remove('adding');
  }
  list.ondragstart=event=>{
    const row=event.target.closest('[data-index]');
    if (!row || container.inert) return event.preventDefault();
    source=row;
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData('application/x-papersail-row',row.dataset.index);
    row.classList.add('dragging');
  };
  list.ondragend=end;
  container.ondragover=event=>{
    event.preventDefault();
    clear();
    if (container.inert) return;
    if (event.dataTransfer.types.includes('Files')) {
      event.dataTransfer.dropEffect='copy';
      container.classList.add('adding');
    } else if (source?.isConnected) {
      const row=event.target.closest('[data-index]');
      if (!row || row===source) return;
      event.dataTransfer.dropEffect='move';
      marker=row;
      row.classList.add(+row.dataset.index<+source.dataset.index?'before':'after');
    }
  };
  container.ondragleave=event=>{
    if (container.contains(event.relatedTarget)) return;
    clear();
    container.classList.remove('adding');
  };
  container.ondrop=event=>{
    event.preventDefault();
    const from=source,to=event.target.closest('[data-index]');
    end();
    if (container.inert) return;
    if (event.dataTransfer.files.length) append([...event.dataTransfer.files]);
    else if (from?.isConnected && to && list.contains(to)) move(+from.dataset.index,+to.dataset.index);
  };
}

function openPictureEditor(existing,initial,back,resume) {
  const anchor=draft.id,at=existing?.id||selected;
  let items=existing?existing.pictures.map(id=>({id,photo:draft.assets[id]})):(resume?.items||[]);
  let effect=initial;
  const {stable,manual,experimental,alternatives,upgrades}=window.papersailEffects;
  const groups={stable,manual,experimental};
  const category=key=>experimental.includes(key)?'experimental':manual.includes(key)?'manual':'stable';
  const recent={stable:stable[0],manual:manual[0],experimental:experimental[0]};
  let shown;
  const id=existing?.id || uid();
  const number=draft.blocks.filter(b=>b.type==='interactive').length;
  let replace=-1;
  const lab=papersailComponents.frame(existing?'编辑组图':'插入组图','picture-editor',`
    <div class="lab-layout">
      <div class="lab-options">
        <h3>组图版式</h3>
        <div class="lab-groups" role="group" aria-label="组件分区">
          <button id="labStable" aria-controls="effects">常用</button>
          <button id="labTouch" aria-controls="effects">轻触互动</button>
          <button id="labExperimental" hidden aria-controls="effects">旧版</button>
        </div>
        <p id="labStatus" role="status"></p>
        <div id="effects"></div>
      </div>
      <div class="lab-stage">
        <div class="lab-bar"><b id="labEffect"></b><button id="labReset" class="flat">${icon('RotateCcw')}重播</button></div>
        <div id="labScreen"><div id="labPreview"></div></div>
        <p id="labHint"></p>
      </div>
      <div class="lab-inspector">
        <div class="lab-fields">
          <h3>图片与文字</h3>
          <label>小标题<input type="text" id="labTitle" placeholder="可留空"></label>
          <div id="labPrompt">
            <div><label for="labGesture">读者提示</label><label><input type="checkbox" id="labHideHint">隐藏</label></div>
            <input type="text" id="labGesture" maxlength="32">
          </div>
          <div class="lab-bar"><b id="picCount"></b>
          <button id="labUndo" hidden class="flat" title="撤销上一步图片调整">${icon('Undo2')}撤销</button>
          <button id="useOwn" class="flat">全部替换</button></div>
          <div id="labList"></div>
          <p class="image-empty" id="imageEmpty">示例仅供预览，请添加至少两张自己的图片。</p>
          <button id="labAdd" class="outline wide">${icon('ImagePlus')}添加图片</button>
          <p class="lab-drop-hint">拖入图片可添加，拖动图片可排序</p>
          <input type="file" id="labPick" accept="image/jpeg,image/png,image/webp,image/gif" hidden multiple>
        </div>
        <div class="lab-submit">
          <div id="labWarning" hidden>
            <b>${icon('CircleAlert')}微信手机预览未通过</b>
            <p>保存重开后，点击交互失效。</p>
            <button id="labUpgrade"></button>
            <button id="labAlternative"></button>
          </div>
          ${existing && number>1?`<label><input id="allEffects" type="checkbox">同步版式到全部 ${number} 个组件</label>`:''}
          <p id="labAdvice" role="status" hidden></p>
          <p id="labError" role="alert"></p>
          <button class="primary wide" id="labApply">${existing?'更新组件':'插入当前稿'}</button>
        </div>
      </div>
    </div>`,back && (()=>{resume.items=items;resume.text=title.value;resume.previous=previous;resume.prompts=prompts;back();}));
  const title=$('labTitle');
  title.value=existing?existing.text:(resume?.text||'');
  const prompts=resume?.prompts || new Map();
  const gesture=$('labGesture'),hide=$('labHideHint');
  if (existing?.gestureHint!==undefined) prompts.set(initial,{text:existing.gestureHint,hidden:existing.gestureHint===''});
  function promptData(){
    if (!labDefaultHint(effect)) return {};
    if (hide.checked) return {gestureHint:''};
    return gesture.value.trim()?{gestureHint:gesture.value.trim()}:{};
  }
  function changePrompt(){
    prompts.set(effect,{text:gesture.value,hidden:hide.checked});
    gesture.disabled=hide.checked;
    render();
  }
  gesture.oninput=hide.onchange=changePrompt;
  function selectEffect(next) {
    effect=next;
    const prompt=prompts.get(effect);
    gesture.value=prompt?.text||'';
    gesture.placeholder=labDefaultHint(effect);
    $('labPrompt').hidden=!gesture.placeholder;
    hide.checked=gesture.disabled=!!prompt?.hidden;
    const group=category(effect);
    const unsafe=group==='experimental';
    recent[group]=effect;
    if (unsafe) {
      $('labExperimental').hidden=false;
      recent.manual=upgrades[effect];
    }
    if (shown!==group) {
      shown=group;
      lab.dataset.group=group;
      $('labStable').setAttribute('aria-pressed',group==='stable');
      $('labTouch').setAttribute('aria-pressed',group==='manual');
      $('labExperimental').setAttribute('aria-pressed',unsafe);
      $('labStatus').innerHTML=unsafe?icon('CircleAlert')+'仅供手动试验，AI 不使用':group==='manual'?icon('Smartphone')+'请在微信手机预览中核对':icon('CircleCheck')+'样例已通过手机预览';
      $('effects').innerHTML=groups[group].map(key=>{
        const [label,,path]=labEffects[key];
        return `<button data-effect="${key}"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>${label}</button>`;
      }).join('');
    }
    $('labWarning').hidden=!unsafe;
    if (unsafe) {
      $('labAlternative').textContent='改用「'+labEffects[alternatives[effect]][0]+'」';
      $('labUpgrade').textContent='试用新版「'+labEffects[upgrades[effect]][0]+'」';
    }
    $('labApply').textContent=unsafe?(existing?'保留实验效果并更新':'插入实验组件'):(existing?'更新组件':'插入当前稿');

    for (const button of $$('#effects button')) button.setAttribute('aria-pressed',button.dataset.effect===effect);
  }
  function batchIssue() {
    if (!$('allEffects')?.checked) return '';
    const count=draft.blocks.filter(b=>b.type==='interactive' && b.id!==id && labPictureIssue(effect,b.pictures.length)).length;
    if (count) return count+' 组图片数量不符，请取消同步或改用其他版式。';
    const custom=draft.blocks.some(b=>b.type==='interactive' && b.id!==id && b.effect!==effect && b.gestureHint);
    return custom?'其他组有自定义读者提示，请取消同步，逐组调整。':'';
  }
  function photoRole(i){
    if (['tapFold','open','toggle'].includes(effect)) return i?'展开后':'封面';
    if (effect==='magazine' && !i) return '通栏';
    if (!i) return '首图';
    if (['tapPage','tapStack'].includes(effect) && i===items.length-1) return '末图';
    return '第 '+(i+1)+' 张';
  }
  function render() {
    const issue=labPictureIssue(effect,items.length);
    const conflict=batchIssue();
    const [min,max]=labPictureLimits(effect);
    const count=items.length;
    const tooMany=count>max;
    const advice=!issue?papersailEffects.photoAdvice(effect,items.map(item=>item.photo)):'';
    $('labAdvice').hidden=!advice;
    $('labAdvice').textContent=advice;
    $('labError').textContent=count && issue?(tooMany?'多了 '+(count-max)+' 张，可移除或改用其他版式。':'还需添加 '+(min-count)+' 张图片。'):conflict;
    for (const row of list.children) {
      const i=+row.dataset.index,{width,height}=items[i].photo;
      row.querySelector('small').textContent=(i>=max?'超出张数':photoRole(i))+' · '+width+'×'+height;
    }
    $('labEffect').textContent=labEffects[effect][0]+(items.length?'':' · 示例');
    $('picCount').textContent='图片 · '+count+(Number.isFinite(max)?' / '+max:' 张');
    $('labHint').textContent=labEffects[effect][1];
    $('imageEmpty').textContent=effect==='tapFold'?'第一张为封面，第二张为展开内容。':
      manual.includes(effect)?'请添加 2 至 9 张图片。建议使用相近的画幅。':'示例仅供预览，请添加至少两张自己的图片。';
    $('labScreen').scrollTop=0;
    $('labApply').disabled=!!issue || !!conflict;
    $('labReset').disabled=!!items.length && !!issue;
    if (count && issue) {
      // Show the selected originals, never a partial rendering with extra photos dropped.
      const fallback=effect==='tapFold'?'open':'gallery';
      const action=tooMany?'保留全部图片，改用「'+labEffects[fallback][0]+'」':'继续添加图片';
      const thumbs=items.slice(0,6).map(({photo})=>'<img alt="" src="'+e(assetPreview(photo))+'">').join('');
      $('labPreview').innerHTML=`<div class="lab-mismatch">
        <div>${thumbs}</div><b>已选 ${count} 张图片</b>
        <p>${e(issue)}</p><button id="labResolve" class="outline">${action}</button>
      </div>`;
      on('labResolve',()=>{
        if (!tooMany) return pick(-1);
        selectEffect(fallback);
        render();
      });
      return;
    }
    try {
      const photos=items.length?items.map(({photo})=>({...photo,url:assetPreview(photo)})):papersailComponents.images.slice(0,effect==='tapFold'?2:undefined);
      $('labPreview').innerHTML=renderLabBlock({id,text:title.value,effect,...promptData()},photos,true);
    } catch (error) {
      $('labApply').disabled=true;
      $('labPreview').textContent=error.message;
    }
  }
  const list=$('labList'),layout=lab.querySelector('.lab-layout');
  let previous=resume?.previous;
  function remember(){
    previous=items.slice();
  }
  function move(from,to){
    if (from===to || from<0 || to<0 || from>=items.length || to>=items.length) return;
    remember();
    items.splice(to,0,...items.splice(from,1));
    refresh(to);
  }
  function refresh(focusAt) {
    $('useOwn').hidden=!items.length;
    $('imageEmpty').hidden=!!items.length;
    $('labUndo').hidden=!previous;
    list.innerHTML=items.map(({photo},n)=>`<div data-index="${n}" draggable="true">
      <i class="lab-grip" aria-hidden="true" title="拖动排序"></i>
      <button class="thumb" data-act="replace" title="替换图片" aria-label="替换第 ${n+1} 张"><img alt="" draggable="false" src="${assetPreview(photo)}"></button>
      <button data-act="replace" class="lab-name" title="替换 ${e(photo.name)}"><span>${e(photo.name.replace(/\.[^.]+$/,''))}</span><small></small></button>
      <button data-act="up" aria-label="上移" ${n===0?'disabled':''}>${icon('ArrowUp')}</button>
      <button data-act="down" aria-label="下移" ${n===items.length-1?'disabled':''}>${icon('ArrowDown')}</button>
      <button data-act="remove" aria-label="移除">${icon('X')}</button></div>`).join('');
    render();
    if (focusAt!=null) list.children[focusAt]?.scrollIntoView({block:'nearest'});
  }
  const pick=index=>{
    replace=index;
    $('labPick').value='';
    $('labPick').multiple=index<0;
    $('labPick').click();
  };
  on('labUndo',()=>{
    if (!previous) return;
    items=previous;
    previous=null;
    refresh();
  });
  on('labAdd',()=>pick(-1));
  on('useOwn',()=>pick(-2));
  async function addPhotos(files,target) {
    if (!files.length || layout.inert) return;
    layout.inert=true;
    try {
      const photos=await Promise.all(files.map(readImage));
      if (!list.isConnected || !lab.open) return;
      const added=photos.map(photo=>({id:uid(),photo}));
      remember();
      if (target===-2) items=added;
      else if (target===-1) items.push(...added);
      else items.splice(target,1,...added);
      refresh(target===-1?items.length-1:Math.max(target,0));
    } catch (error) { if (list.isConnected && lab.open) $('labError').textContent=error.message; }
    finally { layout.inert=false; }
  }
  $('labPick').onchange=event=>addPhotos([...event.target.files],replace);
  bindPictureDrag(layout,list,move,files=>addPhotos(files,-1));
  on('labList',event=>{
    const btn=event.target.closest('button');
    if (!btn || btn.disabled) return;
    const n=Number(btn.closest('[data-index]').dataset.index);
    const act=btn.dataset.act;
    if (act==='replace') return pick(n);
    if (act==='remove') {
      remember();
      items.splice(n,1);
      refresh(Math.min(n,items.length-1));
    } else {
      const to=n+(act==='up'?-1:1);
      move(n,to);
      const next=list.children[to]?.querySelector('[data-act="'+act+'"]');
      (next?.disabled?list.children[to].querySelector('.lab-name'):next)?.focus({preventScroll:true});
    }
  });
  on('effects',event=>{
    const next=event.target.closest('[data-effect]');
    if (next) {selectEffect(next.dataset.effect);render();}
  });
  on('labStable',()=>{selectEffect(recent.stable);render()});
  on('labTouch',()=>{selectEffect(recent.manual);render()});
  on('labUpgrade',()=>{selectEffect(upgrades[effect]);render()});
  if ($('allEffects')) $('allEffects').onchange=render;
  on('labExperimental',()=>{selectEffect(recent.experimental);render()});
  on('labAlternative',()=>{selectEffect(alternatives[effect]);render()});
  title.oninput=render;
  on('labReset',render);
  on('labApply',()=>{
    if (labPictureIssue(effect,items.length) || batchIssue()) return;
    if (draft.id!==anchor || selected!==at || (existing && current()!==existing)) {
      $('labError').textContent='稿件已改变，请重新选择。';return;
    }
    const all=$('allEffects')?.checked;
    mutate(()=>{
      const component=labBlock(id,title.value.trim(),effect,items,draft.assets);
      Object.assign(component,promptData());
      if (existing) draft.blocks[position()]=component;
      else placeBlocks([component]);
      if (all) for (const b of draft.blocks) if (b.type==='interactive') b.effect=effect;
    });
    lab.close();
    jump(selected);
  });
  selectEffect(effect);
  refresh();
}
