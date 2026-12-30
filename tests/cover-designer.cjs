// Real designer UI, real storage and exports. No account or network required.
'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
async function run(){
  const fs=require('node:fs');
  const bundle=process.argv[2];
  const profile=bundle&&fs.mkdtempSync(join(fs.realpathSync(require('node:os').tmpdir()),'ps-covers-'));
  const desktop=bundle&&await require('../tools/test-desktop.cjs').launch(bundle,profile,1370,880);
  const browser=desktop?.app||await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND','--allow-file-access-from-files']});
  const page=desktop?.page||await browser.newPage({offline:true,viewport:{width:1370,height:880}});
  const resize=(width,height)=>bundle?require('../tools/test-viewport.cjs')(browser,page,width,height):page.setViewportSize({width,height});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const click=q=>page.locator(q).first().click();
  const field=k=>page.locator('#coverDesigner [data-field="'+k+'"]');
  const setRange=async(k,v)=>field(k).evaluate((el,v)=>{
    el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
  },v);
  const ready=()=>page.locator('#cdSave:enabled').waitFor();
  const apply=async()=>{
    await ready();await click('#cdSave');await page.locator('#coverDesigner').waitFor({state:'detached'});
  };
  const shot=async name=>{
    if(!process.env.COVER_SHOTS)return;
    await page.mouse.move(1,1);
    await page.screenshot({path:join(process.env.COVER_SHOTS,name+'.png')});
  };
  const open=async()=>{
    await click('[data-pane=covers]');await click('#designCovers');await page.waitForSelector('#cdHeading',{state:'attached'});
  };
  const dismiss=()=>click('#coverDesigner header [data-close]');
  const preset=async key=>{await click('[data-tab=templates]');await click('[data-preset='+key+']');await click('[data-tab=text]')};
  const get=()=>page.evaluate(()=>({
    title:draft.title,revision:draft.revision,wide:draft.covers.wide?.design,square:draft.covers.square?.design
  }));
  const noOverflow=async()=>assert.ok(await page.evaluate(()=>{
    const d=document.querySelector('#coverDesigner'),target=d.querySelector('canvas[data-preview]:not([hidden])');
    const rect=target.getBoundingClientRect();
    return d.scrollWidth<=d.clientWidth+1&&rect.width>100&&rect.height>65&&rect.right<=d.getBoundingClientRect().right;
  }));
  try{
    if(!bundle)await page.goto(pathToFileURL(join(__dirname,'../extension/index.html')).href);
    await page.evaluate(async()=>{await openDraft(createDraft(window.sampleArticle))});
    const old=await get();
    await open();
    await page.waitForFunction(()=>document.querySelector('.cd-readout').textContent.length>0);
    await shot('coast');
    await click('[data-side=square]');await shot('portrait');
    await click('[data-side=wide]');
    // The bundled pair has real source art. Closing does not apply mutations.
    assert.equal(await page.locator('[data-apply]:checked').count(),0);
    await preset('night');await dismiss();
    assert.deepEqual(await get(),old);
    await open();
    assert.equal(await page.getAttribute('[data-preset=night]','aria-pressed'),'true');
    await click('[data-tab=text]');
    await ready();
    const title='AI 大模型与志愿者如何记录海岸潮汐｜在实际项目中兼顾速度、创新和可复现性';
    await field('title').fill(title);
    await field('subtitle').fill('周五夜谈 · 19:00');
    await preset('book');
    await click('[data-side=square]');
    assert.equal(await field('title').inputValue(),title);
    await click('#cdSync');
    await field('title').fill(title.replace('如何','\n如何'));
    await click('[data-align=right]');
    await field('weight').selectOption('400');
    await setRange('top',39);
    await click('[data-side=wide]');
    assert.equal(await field('title').inputValue(),title);
    assert.equal(await field('top').inputValue(),'50');
    await click('[data-tab=photo]');
    await click('#cdBoth');
    await page.setInputFiles('#cdFile',join(__dirname,'../extension/union/isle-1-2.png'));
    await page.waitForFunction(()=>document.querySelector('.cd-sources [aria-pressed=true]')?.ariaLabel==='isle-1-2.png');
    await field('mode').selectOption('full');
    await setRange('zoom',161);
    await ready();
    const preview=page.locator('[data-preview=wide]'),box=await preview.boundingBox();
    const startX=box.x+box.width*.94,startY=box.y+box.height*.94;
    await page.mouse.move(startX,startY);await page.mouse.down();
    await page.mouse.move(startX-44,startY-18,{steps:4});await page.mouse.up();
    assert.notEqual(await field('focusX').inputValue(),'50');
    await click('#cdUndo');assert.equal(await field('focusX').inputValue(),'50');
    await click('#cdRedo');assert.notEqual(await field('focusX').inputValue(),'50');
    await ready();await shot('photo');
    await click('[data-tab=art]');
    await field('ornament').selectOption('moon');
    await setRange('markY',29);
    await field('accent').fill('#f3a272');
    await click('#cdCopy');
    await click('[data-side=square]');
    assert.equal(await field('ornament').inputValue(),'moon');
    assert.equal(await field('accent').inputValue(),'#f3a272');
    assert.equal(await field('markY').inputValue(),'29');
    assert.equal(await field('mode').inputValue(),'side');
    await ready();await shot('square');
    for(const [width,height] of [[1140,780],[913,648],[768,560],[642,760],[420,790]]){
      await resize(width,height);await noOverflow();
      if(width===768)await shot('compact');
    }
    await resize(1370,880);
    await apply();
    const done=await get();
    assert.equal(done.title,old.title);
    assert.equal(done.wide.title,title);
    assert.equal(done.square.title,title.replace('如何','\n如何'));
    assert.equal(done.square.top,39);assert.equal(done.square.weight,400);
    assert.notEqual(done.revision,old.revision);
    const proof=await page.evaluate(async()=>{
      const stored=await library.read(draft.id);
      const cover=await prepareCover(stored);
      const handoff=papersailCore.portableArticle(stored,'handoff');
      const copy=readProject(JSON.stringify({format:papersailCore.projectFormat,article:handoff}));
      const {wide,square}=copy.covers;
      const dimensions=await Promise.all([wide,square].map(async c=>{
        const img=new Image();img.src=c.dataUrl;await img.decode();return [img.naturalWidth,img.naturalHeight];
      }));
      return {designs:[wide.design,square.design],dimensions,duplicate:wide.asset===square.asset,
        retained:copy.assets[wide.asset].dataUrl===draft.assets[wide.asset].dataUrl&&copy.assets[wide.asset].name==='isle-1-2.png',
        data:[cover.mode,cover.width,cover.height]};
    });
    assert.deepEqual(proof,{designs:[done.wide,done.square],dimensions:[[1880,800],[800,800]],
      duplicate:true,retained:true,data:['dual',2680,800]});
    await click('#undo');assert.equal((await get()).wide,undefined);
    await click('#redo');assert.deepEqual((await get()).wide,done.wide);
    await page.evaluate(async()=>{await save();await openDraft(draft,{stored:true})});
    await click('[data-pane=covers]');await click('.slot.square [data-cover=crop]');
    await ready();
    assert.equal(await page.locator('[data-preview=square]').isVisible(),true);
    assert.equal(await field('title').inputValue(),done.square.title);
    await click('[data-apply=wide]');await click('#cdOriginal');
    await apply();
    const revised=await get();
    assert.equal(revised.square.title,old.title);assert.deepEqual(revised.wide,done.wide);
    // Delayed edit aborts a stale cover render. No silent replacement.
    await open();await ready();
    await page.evaluate(()=>mutate(()=>{draft.digest='并发修改'}));
    await click('#cdSave');
    await page.locator('.cd-note.cd-error').waitFor();
    await dismiss();
    assert.equal(await page.evaluate(()=>draft.digest),'并发修改');
    // A clean draft, without images, can start from an original title.
    await page.evaluate(async()=>{await openDraft(createDraft())});
    await open();
    assert.ok(await page.locator('#cdSave').isDisabled());
    await field('title').fill('夜晚没有边界');
    await preset('night');await ready();await shot('night');
    await apply();
    assert.ok(await page.evaluate(async()=>Boolean((await library.read(draft.id)).covers.wide.design)));
    assert.equal((await get()).wide.photo,false);
    await open();
    await click('[data-tab=templates]');await click('#cdStyleBoth');await click('[data-preset=flora]');
    await apply();assert.equal((await get()).wide.key,'flora');assert.equal((await get()).square.key,'night');
    assert.equal(await page.evaluate(()=>Object.keys(draft.assets).length),2);
    await open();
    // Wait for the initial paint before recording text from the next edit.
    await ready();
    // Check actual rendered glyph strings in each canvas, without reading private data.
    await page.evaluate(()=>{
      for(const el of document.querySelectorAll('#coverDesigner canvas[data-preview]')){
        const ctx=el.getContext('2d'),fill=ctx.fillText.bind(ctx);
        el.dataset.drawn='';
        ctx.fillText=(s,...args)=>{el.dataset.drawn+=s;fill(s,...args)};
      }
    });
    const original='AI 大模型与志愿者如何记录海岸潮汐 👩🏽‍🔬 2026 · CREATE-A-LONG-COLUMN-HEADING-THAT-REQUIRES-WRAPPING';
    await field('title').fill(original);await ready();
    const printed=await page.locator('#coverDesigner canvas[data-preview]').evaluateAll(arr=>arr.map(c=>c.dataset.drawn));
    assert.deepEqual(printed,[original,original]);
    await field('title').fill('第一行'+String.fromCharCode(10).repeat(90)+'末行');
    await page.locator('#coverDesigner .cd-note.cd-error').waitFor();
    assert.ok(await page.locator('#cdSave').isDisabled());
    await dismiss();
    assert.deepEqual(errors,[]);
    console.log('Cover designer: both dimensions, handoff, crop source, undo, single-target revision, conflict and new draft passed.');
  }catch(err){
    await shot('failure');
    console.error('Page errors:',errors,'Feedback:',await page.locator('.cd-note').allTextContents());
    throw err;
  }finally{await browser.close();if(profile)fs.rmSync(profile,{recursive:true,force:true,maxRetries:5})}
}
run().catch(err=>{console.error(err);process.exitCode=1});
