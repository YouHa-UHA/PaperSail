// Installation lifecycle: create a real editor document with original, crop, covers and folder.
// The setup tests invoke only their own binary and profile. No live host or account is needed.
'use strict';
const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');

async function test() {
  const [base, mode] = process.argv.slice(2);
  assert.match(path.basename(base), /^PaperSailQA-[a-f0-9]{32}$/);
  assert.equal(fs.realpathSync(path.dirname(base)), fs.realpathSync(tmpdir()));
  const dir = path.join(base, '测试稿库');
  assert.equal(dir, process.env.PAPERSAIL_TEST_PROFILE);
  const executablePath = path.join(base, '程序 文件', 'PaperSailPublic', 'PaperSail.exe');
  const snapshot = path.join(base, 'storage.json');
  assert.ok(mode === 'seed' || mode === 'check');
  const app = await _electron.launch({
    executablePath, args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND']
  });
  try {
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), dir);
    const p = await app.firstWindow();
    p.setDefaultTimeout(15000);
    await p.waitForSelector('#libraryNew', {state: 'attached'});
    const id = mode === 'seed' ? await p.evaluate(async () => {
      if ((await library.list()).length !== 0) throw Error('Expected an empty public library');
      const assets = {};
      for (const key of ['photo', 'wide', 'square']) {
        const a = structuredClone(window.sampleArticle.assets[key]);
        const img = new Image();
        img.src = a.dataUrl;
        await img.decode();
        assets[key] = {...a, width: img.naturalWidth, height: img.naturalHeight};
      }
      const doc = createDraft({
        title: '雨后的港口', digest: '安装测试虚构稿件', assets,
        covers: structuredClone(window.sampleArticle.covers),
        blocks: [block('p','雨停了，船帆在水上。'),block('image','白帆湾','photo')]
      });
      await openDraft(doc);
      const crop = await paperPhotoCrop.bodyCrop(
        draft.assets.photo, 'square', {x:.4, y:.55, zoom:1.25}, {interactive:false});
      mutate(() => paperPhotoCrop.installCrop(draft.blocks[1], 'photo', 'square', crop));
      validateProject(structuredClone(draft), papersailCore.projectFormat);
      await save();
      await library.organize('addFolder', 'ps-qa', '虚构观察');
      await library.organize('move', draft.id, 'ps-qa');
      return draft.id;
    }) : JSON.parse(fs.readFileSync(snapshot, 'utf8')).id;
    const data = await p.evaluate(async id => {
      const {folders, rows} = await library.inventory();
      const doc = await library.read(id);
      if (!doc) throw Error('Missing draft');
      const folder = folders.find(f => f.id === rows.find(r => r.id === id)?.folderId);
      return {doc, folder: folder?.name};
    },id);
    const {doc, folder} = data;
    assert.ok(doc.revision && doc.id === id && doc.covers.wide && doc.covers.square);
    assert.equal(folder, '虚构观察');
    assert.ok(doc.assets[doc.blocks[1].asset].dataUrl !== doc.assets.photo.dataUrl);
    const sha256 = createHash('sha256').update(JSON.stringify(data)).digest('hex');
    if (mode === 'seed') fs.writeFileSync(snapshot, JSON.stringify({id,sha256}), {flag:'wx'});
    else assert.equal(sha256, JSON.parse(fs.readFileSync(snapshot, 'utf8')).sha256);
    console.log('PASS installed editor ' + mode + ', persisted identity/revision, folder, original, crop and covers', sha256);
  } finally {
    await app.close();
  }
}
test().catch(err => { console.error(err); process.exitCode = 1; });
