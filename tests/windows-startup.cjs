// node tests/windows-startup.cjs <packaged directory or exe>
// Inject failures only in a disposable copy. The notification and retry paths are the product's.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,dirname}=require('node:path');
const {tmpdir}=require('node:os');
const {randomUUID}=require('node:crypto');
const {EventEmitter}=require('node:events');
const desktop=require('../tools/test-desktop.cjs');
const { _electron:electron }=require('playwright');

assert.equal(process.platform,'win32');
const [input,...extra]=process.argv.slice(2);
assert(input && !extra.length);
const original=dirname(desktop.executable(input));
assert.equal(require(join(original,'resources/app/package.json')).connector,'papersail_public');
const root=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'纸帆启动 '));
const copy=join(root,'client'),profile=join(root,'profile'),ui=join(copy,'resources/app');
const shelf=join(ui,'extension/shelf.js');
const id=()=>randomUUID().replaceAll('-','');
const channel='window:editor-ready';
const title='原稿 · 启动测试';

function patch(file,needle,replacement){
  const text=fs.readFileSync(file,'utf8');
  assert.equal(text.split(needle).length,2,'Review injection point '+needle);
  fs.writeFileSync(file,text.replace(needle,()=>replacement));
}

function checkProtocol(){
  const {monitor}=require(join(ui,'desktop/windows.cjs'));
  const ipc=new EventEmitter(),win=new EventEmitter(),wc=win.webContents=new EventEmitter();
  const nonce=id(),file=join(profile,'ready-'+nonce);
  win.isDestroyed=wc.isDestroyed=()=>false;
  wc.mainFrame={};
  const editor={sender:wc,senderFrame:wc.mainFrame};
  const valid=e=>e.sender===wc&&e.senderFrame===wc.mainFrame;
  let resume;
  process.argv.push('--papersail-ready='+nonce);
  try{resume=monitor(win,ipc,valid,profile);}
  finally{process.argv.pop();}
  ipc.emit(channel,{});
  assert(!fs.existsSync(file),'receipt for wrong source');
  ipc.emit(channel,editor,{status:'ready'});
  ipc.emit(channel,editor,undefined);
  ipc.emit(channel,editor,'ready','extra');
  assert(!fs.existsSync(file),'receipt for invalid event');
  assert.equal(ipc.listenerCount(channel),1,'invalid sender consumed the receipt');
  for(const why of ['wrong frame','payload','did-navigate','render-process-gone','replaced frame']){
    win.emit('close');
    if(why==='wrong frame')ipc.emit(channel,{sender:wc,senderFrame:{}});
    else if(why==='payload')ipc.emit(channel,editor,undefined);
    else ipc.emit(channel,editor);
    if(why==='replaced frame')wc.mainFrame={};
    else if(why==='did-navigate'||why==='render-process-gone')wc.emit(why);
    assert(!fs.existsSync(file),'receipt while closing');
    resume();
    assert(!fs.existsSync(file),'invalid deferred receipt: '+why);
  }
  win.emit('close');
  ipc.emit(channel,{sender:wc,senderFrame:wc.mainFrame});
  assert(!fs.existsSync(file),'late receipt during close');
  win.emit('closed');
  assert.equal(ipc.listenerCount(channel),0,'handler remains after close');
  resume();
  ipc.emit(channel,{sender:wc,senderFrame:wc.mainFrame});
  assert(!fs.existsSync(file),'receipt after close');
}

async function assertNavigationBlocked(app,page){
  await app.evaluate(({BrowserWindow})=>{
    const wc=BrowserWindow.getAllWindows()[0].webContents;
    global.navigation=new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),4000);
      wc.once('will-navigate',event=>{
        clearTimeout(timer);
        resolve(event.defaultPrevented);
      });
    });
  });
  await page.locator('#retryShelf').focus();
  await page.evaluate(()=>location.reload());
  assert.equal(await app.evaluate(()=>global.navigation),true,'reload must be blocked');
}

async function launch(exe,exercise){
  const nonce=id(),receipt=join(profile,'ready-'+nonce);
  const env={...process.env,...desktop.profile(profile),HOME:profile};
  delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({executablePath:exe,env,
    args:['--user-data-dir='+profile,'--papersail-ready='+nonce,
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  let exited=false;
  app.once('close',()=>{exited=true;});
  try{
    const page=await app.firstWindow();
    page.setDefaultTimeout(10000);
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
    const pid=String(await app.evaluate(()=>process.pid));
    async function check(ready,stage){
      // A round trip on the same renderer IPC queue fences prior messages.
      await page.evaluate(()=>window.papersail.agentStatus());
      if(ready){
        assert(fs.existsSync(receipt),stage+' did not acknowledge');
        assert.equal(fs.readFileSync(receipt,'utf8'),pid);
        fs.unlinkSync(receipt); // installer consumption
      }else assert(!fs.existsSync(receipt),stage+' unexpectedly acknowledged');
    }
    await exercise(page,check,app);
  }finally{
    if(!exited)await Promise.all([app.waitForEvent('close',{timeout:18000}),
      app.evaluate(({BrowserWindow})=>{setImmediate(()=>BrowserWindow.getAllWindows()[0].close());})]);
  }
  assert(!fs.existsSync(receipt),'late or duplicate acknowledgement');
}

async function run(){
  fs.mkdirSync(profile);
  fs.cpSync(original,copy,{recursive:true,force:false,errorOnExist:true});
  console.log('PACKAGED shared sender and receiver');
  const exe=desktop.executable(copy),clean=fs.readFileSync(shelf);
  const failures=[];
  async function test(name,action){
    try{await action();console.log('PASS',name);}
    catch(error){failures.push(name);console.error('FAIL',name,error.stack);}
  }
  const loaded=page=>page.locator('.shelf-entry').getByText(title,{exact:true}).first().waitFor();
  await test('simulated IPC source, arguments and close race',checkProtocol);
  await test('empty library, visible welcome and once per process',()=>launch(exe,async(page,check)=>{
    await page.locator('#firstRun').waitFor();
    await check(true,'empty library');
    await page.reload();
    await page.locator('#firstRun').waitFor();
    await check(false,'second load');
  }));
  // Seed through the actual editor independently of any receipt.
  await test('save a draft',()=>launch(exe,async(page,check)=>{
    await page.locator('#libraryNew').click();
    await page.locator('#headline').waitFor();
    await page.keyboard.insertText(title);
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>draft?.revision&&!dirty&&!storageError&&!switching);
    await check(true,'new draft');
  }));
  await test('existing library',()=>launch(exe,async(page,check)=>{
    await loaded(page);await check(true,'existing library');
  }));
  for(const fault of ['open','inventory','render']){
    const target=fault==='render'?shelf:join(ui,'extension/library.js');
    const before=fs.readFileSync(target);
    const start=fault==='open'?'const opened = new Promise((resolve,reject) => {':'function '+fault+'() {';
    patch(target,start,start+` if(!sessionStorage.allowRead){
      window.failedReads=(window.failedReads||0)+1;throw Error('probe');
    }`);
    await test(fault+' failure, repeated in-place retry, then no duplicate',()=>launch(exe,async(page,check,app)=>{
      const button=page.locator('#retryShelf');
      await page.getByText('无法载入本机稿件',{exact:true}).waitFor();
      const marker=id();
      const attempts=await page.evaluate(value=>{
        window.sameDocument=value;
        return window.failedReads;
      },marker);
      assert(attempts>0);
      await check(false,fault);
      if(fault==='inventory')await button.click();
      else await button.press('Enter');
      await page.waitForFunction(n=>window.failedReads>n&&document.querySelector('#retryShelf:enabled'),attempts);
      await check(false,'persistent '+fault);
      assert.equal(await page.evaluate(()=>window.sameDocument),marker);
      await page.evaluate(()=>{sessionStorage.allowRead='1';});
      if(fault==='inventory')await button.press('Enter');
      else await button.click();
      await loaded(page);
      assert.equal(await page.evaluate(()=>window.sameDocument),marker);
      await check(true,'retry');
      await page.reload();await loaded(page);
      await check(false,'after retry');
    }));
    if(fault==='open')await test('renderer reload stays blocked on the error page',()=>launch(exe,async(page,check,app)=>{
      await page.locator('#retryShelf').waitFor();
      const marker=id();
      await page.evaluate(value=>{window.sameDocument=value;},marker);
      await assertNavigationBlocked(app,page);
      // The cancelled navigation never commits. Drive the already focused
      // control directly rather than waiting for a new document.
      await page.evaluate(()=>{sessionStorage.allowRead='1';});
      await page.keyboard.press('Enter');
      await page.waitForFunction(t=>Array.from(document.querySelectorAll('.shelf-entry'))
        .some(row=>row.textContent.includes(t)),title);
      assert.equal(await page.evaluate(()=>window.sameDocument),marker);
      await check(true,'in-place recovery after blocked reload');
    }));
    fs.writeFileSync(target,before);
  }
  const lib=join(ui,'extension/library.js'),source=fs.readFileSync(lib);
  patch(lib,'function inventory() {',`function inventory() {
    if(!sessionStorage.probeRead){sessionStorage.probeRead=1;throw Error('first read');}
    if(window.probeWait)return new Promise(resolve=>{window.continueRead=()=>{
      window.probeWait=false;resolve(inventory());
    };});`);
  for(const {mode,browser,race,exit=false} of [
    {mode:'form'},{mode:'browser',browser:true},
    {mode:'render while closing',race:true},{mode:'exit while rendering',race:true,exit:true}
  ]){
    await test('cancel/exit: '+mode,()=>launch(exe,async(page,check,app)=>{
      await page.locator('#retryShelf').waitFor();
      await check(false,'first read');
      // Keep the normal close handlers and flush protocol. Only choose a dialog response.
      await app.evaluate(({dialog,session},exit)=>{
        for(const s of [session.defaultSession,session.fromPartition('persist:papersail-wechat')])
          for(const scheme of ['http','https'])s.protocol.handle(scheme,()=>new Response('offline'));
        global.questions=[];
        dialog.showMessageBoxSync=(_win,options)=>{
          global.questions.push(options.message);
          return exit||global.questions.length>1?1:0;
        };
      },exit);
      if(browser){
        await page.click('#shelfWechat');
        await page.locator('#returnDesk').waitFor();
      }else{
        if(race){
          await page.evaluate(()=>{
            window.probeWait=true;
            const flush=flushForClose;
            flushForClose=async current=>{
              await new Promise(resolve=>{window.continueClose=resolve;});
              return flush(current);
            };
          });
          await page.click('#retryShelf');
          await page.waitForFunction(()=>window.continueRead);
        }
        await page.click('#shelfPaste');
        await page.fill('#manuscript','未应用 · 请保留');
        await page.evaluate(()=>{
          new MutationObserver(()=>{if(document.body.inert)window.sawFlush=true;})
            .observe(document.body,{attributes:true,attributeFilter:['inert']});
        });
      }
      await app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].close();});
      if(race){
        await page.waitForFunction(()=>window.continueClose);
        await page.evaluate(()=>window.continueRead());
        await loaded(page);
        await check(false,'render before decision');
        if(exit){
          await Promise.all([app.waitForEvent('close',{timeout:10000}),
            page.evaluate(()=>{setTimeout(()=>window.continueClose(),0);})]);
          return;
        }
        await page.evaluate(()=>window.continueClose());
      }
      if(!browser)await page.waitForFunction(()=>window.sawFlush&&!document.body.inert);
      assert.deepEqual(await app.evaluate(()=>global.questions),
        [browser?'确认退出纸帆？':'还有未应用的编辑']);
      if(browser)await page.click('#returnDesk');
      else{
        assert.equal(await page.inputValue('#manuscript'),'未应用 · 请保留');
        await page.keyboard.press('Escape');
        await page.locator('#manuscript:visible').waitFor({state:'hidden'});
      }
      if(!race){
        await check(false,'cancel before recovery');
        await page.click('#retryShelf');
        await loaded(page);
      }
      await check(true,'recovery after cancelled close');
      await page.reload();await loaded(page);
      await check(false,'recovery already acknowledged');
    }));
  }
  fs.writeFileSync(lib,source);
  patch(shelf,'async function refresh() {',
    'async function refresh() {window.inventoryPending=true;await new Promise(()=>{});');
  await test('early window close while reading',()=>launch(exe,async(page,check)=>{
    await page.waitForFunction(()=>window.inventoryPending);
    await check(false,'pending read');
  }));
  fs.writeFileSync(shelf,clean);
  fs.renameSync(join(copy,'bin/papersail.exe'),join(copy,'bin/unavailable.exe'));
  await test('missing AI broker, existing draft editable',()=>launch(exe,async(page,check)=>{
    await loaded(page);
    await page.waitForFunction(async()=> (await window.papersail.agentStatus()).status.includes('连接未启动'));
    await check(true,'AI offline');
    await page.locator('[data-open]').first().click();
    await page.locator('#headline').waitFor();
    assert.equal(await page.innerText('#headline'),title);
    await page.locator('#headline').fill('离线仍可编辑');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>draft?.title==='离线仍可编辑'&&!dirty&&!storageError&&editSerial===committedSerial);
  }));
  await test('offline edit persisted across restart',()=>launch(exe,async(page,check)=>{
    await page.locator('.shelf-entry').getByText('离线仍可编辑',{exact:true}).first().waitFor();
    await check(true,'saved offline draft');
  }));
  assert.deepEqual(failures,[]);
}
run().catch(error=>{console.error(error.message);process.exitCode=1;})
  .finally(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:6,retryDelay:200}));
