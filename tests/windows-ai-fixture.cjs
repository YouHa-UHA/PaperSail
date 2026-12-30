// Temporary mock stream for the shared CLI tests. Only synthetic payloads
// travel here. The packaged C# broker has separate end-to-end tests.
const {randomBytes}=require('node:crypto');
const {join}=require('node:path');
const fs=require('node:fs/promises');
module.exports=async function fixture(dir,file){
  if(process.platform!=='win32'){
    const socket=join(dir,file);
    return {socket,env:{...process.env,PAPERSAIL_SOCKET:socket},greet(){}};
  }
  const name='papersail-public-'+randomBytes(16).toString('hex');
  const nonce=randomBytes(16).toString('hex');
  await fs.mkdir(join(dir,'agent'));
  await fs.writeFile(join(dir,'agent','endpoint.json'),JSON.stringify({name,nonce}));
  return {socket:'\\\\.\\pipe\\'+name,env:{...process.env,PAPERSAIL_TEST_PROFILE:dir},
    greet(client){client.write(nonce+'\n');}};
};
