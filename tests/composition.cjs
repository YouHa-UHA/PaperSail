// node tests/composition.cjs <PaperSail.exe|纸帆.app> [02-下班以后.papersail.json [950]]
// Exercise Chromium IME transactions in the packaged editor. Native candidate
// windows and hardware shortcuts still require a check on each platform.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');
const desktop=require('../tools/test-desktop.cjs');

const [bundle,input,pause]=process.argv.slice(2);
const [undo,redo,save]=process.platform==='win32'
  ?['Control+z','Control+y','Control+s']:['Meta+z','Meta+Shift+z','Meta+s'];
const holds=pause===undefined?[0,500,950,3000]:[Number(pause)];
const qa=process.env.PAPERSAIL_QA_DIR;
const errors=[],cases=[];
let app,page,cdp,stage='arguments';

async function launch(dir){
  stage='isolated desktop';
  ({app,page}=await desktop.launch(resolve(bundle),dir,1280,824));
  page.setDefaultTimeout(12000);
  page.on('pageerror',()=>errors.push('Renderer error at '+stage));
  await page.route(/^https?:/i,r=>{errors.push('Unexpected network request at '+stage);return r.abort();});
  cdp=await page.context().newCDPSession(page);
  await page.evaluate(()=>{
    window.imeEvents=[];
    for(const type of ['compositionstart','compositionupdate','compositionend','keydown']){
      window.addEventListener(type,e=>{
        if(type==='keydown'&&!['z','y'].includes(e.key.toLowerCase()))return;
        window.imeEvents.push({type,field:e.target.id,value:e.key||e.data,trusted:e.isTrusted,handled:e.defaultPrevented});
      });
    }
  });
}
async function close(){
  await cdp.detach();
  await Promise.all([
    app.waitForEvent('close',{timeout:18000}),
    app.evaluate(({BrowserWindow})=>{setImmediate(()=>BrowserWindow.getAllWindows()[0].close());})
  ]);
  app=page=null;
}
async function sample(){
  // Use the real handoff format and normal file picker even on a clean CI runner.
  const source=input?fs.readFileSync(resolve(input),'utf8'):await page.evaluate(async()=>{
    const doc=await paperShowcase.create(1);
    const article=await withOriginals(papersailCore.portableArticle(doc,'handoff'));
    return JSON.stringify({format:papersailCore.projectFormat,article});
  });
  const {article}=JSON.parse(source);
  assert(article.title.startsWith('下班以后'),'Expected the fictional last-ferry sample');
  return {original:article,file:input?resolve(input):{
    name:'02-下班以后.papersail.json',mimeType:'application/json',buffer:Buffer.from(source)
  }};
}
const click=selector=>page.locator(selector).click();
const key=shortcut=>page.keyboard.press(shortcut);
const saved=()=>page.waitForFunction(()=>draft?.revision&&!switching&&!storageError&&!dirty&&committedSerial===editSerial);
const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
async function settle(){
  await page.waitForFunction(()=>!papersailWorkspace.composing()&&!papersailWriting.context()?.composing);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
}
async function home(){
  await click('#drafts');
  await page.waitForSelector('#libraryNew');
  await page.waitForFunction(()=>!switching);
}
async function shot(name){
  if(!qa||!page)return;
  fs.mkdirSync(qa,{recursive:true});
  await page.screenshot({path:join(qa,name+'.png'),scale:'css',animations:'disabled'});
}

// Check three separate representations. While candidates are active only the
// DOM should contain preedit text. A clean history alone cannot prove this.
async function observe(d){
  return page.evaluate(async({id,field,block})=>{
    const body=field==='article',key=field==='headline'?'title':'digest';
    const target=document.getElementById(field);
    const line=body?target.querySelector('[data-id="'+block+'"] .edit'):target;
    const c=papersailWriting.context(),pos=fieldPosition();
    const value=doc=>body?doc.blocks.find(b=>b.id===block).text:doc[key];
    const disk=await library.read(id);
    return {id:draft.id,ui:field==='digest'?line.value:line.textContent,
      visible:!!line.getClientRects().length,model:value(draft),disk:value(disk),
      focused:document.activeElement===target&&(!body||c.blockId===block),
      caret:body?[c.fromOffset,c.toOffset]:[pos?.start,pos?.end],
      composing:papersailWorkspace.composing(),bodyComposing:c.composing,
      history:{past:past.length,future:future.length},revision:disk.revision,serial:editSerial,dirty};
  },d);
}
async function check(d,prefix,step,persist=false){
  stage=d.name+' '+step;
  await settle();
  if(persist)await saved();
  const s=await observe(d),expected=prefix+d.before;
  assert.equal(s.id,d.id);
  assert(s.visible&&s.focused,'Lost editor focus');
  assert.equal(s.ui,expected,'Visible text');
  assert.equal(s.model,expected,'Draft text');
  assert.deepEqual(s.caret,[prefix.length,prefix.length],'Selection after '+step);
  if(persist)assert.equal(s.disk,expected,'Persisted text');
  return s;
}
async function candidate(d,text,hold){
  const before=await check(d,'','baseline',true);
  stage=d.name+' candidate';
  await page.evaluate(()=>{window.imeEvents.length=0;});
  await compose(text);
  if(hold)await delay(hold);
  const s=await observe(d);
  assert(s.visible&&s.focused&&s.composing,'Expected a live candidate');
  if(d.field==='article')assert(s.bodyComposing,'ProseMirror left composition');
  assert.equal(s.ui,text+d.before,'Preedit text not shown');
  assert.equal(s.model,d.before,'Preedit leaked into the draft');
  assert.equal(s.disk,d.before,'Preedit persisted');
  assert.equal(s.revision,before.revision,'Unexpected save');
  assert.equal(s.serial,before.serial,'Preedit marked the draft edited');
  assert(!s.dirty,'Pending preedit save');
  assert.deepEqual(s.history,before.history,'Preedit changed undo or redo');
  return before;
}
async function lifecycle(d,pinyin,final){
  const log=await page.evaluate(()=>window.imeEvents);
  const events=log.filter(e=>e.field===d.field);
  assert.equal(events.filter(e=>e.type==='compositionstart'&&e.trusted).length,1);
  assert(events.some(e=>e.type==='compositionupdate'&&e.trusted&&e.value===pinyin));
  // CDP can dispatch an untrusted compositionend. Check its data and target.
  assert.deepEqual(events.filter(e=>e.type==='compositionend').map(e=>e.value),[final]);
}
async function exercise(d,hold){
  const [pinyin,word]=hold===3000?['a','啊']:['wan','晚风'];
  const before=await candidate(d,pinyin,hold);
  stage=d.name+' confirm';
  if(pinyin==='wan'){await compose('晚');await compose(word);}
  await cdp.send('Input.insertText',{text:word});
  const after=await check(d,word,'commit');
  assert.deepEqual(after.history,{past:before.history.past+1,future:0},'Expected one undo step');
  await lifecycle(d,pinyin,word);
  await key(undo);await check(d,'',undo);
  await key(redo);await check(d,word,redo);
  const keys=await page.evaluate(()=>window.imeEvents.filter(e=>e.type==='keydown'&&e.trusted&&e.handled)
    .map(e=>[e.field,e.value.toLowerCase()]));
  assert.deepEqual(keys,[[d.field,'z'],[d.field,process.platform==='win32'?'y':'z']]);
  await click('#undo');await check(d,'','toolbar undo');
  await click('#redo');await check(d,word,'toolbar redo');
  return word;
}
async function cancelWithRedo(d,word){
  await key(undo);
  const before=await candidate(d,'an',950);
  assert(before.history.future>0,'Cancellation test needs an existing redo');
  await compose('');
  const after=await check(d,'','cancel',true);
  assert.deepEqual(after.history,before.history,'Cancellation altered history');
  assert.equal(after.revision,before.revision,'Cancellation saved a new revision');
  await key(redo);await check(d,word,'redo after cancellation');
}
async function consecutive(d){
  // Do not pause or wait for autosave between commits.
  const base=await check(d,'','before consecutive words',true);
  for(const [pinyin,text] of [['wan','晚风'],['hai','海']]){
    await compose(pinyin);
    await cdp.send('Input.insertText',{text});
    await settle();
  }
  const s=await check(d,'晚风海','consecutive words');
  assert.equal(s.history.past,base.history.past+2);
  await key(undo);await check(d,'晚风','undo second word');
  await key(undo);await check(d,'','undo first word');
  await key(redo);await check(d,'晚风','redo first word');
  await key(redo);await check(d,'晚风海','redo second word');
  return '晚风海';
}
async function body(kind,hold,seed){
  const name=kind+'-'+hold;
  stage='open '+name;
  const fresh=kind==='new',title=fresh?'纸帆组字练习 '+hold:seed.original.title;
  if(fresh){
    await click('#libraryNew');await page.waitForSelector('#headline');
    await page.keyboard.insertText(title);await key('Enter');
  }else{
    await click('#moreNew');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('#openProject')]);
    await picker.setFiles(seed.file);await page.waitForSelector('#headline');
  }
  await saved();
  const doc=await page.evaluate(()=>{
    const b=draft.blocks.find(item=>item.type==='p');
    return {id:draft.id,block:b.id,before:b.text,title:draft.title,digest:draft.digest};
  });
  assert.equal(doc.title,title);
  assert.equal(doc.before,fresh?'':seed.original.blocks.find(b=>b.type==='p').text);
  if(!fresh){
    assert.notEqual(doc.id,seed.original.id);
    await page.evaluate(id=>papersailWriting.focus(id,0),doc.block);
  }
  const d={...doc,field:'article',name};
  let word=await exercise(d,hold);
  if(hold===950)await cancelWithRedo(d,word);
  if(hold===0){
    await key(undo);
    word=await consecutive(d);
  }
  await key(save);await check(d,word,'save',true);
  await shot(name+'-saved');
  cases.push({...d,word});await home();
  console.log('PASS',name);
}
async function fields(){
  stage='open title and digest';
  await click('#libraryNew');await page.waitForSelector('#headline');
  await page.keyboard.insertText('原题');await saved();
  const id=await page.evaluate(()=>draft.id);
  const expected={id};
  for(const field of ['headline','digest']){
    const title=field==='headline',before=title?'原题':'原摘要';
    if(!title){
      await click('[data-pane="covers"]');await click('#digest');
      await page.keyboard.insertText(before);await saved();
    }
    await page.evaluate(field=>{
      const node=document.getElementById(field);
      node.focus();
      if(field==='headline')getSelection().collapse(node.firstChild,0);
      else node.setSelectionRange(0,0);
    },field);
    const d={field,id,before,name:field};
    const word=await exercise(d,950);
    await cancelWithRedo(d,word);
    await check(d,word,'autosave',true);
    expected[title?'title':'digest']=word+before;
    console.log('PASS',field);
  }
  cases.push({...expected,name:'fields'});await home();
}
async function boundaries(){
  stage='cross-paragraph replacement';
  await page.evaluate(async()=>{
    const {blocks}=parsePaperSailHtml('<section><b>例文</b></section>',{},{whole:true});
    const dataUrl=document.createElement('canvas').toDataURL();
    await openDraft(createDraft({title:'选区与图片',assets:{photo:{name:'test.png',dataUrl}},
      blocks:[block('p','abc'),block('p','def'),...blocks,block('image','图注','photo')]}));
  });
  await saved();
  const selection={type:'text',anchor:2,head:8};
  const original=['abc','def','例文','图注'];
  const read=async()=>page.evaluate(async()=>{
    const lines=a=>a.blocks.map(b=>b.text);
    return {model:lines(draft),disk:lines(await library.read(draft.id)),past:past.length,
      selection:papersailWriting.bookmark()?.selection};
  });
  await page.evaluate(selection=>papersailWriting.restore({id:draft.id,selection},true),selection);
  const before=await read();
  assert.deepEqual(before.selection,selection);
  await compose('wan');
  await page.evaluate(()=>save());
  const pending=await read();
  assert.deepEqual(pending.model,original);
  assert.deepEqual(pending.disk,original);
  assert.equal(pending.past,before.past);
  await compose('');await settle();
  assert.deepEqual(await read(),before);
  await compose('wan');await cdp.send('Input.insertText',{text:'晚'});await settle();
  assert.deepEqual((await read()).model,['a晚f','例文','图注']);
  await key(undo);await settle();await saved();
  assert.deepEqual(await read(),before);
  console.log('PASS cross-paragraph cancel and undo restore text and selection');

  for(const [selector,index] of [['[data-card-text]',2],['#caption',3]]){
    stage='nested field '+selector;
    if(index===3){
      await click('[data-pane=design]');
      await click('#article [data-id] img');
    }
    await click(selector);
    await page.evaluate(selector=>{
      const el=document.querySelector(selector);
      if(el.isContentEditable)getSelection().collapse(el.firstChild,0);
      else el.setSelectionRange(0,0);
    },selector);
    await compose('wan');
    assert(await page.evaluate(()=>papersailWorkspace.composing()));
    assert.deepEqual((await read()).model,original);
    await compose('');await settle();
    assert.deepEqual((await read()).model,original);
    assert.equal((await read()).past,before.past);
    await compose('wan');await cdp.send('Input.insertText',{text:'晚'});await settle();await saved();
    assert.equal((await read()).disk[index],'晚'+original[index]);
    await click('#undo');await saved();
    assert.deepEqual((await read()).disk,original);
    console.log('PASS preedit, cancel, commit and undo in',selector);
  }
  await page.evaluate(()=>papersailWriting.focus(draft.blocks[0].id,3));
  stage='save previous English text while composing';
  await page.keyboard.type('xyz');
  await compose('wan');
  await page.evaluate(()=>save());
  assert.equal((await read()).disk[0],'abcxyz');
  await cdp.send('Input.insertText',{text:'晚'});await settle();
  assert.equal((await read()).model[0],'abcxyz晚');
  await key(undo);await saved();
  assert.equal((await read()).disk[0],'abcxyz');
  await key(undo);await saved();
  assert.deepEqual((await read()).disk,original);
  console.log('PASS save during composition and keep preceding typing separate');
  await home();
}
async function reopen(d){
  stage='reopen '+d.name;
  await click('[data-open="'+d.id+'"]');await page.waitForSelector('#headline');await saved();
  assert.equal(await page.innerText('#headline'),d.title);
  assert.equal(await page.inputValue('#digest'),d.digest);
  if(d.block){
    await page.evaluate(({block,word})=>papersailWriting.focus(block,word.length),d);
    await check(d,d.word,'restart',true);
  }
  await home();
}
async function run(){
  assert(['win32','darwin'].includes(process.platform)&&bundle&&process.argv.length<=5);
  assert(holds.every(ms=>[0,500,950,3000].includes(ms)));
  const dir=fs.mkdtempSync(join(fs.realpathSync.native(tmpdir()),'ps-ime-'));
  try{
    await launch(dir);await page.waitForSelector('#firstRun');
    stage='fictional handoff sample';
    const seed=await sample();
    for(const kind of ['new','import'])for(const hold of holds)await body(kind,hold,seed);
    await fields();await boundaries();await close();await launch(dir);
    for(const d of cases)await reopen(d);
    await close();
    assert.deepEqual(errors,[]);
    console.log('PASS: composition, history, focus and persisted edits in',cases.length,'reopened drafts.');
  }catch(error){
    await shot('composition-failure').catch(()=>{});
    throw error;
  }finally{
    if(app)await app.close().catch(()=>{});
    fs.rmSync(dir,{force:true,recursive:true,maxRetries:5});
  }
}
run().catch(error=>{
  console.error('FAILED at',stage,error.name,error.code||'',error instanceof assert.AssertionError?error.message:error.message.split('\n')[0]);
  process.exitCode=1;
});
