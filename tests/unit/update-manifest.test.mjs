import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {generateKeyPairSync,sign} from 'node:crypto'
import manifest from '../../desktop/update-manifest.cjs'

const {assetName,compareVersions,verifyManifest,MAX_MANIFEST} = manifest
const pair=generateKeyPairSync('ed25519')
const publicPem=pair.publicKey.export({type:'spki',format:'pem'})
const privatePem=key=>key.export({type:'pkcs8',format:'pem'})
const version='3.0.10'
function fixture() {
  return {schema:1,product:'app.papersail.public',channel:'stable',version,notes:'修改标题\n恢复编辑',
    assets:{
      'darwin-arm64':{name:'PaperSail-3.0.10-Mac-arm64.zip',size:1,sha256:'a'.repeat(64)},
      'win32-x64':{name:'PaperSail-3.0.10-Setup-x64.exe',size:2**31-1,sha256:'0'.repeat(64)},
    }}
}
function seal(body) {
  const bytes=Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body))
  return {payload:bytes.toString('base64'),signature:sign(null,bytes,pair.privateKey).toString('base64')}
}
const read=env=>verifyManifest(Buffer.from(JSON.stringify(env)),publicPem)

test('stable versions compare numerically and only select expected desktop packages',()=>{
  for(const [x,y] of [['3.0.10','3.0.9'],['3.1.0','3.0.99'],['10.0.0','9.9.9']]) {
    assert.equal(compareVersions(x,y),1)
    assert.equal(compareVersions(y,x),-1)
  }
  assert.equal(compareVersions(version,version),0)
  for(const v of [1,[],null,' 3.0.1','3.1.0\n','03.1.2','v3.1.0','3.1','3.1.0-rc.1','3.1.0+dev','3.2.-1','3.0.1/..','3.0.9007199254740992']) {
    assert.throws(()=>compareVersions(version,v))
    assert.throws(()=>assetName(v,'win32-x64'))
  }
  assert.throws(()=>assetName(version,'win32-arm64'))
  for(const [target,file] of Object.entries(fixture().assets)) assert.equal(assetName(version,target),file.name)
})

test('verify original UTF-8 bytes with the pinned Ed25519 key and reject unsigned metadata',()=>{
  const env=seal(fixture())
  assert.deepEqual(read(env),fixture())
  assert.deepEqual(verifyManifest(JSON.stringify(env),pair.publicKey),fixture())
  assert.throws(()=>verifyManifest(JSON.stringify(env),pair.privateKey))
  assert.throws(()=>verifyManifest(JSON.stringify(env),generateKeyPairSync('ed448').publicKey))
  assert.deepEqual(verifyManifest(JSON.stringify(env)+'\n',publicPem),fixture())
  const other=generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'})
  assert.throws(()=>verifyManifest(JSON.stringify(env),other))
  assert.throws(()=>read({...env,payload:seal({...fixture(),notes:'换过的内容'}).payload}))
  assert.throws(()=>read({...env,signature:Buffer.alloc(64).toString('base64')}))
  assert.throws(()=>read({...env,signature:env.signature.trimEnd()+'!'}))
  assert.throws(()=>read({...env,payload:env.payload+'\n'}))
  assert.throws(()=>read({...env,url:'https://example.invalid'}))
  assert.throws(()=>read({payload:env.payload}))
  assert.throws(()=>read(seal(Buffer.from([0xff]))))
  assert.throws(()=>verifyManifest(Buffer.from(JSON.stringify(env).padEnd(MAX_MANIFEST+1)),publicPem))
  assert.throws(()=>read(null))
  assert.throws(()=>read(['a','b']))
})

test('even signed input cannot redirect downloads, omit a platform or exceed limits',()=>{
  const source=fixture()
  for(const edit of [{schema:2},{channel:'beta'},{product:'other'},{version:'3.0.10-beta'},
    {notes:null},{notes:'a'.repeat(4097)},{notes:'\u202eexe'},{notes:'\ud800'},{extra:true},
    {assets:{'darwin-arm64':source.assets['darwin-arm64']}},{assets:{...source.assets,'linux-x64':{}}}]) {
    assert.throws(()=>read(seal({...source,...edit})))
  }
  for (const target of Object.keys(source.assets)) {
    for(const edit of [{name:'../setup.exe'},{name:'..\\setup.exe'},{name:'https://example.invalid/setup.exe'},
      {name:'PaperSail-3.0.8-Setup-x64.exe'},{size:2**31},{size:-1},{size:1.5},{size:0},{size:'1'},
      {sha256:'A'.repeat(64)},{sha256:'0'.repeat(63)},{url:'https://example.invalid'}]) {
      const body=fixture()
      Object.assign(body.assets[target],edit)
      assert.throws(()=>read(seal(body)))
    }
  }
})

test('offline CLI signs both final artifacts, refuses mismatched keys and verifies with public files alone',t=>{
  // Stage a throwaway publisher outside the real workspace, including its own key pin.
  const temp=fs.mkdtempSync(join(tmpdir(),'papersail-sign-'))
  t.after(()=>fs.rmSync(temp,{force:true,recursive:true,maxRetries:4}))
  const root=join(temp,'repo'), dir=join(temp,'双端 安装包')
  for (const path of [dir,join(root,'tools'),join(root,'desktop')]) fs.mkdirSync(path,{recursive:true})
  for (const item of ['tools/sign-update.cjs','desktop/update-manifest.cjs'])
    fs.copyFileSync(new URL('../../'+item,import.meta.url),join(root,item))
  fs.writeFileSync(join(root,'desktop','update-public.cjs'),'module.exports='+JSON.stringify(publicPem))
  fs.writeFileSync(join(root,'desktop','package.json'),JSON.stringify({version}))
  const notes=join(temp,'notes.txt'), key=join(temp,'local-only'), output=join(dir,'papersail-update.json')
  fs.writeFileSync(notes,'保存后再打开\r\n修订保留\r\n')
  const args=['--notes',notes,'--key',key]
  const run=(action,code,...flags)=>{
    const child=spawnSync(process.execPath,['tools/sign-update.cjs',action,'--dir',dir,...flags],
      {cwd:root,encoding:'utf8',env:{...process.env,PAPERSAIL_SIGNING_KEY_FILE:''}})
    assert.equal(child.status,code,child.stderr)
    assert.ok(!child.stderr.includes(key))
  }
  const mac=join(dir,assetName(version,'darwin-arm64')),win=join(dir,assetName(version,'win32-x64'))
  fs.writeFileSync(mac,'zip')
  fs.writeFileSync(key,privatePem(generateKeyPairSync('ed25519').privateKey),{mode:0o600})
  run('sign',1,...args) // Missing Windows package.
  fs.writeFileSync(win,'exe')
  run('sign',1,...args) // Valid key, wrong publisher.
  assert.ok(!fs.existsSync(output))
  fs.writeFileSync(key,privatePem(pair.privateKey))
  fs.renameSync(key,join(dir,'key'))
  run('sign',1,'--notes',notes,'--key',join(dir,'key'))
  fs.renameSync(join(dir,'key'),key)
  if (process.platform!=='win32') {
    fs.chmodSync(key,0o644)
    run('sign',1,...args)
    fs.chmodSync(key,0o600)
  }
  assert.ok(!fs.existsSync(output))
  run('sign',0,...args)
  const actual=verifyManifest(fs.readFileSync(output),publicPem)
  assert.equal(actual.notes,'保存后再打开\n修订保留')
  assert.equal(actual.assets['win32-x64'].size,3)
  run('sign',1,...args) // No clobber.
  fs.unlinkSync(key)
  run('verify',0)
  fs.writeFileSync(win,'ex!')
  run('verify',1) // Same size, different bytes.
  fs.writeFileSync(win,'exe')
  fs.truncateSync(mac,2)
  run('verify',1)
})
