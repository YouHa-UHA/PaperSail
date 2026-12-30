'use strict';
const {app,ipcMain,BrowserWindow,session,shell}=require('electron');
const {execFile}=require('node:child_process');
const {join}=require('node:path');
const {createConnections}=require('./connections.cjs');
const {tools}=require('./papersail.cjs');
const {connector,executable,windows}=require('./product.cjs');

// Probe the installed launcher, stdio server and editor without reading a draft.
// No arguments, command names or file paths are accepted from the renderer.
function probe(args,stdin='') {
  return new Promise((resolve,reject)=>{
    const env={...process.env,PAPERSAIL_DIAGNOSTIC:'1'};
    if(!windows)env.PAPERSAIL_SOCKET=process.env.PAPERSAIL_SOCKET||join(app.getPath('userData'),'agent','papersail.sock');
    const child=execFile(join(__dirname,executable),args,{env,windowsHide:true,timeout:12000,maxBuffer:2*1024*1024},(err,stdout,stderr)=>{
      if (err) {
        let message;
        try {message=JSON.parse(stderr).error;} catch {}
        return reject(Error(message || (err.killed?'诊断超时，请稍后重试。':'本机工具无法启动，请检查纸帆的安装位置。')));
      }
      try {resolve(stdout.trim().split('\n').map(s=>JSON.parse(s)));}
      catch {reject(Error('工具返回了无法识别的数据。'));}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(stdin);
  });
}

async function diagnose() {
  const request=(id,method,params={})=>JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n';
  const version=app.getVersion();
  const [hello,catalog,response]=await probe(['mcp','other'],
    request(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'papersail-check',version}})+
    request(undefined,'notifications/initialized')+request(2,'tools/list')+
    request(3,'tools/call',{name:'get_capabilities',arguments:{}}));
  const listed=catalog?.result?.tools;
  if (hello?.result?.serverInfo?.name!==connector || hello.result.serverInfo.version!==version || !Array.isArray(listed) ||
      listed.length!==tools.length || !tools.every(t=>listed.some(entry=>entry.name===t.name))) {
    throw Error('MCP 工具与当前客户端不一致，请完全退出纸帆后重新打开。');
  }
  const item=response?.result?.content?.[0];
  if (!item || response.result.isError) throw Error(item?.text||'无法从本机 MCP 读取能力。');
  const live=JSON.parse(item.text);
  const [cli]=await probe(['get_capabilities','--json','{}']);
  if (live.version!==version || live.connectorVersion!==version || !cli.ok ||
      JSON.stringify(live)!==JSON.stringify(cli.data)) throw Error('运行中的客户端与本机工具版本不一致，请重启纸帆。');
  return live;
}

function registerCenter(isEditor,{access,drain,canEnable},closing=()=>false) {
  // Isolate the development build from installed host configurations.
  // Tests supply a disposable HOME and socket for actual launcher integration.
  const isolated=windows || require('./product.cjs').development;
  const home=isolated ? join(app.getPath('userData'),'ai-sandbox') : undefined;
  if (home&&!windows) require('node:fs').mkdirSync(home,{recursive:true,mode:0o700});
  const connections=createConnections({access,home,appPath:app.getAppPath()});
  const ready=connections.recoverAll();
  let testing,examples;
  function register(name,fn) {
    ipcMain.handle('connections:'+name,async(event,...args)=>{
      if (!isEditor(event)) return {ok:false,error:'仅供纸帆工作台使用。'};
      try {await ready;return {ok:true,data:await fn(...args)};}
      catch (err) {return {ok:false,error:err.code?'操作未完成，请检查本机安装。':err.message};}
    });
  }
  register('inspect',async()=>({...await connections.inspectConnections(),links:access.inspect(),version:app.getVersion(),tools,isolated}));
  register('launch',async id=>{
    // Never launch a path from an AI configuration file or the renderer.
    const path=await connections.findApp(id);
    if(!path || await shell.openPath(path)) throw Error('没有找到可打开的应用，请手动打开后新建会话。');
  });
  register('diagnose',()=>testing??=diagnose().finally(()=>{testing=null;}));
  const changing=new Map();
  async function change(id,action,manual) {
    if (closing()) throw Error('正在退出纸帆，请稍后重试。');
    if (changing.has(id)) throw Error('正在处理此连接，请稍后再试。');
    const pending=(async()=>{
      if (action==='disconnect') {access.disable(id);await drain();return;}
      if (action==='recover') return connections.recover(id);
      if(windows && !canEnable())throw Error('本机连接尚未就绪，请检查连接状态后重试。');
      // In the side-by-side preview the user installs a *separate* MCP entry.
      // Only issue a grant for the local socket. Never report a sandbox edit as a real setup.
      if (isolated) {access.enable(id,true);return {backup:false};}
      if (id==='codex'||id==='workbuddy') {
        const result=manual===true ? await connections.installSkill(id) : await connections.configure(id);
        return {backup:!!result.backup};
      }
      access.enable(id,manual===true);
      return {backup:false};
    })();
    changing.set(id,pending);
    try {return await pending;} finally {changing.delete(id);}
  }
  register('connect',(id,manual)=>change(id,'connect',manual));
  register('disconnect',id=>change(id,'disconnect'));
  register('recover',id=>change(id,'recover'));
  register('examples',async()=>{
    if (examples&&!examples.isDestroyed()) {examples.show();examples.focus();return;}
    const docs=session.fromPartition('papersail-examples');
    docs.setPermissionRequestHandler((_wc,_type,cb)=>cb(false));
    docs.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_req,cb)=>cb({cancel:true}));
    const view=examples=new BrowserWindow({width:1136,height:820,minWidth:430,minHeight:500,
      title:'纸帆 · 组件示例',show:false,
      webPreferences:{session:docs,contextIsolation:true,nodeIntegration:false,sandbox:true}});
    view.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    view.webContents.on('will-navigate',ev=>ev.preventDefault());
    try {
      const {skillPath}=await connections.inspectConnections();
      await view.loadFile(join(skillPath,'references','gallery.html'));
      if (!view.isDestroyed()) view.show();
    } catch {if (!view.isDestroyed()) view.destroy(); throw Error('内置示例无法打开，请检查安装包。');}
  });
  return {settle:()=>Promise.allSettled([ready,...changing.values()])};
}
module.exports={registerCenter};
