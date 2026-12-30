const library = (() => {
  // A failed open must not poison all subsequent reads. Share one connection
  // and let a later request reconnect. Never replay a failed write.
  let connection;
  function database() {
    if (connection) return connection;
    function forget(){if (connection===opened) connection=undefined;}
    const opened = new Promise((resolve,reject) => {
      const request = indexedDB.open('papersail-local',1);
      let firstInstall=false;
      request.onupgradeneeded = event => {
        firstInstall=event.oldVersion===0;
        const db = request.result;
        for (const name of ['drafts','index','previous']) {
          db.createObjectStore(name,{keyPath:'id'});
        }
        const receipts=db.createObjectStore('receipts',{keyPath:'requestId'});
        receipts.createIndex('draft','id');
      };
      request.onblocked=()=>toast('请先退出其他版本的纸帆，然后重新打开稿件库');
      request.onsuccess = () => {
        const db=request.result;
        db.onversionchange=()=>{forget();db.close();};
        db.onclose=forget;
        if (firstInstall) window.paperGuide?.installed();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
    connection=opened;
    opened.catch(forget);
    return opened;
  }

  const writes=new Set();
  function transfer(action,mode='readwrite') {
    const work=transact(action,mode);
    if (mode==='readwrite') {
      writes.add(work);
      const done=()=>writes.delete(work);
      work.then(done,done);
    }
    return work;
  }
  async function transact(action,mode='readwrite') {
    const db = await database();
    return new Promise((resolve,reject) => {
      const tx = db.transaction(['drafts','index','previous','receipts'],mode);
      const result = action(...['drafts','index','previous','receipts'].map(name=>tx.objectStore(name)));
      tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result?.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  // Organization is local to this library; it never becomes part of a manuscript.
  const structureKey=['papersail-library',1];
  const layout=result=>result||{id:structureKey,folders:[],items:{}};
  function summary(doc) {
    const first=doc.blocks.find(b=>b.type==='p' && b.text?.trim() && !photoSlot(b))?.text ||
      doc.blocks.find(b=>b.text?.trim())?.text || '';
    const lead=Object.keys(doc.covers).length?doc.digest.trim()||first:first||doc.digest.trim();
    return lead.replace(/\*\*|[\r\n]+/g,' ').trim().slice(0,160) ||
      (!hasMaterial(doc)?'空白稿件':Object.keys(doc.covers).length?'已添加封面':'已添加素材');
  }
  const entry=doc=>({id:doc.id,revision:doc.revision,title:doc.title,updated:doc.updated,
    hasPreview:!!(doc.covers.wide || doc.covers.square),
    snippet:summary(doc),agentArrival:doc.agentArrival,
    fromAgent:doc.fromAgent===true,previous:!!doc.previous});
  // Plain text stays in a dedicated key range, outside inventory(), AI lists,
  // backups and exports. Maintain it in the very same transaction as the draft.
  const bodyPrefix='papersail-search-v1';
  const bodyKey=id=>[bodyPrefix,id];
  function indexText(store,doc) {
    const text=papersailCore.indexBodyText(doc);
    store.put({id:bodyKey(doc.id),revision:doc.revision,text});
    return text;
  }
  async function searchIndex(rows,isCurrent,rebuild=false) {
    const entries=rebuild?[]:await transfer((d,i,store)=>store.getAll(
      IDBKeyRange.bound([bodyPrefix],[bodyPrefix,[]])),'readonly');
    const saved=new Map(entries.map(item=>[item.id[1],item]));
    const body=new Map();
    for (const row of rows) {
      if (!isCurrent()) break;
      const record=saved.get(row.id);
      if (record && record.revision===row.revision && typeof record.text==='string') {
        body.set(row.id,record.text);
        continue;
      }
      // Backfill pre-3.0 drafts one at a time. A newer edit or purge must
      // win, even if it happened while the list was being searched.
      const text=await transfer((d,i,store)=>{
        const read=d.get(row.id);
        let result;
        read.onsuccess=()=>{
          const doc=read.result;
          if (doc && doc.revision===row.revision) result=indexText(store,doc);
        };
        return ()=>result;
      });
      if (text!==undefined) body.set(row.id,text);
    }
    return body;
  }
  function inventory() {
    return transfer((d,index,previous)=>{
      const rows=index.getAll(),meta=previous.get(structureKey);
      return ()=>{
        const {folders,items}=layout(meta.result);
        return {folders,rows:rows.result.map(r=>({...r,...items[r.id]})).sort((a,b)=>b.updated-a.updated)};
      };
    },'readonly');
  }
  // A change to a folder and all its members commits together. Contents, article
  // revision, editing date and the previous AI version are deliberately untouched.
  function organize(kind,id,value,operation) {
    return transfer((d,index,previous,receipts)=>{
      const metadata=previous.get(structureKey);
      const folderOp=['addFolder','renameFolder','removeFolder'].includes(kind);
      const ids=Array.isArray(id)?id:[id];
      const checks=folderOp?[]:ids.map(key=>index.get(key));
      let error;
      (checks.at(-1)||metadata).onsuccess=()=>{
        const state=layout(metadata.result);
        const {folders,items}=state;
        const folder=folders.find(f=>f.id===id);
        if (checks.some(req=>!req.result)) {error='稿件已变化，请刷新后重试';return;}
        const commit=()=>{
          if(operation){
            const {requestId,fingerprint}=operation;
            const result=folderOp?{folderId:id,name:value,action:kind}:{id,action:kind,revision:checks[0].result.revision};
            receipts.add({requestId,fingerprint,id,result});
          }
          previous.put(state);
        };
        if(operation && (folderOp ? kind!=='addFolder'&&folder?.name!==operation.currentName :
          checks[0].result.revision!==operation.revision ||
          (items[id]?.locationVersion||'initial')!==operation.locationVersion)) {
          error='稿件或文件夹已变化，请重新查询后重试';return;
        }
        if (['move','trash','restore'].includes(kind)) {
          if (kind==='move' && value && !folders.some(f=>f.id===value)) {error='该文件夹已移除';return;}
          if (ids.some(key=>!!items[key]?.trashedAt!==(kind==='restore'))) {error='稿件状态已变化，请刷新后重试';return;}
          for (const key of ids) {
            const item=items[key]??={};
            item.locationVersion=uid();
            if (kind==='move') item.folderId=value;
            if (kind==='trash') item.trashedAt=Date.now();
            if (kind==='restore') delete item.trashedAt;
          }
          commit();
          return;
        }
        const item=items[id]||{};
        if (kind==='rename' && item.trashedAt) {error='请先恢复回收站中的稿件';return;}
        switch (kind) {
          case 'addFolder':
          case 'renameFolder':
            if (!value || folders.some(f=>f.id!==id && f.name.toLowerCase()===value.toLowerCase())) {
              error='请输入不重复的文件夹名称';return;
            }
            if (kind==='addFolder') folders.push({id,name:value});
            else if (folder) folder.name=value;
            else {error='该文件夹已移除';return;}
            break;
          case 'removeFolder':
            state.folders=folders.filter(f=>f.id!==id);
            for (const record of Object.values(items)) if (record.folderId===id) {delete record.folderId;record.locationVersion=uid();}
            break;
          case 'rename': item.alias=value;item.locationVersion=uid();break;
          case 'purge': {
            // Check the full snapshot before the first write. Never delete a new arrival.
            if (!ids.length || new Set(ids).size!==ids.length || ids.some((key,i)=>{
              const current=items[key];
              if (!current?.trashedAt) return true;
              if (!Array.isArray(id)) return current.trashedAt!==value;
              const saved=value?.[i];
              return saved?.id!==key || saved.trashedAt!==current.trashedAt ||
                saved.locationVersion!==current.locationVersion || saved.revision!==checks[i].result.revision;
            })) {error='回收站已变化，此次未删除任何稿件。请关闭后重新确认。';return;}
            const pending=state.pendingReports??=[];
            const byDraft=receipts.index('draft');
            for (const key of ids) {
              pending.push({id:key,task:uid()});
              delete items[key];
              d.delete(key);
              index.delete(key);
              previous.delete(bodyKey(key));
              previous.delete(['cover',key]);
              previous.delete(['cover',key,'images']);
              previous.delete(key);
              const scan=byDraft.openKeyCursor(IDBKeyRange.only(key));
              scan.onsuccess=()=>{
                const cursor=scan.result;
                if (cursor) {receipts.delete(cursor.primaryKey);cursor.continue();}
              };
            }
            break;
          }
          default: error='无效操作';return;
        }
        if (!folderOp && kind!=='purge') items[id]=item;
        commit();
      };
      return ()=>error;
    }).then(error=>{if (error) throw Error(error);});
  }
  // Like folders, designs live under their own compound key. No manuscript,
  // receipt, or previous version ever uses this key.
  const designsKey=['papersail-editions',1];
  // A blank sheet or practice copy has no library entry yet. Keep the design
  // separate from manuscripts, but durable even if the app is quit first.
  let sessionCover;
  function writeWork(store,key,data,images,owner){
    const pictures=[...key,'images'];
    if(data===null){
      store.delete(key);store.delete(pictures);
    }else{
      store.put({id:key,data,...(owner?{owner}:{})});
      if(images!==undefined)store.put({id:pictures,data:images});
    }
  }
  async function work(request,data,images,scope=false){
    const loose=scope&&request[0]==='cover',key=loose?['pendingCover',scope]:request;
    const owner=loose?request[1]:undefined;
    const result=await transfer((d,i,store)=>{
      const pictures=[...key,'images'];
      if(data===undefined){
        const copy=store.get(key),media=store.get(pictures);
        return ()=>copy.result?{...copy.result.data,images:media.result?.data,
          ...(loose?{owner:copy.result.owner}:{})}:null;
      }
      writeWork(store,key,data,images,owner);
    },data===undefined?'readonly':'readwrite');
    if(loose){
      if(data===null&&sessionCover?.scope===scope)sessionCover=null;
      if(data||result?.owner===owner)sessionCover={id:owner,scope};
    }
    return result;
  }
  return {
    searchIndex,inventory,organize,summary,
    // A work copy is not a manuscript. Compound keys keep it out of article
    // reads, AI history, search and export. Write large pictures only on change.
    work,
    editions:()=>transfer((d,i,store)=>{
      const q=store.get(designsKey);
      return ()=>papersailCore.editions.editionList(q.result);
    },'readonly'),
    changeEdition:op=>transfer((d,i,store)=>{
      const q=store.get(designsKey);
      let error;
      q.onsuccess=()=>{
        try {
          const next=papersailCore.editions.changeEdition(q.result,op);
          store.put({id:designsKey,...next});
          if(op.action==='remove'){
            store.delete(['lecture',op.id]);
            store.delete(['lecture',op.id,'images']);
          }
        } catch(err){error=err;}
      };
      // Resolve with the error for the caller to throw outside oncomplete.
      return ()=>error;
    }).then(error=>{if(error)throw error;}),
    // Recheck the source and insert the recipe and receipt atomically.
    saveSample:(design,{requestId,fingerprint,source,active})=>transfer((d,index,store,receipts)=>{
      const meta=source&&store.get(structureKey),prior=source&&index.get(source.id);
      const receipt=receipts.get(requestId),shelf=store.get(designsKey);
      let result,error;
      shelf.onsuccess=()=>{
        let next;
        try {
          if(receipt.result){
            if(receipt.result.fingerprint!==fingerprint)throw Error('requestId 已用于不同的操作，请更换。');
            result={...receipt.result.result,replayed:true};
            return;
          }
          if(!active() || (source && (prior.result?.revision!==source.revision || meta.result?.items[source.id]?.trashedAt)))
            throw Error('稿件或连接状态已变化，请重新核对。');
          const sampleId=uid();
          next=papersailCore.editions.changeEdition(shelf.result,{action:'add',id:sampleId,design});
          result={sampleId,name:design.name,created:true};
        }catch(err){error=err;return;}
        store.put({id:designsKey,...next});
        receipts.add({requestId,fingerprint,result});
      };
      return ()=>({result,error});
    }).then(({result,error})=>{if(error)throw error;return result;}),
    // A layout change may not silently create a conflict copy.
    applyEdition:(next,isCurrent,coverWork)=>transfer((d,index,previous)=>{
      const meta=previous.get(structureKey),old=index.get(next.id);
      let saved;
      old.onsuccess=()=>{
        if(!isCurrent()||(!next.revision&&!coverWork?.scope)||old.result?.revision!==next.revision||meta.result?.items[next.id]?.trashedAt)return;
        // The selected cover(s), the still uncommitted side and its private
        // images must succeed or fail together, including the first save.
        if(coverWork){
          const {scope,data,images,folderId}=coverWork;
          writeWork(previous,['cover',next.id],data,images);
          if(scope){
            writeWork(previous,['pendingCover',scope],null);
            const state=layout(meta.result);
            if(folderId&&state.folders.some(f=>f.id===folderId)){
              state.items[next.id]={alias:'',folderId};previous.put(state);
            }
          }
        }
        saved={...next,revision:uid(),updated:Date.now()};
        d.put(saved);
        index.put(entry(saved));
        indexText(previous,saved);
      };
      return ()=>{
        if(saved&&coverWork?.scope&&sessionCover?.id===saved.id)sessionCover=null;
        return saved;
      };
    }),
    pendingReports:()=>transfer((d,index,previous)=>{
      const meta=previous.get(structureKey);
      return ()=>meta.result?.pendingReports||[];
    },'readonly'),
    // Fetch only keys, never the original images. Keep reports for re-created drafts.
    orphanReports:jobs=>transfer(d=>{
      const checks=jobs.map(job=>d.getKey(job.id));
      return ()=>jobs.filter((_,i)=>checks[i].result===undefined);
    },'readonly'),
    completeReports:jobs=>transfer((d,index,previous)=>{
      const done=new Set(jobs.map(job=>job.task));
      const meta=previous.get(structureKey);
      meta.onsuccess=()=>{
        const state=meta.result,queue=state?.pendingReports;
        if (!queue?.length) return;
        state.pendingReports=queue.filter(row=>!done.has(row.task));
        if (!state.pendingReports.length) delete state.pendingReports;
        previous.put(state);
      };
    }),
    pendingWrites:()=>Array.from(writes),
    list:async () => (await inventory()).rows.filter(r=>!r.trashedAt),
    read:(id,includeTrash=false) => transfer((d,index,previous)=>{
      const meta=previous.get(structureKey),doc=d.get(id);
      return ()=>includeTrash || !meta.result?.items[id]?.trashedAt ? doc.result : undefined;
    },'readonly'),
    previous:id=>transfer((d,i,previous)=>previous.get(id),'readonly'),
    receipt:requestId=>transfer((d,i,p,receipts)=>receipts.get(requestId),'readonly'),
    receive:(doc,prior,requestId,fingerprint,keepPrevious,initial={})=>transfer((d,index,previous,receipts)=>{
      const meta=previous.get(structureKey),source=initial.source&&index.get(initial.source.id),existing=index.get(doc.id);
      let ok=false;
      existing.onsuccess=()=>{
        if (existing.result?.revision!==prior?.revision || meta.result?.items[doc.id]?.trashedAt) return;
        if(!prior) {
          const state=layout(meta.result);
          if (source && (source.result?.revision!==initial.source.revision || state.items[initial.source.id]?.trashedAt)) return;
          const {folderId='',alias=''}=initial;
          if (folderId && !state.folders.some(f=>f.id===folderId)) return;
          if (folderId || alias) {state.items[doc.id]={folderId,alias};previous.put(state);}
        }
        if (prior && keepPrevious) {
          previous.put(prior);
          doc.previous=true;
        }
        doc.revision=uid();
        d.put(doc);
        index.put(entry(doc));
        indexText(previous,doc);
        receipts.add({requestId,fingerprint,id:doc.id,revision:doc.revision});
        ok=true;
      };
      return ()=>ok;
    }),
    put:(doc,initial={}) => transfer((d,index,previous)=>{
      const meta=previous.get(structureKey),old=index.get(doc.id);
      const session=!doc.revision&&sessionCover?.id===doc.id?sessionCover:null;
      let saved;
      old.onsuccess = () => {
        const state=layout(meta.result);
        const conflict=old.result?.revision!==doc.revision || state.items[doc.id]?.trashedAt;
        saved = {id:conflict ? uid() : doc.id, revision:uid()};
        const next={...doc,...saved};
        if (conflict) {next.previous=false;saved.previous=false;}
        if(session){
          const key=['pendingCover',session.scope];
          const copy=previous.get(key),media=previous.get([...key,'images']);
          media.onsuccess=()=>{
            if(copy.result?.owner!==session.id)return;
            writeWork(previous,['cover',saved.id],copy.result.data,media.result?.data);
            writeWork(previous,key,null);
          };
        }
        if (!doc.revision && !conflict && (initial.folderId || initial.alias)) {
          state.items[doc.id]={alias:initial.alias||'',folderId:state.folders.some(f=>f.id===initial.folderId)?initial.folderId:''};
          previous.put(state);
        }
        d.put(next);
        index.put(entry(next));
        indexText(previous,next);
      };
      return () => {
        if(session&&sessionCover===session)sessionCover=null;
        return saved;
      };
    })
  };
})();

// Writes start immediately (including the last input before Cmd+Q) and join
// pendingWrites. A delayed completion may never acknowledge newer input.
function paperWorkingCopy(key,report,sessionOnly=()=>false){
  let latest=Promise.resolve(true),sequence=0;
  let last,pendingImages;
  function save(value,images){
    const serial=++sequence;
    last=structuredClone(value);
    if(value===null)pendingImages=undefined;
    else if(images!==undefined)pendingImages=images;
    report('saving');
    latest=library.work(key,last,pendingImages,sessionOnly()).then(()=>{
      if(serial===sequence){pendingImages=undefined;report(value===null?'empty':'saved')}
      return true;
    },()=>{
      if(serial===sequence)report('failed');
      return false;
    });
    return latest;
  }
  return {
    load:()=>library.work(key,undefined,undefined,sessionOnly()),
    save,
    retry:()=>save(last),
    flush:()=>latest
  };
}

let draft, selected, draftFolder;
function hasMaterial(doc) {
  return !!(doc.title.trim() || doc.digest.trim() || Object.keys(doc.covers).length ||
    Object.keys(doc.assets).length || doc.blocks.some(b=>b.text?.trim() || b.asset || b.html || b.pictures?.length));
}
let past = [], future = [], typingKey = '', lastTyped = 0;
let saveTimer, storageError = false, dirty = false;
let saveQueue = Promise.resolve();
// Wall clock timestamps are not unique between edits. Only acknowledge a
// generation when the corresponding transaction has completed.
let editSerial=0, committedSerial=0;
// Navigation owns the switching guard. A quit request must wait for navigation
// to finish. Both must observe the most recent queued write, including saves
// added while a preceding transaction was delayed.
async function flushForClose(isCurrent) {
  const done=await flushEdits(isCurrent,'close');
  if(done)window.paperDesk?.remember();
  return done;
}
function flushForSwitch() {
  return flushEdits(()=>{
    if (!papersailWorkspace.composing()) return true;
    toast('请先完成当前输入');
    return false;
  },'switch');
}
async function flushEdits(isCurrent,mode) {
  while (isCurrent()) {
    await waitForAgentCommit();
    if (!isCurrent()) return false;
    if (mode==='close' && switching) {
      await new Promise(resolve=>setTimeout(resolve,12));
      continue;
    }
    const source=draft;
    const writing=draft?save():saveQueue;
    const writes=mode==='close'?library.pendingWrites():[];
    await Promise.all([writing,...writes]);
    if (!isCurrent() || storageError) return false;
    if (source!==draft || dirty || writing!==saveQueue) continue;
    if (mode==='close' && (switching || library.pendingWrites().length)) continue;
    return !draft || committedSerial===editSerial;
  }
  return false;
}

function save() {
  clearTimeout(saveTimer);
  if (!dirty) return saveQueue;
  $('retrySave').hidden=true;
  dirty = false;
  if (!draft.revision && !hasMaterial(draft)) {
    storageError=false;
    committedSerial=editSerial;
    $('saveState').textContent='输入后自动保存';
    return saveQueue;
  }
  const article = snapshot(), serial=editSerial;
  saveQueue = saveQueue.then(async()=>{
    const saved = await library.put({...article,id:draft.id,revision:draft.revision},{folderId:draftFolder});
    if (saved.id !== draft.id) toast('另一窗口已改过这篇文章，本次修改已另存为副本');
    Object.assign(draft,saved);
    storageError = false;
    committedSerial=serial;
    if (!dirty && serial===editSerial) {
      $('retrySave').hidden=true;
      $('saveState').innerHTML = icon('CheckCheck')+'已存本机';
    }
  }).catch(()=>{
    storageError = true;
    dirty = true;
    $('saveState').textContent = '本地保存失败';
    $('retrySave').hidden=false;
    toast('本地空间不足或不可用，请先导出可编辑稿件');
  });
  return saveQueue;
}
function changed(human=true) {
  if(human)window.paperShelfV3?.edited(draft);
  window.paperStudio?.invalidate();
  editSerial++;
  dirty = true;
  draft.updated = Date.now();
  $('saveState').textContent = '保存中…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save,350);
  updateMeta();
  drawOutline();
}
function snapshot() {
  // Original images are immutable. Share their strings across undo states.
  return {...draft,style:structuredClone(draft.style),blocks:draft.blocks.map(b=>({...b,...(b.decoration?{decoration:{...b.decoration}}:{})})),assets:{...draft.assets},covers:{...draft.covers}};
}
function fieldPosition(){
  const field=document.activeElement;
  if(field===$('digest')||field===$('caption'))return {field:field.id,start:field.selectionStart,end:field.selectionEnd};
  const sel=window.getSelection();
  if(field!==$('headline')||!sel?.rangeCount||!field.contains(sel.anchorNode)||!field.contains(sel.focusNode))return;
  const offset=(node,n)=>{
    const range=document.createRange();
    range.selectNodeContents(field);range.setEnd(node,n);
    return range.toString().length;
  };
  return {field:'headline',start:offset(sel.anchorNode,sel.anchorOffset),end:offset(sel.focusNode,sel.focusOffset)};
}
function restoreField(position) {
  if(!position)return;
  const field=$(position.field);
  if(!field.getClientRects().length)return;
  field.focus({preventScroll:true});
  if(position.field!=='headline'){field.setSelectionRange(position.start,position.end);return;}
  const line=field.firstChild||field, clamp=n=>Math.min(n,line.textContent.length);
  window.getSelection().setBaseAndExtent(line,clamp(position.start),line,clamp(position.end));
}
function checkpoint(key='',field,origin) {
  const now = Date.now();
  if (!key || key !== typingKey || now-lastTyped > 700) {
    const caret=origin ? origin.caret : window.papersailWriting?.bookmark?.();
    past.push({doc:snapshot(),selected:origin?.selected??selected,field,caret});
    if (past.length>50) past.shift();
  }
  typingKey = key;
  lastTyped = now;
  future = [];
}
function historyStep(from,to) {
  if (!from.length || papersailWorkspace.composing()) return;
  typingKey = '';
  const inverse={doc:snapshot(),selected,field:fieldPosition(),caret:window.papersailWriting?.bookmark?.()};
  to.push(inverse);
  const hadFocus=document.activeElement===$('article');
  const state = from.pop();
  if (state.reading) inverse.reading=window.paperStudio?.reading();
  draft = {...state.doc,id:draft.id,revision:draft.revision,previous:draft.previous};
  selected = state.selected;
  redraw();
  if (state.caret) window.papersailWriting?.restore?.(state.caret,hadFocus&&!state.field);
  restoreField(state.field);
  changed();
  if (state.reading) window.paperStudio?.restoreReading(state.reading);
}
function mutate(action,reading) {
  checkpoint();
  // Only whole-paper trials record an anchor. Ordinary typing never needs
  // to measure layout or attach scroll metadata to manuscript snapshots.
  if (reading) past.at(-1).reading=reading;
  action();
  changed();
  redraw();
}
let switching=false;
async function openDraft(doc,{stored=false,practice=false}={}) {
  if (switching || !doc) return;
  switching=true;
  try {
    if (!await flushForSwitch()) return;
    if (stored || doc.revision) {
      const serial=editSerial;
      doc=await library.read(doc.id);
      if (draft && (serial!==editSerial || papersailWorkspace.composing())) {
        toast('当前稿件有新输入，请完成编辑后重新打开');
        return;
      }
      if (!doc) {toast('此稿已移除');return;}
    } else {
      for (const key of ['previous','fromAgent','agentWarnings','agentArrival']) delete doc[key];
    }
    window.paperDesk?.remember();
    draft=doc;
    committedSerial=++editSerial;
    draftFolder=shelf.destination();
    selected=doc.blocks[0].id;
    past=[];future=[];typingKey='';
    dirty=false;
    shelf.enter();
    $('retrySave').hidden=true;
    window.paperGuide?.editing(doc.id);
    $('scroll').scrollTop=0;
    $('outline').scrollTop=0;
    redraw();
    $('modal').close();
    window.paperDesk?.restore();
    if (draft.revision) {
      $('saveState').innerHTML=icon('CheckCheck')+'已存本机';
    } else if (practice) {
      $('saveState').textContent='改动后保存为个人副本';
    } else if (hasMaterial(draft)) {
      changed(false);
      await save();
    } else {
      $('saveState').textContent='输入后自动保存';
      $('headline').focus();
    }
  } catch (error) {
    console.error(error);
    toast('打开稿件失败，请返回稿件库重试');
  } finally {switching=false;}
}
async function start() {
  const ready=window.papersail?.windows ? ()=>window.dispatchEvent(new Event('papersail-library-ready')) : undefined;
  shelf.bind(ready);
  await shelf.refresh();
  retryReportCleanup().then(left=>{
    if (left) toast('仍有本机诊断记录待清理，可在设置中重试');
  });
  if (window.papersail?.onAgent) startAgent();
}
window.addEventListener('pagehide',()=>{ if (draft) {window.paperDesk?.remember();save();} });
document.addEventListener('visibilitychange',()=>{ if (document.hidden && draft) save(); });

// Serialize startup, purge and manual retries. A crash after forget but before
// acknowledgement is safe: deleting a missing report is a successful retry.
let cleanupQueue=Promise.resolve();
function retryReportCleanup() {
  cleanupQueue=cleanupQueue.then(async()=>{
    const jobs=await library.pendingReports();
    if (!jobs.length) return 0;
    const orphaned=await library.orphanReports(jobs);
    if (orphaned.length) {
      await labReport.forget(orphaned.map(job=>job.id));
      await library.completeReports(orphaned);
    }
    return jobs.length-orphaned.length;
  }).catch(()=>-1);
  return cleanupQueue;
}
