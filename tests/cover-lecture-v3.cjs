// Offline acceptance tests for the 3.0 local work copies and lecture links.
'use strict';
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

async function run(){
  const bundle=process.argv[2];
  const profile=await mkdtemp(join(require('node:fs').realpathSync(tmpdir()),'papersail-cover-'));
  const errors=[];
  let browser,page;
  const start=async()=>{
    if(browser)await browser.close();
    if(bundle){
      ({app:browser,page}=await require('../tools/test-desktop.cjs').launch(bundle,profile,1320,860));
    }else browser=await chromium.launchPersistentContext(profile,{
      channel:'chrome',headless:true,offline:true,viewport:{width:1320,height:860},
      args:['--host-resolver-rules=MAP * ~NOTFOUND','--allow-file-access-from-files']
    });
    if(!bundle)page=browser.pages()[0];
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message));
    if(!bundle)await page.goto(pathToFileURL(join(__dirname,'../extension/index.html')).href);
    await page.evaluate(()=>library.list());
  };
  const wait=q=>page.locator(q).waitFor();
  const gone=q=>page.locator(q).waitFor({state:'detached'});
  const click=q=>page.locator(q).click();
  const shot=async name=>{
    if(process.env.COVER_SHOTS)await page.screenshot({path:join(process.env.COVER_SHOTS,name+'.png')});
  };
  const lecture=()=>page.evaluate(()=>openLecture());
  const cover=async side=>{
    await page.evaluate(side=>paperCoverDesigner.open(side),side);
    await page.waitForFunction(()=>document.querySelector('.cd-readout')?.textContent.trim());
  };
  const fields={topic:'纸船与潮声',date:'6月22日',time:'14:00—16:00',speaker:'远汐老师',intro:'潮声是海边的钟。'};
  const field=name=>'#lectureDialog [name="'+name+'"]';
  const check=async()=>{
    for(const [k,v] of Object.entries(fields))assert.equal(await page.inputValue(field(k)),v);
    await wait('#lecturePreview .lecture-cover-preview');
    assert.ok(await page.isDisabled('#lectureCreate'));
    assert.equal(await page.evaluate(async()=>(await library.list()).length),0);
  };
  try{
    await start();
    await lecture();
    for(const [k,v] of Object.entries(fields))await page.fill(field(k),v);
    await check();await shot('lecture-working');
    await click('#lectureDialog [data-view=article]');
    assert.match(await page.textContent('#lecturePreview'),/潮声是海边的钟/);
    assert.doesNotMatch(await page.textContent('#lecturePreview'),/地点|小屿|风屿岛/);
    await page.keyboard.press('Escape');await gone('#lectureDialog');
    await lecture();await check();
    await click('#lectureClose');await gone('#lectureDialog');
    await lecture();await check();
    await page.fill(field('venue'),'灯塔教室');
    await wait('#lectureWork:has-text("已暂存")');
    assert.equal(await page.getAttribute('#lectureDialog','data-work-saved'),'true');
    await start();await lecture();await check();
    assert.equal(await page.inputValue(field('venue')),'灯塔教室');
    await page.evaluate(()=>{
      const work=library.work;
      library.work=(...args)=>{
        if(args[1]!==undefined){library.work=work;return Promise.reject(Error('模拟暂存失败'))}
        return work(...args);
      };
    });
    await page.fill(field('venue'),'');
    await wait('#lectureRetry');
    assert.equal(await page.getAttribute('#lectureDialog','data-work-saved'),null);
    await page.keyboard.press('Escape');
    await wait('#lectureStatus.invalid');
    await wait('#lectureAbandon');
    let backupPath;
    const filename='纸帆-讲座资料.lecture.json';
    if(bundle){
      backupPath=join(profile,'lecture-backup.json');
      const pending=await browser.evaluateHandle(({session},path)=>({
        saved:new Promise(resolve=>{
          const timer=setTimeout(()=>resolve('timed out'),15000);
          session.defaultSession.once('will-download',(_,item)=>{
            item.setSavePath(path);
            const name=item.getFilename();
            item.once('done',(_,state)=>{clearTimeout(timer);resolve({name,state});});
          });
        })
      }),backupPath);
      try{
        await click('#lectureBackup');
        assert.deepEqual(await pending.evaluate(h=>h.saved),{name:filename,state:'completed'});
      }finally{await pending.dispose();}
    }else{
      const downloaded=page.waitForEvent('download');
      await click('#lectureBackup');
      const backup=await downloaded;
      assert.equal(backup.suggestedFilename(),filename);
      backupPath=await backup.path();
    }
    await click('#lectureRetry');await wait('#lectureWork:has-text("已暂存")');
    assert.equal(await page.isVisible('#lectureAbandon'),false);
    await click('#lectureReset');await click('#lectureReset');
    await wait('#lectureRecover');
    assert.equal(await page.inputValue(field('topic')),'');
    await page.setInputFiles('#lectureRecoveryFile',{name:'无效资料.json',mimeType:'application/json',buffer:Buffer.from('{"format":"other"}')});
    await wait('#lectureStatus.invalid');
    assert.equal(await page.inputValue(field('topic')),'');
    await page.setInputFiles('#lectureRecoveryFile',backupPath);
    await wait('#lectureWork:has-text("已暂存")');await check();
    await page.setInputFiles('#lecturePhoto',join(__dirname,'../extension/union/isle-1-1-preview.jpg'));
    await wait('#lectureCreate:enabled');
    await click('#lectureCancel');await gone('#lectureDialog');
    await lecture();await wait('#lectureCreate:enabled');
    assert.equal(await page.inputValue(field('venue')),'');
    await click('#lectureCreate');await gone('#lectureDialog');
    const id=await page.evaluate(async()=>{
      window.beforeUpdate=draft;
      mutate(()=>{draft.digest='手工写的摘要，不跟随日期自动改动。'});await save();
      return draft.id;
    });
    assert.equal(await page.evaluate(()=>library.work(['lecture','brief'])),null);
    await click('[data-pane=covers]');await click('#redrawLecture');
    await page.fill('[data-art=date]','7月12日');
    await wait('#applyArtwork:enabled');
    assert.match(await page.textContent('#artKept'),/摘要/);
    assert.match(await page.textContent('#artChanges'),/时间卡.*题图.*横版.*方形/);
    await shot('lecture-reschedule');
    await click('#applyArtwork');await gone('#lectureArtwork');
    assert.deepEqual(await page.evaluate(()=>{
      const old=window.beforeUpdate;
      return [draft.digest,draft.blocks.find(b=>b.role==='schedule').text,draft.blocks[0].asset===draft.covers.wide.asset,
        ...['wide','square'].map(k=>coverData(draft,k)!==coverData(old,k)),draft.id===old.id];
    }),['手工写的摘要，不跟随日期自动改动。','**时间**　7月12日 14:00—16:00',true,true,true,true]);
    await click('#undo');
    assert.ok(await page.evaluate(()=>draft.blocks.some(b=>b.text.includes('6月22日'))));
    await click('#redo');await page.evaluate(()=>save());
    // A hand edit must not be taken as an updated fact when changing another
    // field. In particular a date subsequently matching a new one stays manual.
    await page.evaluate(async()=>{
      mutate(()=>{
        const schedule=draft.blocks.find(b=>b.role==='schedule');
        schedule.text=schedule.text.replace('7月12日','7月16日');
        draft.digest='去年7月12日走过这里。今年7 月 12 日仍在原地见。';
        draft.blocks.push(block('p','去年7月12日拍下的灯塔；今年7 月 12 日再见。'));
      });
      await save();
    });
    const artwork=async()=>{
      await click('[data-pane=covers]');await click('#redrawLecture');await wait('#applyArtwork:enabled');
    };
    const applyArt=async()=>{await click('#applyArtwork:enabled');await gone('#lectureArtwork')};
    await artwork();
    await page.fill('[data-art=venue]','西码头');
    await wait('#applyArtwork:enabled');
    assert.equal(await page.isChecked('[data-replace=wide]'),false);
    await applyArt();
    assert.equal(await page.evaluate(()=>draft.lectureSource.date),'7月12日');
    await artwork();
    await page.fill('[data-art=date]','7月20日');
    await wait('#applyArtwork:enabled');
    assert.equal(await page.locator('[data-art-digest]').count(),2);
    assert.match(await page.textContent('#artKept'),/摘要.*时间卡/);
    assert.equal(await page.locator('[data-art-digest]:checked').count(),0);
    await click('[data-art-digest="1"]');
    assert.match(await page.textContent('#artDigestResult'),/去年7月12日走过这里。今年7月20日仍在原地见。/);
    await click('#artFind summary');
    assert.match(await page.textContent('#artFind summary'),/2 处/);
    await click('[data-art-jump]');await shot('lecture-choose-dates');
    await applyArt();
    assert.deepEqual(await page.evaluate(()=>[draft.digest,current().text,draft.blocks.find(b=>b.role==='schedule').text]),
      ['去年7月12日走过这里。今年7月20日仍在原地见。','去年7月12日拍下的灯塔；今年7 月 12 日再见。','**时间**　7月16日 14:00—16:00\n**地点**　西码头']);
    await click('#undo');
    assert.equal(await page.evaluate(()=>draft.digest),'去年7月12日走过这里。今年7 月 12 日仍在原地见。');
    await click('#redo');await page.evaluate(()=>save());
    await artwork();
    assert.equal(await page.inputValue('[data-art=date]'),'7月20日');
    await page.fill('[data-art=date]','7月16日');await applyArt();
    await artwork();await page.fill('[data-art=date]','7月21日');await applyArt();
    assert.deepEqual(await page.evaluate(()=>[
      draft.lectureSource.date,draft.blocks.find(b=>b.role==='schedule').text,draft.digest
    ]),['7月21日','**时间**　7月16日 14:00—16:00\n**地点**　西码头','去年7月12日走过这里。今年7月20日仍在原地见。']);
    // Flat print is not a text layer. Changing one side cannot re-encode its peer.
    await cover('square');
    assert.ok(!await page.isVisible('#cdSync'));
    assert.equal(await page.locator('[data-apply]:checked').count(),0);
    const dims=await page.locator('#coverDesigner [data-preview]').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
    assert.ok(Math.abs(dims[0]-dims[1])<1&&dims[1]>160);
    await page.fill('[data-precision=zoom]','133');
    await page.press('[data-precision=zoom]','Enter');
    await wait('#cdSave:enabled');
    assert.equal(await page.getAttribute('[data-apply]:checked','data-apply'),'square');
    await click('#coverDesigner [data-close]');await gone('#coverDesigner');
    assert.deepEqual(await page.evaluate(()=>{
      const article=papersailCore.portableArticle(draft,'handoff');
      return [!!article.covers.square.design,!!article.lectureSource];
    }),[false,false]);
    await start();await page.evaluate(async id=>openDraft(await library.read(id),{stored:true}),id);
    await page.evaluate(()=>{window.original=draft.covers.wide});
    await cover();await wait('#cdSave:enabled');
    assert.equal(await page.inputValue('[data-field=zoom]'),'133');
    await click('#cdSave');await gone('#coverDesigner');
    assert.deepEqual(await page.evaluate(async()=>[draft.covers.square.design.zoom,
      JSON.stringify(window.original)===JSON.stringify(draft.covers.wide),await library.work(['cover',draft.id])]),[133,true,null]);
    await cover('square');
    await page.fill('[data-precision=zoom]','175');await page.press('[data-precision=zoom]','Enter');
    await wait('#coverDesigner[data-work-saved=true]');
    await page.keyboard.press('Escape');await gone('#coverDesigner');
    // A later manual crop takes priority. A prior working copy may be seen
    // and deliberately re-applied, never committed over that crop by default.
    await page.evaluate(async()=>{
      mutate(()=>{draft.covers.square={asset:draft.blocks.find(b=>b.role==='portrait').asset}});
      await save();
    });
    await cover('square');
    assert.equal(await page.isChecked('[data-apply=square]'),false);
    assert.match(await page.textContent('.cd-note'),/原封面已更新/);
    await click('#cdDiscard');await click('#cdDiscard');await gone('#coverDesigner');
    // Close, reopen, or deliberately discard. Layout and manual breaks stay local.
    await page.evaluate(()=>openDraft(createDraft({title:'一艘小船',blocks:[block('p','第一段')]})));
    await cover();
    await click('[data-side=square]');
    await page.fill('#cdHeading','一艘\n小船');
    await page.fill('[data-field=subtitle]','方形短句');
    await page.fill('[data-precision=size]','85');await page.press('[data-precision=size]','Enter');
    await click('[data-side=wide]');
    assert.equal(await page.inputValue('#cdHeading'),'一艘小船');
    assert.equal(await page.inputValue('[data-field=subtitle]'),'');
    await page.fill('#cdHeading','');
    await page.fill('#cdHeading','一艘小船靠岸');
    await click('[data-side=square]');
    assert.equal(await page.inputValue('#cdHeading'),'一艘\n小船靠岸');
    assert.equal(await page.inputValue('[data-field=size]'),'85');
    await page.keyboard.press('Escape');await gone('#coverDesigner');
    await cover();await wait('#cdSave:enabled');
    assert.equal(await page.inputValue('#cdHeading'),'一艘\n小船靠岸');
    await click('#cdDiscard');await click('#cdDiscard');await gone('#coverDesigner');
    await cover();
    assert.equal(await page.inputValue('#cdHeading'),'一艘小船');
    assert.deepEqual(await page.evaluate(()=>draft.covers),{});
    await page.keyboard.press('Escape');await gone('#coverDesigner');
    await page.evaluate(()=>openDraft(createDraft()));
    await cover();
    await page.fill('#cdHeading','只在封面出现的短题');
    await click('#coverDesigner [data-close]');await gone('#coverDesigner');
    assert.equal(await page.evaluate(()=>library.work(['cover',draft.id])),null);
    await start();
    await page.evaluate(async()=>{await openDraft(createDraft());await paperCoverDesigner.open()});
    await wait('#cdResume');
    assert.equal(await page.evaluate(()=>draft.revision),undefined);
    // A read may finish before the browser dispatches a dialog's queued
    // close event. Give only the next read the actual stored result immediately.
    // Adoption, re-saving and the following restart still use IndexedDB.
    await page.evaluate(async()=>{
      const work=library.work,owner=draft.id;
      const snapshot=await work(['cover',owner],undefined,undefined,'blank');
      if(!snapshot?.owner||snapshot.owner===owner)throw Error('Expected an unclaimed cover');
      library.work=(key,data,...rest)=>{
        if(key[0]!=='cover'||key[1]!==owner||data!==undefined)return work(key,data,...rest);
        library.work=work;
        return Promise.resolve(structuredClone(snapshot));
      };
    });
    await click('#cdResumeUse');await wait('#coverDesigner[data-work-saved=true]');
    await gone('#cdResume');
    assert.deepEqual(await page.evaluate(async()=>{
      const saved=await library.work(['cover',draft.id],undefined,undefined,'blank');
      return [saved.owner===draft.id,!!draft.revision,Object.keys(draft.covers).length];
    }),[true,false,0]);
    assert.equal(await page.inputValue('#cdHeading'),'只在封面出现的短题');
    await click('#coverDesigner [data-close]');await gone('#coverDesigner');
    const firstId=await page.evaluate(async()=>{
      mutate(()=>{draft.title='正文有独立的标题'});await save();
      return draft.id;
    });
    await page.reload();
    await page.evaluate(async id=>openDraft(await library.read(id),{stored:true}),firstId);
    await cover();
    assert.equal(await page.inputValue('#cdHeading'),'只在封面出现的短题');
    await click('#cdSave:enabled');await gone('#coverDesigner');
    assert.equal(await page.evaluate(()=>draft.title),'正文有独立的标题');
    // Both sides changed. One was unchecked on purpose. Inject a genuine
    // transaction abort when writing the surviving side's private image.
    await cover('wide');
    await click('[data-tab=photo]');await click('#cdBoth');
    await page.setInputFiles('#cdFile',join(__dirname,'../extension/union/isle-1-1-preview.jpg'));
    await wait('#coverDesigner [data-precision=zoom]');
    await page.fill('[data-precision=zoom]','132');await page.press('[data-precision=zoom]','Enter');
    await click('[data-side=square]');await click('[data-tab=text]');
    await page.fill('[data-field=subtitle]','本次只用方形');
    await click('[data-apply=wide]');
    await wait('#coverDesigner[data-work-saved=true]');await wait('#cdSave:enabled');
    assert.match(await page.textContent('.cd-note'),/继续暂存/);
    const rev=await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,...args){
        const result=put.call(this,value,...args);
        if(Array.isArray(value?.id)&&value.id[0]==='cover'&&value.id[2]==='images'){
          IDBObjectStore.prototype.put=put;
          queueMicrotask(()=>this.transaction.abort());
        }
        return result;
      };
      return draft.revision;
    });
    await click('#cdSave');await wait('.cd-note.cd-error');
    assert.equal(await page.evaluate(async()=>(await library.read(draft.id)).revision),rev);
    assert.equal(await page.evaluate(()=>draft.revision),rev);
    await click('#cdSave:enabled');await gone('#coverDesigner');
    assert.deepEqual(await page.evaluate(async()=>{
      const work=await library.work(['cover',draft.id]);
      return [draft.covers.square.design.subtitle,work.pending,work.state.wide.design.zoom,
        !!work.images[work.state.wide.source],!!draft.assets[work.state.wide.source]];
    }),['本次只用方形','wide',132,true,false]);
    await start();
    await page.evaluate(async id=>openDraft(await library.read(id),{stored:true}),firstId);
    await cover();await wait('#cdSave:enabled');
    assert.equal(await page.getAttribute('[data-apply]:checked','data-apply'),'wide');
    assert.equal(await page.inputValue('[data-precision=zoom]'),'132');
    assert.doesNotMatch(await page.textContent('.cd-note'),/原封面已更新/);
    await click('#cdSave');await gone('#coverDesigner');
    assert.deepEqual(await page.evaluate(async()=>[draft.covers.wide.design.zoom,draft.covers.square.design.subtitle,
      await library.work(['cover',draft.id])]),[132,'本次只用方形',null]);
    await page.evaluate(()=>openDraft(window.paperLesson(),{practice:true}));
    assert.equal(await page.evaluate(()=>draft.revision),undefined);
    await cover('square');await shot('cover-pair');
    await page.fill('[data-precision=zoom]','141');await page.press('[data-precision=zoom]','Enter');
    await wait('#cdSave:enabled');
    assert.equal(await page.getAttribute('[data-apply]:checked','data-apply'),'square');
    await page.keyboard.press('Escape');await gone('#coverDesigner');
    await start();
    await page.evaluate(async()=>{await openDraft(window.paperLesson(),{practice:true});await paperCoverDesigner.open()});
    await click('#cdResumeUse');await wait('#cdSave:enabled');
    assert.equal(await page.inputValue('[data-precision=zoom]'),'141');
    await click('#cdSave');await gone('#coverDesigner');
    assert.ok(await page.evaluate(async()=>(await library.read(draft.id)).covers.square.design.zoom===141));
    assert.equal(await page.evaluate(()=>library.work(['cover',draft.id])),null);
    assert.deepEqual(errors,[]);
    console.log('PASS lecture resume/retry, repeated date changes and opt-in replacement, partial dual cover apply with IDB abort, isolated restart, title sync and discard.');
  }catch(error){await shot('cover-lecture-failure');console.error(errors);throw error}
  finally{await browser?.close();await rm(profile,{recursive:true,force:true,maxRetries:5})}
}
run().catch(error=>{console.error(error);process.exitCode=1});
