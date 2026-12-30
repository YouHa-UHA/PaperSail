'use strict';
// All origins and filenames come from the application or a verified manifest.
// Use Node fetch, never a browser partition, its cookies or GitHub credentials.
const {createHash,randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {MAX_MANIFEST}=require('./update-manifest.cjs');
const RELEASES='https://github.com/YouHa-UHA/PaperSail/releases';
const FEED=RELEASES+'/latest/download/papersail-update.json';
const cdn=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
class UpdateError extends Error {}

function allowed(url) {
  return url.protocol==='https:' && !url.username && !url.password && !url.port &&
    (cdn.has(url.hostname) ||
     (url.hostname==='github.com' && url.pathname.startsWith('/YouHa-UHA/PaperSail/releases/')));
}

async function transfer(address,{request,signal,limit,exact=false,onChunk}) {
  const timeout=new AbortController();
  const combined=AbortSignal.any([signal,timeout.signal]);
  let timer;
  const reset=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>timeout.abort(),exact?45000:15000);
  };
  const lifetime=setTimeout(()=>timeout.abort(),exact?3600000:30000);
  let response;
  try {
    let url=new URL(address);
    for(let n=0;n<=5;n++){
      if(!allowed(url))throw new UpdateError('下载地址不属于纸帆的 GitHub 发布渠道。');
      combined.throwIfAborted();
      reset();
      response=await request(url.href,{signal:combined,redirect:'manual',credentials:'omit',
        headers:{'User-Agent':'PaperSail-Desktop','Accept-Encoding':'identity','Cache-Control':'no-cache'}});
      if(![301,302,303,307,308].includes(response.status))break;
      const next=response.headers.get('location');
      await response.body?.cancel();
      if(!next || n===5)throw new UpdateError('GitHub 下载地址跳转异常。');
      url=new URL(next,url);
    }
    if(response.status===404)throw new UpdateError(exact?'发布页还没有这份安装包，请稍后再试。':'暂未找到公开的更新清单，请稍后再试。');
    if([403,429].includes(response.status))throw new UpdateError('GitHub 暂时限制了访问，请稍后再试。');
    if(response.status!==200 || !response.body)throw new UpdateError('GitHub 暂时不可用，请稍后重试。');
    const length=response.headers.get('content-length');
    if(length!==null && (!/^\d+$/.test(length)||+length>limit||(exact&&+length!==limit)))
      throw new UpdateError('下载大小不符，已停止接收。');
    let received=0;
    for await(const part of response.body){
      combined.throwIfAborted();
      reset();
      received+=part.byteLength;
      if(received>limit)throw new UpdateError('下载超过预期大小，已取消。');
      await onChunk(part,received);
    }
    combined.throwIfAborted();
    if(!received || (exact&&received!==limit))throw new UpdateError('下载不完整，请重试。');
  } catch(error){
    if(timeout.signal.aborted)throw new UpdateError('连接 GitHub 超时，请检查网络后重试。');
    throw error;
  } finally {
    clearTimeout(lifetime);
    clearTimeout(timer);
    timeout.abort();
    if(response?.body && !response.body.locked)await response.body.cancel().catch(()=>{});
  }
}

async function fetchManifest(request,signal){
  const parts=[];
  await transfer(FEED,{request,signal,limit:MAX_MANIFEST,onChunk:part=>parts.push(part)});
  return Buffer.concat(parts);
}

async function verifyFile(file,asset){
  const st=await fs.lstat(file);
  if(!st.isFile()||st.size!==asset.size)throw new UpdateError('安装包已变动，请重新下载。');
  const handle=await fs.open(file,'r');
  try{
    const hash=createHash('sha256');
    for await(const chunk of handle.createReadStream({autoClose:false}))hash.update(chunk);
    if(hash.digest('hex')!==asset.sha256)throw new UpdateError('安装包校验失败，请重新下载。');
  }finally{await handle.close();}
}

// The download root is supplied by the main process only. A fresh directory
// avoids overwriting an unrelated file or running a previous partial download.
async function download({request,signal,version,asset,root,progress,mark}){
  await fs.mkdir(root,{recursive:true,mode:0o700});
  if(!(await fs.lstat(root)).isDirectory())throw new UpdateError('下载目录不可用。');
  const folder=await fs.mkdtemp(path.join(root,'PaperSail-'));
  const part=path.join(folder,randomUUID()+'.part');
  const final=path.join(folder,asset.name);
  try{
    const hash=createHash('sha256');
    const handle=await fs.open(part,'wx',0o600);
    try{
      await transfer(RELEASES+'/download/v'+version+'/'+asset.name,{
        request,signal,limit:asset.size,exact:true,
        async onChunk(data,total){
          await handle.writeFile(data);
          hash.update(data);
          progress(total);
        }
      });
      await handle.sync();
    }finally{await handle.close();}
    signal.throwIfAborted();
    if(hash.digest('hex')!==asset.sha256)throw new UpdateError('安装包校验失败，请重新下载。');
    await mark(part);
    signal.throwIfAborted();
    await fs.rename(part,final);
    await verifyFile(final,asset);
    signal.throwIfAborted();
    return final;
  }catch(error){
    for(const f of [part,final])await fs.unlink(f).catch(()=>{});
    await fs.rmdir(folder).catch(()=>{});
    throw error;
  }
}
module.exports={RELEASES,FEED,fetchManifest,download,verifyFile,UpdateError};
