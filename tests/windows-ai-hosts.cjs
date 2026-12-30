'use strict';
const assert=require('node:assert/strict');
const {join,dirname}=require('node:path');
const fs=require('node:fs/promises');

// Use synthetic sentinel files under the test profile. Check for unexpected
// installs, backup files or configuration changes even after the app quits.
module.exports=async function hosts(profile) {
  const entries=[
    ['.codex/config.toml','# synthetic\n[mcp_servers.papersail]\ncommand = "retain"'],
    ['.codex/skills/papersail-editor/SKILL.md','keep codex skill'],
    ['.workbuddy/mcp.json','{"mcpServers":{"papersail":{"command":"retain"}}}'],
    ['.workbuddy/skills/papersail-editor/SKILL.md','keep workbuddy skill'],
    ['Roaming/Claude/claude_desktop_config.json','{"mcpServers":{"unrelated":{"command":"retain"}}}']
  ];
  for(const [path,data] of entries) {
    const file=join(profile,path);
    await fs.mkdir(dirname(file),{recursive:true});
    await fs.writeFile(file,data,{flag:'wx'});
  }
  const snapshot=()=>Promise.all(['.codex','.workbuddy','Roaming/Claude'].map(async root=>
    (await fs.readdir(join(profile,root),{recursive:true})).sort()));
  const before=await snapshot();
  return async()=>{
    assert.deepEqual(await snapshot(),before);
    for(const [path,data] of entries) assert.equal(await fs.readFile(join(profile,path),'utf8'),data);
    console.log('PASS: isolated Codex, WorkBuddy, Claude settings and installed skills unchanged.');
  };
};
