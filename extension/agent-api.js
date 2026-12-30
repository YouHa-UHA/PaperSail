// Local editor only. The guest and the extension never receive this capability.
let agentCommit=Promise.resolve();
const waitForAgentCommit=()=>agentCommit;
function startAgent() {
  if (!window.papersail?.onAgent) return;
  const conflict='稿件已更新，请重新读取最新 revision，核对人工改动后再提交。';
  const dict=x=>!!x && typeof x==='object' && !Array.isArray(x);
  const assetKey=/^[a-zA-Z0-9_-]{1,80}$/;
  const validKey=x=>typeof x==='string' && assetKey.test(x) && !Object.hasOwn(Object.prototype,x);
  const limits={assetKey:assetKey.source,assetKeyExceptions:'Object.prototype 的内置属性名不可用',
    requestId:160,titleForReview:64,digestWarning:120,picturesMin:2,html:5000000,text:2000000,
    templateField:50000,metadata:4096,imageName:320,coverRatios:{wide:2.35,square:1}};
  const styleRules={
    defaults:{...defaults},
    trialDecoration:papersailCore.design.decorations,
    faces:['sans','song'],custom:['size','line','gap','indent'],
    paragraph:'face 为 sans 系统字体或 song 宋体。文字区块可传互斥的 center、right 布尔值。custom 仅在 p 生效，传 null 恢复继承全文。',
    themes:Object.entries(themes).map(([id,t])=>({id,...t})),
    ranges:Object.fromEntries(Object.entries(ranges).map(([key,[name,min,max,step,unit]])=>[key,{name,min,max,step,unit}])),
    color:'#RRGGBB',indent:'布尔值，普通段落首行缩进两字。',
    hint:'只提交要改的 style 字段。已有稿的 size、face、line、gap、inset、indent 只改正文，保留逐段手调。传 theme 时默认采用对应主题色，可用 color 覆盖。HTML 块保留自身的行内样式。',
    inspect:'get_article 和 get_selection 的 style 显示实际正文设置与主题色。baseStyle 是原始全文设置，classStyles 是同类样式，均只读。区块上的 custom 和 decoration 优先。'
  };
  function mergeStyle(current,patch,editing=false) {
    if (!dict(patch) || !Object.keys(patch).length || Object.keys(patch).some(k=>k!=='face' && !Object.hasOwn(defaults,k))) {
      throw Error('请用 style 指定排版项目，可用项见 list_components。');
    }
    const next={};
    if (Object.hasOwn(patch,'face')) {
      if (!styleRules.faces.includes(patch.face)) throw Error('字体 face 仅支持 sans、song。');
      next.face=patch.face;
    }
    if (Object.hasOwn(patch,'theme')) {
      if (typeof patch.theme!=='string' || !Object.hasOwn(themes,patch.theme)) throw Error('未知主题，请从 list_components 选择 theme。');
      next.theme=patch.theme;
      next.color=themes[patch.theme].color;
    }
    if (Object.hasOwn(patch,'color')) {
      if (typeof patch.color!=='string' || !/^#[0-9a-f]{6}$/i.test(patch.color)) throw Error('主题色 color 须使用 #RRGGBB。');
      next.color=patch.color;
    }
    if (Object.hasOwn(patch,'indent')) {
      if (typeof patch.indent!=='boolean') throw Error('首行缩进 indent 须为布尔值。');
      next.indent=patch.indent;
    }
    for (const [key,[label,min,max,step]] of Object.entries(ranges)) {
      if (!Object.hasOwn(patch,key)) continue;
      const value=patch[key];
      if (!Number.isFinite(value) || value<min || value>max || Math.abs(value/step-Math.round(value/step))>1e-8) {
        throw Error(label+' '+key+' 需在 '+min+'–'+max+' 之间，步长 '+step+'。');
      }
      next[key]=Number(value.toFixed(2));
    }
    return editing?papersailCore.design.patchStyle(current,next):{...current,...next};
  }
  const formatKeys=['custom','center','right'];
  // Preserve the editor's inline runs on a style-only patch. Text changes invalidate
  // those runs, which can otherwise render the old words over the replacement.
  function formatText(next,patch,prior={}) {
    if (Object.hasOwn(patch,'rich')) throw Error('rich 是编辑器保存的只读标记，请使用 text 或 HTML。');
    if (prior.rich?.source===next.text) next.rich=prior.rich;
    else delete next.rich;
    if (!isText(next)) {
      if (formatKeys.some(k=>Object.hasOwn(patch,k))) throw Error('仅原生文字区块支持段落排版。');
      return next;
    }
    // Keep a paragraph's previous settings when it becomes a heading or quote.
    // Rendering ignores these values outside p. Explicit null still clears them.
    if (prior.custom) next.custom=prior.custom;
    if (Object.hasOwn(patch,'custom')) {
      const custom=patch.custom;
      if (next.type!=='p' && custom!==null) throw Error('仅正文段落支持 custom。');
      if (custom===null) delete next.custom;
      else {
        if (!dict(custom) || !Object.keys(custom).length || Object.keys(custom).some(k=>!styleRules.custom.includes(k)))
          throw Error('段落 custom 只支持 size、line、gap、indent，恢复全文设置请传 null。');
        next.custom=mergeStyle(prior.custom||{},custom);
      }
      // The two inspector controls can write the same metric. As in the UI,
      // an explicit edit supersedes just that competing local value.
      if (next.type==='p' && next.decoration) {
        const values={...next.decoration};
        for(const key of ['size','line','gap']) if (custom===null||Object.hasOwn(custom,key))delete values[key];
        if(Object.keys(values).length)next.decoration=values;
        else delete next.decoration;
      }
    }
    if (patch.center===true && patch.right===true) throw Error('center 和 right 不能同时启用。');
    for (const key of ['center','right']) {
      const other=key==='center'?'right':'center';
      if (Object.hasOwn(patch,key) && typeof patch[key]!=='boolean') throw Error(key+' 须为布尔值。');
      const value=patch[key]??(patch[other]===true?false:prior[key]);
      if (value===undefined) delete next[key];
      else next[key]=value;
    }
    return next;
  }
  function requireText(value,label='',limit=limits.text) {
    if (typeof value!=='string' || value.length>limit) throw Error(label+'须为长度不超过 '+limit+' 的文本。');
    return value;
  }
  function ref(assets,key) {
    if (!validKey(key) || !Object.hasOwn(assets,key)) throw Error('找不到素材键，请先提交原图并检查引用。');
    return key;
  }
  async function inspectPhoto(photo) {
    if (!dict(photo) || typeof photo.dataUrl!=='string' || !imageURL.test(photo.dataUrl)) throw Error('素材须为本地图片。');
    const name=requireText(photo.name,'图片名称',limits.imageName);
    const img=new Image();
    img.src=photo.dataUrl;
    try {await img.decode();} catch {throw Error('图片无法解码，请更换原图。');}
    return {name,dataUrl:photo.dataUrl,width:img.naturalWidth,height:img.naturalHeight};
  }
  async function addMedia(doc,assets={}) {
    if (!dict(assets)) throw Error('素材需按键提交。');
    for (const [key,file] of Object.entries(assets)) {
      if (!validKey(key)) throw Error('素材键限 1–80 个英文字母、数字、下划线或短横线。');
      if (Object.hasOwn(doc.assets,key)) throw Error('已有同名素材，请使用新键，既有图片将保留。');
      doc.assets[key]=await inspectPhoto(file);
    }
  }
  function check(doc) {
    const errors=[],warnings=[...(doc.agentWarnings||[])];
    if (!doc.title.trim()) errors.push('缺少标题');
    if ([...doc.title].length>limits.titleForReview) errors.push('标题超过 64 字，请在编辑器核对');
    if (!doc.blocks.some(b=>b.text.trim()||b.asset||b.pictures?.length)) errors.push('正文为空');
    // A Markdown image slot is an unresolved media reference. Generic words
    // in a title, digest or paragraph aren't indicators of technical validity.
    if (unresolvedMedia(doc).length) errors.push('检测到 Markdown 图片占位。请补充原图或移除占位后再交付。');
    if (!doc.digest.trim()) warnings.push('未填写摘要');
    if ([...doc.digest].length>limits.digestWarning) warnings.push('摘要较长，请在微信核对');
    for (const key of ['wide','square']) {
      const cover=doc.covers[key];
      if (!cover) warnings.push('未设置'+coverName(key)+'封面');
      else {
        const img=doc.assets[cover.asset];
        if (!cover.dataUrl && img?.height && Math.abs(img.width/img.height-limits.coverRatios[key])>.025)
          warnings.push(coverName(key)+'封面比例不符，请核对裁切');
      }
    }
    if (doc.blocks.some(b=>b.type==='html')) warnings.push('HTML 行内样式请在微信保存重开后核对');
    const manual=manualEffectNote(doc);
    if (manual) warnings.push(manual);
    const incompatible=compatibilityWarning(doc);
    if (incompatible) errors.push(incompatible+'旧稿保留原效果，替换前请征得使用者同意。');
    if (doc.blocks.some(b=>b.type==='interactive' && papersailEffects.allowed(b.effect) && !['static','magazine'].includes(b.effect)))
      warnings.push('含交互效果，请保存重开并在手机预览中实测');
    const images=articleAssets(doc);
    if (images.some(key=>!Object.hasOwn(doc.assets,key))) errors.push('正文配图不完整');
    const design=window.papersailDesign.check(doc);
    errors.push(...design.errors);
    warnings.push(...design.warnings);
    return {valid:!errors.length,errors:[...new Set(errors)],warnings:[...new Set(warnings)],imageCount:images.length};
  }
  function brief(doc) {
    return {id:doc.id,revision:doc.revision,title:doc.title,stage:'draft',updated:doc.updated};
  }
  function describeBlock(b) {
    const layout=papersailLayouts.source(b);
    return {...papersailCore.blockIdentity(b,layout),...layout,
      text:b.text,custom:b.custom,center:b.center,right:b.right,rich:b.rich?.source===b.text?b.rich:undefined,
      asset:b.asset,pictures:b.pictures,effect:b.effect,html:b.html,decoration:b.decoration,
      arrangement:b.arrangement,...(b.album?{album:b.album}:{})};
  }
  function describeStyle(doc){
    const baseStyle=Object.fromEntries(Object.entries(doc.style).filter(([k])=>k==='face'||Object.hasOwn(defaults,k)));
    if(!doc.style.classes)return {style:baseStyle};
    const classStyles=papersailCore.design.readClasses(doc.style.classes);
    return {style:papersailCore.design.bodyMetrics({...baseStyle,classes:classStyles}),baseStyle,classStyles};
  }
  function describe(doc) {
    return {...brief(doc),...(doc.edition?{edition:doc.edition}:{}),digest:doc.digest,...describeStyle(doc),blocks:doc.blocks.map(describeBlock),assets:Object.fromEntries(Object.entries(doc.assets).map(([key,item])=>
      [key,{name:item.name,width:item.width,height:item.height}])),
      covers:Object.fromEntries(Object.entries(doc.covers).map(([key,item])=>[key,item.asset])),...check(doc)};
  }
  async function readLocal(id,readOnly=false) {
    if (!validKey(id)) throw Error('需要本地稿件 ID。');
    if (draft?.id===id) {
      if (readOnly) await saveQueue;
      else await save();
      if (storageError || dirty) throw Error(conflict);
      if (draft?.id!==id) throw Error(conflict);
    }
    const doc=await library.read(id);
    if (!doc) throw Error('稿件不存在或已移入回收站，请重新查询稿件库。');
    return doc;
  }
  async function parseHtml(doc,html,whole) {
    const parsed=parsePaperSailHtml(requireText(html,'HTML',limits.html),doc.assets,
      {whole,reuse:new Set(Object.keys(doc.assets))});
    if (parsed.missing.length) throw Error('请用 asset:素材键 引用本地图片，缺少 '+parsed.missing.join('、'));
    for (const [key,item] of Object.entries(parsed.assets)) {
      if (!Object.hasOwn(doc.assets,key)) doc.assets[key]=await inspectPhoto(item);
    }
    doc.agentWarnings=[...new Set([...(doc.agentWarnings||[]),...parsed.warnings])];
    return parsed;
  }
  async function fromBlock(doc,input,prior) {
    if (!dict(input)) throw Error('正文块格式有误。');
    const {type,text='',asset,effect,pictures}=input;
    requireText(text,'段落');
    if (isText(input)) return formatText(block(type,text),input,prior);
    if (['image','profile'].includes(type)) return formatText(block(type,text,ref(doc.assets,asset)),input,prior);
    if (formatKeys.some(k=>Object.hasOwn(input,k)) || Object.hasOwn(input,'rich')) throw Error('仅原生文字区块支持段落排版。');
    if (type==='layout') {
      if (Object.keys(input).some(k=>!['type','preset','values','color'].includes(k)))
        throw Error('排版组件只接收 type、preset、values 和 color。');
      const known=papersailLayouts.source(prior);
      const inherit=known?.preset===input.preset && known;
      if (!dict(input.values)) throw Error('请提供排版组件字段 values。');
      return papersailLayouts.make({preset:input.preset,values:{...inherit?.values,...input.values},
        color:input.color===undefined?inherit?.color:input.color});
    }
    if (type==='html') return (await parseHtml(doc,input.html,true)).blocks[0];
    if (type==='interactive') {
      papersailEffects.requireAllowed(effect);
      if (!Array.isArray(pictures) || pictures.length<limits.picturesMin) throw Error('交互组件需要正确的效果名称和至少两张图。');
      for (const key of pictures) {
        const image=doc.assets[ref(doc.assets,key)];
        if (!image.width || !image.height) {
          const size=await inspectPhoto(image);
          doc.assets[key]=size;
        }
      }
      return {id:uid(),type,text,effect,pictures:[...pictures]};
    }
    throw Error('未知正文块，请先调用 list_components。');
  }
  // The personal library stores reusable structure. Neither an item summary nor
  // a saved recipe may expose source blocks, image bytes or transport receipts.
  function safePartSlot(slot) {
    if (!dict(slot)) throw Error('这个区块暂不支持另存为个人组件。');
    const {type}=slot;
    const arrangement=paperParts.safeArrangement(slot);
    const group=arrangement?{arrangement}:{};
    if (type==='layout') {
      if (!papersailLayouts.find(slot.preset) || typeof slot.color!=='string' || !/^#[a-f0-9]{6}$/i.test(slot.color))
        throw Error('个人组件的版式或颜色无效。');
      return {type,preset:slot.preset,color:slot.color,...group};
    }
    if (type==='interactive') {
      papersailEffects.requireAllowed(slot.effect);
      return {type,effect:slot.effect,...group};
    }
    if (!isText(slot) && !['image','profile'].includes(type)) throw Error('未知个人组件类型。');
    const result={type,decoration:papersailCore.design.paint(slot.decoration||{}),...group};
    if (slot.album!==undefined) {
      if (type!=='image' || arrangement) throw Error('组图格式不正确。');
      result.album=paperPhotoLayout.recipe(slot.album);
    }
    if (slot.center===true) result.center=true;
    else if (slot.right===true) result.right=true;
    if (type==='p' && slot.custom && Object.keys(slot.custom).length) {
      if (!dict(slot.custom) || Object.keys(slot.custom).some(k=>!styleRules.custom.includes(k)))
        throw Error('个人组件的段落设置无效。');
      result.custom=mergeStyle({},slot.custom);
    }
    return result;
  }
  function partInfo(item) {
    if (!item || !validKey(item.id) || !Array.isArray(item.slots) || !item.slots.length || item.slots.length>12)
      throw Error('请重新查询本机个人组件。');
    const slots=item.slots.map(safePartSlot);
    const inputs=slots.map(s=>s.type==='layout'?{values:papersailLayouts.find(s.preset).fields.map(f=>f.key)}:
      s.type==='interactive'?{pictures:'素材键数组',text:'选填'}:
      ['image','profile'].includes(s.type)?{asset:'素材键',text:'选填'}:{text:'必填'});
    return {partId:item.id,name:requireText(item.name,'组件名称',30),slots,inputs};
  }
  async function saveComponent(p,fingerprint) {
    const {id,revision,blockIds,requestId}=p;
    const name=requireText(p.name,'组件名称',30).trim();
    if (!name || /[\u0000-\u001f]/.test(name)) throw Error('请输入单行组件名称。');
    const doc=await readLocal(id,true);
    if (doc.revision!==revision || switching || (draft?.id===id &&
      (draft.revision!==revision || dirty || storageError || committedSerial!==editSerial || papersailWorkspace.composing()))) throw Error(conflict);
    if (pausedAgent()) throw Error('本机 AI 连接已暂停。');
    if (!Array.isArray(blockIds) || !blockIds.length || blockIds.length>12) throw Error('请指定 1–12 个连续区块。');
    const start=doc.blocks.findIndex(b=>b.id===blockIds[0]);
    if (start<0 || !blockIds.every((key,i)=>key===doc.blocks[start+i]?.id))
      throw Error('区块须按原文顺序连续选取，请检查 blockIds。');
    const slots=paperParts.sampleGroup(doc.blocks.slice(start,start+blockIds.length),doc.style).map(safePartSlot);
    const recipe={id:uid(),name,slots,requestId,fingerprint};
    const info=partInfo(recipe);
    paperParts.store(recipe);
    return info;
  }
  async function expandBlock(doc,input) {
    if (input?.type!=='part') return [await fromBlock(doc,input)];
    if (Object.keys(input).some(k=>!['type','partId','items'].includes(k)) || !validKey(input.partId))
      throw Error('个人组件只接收 type、partId 和 items。');
    const {slots,inputs}=partInfo(paperParts.list().find(item=>item.id===input.partId));
    if (!Array.isArray(input.items) || input.items.length!==slots.length)
      throw Error('请按个人组件的顺序为每个位置填写一项 items。');
    const fieldsByIndex=[],idsByIndex=[];
    for (const [i,slot] of slots.entries()) {
      const item=input.items[i],schema=inputs[i];
      if (!dict(item) || Object.keys(item).some(k=>!Object.hasOwn(schema,k))) throw Error('请核对个人组件第 '+(i+1)+' 项的字段。');
      let fields,ids=[];
      if (slot.type==='layout') {
        if (!dict(item.values) || Object.keys(item.values).some(k=>!schema.values.includes(k)))
          throw Error('请按个人组件的版式填写 values。');
        fields=item.values;
      } else {
        fields={text:Object.hasOwn(item,'text')?requireText(item.text,'文字'):''};
        if (slot.type==='interactive') {
          if (!Array.isArray(item.pictures)) throw Error('请提供组图素材键数组。');
          ids=item.pictures.map(key=>ref(doc.assets,key));
          for (const key of ids) {
            const image=doc.assets[key];
            if (!image.width || !image.height) doc.assets[key]=await inspectPhoto(image);
          }
        } else if (['image','profile'].includes(slot.type)) ids=[ref(doc.assets,item.asset)];
      }
      fieldsByIndex.push(fields);
      idsByIndex.push(ids);
    }
    return paperParts.materializeGroup(slots,fieldsByIndex,idsByIndex);
  }
  async function create(params,htmlOnly,previewDesign) {
    const sources=['html','markdown','template','blocks'].filter(k=>Object.hasOwn(params,k));
    if (sources.length!==1 || (htmlOnly&&sources[0]!=='html')) throw Error('请提交且仅提交一种正文来源。');
    if((params.sampleId!==undefined||params.slotValues!==undefined) && sources[0]!=='template')throw Error('样刊只适用于讲座模板。');
    let doc=createDraft();
    await addMedia(doc,params.assets);
    if (sources[0]==='template') {
      const f=params.fields;
      if (params.template!=='lecture'||!dict(f)) throw Error('请检查模板和字段。');
      if(Object.keys(f).some(k=>![...lectureFields.required,...lectureFields.optional].includes(k)))
        throw Error('未知讲座字段，请用 slotValues 单独填写组件。');
      for (const value of Object.values(f)) requireText(value,'讲座信息',limits.templateField);
      const photo=doc.assets[ref(doc.assets,f.photo)];
      const qr=f.qr?doc.assets[ref(doc.assets,f.qr)]:undefined;
      const design=previewDesign||await paperEditions.find(params.sampleId);
      const article=await makeLecture({...f,...slotData(design,params.slotValues),photo,qr,title:params.title,digest:params.digest},design);
      // Keep the submitted asset keys stable for subsequent targeted edits.
      for (const b of article.blocks) {
        if (!b.asset) continue;
        if (article.covers.wide?.asset===b.asset || article.covers.square?.asset===b.asset) continue;
        const match=Object.keys(doc.assets).find(key=>article.assets[b.asset].dataUrl===doc.assets[key].dataUrl);
        if (match) { delete article.assets[b.asset];b.asset=match; }
      }
      Object.assign(article.assets,doc.assets);
      doc=article;
    } else if (sources[0]==='blocks') {
      if (!Array.isArray(params.blocks) || !params.blocks.length) throw Error('请提供正文块。');
      doc.blocks=[];
      for (const b of params.blocks) doc.blocks.push(...await expandBlock(doc,b));
    } else {
      const parsed=sources[0]==='html'?await parseHtml(doc,params.html,false):
        parseManuscript(requireText(params.markdown,'Markdown'),!params.title);
      Object.assign(doc,{title:parsed.title||'',digest:parsed.digest||'',blocks:parsed.blocks});
    }
    doc.fromAgent=true;
    return doc;
  }
  // Work exclusively on the private copy. Even a late error must leave the
  // existing draft, revision, original media, history and receipt unchanged.
  async function editBlocks(doc,changes) {
    if (!Array.isArray(changes) || !changes.length) throw Error('请列出要修改的正文块。');
    const {blocks}=doc;
    const indexOf=id=>{
      const index=typeof id==='string'?blocks.findIndex(b=>b.id===id):-1;
      if (index<0) throw Error('段落或目标位置已变化，请核对 blockId 和 afterId。');
      return index;
    };
    // Resolve against this private, possibly unopened draft. A member's ID
    // identifies its own slot for edits and the full group for insertion.
    const span=at=>blocks[at]?.album?paperPhotoLayout.span(blocks,at):
      blocks[at]?.arrangement?paperTransform.span(blocks,at):{start:at,end:at};
    const replaced=new Set(),moved=new Set();
    let lastAnchor,insertAt;
    for (const change of changes) {
      if (!dict(change)) throw Error('请逐项提交正文修改。');
      const {op,blockId,afterId}=change;
      const keys=Object.keys(change);
      const exact=(...names)=>keys.length===names.length && names.every(k=>Object.hasOwn(change,k));
      if (op==='insert') {
        if (!exact('op','afterId','block')) throw Error('insert 需要 afterId 和 block，插到开头请传 afterId 为 null。');
        const edge=afterId===null?-1:span(indexOf(afterId)).end;
        const anchor=edge<0?null:blocks[edge].id;
        if (lastAnchor!==anchor) insertAt=edge+1;
        const additions=await expandBlock(doc,change.block);
        blocks.splice(insertAt,0,...additions);
        insertAt+=additions.length;
        lastAnchor=anchor;
        continue;
      }
      lastAnchor=undefined;
      const index=indexOf(blockId), b=blocks[index];
      if (op==='move' || op==='delete') {
        if (b.type==='interactive') papersailEffects.requireAllowed(b.effect);
        if (moved.has(blockId) || (op==='delete' && replaced.has(blockId))) throw Error('段落操作重复或冲突，请重新核对。');
        if (op==='delete') {
          if (!exact('op','blockId')) throw Error('delete 仅需 blockId。');
          const {start,end}=span(index);
          blocks.splice(index,1);
          // A surviving single photo is an ordinary picture. Never mutate a
          // block shared with the prior revision, even if this batch aborts.
          if(b.album&&end===start+1){
            const {album,...single}=blocks[start];
            blocks[start]=single;
          }
        } else {
          if (!exact('op','blockId','afterId') || afterId===blockId) throw Error('move 需要 blockId 和 afterId，不能移动到自身之后。');
          const target=afterId===null?-1:indexOf(afterId);
          const source=span(index);
          const inside=source.start<=target&&target<=source.end;
          // Within a group, reorder this member. Crossing the boundary moves
          // the complete contiguous group and leaves the target group intact.
          const {start,end}=inside?{start:index,end:index}:source;
          const edge=inside||target<0?target:span(target).end;
          const items=blocks.splice(start,end-start+1);
          for(const item of items){
            if(moved.has(item.id))throw Error('段落操作重复或冲突，请重新核对。');
            moved.add(item.id);
          }
          const at=edge+1-(edge>end?items.length:0);
          blocks.splice(at,0,...items);
        }
        continue;
      }
      if (op!==undefined) throw Error('未知段落操作，请使用 insert、move、delete 或省略 op 进行替换。');
      if (replaced.has(blockId)) throw Error('同一段落请只提交一次替换。');
      replaced.add(blockId);
      if (keys.length>1 && keys.every(k=>['blockId','text',...formatKeys].includes(k))) {
        if (b.type==='interactive') papersailEffects.requireAllowed(b.effect);
        if (papersailLayouts.source(b)) throw Error('请用 block 指定 layout、preset 和 values。');
        if (b.type==='html') throw Error('HTML 版式请提交本区块的 html。');
        const text=Object.hasOwn(change,'text')?requireText(change.text,'段落'):b.text;
        blocks[index]=formatText({...b,text},change,b);
      } else if (exact('blockId','block') || exact('blockId','html')) {
        const next=await fromBlock(doc,Object.hasOwn(change,'html')?{type:'html',html:change.html}:change.block,b);
        if(Number.isInteger(b.sampleSlot) && papersailLayouts.source(next))next.sampleSlot=b.sampleSlot;
        if(b.album){
          if(change.block?.type!=='image'||next.type!=='image')throw Error('组图内只能原位换图。请在组后插入其他内容，或先在编辑器中拆组。');
          // Keep the position, caption and local presentation when replacing
          // an image. A crop belongs to its original asset, not its successor.
          const picture={...b,asset:next.asset};
          if(Object.hasOwn(change.block,'text')){
            picture.text=next.text;
            if(next.text!==b.text)delete picture.rich;
          }
          if(next.asset!==b.asset){
            delete picture.originalAsset;delete picture.frame;delete picture.cropSettings;
          }
          blocks[index]=picture;
        }else blocks[index]={...next,id:b.id,...(b.role&&b.type===next.type?{role:b.role}:{})};
      } else throw Error('每处替换需要 blockId 和 text、html、block 之一。');
    }
    if (!blocks.length) throw Error('文章至少要保留一个正文块。');
  }
  async function apply(doc,params,tool) {
    if (params.style!==undefined) {
      if (!['create_article','import_html','update_article'].includes(tool)) throw Error('请使用 update_article 调整排版。');
      doc.style=mergeStyle(doc.style,params.style,tool==='update_article');
    }
    for (const field of ['title','digest']) {
      if (Object.hasOwn(params,field)) doc[field]=requireText(params[field],field,limits.metadata).trim();
    }
    if (params.covers!==undefined || tool==='set_cover') {
      if (!dict(params.covers) || !Object.keys(params.covers).length) throw Error('请选择一个封面素材键。');
      for (const [key,asset] of Object.entries(params.covers)) {
        if (!['wide','square'].includes(key)) throw Error('封面仅支持 wide 和 square。');
        doc.covers[key]={asset:ref(doc.assets,asset)};
      }
    }
    if (tool==='update_article' && ['title','digest','covers','changes','assets','style'].every(k=>params[k]===undefined)) {
      throw Error('没有要修改的内容。');
    }
    if (params.changes!==undefined) {
      if (tool!=='update_article') throw Error('请使用 update_article 修改段落。');
      await editBlocks(doc,params.changes);
    }
    return doc;
  }

  async function commit(doc,prior,params,fingerprint,validation,initial) {
    if (switching) throw Error('稿件正在切换，请稍后重试。');
    if (prior && draft?.id===doc.id) {
      if (dirty || storageError || committedSerial!==editSerial || papersailWorkspace.composing() ||
          prior.revision!==draft.revision) throw Error(conflict);
      const busyDialog=document.querySelector('dialog[open]:not(.connect-ui)');
      const editingArticle=document.activeElement?.closest('#article[contenteditable="true"],#article .ProseMirror');
      if (busyDialog || document.body.classList.contains('browsing') ||
          (document.hasFocus() && (editingArticle || document.activeElement?.isContentEditable || document.activeElement?.matches('input,textarea')))) {
        throw Error('此稿正在编辑或预览，请先完成操作并退出输入焦点后再提交。');
      }
    }
    const current=doc.id===draft?.id;
    const editor=document.querySelector('main.workspace');
    if (current) editor.inert=true;
    try {
      if (!await library.receive(doc,prior,params.requestId,fingerprint,true,initial)) throw Error(conflict);
      if (current) {
        checkpoint();
        window.paperStudio?.invalidate?.();
        draft=doc;
        if (!doc.blocks.some(b=>b.id===selected)) selected=doc.blocks[0].id;
        redraw();
        $('saveState').innerHTML=icon('CheckCheck')+'已存本机';
      }
    } finally {
      if (current) editor.inert=false;
    }
    notifyArrival(doc,prior);
    return {...brief(doc),...validation,...papersailCore.blockReceipt(doc,papersailLayouts.source)};
  }

  const blockFields={
    p:['text',...formatKeys],h2:['text',...formatKeys],h3:['text',...formatKeys],quote:['text',...formatKeys],image:['asset','text'],profile:['asset','text'],
    layout:['preset','values','color'],html:['html'],interactive:['effect','pictures','text'],part:['partId','items']
  };
  const core=papersailCore.editions;
  const lectureFields={required:['topic','speaker','date','time','photo'],
    optional:['venue','organizer','intro','bio','outline','registration','qr']};
  function slotFields(design) {
    const layouts=papersailLayouts.describe();
    return (design.slots||[]).map(({preset,bind},index)=>({index,preset,
      ...(bind?{bind,fields:{}}:{fields:layouts.find(l=>l.id===preset).fields})}));
  }
  function slotData(design,values={}) {
    if (!dict(values)) throw Error('slotValues 应为按组件序号填写的对象。');
    const result={},schema=slotFields(design);
    for(const [index,entry] of Object.entries(values)) {
      if(!/^(0|[1-9]\d*)$/.test(index) || !schema[index] || !dict(entry))
        throw Error('请按 slotFields 的序号填写本期组件。');
      if(schema[index].bind)throw Error('组件 '+index+' 已自动绑定，请填写本期资料，勿重复传 slotValues。');
      for(const [key,value] of Object.entries(entry)){
        if(!Object.hasOwn(schema[index].fields,key) || typeof value!=='string' || value.length>5000 || value.includes('\0'))
          throw Error('组件 '+index+' 的字段或文字无效，请核对 slotFields。');
        result['slot'+index+'_'+key]=value;
      }
    }
    return result;
  }
  function sampleInfo(design){
    return {design:core.designOf(design),hasSignature:!!design.signature,slotFields:slotFields(design)};
  }
  function listTemplates(state={items:core.builtins(),defaultId:'brief'},sampleId) {
    const item=state.items.find(s=>s.id===sampleId);
    if(sampleId!==undefined && !item)throw Error('找不到这份样刊，请重新选择。');
    return {samples:state.items.map(({id,design})=>({id,name:design.name,format:design.format,template:'lecture',
      layout:design.layout,scheduleFirst:design.scheduleFirst,hasSignature:!!design.signature,
      autoFields:(design.slots||[]).flatMap(slot=>slot.bind?[slot.bind]:[])})),
      ...(item?{selected:{sampleId,name:item.design.name,...sampleInfo(item.design)}}:{}),
      defaultSampleId:state.defaultId,samplePreview:{tool:'preview_article',fields:['id','revision','sampleId','scheduleFirst'],readOnly:true},
      sampleDesign:{layouts:core.builtins().map(x=>x.id),chapters:core.chapters,appearance:core.choices,
        bindings:core.bindings,
        bindingRules:'slots[].bind 可选，每份资料只绑定一次。跟随资料章节，不与 slotValues 混用。speaker 已包含 bio。agenda 从 intro 中提取独占一行的 09:00｜事项，其余行仍作介绍。outline 读取两列分享内容。无效或过长时保留原文。缺项略过。',
        presets:core.presets,slotSections:['hero',...core.chapters,'signature'],maxSlots:20,
        position:'at 为章节内前置普通块数量，0 章首，-1 章末。slots 整组替换。组件文字用 slotValues 按序号另传。',
        style:'全局样式见 list_components.style。切换 layout 时章节和模块外观重置为对应默认值。',
        preview:'preview_sample',save:'save_sample',signature:'另存不继承署名，固定署名需显式指定。'},
      templates:[{id:'lecture',name:'讲座预告',...lectureFields,hint:'photo 和 qr 是素材键。outline 每行一项，可用「标题｜描述」。'}]};
  }

  async function resolveSample(p,preview=false) {
    let base,source;
    if(p.id!==undefined || p.revision!==undefined) {
      if(p.sampleId!==undefined || !p.id || !p.revision)throw Error('请单独提供 sampleId 或配对的稿件 id 与 revision。');
      const doc=await readLocal(p.id,true);
      if(doc.revision!==p.revision)throw Error(conflict);
      const issue=paperEditions.problem(doc);
      if(issue)throw Error(issue);
      source={id:doc.id,revision:doc.revision};
      base={...paperEditions.currentDesign(doc),slots:lectureDesign.extract(doc)};
    } else base=await paperEditions.find(p.sampleId===undefined?'brief':p.sampleId);
    const patch=p.design===undefined?{}:p.design;
    const style=patch?.style===undefined?base.style:mergeStyle(base.style,patch.style);
    // Rendering an existing recipe as-is must match create_article. A new
    // design or a design extracted from a manuscript never inherits a byline.
    const existing=preview && p.sampleId!==undefined && p.design===undefined;
    const signature=p.signature===undefined?(existing?base.signature:''):p.signature;
    const design=core.composeDesign(base,patch,style,preview?'试排':p.name,signature);
    return {source,design};
  }
  async function previewSample(p) {
    const {design}=await resolveSample(p,true);
    const example=p.fields===undefined;
    if(example && p.assets!==undefined)throw Error('请同时提供讲座字段 fields 和照片素材。');
    const doc=example?await makeLecture({...lectureSampleFields(design,
      p.slotValues===undefined?undefined:slotData(design,p.slotValues)),title:p.title,digest:p.digest},design)
      :await create({...p,template:'lecture'},false,design);
    return {mode:example?'example':'fields',...sampleInfo(design),markup:previewMarkup(doc,p)};
  }
  async function replaySample(result) {
    const item=(await library.editions()).items.find(row=>row.id===result.sampleId);
    return {...result,replayed:true,available:!!item,...(item?{name:item.design.name}:{})};
  }
  async function saveSample(p,fingerprint) {
    const {design,source}=await resolveSample(p);
    const active=()=>localStorage.getItem('papersail-agent-paused')!=='yes' && (!source || draft?.id!==source.id ||
      (!dirty && !storageError && draft.revision===source.revision));
    const result=await library.saveSample(design,{requestId:p.requestId,fingerprint,source,active});
    if(result.replayed)return replaySample(result);
    window.dispatchEvent(new Event('papersail-sample-added'));
    return result;
  }

  function previewMarkup(doc,p) {
    const {view='body',width=390,offset=0}=p;
    if (!['wide','square','body'].includes(view) || !Number.isInteger(width) || width<320 || width>500 || !Number.isSafeInteger(offset)||offset<0)
      throw Error('预览宽度需为 320–500，起点须为非负整数。');
    const cover=view==='body'?null:coverData(doc,view);
    if (!cover && view!=='body') throw Error('此稿尚未设置对应封面。');
    const html=cover?'<img src="'+e(cover)+'" alt="">':(p.proposalId?'':'<h1>'+e(cleanMediaText(doc.title))+'</h1>')+renderArticle(doc);
    return {view,width,offset,html};
  }

  // This channel only stages local designs. Never reuse the article write path:
  // proposals cannot insert, remove or rewrite text, HTML or asset references.
  const smallReceipts=new Map();
  let pendingLayout=null;
  function dismiss(proposalId) {
    if (pendingLayout?.proposalId===proposalId) pendingLayout=null;
  }
  window.paperLayoutProposals=Object.freeze({dismiss});
  const sameOrder=(a,b)=>a.length===b.length && a.every((key,i)=>key===b[i]);
  function imageOptions(blocks) {
    const start=draft.blocks.indexOf(blocks[0]);
    if (blocks.length<2 || blocks.some((b,i)=>draft.blocks[start+i]!==b || b.type!=='image' ||
        b.album || b.arrangement || b.role || b.sampleSlot!=null))
      return {canReorder:false,canGroup:false,reason:'请连续选择至少两张独立单图，避开已有组图、组合和样刊绑定。'};
    // Converting to an interactive block retains only the ordered asset keys.
    // Refuse even unfamiliar per-photo fields instead of silently losing them.
    if (Object.keys(draft.style.classes?.image||{}).length ||
        blocks.some(b=>b.text!=='' || Object.keys(b).some(k=>!['id','type','asset','text'].includes(k))))
      return {canReorder:true,canGroup:false,reason:'图片带有图注、裁切或独立设置。请保留单图，可用 imageOrder 连同设置一起重排。'};
    if (blocks.some(({asset})=>{
      const photo=draft.assets[asset];
      return !photo?.dataUrl || ![photo.width,photo.height].every(n=>Number.isSafeInteger(n) && n>0 && n<=100000);
    })) return {canReorder:true,canGroup:false,reason:'部分原图尺寸不完整，无法合成组图。请保留单图。'};
    return {canReorder:true,canGroup:true};
  }
  function checkOpen(id,revision) {
    if (!id || !revision || !window.paperStudio?.selection || switching ||
        document.body.matches('.in-library,.browsing') || !draft)
      throw Error('请先在纸帆打开一篇已保存的稿件。');
    if (dirty || storageError || committedSerial!==editSerial || draft.id!==id ||
        draft.revision!==revision || papersailWorkspace.composing()) throw Error(conflict);
    if (pausedAgent()) throw Error('本机 AI 连接已暂停。');
  }
  async function activeSelection() {
    await saveQueue;
    const id=draft?.id,revision=draft?.revision;
    checkOpen(id,revision);
    const {blockIds,text}=window.paperStudio.selection()||{};
    if (!Array.isArray(blockIds) || !blockIds.length) throw Error('请先选择正文中的文字、组件或组图。');
    if (blockIds.length>100) throw Error('一次可试排 1–100 个区块，请缩小选择范围。');
    const scope=new Set(blockIds);
    const blocks=draft.blocks.filter(b=>scope.has(b.id));
    if (blocks.length!==blockIds.length) throw Error(conflict);
    return {...brief(draft),blockIds:blocks.map(b=>b.id),blocks:blocks.map(describeBlock),...describeStyle(draft),
      ...(blocks.every(b=>b.type==='image')?{imageSelection:imageOptions(blocks)}:{}),
      ...(typeof text==='string' && text?{selectedText:text}:{})};
  }
  function formatOnly(b,change) {
    const keys=Object.keys(change).filter(k=>k!=='blockId');
    const permitted=allowed=>keys.length && keys.every(k=>allowed.includes(k));
    const decorate=next=>{
      if (!Object.hasOwn(change,'decoration')) return next;
      const patch=change.decoration;
      const allowed=styleRules.trialDecoration[b.type==='image'?'image':'text'];
      if (patch===null) delete next.decoration;
      else {
        if (!dict(patch) || !Object.keys(patch).length || Object.keys(patch).some(k=>!Object.hasOwn(allowed,k)))
          throw Error('请核对当前区块允许使用的 decoration 样式属性。');
        next.decoration={...next.decoration,...papersailCore.design.paint(patch)};
        if (next.custom) {
          next.custom={...next.custom};
          for(const key of ['size','line','gap']) if(Object.hasOwn(patch,key))delete next.custom[key];
          if(!Object.keys(next.custom).length)delete next.custom;
        }
      }
      return next;
    };
    if (b.type==='image' && permitted(['decoration'])) return decorate({...b});
    if (isText(b) && permitted(['type','decoration',...formatKeys])) {
      const type=Object.hasOwn(change,'type')?change.type:b.type;
      if (!isText({type}) || (type!=='p' && change.custom!=null))
        throw Error('文字类型可用 p、quote、h2、h3，custom 仅适用于 p。');
      return decorate(formatText({...b,type},change,b));
    }
    if (b.type==='interactive' && permitted(['effect','pictures'])) {
      papersailEffects.requireAllowed(b.effect);
      const next={...b};
      if (Object.hasOwn(change,'effect')) {
        papersailEffects.requireAllowed(change.effect);
        next.effect=change.effect;
      }
      if (Object.hasOwn(change,'pictures')) {
        if (!Array.isArray(change.pictures) || !change.pictures.every(k=>typeof k==='string') ||
            !sameOrder([...b.pictures].sort(),[...change.pictures].sort()))
          throw Error('仅可调整同一组图内原有照片的顺序。');
        next.pictures=[...change.pictures];
      }
      return next;
    }
    const layout=papersailLayouts.source(b);
    if (layout && permitted(['color'])) {
      if (typeof change.color!=='string' || !/^#[0-9a-f]{6}$/i.test(change.color)) throw Error('组件颜色请用 #RRGGBB。');
      const next=papersailLayouts.make({...layout,color:change.color});
      if (next.text!==b.text) throw Error('这个组件与当前渲染结果存在差异，原组件已保留。');
      return {...b,layout:next.layout,html:next.html};
    }
    throw Error('局部试排只可设置文字类型和段落格式、组件颜色、组图正式效果与照片顺序。');
  }
  function makeVariant(spec,scope,names,imageSelection) {
    if (!dict(spec) || Object.keys(spec).some(k=>!['name','changes','imageOrder','imageEffect'].includes(k)) ||
        !Array.isArray(spec.changes) || (!spec.changes.length && !Object.hasOwn(spec,'imageOrder') &&
          !Object.hasOwn(spec,'imageEffect')) || spec.changes.length>scope.size)
      throw Error('每个方案需要 name 和选择范围内的 changes。');
    const name=requireText(spec.name,'方案名',32).trim();
    if (!name || /[\u0000-\u001f<>]/.test(name) || names.has(name)) throw Error('请提供不重复的单行方案名，限 32 字。');
    names.add(name);
    const grouping=Object.hasOwn(spec,'imageEffect');
    if (grouping) {
      papersailEffects.requireAllowed(spec.imageEffect);
      if (spec.changes.length) throw Error('用 imageEffect 合成组图时请传 changes:[]，可同时指定 imageOrder。');
      if (!imageSelection?.canGroup) throw Error(imageSelection?.reason || '合成组图请只选择连续、独立的单图。');
    }
    const patches=new Map();
    for (const change of spec.changes) {
      if (!dict(change) || !scope.has(change.blockId) || patches.has(change.blockId))
        throw Error('每个区块只可调整一次，请核对所选的 blockId。');
      patches.set(change.blockId,change);
    }
    const blocks=draft.blocks.map(b=>patches.has(b.id)?formatOnly(b,patches.get(b.id)):b);
    if (grouping || Object.hasOwn(spec,'imageOrder')) {
      const order=Object.hasOwn(spec,'imageOrder')?spec.imageOrder:[...scope];
      const start=blocks.findIndex(b=>scope.has(b.id));
      if (!imageSelection?.canReorder || !Array.isArray(order) || order.length!==scope.size ||
          new Set(order).size!==scope.size || order.some(id=>!scope.has(id)))
        throw Error('imageOrder 仅接受所选连续、独立单图的完整区块 ID 排列。');
      const pictures=new Map(blocks.slice(start,start+scope.size).map(b=>[b.id,b]));
      const ordered=order.map(id=>pictures.get(id));
      if (grouping) {
        // Keep the first source ID as a stable anchor for scoped previews and undo.
        const group={id:blocks[start].id,type:'interactive',text:'',effect:spec.imageEffect,
          pictures:ordered.map(b=>b.asset)};
        blocks.splice(start,scope.size,group);
        return {name,blocks,imageOrder:order};
      }
      blocks.splice(start,scope.size,...ordered);
    }
    return {name,blocks};
  }
  async function propose(p,fingerprint) {
    const {id,revision,blockIds,requestId}=p;
    const selection=await activeSelection();
    checkOpen(id,revision);
    if (!Array.isArray(blockIds) || !sameOrder(blockIds,selection.blockIds))
      throw Error('选择范围已变，请先重新调用 get_selection。');
    if (!Array.isArray(p.variants) || !p.variants.length || p.variants.length>3)
      throw Error('请提供 1–3 个试排方案。');
    const scope=new Set(blockIds),names=new Set();
    const variants=p.variants.map(spec=>makeVariant(spec,scope,names,selection.imageSelection));
    const proposalId=uid();
    const proposal={id,revision,proposalId,blockIds,variants};
    // A half-applied or rejected batch never reaches the document or history.
    if (typeof window.paperStudio.propose!=='function' ||
        window.paperStudio.propose(structuredClone(proposal))===false)
      throw Error('工作台暂时无法接收方案，请先完成当前操作。');
    // The independent preview keeps only the selected blocks, no image bytes.
    pendingLayout={id,revision,proposalId,variants:variants.map(v=>
      structuredClone(v.blocks.filter(b=>scope.has(b.id))))};
    const result={id,revision,proposalId,blockIds,saved:false,
      variants:variants.map(({name},index)=>({variant:index+1,name}))};
    smallReceipts.set(requestId,{fingerprint,result});
    if (smallReceipts.size>32) smallReceipts.delete(smallReceipts.keys().next().value);
    return {...result,available:true};
  }
  async function previewLayout(p) {
    await saveQueue;
    const {id,revision,proposalId,variant}=p;
    checkOpen(id,revision);
    const plan=pendingLayout;
    if (!plan || plan.id!==id || plan.revision!==revision || plan.proposalId!==proposalId)
      throw Error('试排方案已失效或已关闭。');
    if (!Number.isInteger(variant) || variant<1 || variant>plan.variants.length ||
        p.sampleId!==undefined || p.scheduleFirst!==undefined || (p.view!==undefined && p.view!=='body'))
      throw Error('请指定已返回的方案编号 variant，局部试排仅支持正文。');
    const doc={...draft,blocks:plan.variants[variant-1]};
    return {...brief(doc),proposalId,variant,markup:previewMarkup(doc,p)};
  }

  function listComponents(connected=false) {
    return {blockContract:2,blockResult:'type 表示编辑类型，storedType 表示存储类型。重放时 appliedRevision 表示首次应用版本，requiresRead 为 true 时请重新读取当前稿件。',
      personal:connected?paperParts.list().map(partInfo):[],
      personalInput:'已连接时可用 save_component 从 1–12 个连续块另存设计。新建或 insert 可传 {type:"part",partId,items}，按 inputs 顺序填入新字段。写入后展开为普通可编辑块。',
      types:Object.keys(blockFields),layouts:papersailLayouts.describe(),
      layoutInput:'type 为 layout，preset 取 layouts.id，values 为该版式对应的文本字段对象，color 可选 #RRGGBB。同一预设原位修改保留未提供字段。rows 每行 左列｜右列。percent 为 0 到 100 的数字字符串。',
      style:styleRules,operations:['insert','move','delete'],
      editing:'原位替换传 blockId 和 text、html、block 之一。文字区块的 custom、center、right 可单独修改或与 text 同改。rich 只读，改动 text 会清除该块原有行内标记。insert 需要 afterId、block。move 需要 blockId、afterId。delete 需要 blockId。afterId 为 null 时放在开头。连续插入同一位置保持请求顺序。静态组图和组合排版可从 get_article 的 album.group 和 arrangement.group 识别。插到任一成员之后即插到组尾。组内 move 调整单张顺序，跨组 move 移动整组。delete 仅删除指定图片，剩一张时自动还原为独立图片。组内只可原位换图或修改图注。',
      safeHtml:papersailHtml.describe(),
      effects:papersailEffects.stable.map(id=>({id,name:labEffects[id][0],hint:labEffects[id][1]})),
      html:'行内样式，图片 src="asset:素材键"，仅本地图片。素材键限字母、数字、短横线或下划线。'};
  }

  function capabilities(state) {
    return {
      components:listComponents(),...listTemplates(state),limits,
      compatibility:{
        scope:'微信草稿保存后手机预览的样稿实测。仅通过的效果可新建，其他样式须按稿复测。',
        passed:[...papersailEffects.stable],
        blocked:papersailEffects.experimental.map(id=>({id,name:labEffects[id][0],alternative:papersailEffects.alternatives[id]})),
        existing:'保留旧稿已有实验效果。技术校验会报告未替换的实验效果。'
      },
      articles:{
        selection:{read:'get_selection',propose:'propose_layouts',preview:'preview_article',
          maxVariants:3,maxBlocks:100,scope:'以当前选中的完整区块为单位。正文原文、素材、稿件版本不变，只有用户可应用方案。',
          changes:'原生文字可调整 type、custom、center、right，文字和单图可设 decoration，排版组件可设 color，组图可设正式 effect、原 pictures 的排列。连续单图可用 imageOrder 按区块 ID 重排。',
          decoration:'试排作用于完整区块。字段和范围见 list_components.style.trialDecoration。accent 只改装饰色，before、gap 分别为段前与段后间距，bookends 为居中短线。传 null 清除 decoration。',
          imageEffect:'当 get_selection.imageSelection.canGroup 为 true，可传 variants[].imageEffect（list_components.effects 的 id）及 changes:[] 合成一组可编辑组图。可另传 imageOrder。若只有 canReorder 为 true，保留单图及各自的图注、裁切和设置。',
          previewParams:['id','revision','proposalId','variant'],lifetime:'仅保留本次打开的最新一组方案。关闭、切换或改稿后重新读取。'},
        sources:['blocks','markdown','html','template'],sourceCount:1,
        blockFields,optionalText:['image','profile','interactive'],
        images:'assets 为素材键到 {path} 的映射。covers.wide 和 covers.square 引用已有或本次新增的键。Markdown 图片语法会转成占位文字。',
        access:'连接后可读写本机稿件库，get_article 返回素材元数据。回收站仅可列出和恢复，无法永久删除。',
        library:'list_articles 返回当前稿件 ID、内部稿名、folderId 与 locationVersion。复制或新建可给 alias 和 folderId。open_article 仅在明确要求时切换显示。',
        writes:'新操作使用新 requestId。同一操作同参数重试返回 replayed。修改已有稿件须提供 id 和最新 revision，冲突需重新读取。',
        readOnlyBlockFields:['rich'],
        wechatAccess:false
      }
    };
  }

  function locationOf(row) {
    return {alias:row.alias||'',folderId:row.folderId||'',locationVersion:row.locationVersion||'initial',trash:!!row.trashedAt};
  }
  async function listLibrary(tool,p) {
    if(draft) await save();
    if(dirty||storageError) throw Error(conflict);
    const {folders,rows}=await library.inventory();
    const live=rows.filter(r=>!r.trashedAt);
    if(tool==='list_folders') return {
      folders:folders.map(f=>({...f,count:live.filter(r=>r.folderId===f.id).length})),
      loose:live.filter(r=>!r.folderId).length
    };
    const {limit=100,offset=0,query='',folderId,trash=false}=p;
    if(!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(offset)||offset<0||typeof trash!=='boolean')
      throw Error('请检查 limit、offset 和 trash。');
    const term=requireText(query,'搜索词',256).trim().toLowerCase();
    const filtered=rows.filter(r=>!!r.trashedAt===trash && (folderId===undefined || (r.folderId||'')===folderId) &&
      (!term||[r.alias,r.title,r.snippet].some(v=>v?.toLowerCase().includes(term))));
    return {currentId:draft?.revision?draft.id:null,total:filtered.length,nextOffset:offset+limit<filtered.length?offset+limit:null,
      articles:filtered.slice(offset,offset+limit).map(r=>({...brief(r),...locationOf(r)}))};
  }
  async function organizeLibrary(tool,p,fingerprint) {
    const {action,requestId,id,folderId,currentName,locationVersion,revision}=p;
    if (switching || pausedAgent()) throw Error('正在切换稿件或连接已暂停。');
    const config={requestId,fingerprint,revision,currentName,locationVersion};
    if (tool==='manage_folder') {
      if (!['create','rename','remove'].includes(action)) throw Error('未知文件夹操作。');
      if(action!=='create'&&(!validKey(folderId)||typeof currentName!=='string'||!currentName)) throw Error('请提交文件夹 ID 和当前名称。');
      const value=action==='remove'?'':requireText(p.name,'文件夹名称',60).trim();
      await library.organize(({create:'addFolder',rename:'renameFolder',remove:'removeFolder'})[action],
        action==='create'?uid():folderId,value,config);
    } else {
      if (!validKey(id)||!validKey(revision)||!validKey(locationVersion)||!['rename','move','trash','restore'].includes(action))
        throw Error('请核对稿件 ID、版本和整理操作。');
      if (draft?.id===id) {
        if (action==='trash') throw Error('不能移除正在打开的稿件，请先返回稿件库。');
        await save();
        if (dirty||storageError) throw Error(conflict);
      }
      let value;
      if (action==='rename') value=requireText(p.alias,'稿名',160).trim();
      if (action==='move') {
        if (folderId!==''&&!validKey(folderId)) throw Error('需要目标文件夹 ID。');
        value=folderId;
      }
      await library.organize(action,id,value,config);
    }
    await shelf.syncLibrary();
    return (await library.receipt(requestId)).result;
  }
  async function openLocal(id) {
    await shelf.syncLibrary();
    const doc=await readLocal(id,true);
    if(switching || document.body.classList.contains('browsing') ||
       document.querySelector('dialog[open]:not(.connect-ui)') ||
       (document.hasFocus() && (document.activeElement?.isContentEditable || document.activeElement?.matches('input,textarea'))))
      throw Error('请先结束当前操作，再打开稿件。');
    if (draft?.id!==id) {
      if (dirty || storageError || (draft&&!draft.revision)) throw Error('请先完成当前稿件的编辑。');
      await openDraft(doc);
    }
    if(draft?.id!==id) throw Error('无法打开稿件，请在稿件库重试。');
    $('agentNotice').hidden=true;
    return {...brief(draft),opened:true};
  }
  async function dispatch({tool,params:p,fingerprint,connected=false}) {
    if (localStorage.getItem('papersail-agent-paused')==='yes') throw Error('本机 AI 连接已暂停，请在纸帆中开启。');
    if (tool==='get_capabilities') {
      if (Object.keys(p).length) throw Error('get_capabilities 仅接受空对象。');
      return capabilities(connected?await library.editions():undefined);
    }
    if (tool==='list_templates') return listTemplates(connected?await library.editions():undefined,p.sampleId);
    const scopedPreview=tool==='preview_article' && (p.proposalId!==undefined || p.variant!==undefined);
    if ((tool==='get_selection'||tool==='propose_layouts'||tool==='save_component'||scopedPreview ||
        (Array.isArray(p.blocks)&&p.blocks.some(b=>b?.type==='part')) ||
        (Array.isArray(p.changes)&&p.changes.some(c=>c?.block?.type==='part'))) && !connected)
      throw Error('请先连接纸帆。');
    if (tool==='get_selection') return activeSelection();
    if (scopedPreview) return previewLayout(p);
    if ((tool==='preview_sample'||tool==='save_sample') && !connected) throw Error('请先连接纸帆。');
    if (tool==='preview_sample')return previewSample(p);
    if (tool==='list_components') return listComponents(connected);
    if (tool==='list_articles'||tool==='list_folders') return listLibrary(tool,p);
    if (tool==='open_article') return openLocal(p.id);
    if (['get_article','validate_article','preview_article'].includes(tool)) {
      const preview=tool==='preview_article';
      let doc=await readLocal(p.id,tool==='validate_article'||preview);
      if(preview && p.revision!==undefined && doc.revision!==p.revision)throw Error(conflict);
      if(preview && (p.sampleId!==undefined || p.scheduleFirst!==undefined)){
        if(p.scheduleFirst!==undefined && typeof p.scheduleFirst!=='boolean')throw Error('请用布尔值指定时间栏顺序。');
        const design=p.sampleId===undefined?paperEditions.currentDesign(doc):await paperEditions.find(p.sampleId);
        const style=['brief','card'].includes(p.sampleId)?paperEditions.currentDesign(doc).style:design.style;
        doc=paperEditions.trial(doc,{...design,style},p.scheduleFirst);
      }
      if (tool==='get_article') {
        const row=(await library.list()).find(r=>r.id===doc.id);
        if (!row || row.revision!==doc.revision) throw Error(conflict);
        const data=describe(doc),pending=unresolvedMedia(doc);
        if(pending.length){
          data.pendingImages=pending;
          data.title=cleanMediaText(data.title);data.digest=cleanMediaText(data.digest);
          data.blocks=data.blocks.map(readerBlock);
        }
        return {...data,...locationOf(row)};
      }
      if (tool==='validate_article') return {...brief(doc),...check(doc)};
      return {...brief(doc),markup:previewMarkup(doc,p)};
    }
    if (!p.requestId || typeof p.requestId!=='string' || !p.requestId.trim() || p.requestId.length>limits.requestId) throw Error('需要 1–160 字符的唯一 requestId。');
    const staged=smallReceipts.get(p.requestId);
    if (staged) {
      if (tool!=='propose_layouts' || staged.fingerprint!==fingerprint) throw Error('requestId 已用于不同的操作，请更换。');
      const r=staged.result;
      return {...r,replayed:true,available:r.proposalId===pendingLayout?.proposalId && draft?.id===r.id &&
        draft?.revision===r.revision && !dirty && !storageError && committedSerial===editSerial};
    }
    // Enforce the same policy for older MCP clients and direct socket callers.
    papersailEffects.guardInput(p);
    const existing=await library.receipt(p.requestId);
    if (existing) {
      if (existing.fingerprint!==fingerprint) throw Error('requestId 已用于不同的操作，请更换。');
      if(tool==='save_sample')return replaySample(existing.result);
      if(existing.result) return {...existing.result,replayed:true};
      const doc=await readLocal(existing.id);
      return {...brief(doc),replayed:true,...papersailCore.blockReceipt(doc,papersailLayouts.source,existing.revision),...check(doc)};
    }
    let savedPart;
    try {
      savedPart=window.paperParts?.list().find(item=>item?.requestId===p.requestId);
    } catch(error) {
      // Damage to a local recipe must not block unrelated document writes.
      if (tool==='save_component') throw error;
    }
    if (savedPart) {
      if (tool!=='save_component' || savedPart.fingerprint!==fingerprint) throw Error('requestId 已用于不同的操作，请更换。');
      return {...partInfo(savedPart),replayed:true};
    }
    if (tool==='propose_layouts') return propose(p,fingerprint);
    if (tool==='save_component') {
      const pending=saveComponent(p,fingerprint);
      agentCommit=pending.then(()=>{},()=>{});
      return pending;
    }
    if(['save_sample','manage_folder','organize_article'].includes(tool)) {
      const pending=tool==='save_sample'?saveSample(p,fingerprint):organizeLibrary(tool,p,fingerprint);
      agentCommit=pending.then(()=>{},()=>{});
      return pending;
    }
    const isNew=['create_article','import_html'].includes(tool),copy=tool==='duplicate_article';
    const prior=isNew?null:await readLocal(p.id);
    if (prior && prior.revision!==p.revision) throw Error(conflict);
    let doc,initial;
    if(isNew||copy) {
      const {folders,rows}=await library.inventory();
      const row=copy&&rows.find(r=>r.id===p.id&&!r.trashedAt);
      if(copy&&!row) throw Error(conflict);
      const folderId=p.folderId===undefined?row?.folderId||'':p.folderId;
      if(folderId!==''&&!folders.some(f=>f.id===folderId)) throw Error('目标文件夹不存在，请重新查询。');
      const fallback=copy?(row.alias||row.title||'未命名推文').slice(0,154)+' · 副本':'';
      const alias=p.alias===undefined?fallback:requireText(p.alias,'稿名',160).trim();
      initial={folderId,alias,source:prior};
    }
    if (copy) {
      doc={...prior,id:uid(),fromAgent:true};
      for(const key of ['revision','previous']) delete doc[key];
    } else if (isNew) doc=await create(p,tool==='import_html');
    else {
      doc={...prior,blocks:prior.blocks.slice(),assets:{...prior.assets},covers:{...prior.covers}};
      if (tool==='add_assets' && (!dict(p.assets)||!Object.keys(p.assets).length)) throw Error('请提交至少一张原图。');
      await addMedia(doc,p.assets);
    }
    await apply(doc,p,tool);
    doc.updated=doc.agentArrival=Date.now();
    const validation=check(doc);
    if (localStorage.getItem('papersail-agent-paused')==='yes') throw Error('本机 AI 连接已暂停。');
    const pending=commit(doc,copy?null:prior,p,fingerprint,validation,initial);
    agentCommit=pending.then(()=>{},()=>{});
    return pending;
  }
  window.papersail.onAgent(dispatch).catch(()=>toast('本机 AI 连接暂不可用'));
}
