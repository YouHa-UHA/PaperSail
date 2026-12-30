// ProseMirror selections, component fields and images are exercised offline
// against disposable storage. An optional .app path exercises the signed build.
'use strict';
const {chromium,_electron:electron}=require('playwright');
const assert=require('node:assert/strict');
const testViewport=require('../tools/test-viewport.cjs');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {mkdir,mkdtemp,realpath,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');

async function run(){
  const bundle=process.argv[2],shots=process.env.PAPERSAIL_QA_DIR;
  const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'];
  let browser,profile,p;
  const errors=[];
  try{
    if(bundle){
      profile=await mkdtemp(resolve(await realpath(tmpdir()),'ps-insert-'));
      const env={...process.env,HOME:profile,PAPERSAIL_SOCKET:resolve(profile,'agent','insert.sock')};
      Object.assign(env,require('../tools/test-desktop.cjs').profile(profile));
      delete env.ELECTRON_RUN_AS_NODE;
      const executablePath=require('../tools/test-desktop.cjs').executable(resolve(bundle));
      browser=await electron.launch({executablePath,env,args:[...args,'--user-data-dir='+profile]});
      p=await browser.firstWindow();
      assert.equal(await browser.evaluate(({app})=>app.getPath('userData')),profile);
      assert.equal(await browser.evaluate(()=>process.env.PAPERSAIL_SOCKET),env.PAPERSAIL_SOCKET);
    }else{
      browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args});
      p=await browser.newPage({offline:true,viewport:{width:1440,height:910}});
    }
    p.setDefaultTimeout(5500);
    p.on('pageerror',error=>{console.error(error);errors.push(error.message);});
    p.on('request',req=>{if(/^https?:/i.test(req.url()))errors.push(req.url());});
    if(!bundle)await p.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    const click=selector=>p.locator(selector).first().click();
    const wait=selector=>p.waitForSelector(selector);
    const closed=selector=>p.waitForSelector(selector,{state:'hidden'});
    const read=()=>p.evaluate(()=>({blocks:draft.blocks,assets:draft.assets,past:past.length,serial:editSerial}));
    const save=async()=>{
      await p.waitForFunction(()=>!switching&&!dirty&&committedSerial===editSerial);
      return p.evaluate(async()=>(await library.read(draft.id)).blocks);
    };
    const select=(anchor,head)=>p.evaluate(([anchor,head])=>{
      papersailWriting.restore({id:draft.id,selection:{type:'text',anchor,head}},true);
    },[anchor,head]);
    async function inspect(name,selector,button){
      await p.evaluate(async()=>{
        await document.fonts.ready;
        await Promise.allSettled(Array.from(document.querySelectorAll('dialog[open] img'),img=>img.decode()));
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      });
      const info=await p.evaluate(([selector,button])=>{
        const page=document.querySelector(selector),dialog=page.closest('dialog');
        const target=page.querySelector('.pf-target').getBoundingClientRect();
        const paper=page.getBoundingClientRect(),ok=document.querySelector(button).getBoundingClientRect();
        return {
          phone:paper.width<=430&&paper.width>=300,
          inside:target.top<paper.bottom&&target.bottom>paper.top,
          visible:ok.top>=0&&ok.bottom<=innerHeight&&ok.right<=innerWidth,
          noOverflow:dialog.scrollWidth<=dialog.clientWidth+1&&page.scrollWidth<=page.clientWidth+1
        };
      },[selector,button]);
      if(shots){
        await mkdir(shots,{recursive:true});
        await p.screenshot({path:resolve(shots,name+'.png'),scale:'css',animations:'disabled'});
      }
      assert.deepEqual(info,{phone:true,inside:true,visible:true,noOverflow:true},name);
    }
    async function resize(width,height){
      if(bundle)await testViewport(browser,p,width,height);
      else await p.setViewportSize({width,height});
      await p.waitForFunction(width=>Math.abs(innerWidth-width)<3,width);
    }
    await wait('#firstRun');
    await resize(1440,885);
    await p.evaluate(async()=>{
      const first=block('p','沿着潮线一直走。');
      first.rich={source:first.text,runs:[{text:'沿着潮',marks:['underline'],px:20},{text:'线一直走。',marks:['highlight']}]};
      first.custom={size:17,gap:16};first.decoration={color:'#324d46'};
      await openDraft(createDraft({title:'沿着潮线去散步',blocks:[
        first,block('p','停在风车下面。'),block('p','再出发。')
      ]}));
    });
    const original=await read();
    await select(5,3);
    await click('#writingCard');
    assert.equal(await p.inputValue('[data-value=title]'),'潮线');
    assert.equal(await p.innerText('#applyLayout'),'替换选中文字');
    await p.fill('[data-value=title]','退潮以后');
    await p.fill('[data-value=label]','观察手记');
    await p.fill('[data-value=text]','看见沙滩，也听见浪声。');
    await click('[data-card-preset=quote]');
    assert.equal(await p.inputValue('[data-value=text]'),'潮线');
    await click('[data-card-preset=event]');
    assert.equal(await p.inputValue('[data-value=title]'),'潮线');
    await click('[data-card-preset=profile]');
    assert.equal(await p.inputValue('[data-value=name]'),'潮线');
    await click('[data-card-preset=notice]');
    assert.equal(await p.inputValue('[data-value=title]'),'退潮以后');
    assert.equal(await p.locator('#layoutScreen .pf-near u').innerText(),'沿着');
    assert.equal(await p.locator('#layoutScreen .pf-near mark').innerText(),'一直走。');
    await inspect('01-card','#layoutScreen','#applyLayout');
    await resize(980,650);await inspect('02-card-small','#layoutScreen','#applyLayout');
    await click('#cancelLayout');await closed('#lab');
    await p.waitForFunction(()=>document.activeElement===$('article')&&papersailWriting.context().text==='潮线');
    assert.deepEqual(await read(),original);
    await wait('#writingCard');
    await p.keyboard.press('Alt+F10');
    await p.keyboard.press('End');await p.keyboard.press('ArrowLeft');await p.keyboard.press('Enter');
    await wait('#applyLayout');
    await p.fill('[data-value=title]','新的潮线');
    await click('#applyLayout');await closed('#lab');
    const converted=await read(),[left,card,right]=converted.blocks;
    assert.equal(converted.past,original.past+1);
    assert.equal(card.layout.values.title,'新的潮线');
    assert.equal(card.layout.values.label,'');
    assert.equal(card.type,'html');
    assert.equal(left.id,original.blocks[0].id);assert.notEqual(right.id,left.id);
    assert.deepEqual(left.rich.runs,[{text:'沿着',marks:['underline'],px:20}]);
    assert.deepEqual(right.rich.runs,[{text:'一直走。',marks:['highlight']}]);
    for(const side of [left,right]){
      assert.deepEqual(side.decoration,original.blocks[0].decoration);
      assert.deepEqual(side.custom,original.blocks[0].custom);
    }
    assert.deepEqual(converted.blocks.slice(3),original.blocks.slice(1));
    assert.deepEqual(await save(),converted.blocks);
    assert.doesNotMatch(await p.evaluate(()=>renderArticle(draft,'transfer')),/pf-target|pf-near|观察手记/);
    await click('#undo');assert.deepEqual((await read()).blocks,original.blocks);
    assert.deepEqual(await p.evaluate(()=>papersailWriting.bookmark().selection),{type:'text',anchor:5,head:3});
    await click('#redo');assert.deepEqual((await read()).blocks,converted.blocks);
    await click('#undo');

    // Reverse selection across paragraphs, and a conflicting edit during preview.
    await select(13,3);
    await click('#writingCard');await click('[data-card-preset=quote]');
    const expected=await p.evaluate(()=>papersailWriting.context().text);
    assert.equal(await p.inputValue('[data-value=text]'),expected);
    await click('#applyLayout');await closed('#lab');
    const multi=(await read()).blocks;
    assert.deepEqual(multi.map(b=>b.layout?.values.text??b.text),['沿着',expected,'风车下面。','再出发。']);
    await click('#undo');
    await select(3,5);await click('#writingCard');
    await p.evaluate(()=>{draft.title='另一窗口的修改';changed();});
    const changed=await read();
    await click('#applyLayout');
    assert.match(await p.innerText('#layoutError'),/改变|变化/);
    assert.deepEqual(await read(),changed);
    await p.keyboard.press('Escape');await closed('#lab');
    assert.equal(await p.evaluate(async()=>{
      const doc=createDraft({blocks:[{...block('p','绑定字段'),sampleSlot:0}]});
      await openDraft(doc);papersailWriting.restore({id:draft.id,selection:{type:'text',anchor:1,head:3}},true);
      return papersailWriting.canCard();
    }),false);

    await resize(1280,800);
    await p.evaluate(async()=>{
      await openDraft(createDraft({title:'海岸观察课',blocks:[
        block('p','退潮后，我们沿着沙滩往南走。'),block('p',''),block('p','经过风车的时候，天色开始暗下来。')
      ]}));
      papersailWriting.focus(draft.blocks[1].id);
    });
    await click('[data-pane=insertPane]');
    const blank=await read();
    const files=[2,4].map(n=>resolve(__dirname,'../extension/union/isle-'+n+'-1-preview.jpg'));
    async function choose(){
      const pick=p.waitForEvent('filechooser');await click('[data-insert=pair]');
      await (await pick).setFiles(files);await wait('#psAlbumUse');
    }
    await choose();
    const nearby='#psAlbumPaper .pf-near';
    assert.deepEqual(await p.locator(nearby).allTextContents(),[blank.blocks[0].text,blank.blocks[2].text]);
    assert.equal(await p.locator('#psAlbumPaper .pf-target table img').count(),2);
    await inspect('03-album','#psAlbumPaper','#psAlbumUse');
    await resize(980,650);await inspect('04-album-small','#psAlbumPaper','#psAlbumUse');
    await click('[data-mode=static]');await click('[data-at="1"][data-shift="-1"]');
    assert.deepEqual(await read(),blank);
    await click('#psCancelAlbum');await closed('#modal');
    assert.deepEqual(await read(),blank);
    await resize(1280,800);await choose();await click('[data-at="1"][data-shift="-1"]');
    await click('#psAlbumUse');await closed('#modal');
    const applied=await read();
    assert.equal(applied.blocks.length,4);assert.equal(applied.past,blank.past+1);
    assert.deepEqual(applied.blocks[0],blank.blocks[0]);assert.deepEqual(applied.blocks[3],blank.blocks[2]);
    const [one,two]=applied.blocks.slice(1,3);
    assert.equal(one.album.effect,'pair');assert.deepEqual(one.album,two.album);
    assert.match(applied.assets[one.asset].name,/isle-4/);
    assert.equal(Object.keys(applied.assets).length,2);
    assert.deepEqual(await save(),applied.blocks);
    await choose();
    assert.equal(await p.locator(nearby+' img').count(),2);
    assert.equal(await p.innerText('#psAlbumUse'),'在下方插入');
    await click('#psAlbumUse');await closed('#modal');
    assert.deepEqual((await read()).blocks.slice(0,3),applied.blocks.slice(0,3));
    await click('#undo');assert.deepEqual((await read()).blocks,applied.blocks);
    await click('#undo');
    assert.deepEqual((await read()).blocks,blank.blocks);
    assert.deepEqual((await read()).assets,blank.assets);
    await choose();await p.evaluate(()=>{draft.title='改后标题';changed();});
    const updated=await read();
    await click('#psAlbumUse');
    assert.match(await p.innerText('#psAlbumStatus'),/已更新/);
    await p.keyboard.press('Escape');await closed('#modal');
    assert.deepEqual(await read(),updated);
    assert.deepEqual(errors,[]);
    console.log('PASS editable selection cards, field switching, rich boundaries, context proofs, grouped insertion, cancel, undo, persistence and stale guards.');
  }finally{
    await browser?.close();
    if(profile)await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
