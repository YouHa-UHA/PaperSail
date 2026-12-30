// Real renderer, temporary Playwright profile and no network or live service.
const assert=require('node:assert/strict');
const testViewport=require('../tools/test-viewport.cjs');
const {chromium,_electron:electron}=require('playwright');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {mkdir,mkdtemp,realpath,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
async function run(){
  const bundle=process.argv[2];
  const args=['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking'];
  let profile,browser,app,page;
  try {
    if(bundle){
      profile=await mkdtemp(resolve(await realpath(tmpdir()),'ps-shelf-'));
      const socket=resolve(profile,'agent','papersail.sock');
      const env={...process.env,HOME:profile,PAPERSAIL_SOCKET:socket};
      Object.assign(env,require('../tools/test-desktop.cjs').profile(profile));
      delete env.ELECTRON_RUN_AS_NODE;
      const executablePath=require('../tools/test-desktop.cjs').executable(resolve(bundle));
      app=await electron.launch({executablePath,env,args:[...args,'--user-data-dir='+profile]});
      page=await app.firstWindow();
      assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
      assert.equal(await app.evaluate(()=>process.env.PAPERSAIL_SOCKET),socket);
    } else {
      browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args});
      page=await browser.newPage({offline:true});
    }
    const resize=async(width,height)=>{
      if(app){
        await testViewport(app,page,width,height);
      } else await page.setViewportSize({width,height});
      await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
    };
    const errors=[];
    page.on('pageerror',error=>{console.error(error);errors.push(error.message);});
    page.on('request',req=>{if(/^https?:/i.test(req.url()))errors.push(req.url());});
    page.setDefaultTimeout(6500);
    const click=selector=>page.locator(selector).first().click();
    const wait=selector=>page.waitForSelector(selector);
    const gone=selector=>page.waitForSelector(selector,{state:'hidden'});
    const count=selector=>page.locator(selector).count();
    const saved=()=>page.evaluate(async()=>(await library.list()).length);
    const settle=async()=>page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#libraryPage img')].map(img=>img.decode()));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    });
    const shot=async name=>{
      if (!process.env.PAPERSAIL_SHELF_SHOTS) return;
      await settle();
      await mkdir(process.env.PAPERSAIL_SHELF_SHOTS,{recursive:true});
      await page.screenshot({path:resolve(process.env.PAPERSAIL_SHELF_SHOTS,name+'.png')});
    };
    const home=async()=>{await click('#drafts');await wait('#shelfPaste');await page.waitForFunction(()=>!switching);};
    const opened=async()=>{await wait('#headline');await page.waitForFunction(()=>!switching);};
    const query=async value=>{
      await page.fill('#findDraft',value);
      await page.waitForFunction(()=>$('shelfScroll').getAttribute('aria-busy')==='false');
    };
    if(!app)await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await resize(1280,838);
    await wait('#firstRun');
    if(app){await wait('#shelfWechat');await wait('#shelfConnect');}
    await shot('first');
    await click('#libraryNew');await opened();await home();
    await click('#shelfPaste');await wait('#manuscript');await page.keyboard.press('Escape');
    await click('#trySample');await opened();
    assert.equal(await saved(),0);
    assert.match(await page.innerText('#saveState'),/改动后/);
    await home();await wait('#firstRun');assert.equal(await saved(),0);

    // Running a complete tutorial without edits must not create a local draft.
    await resize(980,650);
    await click('#startTour');await wait('#guideStep');
    for (let i=0;i<6;i++) {
      await wait('#guideStep[data-index="'+i+'"]');
      await wait('#tourFocus');
      assert.equal(await page.evaluate(()=>{
        const target=$('tourFocus').getBoundingClientRect(),card=$('guideStep').getBoundingClientRect();
        return target.left>=0 && target.right<=innerWidth && card.bottom<=innerHeight &&
          (card.left>target.right || card.right<target.left || card.top>target.bottom || card.bottom<target.top);
      }),true,'the tutorial must not obscure its target');
      if(i===1){
        await click('#compareDesign');await wait('#psOriginal');await click('#psCancel');
        continue;
      }
      if(i===2){
        await click('[data-insert=date]');await wait('#applyLayout');
        await page.keyboard.press('Escape');await wait('#tourFocus');
      }
      await click('#tourNext');
    }
    for(let i=0;i<4;i++) await click('#sceneNext');
    await click('#tourDone');await wait('#firstRun');
    assert.equal(await saved(),0);
    await resize(1280,838);
    await click('#trySample');await opened();
    await page.locator('#headline').fill('海岸观察课');
    await home();await wait('#shelfResume img');
    const userId=await page.getAttribute('#shelfResume [data-row]','data-row');
    assert.ok(userId);
    assert.equal(await saved(),1);
    assert.equal(await count('#shelfItems [data-row]'),0);
    const key=await page.evaluate(async userId=>{
      const names=['最后一班船的声音','风从海上来','坐慢车去看海'];
      const intro=['末班船开走时，码头才真正安静下来。','傍晚，风车的影子落在海面上。','列车沿着海岸线向南开。'];
      const ids=[];
      for(const [i,name] of ['下班以后','岛屿手记','活动预告'].entries())await library.organize('addFolder','f'+i,name);
      await library.organize('move',userId,'f1');
      for(const [i,name] of names.entries()){
        const hero=papersailUnion.departments[i+1].photos[1];
        const doc=createDraft({title:name,digest:intro[i],assets:{wide:{name:'保密图名.png',dataUrl:hero.path}},
          covers:{wide:{asset:'wide'}},style:{...defaults,color:'#194651',classes:{h2:{rule:'framed'}}},
          blocks:[papersailLayouts.make({preset:'masthead',color:'#195753',values:{series:'海边散步',issue:'03',title:'上一期标题'}}),
            block('p',i===0?'一场微雨，吹过**山的那边**。':intro[i])]});
        doc.updated=Date.now()+1000000-i*3600000;
        await library.put(doc,{folderId:i===1?'f1':'f0'});
        ids.push(doc.id);
      }
      const privateDoc=createDraft({title:'仅含私密原图',assets:{secret:{...sampleArticle.assets.portrait}},
        blocks:[block('image','','secret'),block('p','手写的脚注')]});
      privateDoc.updated=Date.now()-5*86400000;
      await library.put(privateDoc);
      await shelf.refresh();
      return {ids,secret:privateDoc.id};
    },userId);
    await page.waitForFunction(()=>document.querySelectorAll('#shelfItems img').length===3);
    await shot('daily');
    await resize(980,660);
    await shot('narrow');
    assert.equal(await page.evaluate(()=>$('shelfScroll').scrollWidth<=$('shelfScroll').clientWidth),true);
    await resize(1280,838);
    const heroId=()=>page.getAttribute('#shelfResume [data-row]','data-row');
    const row=id=>'[data-row="'+id+'"]';
    const rowMenu=id=>click(row(id)+' .entry-more');
    const source=key.ids[0],first=row(source);
    assert.equal(await heroId(),userId);
    assert.equal(await count(row(userId)),1);
    assert.equal(await count(row(key.secret)+' img'),0);
    await click(first+' .entry-main');await opened();await home();
    assert.equal(await heroId(),userId);
    await click('#resumeToggle');await wait('#shelfResume .is-compact');await shot('compact');
    await page.reload();await wait('#shelfResume .is-compact');
    await click('#resumeToggle');await wait('#shelfResume img');
    await click('[data-view-id=f0]');await gone('#shelfResume');
    assert.equal(await count('#shelfItems [data-row]'),2);
    await click('[data-view-id=all]');await wait('#shelfResume');
    await click('#sortDrafts');await click('#sort-name');await gone('#shelfResume');
    await click('#sortDrafts');await click('#sort-newest');await wait('#shelfResume');

    const inspectKey=async(id,remove=false)=>page.evaluate(async({id,remove})=>{
      const db=await new Promise((resolve,reject)=>{
        const request=indexedDB.open('papersail-local',1);
        request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
      });
      try{
        return await new Promise((resolve,reject)=>{
          const tx=db.transaction('previous',remove?'readwrite':'readonly');
          const store=tx.objectStore('previous'),key=['papersail-search-v1',id];
          const req=remove?store.delete(key):store.get(key);
          tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);
        });
      } finally {db.close();}
    },{id,remove});
    await inspectKey(source,true);
    await page.evaluate(()=>{
      window.indexReads=[];
      const get=IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get=function(id){
        if (this.name==='drafts') window.indexReads.push(id);
        return get.call(this,id);
      };
    });
    await query('吹过山的那边');
    await gone('#shelfResume');assert.equal(await count('.shelf-entry'),1);await wait(first);
    const searchBody=await inspectKey(source);
    assert.match(searchBody.text,/吹过山的那边/);
    assert.doesNotMatch(searchBody.text,/保密图名|<section|data:image/);
    const reads=await page.evaluate(()=>indexReads.length);
    await query('山的那边');await query('山的那');await query('保密图名');
    assert.equal(await count('.shelf-entry'),0);
    assert.equal(await page.evaluate(()=>indexReads.length),reads);
    await query('');await wait('#shelfResume');
    await click('.shelf-header .shelf-settings');await click('#rebuildText');
    await wait('#rebuildText:enabled');assert.match(await page.innerText('#indexStatus'),/已重建 5/);
    await click('#dismiss');
    const old=await page.evaluate(id=>library.read(id),source);
    await rowMenu(source);await click('#borrowDesign');
    await wait('#includeSeries');assert.equal(await page.isChecked('#includeSeries'),false);
    await shot('masthead');await click('#includeSeries');await click('#commitShelf');await opened();
    const borrowed=await page.evaluate(()=>({title:draft.title,style:draft.style,covers:draft.covers,assets:draft.assets,blocks:draft.blocks}));
    assert.deepEqual(borrowed.style,old.style);
    assert.equal(borrowed.title,'');assert.deepEqual(borrowed.assets,{});assert.deepEqual(borrowed.covers,{});
    assert.equal(borrowed.blocks.length,2);
    assert.equal(borrowed.blocks[0].layout.values.series,'海边散步');
    assert.doesNotMatch(JSON.stringify(borrowed.blocks),/上一期标题|山的那边/);
    await home();assert.equal(await saved(),5);
    assert.deepEqual(await page.evaluate(id=>library.read(id),source),old);
    await click('#useDesign');await opened();
    assert.equal(await page.evaluate(()=>hasMaterial(draft)),false);
    await home();assert.equal(await saved(),5);
    await rowMenu(source);await click('#copyDraft');await wait('#commitShelf');
    assert.match(await page.innerText('#shelfForm'),/原文、图片/);
    await click('#commitShelf');await gone('#shelfForm');assert.equal(await saved(),6);
    assert.equal(await heroId(),userId);

    await click('#batchStart');await gone('#shelfResume');
    await click('#pickAll');assert.equal(await count('[data-picked=true]'),6);
    await click('#batchEnd');await wait('#shelfResume');assert.equal(await count(row(userId)),1);
    await click(row(key.secret)+' .entry-main');await opened();
    await page.locator('#headline').fill('原图不作封面');
    await home();await wait('#shelfResume');assert.equal(await heroId(),key.secret);
    await shot('without-cover');
    assert.equal(await count('#shelfResume img'),0);
    assert.match(await page.innerText('#shelfResume'),/手写的脚注/);
    await rowMenu(key.secret);await click('#trashDraft');await gone(row(key.secret));
    assert.equal(await heroId(),userId);
    await click('[data-view-id=trash]');await query('手写的脚注');await wait(row(key.secret));
    await rowMenu(key.secret);await click('#purgeDraft');await click('#commitShelf');await gone('#shelfForm');
    assert.equal(await inspectKey(key.secret),undefined);
    await click('[data-view-id=all]');await query('手写的脚注');assert.equal(await count('.shelf-entry'),0);
    await query('');
    await page.evaluate(async()=>{
      for(let n=0;n<36;n++){
        const doc=createDraft({title:'岛屿随记 · '+n,blocks:[block('p','第 '+n+' 页，海岸线的风。')]});
        await library.put(doc);
      }
      await shelf.refresh();
      $('shelfScroll').scrollTop=780;
    });
    await query('第 17 页');assert.equal(await count('.shelf-entry'),1);
    await query('');
    assert.equal(await page.evaluate(()=>$('shelfScroll').scrollTop),780);
    await click('[data-view-id=f0]');await click('[data-view-id=all]');
    assert.equal(await page.evaluate(()=>$('shelfScroll').scrollTop),780);
    const revised=await page.evaluate(async()=>{
      const doc=await library.read((await library.list()).find(d=>d.title==='岛屿随记 · 17').id);
      doc.blocks[0].text='退潮后的沙滩';
      const revision=(await library.put(doc)).revision;
      await shelf.refresh();
      return {id:doc.id,revision};
    });
    assert.equal((await inspectKey(revised.id)).revision,revised.revision);
    await query('第 17 页');assert.equal(await count('.shelf-entry'),0);
    await query('退潮后的沙滩');assert.equal(await count('.shelf-entry'),1);
    await query('');
    assert.equal(await heroId(),userId);
    // Interrupt the first open in a new renderer, with a real saved library.
    // Keep it unavailable until retry so background reads cannot repair it.
    await page.addInitScript(()=>{
      const open=indexedDB.open.bind(indexedDB);
      window.retryProbe={blocked:true,attempts:0};
      indexedDB.open=(name,...args)=>{
        if(name==='papersail-local' && retryProbe.blocked){
          retryProbe.attempts++;
          throw new Error('Simulated database outage');
        }
        return open(name,...args);
      };
    });
    await page.reload();
    await wait('#retryShelf');
    const failures=await page.evaluate(()=>{retryProbe.marker='same window';return retryProbe.attempts;});
    await click('#retryShelf');
    await page.waitForFunction(n=>retryProbe.attempts>n && $('retryShelf') && !$('retryShelf').disabled,failures);
    await page.evaluate(()=>{retryProbe.blocked=false;});
    await page.locator('#retryShelf').press('Enter');
    await gone('#retryShelf');
    assert.equal(await page.evaluate(()=>retryProbe.marker),'same window');
    assert.equal(await page.evaluate(async id=>(await library.read(id)).revision,revised.id),revised.revision);
    assert.equal(await heroId(),userId);
    console.log('PASS library failure, repeated in-place retry, keyboard recovery and retained article');
    assert.deepEqual(errors,[]);
    console.log('PASS shelf v3: fresh start, tour, human-only resume, lazy full text + repair, separate views, design reuse, copies, batch and purge.');
  } finally {
    await browser?.close();
    await app?.close();
    if (profile) await rm(profile,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
