// Rebuild after changing examples, references/design.md or the native image renderer.
// Run with node tools/build-skill-gallery.cjs [--check]. No network or DOM required.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {stable} = require('../extension/effects.js');
const root=path.join(__dirname,'../skills/papersail-editor');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const render=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../extension/lab-render.js'),'utf8')+'\nrenderLabBlock');
const photos=Object.fromEntries(['a','b','c'].map(name=>{
  const bytes=fs.readFileSync(path.join(root,'assets',name+'.png'));
  return [name,{name,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),url:'data:image/png;base64,'+bytes.toString('base64')}];
}));
const examples=[];
for(const [,number,label,file,details] of read('references/design.md').matchAll(/^\| \[(\d+) ([^\]]+)\]\(\.\.\/assets\/([\w.-]+)\) \| (.+) \|$/gm)){
  const source=read('assets/'+file).trim();
  const block=file.endsWith('.json') ? JSON.parse(source) : {type:'html',html:source};
  let preview=source;
  if(block.type==='interactive'){
    assert(stable.includes(block.effect));
    preview=render({...block,id:'example'+number},block.pictures.map(k=>photos[k]));
    for(const {name,url} of Object.values(photos))preview=preview.replaceAll(url,'__frame_'+name+'__');
  }
  examples.push({number,label,file,details,block,preview});
}
assert.deepEqual(examples.filter(s=>s.block.type==='interactive').map(s=>s.block.effect),stable);
assert.deepEqual(examples.map(s=>s.file),fs.readdirSync(path.join(root,'assets')).filter(f=>/\.(html|json)$/.test(f)).sort());
const data=JSON.stringify({photos,examples}).replaceAll('<','\\u003c');
const output=fs.readFileSync(path.join(__dirname,'skill-gallery.template.html'),'utf8').replace('{{icon}}',fs.readFileSync(path.join(__dirname,'../extension/assets/128.png'),'base64')).replace('{{version}}',require('../desktop/package.json').version).replace('/*DATA*/',()=>data);
if(process.argv.includes('--check')){
  assert(output===read('references/gallery.html'),'Regenerate the bundled gallery');
}else fs.writeFileSync(path.join(root,'references/gallery.html'),output);
console.log('Gallery ready · '+examples.length+' examples');
