// Export only the built-in, fictitious documents in a fresh, offline renderer.
'use strict';
const {chromium}=require('playwright');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const root=resolve(__dirname,'..'),output=process.argv[2]&&resolve(process.argv[2]);
const slugs=['coast','last-ferry','lecture','annual','island','invitation'];
async function run(){
  const browser=await chromium.launch({headless:true,channel:process.env.PAPERSAIL_BROWSER||'chrome',args:['--allow-file-access-from-files','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1280,height:840}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Unexpected remote resource')});
    await page.goto(pathToFileURL(join(root,'extension/index.html')).href);
    await page.waitForSelector('#trySample');
    const names=await page.evaluate(()=>paperShowcase.names());
    assert.equal(names.length,slugs.length);
    if(output)fs.mkdirSync(output,{recursive:true});
    for(const [i,name] of names.entries()){
      const data=await page.evaluate(async i=>{
        const doc=await paperShowcase.create(i);
        const article=await withOriginals(papersailCore.portableArticle(doc,'handoff'));
        const source=JSON.stringify({format:papersailCore.projectFormat,article});
        const incoming=readProject(source);
        if(!coverData(incoming,'wide')||!coverData(incoming,'square')||unresolvedMedia(incoming).length)throw Error('Invalid sample '+i);
        const style=paperEditions.currentDesign(doc).style;
        const html=transferData(papersailCore.bodyOnly(incoming)).html;
        return {style,source,title:incoming.title,blocks:incoming.blocks.length,transfer:html.length};
      },i);
      const value=JSON.stringify({format:'papersail.style/1',name,style:data.style},null,2)+'\n';
      assert.doesNotMatch(value,/data:|file:|https?:|\.png|\.jpg|\.gif/);
      assert.ok(!value.includes(data.title)&&data.blocks>=5&&data.transfer>0);
      const file=join(root,'examples/styles',slugs[i]+'.style.json');
      if(output){
        fs.writeFileSync(file,value);
        fs.writeFileSync(join(output,String(i+1).padStart(2,'0')+'-'+name+'.papersail.json'),data.source);
      }else assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),JSON.parse(value));
      console.log('PASS',name,data.blocks,'blocks, 2 covers, handoff roundtrip, transfer HTML, style');
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
