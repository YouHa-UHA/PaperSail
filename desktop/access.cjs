'use strict';
// Local trust boundary is the OS user. A connection is a separately revocable
// local launch profile, not a claim about the identity of an AI model or process.
const fs=require('node:fs');
const {join,dirname}=require('node:path');
const {randomBytes}=require('node:crypto');
const {winAI,command}=require('./product.cjs');
// Cache each decrypted grant in memory against the exact encrypted bytes.
// Always check the file first so revocation or replacement takes effect.
const cached=new Map();
const profiles=['codex','workbuddy','claude','other','cli'];
const safe=id=>profiles.includes(id);
const file=(socket,id)=>join(dirname(socket),'link-'+id+'.json');
function checkDirectory(socket) {
  const st=fs.lstatSync(dirname(socket));
  if (!st.isDirectory() || (!winAI && (st.uid!==process.getuid() || st.mode&0o077)))
    throw Error('请检查纸帆本机连接目录的权限。');
}
function read(socket,id) {
  if (!safe(id)) return;
  try {
    checkDirectory(socket);
    const path=file(socket,id);
    const st=fs.lstatSync(path);
    if (!st.isFile() || st.nlink!==1 || st.size>(winAI?4096:500)) return;
    if (!winAI && (st.mode&0o077 || st.uid!==process.getuid())) return;
    const raw=fs.readFileSync(path);
    if(winAI&&cached.get(path)?.raw.equals(raw))return cached.get(path).grant;
    const grant=JSON.parse((winAI?winAI.protect(command,'--unwrap',raw):raw).toString('utf8'));
    if (/^[0-9a-f]{64}$/.test(grant.key) && grant.id===id) {
      if(winAI)cached.set(path,{raw,grant});
      return grant;
    }
  } catch {}
}
function write(socket,grant) {
  checkDirectory(socket);
  const path=file(socket,grant.id),tmp=path+'.'+randomBytes(10).toString('hex');
  try {
    const json=JSON.stringify(grant);
    const raw=winAI?winAI.protect(command,'--wrap',json):json;
    fs.writeFileSync(tmp,raw,{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(tmp,path);
    if(winAI)cached.set(path,{raw,grant});
  } finally {try {fs.unlinkSync(tmp);} catch {}}
}
function registry(socket) {
  const assertId=id=>{if(!safe(id)) throw Error('未知连接方式。');};
  return {
    inspect(){
      return Object.fromEntries(profiles.map(id=>{
        const link=read(socket,id);
        return [id,{enabled:!!link,verified:link?.verified||0,manual:!!link?.manual}];
      }));
    },
    committed(id,operation){
      return !!operation && read(socket,id)?.operation===operation;
    },
    enable(id,manual=false,operation){
      assertId(id);
      write(socket,{id,manual,operation,key:randomBytes(32).toString('hex'),verified:0});
    },
    disable(id){
      assertId(id);
      checkDirectory(socket);
      cached.delete(file(socket,id));
      try {fs.unlinkSync(file(socket,id));} catch(err){if(err.code!=='ENOENT') throw err;}
    },
    valid(link){
      return !!link?.key && read(socket,link.id)?.key===link.key;
    },
    verify(link){
      if (!this.valid(link)) return false;
      const current=read(socket,link.id);
      if (!current || current.key!==link.key) return false;
      write(socket,{...current,verified:Date.now()});
      return true;
    }
  };
}
module.exports={profiles,read,registry};
