'use strict';

const { app, BrowserWindow, WebContentsView, Menu, ipcMain, session, dialog } = require('electron');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');

const {profile}=require('./product.cjs');
const windows=process.platform==='win32' ? require('./windows.cjs') : null;
if (windows) windows.configure(app,profile);
// Always honor a test or portable profile. Select the Mac profile before locking.
if (process.platform==='darwin' && !app.commandLine.hasSwitch('user-data-dir')) {
  try { require('./public-profile.cjs').prepare(profile); }
  catch {
    dialog.showErrorBox('暂时无法打开稿件库','请先退出纸帆 2 对外版，检查本机空间和资料目录权限，再打开纸帆 3。原稿件库不会被覆盖。');
    app.exit(1);
    throw Error('无法安全准备独立的公开稿件库');
  }
  app.setPath('userData',profile);
  app.setPath('sessionData',profile);
}

const editorURL = pathToFileURL(join(__dirname, '../extension/index.html')).href;
const official = 'https://mp.weixin.qq.com';
const allowedOrigins = new Set([official, 'https://open.weixin.qq.com', 'https://login.weixin.qq.com']);
const tabs = new Map();
const {WechatSession}=require('./wechat-session.cjs');
const transfer=new WechatSession();
const sidebar = 310;
const toolbar = 116+(windows?.frameHeight||0);
let win;
let current = null;
let lastPage = null;
// Both entries share tabs and the same WeChat session. Only the editor can transfer.
let entry = null;
let expanded = false;
let closing = null, agent, center;
let allowClose = false;
let resumeStartup;

function allowed(url) {
  try {
    const location = new URL(url);
    return allowedOrigins.has(location.origin) && location.protocol === 'https:' &&
      !location.username && !location.password;
  } catch {
    return false;
  }
}

function active() {
  return tabs.get(current);
}

function layout() {
  const [width, height] = win.getContentSize();
  const x = entry === 'library' || expanded ? 0 : sidebar;
  active()?.view.setBounds({ x, y:toolbar, width:width-x, height:height-toolbar });
}

function broadcast() {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  const tab = active();
  const visible = Array.from(tabs.values());
  win.webContents.send('browser:state', {
    active:current,
    fromLibrary:entry === 'library',
    expanded:entry === 'library' || expanded,
    loading:tab?.wc.isLoadingMainFrame() ?? false,
    back:tab?.wc.navigationHistory.canGoBack() ?? false,
    forward:tab?.wc.navigationHistory.canGoForward() ?? false,
    error:tab?.error || '',
    generation:tab?.generation,
    pages:visible.map(item => ({
      id:item.wc.id,
      title:item.wc.getTitle().slice(0,65) || '微信公众平台'
    }))
  });
}

function show(id) {
  const previous=active();
  if (previous && previous.id!==id) transfer.interrupt(previous);
  if (id === null) {
    expanded=false;
    entry=null;
  } else lastPage=id;
  for (const tab of tabs.values()) tab.view.setVisible(tab.wc.id === id);
  current = id;
  layout();
  if (id === null) win.webContents.focus();
  broadcast();
}

function forget(tab) {
  if (!tabs.delete(tab.id)) return;
  transfer.interrupt(tab);
  if (!win || win.isDestroyed()) return;
  win.contentView.removeChildView(tab.view);
  if (current === tab.id) {
    const sibling = [...tabs.values()].at(-1);
    show(sibling?.id ?? null);
  } else broadcast();
}

function browserPage(supplied = {}) {
  const view = new WebContentsView({
    ...supplied,
    webPreferences: {
      ...supplied.webPreferences,
      partition:'persist:papersail-wechat',
      preload:join(__dirname,'guest.cjs'),
      nodeIntegration:false,
      contextIsolation:true,
      sandbox:true,
      webSecurity:true,
      allowRunningInsecureContent:false,
      webviewTag:false,
      navigateOnDragDrop:false,
      backgroundThrottling:false
    }
  });
  const wc = view.webContents;
  const tab = {view, wc, id:wc.id, generation:0, error:''};
  tabs.set(wc.id, tab);
  win.contentView.addChildView(view);
  function restrict(event, details) {
    const url = typeof details === 'string' ? details : event.url || details?.url;
    if (!allowed(url)) {
      event.preventDefault();
      tab.error = '已停留在当前页面。内置浏览器仅用于微信公众平台。';
      broadcast();
    }
  }
  wc.on('will-navigate',restrict);
  wc.on('will-redirect',restrict);
  wc.setWindowOpenHandler(({url})=>{
    if (current!==tab.id || transfer.writing || (url !== 'about:blank' && !allowed(url))) return {action:'deny'};
    // Keep the opener relationship for WeChat's new-article window.
    return {
      action:'allow',
      // Each article is an independent tab. Closing its opener must not discard edits.
      outlivesOpener:true,
      createWindow:options=>browserPage(options).wc
    };
  });
  wc.on('did-start-navigation', (event, url, sameDocument, mainFrame)=>{
    if (!(event.isMainFrame ?? mainFrame)) return;
    transfer.interrupt(tab);
    tab.error = '';
    broadcast();
  });
  wc.on('did-fail-load',(_event,code,_description,_url,mainFrame)=>{
    if (mainFrame && code !== -3) {
      tab.error = '页面加载失败，请检查网络后刷新。';
      broadcast();
    }
  });
  wc.on('render-process-gone',()=>{
    transfer.interrupt(tab);
    tab.error='页面进程已退出，请刷新。';
    broadcast();
  });
  for (const event of ['did-start-loading','did-stop-loading','page-title-updated','did-navigate-in-page']) {
    wc.on(event,broadcast);
  }
  wc.once('destroyed',()=>forget(tab));
  show(wc.id);
  return tab;
}

function openPage(origin) {
  if (active()) return;
  entry=origin;
  const previous = tabs.get(lastPage) || [...tabs.values()].at(-1);
  if (previous) return show(previous.id);
  const tab = browserPage();
  tab.wc.loadURL(official+'/').catch(()=>{ /* did-fail-load updates the panel */ });
}

function isEditor(event) {
  return win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === editorURL;
}

ipcMain.handle('browser:navigate',async(event,action,id)=>{
  if (!isEditor(event) || closing || transfer.writing) return;
  const tab = active();
  switch (action) {
    case 'editor': return show(null);
    case 'wechat': return openPage('editor');
    case 'wechat-library': return openPage('library');
    case 'select':
      if (tab && tabs.has(id)) show(id);
      return;
  }
  if (!tab || tab.id !== id) return;
  const history = tab.wc.navigationHistory;
  if (action==='expand' && entry==='editor') {
    expanded=!expanded;
    layout();
    broadcast();
  }
  if (action==='back' && history.canGoBack()) history.goBack();
  if (action==='forward' && history.canGoForward()) history.goForward();
  if (action==='reload') tab.wc.reload();
  if (action==='home') tab.wc.loadURL(official+'/').catch(()=>{});
  if (action==='close') tab.wc.close({waitForBeforeUnload:true});
});

// Guest messages may come only from the main frame of the requested web view.
// The library's browser entry is deliberately browse-only.
function editorTab(event,id) {
  const tab=active();
  if (!isEditor(event) || closing || entry!=='editor' || !tab || tab.id!==id || tab.wc.isDestroyed()) return;
  const target=tab.wc.getURL();
  if (allowed(target) && new URL(target).origin===official && !tab.wc.isLoadingMainFrame()) return tab;
}
ipcMain.on('papersail:response',(event,id,result)=>{
  if (event.senderFrame && event.senderFrame===event.sender.mainFrame) transfer.receive(event.sender,id,result);
});
ipcMain.handle('browser:probe',(event,id)=>transfer.probe(editorTab(event,id)));
ipcMain.handle('browser:insert',(event,id,fingerprint,article,overwrite)=>
  transfer.insert(editorTab(event,id),fingerprint,article,overwrite));

function startClose(update) {
  // Reject new agent calls, then let already accepted writes reach the editor.
  const id=randomUUID();
  closing={id,update,timer:setTimeout(()=>finishClose(id,'timeout'),5000).unref()};
  Promise.all([agent.drain(),center.settle()]).then(()=>{
    if (closing?.id===id && win && !win.isDestroyed()) win.webContents.send('editor:flush',id);
  }).catch(()=>finishClose(id,'failed'));
}

function resumeClose(id) {
  closing=null;
  win.webContents.send('editor:resume',id);
  resumeStartup?.();
}

async function finishClose(id,result) {
  if (!closing || closing.id!==id || closing.finishing || !win || win.isDestroyed()) return;
  closing.finishing=true;
  clearTimeout(closing.timer);
  const form=result==='form';
  // Updating cannot discard unsaved work, even if a normal quit would allow it.
  if (closing.update) {
    const {handoff,resolve,reject}=closing.update;
    if(result!=='saved'||tabs.size||transfer.writing){
      resumeClose(id);
      resolve(form?'请先应用或关闭未完成的编辑，再安装。':'保存尚未完成，请检查稿件后再安装。');
      return;
    }
    try {await handoff();}
    catch(error){resumeClose(id);reject(error);return;}
    resolve(true);
  }
  if (result!=='saved' && dialog.showMessageBoxSync(win,{
    type:'warning',message:form?'还有未应用的编辑':'本地稿件还没有保存完成',
    detail:form?'退出会放弃当前窗口尚未插入或应用的内容。':'请返回工作台重试或导出可编辑稿件包。仍然退出可能丢失最新修改。',
    buttons:[form?'继续编辑':'返回工作台','仍然退出'],defaultId:0,cancelId:0
  })===0) {
    resumeClose(id);
    if (!form) show(null);
    return;
  }
  allowClose=true;
  win.close();
}

ipcMain.on('editor:flushed',(event,id,result)=>{
  if (isEditor(event)) finishClose(id,result);
});

function createWindow() {
  win=new BrowserWindow({
    width:1380,height:900,minWidth:980,minHeight:650,show:false,
    title:app.getName(),backgroundColor:'#ffffff',
    ...(windows ? windows.frame() : {titleBarStyle:'hiddenInset',trafficLightPosition:{x:16,y:25}}),
    webPreferences:{
      preload:join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,
      webviewTag:false,navigateOnDragDrop:false
    }
  });
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.on('resize',layout);
  win.once('ready-to-show',()=>win.show());
  win.on('close',event=>{
    if (allowClose) return;
    event.preventDefault();
    if (closing) return;
    if (transfer.writing || tabs.size>0) {
      const answer=dialog.showMessageBoxSync(win,{
        type:'question',message:'确认退出纸帆？',
        detail:transfer.writing?'正在填入图文，退出会中断本次操作。':'退出会关闭内置浏览器，请先在微信后台保存正在编辑的草稿。',
        buttons:['取消','退出'],defaultId:0,cancelId:0
      });
      if (answer!==1) {resumeStartup?.();return;}
    }
    startClose();
  });
  win.once('closed',()=>{
    for (const tab of [...tabs.values()]) if (!tab.wc.isDestroyed()) tab.wc.close();
    win=null;
    resumeStartup=undefined;
    app.quit();
  });
  if (windows) resumeStartup=windows.monitor(win,ipcMain,isEditor,profile);
  require('./update-desktop.cjs').registerUpdates({
    win,isEditor,busy:()=>!!closing||!!tabs.size||transfer.writing,
    beginInstall:handoff=>new Promise((resolve,reject)=>startClose({handoff,resolve,reject}))
  });
  win.loadURL(editorURL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance',()=>{
    if (win?.isMinimized()) win.restore();
    win?.show();
    win?.focus();
  });
  app.on('activate',()=>win?.show());
  app.whenReady().then(()=>{
    const isolated = session.fromPartition('persist:papersail-wechat');
    isolated.setPermissionRequestHandler((_wc,_request,reply)=>reply(false));
    isolated.setPermissionCheckHandler(()=>false);
    isolated.on('will-download',event=>event.preventDefault());
    Menu.setApplicationMenu(windows ? null : Menu.buildFromTemplate([
      {label:'纸帆',submenu:[{role:'about',label:'关于纸帆'},{type:'separator'},{role:'hide',label:'隐藏纸帆'},{role:'quit',label:'退出纸帆'}]},
      {label:'编辑',submenu:[
        {role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},
        {role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}
      ]},
      {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'togglefullscreen',label:'切换全屏幕'},{role:'close',label:'关闭窗口'}]}
    ]));
    agent=require('./agent.cjs').registerAgent(isEditor,()=>!!closing);
    center=require('./connection-center.cjs').registerCenter(isEditor,agent,()=>!!closing);
    createWindow();
  });
}
