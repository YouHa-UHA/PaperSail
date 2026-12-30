// Isolated browser storage, no real AI config or WeChat. The desktop transport
// and the real rendered PNG are covered by agent-mac.cjs.
'use strict';
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
async function test(){
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    const page=await browser.newPage({offline:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await page.waitForSelector('#trySample');
    await page.evaluate(async()=>{
      window.papersail={onAgent:async fn=>{window.sendTool=fn;}};
      startAgent();
      const ref={...window.sampleArticle.assets.portrait};
      const img=new Image();
      img.src=ref.dataUrl;
      await img.decode();
      ref.width=img.naturalWidth;
      ref.height=img.naturalHeight;
      const doc=createDraft({
        title:'仅预览选择范围',assets:{a:ref,b:ref},
        blocks:[
          {id:'p1',type:'p',text:'保留手改',rich:{source:'保留手改',runs:[{text:'保留',marks:['underline']},{text:'手改',marks:[]}] }},
          {id:'p2',type:'p',text:'未选择的文字'},
          {...papersailLayouts.make({preset:'quote',values:{text:'排版组件文本',source:'出处'}}),id:'l1'},
          {id:'i1',type:'interactive',effect:'gallery',text:'图集',pictures:['a','b','a']},
          {id:'imA',type:'image',asset:'a',text:'第一张',originalAsset:'b',frame:'square'},
          {id:'imB',type:'image',asset:'b',text:'第二张'}
        ]
      });
      await openDraft(doc);
      await save();
      window.testSelection={blockIds:['p1','l1','i1'],text:'保留'};
      window.staged=[];
      window.liveStudio=window.paperStudio;
      window.paperStudio={
        ...window.paperStudio,
        invalidate(){},inspect(){},release(){},refresh(){},
        selection:()=>testSelection,
        propose:value=>{if(window.mockBusy)return false;staged.push(value);return true;}
      };
    });
    const call=(tool,params={},connected=true)=>page.evaluate(
      job=>window.sendTool(job),{tool,params,connected,fingerprint:JSON.stringify([tool,params])});
    const snapshot=()=>page.evaluate(async()=>({
      blocks:draft.blocks,revision:draft.revision,previous:past.length,saved:(await library.read(draft.id)).blocks,
      receipt:!!(await library.receipt('design1'))
    }));
    const baseline=await snapshot();
    const trial=(await call('list_components')).style.trialDecoration;
    const api=require('../desktop/papersail.cjs').tools.find(t=>t.name==='propose_layouts');
    const spec=api.inputSchema.properties.variants.items.properties.changes.items.properties.decoration.properties;
    for(const [key,value] of Object.entries(trial.text)){
      if(Array.isArray(value))assert.deepEqual(spec[key].enum??[spec[key].minimum,spec[key].maximum],value);
      else assert.ok(spec[key].pattern,key+' requires a strict color format');
    }
    assert.deepEqual(trial.text.weight,[400,500,600,700,800]);
    assert.ok(trial.text.rule.includes('bookends'));
    await assert.rejects(call('get_selection',{},false),/连接/);
    const selection=await call('get_selection');
    assert.equal(selection.selectedText,'保留');
    assert.deepEqual(selection.blockIds,['p1','l1','i1']);
    assert.deepEqual(selection.blocks.map(b=>b.type),['p','layout','interactive']);
    assert.ok(!JSON.stringify(selection).includes('data:image'));
    const {id,revision,blockIds}=selection;
    const request={id,revision,blockIds,requestId:'design1',variants:[
      {name:'版式一',changes:[{blockId:'p1',center:true,custom:{size:18}},{blockId:'l1',color:'#A85342'}]},
      {name:'版式二',changes:[{blockId:'p1',type:'quote'},{blockId:'i1',effect:'fade',pictures:['a','a','b']}]},
      {name:'版式三',changes:[{blockId:'p1',right:true,decoration:{rule:'bookends',tracking:2,color:'#A85342',accent:'#406A7A',before:17,gap:8,weight:700}}]}
    ]};
    const send=(p={})=>call('propose_layouts',{...request,...p});
    await assert.rejects(call('propose_layouts',request,false),/连接/);
    await assert.rejects(send({revision:'stale'}),/revision/);
    await assert.rejects(send({blockIds:['p1','p2']}),/选择范围/);
    await assert.rejects(send({variants:[]}),/1–3/);
    await assert.rejects(send({variants:[...request.variants,request.variants[0]]}),/1–3/);
    await assert.rejects(send({variants:[request.variants[0],request.variants[0]]}),/不重复/);
    await assert.rejects(send({variants:[{name:'<script>',changes:[{blockId:'p1',right:true}]}]}),/方案名/);
    for(const [patch,error] of [
      [{blockId:'p2',center:true},/blockId/],
      [{blockId:'p1',custom:{size:48}},/size/],
      [{blockId:'p1',center:true,right:true},/center/],
      [{blockId:'p1',type:'html'},/文字类型/],
      [{blockId:'p1',decoration:{width:40}},/decoration/],
      [{blockId:'p1',decoration:{gap:90}},/样式属性/],
      [{blockId:'p1',decoration:{accent:'#fff;background:red'}},/样式属性/],
      [{blockId:'p1',decoration:{weight:510}},/样式属性/],
      [{blockId:'p1',decoration:{before:-4}},/样式属性/],
      [{blockId:'p1',decoration:{rule:'raw'}},/样式属性/],
      [{blockId:'p1',text:'改写'},/局部试排/],
      [{blockId:'p1',html:'<script>'},/局部试排/],
      [{blockId:'p1',op:'delete'},/局部试排/],
      [{blockId:'l1',color:'invalid'},/颜色/],
      [{blockId:'i1',effect:'toggle'},/不可使用/],
      [{blockId:'i1',effect:'tapFold'},/手动/],
      [{blockId:'i1',pictures:['a','b','b']},/顺序/],
      [{blockId:'i1',pictures:['a','b','c']},/顺序/]
    ]) await assert.rejects(send({variants:[request.variants[0],{name:'无效方案',changes:[patch]}]}),error);
    await page.evaluate(()=>window.mockBusy=true);
    await assert.rejects(send(),/操作/);
    await page.evaluate(()=>window.mockBusy=false);
    assert.equal(await page.evaluate(()=>staged.length),0);
    const proposal=await send();
    assert.equal(proposal.saved,false);
    assert.equal(proposal.available,true);
    assert.deepEqual(proposal.variants.map(v=>v.variant),[1,2,3]);
    assert.equal((await send()).replayed,true);
    await assert.rejects(send({variants:[request.variants[1]]}),/requestId/);
    const variants=await page.evaluate(()=>staged[0].variants);
    assert.equal(await page.evaluate(()=>staged.length),1);
    assert.equal(variants[0].blocks[0].custom.size,18);
    assert.equal(variants[0].blocks[2].layout.color.toUpperCase(),'#A85342');
    assert.equal(variants[1].blocks[0].type,'quote');
    assert.deepEqual(variants[1].blocks[3].pictures,['a','a','b']);
    assert.equal(variants[1].blocks[3].effect,'fade');
    assert.equal(variants[2].blocks[0].right,true);
    assert.equal(variants[2].blocks[0].decoration.tracking,2);
    for (const variant of variants) {
      assert.deepEqual(variant.blocks[1],baseline.blocks[1]);
      assert.deepEqual(variant.blocks[0].rich,baseline.blocks[0].rich);
    }
    // A UI copy can never mutate the saved article or the preview cache.
    await page.evaluate(()=>{staged[0].variants[0].blocks[0].text='界面副本';});
    const preview={id,revision,proposalId:proposal.proposalId,variant:1};
    const png=await call('preview_article',preview);
    const previewStyles=(await call('preview_article',{...preview,variant:3})).markup.html;
    assert.match(previewStyles,/font-weight:\s*700/);
    assert.match(previewStyles,/margin-top:\s*17px/);
    assert.match(previewStyles,/linear-gradient\(#406A7A/i);
    assert.match(png.markup.html,/保留/);
    assert.match(png.markup.html,/text-align:center/);
    assert.match(png.markup.html,/排版组件文本/);
    assert.doesNotMatch(png.markup.html,/界面副本|未选择的文字|仅预览选择范围/);
    await assert.rejects(call('preview_article',{...preview,variant:0}),/variant/);
    await assert.rejects(call('preview_article',{...preview,sampleId:'brief'}),/variant/);
    await assert.rejects(call('preview_article',{...preview,view:'wide'}),/variant/);
    await assert.rejects(call('preview_article',{...preview,revision:'stale'}),/revision/);
    await assert.rejects(call('preview_article',preview,false),/连接/);
    await page.evaluate(id=>window.paperLayoutProposals.dismiss(id),proposal.proposalId);
    await assert.rejects(call('preview_article',preview),/失效/);
    assert.equal((await send()).available,false);
    assert.deepEqual(await snapshot(),baseline);
    assert.equal(await page.evaluate(()=>staged.length),1);
    await page.evaluate(()=>window.testSelection={blockIds:['imA','imB']});
    const reorder=order=>send({requestId:'reorder',blockIds:['imA','imB'],variants:[{
      name:'图片重排',imageOrder:order,changes:[{blockId:'imA',decoration:{width:78,radius:10}}]
    }]});
    await assert.rejects(reorder(['imB','imB']),/imageOrder/);
    await assert.rejects(reorder(['imA','p1']),/imageOrder/);
    const swapped=await reorder(['imB','imA']);
    const pair=await page.evaluate(()=>staged[1].variants[0].blocks.slice(-2));
    assert.deepEqual(pair[0],baseline.blocks.at(-1));
    assert.deepEqual(pair[1],{...baseline.blocks.at(-2),decoration:{width:78,radius:10}});
    await page.evaluate(id=>{
      window.paperLayoutProposals.dismiss(id);
      window.testSelection={blockIds:['p1','l1','i1']};
    },swapped.proposalId);
    assert.deepEqual(await snapshot(),baseline);
    const next=await send({requestId:'design2'});
    await page.evaluate(()=>{
      draft.blocks[1].text='人工新稿';
      draft.blocks[0].arrangement=draft.blocks[1].arrangement={kind:'timeline',group:'previous-group'};
      changed();
    });
    await assert.rejects(send({requestId:'design3'}),/revision/);
    await page.evaluate(()=>save());
    await assert.rejects(call('preview_article',{...preview,proposalId:next.proposalId}),/revision/);
    assert.equal((await snapshot()).saved[1].text,'人工新稿');
    const nextRevision=(await snapshot()).revision;
    const fresh={id,revision:nextRevision,requestId:'safe-part',name:'个人排法',blockIds:['p1','p2','l1','i1']};
    await assert.rejects(call('save_component',fresh,false),/连接/);
    await assert.rejects(call('save_component',{...fresh,blockIds:['p1','l1']}),/连续/);
    await assert.rejects(call('save_component',{...fresh,blockIds:['p1','p1']}),/连续/);
    await assert.rejects(call('save_component',{...fresh,name:' '}),/名称/);
    const saved=await call('save_component',fresh);
    assert.deepEqual(saved.slots.map(s=>s.type),['p','p','layout','interactive']);
    assert.deepEqual(saved.slots[0].arrangement,{kind:'timeline',group:1});
    assert.deepEqual(saved.slots[1].arrangement,saved.slots[0].arrangement);
    assert.doesNotMatch(JSON.stringify(saved),/previous-group|保留手改|人工新稿|排版组件文本|data:image|requestId|fingerprint/);
    assert.deepEqual((await call('list_components',{},false)).personal,[]);
    assert.deepEqual((await call('list_components')).personal,[saved]);
    const use={type:'part',partId:saved.partId,items:[{text:'A'},{text:'B'},
      {values:{text:'新内容'}},{pictures:['b','a']}]};
    const insert=(part,requestId='part-insert',connected=true)=>call('update_article',{id,revision:nextRevision,requestId,
      changes:[{op:'insert',afterId:'p1',block:part},{op:'insert',afterId:'p1',block:{type:'h2',text:'C'}}]},connected);
    await assert.rejects(insert(use,'part-insert',false),/连接/);
    await assert.rejects(insert({...use,items:[]}),/位置/);
    await assert.rejects(insert({...use,items:[...use.items.slice(0,3),{pictures:['a','missing']}]}),/素材/);
    await assert.rejects(insert({...use,items:[{text:'A',html:'x'},...use.items.slice(1)]}),/字段/);
    await assert.rejects(insert({...use,items:[...use.items.slice(0,2),{values:{link:'x'}},use.items[3]]}),/values/);
    const original=(await snapshot());
    assert.equal(original.revision,nextRevision);
    await page.evaluate(()=>document.activeElement?.blur());
    await insert(use);
    const inserted=(await snapshot()).saved;
    // The original two-step timeline is one insertion target even when
    // afterId points at its first member. Both insertions follow its tail.
    assert.deepEqual(inserted.slice(0,2),original.saved.slice(0,2));
    assert.deepEqual(inserted.slice(0,2).map(b=>b.id),['p1','p2']);
    assert.deepEqual(inserted.slice(2,7).map(b=>b.type),['p','p','html','interactive','h2']);
    assert.deepEqual(inserted.slice(2,4).map(b=>b.text),['A','B']);
    assert.equal(inserted[2].arrangement.kind,'timeline');
    assert.notEqual(inserted[2].arrangement.group,'previous-group');
    assert.deepEqual(inserted[2].arrangement,inserted[3].arrangement);
    assert.equal(inserted[6].text,'C');
    assert.deepEqual(inserted.slice(7),original.saved.slice(2));
    assert.equal((await insert(use)).replayed,true);
    // A real inspector / agent / inspector round trip. The first heading
    // inherits a size from the article base, independent of the body setting.
    const typed=await page.evaluate(async()=>{
      window.paperStudio=window.liveStudio;
      const doc=createDraft({title:'样式交接',blocks:[
        {id:'heading',type:'h2',text:'沿河而下'},
        {id:'body',type:'p',text:'一只小船靠岸了。'},
        {id:'manual',type:'p',text:'作者改过这一段。',decoration:{size:20,before:8,color:'#14675F'}},
        {id:'note',type:'quote',text:'引文保持原样'}
      ]});
      await openDraft(doc);
      paperStudio.bodyStyle({size:17,line:2,gap:22,inset:14,face:'song'});
      await save();
      document.activeElement?.blur();
      return {id:doc.id};
    });
    const get=()=>call('get_article',typed);
    const css=selector=>page.locator(selector).evaluate(n=>{
      const s=getComputedStyle(n);
      return {size:s.fontSize,gap:s.marginBottom,color:s.color,face:s.fontFamily,inset:s.marginLeft};
    });
    const before=await get(),chosen=await call('get_selection');
    assert.deepEqual(before.style,chosen.style);
    assert.deepEqual(before.classStyles,chosen.classStyles);
    assert.equal(before.style.size,17);assert.equal(before.baseStyle.size,16);
    assert.equal(before.style.line,2);assert.equal(before.classStyles.p.line,2);
    const heading=await css('[data-id=heading].block h2'),note=await css('[data-id=note].block p');
    const metrics={size:18,line:1.95,gap:16,inset:8,face:'sans'};
    const change=async(requestId,patch)=>{
      const revision=(await get()).revision;
      await page.evaluate(()=>document.activeElement?.blur());
      return call('update_article',{...typed,revision,requestId,...patch});
    };
    await change('handoff-style',{style:metrics});
    const read=await get();
    assert.deepEqual(read.style,{...before.style,...metrics});
    assert.deepEqual(read.baseStyle,before.baseStyle);
    assert.deepEqual(read.classStyles.p,metrics);
    assert.deepEqual(await css('[data-id=heading].block h2'),heading);
    assert.deepEqual(await css('[data-id=note].block p'),note);
    const body=await css('[data-id=body].block p');
    assert.equal(body.size,'18px');assert.equal(body.gap,'16px');
    assert.equal(body.inset,'8px');assert.ok(body.face.includes('PingFang SC'));
    assert.equal((await css('[data-id=manual].block p')).size,'20px');
    await page.evaluate(()=>papersailWriting.focus('manual',0));
    const selected=await call('get_selection');
    assert.deepEqual(selected.blockIds,['manual']);
    const trialChange={id:selected.id,revision:selected.revision,requestId:'manual.guard',
      blockIds:selected.blockIds,variants:[{name:'段落试排',changes:[{blockId:'manual',custom:{size:15},decoration:{weight:700}}]}]};
    await call('propose_layouts',trialChange);
    await page.click('#layoutNotice');
    assert.equal(await page.isChecked('#psKeep'),true);
    assert.equal((await css('[data-line=manual] p')).size,'20px');
    assert.equal(await page.locator('[data-line=manual] p').evaluate(n=>getComputedStyle(n).fontWeight),'700');
    await page.uncheck('#psKeep');assert.equal((await css('[data-line=manual] p')).size,'15px');
    await page.click('#psApply');await page.waitForSelector('#article:visible');await page.evaluate(()=>save());
    const accepted=(await get()).blocks.find(b=>b.id==='manual');
    assert.equal(accepted.custom.size,15);
    assert.deepEqual(accepted.decoration,{color:'#14675F',before:8,weight:700});
    await page.click('#undo');await page.evaluate(()=>save());
    assert.deepEqual((await get()).blocks,read.blocks);
    await change('manual-set',{changes:[{blockId:'manual',custom:{size:19,line:2}}]});
    assert.equal((await css('[data-id=manual].block p')).size,'19px');
    assert.deepEqual((await get()).blocks[2].decoration,{before:8,color:'#14675F'});
    await change('manual-reset',{changes:[{blockId:'manual',custom:null}]});
    assert.equal((await css('[data-id=manual].block p')).size,'18px');
    await page.evaluate(async()=>{
      mutate(()=>{draft.style=papersailCore.design.mergeScheme(draft.style,papersailCore.design.schemes.letter.style,'headings');});
      await save();
    });
    await change('manual-tone',{style:{color:'#002233'}});
    assert.equal((await css('[data-id=heading].block h2')).color,'rgb(0, 34, 51)');
    assert.equal((await css('[data-id=manual].block p')).color,'rgb(20, 103, 95)');
    await page.evaluate(()=>document.body.classList.add('browsing'));
    await assert.rejects(call('get_selection'),/打开/);
    assert.deepEqual(errors,[]);
    console.log('PASS: selection scope, local variants, isolated preview, dismissal, retry, conflicts, authorization, personal components, AI and manual style round trip.');
  } finally {await browser.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});
