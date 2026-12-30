import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {prepare} from '../../desktop/public-profile.cjs'
import product from '../../desktop/product.cjs'
function fixture(t) {
  // This fixture exercises the Mac importer only. Node reports uid 0 for
  // synthetic Windows files and Windows needs no elevation for a junction.
  if(process.platform==='win32' && !process.getuid) {
    process.getuid=()=>0
    t.after(()=>{delete process.getuid})
  }
  const dir=fs.mkdtempSync(join(tmpdir(),'ps-profile-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const dest=join(dir,'PaperSail Public'),prev=join(dir,'纸帆 2')
  for(const name of ['纸帆','纸帆 2 预览版','纸帆开发版']){
    fs.mkdirSync(join(dir,name,'IndexedDB'),{recursive:true})
    fs.writeFileSync(join(dir,name,'IndexedDB','private'),'private')
  }
  return {dest,prev}
}
test('stable public profile, fresh install ignores private builds', t=>{
  const {dest}=fixture(t)
  assert.equal(product.connector,'papersail_public')
  if(process.platform==='win32') {
    assert.equal(product.profile,process.env.PAPERSAIL_TEST_PROFILE || join(process.env.APPDATA,'PaperSail Public'))
  } else assert.ok(product.profile.endsWith('/PaperSail Public'))
  assert.equal(prepare(dest),'new')
  assert.deepEqual(fs.readdirSync(dest),[])
})
test('upgrade copies only the public library once without touching source or sessions',t=>{
  const {dest,prev}=fixture(t)
  for(const name of ['IndexedDB','Local Storage','Partitions','agent']){
    fs.mkdirSync(join(prev,name),{recursive:true})
    fs.writeFileSync(join(prev,name,'entry'),'old')
  }
  assert.equal(prepare(dest),'migrated')
  assert.deepEqual(fs.readdirSync(dest).sort(),['IndexedDB','Local Storage'])
  fs.writeFileSync(join(dest,'IndexedDB','entry'),'new')
  assert.equal(prepare(dest),'existing')
  assert.equal(fs.readFileSync(join(dest,'IndexedDB','entry'),'utf8'),'new')
  assert.equal(fs.readFileSync(join(prev,'IndexedDB','entry'),'utf8'),'old')
})
test('busy or linked library is never partially adopted',t=>{
  const {dest,prev}=fixture(t)
  fs.mkdirSync(join(prev,'IndexedDB'),{recursive:true})
  const link=(target,path)=>process.platform==='win32'?
    fs.symlinkSync(join(prev,'..','纸帆'),path,'junction'):fs.symlinkSync(target,path)
  link('old-client',join(prev,'SingletonLock'))
  assert.throws(()=>prepare(dest))
  fs.unlinkSync(join(prev,'SingletonLock'))
  link('/tmp',join(prev,'IndexedDB','other'))
  assert.throws(()=>prepare(dest))
  assert.ok(!fs.existsSync(dest))
})
