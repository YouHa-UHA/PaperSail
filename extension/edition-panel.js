// Gallery rendering and design controls only. The host owns saves, navigation
// and draft switching. No manuscript or storage handle enters the panel.
const editionPanel=(()=>{
  'use strict';
  const core=papersailCore.editions;
  const mini='<span class="edition-mini" aria-hidden="true" inert></span>';
  const paper=doc=>'<div class="reader-title">'+e(doc.title)+'</div>'+renderArticle(doc);

  // Mount only visible pages. A card that scrolls away releases its image
  // nodes. An old request can never paint into a replacement list.
  function gallery(win){
    const example=lectureShowcase();
    const requests=new WeakMap();
    const observer=new IntersectionObserver(entries=>{
      for(const {target,isIntersecting} of entries){
        const info=requests.get(target);
        if(!info)continue;
        const stamp=++info.serial;
        if(!isIntersecting){target.replaceChildren();continue}
        example(info.design).then(doc=>{
          if(!win.open||!target.isConnected||stamp!==info.serial)return;
          const page=document.createElement('div');
          page.className='edition-sheet';
          page.innerHTML=paper({...doc,blocks:doc.blocks.slice(0,7)});
          target.replaceChildren(page);
        }).catch(()=>{
          if(stamp===info.serial)target.textContent='预览不可用';
        });
      }
    },{rootMargin:'90px 0px'});
    win.addEventListener('close',()=>observer.disconnect(),{once:true});
    const observe=items=>{
      observer.disconnect();
      const targets=win.querySelectorAll('.edition-mini');
      items.forEach(({design},i)=>{
        const node=targets[i];
        requests.set(node,{design,serial:0});
        observer.observe(node);
      });
    };
    return {example,observe};
  }

  function describe(d){
    const look=core.appearance(d);
    const heading={number:'数字序章',stripe:'色条分节',theme:'简洁分节'}[look.heading];
    return (look.date==='badge'?'日期卡片':'紧凑日程')+' · '+heading;
  }
  const sourcesFor=slot=>Object.entries(core.bindings).filter(([,rule])=>rule.presets.includes(slot.preset));
  function bindingPanel(slots,starter){
    const rows=slots.map((slot,i)=>{
      const choices=sourcesFor(slot);
      if(!choices.length)return '';
      const options=choices.map(([key,rule])=>
        `<option value="${key}" ${!starter&&slot.bind===key?'selected':''}>${e(rule.label)}</option>`).join('');
      return `<label><span><i style="background:${slot.color}"></i>${e(papersailLayouts.find(slot.preset).name)}<small>${i+1}</small></span>
        <select data-bind-slot="${i}"><option value="">${starter?'不添加':'每期手填'}</option>${options}</select></label>`;
    }).join('');
    if(!rows)return '';
    return `<div class="edition-sources">
      <div class="edition-bar"><strong>自动填入</strong>
        ${starter?'<button type="button" class="flat" id="editionRecommend">使用推荐组合</button>':''}</div>
      <p>所选资料只在对应组件中展示，缺项自动略过。</p>
      ${rows}
      <p data-agenda-hint hidden>在活动介绍中另起一行，如「09:00｜签到」。</p>
    </div>`;
  }
  function bindingForm(win,slots,starter){
    const controls=[...win.querySelectorAll('[data-bind-slot]')];
    const panel=win.querySelector('.edition-sources');
    const keep=win.querySelector('#keepComponents');
    const update=()=>{
      if(!panel)return;
      panel.hidden=!!keep&&!keep.checked;
      const taken=new Set(controls.map(el=>el.value).filter(Boolean));
      panel.querySelector('[data-agenda-hint]').hidden=!taken.has('agenda');
      for(const select of controls){
        for(const option of select.options){
          const v=option.value;
          option.disabled=v!==select.value && (taken.has(v)||(v==='bio'&&taken.has('speaker'))||(v==='speaker'&&taken.has('bio')));
        }
      }
    };
    for(const select of controls)select.onchange=update;
    if(keep)keep.onchange=update;
    update();
    return ()=>{
      const next=slots.map(s=>({...s}));
      for(const select of controls){
        const slot=next[Number(select.dataset.bindSlot)];
        if(select.value)slot.bind=select.value;
        else delete slot.bind;
      }
      return starter?next.filter(s=>s.bind):next;
    };
  }
  function starterSlots(design){
    return [['quote','intro'],['timeline','agenda'],['notice','registration'],['credits','organizer']]
      .map(([preset,bind])=>({preset,bind,section:core.bindings[bind].section,at:-1,color:design.style.color}));
  }

  function customize({win,one,status,show},example,design,save,exit){
    const starter=!design.slots?.length;
    const slots=starter?starterSlots(design):design.slots;
    const aside=one('aside'),footer=one('footer');
    const scroll=aside.scrollTop;
    const form=document.createElement('form');
    form.id='editionForm';
    form.className='edition-editor';
    const name=Array.from(design.name).slice(0,25).join('')+' · 副本';
    form.innerHTML=`<label class="edition-field">新样刊名称
        <input class="input" id="editionName" maxlength="30" value="${e(name)}" required autocomplete="off">
      </label>
      <label class="edition-check"><input type="checkbox" id="editionFirst">时间地点放在导语前</label>
      ${lectureDesign.typography(design.style)}
      ${lectureDesign.markup(false)}
      ${bindingPanel(slots,starter)}
      ${design.signature?'<label class="edition-check"><input type="checkbox" id="editionKeep">保留署名「'+e(design.signature)+'」</label>':''}`;
    const actions=document.createElement('div');
    actions.className='edition-buttons';
    actions.innerHTML='<button class="flat" type="button">返回</button><button form="editionForm" id="editionConfirm" type="submit" class="primary" disabled>另存样刊</button>';
    one('.edition-browser').hidden=one('.edition-library-buttons').hidden=true;
    aside.append(form);
    footer.append(actions);
    one('h2').textContent='调整样刊';
    const bind=bindingForm(form,slots,starter);
    const style={...design.style};
    if(starter)one('#editionRecommend').onclick=event=>{
      const clear=event.currentTarget.dataset.clear==='yes';
      for(const input of form.querySelectorAll('[data-bind-slot]')){
        input.value=clear?'':slots[Number(input.dataset.bindSlot)].bind;
      }
      event.currentTarget.dataset.clear=clear?'no':'yes';
      event.currentTarget.textContent=clear?'使用推荐组合':'清空选择';
      form.querySelector('[data-bind-slot]').dispatchEvent(new Event('change',{bubbles:true}));
    };
    const tuning=lectureDesign.controlsFor(form,preview);
    tuning.set(design);
    const submit=one('#editionConfirm');
    let current,serial=0;
    async function preview(focus){
      const stamp=++serial;
      submit.disabled=true;
      try{
        const {order,appearance}=tuning.value();
        const configured=bind().map(slot=>starter?{...slot,color:style.color}:slot);
        const next=core.composeDesign(design,{order,appearance,slots:configured},style,
          design.name,one('#editionKeep')?.checked?design.signature:'');
        const doc=await example(next);
        if(stamp!==serial||!win.open)return;
        current=next;
        show(doc,focus);
        if(!focus)one('.edition-scroll').scrollTop=0;
        status('使用示例资料试排。另存后保留原样刊和默认选择。');
        submit.disabled=false;
      }catch(error){if(stamp===serial)status(error.message,true)}
    }
    form.addEventListener('change',event=>{
      const target=event.target;
      if(target.matches('[data-bind-slot]')){
        const slot=slots[Number(target.dataset.bindSlot)];
        const key=core.bindings[target.value]?.section||slot.section;
        preview(key);
      }
      if(target.id==='editionKeep')preview('signature');
      if(target.dataset.typeKey){
        lectureDesign.changeType(style,target);
        if(starter)form.querySelectorAll('.edition-sources i').forEach(dot=>dot.style.background=style.color);
        preview(['theme','color'].includes(target.dataset.typeKey)?'hero':'intro');
      }
    });
    const back=id=>{
      serial++;
      win.oncancel=cancel;
      form.remove();
      actions.remove();
      one('.edition-browser').hidden=one('.edition-library-buttons').hidden=false;
      one('h2').textContent='从样刊新建';
      aside.scrollTop=scroll;
      exit(id);
    };
    const cancel=win.oncancel;
    win.oncancel=event=>{event.preventDefault();if(!win.inert)back()};
    actions.firstElementChild.onclick=()=>back();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!current||submit.disabled||win.inert)return;
      win.inert=true;
      try{
        const id=await save({...current,name:one('#editionName').value.trim()});
        if(win.open)back(id);
      }catch(error){status(error.message,true)}
      finally{win.inert=false}
    };
    one('#editionName').select();
    preview();
  }
  return {mini,paper,gallery,describe,bindingPanel,bindingForm,customize};
})();
