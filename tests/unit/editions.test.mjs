import test from 'node:test'
import assert from 'node:assert/strict'
import {builtins,changeEdition,editionList,parseEdition,readEdition,reorderLecture} from '../../src/core/editions.ts'

const design={...builtins()[1].design,name:'海岸讲堂',signature:'海岸编辑部'}
test('design exchange is a narrow versioned format with bounded text and style',()=>{
  assert.deepEqual(parseEdition(JSON.stringify(design)),design)
  for(const extra of [{assets:{}},{topic:'上一期'},{format:'papersail.sample/2'},{name:' '},
    {signature:'https://example.org'},{signature:'<b>文字</b>'},{name:'\u202e藏字'},{signature:'x'.repeat(49)},
    {scheduleFirst:'1'},{kind:'other'},{layout:'unknown'}]){
    assert.throws(()=>readEdition({...design,...extra}))
  }
  for(const bad of [{color:'url(bad)'},{photo:'file:'},{size:12},{indent:0},{gap:Infinity},{line:NaN},{face:'unknown'}]){
    assert.throws(()=>readEdition({...design,style:{...design.style,...bad}}))
  }
  assert.throws(()=>parseEdition('中'.repeat(2800)),/8 KB/)
  assert.throws(()=>parseEdition('[]'))
  assert.throws(()=>parseEdition('{'))
})
test('local designs have collision and stale edit protection, article snapshots remain independent',()=>{
  const add={action:'add',id:'new',design}
  const saved=changeEdition(undefined,add)
  assert.throws(()=>changeEdition(saved,{...add,id:'other'}),/同名/)
  assert.throws(()=>changeEdition(saved,{...add,design:{...design,name:'另一份'}}),/标识/)
  assert.throws(()=>changeEdition(saved,{action:'remove',id:'card'}),/内置/)
  const next=changeEdition(saved,{action:'rename',id:'new',name:'新讲堂'})
  assert.throws(()=>changeEdition(next,{action:'remove',id:'new',before:'海岸讲堂'}),/变化/)
  assert.equal(saved.items[0].design.name,design.name)
  const def=changeEdition(next,{action:'default',id:'new'})
  assert.equal(editionList(def).defaultId,'new')
  assert.deepEqual(editionList(changeEdition(def,{action:'remove',id:'new'})),editionList())
})
test('date and caption move as a unit, independent fragments stay in order',()=>{
  const blocks=['hero','topic','intro',null,'intro','scheduleHeading','schedule','speaker','portrait','signature']
    .map((role,i)=>({id:'b'+i,type:role==='schedule'?'quote':'p',role,text:'**'+i+'**',custom:{size:18}}))
  const orig=structuredClone(blocks)
  const front=reorderLecture(blocks,true)
  assert.deepEqual(front.map(b=>b.id),[0,1,5,6,2,3,4,7,8,9].map(i=>'b'+i))
  assert.deepEqual(reorderLecture(front,false),orig)
  assert.deepEqual(blocks,orig)
  for(const type of ['html','h2']){
    const other=blocks.with(3,{type,text:'现场图集'})
    assert.throws(()=>reorderLecture(other,true),/现场图集/)
  }
  assert.throws(()=>reorderLecture([...blocks,blocks[6]],true),/一处/)
  assert.throws(()=>reorderLecture(blocks.filter(b=>b.role!=='schedule'),true),/一处/)
  assert.throws(()=>reorderLecture(blocks.toSpliced(6,0,blocks[3]),true),/分开/)
})

import {chapterOrder,appearance,arrangeChapters} from '../../src/core/editions.ts'
test('design accepts only bounded layout slots and exact section and style options',()=>{
  const order=chapterOrder(design)
  const slot={section:'intro',at:-1,preset:'notice',color:'#061532'}
  const look=appearance(design)
  const sample={...design,order,appearance:look,slots:[slot]}
  assert.deepEqual(readEdition(sample),sample)
  for(const change of [{order:order.slice(1)},{order:order.with(0,'intro')},{order:order.with(1,'other')},
    {scheduleFirst:false},{appearance:{...look,date:'weird'}},{appearance:{...look,html:'<a>'}},
    {slots:Array(21).fill(slot)}])assert.throws(()=>readEdition({...sample,...change}))
  for(const change of [{color:'javascript:'},{at:1.2},{at:-2},{section:'body'},{preset:'html'},{values:{name:'private'}}])
    assert.throws(()=>readEdition({...sample,slots:[{...slot,...change}]}))
})
test('moving chapters preserves attached biography, body pictures and component sequence',()=>{
  const order=['speaker','schedule','intro','registration','outline']
  const blocks=['hero','intro',null,'schedule','outline',null,'speaker','portrait',null,'registration',null,'signature']
    .map((role,i)=>({role,id:i,type:'p'}))
  const arranged=arrangeChapters(blocks,order)
  assert.deepEqual(arranged.map(b=>b.id),[0,6,7,8,3,1,2,9,10,4,5,11])
  const custom=blocks.with(2,{type:'html',text:'临时作品'})
  assert.throws(()=>arrangeChapters(custom,order),/临时作品/)
  assert.equal(arrangeChapters(custom,order,false,b=>b.text==='临时作品').length,blocks.length)
  assert.equal(arrangeChapters(blocks,order)[3],blocks[8])
})
test('moving tutorial date to the front leaves introductory text in place and closing art at the end',()=>{
  const source=['hero','intro','outline','album','speaker','portrait','scheduleHeading','schedule','closing']
  const order=chapterOrder({order:['intro','outline','speaker','schedule','registration'],scheduleFirst:false},true)
  const arr=arrangeChapters(source.map(role=>({role,type:'p'})),order)
  assert.deepEqual(arr.map(b=>b.role),['hero','scheduleHeading','schedule','intro','outline','album','speaker','portrait','closing'])
})

import {composeDesign,designOf,chapters,choices,presets} from '../../src/core/editions.ts'
test('a sample recipe round-trips with chapter and component placement, without carrying a byline',()=>{
  const order=['speaker','outline','intro','schedule','registration']
  const patch={order,appearance:{divider:'dots'},slots:[{preset:'quote',section:'intro'},{preset:'event',section:'hero',at:0,color:'#886622'}]}
  const saved=composeDesign(design,patch,design.style,'新样刊','')
  assert.equal(saved.scheduleFirst,false)
  assert.equal(saved.signature,'')
  assert.deepEqual(saved.slots[0],{section:'intro',preset:'quote',at:-1,color:design.style.color})
  assert.equal(saved.appearance.heading,'number')
  assert.deepEqual(saved.order,order)
  assert.deepEqual(composeDesign(builtins()[0].design,designOf(saved),saved.style,saved.name,''),saved)
  const switched=composeDesign(saved,{layout:'brief',slots:[]},saved.style,'另一份','自选署名')
  assert.deepEqual(switched.order,chapters)
  assert.equal(switched.appearance.heading,'theme')
  assert.equal(switched.slots.length,0)
  assert.equal(saved.slots.length,2)
  assert.equal(design.signature,'海岸编辑部')
  assert.equal(choices.heading.length,3)
  assert.equal(presets.length,10)
})
test('sample design rejects opaque fields, text, invalid placements and unsupported effects',()=>{
  const slot={preset:'quote',section:'hero'}
  for(const patch of [null,[],{order:null},{order:[...chapters.slice(1),'schedule']},{appearance:{panel:'x'}},
    {layout:'other'},{appearance:{html:'x'}},{slots:Array(21).fill(slot)},{topic:'x'},{signature:'x'},
    ...[{at:-2},{at:0.1},{section:'portrait'},{preset:'switch'},{text:'x'},{asset:'x'},{values:{text:'x'}}].map(v=>({slots:[{...slot,...v}]}))])
    assert.throws(()=>composeDesign(design,patch,design.style,'新样刊',''))
})
test('first-position slots travel with a chapter, including sections without native content',()=>{
  const slots=[{section:'intro',at:0},{section:'registration',at:0},{section:'intro',at:-1}]
  const hero={type:'image',role:'hero'},intro={type:'p',role:'intro'},date={type:'quote',role:'schedule'}
  const head={type:'html',sampleSlot:0},orphan={type:'html',sampleSlot:1},tail={type:'html',sampleSlot:2}
  const input=[hero,head,intro,tail,date,orphan]
  const sorted=arrangeChapters(input,['registration','schedule','intro','speaker','outline'],false,()=>true,slots)
  assert.deepEqual(sorted,[hero,orphan,date,head,intro,tail])
  const moved=[hero,intro,tail,date,head,orphan]
  assert.deepEqual(arrangeChapters(moved,['schedule','intro','registration','speaker','outline'],false,()=>true,slots),
    [hero,date,head,intro,tail,orphan])
})
