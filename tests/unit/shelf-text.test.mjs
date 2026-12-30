import test from 'node:test'
import assert from 'node:assert/strict'
import { createSearch, indexBodyText } from '../../src/core/shelf.ts'

const row = {id:'i',title:'风声',alias:'岛屿',updated:1,folderId:'海报'}
const doc = {blocks:[{text:'潮水**退去**'}, {text:'下一页：ＡＢＣ  123', html:'<img src="hidden.jpg"/>'}],
  assets:{photo:{name:'秘密图册',dataUrl:'data:not-for-indexing'}}}

test('纯文本索引使用可见正文，不读取标记、图像及正文之外的字段', () => {
  const body = indexBodyText(doc)
  assert.equal(body,'潮水退去 下一页:abc 123')
  const query = createSearch()
  const index = new Map([['i',body]])
  const source = [row]
  for (const q of ['潮水退去', '  岛屿  ', '下一页：Abc   123','风声']) {
    assert.deepEqual(query(source,'all','name',q,index),source)
  }
  for (const q of ['hidden.jpg','秘密图册','data:']) assert.equal(query(source,'all','name',q,index).length,0)
  assert.deepEqual(query(source,'loose','name','潮水',index),[])
  assert.deepEqual(query(source,'海报','name','潮水',index),source)
  assert.deepEqual(query(source,'trash','newest','潮水',index),[])
  assert.deepEqual(query(source,'all','name','潮水',new Map()),[])
  assert.equal(doc.blocks[0].text,'潮水**退去**')
})
