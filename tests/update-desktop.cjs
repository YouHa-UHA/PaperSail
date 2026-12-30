// Exercise the actual packaged preload, isolated IPC, downloader and filesystem.
// Test keys live only in a disposable application copy. Nothing is published.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {tmpdir}=require('node:os');
const {join,resolve,dirname}=require('node:path');
const {createHash,generateKeyPairSync,sign}=require('node:crypto');
const {launch,executable}=require('../tools/test-desktop.cjs');
const {targets,assetName}=require('../desktop/update-manifest.cjs');
const {FEED,RELEASES}=require('../desktop/update-fetch.cjs');
const mac=process.platform==='darwin',source=resolve(process.argv[2]);
const original=mac?source:dirname(executable(source));
const root=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'ps-update-'));
const clone=join(root,mac?'PaperSail.app':'client'),profile=join(root,'profile');
const resource=mac?'Contents/Resources/app':'resources/app';
const keyPath='desktop/update-public.cjs';
const current=require('../desktop/package.json').version;
const version=current.replace(/\d+$/,n=>String(+n+1));
const payload='Isolated application update test.\n'.repeat(2048);
const key=generateKeyPairSync('ed25519');
const assets=Object.fromEntries(targets.map(t=>[t,{name:assetName(version,t),size:Buffer.byteLength(payload),
  sha256:createHash('sha256').update(payload).digest('hex')}]));
const body=Buffer.from(JSON.stringify({schema:1,product:'app.papersail.public',channel:'stable',
  version,notes:'演练 · 下载校验与重开',assets}));
const signed=JSON.stringify({payload:body.toString('base64'),signature:sign(null,body,key.privateKey).toString('base64')});
const platform=mac?'darwin-arm64':'win32-x64',name=assets[platform].name;
let app,page;
const errors=[];
function checkPackage(){
  const contents=join(original,resource);
  assert.equal(require(join(contents,'package.json')).version,current);
  require('../tools/check-generated.cjs')(contents,current,{packaged:true});
  if(mac){
    const plist=join(original,'Contents/Info.plist');
    for(const field of ['CFBundleShortVersionString','CFBundleVersion']){
      const value=execFileSync('/usr/bin/plutil',['-extract',field,'raw','-o','-',plist],{encoding:'utf8'});
      assert.equal(value.trim(),current,field);
    }
  }else{
    const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const info=execFileSync(shell,['-NoProfile','-NonInteractive','-Command',
      '$v=[System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:PS_TEST_EXE); $v.ProductVersion; $v.FileVersion'],
      {encoding:'utf8',env:{...process.env,PS_TEST_EXE:executable(source)},windowsHide:true,timeout:10000});
    assert.deepEqual(info.trim().split(/\r?\n/),[current,current+'.0'],'Windows product and file versions');
  }
}
async function start(bundle,positive){
  ({app,page}=await launch(bundle,profile,1180,785));
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await app.evaluate(({shell},[signed,feed,asset,payload])=>{
    global.requests=[];global.reveals=[];
    global.didReveal=new Promise(resolve=>{shell.showItemInFolder=f=>{global.reveals.push(f);resolve(f);};});
    global.fetch=async(url,options)=>{
      global.requests.push(url);
      if(options.credentials!=='omit'||options.redirect!=='manual')throw Error('unsafe request');
      if(url===feed)return new Response(signed);
      if(url===asset)return new Response(payload);
      throw Error('unexpected URL');
    };
  },[signed,FEED,RELEASES+'/download/v'+version+'/'+name,payload]);
  await page.waitForSelector('#firstRun');
  assert.equal(await page.evaluate(()=>window.papersail.updates.get().then(s=>s.canInstall)),false);
  await assert.rejects(page.evaluate(()=>window.papersail.updates.act('scheduled')));
  assert.deepEqual(await app.evaluate(()=>global.requests),[]);
  await page.click('.shelf-header .shelf-settings');
  if(!positive){
    assert.equal(await app.evaluate(({app})=>app.getVersion()),current);
    assert.equal(await page.evaluate(()=>papersailCore.version),current);
    assert.equal(await page.title(),'纸帆 3 · '+current);
    assert.equal(await page.evaluate(()=>document.querySelector('.brand').title),'纸帆 3 · '+current);
    assert.equal(await page.evaluate(()=>window.papersail.updates.get().then(s=>s.current)),current);
    assert.equal(await page.locator('.cleanup-row:has(#checkUpdates) span').textContent(),'纸帆 '+current);
    console.log('PASS packaged application, editor, window, gallery, settings and updater versions',current);
  }
  await page.click('#checkUpdates');
  if(!positive){
    await page.getByText(/版本清单未通过签名/).waitFor();
    assert.equal(await page.isVisible('[data-update="download"]'),false);
    assert.deepEqual(await app.evaluate(()=>global.requests),[FEED]);
  }
}
async function quit(){
  await app.close();app=undefined;
}
async function run(){
  checkPackage();
  fs.mkdirSync(profile);
  const pub=fs.readFileSync(join(original,resource,keyPath),'utf8');
  assert.equal(pub,fs.readFileSync(resolve(keyPath),'utf8'));
  await start(original,false);await quit();
  if(mac)execFileSync('/usr/bin/ditto',[original,clone]);
  else fs.cpSync(original,clone,{recursive:true});
  const testKey=key.publicKey.export({type:'spki',format:'pem'});
  fs.writeFileSync(join(clone,resource,keyPath),'module.exports='+JSON.stringify(testKey)+';\n');
  if(mac)execFileSync('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',clone]);
  await start(clone,true);
  const shots=process.env.PAPERSAIL_UPDATE_SHOTS;
  await page.locator('[data-update="download"]').waitFor();
  if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:join(shots,'client-'+platform+'-offer.png')});}
  await page.locator('[data-update="download"]').click();
  const reveal=page.locator('[data-update="reveal"]');
  await reveal.waitFor();
  if(shots)await page.screenshot({path:join(shots,'client-'+platform+'-ready.png')});
  assert.equal(await page.isVisible('[data-update="install"]'),false);
  assert.deepEqual(await app.evaluate(()=>global.requests),[FEED,RELEASES+'/download/v'+version+'/'+name]);
  const downloads=join(profile,'纸帆更新');
  const files=fs.readdirSync(downloads,{recursive:true}).filter(f=>f.endsWith(name));
  assert.equal(files.length,1);
  const file=join(downloads,files[0]);
  assert.equal(fs.readFileSync(file,'utf8'),payload);
  if(mac)assert.match(execFileSync('/usr/bin/xattr',['-p','com.apple.quarantine',file],{encoding:'utf8'}),/PaperSail/);
  else assert.match(fs.readFileSync(file+':Zone.Identifier','utf8'),/ZoneId=3/);
  await reveal.click();
  const shown=await app.evaluate(()=>Promise.race([global.didReveal,new Promise(resolve=>setTimeout(()=>resolve(''),5000))]));
  assert.equal(shown,file);
  await quit();await start(clone,true);
  await page.locator('[data-update="reveal"]').waitFor();
  assert.deepEqual(await app.evaluate(()=>global.requests),[]);
  fs.appendFileSync(file,'tamper');
  await page.click('[data-update="reveal"]');
  await page.getByText(/安装包或文件已改变/).waitFor();
  assert.deepEqual(await app.evaluate(()=>global.reveals),[]);
  await quit();
  assert.equal(fs.readFileSync(join(original,resource,keyPath),'utf8'),pub);
  assert.deepEqual(errors,[]);
  console.log('PASS packaged updater: refused untrusted test key, isolated signed download, marked file, restart, local tamper check, no installation');
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  if(app)await app.close().catch(()=>{});
  fs.rmSync(root,{recursive:true,force:true,maxRetries:8});
});
