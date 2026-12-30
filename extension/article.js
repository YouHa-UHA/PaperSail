// The editor, phone preview, offline HTML and extension all render this same draft.
const themes = {
  classic: {name:'学术蓝', color:'#245e83'},
  essay: {name:'人文志', color:'#a9533b'},
  event: {name:'青松集', color:'#19785f'}
};
const defaults = {theme:'classic', color:themes.classic.color, size:16, line:1.85, gap:14, inset:12, indent:true};
const ranges = {
  size: ['正文字号', 13, 22, 1, 'px'],
  line: ['行间距', 1.3, 2.5, .05, ''],
  gap: ['段落间距', 0, 40, 2, 'px'],
  inset: ['两侧留白', 0, 32, 2, 'px']
};
const uid = () => crypto.randomUUID();
const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
const block = (type = 'p', text = '', asset) => ({id:uid(), type, text, asset});
const isText = b => ['p','quote','h2','h3'].includes(b.type);
// Missing image references are editorial instructions. Keep them in the
// editable project only. Never fetch the source, including local image paths.
const mediaPattern=/【配图[：:][^】\n]*】|!\[[^\]\n]*\]\([^)\n]+\)/g;
const cleanMediaText=text=>String(text??'').replace(mediaPattern,'');
function unresolvedMedia(doc){
  const out=[];
  function scan(value,id,field){
    for(const _ of String(value??'').matchAll(mediaPattern))out.push({id,field});
  }
  scan(doc.title,null,'headline');scan(doc.digest,null,'digest');
  for(const b of doc.blocks)if(b.type!=='html')scan(b.text,b.id,'body');
  return out;
}
function readerBlock(b){
  if(b.type==='html'||!b.text)return b;
  const text=cleanMediaText(b.text);
  if(text===b.text)return b;
  const out={...b,text};
  if(b.rich?.source===b.text){
    const runs=b.rich.runs.map(r=>({...r,text:cleanMediaText(r.text)})).filter(r=>r.text);
    // A marker can cross differently formatted runs. Avoid replaying cached text.
    if(cleanMediaText(runs.map(r=>r.text).join(''))!==runs.map(r=>r.text).join(''))delete out.rich;
    else out.rich={source:text,runs};
  }else delete out.rich;
  return out;
}
const photoSlot = b => b.type==='p' && /^【配图[：:][^】]*】$/.test(b.text.trim());
const imageURL = /^data:image\/(?:jpeg|png|webp|gif);base64,[a-zA-Z0-9+/]+=*$/;
const coverName = key => key === 'wide' ? '横版 2.35∶1' : '方形 1∶1';
const coverData = (doc,key) => doc.covers[key]?.dataUrl || doc.assets[doc.covers[key]?.asset]?.dataUrl;

function createDraft(seed = {}) {
  return {
    id:uid(), title:'', digest:'', blocks:[block()], style:{...defaults},
    assets:{}, covers:{}, ...structuredClone(seed), updated:Date.now()
  };
}

function readProject(text) {
  const {format, article:a} = JSON.parse(text);
  validateProject(a,format);
  // JSON.parse already created an independent tree. Do not clone all data URLs again.
  const {title,digest,blocks,style,assets,covers}=a;
  return {title,digest,blocks,style,assets,covers,...(a.edition?{edition:a.edition}:{}),id:uid(),updated:Date.now()};
}
function validateProject(a,format) {
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  if (format !== papersailCore.projectFormat) throw Error('不支持此稿件格式。请使用当前纸帆导出的 .papersail.json 稿件包。');
  if (!a || typeof a.title !== 'string' || typeof a.digest !== 'string'
      || !Array.isArray(a.blocks) || !a.blocks.length || !a.assets || !a.covers || !a.style) {
    throw Error('请选择纸帆导出的可编辑稿件。');
  }
  if (!Object.hasOwn(themes,a.style.theme) || !/^#[0-9a-f]{6}$/i.test(a.style.color)
      || typeof a.style.indent !== 'boolean') throw Error('模板设置无效。');
  for (const [key,[,min,max]] of Object.entries(ranges)) {
    const n = a.style[key];
    if (!Number.isFinite(n) || n < min || n > max) throw Error('排版设置超出可用范围。');
  }
  if (a.style.face!=null && !['sans','song'].includes(a.style.face)) throw Error('字体设置无效。');
  if (a.style.classes!==undefined) a.style.classes=papersailCore.design.readClasses(a.style.classes);
  if (a.edition!==undefined) a.edition=papersailCore.editions.readEdition(a.edition);
  const media = new Set();
  for (const [id,item] of Object.entries(a.assets)) {
    if (!validId(id) || typeof item.name !== 'string' || !imageURL.test(item.dataUrl)) throw Error('稿件中的原图格式有误。');
    media.add(id);
  }
  const ids = new Set();
  for (const b of a.blocks) {
    if ((b.originalAsset!=null || b.frame!=null) &&
        (b.type!=='image' || !media.has(b.originalAsset) || !['panorama','square'].includes(b.frame))) {
      throw Error('正文图片裁切数据无效。');
    }
    if(b.cropSettings!==undefined){
      const {x,y,zoom}=b.cropSettings||{};
      if(b.type!=='image'||!b.frame||![x,y,zoom].every(Number.isFinite)||x<0||y<0||x>1||y>1||zoom<1||zoom>4)throw Error('正文图片焦点无效。');
      b.cropSettings={x,y,zoom};
    }
    if(b.album!==undefined) {
      if(b.type!=='image'||b.arrangement!=null||b.role!=null||b.sampleSlot!=null)throw Error('组图必须使用独立图片。');
      b.album=paperPhotoLayout.read(b.album);
    }
    if(b.arrangement!==undefined) {
      const {kind,group}=b.arrangement||{};
      if(!['timeline','chapters','cards','portrait','story','photoLeft','photoRight'].includes(kind)||!validId(group))throw Error('章节排版无效。');
      b.arrangement={kind,group};
    }
    if (b.decoration!==undefined) b.decoration=papersailCore.design.paint(b.decoration);
    if (b.custom!=null) {
      if (typeof b.custom!=='object' || Array.isArray(b.custom)) throw Error('段落设置无效。');
      for (const [key,value] of Object.entries(b.custom)) {
        if (key==='indent' && typeof value==='boolean') continue;
        if (!['size','line','gap'].includes(key) || !Number.isFinite(value) || value<ranges[key][1] || value>ranges[key][2]) throw Error('段落设置超出可用范围。');
      }
    }
    if (b.right!=null && typeof b.right!=='boolean') throw Error('对齐设置无效。');
    if (b.type === 'html') {
      const tree=papersailHtml.verify(b,a);
      b.html=tree.innerHTML;
      if (b.layout && !papersailLayouts.source(b)) delete b.layout;
      b.text=tree.textContent.trim();
    }
    if (b.type==='interactive' && Array.isArray(b.pictures)) {
      labReaderHint(b);
      const issue=labPictureIssue(b.effect,b.pictures.length);
      if (issue) throw Error(issue);
    }
    const validContent = b.type==='html' || (b.type === 'interactive' ?
      !b.asset && Object.hasOwn(labEffects,b.effect) && Array.isArray(b.pictures) && b.pictures.length>=2 &&
      b.pictures.every(id=>media.has(id) && ['width','height'].every(k=>{
        const n=a.assets[id][k];
        return Number.isSafeInteger(n) && n>0 && n<=100000;
      })) : isText(b) ? !b.asset : ['image','profile'].includes(b.type) && media.has(b.asset));
    if (!validId(b.id) || ids.has(b.id) || typeof b.text !== 'string' || !validContent) throw Error('段落或配图数据不完整。');
    ids.add(b.id);
  }
  for (const c of Object.values(a.covers)) {
    if (!media.has(c.asset) || (c.dataUrl && !imageURL.test(c.dataUrl))) throw Error('封面文件不完整。');
  }
}

function parseManuscript(input,inferTitle=true) {
  const lines = input.trim().replace(/\r/g,'').replace(/^```(?:markdown|md|text)?\n/i,'').replace(/\n```$/,'').split('\n');
  let title = '', digest = '';
  const blocks = [];
  for (let raw of lines) {
    raw = raw.trim();
    if (!raw) continue;
    const txt = raw.replace(/^\*\*(标题|摘要)[：:]\*\*\s*/, '$1：');
    if (!title && /^(?:#\s+|标题[：:])/.test(txt)) {
      title = txt.replace(/^(?:#\s+|标题[：:])\s*/, '').replace(/\*\*/g,'');
    } else if (!digest && /^(摘要|导读)[：:]/.test(txt)) {
      digest = txt.replace(/^(摘要|导读)[：:]\s*/, '');
    } else if (/^#{1,2}\s/.test(txt)) blocks.push(block('h2', txt.replace(/^#+\s+/,'')));
    else if (/^#{3,6}\s/.test(txt)) blocks.push(block('h3', txt.replace(/^#+\s+/,'')));
    else if (/^>/.test(txt)) blocks.push(block('quote',txt.replace(/^>\s*/,'')));
    else if (!/^(?:---+|正文[：:]?)$/.test(txt)) {
      blocks.push(block('p', txt.replace(/^[-*]\s+/, '• ').replace(/!\[([^\]]*)\]\([^)]+\)/g,'【配图：$1】')));
    }
  }
  if (inferTitle && !title && blocks.length > 1 && blocks[0].type === 'p' && cleanMediaText(blocks[0].text)===blocks[0].text && blocks[0].text.length <= 50 &&
      !/[。！？；]$/.test(blocks[0].text)) title = blocks.shift().text.replace(/\*\*/g,'');
  if (!blocks.length) throw Error('请粘贴含正文的文稿。');
  return {title,digest,blocks};
}

function inline(text) {
  return escapeHTML(text).replace(/\*\*([^\n]+?)\*\*/g,'<strong>$1</strong>')
    .replace(/\*([^*\n]+?)\*/g,'<em>$1</em>').replace(/\n/g,'<br>');
}
function textFromEditor(node) {
  function walk(el) {
    if (el.nodeType === Node.TEXT_NODE) return el.data;
    if (el.tagName === 'BR') return '\n';
    const content = Array.from(el.childNodes, walk).join('');
    if (['B','STRONG'].includes(el.tagName)) return '**' + content + '**';
    if (['I','EM'].includes(el.tagName)) return '*' + content + '*';
    return content;
  }
  return walk(node).replace(/\u00a0/g,' ').replace(/\n$/,'');
}

function lectureBadge(value) {
    const date=value.replace(/\*/g,'').match(/^(?:时间\s*)?(?:\d{4}[年./-])?(\d{1,2})(?:月|[./-])(\d{1,2})(?:日|\s|$)/);
    return date&&+date[1]>0&&+date[1]<=12&&+date[2]>0&&+date[2]<=31
      ?'<span style="font-size:12px;">'+Number(date[1])+' 月</span><br><strong style="font-size:26px;line-height:1.2;">'+date[2].padStart(2,'0')+'</strong>'
      :'日程';
}

function articleBlock(a,b,mode) {
  if(b.type==='image'&&b.album&&window.paperPhotoLayout)return paperPhotoLayout.render(a,b,mode);
  if(b.arrangement&&window.paperTransform?.side?.(b.arrangement.kind))return paperTransform.spread(a,b,mode);
  const raw=renderBlock(a,b,mode); const html=window.paperTransform?.decorate(a,b,mode,raw)??raw;
  const rule=a.edition?.appearance?.divider;
  if(b.decoration?.rule||a.style.classes?.h2?.rule||!rule || rule==='none' || b.type!=='h2' || !['outline','album','speaker','registration'].includes(b.role))return html;
  const style=rule==='line'?'border-top:1px solid '+a.style.color+'55;':'text-align:center;letter-spacing:5px;font-size:11px;color:'+a.style.color+';';
  return `<section><section ${mode==='edit'?'contenteditable="false"':''} style="margin:24px ${a.style.inset}px 12px;${style}">${rule==='line'?'':'● ◐ ○'}</section>${html}</section>`;
}
// Paragraph typography and the precision panel describe the same visual property.
// Local values beat class defaults. A later field edit clears the competing override.
function paragraphPaint(custom){
  const result={};
  for(const key of ['size','gap'])if(custom?.[key]!=null)result[key]=custom[key];
  return result;
}
function renderBlock(a,b,mode) {
  if (b.type==='html') return papersailHtml.render(a,b,mode);
  const {theme,face} = a.style;
  const paint={...a.style.classes?.[b.type],...b.decoration};
  if(b.type==='p'&&b.custom){
    for(const k of ['size','line','gap'])if(b.custom[k]!=null&&b.decoration?.[k]==null)delete paint[k];
  }
  const inset=b.type==='p'?(paint.inset??a.style.inset):a.style.inset;
  const hue=paint.accent||paint.color||a.style.color;
  const finish=()=>{
    let css='';
    if(paint.color) css+='color:'+paint.color+';';
    if(paint.size) css+='font-size:'+paint.size+'px;';
    if(paint.weight!=null) css+='font-weight:'+paint.weight+';';
    if(b.type!=='h3'){
      if(paint.before!=null) css+='margin-top:'+paint.before+'px;';
      if(paint.gap!=null) css+='margin-bottom:'+paint.gap+'px;';
    }
    if(paint.line!=null) css+='line-height:'+paint.line+';';
    if(paint.face) css+='font-family:'+(paint.face==='song'?'Georgia,STSong,Songti SC,SimSun,serif':'-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif')+';';
    if(paint.rule) css+='border:0;padding:0;background-color:transparent;letter-spacing:normal;text-align:'+align+';'+({
      plain:'',bookends:'display:block;text-align:center;padding:0 12%;background-image:linear-gradient('+hue+','+hue+'),linear-gradient('+hue+','+hue+');background-position:left center,right center;background-size:9% 1px;background-repeat:no-repeat;',side:'padding:4px 0 4px 12px;border-left:3px solid '+hue+';',
      bar:'padding-bottom:7px;border-bottom:2px solid '+hue+';',
      framed:'border-top:1px solid '+hue+'77;border-bottom:1px solid '+hue+'77;padding:12px 0;text-align:center;',
      tint:'padding:12px 14px;background-color:'+hue+'10;'
    }[paint.rule]||'');
    if(paint.tracking!=null) css+='letter-spacing:'+paint.tracking+'px;';
    return css;
  };
  const slot=Number.isInteger(b.sampleSlot)?a.edition?.slots?.[b.sampleSlot]:null;
  const boundDate=slot?.bind==='schedule'&&b.role==='schedule';
  const color=boundDate || (slot?.bind==='speaker'&&b.role==='portrait') ? slot.color : a.style.color;
  const {size,line,gap,indent} = b.type==='p' && b.custom ? {...a.style,...b.custom} : a.style;
  const edit = mode === 'edit';
  const font = (face ? face==='song' : theme==='essay') ? 'Georgia,STSong,Songti SC,SimSun,serif' : '-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif';
  const align = b.center ? 'center' : b.right ? 'right' : 'left';
  const common = `font-family:${font};text-align:${align};overflow-wrap:break-word;`;
  const area = `margin:0 ${inset}px ${gap}px;`;
  const text = (tag, style, placeholder='输入正文') => {
    const attr = edit ? `class="edit" contenteditable="true" data-placeholder="${placeholder}"` : '';
    const content=window.papersailWriting ? window.papersailWriting.inline(b) : inline(b.text);
    const rich=mode==='transfer' && typeof papersailHtml!=='undefined' ? papersailHtml.transferInline(content) : content;
    return `<${tag} ${attr} style="${common}${style}${finish()}">${rich}</${tag}>`;
  };
  const img = () => {
    const asset = a.assets[b.asset];
    const source = mode === 'transfer' || mode==='trial' ? '' : `src="${asset.dataUrl}"`;
    return `<img ${source} data-papersail-id="${b.id}" alt="${escapeHTML(asset.name)}" style="display:block;width:100%;height:auto;border:0;${paint.radius?`border-radius:${paint.radius}px;`:''}">`;
  };
  const ink = '#2b3b42';
  const look=a.edition?.appearance;
  const card=a.edition?.layout==='card';
  const panel=look?.panel==='border'?'border:1px solid '+color+'55;':look?.panel==='white'?'background-color:#fff;':'background-color:'+color+'0e;';
  if (edit && photoSlot(b)) {
    return '<button class="photo-slot" title="选择本地原图">'+icon('ImagePlus')+escapeHTML(b.text.trim().slice(1,-1))+'</button>';
  }
  if (b.type === 'interactive') {
    if (mode==='transfer') return '<section data-papersail-slot="'+b.id+'"></section>';
    const photos=b.pictures.map(id=>a.assets[id]);
    if (edit) {
      return '<button class="lab-card"><img src="'+assetPreview(photos[0])+'" alt=""><span><b>'+
        escapeHTML(b.text||labEffects[b.effect][0])+'</b><small>'+labEffects[b.effect][0]+' · '+photos.length+
        ' 张图</small></span><span>编辑组件</span></button>';
    }
    return renderLabBlock(b,photos.map(p=>({...p,url:p.dataUrl})),true);
  }
  if (b.type === 'image') {
    const caption = b.text ? text('p','margin:7px 0 0;font-size:13px;color:#65757a;text-align:center;') : '';
    return `<section style="margin:0 auto ${paint.gap??gap+3}px;${paint.width?`width:${paint.width}%;`:''}">${img()}${caption}</section>`;
  }
  if(b.type==='profile' && b.role==='portrait' && a.edition){
    const bio=text('p',`margin:0;color:${color};font-size:15px;line-height:1.8;word-break:break-word;`);
    const isLeft=look?.portrait==='left';
    const {width,height}=a.assets[b.asset];
    const ratio=width/height || 1;
    // Fit the original without relying on object-fit or a WeChat media query.
    const stacked=look?.portrait==='stack'||ratio>=1.5;
    const span=stacked?Math.min(100,Math.max(12,Math.round(ratio*35))):
      Math.min(34,Math.max(10,Math.round(ratio*32)));
    const photo=`<td style="border:0;width:${span}%;vertical-align:middle;padding:0;">${img()}</td>`;
    const details=`<td style="border:0;vertical-align:middle;padding-${isLeft?'left':'right'}:12px;">${bio}</td>`;
    const body=stacked?`<section style="width:${span}%;margin:2px auto 14px;">${img()}</section>${bio}`:
      `<table style="width:100%;table-layout:fixed;border-collapse:collapse;border:0;"><tbody><tr>${isLeft?photo+details:details+photo}</tr></tbody></table>`;
    return `<section style="${area}padding:14px;${panel}">${body}</section>`;
  }
  if(b.type==='profile'&&b.photoLeft===true){
    return `<section style="${area}padding:12px;background-color:${color}0e;"><table style="width:100%;border:0;table-layout:fixed;border-collapse:collapse;"><tbody><tr><td style="width:38%;padding:0;border:0;vertical-align:middle;">${img()}</td><td style="padding:0 0 0 13px;border:0;vertical-align:middle;">${text('p',`margin:0;color:${ink};font-size:15px;line-height:1.8;`)}</td></tr></tbody></table></section>`;
  }
  if (b.type === 'profile') {
    return `<section style="${area}padding:12px;background-color:${color}0e;"><table style="width:100%;border:0;border-collapse:collapse;"><tbody><tr><td style="border:0;vertical-align:middle;padding:0 10px 0 0;">${text('p',`margin:0;color:${color};font-size:15px;line-height:1.8;`)}</td><td style="width:27%;border:0;padding:0;vertical-align:middle;">${img()}</td></tr></tbody></table></section>`;
  }
  if ((look?look.date==='badge':card) && b.role==='schedule' && ['p','quote'].includes(b.type)) {
    // The badge is decorative. The original line stays editable, including any marks.
    const badge=lectureBadge(b.text);
    return `<section style="${area}border-radius:9px;${panel}padding:14px 12px;">
      <table style="width:100%;table-layout:fixed;border:0;border-collapse:collapse;"><tbody><tr>
      <td ${edit?'contenteditable="false" data-date-badge':''} style="width:58px;padding:0 9px 0 0;border:0;border-right:1px solid ${color}44;color:${color};vertical-align:middle;text-align:center;line-height:1.45;">${badge}</td>
      <td style="padding:0 0 0 12px;border:0;vertical-align:middle;">${text('p',`margin:0;line-height:1.85;font-size:14px;color:${ink};word-break:break-word;`)}</td></tr></tbody></table></section>`;
  }
  if (look && b.role==='schedule' && ['p','quote'].includes(b.type)){
    return text('p',`${area}font-size:${size}px;color:${color};${panel}border-left:3px solid ${color};padding:10px 14px;line-height:${line};`,'输入时间地点');
  }
  const chapter=!paint.rule&&b.type==='h2' && ['outline','album','speaker','registration'].includes(b.role);
  if(chapter && look?.heading==='stripe'){
    return text('h2',`${area}margin-top:22px;padding-left:11px;border-left:4px solid ${color};font-weight:700;font-size:${size+4}px;color:${color};line-height:1.45;`,'输入章节标题');
  }
  if ((look?look.heading==='number':card) && chapter) {
    const n=a.blocks.filter(item=>item.type==='h2' && ['outline','album','speaker','registration'].includes(item.role)).findIndex(item=>item.id===b.id)+1;
    return `<section style="${area}margin-top:24px;padding:0 0 9px;border-bottom:1px solid ${color}55;">
      <span ${edit?'contenteditable="false"':''} style="display:inline-block;font-family:Georgia,serif;font-size:23px;font-style:italic;line-height:1.25;color:${color};">${String(n).padStart(2,'0')}　/</span>
      ${text('h2',`margin:4px 0 0;font-size:${size+5}px;color:${color};font-weight:700;line-height:1.5;`,'输入章节标题')}</section>`;
  }
  if (b.type === 'quote') {
    return text('p',`${area}font-size:${size}px;color:${color};border-left:3px solid ${hue};padding:10px 14px;background-color:${hue}0d;line-height:${line};`,'输入引文');
  }
  if (b.type === 'h2') {
    const decoration = {
      classic:`border-bottom:2px solid ${hue}77;padding-bottom:8px;`,
      essay:`letter-spacing:2px;text-align:${b.right?'right':'center'};padding:10px 0;border-top:1px solid ${hue}55;border-bottom:1px solid ${hue}55;`,
      event:`border-left:4px solid ${hue};padding:4px 0 4px 10px;`
    };
    return text('h2',`${area}margin-top:12px;font-size:${size+5}px;font-weight:700;color:${color};line-height:1.5;${decoration[theme]}`,'输入章节标题');
  }
  if (b.type === 'h3') {
    const heading = `font-size:${size}px;color:${color};line-height:1.65;font-weight:600;`;
    const background = theme === 'essay' ? '' : `background-color:${hue}12;padding:3px 7px;`;
    return `<section style="margin:${paint.before??6}px ${inset}px ${paint.gap??8}px;text-align:${align};">${text('h3',`display:inline-block;${heading}${background}margin:0;`,'输入小标题')}</section>`;
  }
  const indented = indent && !b.center && !b.right && !/^(?:•|\d+[.、]|【配图)/.test(b.text);
  return text('p',`${area}line-height:${line};font-size:${size}px;color:${ink};text-indent:${indented?'2em':'0'};`);
}

function renderArticle(a,mode = 'read') {
  if(mode!=='edit' && unresolvedMedia(a).length){
    a={...a,blocks:a.blocks.map(readerBlock).filter((b,i)=>!isText(b)||b===a.blocks[i]||b.text.trim())};
  }
  return '<section style="text-align:left;word-break:break-word;">'+a.blocks.map(b => articleBlock(a,b,mode)).join('')+'</section>';
}
function articleAssets(a) {
  return a.blocks.flatMap(b=>['html','interactive'].includes(b.type)?b.pictures:(b.asset?[b.asset]:[]));
}
// Old and manually prepared drafts can still include lab-only components.
function manualEffectNote(doc) {
  const kinds=new Set(doc.blocks.filter(b=>b.type==='interactive' && papersailEffects.manual.includes(b.effect)).map(b=>b.effect));
  if (!kinds.size) return '';
  const notes=[];
  if (kinds.has('tapFold')) notes.push('封面点 5 次后保持展开');
  const stops=['tapPage','tapStack'].filter(id=>kinds.has(id)).map(id=>labEffects[id][0]);
  if (stops.length) notes.push(stops.join('、')+'停在末张');
  return notes.join('，')+'。请保存草稿后重新打开，用手机核对。';
}
function compatibilityWarning(doc) {
  const affected=papersailEffects.unsupported(doc.blocks);
  if (!affected.length) return '';
  const fixes=affected.map(key=>{
    const name=labEffects[key]?.[0] || '未知效果';
    const fallback=labEffects[papersailEffects.alternatives[key]]?.[0];
    return fallback ? name+'可改用'+fallback : name;
  });
  return '含微信手机预览实测失效的实验组件。'+fixes.join('，')+'。';
}
function transferData(a) {
  if(unresolvedMedia(a).length)throw Error('请先补齐或移除配图占位，再填入微信。');
  const images=[], components=[];
  for (const b of a.blocks) {
    if (b.type==='interactive') {
      const pictures=b.pictures.map(key=>{
        const id=uid();
        images.push({...a.assets[key],id});
        return id;
      });
      components.push({id:b.id,effect:b.effect,text:b.text,pictures,
        ...(b.gestureHint!==undefined?{gestureHint:b.gestureHint}:{})});
    } else if (b.type==='html') {
      b.pictures.forEach((key,index)=>images.push({...a.assets[key],id:papersailHtml.slot(b,index)}));
    } else if (b.asset) images.push({...a.assets[b.asset],id:b.id});
  }
  return {
    title:a.title.trim(), digest:a.digest.trim(), html:renderArticle(a,'transfer'),
    images, ...(components.length?{components}:{}), ...(a.blocks.some(b=>b.type==='html')?{rich:true}:{})
  };
}
