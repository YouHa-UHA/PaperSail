// One journey, two targets. Both use disposable libraries and forbid the network.
'use strict';
const assert=require('node:assert/strict');
const testViewport=require('../tools/test-viewport.cjs');
const {join,resolve,dirname}=require('node:path');
const {pathToFileURL}=require('node:url');
const {tmpdir}=require('node:os');
const fs=require('node:fs');
const {chromium,_electron}=require('playwright');
async function run(){
  const bundle=process.argv[2]&&resolve(process.argv[2]),base=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'p3-'));
  let profile=join(base,process.platform==='win32'?'PaperSail Public':'纸帆 2'),browser,p,errors=[];
  const path=process.env.PAPERSAIL_QA_DIR;
  if(path)fs.mkdirSync(path,{recursive:true});
  const shot=async n=>path&&p.screenshot({path:join(path,n+'.png'),scale:'css',animations:'disabled'});
  const click=sel=>p.locator(sel).first().click(),wait=sel=>p.waitForSelector(sel);
  const first=()=>p.locator('#article .block').first();
  const images=[2,4].map(n=>resolve(__dirname,'../extension/union/isle-'+n+'-1-preview.jpg'));
  const read=()=>p.evaluate(()=>({title:draft.title,digest:draft.digest,blocks:draft.blocks,id:draft.id,assets:Object.keys(draft.assets)}));
  const input='# 下班以后｜当船离开码头\n摘要：末班船的声音。\n程晚把右耳的耳机递给我。\n## 一条看不见的路\n船慢慢靠岸，风车还在转。\n### 观察手记\n带上一支铅笔，把今天看到的海岸画下来。';
  async function start(){
    const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'];
    if(bundle){
      const env={...process.env,HOME:base,PAPERSAIL_SOCKET:join(base,'agent','desk.sock')};
      Object.assign(env,require('../tools/test-desktop.cjs').profile(profile));
      delete env.ELECTRON_RUN_AS_NODE;
      browser=await _electron.launch({executablePath:require('../tools/test-desktop.cjs').executable(bundle),env,args:[...args,'--user-data-dir='+profile]});
      p=await browser.firstWindow();
      assert.equal(await browser.evaluate(({app})=>app.getPath('userData')),profile);
      await testViewport(browser,p,1440,930);
    }else{
      browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args});
      p=await browser.newPage({offline:true,viewport:{width:1440,height:930}});
    }
    p.setDefaultTimeout(5000);
    p.on('pageerror',e=>{console.error(e);errors.push(e.message);});
    p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('unexpected network');});
    if(!bundle)await p.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await wait('#libraryNew');
  }
  const resize=async(width,height)=>bundle?testViewport(browser,p,width,height):p.setViewportSize({width,height});
  async function newText(){
    await click('#libraryNew');await wait('#headline');
    assert.ok(await p.isVisible('#insertPane'));
    assert.equal(await p.evaluate(()=>document.activeElement.id),'headline');
    await click('#ai');await p.fill('#manuscript',input);await click('#insertText');
    await p.waitForFunction(()=>draft?.title.includes('码头'));
    return read();
  }
  const clean=doc=>[doc.title,doc.digest,doc.blocks.map(b=>[b.type,b.text])];
  try{
    await start();await wait('#trySample');await shot('01-home');
    await click('#shelfPaste');await p.fill('#manuscript',input);await click('#createText');await wait('#headline');
    const libraryText=await read();
    await click('#drafts');await wait('#libraryNew');
    const deskText=await newText();
    assert.deepEqual(clean(libraryText),clean(deskText));
    await click('#ai');await p.fill('#manuscript','# 保留原题\n摘要：不应替换\n插入这一句。');await click('#insertText');
    assert.deepEqual((await read()).blocks.map(b=>b.text).slice(0,2),['程晚把右耳的耳机递给我。','插入这一句。']);
    assert.equal((await read()).digest,deskText.digest);
    await click('#undo');
    await p.evaluate(()=>papersailWriting.restore({id:draft.id,selection:{type:'text',anchor:1,head:4}},true));
    const font='#psInspector[data-kind=selection] [data-paint=size]';
    await p.fill(font,'23');await p.locator(font).press('Tab');
    await p.waitForFunction(()=>draft.blocks[0].rich?.runs[0].px===23);
    let rich=(await read()).blocks[0].rich;
    assert.deepEqual(rich.runs.map(r=>[r.text,r.px]),[['程晚把',23],['右耳的耳机递给我。',undefined]]);
    assert.ok(await p.evaluate(()=>renderArticle(draft).includes('font-size:23px')));
    await click('#undo');assert.deepEqual(clean(await read()),clean(deskText));
    await click('#redo');assert.equal((await read()).blocks[0].rich.runs[0].px,23);
    await click('#article .block:nth-child(2) .edit');await wait('#psHeadingBrush');await click('#psHeadingBrush');await wait('#psHeadingMenu');await shot('02-heading');
    await p.keyboard.press('Escape');
    await click('#compareDesign');await wait('#psScope');await p.selectOption('#psScope','headings');
    await shot('03-trial');await click('#psCancel');
    await click('[data-pane=insertPane]');
    await p.fill('#insertSearch','轮播');
    await click('#matchingParts button');await wait('#effects');await p.keyboard.press('Escape');
    await p.fill('#insertSearch','日期');await click('[data-insert=date]');
    assert.ok(await p.isDisabled('#applyLayout'));
    await p.fill('[data-value=time]','周日 15:30');
    await click('#applyLayout');
    const card=(await read()).blocks.find(b=>b.layout?.preset==='event');
    assert.equal(card.layout.values.place,'');assert.ok(!/填写|海边书房/.test(card.html));await click('#undo');
    await p.fill('#insertSearch','');
    await click('#article .block:nth-child(2) .edit');
    const before=await read();
    async function choose(sel,list){
      const pick=p.waitForEvent('filechooser');await click(sel);await (await pick).setFiles(list);
    }
    await choose('[data-insert=pair]',images);await wait('#psAlbumUse');await p.keyboard.press('Escape');
    assert.deepEqual(await read(),before);
    await choose('[data-insert=pair]',images);await click('#psAlbumUse');
    const pair=await read(),group=pair.blocks.filter(b=>b.album);
    assert.equal(group.length,2);assert.equal(group[0].album.group,group[1].album.group);
    const select=async b=>{await click('#article [data-id="'+b.id+'"] img');await p.waitForFunction(id=>selected===id,b.id);};
    await select(group[1]);await p.fill('#caption','海边的风车');
    assert.match(await p.innerText('#objectTitle'),/第 2 张/);
    await p.locator('#caption').blur();await wait('#groupTools');await shot('04-album');
    const startPhoto=async()=>{await select(group[1]);await click('#cropPhoto');await click('[data-confirm]:enabled');await p.waitForFunction(()=>current()?.frame==='square');};
    await startPhoto();
    let crop=(await read()).blocks.find(b=>b.id===group[1].id);
    assert.equal(crop.originalAsset,group[1].asset);
    await click('#restoreOriginal');assert.equal((await read()).blocks.find(b=>b.id===group[1].id).asset,group[1].asset);
    await startPhoto();
    await choose('#replacePic',[images[0]]);
    await p.waitForFunction(asset=>current()?.originalAsset&&current().originalAsset!==asset,group[1].asset);
    assert.equal((await read()).blocks.find(b=>b.id===group[0].id).asset,group[0].asset);
    await click('#undo');
    await select(group[1]);await click('#orderHere');await click('[data-at="1"][data-shift="-1"]');await click('#psAlbumUse');
    const reversed=(await read()).blocks.filter(b=>b.album);
    assert.deepEqual(reversed.map(b=>b.id),group.map(b=>b.id).reverse());
    assert.equal(reversed[0].text,'海边的风车');assert.equal(reversed[0].originalAsset,group[1].asset);
    await click('#undo');
    const after=await read();
    for(const point of group){
      for(const type of ['insert','enter','paste']){
        await select(point);
        if(type==='insert')await click('[data-insert=quote]');
        else if(type==='enter')await p.keyboard.press('Enter');
        else await p.evaluate(()=>{
          const clipboardData=new DataTransfer();clipboardData.setData('text/plain','从组后继续。');
          $('article').dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
        });
        const doc=await read();
        assert.deepEqual(doc.blocks.slice(2,4),after.blocks.slice(2,4),point.id+type);
        assert.equal(doc.blocks[4].type,type==='insert'?'quote':'p',type);
        assert.equal(doc.blocks[4].text,type==='paste'?'从组后继续。':'');
        await click('#undo');assert.deepEqual(await read(),after);
      }
    }
    await select(group[1]);await choose('[data-insert=photoText]',[images[0]]);
    await p.fill('#alongText','一盏灯亮了。');await click('#alongApply');
    assert.equal((await read()).blocks[4].photoLeft,true);
    await click('#undo');
    await select(group[0]);await p.keyboard.press('Enter');await p.keyboard.insertText('从组后继续。');
    assert.equal((await read()).blocks[4].text,'从组后继续。');
    await click('#moreDesk');await click('#deskFocus');assert.ok(await p.isVisible('#focusMode'));
    await p.keyboard.press('Escape');await wait('#toggleLeft');
    await click('#toggleLeft');await click('#toggleRight');
    await click('#drafts');await click('#shelfResume [data-open]');await wait('#article');
    assert.equal(await p.isVisible('aside.left'),false);assert.equal(await p.isVisible('aside.right'),false);
    await click('#toggleLeft');await click('#toggleRight');
    // Storage failure with unsaved input remains visible and retryable at minimum width.
    await p.evaluate(()=>{
      const put=library.put;
      library.put=()=>{library.put=put;return Promise.reject(Error('injected failure'));};
      mutate(()=>draft.digest+=' 测试');
      return save();
    });
    await wait('#retrySave');
    for(const width of [1440,1280,1150,980]){
      await resize(width,690);await p.waitForTimeout(120);
      for(const id of ['saveState','compareDesign','preview','retrySave','send']){
        const visible=await p.evaluate(id=>{
          const node=$(id),r=node.getBoundingClientRect();
          return r.width>15&&r.left>=0&&r.right<=innerWidth+1&&node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&node.scrollWidth<=node.clientWidth+2;
        },id);
        assert.ok(visible,id+' at '+width);
      }
      assert.equal(await p.locator('.sheet').first().evaluate(el=>el.offsetWidth),430);
    }
    await shot('05-saving');await click('#retrySave');await p.waitForFunction(()=>!dirty&&!storageError&&committedSerial===editSerial);
    await resize(1280,830);
    await p.evaluate(async()=>{
      mutate(()=>{
        for(let i=0;i<15;i++)draft.blocks.push(block('h2','第 '+i+' 节'),block('p','海浪轻轻拍着码头。'.repeat(9)));
      });
      await save();
      papersailWriting.focus(draft.blocks.at(-6).id,2);
      part(selected).scrollIntoView({block:'center'});
    });
    await p.waitForTimeout(180);
    const resume=await p.evaluate(()=>({selected,top:$('scroll').scrollTop,mark:papersailWriting.bookmark()}));
    assert.ok(resume.top>200);
    await click('#drafts');await wait('#shelfResume [data-open]');await shot('06-library');
    if(bundle){
      await browser.close();browser=null;
      profile=join(base,'PaperSail Public');
      if(process.platform==='win32')assert.ok(fs.existsSync(profile));
      else assert.equal(require('../desktop/public-profile.cjs').prepare(profile),'migrated');
      await start();
    }else await p.reload();
    await click('#shelfResume [data-open]');await wait('#article');await p.waitForTimeout(300);
    const actual=await p.evaluate(()=>({selected,top:$('scroll').scrollTop,mark:papersailWriting.bookmark()}));
    assert.equal(actual.selected,resume.selected);assert.deepEqual(actual.mark,resume.mark);assert.ok(Math.abs(actual.top-resume.top)<8,JSON.stringify({actual,resume}));
    assert.deepEqual((await read()).blocks.slice(2,4),after.blocks.slice(2,4));
    assert.equal(await p.evaluate(()=>papersailWriting.inline(draft.blocks[0]).includes('23px')),true);
    await click('#preview');await wait('#modal[open]');await shot('07-preview');await click('#close');
    if(!bundle){
      const original=await p.evaluate(()=>draft.blocks.filter(b=>b.album).map(b=>({
        photo:draft.assets[b.asset].dataUrl,source:draft.assets[b.originalAsset]?.dataUrl,caption:b.text,frame:b.frame
      })));
      assert.ok(original[1].source && original[1].photo!==original[1].source);
      await click('#moreDesk');await click('#export');
      const incoming=p.waitForEvent('download');
      await click('#exportHandoff');
      const file=await incoming,buffer=fs.readFileSync(await file.path());
      const clean=await browser.newPage({offline:true});
      try{
        clean.setDefaultTimeout(5000);
        await clean.goto(p.url());
        await clean.waitForSelector('#firstRun');
        await clean.setInputFiles('#openFile',{name:file.suggestedFilename(),mimeType:'application/json',buffer});
        await clean.waitForSelector('#article .block');
        await clean.waitForFunction(()=>!!draft?.revision);
        assert.notEqual(await clean.evaluate(()=>draft.id),after.id);
        const reopened=await clean.evaluate(()=>draft.blocks.filter(b=>b.album).map(b=>({
          photo:draft.assets[b.asset].dataUrl,source:draft.assets[b.originalAsset]?.dataUrl,caption:b.text,frame:b.frame
        })));
        assert.deepEqual(reopened,original);
        console.log('PASS independent library reopens downloaded handoff with identical original bytes, crops, frames and captions');
      }finally{await clean.close();}
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',bundle?process.platform+' desktop':'browser','two intake paths, range marks, heading, trial, card, paired insert/cancel, crop/restore, photo reorder, 6 insertion points, focus, storage failure/retry, 4 sizes, reopen with caret & photos, preview');
  }catch(error){
    await shot('desk-failure').catch(()=>{});
    if(p)console.log(await p.evaluate(()=>({toast:$('toast')?.innerText,selected,errors:document.querySelector('[role=alert]')?.textContent,current:current()?.type})).catch(()=>{}));
    throw error;
  }finally{
    if(browser)await browser.close();
    fs.rmSync(base,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
