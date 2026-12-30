'use strict';
// PaperSail owns its profile, login partition, grants and socket.
const {join,resolve,relative,isAbsolute,sep} = require('node:path');
const {homedir,tmpdir} = require('node:os');
const {existsSync} = require('node:fs');
const source=existsSync(join(__dirname,'package.json'));
const {version,productName,channel,connector} = require(source?'./package.json':'../package.json');
const windows=process.platform==='win32';
const development=channel!=='stable';
const profileName='PaperSail Public';
function windowsProfile(){
  const test=process.env.PAPERSAIL_TEST_PROFILE;
  if(test===undefined) return join(process.env.APPDATA||join(homedir(),'AppData','Roaming'),profileName);
  const rel=relative(tmpdir(),test);
  if(!isAbsolute(test)||!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))
    throw Error('测试资料库必须是临时目录的独立子目录。');
  return resolve(test);
}
const profile=windows?windowsProfile():join(homedir(),'Library','Application Support',profileName);
const executable=windows?(source?'../windows/ai/bin/papersail.exe':'../../../bin/papersail.exe'):'papersail';
const command=join(__dirname,executable);
const endpoint=windows?join(profile,'agent','endpoint.json'):process.env.PAPERSAIL_SOCKET||join(profile,'agent','papersail.sock');
const winAI=windows?require(source?'../windows/ai/platform.cjs':'./windows-ai.cjs'):null;
module.exports={version,productName,development,profile,connector,executable,command,endpoint,windows,winAI};
