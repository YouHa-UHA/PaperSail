// Presentation controls and reusable component fields for single-speaker lectures.
const lectureDesign=(()=>{
  const core=papersailCore.editions;
  const names={hero:'题图',intro:'导语',schedule:'时间地点',outline:'分享内容',speaker:'主讲人',registration:'参与方式',signature:'署名'};
  const controls={
    heading:['章节标题',{theme:'跟随全文',number:'数字序章',stripe:'左侧色条'}],
    date:['时间地点',{plain:'简洁引文',badge:'日期卡片'}],
    portrait:['主讲人',{right:'右侧照片',left:'左侧照片',stack:'居中肖像'}],
    panel:['卡片背景',{tint:'浅色底',border:'描边',white:'留白'}],
    divider:['章节分隔',{none:'无',line:'细线',dots:'三点'}]
  };
  const markup=(expanded=true)=>`<details class="edition-choices" ${expanded?'open':''}>
      <summary>模块样式</summary>
      <div>${Object.entries(controls).map(([key,[label,options]])=>`<label>${label}
        <select data-appearance="${key}">${Object.entries(options).map(([value,text])=>
          '<option value="'+value+'">'+text+'</option>').join('')}</select></label>`).join('')}</div>
    </details><details class="edition-choices">
      <summary>章节顺序</summary><div id="chapterOrder"></div>
      <p class="edition-note">题图和署名固定。没有资料的章节会自动略过。</p>
    </details>`;
  // Use the same ranges as the article editor and the AI style schema.
  function typography(style){
    const choices=(key,title,options,value=style[key])=>`<label>${title}<select data-type-key="${key}">${
      options.map(([k,v])=>`<option value="${k}" ${value===k?'selected':''}>${v}</option>`).join('')
    }</select></label>`;
    const numbers=Object.entries(ranges).map(([key,[label,min,max,step,unit]])=>{
      const options=Array.from({length:Math.round((max-min)/step)+1},(_,i)=>Number((min+i*step).toFixed(2)));
      if(!options.includes(style[key]))options.push(style[key]);
      return choices(key,label,options.map(n=>[n,n+' '+unit]));
    });
    return `<details class="edition-choices"><summary>全文样式</summary><div>
      ${choices('theme','版式',Object.entries(themes).map(([key,t])=>[key,t.name]))}
      <label>主题色<input type="color" data-type-key="color" value="${style.color}"></label>
      ${choices('face','字体',[['','跟随版式'],['sans','系统字体'],['song','宋体']],style.face||'')}
      ${numbers.join('')}
      <label>首行缩进两字<input type="checkbox" data-type-key="indent" ${style.indent?'checked':''}></label>
    </div></details>`;
  }
  function changeType(style,target){
    const key=target.dataset.typeKey;
    if(key==='face'&&!target.value){delete style.face;return}
    style[key]=key==='indent'?target.checked:Object.hasOwn(ranges,key)?Number(target.value):target.value;
    if(key==='theme'){
      style.color=themes[style.theme].color;
      target.form.querySelector('[data-type-key=color]').value=style.color;
    }
  }
  function controlsFor(win,refresh){
    let order,appearance;
    const list=win.querySelector('#chapterOrder');
    const first=win.querySelector('#editionFirst');
    const selectors=[...win.querySelectorAll('[data-appearance]')];
    function render(){
      first.checked=order.indexOf('schedule')<order.indexOf('intro');
      for(const input of selectors)input.value=appearance[input.dataset.appearance];
      list.innerHTML=order.map((key,i)=>`<div class="chapter-row" data-part="${key}">
        <small>0${i+1}</small><span>${names[key]}</span>
        ${[-1,1].map(delta=>{
          const label=delta<0?'上移':'下移';
          return `<button type="button" class="flat" aria-label="${label}${names[key]}" title="${label}" data-shift="${delta}"
            ${order[i+delta]?'':'disabled'}>${icon(delta<0?'ArrowUp':'ArrowDown')}</button>`;
        }).join('')}</div>`).join('');
    }
    list.onclick=event=>{
      const button=event.target.closest('button[data-shift]');
      if(!button||button.disabled)return;
      const key=button.closest('[data-part]').dataset.part;
      const i=order.indexOf(key),j=i+Number(button.dataset.shift);
      [order[i],order[j]]=[order[j],order[i]];
      render();
      const row=list.querySelector('[data-part="'+key+'"]');
      (row.querySelector('[data-shift="'+button.dataset.shift+'"]:enabled')||row.querySelector('button:enabled')).focus({preventScroll:true});
      refresh(key);
    };
    first.onchange=()=>{order=core.chapterOrder({order},first.checked);render();refresh('schedule')};
    for(const input of selectors)input.onchange=()=>{
      const key=input.dataset.appearance;
      appearance[key]=input.value;
      refresh(({heading:'outline',date:'schedule',portrait:'portrait',panel:'schedule',divider:'speaker'})[key]);
    };
    return {
      set(d){order=core.chapterOrder(d);appearance=core.appearance(d);render()},
      layout(layout){appearance=core.appearance({layout});render()},
      value(){return {order,appearance,scheduleFirst:first.checked}}
    };
  }

  // Count only ordinary blocks. Adjacent inserts keep their relative order.
  // Omitted optional fields retain their empty slots when a design is saved again.
  function extract(doc){
    const slots=[],bound=new Set();
    const original=doc.edition?.slots||[];
    const replacements=new Map();
    let stable=true;
    for(const [section,blocks] of Object.entries(core.sectionGroups(doc.blocks,doc.edition?.slots))){
      const count=blocks.filter(b=>!papersailLayouts.source(b)).length;
      let pos=0;
      for(const b of blocks){
        const layout=papersailLayouts.source(b);
        if(!layout){pos++;continue}
        const {preset,color}=layout;
        const previous=Number.isInteger(b.sampleSlot)&&doc.edition?.slots?.[b.sampleSlot];
        if(previous)bound.add(b.sampleSlot);
        const unchanged=previous && previous.section===section &&
          (previous.at<0?count:Math.min(previous.at,count))===pos;
        const match=previous && previous.preset===preset;
        const next={preset,color,section,at:unchanged?previous.at:pos===count?-1:pos,
          ...(match && previous.bind?{bind:previous.bind}:{})};
        slots.push(next);
        if(match && (unchanged||previous.bind))replacements.set(b.sampleSlot,next);
        else stable=false;
      }
    }
    // Do not renumber optional or native slots simply because this issue
    // had a different chapter order, or some fields were empty.
    if(stable && original.some(s=>s.bind))return original.map((slot,i)=>replacements.get(i)||slot);
    original.forEach((slot,i)=>{
      if(!bound.has(i))slots.push(slot);
    });
    return slots;
  }
  const spec=slot=>papersailLayouts.find(slot.preset);
  const summary=slots=>slots?.length?slots.map(s=>spec(s).name).join('、'):'';
  function fields(design,field,pending){
    if(!design.slots?.length)return '';
    const auto=pending?[]:design.slots.filter(s=>s.bind).map(s=>core.bindings[s.bind].label);
    const manual=pending || design.slots.some(s=>!s.bind);
    return `<div class="lecture-parts"><h3>本期组件</h3>
      ${auto.length?'<p class="edition-bound">自动填入 · '+e(auto.join('、'))+'</p>':''}
      ${manual?'<p>留空时略过，留白分隔可不填文字。</p>':''}
      ${design.slots.map((slot,i)=>(pending?!pending.includes(i):!!slot.bind)?'':`<details data-part-fields="${i}"><summary>${spec(slot).name}<small>${names[slot.section]}</small></summary>
        ${spec(slot).fields.map(f=>field('slot'+i+'_'+f.key,f.label,f.key==='rows'?'每行一项，用「｜」分开左右两列':'',f.multiline?2:0)).join('')}</details>`).join('')}</div>`;
  }
  function example(design){
    const data={};
    design.slots?.forEach((slot,i)=>{
      if(slot.bind)return;
      for(const f of spec(slot).fields)data['slot'+i+'_'+f.key]=f.sample;
    });
    return data;
  }
  function missing(doc){
    const used=new Set(doc.blocks.map(b=>b.sampleSlot));
    return (doc.edition?.slots||[]).flatMap((slot,i)=>used.has(i)||slot.bind==='schedule'||slot.bind==='speaker'?[]:[i]);
  }
  function insert(ordered,design,data,pending,automatic={}){
    if(!design.slots?.length)return ordered;
    const groups=core.sectionGroups(ordered,design.slots);
    const sequence=['hero',...core.chapterOrder(design),'signature'];
    const extras=[];
    design.slots.forEach((slot,i)=>{
      if(pending && !pending.includes(i))return;
      const {section,at,preset,color}=slot;
      if(slot.bind==='schedule'||slot.bind==='speaker')return;
      const source=slot.bind&&!pending?automatic:data;
      const values=Object.fromEntries(spec(slot).fields.map(f=>{
        const key='slot'+i+'_'+f.key;
        return [f.key,Object.hasOwn(source,key)?source[key]:''];
      }));
      if(preset!=='divider'&&!Object.values(values).some(v=>v?.trim()))return;
      try{
        const b={...papersailLayouts.make({preset,color,values}),sampleSlot:i};
        const native=groups[section].filter(item=>!papersailLayouts.source(item));
        const rank=sequence.indexOf(section);
        const next=sequence.slice(rank+1).flatMap(k=>groups[k])[0];
        const anchor=at>=0 && native[at] || next;
        let pos=anchor?ordered.indexOf(anchor):ordered.length;
        // Insert before an already filled, later slot at this boundary.
        while(pos>0 && Number.isInteger(ordered[pos-1].sampleSlot) && ordered[pos-1].sampleSlot>i){
          const later=design.slots[ordered[pos-1].sampleSlot];
          if(later?.section!==section || later.at!==at)break;
          pos--;
        }
        extras.push({rank,pos,b});
      }catch(error){throw Error(spec(slot).name+' · '+error.message)}
    });
    const result=ordered.slice();
    for(const {pos,b} of extras.reverse().sort((a,b)=>b.pos-a.pos||b.rank-a.rank))result.splice(pos,0,b);
    return result;
  }
  async function fill(shell,commit){
    if($('fillSlots')||!draft?.edition||shelf.visible()||!await flushForSwitch())return;
    const source=draft,serial=editSerial;
    const pending=missing(source);
    if(!pending.length)return;
    const win=shell('fillSlots','补填样刊组件',`<div class="lecture-layout"><form autocomplete="off">
      ${fields(source.edition,lectureField,pending)}</form></div>
      <footer><span class="edition-feedback" role="status"></span><div class="push"></div>
        <button class="flat" data-dismiss>取消</button><button class="primary" id="insertSlots" disabled>插入本稿</button></footer>`);
    const form=win.querySelector('form'),button=win.querySelector('#insertSlots'),status=win.querySelector('[role=status]');
    const active=()=>win.open && source===draft && serial===editSerial && !dirty && !switching;
    form.querySelector('details').open=true;
    form.onsubmit=event=>event.preventDefault();
    let next;
    form.oninput=()=>{
      try{
        const blocks=insert(source.blocks,source.edition,Object.fromEntries(new FormData(form)),pending);
        const count=blocks.length-source.blocks.length;
        next=count?{...source,blocks}:null;
        status.textContent=count?'将插入 '+count+' 个组件，已有内容保留。':'';
      }catch(error){status.textContent=error.message;next=null}
      button.disabled=!next;
    };
    button.onclick=async()=>{
      if(!next||win.inert)return;
      win.inert=true;
      try{
        await commit(win,next,active);
        const first=next.blocks.find(b=>pending.includes(b.sampleSlot));
        if(first)jump(first.id);
        toast('已补填组件，可撤销');
      }catch(error){status.textContent=error.message}
      finally{win.inert=false}
    };
    form.oninput();
  }
  return {markup,typography,changeType,controlsFor,extract,summary,fields,example,insert,missing,fill};
})();
