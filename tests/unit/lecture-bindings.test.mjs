import test from 'node:test'
import assert from 'node:assert/strict'
import {bindings,builtins,composeDesign,designOf,parseEdition,planBindings,readEdition} from '../../src/core/editions.ts'

const base=builtins()[1].design
const slot=(bind,preset=bindings[bind].presets[0])=>({section:'hero',preset,bind})
const design=(...slots)=>composeDesign(base,{slots},base.style,'自动样刊','')
const fields={intro:'先到门口集合\n09:00｜入场\n09:30—10:00 | 第一场\n合影',bio:'讲师资料',
  registration:'二维码参加',organizer:'学术部',outline:'一｜观察\n二｜讨论'}
test('all source and component pairs are explicit, unique, data free and portable',()=>{
  for(const [key,rule] of Object.entries(bindings)){
    for(const preset of rule.presets){
      const d=design(slot(key,preset))
      assert.equal(d.slots[0].section,rule.section)
      assert.deepEqual(parseEdition(JSON.stringify(d)),d)
      assert.deepEqual(composeDesign(base,designOf(d),base.style,d.name,''),d)
    }
  }
  for(const bad of [slot('intro','event'),{...slot('intro'),bind:'constructor'},{...slot('intro'),bind:null},
     {...slot('intro'),bind:'姓名'},{...slot('intro'),values:{text:'x'}},{...slot('intro'),bind:{source:'intro'}}])
    assert.throws(()=>design(bad))
  assert.throws(()=>design(slot('intro'),slot('intro','notice')),/重复/)
  assert.throws(()=>design(slot('bio'),slot('speaker')),/简介/)
  assert.throws(()=>design(slot('speaker'),slot('bio')),/简介/)
  const manual=design({preset:'notice',section:'intro'})
  assert.deepEqual(readEdition(manual),manual)
  assert.deepEqual(planBindings(manual.slots,fields).remaining,fields)
})
test('agenda rows stay separate from the intro regardless of slot order',()=>{
  const d=design(slot('intro'),slot('agenda'),slot('outline'),slot('registration'),slot('organizer'),slot('speaker'),slot('schedule'))
  const r=planBindings(d.slots,Object.freeze({...fields}))
  assert.equal(r.values.slot0_text,'先到门口集合\n合影')
  assert.equal(r.values.slot1_rows,'09:00｜入场\n09:30—10:00｜第一场')
  assert.equal(r.values.slot2_rows,fields.outline)
  assert.equal(r.values.slot3_text,fields.registration)
  assert.equal(r.values.slot4_rows,'主办部门｜学术部')
  assert.deepEqual(r.native,{speaker:5,schedule:6})
  assert.deepEqual(r.remaining,{intro:'',bio:fields.bio,outline:'',registration:'',organizer:''})
  const second=planBindings(d.slots,{...fields,intro:'新一期',registration:'',organizer:'',outline:''})
  assert.deepEqual(second.values,{slot0_text:'新一期'})
  assert.doesNotMatch(JSON.stringify(d),/入场|学术部|合影/)
})
test('invalid, long or absent values preserve ordinary fields and do not invent a schedule',()=>{
  const d=design(slot('agenda'),slot('outline'),slot('organizer'))
  for(const intro of ['下午 09:00｜看潮','24:61｜错','12:00｜  ',Array(52).fill('11:00｜过多').join('\n'),
    '11:00｜'+'字'.repeat(5001),'','9:00 在门口']){
    const input={...fields,intro,outline:'第一项\n二｜讨论',organizer:'多行\n主办'}
    const r=planBindings(d.slots,input)
    assert.deepEqual(r.remaining,input)
    assert.deepEqual(r.values,{})
  }
  const long={...fields,intro:'甲'.repeat(5001)}
  assert.equal(planBindings(design(slot('intro')).slots,long).remaining.intro,long.intro)
})
test('missing optional data hides only its own component and does not leak last issue',()=>{
  const slots=design(slot('intro','notice'),slot('bio'),slot('registration'),slot('organizer','notice')).slots
  const first=planBindings(slots,fields)
  assert.equal(first.values.slot3_text,fields.organizer)
  assert.equal(first.values.slot1_text,fields.bio)
  const next=planBindings(slots,{...fields,registration:'',bio:'',organizer:'',intro:'新材料'})
  assert.deepEqual(next.values,{slot0_title:'活动介绍',slot0_text:'新材料'})
})
