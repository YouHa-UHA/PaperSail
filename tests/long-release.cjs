// Offline release regression. Run with node tests/long-release.cjs [desktop executable].
// Times include Playwright dispatch, actual image decoding and two paint frames.
// No performance gate: cold starts and concurrent CI workloads vary.
'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {mkdtemp,realpath,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,_electron}=require('playwright');
const desktop=require('../tools/test-desktop.cjs');
const testViewport=require('../tools/test-viewport.cjs');

async function run(){
  const ext=join(__dirname,'../extension'),count=12,focus='p8_4';
  const photos=Array.from({length:count},(_,i)=>readFileSync(join(ext,'union',
    'isle-'+(1+i%8)+'-'+Math.floor(i/8)+'.png')));
  const bundle=process.argv[2];
  const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'];
  const metrics={width:980,height:660,sections:count,images:photos.length,
    imageBytes:photos.reduce((n,img)=>n+img.length,0),ms:{}};
  let browser,page,profile;
  try{
    if(bundle){
      profile=await mkdtemp(join(await realpath(tmpdir()),'ps-long-'));
      const env={...process.env,HOME:profile,PAPERSAIL_SOCKET:join(profile,'agent','long.sock'),...desktop.profile(profile)};
      delete env.ELECTRON_RUN_AS_NODE;
      browser=await _electron.launch({executablePath:desktop.executable(resolve(bundle)),env,
        args:[...args,'--user-data-dir='+profile]});
      await browser.context().setOffline(true);
      page=await browser.firstWindow();
      assert.equal(await browser.evaluate(({app})=>app.getPath('userData')),profile);
      metrics.electron=await browser.evaluate(()=>process.versions.electron);
      metrics.browser=await browser.evaluate(()=>process.versions.chrome);
      await testViewport(browser,page,metrics.width,metrics.height);
    }else{
      browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args});
      metrics.browser=browser.version();
      page=await browser.newPage({viewport:{width:metrics.width,height:metrics.height},offline:true,serviceWorkers:'block'});
    }
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('unexpected network request');});
    const time=async(name,task)=>{
      const t=performance.now();
      const value=await task();
      metrics.ms[name]=Math.round(performance.now()-t);
      return value;
    };
    const key=k=>page.keyboard.press(k);
    const settle=async(selector)=>{
      await page.waitForSelector(selector);
      const decoded=await page.evaluate(async selector=>{
        const imgs=[...document.querySelector(selector).querySelectorAll('img')];
        await Promise.all(imgs.map(img=>img.decode()));
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        return imgs.filter(img=>img.naturalWidth>0).length;
      },selector);
      assert.equal(decoded,count,'all original images decoded in '+selector);
    };
    const top=selector=>page.locator(selector).evaluate(el=>el.getBoundingClientRect().top);
    const inView=async locator=>{
      assert.equal(await locator.count(),1);
      assert.ok(await locator.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.width>0&&r.height>0&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }),String(locator)+' is outside the viewport or covered');
    };
    const tabTo=async id=>{
      for(let step=0;step<25;step++){
        if(await page.evaluate(id=>document.activeElement?.id===id,id)){
          await inView(page.locator('#'+id));return;
        }
        await key('Tab');
      }
      assert.fail('Tab could not reach '+id);
    };
    const state=()=>page.evaluate(()=>({
      mark:papersailWriting.bookmark(),selected,id:draft.id,
      top:part(selected).getBoundingClientRect().top,scroll:$('scroll').scrollTop,
      text:draft.blocks.map(b=>b.text),photos:draft.blocks.filter(b=>b.type==='image').map(b=>b.asset),
      style:draft.style,history:past.length
    }));
    const samePosition=async(origin,stage)=>{
      const actual=await state();
      assert.equal(actual.id,origin.id,stage);assert.equal(actual.selected,focus,stage);
      assert.deepEqual(actual.mark,origin.mark,stage+' bookmark');
      assert.deepEqual(actual.text,origin.text,stage+' manuscript');
      assert.deepEqual(actual.photos,origin.photos,stage+' photo order');
      assert.ok(Math.abs(actual.top-origin.top)<4,stage+' paragraph moved from '+origin.top+' to '+actual.top);
      assert.ok(await page.evaluate(()=>document.activeElement===$('article')&&
        window.getSelection()?.isCollapsed&&part(selected).contains(window.getSelection()?.anchorNode)),stage+' cursor');
      return actual;
    };
    if(!bundle)await page.goto(pathToFileURL(join(ext,'index.html')).href);
    await page.waitForSelector('#libraryNew');
    await page.evaluate(async files=>{
      window.fixturePhotos={};
      await Promise.all(files.map(async(data,i)=>{
        const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
        window.fixturePhotos['isle'+(i+1)]={name:'海岛 '+(i+1)+'.png',width:img.naturalWidth,height:img.naturalHeight,dataUrl:img.src};
      }));
    },photos.map(img=>img.toString('base64')));
    await time('openAndSave',async()=>{
      metrics.characters=await page.evaluate(async total=>{
        const blocks=[];
        const paragraph='我们沿着防波堤一直走到灯塔脚下，潮水正一点点退去。青灰色的石阶一层又一层露出水面，每一级都沾着细碎的贝壳和海草。';
        for(let n=1;n<=total;n++){
          blocks.push({id:'h'+n,type:'h2',text:'第 '+n+' 节 · 海边的一天',
            ...(n===4?{decoration:{size:26,accent:'#c36439'}}:{})});
          for(let i=1;i<=10;i++){
            if(i===4)blocks.push({id:'img'+n,type:'image',asset:'isle'+n,text:'第 '+n+' 张照片'});
            blocks.push({id:'p'+n+'_'+i,type:'p',text:n+' 月 '+i+' 日。'+paragraph.repeat(2)});
          }
        }
        await openDraft(createDraft({title:'潮水落下的日子',assets:window.fixturePhotos,blocks}));
        delete window.fixturePhotos;
        return blocks.filter(b=>b.type==='p').reduce((sum,b)=>sum+b.text.length,0);
      },count);
      await settle('#article');
    });
    assert.ok(metrics.characters>=10000&&metrics.characters<=20000);
    const compare=page.getByRole('button',{name:'试排版式',exact:true});
    const preview=page.getByRole('button',{name:'手机预览',exact:true});
    await inView(compare);await inView(preview);
    await page.evaluate(id=>{
      papersailWriting.focus(id,19);part(id).scrollIntoView({block:'center'});
    },focus);
    await settle('#article');
    const initial=await state();
    assert.ok(initial.scroll>10000);assert.equal(initial.mark.selection.type,'text');
    const inserted='潮声又响了一次。';
    // Capture the exact editing position at the click without letting the
    // 350 ms save debounce settle or inserting any test-only save in between.
    await page.evaluate(()=>{
      $('compareDesign').addEventListener('click',()=>{
        window.longOrigin={mark:papersailWriting.bookmark(),selected,id:draft.id,
          top:part(selected).getBoundingClientRect().top,text:draft.blocks.map(b=>b.text),
          photos:draft.blocks.filter(b=>b.type==='image').map(b=>b.asset),style:draft.style,
          history:past.length,dirty};
      },{capture:true,once:true});
    });
    await time('insertText',()=>page.keyboard.insertText(inserted));
    await time('immediateTrial',async()=>{await compare.click();await settle('#psReading');});
    const origin=await page.evaluate(()=>window.longOrigin);
    assert.ok(origin.dirty,'trial must begin while the new text awaits autosave');
    assert.equal(origin.mark.selection.anchor,initial.mark.selection.anchor+inserted.length);
    assert.equal(origin.text.filter(t=>t.includes(inserted)).length,1);
    assert.ok(Math.abs(await top('[data-line="'+focus+'"]')-origin.top)<4);
    assert.ok(await page.locator('.ps-variant:focus').count());
    await time('nextVariant',async()=>{await key('ArrowDown');await settle('#psReading');});
    assert.equal(await page.innerText('#psCompareTitle'),'人文志');
    assert.ok(Math.abs(await top('[data-line="'+focus+'"]')-origin.top)<4);
    await tabTo('psExceptions');await key('Enter');
    const exception='[data-line="h4"]';
    await inView(page.locator(exception));const oldTop=await top(exception);
    await page.locator('.ps-variant[aria-pressed=true]').focus();
    await key('ArrowDown');await settle('#psReading');
    assert.ok(Math.abs(await top(exception)-oldTop)<4);
    await time('cancel',async()=>{await key('Escape');await settle('#article');});
    const canceled=await samePosition(origin,'cancel');
    assert.equal(canceled.history,origin.history);assert.deepEqual(canceled.style,origin.style);

    // Reach the named toolbar controls with Tab and activate them with Enter.
    await page.locator('#drafts').focus();await tabTo('compareDesign');await key('Enter');
    await settle('#psReading');await key('ArrowDown');await tabTo('psExceptions');await key('Enter');
    await inView(page.locator(exception));await tabTo('psApply');
    await time('apply',async()=>{await key('Enter');await settle('#article');});
    const applied=await samePosition(origin,'apply');
    assert.equal(applied.history,origin.history+1);assert.equal(applied.style.theme,'essay');
    assert.equal(await page.evaluate(()=>draft.blocks.find(b=>b.id==='h4').decoration.size),26);
    await time('undo',async()=>{await key('Control+z');await settle('#article');});
    const undone=await samePosition(origin,'undo');
    assert.deepEqual(undone.style,origin.style);assert.equal(undone.history,origin.history);
    await time('redo',async()=>{await key('Control+Shift+z');await settle('#article');});
    const redone=await samePosition(applied,'redo');
    assert.deepEqual(redone.style,applied.style);assert.equal(redone.history,applied.history);
    await time('saveAndReturn',async()=>{
      await page.click('#drafts');await page.waitForSelector('#shelfResume [data-open]');
    });
    await time('reloadAndReopen',async()=>{
      await page.reload();await page.click('#shelfResume [data-open]');await settle('#article');
    });
    const reopened=await samePosition(applied,'reopen');
    assert.deepEqual(reopened.style,applied.style);
    assert.ok(Math.abs(reopened.scroll-applied.scroll)<4);
    const originals=await page.evaluate(()=>draft.blocks.filter(b=>b.type==='image').map(b=>draft.assets[b.asset].dataUrl));
    assert.ok(photos.every((img,i)=>originals[i]==='data:image/png;base64,'+img.toString('base64')));
    await page.locator('#drafts').focus();await tabTo('preview');
    await time('phonePreview',async()=>{await key('Enter');await settle('#proofSheet');});
    assert.ok((await page.innerText('#proofSheet')).includes(inserted));
    await key('Escape');await page.waitForSelector('#modal',{state:'hidden'});

    // A failed write remains accessible with the keyboard at the minimum width.
    await page.evaluate(async()=>{
      const put=library.put;
      library.put=()=>{library.put=put;return Promise.reject(Error('offline fixture'));};
      mutate(()=>{draft.digest='测试保存恢复';});await save();
    });
    const retry=page.getByRole('button',{name:'重试保存',exact:true});
    await inView(retry);await inView(compare);await inView(preview);
    await page.locator('#drafts').focus();await tabTo('retrySave');await key('Enter');
    await page.waitForFunction(()=>!storageError&&!dirty&&committedSerial===editSerial);
    assert.equal(await page.evaluate(async()=> (await library.read(draft.id)).digest),'测试保存恢复');
    assert.deepEqual(errors,[]);
    console.log('PASS offline long manuscript, immediate trial, section 8 → 4 → 8, keyboard, cancel, apply, undo/redo, persisted caret and originals, preview and retry.');
  }finally{
    console.log(JSON.stringify(metrics));
    await browser?.close();
    if(profile)await rm(profile,{recursive:true,force:true,maxRetries:4});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
