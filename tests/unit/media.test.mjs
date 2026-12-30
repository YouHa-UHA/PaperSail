import test from 'node:test'
import assert from 'node:assert/strict'
import { previewFile, planMedia, portableArticle, estimateBytes, bodyOnly } from '../../src/core/media.ts'

const image = id => ({name:id+'.jpg',dataUrl:'data:image/jpeg;base64,YQ=='})
const make = () => ({
  title:'研讨会 🪴', id:'demo', updated:123, digest:'中文', style:{}, fromAgent:true,
  blocks:[{type:'image',asset:'cut',originalAsset:'original',frame:'square'},
    {type:'profile',asset:'face'},{type:'html',pictures:['extra','extra']},
    {type:'interactive',pictures:['cut','face']}],
  assets:Object.fromEntries(['cut','face','extra','original','cover','discard'].map(k=>[k,image(k)])),
  covers:{wide:{asset:'cover'},square:{asset:'cover',dataUrl:'data:image/jpeg;base64,Yg=='}}
})

test('交接按 ID 收集，重复槽位保留顺序，裁切和封面可还原',()=>{
  const d=make(), snapshot=structuredClone(d)
  const scope=planMedia(d)
  assert.deepEqual(scope.unused,['discard'])
  assert.equal(scope.originals,2)
  assert.equal(scope.body,3)
  assert.equal(scope.covers,2)
  const lean=portableArticle(d,'handoff')
  assert.equal(Object.keys(lean.assets).length,5)
  assert.deepEqual(lean.blocks,d.blocks)
  assert.equal(lean.fromAgent,undefined)
  assert.deepEqual(portableArticle(d,'backup').assets,d.assets)
  assert.deepEqual(Object.keys(bodyOnly(d).assets),['cut','face','extra'])
  assert.deepEqual(d,snapshot)
})

test('预计大小包含中文和重复封面数据，不序列化原图正文',()=>{
  const d=portableArticle(make(),'backup')
  const bytes=()=>Buffer.byteLength(JSON.stringify({format:'papersail-1',article:d}))
  assert.equal(estimateBytes(d,{}),bytes())
  d.assets.cover={name:'图.png',dataUrl:'union/demo.png'}
  assert.equal(estimateBytes(d,{}),null)
  const size=estimateBytes(d,{'union/demo.png':5})
  d.assets.cover.dataUrl='data:image/png;base64,YWJjZGU='
  assert.equal(size,bytes())
})

test('只含封面的稿件、无图稿件与全部备选素材',()=>{
  const d=make()
  d.blocks=[{type:'p',text:'文稿'}]
  assert.deepEqual(Object.keys(portableArticle(d,'handoff').assets),['cover'])
  d.covers={}
  assert.deepEqual(portableArticle(d,'handoff').assets,{})
  assert.equal(planMedia(d).unused.length,6)
  assert.deepEqual(bodyOnly(d).assets,{})
})

test('原图缺失或导出范围无效就中止，不能悄悄改成完整导出',()=>{
  for(const key of ['cover','cut','face','extra','original']){
    const d=make()
    delete d.assets[key]
    assert.throws(()=>portableArticle(d,'handoff'),/缺失/)
  }
  assert.throws(()=>portableArticle(make(),'unexpected'),/范围/)
})

test('预览只选一个可展示的文件，按横版、方版、正文的顺序回退',()=>{
  const doc=make()
  assert.equal(previewFile(doc),doc.assets.cover)
  delete doc.covers.wide
  assert.equal(previewFile(doc).dataUrl,doc.covers.square.dataUrl)
  doc.covers={}
  assert.equal(previewFile(doc),doc.assets.cut)
  doc.blocks=doc.blocks.slice(2)
  assert.equal(previewFile(doc),doc.assets.extra)
  doc.blocks=[]
  assert.equal(previewFile(doc),undefined)
})
