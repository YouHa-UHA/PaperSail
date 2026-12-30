// Run from the workspace root. This browser gets a fresh, offline profile.
'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
(async()=>{
  const root=join(__dirname,'..');
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const p=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
    const errors=[];
    p.setDefaultTimeout(5000);
    p.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
    const click=sel=>p.locator(sel).first().click();
    const close=()=>click('#close');
    const blocks=()=>p.evaluate(()=>draft.blocks);
    const parts=()=>p.evaluate(()=>paperParts.list());
    const action=async(name,i=0)=>{
      await click('[data-part-actions="'+i+'"]');
      await click('[data-'+name+'-part="'+i+'"]');
    };
    const layouts=async name=>{
      for(const [width,height] of [[1380,900],[980,650]]){
        await p.setViewportSize({width,height});
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        assert.ok(await p.evaluate(()=>{
          const b=$('dialogFoot').querySelector('.primary').getBoundingClientRect();
          return document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('button')?.classList.contains('primary');
        }));
        const bad=await p.evaluate(()=>[...document.querySelectorAll(
          '#modal,#dialogBody,#dialogFoot,.pr-editor,.pr-library,.pr-proof,.pr-order,.pr-modes,.pr-choice,.pr-card,.pr-grid:not(.pr-mini)'
        )].filter(el=>el.scrollWidth>el.clientWidth+2||el.getBoundingClientRect().right>innerWidth||
          (!el.matches('.pr-choice,.pr-card')&&el.getBoundingClientRect().bottom>innerHeight))
        .map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth]));
        assert.deepEqual(bad,[],name+' @'+width+' '+JSON.stringify(bad));
        if(process.env.PAPERSAIL_QA_DIR)await p.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,name+'-'+width+'.png'),animations:'disabled'});
      }
    };
    await p.goto(pathToFileURL(join(root,'extension/index.html')).href);
    await p.waitForSelector('#libraryNew');
    await p.evaluate(async()=>{
      const intro=block('h2','每周放映厅');
      intro.decoration={rule:'side',color:'#195342',size:23};
      const picture=block('image','保密旧图注','portrait');
      picture.decoration={radius:15,width:91};
      const text=block('p','保密旧正文');
      text.custom={size:17,line:1.8,indent:true};
      const layout=papersailLayouts.make({preset:'event',values:{title:'旧活动名',day:'16',place:'旧地址'}});
      await openDraft(createDraft({title:'样本',blocks:[intro,picture,text,layout],assets:sampleArticle.assets}));
      paperParts.open(draft.blocks.map(b=>b.id));
    });
    const before=await blocks();
    assert.equal(await p.inputValue('#psPartLength'),'4');
    await p.fill('#psPartName','新生放映厅');
    await p.fill('#psPartCategory','活动预告');
    await click('#psPartOriginal');
    assert.match(await p.innerText('#psPartPaper'),/保密旧图注/);
    await click('#psPartPreview');
    assert.doesNotMatch(await p.innerText('#psPartPaper'),/保密旧图注|旧地址|每周放映厅/);
    await p.fill('#psField-2-text','本期介绍');
    await layouts('01-创建组件');
    await click('#psSavePart');
    const original=(await parts())[0];
    assert.doesNotMatch(JSON.stringify(original),/保密|每周放映厅|旧|portrait|asset|data:image/);
    assert.equal(original.fields[2].text.name,'本期介绍');
    await action('edit');
    await click('[data-pr-tune="0"]');
    await p.fill('#psTune-0 [data-pr-style="size"]','26');
    await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(()=>getComputedStyle($('psPartPaper').querySelector('h2')).fontSize),'26px');
    await click('[data-pr-restore="0"]');
    assert.equal(await p.evaluate(()=>getComputedStyle($('psPartPaper').querySelector('h2')).fontSize),'23px');
    await p.selectOption('#psTune-0 [data-pr-style="rule"]','bar');
    await layouts('06-组件内调样式');
    await click('[data-pr-tune="0"]');
    await p.selectOption('#psMode-0-text','fixed');
    assert.equal(await p.inputValue('#psFixed-0-text'),'');
    await p.fill('#psFixed-0-text','每周放映厅');
    await p.fill('#psField-1-photo','本期海报');
    await p.fill('#psPartName','周末放映厅');
    await p.selectOption('#psMode-3-place','fixed');
    await p.fill('#psFixed-3-place','报告厅 301');
    await layouts('02-编辑组件');
    await click('#psSavePart');
    const edited=(await parts())[0];
    assert.equal(edited.id,original.id);
    assert.equal(edited.slots[0].decoration.rule,'bar');
    assert.deepEqual(await blocks(),before);
    assert.equal(edited.fields[3].place.fixed,'报告厅 301');
    await action('copy');
    await p.fill('#psPartCategory','备用');
    await click('#psSavePart');
    const copy=(await parts())[0];
    assert.notEqual(copy.id,original.id);
    assert.match(copy.name,/副本/);
    await p.selectOption('#psPartFilter','备用');
    await click('#psPartManage');await p.fill('#psCategoryName','临时');await click('#psCategoryRename');
    assert.equal((await parts())[0].category,'临时');
    await click('#psPartManage');await click('#psCategoryClear');await click('#psCategoryClear');
    assert.equal((await parts())[0].category,undefined);
    await p.selectOption('#psPartFilter','活动预告');
    assert.equal(await p.locator('[data-use-part]').count(),1);
    await p.fill('#psPartSearch','无匹配');assert.equal(await p.locator('[data-use-part]').count(),0);
    await p.fill('#psPartSearch','放映');
    await action('export',1);
    assert.equal(await p.isChecked('#psKeepFixed'),false);
    await p.evaluate(()=>{window.downloadText=(filename,text)=>window.exported={filename,text};});
    await click('#psPartDownload');
    const safe=await p.evaluate(()=>window.exported);
    assert.equal(safe.filename,'周末放映厅.part.json');
    assert.doesNotMatch(safe.text,/每周放映厅|报告厅 301|保密|旧|data:image|portrait|requestId|fingerprint|"id"|fixed/);
    await p.check('#psKeepFixed');await click('#psPartDownload');
    const withFixed=await p.evaluate(()=>window.exported.text);
    assert.match(withFixed,/报告厅 301/);
    await click('#psPartBack');
    const imported=JSON.parse(safe.text);
    const upload=data=>p.setInputFiles('#psPartPick',{name:'本机.part.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    for(const invalid of [{...imported,requestId:'bad'},{...imported,slots:[{type:'html',html:'unsafe'}]},
      {...imported,fields:[{}, {photo:{fixed:'data:image/jpeg;base64,bad'}},{},{}]},
      {...imported,slots:[{type:'image',album:{group:1,effect:'pair',extra:'bad'}}]},
      {...imported,slots:[{type:'p',decoration:{color:'unsafe'}}]}]){
      await p.evaluate(()=>$('psPartStatus').classList.remove('problem'));
      await upload(invalid);
      await p.waitForSelector('#psPartStatus.problem');
      assert.equal((await parts()).length,2);
    }
    await upload(imported);
    await p.waitForFunction(()=>$('psSavePart').textContent==='确认导入');
    assert.equal((await parts()).length,2);
    await click('#psSavePart');assert.equal((await parts()).length,3);
    await action('remove');await click('[data-remove-part="0"]');assert.equal((await parts()).length,2);
    await click('[data-use-part="1"]');
    await p.fill('#psSlot-2-text','新正文');
    await p.fill('#psSlot-3-title','新活动');
    await click('#psInsertPart');assert.match(await p.innerText('#psPartStatus'),/图片/);
    assert.deepEqual(await blocks(),before);
    await p.setInputFiles('[data-photo="1"]',join(root,'extension/union/isle-1-0.png'));
    await p.waitForSelector('#psInsertPart:enabled');
    await layouts('03-填写预览');
    await click('#psInsertPart');
    const inserted=await blocks();
    assert.equal(inserted.length,8,await p.evaluate(()=>$('psPartStatus')?.textContent));
    assert.equal(inserted[1].text,'每周放映厅');
    assert.equal(inserted[1].decoration.rule,'bar');
    assert.equal(inserted[2].decoration.radius,15);
    assert.notEqual(inserted[2].asset,'portrait');
    assert.equal(inserted[3].text,'新正文');
    assert.equal(inserted[3].custom.line,1.8);
    assert.equal(inserted[4].layout.values.place,'报告厅 301');
    await click('#undo');assert.deepEqual(await blocks(),before);
    await p.evaluate(()=>{
      paperParts.open(draft.blocks.map(b=>b.id));
    });
    await p.selectOption('#psMode-0-text','fixed');
    assert.equal(await p.inputValue('#psFixed-0-text'),'每周放映厅');
    await p.fill('#psPartName','违反版本');
    await p.evaluate(()=>{draft.title='已改名';changed();});
    await click('#psSavePart');
    assert.match(await p.innerText('#psPartStatus'),/稿件有变动/);
    await close();
    await p.evaluate(async()=>{
      const a=block('image','贝壳与沙砾','square');
      Object.assign(a,{originalAsset:'hero',frame:'square',cropSettings:{x:.3,y:.4,zoom:1.5},decoration:{radius:16,width:86}});
      const b=block('image','潮水退去','portrait');
      b.rich={source:b.text,runs:[{text:b.text,marks:['underline']}]};
      const c=block('image','向海岸出发','photo');
      const doc=createDraft({title:'试排',blocks:[a,b,c],assets:sampleArticle.assets});
      await openDraft(doc);
      jump(a.id);
    });
    const photos=await blocks();
    await click('#psArrangePhotos');
    assert.equal(await p.isDisabled('[data-mode="gallery"]'),true);
    for(const mode of ['grid','pair','static','magazine']){
      await click('[data-mode="'+mode+'"]');
      assert.equal(await p.locator('#psAlbumPaper img').count(),3);
      assert.match(await p.innerText('#psAlbumPaper'),/潮水退去/);
      assert.equal(await p.locator('#psAlbumPaper u').count(),1);
    }
    await click('[data-shift="1"]');await layouts('04-无损组图');
    assert.deepEqual(await blocks(),photos);
    await close();assert.deepEqual(await blocks(),photos);
    await click('#psArrangePhotos');
    await click('[data-mode="grid"]');await click('[data-shift="1"]');await click('#psAlbumUse');
    const grouped=await blocks();
    const stripped=grouped.map(({album,...b})=>b);
    assert.deepEqual(stripped,[photos[1],photos[0],photos[2]]);
    assert.ok(grouped.every(b=>b.album.group===grouped[0].album.group));
    const check=await p.evaluate(()=>{
      const article=papersailCore.portableArticle(draft,'handoff');
      const back=readProject(JSON.stringify({article,format:papersailCore.projectFormat}));
      const transfer=transferData(back);
      return {blocks:back.blocks,html:transfer.html,keys:transfer.images.map(i=>i.id),
        preserved:back.assets.hero.dataUrl===draft.assets.hero.dataUrl};
    });
    assert.deepEqual(check.blocks,JSON.parse(JSON.stringify(grouped)));
    assert.equal(check.preserved,true);
    assert.match(check.html,/border-radius:16px/);assert.match(check.html,/<table/);
    assert.doesNotMatch(check.html,/data-photo-columns|data:image/);
    assert.deepEqual(check.keys,grouped.map(b=>b.id));
    for(const b of grouped)assert.equal(check.html.split(b.id).length,2);
    await p.evaluate(()=>{jump(draft.blocks[1].id);paperParts.open();});
    assert.equal(await p.inputValue('#psPartLength'),'3');
    await p.fill('#psPartName','三图相册');await click('#psSavePart');
    const photoRecipe=(await parts())[0];
    assert.doesNotMatch(JSON.stringify(photoRecipe),/贝壳|沙砾|潮水|海岸|hero|portrait|asset|data:image/);
    assert.deepEqual(photoRecipe.slots[0].album,{group:1,effect:'grid'});
    await close();
    await click('#psArrangePhotos');await click('#psSingle');
    assert.deepEqual(await blocks(),stripped);
    await click('#undo');assert.deepEqual(await blocks(),grouped);
    const id=await p.evaluate(async()=>{await save();return draft.id});
    await p.reload();await click('[data-open="'+id+'"]');await p.waitForSelector('#article .block');
    assert.deepEqual(await blocks(),grouped);
    assert.equal((await parts()).length,3);
    await p.evaluate(()=>{jump(draft.blocks[0].id);});
    await click('#psArrangePhotos');
    await p.evaluate(()=>{draft.title='改过了';changed();});
    await click('#psAlbumUse');assert.match(await p.innerText('#psAlbumStatus'),/稿件已更新/);
    await close();assert.deepEqual(await blocks(),grouped);
    await p.evaluate(()=>{
      mutate(()=>{draft.blocks.splice(1,2);selected=draft.blocks[0].id;});
      jump(selected);
    });
    assert.match(await p.innerText('#psArrangePhotos'),/独立图片/);
    await click('#psArrangePhotos');assert.equal((await blocks())[0].album,undefined);
    await click('#undo');await click('#undo');assert.deepEqual(await blocks(),grouped);
    await p.evaluate(async()=>{
      await openDraft(createDraft({title:'纯照片',blocks:[block('p','序言')]}));
      fileIntent={action:'insert'};$('pick').multiple=true;
    });
    await p.setInputFiles('#pick',[1,2,3].map(i=>join(root,'extension/union/isle-'+i+'-0.png')));
    await click('#psArrangePhotos');
    const raw=await blocks();
    await click('[data-mode="gallery"]');
    await click('[data-shift="1"]');await layouts('05-互动组图');
    await click('#psAlbumUse');
    const album=(await blocks())[1];
    assert.equal(album.type,'interactive');
    assert.deepEqual(album.pictures,[raw[2].asset,raw[1].asset,raw[3].asset]);
    await click('#undo');assert.deepEqual(await blocks(),raw);
    // The same asset may appear repeatedly. An ambiguous list cannot target
    // the first match arbitrarily, and an explicit block ID disambiguates it.
    await p.evaluate(()=>{
      const ids=draft.blocks.slice(1).map(b=>b.asset);
      mutate(()=>draft.blocks.push(...ids.map(id=>block('image','',id))));
      paperParts.arrange(ids);
    });
    assert.equal(await p.isVisible('#modal'),false);
    const repeated=await blocks();
    await p.evaluate(()=>paperParts.arrange(draft.blocks.slice(4).map(b=>b.asset),draft.blocks[4].id));
    await click('[data-mode="pair"]');await click('#psAlbumUse');
    const final=await blocks();assert.deepEqual(final.slice(0,4),repeated.slice(0,4));
    assert.equal(final[4].album.effect,'pair');
    // A photo in the middle remains in source order even when it moves
    // visually to the left/right. Test it beside a separate static photo row.
    await p.evaluate(async()=>{
      const pic=block('image','灯塔记录员','square');
      Object.assign(pic,{originalAsset:'hero',frame:'square',cropSettings:{x:.4,y:.65,zoom:1.2},decoration:{radius:9}});
      const name=block('h3','林屿 · 海岸观察员');
      const bio=block('p','她在岛上记录潮汐，也收集来访者写给大海的信。');
      bio.custom={indent:false,line:1.7};
      const pair=['hero','photo'].map(asset=>({...block('image','',asset),album:{effect:'pair',group:'another'}}));
      await openDraft(createDraft({blocks:[name,pic,bio,...pair,block('p','下一章')],assets:sampleArticle.assets}));
      jump(name.id);
    });
    const source=await blocks();
    for(const side of ['photoRight','photoLeft']){
      await p.setViewportSize({width:1380,height:900});
      await click('#outline [data-id="'+source[0].id+'"]');
      await p.click('#outline [data-id="'+source[2].id+'"]',{modifiers:['Shift']});
      await click('[data-suggest="'+side+'"]');
      assert.equal(await p.getAttribute('#tfKinds [aria-pressed=true]','data-arrange'),side);
      assert.equal(await p.locator('#tfTrial table img').count(),1);
      assert.equal(await p.locator('#tfTrial td').first().locator('img').count(),side==='photoLeft'?1:0);
      await layouts('07-'+side);
      await click('#tfApply');
      const result=await blocks();
      assert.deepEqual(result.map(({arrangement,...b})=>b),source);
      assert.equal(result[0].arrangement.kind,side);
      assert.equal(await p.locator('#article .block .edit').count(),4);
      const geometry=await p.locator('#article>.block').evaluateAll(nodes=>nodes.map(node=>{
        const {x,y,width}=node.getBoundingClientRect();return {x,y,width};
      }));
      assert.equal(geometry[1].x<geometry[0].x,side==='photoLeft');
      assert.equal(geometry[0].x,geometry[2].x);
      assert.equal(geometry[0].y,geometry[1].y);
      assert.ok(geometry[2].y>geometry[0].y);
      assert.equal(geometry[3].y,geometry[4].y);
      assert.ok(geometry[3].y>geometry[2].y);
      assert.ok(geometry[5].y>geometry[4].y);
      const round=await p.evaluate(()=>{
        const copy=readProject(JSON.stringify({format:papersailCore.projectFormat,article:papersailCore.portableArticle(draft,'handoff')}));
        const slots=paperParts.sampleGroup(copy.blocks.slice(0,3));
        const blocks=paperParts.materializeGroup(slots,[{text:'林林'},{text:'图注'},{text:'新介绍'}],[[],['another'],[]]);
        return {html:transferData(copy).html,slots,blocks,from:copy.blocks};
      });
      assert.deepEqual(round.from,JSON.parse(JSON.stringify(result)));
      assert.ok(round.slots.every(slot=>slot.arrangement.kind===side));
      assert.doesNotMatch(JSON.stringify(round.slots),/灯塔|海岸|记录|hero|square|asset|data:image/);
      assert.equal(round.blocks[1].asset,'another');
      assert.notEqual(round.blocks[1].arrangement.group,result[1].arrangement.group);
      assert.equal((round.html.match(/<img /g)||[]).length,3);
      assert.equal(round.html.indexOf('灯塔记录员')<round.html.indexOf('林屿'),side==='photoLeft');
      assert.doesNotMatch(round.html,/data-tf|contenteditable|data:image/);
      if(side==='photoRight'){
        await click('#undo');assert.deepEqual(await blocks(),source);
      }
    }
    await p.locator('#article .block .edit').nth(2).fill('换了文字，仍旧保留原图。');
    const saved=await p.evaluate(async()=>{await save();return draft.id;});
    await p.reload();await click('[data-open="'+saved+'"]');await p.waitForSelector('#article [data-tf-column]');
    assert.equal((await blocks())[2].text,'换了文字，仍旧保留原图。');
    await p.evaluate(()=>{jump(draft.blocks[1].id);paperTransform.open();});
    await click('#tfRemove');
    assert.deepEqual((await blocks())[1],source[1]);
    assert.equal((await blocks())[2].text,'换了文字，仍旧保留原图。');
    assert.deepEqual(errors,[]);
    console.log('PASS personal component privacy, fields, copy, import/export, revision, crop and caption retention, transfer, undo, reopen, left and right photos, interactive and narrow viewports');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
