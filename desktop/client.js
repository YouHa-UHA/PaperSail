// Loaded in the desktop build in place of the extension's tab bridge.
const desktop = window.papersail;
let browserState = {};
let targetProbe = null;
let inFlight = false;
let checking = false;
let requestVersion = 0;

async function wechatDialog() {
  if (window.paperGuide?.intercept()) return;
  if (!draft || shelf.visible() || inFlight) return;
  if(resolveMissingPictures())return;
  await save();
  if (storageError || !draft || shelf.visible()) return;
  renderManuscript();
  await desktop.navigate('wechat');
}

function renderManuscript() {
  const img = coverData(draft,'wide');
  const photos = articleAssets(draft).map(asset=>({asset}));
  const placeholders = unresolvedMedia(draft);
  $('manuscriptSummary').innerHTML = `
    <div class="summary-head">当前稿件<button id="revise" class="flat">返回修改</button></div>
    ${img?`<img class="wide-preview" src="${img}" alt="横版封面">`:''}
    <h2>${e(draft.title || '未命名推文')}</h2>
    <div class="summary-stats">${e($('stats').textContent)} · 摘要 ${draft.digest.length} 字</div>
    ${placeholders.length ? `<div class="notice">还有 ${placeholders.length} 处配图占位。</div>` : ''}
  `;
  on('revise',()=>desktop.navigate('editor'));
  const covers = ['wide','square'].filter(key=>coverData(draft,key));
  $('material').innerHTML=`
    ${covers.length ? `<h3>封面</h3>
    <div class="cover-pair">${covers.map(key=>`<button data-get-cover="${key}" class="outline">${icon('Download')}${coverName(key)}</button>`).join('')}</div>
    <p class="hint">可在填入前同步封面，也可下载后手动设置。</p>` : ''}
    ${photos.length?`<h3>正文原图</h3>
      ${photos.map((b,n)=>`<button class="original" data-file="${n}" title="下载原图">
      <img alt="" src="${assetPreview(draft.assets[b.asset])}"><span>${e(draft.assets[b.asset].name)}</span>${icon('Download')}</button>`).join('')}`:''}
    <div class="copy-meta"><button id="copyTitle" class="outline">${icon('Copy')}标题</button>
      <button id="copyDigest" class="outline" ${draft.digest?'':'disabled'}>${icon('Copy')}摘要</button></div>`;
  $$('[data-get-cover]').forEach(btn=>btn.onclick=()=>saveCover(btn.dataset.getCover));
  $$('[data-file]').forEach(btn=>btn.onclick=()=>{
    const img=draft.assets[photos[Number(btn.dataset.file)].asset];
    download(img.name,img.dataUrl);
  });
  for (const [id,key] of [['copyTitle','title'],['copyDigest','digest']]) {
    const button=$(id);
    const before=[...button.childNodes];
    let restore;
    on(id,async()=>{
      try {
        await navigator.clipboard.writeText(draft[key]);
        button.textContent='已复制';
      } catch { button.textContent='复制失败'; }
      clearTimeout(restore);
      restore=setTimeout(()=>button.replaceChildren(...before),1500);
    });
  }
}

function resetProbe() {
  requestVersion++;
  targetProbe=null;
  checking=false;
  $('writeStatus').textContent='';
  $('applyArticle').hidden=true;
  $('checkTarget').textContent='填入当前图文';
}
function disableNavigation(busy) {
  inFlight=busy;
  for (const btn of $$('#browserHeader button, #browserBar button, #revise, #pageList, #checkTarget, #applyArticle')) {
    btn.disabled=busy;
  }
  refreshButtons();
}
function refreshButtons() {
  $('prevPage').disabled=inFlight || !browserState.back;
  $('nextPage').disabled=inFlight || !browserState.forward;
  $('checkTarget').disabled=inFlight || checking || browserState.loading;
  $('applyArticle').disabled=inFlight || browserState.loading || !targetProbe;
}
function stateChanged(state) {
  const previous=browserState;
  browserState=state;
  const visible=state.active!=null;
  const changed=state.active!==previous.active || previous.generation!==state.generation;
  document.body.classList.toggle('browsing',visible);
  $('browserArea').hidden=!visible;
  $('libraryPage').inert=visible;
  if (changed) {
    resetProbe();
    if (visible && inFlight && state.active===previous.active) {
      $('writeStatus').textContent='页面已变化，本次操作已停止。请检查已填内容，重新核对后再试。';
    }
  }
  if ((!visible && previous.active!=null) || (visible && state.fromLibrary && !previous.fromLibrary)) {
    $('manuscriptSummary').replaceChildren();
    $('material').replaceChildren();
  }
  if (!visible) {
    if (previous.active!=null && previous.fromLibrary) $('shelfWechat').focus({preventScroll:true});
    return;
  }
  if (previous.active==null || previous.fromLibrary!==state.fromLibrary) {
    $('returnDesk').innerHTML=icon('ArrowLeft')+(state.fromLibrary?'稿件库':'创作工作台');
    $('expandPage').hidden=state.fromLibrary;
    $('handoff').hidden=state.fromLibrary;
  }
  $('browserArea').classList.toggle('expanded',state.expanded);
  $('expandPage').innerHTML=icon('PanelLeft')+(state.expanded?'展开稿件栏':'收起稿件栏');
  $('pageList').replaceChildren(...state.pages.map(item=>new Option(item.title,String(item.id))));
  $('pageList').value=String(state.active);
  $('pageList').disabled=state.pages.length<2 || inFlight;
  $('pageInfo').textContent=state.loading?'载入中…':state.error;
  if (changed) $('handoff').scrollTop=0;
  refreshButtons();
}

async function checkTarget(only=null) {
  if (!draft || browserState.fromLibrary || checking || inFlight || browserState.active==null) return;
  resetProbe();
  const version=requestVersion;
  const id=browserState.active;
  if (!draft.title.trim() || !draft.blocks.some(b=>b.text.trim() || b.asset || b.type==='interactive' || b.type==='html')) {
    $('writeStatus').textContent='请先返回工作台补全标题和正文。';
    return;
  }
  checking=true;
  refreshButtons();
  $('writeStatus').textContent='正在读取当前图文并准备封面…';
  const [result,review]=await Promise.all([
    desktop.inspect(id).catch(()=>({error:'页面暂不可用，请重新打开要填入的图文。'})),
    createCoverReview(draft)
  ]);
  if (version!==requestVersion || id!==browserState.active) return;
  checking=false;
  $('checkTarget').textContent='重新核对当前页';
  if (result.ok && result.fingerprint && result.account?.trim()) {
    if(only){
      if(result.coverRetry!==only.retry || result.account!==only.account || result.blank ||
         draft!==only.doc || draft.updated!==only.updated || !review.selected()){
        $('writeStatus').textContent='图文、账号或封面已变化，不能单独重试。请在微信核对当前图文。';
        refreshButtons();return;
      }
      targetProbe={...result,review,only};
      $('applyArticle').hidden=false;
      $('applyArticle').textContent='确认只重试封面';
      $('writeStatus').innerHTML='<strong>仅更新当前封面</strong><div>账号 · '+e(result.account)+'</div><div>图文 · '+e(result.title)+'</div><p>复用刚才上传的封面，保留正文、标题和摘要。</p>';
      review.element.querySelector('label').hidden=true;
      review.element.querySelector('.cover-note').textContent='请确认两种裁切。';
      $('writeStatus').append(review.element);
      refreshButtons();return;
    }
    targetProbe={...result,review};
    $('applyArticle').hidden=false;
    $('applyArticle').textContent=result.blank?'确认填入':'确认覆盖';
    const total=articleAssets(draft).length;
    const upload=total ? '正文原图将上传至当前公众号素材库。' : '';
    const original=result.title || (result.blank?'未命名新图文':'未填写标题');
    $('writeStatus').innerHTML=`
      <strong class="${result.blank?'':'warning'}">${icon(result.blank?'CircleCheck':'CircleAlert')}${result.blank?'核对当前图文':'即将覆盖当前图文'}</strong>
      <div>账号 · ${e(result.account || '请在右侧确认公众号')}</div>
      <div>原题 · ${e(original)}</div>
      <div>新题 · ${e(draft.title)}</div>
      <p class="write-scope">将${result.blank?'填入':'替换'}标题、摘要、正文和正文配图，保留作者。${draft.digest.trim()?'':'本稿摘要为空。'}${upload}</p>`;
    const pictures=pictureReview(draft,async()=>{
      if (inFlight || version!==requestVersion || id!==browserState.active) return false;
      resetProbe();
      refreshButtons();
      await desktop.navigate('editor');
      return browserState.active==null && !shelf.visible();
    });
    if (pictures) $('writeStatus').append(pictures);
    $('writeStatus').append(review.element);
  } else {
    $('writeStatus').innerHTML=`<strong class="warning">${icon('CircleAlert')}未找到可填入的图文</strong>${e(result.error||'请在右侧打开图文编辑页后重试。')}`;
  }
  if (result.diagnostics?.length) {
    const message=document.createElement('div');
    message.textContent=result.diagnostics.join(' ');
    $('writeStatus').append(message);
  }
  refreshButtons();
  $('importCard').scrollIntoView({block:'nearest'});
}

async function applyArticle() {
  if (!draft || browserState.fromLibrary || !targetProbe || inFlight) return;
  const {active, generation}=browserState;
  const {fingerprint,review,blank,account,only}=targetProbe;
  const doc=draft,updated=draft.updated;
  if (!review.isCurrent()) {
    resetProbe();
    $('writeStatus').textContent='稿件已修改，请重新核对本次填入的内容。';
    refreshButtons();
    return;
  }
  targetProbe=null;
  disableNavigation(true);
  let article={images:[]};
  const cover=review.selected();
  $('writeStatus').textContent=only?'正在单独重试封面…':cover?'正在填入图文并同步封面，请保持编辑页打开。':'正在填入图文，请保持编辑页打开。';
  let result,record='',attempt=false;
  try {
    if(only)article={coverOnly:only.retry,images:[]};
    else{
      article=transferData(await withOriginals(papersailCore.bodyOnly(draft)));
      if (cover) article.cover=cover;
    }
    if (active!==browserState.active || generation!==browserState.generation) throw Error('请重新核对编辑页。');
    review.checkSource();
    attempt=true;
    result=await desktop.insert(active,fingerprint,article,!blank);
    if (active!==browserState.active || generation!==browserState.generation) return;
    record=await recordWrite(result);
  } catch (error) {
    result={error:attempt?'导入中断，请先核对当前页的内容。':error.message,partial:attempt};
  } finally {
    disableNavigation(false);
  }
  if (active!==browserState.active || generation!==browserState.generation) return;
  $('applyArticle').hidden=true;
  $('checkTarget').textContent='重新核对整篇';
  if(only){
    const ok=result.ok&&result.coverOnly&&result.cover?.ok;
    $('writeStatus').innerHTML='<strong class="'+(ok?'':'warning')+'">'+(ok?'封面已重试，请在微信核对裁切并保存':'封面未确认，请在微信核对')+'</strong><p>'+e(result.error||result.cover?.message||'本次未提交正文。')+'</p>';
    return;
  }
  const rows=[];
  function row(ok,label) {
    return `<div class="verification ${ok?'':'warning'}">${icon(ok?'CircleCheck':'CircleAlert')}<span>${e(label)}</span></div>`;
  }
  if (result.fields && (result.ok || result.partial)) {
    for (const [key,label] of [['title','标题'],['digest','摘要'],['body','正文']]) {
      const ok=result.fields[key];
      rows.push(row(ok,label+(ok?'已处理':'待核对')));
    }
  }
  for (const [n,image] of (result.images || []).entries()) {
    const file=article.images.find(file=>file.id===image.id) || article.images[n];
    const name=file?.name || '图片 '+(n+1);
    rows.push(row(image.ok, name + (image.ok?'':' · '+(image.message || '转存未确认'))));
  }
  const status=coverReport(article,result);
  if (status) rows.push(row(status.ok, '封面 · '+(status.message || (status.ok?'已同步':'同步未确认'))));
  const complete=result.ok && (!status || status.ok);
  const info=complete
    ? '已填入编辑页，请在微信核对正文和封面，再保存草稿。'
    : (result.partial || result.ok?'已部分填入，请核对右侧内容。':'填入未完成，可在当前页重试。');
  const messages=[...new Set([result.error,...(result.diagnostics || [])].filter(Boolean))];
  $('writeStatus').innerHTML=`<strong class="${complete?'':'warning'}">${e(info)}</strong>`+
    messages.map(message=>`<p>${e(message)}</p>`).join('')+
    (record?`<p>${e(record)}</p>`:'')+
    (rows.length>10?`<details><summary>核对结果 · ${article.images.length} 张图</summary>${rows.join('')}</details>`:rows.join(''));
  const retry=result.cover?.retry;
  if(retry&&result.partial&&result.fields?.body){
    const btn=document.createElement('button');btn.textContent='只重试封面';btn.className='outline';
    btn.onclick=()=>checkTarget({retry,doc,updated,account});
    $('writeStatus').append(btn);
  }
  const failed=(result.images||[]).map((image,index)=>image.ok||image.message==='尚未处理。'?-1:index).filter(n=>n>=0);
  if(failed.length){
    const note=document.createElement('p');
    note.textContent='原图 '+failed.map(i=>i+1).join('、')+' 未转存。原页短时保留已上传图片，重新核对整篇后会复用有效地址。';
    $('writeStatus').append(note);
    for(const i of failed.slice(0,4)){
      const btn=document.createElement('button');btn.className='outline';btn.textContent='定位第 '+(i+1)+' 张原图';
      btn.onclick=()=>{
        const item=document.querySelector('[data-file="'+i+'"]');
        item?.scrollIntoView({block:'center'});item?.focus({preventScroll:true});
      };
      $('writeStatus').append(btn);
    }
  }
  $('importCard').scrollIntoView({block:'start'});
}

function desktopHelp(open) {
  const topic=(key,glyph,name,body,action='')=>
    '<details name="guide" id="guide-'+key+'"'+(open===key?' open':'')+'><summary>'+icon(glyph)+name+icon('ChevronRight')+'</summary>'+
    '<div class="answers">'+body+action+'</div></details>';
  const line=(label,text)=>'<p><b>'+label+'</b>'+text+'</p>';
  const button=(id,label)=>'<button class="outline" id="'+id+'">'+label+'</button>';
  const libraryMode=shelf.visible();
  dialog('使用帮助',
    paperGuide.help() +
    topic('library','FolderOpen','新建、查找和恢复稿件',
      line('开始写作','点「新建推文」直接写，或用「粘贴已有稿」一次带入标题、摘要和正文。新建旁的箭头可打开 HTML 或稿件包。')+
      line('找回稿件','在「全部稿件」搜索稿名、标题或正文。移入回收站的稿件可以恢复。在回收站可多选永久删除，或清除搜索并退出多选后点「清空回收站」。永久删除无法撤销。')+
      line('换电脑','在编辑器右上角「更多操作 → 导出」里，给同事接着改用交接副本，讲座换期用样刊。完整备份还会带上该稿未用的素材。') ,
      libraryMode?button('helpNew','新建推文'):'')+
    topic('writing','FilePenLine','编辑与排版',
      line('改稿','在空行输入 / 查找命令。选中文字可以换样式，连续选几段可做组合排版。在大纲中拖动同级标题可移动整节。')+
      line('试排','点标题旁的画笔就地选样。用「试排版式」在文中看全篇效果，确认后可只换标题、正文或主题色。点「我的版式」保存和分享自己的设计。')+
      line('复用','选中正文或组合，在左侧「插入」中用「存为组件」留住布局。下次插入时换上新内容。讲座还可在样刊试排中保存整期结构。')+
      line('配图','拖进多张照片可试排组图。选中单图可裁切或重新取景。右侧「封面与摘要」可分别设计两种构图。')+
      line('看效果','点「手机预览」检查不同屏宽和两种封面。最终显示以微信保存后重开和真机预览为准。')+
      line('快捷键','按 '+(desktop.windows?'Ctrl+Z':'⌘Z')+' 撤销，按 Esc 退出专注。'),libraryMode?'':button('helpPreview','手机预览'))+
    topic('ai','Sparkles','连接 AI',
      line('首次连接','选择 Codex 或 WorkBuddy。启用后把设置指令交给对应应用，按提示新建会话。纸帆已内置技能。')+
      line('确认能用','WorkBuddy 首次使用需先确认信任。复制验证指令，在新会话中发送。纸帆收到调用后会显示验证时间。')+
      line('找回修改前的稿件','打开稿件库行尾菜单，选择「另存 AI 修改前的版本」。'),
      button('helpAI','打开 AI 连接'))+
    topic('wechat','Send','从纸帆到微信后台',
      line('只看后台','从稿件库右上角进入，可查看数据或管理微信草稿。')+
      line('填入推文','先打开要用的本地稿件，再点「带本稿去微信」。登录后选中目标图文，点「填入当前图文」，核对账号和封面再确认。')+
      line('微信诊断','从编辑页左下角的设置查看本稿微信诊断。')+
      line('保存与发布','覆盖会替换标题、摘要和正文，保留作者。请在微信里手动保存草稿、重开并在手机上检查。纸帆不会自动发布。'),
      button('helpIllustrated','查看微信图解')+(libraryMode?'':button('helpSend','打开微信后台')))+
    '<div class="help-version">纸帆 '+e(papersailCore.version)+'</div>', '', 'quick-help');
  on('helpAI',openConnectionCenter);
  paperGuide.bindHelp();
  const go=(key,target)=>{if($(key)) on(key,()=>{modal.close();$(target).click();});};
  go('helpNew','libraryNew');go('helpPreview','preview');go('helpSend','send');
  if(typeof open==='string') $('guide-'+open)?.querySelector('summary').focus();
}

window.addEventListener('DOMContentLoaded',()=>{
  const wechatLabel=icon('Send')+'微信后台';
  $('send').innerHTML=icon('Send')+'带本稿去微信';
  $('shelfHelp').insertAdjacentHTML('afterend',
    `<button class="primary" id="shelfWechat" title="打开内置微信公众平台">${wechatLabel}</button>`);
  on('shelfWechat',async()=>{
    if (!shelf.visible() || switching || inFlight || browserState.active!=null) return;
    try { await desktop.navigate('wechat-library'); }
    catch { toast('微信后台暂时无法打开，请重试'); }
  });
  $('help').removeEventListener('click',helpDialog);
  on('help',desktopHelp);
  document.body.insertAdjacentHTML('beforeend',`
    <section id="browserArea" hidden>
      <header id="browserHeader">
        <div class="brand"><img src="assets/128.png" alt="">纸帆</div>
        <div class="header-divider"></div>
        <button id="returnDesk" class="flat">${icon('ArrowLeft')}创作工作台</button>
        <button id="expandPage" class="flat"></button>
        <div class="push"></div>
        <strong id="modeLabel">微信公众平台</strong>
        <span id="modeHint">mp.weixin.qq.com</span>
      </header>
      <aside id="handoff">
        <section id="manuscriptSummary"></section>
        <section id="importCard">
          <h3>填入图文</h3>
          <p id="instructions" class="hint">在右侧登录公众号，打开要填入的新图文或已有草稿。</p>
          <div id="writeStatus" role="status"></div>
          <button id="applyArticle" class="primary wide" hidden>${icon('Send')}确认填入</button>
          <button id="checkTarget" class="outline wide">填入当前图文</button>
        </section>
        <section id="material"></section>
      </aside>
      <nav id="browserBar">
        <button id="prevPage" title="后退">${icon('ArrowLeft')}</button>
        <button id="nextPage" title="前进">${icon('ArrowRight')}</button>
        <button id="reloadPage" title="刷新">${icon('RefreshCw')}</button>
        <select id="pageList" aria-label="选择标签页"></select>
        <button id="closePage" title="关闭当前页">${icon('X')}</button>
        <span id="pageInfo" role="status"></span>
        <div class="push"></div>
        <button id="homePage" class="flat">后台首页</button>
      </nav>
    </section>`);
  const controls={returnDesk:'editor',expandPage:'expand',prevPage:'back',nextPage:'forward',reloadPage:'reload',homePage:'home',closePage:'close'};
  for (const [id,action] of Object.entries(controls)) on(id,()=>desktop.navigate(action,browserState.active));
  $('pageList').onchange=()=>desktop.navigate('select',Number($('pageList').value));
  on('checkTarget',()=>checkTarget());
  on('applyArticle',applyArticle);
  desktop.onState(stateChanged);
  if(papersailCore.development) {
    document.title='纸帆 3 · '+papersailCore.version;
    for(const brand of $$('.brand')) brand.title='纸帆 3 · '+papersailCore.version;
  }
  if(desktop.updates) window.paperUpdates=bindUpdates(desktop.updates);
  bindClose();
  // Draft keyboard shortcuts belong only to the editor.
  window.addEventListener('keydown',event=>{
    if (browserState.active!=null && browserState.fromLibrary) {
      event.stopPropagation();
      return;
    }
    if (browserState.active!=null && (event.metaKey||event.ctrlKey) && ['s','z','y'].includes(event.key.toLowerCase())) {
      event.stopPropagation();
    }
  },true);
});


// Control the editor only. The browser's own unsaved work has a separate prompt.
function bindClose() {
  let exit=null,composing=false;
  const changedForms=new WeakSet();
  const waiting='正在保存最新修改，暂时不能编辑…';
  document.addEventListener('compositionstart',()=>{composing=true;},true);
  document.addEventListener('compositionend',()=>{composing=false;},true);
  for (const type of ['input','change']) document.addEventListener(type,event=>{
    const form=event.target.closest?.('dialog[open]');
    if(form && (event.target.matches('textarea,input:not([type=search]),select')||event.target.isContentEditable))
      changedForms.add(form);
  },true);
  document.addEventListener('close',event=>changedForms.delete(event.target),true);
  window.addEventListener('keydown',event=>{
    if(exit){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  desktop.onQuit(async id=>{
    const focus=document.activeElement;
    const state={id,focus,prior:document.body.inert,dialogs:[]};
    const selection=window.getSelection();
    if(focus?.isContentEditable && selection?.rangeCount && focus.contains(selection.anchorNode))
      state.range=selection.getRangeAt(0).cloneRange();
    state.wait=setTimeout(()=>{if(exit===state) toast(waiting);},250);
    exit=state;
    focus?.blur();
    document.body.inert=true;
    for (const panel of document.querySelectorAll('dialog[open]:not([inert])')){
      panel.inert=true;
      state.dialogs.push(panel);
    }
    // Give the native IME and ProseMirror a task to dispatch final input.
    await new Promise(resolve=>setTimeout(resolve,0));
    if(composing || !(await flushForClose(()=>exit===state))) return 'failed';
    if(exit!==state || dirty || storageError || switching) return 'failed';
    return [...document.querySelectorAll('dialog[open]')].some(d=>changedForms.has(d)&&d.dataset.workSaved!=='true')?'form':'saved';
  },id=>{
    if(exit?.id!==id) return;
    const state=exit;
    clearTimeout(state.wait);
    if($('toast').textContent===waiting) $('toast').hidden=true;
    exit=null;
    document.body.inert=state.prior;
    for(const panel of state.dialogs) panel.inert=false;
    if(state.focus?.isConnected) state.focus.focus({preventScroll:true});
    if(state.range && state.focus.contains(state.range.commonAncestorContainer)){
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(state.range);
    }
  });
}

// The updater is desktop-only. The main process owns the signed release,
// network, filenames and installer. The renderer only sends named actions.
function bindUpdates(api) {
  $('shelfConnect').insertAdjacentHTML('beforebegin',
    `<button id="updateNotice" class="flat" hidden aria-haspopup="dialog">${icon('ArrowUp')}<span></span></button>`);
  document.body.insertAdjacentHTML('beforeend',`
    <dialog id="updatePanel" aria-labelledby="updateTitle">
      <div class="dialog-head">
        <img width="42" height="42" src="assets/128.png" alt="">
        <div class="push"><h2 id="updateTitle" role="status"></h2><p id="updateMeta"></p></div>
        <button type="button" class="flat" id="updateClose" aria-label="关闭" autofocus>${icon('X')}</button>
      </div>
      <section>
        <p id="updateNotes" tabindex="0" hidden></p>
        <div id="updateMeter" hidden>
          <progress id="updateProgress" aria-label="下载进度"></progress><span id="updateBytes"></span>
        </div>
        <p id="updateMessage" hidden></p>
        <div id="updateLinks">
          <button type="button" data-update="release">GitHub 发布页 ${icon('ExternalLink')}</button>
          <button type="button" id="refreshRelease">${icon('RefreshCw')}重新检查</button>
        </div>
      </section>
      <footer id="updateButtons">
        <button type="button" data-update="skip">跳过此版本</button>
        <span class="push"></span>
        <button type="button" data-update="later">稍后提醒</button>
        <button type="button" data-update="cancel" class="outline">取消下载</button>
        <button type="button" data-update="check" class="primary">重新检查</button>
        <button type="button" data-update="download" class="primary"></button>
        <button type="button" data-update="reveal"></button>
        <button type="button" data-update="install" class="primary">安装并重启纸帆</button>
        <button type="button" data-update="dismiss" class="primary">完成</button>
      </footer>
    </dialog>`);
  const panel=$('updatePanel'),notice=$('updateNotice'),close=$('updateClose');
  const action=name=>panel.querySelector('[data-update="'+name+'"]');
  const mb=bytes=>(bytes/1048576).toFixed(1)+' MB';
  let state={phase:'idle',current:papersailCore.version},serial=0;
  function display(next) {
    state=next;
    const {phase,current,version,size,received,notes,platform}=state;
    const ready=phase==='ready',busy=phase==='downloading',available=phase==='available',failed=phase==='error';
    const install=ready&&platform==='win32'&&state.canInstall;
    notice.hidden=!state.notify;
    notice.querySelector('span').textContent=ready?'更新已下载':busy?'正在下载':'有新版本';
    if($('checkUpdates')) {
      $('checkUpdates').textContent=busy?'查看下载':version?'查看更新':'检查更新';
      if($('dailyUpdates').disabled&&typeof state.auto==='boolean'){
        $('dailyUpdates').checked=state.auto;
        $('dailyUpdates').disabled=false;
      }
    }
    if(!panel.open)return;
    const title={
      idle:'软件更新',checking:'正在检查更新…',current:'已是最新版本',available:'纸帆 '+version+' 已发布',
      downloading:'正在下载纸帆 '+version,ready:'纸帆 '+version+' 已下载',installing:'正在准备安装…',
      error:version?'更新未完成':'暂时无法检查更新'
    }[phase];
    if($('updateTitle').textContent!==title)$('updateTitle').textContent=title;
    $('updateMeta').textContent='当前版本 '+current+(version&&size&&!busy?'　·　'+mb(size):'');
    const changes=$('updateNotes');
    changes.hidden=!notes||!version||(!available&&!failed);
    if(!changes.hidden&&changes.textContent!==notes)changes.textContent=notes;
    $('updateMeter').hidden=!busy;
    if(busy){
      $('updateProgress').max=size;
      $('updateProgress').value=received;
      $('updateBytes').textContent=mb(received)+' / '+mb(size);
    }
    let message=state.message;
    if(ready&&!message){
      if(platform==='darwin')message='解压 ZIP，保存稿件并退出纸帆。先打开新版，确认可用后再替换「应用程序」里的旧版。\n若 macOS 无法验证新版，请保留旧版。';
      else message=install?'保存稿件后，纸帆会退出并安装新版。':'保存稿件并退出纸帆后，打开下载的安装包。';
    }
    $('updateMessage').textContent=message||'';
    $('updateMessage').hidden=!message;
    $('updateMessage').classList.toggle('problem',failed);
    $('updateLinks').hidden=busy||phase==='installing'||phase==='checking';
    $('refreshRelease').hidden=!(ready||available||(failed&&version));
    $('updateButtons').hidden=phase==='installing'||phase==='checking';
    action('skip').hidden=!available||state.skipped;
    action('later').hidden=!(available||ready)||state.skipped;
    action('download').hidden=!available&&!(failed&&version);
    action('download').textContent=failed?'重新下载':'下载更新';
    action('reveal').hidden=!ready;
    action('reveal').textContent=platform==='darwin'?'在访达中显示':'打开所在文件夹';
    action('reveal').classList.toggle('primary',!install);
    action('install').hidden=!install;
    action('cancel').hidden=!busy;
    action('check').hidden=!((failed&&!version)||phase==='idle');
    action('dismiss').hidden=phase!=='current';
    if(document.activeElement?.closest('[hidden]')||document.activeElement===document.body)close.focus();
  }
  async function request(name){
    // Push messages can arrive before a pending IPC response.
    const id=++serial;
    try {
      const next=await (name?api.act(name):api.get());
      if(id===serial)display(next);
      return next;
    } catch {
      if(id===serial)display({...state,phase:'error',message:'无法连接更新服务，请稍后重试。'});
    }
  }
  api.subscribe(next=>{++serial;display(next);});
  request();
  function show(){
    panel.showModal();
    display(state);
    if(state.phase==='idle'||state.phase==='current'||(state.phase==='error'&&!state.version))request('check');
  }
  notice.onclick=show;
  $('refreshRelease').onclick=()=>request('check');
  close.onclick=()=>panel.close();
  panel.onclick=async event=>{
    const name=event.target.closest('button')?.dataset.update;
    if(!name)return;
    if(name==='dismiss')return panel.close();
    if(name==='skip'||name==='later')panel.close();
    await request(name);
  };
  // Keep preferences in the original form. Checking or dismissing a release
  // never commits a pending change to that form.
  function preferences(){
    const prefs=$('shelfForm').querySelector('.pref-checks');
    prefs.insertAdjacentHTML('beforeend',
      '<label><input type="checkbox" disabled id="dailyUpdates">每天自动检查更新</label>');
    prefs.insertAdjacentHTML('afterend',
      `<div class="cleanup-row"><span>纸帆 ${e(state.current)}</span><button type="button" class="outline" id="checkUpdates" aria-haspopup="dialog"></button></div>`);
    $('checkUpdates').onclick=show;
    const daily=$('dailyUpdates');
    display(state);
    return async()=>{
      if(daily.disabled||daily.checked===state.auto)return;
      const enabled=daily.checked;
      const next=await request(enabled?'enable':'disable');
      if(next?.auto!==enabled)throw Error('未能保存更新检查设置，请重试。');
    };
  }
  return {preferences};
}
