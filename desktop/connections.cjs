'use strict';
// Inspect without writes. Only an explicit client action updates its own
// connector and bundled skill. Never return the user's settings to the renderer.
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const {join, dirname, basename, resolve} = require('node:path');
const {homedir} = require('node:os');
const {createHash} = require('node:crypto');
const {installer,RecoveryPending}=require('./connection-transaction.cjs');
const {version}=require('../package.json');
const {connector,productName,executable,windows}=require('./product.cjs');
const pending=new Set();

const clients = [
  {id:'codex',name:'Codex',root:'.codex',config:'config.toml',
    apps:['Codex.app','ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex']},
  {id:'workbuddy',name:'WorkBuddy',root:'.workbuddy',config:'mcp.json',apps:['WorkBuddy.app']},
  {id:'claude',name:'Claude Desktop',root:'Library/Application Support/Claude',
    config:'claude_desktop_config.json',apps:['Claude.app']}
];
const unsafePath = '技能路径含链接或异常文件，请检查目录后重试。';
const missing = err => err.code === 'ENOENT';
const stat = file => fs.lstat(file).catch(err => { if (!missing(err)) throw err; });

// Resolve one component at a time, including missing segments in a fresh profile.
// Never traverse a symlink or use a path supplied by the renderer.
async function directory(root, subpath, create=false) {
  let path = root;
  for (const part of ['', ...subpath.split('/')]) {
    path = join(path,part);
    if (create && part) {
      await fs.mkdir(path,{mode:0o700}).catch(err => { if (err.code !== 'EEXIST') throw err; });
    }
    const st = await stat(path);
    if (!st && !create) return null;
    if (!st?.isDirectory()) throw Error(unsafePath);
  }
  return path;
}
async function readFile(path, limit) {
  const file = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = await file.stat();
    if (!st.isFile() || st.size > limit) throw Error(unsafePath);
    return await file.readFile();
  } finally { await file.close(); }
}

const {parse:toml}=require('./smol-toml.cjs');
const {isDeepStrictEqual}=require('node:util');
const manual='无法安全修改这份配置。请打开「手动设置」查看本机配置，其他连接保持原样。';
const object=v=>!!v && typeof v==='object' && !Array.isArray(v);
const header=new RegExp(String.raw`^\s*\[\s*(?:"mcp_servers"|'mcp_servers'|mcp_servers)\s*\.\s*(?:"${connector}"|'${connector}'|${connector})\s*\]\s*(?:#.*)?$`);
const commandFor=(command,id)=>({command,args:['mcp',id]});
function decode(raw,id) {
  const codex=id==='codex';
  const data=codex?toml(raw,{integersAsBigInt:true}):JSON.parse(raw);
  const key=codex?'mcp_servers':'mcpServers';
  if (!object(data) || (Object.hasOwn(data,key)&&!object(data[key]))) throw Error(manual);
  return {data,key,entry:data[key]?.[connector]};
}
// Preserve comments and unrelated settings byte-for-byte. Refuse unusual
// declarations instead of serializing the user's whole TOML document.
function patchToml(raw,entry,desired) {
  const nl=raw.includes('\r\n')?'\r\n':'\n';
  const assignment=k=>k+' = '+JSON.stringify(desired[k]);
  if (!entry) return raw+(raw&&!raw.endsWith('\n')?nl:'')+
    ['[mcp_servers.'+connector+']',assignment('command'),assignment('args'),''].join(nl);
  const lines=raw.split(nl);
  let found=false;
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if (line.trim().startsWith('[')) {found=header.test(line);continue;}
    if (!found) continue;
    const field=/^(\s*)(args|command)\s*=\s*(.*)$/.exec(line);
    if (!field) continue;
    let [,indent,k,value]=field;
    const end=k==='args'?/\](\s*(?:#.*)?)$/:/^(?:"(?:[^"\\]|\\.)*"|'[^']*')(\s*(?:#.*)?)$/;
    const start=i;
    while(k==='args'&&!end.test(value)&&i<lines.length-1) value=lines[++i];
    const suffix=end.exec(value);
    if(!suffix) throw Error(manual);
    lines.splice(start,i-start+1,indent+assignment(k)+suffix[1]);
    i=start;
  }
  return lines.join(nl);
}
// Record value spans in already validated JSON. Editing only two string/array
// fields keeps unrelated servers, numeric precision, ordering and indentation.
function patchJson(raw,entry,desired){
  const spans=new Map();
  const tokens=[...raw.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g)];
  let i=0;
  function visit(path,depth) {
    if(depth>128) throw Error(manual);
    const first=tokens[i++],type=first[0];
    if(type==='{'||type==='[') {
      const keys=new Set();
      while(!['}',']'].includes(tokens[i][0])) {
        const key=type==='{'?JSON.parse(tokens[i++][0]):String(keys.size);
        if(keys.has(key)) throw Error(manual);
        keys.add(key);
        if(type==='{') i++;
        visit([...path,key],depth+1);
        if(tokens[i][0]===',') i++;
      }
      i++;
    }
    const last=tokens[i-1];
    if(depth<=3) spans.set(JSON.stringify(path),[first.index,last.index+last[0].length]);
  }
  visit([],0);
  const span=(...keys)=>spans.get(JSON.stringify(keys));
  if(!entry) {
    const servers=span('mcpServers'),at=(servers||span())[0]+1;
    const value=servers?'"'+connector+'": '+JSON.stringify({type:'stdio',...desired}):
      '"mcpServers": '+JSON.stringify({[connector]:{type:'stdio',...desired}});
    return raw.slice(0,at)+value+(raw.slice(at).trimStart().startsWith('}')?'':',')+raw.slice(at);
  }
  const edits=Object.keys(desired).map(k=>[...span('mcpServers',connector,k),JSON.stringify(desired[k])]);
  for(const [from,to,text] of edits.sort((a,b)=>b[0]-a[0])) raw=raw.slice(0,from)+text+raw.slice(to);
  return raw;
}
// Only update the path of this client's own PaperSail entry.
function recognized(entry,id,command) {
  if (!object(entry) || entry.url || (entry.type && entry.type!=='stdio') ||
      typeof entry.command!=='string' || !Array.isArray(entry.args) ||
      entry.args.length!==2 || entry.args[0]!=='mcp' || entry.args[1]!==id) return false;
  const suffix='/'+productName+'.app/Contents/Resources/app/desktop/'+executable;
  return entry.command===command || entry.command.endsWith(suffix);
}
function update(raw,id,command) {
  const {data,key,entry}=decode(raw,id);
  const target=commandFor(command,id);
  if (entry!==undefined) {
    if(!recognized(entry,id,command)) throw Error('已有其他同名服务，请先在对应应用核对来源，原配置已保留。');
    if(entry.disabled===true || entry.enabled===false) throw Error('请先在对应应用里启用纸帆连接器，再点连接。');
    if(entry.command===command) return raw;
  }
  const next=id==='codex'?patchToml(raw,entry,target):patchJson(raw,entry,target);
  const expected=entry|| (id==='codex'?Object.create(null):{type:'stdio'});
  (data[key]??=(id==='codex'?Object.create(null):{}))[connector]=Object.assign(expected,target);
  if(!isDeepStrictEqual(decode(next,id).data,data)) throw Error(manual);
  return next;
}
async function readConfig(home,client) {
  const base=await directory(home,client.root);
  const path=join(home,client.root,client.config);
  const st=base && await stat(path);
  if (st && (!st.isFile() || st.nlink!==1 || st.uid!==process.getuid())) throw Error(manual);
  const bytes=st?await readFile(path,4*1024*1024):null;
  const raw=bytes?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes):(client.id==='codex'?'':'{}');
  return {raw,path,exists:!!st};
}
async function configState(home, client, command) {
  try {
    const {raw}=await readConfig(home,client);
    const {entry}=decode(raw,client.id);
    if(client.id==='codex' && (raw.includes('"""') || raw.includes("'''")) &&
       !entry && raw.includes('[mcp_servers.'+connector+']')) return 'unknown';
    if (entry===undefined) return 'missing';
    if (!recognized(entry,client.id,command)) return 'different';
    if (entry.disabled===true||entry.enabled===false) return 'disabled';
    return entry.command===command?'matched':'moved';
  } catch { return 'unknown'; }
}
// Hash relative names and file contents. A Finder view preference is not a Skill change.
// Walk only small regular trees, with the same constraints for source, stage and target.
async function fingerprint(folder) {
  const data = createHash('sha256');
  let remaining = 64*1024*1024, files = 0;
  async function walk(rel) {
    const path = join(folder,rel);
    if (!(await stat(path))?.isDirectory()) throw Error(unsafePath);
    for (const name of (await fs.readdir(path)).sort()) {
      if (name === '.DS_Store') continue;
      if (++files > 4096) throw Error(unsafePath);
      const child = join(rel,name), full = join(folder,child);
      const st = await stat(full);
      data.update(child+'\0');
      if (st?.isDirectory()) await walk(child);
      else {
        if (!st?.isFile()) throw Error(unsafePath);
        const bytes = await readFile(full,remaining);
        remaining -= bytes.length;
        data.update(createHash('sha256').update(bytes).digest());
      }
    }
  }
  await walk('');
  return data.digest('hex');
}

function createConnections({access,home=homedir(),appPath=dirname(__dirname),applications='/Applications'}={}) {
  home = resolve(home);
  const desktop = basename(appPath)==='desktop' ? resolve(appPath) : resolve(appPath,'desktop');
  const command = join(desktop,executable);
  const skillPath = basename(appPath)==='desktop' ? resolve(desktop,'../skills/papersail-editor') : join(desktop,'papersail-editor');
  const configJson=id=>JSON.stringify({mcpServers:{[connector]:{type:'stdio',...commandFor(command,id)}}},null,2);
  const configToml='[mcp_servers.'+connector+']\ncommand = '+JSON.stringify(command)+'\nargs = ["mcp", "codex"]';
  // Windows Public has an independent, manually installed connector. No
  // host settings, private skills or recovery journals are read or written.
  if (windows) {
    const unsupported=async()=>{ throw Error('请使用手动设置连接纸帆 3。'); };
    return {
      async inspectConnections() {
        const state=clients.map(({id,name})=>({
          id,name,installed:false,host:'',recovery:'none',config:'manual',skill:'bundled',
          snippet:id==='codex'?configToml:configJson(id)
        }));
        return {clients:state,connector,command,configJson:configJson('other'),configToml,skillPath};
      },
      async findApp(){return null;},
      async recoverAll(){return [];},
      recover:unsupported,installSkill:unsupported,configure:unsupported
    };
  }
  const notices = new Map();

  async function sourceHash() {
    if (!(await stat(join(skillPath,'SKILL.md')))?.isFile()) throw Error('未找到内置技能包，请检查纸帆安装。');
    return fingerprint(skillPath);
  }
  async function findApp(id) {
    const client=clients.find(c=>c.id===id);
    if(!client) return null;
    for (const base of [applications,join(home,'Applications')]) {
      for (const rel of client.apps) {
        const app=join(base,rel.split('/')[0]);
        if (!(await stat(app).catch(()=>null))?.isDirectory()) continue;
        if(rel.includes('/') && !(await stat(join(base,rel)).catch(()=>null))?.isFile()) continue;
        return app;
      }
    }
    return null;
  }
  async function inspectConnections() {
    const bundled = await sourceHash().catch(()=>null);
    const state = await Promise.all(clients.map(async client => {
      const {id,name} = client;
      const host=await findApp(id);
      const installed=!!host;
      const config = await configState(home,client,command);
      let skill = 'unsupported';
      if (id !== 'claude') {
        try {
          const folder = await directory(home,client.root+'/skills/papersail-editor');
          if (!folder) skill = 'missing';
          else if (!bundled) skill = 'unknown';
          else skill = await fingerprint(folder) === bundled ? 'current' : 'different';
        } catch { skill = 'unknown'; }
      }
      return {id,name,installed,recovery:notices.get(id)||'none',host:host?basename(host,'.app'):'',config,skill,snippet:id==='codex'?configToml:configJson(id)};
    }));
    return {clients:state,connector,command,configJson:configJson("other"),configToml,skillPath};
  }
  function transaction(client) {
    const read=()=>readConfig(home,client);
    return installer({
      home,client,access,version,skillPath,directory,stat,readFile,fingerprint,sourceHash,
      readConfig:read,
      async prepareConfig() {
        try {
          const original=await read();
          return {original,next:update(original.raw,client.id,command)};
        } catch(err) {
          if (err.message.startsWith('请先')||err.message.startsWith('已有其他')) throw err;
          throw Error(manual);
        }
      }
    });
  }
  async function run(id,mode) {
    const client=clients.find(c=>c.id===id && c.id!=='claude');
    if (!client) throw Error('仅支持 Codex 和 WorkBuddy 本机设置。');
    const key=join(home,client.root);
    if (pending.has(key)) throw Error('正在处理此连接，请稍后再试。');
    pending.add(key);
    try {
      const job=transaction(client);
      let outcome;
      try {outcome=await job.recover();}
      catch (err) {
        notices.set(id,'blocked');
        if (err.message===unsafePath) throw err;
        throw Error('上一次设置未恢复，请检查目录权限，再点「重试恢复」。');
      }
      if (outcome!=='none' || notices.get(id)==='blocked') notices.set(id,outcome);
      if (mode==='recover') return outcome;
      if (outcome==='modified') throw Error('检测到其他改动，已保留改动和备份。请核对后重新连接。');
      try {
        const result=await job.apply(mode==='manual');
        notices.delete(id);
        return result;
      } catch (err) {
        if (err instanceof RecoveryPending) notices.set(id,'blocked');
        if (err.code) throw Error('安装失败，请检查本机目录和写入权限。');
        throw err;
      }
    } finally {pending.delete(key);}
  }
  const recover=id=>run(id,'recover');
  const recoverAll=()=>Promise.allSettled(['codex','workbuddy'].map(recover));
  const installSkill=id=>run(id,'manual');
  const configure=id=>run(id,'automatic');
  return {inspectConnections,installSkill,configure,findApp,recover,recoverAll};
}

module.exports = {createConnections};
