'use strict';
// Real desktop renderer and settings. Only the isolated update bridge is simulated.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join,resolve,sep}=require('node:path');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..');
const shots=process.env.PAPERSAIL_UPDATE_SHOTS;
const errors=[];
async function exercise(browser,platform) {
  const win=platform==='win32';
  const page=await browser.newPage({viewport:{width:980,height:650},offline:true});
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    const path=join(root,decodeURIComponent(url.pathname));
    if(url.origin!=='https://studio.test'||!['extension','desktop'].some(d=>path.startsWith(join(root,d)+sep))){
      errors.push(url.origin);return route.abort();
    }
    if(url.pathname==='/extension/index.html'){
      let body=await fs.readFile(path,'utf8');
      const styles=['client',...(win?['windows']:[])].map(s=>'<link rel="stylesheet" href="../desktop/'+s+'.css">').join('');
      body=body.replace('src="bridge.js"','src="../desktop/client.js"').replace('</head>',styles+'</head>');
      return route.fulfill({body,contentType:'text/html;charset=utf-8'});
    }
    return route.fulfill({path});
  });
  await page.addInitScript(platform=>{
    const state={phase:'idle',platform,current:'3.0.0',version:'',notes:'',auto:true,size:0,received:0,
      canInstall:platform==='win32',notify:false,skipped:false,message:''};
    let push;
    window.actions=[];
    window.change=patch=>{Object.assign(state,patch);push({...state});};
    window.papersail={windows:platform==='win32',connections:{},onQuit(flush,resume){window.flush=flush;window.resume=resume;},onState(){},
      updates:{
        get:async()=>({...state}),subscribe:fn=>{push=fn;},
        async act(action){
          actions.push(action);
          if(action==='check')change({phase:'checking',message:''});
          if(action==='disable'||action==='enable')change({auto:action==='enable'});
          if(action==='skip'||action==='later')change({skipped:action==='skip',notify:false});
          if(action==='download')change({phase:'downloading',message:'',received:0,skipped:false});
          if(action==='cancel')change({phase:'available',message:'',received:0});
          if(action==='install')change({message:'请先保存并关闭微信页面。'});
          return {...state};
        }
      }
    };
  },platform);
  const action=name=>page.locator('[data-update="'+name+'"]');
  const click=sel=>page.click(sel);
  const update=obj=>page.evaluate(o=>window.change(o),obj);
  const run=name=>action(name).click();
  const history=()=>page.evaluate(()=>window.actions);
  const key=k=>page.keyboard.press(k);
  const shot=name=>shots&&page.screenshot({path:join(shots,platform+'-'+name+'.png'),animations:'disabled'});
  const settings=()=>click('.shelf-header .shelf-settings');
  const panel=page.locator('#updatePanel');
  await page.goto('https://studio.test/extension/index.html');
  await page.waitForSelector('#firstRun');
  assert(!await page.isVisible('#updateNotice'));
  await settings();await shot('settings');
  assert(await page.isChecked('#dailyUpdates'));
  await page.uncheck('#dailyUpdates');await page.uncheck('#showThumb');
  await click('#checkUpdates');
  await panel.waitFor();
  assert.match(await page.innerText('#updateTitle'),/检查/);
  await update({phase:'error',message:'无法连接 GitHub，请稍后再试。'});
  assert.match(await page.innerText('#updateMessage'),/GitHub/);
  await shot('offline');
  await run('check');await update({phase:'current'});
  await run('dismiss');
  assert(!await page.isChecked('#dailyUpdates'));assert(!await page.isChecked('#showThumb'));
  await click('#dismiss');await settings();
  assert(await page.isChecked('#dailyUpdates'));assert(await page.isChecked('#showThumb'));
  assert.deepEqual(await history(),['check','check']);
  await page.uncheck('#dailyUpdates');await click('#commitShelf');
  await page.locator('#modal').waitFor({state:'hidden'});
  await settings();assert(!await page.isChecked('#dailyUpdates'));
  await page.check('#dailyUpdates');await click('#commitShelf');
  await page.locator('#modal').waitFor({state:'hidden'});
  const notes='修复了中文选字后撤销时偶尔留下拼音的问题。\n再次打开封面设计器时，可以继续上次的排版。';
  const available={phase:'available',version:'3.0.1',size:136314880,notes,notify:true};
  await update(available);
  assert(!await panel.isVisible());
  await shot('notice');
  assert(await page.locator('.shelf-header').evaluate(el=>el.scrollWidth===el.clientWidth));
  await page.locator('#updateNotice').press('Enter');await shot('available');
  await run('release');await click('#refreshRelease');await update(available);await run('later');
  assert(!await panel.isVisible());assert(!await page.isVisible('#updateNotice'));
  await update(available);await click('#updateNotice');await run('skip');
  assert(!await page.isVisible('#updateNotice'));
  await settings();await click('#checkUpdates');assert(!await action('skip').isVisible());
  assert(await page.isVisible('#refreshRelease'));
  await update({...available,notes:'<b>原样显示</b>\n'+notes.repeat(30)});
  assert.equal(await page.locator('#updateNotes b').count(),0);
  assert.match(await page.innerText('#updateNotes'),/^<b>原样显示/);
  assert(await panel.evaluate(el=>el.scrollHeight===el.clientHeight&&el.scrollWidth===el.clientWidth&&
    el.getBoundingClientRect().bottom<=innerHeight&&el.querySelector('section').scrollHeight>el.querySelector('section').clientHeight));
  await run('download');await update({received:34078720});
  assert.equal(await page.locator('progress#updateProgress').evaluate(p=>p.position),.25);
  await shot('progress');await run('cancel');
  await run('download');await update({phase:'error',message:'下载中断。'});
  assert.equal(await action('download').innerText(),'重新下载');
  assert(await page.isVisible('#refreshRelease'));
  await run('download');await update({phase:'ready'});await shot('ready');
  assert(await page.isVisible('#refreshRelease'));
  await run('reveal');
  // Opening the panel and checking a release must not count as an unsaved form.
  assert.equal(await page.evaluate(async()=>{
    const status=await flush('verify');resume('verify');return status;
  }),'saved');
  if(win){
    assert(!(await history()).includes('install'));
    await run('install');
    assert.match(await page.innerText('#updateMessage'),/保存/);
    await update({canInstall:false});assert(!await action('install').isVisible());
  }else{
    assert(!await action('install').isVisible());
    assert.match(await action('reveal').innerText(),/访达/);
    assert.match(await page.innerText('#updateMessage'),/解压[\s\S]+退出纸帆[\s\S]+先打开新版[\s\S]+替换[\s\S]+保留旧版/);
  }
  await key('Escape');await panel.waitFor({state:'hidden'});
  assert(await page.isVisible('#modal'));
  await key('Escape');await page.locator('#modal').waitFor({state:'hidden'});
  assert.deepEqual(await history(),['check','check','disable','enable','release','check','later','skip','download','cancel',
    'download','download','reveal',...(win?['install']:[])]);
  await click('#libraryNew');await page.waitForSelector('#headline');
  await click('#moreDesk');await click('#deskSettings');assert(await page.isChecked('#dailyUpdates'));
  await click('#checkUpdates');await panel.waitFor();await key('Escape');
  await panel.waitFor({state:'hidden'});await click('#dismiss');
  assert(await page.isVisible('#headline'));
  await page.close();
  console.log('PASS update UI',platform,'manual check, saved daily setting, release notes, error, skip/later, cancel, retry, handoff and nested dialogs');
}
(async()=>{
  if(shots)await fs.mkdir(shots,{recursive:true});
  const browser=await chromium.launch({channel:process.env.PAPERSAIL_BROWSER||'chrome',headless:true,
    args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']});
  try {
    for(const platform of ['darwin','win32'])await exercise(browser,platform);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(error=>{console.error(error,errors);process.exitCode=1;});
