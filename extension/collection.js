// Reusable photographs live outside the draft database. Inserting makes a copy;
// a draft's lifetime and the collection's lifetime are independent.
window.paperCollection=(()=>{
  'use strict';
  let ready,active;
  const db=()=>ready ||= new Promise((resolve,reject)=>{
    const req=indexedDB.open('papersail-photo-collection',1);
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('info',{keyPath:'id'});
      req.result.createObjectStore('photos');
    };
    req.onsuccess=()=>{
      const store=req.result;
      store.onversionchange=()=>{store.close();ready=null;};
      resolve(store);
    };
    req.onerror=()=>reject(Error('无法打开本机素材库。请检查可用空间。'));
  }).catch(err=>{ready=null;throw err;});
  async function transaction(write,operation){
    const base=await db();
    return new Promise((resolve,reject)=>{
      const tx=base.transaction(['info','photos'],write?'readwrite':'readonly');
      const info=tx.objectStore('info'),photos=tx.objectStore('photos');
      const result=operation(info,photos);
      tx.oncomplete=()=>resolve(result?.());
      tx.onabort=()=>reject(Error('素材库未更新，请检查剩余存储空间并重试。'));
    });
  }
  const list=()=>transaction(false,info=>{
    const req=info.getAll();
    return ()=>req.result.sort((a,b)=>b.saved-a.saved);
  });
  const read=ids=>transaction(false,(info,photos)=>{
    const batch=ids.map(id=>photos.get(id));
    return ()=>batch.map(req=>req.result);
  });
  const erase=ids=>transaction(true,(info,photos)=>{
    for(const id of ids){info.delete(id);photos.delete(id);}
  });
  const move=(ids,category)=>transaction(true,info=>{
    for (const id of ids){
      const req=info.get(id);
      req.onsuccess=()=>{if(req.result)info.put({...req.result,category});};
    }
  });
  async function remember(image,category=''){
    if(!imageURL.test(image.dataUrl))throw Error('图片格式不受支持。');
    const bytes=Uint8Array.fromBase64(image.dataUrl.split(',')[1]);
    if(!bytes)throw Error('无法读取图片数据。');
    const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    const pic=new Image();
    pic.src=image.dataUrl;
    await pic.decode();
    const canvas=document.createElement('canvas');
    const width=pic.naturalWidth,height=pic.naturalHeight;
    const scale=Math.min(1,360/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(pic,0,0,canvas.width,canvas.height);
    const item={id,name:image.name,width,height,preview:canvas.toDataURL('image/webp',.82),category,saved:Date.now()};
    return transaction(true,(info,photos)=>{
      let added=false;
      const req=info.get(id);
      req.onsuccess=()=>{
        if(req.result)return;
        photos.add({name:image.name,width,height,dataUrl:image.dataUrl},id);
        info.add(item);added=true;
      };
      return ()=>added;
    });
  }
  async function keep(id){
    const item=draft?.assets?.[id];
    if(!item)return;
    try{
      const {assets}=await withOriginals({assets:{[id]:item}});
      toast(await remember(assets[id])?'已存入本机素材库，其他稿件也能使用':'已在素材库中');
    }catch(error){toast(error.message);}
  }
  function open(editing=false){
    if(active?.open)return;
    const use=editing?imageTarget('insert'):null;
    const win=document.createElement('dialog');
    win.id='collectionDialog';win.setAttribute('aria-labelledby','vaultTitle');
    win.innerHTML=`<header><h2 id="vaultTitle">素材库</h2><span id="vaultTotal"></span><div class="push"></div>
      <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" id="vaultFiles" hidden>
      <button class="primary" id="vaultImport">${icon('ImagePlus')} 添加图片</button>
      <button aria-label="关闭素材库" class="flat" id="vaultClose">${icon('X')}</button></header>
      <div class="vault-filters"><label>${icon('Search')}<input id="vaultQuery" type="search" placeholder="搜索图片名称" aria-label="搜索图片名称"></label>
      <select aria-label="按分类筛选" id="vaultFilter"></select></div>
      <div id="vaultGrid" role="group" aria-label="本机图片"></div>
      <div id="vaultEdit" hidden></div>
      <footer><span role="status" id="vaultMessage"></span><div class="push"></div>
        <button id="vaultSave" class="flat" title="下载原图" aria-label="下载原图">${icon('Download')}</button>
        <button id="vaultTag" class="outline">分类</button><button class="flat danger" id="vaultDelete">移除</button>
        ${editing?'<button id="vaultInsert" class="primary">插入正文</button>':''}
      </footer>`;
    document.body.append(win);active=win;
    const q=sel=>win.querySelector(sel),grid=q('#vaultGrid'),input=q('#vaultFiles'),filter=q('#vaultFilter'),search=q('#vaultQuery'),edit=q('#vaultEdit');
    let rows=[],busy=false,chosen=new Set();
    const message=text=>q('#vaultMessage').textContent=text;
    const categories=()=>[...new Set(rows.map(r=>r.category).filter(Boolean))].sort();
    const update=()=>{
      for(const btn of win.querySelectorAll('footer button'))btn.disabled=busy||!chosen.size||(btn.id==='vaultSave'&&chosen.size>1);
      if(editing)q('#vaultInsert').textContent=chosen.size?'插入 '+chosen.size+' 张':'插入正文';
      if(!busy)message(chosen.size?'已选 '+chosen.size+' 张'+(editing?' · 按选择顺序插入':''):'仅保存在本机，可跨稿件使用');
      q('#vaultImport').disabled=busy;
    };
    function mark(){
      const ids=[...chosen];
      for(const b of grid.querySelectorAll('button')){
        const n=ids.indexOf(b.dataset.photoKey);
        b.setAttribute('aria-pressed',n>=0);
        b.querySelector('b').textContent=n>=0?n+1:'';
      }
      edit.hidden=true;update();
    }
    function render(){
      const key=search.value.trim().toLocaleLowerCase();
      const visible=rows.filter(r=>(!filter.value||r.category===filter.value)&&r.name.toLocaleLowerCase().includes(key));
      chosen=new Set([...chosen].filter(id=>visible.some(row=>row.id===id)));
      grid.innerHTML=visible.map(r=>`<button type="button" data-photo-key="${r.id}" title="${e(r.name)}">
        <img loading="lazy" src="${r.preview}" alt=""><b></b><span>${e(r.name)}</span><small>${r.width} × ${r.height}${r.category?' · '+e(r.category):''}</small></button>`).join('')||
        `<div class="vault-blank">${icon('Images')}<strong>${rows.length?'没有匹配的图片':'把常用图片放在手边'}</strong>
          <p>${rows.length?'换个名称或分类试试。':'拖入照片，或从本稿素材中收藏。删除原稿不会影响这里的图片。'}</p></div>`;
      q('#vaultTotal').textContent=rows.length+' 张';
      mark();
    }
    async function refresh(){
      rows=await list();
      const old=filter.value;
      filter.innerHTML='<option value="">全部分类</option>'+categories().map(c=>`<option>${e(c)}</option>`).join('');
      filter.value=categories().includes(old)?old:'';
      render();
    }
    async function run(fn){
      if(busy)return;
      busy=true;update();grid.inert=true;edit.inert=true;search.disabled=filter.disabled=true;
      let result;
      try{result=await fn();}catch(err){result=err.message||'操作失败，请重试。';}
      finally{busy=false;grid.inert=false;edit.inert=false;search.disabled=filter.disabled=false;update();if(result)message(result);}
    }
    const upload=files=>run(async()=>{
      let count=0,errors=0;
      const category=filter.value;
      for(const file of files){
        if(!win.open)break;
        try{if(await remember(await readImage(file),category))count++;}catch{errors++;}
        message('已添加 '+count+' 张');
      }
      search.value='';chosen.clear();await refresh();
      return '新增 '+count+' 张 · 重复 '+(files.length-count-errors)+' 张'+(errors?' · 失败 '+errors+' 张':'');
    });
    win.ondragover=event=>{event.preventDefault();event.stopPropagation();};
    win.ondrop=event=>{event.preventDefault();event.stopPropagation();upload([...event.dataTransfer.files]);};
    q('#vaultClose').onclick=()=>win.close();
    win.onclose=()=>{win.remove();if(active===win)active=null;};
    q('#vaultImport').onclick=()=>{input.value='';input.click();};
    input.onchange=()=>upload([...input.files]);
    grid.onclick=event=>{
      const id=event.target.closest('[data-photo-key]')?.dataset.photoKey;
      if(!id)return;
      if(chosen.has(id))chosen.delete(id);else chosen.add(id);
      mark();
    };
    search.oninput=filter.onchange=render;
    const pick=async()=>{
      const photos=await read([...chosen]);
      if(!photos.length||photos.some(p=>!p||!imageURL.test(p.dataUrl)))throw Error('图片已变化，请重新打开素材库。');
      return photos;
    };
    q('#vaultSave').onclick=()=>run(async()=>{const [photo]=await pick();if(win.open)download(photo.name,photo.dataUrl);});
    if(editing)q('#vaultInsert').onclick=()=>run(async()=>{
      const photos=await pick();
      if(!win.open)return;
      use();
      const ids=photos.map(()=>uid());
      win.close();
      mutate(()=>{
        photos.forEach((p,i)=>{draft.assets[ids[i]]=p;});
        placeBlocks(ids.map(id=>block('image','',id)));
      });
      jump(selected);
      if(ids.length>1)window.paperStudio?.suggestAlbum(ids);
    });
    function change(remove){
      const ids=[...chosen];
      edit.hidden=false;
      edit.innerHTML=(remove?`<p>从素材库移除这 ${ids.length} 张图片？已插入稿件的副本会保留。</p>`:
        `<input class="input" id="vaultCategory" placeholder="输入分类名，留空清除分类" maxlength="28" list="vaultOptions" aria-label="分类名称"><datalist id="vaultOptions">${categories().map(c=>`<option>${e(c)}</option>`).join('')}</datalist>`)+
        `<button class="flat">取消</button><button class="${remove?'danger outline':'primary'}" id="vaultConfirm">${remove?'确认移除':'保存'}</button>`;
      edit.querySelector('.flat').onclick=()=>{edit.hidden=true;};
      (q('#vaultCategory')||edit.querySelector('.flat')).focus();
      q('#vaultConfirm').onclick=()=>run(async()=>{
        if(remove)await erase(ids);
        else{await move(ids,q('#vaultCategory').value.trim());filter.value='';}
        chosen.clear();await refresh();return remove?'已移除，稿件里的照片不受影响':'已保存分类';
      });
    }
    q('#vaultTag').onclick=()=>change(false);
    q('#vaultDelete').onclick=()=>change(true);
    win.showModal();run(refresh);
  }
  $('collectionShelf').onclick=()=>open(false);
  $('insertFromShelf').onclick=()=>open(true);
  $('gallery').addEventListener('click',event=>{
    const btn=event.target.closest('[data-keep]');
    if(btn)keep(btn.dataset.keep);
  });
  return {open,keep};
})();
