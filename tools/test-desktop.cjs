'use strict';
const {resolve,join}=require('node:path');
const {statSync}=require('node:fs');
function executable(bundle){
  if(process.platform!=='win32')return require('./mac-executable.cjs')(bundle);
  return statSync(bundle).isDirectory()?resolve(bundle,'PaperSail.exe'):resolve(bundle);
}
function profile(dir){
  if(process.platform!=='win32')return {};
  return {PAPERSAIL_TEST_PROFILE:dir,USERPROFILE:dir,APPDATA:join(dir,'Roaming'),LOCALAPPDATA:join(dir,'Local')};
}
async function launch(bundle,dir,width,height){
  const env={...process.env,HOME:dir,...profile(dir),PAPERSAIL_SOCKET:join(dir,'agent','test.sock')};
  delete env.ELECTRON_RUN_AS_NODE;
  const app=await require('playwright')._electron.launch({executablePath:executable(bundle),env,
    args:['--user-data-dir='+dir,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    const page=await app.firstWindow();
    require('node:assert/strict').equal(await app.evaluate(({app})=>app.getPath('userData')),dir);
    await app.evaluate(({app},path)=>app.setPath('downloads',path),dir);
    await require('./test-viewport.cjs')(app,page,width,height);
    await page.waitForSelector('#libraryNew');
    return {app,page};
  }catch(error){await app.close();throw error;}
}
module.exports={executable,profile,launch};
