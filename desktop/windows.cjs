'use strict';
const fs=require('node:fs');
const path=require('node:path');

const frameHeight=30;
function configure(app,profile){
  fs.mkdirSync(profile,{recursive:true});
  app.setPath('userData',profile);
  app.setPath('sessionData',profile);
  app.setAppUserModelId('app.papersail.public');
  // Keep Chromium logs away from program files, including for read-only installs.
  app.setAppLogsPath(path.join(profile,'logs'));
}
function frame(){
  return {titleBarStyle:'hidden',titleBarOverlay:{
    color:'#ffffff',symbolColor:'#344844',height:frameHeight
  }};
}
function monitor(win,ipcMain,isEditor,profile){
  const request=process.argv.find(arg=>/^--papersail-ready=[a-f0-9]{32}$/.test(arg));
  if(!request)return;
  // A close request may be cancelled before or after the asynchronous flush.
  // The renderer announces its first successful render only once.
  const wc=win.webContents;
  let paused=false,pending=null,finished=false;
  function pause(){paused=true;}
  function discard(){pending=null;}
  function stop(){
    finished=true;
    discard();
    ipcMain.removeListener('window:editor-ready',onReady);
    win.removeListener('close',pause);
    win.removeListener('closed',stop);
    wc.removeListener('did-navigate',discard);
    wc.removeListener('render-process-gone',discard);
  }
  function onReady(event,...args){
    if(finished || args.length || win.isDestroyed() || wc.isDestroyed() || !isEditor(event))return;
    if(paused){
      pending=event.senderFrame;
      return;
    }
    stop();
    const name=path.join(profile,'ready-'+request.split('=')[1]);
    try{
      fs.writeFileSync(name+'.tmp',String(process.pid),{flag:'wx'});
      fs.renameSync(name+'.tmp',name);
    }catch{
      // No acknowledgement. The installer retains its previous copy for recovery.
    }
  }
  ipcMain.on('window:editor-ready',onReady);
  // Pause before main's close handler, including its synchronous browser prompt.
  win.prependListener('close',pause);
  win.once('closed',stop);
  wc.on('did-navigate',discard);
  wc.on('render-process-gone',discard);
  return function resume(){
    if(finished || !paused)return;
    paused=false;
    const senderFrame=pending;
    discard();
    // Revalidate the sender against the live editor after the user cancels.
    if(senderFrame && !wc.isDestroyed() && senderFrame===wc.mainFrame && !senderFrame.detached)
      onReady({sender:wc,senderFrame});
  };
}
module.exports={configure,frame,frameHeight,monitor};
