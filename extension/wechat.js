// Loaded only in the top frame's isolated world by the extension or desktop client.
(() => {
  if (window !== window.top || globalThis.__papersailWechatListener) return;
  globalThis.__papersailWechatListener = true;

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = text => (text || '').replace(/[\s\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '');
  const read = node => (node?.value ?? node?.textContent ?? '').trim();
  const realImage = 'img:not(.ProseMirror-separator), img.ProseMirror-separator:is([data-src]:not([data-src=""]), [src]:not([src=""]))';
  const mediaSelector = realImage + ', svg image';
  const mediaNames = new Map(Object.entries({
    img: '图片', video: '视频', audio: '音频', iframe: '嵌入内容', svg: 'SVG 图形',
    hr: '分隔线', table: '表格', object: '嵌入内容', embed: '嵌入内容', canvas: '画布',
    'mp-common-mpaudio': '微信音频', 'mp-common-videosnap': '微信视频',
    'mp-common-miniprogram': '小程序', 'mp-miniprogram': '小程序', 'mpvoice': '微信语音'
  }));
  let lastProbe;
  let probeId = 0;
  let importing = false;

  function visible(node) {
    return node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
  }

  function findField(selectors) {
    return Array.from(document.querySelectorAll(selectors)).find(node =>
      visible(node) && !node.disabled && !node.readOnly && (node.isContentEditable || 'value' in node)
    );
  }

  function findBody() {
    const candidates = Array.from(document.querySelectorAll(
      '.ProseMirror[contenteditable="true"], #js_editor [contenteditable="true"], #js_content[contenteditable="true"]'
    )).filter(node => node.isContentEditable && visible(node) &&
      !node.closest('#js_title_main, .title-editor__input, #js_digest, [name="digest"]'));
    // A contenteditable wrapper can also contain the toolbar and editor hints.
    // Narrow that wrapper only when it contains a unique article editor.
    const roots = candidates.filter(node => !candidates.some(other => other !== node && other.contains(node)))
      .flatMap(root => {
        const editors = candidates.filter(node => root.contains(node) && node.matches('.ProseMirror'));
        return editors.length ? editors : [root];
      });
    if (roots.length === 1) return roots[0];
    if (roots.length > 1) throw new Error('找到多个正文编辑区，请单独打开要填入的图文。');
    const frame = document.querySelector('iframe#ueditor_0');
    const body = frame?.contentDocument?.body;
    if (visible(frame) && body?.isContentEditable) return body;
    throw new Error('未找到可编辑的图文正文，请打开新图文或已有草稿并等待加载完成。');
  }

  function isDecoration(node) {
    if (node.matches('.ProseMirror-gapcursor, .ProseMirror-widget, [role="toolbar"][contenteditable="false"]')) return true;
    if (!node.matches('[contenteditable="false"][placeholder], [contenteditable="false"][data-placeholder]')) return false;
    const hint = node.getAttribute('data-placeholder') || node.getAttribute('placeholder');
    return Boolean(hint && clean(hint) === clean(node.textContent));
  }

  // Describe structure only. Never include article text, URLs or account IDs.
  function locationHint(body, node) {
    const path = [];
    const start = node;
    while (node && node !== body && path.length < 3) {
      path.unshift(/^(p|span|div|section|strong|em|a|b|i|img|svg|table|video|audio|iframe)$/.test(node.localName)
        ? node.localName : '其他元素');
      node = node.parentElement;
    }
    path.unshift(body.matches('.ProseMirror') ? 'ProseMirror' : body.localName === 'body' ? 'iframe' : '编辑区');
    return path.join(' › ') + (!start.isContentEditable ? '（不可编辑）' : '');
  }

  // Use the same text for blank detection and post-paste checks. WeChat images
  // can be non-editable and have zero words, so always check media separately.
  function scanBody(body) {
    const chunks = [];
    const positions = [];
    let offset = 0;
    let media = '';
    let first;
    function visit(node, decoration) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!decoration) {
          chunks.push(node.data);
          const length = clean(node.data).length;
          if (!first && length) first = node.parentElement;
          offset += length;
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches('style, script, template, noscript')) return;
      if (node.localName === 'img' && !node.matches(realImage)) return;
      if (node.localName === 'img' || node.localName === 'image') positions.push(offset);
      const ui = decoration || isDecoration(node);
      if (!media && !(ui && node.localName === 'svg')) {
        const background = node.style?.backgroundImage;
        if (mediaNames.has(node.localName)) media = mediaNames.get(node.localName);
        else if (node.localName.startsWith('mp-common-')) media = '微信组件';
        else if (!ui && background && !/^(none|initial|unset|revert|revert-layer)$/i.test(background)) media = '背景图';
        if (media && !first) first = node;
      }
      for (const child of node.childNodes) visit(child, ui);
    }
    for (const child of body.childNodes) visit(child, false);
    const text = clean(chunks.join(''));
    const details = [text && Array.from(text).length + ' 个非空字符', media].filter(Boolean).join('、');
    return { text, details, positions, location: first && locationHint(body, first) };
  }

  function accountName() {
    // Only use chrome controlled by the platform. Never trust a name pasted into the draft.
    const labels = new Set();
    for (const node of document.querySelectorAll('.appmsg_account_name, #js_name, .weui-desktop-account__nickname')) {
      if (!visible(node) || node.closest('[contenteditable], .ProseMirror, #js_editor, [aria-hidden="true"]')) continue;
      const name = read(node);
      if (clean(name) && !/^(?:公众号|微信公众号|未登录|加载中[.…。]*)$/.test(name)) labels.add(name);
    }
    return labels.size === 1 ? [...labels][0] : '';
  }

  function selectedArticle() {
    return document.querySelector('.appmsg_edit_item.current, .appmsg_edit_item.selected, .js_appmsg_item.current');
  }

  function currentCover() {
    return read(document.querySelector('input[name="cdn_url"]'));
  }

  function inspect() {
    const body = findBody();
    const title = findField(
      '#js_title_main .title-editor__input [contenteditable="true"], .title-editor__input[contenteditable="true"], ' +
      'textarea[name="title"], input[name="title"], #title, #js_title, [placeholder="请在这里输入标题"]'
    );
    const digest = findField('textarea[name="digest"], #js_digest, textarea#digest, textarea[placeholder*="摘要"]');
    if (!title || body.contains(title)) throw new Error('未找到独立的图文标题栏，请确认当前页面是图文编辑页。');
    const account = accountName();
    if (!account) throw new Error('无法确认唯一的公众号名称，已停止填入。请确认账号并重新打开图文，或改用手动复制。');
    const originalCover = currentCover();
    const { details, location } = scanBody(body);
    const existing = [
      clean(read(title)) && '标题', clean(read(digest)) && '摘要', details && '正文（' + details + '）',
      originalCover && '封面',
      read(document.querySelector('input[name="author"]')) && '作者'
    ].filter(Boolean);
    // This snapshot stays in the isolated frame. Only a one-use random ID leaves it.
    const selected = selectedArticle();
    const originalTitle = title.value ?? title.textContent;
    const originalDigest = digest?.value ?? digest?.textContent;
    const snapshot = JSON.stringify([originalTitle, originalDigest,
      body.innerHTML, originalCover, read(document.querySelector('input[name="author"]'))]);
    return { body, title, digest, account, existing, location, selected, route:window.location.href, snapshot, originalTitle, originalDigest, originalCover };
  }

  function ensureUnchanged(confirmed) {
    const current = inspect();
    if (['account','body','title','digest','selected','route','snapshot'].some(key=>current[key] !== confirmed[key])) {
      throw new Error('核对后当前图文或账号发生了变化，请重新核对后再填入。');
    }
  }

  async function readEditor(callEditor) {
    const result = await callEditor({op:'get'});
    if (!result?.ok || typeof result.html !== 'string') throw new Error(result?.error || '无法读取当前微信图文。');
    return result.html;
  }

  function clearProbe() {
    probeId++;
    clearTimeout(lastProbe?.expiry);
    lastProbe?.images?.clear();
    lastProbe=null;
  }

  // Retain a short-lived confirmation bound to the post-write document.
  // A retry can only reapply the same uploaded cover. It cannot write text.
  let retryCover;
  function clearRetry(){
    clearTimeout(retryCover?.timer);
    retryCover=undefined;
  }
  function pendingRetry(target){
    const r=retryCover;
    if(!r)return;
    if(r.expires<=Date.now() || r.html!==target.editorHTML ||
        ['account','body','title','digest','selected','route','snapshot'].some(k=>target[k]!==r.target[k])){
      clearRetry();return;
    }
    return r;
  }
  async function coverOnly(target,token,callEditor,signal){
    const r=pendingRetry(target);
    if(!token||!callEditor||r?.token!==token)throw Error('封面重试已失效，请在微信核对当前图文。');
    const check=()=>{
      if(signal?.aborted||r.expires<=Date.now()||retryCover!==r)throw Error('重试已结束，请核对封面。');
      ensureUnchanged(target);
    };
    importing=true;
    try{
      check();
      if(await readEditor(callEditor)!==r.html)throw Error('正文已有更改，请在微信核对封面。');
      check();
      const message=await setCover(r.cover,r.url,callEditor,()=>{
        if(signal?.aborted||window.location.href!==target.route||findBody()!==target.body||
            selectedArticle()!==target.selected||accountName()!==target.account)throw Error('当前页已变化，请核对封面。');
      });
      return {ok:true,cover:{ok:true,message},coverOnly:true};
    }finally{clearRetry();importing=false;}
  }

  async function probe(callEditor,signal) {
    if (importing) throw new Error('正在导入，请等待本次导入结束。');
    clearProbe();
    const id = probeId;
    const target = inspect();
    if (callEditor) {
      const support = await callEditor({op:'support'});
      if (!support?.ok) throw new Error(support?.error || '未能连接图文编辑器。');
      if (support.canEdit) {
        target.editorHTML = await readEditor(callEditor);
        if (!target.existing.length) {
          const copy = document.createElement('template').content.ownerDocument.createElement('div');
          copy.innerHTML = target.editorHTML;
          if (scanBody(copy).details) target.existing.push('正文');
        }
      }
      if (id !== probeId || importing || signal?.aborted) throw new Error('请以新核对的图文为准。');
      ensureUnchanged(target);
    }
    lastProbe = { ...target, fingerprint: crypto.randomUUID() };
    const diagnostics = [];
    if (!target.digest) diagnostics.push('未找到摘要栏，导入后需手动填写摘要。');
    // inspect() already required an unambiguous account before issuing a fingerprint.
    return {
      ok: true, blank: !target.existing.length, account: target.account, title: read(target.title),
      fingerprint: lastProbe?.fingerprint, coverRetry:pendingRetry(target)?.token, diagnostics, bodyLocation: target.location
    };
  }

  // Rebuild the supported rich-text subset. Never insert a URL supplied in the HTML.
  function prepare(article, targetDocument) {
    if (!article?.title?.trim() || typeof article.html !== 'string') throw new Error('稿件缺少标题或正文。');
    const source = document.createElement('template');
    source.innerHTML = article.html;
    const pending = [];
    const images = new Map((article.images || []).map(image => [String(image.id), image]));
    const widgets = [];
    const components = new Map((article.components || []).map(b=>[b.id,b]));
    if (components.size !== (article.components || []).length || images.size !== (article.images || []).length) {
      throw Error('稿件中的组件或配图编号重复。');
    }
    const tags = new Set(('SECTION DIV P H1 H2 H3 H4 H5 H6 BLOCKQUOTE STRONG B I EM BR HR SPAN UL OL LI ' +
      'FIGURE FIGCAPTION U S SUP SUB SMALL MARK TABLE THEAD TBODY TR TH TD').split(' '));
    function copyStyle(node,out) {
      for (const name of node.style || []) {
        const value = node.style.getPropertyValue(name);
        if (/^(color|background-color|font(-family|-size|-weight|-style)?|text-(align|indent|decoration|decoration-(line|color|style|thickness)|transform)|letter-spacing|line-height|white-space|word-break|overflow-wrap|vertical-align|box-sizing|display|width|max-width|height|table-layout|border(-(top|right|bottom|left))?-(width|style|color)|border-(top|bottom)-(left|right)-radius|border-(spacing|collapse)|padding(-[a-z]+)?|margin(-[a-z]+)?)$/.test(name)
            && !/(?:url|expression|var|paint|image-set|attr)\s*\(|\\/i.test(value)) out.style.setProperty(name, value);
      }
    }
    function render(node) {
      if (node.nodeType === Node.TEXT_NODE) return targetDocument.createTextNode(node.data);
      if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI!=='http://www.w3.org/1999/xhtml') return null;
      if (node.tagName === 'SECTION' && node.hasAttribute('data-papersail-slot')) {
        const key=node.getAttribute('data-papersail-slot');
        const block=components.get(key);
        if (!block || !Array.isArray(block.pictures) || typeof renderLabBlock!=='function') {
          throw Error('图文组件缺失，请重新打开编辑页。');
        }
        components.delete(key);
        const slot=targetDocument.createTextNode('【图文组件】');
        const items=block.pictures.map(id=>{
          const image=images.get(id);
          if (!image) throw Error('图文组件缺少原图。');
          images.delete(id);
          return {id,image,widget:true};
        });
        // Validate geometry and effect before requesting any upload. Only the
        // packaged renderer may create SVG, never the submitted HTML string.
        renderLabBlock(block,items.map(({image})=>({...image,url:'https://mmbiz.qpic.cn/preview'})));
        widgets.push({slot,block,items});
        pending.push(...items);
        return slot;
      }
      if (node.tagName === 'IMG') {
        const id = node.getAttribute('data-papersail-id');
        const image = images.get(id);
        const label = (node.alt || image?.name || '本地图片').trim().slice(0, 48);
        const marker = '【待插图 ' + String(pending.length + 1).padStart(2, '0') + ' · ' + label + '】';
        const slot = targetDocument.createTextNode(marker);
        const frame=targetDocument.createElement('img');
        frame.style.cssText='display:block;width:100%;max-width:100%;height:auto;border:0;';
        copyStyle(node,frame);
        pending.push({ id, marker, image, label, slot, style:frame.style.cssText });
        return slot;
      }
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG', 'LINK', 'NOSCRIPT'].includes(node.tagName.toUpperCase())) return null;
      const out = targetDocument.createElement(tags.has(node.tagName) ? node.tagName : 'span');
      copyStyle(node,out);
      if (node.tagName==='TD'||node.tagName==='TH') {
        for (const name of ['colspan','rowspan']) {
          const value=node.getAttribute(name);
          if (/^[1-9]\d?$/.test(value)) out.setAttribute(name,value);
        }
      }
      for (const child of node.childNodes) {
        const rendered = render(child);
        if (rendered) out.append(rendered);
      }
      return out;
    }
    const container = targetDocument.createElement('div');
    for (const child of source.content.childNodes) {
      const rendered = render(child);
      if (rendered) container.append(rendered);
    }
    if (components.size) throw Error('稿件中的组件位置不完整。');
    if (!clean(container.textContent)) throw new Error('没有可导入的正文。');
    return { html: container.innerHTML, text: container.textContent, pending, container, widgets };
  }

  function select(node, range) {
    node.focus();
    const selection = node.ownerDocument.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function paste(body, data) {
    const event = new body.ownerDocument.defaultView.ClipboardEvent('paste', {
      bubbles: true, cancelable: true, clipboardData: data
    });
    body.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function fillText(node, string) {
    if (!node || !node.isConnected) return !string;
    if (read(node) === string) return true;
    node.focus();
    if (node.isContentEditable) {
      const range = node.ownerDocument.createRange();
      range.selectNodeContents(node);
      select(node, range);
      node.ownerDocument.execCommand('insertText', false, string);
    } else {
      const prototype = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, string);
      node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: string }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    }
    node.blur();
    return clean(read(node)) === clean(string);
  }

  async function fillBody(body, prepared, checkTarget) {
    const doc = body.ownerDocument;
    const previous = body.innerHTML;
    const range = doc.createRange();
    range.selectNodeContents(body);
    select(body, range);
    if (body.innerHTML !== previous) throw new Error('选中正文时内容发生变化，请重新核对。');
    const data = new DataTransfer();
    data.setData('text/html', prepared.html);
    data.setData('text/plain', prepared.text);
    const handled = paste(body, data);
    await delay(180);
    checkTarget();
    if (!handled && body.innerHTML === previous && body.isConnected && doc.activeElement === body) {
      range.selectNodeContents(body);
      select(body, range);
      doc.execCommand('insertHTML', false, prepared.html);
      await delay(120);
    }
    return scanBody(body).text === clean(prepared.text);
  }

  function markerRange(body, marker) {
    const doc = body.ownerDocument;
    const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const start = node.data.indexOf(marker);
      if (start < 0) continue;
      const range = doc.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + marker.length);
      return range;
    }
    return null;
  }

  function imageFile(image) {
    const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/i.exec(image?.dataUrl || '');
    if (!match) throw new Error('缺少原图或图片格式不支持，请在标记处手动补图。');
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let offset = 0; offset < binary.length; offset++) bytes[offset] = binary.charCodeAt(offset);
    return new File([bytes], image.name || 'image.' + match[1].slice(6), { type: match[1] });
  }

  function hostedPictures(body) {
    return Array.from(body.querySelectorAll(realImage)).filter(node => {
      const src = node.getAttribute('data-src') || node.getAttribute('src') || '';
      return /^https?:\/\/(?:mmbiz[\w-]*\.qpic\.cn|mmbiz\.qlogo\.cn)\//i.test(src);
    });
  }

  async function placeImage(body, item, checkTarget) {
    const range = markerRange(body, item.marker);
    if (!range) throw new Error('未找到补图位置，请核对正文。');
    const before = hostedPictures(body).length;
    const data = new DataTransfer();
    data.items.add(imageFile(item.image));
    range.collapse(true);
    select(body, range);
    const handled = paste(body, data);
    const deadline = Date.now() + (handled ? 8500 : 1200);
    do {
      await delay(200);
      checkTarget();
      const pictures = hostedPictures(body);
      if (pictures.length <= before) continue;
      const remaining = markerRange(body, item.marker);
      if (remaining) {
        // A misplaced photo must not make the intended position disappear.
        const between = body.ownerDocument.createRange();
        const picture = pictures.at(-1);
        if (remaining.comparePoint(picture, 0) !== -1) throw new Error('请核对图片和标记的位置。');
        between.setStartAfter(picture);
        between.setEnd(remaining.startContainer, remaining.startOffset);
        if (clean(between.toString())) {
          throw new Error('图片已出现，但位置需要核对。');
        }
        select(body, remaining);
        body.ownerDocument.execCommand('delete');
        await delay(100);
        if (markerRange(body, item.marker)) throw new Error('图片已出现，请核对位置并移除补图标记。');
      }
      return;
    } while (Date.now() < deadline);
    throw new Error('未确认微信图片地址，请核对并手动补图。');
  }

  // Keep only a short-lived hash -> CDN mapping in this document. Repeating a
  // failed transfer on the same account need not create duplicate materials.
  const uploaded = new WeakMap();

  function wechatURL(raw) {
    if (!/^https?:\/\/(?:mmbiz[\w-]*\.qpic\.cn|mmbiz\.qlogo\.cn)\//i.test(raw || '')) return '';
    try {
      const url = new URL(raw);
      return url.hostname + url.pathname;
    } catch { return ''; }
  }

  async function uploadAsset(target, asset, file, index, callEditor, guard) {
    let cache = uploaded.get(target.body);
    if (!cache || cache.account !== target.account || cache.until < Date.now()) {
      cache = {account:target.account, until:Date.now()+600000, images:new Map()};
      uploaded.set(target.body, cache);
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
    const key = Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
    guard();
    if (cache.images.has(key)) return cache.images.get(key);
    const result = await callEditor({op:'upload',name:file.name,dataUrl:asset.dataUrl,index});
    guard();
    if (!result?.ok || !wechatURL(result.url)) throw new Error(result?.error || '未获取到微信图片地址。');
    if (cache.images.size >= 100) cache.images.clear();
    cache.images.set(key,result.url);
    return result.url;
  }

  async function uploadPictures(target, prepared, results, callEditor, guard) {
    for (const [index,item] of prepared.pending.entries()) {
      guard();
      const status = results[index];
      try {
        const file = imageFile(item.image);
        const url = await uploadAsset(target,item.image,file,index,callEditor,guard);
        status.ok = true;
        status.message = '已取得微信图片地址。';
        item.url = url.replace(/^http:/i,'https:');
        if (item.widget) continue;
        const image = prepared.container.ownerDocument.createElement('img');
        image.setAttribute('src',url);
        image.setAttribute('data-src',url);
        image.alt = item.label;
        image.className = 'rich_pages wxw-img';
        image.setAttribute('style',item.style);
        image.dataset.type = file.type.slice(6);
        // Metadata only. Upload always uses the original bytes, without re-encoding.
        try {
          const bitmap = await createImageBitmap(file);
          image.dataset.w = String(bitmap.width);
          image.dataset.ratio = String(bitmap.height / bitmap.width);
          bitmap.close();
        } catch { /* The editor can also determine dimensions. */ }
        item.slot.replaceWith(image);
      } catch (error) {
        status.ok = false;
        status.message = error.message;
        guard();
        throw new Error('第 '+(index+1)+' 张图片未能转存，尚未替换原稿。'+
          (index ? '已取得 '+index+' 张微信图片地址，可在本页重试。' : ''));
      }
    }
    finishLayout(prepared);
  }

  function finishLayout(prepared) {
    for (const {slot,block,items} of prepared.widgets) {
      const template=prepared.container.ownerDocument.createElement('template');
      template.innerHTML=renderLabBlock(block,items.map(({image,url})=>({...image,url})));
      slot.replaceWith(template.content);
    }
    prepared.html = prepared.container.innerHTML;
    prepared.text = prepared.container.textContent;
    prepared.positions = scanBody(prepared.container).positions;
  }

  async function checkCover(cover) {
    const {width,height} = cover;
    const valid = (box,ratio) => {
      if (!Array.isArray(box) || box.length !== 4 ||
          !box.every(v=>Number.isFinite(v) && v>=0 && v<=1)) return false;
      const w=(box[2]-box[0])*width, h=(box[3]-box[1])*height;
      return w>=1 && h>=1 && Math.abs(w/h-ratio)<0.001;
    };
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width<=0 || height<=0 ||
        !valid(cover.wide,2.35) || !valid(cover.square,1)) {
      throw new Error('封面裁切范围不正确，请返回工作台重新裁切。');
    }
    try {
      const file = imageFile(cover);
      const bitmap = await createImageBitmap(file);
      const matches = bitmap.width===width && bitmap.height===height;
      bitmap.close();
      if (matches) return file;
    } catch { /* Report a local image error, without exposing any file data. */ }
    throw new Error('封面文件或尺寸无效，请重新选择封面。');
  }

  async function setCover(cover, url, callEditor, checkTarget) {
    if (!callEditor) throw new Error('当前页面无法设置微信封面。');
    const before = currentCover();
    const response = await callEditor({op:'cover',url,wide:cover.wide,square:cover.square});
    checkTarget();
    if (!response?.ok) throw new Error(response?.error || '微信未确认封面，请手动核对。');
    // The editor can generate different CDN links for the two cropped outputs.
    // The callback alone does not verify the saved draft or the actual crops.
    if (document.querySelector('input[name="cdn_url"]')) {
      for (let i=0; i<12; i++) {
        const value = currentCover();
        if (value && (value !== before || wechatURL(value) === wechatURL(url))) {
          return '已在编辑页识别到封面，请核对两种裁切。';
        }
        await delay(150);
        checkTarget();
      }
      throw new Error('微信已响应，但未确认封面变化。请在右侧核对封面。');
    }
    return '微信已响应封面设置，请核对横版和方形裁切。';
  }

  function verifyCopy(root, prepared, results) {
    const content = scanBody(root);
    const actual = [...root.querySelectorAll(mediaSelector)];
    const wrong = [];
    for (const [index,item] of prepared.pending.entries()) {
      const image = actual[index];
      const attributes = ['src','data-src','href','xlink:href'];
      const addresses = attributes.map(k=>image?.getAttribute(k)).filter(Boolean);
      if (!addresses.length || addresses.some(addr=>wechatURL(addr)!==wechatURL(item.url)) ||
          content.positions[index] !== prepared.positions[index]) {
        results[index].ok = false;
        results[index].message = '图片地址或位置未通过回读核对。';
        wrong.push(index+1);
      }
    }
    if (wrong.length || actual.length !== prepared.pending.length) {
      throw new Error('回读时发现图片数量、顺序或位置有变化，请核对后重新填入。');
    }
    if (prepared.widgets.length) {
      for (const selector of ['svg','animate','animateTransform','set','[begin]']) {
        if (root.querySelectorAll(selector).length < prepared.container.querySelectorAll(selector).length) {
          throw Error('编辑器回读时缺少交互元素，请查看源码诊断，或改用静态版式。');
        }
      }
    }
    if (content.text !== clean(prepared.text)) throw new Error('微信编辑器返回的正文与原稿不一致，请核对。');
  }

  // All uploads and consistency checks finish before the first editor mutation.
  // A retry can reuse verified uploads, but always requires a fresh page probe.
  async function stageArticle({target,article,prepared,results,cover,callEditor,checkTarget}) {
    let coverURL;
    const support = callEditor ? await callEditor({op:'support'}) : {ok:true};
    if (!support?.ok) throw new Error(support?.error || '微信编辑器连接失败。');
    if (Boolean(support.canEdit) !== (target.editorHTML !== undefined)) {
      throw new Error('微信编辑器状态已更新，请重新核对当前图文。');
    }
    // A real integration must never fall back to replacing a draft with
    // placeholders when the web uploader is unavailable.
    const hosted = Boolean(callEditor);
    if (prepared.widgets.length && !support.canEdit) {
      throw Error('当前页面无法整篇写入组件，原稿未修改。请重新打开图文编辑器。');
    }
    if (hosted && cover && !support.canEdit) {
      cover.message = '微信的封面设置接口不可用。取消勾选“同步封面”可单独填入正文。';
      throw new Error(cover.message);
    }
    if (hosted && (prepared.pending.length || cover) && !support.canUpload) {
      throw new Error('当前页面的图片上传功能不可用。原稿未修改，请确认登录并重新打开图文。');
    }
    const coverFile = cover && await checkCover(article.cover);
    if (hosted) await uploadPictures(target, prepared, results, callEditor, checkTarget);
    checkTarget();
    if (cover && hosted) {
      try {
        coverURL = await uploadAsset(target,article.cover,coverFile,results.length,callEditor,checkTarget);
        cover.message = '已转存封面，尚未设置到编辑页。';
      } catch (error) {
        cover.message = error.message;
        checkTarget();
        throw new Error('封面转存未完成，尚未替换原稿。');
      }
      checkTarget();
    }
    if (support.canEdit) {
      if (await readEditor(callEditor) !== target.editorHTML) {
        throw new Error('编辑器中的图文在核对后发生了变化，已保留当前内容。');
      }
      checkTarget();
    }
    return {hosted,canEdit:support.canEdit,coverURL};
  }

  async function writeBody({target,prepared,results,callEditor,checkTarget,capture,canEdit,hosted,fields}) {
    const {body}=target;
    if (canEdit) {
      const set = await callEditor({op:'set',html:prepared.html});
      if (!set?.ok) throw new Error(set?.error || '微信未确认正文替换。');
      await delay(250);
      checkTarget();
      const copy = prepared.container.ownerDocument.createElement('div');
      const html=await readEditor(callEditor);
      checkTarget();
      capture(html);
      copy.innerHTML = html;
      verifyCopy(copy,prepared,results);
      fields.body = true;
    } else {
      fields.body = await fillBody(body,prepared,checkTarget);
      if (hosted) capture(body.innerHTML);
    }
    checkTarget();
    if (!fields.body) throw new Error('未能确认正文完整写入，请核对微信编辑区。');
    if (hosted) verifyCopy(body,prepared,results);
  }

  async function importArticle({ fingerprint, article, overwrite }, callEditor, signal) {
    if (importing || !lastProbe || !fingerprint || fingerprint !== lastProbe.fingerprint) {
      throw new Error('目标已过期，请重新核对当前图文。');
    }
    const target = lastProbe;
    clearProbe();
    ensureUnchanged(target);
    if (target.existing.length && overwrite !== true) throw new Error('图文已有内容，请先确认覆盖。');
    if(article?.coverOnly!==undefined)return coverOnly(target,article.coverOnly,callEditor,signal);
    clearRetry();
    const { body, title, digest } = target;
    // A template's inert document prevents images from loading while preparing or verifying.
    const inert = document.createElement('template').content.ownerDocument;
    const prepared = prepare(article, inert);
    const results = prepared.pending.map(item => ({ id:item.id, ok:false, message:'尚未处理。' }));
    const cover = article.cover ? {ok:false,message:'尚未设置封面。'} : undefined;
    const diagnostics = [];
    const fields = { title:false, digest:false, body:false };
    let interrupted = false;
    let started = false;
    let source;
    function capture(html) {
      if (!signal?.aborted && !interrupted && window.location.href===target.route && accountName()===target.account && selectedArticle()===target.selected && body.isConnected) {
        source={before:prepared.html,after:html,title:article.title,account:target.account};
      }
    }
    function interrupt(event) {
      if (event.type === 'keydown' && ['Meta','Alt','Control','Shift','CapsLock'].includes(event.key)) return;
      if (event.isTrusted) interrupted = true;
    }
    function checkTarget() {
      if (signal?.aborted || window.location.href!==target.route || interrupted || !body.isConnected || !title.isConnected || findBody() !== body ||
          accountName() !== target.account || selectedArticle() !== target.selected) {
        throw new Error('编辑页发生变化或收到手动操作，已停止。请核对当前图文。');
      }
      if (!started) ensureUnchanged(target);
    }
    importing = true;
    const docs = new Set([document, body.ownerDocument]);
    for (const doc of docs) {
      doc.addEventListener('pointerdown', interrupt, true);
      doc.addEventListener('keydown', interrupt, true);
    }
    try {
      const {hosted,canEdit,coverURL}=await stageArticle({
        target,article,prepared,results,cover,callEditor,checkTarget
      });
      checkTarget();
      started = true;
      await writeBody({target,prepared,results,callEditor,checkTarget,capture,canEdit,hosted,fields});
      checkTarget();
      const current = inspect();
      if (title !== current.title || digest !== current.digest || current.originalTitle !== target.originalTitle ||
          current.originalDigest !== target.originalDigest) {
        throw new Error('写入期间标题或摘要发生变化，已保留这两项，请核对。');
      }
      fields.title = fillText(title,article.title);
      checkTarget();
      if (digest && (!digest.isConnected || (digest.value ?? digest.textContent) !== target.originalDigest)) {
        throw new Error('摘要栏已变化，已停止填入摘要。');
      }
      fields.digest = fillText(digest,article.digest || '');
      if (!fields.title) diagnostics.push('标题未能完整填入，请手动核对。');
      if (!fields.digest) diagnostics.push('摘要未能完整填入，请手动核对。');
      if (!hosted) {
        for (const [index,item] of prepared.pending.entries()) {
          checkTarget();
          try {
            await placeImage(body,item,checkTarget);
            results[index] = {id:item.id,ok:true,message:'已在编辑页识别到微信图片地址。'};
          } catch (error) {
            results[index].message = error.message;
            diagnostics.push('图片未全部确认，请重新填入，或按“待插图”标记手动补入原图。');
            break;
          }
        }
      }
      await delay(100);
      checkTarget();
      if (fields.title && clean(read(title)) !== clean(article.title)) {
        fields.title = false;
        diagnostics.push('标题发生变化，请在微信中确认。');
      }
      if (fields.digest && clean(read(digest)) !== clean(article.digest)) {
        fields.digest = false;
        diagnostics.push('摘要发生变化，请在微信中确认。');
      }
      if (hosted) {
        verifyCopy(body,prepared,results);
      } else {
        capture(body.innerHTML);
        const expected = prepared.pending.reduce((text,item,index) =>
          results[index].ok ? text.replace(item.marker,'') : text,prepared.text);
        if (scanBody(body).text !== clean(expected) || hostedPictures(body).length !== results.filter(image=>image.ok).length) {
          fields.body = false;
          diagnostics.push('正文或图片发生变化，请对照原稿核对。');
        }
      }
      // Change the cover only after the editor has accepted the article. A
      // rejected cover must not mask a successful body or trigger a second write.
      if (cover && fields.body && fields.title && results.every(row=>row.ok)) {
        try {
          checkTarget();
          if (currentCover() !== target.originalCover) {
            throw new Error('当前封面在填入期间发生了变化，已停止替换封面。');
          }
          const beforeCover=inspect();
          try{
            cover.message = await setCover(article.cover,coverURL,callEditor,checkTarget);
          }catch(err){
            checkTarget();
            ensureUnchanged(beforeCover);
            if(coverURL && canEdit && source?.after!==undefined && fields.digest){
              const {wide,square}=article.cover;
              retryCover={target:beforeCover,html:source.after,url:coverURL,cover:{wide,square},
                token:crypto.randomUUID(),expires:Date.now()+300000,timer:setTimeout(clearRetry,300000)};
              cover.retry=retryCover.token;
            }
            throw err;
          }
          cover.ok = true;
        } catch (error) {
          cover.message = error.message;
          diagnostics.push('正文已填入，封面需要核对。');
        }
      }
    } catch (error) {
      fields.body = false;
      diagnostics.push(error.message);
    } finally {
      for (const doc of docs) {
        doc.removeEventListener('pointerdown', interrupt, true);
        doc.removeEventListener('keydown', interrupt, true);
      }
      importing = false;
    }
    const ok = !diagnostics.length && Object.values(fields).every(Boolean) && results.every(item=>item.ok) &&
      (!cover || cover.ok);
    return {ok,partial:!ok && started,fields,images:results,cover,diagnostics,source,error:ok ? undefined : diagnostics.join(' ')};
  }

  // MV3 limits the size of one message. Stage larger articles by image in
  // the isolated frame, bound to the one-use confirmation. Never stage in DOM.
  async function handle(message, callEditor, signal) {
    try {
      if (signal?.aborted) throw Error('本次操作已取消。');
      if (message?.type === 'PAPERSAIL_PROBE') return await probe(callEditor,signal);
      if (message?.type === 'PAPERSAIL_PICTURES') {
        if (!lastProbe || lastProbe.fingerprint!==message.fingerprint || importing) throw Error('请重新核对目标页。');
        const current=lastProbe;
        current.images ||= new Map();
        for (const image of message.images) current.images.set(image.id,image);
        clearTimeout(current.expiry);
        current.expiry=setTimeout(()=>current.images.clear(),60000);
        return {ok:true};
      }
      if (message?.type === 'PAPERSAIL_IMPORT') {
        if (message.staged && lastProbe && lastProbe.fingerprint===message.fingerprint) {
          const batch=lastProbe.images;
          clearTimeout(lastProbe.expiry);
          lastProbe.images=null;
          message.article.images=message.article.images.map(({id})=>{
            if (!batch?.has(id)) throw Error('未读全原图，请重新核对。');
            return batch.get(id);
          });
        }
        return await importArticle(message, callEditor,signal);
      }
      throw new Error('无法识别导入操作。');
    } catch (error) {
      return { ok: false, partial: false, error: error.message };
    }
  }

  const runtime = globalThis.chrome?.runtime;
  if (typeof runtime?.onMessage?.addListener !== 'function') {
    globalThis.__papersailHandle = handle;
    return;
  }
  runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== runtime.id || !['PAPERSAIL_PROBE', 'PAPERSAIL_IMPORT','PAPERSAIL_PICTURES'].includes(message?.type)) return;
    const bridge = typeof runtime.sendMessage === 'function'
      ? request => runtime.sendMessage({type:'PAPERSAIL_EDITOR',request}) : undefined;
    handle(message,bridge).then(sendResponse);
    return true;
  });
})();
