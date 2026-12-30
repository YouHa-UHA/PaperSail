'use strict';
const { readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const base = join(__dirname, '..');
const root = require('../package.json');
const desktop = require('../desktop/package.json');
const manifest = require('../extension/manifest.json');
const expected = readFileSync(join(base,'.nvmrc'),'utf8').trim();
assert.equal(process.versions.node, expected, '请使用 .nvmrc 指定的 Node 版本');
assert.equal(root.version, desktop.version);
assert.equal(root.version, manifest.version_name);
assert.equal(root.version, manifest.version);
assert.equal(desktop.productName, '纸帆 3');
assert.equal(desktop.channel,'public');
assert.equal(desktop.connector,'papersail_public');
assert.ok(readFileSync(join(base,'skills/papersail-editor/SKILL.md'),'utf8').includes('`'+desktop.connector+'`'));
assert.equal(manifest.name,'纸帆 · 推文工作台');
for (const size of [16,32,48,128]) {
  const image=readFileSync(join(base,'extension',manifest.icons[size]));
  assert.equal(image.readUInt32BE(16),size);
  assert.equal(image.readUInt32BE(20),size);
}
assert.equal(readFileSync(join(base,'brand/PaperSail.icns')).toString('ascii',0,4),'icns');
const missing=[];
const inputs=Object.entries(require('../template-assets.json'));
for (const [file, hash] of inputs) {
  const path=join(base,file);
  if (!statSync(path,{throwIfNoEntry:false})?.isFile() ||
      createHash('sha256').update(readFileSync(path)).digest('hex')!==hash) missing.push(file);
}
if (missing.length) throw Error('请从当前代码版本恢复模板素材\n'+missing.join('\n'));
const union=join(base,'extension/union');
for (const file of require('node:fs').readdirSync(union)) {
  if(file!=='.DS_Store' && !Object.hasOwn(require('../template-assets.json'),'extension/union/'+file))
    throw Error('模板目录存在未登记的素材，请核对后再打包。');
}
console.log('Verified',root.version,'and',inputs.length,'fictional template files.');
