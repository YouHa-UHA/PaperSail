'use strict';
// Only the fixed, per-user installation can accept an in-app handoff.
// The installer independently checks its caller, registration and old tree.
const fs=require('node:fs');
const {join,dirname,resolve}=require('node:path');
const {randomBytes}=require('node:crypto');
const {spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {UpdateError}=require('./update-fetch.cjs');
function installed(version){
  if(process.platform!=='win32'||process.env.PAPERSAIL_TEST_PROFILE||!process.env.LOCALAPPDATA)return false;
  const folder=resolve(process.env.LOCALAPPDATA,'Programs','PaperSailPublic');
  const exe=join(folder,'PaperSail.exe'),manifest=join(folder,'PaperSailPublic.sha256');
  try{
    if(process.execPath.toLowerCase()!==exe.toLowerCase() ||
       fs.realpathSync.native(exe).toLowerCase()!==exe.toLowerCase()||
       !fs.lstatSync(folder).isDirectory())return false;
    for(const file of [exe,manifest,join(folder,'Uninstall.exe')])if(!fs.lstatSync(file).isFile())return false;
    return fs.readFileSync(manifest,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/,1)[0]==='PaperSailPublic '+version;
  }catch{return false;}
}

async function handoff(file,profile,{launch=spawn,timeout=15000}={}){
  const nonce=randomBytes(16).toString('hex');
  const receipt=join(profile,'update-ready-'+nonce);
  const child=launch(file,['/update:'+process.pid+':'+nonce],{
    cwd:dirname(file),detached:true,shell:false,stdio:'ignore',windowsHide:false
  });
  let stopped=false;
  child.once('error',()=>{stopped=true;});
  child.once('exit',()=>{stopped=true;});
  const end=Date.now()+timeout;
  try{
    while(!stopped && Date.now()<end){
      try{
        const info=await fs.promises.lstat(receipt);
        if(!info.isFile()||info.size>16||!child.pid)break;
        const value=await fs.promises.readFile(receipt,'utf8');
        if(value!==String(child.pid)||stopped||child.exitCode!==null)break;
        await fs.promises.unlink(receipt);
        return;
      }catch(err){if(err.code!=='ENOENT')break;}
      await delay(100);
    }
    throw new UpdateError('安装程序未确认接管，纸帆仍在运行。请稍后再试。');
  }finally{child.unref();}
}
module.exports={installed,handoff};
