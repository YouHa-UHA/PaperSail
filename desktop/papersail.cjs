#!/usr/bin/env node
'use strict';

// Standalone executable and stdio MCP server. No HTTP listener, desktop automation,
// session data or dependency on a system Node installation in the packaged app.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const effects = require('../extension/effects.js');
const {version,endpoint:socketPath,connector,winAI}=require('./product.cjs');
const info = { name:connector, title:'纸帆', version };
const instructions = '纸帆通过已连接的工具操作本机稿件库。get_capabilities 查询运行版本、工具、格式和微信兼容性。每次写入带唯一 requestId，修订以 get_article 的 id、revision 为准。get_selection 读取当前选择，propose_layouts 仅提交候选版式，应用由用户决定。list_components 查询个人组件，save_component 仅存设计。list_templates 查询样刊设计，preview_sample 只读试排，save_sample 另存本机样刊。validate_article 检查技术兼容性，preview_article 提供本地 PNG。无法操作微信。';
const access=require('./access.cjs');
// Snapshot a grant once for the lifetime of a stdio session. A disconnected
// session cannot acquire the replacement grant by simply retrying a request.
let link;
const MiB = 1024 * 1024;
const maxAssets = 40 * MiB, maxMessage = 60 * MiB;
const record = x => x && typeof x === 'object' && !Array.isArray(x);
// WorkBuddy 5.13.2 checks each MCP content item as a JSON value of at most
// 256 KiB, including base64 expansion and the image envelope.
const imageContent=data=>({type:'image',mimeType:'image/png',data});
const workBuddyItemBytes=256*1024;
const workBuddyPngBytes=3*Math.floor((workBuddyItemBytes-Buffer.byteLength(JSON.stringify(imageContent(''))))/4);
const previewUnavailable='预览超出 WorkBuddy 的大小限制，请打开纸帆查看。原稿和原图未改动。';
function toolContent(name,data,client){
  const {png,...metadata}=record(data)?data:{};
  let image=png&&imageContent(png);
  const workBuddyPreview=client==='workbuddy'&&['preview_article','preview_sample'].includes(name);
  // An older running editor may not resize the preview. Check the actual wire format too.
  if(workBuddyPreview&&image&&Buffer.byteLength(JSON.stringify(image))>workBuddyItemBytes){
    image=null;
    delete metadata.previewImage;
    Object.assign(metadata,{previewUnavailable:true,previewNotice:previewUnavailable});
  }
  const text={type:'text',text:JSON.stringify(png?metadata:data)};
  if(workBuddyPreview&&Buffer.byteLength(JSON.stringify(text))>workBuddyItemBytes){
    return [{type:'text',text:JSON.stringify({previewUnavailable:true,previewNotice:previewUnavailable})}];
  }
  return image?[text,image]:[text];
}
const string = {type:'string'};
const field = description => ({...string,description});
const object = (properties,required=[]) => ({type:'object',properties,required,additionalProperties:false});
const list = items => ({type:'array',items});
const id = field('纸帆返回的本地稿件 ID。');
const requestId = field('本次提交的唯一标识。仅在原样重试同一提交时复用。');
const revision = field('get_article 返回的当前版本。遇到冲突请先重新读取，保留人工修改。');
const edit = {id,revision,requestId}, editKeys = Object.keys(edit);
const assets = {
  type:'object', description:'素材键映射到本地图片。MCP 请传绝对路径，CLI 参数文件支持相对路径。原图合计上限 40 MiB。',
  additionalProperties:object({path:field('PNG、JPEG、GIF 或 WebP 的本地文件路径。')},['path'])
};
const covers = object({wide:field('横版封面素材键，比例 2.35∶1。'),square:field('方形封面素材键。')});
const html = field('受支持的 HTML 片段。图片用 <img src="asset:素材键">，不使用远程链接或脚本。');
const fields = object({
  topic:string,speaker:string,date:string,time:string,photo:field('主讲人照片素材键。'),
  venue:string,organizer:string,bio:string,intro:string,outline:string,registration:string,qr:field('报名二维码素材键。')
},['topic','speaker','date','time','photo']);
const style = {
  ...object({
    theme:{type:'string',enum:['classic','essay','event'],description:'学术蓝、人文志、青松集。指定主题时默认使用对应主题色，可同时传 color 覆盖。'},
    face:{type:'string',enum:['sans','song'],description:'系统字体或宋体。未指定时沿用原设置，未设字体的稿件跟随主题。'},
    color:{type:'string',pattern:'^#[0-9A-Fa-f]{6}$',description:'主题色 #RRGGBB。'},
    size:{type:'integer',minimum:13,maximum:22,description:'正文字号，单位 px。'},
    line:{type:'number',minimum:1.3,maximum:2.5,description:'行高倍数，步长 0.05。'},
    gap:{type:'integer',minimum:0,maximum:40,multipleOf:2,description:'段间距，单位 px。'},
    inset:{type:'integer',minimum:0,maximum:32,multipleOf:2,description:'两侧留白，单位 px。'},
    indent:{type:'boolean',description:'普通段落首行缩进两字。'}
  }),
  minProperties:1,description:'只提交要改的项目。新稿设置基础版式。修改已有稿时，除 theme 和 color 外均只更新正文设置，保留逐段手调和 HTML 块的行内样式。'
};
const sampleId=field('list_templates 返回的样刊 ID。');
const signature={type:'string',maxLength:48,description:'仅明确指定时保留的固定署名，默认空白。'};
const sampleDesign=object({
  layout:{type:'string',enum:['brief','card']},
  order:{...list(string),uniqueItems:true,minItems:5,maxItems:5,description:'list_templates.sampleDesign.chapters 的完整排列。'},
  appearance:{...object({heading:string,date:string,portrait:string,divider:string,panel:string}),
    description:'可部分设置。枚举见 list_templates.sampleDesign.appearance。'},
  style,slots:{...list(object({preset:field('list_components.layouts 中的组件 ID。'),
    section:field('组件所属章节，见 list_templates.sampleDesign.slotSections。'),
    bind:{type:'string',enum:['schedule','speaker','intro','bio','agenda','outline','registration','organizer'],
      description:'可选的自动填入来源，可用搭配见 list_templates.sampleDesign.bindings。绑定后按来源章节排版，不再传本期 slotValues。'},
    at:{type:'integer',minimum:-1,maximum:10000,description:'-1 章末，0 章首，正数为前面的普通块数。默认章末。'},
    color:style.properties.color},['preset','section'])),maxItems:20,description:'完整替换组件位置列表。不含文字、图片、HTML。'}
});
const sampleBase={sampleId,id,revision,design:sampleDesign,signature};
const slotValues={type:'object',description:'仅用于手填组件。用样刊中从 0 起算的组件序号做键，值为对应字段对象。见 list_templates 的 selected.slotFields。',
  additionalProperties:{type:'object',additionalProperties:string}};
const dimensions={view:{type:'string',enum:['body','wide','square']},
  width:{type:'integer',minimum:320,maximum:500},offset:{type:'integer',minimum:0,description:'正文起点，单位为像素。'}};
const custom = object(Object.fromEntries(['size','line','gap','indent'].map(k=>[k,style.properties[k]])));
const format = {
  custom:{...custom,type:['object','null'],minProperties:1,description:'局部排版，仅在 p 段落生效。只改指定项，传 null 恢复继承全文。'},
  center:{type:'boolean',description:'文字区块居中。'},
  right:{type:'boolean',description:'文字区块右对齐。与 center 互斥。'}
};
const block = object({
  type:{type:'string',enum:['p','h2','h3','quote','image','profile','interactive','html','layout','part']},
  partId:field('个人组件 ID。type 为 part 时，按 list_components.personal 的顺序提供 items，仅用于新稿或插入。'),
  items:{...list(object({text:string,asset:string,pictures:list(string),
    values:{type:'object',additionalProperties:string}})),minItems:1,maxItems:12,
    description:'每个位置一项。文字用 text，图片或人物卡用 asset，组图用 pictures，排版组件用 values。'},
  preset:field('排版组件 ID，见 list_components.layouts。'),
  values:{type:'object',additionalProperties:string,description:'当前 preset 的具名文本字段，原位替换同一版式时可只传改动字段。'},
  color:style.properties.color,
  text:string,...format,asset:field('图片或人物卡的素材键。'), html,
  pictures:list(field('按展示顺序排列的素材键。')),
  effect:{type:'string',enum:effects.stable,description:'仅可使用正式组件。交互组件从 list_components 选择，按顺序提供至少两张本地图片。'}
},['type']);
const folderId=field('list_folders 中的文件夹 ID，空字符串表示未分类。');
const alias=field('稿件库内名称，最长 160 字。留空跟随微信标题。');
const initial={folderId,alias};
const article = {requestId,title:string,digest:string,assets,covers,style};
const change = {
  ...object({
    op:{type:'string',enum:['insert','move','delete'],description:'插入、移动或删除。原位替换省略 op。'},
    blockId:field('修改、移动或删除的现有段落 ID。插入时省略。'),
    afterId:{type:['string','null'],description:'插入或移动到指定段落 ID 之后。传 null 放到开头。'},
    text:string,html,block,...format
  }),
  description:'替换传 blockId 和 text、html、block 之一。原生文字块允许单改 custom、center、right 或与 text 同改。insert 传 afterId、block。move 传 blockId、afterId。delete 只传 blockId。'
};
const blockIds = {...list(string),minItems:1,maxItems:100,uniqueItems:true};
const formatChange = object({
  blockId:field('当前选择内的一个区块 ID。每个区块只能调整一次。'),
  type:{type:'string',enum:['p','quote','h2','h3'],description:'仅转换原生文字类型，保留文字与行内格式。'},
  ...format,
  decoration:{...object({
    color:style.properties.color,accent:{...style.properties.color,description:'装饰线或色块颜色，不改变文字颜色。'},
    size:{type:'number',minimum:12,maximum:40},weight:{type:'integer',enum:[400,500,600,700,800]},
    before:{type:'number',minimum:0,maximum:60,description:'段前间距，单位为 px。'},
    tracking:{type:'number',minimum:0,maximum:8},gap:{type:'number',minimum:0,maximum:60},
    rule:{type:'string',enum:['plain','side','bar','framed','tint','bookends'],description:'bookends 为居中短线。'},face:style.properties.face,
    radius:{type:'number',minimum:0,maximum:48},width:{type:'number',minimum:30,maximum:100}
  }),type:['object','null'],minProperties:1,description:'原生文字可调 color、accent、size、weight、tracking、before、gap、rule、face。单图可调 width、radius、gap。gap 是段后间距。null 清除该块的 decoration。'},
  color:{...style.properties.color,description:'排版组件主题色，保留 preset 和所有原有字段。'},
  effect:{type:'string',enum:effects.stable,description:'现有组图可切换的正式效果。'},
  pictures:{...list(string),description:'同一组图内的所有原素材键，只调整顺序，保留重复项。'}
},['blockId']);
const variantSpec = object({
  name:{type:'string',minLength:1,maxLength:32},
  changes:{...list(formatChange),maxItems:100,description:'只列要调整的区块。使用 imageEffect 或仅调整 imageOrder 时传空数组。'},
  imageOrder:{...blockIds,minItems:2,description:'可选。连续单图按全部原区块 ID 重排，不用素材键。保留单图时各自的图注与裁切随图移动。'},
  imageEffect:{type:'string',enum:effects.stable,description:'可选。仅在 get_selection.imageSelection.canGroup 为 true 时使用。将选中单图试排成一组可编辑组图。传 changes:[]，默认依原文顺序，也可给 imageOrder。'}
},['name','changes']);
function tool(name,description,inputSchema,readOnly=true) {
  return {name,description,inputSchema,annotations:{
    readOnlyHint:readOnly,openWorldHint:false,destructiveHint:!readOnly && !['propose_layouts','save_component'].includes(name) && editKeys.every(k=>inputSchema.required.includes(k))
  }};
}
const tools = [
  tool('get_capabilities','读取正在运行的纸帆版本、接口参数、排版和图片限制、兼容性与预览能力，不读取任何稿件。',object({})),
  tool('list_templates','查询讲座字段、可用样刊和设计参数。指定 sampleId 可读取设计和组件字段。',object({sampleId})),
  tool('preview_sample','只读试排讲座样刊并返回 PNG。基于 sampleId 或 id 与 revision 提取设计，省略时从简洁预告开始。可传 design 修改排法。省略 fields 使用虚构资料。',object({
    ...sampleBase,...dimensions,title:string,digest:string,fields,assets,slotValues
  })),
  tool('save_sample','在本机另存一份讲座样刊。从 design 新建，或以 sampleId、稿件 id 与 revision 之一为基础调整。仅存设计及明确指定的署名，同名不覆盖，不改默认样刊。',object({
    ...sampleBase,requestId,name:{type:'string',minLength:1,maxLength:30}
  },['requestId','name']),false),
  tool('list_components','查询排版组件 layouts 与字段、组图 effects、正文区块、样式和 HTML 规则。已连接时还可查看 personal 个人组件的设计与输入字段。',object({})),
  tool('save_component','从一篇已存稿的连续 1–12 个区块另存个人组件，只存可复用的布局和样式，不含原文字、原照片、署名与 HTML。',object({
    ...edit,name:{type:'string',minLength:1,maxLength:30},
    blockIds:{...blockIds,maxItems:12,description:'按原文顺序指定连续区块，仅支持常规文字、单图、人物卡、正式组图和排版组件。'}
  },[...editKeys,'name','blockIds']),false),
  tool('list_articles','查找本机稿件，默认不含回收站。按稿名、微信标题或摘要搜索。',object({
    limit:{type:'integer',minimum:1},offset:{type:'integer',minimum:0},query:string,folderId,trash:{type:'boolean'}
  })),
  tool('list_folders','查询本机文件夹和稿件数。',object({})),
  tool('manage_folder','创建、重命名或移除文件夹。重命名和移除时传 folderId 和原名 currentName，移除后稿件移到未分类。',object({
    requestId,action:{type:'string',enum:['create','rename','remove']},name:string,currentName:string,folderId
  },['requestId','action']),false),
  tool('organize_article','更改内部稿名、移动、移至回收站或恢复。用 list_articles 返回的版本，永久删除仅限人工操作。',object({
    ...edit,...initial,locationVersion:string,action:{type:'string',enum:['rename','move','trash','restore']}
  },[...editKeys,'locationVersion','action']),false),
  tool('duplicate_article','复制指定版本、原图和封面，可指定新稿的内部名称和目标文件夹。',object({...edit,...initial},editKeys),false),
  tool('open_article','在纸帆工作台打开指定本地稿件。不切换正在输入的稿件或微信页面。',object({id},['id']),false),
  tool('get_article','读取稿件的版本、全文样式、段落、素材键，不返回原图字节。',object({id},['id'])),
  tool('get_selection','只读查询编辑器当前选区或光标块。返回已保存稿件的 id、revision、blockIds 和选中区块。全为单图时另返回 imageSelection.canGroup 和 canReorder。',object({})),
  tool('propose_layouts','向当前编辑器提交 1–3 个局部排版方案，等待人工试排和应用。连续单图可用 imageOrder 重排、imageEffect 试排组图。不会改写正文、保存稿件或切换页面。',object({
    ...edit,blockIds:{...blockIds,description:'原样使用 get_selection 的 blockIds。'},
    variants:{...list(variantSpec),minItems:1,maxItems:3}
  },[...editKeys,'blockIds','variants']),false),
  tool('create_article','提交本地新稿。正文来源在 markdown、html、blocks 与 template 中四选一。讲座模板还需 fields。',object({
    ...article,...initial,markdown:string,html,blocks:list(block),template:{type:'string',enum:['lecture']},sampleId:field('仅用于 lecture，来自 list_templates，省略时使用本机默认样刊。'),fields,slotValues
  },['requestId']),false),
  tool('import_html','将 HTML 与本地原图作为新稿交给纸帆，检查返回的兼容性提示。',object({...article,...initial,html},['requestId','html']),false),
  tool('update_article','只提交已确认的局部改动。可单独调整 style。changes 按顺序执行，连续插入同一位置时保持请求顺序。任一操作有误则整批取消。',object({
    ...article,...edit,changes:list(change)
  },editKeys),false),
  tool('add_assets','为指定版本添加本地图片。',object({...edit,assets},[...editKeys,'assets']),false),
  tool('set_cover','指定封面素材键，允许同时添加新图片。',object({...edit,assets,covers},[...editKeys,'covers']),false),
  tool('preview_article','获取纸帆渲染的 PNG 预览。可查看正文、两种封面或待选方案的局部排版。',object({
    id,sampleId:field('可选。按样刊 ID 试排当前讲座稿，仅返回预览。'),
    scheduleFirst:{type:'boolean',description:'试排时将时间地点放在导语之前。'},revision,
    proposalId:field('propose_layouts 返回的方案组 ID。需同时提供原 revision 与 variant，仅返回选中部分的正文预览。'),
    variant:{type:'integer',minimum:1,maximum:3,description:'待选组内的方案编号，从 1 开始。'},
    ...dimensions
  },['id'])),
  tool('validate_article','检查稿件结构、素材、排版和微信兼容性。',object({id},['id'])),
];
const byName = new Map(tools.map(t=>[t.name,t]));

// The editor reports the capabilities of its actual build. Keep the inventory
// compact. Full nested JSON schemas remain available through tools/list or --help.
function describeRuntime(data,appVersion) {
  const preview=byName.get('preview_article').inputSchema.properties;
  return {
    ...data,version:appVersion,
    tools:tools.map(({name,description,annotations,inputSchema})=>({
      name,description,readOnly:annotations.readOnlyHint,required:inputSchema.required,parameters:Object.keys(inputSchema.properties)
    })),
    interfaces:['mcp-stdio','cli'],
    limits:{...data.limits,assetsBytes:maxAssets,messageBytes:maxMessage,
      imageFormats:['PNG','JPEG','GIF','WebP'],paths:'MCP 使用绝对路径，CLI --file 的相对路径以参数文件所在目录为准。'},
    preview:{views:preview.view.enum,width:{min:preview.width.minimum,max:preview.width.maximum,default:390},
      format:'image/png',pagination:'正文 offset 从 0 开始，nextOffset 为 null 时结束。换宽度或版本后重新计。'},
  };
}

function parse(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/,'')); }
  catch { throw Error('参数不是有效的 JSON，请检查引号和分隔符。'); }
}
// Only disk paths, never a UNC share, device name, drive-relative path or ADS.
// Walk existing components before reading or truncating any destination.
async function diskPath(base,value,absolute=false,output=false) {
  if (!winAI) return path.resolve(base,value);
  const invalid=()=>Error('请使用本地文件路径，MCP 素材需包含完整盘符。');
  const drive=/^[a-z]:[\\/]/i.test(value);
  const tail=drive?value.slice(3):value;
  if ((!drive && (absolute || /^[\\/]/.test(value))) || /[:*?"<>|\x00-\x1f]/.test(tail) ||
      tail.split(/[\\/]/).some(p=>/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p) ||
      (p!=='.' && p!=='..' && /[ .]$/.test(p)))) throw invalid();
  const file=path.resolve(base,value);
  if (!/^[a-z]:\\/i.test(file)) throw invalid();
  let current=file.slice(0,3);
  for (const item of file.slice(3).split('\\')) {
    current=path.join(current,item);
    const st=await fs.lstat(current).catch(err=>{
      if (err.code==='ENOENT' && output && current===file) return;
      throw invalid();
    });
    if (st && (st.isSymbolicLink() || (current!==file ? !st.isDirectory() :
      !st.isFile() || (output && st.nlink!==1)))) throw invalid();
  }
  return file;
}
async function readFile(file,limit) {
  // Open once, refuse devices/pipes, and check before allocating a buffer.
  const handle=await fs.open(file,constants.O_RDONLY | constants.O_NONBLOCK).catch(()=>null);
  if (!handle) throw Error('不能读取指定的本地文件，请检查路径和权限。');
  try {
    const stat=await handle.stat();
    if (!stat.isFile()) throw Error('请指定本地普通文件。');
    if (stat.size>limit) throw Error('文件过大。参数最多 60 MiB，图片总计最多 40 MiB。');
    const data=Buffer.alloc(stat.size);
    let pos=0;
    while (pos<data.length) {
      const {bytesRead}=await handle.read(data,pos,data.length-pos);
      if (!bytesRead) throw Error('文件已变化，请重新读取。');
      pos+=bytesRead;
    }
    return data;
  } finally { await handle.close(); }
}

// Reject mislabeled text, scripts and SVG before passing bytes to the editor,
// which fully decodes the image and checks its dimensions before saving it.
function mime(bytes) {
  if (bytes.length>=45 && bytes.toString('hex',0,16)==='89504e470d0a1a0a0000000d49484452' &&
      bytes.readUInt32BE(16) && bytes.readUInt32BE(20) && bytes.includes('IDAT') && bytes.includes('IEND')) return 'image/png';
  if (bytes.length>15 && bytes.toString('hex',0,3)==='ffd8ff' && bytes.includes(Buffer.from([255,217]))) return 'image/jpeg';
  if (bytes.length>13 && /^GIF8[79]a$/.test(bytes.toString('latin1',0,6)) &&
      bytes.readUInt16LE(6) && bytes.readUInt16LE(8) && bytes.includes(59)) return 'image/gif';
  if (bytes.length>24 && bytes.toString('latin1',0,4)==='RIFF' && bytes.readUInt32LE(4)+8<=bytes.length &&
      /^WEBPVP8[ LX]$/.test(bytes.toString('latin1',8,16))) return 'image/webp';
  throw Error('仅支持本地 PNG、JPEG、GIF 或 WebP 原图，请检查图片内容。');
}
async function prepare(name,args,base,mcp) {
  const spec=byName.get(name)?.inputSchema;
  if (!spec) throw Error('未知操作，请运行 papersail tools 查看可用工具。');
  if (!record(args)) throw Error('请提供 JSON 对象参数。');
  for (const key of Object.keys(args)) if (!Object.hasOwn(spec.properties,key)) throw Error('存在未支持的参数，请查看该工具的参数说明。');
  for (const key of spec.required) if (args[key]==null || args[key]==='') throw Error('缺少参数 '+key+'。');
  effects.guardInput(args);
  if (name==='propose_layouts' && Array.isArray(args.variants)) {
    for (const variant of args.variants) {
      if (record(variant) && Object.hasOwn(variant,'imageEffect')) effects.requireAllowed(variant.imageEffect);
      if (Array.isArray(variant?.changes)) for (const patch of variant.changes)
        if (record(patch) && Object.hasOwn(patch,'effect')) effects.requireAllowed(patch.effect);
    }
  }
  if (!Object.hasOwn(args,'assets')) return args;
  if (!record(args.assets)) throw Error('assets 必须是素材键到图片文件的映射。');
  const converted=Object.create(null);
  let remaining=maxAssets;
  for (const [key,item] of Object.entries(args.assets)) {
    if (!record(item) || typeof item.path!=='string' || !item.path.trim() || item.path.includes('\0') ||
        (!winAI && /^[a-z]+:/i.test(item.path))) throw Error('每个素材需要提供 path 本地图片路径。');
    const file=await diskPath(base,item.path,mcp);
    const bytes=await readFile(file,remaining);
    const type=mime(bytes);
    remaining-=bytes.length;
    converted[key]={name:path.basename(file),dataUrl:'data:'+type+';base64,'+bytes.toString('base64')};
  }
  return {...args,assets:converted};
}

function connect() {
  if(winAI) return winAI.connect(socketPath);
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection(socketPath);
    socket.once('error',reject);
    socket.once('connect',()=>{socket.off('error',reject);resolve(socket);});
  });
}
async function openSocket() {
  try { return await connect(); }
  catch (error) {
    if(winAI)throw Error('未连接到纸帆 3。请先打开对应的纸帆 3，在「AI 连接」中启用此入口，再重开会话。');
    const app=path.resolve(__dirname,'../../../..');
    const packaged=process.platform==='darwin' && app.endsWith('.app') &&
      __dirname===path.join(app,'Contents','Resources','app','desktop');
    if (!packaged || 'PAPERSAIL_SOCKET' in process.env || !['ENOENT','ECONNREFUSED'].includes(error.code)) {
      throw Error('未连接到纸帆。请先打开新版客户端并启用本地 AI 连接。');
    }
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    await promisify(execFile)('/usr/bin/open',['-g',app],{env,timeout:5000})
      .catch(()=>{throw Error('未能启动纸帆，请手动打开客户端。');});
    const deadline=Date.now()+10000;
    while (Date.now()<deadline) {
      await delay(200);
      try { return await connect(); }
      catch (cause) { if (!['ENOENT','ECONNREFUSED'].includes(cause.code)) break; }
    }
    throw Error('纸帆未就绪。请打开纸帆并检查本地 AI 连接。');
  }
}
async function call(name,args,base=process.cwd(),mcp=false) {
  const prepared=await prepare(name,args,base,mcp);
  const request=JSON.stringify({tool:name,arguments:prepared,link})+'\n';
  if (Buffer.byteLength(request)>maxMessage) throw Error('本次写入超过 60 MiB，请分批添加图片。');
  // Only connect may be retried. Never repeat a write after a dropped response.
  const socket=await openSocket();
  try {
    socket.setTimeout(90000,()=>socket.destroy(Error('等待超时，请先核对本次写入结果。')));
    socket.write(request);
    let total=0;
    const parts=[];
    for await (const chunk of socket) {
      const end=chunk.indexOf(10);
      const part=end<0 ? chunk : chunk.subarray(0,end);
      total+=part.length;
      if (total>maxMessage) throw Error('返回数据过大，请缩小预览尺寸。');
      parts.push(part);
      if (end<0) continue;
      const response=parse(Buffer.concat(parts).toString('utf8'));
      if (response?.ok===true) {
        if (name==='list_components' && Array.isArray(response.data?.effects)) {
          response.data.effects=response.data.effects.filter(item=>effects.allowed(item.id));
        }
        if (name==='get_capabilities') {
          if (!response.data?.version || !Array.isArray(response.data.tools)) {
            throw Error('当前连接未返回可识别的纸帆能力清单，请检查客户端版本。');
          }
          return {...response.data,connectorVersion:info.version};
        }
        return response.data;
      }
      throw Error(typeof response?.error==='string' && response.error || '纸帆未完成本次操作。');
    }
    throw Error('连接中断，请先核对本次写入结果。');
  } finally { socket.destroy(); }
}

const legacy=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const modern='2026-07-28';
const capabilities={tools:{listChanged:false}};
const serverMeta={'io.modelcontextprotocol/serverInfo':info};

function send(value,stream=process.stdout) { stream.write(JSON.stringify(value)+'\n'); }

async function rpc(line) {
  let msg;
  try { msg=JSON.parse(line); }
  catch { return send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}); }
  const id=msg?.id;
  const error=(code,message,data)=>send({jsonrpc:'2.0',id:id??null,error:{code,message,data}});
  if (!record(msg) || msg.jsonrpc!=='2.0' || typeof msg.method!=='string') return error(-32600,'Invalid request');
  // Never dispatch a mutation from a notification, even if it says tools/call.
  if (id===undefined) return;
  if (typeof id!=='string' && !Number.isInteger(id)) return error(-32600,'Invalid request ID');
  const p=msg.params??{};
  if (!record(p)) return error(-32602,'Expected object parameters');
  const version=p._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (version && version!==modern) return error(-32022,'Unsupported protocol version',{requested:version,supported:[modern,...legacy]});
  // The stateless 2026-07-28 discovery and tools/list responses require cache
  // hints. Scope the catalog to this client; a reconnect may change the build.
  const hints=['server/discover','tools/list'].includes(msg.method)?{ttlMs:0,cacheScope:'private'}:{};
  const result=data=>send({jsonrpc:'2.0',id,result:version===modern || msg.method==='server/discover'
    ? {resultType:'complete',_meta:serverMeta,...hints,...data} : data});
  switch (msg.method) {
    case 'server/discover': {
      // Codex 0.177.x and 0.178.0-alpha.5 cannot finish a discovery handshake.
      // Its native method-not-found fallback negotiates initialize (2025-06-18).
      // Keep discovery available to all other clients. No permissions depend on identity.
      const client=p._meta?.['io.modelcontextprotocol/clientInfo'];
      if (client?.name==='codex-mcp-client' && /^0\.(?:177\.\d+|178\.0-alpha\.5)$/.test(client.version) && version===modern)
        return error(-32601,'Method not found');
      return result({supportedVersions:[modern,...legacy],capabilities,instructions});
    }
    case 'initialize':
      return result({protocolVersion:legacy.includes(p.protocolVersion)?p.protocolVersion:legacy[0],capabilities,serverInfo:info,instructions});
    case 'ping':
      return result({});
    case 'tools/list':
      return result({tools});
    case 'tools/call': {
      if (!byName.has(p.name)) return error(-32602,'Unknown tool');
      try {
        const data=await call(p.name,p.arguments??{},process.cwd(),true);
        return result({content:toolContent(p.name,data,link?.id)});
      } catch (err) {
        return result({isError:true,content:[{type:'text',text:err.message}]});
      }
    }
    default: return error(-32601,'Method not found');
  }
}

async function mcp() {
  // Backpressure on stdin keeps a burst of large image jobs from filling memory.
  let pending='';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    pending+=chunk;
    let end;
    while ((end=pending.indexOf('\n'))>=0) {
      const line=pending.slice(0,end);
      pending=pending.slice(end+1);
      if (line.trim()) await rpc(line);
    }
    if (pending.length>maxMessage) throw Error('MCP 请求过大，请使用本地素材路径。');
  }
  if (pending.trim()) await rpc(pending);
}
const help=[
  '纸帆 '+info.version+' · 本地稿件工具',
  "papersail get_capabilities --json '{}'",
  'papersail tools',
  'papersail mcp <codex | workbuddy | claude | other>',
  'papersail <工具名> --help',
  'papersail <工具名> [--file 参数.json | --json JSON | 标准输入] [--out 预览.png]',
  '图片字段示例  {"assets":{"portrait":{"path":"主讲人.png"}}}',
  '请使用参数文件或标准输入提交正文。每个写操作都需要唯一 requestId。'
].join('\n');

async function cli([name,...args]) {
  if (!name || name==='--help' || name==='-h') return console.log(help);
  if (name==='--version') return console.log(info.version);
  if (name==='tools' && !args.length) return send({tools});
  if (name==='mcp') {
    const [client]=args;
    if (args.length!==1 || !access.profiles.includes(client) || client==='cli')
      throw Error('请从「AI 连接」复制对应的启动参数。');
    if (!process.env.PAPERSAIL_DIAGNOSTIC) link=access.read(socketPath,client) || {id:client};
    return mcp();
  }
  if (!process.env.PAPERSAIL_DIAGNOSTIC) link=access.read(socketPath,'cli');
  if (!byName.has(name)) throw Error('未知工具，请运行 papersail tools 查看可用工具。');
  if (args.length===1 && args[0]==='--help') return send(byName.get(name));
  let source,output,base=process.cwd();
  for (let i=0;i<args.length;i+=2) {
    const key=args[i],value=args[i+1];
    if (value===undefined) throw Error('参数缺少值，请运行 papersail --help。');
    if (key==='--file' && source===undefined) {
      const input=await diskPath(process.cwd(),value);
      base=path.dirname(input);
      source=(await readFile(input,maxMessage)).toString('utf8');
    } else if (key==='--json' && source===undefined) source=value;
    else if (key==='--out' && !output && ['preview_article','preview_sample'].includes(name) && /\.png$/i.test(value)) output=value;
    else throw Error('参数无效或重复，--out 只用于导出预览 PNG。');
  }
  if (source===undefined && !process.stdin.isTTY) {
    source='';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      source+=chunk;
      if (source.length>maxMessage) throw Error('参数过大，请分批添加素材。');
    }
  }
  const data=await call(name,source?.trim()?parse(source):{},base);
  if (output) {
    if (typeof data?.png!=='string') throw Error('没有收到预览图片。');
    const bytes=Buffer.from(data.png,'base64');
    if (mime(bytes)!=='image/png') throw Error('预览不是有效的 PNG 文件。');
    output=await diskPath(process.cwd(),output,false,true);
    await fs.writeFile(output,bytes,{mode:0o600,flag:constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW});
    delete data.png;
    data.output=path.resolve(output);
  }
  send({ok:true,data});
}
module.exports={tools,describeRuntime,maxMessage,workBuddyPngBytes,previewUnavailable};
if (require.main===module) cli(process.argv.slice(2)).catch(err=>{
  send({ok:false,error:err.code?'操作失败，请检查本地连接或文件权限。':err.message},process.stderr);
  process.exitCode=1;
});
