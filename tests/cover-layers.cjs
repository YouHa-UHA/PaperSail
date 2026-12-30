// Offline smoke and regression tests of the actual editor and project reader.
'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const key='papersail.cover.templates.1';
const sizes=[[1380,900],[980,650]];
const title='AI 大模型与志愿者如何记录海岸潮汐';
const label='海岸讲堂   /   12 月专刊';
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  const page=await browser.newPage({offline:true,viewport:{width:1380,height:900}});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const q=s=>page.locator('#coverDesigner '+s);
  const click=s=>q(s).click();
  const panel=s=>click('[data-tab='+s+']');
  const side=s=>click('[data-side='+s+']');
  const add=s=>click('[data-add-layer='+s+']');
  const option=k=>q('[data-layer-field='+k+']');
  const action=s=>click('[data-layer-action='+s+']');
  const heading=()=>q('#cdHeading').inputValue();
  const ready=()=>q('#cdSave:enabled').waitFor();
  const set=async(k,v)=>option(k).evaluate((el,value)=>{
    el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
  },v);
  const open=async()=>{
    await page.locator('[data-pane=covers]').click();await page.locator('#designCovers').click();
    await ready();
  };
  const apply=async()=>{
    await ready();await click('#cdSave');
    await page.locator('#coverDesigner').waitFor({state:'detached'});
  };
  const shot=async name=>{
    if(!process.env.COVER_SHOTS)return;
    await page.screenshot({path:join(process.env.COVER_SHOTS,'layers-'+name+'.png')});
  };
  async function layout(){
    const overflow=await page.evaluate(()=>{
      const d=document.querySelector('#coverDesigner'),r=d.getBoundingClientRect();
      const list=[d,...d.querySelectorAll('.cd-main,.cd-panel,.cd-scroll,.cd-tabs,.cd-thumbs,.cd-preview,.cd-presets,.cd-stage,.cd-artboard,.cd-readout,#cdLayers,footer')];
      // The four corner markers extend nine pixels past the selected canvas.
      const issues=list.filter(el=>el.scrollWidth>el.clientWidth+(el.matches('.cd-artboard')?10:1)||
        !el.matches('.cd-scroll,#cdLayers')&&el.scrollHeight>el.clientHeight+(el.matches('.cd-artboard')?10:1)).map(el=>el.id||el.className);
      const art=d.querySelector('[data-preview]:not([hidden])').getBoundingClientRect();
      if(r.left<0||r.right>innerWidth||r.bottom>innerHeight||r.top<0||art.width<180||
         art.height<120||art.left<r.left||art.right>r.right||art.bottom>r.bottom)issues.push('bounds');
      return issues;
    });
    assert.deepEqual(overflow,[]);
  }
  const read=()=>page.evaluate(()=>({
    wide:draft.covers.wide.design,square:draft.covers.square.design,title:draft.title,revision:draft.revision
  }));
  try{
    await page.goto(pathToFileURL(join(__dirname,'../extension/index.html')).href);
    await page.evaluate(t=>openDraft(createDraft({title:t,blocks:[block('p','旧稿私密备注')]})),title);
    await open();
    assert.equal(await heading(),title);
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      for(const tab of ['photo','art','layers','templates','text']){
        await panel(tab);await layout();
      }
    }
    await page.setViewportSize({width:1380,height:900});
    await q('[data-field=subtitle]').fill('小屿老师  ·  周五 19:30');
    await q('[data-field=size]').evaluate(el=>{
      el.value=112;el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await q('[data-field=top]').evaluate(el=>{
      el.value=78;el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await panel('photo');
    await page.setInputFiles('#cdFile',join(__dirname,'../extension/union/isle-1-2.png'));
    await q('#cdPhotoPosition').waitFor();
    await q('[data-field=zoom]').evaluate(el=>{
      el.value=139;el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await panel('layers');
    // A new text layer leaves the existing heading clear without moving it.
    await add('text');await ready();
    const originalBox=await q('.cd-outline').boundingBox(),stage=await q('.cd-artboard').boundingBox();
    assert.ok(originalBox.y+originalBox.height<stage.y+stage.height*.2);
    await q('[data-preview=wide]').press('Control+d');
    assert.equal(await q('[data-layer]').count(),2);
    await q('[data-preview=wide]').press('Backspace');await action('delete');
    assert.equal(await q('[data-layer]').count(),0);
    await add('rect');await set('height',78);await set('radius',13);await set('width',312);
    await set('color','#b45633');await set('opacity',92);await ready();
    // Snap to the canvas centre, including both guides. DOM-only overlay must
    // not be present in the pixels captured for package and WeChat delivery.
    const art=q('[data-preview=wide]'),bounds=await art.boundingBox();
    const selected=q('.cd-outline');
    const from=await selected.boundingBox();
    const cx=bounds.x+bounds.width/2,cy=bounds.y+bounds.height/2;
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();await page.mouse.move(cx+1,cy+1,{steps:6});
    await q('[data-guide=x]:visible').waitFor();await q('[data-guide=y]:visible').waitFor();
    await ready();await shot('alignment');
    const preview=()=>art.evaluate(c=>c.toDataURL('image/jpeg',.97));
    const pixels=await preview();
    await page.mouse.up();
    await q('[data-guide=x]').waitFor({state:'hidden'});
    assert.ok((await preview())===pixels);
    assert.equal(await option('x').inputValue(),'50');assert.equal(await option('y').inputValue(),'50');
    await art.press('Shift+ArrowRight');await ready();
    assert.ok((await selected.boundingBox()).x>cx-from.width/2);
    await click('#cdUndo');await ready();assert.ok((await preview())===pixels);
    await action('duplicate');
    await click('[data-toggle-layer="1"]');await ready();assert.ok((await preview())===pixels);
    await click('[data-toggle-layer="1"]');
    await action('delete');await click('#cdUndo');assert.equal(await q('[data-layer]').count(),2);
    await click('#cdRedo');assert.equal(await q('[data-layer]').count(),1);
    await action('down');
    assert.equal(await q('#cdLayers > :first-child').getAttribute('data-main-heading'),'');
    await action('up');await action('down');
    await set('x',7);await set('y',10);await set('width',460);
    await add('ellipse');
    await set('x',88);await set('y',80);await set('stroke',6);
    await click('[data-toggle-layer="1"]');
    await add('text');
    await option('text').fill(label);
    await set('size',40);await set('x',9);await set('y',12);await option('face').selectOption('song');
    await option('weight').selectOption('800');await option('align').selectOption('center');
    await ready();
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await layout();await shot(width+'-wide');
      await side('square');await layout();await side('wide');
    }
    await action('other');await ready();
    assert.ok(await q('[data-preview=square]').isVisible());
    assert.equal(await q('[data-layer]').count(),1);
    await option('text').fill('海岸讲堂');
    await click('[data-center=x]');await set('y',5);await set('x',8);await set('color','#143c38');await ready();
    await layout();await shot('980-square');
    await side('wide');assert.equal(await option('text').inputValue(),label);
    await panel('templates');
    await q('#cdTemplateName').fill('周日简报');await click('#cdStore');
    assert.equal(await q('[data-use-template]').count(),1);
    await q('#cdTemplateName').fill('周日简报');await click('#cdStore');
    assert.match(await q('#cdTemplateStatus').textContent(),/同名/);
    await layout();await shot('980-templates');
    const templates=await page.evaluate(k=>localStorage.getItem(k),key);
    assert.doesNotMatch(templates,/旧稿|小屿|海岸|大模型|isle|png|data:|asset|focus|photo|zoom|"text":|"title":|"subtitle":/);
    assert.equal(JSON.parse(templates)[0].wide.layers.length,3);
    const before=await preview();
    await apply();
    const saved=await read();
    assert.equal(saved.title,title);assert.equal(saved.wide.title,title);
    assert.equal(saved.wide.zoom,139);assert.equal(saved.square.zoom,100);
    assert.deepEqual(saved.wide.layers.map(item=>item.kind),['rect','ellipse','text']);
    assert.equal(saved.wide.titleDepth,1);assert.equal(saved.wide.layers[1].hidden,true);
    assert.equal(saved.wide.layers[2].text,label);assert.equal(saved.square.layers[0].text,'海岸讲堂');
    assert.ok(await page.evaluate(url=>draft.covers.wide.dataUrl===url,before));
    const proof=await page.evaluate(async()=>{
      const doc=await library.read(draft.id);
      const copy=readProject(JSON.stringify({format:papersailCore.projectFormat,article:papersailCore.portableArticle(doc,'handoff')}));
      const {wide,square}=copy.covers,prepared=await prepareCover(copy);
      const same=copy.assets[wide.asset].dataUrl===doc.assets[wide.asset].dataUrl&&wide.asset===square.asset;
      const articleTitle=copy.title;
      await openDraft(copy);
      return [wide.design,square.design,same,articleTitle,prepared.mode,prepared.width,prepared.height];
    });
    assert.deepEqual(proof,[saved.wide,saved.square,true,title,'dual',2680,800]);
    await open();await panel('layers');await ready();
    assert.equal(await option('text').inputValue(),label);assert.ok((await preview())===before);
    await option('text').fill('交接后再编辑');
    await apply();const next=await read();
    assert.equal(next.wide.layers[2].text,'交接后再编辑');assert.deepEqual(next.square,saved.square);
    // Use the persisted recipe on an unrelated draft in a freshly loaded UI.
    await page.reload();
    await page.evaluate(()=>openDraft(createDraft({title:'另一篇文章',blocks:[block('p','新稿')]})));
    await open();await panel('templates');
    await click('[data-use-template]');await ready();
    await panel('text');assert.equal(await heading(),'另一篇文章');
    await panel('layers');assert.equal(await q('[data-layer]').count(),3);
    assert.equal(await option('text').inputValue(),'');
    await option('text').fill('新一期');
    await panel('templates');await click('[data-use-template]');await ready();
    await panel('layers');assert.equal(await option('text').inputValue(),'新一期');
    await apply();
    const clean=await read();
    assert.doesNotMatch(JSON.stringify(clean),/旧稿|小屿|海岸|大模型|isle|交接后/);
    assert.equal(clean.wide.photo,false);assert.equal(clean.wide.zoom,100);
    assert.equal(clean.wide.layers[0].width,460);assert.equal(clean.wide.titleDepth,1);
    assert.equal(clean.square.layers[0].text,'');
    assert.equal(await page.evaluate(()=>Object.keys(draft.assets).length),2);
    await open();await panel('templates');await click('[data-remove-template]');await click('[data-remove-template]');
    assert.equal(await q('[data-use-template]').count(),0);
    await page.evaluate(k=>localStorage.setItem(k,'{"unreadable":true}'),key);
    await q('#cdTemplateName').fill('不能覆盖原有数据');await click('#cdStore');
    assert.match(await q('#cdTemplateStatus').textContent(),/无法保存/);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'{"unreadable":true}');
    await page.evaluate(k=>localStorage.removeItem(k),key);
    await panel('layers');
    await option('text').fill('文本 <em>和标签</em>');
    assert.equal(await q('#cdLayers em').count(),0);
    await add('rect');
    for(let count=4;count<24;count++)await action('duplicate');
    await ready();await layout();
    assert.equal(await q('[data-layer]').count(),24);
    assert.equal(await q('[data-add-layer]:disabled').count(),3);
    assert.ok(await q('[data-layer-action=duplicate]').isDisabled());
    await click('#cdUndo');
    assert.equal(await q('[data-layer]').count(),23);
    assert.ok(await q('[data-layer-action=duplicate]').isEnabled());
    await click('header [data-close]');
    // Invalid editable data never replaces an existing rendered cover silently.
    await page.evaluate(async()=>{
      const copy=readProject(JSON.stringify({format:papersailCore.projectFormat,article:papersailCore.portableArticle(draft,'handoff')}));
      copy.covers.wide.design.layers[0].color='red;bad-property:1';
      await openDraft(copy);
    });
    await open();
    assert.ok(!await q('[data-apply=wide]').isChecked());
    assert.ok(await q('[data-apply=square]').isChecked());
    await click('header [data-close]');
    assert.deepEqual(errors,[]);
    console.log('Cover layers passed: independent sizes, snapping, order, visibility, copy, history, local templates, handoff and dual export.');
  }catch(error){
    await shot('failure');console.error(errors,await q('.cd-note').allTextContents());throw error;
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
