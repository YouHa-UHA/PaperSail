// Offline: user actions only. No real account or user library.
'use strict';
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {readFileSync,mkdirSync}=require('node:fs');
const {chromium}=require('playwright');
async function test(){
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1380,height:896}});
    const errors=[],dir=process.env.PAPERSAIL_QA_DIR;
    if(dir)mkdirSync(dir,{recursive:true});
    const shot=async name=>{if(dir)await page.screenshot({path:join(dir,name+'.png'),scale:'css',animations:'disabled'});};
    page.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
    page.setDefaultTimeout(6000);
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    const click=s=>page.locator(s).first().click(),wait=s=>page.waitForSelector(s);
    const idle=()=>wait('#vaultImport:enabled');
    const photo=i=>resolve(__dirname,'../extension/union/isle-'+i+'-1-preview.jpg');
    const photos=[1,2,3,4,5,6].map(photo);
    await wait('#trySample');await click('#collectionShelf');await idle();
    await page.setInputFiles('#vaultFiles',[...photos,photo(2)]);await wait('#vaultGrid button:nth-child(6)');await idle();
    assert.match(await page.innerText('#vaultMessage'),/新增 6 张 · 重复 1 张/);
    await click('#vaultGrid button');await click('#vaultGrid button:nth-child(2)');
    await click('#vaultTag');await page.fill('#vaultCategory','海岸线');await click('#vaultConfirm');await idle();
    await page.selectOption('#vaultFilter','海岸线');assert.equal(await page.locator('#vaultGrid button').count(),2);
    await page.fill('#vaultQuery','没拍过');await wait('.vault-blank');
    await click('#vaultClose');await page.reload();await wait('#trySample');await click('#trySample');await wait('#headline');
    const original=await page.evaluate(()=>draft.id);
    for(const width of [1380,1161,1100,1081,980,425,320]){
      await page.setViewportSize({width,height:760});
      const issues=await page.evaluate(()=>{
        const tools=document.querySelector('.tools');
        return [...tools.querySelectorAll('button,select')].filter(el=>{
          const r=el.getBoundingClientRect();if(!r.width)return false;
          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return !el.contains(hit)||r.right>tools.getBoundingClientRect().right+1||r.left<tools.getBoundingClientRect().left-1;
        }).map(el=>el.id);
      });
      assert.deepEqual(issues,[],width+'px: '+issues);
    }
    await page.setViewportSize({width:1380,height:896});
    await click('#outline .entry.h2');
    await click('#psHeadingBrush');await page.hover('[data-heading-style=bookends]');
    await page.waitForFunction(()=>getComputedStyle(part(selected).querySelector('.edit')).backgroundImage.includes('linear-gradient'));
    assert.equal(await page.evaluate(()=>current().decoration?.rule||null),null);
    await page.mouse.move(1,1);
    await page.waitForFunction(()=>getComputedStyle(part(selected).querySelector('.edit')).backgroundImage==='none');
    await click('[data-heading-style=bookends]');
    assert.equal(await page.evaluate(()=>current().decoration.rule),'bookends');
    await click('#keepRecipe');await page.fill('#recipeName','双线题头');await click('#addRecipe');await wait('#contextStyle select');
    await click('#psSpread');await click('#psRespect');await page.waitForFunction(()=>draft.style.classes.h2.rule==='bookends');
    await shot('11-标题设计');await click('#undo');
    await click('[data-pane=gallery]');await click('#gallery [data-keep]');await wait('#toast:not([hidden])');
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('素材库'));
    await page.evaluate(async()=>{await openDraft(createDraft({title:'岛屿手记',blocks:[block('h2','沿着潮线'),block('p','绕过防波堤，看一艘小船进港。')]}));});
    assert.notEqual(await page.evaluate(()=>draft.id),original);
    await click('#outline .entry.h2');await page.selectOption('#contextStyle select','0');
    assert.equal(await page.evaluate(()=>current().decoration.rule),'bookends');
    await click('#outline .entry.p');await click('[data-pane=gallery]');await click('#fromVault');await idle();
    await page.fill('#vaultQuery','isle-');
    assert.equal(await page.locator('#vaultGrid button').count(),6);
    for(const i of [3,2,1,4,5,6])await click('#vaultGrid button:nth-child('+i+')');
    const order=await page.locator('#vaultGrid button').evaluateAll(nodes=>nodes.sort((a,b)=>+a.querySelector('b').textContent-+b.querySelector('b').textContent).map(n=>n.title));
    await shot('12-跨稿素材库');await click('#vaultInsert');await click('[data-pane=outline]');await wait('#outline .entry.image');
    const copies=()=>page.evaluate(()=>draft.blocks.filter(b=>b.type==='image').map(b=>draft.assets[b.asset].dataUrl.split(',')[1]));
    const bytes=order.map(name=>readFileSync(resolve(__dirname,'../extension/union',name)).toString('base64'));
    assert.deepEqual(await copies(),bytes);
    await click('#selectBlocks');
    await click('#outline .entry.image');await click('#outline .entry.image:last-child');
    assert.equal(await page.evaluate(()=>paperStudio.selection().blockIds.length),6);
    await page.waitForTimeout(3200);await shot('13-多选图片');
    await click('#quickChoices [data-suggest=grid]');
    await wait('#psStaticModes [data-mode=grid][aria-pressed=true]');
    await page.keyboard.press('Escape');
    await click('#rangeApply');await wait('#modal[open]');await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>paperSelection.ids()),null);
    await click('[data-pane=gallery]');await click('#fromVault');await idle();
    await page.fill('#vaultQuery','isle-');await click('#vaultGrid button');await click('#vaultDelete');await click('#vaultConfirm');await idle();
    assert.equal(await page.locator('#vaultGrid button').count(),5);await click('#vaultClose');
    assert.deepEqual(await copies(),bytes);
    await page.evaluate(async()=>{await save();if(dirty)throw Error('not saved');});
    await page.reload();await wait('#collectionShelf');await click('#collectionShelf');await idle();
    assert.equal(await page.locator('#vaultGrid button').count(),6);await click('#vaultClose');
    assert.deepEqual(errors,[]); console.log('PASS atelier: 7 toolbar sizes, style reuse, deduplication, categories, ordered copies, multi-selection, independent deletion and restart.');
  }finally{await browser.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});
