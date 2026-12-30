import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import fs from 'node:fs'
import {join,basename} from 'node:path'
import {EventEmitter} from 'node:events'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import api from '../../desktop/updates.cjs'
import network from '../../desktop/update-fetch.cjs'
import protocol from '../../desktop/update-manifest.cjs'
import windows from '../../desktop/update-windows.cjs'

const pair=generateKeyPairSync('ed25519')
const zip=Buffer.from('PK sample ZIP'),exe=Buffer.from('MZ sample EXE')
const data={'darwin-arm64':zip,'win32-x64':exe}
function seal(version='3.1.0',notes='更新说明'){
  const assets={}
  for(const [target,input] of Object.entries(data))assets[target]={
    name:protocol.assetName(version,target),size:input.length,sha256:createHash('sha256').update(input).digest('hex')
  }
  const body=Buffer.from(JSON.stringify({schema:1,product:'app.papersail.public',channel:'stable',version,assets,notes}))
  return JSON.stringify({payload:body.toString('base64'),signature:sign(null,body,pair.privateKey).toString('base64')})
}
function setup(t,override={}){
  const profile=fs.mkdtempSync(join(tmpdir(),'ps-release-')),root=join(profile,'packages')
  t.after(()=>fs.rmSync(profile,{recursive:true,force:true,maxRetries:5}))
  const calls=[],published=[],shown=[],marked=[]
  const options={profile,root,current:'3.0.0',platform:'darwin',arch:'arm64',publicKey:pair.publicKey,
    publish:s=>published.push(s),reveal:f=>shown.push(f),mark:f=>marked.push(f),openRelease:u=>shown.push(u),
    request:async (url,init)=>{
      calls.push([url,init])
      if(url===network.FEED)return new Response(seal())
      if(url.startsWith(network.RELEASES+'/download/'))return Response.redirect('https://release-assets.githubusercontent.com/asset',302)
      return new Response(options.platform==='darwin'?zip:exe)
    },...override}
  const start=()=>api.createUpdates(options)
  return {calls,root,profile,published,shown,marked,options,start,service:start()}
}
test('daily throttle, explicit retry, signed cache, later, skip, and auto opt-out survive restarts',async t=>{
  let now=Date.now()
  const {service:s,calls,start,options}=setup(t,{now:()=>now})
  const found=await s.act('scheduled')
  assert.equal(found.phase,'available');assert.equal(found.notify,true);assert.equal(calls.length,1)
  await s.act('scheduled');assert.equal(calls.length,1)
  assert.equal((await s.act('later')).notify,false)
  assert.equal(start().state().notify,false)
  now+=86400000;assert.equal((await s.act('scheduled')).notify,true)
  await s.act('skip')
  const copy=start()
  assert.equal((await copy.act('check')).skipped,true)
  await copy.act('disable');now+=86400000
  assert.equal((await start().act('scheduled')).auto,false);assert.equal(calls.length,3)
  await copy.act('enable')
  options.request=async()=>new Response(seal('3.1.1'))
  const next=await start().act('scheduled')
  assert.equal(next.skipped,false);assert.equal(next.notify,true);assert.equal(next.version,'3.1.1')
})
test('only signed, strictly newer stable releases are offered, no local paths reach the renderer',async t=>{
  for(const version of ['2.10.1','3.0.0']){
    const {service:s}=setup(t,{request:async()=>new Response(seal(version))})
    assert.equal((await s.act('check')).phase,'current')
    assert.equal((await s.act('download')).version,'')
  }
  let response=seal()
  const {service:s,profile,shown,root}=setup(t,{request:async()=>new Response(response)})
  assert.equal((await s.act('check')).phase,'available')
  response=seal('3.0.1')
  assert.equal((await s.act('check')).phase,'error')
  assert.equal(s.state().version,'3.1.0')
  await s.act('release');assert.deepEqual(shown,[network.RELEASES])
  assert(!JSON.stringify(s.state()).includes(profile));assert(!fs.existsSync(root))
})
test('Mac verified download, re-open and show, refuse modified archive and ignore install requests',async t=>{
  const {service:s,calls,shown,marked,start,published}=setup(t)
  await s.act('check');assert.equal(calls.length,1)
  const ready=await s.act('download')
  assert.equal(ready.phase,'ready');assert.equal(ready.received,zip.length)
  assert.equal(calls[1][0],network.RELEASES+'/download/v3.1.0/PaperSail-3.1.0-Mac-arm64.zip')
  assert.equal(marked.length,1)
  for(const [,opts] of calls){
    assert.equal(opts.redirect,'manual');assert.equal(opts.credentials,'omit')
    assert(!Object.keys(opts.headers).some(k=>/cookie|auth/i.test(k)))
  }
  assert(published.some(p=>p.phase==='downloading'&&p.received>0))
  assert.equal((await s.act('install')).phase,'ready')
  const again=start()
  await again.act('reveal');assert.equal(basename(shown[0]),'PaperSail-3.1.0-Mac-arm64.zip')
  assert.deepEqual(fs.readFileSync(shown[0]),zip)
  fs.writeFileSync(shown[0],Buffer.alloc(zip.length))
  assert.equal((await again.act('reveal')).phase,'error');assert.equal(shown.length,1)
  assert.equal((await again.act('download')).phase,'ready')
})
test('Windows only starts a verified installer after a second check, cancellation allows retry',async t=>{
  let calls=0
  const {service:s,shown}=setup(t,{platform:'win32',arch:'x64',canInstall:true,install:async(f,v,verify)=>{
    assert.equal(basename(f),'PaperSail-3.1.0-Setup-x64.exe');assert.equal(v,'3.1.0')
    if(!calls++){return '保存尚未完成'}
    await verify();return true
  }})
  await s.act('check');await s.act('download')
  assert.equal((await s.act('install')).phase,'ready')
  await s.act('reveal');fs.writeFileSync(shown[0],Buffer.alloc(exe.length))
  assert.equal((await s.act('install')).phase,'error')
  await s.act('download')
  assert.equal((await s.act('install')).phase,'installing')
  assert.equal(calls,3)
  const portable=setup(t,{platform:'win32',arch:'x64',install:()=>assert.fail('portable installer started')}).service
  await portable.act('check');await portable.act('download')
  assert.equal((await portable.act('install')).phase,'ready')
})
test('missing, oversized, redirected, invalid and unsigned manifests never authorize a download',async t=>{
  for(const fail of [()=>new Response(null,{status:404}),()=>new Response(null,{status:429}),
    ()=>new Response(' '.repeat(65537)),()=>new Response('{}'),()=>new Response(seal().replace('signature','other')),
    ()=>Response.redirect('https://github.com/another/other/releases/latest/download/x'),
    ()=>Response.redirect('https://release-assets.githubusercontent.com.example.org/pkg'),
    ()=>Response.redirect('http://github.com/YouHa-UHA/PaperSail/releases/a'),
    ()=>Response.redirect(network.FEED)]){
    const asked=[]
    const {service:s}=setup(t,{request:async url=>{asked.push(url);return fail()}})
    assert.equal((await s.act('scheduled')).phase,'idle')
    assert.equal((await s.act('check')).phase,'error')
    assert.equal((await s.act('download')).version,'')
    assert(asked.every(url=>url===network.FEED))
  }
})
test('length, digest and cancellation remove partial downloads; foreground clicks interrupt a stalled daily check', async t=>{
  const {service:s,root,options,start}=setup(t)
  await s.act('check')
  for(const bad of [Buffer.from('a'),Buffer.alloc(zip.length),Buffer.alloc(zip.length+1)]){
    options.request=async()=>new Response(bad)
    const trying=api.createUpdates(options)
    assert.equal(trying.state().phase,'available')
    assert.equal((await trying.act('download')).phase,'error')
    assert.deepEqual(fs.readdirSync(root),[])
  }
  options.request=async (url,init)=>new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}))
  const slow=start(),down=slow.act('download')
  assert.equal(slow.state().phase,'downloading')
  await slow.act('cancel');assert.equal((await down).phase,'available')
  assert.deepEqual(fs.readdirSync(root),[])
  const active=api.createUpdates({...options,now:()=>Date.now()+2*86400000})
  const automatic=active.act('scheduled')
  assert.equal((await active.act('skip')).skipped,true)
  await automatic
})
test('self-update handshake accepts only the expected child, nonce, PID and an unconsumed acknowledgement',async t=>{
  const {profile}=setup(t)
  for(const mode of ['bad','exit','spawn error','ok','timeout']){
    let unref=false
    const launch=(file,args,opts)=>{
      assert.equal(file,'signed-setup.exe')
      assert.equal(args.length,1);assert.match(args[0],new RegExp('^/update:'+process.pid+':[a-f0-9]{32}$'))
      assert.equal(opts.shell,false);assert(opts.detached)
      const child=Object.assign(new EventEmitter(),{pid:4321,exitCode:null,unref:()=>{unref=true}})
      if(mode==='ok'||mode==='bad')fs.writeFileSync(join(profile,'update-ready-'+args[0].split(':')[2]),mode==='ok'?'4321':'4320')
      if(mode==='exit'||mode==='spawn error')setImmediate(()=>child.emit(mode==='exit'?'exit':'error'))
      return child
    }
    const wait=windows.handoff('signed-setup.exe',profile,{launch,timeout:mode==='timeout'?50:1800})
    if(mode==='ok')await wait
    else await assert.rejects(wait,/安装程序/)
    assert(unref)
  }
  assert.equal(fs.readdirSync(profile).length,1)
})
test('GitHub latest redirect to the tagged manifest and a signed CDN URL',async t=>{
  const tagged=network.RELEASES+'/download/v3.1.0/papersail-update.json'
  const cdn='https://release-assets.githubusercontent.com/github-production-release-asset/123/abc?sig=a%2Bb%3D&other=1'
  const paths=[]
  const {service}=setup(t,{request:async(url,init)=>{
    paths.push(url)
    assert.equal(init.redirect,'manual')
    assert.equal(init.credentials,'omit')
    if(url===network.FEED)return Response.redirect(tagged,302)
    if(url===tagged)return Response.redirect(cdn,302)
    assert.equal(url,cdn)
    return new Response(seal())
  }})
  assert.equal((await service.act('check')).phase,'available')
  assert.deepEqual(paths,[network.FEED,tagged,cdn])
})
