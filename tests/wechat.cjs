// Run with Node + Playwright and an installed Chrome. No requests leave the test browser.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const script = path.resolve(__dirname, '../extension/wechat.js');
const article = {
  title: '活动预告｜研究与写作',
  digest: '午间分享',
  html: '<section><p style="text-indent:2em;color:#333">开篇</p>' +
    '<p><img data-papersail-id="a" alt="主讲人" src="https://external.invalid/a"></p>' +
    '<p>中段</p><p><img data-papersail-id="b" alt="合照"></p><p>结束</p>' +
    '<script>throw new Error("unexpected")</script></section>',
  images: ['a', 'b'].map(id => ({ id, name: id + '.png', dataUrl: 'data:image/png;base64,ZmFrZQ==' }))
};

async function checkEmptyEditor(page, doc, probe, write) {
  const empty = [
    ['no background', '<p style="background-image: none"><br></p>'],
    ['invisible spaces', '<p>&nbsp;\u200b\u200c\u200d\ufeff\u2060<br></p>'],
    ['decoration', '<p><span class="ProseMirror-widget" contenteditable="false">工具提示</span><br></p>'],
    ['editor styles', '<style>p { color: black }</style><p><br class="ProseMirror-trailingBreak"></p>'],
    ['toolbar icon', '<div role="toolbar" contenteditable="false"><svg></svg>排版</div><p><br></p>'],
    ['empty separator', '<p><img class="ProseMirror-separator" alt=""><br></p>'],
    ['placeholder', '<span contenteditable="false" placeholder="从这里开始写正文">从这里开始写正文</span><p><br></p>'],
    ['data-placeholder', '<span contenteditable="false" data-placeholder="请输入正文">请输入正文</span><p><br></p>']
  ];
  const occupied = [
    ['real text', '<p>已有文稿</p>'],
    ['text with prompt metadata', '<p data-placeholder="请输入正文">实际内容</p>'],
    ['prompt as authored text', '<p>从这里开始写正文</p>'],
    ['image only', '<p><img src="data:image/png;base64,ZmFrZQ=="></p>'],
    ['WeChat image', '<img data-src="https://mmbiz.qpic.cn/test/original">'],
    ['non-editable photo', '<img class="rich_pages wxw-img" contenteditable="false" data-src="https://mmbiz.qpic.cn/test/original">'],
    ['photo inside widget', '<span class="ProseMirror-widget"><img data-src="https://mmbiz.qpic.cn/test/photo"></span>'],
    ['text in a non-editable element', '<span contenteditable="false">图注</span>'],
    ['non-matching prompt', '<span contenteditable="false" data-placeholder="请输入正文">我的内容</span>'],
    ['line', '<hr>'], ['vector art', '<svg><rect width="20" height="20"></rect></svg>'],
    ['table', '<table><tr><td></td></tr></table>'],
    ['background image', '<section style="background-image:url(https://editor.test/original.jpg)"></section>'],
    ['background shorthand', '<section style="background:url(https://editor.test/original.jpg) center"></section>'],
    ['video', '<video controls></video>'],
    ['WeChat audio', '<mp-common-mpaudio></mp-common-mpaudio>'],
    ['WeChat video', '<mp-common-videosnap></mp-common-videosnap>'],
    ['WeChat mini program', '<mp-common-miniprogram></mp-common-miniprogram>']
  ];
  const reset = () => page.evaluate(markup => { document.body.innerHTML = markup; }, doc);
  const editor = page.locator('.ProseMirror');
  const put = html => editor.evaluate((el, value) => { el.innerHTML = value; }, html);
  const failures = [];
  await reset();
  for (const [label, html] of [...empty, ...occupied]) {
    await put(html);
    const result = await probe();
    const expectBlank = empty.some(([name]) => name === label);
    if (!result.ok || result.blank !== expectBlank || !result.fingerprint) {
      failures.push([label, result]);
    }
    if (!expectBlank) {
      assert.ok(result.bodyLocation);
      assert.doesNotMatch(JSON.stringify(result), /mmbiz|editor\.test|已有文稿|实际内容|图注|我的内容/);
    }
  }
  for (const html of ['<p>确认后人工录入</p>', '<p><img data-src="https://mmbiz.qpic.cn/test/late"></p>']) {
    await reset();
    const confirmed = await probe();
    assert.equal(confirmed.blank, true);
    await put(html);
    const before = await editor.innerHTML();
    assert.equal((await write(confirmed)).ok, false);
    assert.equal(await editor.innerHTML(), before);
    assert.equal(await page.textContent('.title-editor__input'), '');
    assert.equal(await page.inputValue('textarea'), '');
  }
  await reset();
  await editor.evaluate(el => {
    const wrapper = document.createElement('div');
    wrapper.id = 'js_editor';
    wrapper.innerHTML = '<div contenteditable="true"><div role="toolbar" contenteditable="false">排版工具栏</div></div>';
    el.replaceWith(wrapper);
    wrapper.firstChild.append(el);
    el.addEventListener('paste', event => {
      event.preventDefault();
      el.innerHTML = event.clipboardData.getData('text/html');
      el.insertAdjacentHTML('beforeend','<span class="ProseMirror-widget" contenteditable="false">编辑提示</span>');
    });
  });
  const nested = await probe();
  if (!nested.blank) {
    failures.push(['nested editor with toolbar', nested]);
  } else {
    const report = await write(nested, { ...article, html: '<p>只填入正文区</p>', images: [] });
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.equal(await editor.locator('p').textContent(), '只填入正文区');
    assert.equal(await page.textContent('[role="toolbar"]'), '排版工具栏');
  }
  await reset();
  await editor.evaluate(el => el.after(el.cloneNode(true)));
  const ambiguous = await probe();
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.error, /多个正文编辑区/);
  await reset();
  assert.deepEqual(failures, []);
}

async function checkOverwrite(page, probe, write) {
  const replacement = {
    ...article, title: '改版预告', digest: '',
    html: '<p>更新开篇</p><p><img data-papersail-id="b" alt="合照"></p><p>更新结尾</p>',
    images: [article.images[1]]
  };
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend',
      '<input name="author" value="原作者"><input name="cdn_url" type="hidden" value="原封面">');
  });
  const snapshot = () => page.evaluate(() => ({
    title: document.querySelector('.title-editor__input').textContent,
    digest: document.querySelector('textarea').value,
    body: document.querySelector('.ProseMirror').innerHTML,
    author: document.querySelector('[name="author"]').value,
    cover: document.querySelector('[name="cdn_url"]').value
  }));
  const expectRefusal = async (target, overwrite) => {
    const before = await snapshot();
    const result = await write(target, replacement, overwrite);
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.deepEqual(await snapshot(), before);
  };
  for (const option of [undefined, false, 'true']) {
    const occupied = await probe();
    assert.equal(occupied.blank, false);
    assert.ok(occupied.fingerprint);
    await expectRefusal(occupied, option);
  }

  // Same length, same structure, distinct data. An occupancy flag alone cannot detect these changes.
  const mutations = [
    () => { document.querySelector('.title-editor__input div').textContent = '活动预告｜写作与研究'; },
    () => { document.querySelector('textarea').value = '上午分享'; },
    () => { document.querySelector('.ProseMirror p').textContent = '序言'; },
    () => { document.querySelector('.ProseMirror img').src = 'https://mmbiz.qpic.cn/test/c.png'; },
    () => { document.querySelector('.appmsg_account_name').textContent = '另个号'; },
    () => {
      const editor = document.querySelector('.ProseMirror');
      editor.replaceWith(editor.cloneNode(true));
    }
  ];
  for (const mutate of mutations) {
    const target = await probe();
    await page.evaluate(mutate);
    await expectRefusal(target, true);
  }

  const stale = await probe();
  const confirmed = await probe();
  assert.notEqual(confirmed.fingerprint, stale.fingerprint);
  await expectRefusal(stale, true);
  const current = await probe();
  const first = await write(current, replacement, true);
  assert.equal(first.ok, true, JSON.stringify(first));
  await expectRefusal(current, true);
  const again = await write(await probe(), replacement, true);
  assert.equal(again.ok, true, JSON.stringify(again));
  const after = await snapshot();
  assert.equal(after.author, '原作者');
  assert.equal(after.cover, '原封面');
  assert.equal(after.title, replacement.title);
  assert.equal(after.digest, '');
  assert.equal(await page.textContent('.ProseMirror'), '更新开篇更新结尾');
  assert.deepEqual(await page.locator('.ProseMirror img[src]').evaluateAll(images => images.map(img => img.src)),
    ['https://mmbiz.qpic.cn/test/b.png']);
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const doc = '<div class="appmsg_account_name">测试号</div>' +
      '<div id="js_title_main"><div class="title-editor__input"><div contenteditable="true"><br></div></div></div>' +
      '<textarea name="digest"></textarea>' +
      '<div class="ProseMirror" contenteditable="true"><p><img class="ProseMirror-separator"><br></p></div>';
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: doc }) : route.abort());
    await page.goto('https://editor.test/');
    await page.evaluate(() => {
      window.listeners = [];
      window.chrome.runtime = { id: 'local', onMessage: { addListener(fn) { window.listeners.push(fn); } } };
      document.addEventListener('paste', event => {
        const data = event.clipboardData;
        if (data.files.length && window.simulateUploads) {
          event.preventDefault();
          document.execCommand('insertHTML', false,
            '<img src="https://mmbiz.qpic.cn/test/' + data.files[0].name + '">');
        }
      });
    });
    await page.addScriptTag({ path: script });
    await page.addScriptTag({ path: script });
    assert.equal(await page.evaluate(() => listeners.length), 1);
    assert.equal(await page.evaluate(() => typeof window.__papersailHandle), 'undefined');
    const send = message => page.evaluate(msg => new Promise(resolve => {
      listeners[0](msg, { id: 'local' }, resolve);
    }), message);
    const probe = () => send({ type: 'PAPERSAIL_PROBE' });
    const write = (target, payload = article, overwrite) => send({
      type: 'PAPERSAIL_IMPORT', fingerprint: target.fingerprint, article: payload, overwrite
    });
    for (const markup of [
      doc.replace('测试号',''),
      doc.replace('测试号','\u200b'),
      doc.replace('测试号','公众号'),
      doc.replace('测试号','').replace('<p>','<p><span id="js_name">正文内伪名称</span>'),
      doc+'<span class="weui-desktop-account__nickname">另一个号</span>'
    ]) {
      await page.evaluate(html=>{document.body.innerHTML=html;},markup);
      const missing=await probe();
      assert.equal(missing.ok,false);
      assert.match(missing.error,/公众号名称/);
      assert.ok(!missing.fingerprint);
      assert.equal((await write(missing)).ok,false);
      assert.equal(await page.inputValue('textarea'),'');
    }
    await checkEmptyEditor(page, doc, probe, write);
    const first = await probe();
    assert.equal(first.blank, true);
    assert.equal(first.account, '测试号');
    await page.fill('textarea', '人工输入');
    assert.equal((await write(first)).ok, false);
    assert.equal(await page.inputValue('textarea'), '人工输入');
    await page.fill('textarea', '');
    assert.equal((await write(first)).ok, false);
    const second = await probe();
    await page.evaluate(() => {
      const body = document.querySelector('.ProseMirror');
      body.replaceWith(body.cloneNode(true));
      window.simulateUploads = true;
    });
    assert.equal((await write(second)).ok, false);
    const ready = await probe();
    const report = await write(ready);
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.deepEqual(report.images.map(item => item.ok), [true, true]);
    assert.equal(await page.inputValue('textarea'), article.digest);
    assert.equal(await page.textContent('.title-editor__input'), article.title);
    assert.equal(await page.textContent('.ProseMirror'), '开篇中段结束');
    assert.equal(await page.locator('.ProseMirror [style*="text-indent"]').count(), 1);
    assert.equal(await page.locator('.ProseMirror script').count(), 0);
    assert.equal((await probe()).blank, false);
    assert.equal((await write(ready)).ok, false);
    await checkOverwrite(page, probe, write);
    await page.evaluate(markup => {
      document.body.innerHTML = markup;
      window.simulateUploads = false;
    }, doc);
    const incomplete = await write(await probe());
    assert.equal(incomplete.partial, true);
    assert.equal(incomplete.ok, false);
    assert.deepEqual(incomplete.fields, { title: true, digest: true, body: true });
    assert.equal(incomplete.images.filter(item => item.ok).length, 0);
    assert.match(await page.textContent('.ProseMirror'), /待插图 01 · 主讲人.*待插图 02 · 合照/);
    assert.equal(await page.locator('.ProseMirror img[src]').count(), 0);
    await page.evaluate(() => { window.simulateUploads = true; });
    const retry = await write(await probe(), article, true);
    assert.equal(retry.ok, true, JSON.stringify(retry));
    assert.equal(await page.textContent('.ProseMirror'), '开篇中段结束');
    assert.equal(await page.locator('.ProseMirror img[src]').count(), 2);
    const textOnly = { ...article, html: '<p>仅文字正文</p>', images: [] };
    await page.evaluate(() => {
      document.body.innerHTML = '<div class="appmsg_account_name">旧版测试号</div><input name="title"><textarea name="digest"></textarea><iframe id="ueditor_0"></iframe>';
      const frameBody = document.querySelector('iframe').contentDocument.body;
      frameBody.contentEditable = 'true';
      frameBody.innerHTML = '<p><br></p>';
    });
    const legacy = await write(await probe(), textOnly);
    assert.equal(legacy.ok, true, JSON.stringify(legacy));
    assert.equal(await page.frameLocator('iframe').locator('body').textContent(), '仅文字正文');
    const legacyUpdate = await write(await probe(), { ...textOnly, title: '新版', digest: '', html: '<p>新版正文</p>' }, true);
    assert.equal(legacyUpdate.ok, true, JSON.stringify(legacyUpdate));
    assert.equal(await page.frameLocator('iframe').locator('body').textContent(), '新版正文');
    assert.equal(await page.inputValue('input[name="title"]'), '新版');
    assert.equal(await page.inputValue('textarea'), '');
    await page.evaluate(markup => {
      document.body.innerHTML = markup;
      const editor = document.querySelector('.ProseMirror');
      editor.addEventListener('paste', event => {
        event.preventDefault();
        document.execCommand('insertHTML', false, event.clipboardData.getData('text/html'));
      });
    }, doc);
    const handled = await write(await probe(), textOnly);
    assert.equal(handled.ok, true, JSON.stringify(handled));
    assert.equal(await page.textContent('.ProseMirror'), '仅文字正文');
    // The desktop client runs the same importer without an extension runtime.
    // Preserve the isolated world between probe and import, including repeat injection.
    await page.evaluate(markup => {
      document.body.innerHTML = markup;
      window.simulateUploads = true;
    }, doc);
    const session = await page.context().newCDPSession(page);
    const {frameTree} = await session.send('Page.getFrameTree');
    const {executionContextId} = await session.send('Page.createIsolatedWorld', {
      frameId: frameTree.frame.id, worldName: 'papersail-import-test'
    });
    const isolated = async expression => {
      const result = await session.send('Runtime.evaluate', {
        contextId: executionContextId, expression, awaitPromise: true, returnByValue: true
      });
      assert.equal(result.exceptionDetails, undefined, result.exceptionDetails?.exception?.description);
      return result.result.value;
    };
    const source = await fs.readFile(script, 'utf8');
    await isolated(source);
    assert.equal(await isolated('typeof globalThis.__papersailHandle'), 'function');
    assert.equal(await page.evaluate(() => typeof window.__papersailHandle), 'undefined');
    const desktop = message => isolated('globalThis.__papersailHandle(' + JSON.stringify(message) + ')');
    assert.equal((await desktop({ type: 'UNSUPPORTED' })).ok, false);
    const target = await desktop({ type: 'PAPERSAIL_PROBE' });
    assert.equal(target.blank, true);
    await isolated(source);
    const request = { type: 'PAPERSAIL_IMPORT', fingerprint: target.fingerprint, article };
    const [one, two] = await Promise.all([desktop(request), desktop(request)]);
    const accepted = [one, two].filter(result => result.ok);
    assert.equal(accepted.length, 1, JSON.stringify([one, two]));
    assert.equal(accepted[0].images.filter(item => item.ok).length, 2);
    assert.equal(await page.textContent('.ProseMirror'), '开篇中段结束');
    const occupied = await desktop({ type: 'PAPERSAIL_PROBE' });
    assert.equal(occupied.blank, false);
    assert.ok(occupied.fingerprint);
    assert.equal((await desktop(request)).ok, false);
    const fresh = await desktop({ type: 'PAPERSAIL_PROBE' });
    const replace = { ...request, overwrite: true, fingerprint: fresh.fingerprint, article: textOnly };
    const updates = await Promise.all([desktop(replace), desktop(replace)]);
    assert.equal(updates.filter(result => result.ok).length, 1, JSON.stringify(updates));
    assert.equal((await desktop(replace)).ok, false);
    assert.equal(await page.textContent('.ProseMirror'), '仅文字正文');
    assert.equal(await page.locator('.ProseMirror img[src]').count(), 0);
    console.log('Importer passed extension and isolated desktop checks, including confirmed overwrite, stale edits, concurrent and repeated imports, images, partial retry, iframe and handled-paste.');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
