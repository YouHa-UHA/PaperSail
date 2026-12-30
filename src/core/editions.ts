// The shareable design contains no block text, asset references or task metadata.
// Identity belongs to this installation. Each article gets an independent snapshot.
import {readClasses} from './design.ts'
import {bindings,checkedBinding,type Binding} from './lecture-bindings.ts'
export {bindings,planBindings} from './lecture-bindings.ts'
export type Layout = 'brief'|'card'
type Typography = {theme:string;color:string;size:number;line:number;gap:number;inset:number;indent:boolean;face?:string;classes?:ReturnType<typeof readClasses>}
export type Edition = DesignExtras & {
  format:'papersail.sample/1';kind:'lecture';layout:Layout;name:string
  scheduleFirst:boolean;signature:string;style:Typography
}
type Entry = {id:string;design:Edition}
type Shelf = {items:Entry[];defaultId:string}
export const sampleFormat='papersail.sample/1'
const allowedStyle=['theme','color','size','line','gap','inset','indent','face','classes']
function record(value:unknown,fields:string[]):asserts value is Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!fields.includes(k))) {
    throw Error('样刊包含不支持的字段，请选择纸帆导出的样刊文件。')
  }
}
function plain(value:unknown,max:number,field:string) {
  if (typeof value!=='string' || Array.from(value).length>max ||
    /[\x00-\x1f\x7f<>\\/\u202a-\u202e\u2066-\u2069]|(?:data|javascript|file|https?):|www\./i.test(value))
    throw Error(field+'限 '+max+' 字以内的单行纯文字，不能包含标签、网址或路径。')
  return value.trim().normalize('NFC')
}
function number(n:unknown,min:number,max:number) {
  if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max) throw Error('样刊中的排版参数超出范围。')
  return n
}
// The article owns content. A reusable slot describes where to put a new
// component and how to style it. No user field names or text are accepted.
export const chapters=['intro','schedule','outline','speaker','registration'] as const
type Chapter=typeof chapters[number]
export const presets=['masthead','chapter','event','quote','profile','timeline','number','notice','divider','credits'] as const
type Slot={bind?:Binding;section:Chapter|'hero'|'signature';at:number;preset:typeof presets[number];color:string}
export const choices={
  heading:['theme','number','stripe'],date:['plain','badge'],portrait:['right','left','stack'],
  divider:['none','line','dots'],panel:['tint','white','border']
} as const
type Appearance={ [K in keyof typeof choices]:typeof choices[K][number] }
type DesignExtras={order?:Chapter[];appearance?:Appearance;slots?:Slot[]}
export function appearance(d:Pick<Edition,'layout'|'appearance'>):Appearance{
  const card=d.layout==='card'
  return d.appearance?{...d.appearance}:{heading:card?'number':'theme',date:card?'badge':'plain',portrait:'right',divider:'none',panel:'tint'}
}
export function chapterOrder(d:Pick<Edition,'order'|'scheduleFirst'>,first=d.scheduleFirst){
  const order=d.order?.slice() || [...chapters]
  const i=order.indexOf('intro'),s=order.indexOf('schedule')
  if ((s<i)!==first) {
    order.splice(s,1)
    order.splice(order.indexOf('intro')+(first?0:1),0,'schedule')
  }
  return order
}
function oneOf<T extends string>(v:unknown,allowed:readonly T[]):T {
  if(typeof v!=='string'||!allowed.includes(v as T))throw Error('样刊中有无法识别的章节、样式或组件。')
  return v as T
}
function extras({order,appearance:look,slots,scheduleFirst}:Record<string,unknown>):DesignExtras {
  const out:DesignExtras={}
  if(order!==undefined){
    if(!Array.isArray(order)||order.length!==chapters.length||new Set(order).size!==chapters.length||
       (order.indexOf('schedule')<order.indexOf('intro'))!==scheduleFirst)throw Error('请检查样刊的章节顺序。')
    out.order=order.map(v=>oneOf(v,chapters))
  }
  if(look!==undefined){
    record(look,Object.keys(choices))
    out.appearance={heading:oneOf(look.heading,choices.heading),date:oneOf(look.date,choices.date),
      portrait:oneOf(look.portrait,choices.portrait),divider:oneOf(look.divider,choices.divider),panel:oneOf(look.panel,choices.panel)}
  }
  if(slots!==undefined){
    if(!Array.isArray(slots)||slots.length>20)throw Error('每份样刊最多保留 20 个排版组件。')
    const taken=new Set<Binding>()
    out.slots=slots.map(s=>{
      record(s,['section','at','preset','color','bind'])
      if(typeof s.color!=='string'||!/^#[0-9a-f]{6}$/i.test(s.color)||!Number.isSafeInteger(s.at))throw Error('组件颜色或位置无效。')
      const preset=oneOf(s.preset,presets)
      const section=oneOf(s.section,[...chapters,'hero','signature'] as const)
      const at=number(s.at,-1,10000)
      if(s.bind===undefined)return {section,at,preset,color:s.color}
      const bind=checkedBinding(preset,s.bind,taken)
      // A bound component follows the field's chapter, including a QR code.
      return {section:bindings[bind].section,at:bind==='registration'||bind==='intro'?0:-1,preset,color:s.color,bind}
    })
  }
  return out
}

export function readEdition(value:unknown):Edition {
  record(value,['format','kind','name','layout','scheduleFirst','signature','style','order','appearance','slots'])
  if(value.format!==sampleFormat || value.kind!=='lecture') throw Error('仅支持纸帆第一版讲座样刊，请核对文件和版本。')
  const {layout,scheduleFirst,style}=value
  if ((layout!=='brief' && layout!=='card') || typeof scheduleFirst!=='boolean') throw Error('无法识别样刊版式或时间栏顺序。')
  const name=plain(value.name,30,'样刊名称')
  if(!name) throw Error('请填写样刊名称。')
  const signature=plain(value.signature,48,'固定署名')
  record(style,allowedStyle)
  const {theme,color,size,line,gap,inset,indent,face}=style
  if(typeof theme!=='string'||!['classic','essay','event'].includes(theme)||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)||
     typeof indent!=='boolean'||(face!==undefined && face!=='sans' && face!=='song')) throw Error('样刊中的字体或颜色无效。')
  return {format:sampleFormat,kind:'lecture',layout,name,scheduleFirst,signature,...extras(value),
    style:{theme,color,size:number(size,13,22),line:number(line,1.3,2.5),gap:number(gap,0,40),inset:number(inset,0,32),indent,...(face?{face}:{}),...(style.classes!==undefined?{classes:readClasses(style.classes)}:{})}}
}
export function parseEdition(text:string) {
  if(new TextEncoder().encode(text).length>8192) throw Error('样刊文件超过 8 KB，请检查是否选择了稿件包。')
  let data
  try {data=JSON.parse(text)} catch {throw Error('无法读取样刊文件，请检查格式。')}
  return readEdition(data)
}
export function builtins():Entry[] {
  return (['brief','card'] as const).map(layout=>({
    id:layout,design:{format:sampleFormat,kind:'lecture',layout,name:layout==='card'?'图文卡片':'简洁预告',
      scheduleFirst:layout==='card',signature:'',
      style:{theme:'classic',color:layout==='card'?'#127660':'#185cad',size:16,line:1.85,gap:14,inset:12,indent:true}}
  }))
}
export function editionList(saved?:Shelf):Shelf {
  const items=builtins()
  for(const {id,design} of saved?.items||[]) items.push({id,design:readEdition(design)})
  return {items,defaultId:items.some(x=>x.id===saved?.defaultId)?saved!.defaultId:'brief'}
}
type Change={action:'add';id:string;design:Edition}|{action:'rename'|'remove'|'default';id:string;name?:string;before?:string}
export function changeEdition(saved:Shelf|undefined,op:Change) {
  const state=editionList(saved)
  const target=state.items.find(row=>row.id===op.id)
  if(op.action==='add') {
    if(target || !/^[\w-]{1,80}$/.test(op.id)) throw Error('样刊标识重复或无效。')
    state.items.push({id:op.id,design:readEdition(op.design)})
  } else {
    if(!target || (op.before!==undefined && op.before!==target.design.name)) throw Error('样刊已变化，请重新打开样刊库。')
    if(op.action==='default') state.defaultId=op.id
    else {
      if(['brief','card'].includes(op.id)) throw Error('内置样刊不能改名或移除。')
      if(op.action==='rename') target.design=readEdition({...target.design,name:op.name})
      else if(op.action==='remove'){
        state.items=state.items.filter(row=>row.id!==target.id)
        if(state.defaultId===target.id) state.defaultId='brief'
      } else throw Error('无法识别这项样刊操作。')
    }
  }
  if(new Set(state.items.map(row=>row.design.name.toLowerCase())).size!==state.items.length) throw Error('已有同名样刊，请换个名称。')
  return {...state,items:state.items.slice(2)}
}

// Move the schedule as a unit. Paragraphs added by splitting or dragging keep
// their own identity and relative order, as do all photos and rich text runs.
type Part={type:string;role?:string;text?:string;sampleSlot?:number}
export function reorderLecture<T extends Part>(blocks:T[],first:boolean) {
  return arrangeChapters(blocks,chapterOrder({scheduleFirst:first}))
}

// Group native blocks by stable boundaries, never by their displayed wording.
// Each ordinary paragraph, illustration and component belongs to one group.
function sectionOf(role?:string):Slot['section']|undefined {
  switch(role){
    case 'hero':case 'topic':return 'hero'
    case 'scheduleHeading':case 'schedule':return 'schedule'
    case 'intro':case 'outline':case 'speaker':case 'registration':case 'signature':return role
    case 'portrait':return 'speaker'
    case 'closing':return 'signature'
  }
}
export function sectionGroups<T extends Part>(blocks:T[],slots:Slot[]=[]){
  const groups:Record<Slot['section'],T[]>={hero:[],intro:[],schedule:[],outline:[],speaker:[],registration:[],signature:[]}
  // A generated component can precede the first ordinary block of its
  // chapter. A missing optional chapter may even consist entirely of slots.
  // Respect a manual move away from the original boundary.
  const anchors=new Map<T,Slot['section']>()
  if(slots.length){
    const present=new Set(blocks.map(b=>sectionOf(b.role)))
    let following:Slot['section']|undefined
    for(let i=blocks.length-1;i>=0;i--){
      const b=blocks[i]!
      const slot=b.type==='html' && b.sampleSlot!==undefined ? slots[b.sampleSlot] : undefined
      if(!slot) following=sectionOf(b.role)
      else if(!present.has(slot.section) || (slot.at===0 && following===slot.section))
        anchors.set(b,slot.section)
    }
  }
  let key:Slot['section']='hero'
  for(const b of blocks){
    key=sectionOf(b.role)??key
    groups[anchors.get(b)??key].push(b)
  }
  return groups
}
export function arrangeChapters<T extends Part>(blocks:T[],order:Chapter[],fresh=false,known:(block:T)=>boolean=()=>false,slots:Slot[]=[]) {
  const groups=sectionGroups(blocks,slots)
  const arranged=[...groups.hero,...order.flatMap(c=>groups[c]),...groups.signature]
  if(!fresh){
    const schedule=blocks.filter(b=>b.role==='schedule')
    if(schedule.length!==1 || !['p','quote'].includes(schedule[0]!.type))throw Error('请保留一处可识别的时间地点栏。')
    const caption=blocks.findIndex(b=>b.role==='scheduleHeading')
    if(caption>=0 && blocks[caption+1]!==schedule[0])throw Error('时间标题和内容已分开，请先将其放在一起。')
    // A section cannot move through an unknown fragment. Check both sides
    // because a block may keep its numerical index when its neighbours change.
    const seen=new Set<T>()
    const waiting=new Set<T>()
    for(const [i,b] of blocks.entries()){
      if((b.type==='html'&&!known(b)||(b.type==='h2'&&!b.role)) && (arranged[i]!==b || waiting.size))
        throw Error('移动章节会跨过「'+(b.text?.trim().slice(0,18)||'自定义 HTML')+'」，请先调整该片段位置。')
      seen.add(b)
      waiting.delete(b)
      if(!seen.has(arranged[i]!))waiting.add(arranged[i]!)
    }
  }
  return arranged
}

// The design returned to a connected tool is also valid input for a new
// preview or save. Names, signatures and manuscript data are never inherited.
export function designOf(d:Edition){
  return {layout:d.layout,order:chapterOrder(d),appearance:appearance(d),style:{...d.style},
    slots:(d.slots||[]).map(slot=>({...slot}))}
}
export function composeDesign(base:Edition,patch:unknown,style:Edition['style'],name:unknown,signature:unknown){
  record(patch,['layout','order','appearance','style','slots'])
  const layout=patch.layout===undefined?base.layout:oneOf(patch.layout,['brief','card'] as const)
  const defaults=layout===base.layout?base:builtins().find(row=>row.id===layout)!.design
  const order=patch.order===undefined?chapterOrder(defaults):patch.order
  if(!Array.isArray(order))throw Error('请按数组提交章节顺序。')
  const changes=patch.appearance===undefined?{}:patch.appearance
  record(changes,Object.keys(choices))
  const slots=patch.slots===undefined?(base.slots||[]):patch.slots
  if(!Array.isArray(slots)||slots.length>20)throw Error('每份样刊最多保留 20 个排版组件。')
  return readEdition({format:sampleFormat,kind:'lecture',layout,name,signature,style,
    order,scheduleFirst:order.indexOf('schedule')<order.indexOf('intro'),
    appearance:{...appearance(defaults),...changes},
    slots:slots.map(value=>{
      record(value,['section','preset','at','color','bind'])
      return {at:-1,color:style.color,...value}
    })})
}
