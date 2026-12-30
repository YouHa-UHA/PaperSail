'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');

// A source archive has neither output. Once either exists they must be a pair.
// Inspect the Vite IIFE's literal version export without executing ignored files.
module.exports=function checkGenerated(root,expected,{packaged=false}={}){
  const ui=join(root,'extension/generated/papersail.js');
  const gallery=join(root,packaged?'desktop':'skills','papersail-editor/references/gallery.html');
  if(!packaged&&!fs.existsSync(ui)&&!fs.existsSync(gallery))return;
  const reason='Run npm run build and repackage PaperSail '+expected;
  for(const file of [ui,gallery])assert.ok(fs.existsSync(file),'Missing '+file+'. '+reason);
  const versions=[...fs.readFileSync(ui,'utf8').matchAll(/\.version\s*=\s*(['"`])(\d+\.\d+\.\d+)\1/g)];
  assert.deepEqual(versions.map(match=>match[2]),[expected],'Stale editor bundle. '+reason);
  const sample=fs.readFileSync(gallery,'utf8').match(/<small>v([^<]+)<\/small>/);
  assert.equal(sample?.[1],expected,'Stale component gallery. '+reason);
};

// Both platform builders call this on the files actually copied into the app.
if (require.main === module) {
  const root=process.argv[2];
  const expected=require('../desktop/package.json').version;
  assert.equal(JSON.parse(fs.readFileSync(join(root,'package.json'),'utf8')).version,expected);
  module.exports(root,expected,{packaged:true});
}
