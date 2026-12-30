'use strict';
// The broker owns a local-only Windows pipe. The address file lives in the
// ACL-protected grants directory. Authenticate its fresh greeting before
// sending any article or capability, including after an unclean shutdown.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {createInterface}=require('node:readline');

function protect(command,mode,data) {
  const raw=execFileSync(command,[mode],{windowsHide:true,timeout:5000,maxBuffer:16384,
    input:Buffer.from(data).toString('base64')+'\n',encoding:'utf8',stdio:['pipe','pipe','ignore']});
  return Buffer.from(raw.trim(),'base64');
}

function publish(endpoint, address) {
  const temp=endpoint+'.'+randomUUID();
  try {
    fs.writeFileSync(temp,JSON.stringify(address),{flag:'wx',flush:true});
    fs.renameSync(temp,endpoint);
  } finally { try{fs.unlinkSync(temp)}catch{} }
}
function listen(command,endpoint,dispatch,status) {
  const child=spawn(command,['--broker',path.dirname(endpoint)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  let ready=false,closing=false;
  const timeout=setTimeout(failed,10000);
  function close(){
    if(closing)return;
    closing=true;
    clearTimeout(timeout);
    child.stdin.end();
    if(ready)try{fs.unlinkSync(endpoint)}catch{}
  }
  function failed(){if(!closing){close();status(false)}}
  child.once('error',failed);
  child.once('exit',failed);
  child.stdin.on('error',failed);
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  lines.on('line',line=>{
    if(closing)return;
    if(!ready){
      const hi=/^ready (papersail-public-[0-9a-f]{32}) ([0-9a-f]{32})$/.exec(line);
      if(!hi)return failed();
      try{publish(endpoint,{name:hi[1],nonce:hi[2]})}catch{return failed()}
      clearTimeout(timeout);
      ready=true;status(true);return;
    }
    const split=line.indexOf(' '),id=line.slice(0,split);
    if(!/^\d{1,10}$/.test(id))return failed();
    dispatch(line.slice(split+1),response=>{
      if(!closing)child.stdin.write(id+' '+JSON.stringify(response)+'\n');
    });
  });
  return {close};
}
async function connect(endpoint) {
  const dir=await fs.promises.lstat(path.dirname(endpoint));
  const file=await fs.promises.lstat(endpoint);
  if(!dir.isDirectory()||!file.isFile()||file.nlink!==1||file.size>256)throw Error('连接目录异常。');
  const {name,nonce}=JSON.parse(await fs.promises.readFile(endpoint,'utf8'));
  if(!/^papersail-public-[0-9a-f]{32}$/.test(name)||!/^[0-9a-f]{32}$/.test(nonce))throw Error('连接记录异常。');
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection('\\\\.\\pipe\\'+name);
    const fail=()=>{socket.destroy();reject(Error('请重开纸帆并检查 AI 连接。'))};
    socket.once('error',fail);
    socket.once('close',fail);
    socket.setTimeout(5000,fail);
    function hello(){
      const bytes=socket.read(33);
      if(!bytes)return;
      if(bytes.toString('ascii')!==nonce+'\n')return fail();
      socket.off('readable',hello);
      socket.off('error',fail);
      socket.off('close',fail);
      socket.off('timeout',fail);
      socket.setTimeout(0);
      resolve(socket);
    }
    socket.on('readable',hello);
  });
}
module.exports={listen,connect,protect};
