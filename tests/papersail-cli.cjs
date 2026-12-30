// Offline integration. The socket is always temporary, including for the optional
// packaged executable argument. No request can reach a live editor or WeChat.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const net = require('node:net');
const { once } = require('node:events');
const { join, resolve, dirname } = require('node:path');
const { tmpdir } = require('node:os');

const [command,...lead]=process.argv[2] ? [resolve(process.argv[2])] : [process.execPath,resolve(__dirname,'../desktop/papersail.cjs')];

function run(env,args,stdin='',code=0) {
  const child=spawn(command,[...lead,...args],{env,windowsHide:true});
  let stdout='',stderr='';
  child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;});
  child.stderr.setEncoding('utf8').on('data',chunk=>{stderr+=chunk;});
  child.stdin.end(stdin);
  return once(child,'close').then(([status])=>{
    assert.equal(status,code,stderr.slice(0,150));
    assert.equal(code?stdout:stderr,'');
    if (!code && args[0]==='mcp') return stdout.trim().split('\n').map(line=>JSON.parse(line));
    return JSON.parse(code?stderr:stdout);
  });
}
function getSDK() {
  try {
    return {Client:require('@modelcontextprotocol/sdk/client/index.js').Client,
      StdioClientTransport:require('@modelcontextprotocol/sdk/client/stdio.js').StdioClientTransport};
  }
  catch { return require(join(dirname(require.resolve('playwright-core/package.json')),'lib/utilsBundle.js')); }
}
async function test() {
  const dir=await fs.mkdtemp(join(tmpdir(),'papersail-stdio-'));
  const {socket,env,greet}=await require('./windows-ai-fixture.cjs')(dir,'mock.sock');
  const png=await fs.readFile(resolve(__dirname,'../extension/assets/48.png'));
  // Synthetic image payloads exercise the wire limit independently of nativeImage.
  const cap=256*1024;
  const overhead=Buffer.byteLength(JSON.stringify({type:'image',mimeType:'image/png',data:''}));
  const fits=3*Math.floor((cap-overhead)/4);
  const imageAtLimit=Buffer.alloc(fits).toString('base64');
  const oversized=Buffer.alloc(fits+1).toString('base64');
  const calls=[];
  const server=net.createServer(client=>{
    greet(client);
    let buf='';
    client.setEncoding('utf8');
    client.on('data',part=>{
      buf+=part;
      if (!buf.endsWith('\n')) return;
      const job=JSON.parse(buf);
      calls.push(job);
      const send=reply=>{
        const line=Buffer.from(JSON.stringify(reply)+'\n');
        // Deliberately split a multi-byte character across response chunks.
        const split=Math.max(1,line.indexOf('稿')+1);
        client.write(line.subarray(0,split));
        setTimeout(()=>client.end(line.subarray(split)),5);
      };
      // An older running editor may still advertise legacy effects.
      if (job.tool==='list_components') return send({ok:true,data:{effects:['open','toggle','gallery','switch','overlay','carousel','fade','magazine','static','unknown'].map(id=>({id}))}});
      if (job.arguments.id==='stale') return send({ok:false,error:'稿件版本冲突'});
      if (job.arguments.id==='lost') return client.destroy();
      if (job.arguments.id==='boundary') return send({ok:true,data:{width:390,png:imageAtLimit}});
      if (job.arguments.id==='over'||job.arguments.sampleId==='over')return send({ok:true,data:{width:390,nextOffset:440,png:oversized}});
      if (job.arguments.sampleId==='metadata')return send({ok:true,data:{summary:'宽'.repeat(90000),png:imageAtLimit}});
      if (job.tool==='preview_article') return send({ok:true,data:{id:'稿件1',width:48,png:png.toString('base64')}});
      send({ok:true,data:{id:'稿件1',revision:'v2',count:1,valid:true}});
    });
  });
  try {
    server.listen(socket);
    await once(server,'listening');
    const {tools}=await run(env,['tools']);
    assert.equal(tools.length,22);
    assert.equal(new Set(tools.map(t=>t.name)).size,22);
    const stable=['open','gallery','carousel','fade','magazine','static'];
    const params=name=>tools.find(t=>t.name===name).inputSchema.properties;
    assert.deepEqual(params('get_selection'),{});
    assert.deepEqual(params('preview_article').variant,{type:'integer',minimum:1,maximum:3,description:'待选组内的方案编号，从 1 开始。'});
    assert.equal(params('propose_layouts').variants.maxItems,3);
    assert.equal(tools.find(t=>t.name==='propose_layouts').annotations.destructiveHint,false);
    assert.deepEqual(params('propose_layouts').variants.items.properties.changes.items.properties.effect.enum,stable);
    for (const method of ['create_article','import_html','update_article']) {
      const spec=params(method).style;
      assert.deepEqual(Object.keys(spec.properties).sort(),['color','face','gap','indent','inset','line','size','theme']);
      assert.deepEqual(spec.properties.theme.enum,['classic','essay','event']);
      assert.deepEqual(spec.properties.face.enum,['sans','song']);
      assert.equal(spec.properties.inset.maximum,32);
      assert.equal(spec.properties.gap.multipleOf,2);
      assert.equal(spec.additionalProperties,false);
    }
    const operation=params('update_article').changes.items.properties;
    assert.deepEqual(Object.keys(operation.custom.properties),['size','line','gap','indent']);
    assert.equal(operation.center.type,'boolean');
    assert.equal(operation.right.type,'boolean');
    assert.ok(!tools.some(t=>t.name==='submit_for_review'));
    assert.deepEqual(operation.op.enum,['insert','move','delete']);
    assert.deepEqual(operation.afterId.type,['string','null']);
    assert.deepEqual(params('create_article').blocks.items.properties.effect.enum,stable);
    assert.deepEqual(params('update_article').changes.items.properties.block.properties.effect.enum,stable);
    for (const effect of ['toggle','switch','overlay','unexpected']) {
      const block={type:'interactive',effect,pictures:['a','b']};
      const args={requestId:'test-'+effect,assets:{a:{path:'should-never-read.jpg'}}};
      const create=await run(env,['create_article'],JSON.stringify({...args,blocks:[block]}),1);
      const patch=await run(env,['update_article'],JSON.stringify({...args,id:'old',revision:'v2',changes:[{blockId:'abc',block}]}),1);
      for (const answer of [create,patch]) assert.match(answer.error,effect==='unexpected'?/正式组件/:/AI 不可使用/);
    }
    assert.equal(calls.length,0);
    const photo=join(dir,'封面.png');
    const article=join(dir,'test.json');
    const output=join(dir,'out.png');
    const create={requestId:'new-1',title:'测试',html:'<p>文稿<br><img src="asset:face"></p>',assets:{face:{path:'封面.png'}}};
    await fs.writeFile(photo,png);
    await fs.writeFile(article,JSON.stringify(create));
    const result=await run(env,['import_html','--file',article]);
    assert.equal(result.data.revision,'v2');
    assert.equal(calls.length,1);
    assert.equal(calls[0].tool,'import_html');
    assert.ok(!JSON.stringify(calls[0]).includes(dir));
    assert.deepEqual(calls[0].arguments.assets.face,{name:'封面.png',dataUrl:'data:image/png;base64,'+png.toString('base64')});
    const job={id:'稿件1',revision:'v2',requestId:'edit-1',changes:[{blockId:'z',text:'修改后的内容'}]};
    await run(env,['update_article'],JSON.stringify(job));
    assert.deepEqual(calls.at(-1).arguments,job);
    const preview=await run(env,['preview_article','--json',JSON.stringify({id:'稿件1',view:'wide'}),'--out',output]);
    assert.equal(preview.data.output,output);
    assert.ok(!preview.data.png);
    assert.deepEqual(await fs.readFile(output),png);
    const bad=await run(env,['create_article','--json','{"super-secret-message-that-should-not-appear":'], '',1);
    assert.doesNotMatch(bad.error,/super-secret/);
    const spoof=join(dir,'spoof.png');
    await fs.writeFile(spoof,'<svg><script>bad</script></svg>');
    const add={id:'test1',requestId:'file2',revision:'v2',assets:{x:{path:spoof}}};
    assert.match((await run(env,['add_assets'],JSON.stringify(add),1)).error,/PNG/);
    await fs.truncate(spoof,40*1024*1024+1);
    assert.match((await run(env,['add_assets'],JSON.stringify(add),1)).error,/40 MiB/);
    assert.equal(calls.length,3);
    await run(env,['update_article'],JSON.stringify({...job,id:'lost'}),1);
    assert.equal(calls.length,4);
    assert.equal(calls.at(-1).tool,'update_article');

    const rpc=(id,method,params)=>JSON.stringify({id,jsonrpc:'2.0',method,params});
    const modern={_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28',
      'io.modelcontextprotocol/clientInfo':{name:'tester',version:'1'},'io.modelcontextprotocol/clientCapabilities':{}}};
    if (process.platform==='win32') {
      const badPaths=['封面.png','c:relative.png','https://test.invalid/api','file:///C:/a.png',
        'C:\\NUL.png',photo+':stream','\\\\host\\share\\x.png','\\\\.\\pipe\\unsafe','D:\\aux.png'];
      const requests=badPaths.map((path,i)=>rpc(i+10,'tools/call',{...modern,name:'add_assets',
        arguments:{...add,assets:{x:{path}}}}));
      const refused=await run(env,['mcp','other'],requests.join('\n')+'\n');
      assert.equal(refused.length,badPaths.length);
      for (const reply of refused) {
        assert.equal(reply.result.isError,true);
        assert.match(reply.result.content[0].text,/本地文件路径/);
      }
      assert.equal(calls.length,4);
    }
    const unnamed=await run(env,['mcp'],'',1);
    assert.match(unnamed.error,/启动参数/);
    const responses=await run(env,['mcp','other'],[
      '{not-json}',rpc(1,'server/discover',modern),rpc(2,'tools/list',modern),
      rpc(undefined,'tools/call',{name:'submit_for_review',arguments:job}),
      rpc(3,'tools/call',{name:'publish'}),rpc(4,'ping',modern),rpc(5,'unknown'),
      rpc(6,'tools/list',{_meta:{'io.modelcontextprotocol/protocolVersion':'9999-99-99'}})
    ].join('\n')+'\n');
    assert.equal(responses.length,7);
    assert.equal(responses[0].error.code,-32700);
    assert.ok(responses[1].result.supportedVersions.includes('2026-07-28'));
    for(const index of [1,2]) {
      assert.equal(responses[index].result.ttlMs,0);
      assert.equal(responses[index].result.cacheScope,'private');
    }
    assert.equal(responses[2].result.tools.length,22);
    assert.equal(responses[3].error.code,-32602);
    assert.equal(responses[4].result.resultType,'complete');
    assert.equal(responses[5].error.code,-32601);
    assert.equal(responses[6].error.code,-32022);
    assert.equal(calls.length,4,'MCP notifications never write articles');

    const metaFor=version=>({...modern._meta,'io.modelcontextprotocol/clientInfo':{name:'codex-mcp-client',version}});
    const fallback=await run(env,['mcp','other'],[
      rpc(0,'server/discover',{_meta:metaFor('0.177.1')}),
      rpc(1,'initialize',{protocolVersion:'2025-06-18',capabilities:{}}),
      rpc(undefined,'notifications/initialized',{}),rpc(2,'tools/list',{}),
      rpc(3,'server/discover',{_meta:metaFor('next')}),rpc(4,'server/discover',{_meta:metaFor('0.177.4')}),
      rpc(5,'server/discover',{_meta:metaFor('0.178.0-alpha.5')}),
      rpc(6,'server/discover',{_meta:metaFor('0.178.1')})
    ].join('\n')+'\n');
    assert.equal(fallback[0].error.code,-32601);
    assert.equal(fallback[4].error.code,-32601);
    assert.equal(fallback[5].error.code,-32601);
    assert.equal(fallback[6].result.resultType,'complete');
    assert.equal(fallback[1].result.protocolVersion,'2025-06-18');
    assert.ok(fallback[2].result.tools.some(t=>t.name==='get_capabilities'));
    assert.equal(fallback[3].result.resultType,'complete');
    assert.ok(fallback[3].result.supportedVersions.includes('2026-07-28'));

    // The official MCP TypeScript client is also bundled into Playwright.
    const {Client,StdioClientTransport}=getSDK();
    const transport=new StdioClientTransport({command,args:[...lead,'mcp','other'],env,stderr:'pipe'});
    const client=new Client({name:'papersail-test',version:'1.0.0'},{capabilities:{}});
    try {
      await client.connect(transport);
      assert.equal(client.getServerVersion().name,require('../desktop/product.cjs').connector);
      assert.equal(client.getServerVersion().version,require('../desktop/package.json').version);
      await client.ping();
      const list=await client.listTools();
      assert.equal(list.tools.length,22);
      const created=await client.callTool({name:'create_article',arguments:{...create,assets:{face:{path:photo}}}});
      assert.equal(JSON.parse(created.content[0].text).id,'稿件1');
      assert.deepEqual(calls.at(-1).arguments.assets.face,calls[0].arguments.assets.face);
      const img=await client.callTool({name:'preview_article',arguments:{id:'稿件1',view:'square'}});
      assert.equal(img.content[1].mimeType,'image/png');
      assert.deepEqual(Buffer.from(img.content[1].data,'base64'),png);
      const failure=await client.callTool({name:'update_article',arguments:{...job,id:'stale'}});
      assert.equal(failure.isError,true);
      assert.match(failure.content[0].text,/冲突/);
      assert.equal(calls.length,7);
      const catalog=await client.callTool({name:'list_components',arguments:{}});
      assert.deepEqual(JSON.parse(catalog.content[0].text).effects.map(i=>i.id),stable);
      await assert.rejects(client.callTool({name:'submit_for_review',arguments:job}));
      assert.equal(calls.at(-1).tool,'list_components');
    } finally { await client.close(); }
    // An old editor may still send an oversized preview. Do not let a failed
    // image field consume the entire result on WorkBuddy. Other hosts keep it.
    const previews=[
      rpc(1,'tools/call',{...modern,name:'preview_article',arguments:{id:'boundary'}}),
      rpc(2,'tools/call',{...modern,name:'preview_article',arguments:{id:'over'}}),
      rpc(3,'tools/call',{name:'preview_sample',arguments:{sampleId:'over'}}),
      rpc(4,'tools/call',{name:'preview_sample',arguments:{sampleId:'metadata'}})
    ];
    const work=await run(env,['mcp','workbuddy'],previews.join('\n')+'\n');
    assert.equal(work.length,4);
    assert.ok(work[0].result.content[1].data===imageAtLimit);
    for(const {result} of work)for(const item of result.content)assert.ok(Buffer.byteLength(JSON.stringify(item))<=cap);
    for(const {result} of work.slice(1)){
      assert.equal(result.content.length,1);
      const data=JSON.parse(result.content[0].text);
      assert.equal(data.previewUnavailable,true);
      assert.match(data.previewNotice,/打开纸帆查看/);
      assert.ok(!('png' in data));
    }
    assert.equal(JSON.parse(work[1].result.content[0].text).nextOffset,440);
    const [codex]=await run(env,['mcp','codex'],previews[1]+'\n');
    assert.ok(codex.result.content[1].data===oversized);
    const raw=await run(env,['preview_article','--json','{"id":"over"}']);
    assert.ok(raw.data.png===oversized);
    console.log('PASS: WorkBuddy JSON item limit and fallback, unchanged Codex and CLI previews.');
    if(process.platform==='win32'){
      const duplicate=join(dir,'linked.png');
      await fs.link(output,duplicate);
      const args=['preview_article','--json',JSON.stringify({id:'稿件1'}),'--out'];
      await fs.writeFile(output,'retain');
      assert.match((await run(env,[...args,duplicate],'',1)).error,/本地文件路径/);
      assert.equal(await fs.readFile(output,'utf8'),'retain');
      await fs.unlink(duplicate);
      try{
        await fs.chmod(output,0o444);
        await run(env,[...args,output],'',1);
        assert.equal(await fs.readFile(output,'utf8'),'retain');
      }finally{await fs.chmod(output,0o600);}
      const mixed=photo[0].toLowerCase()+photo.slice(1).replace('.png','.PnG');
      await run(env,['add_assets'],JSON.stringify({...add,assets:{x:{path:mixed}}}));
      assert.equal(calls.at(-1).arguments.assets.x.dataUrl,calls[0].arguments.assets.face.dataUrl);
      console.log('PASS: local drive and case handling, refused relative MCP path, device paths, UNC, streams and protected PNG outputs.');
    }
    const offline=await run({...env,PAPERSAIL_SOCKET:join(dir,'absent'),PAPERSAIL_TEST_PROFILE:join(dir,'absent')},['list_templates'],'',1);
    assert.match(offline.error,/未连接/);
    console.log('PASS: CLI files, stdin, JSON, images, limits, dropped replies, MCP discovery and real SDK initialize, ping, tools/list, call, preview, conflict.');
  } finally {
    server.close();
    await fs.rm(dir,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
