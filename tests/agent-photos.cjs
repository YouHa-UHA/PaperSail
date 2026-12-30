// Six local illustrations, an isolated editor and a test-only agent bridge.
// No account, real socket, live library or WeChat is involved.
'use strict';
const assert=require('node:assert/strict');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const {tools}=require('../desktop/papersail.cjs');
const effects=require('../extension/effects.js');

async function main(){
  const schema=tools.find(t=>t.name==='propose_layouts').inputSchema.properties.variants.items;
  assert.deepEqual(schema.properties.imageEffect.enum,effects.stable);
  assert.deepEqual(schema.required,['name','changes']);
  assert.equal(tools.length,22);
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1500,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await page.waitForSelector('#trySample');
    const ids=Array.from({length:6},(_,i)=>'photo'+(i+1));
    const files=ids.map((_,i)=>readFileSync(resolve(__dirname,'../extension/union/isle-'+(i+1)+'-1-preview.jpg')).toString('base64'));
    await page.evaluate(async({ids,files})=>{
      window.papersail={onAgent:async fn=>{window.sendTool=fn;}};
      startAgent();
      const assets={},images=[];
      for(const [i,id] of ids.entries()){
        const asset='art'+(i+1),img=new Image();
        img.src='data:image/jpeg;base64,'+files[i];
        await img.decode();
        assets[asset]={name:'岛屿 '+(i+1),width:img.naturalWidth,height:img.naturalHeight,dataUrl:img.src};
        images.push({id,type:'image',text:'',asset});
      }
      const doc=createDraft({
        title:'岛屿手记',assets,covers:{wide:{asset:'art1'},square:{asset:'art4'}},
        blocks:[
          {id:'intro',type:'p',text:'海风把我们带到灯塔岬。',custom:{indent:false}},
          {id:'title',type:'h2',text:'沿着海岸线'},
          ...images,
          {id:'ending',type:'p',text:'下一站，回声谷。'},
          ...[
            '沿着木栈道向前，灯塔的影子落在远处的礁石上。',
            '退潮时，石头之间露出一条小路。我们跟着挑鱼篓的老人走到海湾深处。',
            '山谷的回声比预想中慢了半拍。站在对岸的朋友朝这边喊了一声，声音顺着岩壁绕了回来。',
            '风大起来，停在浅滩上的小船开始轻轻碰撞。',
            '过了海湾，沿途的风车一架接着一架，转得很慢。',
            '下午四点，一班小火车驶过跨海桥。车窗一格一格地映出夕阳。',
            '有人把鞋子拎在手里，光着脚走完最后一段沙滩。',
            '码头的灯亮了。远处传来的汽笛声提醒我们，该赶最后一班渡轮了。',
            '离岸以后，灯塔又回到了视野里。这回只剩黑暗中一闪一闪的白光。'
          ].map((text,i)=>({id:'after'+i,type:'p',text}))
        ]
      });
      await openDraft(doc);await save();
      window.sourcePhotos=structuredClone(images);
    },{ids,files});
    const call=(tool,params={})=>page.evaluate(job=>window.sendTool(job),{
      tool,params,connected:true,fingerprint:JSON.stringify([tool,params])
    });
    const snapshot=()=>page.evaluate(async()=>{
      const stored=await library.read(draft.id);
      return {blocks:draft.blocks,assets:draft.assets,covers:draft.covers,revision:draft.revision,
        history:past.length,stored:stored.blocks,storedRevision:stored.revision};
    });
    const select=async()=>{
      await page.click('#outline [data-id="photo1"]');
      await page.click('#outline [data-id="photo6"]',{modifiers:['Shift']});
      const {id,revision,blockIds,imageSelection}=await call('get_selection');
      assert.deepEqual(blockIds,ids);
      return {target:{id,revision,blockIds},imageSelection};
    };
    const order=['photo4','photo2','photo1','photo6','photo5','photo3'];
    const variants=[
      {name:'画册',changes:[],imageEffect:'magazine'},
      {name:'海岸横滑',changes:[],imageEffect:'gallery',imageOrder:order},
      {name:'淡入淡出',changes:[],imageEffect:'fade',imageOrder:[...ids].reverse()}
    ];
    const {target,imageSelection}=await select();
    assert.deepEqual(imageSelection,{canGroup:true,canReorder:true});
    const send=(requestId,items=variants,range=target)=>call('propose_layouts',{requestId,...range,variants:items});
    const base=await snapshot();
    for(const [patch,error] of [
      [{imageEffect:'toggle'},/不可使用/],[{imageEffect:'tapFold'},/手动/],
      [{imageEffect:'invented'},/正式组件/],[{imageEffect:null},/正式组件/],
      [{imageOrder:[...ids.slice(1),'photo6']},/imageOrder/],
      [{imageOrder:['art1',...ids.slice(1)]},/imageOrder/],
      [{imageOrder:ids.slice(1)},/imageOrder/],
      [{imageOrder:[]},/imageOrder/],
      [{changes:[{blockId:'photo3',decoration:null}]},/changes/]
    ])await assert.rejects(send('bad',[variants[0],{...variants[1],...patch}]),error);
    await assert.rejects(send('moved',variants,{...target,blockIds:order}),/选择范围/);
    assert.equal(await page.isVisible('#layoutNotice'),false);
    assert.deepEqual(await snapshot(),base);
    const trial=await send('compare');
    assert.equal(trial.saved,false);
    assert.equal((await send('compare')).replayed,true);
    const preview=i=>call('preview_article',{id:target.id,revision:target.revision,proposalId:trial.proposalId,variant:i});
    for(const [i,v] of variants.entries()){
      const markup=(await preview(i+1)).markup.html;
      assert.ok(markup.includes('data-papersail-effect="'+v.imageEffect+'"'));
      assert.doesNotMatch(markup,/海风把|海岸线|下一站/);
    }
    await page.click('#layoutNotice');
    assert.equal(await page.locator('.ps-trial').count(),3);
    assert.equal(await page.locator('#psReading .ps-affected').count(),1);
    assert.equal(await page.locator('.ps-trial-order img').count(),18);
    assert.deepEqual(await page.locator('[data-choice="1"] .ps-trial-order img').evaluateAll(imgs=>imgs.map(i=>i.alt)),
      [4,2,1,6,5,3].map(i=>'原第 '+i+' 张'));
    const single=page.locator('#psReading:visible');
    for(const i of [0,1,2]){
      await page.click('.ps-trial[data-choice="'+i+'"] .ps-variant');
      assert.equal(await single.filter({hasText:'下一站'}).count(),1);
      assert.equal(await single.filter({hasText:'海岸线'}).count(),1);
      assert.equal(await page.locator('#psReading .ps-affected').count(),1);
    }
    assert.deepEqual(await snapshot(),base);
    if(process.env.PAPERSAIL_QA_DIR)await page.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,'AI 六图对比.png')});
    const position=()=>page.locator('[data-line="ending"]').evaluate(n=>n.getBoundingClientRect().top);
    await page.locator('[data-line="ending"]').evaluate(n=>n.scrollIntoView({block:'start'}));
    const y=await position();
    await page.click('#psOriginal');
    assert.equal(await page.locator('#psReading .ps-affected').count(),6);
    assert.ok(Math.abs(await position()-y)<3);
    await page.click('.ps-trial[data-choice="1"] .ps-variant');
    assert.ok(Math.abs(await position()-y)<3);
    await page.click('#psCancel');
    await page.waitForSelector('#layoutNotice',{state:'hidden'});
    assert.deepEqual(await snapshot(),base);
    assert.equal((await send('compare')).available,false);
    await assert.rejects(preview(1),/失效/);
    await send('choose');
    await page.click('#layoutNotice');
    await page.click('.ps-trial[data-choice="1"] .ps-variant');
    await page.click('#psApply');
    await page.waitForSelector('#article:visible');
    await page.evaluate(()=>save());
    const kept=await snapshot();
    const group={id:ids[0],type:'interactive',effect:'gallery',text:'',pictures:['art4','art2','art1','art6','art5','art3']};
    assert.equal(kept.history,base.history+1);
    assert.deepEqual(kept.blocks,[...base.blocks.slice(0,2),group,...base.blocks.slice(8)]);
    assert.deepEqual(kept.stored,kept.blocks);
    assert.deepEqual(kept.assets,base.assets);
    assert.deepEqual(kept.covers,base.covers);
    assert.equal(await page.evaluate(()=>selected),ids[0]);
    assert.deepEqual((await call('get_selection')).blockIds,[ids[0]]);
    await page.click('#article .lab-card');
    await page.click('#effects [data-effect="static"]');
    await page.fill('#labTitle','沿海六景');
    await page.click('#labApply');
    assert.equal(await page.evaluate(()=>current().effect),'static');
    assert.equal(await page.evaluate(()=>current().text),'沿海六景');
    await page.click('#undo');
    assert.deepEqual((await snapshot()).blocks,kept.blocks);
    await page.click('#undo');
    await page.evaluate(()=>save());
    assert.deepEqual((await snapshot()).stored,base.blocks);
    assert.deepEqual((await snapshot()).assets,base.assets);
    const again=await select();
    await send('conflict',[variants[0]],again.target);
    await page.click('#layoutNotice');
    await page.evaluate(async()=>{mutate(()=>{draft.blocks[0].text='编辑的最新文字';});await save();});
    await page.click('#psApply');
    await page.waitForSelector('#article:visible');
    const manual=await snapshot();
    assert.equal(manual.blocks[0].text,'编辑的最新文字');
    assert.deepEqual(manual.blocks.slice(1),base.blocks.slice(1));
    assert.deepEqual(manual.stored,manual.blocks);
    await assert.rejects(send('old',[variants[0]],again.target),/revision/);
    for(const extra of [{text:'保留图注'},{frame:'square',originalAsset:'art5'},{decoration:{radius:18}},
      {sampleSlot:0},{role:'portrait'},{otherSetting:{value:1}}]){
      await page.evaluate(async patch=>{
        mutate(()=>{draft.blocks[4]={...sourcePhotos[2],...patch};});await save();
      },extra);
      const changed=await select(),before=await snapshot();
      assert.equal(changed.imageSelection.canGroup,false);
      assert.ok(changed.imageSelection.reason);
      await assert.rejects(send('unsafe',[variants[0]],changed.target),/单图|样刊/);
      assert.deepEqual(await snapshot(),before);
      assert.equal(await page.isVisible('#layoutNotice'),false);
    }
    // A repeated original is still a distinct position. Three more effects
    // exercise the remaining approved formats without changing the asset set.
    await page.evaluate(async()=>{
      mutate(()=>{draft.blocks[4]={...sourcePhotos[2],asset:'art1'};draft.style.classes={image:{radius:9}};});
      await save();
    });
    const decorated=await select();
    assert.equal(decorated.imageSelection.canGroup,false);
    await assert.rejects(send('styled',variants,decorated.target),/单图/);
    await page.evaluate(async()=>{mutate(()=>{delete draft.style.classes;});await save();});
    const repeat=await select(),beforeRepeat=await snapshot();
    const rest=['open','carousel','static'].map(imageEffect=>({name:imageEffect,changes:[],imageOrder:order,imageEffect}));
    const repeatPlan=await send('repeated',rest,repeat.target);
    for(const [i,v] of rest.entries()){
      const {markup}=await call('preview_article',{id:target.id,revision:repeat.target.revision,
        proposalId:repeatPlan.proposalId,variant:i+1});
      assert.ok(markup.html.includes('data-papersail-effect="'+v.imageEffect+'"'));
    }
    await page.click('#layoutNotice');
    await page.click('.ps-trial[data-choice="2"] .ps-variant');
    await page.click('#psApply');
    await page.waitForSelector('#article:visible');
    assert.deepEqual(await page.evaluate(()=>current().pictures),['art4','art2','art1','art6','art5','art1']);
    await page.click('#undo');await page.evaluate(()=>save());
    assert.deepEqual((await snapshot()).stored,beforeRepeat.blocks);

    // Native static layouts stay native when saved as personal components.
    await page.evaluate(async()=>{
      mutate(()=>{for(const pic of draft.blocks.slice(2,8))pic.album={group:'album-original',effect:'pair'};});
      await save();
    });
    const album=await select();
    assert.equal(album.imageSelection.canReorder,false);
    await assert.rejects(send('album',variants,album.target),/独立单图/);
    const recipe=await call('save_component',{...album.target,requestId:'album-component',name:'两列'});
    assert.ok(recipe.slots.every(s=>s.album.effect==='pair'&&s.album.group===1));
    assert.doesNotMatch(JSON.stringify(recipe),/album-original|art1|data:image/);
    // Direct edits must follow the same group boundaries as the paper editor.
    // Exercise two neighboring native albums, one with a hand-cropped caption.
    await page.evaluate(async()=>{
      paperSelection.clear();
      document.activeElement?.blur();
      mutate(()=>{
        for(const pic of draft.blocks.slice(4,8))pic.album={group:'second',effect:'pair'};
        Object.assign(draft.blocks[3],{text:'沿海的第二张',originalAsset:'art4',frame:'square',
          cropSettings:{x:.25,y:.65,zoom:1.4},decoration:{radius:8}});
      });
      await save();
    });
    const grouped=await snapshot();
    const articleId=album.target.id;
    const update=async(requestId,changes)=>{
      const {revision}=await call('get_article',{id:articleId});
      return call('update_article',{id:articleId,revision,requestId,changes});
    };
    const seq=blocks=>blocks.map(b=>b.id);
    const move=(blockId,afterId)=>({op:'move',blockId,afterId});
    const remove=blockId=>({op:'delete',blockId});
    const insert=(afterId,text)=>({op:'insert',afterId,block:{type:'p',text}});
    const publishedShape=await call('get_article',{id:articleId});
    assert.deepEqual(publishedShape.blocks.slice(2,8).map(b=>b.album),grouped.blocks.slice(2,8).map(b=>b.album));
    assert.match((await call('list_components')).editing,/album.group/);
    await update('between-groups',[insert('photo1','甲'),insert('photo2','乙'),insert('photo1','丙')]);
    const inserted=await snapshot();
    assert.deepEqual(inserted.blocks.slice(2,4),grouped.blocks.slice(2,4));
    assert.deepEqual(inserted.blocks.slice(4,7).map(b=>b.text),['甲','乙','丙']);
    assert.deepEqual(inserted.blocks.slice(7),grouped.blocks.slice(4));
    assert.deepEqual(inserted.stored,inserted.blocks);
    assert.equal(inserted.history,grouped.history+1);
    await page.click('#undo');await page.evaluate(()=>save());
    assert.deepEqual((await snapshot()).stored,grouped.blocks);
    await update('incoming-move',[move('ending','photo1')]);
    assert.deepEqual(seq((await snapshot()).blocks.slice(2,9)),['photo1','photo2','ending',...ids.slice(2)]);
    await update('outgoing-move',[move('photo2','photo3')]);
    const moved=await snapshot();
    assert.deepEqual(seq(moved.blocks.slice(2,9)),['ending',...ids.slice(2),'photo1','photo2']);
    assert.deepEqual(moved.blocks[8],grouped.blocks[3]);
    await update('inside',[move('photo3','photo5')]);
    const inside=await snapshot();
    assert.deepEqual(seq(inside.blocks.slice(3,7)),['photo4','photo5','photo3','photo6']);
    assert.ok(inside.blocks.slice(3,7).every(b=>b.album.group==='second'));
    await update('start',[move('photo1',null)]);
    const atStart=await snapshot();
    assert.deepEqual(atStart.blocks.slice(0,2),grouped.blocks.slice(2,4));
    await assert.rejects(update('rollback',[remove('photo1'),move('photo5','unknown')]),/位置已变化/);
    await assert.rejects(update('split',[{blockId:'photo4',block:{type:'p',text:'不能暗中拆组'}}]),/组图内/);
    await assert.rejects(update('double',[move('photo3',null),move('photo5','intro')]),/冲突/);
    assert.deepEqual(await snapshot(),atStart);
    await update('single-left',[remove('photo1')]);
    const survivor=await snapshot();
    const {album:removed,...standalone}=grouped.blocks[3];
    assert.deepEqual(survivor.blocks[0],standalone);
    assert.deepEqual(survivor.stored,survivor.blocks);
    await page.click('#undo');await page.evaluate(()=>save());
    assert.deepEqual((await snapshot()).blocks,atStart.blocks);
    await update('replace-image',[{blockId:'photo2',block:{type:'image',asset:'art6'}}]);
    const replaced=await snapshot();
    const {frame,originalAsset,cropSettings,...unchanged}=grouped.blocks[3];
    assert.deepEqual(replaced.blocks[1],{...unchanged,asset:'art6'});
    await update('only-one',[remove('photo4'),remove('photo3'),remove('photo5')]);
    const native=await snapshot();
    assert.equal(native.blocks.find(b=>b.id==='photo6').album,undefined);
    assert.deepEqual(native.assets,grouped.assets);
    assert.deepEqual(native.covers,grouped.covers);
    assert.deepEqual(native.stored,native.blocks);
    // An AI edit can target an article other than the one in the foreground.
    await page.evaluate(async()=>{await openDraft(createDraft({title:'留在前台',blocks:[block('p','不参与修改')]}));await save();});
    const foreground=await snapshot();
    await update('background',[insert('photo1','后台组后插入'),remove('photo2')]);
    const backend=await page.evaluate(id=>library.read(id),articleId);
    assert.equal(backend.blocks[0].id,'photo1');
    assert.equal(backend.blocks[0].album,undefined);
    assert.equal(backend.blocks[1].text,'后台组后插入');
    assert.deepEqual(backend.blocks.slice(2),native.blocks.slice(2));
    assert.deepEqual(await snapshot(),foreground);
    console.log('PASS: direct edits respect group tails, cross-group moves, internal reordering, single survivors, replacement, rollback and undo.');
    assert.deepEqual(errors,[]);
    console.log('PASS: six selected photos, three contextual trials, ordered previews, aligned scrolling, cancel, apply, manual edit, undo and stale or lossy proposals rejected.');
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
