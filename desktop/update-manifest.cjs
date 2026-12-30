'use strict';
// This parser is shared by the offline publisher and both desktop clients.
// The manifest can select a version, never a host, executable path or command.
const {createPublicKey, KeyObject, verify} = require('node:crypto');

const MAX_MANIFEST = 64 * 1024;
const MAX_ASSET = 2 ** 31 - 1;
const targets = ['darwin-arm64', 'win32-x64'];

function requireValid(ok) {
  if (!ok) throw new Error('更新清单格式无效。');
}

function versionParts(value) {
  requireValid(typeof value === 'string' && value.length <= 50 &&
    /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(value));
  const parts = value.split('.').map(Number);
  requireValid(parts.every(Number.isSafeInteger));
  return parts;
}

function compareVersions(a,b) {
  const left = versionParts(a), right = versionParts(b);
  for (let i=0; i<3; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

function assetName(version, target) {
  versionParts(version);
  requireValid(targets.includes(target));
  const suffix = target === 'win32-x64' ? 'Setup-x64.exe' : 'Mac-arm64.zip';
  return 'PaperSail-' + version + '-' + suffix;
}

function fields(object, names) {
  requireValid(object && typeof object === 'object' && !Array.isArray(object) &&
    Object.keys(object).length === names.length && names.every(key=>Object.hasOwn(object,key)));
}

function decodeBase64(value) {
  requireValid(typeof value === 'string' && value.length > 0);
  const bytes = Buffer.from(value, 'base64');
  // Buffer.from otherwise tolerates junk, missing padding and URL-safe aliases.
  requireValid(bytes.toString('base64') === value);
  return bytes;
}

function parse(bytes) {
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

function verifyManifest(bytes, publicKeyPem) {
  if (typeof bytes === 'string') {
    requireValid(bytes.length <= MAX_MANIFEST);
    bytes = Buffer.from(bytes,'utf8');
  }
  requireValid(bytes instanceof Uint8Array && bytes.byteLength <= MAX_MANIFEST);
  const envelope = parse(bytes);
  fields(envelope, ['payload','signature']);
  const payload = decodeBase64(envelope.payload);
  const signature = decodeBase64(envelope.signature);
  const key = publicKeyPem instanceof KeyObject ? publicKeyPem : createPublicKey(publicKeyPem);
  if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519' || signature.length !== 64 ||
      !verify(null,payload,key,signature)) throw new Error('无法验证纸帆的发布签名。');

  // Do not parse or present any release fields until the exact bytes are verified.
  const release = parse(payload);
  fields(release, ['schema','product','channel','version','notes','assets']);
  requireValid(release.schema === 1 && release.product === 'app.papersail.public' &&
    release.channel === 'stable');
  const notes = release.notes;
  requireValid(typeof notes === 'string' && notes.length <= 4096 && notes.isWellFormed() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(notes));
  fields(release.assets, targets);
  for (const target of targets) {
    const asset = release.assets[target];
    fields(asset, ['name','size','sha256']);
    requireValid(asset.name === assetName(release.version,target) &&
      Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= MAX_ASSET &&
      typeof asset.sha256 === 'string' && /^[a-f0-9]{64}$/.test(asset.sha256));
  }
  return release;
}

module.exports = {verifyManifest,compareVersions,assetName,MAX_MANIFEST,MAX_ASSET,targets:Object.freeze(targets)};
