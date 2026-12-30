import test from 'node:test'
import assert from 'node:assert/strict'
import api from '../../desktop/wechat-session.cjs'

function setup() {
  const session=new api.WechatSession()
  const sent=[]
  const tab={generation:0,wc:{send:(channel,id,message)=>sent.push({channel,id,message})}}
  const last=()=>sent.at(-1)
  async function confirm(blank=false) {
    const pending=session.probe(tab)
    session.receive(tab.wc,last().id,{ok:true,fingerprint:'target',blank})
    assert.equal((await pending).ok,true)
  }
  return {tab,session,last,confirm}
}

test('only the checked view and the most recent request may confirm a target',async()=>{
  const {tab,session,last}=setup()
  assert.equal(session.probe(undefined).ok,false)
  const first=session.probe(tab)
  const old=last()
  const second=session.probe(tab)
  assert.equal((await first).ok,false)
  const reply={ok:true,fingerprint:'target',blank:true}
  session.receive(tab.wc,old.id,reply)
  session.receive({},last().id,reply)
  assert.equal(session.insert(tab,'target',{},true).ok,false)
  session.receive(tab.wc,last().id,reply)
  assert.deepEqual(await second,reply)
  assert.equal(session.insert({...tab},'target',{},true).ok,false)
  assert.equal(session.insert(tab,'another',{},true).ok,false)
  session.interrupt(tab)
  assert.equal(session.insert(tab,'target',{},true).ok,false)
})

test('overwriting requires confirmation, consumed once and never implied for a blank page',async()=>{
  const {tab,session,last,confirm}=setup()
  await confirm()
  assert.equal(session.insert(tab,'target',{},false).ok,false)
  for (const blank of [false,true]) {
    await confirm(blank)
    const write=session.insert(tab,'target',{},true)
    assert.equal(last().message.overwrite,!blank)
    assert.equal(session.writing,true)
    assert.equal(session.insert(tab,'target',{},true).ok,false)
    assert.equal(session.probe(tab).ok,false)
    assert.equal(typeof session.read,'undefined')
    session.receive(tab.wc,last().id,{ok:true})
    assert.equal((await write).ok,true)
    assert.equal(session.writing,false)
    assert.equal(session.insert(tab,'target',{},true).ok,false)
  }
})

test('a failed recheck invalidates the first check, interruption cancels the guest and ignores late results',async()=>{
  const {tab,session,last,confirm}=setup()
  await confirm()
  const recheck=session.probe(tab)
  session.receive(tab.wc,last().id,{ok:false})
  assert.equal((await recheck).ok,false)
  assert.equal(session.insert(tab,'target',{},true).ok,false)
  await confirm()
  const write=session.insert(tab,'target',{},true)
  const id=last().id
  session.interrupt(tab)
  assert.equal(last().channel,'papersail:cancel')
  assert.equal(last().id,id)
  assert.equal((await write).partial,true)
  session.receive(tab.wc,id,{ok:true,fingerprint:'target'})
  assert.equal(session.insert(tab,'target',{},true).ok,false)
})

test('timeout includes image budget, stops the guest and leaves the next check usable',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {tab,session,last,confirm}=setup()
  await confirm()
  const write=session.insert(tab,'target',{images:[{}],cover:{}},true)
  const id=last().id
  t.mock.timers.tick(105999)
  assert.equal(session.writing,true)
  t.mock.timers.tick(1)
  const result=await write
  assert.equal(result.partial,true)
  assert.match(result.error,/超时/)
  assert.equal(last().channel,'papersail:cancel')
  assert.equal(last().id,id)
  assert.equal(session.writing,false)
  assert.equal(session.insert(tab,'target',{},true).ok,false)
  await confirm()
})

test('failed dispatch, changed generation and malformed replies supply no write permission',async()=>{
  const {tab,session,last,confirm}=setup()
  assert.equal((await session.probe({generation:0,wc:{send(){throw Error('closed')}}})).ok,false)
  const old=session.probe(tab)
  tab.generation++
  session.receive(tab.wc,last().id,{ok:true,fingerprint:'target'})
  assert.equal((await old).ok,false)
  const probe=session.probe(tab)
  session.receive(tab.wc,last().id,null)
  assert.equal((await probe).ok,false)
  await confirm()
  tab.generation++
  assert.equal(session.insert(tab,'target',{},true).ok,false)
})
