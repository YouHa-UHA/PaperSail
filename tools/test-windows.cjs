'use strict';
// Isolated runs against the same binaries that the installer carries.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
assert.equal(process.platform,'win32');
const dir=resolve(process.argv[2]||'dist/PaperSail');
const app=join(dir,'resources','app');
const exe=join(dir,'PaperSail.exe');
const manifest=require(join(app,'package.json'));
assert.equal(manifest.channel,'public');
assert.equal(manifest.version,require('../package.json').version);
assert.equal(manifest.connector,'papersail_public');
for(const file of ['LICENSE','NOTICE','ASSETS.md','THIRD_PARTY_NOTICES.md','editor/THIRD_PARTY_NOTICES.txt',
    'extension/assets/prosemirror-license.txt','extension/assets/lucide-license.txt','extension/vue-LICENSE.txt',
    'desktop/smol-toml-LICENSE.txt',...fs.readdirSync('licenses').map(f=>'licenses/'+f)]){
  assert.ok(fs.readFileSync(file).equals(fs.readFileSync(join(app,file))),file);
}
for(const file of ['LICENSE','LICENSES.chromium.html','bin/papersail.exe','PaperSail.exe'])
  assert.ok(fs.statSync(join(dir,file)).size>0);
for(const file of fs.readdirSync(dir,{recursive:true})){
  assert.doesNotMatch(file,/(?:^|[\\/])(?:Cookies|Local Storage|Partitions|User Data|endpoint\.json|link-\w+\.json|\.env.*|\.git|\.workbuddy|node_modules|tests|.*\.(?:log|pem|sqlite|db|pfx|key|dmp|papersail\.json))$/i);
  if(!/\.(js|cjs|json|html|css|md|yaml)$/i.test(file)||file==='LICENSES.chromium.html')continue;
  const content=fs.readFileSync(join(dir,file),'utf8');
  assert.doesNotMatch(content,/(?:\b(?:feishu|larksuite)\.(?:cn|com)\b|[a-z]:\\Users\\|-----BEGIN [\w ]*PRIVATE KEY-----|(?:ghp_|github_pat_|sk-)[\w-]{24,})/i,file);
}
console.log('PASS Windows package identity, licenses and private data checks');
for(const test of ['shelf-v3','desk-v3','input-v3','composition','insert-release','long-release','cover-designer','cover-lecture-v3','windows-shell','windows-startup','update-desktop','public-mac','agent-mac']){
  console.log('Running '+test);
  execFileSync(process.execPath,[join('tests',test+'.cjs'),test.endsWith('-mac')?dir:exe],{stdio:'inherit'});
}
