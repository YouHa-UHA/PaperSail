// Test packaged MCP endpoints rather than installing settings into the user's AI hosts.
// Optional second argument: the actual public 2.0.0-beta.1 app, for upgrade testing.
'use strict';
const { _electron }=require('playwright');
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');
const {connector,version}=require('../desktop/product.cjs');
const {executable,profile:temporaryProfile}=require('../tools/test-desktop.cjs');
const windows=process.platform==='win32';

// Avoid printing megabytes of base64 on a failed assertion. Compare the bytes
// of every photo, including originals that are not visible after cropping.
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const compact=doc=>JSON.parse(JSON.stringify(doc,(key,value)=>{
  if(key!=='dataUrl')return value;
  assert.match(value,/^data:image\/[a-z]+;base64,/);
  const [type,data]=value.split(',');
  return {type,hash:hash(Buffer.from(data,'base64'))};
}));
const portable=({title,digest,style,blocks,assets,covers})=>({title,digest,style,blocks,assets,covers});

// Run inside the previous public application. Use only v2 fields and its own
// fixture images, cropper, layout compiler, validator and database writer.
// Selection-specific point sizes and unfinished v3 cover sessions did not
// exist in this build and are intentionally not simulated in the old profile.
async function seedPrevious(){
  const assets={};
  for(const key of ['hero','photo','end','portrait','wide','square']){
    const picture=structuredClone(window.sampleArticle.assets[key]);
    const img=new Image();img.src=picture.dataUrl;await img.decode();
    assets[key]={...picture,width:img.naturalWidth,height:img.naturalHeight};
  }
  const intro=block('p','灯塔旁有一艘小船。');
  intro.custom={size:17,line:1.95,gap:16,indent:true};
  intro.rich={source:intro.text,runs:[{text:'灯塔旁',marks:['underline']},{text:'有一艘小船。',marks:[]}]};
  const pair={group:uid(),effect:'pair'};
  const notice=papersailLayouts.make({preset:'notice',color:'#975536',
    values:{label:'沿岸手记',title:'潮汐时间',text:'退潮后沿栈道向南走。'}});
  const doc=createDraft({title:'周末夜读会',digest:'公开旧库',assets,
    covers:structuredClone(window.sampleArticle.covers),
    style:{...defaults,theme:'essay',face:'song',color:'#276353',classes:{h2:{rule:'side',size:22},image:{radius:7}}},
    blocks:[block('h2','回到码头'),intro,block('image','海岸题头','hero'),
      {...block('image','白帆湾','photo'),album:pair},{...block('image','浪花','end'),album:pair},notice,
      {...block('interactive','两处海岸'),effect:'gallery',pictures:['hero','end']}]});
  await openDraft(doc);
  const crop=await paperPhotoCrop.bodyCrop(draft.assets.photo,'square',{x:.4,y:.55,zoom:1.25},{interactive:false});
  mutate(()=>paperPhotoCrop.installCrop(draft.blocks[3],'photo','square',crop));
  validateProject(structuredClone(draft),papersailCore.projectFormat);
  await save();
  await library.organize('addFolder','coast','海岸手记');
  await library.organize('move',draft.id,'coast');
  localStorage.setItem('ps-upgrade-sentinel','public');
  return library.read(draft.id);
}

async function verify(){
  const temp=fs.mkdtempSync(join(fs.realpathSync(tmpdir()),'ps3-'));
  const profile=join(temp,'PaperSail Public'),old=join(temp,'纸帆 2');
  const app=resolve(process.argv[2]);
  let target,p,env,previous,errors=[];
  async function open(bundle,dir) {
    env={...process.env,...temporaryProfile(dir),HOME:temp,PAPERSAIL_SOCKET:join(temp,dir===old?'old':'new','p.sock')};
    delete env.ELECTRON_RUN_AS_NODE;
    target=await _electron.launch({executablePath:executable(bundle),env,args:['--user-data-dir='+dir,
      '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
    p=await target.firstWindow();p.setDefaultTimeout(12000);
    p.on('pageerror',err=>errors.push(err.message));
    p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('unexpected network');});
    assert.equal(await target.evaluate(({app})=>app.getPath('userData')),dir);
    assert.equal(await target.evaluate(()=>process.env.PAPERSAIL_SOCKET),env.PAPERSAIL_SOCKET);
    assert.equal(await target.evaluate(()=>process.env.HOME),temp);
    await target.evaluate(({app},path)=>app.setPath('downloads',path),temp);
    await p.waitForSelector('#libraryNew');
    await p.waitForFunction(async()=> (await window.papersail.agentStatus()).status==='已就绪');
  }
  const call=(op,arg)=>p.evaluate(async([op,arg])=>{
    const result=await window.papersail.connections[op](arg);
    if(!result.ok)throw Error(result.error);
    return result.data;
  },[op,arg]);
  async function stop(){await target.close();target=null;}
  // Let Electron handle the real download. Pin the destination to the temporary
  // profile before a click can open a native save dialog or use ~/Downloads.
  async function download(button,name){
    const file=join(temp,name);
    const pending=await target.evaluateHandle(({BrowserWindow},path)=>{
      const session=BrowserWindow.getAllWindows()[0].webContents.session;
      const result=new Promise(resolve=>{
        const timer=setTimeout(()=>resolve('timed out'),12000);
        session.once('will-download',(_,item)=>{
          item.setSavePath(path);
          item.once('done',(_,state)=>{clearTimeout(timer);resolve(state);});
        });
      });
      return {result};
    },file);
    try{
      await p.click(button);
      assert.equal(await pending.evaluate(handle=>handle.result),'completed',name);
      assert.ok(fs.statSync(file).size>0,name);
      return file;
    }finally{await pending.dispose();}
  }
  async function verifyUpgrade(){
    const data=await p.evaluate(async id=>{
      const {folders,rows}=await library.inventory();
      return {doc:await library.read(id),folder:folders.find(f=>f.id===rows.find(row=>row.id===id)?.folderId)?.name,
        sentinel:localStorage.getItem('ps-upgrade-sentinel')};
    },previous.id);
    assert.deepEqual(compact(data.doc),previous);
    assert.equal(data.folder,'海岸手记');assert.equal(data.sentinel,'public');
    await p.click('[data-open="'+previous.id+'"]');
    await p.waitForFunction(id=>!switching&&draft?.id===id,previous.id);
    assert.deepEqual(compact(await p.evaluate(()=>draft)),previous);
    const view=await p.evaluate(async()=>{
      const decoded=async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight];};
      const photos=await Promise.all(draft.blocks.filter(b=>b.type==='image').map(b=>decoded(part(b.id).querySelector('img'))));
      const covers=await Promise.all(['wide','square'].map(side=>decoded(document.querySelector('#coverSlots .'+side+' img'))));
      return {photos,covers,heading:getComputedStyle(document.querySelector('#article h2')).fontSize,
        underlined:document.querySelector('#article u')?.textContent,notice:papersailLayouts.source(draft.blocks[5]),
        gallery:document.querySelector('#article .lab-card b')?.textContent};
    });
    const dimensions=id=>[previous.assets[id].width,previous.assets[id].height];
    assert.deepEqual(view.photos,previous.blocks.filter(b=>b.type==='image').map(b=>dimensions(b.asset)));
    assert.deepEqual(view.covers,[dimensions('wide'),dimensions('square')]);
    assert.equal(view.covers[0][0]/view.covers[0][1],2.35);
    assert.equal(view.covers[1][0],view.covers[1][1]);
    assert.equal(view.heading,'22px');assert.equal(view.underlined,'灯塔旁');
    assert.deepEqual(view.notice,previous.blocks[5].layout);
    assert.equal(view.gallery,'两处海岸');
    await p.click('#moreDesk');await p.click('#export');
    const backup=await download('#project','backup.papersail.json');
    const handoff=await download('#exportHandoff','handoff.papersail.json');
    const packet=file=>{
      const {format,article}=JSON.parse(fs.readFileSync(file,'utf8'));
      assert.equal(format,'papersail-1');
      return portable(compact(article));
    };
    assert.deepEqual(packet(backup),portable(previous));
    const expected=structuredClone(portable(previous));
    delete expected.assets.portrait; // Unused, present only in the full backup.
    assert.deepEqual(packet(handoff),expected);
    for(const side of ['wide','square']){
      const photo=await download('#download-'+side,side+'.jpg');
      assert.equal(hash(fs.readFileSync(photo)),previous.assets[side].dataUrl.hash);
    }
    const html=fs.readFileSync(await download('#html','review.html'),'utf8');
    assert.ok(html.includes('潮汐时间')&&html.includes('<u>灯塔旁</u>')&&html.includes('data:image/jpeg;base64,'));
    await p.click('#close');await p.click('#drafts');
    await p.waitForSelector('#shelfConnect');
    await p.setInputFiles('#openFile',handoff);
    await p.waitForFunction(id=>!switching&&draft?.id!==id&&draft?.revision,previous.id);
    assert.deepEqual(portable(compact(await p.evaluate(()=>draft))),expected);
    await p.click('#drafts');await p.waitForSelector('#shelfConnect');
    assert.deepEqual(compact(await p.evaluate(id=>library.read(id),previous.id)),previous);
    console.log(windows?'PASS Windows 3.0 reopen':'PASS public 2.x → 3.0','identity, revision, folder, text, custom paint, original + cropped photos, album, editable card, gallery, both covers, backup, HTML, handoff and independent reimport');
  }
  try{
    if(windows){
      assert.ok(!process.argv[3],'No Windows predecessor is required for the public build');
      await open(app,profile);
      assert.equal(await p.evaluate(()=>papersailCore.version),version);
      previous=compact(await p.evaluate(seedPrevious));
      assert.ok(previous.revision);
      assert.notEqual(previous.assets[previous.blocks[3].asset].dataUrl.hash,previous.assets.photo.dataUrl.hash);
      await stop();
    }else if(process.argv[3]){
      await open(resolve(process.argv[3]),old);
      assert.match(await p.evaluate(()=>papersailCore.version),/^2\./);
      previous=compact(await p.evaluate(seedPrevious));
      assert.ok(previous.revision);
      assert.notEqual(previous.assets[previous.blocks[3].asset].dataUrl.hash,previous.assets.photo.dataUrl.hash);
      await stop();
      const {prepare}=require(join(app,'Contents/Resources/app/desktop/public-profile.cjs'));
      assert.equal(prepare(profile),'migrated');
      assert.equal(prepare(profile),'existing');
      assert.deepEqual(fs.readdirSync(profile).sort(),['IndexedDB','Local Storage']);
      assert.ok(fs.existsSync(join(old,'IndexedDB')));
    }
    await open(app,profile);
    if(previous)await verifyUpgrade();
    const info=await call('inspect');
    assert.ok(info.isolated);assert.equal(info.connector,connector);
    assert.ok(Object.values(info.links).every(x=>!x.enabled));
    assert.ok(fs.existsSync(info.command));assert.ok(fs.readFileSync(join(info.skillPath,'SKILL.md'),'utf8').includes(connector));
    const diagnosis=await call('diagnose');
    assert.equal(diagnosis.version,version);
    assert.equal(diagnosis.connectorVersion,version);
    await p.click('#shelfConnect');
    await p.waitForSelector('#connectionPanel');
    for(const id of ['codex','workbuddy']){
      const entry=info.clients.find(c=>c.id===id);
      const key=id==='codex'?'[mcp_servers.'+connector+']':'"'+connector+'"';
      assert.ok(entry.snippet.includes(key));
      const settings=id==='codex'?require('../desktop/smol-toml.cjs').parse(entry.snippet).mcp_servers:JSON.parse(entry.snippet).mcpServers;
      assert.equal(settings[connector].command,info.command);
      assert.deepEqual(settings[connector].args,['mcp',id]);
      await p.click('[data-connect="'+id+'"]');await p.click('#connectPaperSail');
      await p.waitForSelector('#disconnectPaperSail');
      assert.equal((await call('inspect')).links[id].manual,true);
      const newClient=async()=>{
        const client=new Client({name:'paper-test-'+id,version:'1.0.0'},{capabilities:{}});
        await client.connect(new StdioClientTransport({command:info.command,args:['mcp',id],env,stderr:'pipe'}));
        return client;
      };
      const client=await newClient();
      try{
        assert.equal(client.getServerVersion().name,connector);
        const result=await client.callTool({name:'get_capabilities',arguments:{}});
        assert.equal(JSON.parse(result.content[0].text).version,version);
        assert.ok((await call('inspect')).links[id].verified);
        const create=await client.callTool({name:'create_article',arguments:{requestId:id+'-demo',title:id+' 连接演练',blocks:[{type:'p',text:'小船出港。'}]}});
        assert.ok(!create.isError,create.content[0].text.slice(0,150));
        await call('disconnect',id);
        const revoked=await client.callTool({name:'list_articles',arguments:{}});
        assert.equal(revoked.isError,true);
        await call('connect',id);
        assert.equal((await client.callTool({name:'list_articles',arguments:{}})).isError,true);
        const next=await newClient();
        try{
          const list=await next.callTool({name:'list_articles',arguments:{}});
          assert.ok(!list.isError&&list.content[0].text.includes(id+' 连接演练'));
        }finally{await next.close();}
        await call('disconnect',id);
      }finally{await client.close();}
      console.log('PASS '+id+' isolated entry, MCP initialization, version, create, revoke, stale session, reconnect');
    }
    await p.click('#close');
    assert.deepEqual(errors,[]);
    assert.ok(!fs.existsSync(join(temp,'.codex'))&&!fs.existsSync(join(temp,'.workbuddy')));
  }finally{if(target)await stop();fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
