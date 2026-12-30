// Offline desktop-renderer regression. Use real browser selection and the public
// ProseMirror bookmark API; assertions inspect draft data, undo and transfer.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
(async()=>{
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  const dir=join(__dirname,'../extension');
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1390,height:870}});
    page.setDefaultTimeout(4000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const click=sel=>page.locator(sel).first().click();
    const key=k=>page.keyboard.press(k);
    const action=cmd=>click('[data-writing-action="'+cmd+'"]');
    const toolbar=page.locator('#writingContext');
    const contents=()=>page.evaluate(()=>draft.blocks);
    const ctx=()=>page.evaluate(()=>papersailWriting.context());
    const shot=async name=>process.env.PAPERSAIL_QA_DIR &&
      page.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,name+'.png'),animations:'disabled'});
    const range=(anchor,head)=>page.evaluate(([anchor,head])=>{
      papersailWriting.restore({id:draft.id,selection:{type:'text',anchor,head}},true)
    },[anchor,head]);
    await page.goto(pathToFileURL(join(dir,'index.html')).href);
    await page.waitForSelector('#libraryNew');
    assert.equal(await page.evaluate(()=>typeof window.paperContextWriting?.openSlash),'function');
    await page.evaluate(async()=>{
      const doc=createDraft({title:'下班以后',blocks:[block('p','甲在海边看见一盏灯。'),block('p','乙在窗边。'),block('p','丙在车上。')]});
      doc.blocks[0].decoration={color:'#365848',size:16};
      await openDraft(doc);
    });
    const before=await contents();
    await range(3,7);
    await toolbar.waitFor({state:'visible'});
    const selected=await ctx();
    assert.equal(selected.text,'海边看见');
    assert.equal(selected.fromOffset,2);
    assert.equal(selected.toOffset,6);
    assert.deepEqual(selected.blockIds,[before[0].id]);
    await action('bold');
    const styled=await contents();
    assert.equal(styled[0].text,'甲在**海边看见**一盏灯。');
    await shot('选中文本');
    await page.locator('[data-writing-action=quote]').hover();
    await page.waitForSelector('#writingSample');
    assert.equal(await page.locator('#writingSample .ws-example strong').textContent(),'海边看见');
    assert.deepEqual(await contents(),styled);
    await shot('引文预览');
    await action('quote');
    const pieces=await contents();
    assert.deepEqual(pieces.map(b=>[b.type,b.text]),[['p','甲在'],['quote','**海边看见**'],['p','一盏灯。'],['p','乙在窗边。'],['p','丙在车上。']]);
    assert.equal(pieces[0].id,before[0].id);
    assert.equal(new Set(pieces.map(b=>b.id)).size,pieces.length);
    assert.deepEqual(pieces.slice(-2),before.slice(-2));
    assert.deepEqual(pieces.slice(0,3).map(b=>b.decoration),Array(3).fill(before[0].decoration));
    assert.equal((await ctx()).text,selected.text);
    assert.equal(await page.evaluate(()=>renderArticle(draft,'transfer').includes('<strong>海边看见</strong>')),true);
    await click('#undo');
    assert.deepEqual(await contents(),styled);
    assert.equal((await ctx()).text,selected.text);
    await click('#undo');
    assert.deepEqual(await contents(),before);
    // Real backwards selection across three paragraphs.
    await page.evaluate(()=>{
      const texts=Array.from($('article').querySelectorAll('.edit'),p=>p.firstChild);
      $('article').focus();
      getSelection().setBaseAndExtent(texts[2],4,texts[0],1);
    });
    await page.waitForFunction(()=>papersailWriting.context().blockIds.length===3);
    assert.equal((await ctx()).textOnly,true);
    await page.locator('[data-writing-action=number]').hover();
    await page.waitForSelector('#writingSample');
    assert.match(await page.locator('#writingSample .ws-example').textContent(),/3、 丙在车上。/);
    assert.deepEqual(await contents(),before);
    await action('number');
    assert.deepEqual((await contents()).map(b=>b.text),before.map((b,i)=>(i+1)+'、 '+b.text));
    assert.equal(await page.evaluate(()=>Array.from($('article').querySelectorAll('.edit')).every(p=>p.style.textIndent==='0px')),true);
    await action('bullet');
    assert.deepEqual((await contents()).map(b=>b.text),before.map(b=>'• '+b.text));
    await action('bullet');
    assert.deepEqual(await contents(),before);
    await action('h3');
    assert.deepEqual((await contents()).map(b=>b.type),['h3','h3','h3']);
    await click('#undo');
    assert.deepEqual(await contents(),before);
    await key('Escape');
    await toolbar.waitFor({state:'hidden'});
    // The editor can still be waiting on requestAnimationFrame when Escape
    // arrives immediately after a selection is restored, e.g. on Undo.
    const dismissed=await page.evaluate(()=>{
      const article=document.getElementById('article');
      const mark=papersailWriting.bookmark();
      article.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
      article.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
      papersailWriting.restore(mark,true);
      const escape=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
      article.dispatchEvent(escape);
      return escape.defaultPrevented;
    });
    assert.equal(dismissed,true);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await toolbar.isVisible(),false);
    assert.deepEqual(await contents(),before);
    await page.evaluate(()=>papersailWriting.focus(draft.blocks.at(-1).id,99));
    await key('Enter');
    await key('/');
    await page.waitForSelector('#writingSlash');
    await shot('插入菜单');
    await page.fill('#writingSlash input','编号');
    await key('Enter');
    await page.keyboard.insertText('天亮');
    await key('Enter');
    await page.keyboard.insertText('入夜');
    await key('Enter');
    assert.deepEqual((await contents()).slice(-3).map(b=>b.text),['1、 天亮','2、 入夜','3、 ']);
    await page.evaluate(()=>papersailWriting.focus(draft.blocks.at(-3).id,99));
    await key('Enter');
    assert.deepEqual((await contents()).slice(-4).map(b=>b.text),['1、 天亮','2、 ','3、 入夜','4、 ']);
    await key('Backspace');
    assert.equal((await contents()).at(-3).text,'');
    await click('#undo');
    await click('#undo');
    await page.evaluate(()=>papersailWriting.focus(draft.blocks.at(-1).id,99));
    await key('Enter');
    assert.equal((await contents()).at(-1).text,'');
    await key('/');
    await key('Escape');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'article');
    await key('/');
    await key('/');
    assert.equal((await contents()).at(-1).text,'/');
    await key('Enter');
    await key('/');
    await page.fill('#writingSlash input','无匹配');
    assert.equal(await page.locator('#slashChoices button').count(),0);
    await page.fill('#writingSlash input','标题');
    await key('ArrowDown');
    await key('Enter');
    await page.keyboard.insertText('小标题');
    assert.deepEqual((await contents()).slice(-1).map(({type,text})=>[type,text]),[['h3','小标题']]);
    await key('Enter');
    await page.evaluate(()=>{
      const ev=new KeyboardEvent('keydown',{key:'/',isComposing:true,bubbles:true});
      $('article').dispatchEvent(ev)
    });
    assert.equal(await page.locator('#writingSlash').count(),0);
    const cdp=await page.context().newCDPSession(page);
    for (const text of ['wan','晚','晚风']) await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    await cdp.send('Input.insertText',{text:'晚风'});
    await page.waitForFunction(()=>draft.blocks.at(-1).text==='晚风');
    await cdp.detach();
    const id=await page.evaluate(async()=>{await save();return draft.id});
    const saved=await contents();
    await page.reload();
    await click('[data-open="'+id+'"]');
    await page.waitForSelector('#article .edit');
    assert.deepEqual(await contents(),saved);
    // Caption, image and HTML cards should never be split into a pull quote.
    const fixture=await page.evaluate(async()=>{
      const doc=createDraft(window.sampleArticle);
      await openDraft(doc);
      return draft.blocks;
    });
    await page.evaluate(()=>papersailWriting.focus(draft.blocks[0].id));
    assert.equal((await ctx()).textOnly,false);
    await page.evaluate(()=>papersailWriting.transformSelection('quote'));
    assert.deepEqual(await contents(),fixture);
    await page.evaluate(()=>papersailWriting.focus(draft.blocks[1].id,2));
    await key('Shift+ArrowRight');
    await toolbar.waitFor({state:'visible'});
    for (const width of [920,1280]) {
      await page.setViewportSize({width,height:660});
      await page.waitForFunction(()=>{const el=$('writingContext'),r=el.getBoundingClientRect();return !el.hidden&&r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight});
    }
    await click('#drafts');
    await toolbar.waitFor({state:'hidden'});
    assert.equal(await ctx(),null);
    assert.deepEqual(errors,[]);
    console.log('PASS 2.0 selection, partial quote, rich metadata, backwards multi-block lists, / search, IME, save/reopen and card safety');
  } finally { await browser.close() }
})().catch(error=>{console.error(error.stack);process.exitCode=1});
