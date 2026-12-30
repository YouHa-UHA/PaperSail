'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join,dirname}=require('node:path');
const {parse}=require('../desktop/smol-toml.cjs');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js');

// Never invoke an external host or execute a command read from a host config.
// Every launch uses the known executable from this isolated test bundle.
module.exports=async function sessions({editor,mcp,cli,command,env,socket,access,localId}) {
  const inspect=async()=>{
    const result=await editor.evaluate(()=>window.papersail.connections.inspect());
    assert.equal(result.ok,true);
    return result.data;
  };
  const toggle=async(action,id)=>{
    const result=await editor.evaluate(([op,id])=>window.papersail.connections[op](id),[action,id]);
    assert.equal(result.ok,true);
  };
  const before=await inspect();
  assert.equal(before.isolated,true);
  assert.equal(before.connector,'papersail_public');
  assert.equal(before.command,command);
  await fs.access(join(before.skillPath,'SKILL.md'));
  assert.ok(before.links.other.verified && before.links.cli.verified);
  const config={other:JSON.parse(before.configJson).mcpServers};
  for (const {id,snippet} of before.clients) {
    config[id]=id==='codex'?parse(snippet).mcp_servers:JSON.parse(snippet).mcpServers;
    assert.equal(before.links[id].enabled,false);
  }
  assert.deepEqual(Object.keys(config).sort(),['claude','codex','other','workbuddy']);
  for (const [id,entries] of Object.entries(config)) {
    assert.deepEqual(Object.keys(entries),['papersail_public']);
    const spec=entries.papersail_public;
    assert.equal(spec.command,command);
    assert.deepEqual(spec.args,['mcp',id]);
    if (id!=='codex')assert.equal(spec.type,'stdio');
  }

  await editor.click('#aiConnectEntry');
  await editor.waitForSelector('#connectionPanel');
  await editor.click('[data-connect="workbuddy"]');
  assert.match(await editor.innerText('#connectionPanel'),/papersail_public/);
  await editor.click('#agentToggle');
  await mcp('list_articles',{},/暂停/);
  await editor.click('#agentToggle');
  await editor.click('#close');

  const grant=access.read(socket,'other');
  const encrypted=await fs.readFile(join(dirname(socket),'link-other.json'));
  assert.ok(grant && !encrypted.includes(grant.key) && !JSON.stringify(before).includes(grant.key));
  await toggle('disconnect','other');
  await mcp('list_articles',{},/断开/);
  await toggle('connect','other');
  await mcp('get_capabilities',{},/断开/);
  assert.equal((await inspect()).links.other.verified,0);
  assert.ok(access.read(socket,'other').key!==grant.key);
  assert.equal((await cli('get_article',{id:localId})).id,localId);

  for (const [id,entries] of Object.entries(config)) {
    if (id!=='other')await toggle('connect',id);
    const test=new Client({name:'papersail-isolation-'+id,version:'1.0.0'},{capabilities:{}});
    try {
      await test.connect(new StdioClientTransport({command,args:entries.papersail_public.args,env,stderr:'pipe'}));
      assert.equal(test.getServerVersion().name,'papersail_public');
      assert.equal((await test.listTools()).tools.length,22);
      const result=await test.callTool({name:'get_capabilities',arguments:{}});
      assert.equal(JSON.parse(result.content[0].text).tools.length,22);
      assert.ok((await inspect()).links[id].verified);
      if(id==='workbuddy'){
        const preview=await test.callTool({name:'preview_article',arguments:{id:localId,width:390}});
        assert.ok(!preview.isError);
        for(const item of preview.content)assert.ok(Buffer.byteLength(JSON.stringify(item))<=256*1024);
        assert.ok(preview.content[1]?.type==='image'||JSON.parse(preview.content[0].text).previewUnavailable);
      }
      await toggle('disconnect',id);
      const denied=await test.callTool({name:'list_articles',arguments:{}});
      assert.equal(denied.isError,true);
      assert.match(denied.content[0].text,/断开/);
    } finally {await test.close();}
  }
  await toggle('disconnect','cli');
  await assert.rejects(cli('list_articles',{}),/尚未启用|断开/);
  assert.ok(Object.values((await inspect()).links).every(link=>!link.enabled));
  console.log('PASS: DPAPI, pause, revocation, stale session after regrant, four generated SDK profiles + CLI. No external hosts invoked.');
};
