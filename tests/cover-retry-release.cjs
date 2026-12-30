// Fake editor in an isolated page. Instrument every write and upload.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const p=await browser.newPage({offline:true});
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html; charset=utf-8',body:
    '<div class="appmsg_account_name">测试号</div><input name="title"><textarea name="digest"></textarea><div class="ProseMirror" contenteditable="true"><p><br></p></div>'}):r.abort());
  await p.goto('https://editor.test');
  await p.addScriptTag({path:resolve(__dirname,'../extension/wechat.js')});
  await p.evaluate(()=>{
    const box=document.querySelector('.ProseMirror');
    const art=document.createElement('canvas');art.width=235;art.height=100;
    const article={title:'潮声',digest:'样例',html:'<p>旧船票</p>',images:[],cover:{wide:[0,0,1,1],square:[0,0,100/235,1],width:235,height:100,dataUrl:art.toDataURL()}};
    window.counts={set:0,cover:0,upload:0};window.fail=true;
    async function invoke(o){
      if(o.op==='support')return {ok:true,canEdit:true,canUpload:true};
      if(o.op==='get')return {ok:true,html:box.innerHTML};
      counts[o.op]++;
      if(o.op==='set'){box.innerHTML=o.html;return {ok:true};}
      if(o.op==='cover')return {ok:!window.fail,error:'模拟封面失败'};
      if(o.op==='upload')return {ok:true,url:'https://mmbiz.qpic.cn/fake/cover/0'};
      throw Error('unexpected action');
    }
    window.probe=()=>__papersailHandle({type:'PAPERSAIL_PROBE'},invoke);
    window.send=(q,only)=>__papersailHandle({type:'PAPERSAIL_IMPORT',fingerprint:q.fingerprint,
       article:only?{coverOnly:only,images:[]}:article,overwrite:!q.blank},invoke);
  });
  const first=await p.evaluate(async()=>send(await probe()));
  assert.ok(first.cover?.retry&&first.partial,JSON.stringify(first).slice(0,480));
  const retry=await p.evaluate(async token=>{const q=await probe();window.fail=false;return [q.coverRetry===token,await send(q,token),await send(q,token),counts];},first.cover.retry);
  assert.ok(retry[0]&&retry[1].ok&&!retry[2].ok,JSON.stringify(retry));
  assert.deepEqual(retry[3],{set:1,cover:2,upload:1});
  for(const change of ['same','title','switch']){
    const out=await p.evaluate(async change=>{
      window.fail=true;const bad=await send(await probe());
      const q=await probe();
      if(change==='same')document.querySelector('.ProseMirror').innerHTML='<p>手写修正</p>';
      if(change==='title')document.querySelector('[name=title]').value='修改过的标题';
      if(change==='switch')document.querySelector('.appmsg_account_name').textContent='另一个号';
      const before={...counts};const r=await send(q,bad.cover.retry);return [r.ok,before,counts];
    },change);
    assert.equal(out[0],false);assert.deepEqual(out[1],out[2]);
  }
  console.log('PASS cover retry uses one cached upload, no second body edit, rejects stale, switched or changed targets');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
