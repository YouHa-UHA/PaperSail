// Black-box checks against the packaged Mac or Windows app and its own bundled CLI.
// Run with a temporary profile/socket only. There is no browser handoff.
const { _electron: electron }=require('playwright');
const assert=require('node:assert/strict');
const { execFile }=require('node:child_process');
const { promisify }=require('node:util');
const { join,resolve,dirname }=require('node:path');
const fs=require('node:fs/promises');
const run=promisify(execFile);
const net=require('node:net');
const windows=process.platform==='win32';
const resources=windows?'resources/app':'Contents/Resources/app';
let access;
async function direct(socket,tool,args={},anonymous=false) {
  const connection=windows ? await require('../windows/ai/platform.cjs').connect(socket) : net.createConnection(socket);
  connection.setTimeout(10000,()=>connection.destroy(Error('Local agent timeout')));
  connection.setEncoding('utf8');
  connection.write(JSON.stringify({tool,arguments:args,link:anonymous?undefined:access.read(socket,'cli')})+'\n');
  let message='';
  for await (const packet of connection) message+=packet;
  return JSON.parse(message);
}

function sdk() {
  return {
    Client:require('@modelcontextprotocol/sdk/client/index.js').Client,
    StdioClientTransport:require('@modelcontextprotocol/sdk/client/stdio.js').StdioClientTransport
  };
}

function verifyPng(payload,width,height) {
  const bytes=Buffer.isBuffer(payload)?payload:Buffer.from(payload,'base64');
  assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');
  const density=bytes.readUInt32BE(16)/width;
  assert.ok(density>=1);
  assert.equal(bytes.readUInt32BE(20),height*density);
  assert.ok(bytes.length>1000);
}

async function test() {
  assert.ok(process.argv[2],'Please specify the built application directory');
  const bundle=resolve(process.argv[2]);
  const command=join(bundle,windows?'bin/papersail.exe':'Contents/Resources/app/desktop/papersail');
  const desktop=require('../tools/test-desktop.cjs');
  const executablePath=desktop.executable(bundle);
  access=windows?require(join(bundle,resources,'desktop/access.cjs')):require('../desktop/access.cjs');
  const {Client,StdioClientTransport}=sdk();
  const profile=await fs.mkdtemp(join(await fs.realpath(require('node:os').tmpdir()),'ps-'));
  const socket=join(profile,'agent',windows?'endpoint.json':'papersail.sock');
  const env={...process.env,HOME:profile,...(windows?desktop.profile(profile):{PAPERSAIL_SOCKET:socket})};
  delete env.ELECTRON_RUN_AS_NODE;
  const opts={env,windowsHide:true,timeout:45000,maxBuffer:8*1024*1024};
  const errors=[];
  const client=new Client({name:'papersail-offline-test',version:'1.0.0'},{capabilities:{}});
  const transport=new StdioClientTransport({command,args:['mcp','other'],env,stderr:'pipe'});
  let app,editor,checkHosts;
  async function cli(name,args,output) {
    const {stdout}=await run(command,[name,'--json',JSON.stringify(args),...(output?['--out',output]:[])],opts);
    const response=JSON.parse(stdout);
    assert.equal(response.ok,true);
    return response.data;
  }
  async function mcp(name,args={},failure) {
    const result=await client.callTool({name,arguments:args});
    const content=result.content;
    assert.equal(content[0].type,'text');
    if (failure) {
      assert.equal(result.isError,true,'Expected rejection for '+name);
      assert.match(content[0].text,failure);
      return;
    }
    if (result.isError) throw Error(name+' failed: '+content[0].text.slice(0,200));
    const data=JSON.parse(content[0].text);
    if (name==='preview_article'||name==='preview_sample') {
      assert.equal(content[1].type,'image');
      assert.equal(content[1].mimeType,'image/png');
      verifyPng(content[1].data,data.width,data.height);
    }
    return data;
  }
  try {
    if(windows)checkHosts=await require('./windows-ai-hosts.cjs')(profile);
    app=await electron.launch({
      executablePath,env,
      args:[...(windows&&process.env.PAPERSAIL_QA_SCALE?['--force-device-scale-factor='+process.env.PAPERSAIL_QA_SCALE]:[]),
        '--user-data-dir='+profile,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
    });
    editor=await app.firstWindow();
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);
    if(windows)assert.equal(await app.evaluate(()=>process.env.PAPERSAIL_TEST_PROFILE),profile);
    else assert.equal(await app.evaluate(()=>process.env.PAPERSAIL_SOCKET),socket);
    editor.setDefaultTimeout(12000);
    editor.on('pageerror',error=>errors.push(error.message));
    editor.on('request',req=>{if (/^https?:/i.test(req.url())) errors.push('unexpected network request');});
    await editor.locator('#trySample').click();
    await editor.waitForSelector('#article img');
    if(windows) {
      const ratio=await editor.evaluate(()=>window.devicePixelRatio);
      if(process.env.PAPERSAIL_QA_SCALE)assert.equal(ratio,Number(process.env.PAPERSAIL_QA_SCALE));
      console.log('Windows Electron devicePixelRatio = '+ratio);
    }
    await editor.waitForSelector('#aiConnectEntry');
    await editor.locator('#headline').press('End');
    await editor.keyboard.insertText(' · 离线校验');
    await editor.evaluate(()=>save());
    await editor.waitForFunction(async()=> (await window.papersail.agentStatus()).status==='已就绪');
    if(windows)await require('./windows-ai-permissions.cjs')(socket);
    else {
      assert.equal((await fs.stat(dirname(socket))).mode&0o077,0);
      assert.equal((await fs.stat(socket)).mode&0o077,0);
    }
    const localId=await editor.evaluate(()=>draft.id);
    await assert.rejects(cli('list_articles',{}),/尚未启用|断开/);
    for(const name of ['other','cli']) assert.ok((await editor.evaluate(id=>window.papersail.connections.connect(id),name)).ok);
    if(windows){
      const result=await editor.evaluate(()=>window.papersail.connections.diagnose());
      assert.equal(result.ok,true,result.error);
      assert.equal(result.data.tools.length,22);
      const {data}=await editor.evaluate(()=>window.papersail.connections.inspect());
      assert.ok(Object.values(data.links).every(link=>!link.verified));
    }
    await client.connect(transport);
    await client.ping();
    assert.equal((await client.listTools()).tools.length,22);
    const caps=await mcp('get_capabilities');
    assert.equal(caps.version,require('../desktop/package.json').version);
    assert.equal(caps.connectorVersion,caps.version);
    assert.equal(caps.tools.length,22);
    assert.ok(caps.tools.find(t=>t.name==='get_capabilities'&&t.readOnly));
    assert.deepEqual(caps,await cli('get_capabilities',{}));
    assert.deepEqual(caps.components.effects.map(x=>x.id),['open','gallery','carousel','fade','magazine','static']);
    assert.equal((await mcp('list_articles')).articles[0].id,localId);
    assert.equal((await mcp('get_article',{id:localId})).id,localId);
    assert.ok((await mcp('list_templates')).templates.some(t=>t.id==='lecture'));
    assert.ok((await mcp('list_components')).types.includes('html'));

    const icon=join(bundle,resources,'extension/assets/128.png');
    const portrait=join(profile,'主讲人.jpg');
    await fs.writeFile(portrait,Buffer.from(await editor.evaluate(()=>window.sampleArticle.assets.portrait.dataUrl.split(',')[1]),'base64'));
    const p=join(profile,'request.json');
    await fs.copyFile(icon,join(profile,'标志.png'));
    const section='<section style="padding:16px;background-color:#eef5f1"><p>独立设计区域</p></section>';
    const initial={
      requestId:'cli.create',title:'纸帆写入测试',digest:'本地离线测试。',assets:{logo:{path:'标志.png'}},
      blocks:[{type:'p',text:'原稿第一段'},{type:'html',html:section},{type:'image',asset:'logo',text:'配图'}]
    };
    await fs.writeFile(p,JSON.stringify(initial));
    const created=JSON.parse((await run(command,['create_article','--file',p],opts)).stdout).data;
    const id=created.id;
    assert.ok(id && id!==localId);
    assert.equal(created.blocks.length,3);
    assert.equal(created.imageCount,1);
    const retry=JSON.parse((await run(command,['create_article','--file',p],opts)).stdout).data;
    assert.equal(retry.replayed,true);
    assert.equal(retry.id,id);
    assert.equal(retry.revision,created.revision);
    assert.equal((await mcp('list_articles')).articles.length,2);
    await mcp('create_article',{...initial,title:'不同请求',assets:{logo:{path:icon}}},/requestId/);

    const read=()=>mcp('get_article',{id});
    const first=await read();
    assert.equal(first.assets.logo.width,128);
    assert.ok(!JSON.stringify(first).includes('data:image/'));
    assert.deepEqual(first.blocks.map(b=>b.type),['p','html','image']);
    assert.match(first.blocks[1].html,/独立设计区域/);
    const blockId=first.blocks[1].id;
    await editor.evaluate(async id=>openDraft(await library.read(id)),id);
    const manual='这段由编辑手工改写，必须保留。';
    const paragraph=editor.locator('#article .block .edit').first();
    await paragraph.click();
    await editor.evaluate(()=>papersailWriting.restore({id:draft.id,selection:{type:'text',anchor:1,head:3}},true));
    assert.equal(await editor.evaluate(()=>window.getSelection().toString()),'原稿');
    const picked=await mcp('get_selection');
    assert.deepEqual(picked.blockIds,[first.blocks[0].id]);
    assert.equal(picked.selectedText,'原稿');
    assert.equal(picked.revision,first.revision);
    assert.equal((await direct(socket,'get_selection',{},true)).ok,false);
    const hints={id,revision:first.revision,requestId:'layouts.cancel',blockIds:picked.blockIds,variants:[
      {name:'引言',changes:[{blockId:picked.blockIds[0],type:'quote'}]},
      {name:'段落',changes:[{blockId:picked.blockIds[0],custom:{line:2.1},decoration:{color:'#156047'}}]}
    ]};
    const proposed=await mcp('propose_layouts',hints);
    assert.equal(proposed.saved,false);
    assert.equal((await cli('propose_layouts',hints)).replayed,true);
    const localPreview={id,revision:first.revision,proposalId:proposed.proposalId,variant:1,width:390};
    // Windows can clamp a new hidden window to a short monitor's work area.
    // Reproduce it even on a tall desktop, before the offscreen document loads.
    if(windows)await app.evaluate(({app})=>{
      app.once('browser-window-created',(_,win)=>{
        if(!win.webContents.isOffscreen())return;
        win.setContentSize(392,620);
        app.papersailShortFrame=win.getContentSize();
      });
    });
    const rendered=await mcp('preview_article',localPreview);
    assert.equal(rendered.variant,1);
    if(windows){
      assert.deepEqual([rendered.width,rendered.height],[390,900]);
      const size=await app.evaluate(({app})=>app.papersailShortFrame);
      assert.ok(size&&size[1]<900,'the short offscreen window must have been exercised');
      console.log('PASS: full 390 x 900 preview after Windows limited the initial height to',size[1]);
    }
    await editor.click('#layoutNotice');
    assert.equal(await editor.locator('.ps-trial').count(),2);
    assert.equal(await editor.locator('#psReading:visible').count(),1);
    assert.equal(await editor.isVisible('#article'),false);
    await editor.click('#psOriginal');
    assert.equal(await editor.innerText('#psCurrentView'),'原稿');
    await editor.click('#psOriginal');
    assert.equal(await editor.innerText('#psCurrentView'),'试排中');
    if (process.env.PAPERSAIL_QA_DIR)
      await editor.screenshot({path:join(process.env.PAPERSAIL_QA_DIR,'AI 局部试排.png')});
    await editor.click('#psCancel');
    await editor.waitForSelector('#layoutNotice',{state:'hidden'});
    await mcp('preview_article',localPreview,/失效|关闭/);
    assert.equal((await read()).revision,first.revision);
    await mcp('propose_layouts',{...hints,requestId:'layouts.keep'});
    await editor.click('#layoutNotice');
    await editor.click('.ps-trial[data-choice="1"] .ps-variant');
    await editor.click('#psApply');
    await editor.waitForSelector('#article:visible');
    await editor.waitForSelector('#layoutNotice',{state:'hidden'});
    const designed=await read();
    assert.equal(designed.blocks[0].custom.line,2.1);
    assert.equal(designed.blocks[0].decoration.color,'#156047');
    assert.equal(designed.blocks[0].text,first.blocks[0].text);
    assert.deepEqual(designed.blocks.slice(1),first.blocks.slice(1));
    await editor.click('#undo');
    assert.deepEqual((await read()).blocks,first.blocks);
    console.log('PASS: real editor selection, scoped MCP suggestions, PNG, cancellation, applying selected option and undo.');
    await paragraph.fill(manual);
    await editor.locator('#article').blur();
    await editor.evaluate(()=>save());
    const human=await read();
    assert.equal(human.blocks[0].text,manual);
    assert.notEqual(human.revision,first.revision);
    const change={id,requestId:'mcp.patch',revision:first.revision,
      changes:[{blockId,html:'<section style="color:#0c7258;padding:20px"><strong>修改后的版式</strong></section>'}]};
    await mcp('update_article',change,/更新|冲突|revision/);
    assert.equal((await read()).revision,human.revision);
    const changed=await mcp('update_article',{...change,revision:human.revision});
    assert.notEqual(changed.revision,human.revision);
    const check=await read();
    assert.equal(check.blocks[0].text,manual);
    assert.equal(check.blocks[1].id,blockId);
    assert.match(check.blocks[1].html,/修改后的版式/);
    assert.deepEqual(check.blocks[2],first.blocks[2]);
    assert.equal((await editor.evaluate(async id=>(await library.previous(id)).revision,id)),human.revision);
    await editor.click('#undo');
    const undone=await read();
    assert.equal(undone.blocks[0].text,manual);
    assert.equal(undone.blocks[1].html,first.blocks[1].html);
    await editor.click('#redo');
    const redone=await read();
    assert.equal(redone.blocks[0].text,manual);
    assert.equal(redone.blocks[1].html,check.blocks[1].html);

    const added=await mcp('add_assets',{id,requestId:'mcp.assets',revision:redone.revision,assets:{square:{path:icon}}});
    const covered=await mcp('set_cover',{id,requestId:'mcp.cover',revision:added.revision,covers:{square:'square'}});
    const validation=await mcp('validate_article',{id});
    assert.equal(validation.valid,true);
    assert.equal(validation.revision,covered.revision);
    assert.equal((await read()).covers.square,'square');
    const body=await mcp('preview_article',{id,width:375});
    assert.equal(body.width,375);
    assert.equal(body.view,'body');
    const out=join(profile,'preview.png');
    const cliPreview=await cli('preview_article',{id,width:390,view:'square'},out);
    assert.equal(cliPreview.output,out);
    assert.ok(!cliPreview.png);
    verifyPng(await fs.readFile(out),390,390);
    assert.equal((await mcp('validate_article',{id})).revision,covered.revision);
    assert.equal((await read()).revision,covered.revision);
    assert.notEqual(await editor.evaluate(()=>draft.stage),'review');
    const legacyCheck=await direct(socket,'submit_for_review',{id,requestId:'old.client',revision:covered.revision});
    assert.match(legacyCheck.error,/不支持/);
    assert.equal(await editor.evaluate(async()=>!!await library.receipt('old.client')),false);

    const html=await mcp('import_html',{requestId:'mcp.html',title:'导入 HTML 文稿',assets:{logo:{path:icon}},
      html:'<p>本地图片</p><img src="asset:logo"><script>window.bad = 1</script>'});
    assert.equal(html.imageCount,1);
    const imported=await mcp('get_article',{id:html.id});
    assert.doesNotMatch(JSON.stringify(imported.blocks),/window.bad|<script/);
    assert.equal(await editor.evaluate(()=>window.bad),undefined);
    await editor.evaluate(async()=>{
      const card=await paperEditions.find('card');
      await library.changeEdition({action:'add',id:'my-lecture',design:{...card,name:'本机讲堂',signature:'仅供测试'}});
    });
    const samples=await mcp('list_templates');
    assert.ok(samples.samples.some(item=>item.id==='my-lecture'&&item.hasSignature));
    const fromTemplate=await mcp('create_article',{requestId:'mcp.lecture',template:'lecture',sampleId:'my-lecture',assets:{photo:{path:portrait}},
      fields:{topic:'沿着森林小径记录四季颜色的变化',speaker:'小屿老师',date:'5月18日',time:'14:00—15:30',photo:'photo'}});
    assert.equal(fromTemplate.valid,true);
    const lecture=await mcp('get_article',{id:fromTemplate.id});
    assert.ok(lecture.covers.wide && lecture.covers.square);
    assert.equal(lecture.edition.name,'本机讲堂');
    const trial={id:lecture.id,revision:lecture.revision,sampleId:'brief',scheduleFirst:false};
    await mcp('preview_article',trial);
    await mcp('preview_article',{...trial,revision:'old'},/稿件已更新.*revision/);
    await mcp('preview_article',{...trial,sampleId:'missing'},/找不到/);
    assert.deepEqual(await mcp('get_article',{id:lecture.id}),lecture);
    assert.ok(lecture.blocks.some(b=>b.type==='profile' && b.asset==='photo'));
    for (const view of ['wide','square']) {
      const preview=await mcp('preview_article',{id:lecture.id,view,width:390});
      assert.equal(preview.view,view);
    }
    const entries=await cli('list_articles',{});
    assert.equal(entries.articles.length,4);
    assert.ok(entries.articles.some(entry=>entry.id===localId));
    assert.ok(entries.articles.some(entry=>entry.id===id && entry.revision===covered.revision));
    const stable=['open','gallery','carousel','fade','magazine','static'];
    const rejected=['toggle','switch','overlay'];
    const list=await direct(socket,'list_components');
    assert.deepEqual(list.data.effects.map(e=>e.id),stable);
    assert.deepEqual((await mcp('list_components')).effects.map(e=>e.id),stable);
    const makeBlock=effect=>({type:'interactive',effect,pictures:['a','b','c'],text:'图册'});
    for (const effect of rejected) {
      const invalid={requestId:'bad-'+effect,blocks:[makeBlock(effect)]};
      await mcp('create_article',invalid,/AI 不可使用/);
      assert.match((await direct(socket,'create_article',invalid)).error,/AI 不可使用/);
    }
    assert.equal((await mcp('list_articles')).articles.length,4);
    const good=await mcp('create_article',{title:'已通过的效果',requestId:'only-approved',
      blocks:stable.map(makeBlock),assets:{a:{path:icon},b:{path:portrait},c:{path:icon}}});
    assert.equal(good.valid,true);
    const target={id:good.id},getEffects=()=>mcp('get_article',target);
    const original=await getEffects();
    assert.deepEqual(original.blocks.map(b=>b.effect),stable);
    for (const effect of rejected) {
      const badPatch={...target,requestId:'patch-'+effect,revision:good.revision,
        title:'不应写入',changes:[{blockId:good.blocks[0].id,block:makeBlock(effect)}]};
      await mcp('update_article',badPatch,/AI 不可使用/);
      assert.match((await direct(socket,'update_article',badPatch)).error,/AI 不可使用/);
    }
    assert.deepEqual(await getEffects(),original);
    await mcp('preview_article',target);
    // Simulate a shared old draft saved with a manual lab effect, without reimporting it through AI.
    await editor.evaluate(async id=>{
      await openDraft(await library.read(id));
      mutate(()=>{ draft.blocks[0].effect='toggle'; });
      await save();
    },good.id);
    await editor.click('#aiConnectEntry');
    await editor.waitForSelector('#connectionPanel');
    assert.match((await mcp('validate_article',target)).errors.join(''),/展开与收起可改用点击展开/);
    await editor.click('#close');
    const legacy=await getEffects();
    assert.equal(legacy.blocks[0].effect,'toggle');
    assert.equal((await mcp('validate_article',target)).valid,false);
    const legacyRef={...target,revision:legacy.revision};
    assert.match((await mcp('validate_article',target)).errors.join('，'),/实验组件.*点击展开/);
    await mcp('update_article',{...legacyRef,requestId:'caption',changes:[{blockId:good.blocks[0].id,text:'New'}]},/AI 不可使用/);
    assert.deepEqual(await getEffects(),legacy);
    const edited=await mcp('update_article',{...legacyRef,requestId:'fix-digest',digest:'仅改摘要'});
    assert.equal(edited.valid,false);
    assert.deepEqual((await getEffects()).blocks,legacy.blocks);
    const fixed=await mcp('update_article',{...target,revision:edited.revision,requestId:'approved-change',
      changes:[{blockId:good.blocks[0].id,block:makeBlock('open')}]});
    assert.equal(fixed.valid,true);
    assert.deepEqual((await getEffects()).blocks,original.blocks);
    const safeReview=await mcp('validate_article',target);
    assert.equal(safeReview.revision,fixed.revision);
    await editor.click('#aiConnectEntry');
    await editor.waitForSelector('#connectionPanel');
    assert.equal(await editor.locator('#shareCurrent').count(),0);
    assert.deepEqual(await editor.evaluate(()=>Object.keys(window.papersail).sort()),
      ['agentStatus','connections','insert','inspect','navigate','onAgent','onQuit','onState','updates','windows']);
    await editor.click('#close');
    console.log('PASS: six approved effects, three refused on both transports, no partial writes, legacy preservation, technical validation failed until replacement.');
    const catalog=await mcp('list_components');
    assert.deepEqual(catalog.operations,['insert','move','delete']);
    assert.deepEqual(catalog.style.themes.map(t=>t.id),['classic','essay','event']);
    assert.equal(catalog.style.ranges.line.step,0.05);
    assert.ok(catalog.safeHtml.tags.includes('table'));
    const overflow=await mcp('import_html',{requestId:'narrow-test',title:'窄屏诊断',style:{theme:'event',indent:false},
      html:'<section style="width:340px"><p>固定宽度</p></section>'});
    assert.ok(overflow.warnings.some(w=>/320 px/.test(w)));
    const beforeFix=await mcp('get_article',{id:overflow.id});
    assert.equal(beforeFix.style.color,'#19785f');
    assert.equal(beforeFix.style.indent,false);
    for (const width of [320,390]) {
      const {layout}=await mcp('preview_article',{id:overflow.id,width});
      assert.equal(layout.width,width);
      assert.equal(layout.overflow,width===320);
    }
    const repaired=await mcp('update_article',{id:overflow.id,revision:overflow.revision,requestId:'narrow-repair',
      changes:[{blockId:overflow.blocks[0].id,html:'<section style="width:100%"><p>自适应宽度</p></section>'}]});
    assert.ok(!repaired.warnings.some(w=>/320 px/.test(w)));
    assert.equal((await mcp('preview_article',{id:overflow.id,width:320})).layout.overflow,false);

    const custom={theme:'essay',face:'song',color:'#593A29',size:17,line:1.95,gap:16,inset:14,indent:false};
    const made=await mcp('create_article',{requestId:'layout.new',title:'正文排版',digest:'本机测试。',style:custom,
      blocks:['开头','末尾','冗余文字','中段','尾注'].map(text=>({type:'p',text}))});
    const articleId={id:made.id},getLayout=()=>mcp('get_article',articleId);
    const initialLayout=await getLayout();
    assert.deepEqual(initialLayout.style,custom);
    await editor.evaluate(async id=>openDraft(await library.read(id)),made.id);
    const [a,b,c,d,z]=made.blocks.map(block=>block.id);
    const mixed={...articleId,revision:made.revision,requestId:'layout.batch',style:{theme:'event',inset:0,indent:true},
      changes:[
        {op:'insert',afterId:null,block:{type:'h2',text:'章节标题'}},
        {op:'insert',afterId:null,block:{type:'quote',text:'读者引言'}},
        {op:'move',blockId:b,afterId:d},
        {op:'delete',blockId:c},
        {blockId:z,text:'新尾注'}
      ]};
    const applied=await mcp('update_article',mixed);
    const replay=await mcp('update_article',mixed);
    assert.equal(replay.replayed,true);
    assert.equal(applied.revision,replay.appliedRevision);
    const current=await getLayout();
    assert.deepEqual(current.style,{...custom,theme:'event',color:'#19785f',inset:0,indent:true});
    assert.deepEqual(current.blocks.map(x=>x.text),['章节标题','读者引言','开头','中段','末尾','新尾注']);
    assert.deepEqual(current.blocks.slice(2).map(x=>x.id),[a,d,b,z]);
    const savedPrevious=await editor.evaluate(()=>library.previous(draft.id));
    assert.equal(savedPrevious.revision,made.revision);
    assert.deepEqual(savedPrevious.blocks.map(b=>b.id),initialLayout.blocks.map(b=>b.id));
    await editor.click('#undo');
    const restored=await getLayout();
    assert.deepEqual(restored.style,custom);
    assert.deepEqual(restored.blocks,initialLayout.blocks);
    await editor.click('#redo');
    const again=await getLayout();
    assert.deepEqual(again.style,current.style);
    assert.deepEqual(again.blocks,current.blocks);
    await mcp('update_article',{...mixed,requestId:'layout.stale'},/更新|冲突|revision/);
    const pinned={...articleId,revision:again.revision};
    for (const [i,style] of [null,{},[],{extra:3},{theme:'constructor'},{size:22.1},{line:1.77},{line:2.55},
      {face:'unknown'},{gap:3},{inset:34},{indent:0},{color:'#F00'},{color:'red;'},{color:['#567890']}].entries()) {
      const out=await direct(socket,'update_article',{...pinned,requestId:'style.bad.'+i,style,title:'错误的排版'});
      assert.equal(out.ok,false,JSON.stringify(style));
    }
    const invalid=[
      [null],[{op:'copy',blockId:a}],[{op:'move',blockId:a,afterId:a}],[{op:'move',blockId:a,afterId:'missing'}],
      [{op:'insert',block:{type:'p',text:'无锚点'}}],[{op:'insert',afterId:null,block:makeBlock('toggle')}],
      [{op:'delete',blockId:z,text:'禁止额外参数'}],[{op:'delete',blockId:a},{blockId:a,text:'冲突'}],
      [{op:'insert',afterId:null,block:{type:'p',text:'不得保存'}},{op:'move',blockId:z,afterId:'missing'}],
      again.blocks.map(x=>({op:'delete',blockId:x.id}))
    ];
    for (const [i,changes] of invalid.entries()) {
      const out=await direct(socket,'update_article',{...pinned,requestId:'op.bad.'+i,changes,style:{theme:'classic'},title:'不得保存'});
      assert.equal(out.ok,false,JSON.stringify(changes));
    }
    assert.deepEqual(await getLayout(),again);
    await mcp('update_article',{...pinned,requestId:'layout.move',changes:[{op:'move',blockId:z,afterId:null}]});
    const moved=await getLayout();
    assert.equal(moved.blocks[0].id,z);
    await mcp('update_article',{...articleId,revision:moved.revision,requestId:'layout.style',style:{line:1.85}});
    const styled=await getLayout();
    assert.deepEqual(styled.blocks,moved.blocks);
    assert.deepEqual(styled.style,{...again.style,line:1.85});
    console.log('PASS: style discovery, validation, narrow/wide preview and repair, atomic insert/move/delete, idempotence, retained edits, previous version and undo/redo.');
    const collection=await mcp('list_components');
    const tiles=await editor.evaluate(()=>papersailLayouts.all.map(d=>({type:'layout',preset:d.id,values:papersailLayouts.examples(d)})));
    assert.equal(tiles.length,10);
    assert.deepEqual(collection.layouts.map(d=>d.id),tiles.map(d=>d.preset));
    const combined=await mcp('create_article',{requestId:'ten-layouts',title:'组件回归',blocks:tiles});
    assert.equal(collection.blockContract,2);
    const outline=doc=>doc.blocks.map(({id,type,preset,storedType})=>({id,type,preset,storedType}));
    assert.ok(combined.blocks.every(b=>b.type==='layout' && b.storedType==='html'));
    const readTiles=()=>cli('get_article',{id:combined.id});
    const stored=await readTiles();
    assert.deepEqual(stored.blocks.map(({type,preset,values})=>({type,preset,values})),tiles);
    assert.deepEqual(outline(stored),outline(combined));
    const event=stored.blocks.find(b=>b.preset==='event');
    const patch={id:stored.id,revision:stored.revision,requestId:'event-adjust',changes:[
      {blockId:event.id,block:{type:'layout',preset:'event',values:{time:'13:20'}}}]};
    const result=await mcp('update_article',patch);
    const retried=await mcp('update_article',patch);
    assert.equal(retried.revision,result.revision);
    assert.equal(retried.replayed,true);
    assert.deepEqual(retried.blocks,result.blocks);
    assert.deepEqual(result.blocks,combined.blocks);
    const late=await mcp('create_article',{requestId:'ten-layouts',title:'组件回归',blocks:tiles});
    assert.equal(late.appliedRevision,combined.revision);
    assert.equal(late.revision,result.revision);
    assert.equal(late.requiresRead,true);
    assert.equal(late.blocks,undefined);
    const copy=await cli('duplicate_article',{id:stored.id,revision:result.revision,requestId:'copy-layouts'});
    assert.deepEqual(outline(copy),outline(await mcp('get_article',{id:copy.id})));
    const createdViaCli=await cli('create_article',{requestId:'ten-layouts-cli',title:'CLI 组件',blocks:tiles});
    assert.deepEqual(outline(createdViaCli),outline(await mcp('get_article',{id:createdViaCli.id})));
    const update={...patch,requestId:'event-cli',id:createdViaCli.id,revision:createdViaCli.revision,
      changes:[{...patch.changes[0],blockId:createdViaCli.blocks.find(b=>b.preset==='event').id}]};
    const cliResult=await cli('update_article',update);
    assert.deepEqual(cliResult.blocks,createdViaCli.blocks);
    assert.deepEqual((await cli('update_article',update)).blocks,cliResult.blocks);
    const cliRead=await mcp('get_article',{id:createdViaCli.id});
    assert.deepEqual(outline(cliRead),outline(cliResult));
    assert.deepEqual(cliRead.blocks.find(b=>b.preset==='event').values,{...event.values,time:'13:20'});
    const editedEvent=(await readTiles()).blocks.find(b=>b.id===event.id);
    assert.deepEqual(editedEvent.values,{...event.values,time:'13:20'});
    assert.equal(editedEvent.color,event.color);
    const narrow=await mcp('preview_article',{id:combined.id,width:320});
    assert.equal(narrow.layout.overflow,false);
    await mcp('update_article',{...patch,revision:result.revision,requestId:'invalid-fields',changes:[
      {blockId:event.id,block:{type:'layout',preset:'event',values:{unknown:'x'}}}]},/字段/);
    assert.equal((await readTiles()).revision,result.revision);
    console.log('PASS: layout discovery, MCP create, CLI read, partial field update, replay, 320px, invalid input preserves revision.');
    // Design a reusable sample via the same MCP server the bundled launchers use.
    const recipe={layout:'card',order:['intro','schedule','speaker','outline','registration'],
      appearance:{heading:'stripe',date:'badge',divider:'dots',portrait:'left',panel:'border'},
      style:{theme:'event',color:'#14675F',indent:true,size:16,line:1.85,gap:14,inset:12},
      slots:[{preset:'quote',section:'intro',at:0,color:'#9D5736'},
             {preset:'timeline',section:'outline'},{preset:'notice',section:'registration',color:'#275881'}]};
    assert.equal(caps.tools.find(t=>t.name==='save_sample').readOnly,false);
    assert.equal(caps.tools.find(t=>t.name==='preview_sample').readOnly,true);
    assert.equal(samples.sampleDesign.presets.length,10);
    const beforeDesign=(await mcp('list_articles')).total;
    const fictional=await mcp('preview_sample',{design:recipe,width:320});
    assert.equal(fictional.mode,'example');
    assert.equal(fictional.layout.overflow,false);
    assert.equal(fictional.slotFields[0].preset,'quote');
    assert.ok(fictional.slotFields[0].fields.text);
    const contents={assets:{photo:{path:portrait}},fields:{
      topic:'一块礁石的两次日出',speaker:'小屿老师',date:'5月18日',time:'06:00—07:30',photo:'photo',
      venue:'风屿岛 · 灯塔教室',intro:'昨天刚过六点，礁石上的白线还藏在海水里。今天同一时刻，白线露了出来。太阳照常升起，海水却换了位置。',
      outline:'画下水线｜在同一个取景框里画两次海岸。\n对照潮汐表｜把两条铅笔线和当天的潮时放在一起看。',
      bio:'常在清晨去岛上写生，随身带一把磨掉了刻度的木尺。',
      registration:'本期为虚构演示，不开放报名。'},
      slotValues:{0:{text:'太阳有一只钟，海也有。',source:'风屿岛观察笔记'},
        1:{title:'清晨的九十分钟',rows:'06:00｜沿窗台选一个固定视角\n06:30｜画下第二条水线\n07:00｜交换手里的两幅画'},
        2:{label:'观察工具',title:'一张纸，一支铅笔',text:'把纸对折，左右各留半页。'}}};
    const previewPath=join(profile,'潮汐课堂.png');
    const customProof=await cli('preview_sample',{...contents,design:recipe,width:390},previewPath);
    assert.equal(customProof.mode,'fields');
    assert.deepEqual(customProof.design,fictional.design);
    assert.equal(customProof.layout.overflow,false);
    assert.equal((await fs.readFile(previewPath))[0],137);
    for(const view of ['square','wide']){
      const cover=await mcp('preview_sample',{...contents,design:recipe,width:390,view});
      assert.equal(cover.height,view==='square'?390:Math.ceil(390/2.35));
    }
    assert.equal((await mcp('list_articles')).total,beforeDesign);
    assert.deepEqual((await mcp('list_templates')).samples,samples.samples);
    await mcp('preview_sample',{sampleId:'missing'},/找不到/);
    await mcp('preview_sample',{id:lecture.id},/revision/);
    await mcp('preview_sample',trial,/revision|参数/);
    await mcp('preview_sample',{design:recipe,slotValues:{3:{text:'x'}}},/序号/);
    await mcp('preview_sample',{design:recipe,slotValues:{0:{wrong:'x'}}},/字段/);
    await mcp('preview_sample',{design:recipe,slotValues:{'01':{text:'x'}}},/序号/);
    await mcp('preview_sample',{design:recipe,slotValues:{1:{title:'没有行'}}},/一行/);
    await mcp('preview_sample',{design:{style:{gap:3}}},/步长/);
    await mcp('preview_sample',{design:recipe,fields:{...contents.fields,slot0_text:'x'}},/未知讲座字段/);
    await mcp('preview_sample',{design:recipe,fields:contents.fields},/素材|图片/);
    await mcp('save_sample',{requestId:'design.invalid',name:'无效设计',design:{slots:[{section:'hero',preset:'quote',text:'x'}]}},/不支持|字段/);
    await mcp('save_sample',{requestId:'design.invalid',name:'无效设计',id:lecture.id,revision:'old'},/revision/);
    await mcp('save_sample',{requestId:'design.invalid',name:'无效设计',id:imported.id,revision:imported.revision},/HTML|讲座/);
    assert.ok(!await editor.evaluate(()=>library.receipt('design.invalid')));
    const sampleRequest={requestId:'design.issue',name:'潮汐课堂',design:fictional.design};
    await editor.evaluate(()=>paperEditions.browse());
    await editor.waitForSelector('#editionList [aria-pressed=true]');
    const savedDesign=await mcp('save_sample',sampleRequest);
    const sampleId=savedDesign.sampleId;
    await editor.waitForSelector('[data-edition="'+sampleId+'"]');
    assert.equal(await editor.getAttribute('#editionList [aria-pressed=true]','data-edition'),samples.defaultSampleId);
    await editor.click('[data-edition="'+sampleId+'"]');
    await editor.waitForSelector('#useEdition:enabled');
    assert.match(await editor.innerText('#editionActions'),/潮汐课堂|组件|本期可填/);
    await editor.evaluate(()=>document.querySelector('#editionDialog').close());
    const retryDesign=await cli('save_sample',{name:sampleRequest.name,design:sampleRequest.design,requestId:sampleRequest.requestId});
    assert.ok(retryDesign.replayed && retryDesign.available);
    assert.equal(retryDesign.sampleId,sampleId);
    await mcp('save_sample',{...sampleRequest,requestId:'design.duplicate'},/同名/);
    await mcp('save_sample',{...sampleRequest,name:'重复请求'},/requestId/);
    const discovered=await mcp('list_templates',{sampleId});
    assert.equal(discovered.samples.length,samples.samples.length+1);
    assert.equal(discovered.defaultSampleId,samples.defaultSampleId);
    assert.deepEqual(discovered.selected.design,fictional.design);
    assert.equal(discovered.selected.hasSignature,false);
    assert.equal((await mcp('list_articles')).total,beforeDesign);
    const anon=await direct(socket,'list_templates',{},true);
    assert.deepEqual(anon.data.samples.map(s=>s.id),['brief','card']);
    assert.equal((await direct(socket,'list_templates',{sampleId},true)).ok,false);
    assert.equal((await direct(socket,'preview_sample',{sampleId},true)).ok,false);
    assert.equal((await direct(socket,'save_sample',sampleRequest,true)).ok,false);
    const issue=await mcp('create_article',{requestId:'issue.tide',template:'lecture',sampleId,...contents});
    assert.equal(issue.valid,true);
    const fresh=await mcp('get_article',{id:issue.id});
    assert.equal(fresh.edition.name,'潮汐课堂');
    assert.ok(fresh.covers.wide && fresh.covers.square);
    const quote=fresh.blocks.find(b=>b.preset==='quote');
    assert.deepEqual(quote.values,contents.slotValues[0]);
    assert.deepEqual(fresh.blocks.find(b=>b.preset==='timeline').values,contents.slotValues[1]);
    assert.deepEqual(fresh.blocks.find(b=>b.preset==='notice').values,contents.slotValues[2]);
    assert.doesNotMatch(JSON.stringify(discovered.selected),/礁石|太阳|灯塔教室|data:image/);
    const proof=await mcp('preview_article',{id:issue.id,width:320});
    assert.equal(proof.layout.overflow,false);
    const exportDir=process.env.PAPERSAIL_SAMPLE_OUT;
    if(exportDir){
      const deliver=await editor.evaluate(async({id,sampleId})=>{
        const design=await paperEditions.find(sampleId),article=await library.read(id);
        return {design,project:{format:papersailCore.projectFormat,article:await withOriginals(papersailCore.portableArticle(article,'handoff'))}};
      },{id:issue.id,sampleId});
      await fs.writeFile(join(exportDir,'潮汐课堂.sample.json'),JSON.stringify(deliver.design,null,2));
      await fs.writeFile(join(exportDir,'一块礁石的两次日出.papersail.json'),JSON.stringify(deliver.project));
      await fs.copyFile(previewPath,join(exportDir,'潮汐课堂-试排.png'));
    }
    const updatedIssue=await mcp('update_article',{id:issue.id,revision:fresh.revision,requestId:'tide.edit',
      changes:[{blockId:quote.id,block:{type:'layout',preset:'quote',values:{text:'手动调整后的文字'}}}]});
    await mcp('save_sample',{requestId:'tide.extract',id:issue.id,revision:fresh.revision,name:'重提取'},/revision/);
    const extracted=await mcp('save_sample',{requestId:'tide.extract',id:issue.id,revision:updatedIssue.revision,name:'重提取'});
    const fromEdited=(await mcp('list_templates',{sampleId:extracted.sampleId})).selected;
    assert.deepEqual(fromEdited.design.slots,fictional.design.slots);
    assert.doesNotMatch(JSON.stringify(fromEdited),/调整后的文字|礁石|太阳|灯塔教室|data:image/);
    assert.equal((await mcp('get_article',{id:issue.id})).revision,updatedIssue.revision);
    const noByline=await mcp('save_sample',{requestId:'byline',id:lecture.id,revision:lecture.revision,name:'无署名'});
    assert.equal((await mcp('list_templates',{sampleId:noByline.sampleId})).selected.hasSignature,false);
    const byline=await mcp('save_sample',{requestId:'with.byline',sampleId,name:'有署名',signature:'固定署名'});
    assert.equal((await mcp('preview_sample',{sampleId:byline.sampleId})).hasSignature,true);
    const nextIssue=await mcp('create_article',{requestId:'next.issue',template:'lecture',sampleId:extracted.sampleId,
      fields:{...contents.fields,topic:'下一期',intro:'新导语'},assets:contents.assets});
    const nextRead=await mcp('get_article',{id:nextIssue.id});
    assert.ok(!nextRead.blocks.some(b=>b.preset));
    assert.doesNotMatch(JSON.stringify(nextRead),/调整后的文字|太阳有一只钟|清晨的九十分钟/);
    await editor.evaluate(id=>library.changeEdition({action:'remove',id,before:'潮汐课堂'}),sampleId);
    assert.equal((await mcp('save_sample',sampleRequest)).available,false);
    assert.equal((await mcp('get_article',{id:issue.id})).revision,updatedIssue.revision);
    console.log('PASS: sample discovery, two preview modes, both covers, library refresh, save/retry from CLI and MCP, privacy, reuse and stale revisions.');

    {
      // The same inputs power a local form and MCP creation.
      const mapping=samples.sampleDesign.bindings;
      assert.deepEqual(Object.keys(mapping).sort(),['agenda','bio','intro','organizer','outline','registration','schedule','speaker']);
      const autoSlots=[['quote','intro','#A05638'],['timeline','agenda','#14675F'],['notice','registration','#275881'],
        ['credits','organizer','#14675F'],['event','schedule','#14675F'],['profile','speaker','#14675F']]
        .map(([preset,bind,color])=>({preset,bind,section:mapping[bind].section,color}));
      const automatic={...recipe,slots:autoSlots};
      const eventData={assets:contents.assets,title:'【测试勿发】灯塔讲堂｜海风日记',fields:{
        topic:'海风日记',date:'5月18日',time:'14:00—15:30',venue:'风屿岛 · 灯塔教室',speaker:'小屿老师',
        photo:'photo',bio:'在海边教书的第六年，随身带着一只旧风向标，和一本画满云的速写本。',
        intro:'如果风能在纸上写字，今天的第一行会是什么？\n14:00｜读一张风向图\n14:30｜听窗外的风\n15:00｜寄出手绘的信',
        organizer:'海岸观察小组',registration:'本期为虚构演示，不开放报名。'}};
      const autoPreview=await mcp('preview_sample',{...eventData,design:automatic,width:320});
      assert.equal(autoPreview.layout.overflow,false);
      assert.equal(autoPreview.slotFields[0].bind,'intro');
      assert.deepEqual(autoPreview.slotFields[0].fields,{});
      await mcp('preview_sample',{design:automatic,slotValues:{0:{text:'旧内容'}}},/自动绑定/);
      await mcp('save_sample',{requestId:'bad-binding',name:'拒绝重复绑定',design:{slots:[autoSlots[0],autoSlots[0]]}},/重复/);
      await mcp('save_sample',{requestId:'bad-binding',name:'拒绝错误绑定',design:{slots:[{...autoSlots[1],bind:'speaker'}]}},/绑定/);
      assert.ok(!await editor.evaluate(()=>library.receipt('bad-binding')));
      const savedAuto=await mcp('save_sample',{requestId:'bound.sample',name:'灯塔讲堂',design:autoPreview.design});
      const autoRequest={...eventData,sampleId:savedAuto.sampleId,requestId:'bound.first',template:'lecture'};
      await mcp('create_article',{...autoRequest,slotValues:{1:{rows:'人工｜重复'}}},/自动绑定/);
      const one=await mcp('create_article',autoRequest);
      assert.ok(one.valid);
      assert.equal((await cli('create_article',autoRequest)).id,one.id);
      const autoRead=await mcp('get_article',{id:one.id});
      assert.equal(autoRead.blocks.find(b=>b.preset==='quote').values.text,'如果风能在纸上写字，今天的第一行会是什么？');
      assert.match(autoRead.blocks.find(b=>b.preset==='timeline').values.rows,/14:30｜听窗外的风/);
      assert.equal(autoRead.blocks.find(b=>b.preset==='credits').values.rows,'主办部门｜海岸观察小组');
      assert.equal(autoRead.blocks.find(b=>b.type==='profile').asset,'photo');
      const another=await mcp('save_sample',{id:one.id,revision:autoRead.revision,name:'灯塔讲堂复用',requestId:'bound.copy'});
      const reread=(await mcp('list_templates',{sampleId:another.sampleId})).selected;
      assert.deepEqual(reread.design.slots,autoPreview.design.slots);
      assert.doesNotMatch(JSON.stringify(reread.design),/海风|风屿岛|观察小组|风向图|报名。|data:image/);
      const later=await cli('create_article',{...autoRequest,sampleId:another.sampleId,requestId:'bound.next',
        title:'【测试勿发】下一期',fields:{...eventData.fields,topic:'窗外',intro:'新一期介绍',organizer:'新主办方',registration:''}});
      const laterRead=await mcp('get_article',{id:later.id});
      assert.doesNotMatch(JSON.stringify(laterRead.blocks),/写字|风向图|听窗外|参与方式|不开放报名|海岸观察小组/);
      assert.ok(!laterRead.blocks.some(b=>b.preset==='notice'||b.preset==='timeline'));
      assert.ok(laterRead.blocks.some(b=>b.preset==='quote'&&b.values.text==='新一期介绍'));
      if(exportDir){
        const delivery=await editor.evaluate(async({id,sampleId})=>{
          const design=await paperEditions.find(sampleId),article=await library.read(id);
          const project={format:papersailCore.projectFormat,article:await withOriginals(papersailCore.portableArticle(article,'handoff'))};
          readProject(JSON.stringify(project));
          return {design,project};
        },{id:one.id,sampleId:savedAuto.sampleId});
        await fs.writeFile(join(exportDir,'灯塔讲堂.sample.json'),JSON.stringify(delivery.design,null,2));
        await fs.writeFile(join(exportDir,'海风日记.papersail.json'),JSON.stringify(delivery.project));
      }
      console.log('PASS bound sample MCP and CLI, contextual fields, conflicting input, fresh issue, no stale registration or copy.');

      // Start from an MCP-created design, edit in the real shelf, and hand it
      // back to the signed launcher without exporting a manuscript or image.
      await editor.evaluate(()=>paperEditions.browse());
      await editor.click('[data-edition="'+savedAuto.sampleId+'"]');
      await editor.click('#editionBind');
      await editor.fill('#editionName','手动调整讲堂');
      await editor.click('details:has([data-type-key]) summary');
      await editor.selectOption('[data-type-key=size]','18');
      await editor.click('details:has([data-appearance]) summary');
      await editor.selectOption('[data-appearance=portrait]','stack');
      await editor.selectOption('[data-bind-slot="1"]','outline');
      const concurrent=await mcp('save_sample',{requestId:'peer.design',name:'同一时间另存',sampleId:savedAuto.sampleId});
      assert.equal(await editor.inputValue('#editionName'),'手动调整讲堂');
      await editor.click('#editionConfirm:enabled');
      await editor.waitForSelector('[aria-pressed=true][data-edition]:has-text("手动调整讲堂")');
      const copy=await editor.getAttribute('[aria-pressed=true][data-edition]','data-edition');
      await editor.waitForSelector('[data-edition="'+concurrent.sampleId+'"]');
      const shelfState=await mcp('list_templates',{sampleId:copy});
      const revised=shelfState.selected.design;
      assert.deepEqual(revised.style,{...autoPreview.design.style,size:18});
      assert.deepEqual(revised.appearance,{...autoPreview.design.appearance,portrait:'stack'});
      assert.deepEqual(shelfState.samples.find(row=>row.id===copy).autoFields,
        ['intro','outline','registration','organizer','schedule','speaker']);
      assert.equal(shelfState.defaultSampleId,samples.defaultSampleId);
      assert.deepEqual((await mcp('list_templates',{sampleId:savedAuto.sampleId})).selected.design,autoPreview.design);
      const reviewed=await mcp('preview_sample',{design:revised,width:320});
      assert.deepEqual(reviewed.design,revised);
      assert.equal(reviewed.layout.overflow,false);
      const finalCopy=await cli('save_sample',{sampleId:copy,name:'再次调整',design:{appearance:{divider:'line'}},requestId:'peer.v2'});
      await editor.click('[data-edition="'+finalCopy.sampleId+'"]');
      await editor.click('#editionBind');
      assert.equal(await editor.inputValue('[data-type-key=size]'),'18');
      assert.equal(await editor.inputValue('[data-appearance=divider]'),'line');
      assert.equal(await editor.inputValue('[data-bind-slot="1"]'),'outline');
      await editor.keyboard.press('Escape');
      await editor.waitForSelector('#useEdition:enabled');
      await editor.keyboard.press('Escape');
      console.log('PASS MCP → manual typography, appearance and binding → MCP → CLI → manual, including concurrent save.');
    }
    {
      const src=await mcp('create_article',{requestId:'personal-source',title:'组件来源',assets:{old:{path:icon}},
        blocks:[{type:'h2',text:'原栏目'},{type:'p',text:'旧介绍',custom:{size:19,gap:12},center:true},
          {type:'layout',preset:'quote',values:{text:'旧引言',source:'旧署名'},color:'#934121'},
          {type:'interactive',pictures:['old','old'],effect:'gallery',text:'旧图注'},
          {type:'profile',text:'旧人物',asset:'old'}]});
      const origin={id:src.id,revision:src.revision,blockIds:src.blocks.map(b=>b.id),requestId:'personal-save',name:'组合试验'};
      const recipe=await mcp('save_component',origin);
      assert.deepEqual(recipe.slots.map(s=>s.type),['h2','p','layout','interactive','profile']);
      assert.doesNotMatch(JSON.stringify(recipe),/原栏目|旧|\bold\b|requestId|fingerprint|data:image/);
      assert.equal((await cli('save_component',origin)).replayed,true);
      await mcp('save_component',{...origin,name:'同请求不同名'},/requestId/);
      await mcp('save_component',{...origin,requestId:'same-name'},/同名/);
      await mcp('save_component',{...origin,requestId:'stale',revision:'stale'},/revision/);
      assert.deepEqual((await mcp('list_components')).personal,[recipe]);
      assert.deepEqual((await direct(socket,'list_components',{},true)).data.personal,[]);
      assert.equal((await mcp('get_article',{id:src.id})).revision,src.revision);
      const part={type:'part',partId:recipe.partId,items:[{text:'新栏目'},{text:'新介绍'},
        {values:{text:'新引言',source:'新署名'}},{pictures:['fresh','fresh'],text:'新图注'},{asset:'fresh',text:'新人物'}]};
      const created=await cli('create_article',{title:'复用',requestId:'part-first',blocks:[part],assets:{fresh:{path:portrait}}});
      const actual=await mcp('get_article',{id:created.id});
      assert.equal(actual.blocks.length,5);
      assert.equal(actual.blocks[1].custom.size,19);
      assert.equal(actual.blocks[1].center,true);
      assert.equal(actual.blocks[2].values.source,'新署名');
      assert.deepEqual(actual.blocks[3].pictures,['fresh','fresh']);
      assert.equal(actual.blocks[4].asset,'fresh');
      assert.doesNotMatch(JSON.stringify(actual.blocks),/原栏目|旧/);
      await editor.evaluate(async id=>openDraft(await library.read(id)),created.id);
      await editor.evaluate(()=>paperParts.open());
      assert.match(await editor.innerText('[data-use-part="0"]'),/组合试验/);
      await editor.fill('#psPartName','人工单标题');
      await editor.selectOption('#psPartLength','1');
      await editor.click('#psSavePart');
      await editor.waitForSelector('[data-use-part="1"]');
      await editor.keyboard.press('Escape');
      const manual=(await mcp('list_components')).personal.find(c=>c.name==='人工单标题');
      assert.equal(manual.slots[0].type,'h2');
      const patch={id:created.id,revision:actual.revision,requestId:'insert-manual',
        changes:[{op:'insert',afterId:null,block:{type:'part',partId:manual.partId,items:[{text:'新开头'}]}}]};
      await mcp('update_article',patch);
      assert.equal((await mcp('get_article',{id:created.id})).blocks[0].text,'新开头');
      console.log('PASS: MCP saved a data-free component, CLI filled it, editor saw it and created another, MCP inserted it.');
    }
    if(windows)await require('./windows-ai-sessions.cjs')({editor,mcp,cli,command,env,socket,access,localId});
    assert.deepEqual(errors,[]);
    assert.equal(await editor.isVisible('#browserArea'),false);
    assert.equal(await app.evaluate(({webContents})=>webContents.getAllWebContents().some(w=>/^https?:/.test(w.getURL()))),false);
    console.log('PASS: packaged CLI + MCP SDK, 22 tools, connected local library, idempotent import, conflicting edits, targeted HTML, undo/redo, PNG previews, lecture and read-only validation.');
  } finally {
    await client.close().catch(()=>{});
    try {
      if (app) await app.close();
      if (checkHosts)await checkHosts();
    } finally {await fs.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:120});}
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
