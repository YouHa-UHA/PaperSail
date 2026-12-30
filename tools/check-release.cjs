// Standalone checks for the source tree, including unpacked source archives.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const file=f=>path.join(root,f);
const read=f=>fs.readFileSync(file(f),'utf8');
const json=f=>JSON.parse(read(f));
const skip=new Set(['node_modules','.git','dist','coverage','__pycache__','.vite','.DS_Store']);
const generated=new Set(['desktop/connection-transaction.cjs','desktop/wechat-session.cjs','extension/writing.js','skills/papersail-editor/references/gallery.html','extension/generated']);
const folders=new Set(['.github','brand','desktop','docs','editor','examples','extension','licenses','skills','src','tests','tools','windows']);
const allowed=new Set(['.gitattributes','.gitignore','.nvmrc','ASSETS.md','NOTICE','CHANGELOG.md','CONTRIBUTING.md','LICENSE','README.md','README_EN.md','SECURITY.md','THIRD_PARTY_NOTICES.md','package-lock.json','package.json','template-assets.json','tsconfig.desktop.json','tsconfig.json','vite.config.mts']);
let count=0, links=0;
const names=new Set();
// Store manifest names in Git notation. Resolve native paths only for filesystem calls.
const manifestPath=path.posix;
function checkPortableName(name){
  const leaf=manifestPath.basename(name);
  const key=name.normalize('NFC').toLowerCase();
  assert.ok(!names.has(key),'Case or normalization collision '+name);
  names.add(key);
  assert.ok(!/[<>:"|?*\\\x00-\x1f]|[. ]$/.test(leaf)&&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(leaf),'Non-portable name '+name);
}
function inspect(name){
  checkPortableName(name);
  const full=file(name),stat=fs.lstatSync(full);
  assert.ok(!stat.isSymbolicLink(),'Remove symbolic link '+name);
  if(!name.includes('/'))assert.ok((stat.isDirectory()?folders:allowed).has(name),'Check public scope '+name);
  assert.ok(!/(?:^|\/)(?:\.env[^/]*|\.npmrc|\.ssh|\.codex|\.workbuddy|[^/]+\.(?:pem|key|p8|p12|pfx|exe|msi|msix|appx|blockmap|asar|dmp|app|mobileprovision|zip|bundle|sqlite\w*|db|log|sock|har|trace|papersail\.json))$/i.test(name),'Unexpected artifact '+name);
  if(stat.isDirectory())return walk(name);
  assert.ok(stat.isFile()&&stat.size<25*1024**2,'Check file '+name);
  count++;
  if(/\.(?:png|jpe?g|gif|icns|ico)$/i.test(name))return;
  if(name.startsWith('docs/media/product/') && name.endsWith('.webp')){
    const image=fs.readFileSync(full);
    assert.ok(image.length>=20 && image.toString('latin1',0,4)==='RIFF' &&
      image.readUInt32LE(4)===image.length-8 && image.toString('latin1',8,12)==='WEBP' &&
      ['VP8 ','VP8L','VP8X'].includes(image.toString('latin1',12,16)),
      'Invalid WebP header '+name);
    return;
  }
  const raw=read(name);assert.ok(!raw.includes('\x00'),'Unknown binary '+name);
  const text=name==='tests/workbench3.cjs'?raw.replace('/Users'+'/private/Pictures/test.jpg','fixture.jpg'):raw;
  const forbidden=/(?:\/(?:Users|home)\/[^\s/]+\/|[A-Z]:\\Users\\|(?:sk-|ghp_|github_pat_|xoxb-)[\w-]{24,}|-----BEGIN [\w ]*PRIVATE KEY-----|(?:app_secret|access_token|refresh_token)\s*[:=]\s*["'][a-zA-Z0-9_.-]{16,}|\b(?:feishu|larksuite)\.(?:cn|com)\b)/i;
  assert.ok(!forbidden.test(text),'Review local data in '+name);
  if(name.endsWith('.md')){
    for(const [,target] of raw.matchAll(/\]\(([^\s)]+)\)/g)){
      if(/^(?:https?:|mailto:|#)/.test(target))continue;
      const link=decodeURIComponent(target.split('#')[0]);
      assert.ok(!path.win32.isAbsolute(link)&&!link.includes('\\'),'Use a repository-relative link in '+name);
      const relative=manifestPath.join(manifestPath.dirname(name),link);
      assert.ok(!relative.startsWith('..')&&!generated.has(relative)&&fs.existsSync(file(relative)),'Check '+name+' link '+target);
      links++;
    }
  }
}
function walk(dir=''){
  for(const entry of fs.readdirSync(file(dir))){
    const name=manifestPath.join(dir,entry);
    if(skip.has(entry)||generated.has(name))continue;
    inspect(name);
  }
}
for(const item of allowed)assert.ok(fs.existsSync(file(item)),'Missing '+item);
for(const base of ['','editor/']){
  const lock=json(base+'package-lock.json'),pkg=json(base+'package.json');
  assert.equal(pkg.license,'Apache-2.0');
  assert.equal(lock.packages[''].license,pkg.license);
  assert.equal(lock.version,pkg.version,base+'package-lock.json version');
  assert.equal(lock.packages[''].version,pkg.version,base+'package-lock.json root version');
  for(const key of ['dependencies','devDependencies'])assert.deepEqual(lock.packages[''][key],pkg[key]);
  for(const [dep,value] of Object.entries(lock.packages))if(dep){
    assert.equal(new URL(value.resolved).origin,'https://registry.npmjs.org',dep);
    assert.match(value.integrity,/^sha(?:256|384|512)-/,dep);
  }
}
walk();
require('./check-generated.cjs')(root,json('desktop/package.json').version);
console.log('Public tree checked:',count,'files,',links,'relative links and 2 lockfiles.');
// Verify the complete upstream texts even when building outside a Git checkout.
const licenses={
  'LICENSE':'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  'licenses/CC-BY-4.0.txt':'9e5f1b3c610b9c2da5c313bf81d577a7d1acec686bdb0384edefa6df0f90cd94',
  'licenses/CC0-1.0.txt':'a2010f343487d3f7618affe54f789f5487602331c0a8d03f49e9a7c547cf0499',
};
for(const [name,expected] of Object.entries(licenses)){
  assert.equal(require('node:crypto').createHash('sha256').update(read(name)).digest('hex'),expected,name);
}
assert.equal(json('desktop/package.json').license,'Apache-2.0');
console.log('Verified Apache-2.0, CC BY 4.0 and CC0 1.0.');
