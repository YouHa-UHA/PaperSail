const officialSite='https://mp.weixin.qq.com/';
function isExtension() {
  return location.protocol==='chrome-extension:' && Boolean(globalThis.chrome?.scripting && chrome.tabs);
}
async function wechatDialog(retryId) {
  if(resolveMissingPictures())return;
  if (!isExtension()) {
    dialog('在扩展中导入微信',`<p class="hint">当前打开的是独立网页。请先下载这份可编辑稿件，再在同一台电脑的 Edge 或 Chrome 打开扩展管理页。</p>
      <div class="message">开启开发人员模式 → 加载解压缩的扩展 → 选择含 manifest.json 的 extension 文件夹。<br><br>点击纸帆图标，从左上角稿件菜单打开稿件包，即可导入微信。</div>
      <p class="hint">独立网页和浏览器扩展各自保存稿件。</p>`,
      '<button id="manual">复制排版正文</button><button class="primary" id="backup">下载稿件包</button>');
    on('backup',()=>packageDialog(snapshot(),shelf.alias()));
    on('manual',()=>{exportDialog();$('copyBody').click();});
    return;
  }
  const pictureCount=articleAssets(draft).length;
  if (!draft.title.trim() || (!pictureCount && !draft.blocks.some(b=>b.text.trim()))) {
    dialog('请补全文稿','<p class="hint">推文需要标题和正文。填写后再导入微信。</p>');
    return;
  }
  dialog('导入微信','<p class="hint">正在查找当前浏览器中的微信图文编辑页…</p>');
  const marker=$('dialogBody').firstChild;
  const reviewPromise=createCoverReview(draft);
  const tabs=await chrome.tabs.query({url:officialSite+'*'});
  const targets=await Promise.all(tabs.map(async tab=>{
    try {
      await chrome.scripting.executeScript({target:{tabId:tab.id},files:['lab-render.js','wechat.js']});
      const probe=await chrome.tabs.sendMessage(tab.id,{type:'PAPERSAIL_PROBE'});
      return {tab,probe:probe || {ok:false,error:'没有收到页面信息，请刷新后重试。'}};
    } catch {
      return {tab,probe:{ok:false,error:'标签页暂时不可用，请刷新后重试。'}};
    }
  }));
  const review=await reviewPromise;
  if (!modal.open || !marker.isConnected) return;
  const available=targets.filter(({probe})=>probe.ok && probe.fingerprint);
  const preferred=Number.isInteger(retryId)?retryId:(available.length===1?available[0].tab.id:null);
  const choices=targets.map(({tab,probe},index)=>{
    const name=probe.account || '请在微信页面核对账号';
    const original=probe.title || (probe.blank?'未命名新图文':'未填写标题');
    const summary=probe.ok ? '原题 · '+original : probe.error;
    const enabled=probe.ok && probe.fingerprint;
    return `<label class="target"><input type="radio" name="target" value="${index}" ${enabled?(tab.id===preferred?'checked':''):'disabled'}>
      <span>${e(name)} · 标签页 ${tab.index+1}<br><small class="hint">${e(summary)} ${e((probe.diagnostics||[]).join(' '))}</small></span></label>`;
  }).join('');
  const missing=unresolvedMedia(draft).length;
  dialog('导入微信',`<p class="hint">在同一浏览器打开新图文或已有草稿。选择目标编辑页，核对公众号和原题。</p>
    <div class="message">新题 · ${e(draft.title)}<br>${pictureCount} 张正文图片${missing?`<br>有 ${missing} 段含配图占位，请核对。`:''}</div>
    ${choices||'<p class="hint">尚未找到微信后台标签页。</p>'}
    <p id="scope" class="message" hidden></p>
    <div class="pair wrap"><button id="goSite" class="flat">${icon('ExternalLink')}打开微信后台</button>
    <button id="scan" class="flat">${icon('RefreshCw')}重新检测</button></div>`,
    '<button id="backToEdit">返回编辑</button><button class="primary" id="confirmSend" disabled>确认填入</button>');
  const pictures=pictureReview(draft,()=>{
    if (!modal.open) return false;
    modal.close();
    return true;
  });
  if (pictures) $('scope').before(pictures);
  $('scope').after(review.element);
  const checked=()=>document.querySelector('input[name=target]:checked');
  const choose=()=>{
    const selected=checked();
    $('confirmSend').disabled=!selected;
    $('scope').hidden=!selected;
    review.element.hidden=!selected;
    if (!selected) return;
    const {probe}=targets[Number(selected.value)];
    $('confirmSend').textContent=probe.blank?'确认填入':'确认覆盖';
    $('scope').textContent=(probe.blank?'将填入':'将覆盖当前图文的')+
      '标题、摘要、正文和正文配图，保留作者。'+(draft.digest.trim()?'':'本稿摘要为空。')+
      (pictureCount?'正文原图将上传至当前公众号素材库。':'');
  };
  choose();
  $$('input[name=target]').forEach(radio=>radio.onchange=choose);
  on('scan',()=>wechatDialog(retryId));
  on('goSite',()=>chrome.tabs.create({url:officialSite}));
  on('backToEdit',()=>modal.close());
  on('confirmSend',()=>{
    if (!checked()) return;
    const target=targets[Number(checked().value)];
    if (!review.isCurrent()) return wechatDialog(target.tab.id);
    sendArticle(target,review);
  });
}

function waitingDialog(title,message) {
  dialog(title,`<p id="transferProgress" class="hint">${e(message)}</p>`);
  $('close').disabled=true;
  modal.oncancel=event=>event.preventDefault();
}

function transferFailure(tab,title,message) {
  dialog(title,`<p class="hint">${e(message)}</p>`,
    '<button id="finish">关闭</button><button id="retry" class="primary">重新检测</button>');
  on('finish',()=>modal.close());
  on('retry',()=>wechatDialog(tab.id));
}

// Stage raw images under the one-use confirmation. The final message only
// references their IDs, keeping large manuscripts out of a single MV3 message.
async function stagePictures(tabId,fingerprint,article) {
  const budget=20*1024*1024-1024;
  const batches=[];
  let batch=[], size=0;
  const encoder=new TextEncoder();
  for (const image of article.images) {
    // Base64 is ASCII. Count metadata separately without copying the full file.
    const bytes=image.dataUrl.length + encoder.encode(JSON.stringify({...image,dataUrl:''})).length + 1;
    if (bytes>=budget) throw Error('“'+image.name+'”超过单张图片的传输上限，请换用较小的原图。');
    if (size+bytes>=budget) {
      batches.push(batch);
      batch=[];
      size=0;
    }
    batch.push(image);
    size+=bytes;
  }
  if (!batches.length && size+article.html.length*3+(article.cover?.dataUrl.length || 0)<budget) return false;
  if (batch.length) batches.push(batch);
  for (const [index,images] of batches.entries()) {
    $('transferProgress').textContent='正在传送正文原图，第 '+(index+1)+' / '+batches.length+' 批…';
    const result=await chrome.tabs.sendMessage(tabId,{type:'PAPERSAIL_PICTURES',fingerprint,images});
    if (!result?.ok) throw Error(result?.error || '图片传送未完成，请重新检测图文编辑页。');
  }
  return batches.length>0;
}

async function sendArticle({tab,probe},review) {
  const cover=review.selected();
  waitingDialog('正在填入图文','正在读取本地稿件和原图，请保持微信编辑页打开…');
  let article, staged;
  const fingerprint=probe.fingerprint;
  try {
    article=transferData(await withOriginals(papersailCore.bodyOnly(draft)));
    if (cover) article.cover=cover;
    review.checkSource();
    staged=await stagePictures(tab.id,fingerprint,article);
    review.checkSource();
  } catch (error) {
    transferFailure(tab,'稿件准备未完成',error.message);
    return;
  }
  $('transferProgress').textContent='正在填入“'+article.title+'”'+(cover?'并同步封面':'')+'。请保持微信编辑页打开。';
  let result;
  try {
    const payload=staged?{...article,images:article.images.map(({id})=>({id}))}:article;
    result=await chrome.tabs.sendMessage(tab.id,{type:'PAPERSAIL_IMPORT',fingerprint,article:payload,overwrite:true,staged});
    if (!result) throw Error('未收到图文编辑页回复');
  } catch {
    result={ok:false,partial:true,error:'未收到完整结果，标签页可能已关闭，或图片数据量超过浏览器限制。请先核对微信编辑页。'};
  }
  const row=(ok,label,action='')=>`<div class="result ${ok?'':'warn'}">${icon(ok?'CircleCheck':'CircleAlert')}<span>${e(label)}</span>${action}</div>`;
  const fieldRows=result.fields && (result.ok || result.partial)?['title','digest','body'].map(key=>{
    const labels={title:'标题',digest:'摘要',body:'正文'};
    return row(result.fields[key],labels[key]+(result.fields[key]?'已处理':'需要核对'));
  }).join(''):'';
  const photos=(result.images||[]).map((item,index)=>{
    const file=article.images.find(file=>file.id===item.id) || article.images[index];
    return row(item.ok,(index+1)+' · '+(file?.name||'配图')+'　'+(item.message||(item.ok?'已转存':'转存未确认')),
      file?`<button class="outline" data-original="${article.images.indexOf(file)}">下载原图</button>`:'');
  }).join('');
  const messages=[...new Set([result.error,...(result.diagnostics || [])].filter(Boolean))];
  if (result.source) {
    try {
      const notice=await recordWrite(result);
      if (notice) messages.push(notice);
    } catch (error) {
      messages.push('未能保存排版对照记录。'+error.message);
    }
  }
  const message=messages.map(text=>`<p class="hint">${e(text)}</p>`).join('');
  const status=coverReport(article,result);
  const coverRow=status?row(status.ok,'封面 · '+(status.message || (status.ok?'已同步':'同步未确认'))):'';
  const complete=result.ok && (!status || status.ok);
  const covers=['wide','square'].filter(k=>coverData(draft,k)).map(k=>`<button class="outline" data-export-cover="${k}">${coverName(k)}</button>`).join('');
  const instruction=complete?'请在微信后台核对正文和两种封面裁切，再保存草稿。':
    (result.partial || result.ok?'请核对已填入的内容。可在当前页重新填入。':'可在当前页重新填入。');
  dialog(complete?'已填入微信编辑页':'填入未完成',message+fieldRows+coverRow+photos+
    `<div class="message">${instruction}</div>
    <div class="pair">${covers}</div>`,
    '<button id="finish">关闭</button><button class="outline" id="retry">重新填入</button><button class="primary" id="visit">查看微信编辑页</button>');
  $$('[data-original]').forEach(button=>button.onclick=()=>{
    const pic=article.images[Number(button.dataset.original)];
    download(pic.name,pic.dataUrl);
  });
  $$('[data-export-cover]').forEach(button=>button.onclick=()=>saveCover(button.dataset.exportCover));
  on('finish',()=>modal.close());
  on('retry',()=>wechatDialog(tab.id));
  on('visit',async()=>{
    try {
      await chrome.windows.update(tab.windowId,{focused:true});
      await chrome.tabs.update(tab.id,{active:true});
    } catch {
      $('visit').textContent='目标标签页已关闭';
      $('visit').disabled=true;
    }
  });
}
