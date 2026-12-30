// HTML is parsed only in inert template documents. Rebuild instead of trimming a
// live DOM. The portable representation contains local asset IDs, never URLs.
const papersailHtml = (() => {
  const tags = new Set(('section div p h1 h2 h3 h4 h5 h6 blockquote strong b i em br hr span ul ol li '+
    'figure figcaption u s sup sub small mark table thead tbody tr th td img').split(' '));
  const blocked = new Set(('script style svg math link base object iframe frame embed template noscript video '+
    'audio source track canvas form button input textarea select portal applet').split(' '));
  const groups = new Set(['section','div']);
  const aliases = new Set(['main','article','aside','header','footer','address','nav']);
  const editable = {p:'p',h2:'h2',h3:'h3',blockquote:'quote'};
  // Both discovery and sanitization use the same CSS longhands. Chromium expands
  // shorthand declarations before this check.
  const allowedStyle = new Set(('color background-color font-family font-size font-weight font-style '+
    'text-align text-indent text-decoration text-decoration-line text-decoration-color text-decoration-style '+
    'text-decoration-thickness text-transform letter-spacing line-height white-space word-break overflow-wrap '+
    'vertical-align box-sizing display width max-width height border-spacing border-collapse table-layout').split(' '));
  for (const side of ['top','right','bottom','left']) {
    allowedStyle.add('margin-'+side);
    allowedStyle.add('padding-'+side);
  }
  for (const side of ['','top-','right-','bottom-','left-']) {
    for (const prop of ['width','style','color']) allowedStyle.add('border-'+side+prop);
  }
  for (const y of ['top','bottom']) {
    for (const x of ['left','right']) allowedStyle.add('border-'+y+'-'+x+'-radius');
  }
  const displays = new Set('block inline inline-block table table-row table-cell list-item'.split(' '));
  const maxNodes=30000,maxDepth=96;
  function describe() {
    return {
      tags:[...tags].join(' '),convertedToSection:[...aliases],blockedTags:[...blocked],
      styles:'行内 CSS 按浏览器展开后的属性过滤，可用 margin、padding、border 等简写。',
      properties:[...allowedStyle],display:[...displays],maxNodes,maxDepth,
      avoid:'移除脚本、SVG、事件属性、类、外部样式表、定位、动画、负外边距和 CSS 资源引用。外链仅保留文字和图片，远程图片不加载。',
      attributes:'img 支持 src / data-src 与 alt，td / th 支持 1–99 的 colspan / rowspan。'
    };
  }
  const safeAssetKey = /^[a-zA-Z0-9_-]{1,80}$/;
  const filename = value => {
    const short=value.split(/[?#]/,1)[0];
    try { return decodeURIComponent(short).replaceAll('\\','/').split('/').pop(); }
    catch { return short.split('/').pop(); }
  };

  function copyStyle(node, out, warn) {
    // Browsers expose longhands through CSSStyleDeclaration, including safe
    // background-color from a background shorthand. Discard active functions.
    const source=node.style;
    for (const name of source) {
      const value=source.getPropertyValue(name);
      if (name.startsWith('background-') && name!=='background-color' &&
          (name!=='background-image'||value==='none')) continue;
      // The border shorthand also sets all of the unused border-image defaults.
      if (name.startsWith('border-image-') && (name!=='border-image-source'||value==='none')) continue;
      if (!allowedStyle.has(name) || /[\\{}<>;@]|(?:url|expression|var|attr|image-set|paint)\s*\(/i.test(value) ||
          (name==='display' && !displays.has(value)) ||
          (name.startsWith('margin-') && /^-|calc\(/.test(value))) {
        warn('不支持的样式已移除');
        continue;
      }
      out.style.setProperty(name,value);
    }
    if (node.localName==='img') {
      if (!out.style.width) out.style.width='100%';
      out.style.maxWidth='100%';
      out.style.height='auto';
      if (!out.style.display) out.style.display='block';
    }
    if (/^h[1-6]$/.test(out.localName) && !out.style.display) out.style.display='block';
  }

  function rebuild(html, mapImage, warn=()=>{}) {
    if (typeof html!=='string') throw Error('请提供 HTML 正文。');
    const source=document.createElement('template');
    source.innerHTML=html;
    const raw=source.content;
    const doc=raw.ownerDocument;
    const tree=doc.createElement('div');
    const metadata={title:'',digest:''};
    let count=0;
    function copy(node,depth) {
      if (++count>maxNodes || depth>maxDepth) throw Error('正文结构过于复杂，请按章节导入。');
      if (node.nodeType===Node.TEXT_NODE) return doc.createTextNode(node.data);
      if (node.nodeType!==Node.ELEMENT_NODE) return null;
      let tag=node.localName;
      if (node.namespaceURI!=='http://www.w3.org/1999/xhtml' || blocked.has(tag)) {
        warn(tag==='style'?'样式表已移除，请使用行内样式':'脚本、嵌入内容或外部资源已移除');
        return null;
      }
      if (tag==='title') {
        metadata.title ||= node.textContent.trim();
        return null;
      }
      if (tag==='meta') {
        if (node.getAttribute('name')?.toLowerCase()==='description') metadata.digest ||= node.getAttribute('content')?.trim()||'';
        return null;
      }
      if (node.hasAttribute('hidden') || node.style?.display==='none') return null;
      if (node.hasAttribute('class')) warn('样式类已移除，请检查字体和间距');
      if ([...node.attributes].some(a=>a.name.startsWith('on') || ['srcset','formaction'].includes(a.name))) {
        warn('事件或其他资源属性已移除');
      }
      if (aliases.has(tag)) tag='section';
      if (!tags.has(tag)) {
        warn(tag==='a'?'链接仅保留文字和图片':'部分标签已转换为普通文字');
        tag='span';
      }
      const out=doc.createElement(tag);
      copyStyle(node,out,warn);
      if (tag==='img') {
        const ref=node.getAttribute('src')||node.getAttribute('data-src')||'';
        const id=mapImage(ref.trim(),node.alt,out);
        if (!id) return doc.createTextNode('【配图：'+(node.alt.trim().slice(0,70)||'待补原图')+'】');
        out.setAttribute('src','asset:'+id);
        out.setAttribute('alt',node.alt);
        return out;
      }
      if (tag==='td'||tag==='th') {
        for (const attr of ['colspan','rowspan']) {
          const value=node.getAttribute(attr);
          if (/^[1-9]\d?$/.test(value)) out.setAttribute(attr,value);
        }
      }
      for (const child of node.childNodes) {
        const part=copy(child,depth+1);
        if (part) out.append(part);
      }
      return out;
    }
    for (const node of raw.childNodes) {
      const part=copy(node,1);
      if (part) tree.append(part);
    }
    return {tree,...metadata};
  }

  function assetResolver(inputs,warnings,missing,reuse) {
    const assets={};
    const ids=new Map();
    const byName=new Map();
    const register=(name,key)=>{
      if (name) byName.set(name,byName.has(name)&&byName.get(name)!==key?null:key);
    };
    for (const [key,value] of Object.entries(inputs)) {
      register(key,key);
      register(value?.name,key);
      register(value?.name?.replace(/\.[^.]+$/,''),key);
    }
    function resolve(src,alt) {
      let record,key;
      if (/^data:/i.test(src)) {
        if (!imageURL.test(src)) throw Error('仅支持 JPG、PNG、WebP 或 GIF 内嵌图片。');
        key=src;
        const ext=src.split(';',1)[0].slice(11);
        record={name:'内嵌图片-'+(ids.size+1)+'.'+ext,dataUrl:src};
      } else {
        const declared=src.startsWith('asset:');
        const external=!declared && /^(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(src);
        const ref=declared?src.slice(6):src;
        const name=filename(ref);
        if (!external && ref) key=Object.hasOwn(inputs,ref)?ref:byName.get(name);
        if (!key) {
          missing.add(((external?'外部图片 · ':'')+(name||alt||'待补原图')).slice(0,96));
          warnings.add(external?'不加载外部图片，请改用本地原图':'有图片未匹配，请选择对应的本地原图');
          return;
        }
        record=inputs[key];
      }
      if (ids.has(key)) return ids.get(key);
      if (typeof record?.name!=='string'||typeof record.dataUrl!=='string'||!imageURL.test(record.dataUrl)) {
        throw Error('图片格式无效，请选择 JPG、PNG、WebP 或 GIF 原图。');
      }
      const id=reuse?.has(key)&&safeAssetKey.test(key)&&!Object.hasOwn(Object.prototype,key)?key:uid();
      ids.set(key,id);
      assets[id]=record;
      return id;
    }
    return {assets,resolve};
  }

  function parse(html,inputs={},options={}) {
    const warnings=new Set(),missing=new Set();
    const {assets,resolve}=assetResolver(inputs,warnings,missing,options.reuse);
    const {tree,digest,...meta}=rebuild(html,resolve,msg=>warnings.add(msg));
    let title=meta.title;
    const first=tree.querySelector('h1');
    if (!options.whole && first && first.nextElementSibling && !first.querySelector('img') &&
        first.parentElement.firstElementChild===first && !first.previousSibling?.textContent.trim() &&
        (title===first.textContent.trim() || (!title && first.parentElement===tree))) {
      title=first.textContent.trim();
      first.remove();
    }
    const blocks=[];
    const meaningful=node=>node.textContent.trim() || node.querySelector?.('img,hr');
    const rich=node=>{
      const pictures=[...node.querySelectorAll('img')].map(img=>img.getAttribute('src').slice(6));
      if (node.localName==='img') pictures.push(node.getAttribute('src').slice(6));
      blocks.push({...block('html',node.textContent.trim()),html:node===tree?tree.innerHTML:node.outerHTML,pictures});
    };
    function collect(node) {
      if (node.nodeType===Node.TEXT_NODE) {
        if (node.data.trim()) blocks.push(block('p',node.data.trim()));
        return;
      }
      const tag=node.localName;
      if (tag==='img' && node.style.length===4 && node.style.width==='100%' && node.style.display==='block') {
        blocks.push(block('image','',node.getAttribute('src').slice(6)));
      } else if (groups.has(tag) && !node.style.length &&
          [...node.children].every(child=>child.matches('section,div,p,h2,h3,blockquote,img,table,ul,ol,figure,hr')) &&
          ![...node.childNodes].some(child=>child.nodeType===Node.TEXT_NODE && child.data.trim())) {
        for (const child of node.childNodes) collect(child);
      } else if (Object.hasOwn(editable,tag) &&
          (!node.style.length || (/^h[23]$/.test(tag) && node.style.length===1 && node.style.display==='block')) &&
          [...node.querySelectorAll('*')].every(el=>!el.style.length && el.matches('strong,b,em,i,br'))) {
        if (meaningful(node)) blocks.push(block(editable[tag],textFromEditor(node).trim()));
      } else if (tag==='img'||tag==='hr'||meaningful(node)) rich(node);
    }
    if (!meaningful(tree)) throw Error('未找到可导入的正文或图片。');
    if (options.whole) rich(tree);
    else for (const child of tree.childNodes) collect(child);
    if (!blocks.length) throw Error('请粘贴含正文的 HTML。');
    return {title,digest,blocks,assets,warnings:[...warnings],missing:[...missing]};
  }

  function verify(b,a) {
    if (b.asset || !Array.isArray(b.pictures)) throw Error('HTML 版式数据无效。');
    const pictures=[];
    const {tree}=rebuild(b.html,ref=>{
      const id=ref.startsWith('asset:')?ref.slice(6):'';
      if (!safeAssetKey.test(id)||!Object.hasOwn(a.assets,id)) throw Error('HTML 区块缺少原图。');
      pictures.push(id);
      return id;
    });
    if (b.pictures.length!==pictures.length || pictures.some((id,i)=>id!==b.pictures[i])) throw Error('HTML 区块配图顺序不符。');
    return tree;
  }

  // The WeChat editor can drop text nodes made up solely of ideographic
  // spaces between styled words. Use the parent's em on an unstyled wrapper:
  // the gap must not inherit the next word's highlight, underline or font size.
  const inlineTags='strong,b,em,i,span,u,s,mark,small,sup,sub';
  function isWord(node) {
    return node?.nodeType===Node.ELEMENT_NODE && node.matches(inlineTags) &&
      (!node.style.display || node.style.display==='inline') &&
      !node.querySelector('img,br') && !!node.textContent.trim();
  }
  function protectInlineGaps(root) {
    for (const word of root.querySelectorAll(inlineTags)) {
      const gap=word.previousSibling;
      if (gap?.nodeType!==Node.TEXT_NODE || !/^\u3000+$/.test(gap.data) ||
          !isWord(gap.previousSibling) || !isWord(word)) continue;
      const wrap=word.ownerDocument.createElement('span');
      wrap.style.paddingLeft=gap.data.length+'em';
      gap.replaceWith(wrap);
      wrap.append(word);
    }
  }

  // For native, escaped Markdown spans only. Imported HTML uses the
  // already-verified inert tree below and never bypasses sanitization.
  function transferInline(html) {
    if (!/>\u3000+</.test(html)) return html;
    const source=document.createElement('template');
    source.innerHTML=html;
    protectInlineGaps(source.content);
    return source.innerHTML;
  }

  function render(a,b,mode) {
    const tree=verify(b,a);
    if (mode==='transfer') protectInlineGaps(tree);
    [...tree.querySelectorAll('img')].forEach((img,index)=>{
      const asset=a.assets[b.pictures[index]];
      if (!img.alt) img.alt=asset.name;
      if (mode==='transfer') {
        img.removeAttribute('src');
        img.dataset.papersailId=slot(b,index);
      } else {
        if (typeof asset.dataUrl!=='string'||!imageURL.test(asset.dataUrl)) throw Error('HTML 配图无效。');
        img.setAttribute('src',asset.dataUrl);
      }
    });
    const html='<section style="display:block;max-width:100%;overflow-wrap:anywhere;">'+tree.innerHTML+'</section>';
    if (mode==='edit' && typeof papersailLayouts!=='undefined' && papersailLayouts.source(b)) {
      const name=papersailLayouts.find(b.layout.preset).name;
      return '<div class="layout-card" data-layout-edit><button class="flat">'+icon('Pencil')+'编辑'+escapeHTML(name)+'</button>'+html+'</div>';
    }
    return mode==='edit'?'<div class="html-card"><button class="outline" data-html-edit>'+icon('FileCode2')+'修改 HTML</button>'+html+'</div>':html;
  }
  const slot=(b,n)=>'html.'+b.id+'.'+n;
  return {parse,verify,render,slot,transferInline,describe};
})();
function parsePaperSailHtml(html,assets={},options={}) {
  return papersailHtml.parse(html,assets,options);
}

// Decorate mounted cards only. Neither the model nor any HTML export gets
// editable wrappers. The detached, verified tree retains the original asset IDs.
function bindCardText(article) {
  const bindings=new WeakMap();
  let active;
  function texts(root) {
    const found=[];
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.data.trim()) found.push(walker.currentNode);
    return found;
  }
  function mount(block) {
    if (block.parentElement!==article || !block.matches?.('.block[data-id]')) return;
    const card=block.querySelector(':scope > .html-card > section');
    if (!card || card.querySelector('[data-card-text]')) return;
    const item=draft.blocks.find(b=>b.id===block.dataset.id && b.type==='html');
    if (!item) return;
    const tree=papersailHtml.verify(item,draft);
    const source=texts(tree), visible=texts(card);
    // A malformed table can be rearranged by the browser. Never guess a match.
    if (source.length!==visible.length || visible.some((n,i)=>n.data!==source[i].data)) return;
    const model={item,tree,html:item.html};
    visible.forEach((n,i)=>{
      const field=document.createElement('span');
      field.dataset.cardText=String(i);
      field.contentEditable='plaintext-only';
      field.spellcheck=false;
      field.textContent=n.data;
      bindings.set(field,{model,node:source[i]});
      n.replaceWith(field);
    });
  }
  // ProseMirror replaces entire card node views on redraw, undo or draft switch.
  new MutationObserver(changes=>{
    if (active && !active.field.isConnected) active=null;
    for (const change of changes) for (const child of change.addedNodes) mount(child);
  }).observe(article,{childList:true});
  function begin(field) {
    const binding=bindings.get(field);
    if (!binding) return;
    const {model,node}=binding;
    if (!draft.blocks.includes(model.item) || model.item.html!==model.html) return;
    active={field,model,node,original:node.data};
  }
  function write(field,value) {
    if (active?.field!==field) return;
    const {model,node}=active, {item,tree}=model;
    if (node.data===value || !draft.blocks.includes(item) || item.html!==model.html) return;
    if (!active.step) {
      // One focus session is one undo step, including long IME compositions.
      active.history={past:past.slice(),future};
      checkpoint();
      active.step=past.at(-1);
    }
    node.data=value;
    model.html=item.html=tree.innerHTML;
    delete item.layout;
    item.text=tree.textContent.trim();
    changed();
  }
  article.addEventListener('focusin',event=>begin(event.target));
  article.addEventListener('focusout',event=>{
    if (active?.field===event.target) active=null;
  });
  // Card text is a nested editing host. Its preedit doesn't belong to the
  // outer ProseMirror view or the card's focus-wide undo step.
  article.addEventListener('compositionstart',event=>{
    if (active?.field===event.target) active.composing=true;
  });
  article.addEventListener('compositionend',event=>{
    if (active?.field!==event.target || !active.composing) return;
    active.composing=false;
    if (event.data==='') event.target.textContent=active.node.data;
    else write(event.target,event.target.textContent);
  });
  article.addEventListener('input',event=>{
    if (active?.field===event.target && !active.composing && !event.isComposing)
      write(event.target,event.target.textContent);
  });
  article.addEventListener('keydown',event=>{
    const field=event.target;
    if (active?.field!==field || event.isComposing || event.keyCode===229) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase()==='a') {
      event.preventDefault();
      event.stopPropagation();
      window.getSelection().selectAllChildren(field);
      return;
    }
    if (!['Enter','Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key==='Escape' && active.step) {
      field.textContent=active.original;
      write(field,active.original);
      if (past.at(-1)===active.step) {
        past=active.history.past;
        future=active.history.future;
        updateMeta();
      }
    }
    field.blur();
  });
  article.addEventListener('beforeinput',event=>{
    if (!bindings.has(event.target) || event.isComposing) return;
    if (['insertLineBreak','insertParagraph'].includes(event.inputType)) {
      event.preventDefault();
      event.target.blur();
    }
    if (['historyUndo','historyRedo'].includes(event.inputType)) {
      event.preventDefault();
      $(event.inputType==='historyUndo'?'undo':'redo').click();
    }
  });
  article.addEventListener('paste',event=>{
    if (!bindings.has(event.target)) return;
    event.preventDefault();
    const text=event.clipboardData?.getData('text/plain');
    if (text) document.execCommand('insertText',false,text.replace(/\r\n?|\n/g,' '));
  });
  article.addEventListener('drop',event=>{
    if (bindings.has(event.target)) event.preventDefault();
  });
}
if (typeof document!=='undefined' && document.getElementById('article')) bindCardText(document.getElementById('article'));

function openHtmlImport(existing) {
  const fromShelf=shelf.visible();
  if (!draft && !fromShelf) return;
  const editing=existing?.type==='html';
  const startDraft=draft?.id, anchor=editing?existing.id:selected;
  const sources=Object.create(null);
  const reused=new Set();
  if (editing) for (const key of existing.pictures) {
    sources[key]=draft.assets[key];
    reused.add(key);
  }
  const panel=document.createElement('dialog');
  panel.id='htmlDialog';
  panel.setAttribute('aria-label',editing?'修改 HTML 版式':'导入 HTML');
  panel.innerHTML=`
    <div class="dialog-head"><h2>${editing?'修改 HTML 版式':'导入 HTML'}</h2>
      <button class="flat" id="hiClose" aria-label="关闭">${icon('X')}</button></div>
    <div class="hi-columns">
      <section class="hi-form">
        <div class="hi-tools">
          <button class="outline" id="hiFile">${icon('FolderOpen')}打开 HTML</button>
          <button class="outline" id="hiAdd">${icon('ImagePlus')}添加原图</button>
          <span id="hiCount"></span>
        </div>
        <input id="hiPage" type="file" hidden accept=".html,.htm,text/html">
        <input id="hiPhotos" type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" multiple>
        <div class="hi-tools"><b>HTML 源码</b>
          <button class="flat" id="hiExample" ${editing?'hidden':''}>试用示例</button>
        </div>
        <textarea spellcheck="false" id="hiSource" aria-label="HTML 源码" placeholder="在此粘贴 HTML，或打开本地文件。"></textarea>
        <p class="hint">建议使用行内样式。图片按文件名匹配，如 &lt;img src="配图/嘉宾.jpg"&gt;。不加载外部资源。</p>
        <div id="hiStatus" aria-live="polite"></div>
      </section>
      <section class="hi-stage">
        <div class="hi-tools"><b>手机预览</b><span id="hiHint"></span></div>
        <div id="hiPageView"><div id="hiEmpty">导入后可在这里直接修改文字</div><div id="hiPreview"></div></div>
      </section>
    </div>
    <footer>
      ${editing?'<span>仅替换当前区块，可在工作台撤销</span>':'<label><input type="checkbox" id="hiWhole"> 保留为一个版式区块</label>'}
      <div class="push"></div>

      <button id="hiApply" class="primary">${editing?'更新区块':fromShelf?'新建推文':'插入当前稿'}</button>
    </footer>`;
  document.body.append(panel);
  const source=$('hiSource'),preview=$('hiPreview'),status=$('hiStatus');
  const example='<title>午间分享</title>\n<section style="padding:20px;background-color:#eef5f4;border-left:4px solid #187968;">\n  <p style="font-size:12px;letter-spacing:2px;color:#187968;margin:0 0 12px;">手记 · 午间分享</p>\n  <p style="font-size:21px;line-height:1.5;font-weight:650;margin:0;color:#194451;">输入讲座主题</p>\n</section>\n<p>在预览区点击文字，直接修改导语。</p>\n<h2>活动安排</h2>\n<p>请补充时间、地点与报名方式。</p>';
  let parsed, timer, loading=false;
  function enabled() {
    const blocked=loading || !parsed || Boolean(parsed.missing.length);
    $('hiApply').disabled=blocked;

    $('hiCount').textContent=loading?'正在读取…':parsed?articleAssets(parsed).length+' 张图':'';
  }
  function serialize() {
    // Visual text edits are written back to the same model as source edits.
    // Only the cleaned markup and local IDs go back to the source field.
    Object.assign(sources,parsed.assets);
    for (const key of Object.keys(parsed.assets)) reused.add(key);
    const head=(parsed.title?'<title>'+e(parsed.title)+'</title>\n':'')+
      (parsed.digest?'<meta name="description" content="'+e(parsed.digest)+'">\n':'');
    source.value=head+parsed.blocks.map(b=>{
      if (b.type==='html') return b.html;
      if (b.type==='image') return '<img src="asset:'+b.asset+'">';
      const tag=b.type==='quote'?'blockquote':b.type;
      return '<'+tag+'>'+inline(b.text)+'</'+tag+'>';
    }).join('\n');
  }
  function texts(el) {
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const result=[];
    while (walker.nextNode()) if (walker.currentNode.data.trim()) result.push(walker.currentNode);
    return result;
  }
  function bindVisual(root,b) {
    if (b.type==='image') return;
    const tree=b.type==='html'?papersailHtml.verify(b,parsed):null;
    const nodes=tree?texts(tree):[];
    const actual=texts(root);
    if (tree && nodes.length!==actual.length) return;
    actual.forEach((node,i)=>{
      const field=document.createElement('span');
      field.contentEditable='plaintext-only';
      field.className='hi-text';
      field.textContent=node.data;
      node.replaceWith(field);
      field.onkeydown=ev=>{if (ev.key==='Enter' && !ev.isComposing) ev.preventDefault();};
      field.onpaste=ev=>{
        ev.preventDefault();
        document.execCommand('insertText',false,ev.clipboardData.getData('text/plain').replace(/\r?\n/g,' '));
      };
      field.oninput=()=>{
        if (tree) {
          nodes[i].data=field.textContent;
          b.html=tree.innerHTML;
          b.text=tree.textContent.trim();
        } else b.text=textFromEditor(root);
        serialize();
      };
    });
  }
  function refresh() {
    clearTimeout(timer);
    preview.inert=false;
    parsed=null;
    preview.replaceChildren();
    $('hiHint').textContent='';
    status.textContent='';
    try {
      if (!source.value.trim()) return;
      parsed=parsePaperSailHtml(source.value,sources,{whole:editing||$('hiWhole').checked,reuse:reused});
      const doc={...parsed,style:editing?draft.style:{...defaults}};
      if (!editing && parsed.title) {
        const headline=document.createElement('div');
        headline.className='reader-title hi-text';
        headline.textContent=parsed.title;
        headline.contentEditable=parsed.missing.length?'false':'plaintext-only';
        headline.onkeydown=ev=>{if (ev.key==='Enter' && !ev.isComposing) ev.preventDefault();};
        headline.oninput=()=>{parsed.title=headline.innerText.replace(/\s*\n\s*/g,' ');serialize();};
        preview.append(headline);
      }
      for (const b of parsed.blocks) {
        const group=document.createElement('div');
        group.innerHTML=articleBlock(doc,b,'read');
        if (!parsed.missing.length) bindVisual(group,b);
        preview.append(group);
      }
      const issues=parsed.warnings.slice();
      if (parsed.missing.length) issues.push('待匹配 · '+parsed.missing.join('、'));
      if (issues.length) status.textContent=issues.join('。');
      else status.textContent='将导入 '+parsed.blocks.length+' 个区块。'+(editing?'':'插入当前稿时保留原题与摘要。');
      status.className=issues.length?'warning':'';
      $('hiHint').textContent=parsed.missing.length?'请先补全图片':'点击文字可修改';
    } catch (err) {
      parsed=null;
      status.className='warning';
      status.textContent=err.message;
    } finally {
      $('hiEmpty').hidden=Boolean(parsed);
      enabled();
    }
  }
  async function load(files,htmlOnly) {
    if (!files.length) return;
    loading=true;
    enabled();
    try {
      if (htmlOnly) {
        source.value=await files[0].text();
        if (!panel.open) return;
        $('hiPageView').scrollTop=0;
      } else {
        const pictures=await Promise.all(files.map(readImage));
        for (const pic of pictures) sources[pic.name]=pic;
      }
      if (panel.open) refresh();
    } catch (err) {
      status.className='warning';
      status.textContent=err.message;
    } finally {
      loading=false;
      if (panel.open) enabled();
    }
  }
  function apply(fresh) {
    if (!parsed||loading||parsed.missing.length) return;
    if (draft?.id!==startDraft || (editing && !draft.blocks.includes(existing))) {
      status.textContent='当前稿件已变化，请重新打开区块核对。';
      return;
    }
    const {title,digest,assets,blocks}=parsed;
    panel.close();
    if (fresh) return openDraft(createDraft({title,digest,assets,blocks}));
    mutate(()=>{
      Object.assign(draft.assets,assets);
      if (draft.blocks.some(b=>b.id===anchor)) selected=anchor;
      if (editing) draft.blocks[position()]={...blocks[0],id:anchor};
      else placeBlocks(blocks);
    });
    jump(selected);
  }
  for (const [pick,target] of [['hiFile','hiPage'],['hiAdd','hiPhotos']]) {
    const input=$(target);
    on(pick,()=>{input.value='';input.click();});
    input.onchange=()=>load([...input.files],target==='hiPage');
  }
  source.oninput=()=>{
    parsed=null;
    preview.inert=true;
    enabled();
    clearTimeout(timer);
    timer=setTimeout(refresh,160);
  };
  preview.ondrop=ev=>ev.preventDefault();
  on('hiClose',()=>panel.close());
  on('hiApply',()=>apply(fromShelf));
  if (!editing) {
    $('hiWhole').onchange=refresh;

    on('hiExample',()=>{source.value=example;refresh();});
  } else source.value=existing.html;
  panel.onclose=()=>{clearTimeout(timer);panel.remove();};
  refresh();
  panel.showModal();
  source.focus();
}
