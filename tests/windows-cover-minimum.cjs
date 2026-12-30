// By default use the display's native scale. PAPERSAIL_QA_SCALE overrides only Electron.
// node tests/windows-cover-minimum.cjs <bundle> [expected percent]
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {_electron}=require('playwright');
const desktop=require('../tools/test-desktop.cjs');

async function run(){
  assert.equal(process.platform,'win32');
  const executablePath=desktop.executable(process.argv[2]);
  const override=process.env.PAPERSAIL_QA_SCALE;
  if(override)assert.ok(['1','1.25','1.5'].includes(override));
  const dir=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'ps-cover-min-'));
  const env={...process.env,...desktop.profile(dir),HOME:dir};
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try{
    app=await _electron.launch({executablePath,env,args:[
      ...(override?['--force-device-scale-factor='+override]:[]),
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+dir
    ]});
    const page=await app.firstWindow(),errors=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Unexpected network request');});
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dir);
    await page.waitForSelector('#libraryNew');
    const w=await app.browserWindow(page);
    const minimum=await w.evaluate(win=>{
      const size=win.getMinimumSize();
      win.setSize(...size,false);
      return size;
    });
    const settle=()=>page.evaluate(()=>new Promise(end=>requestAnimationFrame(()=>requestAnimationFrame(end))));
    await settle();
    const geometry=await app.evaluate(({BrowserWindow,screen})=>{
      const win=BrowserWindow.getAllWindows()[0],d=screen.getDisplayMatching(win.getBounds());
      return {window:win.getSize(),content:win.getContentSize(),scale:d.scaleFactor};
    });
    const scale=await page.evaluate(()=>devicePixelRatio);
    assert.equal(scale,geometry.scale);
    if(override)assert.equal(scale,Number(override));
    console.log(override?'Electron scale override':'Native system scale');
    if(process.argv[3])assert.equal(scale*100,Number(process.argv[3]));
    // Verify the native clamp directly, since DIP rounding and frame insets
    // can put the observed outer dimensions a few pixels above the request.
    await w.evaluate((win,[width,height])=>win.setSize(width-80,height-80,false),minimum);
    await settle();
    const constrained=await w.evaluate(win=>win.getSize());
    assert.deepEqual(constrained,geometry.window);
    assert.ok(geometry.window.every((v,i)=>v>=minimum[i]&&v<=minimum[i]+3),JSON.stringify({minimum,geometry}));
    console.log(JSON.stringify({minimum,...geometry}));
    const click=selector=>page.locator(selector).first().click();
    const picture=async name=>{
      if(!process.env.PAPERSAIL_QA_DIR)return;
      const dest=process.env.PAPERSAIL_QA_DIR;
      fs.mkdirSync(dest,{recursive:true});
      const mode=override?'emulated':'native';
      await page.screenshot({path:join(dest,'minimum-'+mode+'-'+scale*100+'-'+name+'.png'),animations:'disabled'});
    };
    const visible=async selector=>{
      const info=await page.locator(selector).first().evaluate(el=>{
        const {left,top,width,height,right,bottom}=el.getBoundingClientRect();
        const points=[[.5,.5],[.1,.5],[.9,.5]];
        return {bounds:[left,top,width,height],inView:width>0&&height>0&&left>=0&&right<=innerWidth+1&&
          top>=30&&bottom<=innerHeight+1,hit:points.every(([x,y])=>
            el.contains(document.elementFromPoint(left+width*x,top+height*y)))};
      });
      assert.ok(info.inView&&info.hit,selector+JSON.stringify(info));
      return info.bounds;
    };
    await page.evaluate(async()=>openDraft(createDraft(window.sampleArticle)));
    await click('[data-pane=covers]');
    await click('#designCovers');
    await page.waitForSelector('#coverDesigner[open]');
    await page.waitForFunction(()=>document.querySelector('.cd-readout')?.textContent.length>0);
    await settle();
    await picture('initial');
    assert.equal(await page.textContent('#cdSave'),'应用封面');
    const expected={wide:132,square:147};
    for(const [side,value] of Object.entries(expected)){
      await click('[data-side='+side+']');
      await click('[data-tab=photo]');
      const selector='#coverDesigner [data-precision=zoom]';
      await page.waitForSelector(selector);
      await settle();
      const zoom=await visible(selector);
      await click(selector);
      await page.keyboard.press('Control+a');
      await page.keyboard.type(String(value));
      await page.keyboard.press('Enter');
      await page.waitForFunction(n=>+document.querySelector('#coverDesigner [data-field=zoom]').value===n,value);
      await page.waitForSelector('#cdSave:enabled');
      assert.ok(await page.isChecked('[data-apply='+side+']'));
      await settle();
      const button=await visible('#cdSave');
      assert.ok(await page.locator('#cdSave').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.ok(await page.locator('.cd-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      console.log(JSON.stringify({side,value,zoom,button}));
      await picture(side);
    }
    for(const side of Object.keys(expected))await visible('[data-apply='+side+']');
    assert.deepEqual(await w.evaluate(win=>win.getSize()),constrained);
    await click('#cdSave');
    await page.waitForSelector('#coverDesigner',{state:'detached'});
    await page.waitForFunction(()=>!dirty&&!switching);
    const saved=await page.evaluate(async()=>{
      const doc=await library.read(draft.id);
      return {wide:doc.covers.wide.design.zoom,square:doc.covers.square.design.zoom};
    });
    assert.deepEqual(saved,expected);
    await click('#designCovers');
    for(const [side,value] of Object.entries(expected)){
      await click('[data-side='+side+']');
      await click('[data-tab=photo]');
      assert.equal(await page.inputValue('#coverDesigner [data-precision=zoom]'),String(value));
    }
    await click('#coverDesigner [data-close]');
    assert.deepEqual(errors,[]);
    console.log('PASS minimum window at '+scale*100+'%, independent zoom, visible controls, apply, saved values and reopen');
  }finally{
    await app?.close();
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
