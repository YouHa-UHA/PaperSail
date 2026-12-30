import test from 'node:test'
import assert from 'node:assert/strict'
import { createSearch } from '../../src/core/shelf.ts'
import { blockIdentity, blockReceipt } from '../../src/core/blocks.ts'

const rows = Array.from({length: 30}, (_, i) => ({
  id: String(i), title: '活动 ' + (30 - i), updated: 30 - i,
  alias: i === 0 ? 'AI 选题' : '', folderId: i % 2 ? 'a' : ''
}))
rows[3].trashedAt = 11
rows[4].trashedAt = 13

test('搜索不改变原顺序，别名与微信标题都可查', () => {
  const query = createSearch()
  const snapshot = structuredClone(rows)
  assert.equal(query(rows,'all','name','活动')[0].title,'活动 1')
  assert.equal(query(rows,'all','oldest',' ai ')[0].id,'0')
  assert.equal(query(rows,'loose','newest','活动 30')[0].id,'0')
  assert.equal(query(rows,'a','newest','活动 30').length,0)
  assert.deepEqual(rows,snapshot)
})

test('按回收时间排序，最近编辑先取前 20 条再搜索', () => {
  const query = createSearch()
  assert.deepEqual(query(rows,'trash','newest','').map(r=>r.id), ['4','3'])
  assert.deepEqual(query(rows,'trash','oldest','').map(r=>r.id), ['3','4'])
  assert.equal(query(rows,'all','newest','').length,28)
  assert.equal(query(rows,'recent','oldest','').length,20)
  assert.equal(query(rows,'recent','oldest','活动 3').length,1)
})

test('替换索引后不会命中过时的标题', () => {
  const query = createSearch()
  assert.equal(query(rows,'all','name','AI').length,1)
  assert.equal(query(rows.map(r=>({...r,alias:''})),'all','name','AI').length,0)
})

test('组件和手改 HTML 共用存储类型，编辑能力取决于实际校验结果', () => {
  const html = { id:'a', type:'html', layout:{preset:'event'} }
  assert.deepEqual(blockIdentity(html,null),{id:'a',type:'html',storedType:'html'})
  assert.deepEqual(blockIdentity(html,html.layout),{id:'a',type:'layout',storedType:'html',preset:'event'})
})

test('不同版本的重试不会返回误导性的区块列表', () => {
  const doc = { revision:'B', blocks:[{id:'n',type:'p'}] }
  const source = () => null
  assert.deepEqual(blockReceipt(doc,source,'B'),blockReceipt(doc,source))
  assert.deepEqual(blockReceipt(doc,source,'A'),{appliedRevision:'A',requiresRead:true})
})
