// A design is a recipe, never an earlier draft stripped of a few fields.
window.paperEditions=(()=>{
  'use strict';
  const core=papersailCore.editions;
  const {mini,paper,gallery,describe,bindingPanel,bindingForm,customize}=editionPanel;
  async function addDesign(design){
    const id=uid();
    await library.changeEdition({action:'add',id,design});
    return id;
  }
  const built=core.builtins();
  const editionIds=new WeakMap();
  const label=layout=>layout==='card'?'图文卡片':'简洁预告';
  const isBuilt=id=>built.some(item=>item.id===id);
  const select=(state,id=state.defaultId)=>{
    const item=state.items.find(entry=>entry.id===id);
    if (!item) throw Error('找不到这份样刊，请重新选择。');
    editionIds.set(item.design,item.id);
    return item.design;
  };
  async function find(id){return select(await library.editions(),id)}
  // Only assign roles for this shipped fixture. Never guess based on article text.
  const roles={b0:'hero',b1:'intro',b2:'intro',b3:'outline',b14:'speaker',b15:'portrait',b20:'scheduleHeading',b21:'schedule',b22:'closing'};
  for (const b of window.sampleArticle.blocks) if (roles[b.id]) b.role=roles[b.id];
  window.sampleArticle.edition={...structuredClone(built[0].design),
    order:['intro','outline','speaker','schedule','registration']};

  function currentDesign(doc){
    // A linked 1.3 lecture always used the built-in brief layout.
    const original=doc.edition||built[0].design;
    const style=Object.fromEntries(Object.keys({...defaults,face:'',classes:{}}).filter(key=>doc.style[key]!==undefined).map(key=>[key,doc.style[key]]));
    return core.readEdition({...original,style});
  }
  function trial(doc,design,first=design.scheduleFirst) {
    if (!doc.edition) throw Error('当前稿件缺少讲座字段。请在稿件库选择「从样刊新建」。');
    const order=core.chapterOrder(design,first);
    const edition=core.readEdition({...design,order,scheduleFirst:first,signature:doc.edition.signature,slots:doc.edition.slots});
    const same=core.chapterOrder(doc.edition).every((key,i)=>key===order[i]);
    const blocks=same?doc.blocks.slice():core.arrangeChapters(doc.blocks,order,false,b=>!!papersailLayouts.source(b),doc.edition.slots);
    return {...doc,blocks,edition,style:{...edition.style}};
  }
  function problem(doc){
    const opaque=doc.blocks.find(b=>b.type==='html'&&!papersailLayouts.source(b));
    if(opaque) return '「'+(opaque.text.trim().slice(0,20)||'自定义 HTML')+'」还无法分离设计与内容。请先处理这段 HTML。';
    if(!doc.edition)return '这篇稿件缺少讲座字段。请在稿件库点「从样刊新建」，填入本期资料后再试排。';
    if(doc.blocks.filter(b=>b.role==='schedule').length!==1 || !doc.blocks.some(b=>b.role==='portrait' && b.type==='profile'))
      return '缺少可识别的时间地点栏或主讲人卡片，请检查稿件。';
    return '';
  }

  // Dialog helpers are local to this workflow. The editor and library keep
  // their own selection and navigation while the native dialog is open.
  function shell(id,title,body){
    const win=document.createElement('dialog');
    win.id=id;
    win.className='edition-ui';
    win.setAttribute('aria-labelledby',id+'Title');
    win.innerHTML=`<header><h2 id="${id}Title">${e(title)}</h2><div class="push"></div>
      <button class="flat" data-dismiss aria-label="关闭">${icon('X')}</button></header>${body}`;
    document.body.append(win);
    win.addEventListener('close',()=>win.remove(),{once:true});
    win.querySelectorAll('[data-dismiss]').forEach(b=>b.onclick=()=>win.close());
    win.oncancel=event=>{if(win.inert)event.preventDefault()};
    win.showModal();
    return win;
  }
  function ask({title,name,info='',allowSign=false,signature='',action='保存',remove=false,slots=[],commit}){
    if($('editionForm'))return;
    const win=shell('editionForm',title,`<form>
      <div class="edition-form-fields">
        ${info}
        ${remove?'':`<label>样刊名称<input class="input" id="editionName" maxlength="30" placeholder="例如 海岸讲堂" value="${e(name||'')}" autocomplete="off" required></label>`}
        ${bindingPanel(slots,false)}
        ${allowSign?`<label class="edition-check"><input id="editionKeep" type="checkbox">保留固定署名</label>
          <input class="input" id="editionSignature" aria-label="固定署名" maxlength="48" value="${e(signature)}" placeholder="请填写固定署名" hidden>`:''}
        <p class="edition-alert" role="alert"></p>
      </div>
      <footer><button type="button" class="flat" data-dismiss>取消</button><button type="submit" id="editionConfirm" class="${remove?'danger outline':'primary'}">${action}</button></footer>
    </form>`);
    const one=q=>win.querySelector(q);
    const configured=bindingForm(win,slots,false);
    if(allowSign)one('#editionKeep').onchange=event=>{
      const enabled=event.target.checked;
      one('#editionSignature').hidden=!enabled;
      if(enabled)one('#editionSignature').focus();
    };
    one('form').onsubmit=async event=>{
      event.preventDefault();
      if(win.inert)return;
      win.inert=true;
      try{
        const sign=allowSign && one('#editionKeep').checked?one('#editionSignature').value.trim():'';
        if(allowSign && one('#editionKeep').checked && !sign)throw Error('请填写要保留的固定署名。');
        await commit(one('#editionName')?.value.trim(),sign,one('#keepComponents')?.checked,configured());
        win.close();
      }catch(error){one('.edition-alert').textContent=error.message;}
      finally{win.inert=false;}
    };
    one('#editionName')?.select();
  }
  const sizeControl=`<label class="edition-size"><select aria-label="试排宽度"><option>320</option><option selected>390</option><option>430</option></select> px</label>`;
  function frame(title,options,caption,footer){
    const win=shell('editionDialog',title,`<div class="edition-layout">
      <aside>${options}</aside>
      <section class="edition-stage"><div class="edition-toolbar"><span>${caption}</span>${sizeControl}</div>
        <div class="edition-scroll"><article id="editionPaper"></article></div>
      </section></div>
      <footer><span class="edition-feedback" role="status"></span><div class="push"></div>${footer}</footer>`);
    const one=q=>win.querySelector(q);
    const width=one('.edition-size select');
    width.onchange=()=>one('#editionPaper').style.width=width.value+'px';
    const status=(message,error=false)=>{
      one('.edition-feedback').textContent=message;
      one('.edition-feedback').classList.toggle('edition-alert',error);
    };
    const show=(doc,focus)=>{
      const panel=one('.edition-scroll');
      const scroll=panel.scrollTop;
      one('#editionPaper').innerHTML=paper(doc);
      const at=focus?doc.blocks.findIndex(b=>b.role===focus||doc.edition.slots?.[b.sampleSlot]?.section===focus):-1;
      const target=at<0?null:one('#editionPaper > section')?.children[at];
      if(focus==='hero')panel.scrollTop=0;
      else if(target)panel.scrollTop+=target.getBoundingClientRect().top-panel.getBoundingClientRect().top-26;
      else panel.scrollTop=scroll;
    };
    return {win,one,show,status};
  }
  async function browse(){
    if($('editionDialog'))return;
    const frameUI=frame('从样刊新建',`<div class="edition-browser">
      <div class="edition-bar"><h3>讲座预告</h3><button class="flat" id="editionImport">${icon('Import')}导入样刊</button></div>
      <input type="file" id="editionFile" hidden accept=".json">
      <div id="editionList"></div>
      <div id="editionActions"></div></div>`,
      '示例预览 · 海岸观察课','<div class="edition-buttons edition-library-buttons"><button class="flat" data-dismiss>取消</button><button id="useEdition" class="primary" disabled>用这个版式写下一期</button></div>');
    const {win,one,status,show}=frameUI;
    const {example,observe}=gallery(win);
    let state,active,serial=0,loading=0,editing=false;
    const display=async id=>{
      const stamp=++serial;
      active=id;
      const design=select(state,id),custom=!isBuilt(id),isDefault=state.defaultId===id;
      one('#useEdition').disabled=true;
      for(const btn of win.querySelectorAll('[data-edition]'))btn.setAttribute('aria-pressed',btn.dataset.edition===id);
      const manual=(design.slots||[]).filter(s=>!s.bind);
      one('#editionActions').innerHTML=`
        ${manual.length?'<p class="edition-note">本期可填 · '+e(lectureDesign.summary(manual))+'</p>':''}
        ${design.signature?'<p class="edition-note">固定署名　'+e(design.signature)+'</p>':''}
        <button class="outline" id="editionBind">${icon('LayoutTemplate')}调整版式与自动填入</button>
        <div>${isDefault?'':'<button class="flat" id="editionDefault">设为默认</button>'}
        <button class="flat" id="editionExport">导出</button>
        ${custom?'<button class="flat" id="editionRename">改名</button><button class="flat" id="editionRemove">移除</button>':''}</div>`;
      const change=async(action,name)=>{
        await library.changeEdition({action,id,name,before:design.name});
        await refresh(action==='remove'?undefined:id);
      };
      one('#editionBind').onclick=()=>{
        editing=true;
        serial++;
        customize(frameUI,example,design,addDesign,newId=>{
          editing=false;
          refresh(newId||id).then(()=>{
            one(newId?'#useEdition':'#editionBind')?.focus({preventScroll:true});
          }).catch(error=>status(error.message,true));
        });
      };
      if(!isDefault)one('#editionDefault').onclick=()=>change('default').catch(err=>status(err.message,true));
      one('#editionExport').onclick=()=>downloadText(design.name+'.sample.json',JSON.stringify(core.readEdition(design),null,2),'application/json');
      if(custom){
        one('#editionRename').onclick=()=>ask({title:'样刊改名',name:design.name,commit:name=>change('rename',name)});
        one('#editionRemove').onclick=()=>ask({title:'移除样刊？',remove:true,action:'移除',info:'<p>移除「'+e(design.name)+'」及其未生成的暂存资料。已有稿件不受影响。'+(isDefault?'本机默认将恢复为「简洁预告」。':'')+'</p>',commit:()=>change('remove')});
      }
      status('正在准备示例…');
      try{
        const doc=await example(design);
        if(stamp!==serial || !win.open)return;
        show(doc);
        one('.edition-scroll').scrollTop=0;
        status('默认样刊用于新建讲座预告，已有稿件保留原版式。');
        one('#useEdition').disabled=false;
      }catch(error){if(stamp===serial)status(error.message,true)}
    };
    async function refresh(preferred){
      const request=++loading;
      const loaded=await library.editions();
      if(request!==loading||!win.open||editing)return;
      state=loaded;
      one('#editionList').innerHTML=state.items.map(({id,design:d},i)=>{
        const count=d.slots?.filter(s=>s.bind).length;
        const subtitle=count?count+' 项自动填入':d.scheduleFirst?'时间在前':'导语在前';
        return (i===built.length?'<h3>我的样刊</h3>':'')+`<button data-edition="${e(id)}">
          ${mini}<span class="edition-info"><span><b>${e(d.name)}</b>
          ${state.defaultId===id?'<small class="edition-tag">默认</small>':''}</span>
          <small>${describe(d)}</small><small>${subtitle}</small></span></button>`;
      }).join('');
      const ready=display(state.items.some(row=>row.id===preferred)?preferred:state.defaultId);
      one('[data-edition][aria-pressed=true]')?.scrollIntoView({block:'nearest'});
      observe(state.items);
      await ready;
    }
    one('#editionList').onclick=event=>{
      const button=event.target.closest('[data-edition]');
      if(button&&!editing&&button.dataset.edition!==active)display(button.dataset.edition);
    };
    one('#useEdition').onclick=()=>{
      const d=select(state,active);win.close();openLecture(d);
    };
    const input=one('#editionFile');
    one('#editionImport').onclick=()=>{input.value='';input.click()};
    input.onchange=async()=>{
      const file=input.files[0];
      if(!file)return;
      try{
        if(file.size>8192)throw Error('样刊文件超过 8 KB，请检查是否选择了稿件包。');
        const design=core.parseEdition(await file.text());
        if(!win.open||editing)return;
        ask({title:'导入讲座样刊',name:design.name,action:'导入',info:
          '<p>'+label(design.layout)+' · '+(design.scheduleFirst?'时间地点在前':'导语在前')+'</p><p>固定署名　'+e(design.signature||'无')+'</p>',
          commit:async name=>refresh(await addDesign({...design,name}))});
      }catch(error){status(error.message,true)}
    };
    const added=()=>{if(!editing)refresh(active).catch(error=>status(error.message,true))};
    window.addEventListener('papersail-sample-added',added);
    win.addEventListener('close',()=>window.removeEventListener('papersail-sample-added',added),{once:true});
    await refresh();
  }
  async function commit(win,candidate,active){
    if(!active())throw Error('稿件已变动，请重新打开。');
    const caret=papersailWriting.bookmark(),top=$('scroll').scrollTop;
    if(!candidate.revision){
      checkpoint();
      draft=candidate;
      changed();
      redraw();
      await save();
      if(storageError)throw Error('修改已应用，本机保存失败。请关闭此窗口并重试保存。');
    }else{
      const saved=await library.applyEdition(candidate,active);
      if(!saved)throw Error('稿件已变动或移入回收站，请返回稿件库重新打开。');
      checkpoint();
      draft=saved;
      committedSerial=++editSerial;
      window.paperShelfV3?.edited(draft);
      redraw();
    }
    win.close();
    if(caret)papersailWriting.restore(caret,false);
    $('scroll').scrollTop=top;
  }
  // Both export paths use a whitelist of reusable settings. No draft text,
  // cover art, photo IDs, trimming coordinates or source registration is copied.
  function describeReuse(source,design,slots){
    return '<p>'+label(design.layout)+' · '+(design.scheduleFirst?'时间地点在前':'导语在前')+' · 全文样式 · 讲座封面规则</p>'+
      (slots.length?'<label class="edition-check"><input id="keepComponents" type="checkbox" checked>复用 '+slots.length+' 个排版组件</label><p class="edition-note">'+e(lectureDesign.summary(slots))+'。本期文字不随样刊保存。</p>':'')+
      '<p class="edition-note">额外段落、照片、组图、手工封面和报名信息只保留在当前稿件。</p>';
  }
  function share(source){
    const issue=problem(source);
    if(issue)return toast(issue);
    const design=currentDesign(source),slots=lectureDesign.extract(source);
    ask({title:'给同事写下一期',name:design.name,slots,allowSign:true,action:'导出样刊',
      signature:source.blocks.find(b=>b.role==='signature')?.text||'',
      info:describeReuse(source,design,slots),
      commit:async(name,signature,keep,configured)=>{
        const clean={...design,name,signature};
        if(keep)clean.slots=configured;else delete clean.slots;
        const edition=core.readEdition(clean);
        downloadText(edition.name+'.sample.json',JSON.stringify(edition,null,2),'application/json');
      }});
  }
  async function tryCurrent(){
    if($('editionDialog')||!draft||shelf.visible()||!await flushForSwitch())return;
    const source=draft,serial=editSerial;
    if(problem(source)){
      dialog('这篇稿件无法直接试排','<p class="hint">'+e(problem(source))+'</p>');
      return;
    }
    const base=currentDesign(source);
    const custom=(await library.editions()).items.filter(d=>!isBuilt(d.id));
    if($('editionDialog') || draft!==source || serial!==editSerial || shelf.visible())return;
    const {win,one,show,status}=frame('样刊试排',`
      <h3>讲座预告</h3>
      ${custom.length?`<select id="trialDesign" class="input" aria-label="试用我的样刊">
        <option value="">保留本稿的字体和主题色</option>
        <optgroup label="我的样刊">${custom.map(d=>'<option value="'+e(d.id)+'">'+e(d.design.name)+'</option>').join('')}</optgroup></select>`:''}
      <div class="edition-styles">${built.map(({design:d})=>`<button data-layout-choice="${d.layout}">${mini}${e(d.name)}</button>`).join('')}</div>
      <label class="edition-check"><input type="checkbox" id="editionFirst">时间地点放在导语前</label>
      ${lectureDesign.markup()}
      <p class="edition-note" id="trialNote"></p>
      <div class="edition-covers"><h3>本期封面</h3>
        <div>${['wide','square'].map(key=>`<figure>${coverData(source,key)?'<img src="'+e(coverData(source,key))+'" alt="">':'<small>未设置</small>'}<figcaption>${key==='wide'?'2.35∶1':'1∶1'}</figcaption></figure>`).join('')}</div>
      </div>
      `,
      '当前稿件',`<button class="outline" id="reuseEdition" hidden>用新样刊写下一期</button>
        <button class="outline" id="saveEdition">${icon('LayoutTemplate')}另存为样刊</button>
        <button class="flat" data-dismiss>取消</button><button class="primary" id="applyEdition">应用版式</button>`);
    gallery(win).observe(built);
    const first=one('#editionFirst'),apply=one('#applyEdition'),store=one('#saveEdition');
    const reuse=one('#reuseEdition');
    const tuning=lectureDesign.controlsFor(win,refresh);
    tuning.set(base);
    let recipe=base,layout=base.layout,candidate;
    const presets=one('#trialDesign');
    if(presets)presets.onchange=()=>{
      recipe=custom.find(item=>item.id===presets.value)?.design||base;
      layout=recipe.layout;
      tuning.set(recipe);
      refresh();
    };
    const active=()=>win.open && draft===source && editSerial===serial && !dirty && !switching;
    function refresh(focus){
      candidate=null;
      reuse.hidden=true;
      store.hidden=false;
      for (const btn of win.querySelectorAll('[data-layout-choice]'))btn.setAttribute('aria-pressed',btn.dataset.layoutChoice===layout);
      const settings=tuning.value();
      const changed=layout!==base.layout || settings.order.some((key,i)=>core.chapterOrder(base)[i]!==key) ||
        JSON.stringify(settings.appearance)!==JSON.stringify(core.appearance(base)) ||
        JSON.stringify(recipe.style)!==JSON.stringify(base.style);
      one('#trialNote').textContent=recipe===base?'保留本期文字、图片、主题色和封面裁切。':
        '采用样刊的章节顺序、样式和主题色，保留本期组件、原图、署名和封面。';
      try{
        const name=layout===recipe.layout && first.checked===recipe.scheduleFirst?recipe.name:label(layout);
        const next=trial(source,{...recipe,layout,name,...settings},first.checked);
        show(next,focus);
        candidate=next;
        const issue=problem(source);
        store.disabled=!!issue;
        apply.disabled=!changed;
        status(issue|| (changed?'应用后可用正文撤销恢复原版式。':'正在预览本期内容。'),!!issue);
      }catch(error){
        apply.disabled=store.disabled=true;
        show(source);
        status(error.message,true);
      }
    }
    one('.edition-styles').onclick=event=>{
      const button=event.target.closest('[data-layout-choice]');
      if(button){layout=button.dataset.layoutChoice;tuning.layout(layout);refresh()}
    };
    store.onclick=()=>{
      if(!candidate || !active())return status('稿件已变动，请重新试排。',true);
      const design=candidate.edition;
      const slots=lectureDesign.extract(candidate);
      ask({title:'另存为样刊',slots,allowSign:true,signature:source.blocks.find(b=>b.role==='signature')?.text||'',
        info:describeReuse(source,design,slots),
        commit:async(name,signature,keep,configured)=>{
          if(!active())throw Error('稿件已变动，请重新试排。');
          const next={...design,name,signature};
          if(keep)next.slots=configured;else delete next.slots;
          const saved=core.readEdition(next);
          editionIds.set(saved,await addDesign(saved));
          status('已另存「'+name+'」，本稿未改动。');
          store.hidden=true;
          reuse.hidden=false;
          reuse.onclick=()=>{
            if(!active())return status('稿件已变动，请从稿件库新建。',true);
            win.close();
            openLecture(saved);
          };
        }});
    };
    apply.onclick=async()=>{
      if(!candidate||apply.disabled||win.inert)return;
      win.inert=true;
      try{
        await commit(win,candidate,active);
        toast('已应用样刊版式，可撤销');
      }catch(error){status(error.message,true)}
      finally{win.inert=false}
    };
    refresh();
  }
  const workId=design=>editionIds.get(design)||built.find(item=>item.design.name===design.name)?.id||JSON.stringify(core.readEdition(design));
  return {find,trial,share,currentDesign,problem,browse,tryCurrent,workId,fillSlots:()=>lectureDesign.fill(shell,commit),updateCovers:()=>lectureCoverEditor.open(shell,commit)};
})();
