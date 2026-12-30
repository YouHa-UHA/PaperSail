// Disposable browser storage and socket. Neither a running app nor WeChat is used.
'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs/promises');
const {tmpdir}=require('node:os');
const net=require('node:net');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {tools,describeRuntime}=require('../desktop/papersail.cjs');
const {version}=require('../desktop/package.json');
const {stable,experimental}=require('../extension/effects.js');

async function run(env,command,args={},failure=false) {
  const mcp=command==='mcp';
  const proc=spawn(process.execPath,[resolve(__dirname,'../desktop/papersail.cjs'),command,...(mcp?['other']:[])],
    {env,windowsHide:true});
  const output=[],errors=[];
  proc.stdout.on('data',chunk=>output.push(chunk));
  proc.stderr.on('data',chunk=>errors.push(chunk));
  const request=mcp?{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_capabilities',arguments:args}}:args;
  proc.stdin.end(JSON.stringify(request)+'\n');
  const [status]=await once(proc,'close');
  assert.equal(status,failure&&!mcp?1:0,Buffer.concat(errors).toString());
  const reply=JSON.parse(Buffer.concat(status?errors:output).toString());
  if (mcp) {
    assert.equal(Boolean(reply.result.isError),failure);
    return failure?reply.result.content[0].text:JSON.parse(reply.result.content[0].text);
  }
  assert.equal(reply.ok,!failure,reply.error);
  return failure?reply.error:reply.data;
}

async function main() {
  const dir=await fs.mkdtemp(join(tmpdir(),'papersail-caps-'));
  const {socket,env,greet}=await require('./windows-ai-fixture.cjs')(dir,'test.sock');
  let browser,server;
  try {
    browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
    const page=await browser.newPage({offline:true});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(resolve(__dirname,'../extension/index.html')).href);
    await page.click('#trySample');
    await page.waitForSelector('#article img');
    await page.evaluate(()=>{
      window.papersail={onAgent:async fn=>{window.dispatchAgent=fn;}};
      startAgent();
    });
    const snapshot=()=>page.evaluate(async()=>({id:draft.id,list:await library.list()}));
    server=net.createServer(client=>{
      greet(client);
      let input='';
      client.setEncoding('utf8');
      client.on('data',async chunk=>{
        input+=chunk;
        if (!input.endsWith('\n')) return;
        const {tool,arguments:params}=JSON.parse(input);
        try {
          let data=await page.evaluate(job=>window.dispatchAgent(job),{tool,params,fingerprint:input});
          if (tool==='get_capabilities') data=describeRuntime(data,version);
          client.end(JSON.stringify({ok:true,data})+'\n');
        } catch (e) {
          client.end(JSON.stringify({ok:false,error:e.message.replace(/^page\.evaluate: Error: /,'')})+'\n');
        }
      });
    });
    server.listen(socket);
    await once(server,'listening');
    const call=(...args)=>run(env,...args);
    const before=await snapshot();
    const caps=await call('get_capabilities');
    assert.equal(caps.version,version);
    assert.equal(caps.connectorVersion,version);
    assert.deepEqual(caps,await call('mcp'));
    assert.equal(caps.tools.length,22);
    assert.deepEqual(caps.tools.map(t=>t.name),tools.map(t=>t.name));
    assert.equal(caps.tools.find(t=>t.name==='get_capabilities').readOnly,true);
    assert.equal(caps.tools.find(t=>t.name==='get_selection').readOnly,true);
    assert.equal(caps.tools.find(t=>t.name==='propose_layouts').readOnly,false);
    assert.equal(caps.articles.selection.maxVariants,3);
    assert.deepEqual(caps.articles.selection.previewParams,['id','revision','proposalId','variant']);
    assert.deepEqual(caps.components,await call('list_components'));
    assert.deepEqual(caps.templates,(await call('list_templates')).templates);
    assert.deepEqual(caps.components.effects.map(e=>e.id),stable);
    assert.deepEqual(caps.compatibility.passed,stable);
    assert.deepEqual(caps.compatibility.blocked.map(t=>t.id),experimental);
    assert.ok(caps.compatibility.blocked.every(t=>stable.includes(t.alternative)));
    assert.equal(caps.articles.wechatAccess,false);
    assert.deepEqual(caps.components.style.faces,['sans','song']);
    assert.deepEqual(caps.components.style.custom,['size','line','gap','indent']);
    assert.ok(!caps.tools.some(t=>t.name==='submit_for_review'));
    assert.ok(!caps.articles.stages);
    assert.ok(caps.articles.blockFields.p.includes('custom'));
    assert.equal(caps.limits.assetsBytes,40*1024*1024);
    assert.deepEqual(caps.limits.coverRatios,{wide:2.35,square:1});
    assert.ok(caps.components.safeHtml.properties.includes('padding-left'));
    assert.ok(!caps.components.safeHtml.properties.includes('position'));
    assert.equal(caps.components.style.ranges.line.step,.05);
    assert.equal(caps.preview.width.min,320);
    assert.equal(caps.preview.width.max,500);
    assert.match(await call('mcp',{id:before.id},true),/未支持/);
    assert.match(await call('get_capabilities',{id:before.id},true),/未支持/);
    assert.deepEqual(before,await snapshot());
    const input={requestId:'test',title:'【待确认】',digest:'【配图】',blocks:[
      {type:'p',text:'【待确认】 【待插图】 【待插入组件】'},
      {type:'html',html:'<p style="padding:2px;border:1px solid red;position:fixed">【待确认】</p>'}
    ]};
    const initial=await call('create_article',input);
    assert.equal(initial.valid,true);
    const {id,revision}=initial;
    const doc=await call('get_article',{id});
    assert.equal(doc.blocks[0].text,input.blocks[0].text);
    assert.match(doc.blocks[1].html,/padding: 2px/);
    assert.doesNotMatch(doc.blocks[1].html,/position/);
    const legacyRequest={requestId:'review',id,revision};
    const capture=()=>page.evaluate(async id=>({doc:await library.read(id),list:await library.list(),previous:await library.previous(id),
      receipt:await library.receipt('review'),notice:document.querySelector('#agentNotice').innerHTML}),id);
    const original=await capture();
    assert.match(await call('submit_for_review',legacyRequest,true),/未知工具/);
    assert.equal((await call('validate_article',{id})).revision,revision);
    assert.deepEqual(await capture(),original);

    // Simulate a manual inline edit on the shared draft with no UI automation.
    const first=await call('create_article',{requestId:'custom.new',title:'局部排版',style:{face:'song'},blocks:[
      {type:'p',text:'手动内容',custom:{line:1.8,indent:false},center:true},{type:'p',text:'第二段'}]});
    const blockId=first.blocks[0].id;
    const read=()=>call('get_article',{id:first.id});
    const rich={source:'手动内容',runs:[{text:'手动',marks:['underline']},{text:'内容',marks:[]}]};
    await page.evaluate(async({id,rich})=>{
      const doc=await library.read(id);
      doc.blocks[0].rich=rich;
      await library.put(doc);
    },{id:first.id,rich});
    const pin=await read();
    assert.equal(pin.style.face,'song');
    assert.equal(pin.blocks[0].center,true);
    assert.deepEqual(pin.blocks[0].rich,rich);
    const patch={id:pin.id,revision:pin.revision,requestId:'custom.patch',style:{color:'#1155AA'},
      changes:[{blockId,custom:{gap:0,size:17},right:true},{blockId:pin.blocks[1].id,text:'第二段已改'}]};
    await call('update_article',patch);
    assert.equal((await call('update_article',patch)).replayed,true);
    const next=await read();
    assert.equal(next.style.face,'song');
    assert.equal(next.blocks[0].right,true);
    assert.ok(!next.blocks[0].center);
    assert.deepEqual(next.blocks[0].custom,{size:17,line:1.8,gap:0,indent:false});
    assert.deepEqual(next.blocks[0].rich,rich);
    const preview=await call('preview_article',{id:first.id});
    for (const part of ['text-align:right','font-size:17px','line-height:1.8','text-indent:0','Songti SC','<u>手动</u>内容'])
      assert.ok(preview.markup.html.includes(part),part);
    const target={id:first.id,revision:next.revision};
    for (const [i,delta] of [{custom:{size:99}},{custom:{line:1.78}},{custom:{gap:3}},{custom:{inset:10}},
      {custom:{indent:1}},{custom:{}},{right:true,center:true},{center:1},{right:'x'}].entries()) {
      const error=await call('update_article',{...target,requestId:'custom.bad.'+i,title:'不保存',changes:[{blockId,...delta}]},true);
      assert.match(error,/size|line|gap|custom|indent|center|right/);
    }
    assert.match(await call('update_article',{...target,requestId:'face.bad',style:{face:'bad'}},true),/face/);
    assert.match(await call('update_article',{...patch,requestId:'stale'},true),/revision/);
    assert.deepEqual(await read(),next);
    const replace=await call('update_article',{...target,requestId:'custom.replace',changes:[{blockId,block:{type:'h2',text:'标题'}}]});
    const replaced=await read();
    assert.equal(replaced.blocks[0].rich,undefined);
    assert.equal(replaced.blocks[0].right,true);
    assert.deepEqual(replaced.blocks[0].custom,next.blocks[0].custom);
    const headerHtml=(await call('preview_article',{id:first.id})).markup.html;
    assert.ok(!headerHtml.includes('font-size:17px'),'dormant body size must not style a heading');
    const back=await call('update_article',{id:first.id,revision:replace.revision,requestId:'custom.restore-p',
      changes:[{blockId,block:{type:'p',text:'标题'}}]});
    assert.deepEqual((await read()).blocks[0].custom,next.blocks[0].custom);
    assert.ok((await call('preview_article',{id:first.id})).markup.html.includes('font-size:17px'));
    await call('update_article',{id:first.id,revision:back.revision,requestId:'custom.reset',style:{face:'sans'},
      changes:[{blockId,custom:null,right:false,text:'清除排版'}]});
    const reset=await read();
    assert.equal(reset.blocks[0].custom,undefined);
    assert.ok(!reset.blocks[0].right);
    assert.equal(reset.style.face,'sans');
    assert.equal(reset.blocks[0].text,'清除排版');
    // An active text editor must win over an arriving patch.
    await page.evaluate(async id=>openDraft(await library.read(id)),reset.id);
    await page.locator('#article[contenteditable="true"]').focus();
    const busy={id:reset.id,revision:reset.revision,requestId:'edit.busy',title:'不得覆盖'};
    assert.match(await call('update_article',busy,true),/正在编辑/);
    await page.locator('#article').blur();
    assert.deepEqual(await read(),reset);
    await call('update_article',busy);
    const current=await read();
    assert.equal(current.title,busy.title);
    const dirtyResult=await page.evaluate(async params=>{
      const saved=await library.read(draft.id);
      dirty=true;
      try {
        await window.dispatchAgent({tool:'validate_article',params:{id:params.id}});
        return 'unexpected success';
      } catch(e) {
        const same=(await library.read(draft.id)).revision===saved.revision;
        return dirty && same ? e.message : 'unexpected save';
      } finally {dirty=false;}
    },{id:first.id,revision:current.revision,requestId:'dirty.legacy'});
    assert.match(dirtyResult,/revision/);
    assert.deepEqual(caps,await call('get_capabilities'));
    const race=await page.evaluate(async()=>{
      const request={tool:'save_sample',params:{name:'并发样刊',requestId:'sample-retry'},
        fingerprint:'same-operation',connected:true};
      const results=await Promise.all([dispatchAgent(request),dispatchAgent(request)]);
      const state=await library.editions();
      const saved=state.items.filter(item=>item.design.name===request.params.name);
      return {ids:results.map(item=>item.sampleId),replays:results.filter(item=>item.replayed).length,
        saved:saved.map(item=>item.id),defaultId:state.defaultId};
    });
    assert.equal(race.replays,1);
    assert.equal(race.saved.length,1);
    assert.deepEqual(race.ids,[race.saved[0],race.saved[0]]);
    assert.equal(race.defaultId,caps.defaultSampleId);
    assert.deepEqual(caps,await call('get_capabilities'),'public capabilities contain no local designs');
    const noAsset=await call('import_html',{requestId:'missing',html:'<img src="asset:missing">'},true);
    assert.match(noAsset,/缺少/);
    await page.evaluate(()=>localStorage.setItem('papersail-agent-paused','yes'));
    assert.match(await call('mcp',{},true),/已暂停/);
    assert.deepEqual(errors,[]);
    console.log('PASS: CLI and MCP capabilities, retired operation rejected, read-only validation, author text and local styles preserved, revision checks, rejected invalid formatting, missing media and paused connection.');
  } finally {
    server?.close();
    await browser?.close();
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
