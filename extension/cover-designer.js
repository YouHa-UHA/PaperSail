// The visible cover remains a regular crop for older readers. Editable layers
// add no new asset references. Source pixels stay in the existing asset library.
window.paperCoverDesigner=(()=>{
  'use strict';
  const sides=['wide','square'];
  const names={wide:'横版',square:'方形'};
  const widths={wide:1880,square:800},height=800;
  const palettes={
    coast:{name:'手记',paper:'#f7f0dd',ink:'#092f3d',accent:'#ef6843',face:'song',ornament:'none',align:'left'},
    bay:{name:'山海',paper:'#144b46',ink:'#fff9ec',accent:'#ff9764',face:'sans',ornament:'hills',align:'left'},
    book:{name:'书页',paper:'#faf1de',ink:'#273e3a',accent:'#b85230',face:'song',ornament:'frame',align:'center'},
    night:{name:'夜航',paper:'#172e4e',ink:'#fff9ec',accent:'#f1c987',face:'song',ornament:'moon',align:'left'},
    flora:{name:'晨光',paper:'#f7ebdf',ink:'#612f29',accent:'#df7146',face:'sans',ornament:'sun',align:'left'}
  };
  const bounds={
    size:[44,184],leading:[105,160],spacing:[0,12],left:[0,100],top:[0,100],width:[45,100],
    zoom:[100,400],focusX:[0,100],focusY:[0,100],shade:[0,95],
    markX:[0,100],markY:[0,100],scale:[30,180]
  };
  const choices={face:['sans','song'],align:['left','center','right'],weight:[400,600,800],
    mode:['side','fit','full','hide'],ornament:['hills','frame','moon','sun','none']};
  const clamp=(n,min=0,max=100)=>Math.min(max,Math.max(min,n));
  const glyphs=new Intl.Segmenter('zh-CN',{granularity:'grapheme'});
  const words=new Intl.Segmenter('zh-CN',{granularity:'word'});
  const colors=['ink','paper','accent'];
  const layerNames={text:'文字',rect:'矩形',ellipse:'椭圆'};
  const maxLayers=24;
  const templateKey='papersail.cover.templates.1';
  const isColor=value=>typeof value==='string'&&/^#[a-f\d]{6}$/i.test(value);
  // Layer order is back to front. titleDepth counts the layers below the
  // original heading. Never put HTML, asset references or per-document IDs here.
  function readLayer(value,side){
    if(!value||typeof value.kind!=='string'||!Object.hasOwn(layerNames,value.kind))return null;
    const {kind,color,hidden,x,y,opacity,width}=value;
    const within=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
    if(!isColor(color)||typeof hidden!=='boolean'||!within(x,0,100)||!within(y,0,100)||
       !within(opacity,1,100)||!within(width,kind==='text'?60:4,widths[side]))return null;
    const layer={kind,color,hidden,x,y,opacity,width};
    if(kind==='text'){
      const {text,size,face,weight,align}=value;
      if(typeof text!=='string'||text.length>240||!within(size,16,220)||
        !choices.face.includes(face)||!choices.weight.includes(weight)||!choices.align.includes(align))return null;
      return {...layer,text,size,face,weight,align};
    }
    const {height:h,radius,stroke}=value;
    if(!within(h,4,height)||!within(radius,0,400)||!within(stroke,0,40))return null;
    return {...layer,height:h,radius,stroke};
  }
  function preset(key,side){
    const {name,...palette}=palettes[key];
    const dark=key==='bay'||key==='night';
    const align=side==='square'&&['bay','coast'].includes(key)?'center':palette.align;
    return {...palette,key,align,weight:key==='book'?600:800,leading:121,spacing:key==='book'?5:1,
      size:side==='wide'?148:105,left:align==='center'?50:0,top:50,width:100,
      markX:side==='square'?85:82,markY:27,scale:100,mode:key==='night'?'full':'side',
      shade:dark?57:68,zoom:100,focusX:50,focusY:50};
  }
  function read(value,side){
    if(value?.v!==1||typeof value.key!=='string'||!Object.hasOwn(palettes,value.key))return null;
    const d=preset(value.key,side);
    for(const [key,limits] of Object.entries(bounds))
      if(Number.isFinite(value[key]))d[key]=clamp(Math.round(value[key]),...limits);
    for(const [key,allowed] of Object.entries(choices))if(allowed.includes(value[key]))d[key]=value[key];
    for(const key of colors)if(isColor(value[key]))d[key]=value[key];
    for(const key of ['title','subtitle']){
      if(typeof value[key]!=='string'||value[key].length>(key==='title'?1024:240))return null;
      d[key]=value[key];
    }
    for(const key of ['series','stamp','period']){
      if(value[key]===undefined)continue;
      if(typeof value[key]!=='string'||value[key].length>90)return null;
      d[key]=value[key];
    }
    if(typeof value.shareTitle==='boolean')d.shareTitle=value.shareTitle;
    if(value.flat===true)d.flat=true;
    if(value.layers!==undefined){
      if(!Array.isArray(value.layers)||value.layers.length>maxLayers||
         !Number.isInteger(value.titleDepth)||value.titleDepth<0||value.titleDepth>value.layers.length)return null;
      d.layers=value.layers.map(item=>readLayer(item,side));
      if(d.layers.some(item=>!item))return null;
      d.titleDepth=value.titleDepth;
    }
    return {...d,v:1,photo:value.photo===true};
  }

  // Templates retain empty type slots. Always start with the whitelisted
  // design, even when a template was imported into local storage elsewhere.
  function templateSide(value,side){
    const clean=read({...value,title:'',subtitle:'',photo:false,
      layers:Array.isArray(value?.layers)&&value.layers.length<=maxLayers
        ?value.layers.map(item=>item.kind==='text'?{...item,text:''}:item):value?.layers},side);
    if(!clean)throw Error('封面模板数据不完整。');
    const {title,subtitle,photo,zoom,focusX,focusY,series,stamp,period,shareTitle,flat,...look}=clean;
    if(look.layers)for(const item of look.layers)delete item.text;
    return look;
  }
  function templates(){
    const items=JSON.parse(localStorage.getItem(templateKey)||'[]');
    if(!Array.isArray(items)||items.length>60)throw Error('模板列表无法读取。');
    return items.map(({name,wide,square})=>{
      if(typeof name!=='string'||!name.trim()||name.length>30)throw Error('模板名称无效。');
      return {name,wide:templateSide(wide,'wide'),square:templateSide(square,'square')};
    });
  }
  function withTemplate(design,look){
    const lines=(design.layers||[]).filter(item=>item.kind==='text');
    const layers=(look.layers||[]).map(item=>item.kind==='text'?
      {...item,text:lines.shift()?.text||''}:{...item});
    if(layers.length+lines.length>maxLayers)throw Error('文字层过多，请精简后套用。');
    // Keep unmatched copy intact, along with this issue's image and framing.
    return {...design,...look,layers:layers.concat(lines),titleDepth:look.titleDepth||0};
  }

  // Rendering and export share the same 47:20 and 20:20 pixel grids. Shrink
  // typography before dropping a character. Explicit line breaks stay local.
  function font(d,size,minor=false){
    const family=d.face==='song'?'"Songti SC",STSong,SimSun,Georgia,serif':'"PingFang SC","Microsoft YaHei",sans-serif';
    return (minor?500:d.weight)+' '+size+'px '+family;
  }
  function wrap(ctx,paragraph,measure){
    if(ctx.measureText(paragraph).width<=measure)return [paragraph];
    const rows=[];
    // An issue name separated by a full-width bar gets its own line.
    const tag=paragraph.match(/^.{1,12}｜(?=.)/u)?.[0];
    if(tag&&ctx.measureText(tag).width<=measure){rows.push(tag);paragraph=paragraph.slice(tag.length)}
    const parts=[];
    for(const {segment:word} of words.segment(paragraph)){
      if(ctx.measureText(word).width>measure){
        for(const {segment} of glyphs.segment(word))parts.push(segment);
      }else if(parts.length&&/^[，。、！？；：）】》」”’ ]$/u.test(word)&&
          ctx.measureText(parts.at(-1)+word).width<=measure){
        parts[parts.length-1]+=word;
      }else parts.push(word);
    }
    const widths=parts.map(s=>ctx.measureText(s).width);
    let remaining=widths.reduce((a,b)=>a+b,0),row='',width=0;
    for(let i=0;i<parts.length;i++){
      const w=widths[i],minimum=Math.ceil(remaining/measure);
      // Balance the last two lines where that will not create a third.
      if(row&&(width+w>measure||(minimum===2&&remaining-width<=measure&&width>=remaining*.49))){
        rows.push(row);row='';remaining-=width;width=0;
      }
      row+=parts[i];width+=w;
    }
    rows.push(row);
    return rows;
  }
  function lines(ctx,value,measure){
    return value.split(/\r\n?|\n/).flatMap(p=>wrap(ctx,p,measure));
  }
  function textLayout(ctx,d,rect){
    // Titles such as 活动预告｜… can share the small line with their date.
    // Preserve the separator and all words. Manual line breaks always win.
    const raw=d.title.trim(),sub=d.subtitle.trim();
    const tag=sub&&!raw.includes('\n')?raw.match(/^[^｜]{2,10}｜(?=\S)/u)?.[0]||'':'';
    const text=raw.slice(tag.length);
    const w=rect.w*d.width/100;
    let best=null,lo=12,hi=d.size;
    while(lo<=hi){
      const size=Math.floor((hi+lo)/2),note=Math.max(12,Math.min(46,Math.round(size*.42)));
      const mainStep=size*d.leading/100,noteStep=note*1.38;
      const spacing=Math.min(d.spacing,Math.floor(size*.14))+'px';
      ctx.font=font(d,size);ctx.letterSpacing=spacing;
      const main=text?lines(ctx,text,w):[];
      const mainWidth=Math.max(0,...main.map(t=>ctx.measureText(t).width));
      ctx.font=font(d,note,true);ctx.letterSpacing='1px';
      const foot=sub?lines(ctx,tag+sub,w):[];
      const noteWidth=Math.max(0,...foot.map(t=>ctx.measureText(t).width));
      const gap=main.length&&foot.length?Math.min(57,size*.45):0;
      const h=main.length*mainStep+foot.length*noteStep+gap;
      if(h>rect.h||Math.max(mainWidth,noteWidth)>w){
        hi=size-1;continue;
      }
      const tw=Math.max(mainWidth,noteWidth);
      best={main,foot,tag,size,note,mainStep,noteStep,spacing,gap,h,tw,
        x:rect.x+(rect.w-tw)*d.left/100,
        y:rect.y+(rect.h-h)*d.top/100,
        dx:rect.w-tw,dy:rect.h-h};
      lo=size+1;
    }
    if(!best)throw Error('换行过多，封面放不下全文。请调整文字宽度、段距或换行。');
    return best;
  }
  function textLayer(ctx,d,box){
    ctx.save();
    ctx.textBaseline='middle';
    ctx.textAlign=d.align;
    ctx.fillStyle=d.ink;
    const x=box.x+box.tw*({left:0,center:.5,right:1})[d.align];
    let y=box.y;
    function small(){
      ctx.font=font(d,box.note,true);ctx.letterSpacing='1px';ctx.globalAlpha=.92;
      for(const line of box.foot){ctx.fillText(line,x,y+box.noteStep*.5);y+=box.noteStep}
      ctx.globalAlpha=1;
    }
    if(box.tag){small();y+=box.gap}
    ctx.font=font(d,box.size);ctx.letterSpacing=box.spacing;
    for(const line of box.main){ctx.fillText(line,x,y+box.mainStep*.5);y+=box.mainStep}
    if(!box.tag){y+=box.gap;small()}
    ctx.restore();
  }
  function ornament(ctx,d,w,box){
    if(d.ornament==='none')return;
    const x=w*d.markX/100,y=height*d.markY/100,r=height*d.scale/100;
    ctx.save();ctx.translate(x,y);ctx.scale(r,r);
    ctx.fillStyle=ctx.strokeStyle=d.accent;
    const overlap=x>box.x-.11*r&&x<box.x+box.tw+.11*r&&y>box.y-.11*r&&y<box.y+box.h+.11*r;
    if(overlap)ctx.globalAlpha=.22;
    const circle=(radius,fill=true)=>{
      ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);fill?ctx.fill():ctx.stroke();
    };
    if(d.ornament==='hills'){
      circle(.101);
      ctx.fillStyle=d.ink;
      for(let n=0;n<3;n++){
        ctx.globalAlpha=.065+n*.027;ctx.beginPath();
        ctx.moveTo(-2.5,1.3);ctx.lineTo(-2.5,.41+n*.12);
        ctx.bezierCurveTo(-1.1,.85-n*.09,-.65,.03+n*.24,.16,.31+n*.16);
        ctx.bezierCurveTo(.82,.61,1.2,.08,2.5,.24);ctx.lineTo(2.5,1.3);ctx.fill();
      }
    }else if(d.ornament==='moon'){
      ctx.globalAlpha=overlap ? .2 : .92;circle(.095);
      ctx.globalAlpha=.75;ctx.lineWidth=.002;circle(.113,false);
      for(let n=0;n<28;n++){
        const a=n*2.4,b=.23+.012*n,s=n%3===0?.009:.004;
        ctx.save();ctx.translate(Math.cos(a)*b,Math.sin(a)*b);ctx.rotate(Math.PI/4);
        ctx.fillRect(-s,-s,2*s,2*s);ctx.restore();
      }
    }else if(d.ornament==='sun'){
      ctx.lineWidth=.015;
      for(let i=0;i<15;i++){
        ctx.globalAlpha=(overlap ? .25 : 1)*(.18+.025*i);
        ctx.beginPath();ctx.arc(0,0,.54-i*.031,.13*Math.PI,1.72*Math.PI);ctx.stroke();
      }
    }else{
      ctx.lineWidth=.0025;ctx.strokeRect(-.173,-.173,.346,.346);
      ctx.globalAlpha=.12;ctx.fillRect(-.141,-.141,.346,.346);
      ctx.globalAlpha=.72;circle(.04);
    }
    ctx.restore();
  }
  function photoLayer(ctx,d,img,rect){
    const {x,y,w,h}=rect;
    // The bundled issue's right-hand and lower plates are the untouched
    // artwork. Use only those bounds, even when the user later zooms out.
    const sx=img.plate==='wide'?808:0,sy=img.plate==='square'?133:0;
    const iw=img.naturalWidth-sx,ih=img.naturalHeight-sy;
    const scale=Math.max(w/iw,h/ih)*d.zoom/100;
    const dx=iw*scale-w,dy=ih*scale-h;
    ctx.save();
    ctx.beginPath();ctx.roundRect(x,y,w,h,rect.inset?15:0);ctx.clip();
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(img,sx,sy,iw,ih,x-dx*d.focusX/100,y-dy*d.focusY/100,w+dx,h+dy);
    if(d.mode==='full'){
      const overlay=ctx.createLinearGradient(0,0,w,0);
      overlay.addColorStop(0,d.paper);overlay.addColorStop(1,d.paper+'b0');
      ctx.globalAlpha=d.shade/100;ctx.fillStyle=overlay;ctx.fillRect(x,y,w,h);
    }
    ctx.restore();
    return {x,y,w,h,dx,dy};
  }
  function journal(ctx,d,square){
    const note=(text,x,y,w,size,color,face)=>{
      if(!text)return;
      ctx.font='600 '+size+'px '+face;
      ctx.letterSpacing='0px';
      const fitted=Math.min(size,Math.floor(w*size/ctx.measureText(text).width));
      if(fitted<20) throw Error('栏目或日期太长，请换一行短些的封面信息。');
      ctx.font='600 '+fitted+'px '+face;
      ctx.fillStyle=color;
      ctx.fillText(text,x,y);
    };
    if(square)return;
    ctx.save();
    try{
      ctx.fillStyle=d.paper;
      ctx.fill(new Path2D('M0 0H931Q755 246 892 425Q1014 616 845 800H0Z'));
      ctx.textBaseline='middle';
      ctx.fillStyle=d.accent;
      ctx.fillRect(94,97,78,9);
      note(d.series,96,163,700,34,d.ink,'sans-serif');
      if(d.stamp||d.period){
        ctx.fillStyle=d.ink+'80';ctx.fillRect(96,575,631,3);
        note(d.stamp,91,662,245,70,d.accent,'Georgia,serif');
        note(d.period,361,664,385,46,d.ink,'sans-serif');
      }
    }finally{ctx.restore()}
  }
  function paintLayer(ctx,item,w){
    if(item.hidden)return null;
    let tw=item.width,h=item.height,box;
    if(item.kind==='text'){
      if(!item.text.trim())return null;
      const style={...item,title:item.text,subtitle:'',width:100,leading:117,spacing:0,
        ink:item.color,left:0,top:0};
      box=textLayout(ctx,style,{x:0,y:0,w:tw,h:height});
      tw=box.tw;h=box.h;
    }
    const dx=w-tw,dy=height-h,x=dx*item.x/100,y=dy*item.y/100;
    ctx.save();
    ctx.globalAlpha=item.opacity/100;
    if(box){
      textLayer(ctx,{...item,ink:item.color},{...box,x,y});
    }else{
      const line=Math.min(item.stroke,tw/2,h/2),half=line/2;
      ctx.beginPath();
      if(item.kind==='ellipse')ctx.ellipse(x+tw/2,y+h/2,(tw-line)/2,(h-line)/2,0,0,Math.PI*2);
      else ctx.roundRect(x+half,y+half,tw-line,h-line,item.radius);
      ctx.fillStyle=ctx.strokeStyle=item.color;
      if(line){ctx.lineWidth=line;ctx.stroke()}else ctx.fill();
    }
    ctx.restore();
    return {x,y,tw,h,dx,dy,size:box?.size};
  }
  function draw(canvas,side,d,img){
    const w=widths[side],h=height,square=side==='square';
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle=d.paper;ctx.fillRect(0,0,w,h);
    const split=img&&['side','fit'].includes(d.mode);
    let area=split?(square?{x:0,y:0,w,h:336}:{x:1172,y:0,w:w-1172,h}):{x:0,y:0,w,h};
    const coast=split&&d.key==='coast'&&d.mode==='side';
    if(coast)area=square?{x:0,y:186,w,h:614}:{x:808,y:0,w:1072,h};
    // A portrait in a square cover must not be cropped to the panoramic
    // strip reserved for a landscape picture. Offer complete framing too.
    if(split&&(d.mode==='fit'||(!img.plate&&img.naturalWidth/img.naturalHeight<(square?1.35:.84)))){
      const zone=square?{x:52,y:38,w:696,h:318}:{x:1118,y:56,w:690,h:688};
      const factor=Math.min(zone.w/img.naturalWidth,zone.h/img.naturalHeight);
      const iw=img.naturalWidth*factor,ih=img.naturalHeight*factor;
      area={x:zone.x+(zone.w-iw)/2,y:zone.y+(zone.h-ih)/2,w:iw,h:ih,inset:true};
    }
    const margin=square?58:95;
    const journalLayout=coast&&!area.inset;
    const rect=journalLayout?(square?
      {x:36,y:10,w:728,h:173}:
      {x:94,y:d.series?215:133,w:705,h:(d.stamp||d.period?552:730)-(d.series?215:133)}):
      {x:margin,y:split&&square?(area.inset?398:370):68,w:(split&&!square?area.x:w)-2*margin,
        h:split&&square?(area.inset?350:380):h-136};
    const box=textLayout(ctx,d,rect);
    let photo;
    if(img&&d.mode==='full')photo=photoLayer(ctx,d,img,area);
    if(!journalLayout)ornament(ctx,d,w,box);
    if(split)photo=photoLayer(ctx,d,img,area);
    if(journalLayout)journal(ctx,d,square);
    if(journalLayout)ornament(ctx,d,w,box);
    const layers=[],items=d.layers||[];
    for(let i=0;i<=items.length;i++){
      if(i===(d.titleDepth||0))textLayer(ctx,d,box);
      if(i<items.length)layers.push(paintLayer(ctx,items[i],w));
    }
    return {box,photo,layers};
  }

  // Compare like anchors first (centres and edges), then allow adjacent edges.
  // Distances are measured in export pixels with a fixed visual tolerance.
  function snapAxis(start,length,extent,peers,tolerance){
    const room=extent-length;
    let position=clamp(start,0,room),guide=null,dist=tolerance;
    function test(anchor,ref){
      const candidate=ref-anchor;
      if(candidate<0||candidate>room||Math.abs(candidate-start)>=dist)return;
      dist=Math.abs(candidate-start);position=candidate;guide=ref;
    }
    test(length/2,extent/2);
    test(0,0);test(length,extent);
    for(const [origin,size] of peers){
      test(length/2,origin+size/2);
      test(0,origin);test(length,origin+size);
      test(0,origin+size);test(length,origin);
    }
    return {position,guide};
  }

  // Try the margins and the gaps beside the heading before covering any
  // lettering. This only affects a new layer, never a user-adjusted layout.
  function placeLayer(item,info,side){
    if(!info)return;
    const extent=widths[side],w=item.kind==='text'?item.size*3:item.width,h=item.height||item.size*1.17;
    const {box,photo,layers}=info,margin=side==='square'?58:95;
    const overlap=(a,b,c,d)=>Math.max(0,Math.min(a+b,c+d)-Math.max(a,c));
    const candidatesX=[margin,extent-w-margin,(extent-w)/2,box.x+box.tw+24,box.x-w-24];
    const candidatesY=[84,(box.y-h)/2,height-h-84,(box.y+box.h+height-h)/2,(height-h)/2];
    for(const layer of layers)if(layer)candidatesY.push(layer.y+layer.h+18,layer.y-h-18);
    let best=Infinity;
    for(const left of candidatesX)for(const top of candidatesY){
      const x=clamp(left,12,extent-w-12),y=clamp(top,6,height-h-6);
      const penalty=r=>r?overlap(x,w,r.x-10,r.tw+20)*overlap(y,h,r.y-10,r.h+20):0;
      const score=penalty(box)*100+layers.reduce((sum,r)=>sum+penalty(r)*20,0)+
        (photo?penalty({...photo,tw:photo.w}):0);
      if(score>=best)continue;
      best=score;item.x=x*100/(extent-w);item.y=y*100/(height-h);
      if(!score)return;
    }
  }

  const panels={photo:'图片',text:'文字',art:'配色',layers:'图层',templates:'模板'};
  function layerForm(){
    const slide=(key,label,min,max,unit=' px')=>`<label class="cd-range">${label}<input type="range" data-layer-field="${key}" min="${min}" max="${max}"><output data-layer-output="${key}" data-unit="${unit}"></output></label>`;
    const select=(key,label,items)=>`<label class="cd-select">${label}<select class="input" data-layer-field="${key}">${Object.entries(items).map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select></label>`;
    return `<div class="cd-add">
        ${Object.entries(layerNames).map(([k,n])=>`<button class="outline" data-add-layer="${k}">${icon('Plus')}${n}</button>`).join('')}
      </div>
      <div id="cdLayers" aria-label="从上到下的图层"></div>
      <p class="cd-hint" id="cdLayerHint">添加文字或图形，可在画布上拖动对齐。</p>
      <section id="cdLayerOptions">
        <div class="cd-layer-actions">
          ${[['up','上移一层','ArrowUp'],['down','下移一层','ArrowDown'],['duplicate','复制图层','Copy'],['delete','删除图层','Trash2']].map(([k,t,i])=>`<button data-layer-action="${k}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')}
          <button data-layer-action="other" class="flat"></button>
        </div>
        <div id="cdLayerText">
          <textarea aria-label="图层文字" rows="2" data-layer-field="text" maxlength="240" placeholder="输入文字，可自行换行" spellcheck="false"></textarea>
          <div class="cd-pair">${select('face','字体',{sans:'黑体',song:'宋体'})}${select('weight','字重',{400:'常规',600:'中粗',800:'加粗'})}${select('align','对齐',{left:'左',center:'居中',right:'右'})}</div>
          ${slide('size','最大字号',16,220)}
        </div>
        <div id="cdLayerShape">
          ${select('kind','形状',{rect:'矩形',ellipse:'椭圆'})}
          ${slide('height','高度',4,800)}
          ${slide('radius','圆角',0,400)}
          ${slide('stroke','描边',0,40)}
        </div>
        ${slide('width','宽度',4,1880)}
        <label class="cd-color">颜色<span id="cdLayerHex"></span><input type="color" data-layer-field="color"></label>
        ${slide('opacity','不透明度',1,100,'%')}
        <hr>
        ${slide('x','左右位置',0,100,'%')}${slide('y','上下位置',0,100,'%')}
        <div class="cd-add"><button class="outline" data-center="x">水平居中</button><button class="outline" data-center="y">垂直居中</button></div>
      </section>`;
  }
  function form(){
    const slider=(key,label,unit='')=>{
      const limits=' min="'+bounds[key][0]+'" max="'+bounds[key][1]+'" step="1"';
      return `<div class="cd-range"><label for="cd-${key}">${label}</label>
        <input id="cd-${key}" type="range" data-field="${key}"${limits}>
        <label class="cd-value"><input type="number" data-precision="${key}" aria-label="${label}数值"${limits}>${unit}</label></div>`;
    };
    const select=(key,label,items)=>`<label class="cd-select">${label}<select class="input" data-field="${key}">${Object.entries(items).map(([k,name])=>`<option value="${k}">${name}</option>`).join('')}</select></label>`;
    return `<header>
      <div class="brand"><img src="assets/128.png" alt="">纸帆</div>
      <button data-close class="flat" title="暂存未应用的封面，返回编辑">${icon('ArrowLeft')}返回编辑</button>
      <div class="header-divider"></div>
      <h2 id="cd-title">封面设计</h2><span class="cd-article"></span><div class="push"></div>
      <div class="cd-working" role="status"></div><button id="cdRetry" class="flat" hidden>重试</button>
      <button id="cdUndo" title="撤销本次调整" aria-label="撤销本次调整">${icon('Undo2')}</button>
      <button id="cdRedo" title="重做调整" aria-label="重做调整">${icon('Redo2')}</button>
      <button id="cdSave" class="primary" disabled>应用封面</button>
    </header>
    <div class="cd-main">
      <section class="cd-preview" aria-label="封面预览">
        <div class="cd-tools" role="group" aria-label="设计工具">
          <button data-tool="select" title="在封面上选择和移动对象"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 2l16 11-7 1 4 7-4 1-3-7-5 5z"/></svg>选择</button>
          <button data-tool="text" title="在当前封面添加文字层">${icon('Heading')}文字</button>
          <button data-tool="photo" title="从本稿或本机选择图片">${icon('Image')}图片</button>
          <button data-tool="shape" title="在当前封面添加矩形，可改为椭圆"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/></svg>形状</button>
          <div class="header-divider"></div>
          <button data-tool="align" title="设置封面标题对齐">${icon('AlignLeft')}对齐</button>
          <div class="push"></div>
          <select aria-label="画布缩放" id="cdView"><option value="both">适合窗口</option><option value="single">放大当前</option></select>
        </div>
        <div class="cd-stage">
          <div class="cd-boards">
            ${sides.map(side=>`<section class="cd-sheet" data-sheet="${side}">
              <button data-side="${side}" aria-label="调整${names[side]}">${names[side]}<span>${side==='wide'?'2.35∶1':'1∶1'}</span><small>${widths[side]} × 800</small></button>
              <div class="cd-frame"><canvas data-preview="${side}" width="${widths[side]}" height="800" tabindex="0" aria-label="${names[side]}封面，可用方向键调整当前图层"></canvas><i></i><i></i><i></i><i></i></div>
            </section>`).join('')}
            <div class="cd-outline" hidden aria-hidden="true"></div>
            <div class="cd-guide" data-guide="x" hidden aria-hidden="true"></div>
            <div class="cd-guide" data-guide="y" hidden aria-hidden="true"></div>
          </div>
        </div>
        <div class="cd-readout" role="status"></div>
        <section class="cd-film" aria-label="本稿图片栏">
          <button id="cdTray" aria-expanded="true" aria-controls="cdRoll">本稿图片${icon('ChevronDown')}</button>
          <div id="cdRoll"><div class="cd-sources" aria-label="稿件图片"></div>
            <button class="outline" id="cdMore">查看更多</button>
            <button class="outline" id="cdImport">${icon('Plus')}添加图片</button>
            <input type="file" id="cdFile" accept="image/png,image/jpeg,image/webp" hidden>
          </div>
          <button class="flat" id="cdDiscard" hidden>放弃本次修改</button>
        </section>
      </section>
      <section class="cd-panel">
        <div class="cd-tabs">${Object.entries(panels).map(([k,t])=>`<button data-tab="${k}">${t}</button>`).join('')}</div>
        <div class="cd-scroll">
          <h3 id="cdScope"></h3><p id="cdScopeNote" class="cd-hint"></p>
          <section data-section="photo">
            <div id="cdPhotoAdjust">
              <div id="cdPhotoPosition">
                ${slider('zoom','缩放','%')}${slider('focusX','水平位置','%')}${slider('focusY','垂直位置','%')}
                <div id="cdShade">${slider('shade','蒙版浓度','%')}</div>
                <button class="outline" id="cdCenter">${icon('RotateCcw')}重置取景</button>
              </div>
              ${select('mode','构图方式',{side:'图文分区',fit:'完整入框',full:'图片铺满',hide:'暂时隐藏'})}
            </div>
            <button class="outline" id="cdPick">${icon('ImagePlus')}选择图片</button>
            <div class="cd-line"><label class="cd-tick"><input type="checkbox" id="cdBoth">两版用同一张图</label>
              <button class="flat" id="cdRemove">移除图片</button></div>
          </section>
          <section id="cdTitleControls">
            <div class="cd-line"><label for="cdHeading">封面标题</label><button class="flat" id="cdOriginal">使用文章原题</button></div>
            <p class="cd-hint" id="cdFlat" hidden>图片上的印字无法修改，可另加一层标题。</p>
            <label class="cd-tick"><input type="checkbox" id="cdSync">两版共用标题</label>
            <textarea id="cdHeading" rows="2" data-field="title" placeholder="封面标题，可自行换行" spellcheck="false"></textarea>
            <p class="cd-hint">不会修改文章标题。两版可分别换行。</p>
          </section>
          <section data-section="text">
            <label class="cd-label">副标题<input class="input" data-field="subtitle" type="text" placeholder="可选，例如栏目、日期、作者"></label>
            <div id="cdSeries">
              <label class="cd-label">栏目<input class="input" data-field="series" type="text" placeholder="可选"></label>
              <div class="cd-pair"><label class="cd-label">日期<input class="input" data-field="stamp" type="text"></label>
                <label class="cd-label">时段<input class="input" data-field="period" type="text"></label></div>
            </div>
            <hr>
            <div class="cd-pair">${select('face','字体',{sans:'系统黑体',song:'宋体'})}
              ${select('weight','字重',{400:'常规',600:'中粗',800:'加粗'})}</div>
            <div class="cd-align" role="group" aria-label="标题对齐">
              ${['left','center','right'].map((k,i)=>`<button data-align="${k}" aria-label="${['左对齐','居中','右对齐'][i]}">${icon(['AlignLeft','AlignCenter','AlignRight'][i])}</button>`).join('')}
            </div>
            ${slider('size','最大字号',' px')}${slider('leading','行高','%')}${slider('spacing','字距',' px')}
            <hr>
            ${slider('width','文字宽度','%')}${slider('left','左右位置','%')}${slider('top','上下位置','%')}
          </section>
          <section data-section="art">
            <h3>配色</h3>
            ${colors.map((k,i)=>`<label class="cd-color">${['文字','背景','装饰'][i]}<span data-value="${k}"></span><input type="color" data-field="${k}"></label>`).join('')}
            <hr>
            ${select('ornament','装饰图层',{hills:'远山落日',frame:'叠纸',moon:'星月',sun:'光晕',none:'无装饰'})}
            <div id="cdDecor">${slider('scale','大小','%')}${slider('markX','左右位置','%')}${slider('markY','上下位置','%')}</div>
            <button class="outline" id="cdCopy">${icon('Copy')}同步配色与装饰到另一版</button>
          </section>
          <section data-section="layers">${layerForm()}</section>
          <section data-section="templates">
            <div id="cdSamples">
              <h3>内置样式</h3>
              <div class="cd-presets">
                ${Object.entries(palettes).map(([key,p])=>`<button data-preset="${key}" title="套用${p.name}配色及排版，保留文字和原图"><span style="background:linear-gradient(120deg,${p.paper} 48%,${p.accent} 49%)"></span>${p.name}</button>`).join('')}
              </div>
              <label class="cd-style-scope"><input type="checkbox" id="cdStyleBoth" checked>两版同款</label>
            </div>
            <hr>
            <h3>我的封面模板</h3>
            <div class="cd-pair"><input class="input" id="cdTemplateName" maxlength="30" placeholder="模板名称" aria-label="模板名称"><button class="primary" id="cdStore">保存</button></div>
            <p class="cd-hint">两版一起保存在本机。只存排版、图形与空文字框，照片和文案留在原稿。</p>
            <p id="cdTemplateStatus" role="status"></p>
            <div id="cdTemplates"></div>
          </section>
        </div>
        <footer>
          <div class="cd-apply">应用到${sides.map(side=>`<label><input type="checkbox" data-apply="${side}">${names[side]}</label>`).join('')}</div>
          <span class="cd-note" role="status"></span>
        </footer>
      </section>
    </div>`;
  }
  const flattened=value=>value.replace(/[\r\n]/g,'');
  // Line breaks belong to the layout, not the copy. Preserve the other side's
  // break positions (by grapheme, not UTF-16 offsets) when the title changes.
  const breaksOf=title=>title.split('\n').slice(0,-1).map(line=>Array.from(glyphs.segment(line)).length);
  function sharedText(value,breaks){
    const text=flattened(value);
    if(!breaks.length)return text;
    const chars=Array.from(glyphs.segment(text),x=>x.segment);
    let offset=0;
    for(const count of breaks){
      offset+=count;
      if(offset>=chars.length)break;
      chars.splice(offset++,0,'\n');
    }
    return chars.join('');
  }
  function initialState(doc){
    const portrait=doc.blocks.find(b=>b.role==='portrait')?.asset;
    const details=doc.edition&&typeof lectureCoverEditor!=='undefined'?lectureCoverEditor.details(doc):null;
    const topic=doc.covers.wide?.lectureTopic||doc.covers.square?.lectureTopic;
    const title=(topic&&doc.title.trim().endsWith(topic)?topic:doc.title.trim())||details?.topic||'';
    const subtitle=[!title.includes(details?.speaker)?details?.speaker:'',details?.date,details?.time].filter(Boolean).join('  ·  ');
    return Object.fromEntries(sides.map(side=>{
      const c=doc.covers[side],d=read(c?.design,side);
      if(d)return [side,{design:d,source:d.photo?c.asset:null,flat:!!d.flat}];
      // Only this bundled pair has known artwork and editable source text.
      // Never infer a heading from a user's flattened image.
      if(c&&!c.dataUrl&&!c.design&&!c.settings&&doc.assets[c.asset]?.dataUrl===window.sampleArticle.assets[side].dataUrl){
        const wide=side==='wide';
        const design={v:1,...preset('coast',side),title:'海岸观察课',photo:true,
          ...(wide?{subtitle:'一场从潮线开始的漫步',series:'岛 屿 手 记     /     FIELD NOTES    01',stamp:'05.18',period:'14:00 — 15:30'}:
            {subtitle:'',size:106,focusY:12})};
        return [side,{design,source:c.asset}];
      }
      if(c?.asset){
        const settings=c.settings||{};
        const design={v:1,...preset('night',side),title:'',subtitle:'',photo:true,flat:true,
          paper:'#fffdf7',ink:'#0c3734',ornament:'none',shade:0,zoom:clamp(Math.round((settings.zoom||1)*100),100,400)};
        return [side,{design,source:c.asset,flat:true}];
      }
      const source=portrait||null;
      const design={v:1,...preset('bay',side),title,subtitle,photo:!!source};
      return [side,{design,source}];
    }));
  }
  async function loadPhoto(pic){
    if(!pic)throw Error('找不到封面原图，请重新选择。');
    const {assets}=await withOriginals({assets:{photo:pic}});
    if(!imageURL.test(assets.photo.dataUrl))throw Error('无法读取原图，请选择本机图片。');
    const img=new Image();
    img.src=assets.photo.dataUrl;
    img.plate=sides.find(k=>window.sampleArticle.assets[k].dataUrl===img.src);
    try{await img.decode()}catch{throw Error('图片解码失败，请重新选择。')}
    return img;
  }

  // A new blank article must never silently inherit another session's photo.
  // Ask before reconnecting a recovered design to a fresh, unsaved document.
  function offerResume(copy,source,work,start){
    const panel=document.createElement('dialog');
    panel.id='cdResume';
    panel.setAttribute('aria-labelledby','cdResumeTitle');
    panel.innerHTML='<h2 id="cdResumeTitle">继续上次的封面设计？</h2><p></p><small role="status"></small>'+
      '<footer><button class="flat" id="cdForget">放弃上次设计</button><div class="push"></div>'+
      '<button id="cdResumeCancel">返回编辑</button><button class="primary" id="cdResumeUse">继续设计</button></footer>';
    panel.querySelector('p').textContent=(source.title?'这篇示例':'上次的空白稿')+'有未应用的封面。继续后可查看两版设计，点「应用封面」才会写入稿件。';
    const title=copy.state[copy.side]?.design?.title?.trim();
    const info=panel.querySelector('small');
    if(title)info.textContent=title;
    const forget=panel.querySelector('#cdForget');
    forget.onclick=async()=>{
      if(!forget.dataset.confirm){forget.dataset.confirm='yes';forget.textContent='确认放弃';return;}
      panel.inert=true;
      const ok=await work.save(null);
      panel.inert=false;
      if(!ok){info.textContent='未能清除暂存，请重试。';return;}
      panel.close('forget');
    };
    forget.onblur=()=>{delete forget.dataset.confirm;forget.textContent='放弃上次设计'};
    panel.querySelector('#cdResumeCancel').onclick=()=>panel.close();
    panel.querySelector('#cdResumeUse').onclick=()=>panel.close('resume');
    panel.oncancel=event=>{if(panel.inert)event.preventDefault()};
    // close() queues the close event. A fast work-copy read could otherwise
    // see this old panel and abandon the new designer as a duplicate.
    const serial=editSerial;
    panel.onclose=()=>{
      panel.remove();
      if(draft!==source||editSerial!==serial||shelf.visible())return;
      if(panel.returnValue==='resume')open(start,copy.owner);
      else if(panel.returnValue==='forget')open(start);
    };
    document.body.append(panel);panel.showModal();panel.querySelector('#cdResumeUse').focus();
  }
  async function open(start,resumeOwner){
    if($('coverDesigner')||!draft||shelf.visible()||!await flushForSwitch()||$('coverDesigner')||!draft||shelf.visible())return;
    const source=draft,serial=editSerial,caret=papersailWriting.bookmark(),scroll=$('scroll').scrollTop;
    const win=document.createElement('dialog');
    win.id='coverDesigner';
    win.setAttribute('aria-labelledby','cd-title');
    win.innerHTML=form();
    const one=q=>win.querySelector(q),all=q=>Array.from(win.querySelectorAll(q));
    const applyButton=one('#cdSave'),note=one('.cd-note');
    const apply=k=>one('[data-apply="'+k+'"]');
    const canvas=k=>one('[data-preview="'+k+'"]');
    const alive=()=>win.open&&draft===source&&editSerial===serial&&!dirty&&!switching&&!shelf.visible();
    one('.cd-article').textContent=source.title||'未命名推文';
    const discard=one('#cdDiscard'),copyNote=one('.cd-working'),retry=one('#cdRetry');
    const scope=source.revision?false:!hasMaterial(source)?'blank':
      JSON.stringify(['sample',source.title,source.blocks.length,source.blocks[0]?.text]);
    const work=paperWorkingCopy(['cover',source.id],mode=>{
      if(mode==='saved')win.dataset.workSaved='true';
      else delete win.dataset.workSaved;
      copyNote.textContent={saving:'暂存中…',saved:'已暂存，未应用',failed:'暂存失败',empty:''}[mode];
      if(mode==='saved'&&scope)copyNote.textContent='已暂存，下次可继续';
      retry.hidden=mode!=='failed';copyNote.classList.toggle('cd-error',!retry.hidden);
      discard.hidden=mode==='empty';
    },()=>scope);
    retry.onclick=work.retry;
    let copy;
    try{copy=await work.load()}catch{return toast('无法读取本机封面工作副本，请检查本机存储后重试')}
    if(draft!==source||editSerial!==serial||shelf.visible()||$('cdResume'))return;
    const adopting=copy?.owner&&copy.owner!==source.id;
    if(adopting&&copy.owner!==resumeOwner)return offerResume(copy,source,work,start);
    const assets=new Map(Object.entries(source.assets));
    let state=copy?.state||initialState(source);
    if(copy){
      for(const [id,item] of Object.entries(copy.images||{})){
        // Built-in examples can issue fresh asset ids each time they open.
        const match=adopting&&[...assets].find(([,a])=>a.dataUrl===item.dataUrl);
        if(match){
          for(const entry of [...Object.values(state),...Object.values(copy.baseline||{})]){
            if(entry.source===id)entry.source=match[0];
          }
        }else if(!assets.has(id))assets.set(id,item);
      }
      copyNote.textContent=copy.pending?'已恢复待应用的'+names[copy.pending]+'封面':'已恢复未应用的封面';
      discard.hidden=false;win.dataset.workSaved='true';
    }
    // A past crop stores the original-image focal point. Translate that point
    // to the designer's available travel distance once, at the import boundary.
    for(const k of sides){
      const entry=state[k],id=entry.source;
      if(!id||!assets.has(id))continue;
      const item=assets.get(id);
      const settings=source.covers[k]?.settings;
      if(copy||!entry.flat||!settings)continue;
      try{
        const img=await loadPhoto(item),d=entry.design;
        const scale=Math.max(widths[k]/img.naturalWidth,height/img.naturalHeight)*d.zoom/100;
        for(const [axis,pixels,span,field] of [['x',img.naturalWidth,widths[k],'focusX'],['y',img.naturalHeight,height,'focusY']]){
          const room=pixels*scale-span;
          if(room>.01&&Number.isFinite(settings[axis]))d[field]=Math.round(clamp(100*(settings[axis]*pixels*scale-span/2)/room));
        }
      }catch{/* Keep the designer open so a missing image can be replaced. */}
    }
    if($('coverDesigner')||draft!==source||editSerial!==serial||shelf.visible())return;
    let side=sides.includes(start)?start:copy?.side||'wide';
    let tab=state[side].source?'photo':'text';
    const sideState=()=>state[side],active=()=>sideState().design;
    const selectedLayer=()=>active().layers?.[sideState().selection];
    const other=()=>side==='wide'?'square':'wide';
    const linked=one('#cdSync'),samePhoto=one('#cdBoth');
    const linkable=()=>sides.every(k=>!state[k].flat||state[k].design.title.trim());
    linked.checked=copy?.linked??(linkable()&&flattened(state.wide.design.title)===flattened(state.square.design.title)&&sides.every(k=>state[k].design.shareTitle!==false));
    samePhoto.checked=copy?.both??(!state.wide.source&&!state.square.source);
    const images=new Map(),past=[],future=[];
    let token=0,frame=0,boxes={},issues={},busy=false,drag=null,limit=12,editKey='',lastEdit=0,ready=false;
    const sameStyle=one('#cdStyleBoth');
    sameStyle.checked=copy?.style??(state.wide.design.key===state.square.design.key);
    const image=id=>{
      if(!images.has(id))images.set(id,loadPhoto(assets.get(id)));
      return images.get(id);
    };
    const baseline=copy?.baseline||structuredClone(state),explicit=new Set(copy?.explicit||[]);
    const coverIdentity=(k,doc=source)=>{
      const cover=doc.covers[k];
      return cover?JSON.stringify([cover.asset,cover.settings,cover.design]):'';
    };
    const origins=(!adopting&&copy?.origins)||Object.fromEntries(sides.map(k=>[k,coverIdentity(k)]));
    const replaced=sides.filter(k=>origins[k]!==coverIdentity(k));
    for(const k of replaced)explicit.add(k);
    const modified=k=>state[k].source!==baseline[k].source||
      JSON.stringify(state[k].design)!==JSON.stringify(baseline[k].design);
    const pendingSide=()=>sides.find(k=>!apply(k).checked&&(modified(k)||replaced.includes(k)));
    const pictureIds=doc=>[...new Set(sides.map(k=>state[k].source)
      .filter(id=>id&&assets.has(id)&&(!doc||assets.get(id)!==doc.assets[id])))];
    const photos=ids=>Object.fromEntries(ids.map(id=>[id,assets.get(id)]));
    const workingData=()=>({state,side,baseline,origins,explicit:[...explicit],linked:linked.checked,
      both:samePhoto.checked,style:sameStyle.checked,apply:sides.filter(k=>apply(k).checked)});
    let savedImages=null;
    function remember(){
      if(!win.open)return;
      for(const k of sides){
        if(explicit.has(k)||!source.covers[k]||read(source.covers[k]?.design,k))continue;
        // Preserve a finished bitmap on the other side, down to the original
        // bytes. Opt into replacement only after actually editing this side.
        apply(k).checked=modified(k);
      }
      const ids=pictureIds(scope?null:source);
      const key=JSON.stringify(ids);
      const additions=key===savedImages?undefined:photos(ids);
      savedImages=key;
      work.save(workingData(),additions);
    }
    function history(key){
      const now=Date.now();
      if(!key||key!==editKey||now-lastEdit>600){
        past.push({state:structuredClone(state),linked:linked.checked,both:samePhoto.checked});
        if(past.length>45)past.shift();
      }
      editKey=key;lastEdit=now;future.length=0;
      syncButtons();
    }
    function syncButtons(){
      one('#cdUndo').disabled=!past.length;
      one('#cdRedo').disabled=!future.length;
    }
    function step(from,to){
      if(!from.length||busy||drag)return;
      const previous=from.pop();
      to.push({state,linked:linked.checked,both:samePhoto.checked});
      state=previous.state;linked.checked=previous.linked;samePhoto.checked=previous.both;
      editKey='';syncButtons();templateNote('');updateFields();queue();
    }
    function status(message,error=false){
      note.textContent=message;note.classList.toggle('cd-error',error);
    }
    function updateSave(){
      const selected=sides.filter(k=>apply(k).checked);
      const error=selected.map(k=>issues[k]).find(Boolean);
      applyButton.disabled=busy||!ready||!selected.length||!!error;
      if(error)return status(error,true);
      if(!alive()){applyButton.disabled=true;return status('稿件已变动，请重新打开封面设计。',true)}
      if(!ready)return status('正在生成预览…');
      if(replaced.length)return status(replaced.map(k=>names[k]).join('、')+'原封面已更新。勾选后会用暂存设计替换它。',true);
      if(!selected.length)return status('编辑后会自动勾选相应封面。');
      if(pendingSide())return status('仅应用'+names[selected[0]]+'，'+names[pendingSide()]+'改动会继续暂存。');
      if(!selected.includes(side))return status('仅应用'+names[selected[0]]+'，当前'+names[side]+'未勾选。');
      const existing=selected.some(k=>source.covers[k]&&!read(source.covers[k].design,k));
      status(existing?'将替换所选原封面，可撤销。':'只更新封面，不改变稿件标题。');
    }
    function readout(){
      const info=boxes[side];
      const outline=one('.cd-outline');
      const layer=tab==='layers'&&selectedLayer(),box=layer&&info?.layers[sideState().selection];
      outline.hidden=!box;
      if(box)Object.assign(outline.style,{
        left:box.x*100/widths[side]+'%',top:box.y*100/height+'%',
        width:box.tw*100/widths[side]+'%',height:box.h*100/height+'%'});
      const message=issues[side]||'';
      const summary=one('.cd-readout');
      summary.classList.toggle('cd-error',!!message);
      if(message||!info){summary.textContent=message;return}
      if(layer){
        summary.textContent=layer.hidden?'图层已隐藏':!box?'请填写图层文字':
          (box.size?'文字 '+box.size+' px':Math.round(box.tw)+' × '+Math.round(box.h))+'  ·  拖动对齐，按住 '+(window.papersail?.windows?'Alt':'⌥ / Alt')+' 暂停吸附';
        return;
      }
      const movable=info.photo&&(info.photo.dx>.1||info.photo.dy>.1);
      const dragName=tab==='photo'&&info.photo?'图片':tab==='art'&&active().ornament!=='none'?'装饰':'文字';
      summary.textContent=tab==='photo'&&info.photo&&!movable?'放大图片后，可拖动取景':
        (active().title?'标题 '+info.box.size+' px  ·  ':'')+'拖动或用方向键移动'+dragName;
    }
    async function render(n){
      await Promise.all(sides.map(async k=>{
        const {design:d,source:id}=state[k],target=canvas(k);
        let err='';
        try{
          const img=id&&d.mode!=='hide'?await image(id):null;
          if(!win.open||n!==token)return;
          if(!read(d,k))throw Error('文字或图层超出范围，请检查封面文字。');
          boxes[k]=draw(target,k,d,img);
          if(!d.title.trim()&&!d.subtitle.trim()&&!img&&!boxes[k].layers.some(Boolean))err='请添加文字、图片或图形。';
        }catch(error){
          if(!win.open||n!==token)return;
          target.getContext('2d').clearRect(0,0,target.width,target.height);
          boxes[k]=null;err=error.message;
        }
        issues[k]=err&&names[k]+' · '+err;
      }));
      if(!win.open||n!==token)return;
      ready=true;readout();updateSave();
      // Keep only the two currently visible large decoded images alive.
      for(const id of images.keys())if(!sides.some(k=>state[k].source===id))images.delete(id);
    }
    function queue(persist=true){
      if(persist&&!drag)remember();
      ready=false;applyButton.disabled=true;
      const n=++token;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>render(n));
    }


    function sourceList(){
      const list=one('.cd-sources');
      if(one('#cdRoll').hidden)return;
      list.replaceChildren();
      let count=0;
      const ids=[...new Set([sideState().source,...assets.keys()])].filter(id=>id&&assets.has(id));
      for(const id of ids.slice(0,limit)){
        const item=assets.get(id);
        const button=document.createElement('button'),img=new Image();
        button.type='button';button.dataset.source=id;
        button.setAttribute('aria-label',item.name);button.title=item.name;
        button.setAttribute('aria-pressed',String(id===sideState().source));
        img.src=assetPreview(item);img.loading='lazy';img.alt='';img.draggable=false;
        button.append(img);list.append(button);count++;
      }
      one('#cdMore').hidden=ids.length<=count;
      list.hidden=!count;
    }
    function highlights(){
      const d=active();
      for(const el of all('[data-precision]'))if(el!==document.activeElement)el.value=d[el.dataset.precision];
      for(const el of all('[data-value]'))el.textContent=d[el.dataset.value].toUpperCase();
      for(const el of all('[data-preset]'))el.setAttribute('aria-pressed',String(el.dataset.preset===d.key));
      for(const el of all('[data-align]'))el.setAttribute('aria-pressed',String(el.dataset.align===d.align));
      one('#cdRemove').hidden=!sideState().source;
      one('#cdPhotoAdjust').hidden=!sideState().source;
      one('#cdPick').hidden=!!sideState().source;
      one('#cdPhotoPosition').hidden=d.mode==='hide';
      one('#cdShade').hidden=d.mode!=='full';
      one('#cdDecor').hidden=d.ornament==='none';
      one('#cdOriginal').disabled=!source.title.trim();
      one('#cdSeries').hidden=side!=='wide'||d.key!=='coast'||d.mode!=='side'||!sideState().source;
      one('#cdFlat').hidden=!sideState().flat;
      linked.parentElement.hidden=!linkable();
      if(!linkable())linked.checked=false;
      one('#cdScope').textContent=names[side]+({text:'文字',art:'配色',photo:'取景',layers:'图层',templates:'模板'}[tab]);
      one('#cdScopeNote').textContent=tab==='templates'&&sameStyle.checked?'将样式应用到两版':
        tab==='photo'&&samePhoto.checked?'两版同时换图，取景仅改'+names[side]:
        tab==='text'&&linked.checked?'标题文字同步，其他设置仅改'+names[side]:'仅调整'+names[side]+'封面';
      for(const el of all('[data-tool=text],[data-tool=shape]'))el.disabled=d.layers?.length>=maxLayers;
    }
    function positions(){
      for(const el of all('input[type=range][data-field]'))el.value=active()[el.dataset.field];
      highlights();
    }
    function updateFields(){
      for(const el of all('[data-field]'))el.value=active()[el.dataset.field]??'';
      for(const el of all('[data-side]'))el.setAttribute('aria-pressed',String(el.dataset.side===side));
      one('.cd-boards').dataset.active=side;
      for(const el of all('[data-sheet]')){
        const selected=el.dataset.sheet===side,frame=el.querySelector('.cd-frame');
        frame.classList.toggle('cd-artboard',selected);
        if(selected)for(const line of all('.cd-outline,.cd-guide'))frame.append(line);
      }
      for(const el of all('[data-tab]'))el.setAttribute('aria-pressed',String(el.dataset.tab===tab));
      for(const el of all('[data-section]'))el.hidden=el.dataset.section!==tab;
      one('#cdTitleControls').hidden=!['text','photo'].includes(tab);
      sourceList();
      if(tab==='layers')layerPanel();
      if(tab==='templates')templateList();
      highlights();readout();
    }

    // null is the heading, an anchor in the stack rather than a duplicate of
    // its text. Selection is editor state only and is included in undo history.
    function stack(d){
      const items=(d.layers||[]).slice();
      items.splice(d.titleDepth||0,0,null);
      return items;
    }
    function setStack(k,items,selection){
      const d=state[k].design;
      d.titleDepth=items.indexOf(null);
      d.layers=items.filter(Boolean);
      state[k].selection=selection?d.layers.indexOf(selection):d.layers.length-1;
    }
    const layerField=k=>one('[data-layer-field="'+k+'"]');
    const action=k=>one('[data-layer-action="'+k+'"]');
    const labelOf=item=>item.kind==='text'?item.text.trim()||'待填写文字':layerNames[item.kind];
    function layerValues(item){
      for(const out of all('[data-layer-output]')){
        const key=out.dataset.layerOutput;
        if(item[key]===undefined)continue;
        out.value=key==='stroke'&&!item.stroke?'填充':Math.round(item[key])+out.dataset.unit;
        layerField(key).value=item[key];
      }
      one('#cdLayerHex').textContent=item.color.toUpperCase();
      layerField('radius').parentElement.hidden=item.kind!=='rect';
      const row=one('#cdLayers [aria-pressed="true"]');
      if(row){
        row.querySelector('span').textContent=labelOf(item);
        const chip=row.querySelector('i');
        chip.dataset.kind=item.kind;
        chip.style.setProperty('--swatch',item.color);
      }
    }
    function layerPanel(){
      const d=active(),layers=d.layers||[],items=stack(d),list=one('#cdLayers');
      if(!selectedLayer())sideState().selection=layers.length-1;
      const layer=selectedLayer(),index=items.indexOf(layer);
      const full=layers.length>=maxLayers;
      for(const el of all('[data-add-layer]'))el.disabled=full;
      one('#cdLayerHint').hidden=!!layer&&!full;
      one('#cdLayerHint').textContent=full?'本版已满 24 层，可移除不用的图层。':'添加文字或图形，可在画布上拖动对齐。';
      one('#cdLayerOptions').hidden=!layer;
      list.innerHTML=items.reverse().map(item=>{
        if(!item)return '<button data-main-heading>标题和副标题'+icon('ChevronRight')+'</button>';
        const i=layers.indexOf(item),hidden=item.hidden;
        return `<div class="cd-layer" data-hidden="${hidden}">
          <button data-layer="${i}" aria-pressed="${item===layer}"><i data-kind="${item.kind}" style="--swatch:${item.color}">${item.kind==='text'?'T':''}</i><span>${escapeHTML(labelOf(item))}</span></button>
          <button data-toggle-layer="${i}" title="${hidden?'显示':'隐藏'}图层" aria-label="${hidden?'显示':'隐藏'}图层">${icon('Eye')}</button></div>`;
      }).join('');
      if(!layer)return;
      const current=list.querySelector('[aria-pressed="true"]');
      if(current.offsetTop<list.scrollTop)list.scrollTop=current.offsetTop;
      else if(current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=current.offsetTop+current.offsetHeight-list.clientHeight;
      action('up').disabled=index===items.length-1;
      action('down').disabled=index===0;
      action('duplicate').disabled=full;
      action('other').textContent='复制到'+names[other()];
      action('other').disabled=(state[other()].design.layers?.length||0)>=maxLayers;
      const text=layer.kind==='text';
      one('#cdLayerText').hidden=!text;
      one('#cdLayerShape').hidden=text;
      layerField('width').max=widths[side];
      layerField('width').min=text?60:4;
      for(const el of all('[data-layer-field]'))if(el.dataset.layerField in layer)el.value=layer[el.dataset.layerField];
      layerValues(layer);
    }
    function chooseLayer(i){
      sideState().selection=i;editKey='';tab='layers';
      one('.cd-scroll').scrollTop=0;updateFields();
    }
    one('#cdLayers').onclick=event=>{
      const el=event.target.closest('button');
      if(!el)return;
      if(el.hasAttribute('data-main-heading'))return one('[data-tab="text"]').click();
      if(el.hasAttribute('data-layer'))return chooseLayer(Number(el.dataset.layer));
      const i=Number(el.dataset.toggleLayer);
      history();
      active().layers[i].hidden=!active().layers[i].hidden;
      chooseLayer(i);queue();
    };
    for(const el of all('[data-add-layer]'))el.onclick=()=>{
      const d=active(),kind=el.dataset.addLayer,items=stack(d);
      if(items.length>maxLayers)return;
      history();
      const props={kind,hidden:false,x:side==='square'?10:6,y:13,opacity:100};
      const layer=kind==='text'?
        {...props,text:'新文字',width:side==='square'?660:980,color:d.ink,size:48,face:d.face,weight:600,align:'left'}:
        {...props,color:d.accent,width:kind==='rect'?265:120,height:kind==='rect'?72:120,radius:12,stroke:0};
      placeLayer(layer,boxes[side],side);
      items.push(layer);
      setStack(side,items,layer);updateFields();queue();
      if(kind==='text'){layerField('text').focus();layerField('text').select()}
    };
    for(const el of all('[data-layer-action]'))el.onclick=()=>{
      const op=el.dataset.layerAction,layer=selectedLayer();
      if(!layer)return;
      const k=op==='other'?other():side,items=stack(state[k].design),index=items.indexOf(layer);
      let next=layer;
      history();
      if(op==='other'){
        next={...layer,width:Math.min(layer.width,widths[k])};items.push(next);
      }else if(op==='duplicate'){
        const offset=v=>v>93?v-6:v+6;
        next={...layer,x:offset(layer.x),y:offset(layer.y)};items.splice(index+1,0,next);
      }else{
        items.splice(index,1);
        if(op==='delete')next=items[index]||items[index-1];
        else items.splice(index+(op==='up'?1:-1),0,layer);
      }
      setStack(k,items,next);
      if(op==='other')side=k;
      editKey='';updateFields();queue();
    };
    for(const el of all('[data-layer-field]'))el.oninput=()=>{
      const item=selectedLayer(),key=el.dataset.layerField;
      if(!item)return;
      history(side+'-'+sideState().selection+'-'+key);
      item[key]=el.type==='range'||key==='weight'?Number(el.value):el.value;
      layerValues(item);queue();
    };
    for(const el of all('[data-center]'))el.onclick=()=>{
      const item=selectedLayer();
      if(!item)return;
      history();item[el.dataset.center]=50;layerValues(item);queue();
    };

    const templateNote=(message,error=false)=>{
      const out=one('#cdTemplateStatus');
      out.classList.toggle('cd-error',error);out.textContent=message;
    };
    function templateList(){
      const list=one('#cdTemplates');
      list.replaceChildren();
      try{
        for(const item of templates()){
          const row=document.createElement('div');
          row.className='cd-template';
          row.innerHTML=`<button data-use-template><i style="background:${item.wide.paper};color:${item.wide.ink};border-left:6px solid ${item.wide.accent}">Aa</i>
            <span>${escapeHTML(item.name)}</span>套用</button>
            <button data-remove-template title="删除模板" aria-label="删除模板">${icon('Trash2')}</button>`;
          row.firstElementChild.onclick=()=>{
            try{
              const targets=sameStyle.checked?sides:[side];
              const designs=targets.map(k=>withTemplate(state[k].design,item[k]));
              history();
              targets.forEach((k,i)=>{state[k].design=designs[i];state[k].selection=-1});
              updateFields();queue();
              templateNote('已套用到'+(targets.length===2?'两版':names[side])+'。文字层按顺序沿用，可撤销。');
            }catch(error){templateNote(error.message,true)}
          };
          const remove=row.lastElementChild;
          remove.onclick=()=>{
            if(!remove.dataset.confirm){
              remove.dataset.confirm='yes';remove.textContent='确认删除';remove.ariaLabel='确认删除';
              remove.onblur=()=>{remove.innerHTML=icon('Trash2');delete remove.dataset.confirm;remove.ariaLabel='删除模板'};
              return;
            }
            try{
              const items=templates().filter(t=>t.name!==item.name);
              localStorage.setItem(templateKey,JSON.stringify(items));templateList();templateNote('已删除模板。');
            }catch{templateNote('无法删除，请检查本机存储。',true)}
          };
          list.append(row);
        }
      }catch{templateNote('模板无法读取，原有数据已保留。',true)}
    }
    one('#cdStore').onclick=()=>{
      const input=one('#cdTemplateName'),name=input.value.trim();
      if(!name||name.length>30)return templateNote('请输入 1 到 30 个字符的名称。',true);
      try{
        const items=templates();
        if(items.some(t=>t.name===name))return templateNote('已有同名模板，请换个名称。',true);
        if(items.length>=60)return templateNote('已存 60 套，请先删除不用的模板。',true);
        items.unshift({name,wide:templateSide(state.wide.design,'wide'),square:templateSide(state.square.design,'square')});
        localStorage.setItem(templateKey,JSON.stringify(items));
        input.value='';templateList();templateNote('模板已保存。');
      }catch{templateNote('无法保存模板，请检查本机存储。',true)}
    };
    function setText(key,value){
      active()[key]=value;
      if(key==='title')sideState().breaks=breaksOf(value);
      if(key==='title'&&linked.checked){
        const peer=state[other()];
        peer.breaks??=breaksOf(peer.design.title);
        peer.design.title=sharedText(value,peer.breaks);
      }
    }
    function setPhoto(id,targets){
      for(const k of targets){
        state[k].source=id;
        const d=state[k].design;
        if(d.mode==='hide'&&id)d.mode='side';
        Object.assign(d,{photo:!!id,zoom:100,focusX:50,focusY:50});
      }
    }
    function selectImage(id){
      history();tab='photo';
      setPhoto(id,samePhoto.checked?sides:[side]);
      updateFields();queue();
    }
    function guide(axis,value){
      const el=one('[data-guide="'+axis+'"]');
      el.hidden=value===null;
      if(!el.hidden)el.style[axis==='x'?'left':'top']=value*100/(axis==='x'?widths[side]:height)+'%';
    }
    function move(ctrl,dx,dy,snapshot,tolerance=0){
      if(ctrl.layer){
        const {layer,peers,rect}=ctrl;
        for(const [axis,delta,measure,extent] of [['x',dx,'tw',widths[side]],['y',dy,'h',height]]){
          const anchors=peers.map(r=>[r[axis],r[measure]]);
          const room=extent-rect[measure];
          const start=snapshot?rect[axis]:room*layer[axis]/100;
          const {position,guide:line}=snapAxis(start+delta,rect[measure],extent,anchors,tolerance);
          if(room>.01)layer[axis]=clamp(position*100/room);
          guide(axis,line);
        }
        layerValues(layer);queue();return;
      }
      const d=active();
      for(const [key,delta,range] of [[ctrl.x,dx,ctrl.dx],[ctrl.y,dy,ctrl.dy]])
        if(Math.abs(range)>.01)d[key]=Math.round(clamp(snapshot[key]+delta*100/range));
      positions();queue();
    }
    function control(){
      const info=boxes[side];
      if(!info)return;
      if(tab==='layers'&&selectedLayer()){
        const rect=info.layers[sideState().selection];
        if(!rect)return;
        const peers=info.layers.filter(r=>r&&r!==rect);
        if(info.box.tw&&info.box.h)peers.push(info.box);
        return {layer:selectedLayer(),peers,rect};
      }
      if(tab==='photo'&&info.photo)return {x:'focusX',y:'focusY',dx:-info.photo.dx,dy:-info.photo.dy};
      if(tab==='art'&&active().ornament!=='none')return {x:'markX',y:'markY',dx:widths[side],dy:height};
      return {x:'left',y:'top',dx:info.box.dx,dy:info.box.dy};
    }
    for(const target of all('[data-preview]')){
      target.onpointerdown=event=>{
        if(busy||drag||event.button!==0)return;
        if(target.dataset.preview!==side){
          side=target.dataset.preview;editKey='';updateFields();updateSave();
        }
        if(!ready||!boxes[side])return;
        const bounds=target.getBoundingClientRect();
        const x=(event.clientX-bounds.left)/bounds.width*target.width;
        const y=(event.clientY-bounds.top)/bounds.height*target.height;
        const {box,photo,layers}=boxes[side];
        const hit=rect=>rect&&x>=rect.x&&x<=rect.x+rect.tw&&y>=rect.y&&y<=rect.y+rect.h;
        // A layer selected in the list may be behind a foreground heading.
        // Otherwise hit-test visible content from front to back.
        if(tab!=='art'){
          const prior=tab==='layers'?sideState().selection:-1;
          const index=hit(layers[prior])?prior:layers.findLastIndex(hit);
          if(index>=0&&(index===prior||index>=active().titleDepth||!hit(box)))chooseLayer(index);
          else if(hit(box)){tab='text';updateFields()}
          else if(photo&&x>=photo.x&&x<=photo.x+photo.w&&y>=photo.y&&y<=photo.y+photo.h){
            tab='photo';updateFields();
          }else if(tab==='layers')return;
        }
        const ctrl=control();
        if(!ctrl)return;
        target.setPointerCapture(event.pointerId);
        drag={id:event.pointerId,x:event.clientX,y:event.clientY,ctrl,snapshot:{...active()},bounds,moved:false};
      };
      target.onpointermove=event=>{
        if(!drag||drag.id!==event.pointerId)return;
        const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
        if(!drag.moved&&Math.hypot(dx,dy)<2)return;
        if(!drag.moved){history();drag.moved=true;delete win.dataset.workSaved}
        const ratio=target.width/drag.bounds.width;
        move(drag.ctrl,dx*ratio,dy*target.height/drag.bounds.height,drag.snapshot,event.altKey?0:5*ratio);
      };
      target.onlostpointercapture=()=>{
        if(drag?.moved)remember();
        drag=null;guide('x',null);guide('y',null);
      };
      target.onkeydown=event=>{
        if(target.dataset.preview!==side){
          if(!['Enter',' ','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key))return;
          side=target.dataset.preview;editKey='';updateFields();updateSave();
        }
        if(tab==='layers'&&selectedLayer()&&!drag&&!busy){
          if(['Backspace','Delete'].includes(event.key)){
            event.preventDefault();action('delete').click();return;
          }
          if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='d'){
            event.preventDefault();action('duplicate').click();return;
          }
        }
        const arrows={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowRight:[1,0],ArrowLeft:[-1,0]};
        const c=control(),a=arrows[event.key];
        if(!a||!c||drag||busy)return;
        event.preventDefault();history('move-'+side+tab+sideState().selection);
        const step=event.shiftKey?5:1;
        if(c.layer)return move(c,a[0]*step,a[1]*step);
        move(c,a[0]*Math.abs(c.dx)*step/100,a[1]*Math.abs(c.dy)*step/100,{...active()});
      };
    }

    one('#cdUndo').onclick=()=>step(past,future);
    one('#cdRedo').onclick=()=>step(future,past);
    win.onkeydown=event=>{
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'){
        event.preventDefault();
        if(!event.isComposing&&!busy)applyButton.click();
        return;
      }
      if((event.metaKey||event.ctrlKey)&&!event.isComposing&&
         !event.target.matches('input[type=text],input:not([type]),textarea')&&['z','y'].includes(event.key.toLowerCase())){
        event.preventDefault();event.stopPropagation();
        if(event.shiftKey||event.key.toLowerCase()==='y')step(future,past);else step(past,future);
      }
    };
    for(const el of all('[data-tab]'))el.onclick=()=>{
      tab=el.dataset.tab;editKey='';one('.cd-scroll').scrollTop=0;templateNote('');updateFields();
    };
    const tray=one('#cdTray'),roll=one('#cdRoll');
    const showPhotos=open=>{
      tray.setAttribute('aria-expanded',String(open));roll.hidden=!open;
      if(open)sourceList();
    };
    tray.onclick=()=>showPhotos(roll.hidden);
    one('#cdView').onchange=event=>one('.cd-boards').dataset.view=event.target.value;
    one('#cdPick').onclick=()=>{
      if(!assets.size)return one('#cdImport').click();
      showPhotos(true);
      one('[data-source]')?.focus({preventScroll:true});
    };
    function tool(name){
      for(const el of all('[data-tool]'))el.setAttribute('aria-pressed',String(el.dataset.tool===name));
      if(name==='select'){canvas(side).focus();return}
      if(name==='text'||name==='shape'){
        one('[data-tab=layers]').click();
        one(name==='text'?'[data-add-layer=text]':'[data-add-layer=rect]').click();
      }else if(name==='photo'){
        one('[data-tab=photo]').click();showPhotos(true);
        if(!assets.size)one('#cdImport').click();
      }else{
        one('[data-tab=text]').click();
        one('[data-align][aria-pressed=true]').focus();
      }
      for(const el of all('[data-tool]'))el.setAttribute('aria-pressed',String(el.dataset.tool==='select'));
    }
    for(const el of all('[data-tool]'))el.onclick=()=>tool(el.dataset.tool);
    one('[data-tool=select]').setAttribute('aria-pressed','true');
    for(const el of all('[data-side]'))el.onclick=()=>{
      side=el.dataset.side;editKey='';updateFields();updateSave();
    };
    for(const el of all('[data-preset]'))el.onclick=()=>{
      history();templateNote('');
      for(const k of sameStyle.checked?sides:[side]){
        const d=state[k].design;
        const {zoom,focusX,focusY}=d;
        Object.assign(d,preset(el.dataset.preset,k),{zoom,focusX,focusY});
      }
      updateFields();queue();
    };
    for(const el of all('[data-align]'))el.onclick=()=>{
      history();active().align=el.dataset.align;
      active().left={left:0,center:50,right:100}[active().align];
      positions();queue();
    };
    for(const el of all('[data-field]')){
      const key=el.dataset.field;
      el.oninput=()=>{
        history(side+key);
        if(key==='title'||key==='subtitle')setText(key,el.value);
        else active()[key]=el.type==='range'||key==='weight'?Number(el.value):el.value;
        highlights();queue();
      };
    }
    for(const el of all('[data-precision]')){
      const key=el.dataset.precision;
      const change=()=>{
        const value=Number(el.value);
        if(!Number.isFinite(value)||el.value==='')return;
        const next=clamp(Math.round(value),...bounds[key]);
        if(next!==active()[key]){
          history(side+key);
          active()[key]=next;positions();queue();
        }
      };
      el.oninput=()=>{if(el.validity.valid)change()};
      el.onblur=()=>{change();el.value=active()[key]};
      el.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();el.blur()}};
    }
    linked.onchange=()=>{
      linked.checked=!linked.checked;history();linked.checked=!linked.checked;
      if(linked.checked)setText('title',active().title);
      highlights();queue();
    };
    sameStyle.onchange=()=>{highlights();remember()};
    samePhoto.onchange=()=>{
      highlights();
      if(!samePhoto.checked||!sideState().source||state[other()].source===sideState().source)return remember();
      samePhoto.checked=false;history();samePhoto.checked=true;
      setPhoto(sideState().source,[other()]);queue();
    };
    one('#cdOriginal').onclick=()=>{
      history();setText('title',source.title);updateFields();queue();
    };
    one('#cdRemove').onclick=()=>selectImage(null);
    one('#cdCopy').onclick=()=>{
      history();
      for(const key of [...colors,'ornament','markX','markY','scale'])state[other()].design[key]=active()[key];
      queue();
    };
    one('#cdCenter').onclick=()=>{
      history();Object.assign(active(),{zoom:100,focusX:50,focusY:50});positions();queue();
    };
    one('.cd-sources').onclick=event=>{
      const button=event.target.closest('[data-source]');
      if(button)selectImage(button.dataset.source);
    };
    one('#cdMore').onclick=()=>{limit+=12;sourceList()};
    const file=one('#cdFile');
    one('#cdImport').onclick=()=>{file.value='';file.click()};
    file.onchange=async()=>{
      if(!file.files[0]||busy)return;
      delete win.dataset.workSaved;
      busy=win.inert=true;
      try{
        const pic=await readImage(file.files[0]);
        if(!win.open)return;
        const id=Array.from(assets.keys()).find(k=>assets.get(k).dataUrl===pic.dataUrl)||uid();
        if(!assets.has(id))assets.set(id,pic);
        selectImage(id);
      }catch(error){status(error.message,true)}
      finally{busy=win.inert=false}
    };
    for(const k of sides){
      const c=source.covers[k];
      apply(k).checked=copy?copy.apply.includes(k)&&!replaced.includes(k):!c||!!read(c.design,k);
      apply(k).onchange=()=>{explicit.add(k);updateSave();remember()};
    }
    // A previous flat design is a generated output, never an uploaded original.
    // Reuse its slot only when the bitmap belongs exclusively to that side.
    function ownOutput(k){
      const cover=source.covers[k],previous=read(cover?.design,k);
      if(!previous||previous.photo||cover.dataUrl)return null;
      const id=cover.asset;
      if(sides.some(s=>state[s].source===id||(s!==k&&source.covers[s]?.asset===id)))return null;
      if(source.blocks.some(b=>b.asset===id||b.autoHeader===id||b.originalAsset===id||b.pictures?.includes(id)))return null;
      return id;
    }
    applyButton.onclick=async()=>{
      if(applyButton.disabled||busy||!ready)return;
      if(!alive())return updateSave();
      busy=win.inert=true;
      try{
        const next={...source,covers:{...source.covers},assets:{...source.assets}};
        for(const k of sides){
          if(!apply(k).checked)continue;
          const dataUrl=canvas(k).toDataURL('image/jpeg',.97);
          if(!imageURL.test(dataUrl))throw Error('无法生成图片，请检查本机空间。');
          const {source:id,design:d}=state[k];
          const design=read(d,k);
          if(!design)throw Error('请核对封面文字或重新选择设计。');
          design.shareTitle=linked.checked;
          // No generated bitmap is ever substituted for an original.
          if(id){
            next.assets[id]=assets.get(id);
            next.covers[k]={asset:id,dataUrl,design};
          }else{
            const asset=ownOutput(k)||uid();
            next.assets[asset]={name:names[k]+'封面.jpg',dataUrl,width:widths[k],height};
            next.covers[k]={asset,design};
          }
        }
        const pending=pendingSide(),applied=sides.find(k=>apply(k).checked);
        const payload={scope,folderId:draftFolder,data:null};
        if(pending){
          payload.data={...workingData(),pending,side:pending,
            baseline:{...baseline,[applied]:state[applied]},
            origins:{...origins,[applied]:coverIdentity(applied,next)},
            explicit:[applied],apply:replaced.includes(pending)?[]:[pending]};
          payload.images=photos(pictureIds(next));
        }
        await work.flush();
        const saved=await library.applyEdition(next,alive,payload);
        if(!saved)throw Error('稿件已变动或移入回收站，请重新打开。');
        checkpoint();draft=saved;committedSerial=++editSerial;
        window.paperShelfV3?.edited(draft);redraw();
        $('saveState').innerHTML=icon('CheckCheck')+'已存本机';
        win.close();
        toast(pending?'已应用'+names[applied]+'，'+names[pending]+'继续暂存':'封面已应用，可撤销');
      }catch(error){status('未能应用，请检查本机空间后重试。'+(error?.message||''),true)}
      finally{busy=win.inert=false}
    };
    async function leave(forget=false){
      if(busy)return;
      busy=win.inert=true;
      try{
        if(!forget&&(drag?.moved||!discard.hidden&&retry.hidden))remember();
        if(await (forget?work.save(null):work.flush()))win.close();
        else status('未能暂存，请重试或应用封面。',true);
      }finally{busy=win.inert=false}
    }
    discard.onclick=()=>{
      if(discard.dataset.confirm)return leave(true);
      discard.dataset.confirm='yes';discard.textContent='确认放弃';
    };
    discard.onblur=()=>{delete discard.dataset.confirm;discard.textContent='放弃本次修改'};
    one('[data-close]').onclick=()=>leave();
    win.oncancel=event=>{event.preventDefault();leave()};
    win.onclose=()=>{
      ++token;cancelAnimationFrame(frame);images.clear();win.remove();
      if(draft?.id===source.id&&!shelf.visible()){
        if(caret)papersailWriting.restore(caret,false);
        $('scroll').scrollTop=scroll;
      }
    };
    document.body.append(win);win.showModal();
    syncButtons();updateFields();queue(!!adopting);
  }

  async function fromImage(doc,asset,key,title,subtitle){
    const image=await loadPhoto(doc.assets[asset]);
    const covers={};
    for(const side of sides){
      const design=read({...preset(key,side),title,subtitle,v:1,photo:true},side);
      if(!design)throw Error('无法读取封面样式。');
      const canvas=document.createElement('canvas');
      draw(canvas,side,design,image);
      covers[side]={asset,design,dataUrl:canvas.toDataURL('image/jpeg',.97)};
    }
    return covers;
  }
  return {open,fromImage};
})();
