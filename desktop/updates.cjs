'use strict';
const fs=require('node:fs');
const {join,basename,dirname}=require('node:path');
const {randomUUID}=require('node:crypto');
const {verifyManifest,compareVersions,targets}=require('./update-manifest.cjs');
const {RELEASES,fetchManifest,download,verifyFile,UpdateError}=require('./update-fetch.cjs');
const day=24*60*60*1000;
function explain(error){
  if(error instanceof UpdateError)return error.message;
  if(error.code==='ENOSPC')return '磁盘空间不足，请清理后再试。';
  if(['EPERM','EROFS','EACCES'].includes(error.code))return '无法写入更新文件，请检查本机目录权限。';
  return '无法完成更新，请检查网络或前往 GitHub 发布页。';
}

// No URLs, credentials or file paths cross IPC. Keep one operation in flight,
// even while a second settings panel is opened or a download is cancelled.
function createUpdates(options){
  const {profile,root,platform,arch,current,request,publicKey,canInstall=false,
    now=Date.now,publish=()=>{},mark,reveal,openRelease,install}=options;
  const target=platform+'-'+arch;
  const settings=join(profile,'release-check.json');
  let prefs={auto:true,lastCheck:0,skip:'',later:0};
  let phase='idle',message='',release,asset,file,received=0,closed=false;
  let operation,downloading=false,timer;
  const decode=bytes=>{
    try{return verifyManifest(bytes,publicKey);}
    catch{throw new UpdateError('版本清单未通过签名或格式检查，已停止更新。');}
  };
  function useRelease(next){
    release=next;
    asset=release?.assets[target];
    received=0;
    file=undefined;
  }
  try{
    const info=fs.lstatSync(settings);
    if(info.isFile() && info.size<128*1024){
      const data=JSON.parse(fs.readFileSync(settings,'utf8'));
      prefs.auto=data.auto!==false;
      if(Number.isSafeInteger(data.lastCheck)&&data.lastCheck<=now())prefs.lastCheck=data.lastCheck;
      if(typeof data.skip==='string')prefs.skip=data.skip;
      if(Number.isSafeInteger(data.later)&&data.later<=now()+day)prefs.later=data.later;
      if(data.envelope&&targets.includes(target)){
        const saved=decode(data.envelope);
        if(compareVersions(saved.version,current)>0){
          useRelease(saved);
          prefs.envelope=data.envelope;
          phase='available';
          if(typeof data.folder==='string'&&/^PaperSail-[A-Za-z0-9]{6}$/.test(data.folder)){
            const dir=join(root,data.folder),candidate=join(dir,asset.name);
            // File contents are always rechecked before revealing or executing.
            if(fs.lstatSync(dir).isDirectory() && fs.lstatSync(candidate).isFile()){
              file=candidate; prefs.folder=data.folder; phase='ready';
            }
          }
        }
      }
    }
  }catch{ /* Missing or invalid cache never prevents opening the library. */ }
  function persist(){
    const temp=settings+'.'+randomUUID()+'.tmp';
    try{
      fs.writeFileSync(temp,JSON.stringify(prefs),{flag:'wx',mode:0o600});
      fs.renameSync(temp,settings);
      return true;
    }catch{
      try{fs.unlinkSync(temp);}catch{}
      return false;
    }
  }
  function state(){
    const version=release?.version||'',skipped=!!version&&prefs.skip===version;
    return {phase,platform,current,version,notes:release?.notes||'',size:asset?.size||0,
      received,auto:prefs.auto,skipped,canInstall,message,
      notify:phase==='downloading'||(['available','ready','error'].includes(phase)&&!!version&&!skipped&&now()>=prefs.later&&
        (phase==='ready'||prefs.auto||phase==='error'))};
  }
  function emit(next,detail=''){
    phase=next;message=detail;
    if(!closed)publish(state());
  }
  async function check(manual,signal){
    if(!manual&&(!prefs.auto||(prefs.lastCheck&&now()-prefs.lastCheck<day)))return;
    const old=phase;
    prefs.lastCheck=now();persist();
    if(manual)emit('checking');
    try{
      if(!targets.includes(target))throw new UpdateError('当前系统或架构尚无更新包。');
      const bytes=await fetchManifest(request,signal);
      signal.throwIfAborted();
      const next=decode(bytes);
      if(release&&compareVersions(next.version,release.version)<0)
        throw new UpdateError('发布页的版本早于上次检查结果，请稍后重试。');
      if(compareVersions(next.version,current)<=0){
        delete prefs.envelope;delete prefs.folder;
        useRelease(undefined);persist();emit('current');return;
      }
      if(release?.version!==next.version)prefs.later=0;
      if(!file||asset?.sha256!==next.assets[target].sha256){
        delete prefs.folder;
        useRelease(next);
      }else{
        release=next;asset=next.assets[target];
      }
      prefs.envelope=bytes.toString('utf8');persist();
      emit(file?'ready':'available');
    }catch(error){
      if(!manual||signal.aborted){emit(old,message);return;}
      emit(file?'ready':'error',explain(error));
    }
  }
  async function receive(signal){
    prefs.skip='';prefs.later=0;persist();
    received=0;
    emit('downloading');
    let last=0;
    try{
      file=await download({request,signal,version:release.version,asset,root,mark,progress:total=>{
        received=total;
        if(now()-last>=120||received===asset.size){last=now();emit('downloading');}
      }});
      prefs.folder=basename(dirname(file));persist();
      emit('ready');
    }catch(error){
      received=0;
      if(signal.aborted)emit('available','已取消下载。');
      else emit('error',explain(error));
    }
  }
  async function useFile(run){
    if(run)emit('installing');
    const verified=async()=>{
      try{
        if(!fs.lstatSync(dirname(file)).isDirectory())throw Error();
        await verifyFile(file,asset);
      }catch{
        file=undefined;delete prefs.folder;persist();
        throw new UpdateError('找不到已验证的安装包或文件已改变，请重新下载。');
      }
    };
    try{
      if(run){
        // The main process calls verified again after flushing the editor.
        const result=await install(file,release.version,verified);
        if(result!==true)emit('ready',result||'');
      }else{
        await verified();
        await reveal(file);
      }
    }catch(error){emit(file?'ready':'error',explain(error));}
  }
  async function act(action){
    if(closed)return state();
    // Foreground choices take precedence over a silent check. Never replace
    // the displayed release under an ongoing download or install.
    if(operation?.automatic && !['enable','disable','release','scheduled'].includes(action)){
      const pending=operation;
      pending.controller.abort();
      await pending.done;
      if(closed)return state();
    }
    if(action==='enable'||action==='disable'){
      const old=prefs.auto;
      prefs.auto=action==='enable';
      if(!persist()){prefs.auto=old;emit(phase,'无法保存更新设置。');}
      else{
        if(!prefs.auto&&operation?.automatic)operation.controller.abort();
        emit(phase,message);
      }
    }else if(action==='cancel'&&downloading){
      operation.controller.abort();
    }else if(action==='release'){
      try{await openRelease(RELEASES);}catch{emit(phase,'无法打开 GitHub 发布页。');}
    }else if(!operation){
      const controller=new AbortController();
      const {promise,resolve}=Promise.withResolvers();
      operation={controller,automatic:action==='scheduled',done:promise};
      try{
        if(action==='check'||action==='scheduled')await check(action==='check',controller.signal);
        else if(action==='download'&&release&&!file){downloading=true;await receive(controller.signal);}
        else if(file&&(action==='reveal'||(action==='install'&&canInstall&&platform==='win32')))await useFile(action==='install');
        else if(release&&(action==='skip'||action==='later')){
          if(action==='skip')prefs.skip=release.version;
          else prefs.later=now()+day;
          persist();emit(phase);
        }
      }finally{downloading=false;operation=undefined;resolve();}
    }
    return state();
  }
  function start(){
    if(timer||closed)return;
    const tick=()=>{
      if(closed)return;
      if(prefs.auto&&!operation&&(!prefs.lastCheck||now()-prefs.lastCheck>=day))
        void act('scheduled');
      timer=setTimeout(tick,Math.max(60000,Math.min(day,day-(now()-prefs.lastCheck))));
      timer.unref();
    };
    timer=setTimeout(tick,20000);timer.unref();
  }
  function stop(){closed=true;clearTimeout(timer);operation?.controller.abort();}
  return {state,act,start,stop};
}
module.exports={createUpdates};
