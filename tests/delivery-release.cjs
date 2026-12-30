// Only the local renderer is loaded. No account or WeChat page is used.
'use strict';
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
async function run(){
 const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1280,height:840}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
  await p.waitForSelector('#trySample');
  const article='# 周末夜读会\n摘要：纸船\n正文\n![灯塔](local.jpg)\n上半![私有图片](./sample2.jpg)下半';
  await p.click('#shelfPaste');await p.fill('#manuscript',article);await p.click('#createText');await p.waitForSelector('#headline');
  const result=await p.evaluate(async()=>{
    await save();
    window.papersail={onAgent:async fn=>{window.exerciseTool=fn;}};startAgent();
    const params={id:draft.id};
    const get=await window.exerciseTool({tool:'get_article',params,connected:true,fingerprint:'probe'});
    const validation=await window.exerciseTool({tool:'validate_article',params,connected:true,fingerprint:'report'});
    return {get,validation,doc:renderArticle(draft),source:(await library.read(draft.id)).blocks.map(b=>b.text)};
  });
  assert.equal(result.get.pendingImages.length,2);
  assert.equal(result.validation.valid,false);
  assert.doesNotMatch(JSON.stringify(result.get.blocks),/【配图|灯塔|私有图片|sample2/);
  assert.match(result.doc,/上半下半/);assert.doesNotMatch(result.doc,/【配图|灯塔|私有图片/);
  assert.equal(result.source.filter(t=>t.includes('【配图')).length,2);
  await p.click('#preview');await p.waitForSelector('#proofSheet');assert.doesNotMatch(await p.innerText('#proofSheet'),/【配图/);await p.click('#close');
  await assert.rejects(p.evaluate(()=>transferData(papersailCore.bodyOnly(draft))),/配图占位/);
  await p.click('#send');await p.waitForSelector('#findMedia');await p.keyboard.press('Escape');
  await p.click('#moreDesk');await p.click('#export');await p.click('#html');await p.waitForSelector('#omitMedia');
  await p.click('#omitMedia');
  const delivery=await p.evaluate(()=>transferData(papersailCore.bodyOnly(draft)));
  assert.match(delivery.html,/上半下半/);assert.doesNotMatch(delivery.html,/【配图/);
  await p.click('#undo');assert.equal(await p.evaluate(()=>unresolvedMedia(draft).length),2);
  // Unfilled card fields have no fallback text on any output surface.
  const card=await p.evaluate(async()=>{
    const item=papersailLayouts.make({preset:'event',values:{time:'周日 15:30',place:'',title:'借阅'}});await openDraft(createDraft({title:'日期卡',blocks:[item]}));await save();
    return [renderArticle(draft),transferData(draft).html,(await window.exerciseTool({tool:'get_article',params:{id:draft.id},connected:true,fingerprint:'probe2'})).blocks[0].html];
  });
  for(const html of card){assert.match(html,/15:30/);assert.doesNotMatch(html,/请填写|海边书房|填写地点|>地点</)}
  assert.deepEqual(errors,[]);
  console.log('PASS editable media slots survive, missing images blocked in transfer, clean preview, AI metadata, remove/undo, card outputs');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
