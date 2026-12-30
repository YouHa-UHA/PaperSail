'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {join,resolve,sep}=require('node:path');
const fs=require('node:fs/promises');
(async()=>{
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']});
  const dir=resolve(__dirname,'../extension');
  try{
    const p=await browser.newPage();
    const unexpected=[],errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!=='https://studio.test') {unexpected.push(url.origin);return route.abort()}
      const path=join(dir,decodeURIComponent(url.pathname));
      if(!path.startsWith(dir+sep))return route.abort();
      if(url.pathname==='/index.html'){
        const body=await fs.readFile(path,'utf8');
        return route.fulfill({contentType:'text/html;charset=utf-8',body});
      }
      return route.fulfill({path});
    });
    await p.addInitScript(()=>{
      window.directives=[];
      window.addEventListener('securitypolicyviolation',ev=>window.directives.push(ev.effectiveDirective));
    });
    p.setDefaultTimeout(6000);
    await p.goto('https://studio.test/index.html');
    await p.click('#trySample');
    await p.waitForSelector('#article img');
    const supported=await p.evaluate(async()=>{
      await document.fonts.ready;
      const image=document.querySelector('#article img');
      await image.decode();
      const blob=await (await fetch(image.src)).blob();
      const img=new Image();
      img.src=URL.createObjectURL(blob);
      await img.decode();
      URL.revokeObjectURL(img.src);
      const doc=unionDraft(),key=doc.blocks.find(b=>b.pictures).pictures[0];
      const portable=await withOriginals({...doc,assets:{[key]:doc.assets[key]}});
      return [img.naturalWidth>0,portable.assets[key].dataUrl.startsWith('data:image/'),window.directives];
    });
    assert.deepEqual(supported,[true,true,[]]);
    await p.evaluate(async()=>{
      const script=document.createElement('script');
      script.textContent='window.inlineRan=true';
      document.head.append(script);
      await fetch('https://blocked.invalid/fixture').catch(()=>{});
      new Image().src='https://blocked.invalid/photo';
    });
    await p.waitForFunction(()=>window.directives.length>=3);
    const directives=await p.evaluate(()=>window.directives);
    assert.equal(await p.evaluate(()=>window.inlineRan),undefined);
    for(const directive of ['script-src-elem','connect-src','img-src'])assert.ok(directives.includes(directive));
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS local fonts, article and blob images, bundled originals, blocked inline scripts and external requests.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
