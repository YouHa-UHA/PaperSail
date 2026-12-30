// Offline checks against real, sanitized editor blocks and the bundled design kit.
const {chromium}=require('playwright');
const fs=require('node:fs/promises'), {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
(async()=>{
  const dir=resolve(__dirname,'../skills/papersail-editor/assets');
  const files=(await fs.readdir(dir)).filter(n=>n.endsWith('.html')).sort();
  assert.equal(files.length,10);
  const samples=await Promise.all(files.map(f=>fs.readFile(join(dir,f),'utf8')));
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1360,height:910}});
    const errors=[];
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('unexpected http request');});
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await page.click('#trySample');
    await page.waitForSelector('#article img');
    const capture=async name=>{
      if (process.env.PAPERSAIL_QA_DIR) await page.screenshot({animations:'disabled',path:join(process.env.PAPERSAIL_QA_DIR,name+'.png')});
    };
    await page.click('#preview');
    assert.equal(await page.locator('#proofSheet').evaluate(el=>el.clientWidth),430);
    await page.click('[data-px="390"]');
    assert.equal(await page.locator('#proofSheet').evaluate(el=>el.clientWidth),390);
    await page.click('[data-px="320"]');
    assert.equal(await page.locator('#proofSheet').evaluate(el=>el.clientWidth),320);
    await capture('phone-narrow');
    for (const key of ['wide','square']) {
      await page.click('[data-view='+key+']');
      assert.equal(await page.locator('#proofImage img').evaluate(async img=>{await img.decode();return img.naturalWidth>0}),true);
      assert.equal(await page.isVisible('#proofSheet'),false);
    }
    await page.click('[data-view=body]');
    await page.click('[data-px="430"]');
    assert.equal(await page.locator('#proofSheet').evaluate(el=>el.clientWidth),430);
    await page.click('#close');
    const checks=await page.evaluate(samples=>{
      const blocks=samples.map(html=>parsePaperSailHtml(html,{},{whole:true}).blocks[0]);
      return papersailDesign.check(createDraft({blocks}));
    },samples);
    assert.deepEqual(checks.errors,[]);
    assert.deepEqual(checks.warnings,[]);
    const data=await page.evaluate(async()=>{
      const html='<section style="width:365px"><p style="font-size:10px;line-height:1">'+ '窄屏排版检查'.repeat(9) +'</p></section>';
      const bad=parsePaperSailHtml(html,{},{whole:true}).blocks[0];
      const doc=createDraft({blocks:[block('h2','题目'),bad,block('p','正文')],style:{...defaults,size:13,line:1.35,color:'#FDFDFD'}});
      await openDraft(doc);
      const before=JSON.stringify(draft);
      const result=papersailDesign.check(draft);
      return {id:bad.id,result,unchanged:before===JSON.stringify(draft)};
    });
    assert.ok(data.unchanged);
    for(const term of ['偏浅','正文行距','320 px','10 px','长段文字']) assert.ok(data.result.warnings.some(w=>w.includes(term)),term);
    await page.click('#preview');
    assert.equal(await page.locator('#proofTools').count(),1);
    assert.equal(await page.locator('[data-view=wide]').isDisabled(),true);
    assert.equal(await page.locator('#modal .proof-notes,#modal [data-jump],#modal [contenteditable],#dialogFoot button').count(),0);
    assert.equal(await page.locator('#modal button').count(),7);
    await capture('phone-readonly');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#proofTools',{state:'detached'});
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.version(),'10 sanitized examples, phone sizes, covers, narrow overflow, typography warnings, read-only preview and no mutations.');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
