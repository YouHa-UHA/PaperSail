'use strict';
// Only the public v2 build ever wrote to this profile. Never import sessions,
// cookies, connection credentials or a whole Chromium user-data directory.
const fs = require('node:fs');
const {dirname,join}=require('node:path');
const allow=['IndexedDB','Local Storage'];
const lookup=p=>fs.lstatSync(p,{throwIfNoEntry:false});
function ownDirectory(path) {
  const st=lookup(path);
  if(!st)return false;
  if(!st.isDirectory()||st.uid!==process.getuid())throw Error('Unexpected public data path');
  return true;
}
function tree(path) {
  return fs.readdirSync(path).sort().flatMap(name=>{
    const next=join(path,name),st=fs.lstatSync(next);
    if(st.uid!==process.getuid() || st.isSymbolicLink()) throw Error('Linked data');
    if(st.isDirectory())return tree(next);
    if(!st.isFile()||st.nlink!==1)throw Error('Unexpected data file');
    return [[next,st.size,st.mtimeMs]];
  });
}
function prepare(profile) {
  const root=dirname(profile),prior=join(root,'纸帆 2');
  if(ownDirectory(profile))return 'existing';
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const found=ownDirectory(prior)?allow.filter(n=>ownDirectory(join(prior,n))):[];
  const stage=fs.mkdtempSync(join(root,'.papersail-public-'));
  try{
    if(found.length){
      const lock=join(prior,'SingletonLock');
      if(lookup(lock)) throw Error('Please close v2 before startup');
      const fingerprint=()=>JSON.stringify(found.flatMap(dir=>tree(join(prior,dir))));
      const before=fingerprint();
      for(const name of found)fs.cpSync(join(prior,name),join(stage,name),{recursive:true,errorOnExist:true,force:false});
      if(lookup(lock)||before!==fingerprint())throw Error('Library changed while copying');
    }
    if(ownDirectory(profile))return 'existing';
    fs.renameSync(stage,profile);
    return found.length?'migrated':'new';
  }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
module.exports={prepare};
