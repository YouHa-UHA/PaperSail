// node tests/windows-roundtrip.cjs <installed PaperSail.exe> <reference kit> <fresh output>
// Exercises packaged UI, IndexedDB and Electron downloads. No connection or WeChat actions.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {_electron} = require('playwright');
const {join,resolve} = path;
const bytes = file => fs.readFileSync(file);
const json = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const hash = value => createHash('sha256').update(value).digest('hex');
const saveJSON = (file,value) => fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const labels = ['coast','last-ferry','lecture','annual','island','invitation'];

async function run(){
  assert.equal(process.platform,'win32','This suite exercises the Windows executable.');
  assert.equal(process.argv.length,5,'Expected executable, reference kit and fresh output folder');
  const [executablePath,kit,output] = process.argv.slice(2).map(p=>resolve(p));
  const checker=join(kit,'双端验证','check.cjs');
  // Never execute arbitrary JS supplied alongside a new batch of sample documents.
  assert.equal(hash(bytes(checker)),'059bd50d7810df9bce3085590965c36d36fbc9250fc0d5d05f7c2ac7a6c52fe7',
    'Review the comparison tool before accepting a different kit');
  assert(fs.statSync(executablePath).isFile());
  assert(!fs.existsSync(output)||fs.readdirSync(output).length===0,'Use a clean output directory');
  const location=path.relative(kit,output);
  assert(path.isAbsolute(location)||location.startsWith('..'+path.sep),'Do not write to the reference kit');
  const out=join(output,'windows-export'), shots=join(output,'screens');
  for(const dir of [join(out,'samples'),join(out,'styles'),join(output,'edited'),join(output,'new'),shots]){
    fs.mkdirSync(dir,{recursive:true});
  }
  const files=(dir,ext)=>fs.readdirSync(join(kit,dir)).filter(n=>n.endsWith(ext)).sort();
  const samples=files('samples','.papersail.json'), styles=files('styles','.style.json');
  assert.equal(samples.length,6);assert.equal(styles.length,6);
  const temp=fs.mkdtempSync(join(fs.realpathSync(os.tmpdir()),'ps-public-roundtrip-'));
  const firstProfile=join(temp,'独立 稿件库'), incoming=join(temp,'离线 样本');
  const env={...process.env,HOME:temp,USERPROFILE:temp,APPDATA:join(temp,'Roaming'),
    LOCALAPPDATA:join(temp,'Local')};
  for(const key of ['ELECTRON_RUN_AS_NODE','PAPERSAIL_SOCKET','CODEX_HOME','WORKBUDDY_HOME'])delete env[key];
  for(const dir of [incoming,env.APPDATA,env.LOCALAPPDATA])fs.mkdirSync(dir,{recursive:true});
  const evidence={os:os.release(),testNode:process.version,launches:0,
    samples:[],styles:[],checks:[],screens:[]};
  const fail=[], identities=[], log=(...args)=>console.log(...args);
  const passed=message=>{evidence.checks.push(message);log('PASS',message);};
  let app,page,operation;
  const click = selector => page.locator(selector).click();
  const visible = selector => page.locator(selector).waitFor({state:'visible'});
  const idle = () => page.waitForFunction(()=>!switching && !dirty && !storageError && editSerial===committedSerial);
  const inventory = () => page.evaluate(async()=>(await library.inventory()).rows.map(r=>r.id).sort());
  const keyboard = key => page.keyboard.press(key);
  const type = text => page.keyboard.insertText(text);
  const home = async()=>{
    await click('#drafts');await visible('#libraryNew');await idle();
  };
  async function start(profile=firstProfile){
    fs.mkdirSync(profile,{recursive:true});
    app=await _electron.launch({executablePath,env:{...env,PAPERSAIL_TEST_PROFILE:profile},args:['--user-data-dir='+profile,
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    const running=await app.evaluate(({app},dir)=>{
      app.setPath('downloads',dir);
      return {profile:app.getPath('userData'),version:app.getVersion(),home:process.env.USERPROFILE,
        platform:process.platform,arch:process.arch,electron:process.versions.electron};
    },temp);
    assert.equal(running.profile,profile);
    assert.equal(running.home,temp);
    assert.equal(running.version,require('../desktop/package.json').version);
    const {version,platform,arch,electron}=running;
    Object.assign(evidence,{version,platform,arch,electron});evidence.launches++;
    page=await app.firstWindow();
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>fail.push(e.message));
    await page.route(/^https?:/i,r=>{fail.push('Unexpected network request');return r.abort();});
    await visible('#libraryNew');await visible('#shelfWechat');await idle();
    const win=await app.browserWindow(page);
    try{await win.evaluate(w=>w.setContentSize(1280,824));}finally{await win.dispose();}
    log('Launch',evidence.launches,running.version);
  }
  // Use BrowserWindow.close(), including the real save barrier, not a renderer reload.
  async function quit(){
    await Promise.all([
      app.waitForEvent('close',{timeout:18000}),
      app.evaluate(({BrowserWindow})=>{setImmediate(()=>BrowserWindow.getAllWindows()[0].close());})
    ]);
    page=null;app=null;
    assert.deepEqual(fail,[]);
  }
  async function shot(name){
    const viewport=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio};
    });
    await page.screenshot({path:join(shots,name+'.png')});
    evidence.screens.push({name,...viewport});
  }
  async function choose(selector,file){
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),click(selector)]);
    await picker.setFiles(file);
  }
  // Change only the save destination. Let the application's own export logic
  // build its blob and Electron perform the actual write.
  async function download(selector,destination){
    assert(!fs.existsSync(destination),'Output collision');
    const result=await app.evaluateHandle(({BrowserWindow},dest)=>{
      const session=BrowserWindow.getAllWindows()[0].webContents.session;
      const wait=new Promise(done=>{
        const timer=setTimeout(()=>done({state:'timeout'}),20000);
        session.once('will-download',(_,item)=>{
          item.setSavePath(dest);
          const name=item.getFilename();
          item.once('done',(_,state)=>{clearTimeout(timer);done({state,name});});
        });
      });
      return {wait};
    },destination);
    try{
      await click(selector);
      const {state,name}=await result.evaluate(r=>r.wait);
      assert.equal(state,'completed',path.basename(destination));
      assert(fs.statSync(destination).size>0);
      return name;
    }finally{await result.dispose();}
  }
  async function stored(){
    await visible('#headline');
    await page.waitForFunction(()=>!switching && !!draft?.revision);
    await idle();
    const state=await page.evaluate(async()=>{
      const saved=await library.read(draft.id);
      return {id:draft.id,revision:draft.revision,storedRevision:saved.revision,
        title:saved.title,blocks:saved.blocks.length,assets:Object.keys(saved.assets).length};
    });
    assert.equal(state.revision,state.storedRevision);
    return state;
  }
  async function reopen({id,title}){
    await click('[data-open="'+id+'"]');
    await page.waitForFunction(id=>!switching&&draft?.id===id,id);
    const state=await stored();
    assert.equal(state.id,id);assert.equal(state.title,title);
    return state;
  }
  async function importPaper(file){
    await click('#moreNew');await choose('#openProject',file);
    const doc=await stored(), original=json(file).article;
    assert.notEqual(doc.id,original.id);
    assert.equal(doc.title,original.title);assert.equal(doc.blocks,original.blocks.length);
    return doc;
  }
  async function handoff(dest){
    await click('#moreDesk');await click('#export');
    const fileName=await download('#exportHandoff',dest);
    assert.match(fileName,/\.papersail\.json$/);
    await click('#close');
    const packet=json(dest);
    assert.equal(packet.format,'papersail-1');
    return packet.article;
  }
  async function importLook(file){
    const {name}=json(file);
    await click('#moreNew');await choose('#importStyle',file);
    await visible('#psLookKeep');
    assert.equal(await page.innerText('#psCompareTitle'),name);
    if(!evidence.styles.length)await shot('08-style-preview');
    await click('#psLookKeep');
    assert.equal(await page.inputValue('#psLookName'),name);
    await click('#psLookSave');
    await visible('#psLookStatus');
    assert((await page.innerText('#psLookStatus')).includes('已保存「'+name+'」'));
    await click('#psBackToCompare');await click('#psCancel');await visible('#libraryNew');
    await idle();
    evidence.styles.push({file:path.basename(file),name});
    log('Saved style',name);
  }
  async function exportLooks(){
    await click('#compareDesign');await click('#psMyLooks');
    await visible('#psLookList');
    assert.equal(await page.locator('[data-export-look]').count(),6);
    await shot('09-styles');
    for(const item of evidence.styles){
      const dest=join(out,'styles',item.file);
      const name=await download('[data-export-look][aria-label="导出 '+item.name+'"]',dest);
      assert.match(name,/\.style\.json$/);
      assert.equal(json(dest).name,item.name);item.sha256=hash(bytes(dest));
    }
    await click('#psBackToCompare');await click('#psCancel');await visible('#headline');
  }
  function compare(){
    const check=spawnSync(process.execPath,[checker,'--compare',out,'--json'],{encoding:'utf8',env});
    if(check.error)throw check.error;
    const report=JSON.parse(check.stdout);
    saveJSON(join(output,'comparison.json'),report);
    if(!report.pass)log(report.error||report.results.filter(x=>!x.pass));
    assert.equal(check.status,0);assert.equal(report.pass,true);assert.equal(report.results.length,12);
    passed('Six independent handoff exports and six saved styles match the supplied baseline');
  }
  async function inspectImages(){
    const dimensions=await page.evaluate(async()=>{
      const check=async src=>{
        const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight];
      };
      const sizes=[];
      for(const item of Object.values(draft.assets))sizes.push(await check(item.dataUrl));
      return {assets:sizes,wide:await check(coverData(draft,'wide')),square:await check(coverData(draft,'square'))};
    });
    assert(dimensions.assets.every(([w,h])=>w>0&&h>0));
    assert.equal(dimensions.square[0],dimensions.square[1]);
    assert(Math.abs(dimensions.wide[0]/dimensions.wide[1]-2.35)<0.01);
    return dimensions;
  }
  async function preview(snapshot){
    await click('#preview');await visible('#modal[open]');
    const widths=[];
    for(const width of [320,390,430]){
      await click('#proofSizes [data-px="'+width+'"]');
      const measured=await page.locator('#proofSheet').evaluate(async el=>{
        await Promise.all(Array.from(el.querySelectorAll('img'),image=>image.decode()));
        return [el.offsetWidth,el.scrollWidth-el.clientWidth];
      });
      assert.deepEqual(measured,[width,0],'Unexpected preview width or horizontal overflow');
      widths.push(width);
    }
    if(snapshot)await shot(snapshot);
    for(const key of ['wide','square']){
      await click('#proofTools [data-view="'+key+'"]');
      assert(await page.locator('#proofImage img').evaluate(async(img,key)=>{
        await img.decode();
        return img.src===coverData(draft,key);
      },key));
    }
    await click('#close');
    return widths;
  }
  async function cycle(){
    operation='Fresh library';
    await start();await visible('#firstRun');assert.deepEqual(await inventory(),[]);
    await shot('00-first');
    for(const name of samples){
      operation='Import '+name;
      const doc=await importPaper(join(kit,'samples',name));
      identities.push(doc);await home();
      log('Saved',name,doc.blocks,doc.assets);
    }
    const ids=identities.map(d=>d.id).sort();
    assert.equal(new Set(ids).size,6);
    assert.deepEqual(await inventory(),ids);await shot('07-library');
    for(const name of styles){
      operation='Import '+name;
      await importLook(join(kit,'styles',name));assert.deepEqual(await inventory(),ids);
    }
    operation='Restart with unmodified imports';
    await quit();await start();assert.deepEqual(await inventory(),ids);
    for(const [i,doc] of identities.entries()){
      const name=samples[i], dest=join(out,'samples',name);
      operation='Reopen and export '+name;
      const item=await reopen(doc);assert.equal(item.revision,doc.revision);
      const size=await inspectImages();assert.equal(size.assets.length,item.assets);
      await shot('0'+(i+1)+'-'+labels[i]);
      const previewWidths=await preview();
      if(!i)await exportLooks();
      const saved=await handoff(dest);
      assert.equal(saved.id,item.id);
      assert.equal((await stored()).revision,doc.revision);
      evidence.samples.push({file:name,blocks:item.blocks,assets:item.assets,wide:size.wide,square:size.square,previewWidths,sha256:hash(bytes(dest))});
      await home();log('Exported',name);
    }
    compare();
  }
  async function edit(){
    operation='Edit a separate copy, undo and redo';
    const file=samples[1], source=json(join(out,'samples',file)).article;
    const doc=await importPaper(join(kit,'samples',file));
    assert(!identities.some(x=>x.id===doc.id));
    const position=source.blocks.findIndex(b=>b.type==='p');
    const prior=source.blocks[position].text;
    const prefix='从船尾回望，岸边的灯一盏接一盏地亮了。';
    await page.evaluate(i=>papersailWriting.focus(draft.blocks[i].id,0),position);
    await type(prefix);
    const line=()=>page.evaluate(i=>draft.blocks[i].text,position);
    assert.equal(await line(),prefix+prior);
    await keyboard('Control+z');assert.equal(await line(),prior);
    await keyboard('Control+y');assert.equal(await line(),prefix+prior);
    await click('#undo');assert.equal(await line(),prior);
    await click('#redo');assert.equal(await line(),prefix+prior);
    await stored();
    await page.locator('#article').getByText(prefix).first().evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot('10-edited');
    evidence.edit={title:doc.title,paragraph:position+1,prefix};
    await home();
    passed('Independent edit, Ctrl+Z, Ctrl+Y and toolbar undo/redo');
    return doc;
  }
  async function crop(steps){
    await visible('[data-confirm]:enabled');
    const range=page.locator('.papersail-crop-zoom input');
    for(let i=0;i<steps;i++)await range.press('PageUp');
    assert(Number(await range.inputValue())>100);
    await page.locator('.papersail-crop-stage').press('ArrowRight');
    await click('[data-confirm]:enabled');
  }
  async function write(){
    operation='Create a new Windows article and crop its photos';
    const lesson=json(join(kit,'samples',samples[0])).article;
    const originals=['灯塔岬','白帆湾','红瓦街'].map(n=>{
      const a=Object.values(lesson.assets).find(x=>x.name===n+' · 扉页.png');
      assert(a);const file=join(incoming,a.name);fs.writeFileSync(file,Buffer.from(a.dataUrl.split(',')[1],'base64'));
      return file;
    });
    const title='风屿岛慢行记｜天亮以前的灯塔';
    const body=['五点四十分，灯塔熄了最后一盏灯。海面还没醒，码头上却已经飘出了烤面包的香气。',
      '沿着白帆湾走到红瓦街，第一艘渡船从身后驶过。回头时，船尾的水纹刚好画完一道弧线。'];
    await click('#libraryNew');await visible('#headline');await idle();
    await type(title);
    for(const text of body){await keyboard('Enter');await type(text);}
    const doc=await stored();
    assert.equal(doc.title,title);assert.equal(doc.blocks,2);
    await choose('#addPic',originals[0]);
    await click('#article .block img');await click('#cropPhoto');await crop(1);
    await page.waitForFunction(()=>current()?.originalAsset&&current()?.frame==='square');
    await page.fill('#caption','灯塔岬，清晨五点四十分。');
    await page.locator('#caption').blur();
    await click('[data-pane="covers"]');
    for(const [i,key] of ['wide','square'].entries()){
      await choose('.slot.'+key+' [data-cover="pick"]',originals[i+1]);
      await crop(i+1);
      await page.waitForFunction(k=>draft.covers[k]?.settings?.zoom>1,key);
    }
    await stored();await inspectImages();await shot('11-new-covers');
    operation='Inject one failed write and retry';
    const digest='从灯塔岬出发，跟着第一艘船走到红瓦街';
    const last='。';
    const before=await stored();
    await page.evaluate(()=>{
      const put=library.put;
      library.put=()=>{library.put=put;return Promise.reject(new Error('Injected local write failure'));};
    });
    await page.fill('#digest',digest);await visible('#retrySave');
    assert.equal(await page.evaluate(async()=>(await library.read(draft.id)).revision),before.revision);
    assert.equal(await page.inputValue('#digest'),digest);await shot('12-retry');
    await click('#retrySave');const retry=await stored();assert.notEqual(retry.revision,before.revision);
    assert.equal(await page.evaluate(async()=>(await library.read(draft.id)).digest),digest);
    operation='Close with last character pending';
    await page.locator('#digest').press('Control+End');await type(last);
    assert(await page.evaluate(()=>dirty),'Last character must still be pending at close');
    await quit();
    await start();await reopen(doc);
    assert.equal(await page.evaluate(()=>draft.digest),digest+last);
    const previewWidths=await preview('13-mobile');
    const result=await handoff(join(output,'new','风屿岛慢行记.papersail.json'));
    assert.equal(result.digest,digest+last);
    assert.deepEqual(result.blocks.filter(b=>b.type==='p').map(b=>b.text),body);
    const image=result.blocks.find(b=>b.type==='image');
    assert.equal(image.frame,'square');assert(image.cropSettings.zoom>1);
    assert.equal(image.text,'灯塔岬，清晨五点四十分。');
    const originalId=[image.originalAsset,result.covers.wide.asset,result.covers.square.asset];
    const checks=originalId.map((id,i)=>{
      const actual=hash(Buffer.from(result.assets[id].dataUrl.split(',')[1],'base64'));
      assert.equal(actual,hash(bytes(originals[i])));return actual;
    });
    assert.notEqual(result.covers.wide.settings.zoom,result.covers.square.settings.zoom);
    assert.notEqual(hash(result.assets[image.asset].dataUrl),hash(result.assets[image.originalAsset].dataUrl));
    evidence.fresh={title,digest:result.digest,originalSHA256:checks,body:image.cropSettings,previewWidths,
      wide:result.covers.wide.settings,square:result.covers.square.settings};
    passed('New article, original photo bytes, independent cover crops, failed save and retry, quit with pending input');
    await home();
  }
  function sameArticle(actual,expected){
    // Keep failure messages readable even when a photo changes.
    assert.notEqual(actual.id,expected.id);
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort());
    for(const field of Object.keys(expected)){
      if(field==='id'||field==='updated')continue;
      assert.equal(hash(JSON.stringify(actual[field])),hash(JSON.stringify(expected[field])),field);
    }
  }
  async function verifyHandoffs(){
    operation='Re-import edited and new handoff files in an empty second library';
    await start(join(temp,'第二个 稿件库'));await visible('#firstRun');assert.deepEqual(await inventory(),[]);
    for(const dir of ['edited','new']){
      const names=fs.readdirSync(join(output,dir));
      assert.equal(names.length,1);
      const file=join(output,dir,names[0]),origin=json(file).article;
      Object.assign(dir==='new'?evidence.fresh:evidence.edit,{file:names[0],sha256:hash(bytes(file))});
      const doc=await importPaper(file);
      const dimensions=await inspectImages();
      assert.equal(doc.assets,dimensions.assets.length);
      if(dir==='new'){
        operation='Reopen original photos and crops in second library';
        const body=origin.blocks.find(b=>b.type==='image');
        async function verifyCrop(settings,id){
          await visible('.papersail-crop [data-confirm]:enabled');
          const zoom=await page.locator('.papersail-crop-zoom input').inputValue();
          assert.equal(Number(zoom),Math.round(100*settings.zoom));
          const src=await page.locator('.papersail-crop-stage img').getAttribute('src');
          assert.equal(hash(src),hash(origin.assets[id].dataUrl));
          await click('.papersail-crop [data-cancel]');
        }
        await click('#article .block img');await click('#cropPhoto');
        await verifyCrop(body.cropSettings,body.originalAsset);
        await click('[data-pane="covers"]');
        for(const key of ['wide','square']){
          const cover=origin.covers[key];
          await click('.slot.'+key+' [data-cover="crop"]');
          await verifyCrop(cover.settings,cover.asset);
        }
      }
      operation='Verify second-library handoff '+dir;
      const roundtrip=await handoff(join(incoming,dir+'.papersail.json'));
      sameArticle(roundtrip,origin);
      await home();
    }
    assert.equal((await inventory()).length,2);await quit();
    passed('Re-imported both Windows handoffs in a second library, verified all three original crop sources and settings');
  }
  try{
    await cycle();
    const edited=await edit();
    await write();
    operation='Reopen edited article and check independent source';
    await reopen(edited);
    const actual=await handoff(join(output,'edited','下班以后.papersail.json'));
    const origin=json(join(out,'samples',samples[1])).article;
    origin.blocks[evidence.edit.paragraph-1].text=evidence.edit.prefix+origin.blocks[evidence.edit.paragraph-1].text;
    sameArticle(actual,origin);
    await home();
    assert.equal((await inventory()).length,8);
    assert.equal((await reopen(identities[1])).revision,identities[1].revision);
    await quit();
    passed('Edited copy survived a process restart and the original retained its prior revision');
    await verifyHandoffs();
    saveJSON(join(output,'verification.json'),evidence);
  } catch(error){
    console.error('FAILED at',operation);
    if(page && !page.isClosed()){
      console.error(await page.evaluate(()=>({toast:$('toast')?.innerText,status:$('saveState')?.innerText,
        heading:$('dialogTitle')?.innerText,focus:document.activeElement?.id})).catch(()=>null));
      await page.screenshot({path:join(shots,'failure.png')}).catch(()=>{});
    }
    throw error;
  } finally{
    if(app)await app.close().catch(()=>{});
    fs.rmSync(temp,{force:true,recursive:true,maxRetries:4});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
