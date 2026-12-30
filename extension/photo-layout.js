// A static album is a rendering hint attached to native image blocks. Moving,
// cropping or editing one photo never requires rebuilding its neighbours.
window.paperPhotoLayout=(()=>{
  'use strict';
  const modes={
    magazine:['双栏画册','首图通栏，后续两列'],
    pair:['两列并排','每行两张，保留图注'],
    grid:['三列拼排','每行三张，适合细节图'],
    static:['纵向原图','逐张展示完整画面']
  };
  const effects=['gallery','fade','carousel','open'];
  const allowed=effect=>typeof effect==='string'&&Object.hasOwn(modes,effect);
  const title=effect=>modes[effect]?.[0]||labEffects[effect]?.[0];
  function read(a,personal=false){
    if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['group','effect'].includes(k))||
       !allowed(a.effect)||(personal?(!Number.isSafeInteger(a.group)||a.group<1||a.group>12):
       typeof a.group!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(a.group)))throw Error('组图排版信息无效。');
    return {group:a.group,effect:a.effect};
  }
  function span(items,at){
    let start=at,end=at;
    const a=items[at]?.album;
    if(a&&allowed(a.effect)){
      const same=b=>b?.type==='image'&&b.album?.group===a.group&&b.album?.effect===a.effect;
      while(same(items[start-1]))start--;
      while(same(items[end+1]))end++;
    }
    return {start,end};
  }
  function sample(items,slots){
    let group=0;
    for(let i=0;i<items.length;){
      const {end}=span(items,i);
      if(end>i){
        const effect=items[i].album.effect;
        group++;
        for(let j=i;j<=end;j++)slots[j].album={effect,group};
      }
      i=end+1;
    }
  }
  function restore(slots,blocks){
    let next=0;
    for(let i=0;i<slots.length;){
      const a=slots[i].album;
      if(!a){i++;continue;}
      const {effect,group}=read(a,true);
      const {end}=span(slots,i);
      if(group!==++next||i===end)throw Error('请使用至少两张连续的组图照片。');
      const id=uid();
      for(let j=i;j<=end;j++){
        read(slots[j].album,true);
        if(slots[j].type!=='image'||slots[j].arrangement)throw Error('组图中只能包含独立图片。');
        blocks[j].album={group:id,effect};
      }
      i=end+1;
    }
  }
  function row(items,at){
    const {start,end}=span(items,at),effect=items[at].album.effect;
    const lead=effect==='magazine'&&end-start>=2;
    const cols=effect==='static'||lead&&at===start?1:effect==='grid'?3:2;
    const col=(at-start-(lead&&cols>1?1:0))%cols;
    const count=Math.min(end-at+1+col,cols);
    return {count,col};
  }
  function render(doc,b,mode){
    const at=doc.blocks.indexOf(b);
    if(at<0||!allowed(b.album.effect))return renderBlock(doc,b,mode);
    const {count,col}=row(doc.blocks,at);
    if(count===1)return renderBlock(doc,b,mode);
    // In the writing surface each wrapper owns its own ProseMirror node.
    if(mode==='edit')return `<section data-photo-columns="${count}" style="padding:0 4px;">${renderBlock(doc,b,mode)}</section>`;
    // A fixed-width table keeps the order, caption formatting and image IDs
    // intact in the phone preview, standalone HTML and transfer payload.
    if(col)return '';
    const cells=doc.blocks.slice(at,at+count).map(item=>
      `<td style="width:${(100/count).toFixed(4)}%;vertical-align:top;border:0;padding:0 4px;">${renderBlock(doc,item,mode)}</td>`);
    return `<table style="width:100%;border:0;table-layout:fixed;border-collapse:collapse;"><tbody><tr>${cells.join('')}</tr></tbody></table>`;
  }
  function run(doc,b){
    if(b?.type!=='image'||b.arrangement||b.role||b.sampleSlot!=null)return null;
    const index=doc.blocks.indexOf(b);
    if(index<0)return null;
    let {start,end}=span(doc.blocks,index);
    if(!b.album){
      const free=p=>p?.type==='image'&&!p.album&&!p.arrangement&&!p.role&&p.sampleSlot==null;
      while(free(doc.blocks[start-1]))start--;
      while(free(doc.blocks[end+1]))end++;
    }
    return start===end&&!b.album?null:{start,end};
  }
  function stage(assets) {
    const ids=Object.keys(assets);
    const blocks=ids.map(id=>block('image','',id));
    arrange(ids,blocks[0].id,'pair',{assets,blocks});
  }
  function arrange(ids,firstBlockId,preferred,staged){
    const owner=draft,docId=draft.id,anchor=selected,serial=editSerial;
    const mark=staged&&papersailWriting.bookmark();
    const target=staged?{...draft,assets:{...draft.assets,...staged.assets},blocks:staged.blocks}:draft;
    if(!target||!Array.isArray(ids)||ids.length<2)return toast('请先选择至少两张相邻照片。');
    const starts=[];
    target.blocks.forEach((b,i)=>{
      if((!firstBlockId||b.id===firstBlockId)&&b.asset===ids[0]&&ids.every((id,n)=>{
        const p=target.blocks[i+n];return p?.type==='image'&&p.asset===id&&target.assets[id];
      }))starts.push(i);
    });
    if(starts.length!==1)return toast('未能确定这组图片的位置，请重新选择连续的图片。');
    const start=starts[0],last=start+ids.length-1;
    const source=target.blocks.slice(start,last+1);
    if(source.some(b=>b.arrangement||b.role||b.sampleSlot!=null)||span(target.blocks,start).start!==start||span(target.blocks,last).end!==last)
      return toast('请先还原已有组合或选择完整的独立照片组。');
    const order=source.slice(),id=uid();
    const plain=source.every(b=>b.text===''&&Object.keys(b).every(k=>['id','type','text','asset','album'].includes(k)))&&
      !Object.keys(target.style.classes?.image||{}).length;
    const dimensions=source.every(b=>['width','height'].every(k=>Number.isSafeInteger(target.assets[b.asset][k])&&target.assets[b.asset][k]>0));
    const locked=!plain?'含图注、裁切或单图样式，互动效果无法完整保留。':!dimensions?'缺少图片尺寸，无法使用互动效果。':'';
    let effect=(allowed(preferred)&&preferred)||source[0].album?.effect||(source.length===2?'pair':'magazine');
    if(!allowed(effect)||source.length===2&&['magazine','grid'].includes(effect))effect='pair';
    const host=dialog(staged?'插入双栏画册':'组图试排',`<div class="pr-grid pr-album">
      <section class="pr-order"><h3>图片顺序 <small>${ids.length} 张</small></h3>
        <div class="ps-photo-order"></div><p class="pr-note">拖动图片或点击箭头调整顺序。</p></section>
      <section class="pr-modes"><h3>画面排法</h3><div class="ps-album-modes" id="psStaticModes"></div>
        <h3>互动效果</h3><div class="ps-album-modes" id="psMotionModes"></div>
        ${locked?`<p class="pr-note">${e(locked)}</p>`:''}</section>
      <section class="pr-proof"><header id="psAlbumTitle"></header><article id="psAlbumPaper" tabindex="0" aria-label="画册预览"></article>
        <small id="psAlbumHint"></small></section></div>`,
      `<p id="psAlbumStatus" role="status"></p><button id="psSingle">保留独立图片</button>${staged?'<button id="psCancelAlbum">取消</button>':''}<button class="primary" id="psAlbumUse">应用组图</button>`,'ps-album');
    const active=()=>draft===owner&&owner.id===docId&&selected===anchor&&editSerial===serial&&!switching&&!storageError&&!shelf.visible()&&
      source.every((b,i)=>target.blocks[start+i]===b);
    if(staged){
      $('psSingle').hidden=true;
      modal.classList.add('staged-album');
      on('psCancelAlbum',()=>modal.close());
      host.onDispose(()=>{if(mark&&!modal.open&&active())papersailWriting.restore(mark,true);});
    }
    if(source.some(b=>b.album))$('psSingle').textContent='拆为独立图片';
    function result(mode){
      if(mode&&!allowed(mode)){
        if(locked||!effects.includes(mode))throw Error(locked||'请重新选择组图效果。');
        return [{id,type:'interactive',text:'',effect:mode,pictures:order.map(b=>b.asset)}];
      }
      const existing=source[0].album;
      const unchanged=existing?.effect===mode&&source.every(b=>b.album?.group===existing?.group&&b.album?.effect===mode);
      return order.map(b=>{
        const copy={...b};
        if(mode)copy.album={group:unchanged?existing.group:id,effect:mode};
        else delete copy.album;
        return copy;
      });
    }
    const holder=document.querySelector('.ps-photo-order');
    const photos=()=>order.map(b=>target.assets[b.asset]);
    const note=(message,problem=false)=>{
      $('psAlbumStatus').textContent=message;
      $('psAlbumStatus').classList.toggle('problem',problem);
    };
    function stale(){
      if(!host.active())return true;
      if(active())return false;
      $('psAlbumUse').disabled=true;
      note('稿件已更新，请关闭试排后重新选择照片。',true);
      return true;
    }
    function preview(){
      if(stale())return;
      for(const button of $$('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===effect));
      const native=allowed(effect);
      $('psAlbumTitle').textContent=staged?'原位预览 · '+title(effect):title(effect)+' · '+ids.length+' 张';
      $('psAlbumHint').textContent=native?modes[effect][1]:labEffects[effect][1];
      $('psAlbumUse').textContent=staged?(current()?.album?'在下方插入':'插入画册'):'应用到这 '+ids.length+' 张';
      try{
        const blocks=result(effect);
        const paper=$('psAlbumPaper'),html=renderArticle({...target,blocks});
        if(staged)paperTransform.proof(paper,placement(blocks))(html);
        else{paper.innerHTML=html;paper.scrollTop=0;}
        $('psAlbumUse').disabled=false;
        const advice=papersailEffects.photoAdvice(effect,photos());
        note(advice||(native?staged?'确认后插入，原图仍可单独编辑。':'保留原图、裁切、图注与单图样式。':'合为互动组件后，可在组图编辑器调整。请用手机预览。'),!!advice);
      }catch(error){
        $('psAlbumPaper').replaceChildren();$('psAlbumUse').disabled=true;note(error.message,true);
      }
    }
    function card(mode){
      const disabled=!allowed(mode)&&!!locked;
      const short=mode==='magazine'&&order.length===2||mode==='grid'&&order.length<3;
      const n={magazine:3,pair:2,grid:3,static:2,open:2}[mode]||2;
      const shots=photos().slice(0,n).map(photo=>`<img src="${e(assetPreview(photo))}" alt="">`).join('');
      return `<button data-mode="${mode}" ${short||disabled?'disabled':''} title="${e(disabled?locked:short?'至少需要三张照片':modes[mode]?.[1]||labEffects[mode][1])}">
        <span class="pr-mini pr-mini-${mode}">${shots}</span>${e(title(mode))}</button>`;
    }
    function refresh(){
      holder.innerHTML=order.map((b,i)=>{
        const pic=target.assets[b.asset];
        return `<div draggable="true" data-index="${i}"><img src="${e(assetPreview(pic))}" alt="" draggable="false">
          <span title="${e(b.text||pic.name)}"><small>${String(i+1).padStart(2,'0')}${b.frame?' · 已裁切':''}</small>${e(b.text||pic.name)}</span>
          ${[-1,1].map(dir=>`<button data-shift="${dir}" data-at="${i}" aria-label="第 ${i+1} 张${dir<0?'前移':'后移'}" title="${dir<0?'前移':'后移'}" ${order[i+dir]?'':'disabled'}>${icon(dir<0?'ArrowUp':'ArrowDown')}</button>`).join('')}</div>`;
      }).join('');
      // A two-photo import cannot become a three-column grid or a lead + pair.
      const options=staged&&order.length===2?['pair','static']:Object.keys(modes);
      $('psStaticModes').innerHTML=options.map(card).join('');
      $('psMotionModes').innerHTML=effects.map(card).join('');
      preview();
    }
    function move(from,to){
      if(!order[from]||!order[to]||from===to)return;
      order.splice(to,0,order.splice(from,1)[0]);refresh();
      holder.children[to].scrollIntoView({block:'nearest'});
    }
    holder.onclick=event=>{
      const btn=event.target.closest('[data-shift]');
      if(btn&&!btn.disabled)move(+btn.dataset.at,+btn.dataset.at+Number(btn.dataset.shift));
    };
    bindPictureDrag(holder,holder,move,()=>note('请先将新照片加入正文，再选择这组照片。',true));
    document.querySelector('.pr-modes').onclick=event=>{
      const button=event.target.closest('[data-mode]');
      if(!button||button.disabled)return;
      effect=button.dataset.mode;preview();
    };
    function apply(grouped){
      if(stale()||staged&&!grouped)return;
      const next=result(grouped?effect:null);
      modal.close();
      window.paperSelection?.clear();
      if(staged){
        mutate(()=>{Object.assign(draft.assets,staged.assets);placeBlocks(next);});
        jump(selected);
        return;
      }
      if(JSON.stringify(next)===JSON.stringify(source))return;
      mutate(()=>{draft.blocks.splice(start,source.length,...next);selected=next.find(item=>item.id===anchor)?.id||next[0].id;});
      jump(selected);
      toast((grouped?'已应用'+title(effect):'已保留独立图片')+'，可整次撤销');
    }
    on('psSingle',()=>apply(false));on('psAlbumUse',()=>apply(true));refresh();
  }
  return {stage,arrange,span,read,recipe:a=>read(a,true),sample,restore,render,run,title};
})();
