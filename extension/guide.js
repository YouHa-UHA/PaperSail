// Desktop onboarding runs entirely inside the local editor. No guest view,
// AI connection, clipboard access or manuscript is created by rendering a guide.
window.paperGuide=(()=>{
  window.paperLesson=coastLesson;
  const key='papersail-walkthrough-1';
  const dismissed='papersail-skip-start';
  let running=false,busy=false,stopStep;
  const get=()=>{
    try {
      const data=JSON.parse(localStorage.getItem(key));
      if (data?.welcome===true) return {welcome:true};
      if (typeof data?.id==='string' && /^practice-[a-f0-9-]{36}$/.test(data.id)
          && Number.isInteger(data.step) && data.step>=0 && data.step<=5) return {id:data.id,step:data.step};
    } catch {}
    return {};
  };
  let progress=get();
  function store(next) {
    progress=next;
    try {
      if(next.welcome || next.id) localStorage.setItem(key,JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch { /* A private session may only support in-memory hints. */ }
  }
  function installed(){
    if (!progress.id) store({welcome:true});
  }
  // Extend only a fresh practice copy. Keep the lecture, its block IDs, and
  // resumed lessons intact. Like the album, store paths until portable export.
  function coastLesson(){
    const doc=createDraft({...window.sampleArticle,id:'practice-'+uid()});
    const at=doc.blocks.findIndex(b=>b.type==='h2' && b.text==='带路的人');
    if(at<0) return doc;
    const plates=window.papersailUnion.departments.map(group=>group.photos[0]);
    const group=(title,effect,start,end)=>labBlock(uid(),title,effect,
      labItems({photos:plates.slice(start,end)}),doc.assets);
    doc.blocks.splice(at,0,
      {...block('h2','翻一翻环岛手记'),role:'album'},
      group('沿海岸找一种红','gallery',0,3),
      block('p','灯塔、船帆和屋顶，哪一种红最像你见过的夕阳？'),
      group('风从桥上来','fade',3,5),
      block('p','在桥上停一会儿。等远处的山坡浮出来，你能看见风吗？'),
      group('寄一张明信片','magazine',5,8),
      block('p','挑一张，寄给你想念的人。翻到背面，第一句你会写什么？')
    );
    return doc;
  }
  // Both entry points start with the actual first issue. The form edits a copy of its design only.
  function nextIssue(){
    openLecture(paperEditions.currentDesign(createDraft(window.sampleArticle)),{practice:true});
  }
  function welcome(redraw){
    try { if (localStorage.getItem(dismissed)==='yes') return false; } catch {}
    $('noDraft').innerHTML=`<section id="firstRun" aria-labelledby="firstTitle">
      <div class="tour-intro">
        <div class="tour-art" aria-hidden="true"></div>
        <div class="tour-intro-text">
          <div class="tour-kicker">风屿岛自然笔记<i></i>第一期</div>
          <h2 id="firstTitle">海岸观察课</h2>
          <p>退潮之后，沙滩上留下了谁的脚印？<br>带上铅笔，到海边找找答案。</p>
          <button id="trySample" class="primary">用示例试排 ${icon('ArrowRight')}</button>
          <small>改动后才会保存为个人副本</small>
          <button id="hideStart" aria-label="收起示例" title="收起示例">${icon('X')}</button>
        </div>
      </div>
      <div class="tour-choices">
        <button id="startTour">${icon('FilePenLine')}<span>快速上手<small>跟着做一篇推文</small></span></button>
        <button id="moreSamples">${icon('Images')}<span>更多示例<small>人物、画册、邀请函等</small></span></button>
        <button id="tryIssue">${icon('LayoutTemplate')}<span>试做下一期<small>沿用设计，换上自己的资料</small></span></button>
      </div></section>`;
    on('trySample',()=>openDraft(coastLesson(),{practice:true}));
    on('moreSamples',()=>paperShowcase.browse());
    on('tryIssue',()=>nextIssue());
    on('startTour',()=>begin());
    on('hideStart',()=>{
      store({});
      try {localStorage.setItem(dismissed,'yes');} catch {}
      redraw();
      $('libraryNew').focus({preventScroll:true});
    });
    return true;
  }
  function help(){
    return `<button id="helpIssue" class="guide-launch">${icon('LayoutTemplate')}<span>试做下一期 · 听见海岸<small>沿用样刊，替换资料与封面</small></span>${icon('ChevronRight')}</button><button id="helpTutorial" class="guide-launch">${icon('FilePenLine')}<span>${progress.id?'继续快速上手 · '+(progress.step+1)+'/6':'快速上手 · 跟做一篇推文'}<small>用独立练习稿，体验编辑、预览和微信填入。</small></span>${icon('ChevronRight')}</button>`;
  }
  function bindHelp(){
    on('helpIssue',()=>{modal.close();nextIssue();});
    on('helpTutorial',()=>{modal.close();begin();});
    on('helpIllustrated',()=>wechat(false));
  }
  function pause(){
    running=false;
    stopStep?.();
    stopStep=null;
  }
  function editing(id){
    if (running && id!==progress.id) pause();
  }
  function libraryReady(rows,folders){
    pause();
    $('resumeTour')?.remove();
    if(progress.welcome && rows.some(r=>!r.trashedAt)) store({});
    if(!progress.id) return;
    if (!rows.some(r=>r.id===progress.id&&!r.trashedAt)) {store(rows.length?{}:{welcome:true});return;}
    const button=document.createElement('button');
    button.id='resumeTour';button.className='flat';
    button.textContent='继续教程 · '+(progress.step+1)+'/6';
    button.onclick=()=>begin();
    $('shelfHelp').before(button);
  }
  async function begin(){
    if(busy || switching) return;
    if(running && draft?.id===progress.id) {showStep(progress.step);return;}
    busy=true;
    try{
      if(!shelf.visible()) {
        await shelf.home();
        if(!shelf.visible()) return;
      }
      let doc=progress.id && await library.read(progress.id);
      if(!doc) {
        doc=coastLesson();
        store({id:doc.id,step:0});
      }
      if(!shelf.visible() || switching) return;
      await openDraft(doc,{practice:true});
      if(draft?.id!==doc.id || shelf.visible()) return;
      running=true;
      showStep(progress.step);
    }catch{toast('暂时无法打开练习稿，请检查本机存储空间后重试。');}
    finally{busy=false;}
  }

  const steps=[
    ['#headline','改一改标题','点标题，试着把「海岸观察课」改成「周末观察课」。这是单独的练习稿，修改会自动保存在本机。'],
    ['#compareDesign','换一种全文版式','点「试排版式」，试试「人文志」或「青松集」。按住「看原稿」比较，取消试排不会改动正文。'],
    ['#insertPane [data-insert=date]','插入一个组件','在「插入」中点「日期地点」，填入时间或地点，再点「插入当前稿」。'],
    ['#rightTabs [data-pane=covers]','看看封面与摘要','打开「封面与摘要」，看看横版和方形封面。试着改一句摘要，或直接进入预览。'],
    ['#preview','在手机上会是什么样？','打开「手机预览」。切换 320 和 430 像素看看换行，再看两种封面。关闭预览后继续。'],
    ['#send','从纸帆到微信','正式写稿时，从这里进入微信后台填入图文。练习中点击此处只看图解，无需登录。']
  ];
  const live=()=>running && !shelf.visible() && draft?.id===progress.id;
  function showStep(index){
    stopStep?.();
    if(!live()) return;
    store({id:progress.id,step:index});
    if(document.body.classList.contains('is-writing')) $('focusMode').click();
    const [selector,title,hint]=steps[index];
    const target=document.querySelector(selector);
    const side=index===2?'left':'right';
    const panel=index===2 || index===3?document.querySelector('aside.'+side):null;
    const suspended=panel && document.body.classList.contains('hide-'+side);
    if(panel){
      document.body.classList.remove('hide-'+side);
      panel.classList.add('open');
      if(index===2) {
        changeTab(document.querySelector('#leftTabs [data-pane=insertPane]'));
        target.scrollIntoView({block:'center'});
      }
      window.paperDesk?.panels();
    }
    if(index===0) $('scroll').scrollTop=0;
    const card=document.createElement('section');
    card.id='guideStep';card.dataset.index=index;
    card.setAttribute('aria-label','快速上手');card.setAttribute('aria-live','polite');
    card.innerHTML=`<div class="tour-head"><span>快速上手　${index+1} / 6</span>
      <button id="tourPause" title="稍后继续" aria-label="暂停教程">${icon('X')}</button></div>
      <h3>${title}</h3><p>${hint}</p><div class="tour-actions">
      ${index?'<button id="tourBack" class="flat">上一步</button>':''}
      <button id="tourSkip" class="flat">结束练习</button>
      <button id="tourNext" class="primary">${index===5?'查看图解':'下一步'}${icon('ArrowRight')}</button></div>`;
    document.body.append(card);
    const ring=document.createElement('div');
    ring.id='tourFocus';ring.setAttribute('aria-hidden','true');document.body.append(ring);
    const listeners=new AbortController();
    const watch=(el,event,fn,capture=false)=>el.addEventListener(event,fn,{capture,signal:listeners.signal});
    let raf,timer;
    function position(){
      raf=0;
      if(!live()){pause();return;}
      const rect=target.getBoundingClientRect();
      const shown=rect.width>0 && rect.top>=0 && rect.bottom<=innerHeight;
      ring.hidden=!shown;
      const width=card.offsetWidth,height=card.offsetHeight;
      const clamp=(n,hi)=>Math.max(14,Math.min(hi-14,n));
      if(shown) Object.assign(ring.style,{left:rect.x-5+'px',top:rect.y-5+'px',width:rect.width+10+'px',height:rect.height+10+'px'});
      // Keep the opening illustration visible even when the left pane collapses.
      let left=rect.right-width,top=rect.bottom+22;
      if(panel){
        const bounds=panel.getBoundingClientRect();
        left=side==='left'?bounds.right+20:bounds.left-width-20;
        top=rect.top;
      }else if(index===0 && Math.max(rect.left,innerWidth-rect.right)>=width+34){
        left=rect.left>=width+34?rect.left-width-20:rect.right+20;
        top=rect.top;
      }
      Object.assign(card.style,{
        left:clamp(shown?left:innerWidth-width-20,innerWidth-width)+'px',
        top:clamp(shown?top:innerHeight-height-20,innerHeight-height)+'px'
      });
    }
    const place=()=>{if(!raf) raf=requestAnimationFrame(position);};
    const resize=new ResizeObserver(place);
    resize.observe(target);resize.observe(card);
    watch(window,'resize',place);
    watch(document,'scroll',place,true);
    watch(card,'pointerdown',ev=>ev.stopPropagation());
    watch(document,'keydown',ev=>{
      if(ev.key==='Escape'&&!ev.isComposing&&!document.querySelector('dialog[open]')) $('tourPause').click();
    });
    const next=()=>{if(!listeners.signal.aborted && live()) index===5?wechat(true):showStep(index+1);};
    on('tourNext',next);
    if(index) on('tourBack',()=>showStep(index-1));
    on('tourSkip',()=>finish(true));
    on('tourPause',()=>{pause();toast('已暂停。可从稿件库或帮助继续。');});
    if(index===0) {
      const previous=draft.title;
      const edited=ev=>{
        clearTimeout(timer);
        if(!ev.isComposing && $('headline').innerText.trim() && $('headline').innerText.trim()!==previous)
          timer=setTimeout(next,1400);
      };
      watch(target,'input',edited);
      watch(target,'compositionstart',()=>clearTimeout(timer));
      watch(target,'compositionend',edited);
    } else if(index===1) {
      let started=false;
      const observer=new MutationObserver(()=>{
        if(document.body.classList.contains('ps-comparing')) started=true;
        else if(started) next();
      });
      observer.observe(document.body,{attributes:true,attributeFilter:['class']});
      listeners.signal.addEventListener('abort',()=>observer.disconnect());
    } else if(index===2) {
      const ids=new Set(draft.blocks.map(b=>b.id));
      watch($('lab'),'close',()=>{
        if(draft?.blocks.some(b=>!ids.has(b.id))) next();
        else if(live()) showStep(index);
      });
    } else if(index===3) {
      watch($('digest'),'change',()=>{timer=setTimeout(next,200);});
    } else if(index===4) {
      let previewed=false;
      watch(target,'click',()=>{previewed=!!$('proofSheet');});
      watch(modal,'close',()=>{if(previewed&&!modal.open)next();});
    }
    stopStep=()=>{
      listeners.abort();clearTimeout(timer);cancelAnimationFrame(raf);resize.disconnect();
      ring.remove();card.remove();
      if(panel) {
        panel.classList.remove('open');
        if(suspended) document.body.classList.add('hide-'+side);
        window.paperDesk?.panels();
      }
    };
    position();
  }

  const scenes=[
    ['从编辑页进入','打开一篇本地推文，点右上角「带本稿去微信」。从稿件库进入时只能浏览后台，不能直接填入文章。',
      '<span>创作工作台</span><b>带本稿去微信</b>'],
    ['选中要写入的图文','按微信页面提示登录并选择公众号。在右侧新建一篇空白图文，或打开准备替换的草稿。再点左侧「填入当前图文」。',
      '<b>填入当前图文</b><span>新建图文</span>'],
    ['核对账号、标题和封面','确认公众号和目标标题，检查两种封面。已有内容会提示「确认覆盖」，覆盖将替换标题、摘要、正文和配图。要保留旧稿，请另开空白图文。',
      '<span>公众号 · 原标题 · 新标题</span><b>确认填入</b>'],
    ['在微信中保存和预览','填入完成后，在微信里点「保存为草稿」。从草稿箱重新打开，用手机预览，检查配图、间距和封面裁切。纸帆不会自动发布。',
      '<b>保存为草稿</b><span>预览</span>']
  ];
  function wechat(guided,at=0){
    const [title,text,scene]=scenes[at];
    const last=at===scenes.length-1;
    dialog('如何填入微信',`<section class="guide-scene" data-scene="${at}">
      <div class="guide-figure"><div>${icon('PanelRight')} <span>操作示意</span><small>无需登录</small></div>
      <div>${scene}</div></div>
      <small>${at+1} / ${scenes.length}</small><h3>${title}</h3><p>${text}</p></section>`,
      (at?'<button class="flat" id="sceneBack">上一步</button>':'')+
      '<span class="push"></span><button class="primary" id="sceneNext">'+
      (last?(guided?'完成学习':'知道了'):'下一步')+'</button>','guide-modal');
    if(at) on('sceneBack',()=>wechat(guided,at-1));
    on('sceneNext',()=>{
      if(!last) wechat(guided,at+1);
      else if(guided && live()) finish(false);
      else modal.close();
    });
    $('sceneNext').focus();
  }
  function finish(early){
    if(!live()) return;
    const id=progress.id;
    const modified=!!draft.revision || dirty;
    const screen=dialog(early?'结束这次练习？':'可以开始创作了',
      `<section class="guide-finish"><img width="64" height="64" src="assets/128.png" alt="">
      <h3>${early?'退出后可以从帮助重新学习':'你已经走完了第一篇推文的制作流程'}</h3>
      <p>回到稿件库，可新建推文、导入已有文稿，或连接常用的 AI。练习内容只保存在本机。</p>
      ${modified?'<label><input type="checkbox" id="keepPractice" checked> 保留这篇练习稿</label><small>取消勾选会将练习稿移至回收站。</small>':'<small>示例未修改，不会存入稿件库。</small>'}
      <p id="finishError" role="alert"></p></section>`,
      '<button id="tourAI" class="outline">连接 AI</button><button id="tourDone" class="primary">'+(early?'结束练习':'开始创作')+'</button>','guide-modal');
    async function leave(ai){
      if(busy || !live() || id!==draft.id) return;
      busy=true;
      const keep=$('keepPractice')?.checked??true;
      $('close').disabled=$('tourAI').disabled=$('tourDone').disabled=true;
      if ($('keepPractice')) $('keepPractice').disabled=true;
      modal.oncancel=ev=>ev.preventDefault();
      try{
        await shelf.home();
        if(!shelf.visible()){
          $('finishError').textContent='保存尚未完成，请返回练习稿检查。';
          return;
        }
        if(!keep && progress.id===id && id.startsWith('practice-')){
          await library.organize('trash',id);
        }
        store(modified?{}:{welcome:true});
        $('resumeTour')?.remove();
        await shelf.refresh();
        modal.close();
        $('libraryNew').focus({preventScroll:true});
        if(ai) openConnectionCenter();
      }catch{
        if(screen.active()) $('finishError').textContent='操作未完成，练习稿仍可在稿件库或回收站中找到。';
      }finally{
        busy=false;
        if(screen.active()){
          $('close').disabled=$('tourAI').disabled=$('tourDone').disabled=false;
          if ($('keepPractice')) $('keepPractice').disabled=false;
          modal.oncancel=null;
        }
      }
    }
    on('tourAI',()=>leave(true));
    on('tourDone',()=>leave(false));
  }
  function intercept(){
    if(!progress.id || draft?.id!==progress.id || shelf.visible()) return false;
    wechat(live());
    return true;
  }
  return {coastLesson,installed,welcome,help,bindHelp,editing,libraryReady,intercept};
})();
