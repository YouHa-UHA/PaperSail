'use strict';
const {join}=require('node:path');
const fs=require('node:fs/promises');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createUpdates}=require('./updates.cjs');
const {UpdateError}=require('./update-fetch.cjs');
const publicKey=require('./update-public.cjs');
const {version}=require('./product.cjs');
const actions=new Set(['get','check','enable','disable','skip','later','download','cancel','install','reveal','release']);

async function markDownloaded(path){
  // Preserve OS checks when the user opens an archive or installer.
  if(process.platform==='darwin'){
    const time=Math.floor(Date.now()/1000).toString(16);
    await promisify(execFile)('/usr/bin/xattr',['-w','com.apple.quarantine','0083;'+time+';PaperSail;',path]);
  }else{
    await fs.writeFile(path+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n',{flag:'w'});
  }
}

function registerUpdates({win,isEditor,beginInstall,busy}){
  const {app,dialog,ipcMain,shell}=require('electron');
  const profile=app.getPath('userData');
  const isolated=process.argv.some(arg=>/^--user-data-dir(?:=|$)/.test(arg))||!!process.env.PAPERSAIL_TEST_PROFILE;
  const installer=process.platform==='win32'?require('./update-windows.cjs'):null;
  const canInstall=!isolated && !!installer?.installed(version);
  // An unavailable OS Downloads special folder must not block launching the library.
  let downloads=profile;
  if(!isolated){
    try{downloads=app.getPath('downloads');}
    catch{downloads=join(require('node:os').homedir(),'Downloads');}
  }
  const service=createUpdates({
    profile,root:join(downloads,'纸帆更新'),
    platform:process.platform,arch:process.arch,current:version,canInstall,publicKey,
    request:(url,options)=>fetch(url,options),
    mark:markDownloaded,
    publish(state){
      if(!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('updates:state',state);
    },
    openRelease:url=>shell.openExternal(url),
    reveal:file=>shell.showItemInFolder(file),
    async install(file,next,verify){
      if(!canInstall||!installer.installed(version))throw new UpdateError('请从安装包所在文件夹手动安装。');
      if(busy())return '请先保存微信草稿并关闭内置浏览器的标签页，再安装。';
      const choice=dialog.showMessageBoxSync(win,{
        type:'question',message:'安装纸帆 '+next+' 并重新打开？',
        detail:'纸帆会先保存当前稿件。还有未应用的编辑或保存失败时，安装会暂停。',
        buttons:['安装并重启','取消'],defaultId:1,cancelId:1
      });
      if(choice!==0)return '';
      if(busy())return '还有操作未结束，请完成后再安装。';
      return beginInstall(async()=>{
        await verify();
        if(!installer.installed(version))throw new UpdateError('安装目录已改变，请手动安装。');
        await installer.handoff(file,profile);
      });
    }
  });
  ipcMain.handle('updates:action',(_event,action,...rest)=>{
    if(!isEditor(_event)||rest.length||!actions.has(action))throw Error('更新请求无效。');
    return action==='get'?service.state():service.act(action);
  });
  if(!isolated&&app.isPackaged)service.start();
  win.once('closed',()=>{service.stop();ipcMain.removeHandler('updates:action');});
}
module.exports={registerUpdates,markDownloaded};
