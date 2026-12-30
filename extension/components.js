// One chooser for the title bar, insert menu and sidebar. Demo material never
// enters a draft. All open dialogs keep the insertion target pinned.
const papersailComponents=(()=>{
  const groups=[
    ['全部组件','LayoutTemplate'],['标题与章节','Heading'],['引用与重点','Quote'],
    ['活动信息','CalendarDays'],['图片与组图','Images'],['分隔与署名','AlignCenter']
  ];
  const images=['a','b','c'].map((k,i)=>({url:'union/papersail-'+k+'.png',name:'示例 '+(i+1),width:720,height:480}));
  const captions={
    open:['点一次，保持展开','封面 揭晓 单次'],
    tapFold:['第 5 次点击后保持展开','开合 折叠 封面'],
    gallery:['左右滑动，随时回看','横滑 滑动图册'],
    tapPage:['逐张翻页，停在末张','点按 切图'],
    tapStack:['逐张叠上，停在末张','叠图 相片 堆叠'],
    carousel:['自动横向循环','自动播放 走马灯'],
    fade:['自动交替渐变','自动播放 轮播'],
    magazine:['首图通栏，后续两两并排','拼图 照片墙 图册'],
    static:['由上到下完整展示','长图 竖排'],
    single:['在正文中插入一张图','单图 配图'],
    toggle:['旧版循环开合'],switch:['旧版循环翻页'],overlay:['旧版循环叠图']
  };
  function range(id){
    const [min,max]=labPictureLimits(id);
    return !Number.isFinite(max)?min+' 张起':(min===max?min:min+'–'+max)+' 张';
  }
  const photo=id=>({id,group:'图片与组图',name:id==='single'?'单张原图':labEffects[id][0],photo:true});
  const photoList=Object.keys(captions).filter(id=>id==='single'||papersailEffects.allowed(id)||papersailEffects.manual.includes(id)).map(photo);
  const presets=papersailLayouts.all;
  const official=[...presets.slice(0,3),photo('open'),photo('gallery'),presets[3],
    ...papersailEffects.manual.map(photo),
    ...presets.slice(4,6),photo('magazine'),...presets.slice(6,8),photo('carousel'),
    photo('fade'),photo('static'),photo('single'),...presets.slice(8)];
  const experiment=papersailEffects.experimental.map(photo);
  let unmountSearch;
  function releaseSearch(){
    unmountSearch?.();
    unmountSearch=undefined;
  }
  function frame(title,mode,content,back){
    releaseSearch();
    const lab=$('lab');
    lab.className=mode;
    lab.dataset.group='';
    lab.setAttribute('aria-labelledby','componentTitle');
    lab.innerHTML=`<header>${back?'<button class="flat" id="toLibrary" title="返回组件库">'+icon('ArrowLeft')+'组件库</button><i class="comp-rule"></i>':''}
      <h2 id="componentTitle">${e(title)}</h2><span class="push"></span>
      <button class="flat" id="labClose" aria-label="关闭">${icon('X')}</button></header>${content}`;
    lab.scrollTop=0;
    lab.onclose=()=>{if(!lab.open){releaseSearch();lab.className='';lab.replaceChildren();}};
    on('labClose',()=>lab.close());
    if(back) on('toLibrary',back);
    if(!lab.open) lab.showModal();
    return lab;
  }
  function thumb(item){
    if(!item.photo){
      const html=papersailLayouts.render({preset:item.id,color:item.color,values:papersailLayouts.examples(item)});
      return '<div class="layout-scale scale-'+item.id+'">'+html+'</div>';
    }
    const art=images.map(pic=>'<img src="'+pic.url+'" alt="">');
    const id=item.id;
    const iconName={tapFold:'ChevronDown',tapPage:'ChevronRight',tapStack:'Copy',open:'ChevronDown',gallery:'ArrowRight',carousel:'RotateCcw',fade:'Copy',toggle:'ChevronDown',switch:'Replace',overlay:'Copy'}[id];
    return `<div class="tile-photo photo-${id}">${art.join('')}${iconName?'<i>'+icon(iconName)+'</i>':''}</div>`;
  }
  function show(){
    let category=0,quantity=0,query='',returnId='',top=0;
    const anchor=draft.id,at=selected;
    const forms=new Map(),photos={};
    function browse(){
      const lab=frame('组件库','component-chooser',`
        <div class="catalog-body">
          <nav aria-label="组件分类">
            ${groups.map(([name,glyph],i)=>'<button data-group-index="'+i+'">'+icon(glyph)+name+'</button>').join('')}
            <button id="personalGallery">${icon('Folder')}我的组件</button>
            <button data-group-index="6" id="labExperimental">${icon('Settings2')}实验室</button>
          </nav>
          <div class="catalog-main">
            <div class="catalog-head"><div><b id="groupLabel"></b><small id="groupCount" role="status"></small></div>
              <label class="ui-search">${icon('Search')}<span id="catalogSearch"></span></label>
            </div>
            <div id="photoFilter" hidden role="group" aria-label="按图片张数筛选">
              ${[[0,'不限张数'],[1,'1 张'],[2,'2 张'],[3,'3–9 张'],[10,'10 张及以上']].map(([n,name])=>'<button data-qty="'+n+'">'+name+'</button>').join('')}
            </div>
            <p id="experimentalHint" hidden>旧版循环效果在微信草稿重开后失效。请优先使用「图片与组图」里的轻触效果。</p>
            <div id="componentGrid"></div>
          </div>
        </div>`);
      on('personalGallery',()=>{lab.close();paperParts.open(window.paperSelection?.ids()||undefined);});
      function draw(){
        const isLab=category===6;
        $('experimentalHint').hidden=!isLab;
        const name=isLab?'实验室':groups[category][0];
        $('groupLabel').textContent=name;
        lab.querySelectorAll('[data-group-index]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.groupIndex)===category)));
        const pictures=category===4;
        $('photoFilter').hidden=!pictures;
        for(const btn of $('photoFilter').children) btn.setAttribute('aria-pressed',Number(btn.dataset.qty)===quantity);
        const pool=isLab?experiment:pictures?photoList:official;
        const list=pool.filter(d=>(isLab||!category||d.group===name)&&
          (!pictures||!quantity||!labPictureIssue(d.id,quantity))&&
          [d.name,d.group,d.id,...(captions[d.id]||[]),papersailEffects.manual.includes(d.id)?'轻触互动':'',...(d.fields||[]).map(f=>f.label),labEffects[d.id]?.[1]].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
        $('groupCount').textContent=list.length+' 款';
        const grid=$('componentGrid');
        grid.innerHTML=list.map(d=>`<button class="component-tile" data-component="${d.id}" aria-label="${d.name}"${pictures||isLab?' aria-description="'+range(d.id)+'，'+captions[d.id][0]+'"':''}>
          <div class="tile-art" aria-hidden="true">${thumb(d)}</div>
          ${pictures || isLab?'<span class="photo-label"><b>'+d.name+'</b><small>'+range(d.id)+'</small></span><small class="photo-summary">'+captions[d.id][0]+'</small>':'<span>'+d.name+icon('ChevronRight')+'</span>'}
          </button>`).join('')||'<div class="catalog-empty">没有找到匹配的组件。<button id="resetQuery" class="flat">清除筛选</button></div>';
        if($('resetQuery')) on('resetQuery',()=>{quantity=0;query=$('componentSearch').value='';draw();$('componentSearch').focus();});
        grid.scrollTop=0;
      }
      unmountSearch=papersailCore.mountSearch($('catalogSearch'),'componentSearch','搜索组件',value=>{
        if (value!==query) {query=value;draw();}
      });
      $('componentSearch').value=query;
      $('photoFilter').onclick=ev=>{
        const chip=ev.target.closest('[data-qty]');
        if(chip){quantity=Number(chip.dataset.qty);draw();}
      };
      lab.querySelector('nav').onclick=ev=>{
        const tab=ev.target.closest('[data-group-index]');
        if(tab){quantity=0;category=Number(tab.dataset.groupIndex);query=$('componentSearch').value='';draw();}
      };
      $('componentGrid').onclick=ev=>{
        const btn=ev.target.closest('[data-component]');
        if(!btn) return;
        if(draft.id!==anchor||selected!==at){lab.close();toast('插入位置已改变，请重新选择。');return;}
        const key=returnId=btn.dataset.component;
        top=$('componentGrid').scrollTop;
        if(key==='single'){lab.close();pickImages('single');return;}
        if(papersailLayouts.find(key)) return edit(key,null,(data)=>{forms.set(key,data);browse();},forms.get(key));
        openPictureEditor(null,key,browse,photos);
      };
      draw();
      $('componentGrid').scrollTop=top;
      lab.querySelector('[data-component="'+returnId+'"]')?.focus({preventScroll:true});
    }
    browse();
  }
  // Converting text is a separate, explicit command. The insert pane always
  // adds a new component, even when a paragraph happens to be selected.
  function fromSelection(){
    const plan=papersailWriting.cardSelection();
    if(!plan)return toast('请先选择正文中要转为卡片的文字。');
    const text=plan.text.trim();
    const [first,...lines]=text.split('\n'),tail=lines.join('\n');
    const seeds={
      notice:{title:first,text:tail},
      quote:{text},
      profile:first.length<=24?{name:first,bio:tail}:{bio:text},
      event:{title:text}
    };
    const forms=new Map();
    function choose(key){
      const data=forms.get(key)||{values:seeds[key],color:draft.style.color};
      edit(key,null,null,data,{plan,keys:Object.keys(seeds),switchTo(next,form){
        forms.set(key,form);
        choose(next);
      }});
    }
    choose('notice');
  }
  function edit(preset,existing,back,resume,card){
    const original=papersailLayouts.source(existing)||resume;
    const spec=papersailLayouts.find(preset);
    if(!spec || (existing && !original)) return toast('此组件已转为 HTML，请使用 HTML 编辑。');
    const anchor=draft.id,at=existing?.id||selected, serial=editSerial;
    const fields=spec.fields.map(({key,label,sample,multiline})=>{
      const attrs=`data-value="${key}" placeholder="${e(sample)}" maxlength="5000" autocomplete="off"`;
      return `<label class="layout-input"><span>${e(label)}</span>${multiline||original?.values[key]?.includes('\n')?'<textarea rows="'+(key==='rows'?5:3)+'" '+attrs+'></textarea>':'<input type="text" '+attrs+'>'}${key==='rows'?'<small>每行一项，用「｜」分开左右两列。</small>':''}</label>`;
    }).join('');
    const picker=card?'<div class="card-picker" role="group" aria-label="卡片样式">'+
      card.keys.map(key=>'<button data-card-preset="'+key+'" aria-pressed="'+(key===preset)+'">'+
        papersailLayouts.find(key).name+'</button>').join('')+'</div>':'';
    const label=card?'替换选中文字':existing?'更新组件':current()?.album?'在下方插入':'插入当前稿';
    const lab=frame(card?'选中文字转卡片':spec.name,card?'layout-editor selection-card':'layout-editor',`
      <div class="layout-body">
        <div class="layout-stage">
          <div class="layout-caption"><span id="layoutMode"></span><small>手机宽度</small></div>
          <div id="layoutScreen" tabindex="0" aria-label="组件预览"><div id="layoutPreview"></div></div>
        </div>
        <div class="layout-form">
          ${picker}<div id="layoutFields">${fields}
            <div class="layout-input"><span>组件颜色</span>
            <div id="layoutPalette"></div></div>
          </div>
          <div class="layout-submit"><p role="alert" id="layoutError"></p>
          ${card?'<button id="cancelLayout">取消</button>':''}
          <button id="applyLayout" class="primary wide">${label}</button></div>
        </div>
      </div>`,back && (()=>back({values:values(),color})));
    const inputs=[...lab.querySelectorAll('[data-value]')],submit=$('applyLayout');
    const preview=card?paperTransform.proof($('layoutScreen'),card.plan):html=>{$('layoutPreview').innerHTML=html;};
    let color=original?.color||spec.color;
    const values=()=>Object.fromEntries(inputs.map(el=>[el.dataset.value,el.value]));
    const sample=papersailLayouts.examples(spec);
    function refresh(){
      const data=values();
      const empty=!Object.values(data).some(x=>x.trim());
      const demo=empty&&!existing&&!card&&preset!=='divider';
      $('layoutMode').textContent=card?'原位预览':demo?'示例预览 · 填写后替换':'实时预览';
      $('layoutError').textContent='';
      $('applyLayout').disabled=demo;
      try{
        const result=papersailLayouts.make({preset,values:demo?sample:data,color});
        preview(result.html);
      }catch(error){
        $('layoutError').textContent=error.message;
        $('applyLayout').disabled=true;
        preview('');
      }
    }
    const palette=$('layoutPalette');
    const options=[...new Set([spec.color,draft.style.color,'#176b5c','#245e83','#a9533b','#82643a','#66558b','#314053'])];
    palette.innerHTML=options.map(v=>`<button aria-label="${v===draft.style.color?'全文主题色 ':''}${v}" data-ink="${v}" style="--ink-color:${v}" title="${v===draft.style.color?'全文主题色':v}">${icon('Check')}</button>`).join('')+
      '<label title="自定义组件颜色"><input type="color" id="customInk" aria-label="自定义组件颜色"></label>';
    function choose(hex){
      color=hex;
      for(const b of palette.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.ink===hex));
      $('customInk').value=hex;
      refresh();
    }
    for(const field of inputs){
      field.value=original?.values[field.dataset.value]||'';
      field.oninput=refresh;
    }
    palette.onclick=ev=>{const button=ev.target.closest('[data-ink]');if(button)choose(button.dataset.ink);};
    $('customInk').oninput=ev=>choose(ev.target.value);
    choose(color);
    if(card){
      const close=lab.onclose;
      lab.onclose=()=>{
        close();
        if(!lab.open){
          lab.onclose=null;
          card.plan.cancel();
        }
      };
      on('cancelLayout',()=>lab.close());
      for(const btn of lab.querySelectorAll('[data-card-preset]'))btn.onclick=()=>{
        if(!card.plan.valid())return $('layoutError').textContent='稿件或选区已变化，请重新选择文字。';
        const next=btn.dataset.cardPreset;
        if(next!==preset)card.switchTo(next,{values:values(),color});
      };
    }
    on('applyLayout',()=>{
      if(!lab.open||!submit.isConnected||submit.disabled)return;
      if(!draft||draft.id!==anchor || editSerial!==serial || selected!==at || (existing && current()!==existing)){
        $('layoutError').textContent='稿件已改变，请关闭后重新选择。';return;
      }
      try{
        const result=papersailLayouts.make({preset,values:values(),color});
        if(card)card.plan.apply(result);
        else mutate(()=>{
          if(existing)draft.blocks[position()]={...result,id:existing.id,...(existing.sampleSlot!=null?{sampleSlot:existing.sampleSlot}:{})};
          else placeBlocks([result]);
        });
        lab.close();
        jump(selected);
      }catch(error){$('layoutError').textContent=error.message;}
    });
    const field=(card&&inputs.find(input=>input.value))||inputs[0];
    field.focus({preventScroll:true});
    if(card)field.scrollIntoView({block:'nearest'});
  }
  function open(existing){
    const layout=papersailLayouts.source(existing);
    if(layout) return edit(layout.preset,existing);
    if(existing?.type==='interactive') return openPictureEditor(existing,existing.effect);
    if(existing?.type==='html') return openHtmlImport(existing);
    show();
  }
  return {open,frame,images,edit,fromSelection};
})();
