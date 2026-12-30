// Verify transformations in a local, offline browser with a new IndexedDB.
'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
(async()=>{
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const p=await browser.newPage({offline:true,viewport:{width:1370,height:860}});
    p.setDefaultTimeout(5000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const click=sel=>p.locator(sel).first().click();
    const key=key=>p.keyboard.press(key);
    const read=()=>p.evaluate(()=>draft.blocks);
    const shot=async name=>process.env.PAPERSAIL_QA_DIR &&
      p.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,name+'.png'),animations:'disabled'});
    const arranged=kind=>p.locator('[data-arrange="'+kind+'"]');
    const change=()=>p.evaluate(()=>window.paperTransform.open());
    const textRange=async()=>{
      await p.evaluate(()=>{
        const edits=Array.from($('article').querySelectorAll('.edit'));
        const first=edits[0].firstChild,last=edits[2].firstChild;
        $('article').focus();
        getSelection().setBaseAndExtent(first,0,last,last.length);
      });
      await p.waitForFunction(()=>papersailWriting.context()?.blockIds.length===3);
      await click('#writingArrange');
    };
    const compareSize=async()=>{
      const size=await p.evaluate(()=>{
        const m=$('modal');
        return m.scrollWidth<=m.clientWidth&&$('dialogBody').scrollWidth<=$('dialogBody').clientWidth&&
          $('tfApply').getBoundingClientRect().bottom<=innerHeight;
      });
      assert.equal(size,true);
    };
    await p.goto(pathToFileURL(join(__dirname,'../extension/index.html')).href);
    await p.waitForSelector('#libraryNew');
    await p.evaluate(async()=>{
      const one=block('p','18:30｜隔着窗户听码头');
      one.custom={size:16,gap:12};
      one.rich={source:one.text,runs:[{text:one.text,marks:['underline']}]};
      const two=block('p','18:50｜给一段浪声画谱');
      two.decoration={color:'#184e47'};
      const doc=createDraft({title:'听见海岸',blocks:[one,two,block('p','19:10｜交换声音地图'),block('p','落款')]});
      await openDraft(doc);
    });
    const before=await read();
    await textRange();
    assert.equal(await p.inputValue('#tfStart'),'0');
    assert.equal(await p.inputValue('#tfEnd'),'2');
    assert.equal(await p.locator('#tfTrial table').count(),3);
    assert.equal(await p.locator('#tfTrial u').count(),1);
    await compareSize();
    await shot('时间轴对照');
    await arranged('chapters').click();
    assert.equal(await p.locator('#tfTrial table td').first().textContent(),'01');
    await arranged('cards').click();
    assert.equal(await p.locator('#tfTrial section').count(),3);
    assert.deepEqual(await read(),before);
    await click('#tfCancel');
    assert.deepEqual(await read(),before);
    await textRange();
    await arranged('chapters').click();
    await click('#tfApply');
    const chapters=await read();
    assert.deepEqual(chapters.map(({arrangement,...b})=>b),before);
    assert.equal(chapters[0].arrangement.kind,'chapters');
    assert.equal(chapters[0].arrangement.group,chapters[2].arrangement.group);
    assert.equal(chapters[3].arrangement,undefined);
    const packaging=await p.evaluate(()=>{
      const again=readProject(JSON.stringify({format:papersailCore.projectFormat,article:draft}));
      return [renderArticle(again,'transfer'),again.blocks];
    });
    assert.deepEqual(packaging[1],JSON.parse(JSON.stringify(chapters)));
    assert.match(packaging[0],/>01<\/td>/);
    assert.match(packaging[0],/>03<\/td>/);
    assert.doesNotMatch(packaging[0],/contenteditable|writingContext|tfTrial/);
    await click('#undo');
    assert.deepEqual(await read(),before);
    await click('#redo');
    assert.deepEqual(await read(),chapters);
    await p.evaluate(()=>papersailWriting.focus(draft.blocks[1].id,5));
    await key('Enter');
    assert.deepEqual(await p.locator('#article table td:first-child').allTextContents(),['01','02','03','04']);
    assert.equal((await read())[2].arrangement.group,chapters[0].arrangement.group);
    await click('#undo');
    assert.deepEqual(await read(),chapters);
    await p.evaluate(()=>papersailWriting.focus(draft.blocks[1].id));
    await click('[data-pane=insertPane]');await click('#keepComponent');
    assert.equal(await p.inputValue('#psPartLength'),'3');
    await p.fill('#psPartName','三章');
    await click('#psSavePart');
    const recipe=await p.evaluate(()=>paperParts.list()[0]);
    assert.equal(recipe.slots.length,3);
    assert.doesNotMatch(JSON.stringify(recipe),/码头|18:50|手记|声音|asset|data:image/);
    assert.equal(JSON.stringify(recipe).includes(chapters[1].arrangement.group),false);
    assert.deepEqual(recipe.slots.map(slot=>slot.arrangement),Array(3).fill({kind:'chapters',group:1}));
    await click('[data-use-part="0"]');
    for (let i=0;i<3;i++) await p.fill('#psSlot-'+i+'-text','第 '+(i+1)+' 期');
    await click('#psInsertPart');
    assert.deepEqual((await read()).slice(0,3),chapters.slice(0,3));
    const added=(await read()).slice(3,6);
    assert.deepEqual(added.map(b=>b.text),['第 1 期','第 2 期','第 3 期']);
    assert.notEqual(added[0].arrangement.group,chapters[0].arrangement.group);
    assert.equal(added[0].arrangement.group,added[2].arrangement.group);
    await click('#undo');
    assert.deepEqual(await read(),chapters);
    const mid=p.locator('#article .edit').nth(1);
    await mid.fill('18:55｜给海浪写首诗');
    await change();
    assert.equal(await p.inputValue('#tfStart'),'0');
    assert.equal(await p.inputValue('#tfEnd'),'2');
    await click('#tfRemove');
    assert.deepEqual(await read(),before.map((b,i)=>i===1?{...b,text:'18:55｜给海浪写首诗'}:b));
    // A newer revision while the dialog is open cannot be overwritten.
    await change();
    await p.evaluate(()=>{draft.title='新稿';changed()});
    await click('#tfApply');
    assert.equal(await p.evaluate(()=>draft.title),'新稿');
    assert.equal((await read()).some(b=>b.arrangement),false);
    // The text and image are kept as independent, editable native blocks.
    await p.evaluate(async()=>{
      const sample=createDraft(window.sampleArticle);
      const photo={...sample.blocks[0],asset:'portrait',text:'风屿岛自然笔记社'};
      sample.assets.source=sample.assets[photo.asset];
      photo.frame='square';photo.originalAsset='source';
      const name=block('p','**小屿老师**');
      const bio=block('p','在岛上记录了四年的声音。');
      sample.blocks=[photo,name,bio];
      await openDraft(sample);
      papersailWriting.focus(photo.id);
    });
    const portrait=await read();
    await click('[data-pane=insertPane]');
    await click('#transformSelection');
    assert.equal(await arranged('portrait').getAttribute('aria-pressed'),'true');
    await p.selectOption('#tfEnd','2');
    assert.equal(await p.locator('#tfTrial img').count(),1);
    assert.equal(await p.locator('#tfTrial strong').textContent(),'小屿老师');
    await p.waitForSelector('#toast',{state:'hidden'});
    await shot('人物名片');
    await p.setViewportSize({width:915,height:625});
    await compareSize();
    await arranged('story').click();
    await click('#tfApply');
    const after=await read();
    assert.deepEqual(after.map(({arrangement,...b})=>b),portrait);
    assert.equal(after[0].arrangement.kind,'story');
    const filled=await p.evaluate(()=>{
      const slots=paperParts.sampleGroup(draft.blocks);
      const ids=[['new-asset'],[],[]], fields=[{text:'这期的图注'},{text:'新主讲人'},{text:'新介绍'}];
      const a=paperParts.materializeGroup(slots,fields,ids),b=paperParts.materializeGroup(slots,fields,ids);
      return {slots,a,b};
    });
    assert.doesNotMatch(JSON.stringify(filled.slots),/小屿|source|asset|frame|四年|data:image/);
    assert.equal(filled.a[0].asset,'new-asset');
    assert.equal(filled.a[0].arrangement.group,filled.a[2].arrangement.group);
    assert.notEqual(filled.a[0].arrangement.group,filled.b[0].arrangement.group);
    assert.equal(await p.locator('#article .edit').count(),3);
    assert.equal(await p.evaluate(()=>renderArticle(draft,'transfer').match(/<img /g)?.length),1);
    assert.equal(await p.evaluate(()=>draft.assets.source.dataUrl===draft.assets[draft.blocks[0].asset].dataUrl),true);
    await p.locator('#article .edit').last().fill('在岛上记录了五年的声音。');
    const id=await p.evaluate(async()=>{await save();return draft.id});
    await p.reload();
    await click('[data-open="'+id+'"]');
    await p.waitForSelector('#article .edit');
    assert.equal((await read())[2].arrangement.group,after[0].arrangement.group);
    await change();
    await click('#tfRemove');
    assert.equal((await read())[2].text,'在岛上记录了五年的声音。');
    assert.deepEqual((await read()).slice(0,2),portrait.slice(0,2));
    // Slash uses the preceding paragraphs. Unsupported material is explained
    // without deleting a block or silently making HTML into editable text.
    await p.evaluate(()=>papersailWriting.focus(draft.blocks.at(-1).id,1000));
    await key('Enter');
    await key('/');
    await p.fill('#writingSlash input','组合排版');
    await key('Enter');
    assert.equal(await p.inputValue('#tfStart'),'1');
    assert.equal(await p.inputValue('#tfEnd'),'2');
    await p.selectOption('#tfEnd','3');
    assert.equal(await p.locator('#tfApply').isDisabled(),true);
    assert.match(await p.textContent('#tfHint'),/空行/);
    await click('#tfCancel');
    const safe=await p.evaluate(()=>{
      const bad=createDraft({blocks:[block('p','无效的布局'),block('p','不可注入标签')]});
      const original=renderArticle(bad,'transfer');
      for(const b of bad.blocks)b.arrangement={kind:'chapters',group:'"><img onerror=alert(1)>'};
      return original===renderArticle(bad,'transfer');
    });
    assert.equal(safe,true);
    assert.deepEqual(errors,[]);
    console.log('PASS composition preview, timeline, chips, headings, editable portrait, grouped undo, revision guard, save/reopen and transfer');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
