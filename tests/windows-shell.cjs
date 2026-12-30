// Run the shipping client. Never load remote content, even for the browser tests.
'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {mkdtempSync,realpathSync,rmSync,mkdirSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {_electron}=require('playwright');
const desktop=require('../tools/test-desktop.cjs');
const testViewport=require('../tools/test-viewport.cjs');
const fixture='<!doctype html><meta charset=utf-8><title>本地图文测试</title>'+
  '<style>body{padding:28px;font:16px/2 sans-serif}textarea,.ProseMirror{width:96%;border:1px solid #ddd;padding:8px}</style>'+
  '<div class="appmsg_account_name">仅限本地测试</div>'+
  '<div id="js_title_main"><div class="title-editor__input"><div contenteditable="true"><br></div></div></div>'+
  '<textarea name="digest"></textarea><div class="ProseMirror" contenteditable="true"><p><br></p></div>';

async function run(scale){
  const executablePath=desktop.executable(process.argv[2]);
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'纸帆 窗口 '));
  const env={...process.env,HOME:dir,...desktop.profile(dir)};
  delete env.ELECTRON_RUN_AS_NODE;
  const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
    '--force-device-scale-factor='+scale,'--user-data-dir='+dir];
  const app=await _electron.launch({executablePath,env,args});
  try{
    const p=await app.firstWindow();
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected request');});
    p.setDefaultTimeout(8000);
    const click=id=>p.locator(id).click();
    const shot=async name=>{
      if(!process.env.PAPERSAIL_QA_DIR)return;
      mkdirSync(process.env.PAPERSAIL_QA_DIR,{recursive:true});
      await p.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,name+'-'+scale+'.png'),scale:'css',animations:'disabled'});
    };
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dir);
    await app.evaluate(async({session},body)=>{
      const guest=session.fromPartition('persist:papersail-wechat');
      for(const s of [session.defaultSession,guest]){
        for(const scheme of ['http','https']){
          s.protocol.handle(scheme,req=>{
            if(s===guest&&req.url.startsWith('https://mp.weixin.qq.com/'))
              return new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8'}});
            return new Response(null,{status:403});
          });
        }
      }
    },fixture);
    const win=await app.browserWindow(p);
    await p.waitForSelector('#firstRun');
    assert.equal(await p.evaluate(()=>devicePixelRatio),scale);
    assert.equal(await p.evaluate(()=>typeof require),'undefined');
    if(scale===1){
      await win.evaluate(w=>w.minimize());
      await promisify(execFile)(executablePath,args,{env,timeout:13000});
      assert.deepEqual(await win.evaluate(w=>[w.isVisible(),w.isMinimized()]),[true,false]);
      assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),1);
      await win.evaluate(w=>w.maximize());
      await p.waitForFunction(()=>innerWidth>=980);
      await shot('08-max');
      assert.equal(await win.evaluate(w=>w.isMaximized()),true);
      await win.evaluate(w=>w.unmaximize());
    }
    const check=async(selector,top)=>{
      const info=await p.locator(selector).evaluate(el=>{
        const r=el.getBoundingClientRect();
        const controls=Array.from(el.querySelectorAll('button,select')).filter(b=>b.offsetWidth>0);
        return {y:r.top,h:r.height,overflow:controls.filter(b=>{
          const a=b.getBoundingClientRect();
          return a.left<0||a.right>innerWidth+1||a.top<r.top-1||a.bottom>r.bottom+1||b.scrollWidth>b.clientWidth+2;
        }).map(b=>b.id)};
      });
      assert.deepEqual(info,{y:top,h:66,overflow:[]},selector+' '+JSON.stringify(info));
    };
    for(const [width,height] of [[1380,840],[980,650]]){
      await testViewport(app,p,width,height);
      await check('.shelf-header',30);
    }
    await shot('09-library');
    if(scale===1){
      await click('#shelfConnect');await click('[data-connect=workbuddy]');
      await p.waitForSelector('#connectionPanel');
      await shot('10-workbuddy');
      await p.keyboard.press('Escape');
    }
    const active=()=>p.evaluate(()=>browserState.active);
    const guest=async script=>app.evaluate(({BrowserWindow},[src,id])=>{
      const view=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.id===id);
      return view.webContents.executeJavaScript(src);
    },[script,await active()]);
    const bounds=async()=>app.evaluate(({BrowserWindow},id)=>{
      const w=BrowserWindow.getAllWindows()[0];
      const v=w.contentView.children.find(v=>v.webContents?.id===id);
      const [width,height]=w.getContentSize();
      const {x,y,width:vw,height:vh}=v.getBounds();
      const {sandbox,contextIsolation,nodeIntegration}=v.webContents.getLastWebPreferences();
      return [x,y,x+vw-width,y+vh-height,sandbox,contextIsolation,nodeIntegration,v.webContents.session!==w.webContents.session];
    },await active());
    const ready=()=>p.waitForFunction(()=>browserState.active!=null&&!browserState.loading&&
      browserState.pages.some(x=>x.id===browserState.active&&x.title==='本地图文测试'));
    await click('#shelfWechat');await ready();
    await check('#browserHeader',30);
    assert.deepEqual(await bounds(),[0,146,0,0,true,true,false,true]);
    assert.equal(await p.isVisible('#checkTarget'),false);
    assert.equal(await p.evaluate(async()=> (await desktop.inspect(browserState.active)).ok),false);
    assert.equal(await guest('typeof papersail+" "+typeof require'),'undefined undefined');
    assert.equal(await guest('window.open("https://invalid.example/")===null'),true);
    const first=await p.inputValue('#pageList');
    await guest('void window.open("/local-test")');
    await p.waitForFunction(()=>browserState.pages.length===2);await ready();
    const second=await p.inputValue('#pageList');
    assert.notEqual(second,first);
    await click('#returnDesk');await click('#libraryNew');
    await p.waitForSelector('#headline');await check('header.topbar',30);
    const cdp=await p.context().newCDPSession(p);
    await cdp.send('Input.imeSetComposition',{text:'hai',selectionStart:3,selectionEnd:3});
    await cdp.send('Input.insertText',{text:'海岸来信'});
    await p.keyboard.press('Enter');
    await cdp.send('Input.imeSetComposition',{text:'feng',selectionStart:4,selectionEnd:4});
    await cdp.send('Input.insertText',{text:'风从桥上来。'});
    await p.keyboard.press('Control+s');
    await p.waitForFunction(()=>!dirty&&!switching&&draft?.title==='海岸来信'&&draft.blocks[0].text==='风从桥上来。');
    await shot('11-composition');
    await click('#send');await ready();
    assert.equal(await p.inputValue('#pageList'),second);
    assert.deepEqual(await bounds(),[310,146,0,0,true,true,false,true]);
    await click('#checkTarget');await p.waitForSelector('#applyArticle');
    assert.equal(await p.textContent('#applyArticle'),'确认填入');
    await p.selectOption('#pageList',first);await ready();
    await p.waitForSelector('#applyArticle',{state:'hidden'});
    await click('#checkTarget');await p.waitForSelector('#applyArticle');
    await guest('document.querySelector("textarea").value="人工修改"');
    await click('#applyArticle');await p.waitForSelector('#applyArticle',{state:'hidden'});
    assert.equal(await guest('document.querySelector("textarea").value'),'人工修改');
    assert.equal(await guest('document.querySelector(".ProseMirror").textContent'),'');
    await click('#checkTarget');await p.waitForSelector('#applyArticle');
    assert.equal(await p.textContent('#applyArticle'),'确认覆盖');
    await shot('12-confirm');
    await click('#applyArticle');await p.waitForSelector('#applyArticle',{state:'hidden'});
    assert.equal(await guest('document.querySelector(".title-editor__input").textContent'),'海岸来信');
    assert.equal(await guest('document.querySelector(".ProseMirror").textContent'),'风从桥上来。');
    assert.equal(await guest('document.querySelector("textarea").value'),'');
    await shot('13-local');
    if(process.env.PAPERSAIL_QA_DIR){
      const data=await app.evaluate(async({webContents},id)=>{
        const image=await webContents.fromId(id).capturePage();
        return image.toPNG().toString('base64');
      },await active());
      require('node:fs').writeFileSync(join(process.env.PAPERSAIL_QA_DIR,'14-local-tab-'+scale+'.png'),Buffer.from(data,'base64'));
    }
    // Check the second tab independently before closing its opener.
    await p.selectOption('#pageList',second);await ready();
    await p.waitForFunction(id=>browserState.active===Number(id)&&!targetProbe,second);
    await click('#checkTarget');await p.waitForSelector('#applyArticle');
    assert.equal(await p.textContent('#applyArticle'),'确认填入');
    await click('#applyArticle');await p.waitForSelector('#applyArticle',{state:'hidden'});
    assert.equal(await guest('document.querySelector(".ProseMirror").textContent'),'风从桥上来。');
    await guest('document.querySelector("textarea").value="另一页未保存内容"');
    await p.selectOption('#pageList',first);
    await p.waitForFunction(id=>browserState.active===Number(id),first);
    await click('#closePage');await p.waitForFunction(()=>browserState.pages.length===1);
    assert.equal(await p.inputValue('#pageList'),second);
    assert.equal(await guest('document.querySelector("textarea").value'),'另一页未保存内容');
    await click('#closePage');await p.waitForFunction(()=>browserState.active==null);
    assert.deepEqual(errors,[]);
    console.log('PASS scale',scale,'caption, toolbar, composition, isolation, two entries, tabs, stale target, overwrite, local insert');
  }finally{
    await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1;}).catch(()=>{});
    await app.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
}
(async()=>{for(const scale of [1,1.25,1.5])await run(scale);})().catch(e=>{console.error(e);process.exitCode=1;});
