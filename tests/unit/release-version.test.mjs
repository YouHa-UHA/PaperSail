import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import checkGenerated from '../../tools/check-generated.cjs'

test('only clean source may omit outputs; stale UI and gallery each stop a release',t=>{
  const root=fs.mkdtempSync(join(tmpdir(),'ps-release-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const check=(packaged=false)=>checkGenerated(root,'3.0.1',{packaged})
  const ui=join(root,'extension/generated/papersail.js')
  const gallery=join(root,'skills/papersail-editor/references/gallery.html')
  const installed=join(root,'desktop/papersail-editor/references/gallery.html')
  for(const file of [ui,gallery,installed])fs.mkdirSync(dirname(file),{recursive:true})
  check()
  assert.throws(()=>check(true),/Missing/)
  fs.writeFileSync(ui,'e.version=`3.0.0`')
  assert.throws(()=>check(),/Missing/)
  fs.writeFileSync(gallery,'<small>v3.0.1</small>')
  assert.throws(()=>check(),/Stale editor/)
  fs.writeFileSync(ui,'e.version="3.0.1"')
  check()
  fs.writeFileSync(gallery,'<small>v3.0.0</small>')
  assert.throws(()=>check(),/Stale component/)
  fs.renameSync(gallery,installed)
  assert.throws(()=>check(true),/Stale component/)
  fs.writeFileSync(installed,'<small>v3.0.1</small>')
  check(true)
})
