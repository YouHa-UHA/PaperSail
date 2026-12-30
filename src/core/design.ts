// Reusable visual rules only. Never store article text, photos, credentials or raw CSS here.
export const roles = ['p','h2','h3','quote','image'] as const
export type Role = typeof roles[number]
export type Paint = {
  color?:string; accent?:string; weight?:number; before?:number; line?:number; inset?:number; size?:number; tracking?:number; gap?:number; radius?:number; width?:number;
  rule?:'plain'|'side'|'bar'|'framed'|'tint'|'bookends'; face?:'song'|'sans'
}
type Classes = Partial<Record<Role,Paint>>
export type TextStyle = {
  theme:'classic'|'event'|'essay'; color:string; size:number; line:number; gap:number; inset:number;
  indent:boolean; face?:'song'|'sans'; classes?: Classes
}
const limits:Record<string,[number,number]> = {before:[0,60],line:[1.3,2.5],inset:[0,32],size:[12,40],tracking:[0,8],gap:[0,60],radius:[0,48],width:[30,100]}
const enums:Record<string,readonly string[]> = {rule:['plain','side','bar','framed','tint','bookends'],face:['sans','song']}
// Expose the same accepted values to both the editor and the AI discovery API.
export const decorations = {
  text:{color:'#RRGGBB',accent:'#RRGGBB',size:limits.size,weight:[400,500,600,700,800],
    tracking:limits.tracking,before:limits.before,gap:limits.gap,rule:enums.rule,face:enums.face},
  image:{width:limits.width,radius:limits.radius,gap:limits.gap}
}
const record=(v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)
export function paint(value:unknown):Paint {
  if(!record(value))throw Error('样式数据不完整')
  const out: Record<string, unknown>={}
  for(const [key,item] of Object.entries(value)){
    if((key==='color'||key==='accent') && typeof item==='string' && /^#[0-9a-f]{6}$/i.test(item)) out[key]=item
    else if(key==='weight' && typeof item==='number' && decorations.text.weight.includes(item))out.weight=item
    else if(Object.hasOwn(limits,key) && typeof item==='number' && Number.isFinite(item) && item>=limits[key]![0] && item<=limits[key]![1]) out[key]=item
    else if(Object.hasOwn(enums,key) && typeof item==='string' && enums[key]!.includes(item))out[key]=item
    else throw Error('样式属性无效或超出可用范围')
  }
  return out
}
export function readClasses(input:unknown):Classes {
  if(!record(input))throw Error('无效的分类样式')
  const out:Classes={}
  for(const [key,value] of Object.entries(input)){
    if(!roles.includes(key as Role))throw Error('无法识别的样式类别')
    out[key as Role]=paint(value)
  }
  return out
}
export const schemes:Record<string,{name:string;note:string;style:TextStyle}>={
  coast:{name:'青松集',note:'干净清晰 · 适合活动',style:{theme:'event',color:'#116859',size:16,line:1.85,gap:16,inset:12,indent:true,face:'sans',classes:{h2:{rule:'side',size:21},h3:{rule:'plain',tracking:1},quote:{rule:'tint'},image:{radius:10}}}},
  letter:{name:'人文志',note:'疏朗宋体 · 适合长文',style:{theme:'essay',color:'#9A4D36',size:17,line:2,gap:18,inset:16,indent:true,face:'song',classes:{h2:{rule:'framed',tracking:3,size:22},quote:{rule:'plain',tracking:1,size:19},image:{width:94}}}},
  press:{name:'学术蓝',note:'明快分节 · 适合专题',style:{theme:'classic',color:'#254D72',size:16,line:1.8,gap:12,inset:10,indent:false,face:'sans',classes:{h2:{rule:'bar',size:24},h3:{rule:'tint'},quote:{rule:'side',size:17},image:{radius:2}}}}
}
export type Scope = 'all'|'headings'|'body'|'palette'

// Global metrics also drive captions, images, quotes and the special issue cards.
// For a body-only operation keep them intact and scope the metrics to p instead.
export function bodyStyle(original:TextStyle, patch:Paint & {indent?:boolean}):TextStyle {
  const {indent,...fields}=patch
  if(!Object.keys(fields).length)return {...original,indent:indent??original.indent}
  return {...original,indent:indent??original.indent,
    classes:{...original.classes,p:paint({...original.classes?.p,...fields})}}
}

// A heading borrowed independently has a class color, without changing the
// original theme. A later palette operation must replace that class color too.
// Individual, hand-set colors live on blocks and follow the separate keep flag.
function palette(original:TextStyle, variant:Pick<TextStyle,'color'|'classes'>):TextStyle {
  const classes={...original.classes}
  for(const role of roles){
    if(role==='image')continue
    const current=classes[role],next=variant.classes?.[role]
    if(!current?.color&&!current?.accent&&!next?.color&&!next?.accent)continue
    const {color,accent,...rest}=current||{}
    const fields={...rest,...(next?.color?{color:next.color}:{}),...(next?.accent?{accent:next.accent}:{})}
    if(Object.keys(fields).length)classes[role]=fields
    else delete classes[role]
  }
  const result={...original,color:variant.color}
  if(Object.keys(classes).length)result.classes=classes
  else delete result.classes
  return result
}

const metrics=['size','line','gap','inset','face'] as const

// An existing article uses the same scope as the inspector. Editing the body
// leaves the base metrics that determine untouched headings and quotes intact.
export function patchStyle(original:TextStyle,patch:Partial<TextStyle>):TextStyle {
  if(patch.classes!==undefined)return {...original,...patch} // explicit full reset
  const next=patch.color?palette(original,{color:patch.color}):{...original}
  if(patch.theme)next.theme=patch.theme
  const values=Object.fromEntries(metrics.filter(k=>patch[k]!==undefined).map(k=>[k,patch[k]]))
  return bodyStyle(next,{...values,indent:patch.indent})
}
// Keep writable body metrics separate from read-only, inherited class metadata.
export function bodyMetrics(style:TextStyle):Omit<TextStyle,'classes'> {
  const {classes,...base}=style
  const p=classes?.p
  return p?{...base,...Object.fromEntries(metrics.filter(k=>p[k]!==undefined).map(k=>[k,p[k]]))}:base
}
export function mergeScheme(original:TextStyle, variant:TextStyle,scope:Scope):TextStyle {
  if(scope==='all')return structuredClone(variant)
  if(scope==='palette')return palette(original,variant)
  const classes={...original.classes}
  const {size,line,gap,inset,indent,color,theme}=variant
  const face=variant.face||(theme==='essay'?'song':'sans')
  if(scope==='headings'){
    const rule={classic:'bar',essay:'framed',event:'side'} as const
    classes.h2={color,face,size:size+5,gap,rule:rule[theme],...variant.classes?.h2}
    classes.h3={color,face,size,gap:8,rule:theme==='essay'?'plain':'tint',...variant.classes?.h3}
    return {...original,classes}
  }
  classes.p=paint({size,line,gap,inset,face,...variant.classes?.p})
  return {...original,classes,indent}
}

export function inScope(type:string,scope:Scope){
  if(scope==='headings')return type==='h2'||type==='h3'
  if(scope==='body')return type==='p'
  return roles.includes(type as Role)
}

type Adjustment = {type:string;decoration?:Paint;custom?:Record<string,unknown>}
export function exception(b:Adjustment,scope:Scope){
  if(!inScope(b.type,scope))return false
  return scope==='palette' ? !!(b.decoration?.color||b.decoration?.accent) :
    !!(Object.keys(b.decoration||{}).length||b.type==='p'&&Object.keys(b.custom||{}).length)
}
// Return fresh objects for modifications. Undo, candidate and working copies
// can safely share every unchanged block, including its cached original photo.
export function inherit<T extends Adjustment>(b:T,scope:Scope):T {
  if(!exception(b,scope))return b
  const next={...b}
  if(scope==='palette'){
    const {color,accent,...decoration}=b.decoration||{}
    if(Object.keys(decoration).length)next.decoration=decoration
    else delete next.decoration
  }else{
    delete next.decoration
    if(b.type==='p')delete next.custom
  }
  return next
}
export function sectionMove<T extends {type:string}>(blocks:T[],from:number,to:number){
  if(!blocks[from] || !blocks[to] || from===to)return blocks
  const level=blocks[from]!.type
  if(!['h2','h3'].includes(level)||blocks[to]!.type!==level)return blocks
  const end=(at:number)=>{
    let i=at+1
    while(i<blocks.length&&blocks[i]!.type!=='h2'&&blocks[i]!.type!==level)i++
    return i
  }
  const result=[...blocks],segment=result.splice(from,end(from)-from)
  result.splice(to<from?to:end(to)-segment.length,0,...segment)
  return result
}
