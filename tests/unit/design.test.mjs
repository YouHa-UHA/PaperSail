import test from 'node:test'
import assert from 'node:assert/strict'
import {paint,readClasses,mergeScheme,schemes,sectionMove,bodyStyle,bodyMetrics,patchStyle,exception,inherit} from '../../src/core/design.ts'
test('分类样式只接受受限值，不接受 CSS 或元数据',()=>{
  for(const v of [{size:Infinity},{color:'red;background:url(x)'},{rule:'url'},{name:'old'},{radius:60},null,JSON.parse('{"__proto__":{}}')])assert.throws(()=>paint(v))
  for(const {style} of Object.values(schemes))assert.deepEqual(readClasses(style.classes),style.classes)
})
test('取用标题方案保持其余样式，试排不改当前稿',()=>{
  const base=structuredClone(schemes.coast.style)
  const next=mergeScheme(base,schemes.letter.style,'headings')
  assert.equal(next.classes.h2.rule,'framed')
  assert.equal(next.classes.image.radius,10)
  assert.equal(next.face,'sans')
  assert.deepEqual(base,schemes.coast.style)
})
test('章节移动保持章内顺序，两向移动可还原',()=>{
  const a=['p','h2','p','h3','image','h2','quote','h2','p'].map((type,i)=>({i,type}))
  const b=sectionMove(a,1,5)
  assert.deepEqual(b.map(v=>v.i),[0,5,6,1,2,3,4,7,8])
  assert.deepEqual(sectionMove(b,3,1),a)
  assert.equal(sectionMove(a,1,3),a)
})

test('只换正文保留约束标题、图片与题注的稿件默认值',()=>{
  const base=structuredClone(schemes.coast.style)
  const next=mergeScheme(base,schemes.letter.style,'body')
  for(const key of ['color','size','gap','line','inset','theme','face'])assert.equal(next[key],base[key])
  for(const kind of ['h2','h3','quote','image'])assert.deepEqual(next.classes[kind],base.classes[kind])
  assert.equal(next.classes.p.size,schemes.letter.style.size)
  assert.equal(next.classes.p.inset,schemes.letter.style.inset)
  assert.equal(bodyStyle(base,{weight:700,size:24}).classes.p.size,24)
  assert.deepEqual(base,schemes.coast.style)
})
test('配色统一只移除当前范围的颜色例外，保留原稿、字重与间距',()=>{
  const decoration={rule:'bookends',before:18,gap:0,weight:600,color:'#135467',accent:'#AB5412'}
  const orig={type:'h2',decoration}
  assert.deepEqual(paint(decoration),decoration)
  assert.equal(exception(orig,'body'),false)
  assert.equal(inherit(orig,'body'),orig)
  const next=inherit(orig,'palette')
  assert.deepEqual(next.decoration,{rule:'bookends',before:18,gap:0,weight:600})
  assert.equal(orig.decoration.color,'#135467')
  for(const patch of [{weight:450},{weight:'700'},{accent:'url(x)'},{before:61},{line:2.6},{inset:-1}]){
    assert.throws(()=>paint(patch))
  }
})
test('借入标题后，普通换色和仅配色都能覆盖旧的同类颜色',()=>{
  const borrowed=mergeScheme(schemes.press.style,schemes.letter.style,'headings')
  borrowed.classes.h2.accent='#ab2312'
  const original=structuredClone(borrowed)
  const palette=mergeScheme(borrowed,schemes.coast.style,'palette')
  const manual=patchStyle(borrowed,{color:schemes.coast.style.color})
  assert.deepEqual(manual,palette)
  assert.equal(palette.classes.h2.color,undefined)
  assert.equal(palette.classes.h2.accent,undefined)
  assert.equal(palette.classes.h3.color,undefined)
  assert.equal(palette.classes.h2.rule,borrowed.classes.h2.rule)
  assert.deepEqual(palette.classes.quote,borrowed.classes.quote)
  const custom=mergeScheme(palette,{...schemes.letter.style,classes:{p:{color:'#111111',size:20},h2:{accent:'#ffd500'}}},'palette')
  assert.deepEqual(custom.classes.p,{color:'#111111'})
  assert.equal(custom.classes.h2.accent,'#ffd500')
  assert.deepEqual(borrowed,original)
})
test('读取和调整正文只作用于正文，保留标题所依赖的默认值',()=>{
  const borrowed=mergeScheme(schemes.press.style,schemes.letter.style,'body')
  borrowed.classes.p.color='#345678'
  const next=patchStyle(borrowed,{size:19,gap:12,line:2.05,inset:16,face:'sans',indent:false})
  assert.deepEqual(bodyMetrics(next),{theme:'classic',color:borrowed.color,size:19,gap:12,line:2.05,inset:16,face:'sans',indent:false})
  assert.equal(next.size,schemes.press.style.size)
  assert.equal(borrowed.classes.p.size,17)
  assert.equal(next.classes.p.color,'#345678')
  assert.deepEqual(next.classes.h2,borrowed.classes.h2)
  assert.deepEqual(patchStyle(next,{...schemes.coast.style,classes:{}}).classes,{})
})
