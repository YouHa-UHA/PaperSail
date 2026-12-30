let fileIntent;
// A picker can outlive a selection, and decoding can outlive the picker. A
// later operation on the same target invalidates the earlier one. Never choose
// a new target based on the current cursor after the await.
const photoWrites=new WeakMap();
function imageTarget(action,key){
  const doc=draft,id=doc?.id,anchor=selected,serial=editSerial;
  const block=doc?.blocks.find(b=>b.id===anchor);
  const cover=doc?.covers[key],asset=block?.asset;
  const destination=action==='cover'?doc?.covers:action==='replace'?block:null;
  const ticket={};
  if(destination)photoWrites.set(destination,ticket);
  return ()=>{
    if(!doc||draft!==doc||doc.id!==id||switching||shelf.visible())throw Error('稿件已切换，请重新选图。');
    if(destination&&photoWrites.get(destination)!==ticket)throw Error('图片已重新选择，已忽略上次操作。');
    if(action==='pair'&&serial!==editSerial)throw Error('稿件已更新，请重新选择插入位置。');
    if(action==='library')return;
    if(action==='cover'){
      if(doc.covers[key]!==cover)throw Error('封面已改变，请重新选择。');
      return;
    }
    const target=doc.blocks.find(b=>b.id===anchor);
    if(!target||selected!==anchor)throw Error('选中位置已改变，请重新选图。');
    if(action==='replace'&&(!asset||target.asset!==asset||target!==block||!['profile','image'].includes(target.type)))
      throw Error('图片已改变，请重新选图。');
    return target;
  };
}
function pickImages(action,key) {
  fileIntent={action,key,target:imageTarget(action,key)};
  $('pick').multiple=action==='insert'||action==='library'||action==='pair';
  $('pick').value='';
  $('pick').click();
}
function readImage(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error('未能读取 '+file.name));
    reader.onload=async()=>{
      if (!imageURL.test(reader.result)) return reject(Error('请选择 JPG、PNG、WebP 或 GIF 图片。'));
      const img=new Image();
      img.src=reader.result;
      try {
        await img.decode();
        resolve({name:file.name,dataUrl:reader.result,width:img.naturalWidth,height:img.naturalHeight});
      } catch {
        reject(Error('图片无法打开，请检查 '+file.name));
      }
    };
    reader.readAsDataURL(file);
  });
}
async function cropSlot(key,asset,original,target=imageTarget('cover',key)) {
  target();
  const previous=draft.covers[key];
  const crop=await window.editCover({
    source:original?.dataUrl || draft.assets[asset].dataUrl,
    ratio:key==='wide'?2.35:1,
    initial:original?undefined:previous?.settings
  });
  if (!crop) return;
  target();
  mutate(()=>{
    if (original) draft.assets[asset]=original;
    draft.covers[key]={asset,...crop};
  });
}
function saveCover(key) {
  download((draft.title||'推文')+'-'+coverName(key)+'.jpg',coverData(draft,key));
}
async function addImages(files,action,key,target=imageTarget(action,key)) {
  if (!files.length) return;
  try {
    target();
    if(action==='pair'&&files.length!==2)throw Error('双栏画册需要同时选择两张照片。');
    const images=await Promise.all(files.map(readImage));
    const anchorBlock=target();
    const assets=Object.fromEntries(images.map(image=>[uid(),image]));
    const ids=Object.keys(assets);
    if(action==='pair')return paperPhotoLayout.stage(assets);
    if(action==='photoText')return paperDesk.photoText(assets,target);
    if (action==='cover') return await cropSlot(key,ids[0],images[0],target);
    const frame=action==='replace'&&anchorBlock.frame;
    const replacement=frame?await paperPhotoCrop.bodyCrop(images[0],frame,anchorBlock.cropSettings,{interactive:false}):null;
    target();
    mutate(()=>{
      Object.assign(draft.assets,assets);
      if(action==='replace'){
        if(replacement)paperPhotoCrop.installCrop(anchorBlock,ids[0],frame,replacement);
        else anchorBlock.asset=ids[0];
      }
      if (action==='insert'||action==='single') {
        selected=anchorBlock.id;
        placeBlocks(ids.map(id=>block('image','',id)));
      }
    });
    if (replacement) toast('已沿用原比例与焦点，可在图片设置里重新取景');
    if (action==='insert'||action==='single') jump(selected);
    if (action==='insert' && ids.length>1) window.paperStudio?.suggestAlbum(ids);
    if (action==='library') toast('已添加 '+ids.length+' 张原图，点图片可插入正文');
  } catch (error) {toast(error.message);}
}
function bindFiles() {
  $('pick').oncancel=()=>{fileIntent=null};
  $('pick').onchange=()=>{
    const intent=fileIntent;
    fileIntent=null;
    if(intent)addImages(Array.from($('pick').files),intent.action,intent.key,intent.target);
  };
  $('openFile').onchange=async()=>{
    const file=$('openFile').files[0];
    if (!file) return;
    try {
      const doc=readProject(await file.text());
      await openDraft(doc);
    } catch {
      dialog('无法打开稿件','<p class="hint">请使用纸帆导出的可编辑 JSON 文件，并检查正文、配图和封面是否完整。</p>');
    }
  };
  on('gallery',event=>{
    const btn=event.target.closest('button');
    if (!btn) return;
    const {add,download:id}=btn.dataset;
    if (add) insert([block('image','',add)],false);
    if (id) download(draft.assets[id].name,draft.assets[id].dataUrl);
  });
  on('coverSlots',event=>{
    const btn=event.target.closest('[data-cover]');
    if (!btn) return;
    const key=btn.closest('.slot').dataset.key;
    if (btn.dataset.cover==='pick') pickImages('cover',key);
    if (btn.dataset.cover==='crop') {
      const operation=draft.covers[key]?.design ? window.paperCoverDesigner.open(key) : cropSlot(key,draft.covers[key].asset);
      operation.catch(error=>toast(error.message));
    }
    if (btn.dataset.cover==='download') saveCover(key);
  });
  const area=$('scroll');
  area.ondragover=event=>{
    event.preventDefault();
    if (event.dataTransfer.types.includes('Files')) area.classList.add('drop');
  };
  area.ondragleave=()=>area.classList.remove('drop');
  area.ondrop=event=>{
    event.preventDefault();
    area.classList.remove('drop');
    const anchor=event.target.closest('.block')?.dataset.id;
    if (anchor) selectBlock(anchor);
    addImages(Array.from(event.dataTransfer.files),'insert');
  };
}

const aiPrompt=`纸帆支持粘贴 Markdown。各行可使用下列格式，按需选用。
# 标题
摘要：摘要文本
## 二级标题
### 三级标题
每个自然段单独一行，**加粗**。
> 引文
【配图：文件名】是后续补图的占位标记。
`;
function manuscriptDialog(fresh) {
  const doc=draft,anchor=selected,serial=editSerial;
  const empty=!fresh && !hasMaterial(draft);
  const whole=fresh||empty;
  const grouped=!whole && current()?.album;
  const split=!whole && papersailWriting.splitForPaste();
  dialog(fresh?'从文稿新建':'粘贴文稿',`<p class="hint">粘贴 Markdown 或已有正文。可复制纸帆支持的格式给其他工具。</p>
    <div class="pair" style="margin-top:14px"><button id="prompt" class="outline">${icon('Copy')}复制格式说明</button><button id="example">查看格式</button></div>
    <textarea id="manuscript" rows="11" placeholder="# 文章标题&#10;摘要：一段分享摘要&#10;&#10;开场段落&#10;&#10;## 章节标题&#10;正文内容"></textarea>
    <p class="hint" id="parseHint" style="margin-top:8px">${whole?'将同时导入标题、摘要和正文。':'只插入正文，保留当前稿件的标题和摘要。'}</p>`,
    fresh?'<button class="primary" id="createText">新建推文</button>':'<button class="primary" id="insertText">'+(empty?'导入整篇':grouped?'插入组图下方':'在此处插入正文')+'</button>');
  $('manuscript').focus();
  on('prompt',async()=>{
    try {
      await navigator.clipboard.writeText(aiPrompt);
      $('prompt').textContent='已复制';
    } catch {
      $('parseHint').textContent='请手动复制下方格式说明';
      const area=document.createElement('textarea');
      area.rows=6;
      area.value=aiPrompt;
      $('dialogBody').append(area);
      area.select();
    }
  });
  on('example',()=>{
    $('parseHint').textContent='首行 # 标题，下一行 摘要：…，## 章节，### 小标题，> 引文，**重点**。插入原稿时只取正文部分。';
  });
  function apply(newDraft) {
    try {
      if(!newDraft&&(draft!==doc||selected!==anchor||serial!==editSerial||shelf.visible()))throw Error('稿件已变化，请重新确认插入位置。');
      const parsed=parseManuscript($('manuscript').value,whole);
      if (newDraft) {
        openDraft(createDraft(parsed));
      } else {
        modal.close();
        if(empty)mutate(()=>{Object.assign(draft,parsed);selected=parsed.blocks[0].id;});
        else if(split){
          mutate(()=>{
            draft.blocks.splice(position(),1,split[0],...parsed.blocks,split[1]);
            selected=parsed.blocks[0].id;
          });
          jump(selected,false);
        }else insert(parsed.blocks,false);
      }
      document.querySelector('.left').classList.remove('open');
    } catch (error) {
      $('parseHint').textContent=error.message;
    }
  }
  on(fresh?'createText':'insertText',()=>apply(fresh));
}
function readableSize(bytes) {
  if (bytes==null) return '大小待计算';
  if (bytes<1024) return bytes+' B';
  return bytes<1048576?(bytes/1024).toFixed(1)+' KB':(bytes/1048576).toFixed(1)+' MB';
}
async function projectDownload(source=draft,fileName='',scope='backup',active=()=>true) {
  const article=await withOriginals(papersailCore.portableArticle(source,scope));
  if (!active()) return;
  // Validate a disposable copy. Import may normalize old HTML or layout metadata.
  validateProject({...article,blocks:article.blocks.map(b=>({...b}))},papersailCore.projectFormat);
  const suffix=scope==='handoff'?'-交接副本':'-完整备份';
  downloadText((fileName||article.title||'未命名推文')+suffix+'.papersail.json',
    JSON.stringify({format:papersailCore.projectFormat,article}),'application/json');
}
function packageDialog(source,fileName='',extras='') {
  const name=fileName||source.title||'未命名推文';
  let plan;
  try {plan=papersailCore.planMedia(source);}
  catch (err) {
    dialog('无法导出稿件包','<p class="hint">'+e(err.message)+'</p>'+extras);
    return;
  }
  const size=scope=>readableSize(papersailCore.estimateBytes(papersailCore.portableArticle(source,scope,plan),papersailCore.originalSizes));
  const choice=(key,label,detail,symbol,scope)=>menu(key,symbol,label,detail,'约 '+size(scope));
  const total=Object.keys(source.assets).length,used=Object.keys(plan.referenced).length;
  const unused=plan.unused.length;
  const summary=`<section class="package-summary"><strong>${e(name)}</strong>
    <p>正文 ${plan.body} 张图<span>封面 ${plan.covers} 份</span><span>未使用 ${unused} 项</span></p></section>`;
  const reusable=source.edition&&window.paperEditions&&!paperEditions.problem(source);
  const choices=choice('exportHandoff','给同事接着改','交接副本 · 可继续编辑，带上本稿用到的 '+used+' 项素材','Files','handoff')+
    (reusable?menu('exportNext','LayoutTemplate','给同事写下一期','样刊 · 交接栏目版式，不带本期文字和照片'):'')+
    choice('project','完整备份','可继续编辑，保留'+(unused?'全部 '+total+' 项素材，包括未使用的 '+unused+' 项':'全部 '+total+' 项素材'),'FileArchive','backup');
  const caution=plan.originals?`<p class="crop-note">${icon('CircleAlert')}<span>两种稿件包都保留裁切原图，接收人可以看到裁切范围外的画面。</span></p>`:'';
  const list=unused?`<details class="package-unused"><summary>查看未使用的 ${unused} 项素材</summary>
    <ul>${plan.unused.map(id=>'<li>'+e(source.assets[id]?.name||'未命名图片')+'</li>').join('')}</ul></details>`:'';
  const {active}=dialog(extras?'导出稿件':'导出稿件包',summary+choices+caution+list+
    '<p role="status" id="packageStatus" hidden></p>'+(extras?'<section class="package-other">'+extras+'</section>':''),'','package-dialog');
  if(reusable)on('exportNext',()=>paperEditions.share(source));
  const status=$('packageStatus');
  const buttons=[$('exportHandoff'),$('project')];
  for (const button of buttons) button.onclick=async()=>{
    if (buttons.some(b=>b.disabled)) return;
    buttons.forEach(b=>b.disabled=true);
    status.hidden=false;status.className='';status.textContent='正在整理原图…';
    try {
      await projectDownload(source,fileName,button.id==='exportHandoff'?'handoff':'backup',active);
      if (active()) status.hidden=true;
    } catch (error) {
      if (active()) {
        status.className='problem';
        status.textContent=error.message+' 未导出，原稿保持不变。';
      }
    } finally {buttons.forEach(b=>b.disabled=false);}
  };
}
// Returning true cancels the outbound operation. A project backup always
// preserves the draft exactly, so it remains available even with missing media.
function resolveMissingPictures(){
  const missing=unresolvedMedia(draft);
  if(!missing.length)return false;
  const doc=draft,serial=editSerial,first=missing[0];
  dialog('有 '+missing.length+' 处配图待补',
    '<p class="hint">请先在正文补图，或删去不需要的占位。可编辑稿件包会完整保留这些位置。</p>',
    '<button id="omitMedia" class="outline">移除全部占位</button><button id="findMedia" class="primary">查看第一处</button>');
  function valid(){
    modal.close();
    if(doc===draft&&serial===editSerial&&!shelf.visible())return true;
    toast('稿件已变化，请重新检查配图。');return false;
  }
  on('findMedia',()=>{
    if(!valid())return;
    if(first.id){
      const b=draft.blocks.find(b=>b.id===first.id);
      jump(first.id,!photoSlot(b));
      if(photoSlot(b))pickImages('insert');
    }else{
      if(first.field==='digest')changeTab(document.querySelector('[data-pane=covers]'));
      $(first.field).focus();
    }
  });
  on('omitMedia',()=>{
    if(!valid())return;
    const index=position();
    mutate(()=>{
      draft.title=cleanMediaText(draft.title);draft.digest=cleanMediaText(draft.digest);
      draft.blocks=draft.blocks.filter(b=>!photoSlot(b)).map(readerBlock);
      if(!draft.blocks.length)draft.blocks.push(block());
      if(!draft.blocks.some(b=>b.id===selected))selected=draft.blocks[Math.min(index,draft.blocks.length-1)].id;
    });
    toast('已移除配图占位，可撤销。');
  });
  return true;
}
function exportDialog() {
  packageDialog(snapshot(),shelf.alias(),
    menu('html','FileCode2','离线网页','适合审阅，打开即可看图文')+
    menu('copyBody','Copy','复制排版正文','粘贴富文本，按标记在微信中补入原图')+
    ['wide','square'].filter(key=>coverData(draft,key)).map(key=>menu('download-'+key,'Image','导出封面 · '+coverName(key))).join(''));
  on('html',async()=>{
    if(resolveMissingPictures())return;
    const original=await withOriginals(papersailCore.bodyOnly(draft)).catch(err=>{modal.close();toast(err.message);});
    if (!original) return;
    const title=e(original.title);
    const doc=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${e(draft.digest)}"><title>${title}</title><main style="max-width:560px;margin:auto;padding:16px 8px"><h1 style="font:600 22px/1.45 sans-serif;overflow-wrap:anywhere">${title}</h1>${renderArticle(original)}</main></html>`;
    downloadText((draft.title||'未命名推文')+'.html',doc,'text/html');
  });
  on('copyBody',async()=>{
    if(resolveMissingPictures())return;
    const div=document.createElement('div');
    div.innerHTML=renderArticle(draft,'transfer');
    div.querySelectorAll('[data-papersail-slot]').forEach(slot=>{
      const part=draft.blocks.find(b=>b.id===slot.dataset.papersailSlot);
      slot.replaceWith('【待插入组件 · '+(part.text || labEffects[part.effect][0])+'】');
    });
    div.querySelectorAll('img').forEach(img=>img.replaceWith('【待插图 · '+img.alt+'】'));
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html':new Blob([div.innerHTML],{type:'text/html'}),
        'text/plain':new Blob([draft.blocks.map(b=>b.type==='interactive'?'【待插入组件 · '+(b.text||labEffects[b.effect][0])+'】':b.text).join('\n')],{type:'text/plain'})
      })]);
      modal.close();
      toast(draft.blocks.some(b=>b.type==='interactive')?'已复制文字，交互组件请用整篇填入':'已复制正文，粘贴后请补入原图');
    } catch {
      dialog('浏览器未允许写入剪贴板','<p class="hint">请在浏览器中允许复制，或导出离线网页。</p>');
    }
  });
  for (const key of ['wide','square']) if (coverData(draft,key)) on('download-'+key,()=>saveCover(key));
}
function helpDialog() {
  dialog('使用纸帆',`<p class="hint">点击标题和正文可以直接改稿。回车分段，Shift + 回车换行。左侧大纲可拖动排序，选中段落后可用右侧按钮移动、复制或删除。</p>
    <p class="hint">组件库提供排版、单图和组图。选好版式，填入内容或选图后插入。点击正文组件可以继续编辑。实验室仅供手动试验。</p>
    <div class="message">把图片拖到正文，或从图片素材插入原图。封面在右侧单独裁切。稿件保存在当前浏览器本地，切换浏览器或交接前请先导出可编辑稿件包。</div>
    <p class="hint">在同一浏览器打开微信图文，回到纸帆点击「带本稿去微信」。核对账号、原题和封面预览后确认。覆盖会替换标题、摘要、正文和正文配图，保留作者。有封面时默认同步，取消勾选即可保留原封面。正文图片和勾选同步的封面将上传至当前公众号素材库。请在微信核对两种裁切。</p>`);
}
