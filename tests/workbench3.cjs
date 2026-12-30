// 3.0 end-to-end checks. No cloud, real drafts or AI credentials are used.
'use strict';
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {mkdirSync,readFileSync}=require('node:fs');
const {chromium}=require('playwright');

// A label alone doesn't prove the preview and its changed rows were swapped.
function comparisonShows(original){
  const paper=document.querySelector('#psReading');
  return document.querySelector('#psCurrentView')?.innerText===(original?'原稿':'试排中')&&
    document.querySelector('#psOriginal')?.getAttribute('aria-pressed')===String(original)&&
    paper?.getAttribute('aria-label')===(original?'原稿':document.querySelector('#psCompareTitle').textContent+'试排')&&
    !!paper.querySelector('[data-changed="1"]')===!original;
}

async function checkOriginal(page){
  const button=page.locator('#psOriginal');
  const check=async original=>assert.ok(await page.evaluate(comparisonShows,original),original?'expected original':'expected trial');
  await button.click();await check(true);
  await button.click();await check(false);
  // Exercise a real long press, without assuming when the renderer will run.
  await button.hover();await page.mouse.down();
  try{await page.waitForFunction(comparisonShows,true);}finally{await page.mouse.up();}
  await page.waitForFunction(comparisonShows,false);

  const now=Date.now();
  // Install slightly in the past so pauseAt jumps forward to the current time.
  await page.clock.install({time:now-5000});
  await page.clock.pauseAt(now);
  try{
    for(const input of [page.mouse,page.keyboard]){
      const key=input===page.keyboard?'Space':undefined;
      if(key)await button.focus();
      await input.down(key);
      try{
        await page.clock.runFor(239);await check(false);
        await page.clock.runFor(1);await check(true);
        await page.clock.runFor(240);await check(true);
      }finally{await input.up(key);}
      await check(false);
    }
    // Reproduce a release queued ahead of an overdue timer without sleeping
    // or blocking CI. The subsequent click is still a real browser event.
    await button.evaluate(el=>el.addEventListener('pointerdown',down=>{
      el.addEventListener('pointerup',up=>Object.defineProperty(up,'timeStamp',{value:down.timeStamp+240}),
        {capture:true,once:true});
    },{once:true}));
    await page.mouse.down();await page.mouse.up();
    await page.clock.runFor(240);await check(false);

    // Captured clicks target the button even on release outside its bounds.
    const {x,y,width,height}=await button.boundingBox();
    const inside=(offset=0)=>page.mouse.move(x+width/2+offset,y+height/2);
    const outside=()=>page.mouse.move(x+width+4,y+height/2);
    async function drag(ms,returnInside=false){
      await inside();await page.mouse.down();
      try{
        await page.clock.runFor(ms);await outside();
        if(ms===240)await check(true);
        if(returnInside)await inside();
      }finally{await page.mouse.up();}
    }
    for(const pinned of [false,true]){
      await drag(239);await check(pinned);
      await drag(239,true);await check(!pinned);
    }
    await drag(240);await check(false);

    // Revoke capture while it is still pending. Neither capture event has
    // to fire, and the timer must not activate a stranded preview.
    await inside();
    await button.evaluate(el=>el.addEventListener('pointerdown',ev=>el.releasePointerCapture(ev.pointerId),{once:true}));
    await page.mouse.down();
    try{await page.clock.runFor(240);await check(false);}finally{await page.mouse.up();}
    await check(false);

    // Restore immediately, even if pointerup arrives late or outside the button.
    for(const reason of ['pointercancel','blur','releaseWithoutMove','lostpointercapture']){
      await inside();
      const trace=await button.evaluateHandle((el,watchCapture)=>{
        const events={};
        el.addEventListener('pointerdown',ev=>{events.id=ev.pointerId;},{once:true});
        if(watchCapture){
          el.addEventListener('gotpointercapture',ev=>{events.got=ev.pointerId;},{once:true});
          el.addEventListener('lostpointercapture',ev=>{
            events.lost=ev.pointerId;
            events.restored=el.getAttribute('aria-pressed')==='false';
          },{once:true});
        }
        return events;
      },reason==='lostpointercapture');
      await page.mouse.down();
      try{
        await page.clock.runFor(240);await check(true);
        if(reason==='lostpointercapture'){
          // Force pending capture to take effect before testing actual loss.
          await inside(2);
          assert.ok(await trace.evaluate(t=>t.id!=null&&t.got===t.id),'expected gotpointercapture');
        }
        await button.evaluate((el,{reason,trace})=>{
          const pointerId=trace.id;
          if(reason==='pointercancel')el.dispatchEvent(new PointerEvent(reason,{pointerId}));
          else if(reason==='blur')window.dispatchEvent(new Event('blur'));
          else el.releasePointerCapture(pointerId);
        },{reason,trace});
        if(reason==='releaseWithoutMove'||reason==='lostpointercapture')await outside();
        if(reason==='lostpointercapture'){
          assert.ok(await trace.evaluate(t=>t.lost===t.id&&t.restored),'expected restoration on lostpointercapture');
        }
        await check(false);
      }finally{await page.mouse.up();await trace.dispose();}
      await check(false);
    }
    await button.focus();
    await page.keyboard.press('Space');await check(true);
    await page.keyboard.press('Enter');await check(false);
    await page.keyboard.down('Space');
    try{
      await page.clock.runFor(240);await check(true);
      await page.focus('#psReading');await check(false);
    }finally{await page.keyboard.up('Space');}
    await check(false);
  }finally{await page.clock.resume();}
}

async function test(){
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1440,height:1024}});
    const errors=[],dir=process.env.PAPERSAIL_QA_DIR;
    if(dir)mkdirSync(dir,{recursive:true});
    const shot=async name=>{if(dir)await page.screenshot({path:join(dir,name+'.png'),scale:'css',animations:'disabled'});};
    page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack);});
    page.setDefaultTimeout(4800);
    const click=s=>page.locator(s).first().click(),wait=s=>page.waitForSelector(s);
    const state=()=>page.evaluate(()=>({id:draft.id,style:draft.style,blocks:draft.blocks,past:past.length,title:draft.title}));
    const esc=()=>page.keyboard.press('Escape');
    const choose=i=>click('#psVariants [data-choice="'+i+'"] button');
    const y=selector=>page.locator(selector).evaluate(el=>el.getBoundingClientRect().top);
    const selected=()=>page.evaluate(()=>papersailWriting.bookmark());
    const field=k=>'#psInspector [data-paint='+k+']';
    const paint=async(k,v)=>{
      await page.fill(field(k),String(v));
      await page.press(field(k),'Enter');
    };
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await page.waitForFunction(()=>typeof openDraft==='function'&&window.paperStudio&&window.paperSelection&&shelf.visible());
    const file=readFileSync(resolve(__dirname,'../extension/union/isle-1-1-preview.jpg')).toString('base64');
    await page.evaluate(async file=>{
      const img=new Image();
      img.src='data:image/jpeg;base64,'+file;
      await img.decode();
      const asset={name:'海岸.jpg',width:img.naturalWidth,height:img.naturalHeight,dataUrl:img.src};
      const style={...defaults,face:'song',color:'#254d72'};
      const blocks=[
        {id:'photo0',type:'image',asset:'coast',text:'末班船开走时，码头才真正安静下来。'},
        {id:'intro',type:'p',text:'程晚把右耳的耳机递给我。先是有人把硬币投进铁盒的声音，再是船笛。'},
        {id:'main',type:'h2',text:'一条看不见的路'},
        {id:'quote',type:'quote',text:'他说，别睁眼，猜猜船开到了哪里。'},
        {id:'small',type:'h3',text:'沿途的三段风景'},
        ...Array.from({length:12},(_,i)=>[
          {id:'h'+i,type:'h2',text:'第 '+(i+1)+' 节  ·  渡口',...i===3&&{decoration:{size:29,accent:'#ae3f23'}}},
          {id:'txt'+i,type:'p',text:'天色一层一层暗下来。岸上的灯依次亮起，小船从防波堤外面缓缓地靠过来。'.repeat(4)},
          {id:'photo'+(i+1),type:'image',asset:'coast',text:'码头的灯。'}
        ]).flat()
      ];
      await openDraft(createDraft({title:'当船离开码头',style,blocks,assets:{coast:asset}}));
      await save();
    },file);
    await wait('#article .block');
    await click('#article [data-id=main] .edit');
    await wait('#psHeadingBrush');assert.equal(await page.isVisible('#psHeadingMenu'),false);
    const initial=await state(),mark=await selected();
    for(const width of [1440,1280,1150,980]){
      await page.setViewportSize({width,height:width===1440?1024:720});
      await page.waitForTimeout(90);
      await click('#psHeadingBrush');await wait('#psHeadingMenu');
      const box=await page.locator('#psHeadingMenu').boundingBox();
      const head=await page.locator('#article [data-id=main] .edit').boundingBox();
      assert.ok(box.x>=head.x+head.width&&box.x+box.width<=width&&box.y>=0,'floating menu at '+width);
      await page.hover('[data-heading-style=side]');
      await page.waitForFunction(()=>getComputedStyle(part('main').querySelector('.edit')).borderLeftWidth==='3px');
      assert.deepEqual(await state(),initial);
      assert.deepEqual(await page.locator('#psHeadingMenu').boundingBox(),box);
      await shot('heading-'+width);
      await esc();assert.deepEqual(await selected(),mark);
      assert.ok(!await page.isVisible('#psHeadingMenu'));
    }
    await page.setViewportSize({width:1440,height:1024});
    await page.waitForTimeout(110);await page.keyboard.press('Alt+F10');await wait('#psHeadingMenu');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal((await state()).blocks[2].decoration.rule,'side');
    await paint('size',23);
    assert.equal((await state()).blocks[2].decoration.size,23);
    await click('#psSpread');await wait('#psRespect');
    await shot('same-level');await click('#psRespect');
    const spread=await state();
    assert.equal(spread.blocks.find(b=>b.id==='h3').decoration.size,29);
    assert.equal(spread.style.classes.h2.size,23);
    assert.equal(spread.style.classes.h3,undefined);
    await click('#undo');assert.equal((await state()).blocks[2].decoration.size,23);
    await click('#article [data-id=intro] .edit');
    await page.evaluate(()=>papersailWriting.focus('intro',0));
    for(let i=0;i<3;i++)await page.keyboard.press('Shift+ArrowRight');
    // The inspector can already be visible for the first or second keypress.
    // Wait for its final selection before editing the field it just rebuilt.
    await page.waitForFunction(()=>papersailWriting.context()?.text==='程晚把'&&
      document.querySelector('#psInspector[data-kind=selection] small')?.textContent==='3 字');
    await paint('size',26);
    const changed=await state();
    assert.equal(changed.blocks[1].decoration,undefined);
    assert.equal(await page.locator('#article [data-id=intro] span').first().textContent(),'程晚把');
    assert.equal(await page.locator('#article [data-id=intro] span').first().evaluate(el=>getComputedStyle(el).fontSize),'26px');
    await shot('character');
    await click('#undo');
    await click('#article [data-id=intro] .edit');
    const box=()=>page.evaluate(()=>['main','h0','small','quote','photo0'].map(id=>part(id).innerHTML));
    const before=await box();
    await page.keyboard.press('ArrowRight');await wait('#psSpread');await paint('size',21);await click('#psSpread');await click('#psRespect');
    assert.deepEqual(await box(),before);
    await click('#undo');await click('#undo');
    await page.evaluate(()=>{papersailWriting.focus('h7',3);part('h7').scrollIntoView({block:'center'});});
    await page.waitForTimeout(100);
    const origin=await state(),originMark=await selected(),top=await y('#article [data-id=h7]');
    await click('#compareDesign');await wait('#psComparison');
    assert.equal(await page.isVisible('#article'),false);
    assert.equal(await page.locator('#psReading').count(),1);
    assert.equal(await page.locator('.ps-sample').count(),3);
    for(const text of await page.locator('.ps-sample').allTextContents()){
      assert.match(text,/第 8 节/);
      assert.match(text,/天色一层一层暗下来/);
    }
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.innerText('#psCompareTitle'),'人文志');
    await choose(1);
    assert.ok(Math.abs(await y('#psReading [data-line=h7]')-top)<2);
    await click('#psExceptions');await click('#psExceptions');
    const at=await y('#psReading [data-line=h3]');
    await choose(2);
    await page.waitForTimeout(150);
    assert.ok(Math.abs(await y('#psReading [data-line=h3]')-at)<2);
    await shot('trial');
    await checkOriginal(page);
    await esc();
    assert.deepEqual(await state(),origin);
    assert.deepEqual(await selected(),originMark);
    assert.ok(Math.abs(await y('#article [data-id=h7]')-top)<2);
    await click('[data-theme=essay]');await wait('#psComparison');
    await page.selectOption('#psScope','body');
    await click('#psApply');await wait('#article');
    assert.ok(Math.abs(await y('#article [data-id=h7]')-top)<2);
    assert.deepEqual(await box(),before);
    assert.equal((await state()).past,origin.past+1);
    assert.equal((await state()).style.classes.p.size,17);
    await click('#undo');assert.deepEqual(await state(),origin);
    // Borrowed headings have their own pigment. Both palette actions must
    // update them, while only the explicit opt-out removes a manual accent.
    const ink=selector=>page.locator(selector).evaluate(el=>getComputedStyle(el).color);
    await click('[data-theme=essay]');await page.selectOption('#psScope','headings');
    await click('#psApply');await wait('#article');
    const headings=await state();
    assert.equal(await ink('[data-id=h0].block h2'),'rgb(154, 77, 54)');
    await click('[data-color="#19785f"]');
    assert.equal(await ink('[data-id=h0].block h2'),'rgb(25, 120, 95)');
    assert.equal((await state()).blocks.find(b=>b.id==='h3').decoration.accent,'#ae3f23');
    await click('#undo');assert.deepEqual(await state(),headings);
    await click('[data-theme=event]');await page.selectOption('#psScope','palette');
    assert.equal(await ink('[data-line=h0] h2'),'rgb(17, 104, 89)');
    assert.equal(await ink('[data-line=small] h3'),'rgb(17, 104, 89)');
    const border=()=>page.locator('[data-line=h3] h2').evaluate(el=>getComputedStyle(el).borderTopColor);
    assert.equal(await page.isChecked('#psKeep'),true);
    assert.match(await border(),/174, 63, 35/);
    await page.uncheck('#psKeep');assert.match(await border(),/17, 104, 89/);
    await click('#psApply');await wait('#article');
    assert.equal(await ink('[data-id=h0].block h2'),'rgb(17, 104, 89)');
    assert.deepEqual((await state()).blocks.find(b=>b.id==='h3').decoration,{size:29});
    await click('#undo');assert.deepEqual(await state(),headings);
    await click('#undo');assert.deepEqual(await state(),origin);
    await click('#compareDesign');await choose(1);await page.selectOption('#psScope','headings');
    await page.uncheck('#psKeep');await click('#psApply');await wait('#article');
    assert.equal((await state()).blocks.find(b=>b.id==='h3').decoration,undefined);
    await click('#undo');assert.deepEqual(await state(),origin);
    await click('#compareDesign');await choose(1);
    await page.evaluate(async()=>{mutate(()=>{draft.blocks[1].text='协作者刚加的文字';});await save();});
    const external=await state();
    await click('#psApply');await wait('#article');assert.deepEqual(await state(),external);
    await click('#compareDesign');await choose(1);await click('#psApply');await wait('#article');
    await click('#undo');assert.deepEqual(await state(),external);
    await page.evaluate(async()=>{
      await save();
      await openDraft(createDraft({title:'下一篇稿件',blocks:[block('h2','新章节'),block('p','本篇的内容')]}));
      await save();
    });
    const fresh=await state();
    await click('#compareDesign');await click('#psBorrow');await wait('[data-borrow]');
    await click('[data-borrow]');await wait('#psLookKeep');
    assert.equal(await page.locator('#psReading').getByText('协作者刚加的文字').count(),0);
    await click('#psApply');await wait('#article');
    assert.deepEqual((await state()).blocks,fresh.blocks);
    assert.equal((await state()).style.face,'song');
    await page.evaluate(()=>{mutate(()=>{draft.blocks[0].decoration={color:'#aa1234'};});});
    await click('[data-theme=event]');await page.selectOption('#psScope','palette');
    assert.equal(await page.innerText('#psDifference'),'当前范围无变化');
    await page.uncheck('#psKeep');
    assert.equal(await page.innerText('#psDifference'),'查看 1 处变化');
    await esc();
    await click('#compareDesign');await click('#psMyLooks');
    const incoming={format:'papersail.style/1',name:'学术绿',style:{...initial.style,color:'#00aa99'}};
    await page.setInputFiles('#psLookPick',{name:'trial.style.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(incoming))});
    await wait('#psLookKeep');assert.equal(await page.evaluate(()=>localStorage.getItem('papersail.style.library.1')),null);
    await click('#psLookKeep');await click('#psLookSave');
    const saved=JSON.parse(await page.evaluate(()=>localStorage.getItem('papersail.style.library.1')));
    assert.deepEqual(saved,[incoming]);
    await click('#psBackToCompare');await esc();
    // Export via the actual button from a draft with private media and
    // manual exceptions, then feed the download to a second empty origin.
    await page.evaluate(async id=>{
      await openDraft({id},{stored:true});
      mutate(()=>{
        draft.style=papersailCore.design.mergeScheme(draft.style,papersailCore.design.schemes.letter.style,'body');
        draft.blocks.push(block('p','报名 https://example.invalid/private'));
        draft.assets.coast.name='/Users/private/Pictures/test.jpg';
        draft.covers.wide={asset:'coast'};
      });
      await save();
    },initial.id);
    const from=await state();
    await click('#compareDesign');await click('#psMyLooks');
    await page.fill('#psLookName','港口手记');await click('#psLookSave');
    const [fileExport]=await Promise.all([page.waitForEvent('download'),click('[data-export-look="0"]')]);
    assert.equal(fileExport.suggestedFilename(),'港口手记.style.json');
    const raw=readFileSync(await fileExport.path());
    const exported=JSON.parse(raw);
    assert.deepEqual(exported,{format:'papersail.style/1',name:'港口手记',style:from.style});
    assert.doesNotMatch(String(raw),/协作者|报名|船离开|海岸|example|\/Users|data:image|decoration|\.jpg/);
    await click('#psBackToCompare');await esc();
    assert.deepEqual(await state(),from);
    const other=await browser.newPage({offline:true,viewport:{width:980,height:650}});
    other.setDefaultTimeout(5200);other.on('pageerror',err=>errors.push(err.message));
    await other.goto(page.url());await other.waitForSelector('#trySample');
    const inventory=()=>other.evaluate(async()=>(await library.inventory()).rows.map(r=>r.id));
    const openFile=async(buffer=raw)=>{
      await other.click('#moreNew');
      const [picker]=await Promise.all([other.waitForEvent('filechooser'),other.click('#importStyle')]);
      await picker.setFiles({name:fileExport.suggestedFilename(),mimeType:'application/json',buffer});
    };
    await openFile(Buffer.from(JSON.stringify({...exported,format:'papersail.style/99'})));
    await other.waitForSelector('#toast:visible');assert.match(await other.innerText('#toast'),/第 1 版/);
    assert.deepEqual(await inventory(),[]);
    await openFile();await other.waitForSelector('#psLookKeep');
    assert.equal(await other.innerText('#psCompareTitle'),exported.name);
    assert.equal(await other.innerText('#psApply'),'换成我的文稿');
    assert.match(await other.innerText('#psReading'),/带路的人/);
    assert.equal(await other.evaluate(()=>localStorage.getItem('papersail.style.library.1')),null);
    assert.deepEqual(await inventory(),[]);
    assert.ok(await other.evaluate(()=>{
      const right=$('psComparison').getBoundingClientRect(),paper=$('psReading').getBoundingClientRect();
      return right.left>=paper.right&&right.right<=innerWidth&&$('psComparison').scrollWidth<=$('psComparison').clientWidth;
    }));
    if(dir)await other.screenshot({path:join(dir,'trial-import-980.png'),scale:'css',animations:'disabled'});
    await other.keyboard.press('Escape');await other.waitForSelector('#trySample');
    assert.deepEqual(await inventory(),[]);
    await openFile();await other.click('#psApply');await other.waitForSelector('#manuscript');
    assert.deepEqual(await inventory(),[]);
    await other.fill('#manuscript','# 另一座岛\n摘要：远航\n## 绕过海岬\n我写下第一行字。');
    await other.click('#insertText');
    const after=await other.evaluate(async()=>{
      await save();
      await openDraft({id:draft.id},{stored:true});
      return {style:draft.style,title:draft.title,digest:draft.digest,assets:draft.assets,covers:draft.covers,
        texts:draft.blocks.map(b=>b.text),size:getComputedStyle(document.querySelector('#article p.edit')).fontSize};
    });
    assert.deepEqual(after,{style:exported.style,title:'另一座岛',digest:'远航',assets:{},covers:{},
      texts:['绕过海岬','我写下第一行字。'],size:'17px'});
    assert.equal((await inventory()).length,1);
    await other.close();
    assert.deepEqual(errors,[]);
    console.log('PASS heading picker, inspector scope, passage samples, original preview holds and cancellation, protected palette, stale revision, exported file in a second empty library and new manuscript.');
  }finally{await browser.close();}
}
test().catch(err=>{console.error(err);process.exitCode=1;});
