'use strict';
// Offline only. Read the private key from a protected file outside the checkout.
// The key never appears in a command-line argument, manifest, or runtime package.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {createHash,createPrivateKey,sign} = require('node:crypto');
const {verifyManifest,assetName,targets,MAX_MANIFEST,MAX_ASSET} = require('../desktop/update-manifest.cjs');

const usage = [
  'node tools/sign-update.cjs sign --dir DIR --notes FILE --key PRIVATE_KEY_FILE',
  'node tools/sign-update.cjs verify --dir DIR'
].join('\n');

function check(ok,message) {
  if (!ok) throw new Error(message);
}

function regular(file,limit) {
  const stat = fs.lstatSync(file);
  check(stat.isFile() && stat.size > 0 && stat.size <= limit,'需要大小符合限制的普通文件。');
  return stat;
}

function outside(file,dir) {
  const rel = path.relative(dir,file);
  return rel === '..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel);
}

function signingKey(file,dir) {
  const info = regular(file,16*1024);
  const location = fs.realpathSync(file);
  check(outside(location,fs.realpathSync(path.resolve(__dirname,'..'))) &&
    outside(location,dir) && info.nlink === 1,'请单独存放私钥，避开源码和发布目录。');
  if (process.platform !== 'win32') {
    check(info.uid === process.getuid() && !(info.mode & 0o077),'请检查私钥归属并将权限设为 600。');
  }
  const bytes = fs.readFileSync(file);
  try {
    const key = createPrivateKey(bytes);
    check(key.asymmetricKeyType === 'ed25519','需要 Ed25519 私钥。');
    return key;
  } finally {
    bytes.fill(0);
  }
}

async function describeAssets(dir,version) {
  const assets = {};
  for (const target of targets) {
    const name = assetName(version,target);
    const file = path.join(dir,name);
    const before = regular(file,MAX_ASSET);
    const hash = createHash('sha256');
    let size = 0;
    for await (const chunk of fs.createReadStream(file)) {
      size += chunk.length;
      check(size <= before.size,'读取时安装包发生变化。');
      hash.update(chunk);
    }
    const after = regular(file,MAX_ASSET);
    check(size === before.size && size === after.size && before.ino === after.ino &&
      before.mtimeMs === after.mtimeMs && before.ctimeMs === after.ctimeMs,'读取时安装包发生变化。');
    assets[target] = {name,size,sha256:hash.digest('hex')};
  }
  return assets;
}

async function main(args) {
  const [action,...rest] = args;
  if (action === '--help') return console.log(usage);
  const {values} = parseArgs({args:rest, options:{
    dir:{type:'string'}, notes:{type:'string'}, key:{type:'string'}
  }});
  const keyFile = values.key || process.env.PAPERSAIL_SIGNING_KEY_FILE;
  check(values.dir && ((action === 'sign' && values.notes && keyFile) ||
    (action === 'verify' && !values.notes && !values.key)),usage);
  const publicKey = require('../desktop/update-public.cjs');
  const dir = fs.realpathSync(values.dir);
  const file = path.join(dir,'papersail-update.json');
  if (action === 'sign') {
    const {version} = require('../desktop/package.json');
    regular(values.notes,16*1024);
    const notes = new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(values.notes))
      .replace(/\r\n?/g,'\n').trim();
    check(notes,'请填写更新说明。');
    const assets = await describeAssets(dir,version);
    const payload = Buffer.from(JSON.stringify({schema:1,product:'app.papersail.public',
      channel:'stable',version,notes,assets}),'utf8');
    const signature = sign(null,payload,signingKey(keyFile,dir));
    const envelope = JSON.stringify({
      payload:payload.toString('base64'), signature:signature.toString('base64')
    })+'\n';
    // Use the exact client verifier and pinned key before writing anything.
    verifyManifest(envelope,publicKey);
    fs.writeFileSync(file,envelope,{flag:'wx'});
  }
  regular(file,MAX_MANIFEST);
  const release = verifyManifest(fs.readFileSync(file),publicKey);
  const actual = await describeAssets(dir,release.version);
  for (const target of targets) {
    const expected = release.assets[target];
    check(actual[target].size === expected.size && actual[target].sha256 === expected.sha256,
      '安装包与签名清单不符，请核对 '+expected.name);
    console.log(expected.sha256+'  '+expected.name);
  }
  console.log('已验证 v'+release.version+' 的签名和两个安装包。');
}

main(process.argv.slice(2)).catch(error=>{
  // No paths or OpenSSL diagnostic stacks in publisher logs.
  const messages = {
    ENOENT:'请检查目录、发布文件名与私钥路径。',
    EEXIST:'清单已存在，请另选发布目录，或先核对原清单。',
    MODULE_NOT_FOUND:'缺少内置的发布公钥或工具文件。',
    EACCES:'请检查读写权限。',
    ERR_ENCODING_INVALID_ENCODED_DATA:'请使用 UTF-8 文本。',
  };
  console.error(error.code ? (messages[error.code] || '请检查签名参数和密钥格式。') : error.message);
  process.exitCode = 1;
});
