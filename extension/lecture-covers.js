// Update just the fields and art still following this lecture. All previews
// operate on a copy. Image overrides are opt-in and use the original pixels.
const lectureCoverEditor=(()=>{
  const keys=['wide','square'];
  const plain=b=>b?.text?.split('\n')[0].replace(/\*\*/g,'').trim()||'';
  function details(doc){
    const find=role=>doc.blocks.find(b=>b.role===role);
    const profile=find('portrait');
    const speaker=plain(profile);
    const record=doc.lectureSource;
    const location=find('schedule')?.text.split('\n').find(row=>row.startsWith('**地点**　'));
    const schedule=plain(find('schedule')).replace(/^时间[：:\s]*/,'');
    const split=schedule.match(/^(.*?)\s+(\d{1,2}[:：]\d{2}(?:\s*[-—–~至～]\s*\d{1,2}[:：]\d{2})?)(?:[，,。]|$)/);
    const previous=keys.map(k=>doc.covers[k]?.lectureTopic).find(t=>typeof t==='string');
    const title=doc.title.trim();
    const prefix='活动预告｜';
    let topic=plain(find('topic'))||record?.topic;
    if(!topic && title.startsWith(prefix)){
      const body=title.slice(prefix.length);
      // A colon inside the topic is not a separator. Strip only a known full prefix.
      topic=previous && (body===previous || body.endsWith('：'+previous))?previous:
        body.startsWith(speaker+'：')?body.slice(speaker.length+1):body;
    }
    if(!topic)topic=previous||'';
    const venue=location?.slice('**地点**　'.length)??record?.venue??'';
    const fields={speaker:speaker||record?.speaker||'',date:split?.[1]||record?.date||'',time:split?.[2]||record?.time||'',venue,topic,photo:doc.assets[profile?.asset]};
    // Detached prose can still mention a previous date or speaker. Keep the
    // controls on the last confirmed facts instead of re-importing that prose.
    for(const key of Object.keys(fields)){
      if(record?.detached?.includes(key))fields[key]=record[key];
    }
    return fields;
  }
  // A row may still be linked even when a neighbour has been edited. Match
  // the whole original field, never a date-like substring in arbitrary prose.
  function replaceRow(block,index,expected,replacement){
    const rows=block.text.split('\n');
    if(rows[index]!==expected)return null;
    if(replacement)rows[index]=replacement;
    else rows.splice(index,1);
    const text=rows.join('\n');
    if(!block.rich||block.rich.source!==block.text)return {...block,text};
    const runs=block.rich.runs;
    if(!Array.isArray(runs))return null;
    let row=0;
    const updated=!replacement?runs.filter(run=>{
      if(run.text==='\n'){row++;return row!==index}
      return row!==index;
    }):runs.map(run=>{
      if(run.text==='\n'){row++;return run}
      if(index!==row||!run.text)return run;
      const start=expected.indexOf(run.text);
      if(start<0||expected.indexOf(run.text,start+1)>=0)return run;
      const suffix=expected.slice(start+run.text.length);
      if(!replacement.startsWith(expected.slice(0,start))||!replacement.endsWith(suffix))return run;
      return {...run,text:replacement.slice(start,replacement.length-suffix.length)};
    });
    // Rich runs which split the old value in two require a human decision.
    const markup=updated.map(run=>{
      const marks=run.marks||[],edge=(marks.includes('bold')?'**':'')+(marks.includes('italic')?'*':'');
      return run.text==='\n'?'\n':edge+run.text+edge;
    }).join('');
    return markup===text?{...block,text,rich:{source:text,runs:updated}}:null;
  }
  function linkedChanges(source,initial,fields,photo){
    const changes=[],kept=[];
    const baseline=source.lectureSource;
    const next={...source,assets:{...source.assets},covers:{...source.covers}};
    const changed=key=>fields[key]!==initial[key];
    const timing=changed('date')||changed('time');
    const subject=changed('topic')||changed('speaker');
    const summary=subject||timing||changed('venue');
    const old=baseline||initial;
    const scheduleText=f=>'**时间**　'+f.date+' '+f.time;
    const venueText=f=>f.venue?'**地点**　'+f.venue:'';
    const profileId=source.blocks.find(b=>b.role==='portrait')?.asset;
    // Only an explicit form change can alter a fact. Re-reading *all* form
    // fields used to reattach hand-written dates on a venue-only update.
    const facts=Object.fromEntries(Object.keys(fields).map(key=>[key,changed(key)?fields[key]:old[key]]));
    if(!summary&&photo===initial.photo)return {next,changes,kept,facts:fields};
    const follow={...old,...facts};
    const detached=new Set(old.detached||[]);
    if(!baseline){
      // A portable article has no private local baseline. Reconnect only
      // inputs that exactly match the deterministic generated wording.
      let previous={};
      try{previous=lectureText(initial)}catch{/* a manually shortened title */}
      follow.photo=profileId;
      follow.title=previous.title===source.title?source.title:null;
      follow.digest=previous.digest===source.digest?source.digest:null;
    }
    if(subject){
      if(follow.title&&source.title===follow.title){
        try{
          const value=lectureText(facts).title;
          if(value!==source.title){next.title=follow.title=value;changes.push('文章标题')}
        }catch{kept.push('文章标题（原题过长）');follow.title=null}
      }else{kept.push('文章标题');follow.title=null}
    }
    if(summary){
      if(follow.digest&&source.digest===follow.digest){
        const value=lectureText({...facts,title:'讲座预告'}).digest;
        if(value!==source.digest){next.digest=follow.digest=value;changes.push('摘要')}
      }else{kept.push('摘要');follow.digest=null}
    }
    next.blocks=source.blocks.map(block=>{
      let result=block;
      function change(index,expected,replacement,name,...members){
        const revised=!members.some(k=>detached.has(k))&&replaceRow(result,index,expected,replacement);
        if(revised){changes.push(name);result=revised}
        else{kept.push(name);for(const key of members)detached.add(key)}
      }
      if(block.role==='schedule'){
        if(timing)change(0,scheduleText(old),scheduleText(facts),'时间卡','date','time');
        if(changed('venue')){
          const existing=venueText(old),replacement=venueText(facts);
          const rows=result.text.split('\n');
          if(existing)change(rows.indexOf(existing),existing,replacement,'地点','venue');
          else if(!detached.has('venue')&&!result.rich&&rows[0]?.startsWith('**时间**　')&&!rows.some(row=>row.includes('地点'))){
            rows.splice(1,0,replacement);result={...result,text:rows.join('\n')};changes.push('地点');
          }else{kept.push('地点');detached.add('venue')}
        }
      }
      if(block.role==='portrait'){
        if(changed('speaker'))change(0,'**'+old.speaker+'**','**'+fields.speaker+'**','主讲人','speaker');
        if(photo!==initial.photo){
          if(block.asset===follow.photo){
            const asset=uid();
            next.assets[asset]=photo;
            follow.photo=asset;
            result={...result,asset};
            changes.push('主讲人原照');
          }else kept.push('主讲人原照');
        }
      }
      if(block.role==='topic'&&changed('topic'))change(0,old.topic,fields.topic,'正文原题','topic');
      return result;
    });
    if(detached.size)follow.detached=[...detached];
    next.lectureSource=follow;
    return {next,changes,kept,facts};
  }
  // Allow spaces in e.g. 6 月 22 日. Record offsets against the original
  // string so a replacement never rewrites punctuation or neighbouring text.
  function dateHits(text,date){
    const key=date.replace(/\s/g,'');
    if(!text||!key||key.length>120)return [];
    const hits=[];
    for(let i=0;i<text.length;i++){
      if(text[i]!==key[0]||(/\d/.test(key[0])&&/\d/.test(text[i-1])))continue;
      let end=i;
      for(const unit of key.split('')){
        while(end<text.length&&/\s/.test(text[end]))end++;
        if(text[end]!==unit){end=i;break}
        end++;
      }
      if(end===i||(/\d/.test(key.at(-1))&&/\d/.test(text[end])))continue;
      hits.push({start:i,end});i=end-1;
    }
    return hits;
  }
  function excerpt(text,{start,end}){
    return (start>23?'…':'')+e(text.slice(Math.max(0,start-23),start))+
      '<mark>'+e(text.slice(start,end))+'</mark>'+e(text.slice(end,end+26))+(end+26<text.length?'…':'');
  }
  async function open(shell,commit){
    if($('lectureArtwork')||!draft?.edition||shelf.visible()||!await flushForSwitch())return;
    const source=draft,serial=editSerial;
    if(paperEditions.problem(source))return toast('这篇稿件缺少完整的讲座资料。');
    const initial=details(source);
    let photo=initial.photo,rendered,timer,generation=0;
    const originalLook=keys.map(k=>source.covers[k]?.lectureLook).find(k=>['journal','island-02'].includes(k));
    const hero=source.blocks.find(b=>b.role==='hero'&&b.type==='image');
    const input=(key,label)=>`<label>${label}<input class="input" data-art="${key}" type="text" value="${e(initial[key])}" autocomplete="off"></label>`;
    const manual=key=>{
      const cover=source.covers[key];
      return cover&&(!cover.lectureTopic||cover.dataUrl||cover.design||cover.settings);
    };
    const keepHero=hero&&(hero.asset!==hero.autoHeader||hero.originalAsset);
    const win=shell('lectureArtwork','更新讲座资料',`<div class="art-body">
      <div class="art-form">
        ${input('topic','讲座原题') + input('speaker','主讲人')}
        <div class="lecture-pair">${input('date','日期') + input('time','时间')}</div>
        ${input('venue','地点（选填）')}
        <div class="art-photo"><img alt="" hidden><button class="outline" id="coverPhoto">更换主讲人照片</button>
          <input type="file" id="coverPhotoFile" hidden accept="image/png,image/jpeg,image/webp"></div>
        <p class="edition-note">日期、地点等改动只同步到仍有关联的内容。手动修改的文字会保留。</p>
        <label class="edition-check"><input type="checkbox" id="redrawJournal" ${originalLook?'checked':''}>手记风格封面与题图</label>
        <h3>更新图片</h3>
        ${keys.map(k=>`<label class="edition-check"><input type="checkbox" data-replace="${k}" ${manual(k)?'':'checked'}>${coverName(k)}
          ${manual(k)?'<small>保留原图</small>':''}</label>`).join('')}
        ${hero?`<label class="edition-check"><input type="checkbox" data-replace="hero" ${keepHero?'':'checked'}>正文题图也用新横版${keepHero?'<small>保留原图</small>':''}</label>`:''}
      </div>
      <div class="art-preview">${keys.map(k=>`<figure><img data-result="${k}" hidden alt="新${coverName(k)}"><figcaption>新${coverName(k)}</figcaption></figure>`).join('')}<div class="art-follow" aria-live="polite"><p id="artChanges"></p><p id="artKept"></p></div></div></div>
      <footer><span class="edition-feedback" role="status"></span><div class="push"></div><button class="flat" data-dismiss>取消</button>
      <button id="applyArtwork" class="primary" disabled>应用更新</button></footer>`);
    const one=s=>win.querySelector(s);
    const selected=k=>!!one('[data-replace="'+k+'"]')?.checked;
    const apply=one('#applyArtwork');
    const touched=new Set();
    const defaults=[...win.querySelectorAll('[data-replace]')].filter(n=>n.checked);
    const alive=()=>win.open&&draft===source&&serial===editSerial&&!dirty&&!switching;
    function status(text,error=false){
      one('.edition-feedback').textContent=text;
      one('.edition-feedback').classList.toggle('edition-alert',error);
    }
    const review=document.createElement('section'),priorDate=source.lectureSource?.date||initial.date;
    review.id='artDates';review.hidden=true;review.setAttribute('aria-label','核对旧日期');
    one('.art-preview').append(review);
    const digestHits=dateHits(source.digest,priorDate);
    const replaces=new Set();
    let destination='',lastDate='';
    function showDates(){
      const date=rendered.facts.date;
      review.replaceChildren();review.hidden=true;
      if(lastDate!==date){lastDate=date;replaces.clear();destination=''}
      if(priorDate===date||date===initial.date)return;
      const digest=rendered.kept.includes('摘要')?digestHits:[];
      const body=rendered.next.blocks.flatMap((b,index)=>{
        const matches=dateHits(b.text,priorDate);
        return matches.length?[{b,index,matches}]:[];
      });
      if(!digest.length&&!body.length)return;
      review.hidden=false;
      const heading=digest.length?'<h3>手改摘要 · 只替换勾选的日期</h3>'+
        digest.map((hit,i)=>'<label><input type="checkbox" data-art-digest="'+i+'" '+(replaces.has(i)?'checked':'')+'>'+
          '<span>'+excerpt(source.digest,hit)+'<small>换成 '+e(date)+'</small></span></label>').join('')+
        '<p id="artDigestResult" hidden></p>':'';
      const found=body.reduce((n,item)=>n+item.matches.length,0);
      review.innerHTML=heading+(!body.length?'':'<details id="artFind"><summary>正文另有 '+found+' 处旧日期 · 查看位置</summary>'+
        '<p>正文保持原样。可选一段，应用后跳到原文。</p>'+
        body.map(({b,index,matches})=>'<button data-art-jump="'+e(b.id)+'" aria-pressed="'+(destination===b.id)+'">'+
          '<span>第 '+(index+1)+' 段'+(matches.length>1?' · '+matches.length+' 处':'')+'</span>'+
          '<span>'+excerpt(b.text,matches[0])+'</span></button>').join('')+'</details>');
    }
    function revisedDigest(){
      let text=source.digest;
      for(let i=digestHits.length-1;i>=0;i--){
        if(!replaces.has(i))continue;
        const {start,end}=digestHits[i];
        text=text.slice(0,start)+rendered.facts.date+text.slice(end);
      }
      return text;
    }
    review.oninput=event=>{
      if(!event.target.matches('[data-art-digest]'))return;
      const key=Number(event.target.dataset.artDigest);
      if(event.target.checked)replaces.add(key);else replaces.delete(key);
      update();
    };
    review.onclick=event=>{
      const hit=event.target.closest('[data-art-jump]');
      if(!hit)return;
      destination=destination===hit.dataset.artJump?'':hit.dataset.artJump;
      for(const b of review.querySelectorAll('[data-art-jump]'))b.setAttribute('aria-pressed',String(destination===b.dataset.artJump));
    };
    function update(){
      const labels={hero:'题图',wide:'横版封面',square:'方形封面'};
      const changes=[...(rendered?.changes||[])],kept=[...(rendered?.kept||[])];
      for(const key of Object.keys(labels)){
        const hint=one('[data-replace="'+key+'"]+small');
        if(hint)hint.textContent=selected(key)?'将替换原图':'保留原图';
        if(selected(key))changes.push(labels[key]);
        else if(hint)kept.push(labels[key]);
        if(key!=='hero'){
          const pic=one('[data-result="'+key+'"]');
          const inUse=selected(key)||(key==='wide'&&selected('hero'));
          const url=inUse?rendered?.covers[key]?.dataUrl:coverData(source,key);
          pic.hidden=!url;
          if(url)pic.src=url;
          pic.nextElementSibling.textContent=(inUse?'预览 · ':'保留 · ')+(inUse&&!selected(key)?'题图':coverName(key));
        }
      }
      const digest=one('#artDigestResult');
      let overflow=false;
      if(rendered&&digest){
        digest.hidden=!replaces.size;
        if(replaces.size){
          const text=revisedDigest();
          digest.textContent='更新后 · '+text;
          overflow=Array.from(text).length>120;
          changes.push('摘要日期 '+replaces.size+' 处');
          if(kept.includes('摘要'))kept.splice(kept.indexOf('摘要'),1);
        }
      }
      apply.disabled=!rendered||!changes.length||overflow;
      one('#artKept').textContent=rendered&&kept.length?'已手改，保留原样 · '+kept.join('、'):'';
      one('#artChanges').textContent=rendered&&changes.length?'将更新 · '+changes.join('、'):'';
      if(overflow)status('替换后摘要超过 120 字，请减少选中的日期。',true);
      else if(rendered)status(changes.length?'应用后可以一次撤销。':'请修改资料，或勾选要更新的图片。');
    }
    function refresh(delay=130){
      const token=++generation;
      clearTimeout(timer);
      rendered=null;
      review.hidden=true;
      update();
      const image=one('.art-photo img');
      image.hidden=!photo;
      if(photo)image.src=photo.dataUrl;
      for(const k of keys)one('[data-result="'+k+'"]').hidden=true;
      status('正在制图…');
      timer=setTimeout(async()=>{
        const fields=Object.fromEntries([...win.querySelectorAll('[data-art]')].map(n=>[n.dataset.art,n.value.trim()]));
        try{
          const coverLook=one('#redrawJournal').checked?(originalLook==='island-02'&&photo===initial.photo?'island-02':'journal'):null;
          // A change to the venue alone should not make three new bitmaps.
          const locationOnly=fields.venue!==initial.venue&&photo===initial.photo&&
            coverLook===(originalLook||null)&&['topic','date','time','speaker'].every(k=>fields[k]===initial[k]);
          for(const item of defaults)if(!touched.has(item))item.checked=!locationOnly;
          const plan=linkedChanges(source,initial,fields,photo);
          const covers=await lectureCovers({...plan.facts,coverLook,photo,title:source.title||'讲座预告'},paperEditions.currentDesign(source));
          if(token!==generation||!win.open)return;
          rendered={covers,topic:plan.facts.topic,coverLook,...plan};
          showDates();
          update();
        }catch(error){if(token===generation)status(error.message,true)}
      },delay);
    }
    win.addEventListener('close',()=>clearTimeout(timer),{once:true});
    win.oninput=event=>{
      if(event.target.matches('[data-art],#redrawJournal'))refresh();
      if(event.target.matches('[data-replace]')){touched.add(event.target);update()}
    };
    const file=one('#coverPhotoFile');
    one('#coverPhoto').onclick=()=>{file.value='';file.click()};
    file.onchange=async()=>{
      if(!file.files[0])return;
      win.inert=true;
      ++generation;
      clearTimeout(timer);
      try{photo=await readImage(file.files[0]);refresh(0)}
      catch(error){rendered=null;update();status(error.message,true)}
      finally{win.inert=false}
    };
    apply.onclick=async()=>{
      if(win.inert||apply.disabled||!rendered)return;
      win.inert=true;
      try{
        const next={...rendered.next,covers:{...rendered.next.covers},assets:{...rendered.next.assets}};
        if(replaces.size&&one('#artDigestResult'))next.digest=revisedDigest();
        for(const k of keys){
          if(!selected(k)&&!(k==='wide'&&selected('hero')))continue;
          const asset=uid();
          next.assets[asset]=rendered.covers[k];
          if(selected(k))next.covers[k]={asset,lectureTopic:rendered.topic,...(rendered.coverLook?{lectureLook:rendered.coverLook}:{})};
          if(k==='wide'&&selected('hero')){
            next.blocks=next.blocks.map(b=>{
              if(b!==hero)return b;
              const updated={...b,asset,autoHeader:asset};
              delete updated.originalAsset;
              delete updated.frame;
              delete updated.cropSettings;
              return updated;
            });
          }
        }
        await commit(win,next,alive);
        if(destination&&draft?.id===source.id&&part(destination)){
          jump(destination);
          part(destination).scrollIntoView({block:'center',behavior:'instant'});
        }
        toast('已更新讲座资料，可撤销');
      }catch(error){status(error?.message||'本机保存中断，资料更新未应用，请重试。',true)}
      finally{win.inert=false}
    };
    refresh(0);
  }
  return {open,details};
})();
