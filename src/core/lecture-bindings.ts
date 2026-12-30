// Bindings name application fields only. A portable design never holds their values.
export const bindings = {
  schedule: {label:'日期、时段与地点', presets:['event'], section:'schedule'},
  speaker: {label:'主讲人、原照与简介', presets:['profile'], section:'speaker'},
  intro: {label:'活动介绍', presets:['quote','notice'], section:'intro'},
  bio: {label:'主讲人简介', presets:['quote','notice'], section:'speaker'},
  agenda: {label:'活动流程', presets:['timeline'], section:'outline'},
  outline: {label:'分享内容', presets:['timeline'], section:'outline'},
  registration: {label:'报名或参与说明', presets:['notice'], section:'registration'},
  organizer: {label:'主办部门', presets:['credits','notice'], section:'signature'}
} as const
export type Binding = keyof typeof bindings
type Input = Record<'intro'|'bio'|'outline'|'registration'|'organizer', string>
type Slot = {preset:string;bind?:Binding}
export function checkedBinding(preset:string, key:unknown, taken:Set<Binding>) {
  if(typeof key!=='string'||!Object.hasOwn(bindings,key)) throw Error('请从可用资料中选择绑定字段。')
  const bind=key as Binding
  const rule=bindings[bind]
  if(!(rule.presets as readonly string[]).includes(preset))throw Error('这个组件不支持绑定「'+rule.label+'」。')
  if(taken.has(bind))throw Error('「'+rule.label+'」已绑定，请勿重复使用。')
  if((bind==='speaker' && taken.has('bio')) || (bind==='bio' && taken.has('speaker')))
    throw Error('主讲人卡片已包含简介，请只选一种展示方式。')
  taken.add(bind)
  return bind
}

const maxLength=5000
const validValue=(value:string)=>value.length<=maxLength && !value.includes('\0')
const timeRow=/^\s*((?:[01]?\d|2[0-3])[:：][0-5]\d(?:\s*[-—–~至～]\s*(?:[01]?\d|2[0-3])[:：][0-5]\d)?)\s*[|｜]\s*(\S.*)$/u
// Consume an entire set of valid rows, or leave them all in the editable source.
// A prose sentence that mentions a time is never classified as an agenda.
function agendaLines(text:string) {
  const rows:string[]=[], rest:string[]=[]
  for(const line of text.split('\n')){
    const match=line.match(timeRow)
    if(match)rows.push(match[1]+'｜'+match[2])
    else rest.push(line)
  }
  return {rows:rows.join('\n'),rest:rest.join('\n').trim(),count:rows.length}
}

// This plan runs on a copy, after title, abstract and cover generation. No
// manual values or prior draft fields enter it. Failed conversions stay native.
export function planBindings(slots:readonly Slot[],input:Input) {
  const remaining={...input}
  const values:Record<string,string>={}
  const native:{schedule?:number;speaker?:number}={}
  const put=(i:number,key:string,value:string)=>{values['slot'+i+'_'+key]=value}
  const agenda=slots.findIndex(s=>s.bind==='agenda')
  if(agenda!==-1){
    const parsed=agendaLines(input.intro)
    if(parsed.count && parsed.count<=50 && validValue(parsed.rows)){
      put(agenda,'title','活动流程')
      put(agenda,'rows',parsed.rows)
      remaining.intro=parsed.rest
    }
  }
  slots.forEach(({preset,bind},i)=>{
    if(!bind || bind==='agenda')return
    if(bind==='schedule'||bind==='speaker'){native[bind]=i;return}
    const value=remaining[bind]
    if(!value.trim() || !validValue(value))return
    if(bind==='outline'){
      const rows=value.split('\n').filter(s=>s.trim())
      if(rows.length>50 || !rows.every(row=>{
        const k=row.search(/[｜|]/)
        return k>0 && row.slice(0,k).trim() && row.slice(k+1).trim()
      }))return
      put(i,'title','分享内容')
      put(i,'rows',rows.join('\n'))
    }else if(preset==='credits'){
      const row='主办部门｜'+value
      if(value.includes('\n')||!validValue(row))return
      put(i,'rows',row)
    }else if(preset==='notice'){
      put(i,'title',bind==='registration'?'参与方式':bindings[bind].label)
      put(i,'text',value)
    }else put(i,'text',value)
    remaining[bind]=''
  })
  return {remaining,values,native}
}
