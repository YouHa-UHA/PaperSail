// A deterministic local template. Both the desktop form and the AI bridge use
// the same schema and generate ordinary, independently editable article blocks.
(() => {
  'use strict';

  const required={topic:'讲座原题',speaker:'主讲人',date:'日期',time:'时间'};
  const optional=['venue','organizer','intro','outline','bio','registration','title','digest'];
  const names=[...Object.keys(required),...optional];
  const glyphs=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  const words=new Intl.Segmenter('zh-CN',{granularity:'word'});
  const length=text=>Array.from(text).length;

  function lectureExample(design) {
    const {blocks,assets}=window.sampleArticle;
    const find=id=>blocks.find(b=>b.id===id).text;
    return {
      topic:'海岸观察课', speaker:'小屿老师',
      date:'5月18日', time:'14:00—15:30',
      photo:{...assets.portrait},
      venue:'风屿岛 · 灯塔教室',organizer:'海岸课堂',
      intro:find('b1')+(design?.slots?.some(s=>s.bind==='agenda')?'\n14:00｜在教室相遇\n14:30｜描画潮线\n15:00｜交换笔记':''),
      bio:[find('b15').split('\n').slice(1).join('\n'),find('b16'),find('b17'),find('b18')].join('\n'),
      outline:blocks.flatMap((b,i)=>b.type==='h3'?[b.text.replace(/^\d+\s+/,'')+'｜'+blocks[i+1].text]:[]).join('\n'),
      registration:'带上铅笔和一张能折四次的纸，给潮水留一页。本文为虚构示例，不开放报名。'
    };
  }

  // Never truncate the original topic to fit the display title or digest.
  function clean(fields) {
    const f={};
    for (const key of names) {
      const value=fields?.[key]??'';
      if (typeof value!=='string') throw Error('请检查讲座字段 '+key+'，需要填写文字。');
      f[key]=value.replace(/\r\n?/g,'\n').trim();
      if (!f[key] && required[key]) throw Error('请填写'+required[key]+'。');
    }
    if (length(f.topic)>90) throw Error('原题超过 90 字，双封面无法清晰展示。请另行设计封面。');
    for (const key of [...Object.keys(required),'title']) {
      if (f[key].includes('\n')) throw Error((required[key]||'推文标题')+'请填写一行。');
    }
    if (!f.title) {
      f.title=['活动预告｜'+f.speaker+'：'+f.topic,'活动预告｜'+f.topic,f.topic].find(s=>length(s)<=64);
    }
    if (!f.title || length(f.title)>64) throw Error('请在「标题与摘要」填写 64 字内的推文标题，封面保留讲座原题。');
    if (!f.digest) {
      const when=f.date+' '+f.time;
      const summary=when+'，'+f.speaker+'将分享《'+f.topic+'》。';
      const place=f.venue?'地点为'+f.venue+'。':'';
      f.digest=[summary+place,summary,when+' · '+f.speaker+' · '+f.topic,f.topic].find(s=>length(s)<=120);
    }
    if (length(f.digest)>120) throw Error('请将摘要控制在 120 字内。');
    return f;
  }

  async function decode(asset,label) {
    if (typeof asset?.dataUrl!=='string' || !imageURL.test(asset.dataUrl)) throw Error('请上传'+label+'原图。');
    const img=new Image();
    img.src=asset.dataUrl;
    try { await img.decode(); }
    catch { throw Error(label+'无法打开，请重新选择。'); }
    const name=typeof asset.name==='string' && asset.name.trim()?asset.name:label+'.'+img.src.slice(11,img.src.indexOf(';'));
    return {img,asset:{name,dataUrl:asset.dataUrl,width:img.naturalWidth,height:img.naturalHeight}};
  }

  function font(ctx,px,weight=700) {
    ctx.font=weight+' '+px+'px "PingFang SC","Microsoft YaHei",sans-serif';
  }

  // Break Chinese headlines at word boundaries when possible. A small dynamic
  // program balances line widths rather than leaving a stranded final glyph.
  function layoutTitle(ctx,topic,width,height,maxFont) {
    font(ctx,100);
    const parts=Array.from(glyphs.segment(topic),p=>p.segment);
    const boundaries=new Set(Array.from(words.segment(topic),p=>p.index));
    const widths=[0], penalty=[0];
    let offset=0;
    parts.forEach((s,i)=>{
      const next=parts[i+1]||'';
      widths.push(widths[i]+ctx.measureText(s).width/100);
      offset+=s.length;
      const bad=/^[，。；：、！？）》」】”.,!?:;)]/.test(next) || /[（《「【“(]$/.test(s);
      const split=/[a-z0-9]$/i.test(s)&&/^[a-z0-9]/i.test(next);
      penalty.push(bad?80:split?35:boundaries.has(offset)?0:3);
    });
    const n=parts.length;
    let prev=[{cost:0,lines:[],penalty:0}], best=null;
    for (let count=1;count<=Math.min(n,8);count++) {
      const next=[];
      for (let end=count;end<=n;end++) {
        if (!parts[end-1].trim()) continue;
        for (let start=count-1;start<end;start++) {
          const from=prev[start];
          if (!from) continue;
          let first=start;
          while (first<end && !parts[first].trim()) first++;
          if (first===end) continue;
          const lineWidth=widths[end]-widths[first];
          const cost=from.cost+lineWidth**2+penalty[start];
          if (!next[end] || next[end].cost>cost) {
            next[end]={cost,penalty:from.penalty+penalty[start],lines:[...from.lines,parts.slice(first,end).join('')]};
          }
        }
      }
      prev=next;
      if (!prev[n]) continue;
      const lines=prev[n].lines;
      font(ctx,100);
      const widest=Math.max(...lines.map(line=>ctx.measureText(line).width/100));
      const size=Math.floor(Math.min(width/widest,height/(count*1.16),maxFont));
      // A forced break in a long Latin token must not win over legibility.
      if(size<39)continue;
      const score=size/(1+Math.min(prev[n].penalty,25)*.014);
      if (!best || score>best.score) best={lines,size,score};
    }
    if (!best) throw Error('原题在封面上字号过小，请另行设计封面。');
    return best;
  }

  function label(ctx,text,x,y,maxWidth,px,color,min=32,weight=600) {
    font(ctx,px,weight);
    const size=Math.floor(Math.min(px,px*maxWidth/ctx.measureText(text).width));
    if (size<min) throw Error('主讲人或时间信息过长，请精简后再生成封面。');
    font(ctx,size,weight);
    ctx.fillStyle=color;
    ctx.fillText(text,x,y);
  }

  function drawPhoto(ctx,img,x,y,w,h) {
    // Preview only. The manuscript path below still requires a decoded photo.
    if(!img){
      ctx.save();
      ctx.fillStyle='#e4eee8';ctx.fillRect(x,y,w,h);
      const unit=Math.min(w,h);
      ctx.translate(x+w/2,y+h/2);ctx.scale(unit,unit);
      ctx.fillStyle='#b4cfc4';
      ctx.beginPath();ctx.arc(0,-.08,.12,0,Math.PI*2);ctx.fill();
      ctx.beginPath();ctx.arc(0,.21,.2,Math.PI,Math.PI*2);ctx.fill();
      ctx.restore();
      return;
    }
    // Use contain to avoid cropping the head or stretching a landscape image.
    const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);
    const width=img.naturalWidth*scale,height=img.naturalHeight*scale;
    const left=x+(w-width)/2,top=y+(h-height)/2;
    ctx.fillStyle='#fff';
    ctx.fillRect(left,top,width,height);
    ctx.drawImage(img,left,top,width,height);
  }

  function cover(f,img,square,edition,scale=1) {
    const card=edition.layout==='card';
    const ink=card?'#153f3c':'#113651',paper=card?'#eff6f1':'#eff4f1';
    // Retain a readable cover title even when a very pale body accent is chosen.
    const channels=edition.style.color.slice(1).match(/../g).map(hex=>parseInt(hex,16)/255);
    const luminance=channels.reduce((n,c,i)=>n+[0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4),0);
    const blue=luminance<0.25?edition.style.color:ink;
    const canvas=document.createElement('canvas');
    const w=square?800:1880,h=800;
    canvas.width=w*scale;
    canvas.height=h*scale;
    const ctx=canvas.getContext('2d');
    ctx.scale(scale,scale);
    ctx.textBaseline='middle';
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle=paper;
    ctx.fillRect(0,0,w,h);
    const left=square?45:70;
    const textWidth=square?710:1090;
    if (!square) {
      label(ctx,'活动',left,103,160,58,blue);
      ctx.fillStyle=blue;
      ctx.fillRect(left+168,76,4,51);
      label(ctx,'讲座预告',left+202,104,265,52,blue);
      ctx.fillRect(left+460,102,textWidth-460,4);
      ctx.fillStyle='#a0b8c4';
      ctx.fillRect(left,605,textWidth,3);
      label(ctx,f.date,left,693,568,64,ink);
      label(ctx,f.time,left+608,693,textWidth-608,69,blue);
    }

    const boxHeight=square?568:406;
    const centerY=square?319:369;
    const {lines,size}=layoutTitle(ctx,f.topic,textWidth,boxHeight,square?210:170);
    font(ctx,size);
    lines.forEach((line,i)=>{
      ctx.fillStyle=i<lines.length/2?blue:ink;
      ctx.fillText(line,left,centerY+(i-(lines.length-1)/2)*size*1.16);
    });

    ctx.save();
    ctx.beginPath();
    if (square) ctx.rect(0,636,800,164);
    else ctx.rect(1230,0,650,800);
    ctx.clip();
    ctx.fillStyle=ink;
    ctx.fillRect(0,0,w,h);
    ctx.strokeStyle=card?'#3d7267':'#376782';
    ctx.lineWidth=2;
    for (let i=0;i<12;i++) {
      ctx.beginPath();
      if (square) ctx.arc(834,554,185+14*i,0,Math.PI*2);
      else ctx.arc(1240,12,300+24*i,0,Math.PI*2);
      ctx.stroke();
    }
    if (square) {
      drawPhoto(ctx,img,38,651,132,134);
      label(ctx,f.speaker,196,687,562,56,'white');
      label(ctx,f.date+'   '+f.time,196,752,562,37,'#d5e7ee',22,500);
    } else {
      drawPhoto(ctx,img,1286,64,538,510);
      ctx.textAlign='center';
      label(ctx,f.speaker,1555,688,566,80,'white');
    }
    ctx.restore();
    return {name:'讲座预告-'+(square?'方形':'横版')+'.jpg',width:canvas.width,height:canvas.height,dataUrl:canvas.toDataURL('image/jpeg',.97)};
  }

  // Original field-notes masthead. Draw at output size from this issue's
  // fields and photograph. Never copy a prior raster, date or title.
  function journalCover(f,img,square,series){
    const canvas=document.createElement('canvas'),w=canvas.width=square?800:1880;
    canvas.height=800;
    const ctx=canvas.getContext('2d');
    const paper='#f7efdd',ink='#092e3c',sea='#0c5161',accent='#d84c2f';
    const island=series==='island-02'&&!!img;
    const fill=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
    const title=(x,y,width,height,ceiling)=>{
      const {lines,size}=layoutTitle(ctx,f.topic,width,height,ceiling);
      ctx.font='800 '+size+'px "Songti SC","STSong","SimSun",serif';
      ctx.fillStyle=ink;
      for(const [n,line] of lines.entries())
        ctx.fillText(line,x,y+(n-(lines.length-1)/2)*size*1.16,width);
    };
    ctx.textBaseline='middle';
    ctx.imageSmoothingQuality='high';
    fill(0,0,w,800,paper);
    // Fit a portrait without clipping it. The packaged landscape has room
    // on its left for the curved edge and is composed to bleed.
    const bleed=(x,y,width,height,focus,start=0)=>{
      const imageWidth=img.naturalWidth*(1-start);
      const fit=Math.max(width/imageWidth,height/img.naturalHeight);
      const sw=width/fit,sh=height/fit;
      ctx.drawImage(img,img.naturalWidth*start+(imageWidth-sw)*focus,(img.naturalHeight-sh)/2,sw,sh,x,y,width,height);
    };
    if(square){
      const panel=Array.from(f.topic).length>10?429:247;
      // The bundled landscape has a printed plate number in its left margin.
      if(island)bleed(0,panel,w,800-panel,.43,.195);
      else drawPhoto(ctx,img,36,panel,w-72,760-panel);
      title(40,(panel-65)/2+2,720,panel-90,108);
      label(ctx,f.date+'   '+f.time,42,panel-38,716,36,sea,22,500);
    }else{
      if(island){
        bleed(645,0,1235,800,.5);
        ctx.fillStyle=paper;
        ctx.fill(new Path2D('M0 0H930Q772 239 923 440Q1070 649 865 800H0Z'));
      }else{
        fill(960,0,920,800,'#e4e9db');
        drawPhoto(ctx,img,997,42,844,716);
      }
      fill(94,94,76,9,accent);
      label(ctx,island?'岛 屿 手 记     /     FIELD NOTES    02':'活 动 预 告     /     FIELD NOTES',96,165,707,32,sea,23,600);
      title(86,333,736,246,150);
      label(ctx,f.speaker,98,508,683,48,sea,26,550);
      fill(98,587,680,2,'#2e9692');
      const date=f.date.replace(/^(\d{1,2})月(\d{1,2})日$/,(_,m,d)=>m.padStart(2,'0')+'.'+d.padStart(2,'0'));
      ctx.font='700 72px Georgia,serif';
      ctx.fillStyle=accent;
      ctx.fillText(date,93,672,251);
      label(ctx,f.time,379,674,406,47,ink,24,550);
    }
    return {name:'手记封面-'+(square?'方形':'横版')+'.jpg',width:w,height:800,dataUrl:canvas.toDataURL('image/jpeg',.97)};
  }

  async function composeLecture(fields,design,showcase,preview=false) {
    const edition=papersailCore.editions.readEdition(design);
    const cleanFields=clean(fields);
    const {remaining:f,values,native}=papersailCore.editions.planBindings(edition.slots||[],cleanFields);
    const portrait=preview&&!fields.photo?{img:null}:await (showcase?showcase.portrait:decode(fields.photo,'主讲人照片'));
    const assets={};
    function asset(item) {
      const id=uid();
      assets[id]=item;
      return id;
    }
    const look=['journal','island-02'].includes(fields.coverLook)?fields.coverLook:null;
    const draw=square=>look?journalCover(f,portrait.img,square,look):cover(f,portrait.img,square,edition);
    const wide=asset(showcase?showcase.banner(f,portrait.img,edition):draw(false));
    const square=showcase?null:asset(draw(true));
    const blocks=[];
    const add=(type,text,id,role)=>blocks.push({...block(type,text,id),...(role?{role}:{})});
    const paragraphs=value=>value.split('\n').map(s=>s.trim()).filter(Boolean);
    const schedule=['**时间**　'+f.date+' '+f.time];
    if (f.venue) schedule.push('**地点**　'+f.venue);
    if (f.organizer) schedule.push('**主办**　'+f.organizer);
    add('image','',wide,'hero');
    blocks[0].autoHeader=wide;
    if (!f.title.replace(/\s/g,'').includes(f.topic.replace(/\s/g,''))) add('h2',f.topic,null,'topic');
    const when=()=>{
      add('quote',schedule.join('\n'),null,'schedule');
      if(native.schedule!==undefined)blocks.at(-1).sampleSlot=native.schedule;
    };
    if (edition.scheduleFirst) when();
    paragraphs(f.intro).forEach(line=>add('p',line,null,'intro'));
    if (!edition.scheduleFirst) when();
    if (f.outline) {
      add('h2','分享内容',null,'outline');
      paragraphs(f.outline).forEach((line,index)=>{
        const [heading,...details]=line.split('｜');
        add('h3',String(index+1).padStart(2,'0')+' '+heading.trim());
        if (details.join('｜').trim()) add('p',details.join('｜').trim());
      });
    }
    add('h2','主讲人',null,'speaker');
    const bio=paragraphs(f.bio);
    const profile=['**'+f.speaker+'**'];
    // Keep the photo next to a short introduction. Long or additional
    // paragraphs stay separately editable at the full article width.
    if (bio.length && length(f.speaker)+length(bio[0])<=60) profile.push(bio.shift());
    if(portrait.asset)add('profile',profile.join('\n'),asset(portrait.asset),'portrait');
    else add('p',profile.join('\n'),null,'portrait');
    if(native.speaker!==undefined)blocks.at(-1).sampleSlot=native.speaker;
    bio.forEach(line=>add('p',line));
    if (f.registration || fields.qr) {
      // A bound registration card carries its own label. Keep the original
      // QR image as a separate editable asset immediately below the card.
      const bound=cleanFields.registration && !f.registration;
      if(!bound)add('h2','参与方式',null,'registration');
      paragraphs(f.registration).forEach(line=>add('p',line));
      if (fields.qr) add('image','',asset((await decode(fields.qr,'报名二维码')).asset),bound?'registration':undefined);
    }
    if (edition.signature) blocks.push({...block('p',edition.signature),role:'signature',right:true,custom:{indent:false,size:14}});
    const ordered=papersailCore.editions.arrangeChapters(blocks,papersailCore.editions.chapterOrder(edition),true);
    const composed=lectureDesign.insert(ordered,edition,fields,null,values);
    const article={title:f.title,digest:f.digest,blocks:composed,assets,edition,style:{...edition.style}};
    if(showcase)return article;
    const covers={
      wide:{asset:wide,lectureTopic:f.topic,...(look?{lectureLook:look}:{})},square:{asset:square,lectureTopic:f.topic,...(look?{lectureLook:look}:{})}
    };
    if(preview)return {...article,covers};
    // A local, immutable baseline. It is never copied into a reusable edition,
    // agent result or portable manuscript. A hand-edited field stops following.
    const lectureSource={topic:f.topic,speaker:f.speaker,date:f.date,time:f.time,venue:f.venue,
      photo:composed.find(b=>b.role==='portrait').asset,
      title:fields.title?.trim()?null:f.title,digest:fields.digest?.trim()?null:f.digest};
    return createDraft({...article,covers,lectureSource});
  }

  const sampleFields=(design,values=lectureDesign.example(design))=>({...lectureExample(design),...values});
  window.lectureExample=lectureExample;
  window.lectureSampleFields=sampleFields;

  // One lifetime per gallery. Only the bundled example can enter this cache.
  // A preview has no draft ID or square cover and cannot be saved as an issue.
  window.lectureShowcase=()=>{
    const banners=new Map();
    const showcase={
      portrait:decode(lectureExample().photo,'主讲人照片'),
      banner(f,img,edition){
        const key=edition.layout+edition.style.color;
        if(!banners.has(key)){
          if(banners.size>=6)banners.delete(banners.keys().next().value);
          banners.set(key,cover(f,img,false,edition,.5));
        }
        return banners.get(key);
      }
    };
    return design=>composeLecture(sampleFields(design),design,showcase);
  };
  window.lectureCovers=async(fields,design)=>{
    const f=clean(fields);
    const {img}=await decode(fields.photo,'主讲人照片');
    if(['journal','island-02'].includes(fields.coverLook))return {wide:journalCover(f,img,false,fields.coverLook),square:journalCover(f,img,true,fields.coverLook)};
    return {wide:cover(f,img,false,design),square:cover(f,img,true,design)};
  };
  window.makeLecture=(fields,design=papersailCore.editions.builtins()[0].design)=>composeLecture(fields,design);
  window.previewLecture=(fields,design)=>composeLecture(fields,design,null,true);
  window.lectureAsset=async(asset,label)=>(await decode(asset,label)).asset;
  window.lectureText=clean;
})();

const lectureField=(name,label,placeholder='',rows=0,required=false)=>{
    const attr=`name="${name}" placeholder="${placeholder}" ${required?'required':''}`;
    return `<label>${label}${required?'<em> *</em>':''}
      ${rows?`<textarea ${attr} rows="${rows}"></textarea>`:`<input type="text" ${attr}>`}
    </label>`;
  };

async function openLecture(design=papersailCore.editions.builtins()[0].design,{practice=false}={}) {
  if (document.getElementById('lectureDialog')) return;
  const modal=document.createElement('dialog');
  modal.id='lectureDialog';
  modal.setAttribute('aria-labelledby','lectureHeading');
  const field=lectureField;
  const upload=(key,label,required=false)=>`
    <div class="lecture-upload">
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden id="lecture${key}">
      <button type="button" class="outline" data-pick="${key}">
        <img hidden alt="">${icon('ImagePlus')}<span>${label}${required?' *':''}</span>
      </button>
      <button type="button" data-remove="${key}" class="flat" hidden aria-label="移除${label}">${icon('X')}</button>
    </div>`;
  modal.innerHTML=`
    <header><h2 id="lectureHeading">讲座预告</h2><span class="edition-name">${e(design.name)}</span>
      <button id="lectureSample" class="flat">带入示例</button>
      <button id="lectureRecover" class="flat" title="恢复另存的讲座资料">恢复资料</button>
      <input type="file" hidden id="lectureRecoveryFile" accept=".json,application/json">
      <button id="lectureReset" class="flat" hidden>清空表单</button>
      <div class="push"></div><span id="lectureWork" role="status"></span><button class="flat" id="lectureRetry" hidden>重试暂存</button>
      <button class="outline" id="lectureBackup" hidden>另存资料</button>
      <button id="lectureClose" class="flat" aria-label="关闭讲座预告">${icon('X')}</button>
    </header>
    <div class="lecture-layout">
      <form autocomplete="off">
        ${field('topic','讲座原题','完整题目将排在两张封面上',0,true)}
        <div class="lecture-pair">${field('date','日期','如 5月18日',0,true)}
          ${field('time','时间','如 14:00—15:30',0,true)}</div>
        ${field('speaker','主讲人','姓名及称谓',0,true)}
        ${upload('Photo','上传主讲人照片',true)}
        <label class="journal-option"><input type="checkbox" id="lectureJournal" ${practice?'checked':''}>手记风格封面与题图</label>
        <div class="lecture-pair">${field('venue','活动地点') }${field('organizer','主办部门')}</div>
        ${field('intro','开场导语','每行一段',2)}
        ${design.slots?.some(s=>s.bind==='agenda')?'<p class="edition-note lecture-agenda-note">另起一行写「09:00｜签到」，会自动排入活动流程。</p>':''}
        ${field('outline','分享内容','每行一项，用「｜」分隔标题和说明',4)}
        ${field('bio','主讲人简介','可填写职务、研究方向等',3)}
        ${field('registration','参与方式','活动报名说明或网址',2)}
        ${upload('Qr','上传报名二维码')}
        ${lectureDesign.fields(design,field)}
        <details>
          <summary>标题与摘要 <small>留空自动生成</small></summary>
          ${field('title','推文标题','64 字以内')}
          ${field('digest','推文摘要','120 字以内',3)}
        </details>
      </form>
      <section>
        <nav aria-label="预览内容">
          <button data-view="covers" aria-pressed="true">封面与摘要</button>
          <button data-view="article" aria-pressed="false">正文预览</button>
          ${practice?'<button data-view="previous" aria-pressed="false">看上期</button>':''}
          <span class="push"></span><span id="lectureMode"></span>
        </nav>
        <div id="lecturePreview"></div>
      </section>
    </div>
    <footer>
      <span id="lectureStatus" role="status"></span><div class="push"></div>
      <button id="lectureAbandon" class="flat" hidden>放弃未存修改</button>
      <button id="lectureCancel" class="flat">稍后再填</button>
      <button id="lectureCreate" class="primary">生成新稿</button>
    </footer>`;
  document.body.append(modal);
  const one=s=>modal.querySelector(s);
  const form=one('form'),preview=one('#lecturePreview'),submit=one('#lectureCreate');
  let examplePhoto,photo,qr,article,view='covers',timer,serial=0,working=false,sampleOnly=false;
  const workNote=one('#lectureWork'),retry=one('#lectureRetry');
  const backup=one('#lectureBackup'),recover=one('#lectureRecover'),abandon=one('#lectureAbandon');
  const work=paperWorkingCopy(['lecture',practice?'practice':paperEditions.workId(design)],mode=>{
    if(mode==='saved')modal.dataset.workSaved='true';
    else delete modal.dataset.workSaved;
    workNote.textContent={saving:'正在暂存…',saved:'资料已暂存到本机',failed:'暂存失败',empty:''}[mode];
    retry.hidden=mode!=='failed';workNote.classList.toggle('invalid',!retry.hidden);
    backup.hidden=retry.hidden||empty();
    if(mode!=='failed')abandon.hidden=true;
  });
  retry.onclick=work.retry;
  const fields=()=>({...Object.fromEntries(new FormData(form)),photo,qr});
  const empty=()=>!Object.values(fields()).some(Boolean);
  const formState=()=>{
    const {photo,qr,...data}=fields();
    return {data,view,journal:one('#lectureJournal').checked,first:one('#practiceFirst')?.checked,
      examplePhoto:!!photo&&photo===examplePhoto};
  };
  let priorPhoto,priorQr;
  function remember(){
    sampleOnly=false;
    const media=photo!==priorPhoto||qr!==priorQr?{photo,qr}:undefined;
    priorPhoto=photo;priorQr=qr;
    return work.save(empty()?null:formState(),media);
  }
  const status=(text,error=false)=>{
    one('#lectureStatus').textContent=text;
    one('#lectureStatus').classList.toggle('invalid',error);
  };
  const show=()=>{
    preview.dataset.view=view;
    if(practice)one('#lectureMode').textContent=view==='previous'||empty()?'上期 · 小屿老师':'本期预览';
    if(practice&&view==='previous'){
      const previous=window.paperLesson();
      preview.innerHTML=`<article><div class="reader-title">${e(previous.title)}</div>${renderArticle(previous)}</article>`;
      return;
    }
    if (!article) {
      preview.innerHTML='<p class="lecture-empty">填好原题、日期、时间和主讲人即可预览。<br>照片可以稍后补上。</p>';
    } else if (view==='article') {
      preview.innerHTML=`<article><div class="reader-title">${e(article.title)}</div>${renderArticle(article)}</article>`;
    } else {
      preview.innerHTML=`<div class="lecture-cover-preview">
        <figure><img alt="讲座横版封面" src="${coverData(article,'wide')}"><figcaption>横版 · 2.35∶1</figcaption></figure>
        <div><figure><img alt="讲座方形封面" src="${coverData(article,'square')}"><figcaption>方形 · 1∶1</figcaption></figure>
        <div><h3>${e(article.title)}</h3><p>${e(article.digest)}</p></div></div></div>`;
    }
  };
  for (const btn of modal.querySelectorAll('[data-view]')) btn.onclick=()=>{
    view=btn.dataset.view;
    for (const item of modal.querySelectorAll('button[data-view]')) item.setAttribute('aria-pressed',item===btn);
    show();
    preview.scrollTop=0;
  };

  function refresh(delay=160) {
    const generation=++serial;
    clearTimeout(timer);
    const blank=empty();
    article=null;
    submit.disabled=true;
    one('#lectureSample').hidden=!blank;
    recover.hidden=!blank;
    one('#lectureReset').hidden=blank;
    one('#lectureMode').textContent=blank?'示例 · 小屿老师':'当前预览';
    const data=blank?lectureSampleFields(design):fields();
    if(one('#lectureJournal').checked)data.coverLook=practice&&photo&&photo===examplePhoto?'island-02':'journal';
    if (!blank && !form.checkValidity()) {
      show();
      const missing=[...form.querySelectorAll('[required]')].find(item=>!item.value.trim());
      status(missing?'请填写'+missing.parentElement.firstChild.textContent.trim():'请上传本期主讲人照片。',true);
      return;
    }
    status(blank?(practice?'右边是上期版式。点「用练习资料」，试着更换本期的时间和照片。':'左侧填写资料，或点击「带入示例」试用。'):'正在排版…');
    timer=setTimeout(async()=>{
      try {
        const doc=practice && blank ? window.paperLesson() : data.photo?await makeLecture(data,design):await previewLecture(data,design);
        if (generation!==serial || !modal.open) return;
        article=doc;
        show();
        if(!blank&&!data.photo){
          status('正在预览文字，补上主讲人照片后即可生成新稿。');
        }else if (!blank) {
          submit.disabled=false;
          status('将新建一篇可编辑的本地稿件，原稿保留。');
        }
      } catch (error) {
        if (generation===serial) {show();status(error.message,true);}
      }
    },delay);
  }

  function attach(key,file) {
    if (key==='Photo') photo=file;
    else qr=file;
    const button=one('[data-pick="'+key+'"]');
    const thumb=button.querySelector('img');
    button.querySelector('svg').toggleAttribute('hidden',Boolean(file));
    thumb.hidden=!file;
    if (file) thumb.src=file.dataUrl;
    else thumb.removeAttribute('src');
    const label=key==='Photo'?'主讲人照片 *':'报名二维码';
    button.querySelector('span').textContent=file?'更换'+label:'上传'+label;
    button.title=file?file.name:'';
    one('[data-remove="'+key+'"]').hidden=!file;
  }

  for (const key of ['Photo','Qr']) {
    const input=one('#lecture'+key);
    one('[data-pick="'+key+'"]').onclick=()=>{input.value='';input.click();};
    one('[data-remove="'+key+'"]').onclick=()=>{attach(key,null);remember();refresh(0);};
    input.onchange=async()=>{
      if (!input.files.length) return;
      delete modal.dataset.workSaved;
      clearTimeout(timer);
      serial++;
      submit.disabled=true;
      form.inert=true;
      recover.disabled=one('#lectureReset').disabled=one('#lectureSample').disabled=true;
      try {
        attach(key,await readImage(input.files[0]));
        remember();
        refresh(0);
      } catch(error) {
        refresh(0);
        workNote.textContent=error.message;workNote.classList.add('invalid');
      } finally {
        form.inert=false;
        recover.disabled=one('#lectureReset').disabled=one('#lectureSample').disabled=false;
      }
    };
  }
  form.oninput=event=>{if (event.target.type!=='file'){remember();refresh()}};
  form.onsubmit=event=>event.preventDefault();
  if(practice){
    one('#lectureHeading').textContent='听见海岸 · 第二期';
    const place=document.createElement('label');
    place.className='practice-order';
    place.innerHTML='<input type="checkbox" id="practiceFirst"> 将时间地点提前到导语前';
    const first=place.firstElementChild;
    first.checked=design.scheduleFirst;
    const initial=design;
    first.onchange=()=>{
      design=first.checked?{...initial,scheduleFirst:true,order:papersailCore.editions.chapterOrder(initial,true)}:initial;
      one('[data-view="article"]').click();
      refresh(0);
    };
    one('.lecture-pair').after(place);
    one('#lectureSample').textContent='用练习资料';
    one('#lectureSample').className='primary';
    one('#lectureCreate').textContent='生成练习稿';
  }
  one('#lectureSample').onclick=async()=>{
    const before=serial;
    let example;
    if(practice){
      if(view==='previous')one('[data-view="covers"]').click();
      try {
        const response=await fetch('union/isle-1-2.png');
        if(!response.ok)throw Error();
        const photo=await readImage(new File([await response.blob()],'暮色里的白帆.png',{type:'image/png'}));
        if(!modal.open||before!==serial||!empty())return;
        example={topic:'听见海岸',speaker:'阿澜老师',date:'6月22日',time:'18:30—19:30',venue:'风屿岛 · 旧船屋',organizer:'风屿岛自然笔记社',
          intro:'把眼睛闭上。第一声是浪，第二声是绳结碰在桅杆上。第三声很近，你猜它从哪儿来？',
          bio:'阿澜在岛上录了四年的声音。她听得出两班渡船的汽笛，也记得旧船屋木门在下雨前的那一声响。她给自己的录音本起了个名字，叫《闭着眼睛回家》。',
          outline:'隔窗听海｜隔着窗户认一认码头的声音。\n画一行浪声｜短线代表轻轻的水声，圆点记下浪头撞在石头上的那一下。\n交换地图｜猜猜对方把船屋画在了哪里。',photo};
      }catch{status('无法载入本地练习图片，请重新打开练习。',true);return;}
    }else example=lectureSampleFields(design);
    for (const [k,v] of Object.entries(example)) if (typeof v==='string') form.elements.namedItem(k).value=v;
    if(practice)examplePhoto=example.photo;
    attach('Photo',example.photo);
    sampleOnly=true;
    refresh(0);
    form.scrollTop=0;
  };
  one('#lectureReset').onclick=()=>{
    if(!sampleOnly&&!one('#lectureReset').dataset.confirm){
      one('#lectureReset').dataset.confirm='yes';one('#lectureReset').textContent='确认清空';
      return;
    }
    form.reset();
    const first=one('#practiceFirst');
    if(first?.onchange)first.onchange();
    attach('Photo',null);
    attach('Qr',null);
    remember();
    one('#lectureReset').onblur();
    form.scrollTop=0;
    refresh(0);
  };
  one('#lectureReset').onblur=()=>{
    one('#lectureReset').textContent='清空表单';delete one('#lectureReset').dataset.confirm;
  };
  submit.onclick=async()=>{
    if (!article || working || empty()||!photo||submit.disabled) return;
    working=true;
    modal.inert=true;
    try {
      if(practice)article.id='practice-'+uid();
      await openDraft(article);
      if (draft===article&&!storageError) {
        const cleared=await work.save(null);
        modal.close();
        window.paperShelfV3?.edited(draft);
        toast(cleared?'已新建讲座预告，正文和封面可以继续编辑':'已新建讲座预告，暂存资料未能清理');
      } else status('本地保存失败，请先导出当前稿件。',true);
    } finally {working=false;modal.inert=false;}
  };
  async function close(){
    if(working||form.inert)return;
    working=modal.inert=true;
    try{
      if(await work.flush())modal.close();
      else{
        abandon.hidden=false;
        status(empty()?'清除暂存失败，请重试。':'资料未能暂存，请重试或另存资料。',true);
      }
    }finally{working=modal.inert=false}
  }
  one('#lectureCancel').onclick=one('#lectureClose').onclick=close;
  abandon.onclick=()=>{
    if(abandon.dataset.confirm){modal.close();return}
    abandon.dataset.confirm='yes';abandon.textContent='确认放弃并关闭';
    status('未暂存的修改将丢失，已暂存的资料会保留。',true);
  };
  abandon.onblur=()=>{delete abandon.dataset.confirm;abandon.textContent='放弃未存修改'};
  modal.oncancel=event=>{if(!modal.hasAttribute('aria-busy')){event.preventDefault();close()}};
  modal.onclose=()=>{clearTimeout(timer);serial++;modal.remove();};
  function restore(prior){
    for(const control of form.querySelectorAll('[name]')){
      const value=prior.data[control.name];
      if(typeof value==='string')control.value=value;
    }
    for(const section of form.querySelectorAll('details')){
      if([...section.querySelectorAll('input,textarea')].some(input=>input.value))section.open=true;
    }
    attach('Photo',prior.images?.photo);
    attach('Qr',prior.images?.qr);
    if(prior.examplePhoto)examplePhoto=photo;
    one('#lectureJournal').checked=prior.journal;
    const first=one('#practiceFirst');
    if(first&&first.checked!==prior.first){first.checked=prior.first;first.onchange()}
    if(prior.view==='article')one('[data-view=article]').click();
  }
  // A form backup is not a publishable project. Only accept known fields
  // from a matching layout and freshly decoded, embedded photo bytes.
  const format='papersail-lecture-work-1';
  const layout=JSON.stringify([practice,design.layout,design.slots||[]]);
  const file=one('#lectureRecoveryFile');
  backup.onclick=()=>{
    if(empty())return;
    const copy={format,layout,...formState(),images:{photo,qr}};
    downloadText('纸帆-讲座资料.lecture.json',JSON.stringify(copy),'application/json');
    status('请确认文件已下载。可在空白讲座表单中点「恢复资料」。');
  };
  recover.onclick=()=>{if(empty()){file.value='';file.click()}};
  file.onchange=async()=>{
    const selected=file.files[0];
    if(!selected||working||!empty())return;
    working=modal.inert=true;
    clearTimeout(timer);serial++;
    try{
      const prior=JSON.parse(await selected.text());
      if(prior?.format!==format||!prior.data||typeof prior.data!=='object'||Array.isArray(prior.data))
        throw Error('请选择由纸帆另存的讲座资料。');
      if(prior.layout!==layout)throw Error('讲座版式不同，请用原样刊恢复这份资料。');
      const next={};
      for(const key of ['photo','qr'])if(prior.images?.[key]){
        next[key]=await lectureAsset(prior.images[key],key==='photo'?'主讲人照片':'二维码');
      }
      if(!modal.open||!empty())return;
      restore({...prior,images:next});
      remember();refresh(0);
    }catch(error){status(error instanceof SyntaxError?'无法读取文件，请选择纸帆讲座资料。':error.message,true)}
    finally{working=modal.inert=false}
  };
  modal.setAttribute('aria-busy','true');
  recover.disabled=one('#lectureSample').disabled=submit.disabled=form.inert=true;
  modal.showModal();
  try{
    const prior=await work.load();
    if(!modal.open)return;
    if(prior){
      restore(prior);
      priorPhoto=photo;priorQr=qr;
      workNote.textContent='已恢复上次填写的资料';
      modal.dataset.workSaved='true';
    }
  }catch{
    modal.remove();toast('未能读取本机资料，请检查本机存储后重试。');return;
  }
  modal.removeAttribute('aria-busy');
  recover.disabled=one('#lectureSample').disabled=form.inert=false;
  refresh(0);
}
