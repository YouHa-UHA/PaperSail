// Exercise real keyboard events and automatic local saves, never a live library.
'use strict';
const assert=require('node:assert/strict');
const testViewport=require('../tools/test-viewport.cjs');
const {mkdtemp,realpath,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,_electron:electron}=require('playwright');

async function run(){
  const bundle=process.argv[2];
  const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'];
  const failures=[];
  let profile,browser,page;
  try{
    if(bundle){
      profile=await mkdtemp(resolve(await realpath(tmpdir()),'ps-input-'));
      const env={...process.env,HOME:profile,PAPERSAIL_SOCKET:resolve(profile,'agent','input.sock')};
      Object.assign(env,require('../tools/test-desktop.cjs').profile(profile));
      delete env.ELECTRON_RUN_AS_NODE;
      const executablePath=require('../tools/test-desktop.cjs').executable(resolve(bundle));
      browser=await electron.launch({executablePath,env,args:[...args,'--user-data-dir='+profile]});
      page=await browser.firstWindow();
      assert.equal(await browser.evaluate(({app})=>app.getPath('userData')),profile);
      assert.equal(await browser.evaluate(()=>process.env.PAPERSAIL_SOCKET),env.PAPERSAIL_SOCKET);
      await testViewport(browser,page,1280,800);
    }else{
      browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args});
      page=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
    }
    page.setDefaultTimeout(6000);
    page.on('pageerror',error=>failures.push(error.message));
    page.on('request',req=>{if(/^https?:/i.test(req.url()))failures.push('Unexpected network request');});
    if(!bundle)await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    const click=selector=>page.locator(selector).first().click();
    const key=shortcut=>page.keyboard.press(shortcut);
    const type=text=>page.keyboard.insertText(text);
    const undo=()=>key('ControlOrMeta+z');
    const focus=()=>page.evaluate(()=>document.activeElement.id);
    const opened=async()=>{
      await page.waitForSelector('#headline');
      await page.waitForFunction(()=>!switching);
    };
    const saved=async()=>{
      await page.waitForFunction(()=>!switching&&!dirty&&committedSerial===editSerial);
      return page.evaluate(async()=>{
        const doc=await library.read(draft.id);
        return {title:doc.title,digest:doc.digest,body:doc.blocks.map(b=>b.text)};
      });
    };
    const check=(actual,expected,label)=>{
      try{assert.deepEqual(actual,expected);}
      catch(error){failures.push(label+'\n'+error.message);}
    };

    // An undo in component search must not consume the last body edit.
    await page.waitForSelector('#firstRun');
    await click('#libraryNew');await opened();
    await type('周末夜读会');await key('Enter');await type('这一段是已经写好的内容。');
    const before=await saved();
    assert.deepEqual(before.body,['这一段是已经写好的内容。']);
    await click('#insertSearch');await type('日期');
    assert.equal(await page.inputValue('#insertSearch'),'日期');
    await undo();
    check(await page.inputValue('#insertSearch'),'','Undo should edit the search field');
    check(await saved(),before,'Search undo must not overwrite the stored body');
    await key('ControlOrMeta+Shift+z');
    check(await page.inputValue('#insertSearch'),'日期','Redo should restore the query');
    check(await saved(),before,'Search redo must not change the stored draft');
    await click('#drafts');

    // Neither entry point should require clicking the textarea before typing.
    const paste=async(selector,text)=>{
      await click(selector);
      await page.waitForSelector('#manuscript');
      check(await focus(),'manuscript',selector+' should focus the manuscript');
      await type(text);
      const value=await page.inputValue('#manuscript');
      check(value,text,selector+' should accept immediate keyboard input');
      // Allow the independent caret and history assertions to run on a focus regression.
      if(value!==text)await page.fill('#manuscript',text);
    };
    await paste('#shelfPaste','# 原题\n摘要：原摘要\n上半下半');
    await click('#createText');await opened();
    const original=await saved();
    assert.deepEqual(original,{title:'原题',digest:'原摘要',body:['上半下半']});
    await click('#article .edit');
    for(let i=0;i<4;i++)await key('ArrowRight');
    await key('ArrowLeft');await key('ArrowLeft');
    await page.waitForFunction(()=>{
      const caret=papersailWriting.bookmark()?.selection;
      return caret?.anchor===3 && caret.head===3;
    });
    await paste('#ai','# 忽略的标题\n摘要：忽略的摘要\n新增');
    await click('#insertText');
    await page.waitForSelector('#manuscript',{state:'hidden'});
    check(await saved(),{...original,body:['上半','新增','下半']},'Insert at the caret and preserve title and digest');
    await click('#undo');
    check(await saved(),original,'One undo should restore the whole paragraph');

    // After undo, typing must resume where the title edit began.
    await click('#headline');await key('ArrowRight');await key('ArrowRight');
    await type('结束');
    assert.equal((await saved()).title,'原题结束');
    await undo();
    check(await focus(),'headline','Undo should keep focus in the headline');
    check(await page.innerText('#headline'),'原题','Undo should restore the original headline');
    await type('追加');
    check(await saved(),{...original,title:'原题追加'},'Undo should restore the original headline caret');
    assert.deepEqual(failures,[]);
    console.log('PASS input v3: isolated search history, immediate paste, caret insertion, title undo and persisted content.');
  }finally{
    await browser?.close();
    if(profile)await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
