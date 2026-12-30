// Keep the static download menus usable without a network request or API token.
// Run with --add <papersail-update.json> only after publishing both release assets.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {assetName, compareVersions, verifyManifest, MAX_ASSET} = require('../desktop/update-manifest.cjs');
const publicKey = require('../desktop/update-public.cjs');
const root = path.resolve(__dirname, '..');
const catalog = 'tools/site-versions.json';
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const versions = JSON.parse(read(catalog));
const platforms = ['win32-x64', 'darwin-arm64'];
const args = process.argv.slice(2);
const add = args[0] === '--add' && args.length === 2;
assert(!args.length || add, 'Use node tools/site-downloads.cjs [--add papersail-update.json]');
if (add) {
  const {version, assets} = verifyManifest(fs.readFileSync(args[1]), publicKey);
  const entry = {version};
  for (const id of platforms) entry[id] = assets[id].size;
  const known = versions.find(item => item.version === version);
  if (known) assert.deepEqual(known, entry, 'Release sizes changed');
  else versions.push(entry);
  versions.sort((a, b) => compareVersions(b.version, a.version));
}
assert(versions.length > 0);
for (const [index, entry] of versions.entries()) {
  for (const id of platforms) {
    assert(Number.isSafeInteger(entry[id]) && entry[id] > 0 && entry[id] <= MAX_ASSET);
  }
  if (index) assert(compareVersions(versions[index-1].version, entry.version) > 0);
}
const [latest, ...older] = versions;
function url(version, platform) {
  const file = assetName(version, platform);
  return 'https://github.com/YouHa-UHA/PaperSail/releases/download/v' + version + '/' + file;
}
function siteLinks(entry) {
  const labels = ['<b>Windows 11</b><span>x64 · EXE</span>', '<b>macOS 13 及以上</b><span>Apple 芯片 · ZIP</span>'];
  return platforms.map((id, i) =>
    '<a href="' + url(entry.version, id) + '" data-version="' + entry.version +
    '" data-platform="' + id + '" data-bytes="' + entry[id] + '">' + labels[i] +
    '<i class="i Download"></i></a>');
}
function markdown(en) {
  const label = en ? 'Download PaperSail' : '下载纸帆';
  const buttons = platforms.map((id, i) => {
    const text = i === 0 ? 'Windows 11 x64 · EXE' : en ? 'macOS 13+ · Apple silicon · ZIP' : 'macOS 13+ · Apple 芯片 · ZIP';
    const image = i === 0 ? 'win-x64' : en ? 'mac-arm-en' : 'mac-arm';
    return '  <a href="' + url(latest.version, id) + '"><img src="docs/media/github/' + image +
      '.png" width="164" align="middle" alt="' + label + ' · ' + text + '"></a>';
  });
  const line = en ?
    'Windows installer unsigned · Mac app not notarized (macOS 13+). <a href="docs/install.md">Installation guide</a>' :
    'Windows 安装包未签名，Mac 版未公证，需 macOS 13 或更高版本。<a href="docs/install.md">安装与校验</a>';
  const lines = ['<p align="center"><strong>' + label + '　' + latest.version + '</strong></p>',
    '<p align="center">', ...buttons, '</p>', '<p align="center"><sub>' + line + '</sub></p>'];
  if (older.length) {
    lines.push('', '<details>', '<summary>' + (en ? 'Previous versions' : '下载历史版本') + '</summary>', '',
      '| ' + (en ? 'Version' : '版本') + ' | Windows x64 | Mac arm64 |', '| --- | --- | --- |');
    for (const {version} of older) {
      lines.push('| ' + version + ' | [EXE](' + url(version, platforms[0]) + ') | [ZIP](' + url(version, platforms[1]) + ') |');
    }
    lines.push('', '</details>');
  }
  return lines.join('\n');
}
const changes = new Map();
function update(file, content) {
  const text = read(file);
  const marker = /^( *)<!-- papersail:packages -->\n[\s\S]*?^\1<!-- \/papersail:packages -->$/gm;
  const matches = [...text.matchAll(marker)];
  assert.equal(matches.length, 1, 'Check download markers in ' + file);
  let result = text.replace(marker, (_, indent) =>
    ['<!-- papersail:packages -->', content, '<!-- /papersail:packages -->'].join('\n').replace(/^/gm, indent));
  if (file === 'docs/index.html') {
    const footer = /(<span>)\d+\.\d+\.\d+(　·　简体中文)/;
    assert(footer.test(text), 'Check footer version');
    result = result.replace(footer, (_, a, b) => a + latest.version + b);
  }
  if (result !== text) changes.set(file, result);
}
const links = siteLinks(latest);
if (older.length) links.push('<template>', ...older.flatMap(siteLinks).map(s => '  ' + s), '</template>');
links.push('<p>Windows 安装程序未签名，Mac 版未经 Apple 公证。首次打开可能被系统拦截。请先阅读<a href="https://github.com/YouHa-UHA/PaperSail/blob/main/docs/install.md">安装与校验</a>。</p>');
update('docs/journal.html', links.join('\n'));
update('docs/index.html', links.join('\n'));
update('README.md', markdown(false));
update('README_EN.md', markdown(true));
if (!add) assert(!changes.size, 'Stale package links in ' + [...changes.keys()].join(', '));
if (add) changes.set(catalog, JSON.stringify(versions, null, 2) + '\n');
for (const [file, contents] of changes) fs.writeFileSync(path.join(root, file), contents);
console.log('PaperSail downloads:', versions.map(v => v.version).join(', '));
