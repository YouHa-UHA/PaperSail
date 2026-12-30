// The editor and the desktop client use the same offline report. Only normalized,
// redacted text crosses the boundary from the inert parser to the UI and storage.
(() => {
  'use strict';
  const labels=['导入前','写入后'];
  const metrics={
    svg:'SVG 画布',image:'SVG 图片 image',img:'普通图片标签 img',images:'有图源的 img',
    animate:'动画 animate',transform:'变换动画 animateTransform',set:'属性切换 set',
    width:'宽度动画',opacity:'淡入淡出动画',pointerAnimations:'点击切换动画 pointer-events',
    pointerEvents:'点击属性 pointer-events',pointerStyles:'点击样式 pointer-events',
    ids:'元素 ID',missingIds:'失联的引用目标',scroll:'横向滑动容器',snap:'滚动吸附 scroll-snap',
    snapItems:'吸附位置 scroll-snap-align',
    wideSpaces:'全角空格',hardSpaces:'不换行空格',inlineSpaces:'行内普通空格',inlinePads:'文字间隔（左内边距）',
    styles:'行内样式',indent:'首行缩进 text-indent',lineHeight:'行高 line-height',
    fontSize:'字号 font-size',color:'文字颜色',paragraphs:'正文段落 p',text:'正文字符（不含 SVG 和空白）'
  };
  const spacingKeys=['wideSpaces','hardSpaces','inlineSpaces','inlinePads'];
  const boundaries=new Set(('p div section blockquote article header footer h1 h2 h3 h4 h5 h6 br hr img svg '+
    'li ol ul td th tr table figure figcaption main pre').split(' '));
  const allowed=new Set(('id class style title alt role label data-role data-ratio data-w data-h data-papersail-effect '+
    'src href xlink:href data-src width height viewbox preserveaspectratio x y x1 y1 x2 y2 cx cy r rx ry '+
    'points path d transform fill fill-opacity opacity stroke stroke-width stroke-opacity mask clip-path filter '+
    'pointer-events visibility display overflow font-size color attributename attributetype type values begin end dur '+
    'calcmode from to by repeatcount repeatdur restart keytimes keysplines keypoints additive accumulate '+
    'align rowspan colspan valign').split(' '));
  const urls=new Set(['href','xlink:href','src','data-src']);
  const skip=new Set('script style noscript template link meta base iframe frame object embed input button select textarea option'.split(' '));
  const voids=new Set('br hr img wbr source track col area param'.split(' '));
  const encode=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

  // Non-secret, short markers let us compare image paths without persisting a URL.
  function fingerprint(value) {
    let hash=2166136261;
    for (let i=0;i<value.length;i++) hash=Math.imul(hash ^ value.charCodeAt(i),16777619);
    return (hash>>>0).toString(16).padStart(8,'0');
  }
  function resource(raw) {
    const value=raw.trim();
    if (!value || /^#[\w.:-]+$/.test(value)) return value;
    if (/^data:/i.test(value)) return '[内嵌图片·'+fingerprint(value)+']';
    if (/^(blob:|javascript:|file:)/i.test(value)) return '[本地或隐藏地址]';
    const path=value.split(/[?#]/,1)[0].replace(/^(https?:)?\/\/[^/]*@/i,'//');
    const kind=/^(https?:)?\/\/(mmbiz\.qpic\.cn|mmbiz\.qlogo\.cn)\//i.test(path)?'微信资源':'资源';
    return '['+kind+'·'+fingerprint(path)+']';
  }
  function redact(value) {
    return value
      .replace(/data:[^,\s"']*,[^\s"'<>)]*/gi,'[内嵌数据]')
      .replace(/url\(\s*(['"]?)([^)]*?)\1\s*\)/gi,(_,q,url)=>'url('+resource(url)+')')
      .replace(/(?:https?:)?\/\/[^\s"'<>)]*/gi,'[地址]')
      .replace(/\?[^\s"'<>]*=[^\s"'<>]*/g,'[参数]')
      .replace(/(?:access[_-]?token|token|pass[_-]?ticket|ticket|cookie|authorization|password|secret|session(?:id)?|uin|skey|wxuin|wxsid|authkey|key|signature|openid|appid|__biz)\s*['"]?\s*[:=]\s*['"]?[^,;<>\r\n]*/gi,'[已隐藏]')
      .replace(/[A-Za-z0-9+/]{256,}={0,2}/g,'[长数据]');
  }
  const clean=value=>redact(String(value??'')).trim().replace(/\s+/g,' ');
  const normalize=value=>value.normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g,'');

  function analyze(html) {
    if (typeof html!=='string') throw Error('未读取到正文源码，请重新核对图文。');
    // Unlike a live document, template content cannot run scripts, load images
    // or upgrade custom elements. No parsed node is ever inserted into the page.
    const template=document.createElement('template');
    template.innerHTML=html;
    const lines=[], ids=[], references=[], text=[];
    const counts=Object.fromEntries(Object.keys(metrics).map(k=>[k,0]));
    const values={}, sources={img:[],image:[]};
    function count(key,value) {
      counts[key]++;
      if (value!==undefined) (values[key]??=[]).push(fingerprint(value));
    }
    // Capture spacing before clean() trims each text node. Compare positions
    // across inline wrappers instead of comparing the number of wrapper nodes.
    // Only redacted values enter the source view. Body matching stays unchanged.
    let offset=0,hasText=false,pendingSpace=false;
    function endRun() { hasText=false;pendingSpace=false; }
    function spacedLine(raw) {
      if (/[\r\n]/.test(raw) && !raw.trim()) return '';
      let source='';
      for (const token of raw.matchAll(/[\u3000\u00a0]|[ \t\r\n\f]+|[^ \t\r\n\f\u3000\u00a0]+/gu)) {
        const value=token[0];
        if (/^[ \t\r\n\f]/.test(value)) {
          // Ignore indented markup and collapse repeated ordinary spaces.
          if (hasText && !/[\r\n]/.test(value)) pendingSpace=true;
          continue;
        }
        if (pendingSpace) {
          count('inlineSpaces',String(offset));
          source+=source?' ':'&#32;';
          pendingSpace=false;
        }
        if (value==='\u3000' || value==='\u00a0') {
          const wide=value==='\u3000';
          count(wide?'wideSpaces':'hardSpaces',String(offset));
          source+=wide?'&#x3000;':'&nbsp;';
        } else {
          source+=encode(value);
          offset+=normalize(value).length;
        }
        hasText=true;
      }
      return source;
    }
    function visit(node,insideSVG) {
      if (node.nodeType===Node.TEXT_NODE) {
        const raw=redact(node.data);
        const value=raw.trim().replace(/\s+/g,' ');
        const line=insideSVG?encode(value):spacedLine(raw);
        if (line) lines.push(line);
        if (value && !insideSVG) text.push(value);
        return;
      }
      if (node.nodeType!==Node.ELEMENT_NODE) return;
      const tag=node.localName.toLowerCase();
      if (skip.has(tag)) return;
      const boundary=!insideSVG && (boundaries.has(tag) || node.style?.display==='block');
      if (boundary) endRun();
      const attrs=Object.create(null);
      let line='<'+node.localName;
      for (const attr of node.attributes) {
        const key=attr.name.toLowerCase();
        if (!allowed.has(key)) continue;
        const value=urls.has(key)?resource(attr.value):clean(attr.value);
        attrs[key]=value;
        line+=' '+attr.name+'="'+encode(value)+'"';
      }
      lines.push(line+'>');
      if (attrs.id) ids.push(attrs.id);
      if (tag==='svg') count('svg',line);
      if (tag==='p') count('paragraphs');
      if (tag==='img' || tag==='image') {
        const source=attrs['data-src'] || attrs.src || attrs.href || attrs['xlink:href'] || '';
        count(tag,source);
        if (source) {
          sources[tag].push(source);
          if (tag==='img') count('images',source);
        }
      }
      if (tag==='animate') count('animate',line);
      if (tag==='animatetransform') count('transform',line);
      if (tag==='set') count('set',line);
      if (/^(animate|animatetransform|animatemotion|set)$/.test(tag)) {
        const key=attrs.attributename?.toLowerCase();
        if (key==='width') count('width',line);
        if (key==='opacity') count('opacity',line);
        if (key==='pointer-events') count('pointerAnimations',line);
        for (const action of [attrs.begin,attrs.end]) {
          for (const part of (action||'').split(';')) {
            const match=/^\s*([^\s;]+)\.([a-z][\w-]*)/i.exec(part);
            if (match) references.push({id:match[1],event:match[2],line:lines.length});
          }
        }
      }
      for (const attr of ['href','xlink:href','fill','stroke','mask','clip-path','filter','style']) {
        if (!attrs[attr]) continue;
        if ((attr==='href' || attr==='xlink:href') && attrs[attr].startsWith('#')) {
          references.push({id:attrs[attr].slice(1),event:attr,line:lines.length});
        }
        for (const match of attrs[attr].matchAll(/url\(#([^)]+)\)/g)) {
          references.push({id:match[1],event:attr,line:lines.length});
        }
      }
      if (attrs['pointer-events']) count('pointerEvents',attrs['pointer-events']);
      if (attrs.style) {
        count('styles',attrs.style);
        const style=node.style;
        const prop=name=>clean(style?.getPropertyValue(name));
        for (const [metric,name] of [['pointerStyles','pointer-events'],['indent','text-indent'],
          ['lineHeight','line-height'],['fontSize','font-size'],['color','color']]) {
          const value=prop(name);
          if (value) count(metric,value);
        }
        const pad=prop('padding-left');
        if (!insideSVG && tag==='span' && parseFloat(pad)>0) count('inlinePads',offset+'|'+pad);
        const overflow=prop('overflow-x');
        if (/^(auto|scroll|overlay)$/.test(overflow)) count('scroll',overflow);
        const snap=prop('scroll-snap-type');
        if (snap && snap!=='none') count('snap',snap);
        const position=prop('scroll-snap-align');
        if (position && position!=='none') count('snapItems',position);
      }
      for (const child of node.childNodes) visit(child,insideSVG || tag==='svg');
      if (boundary) endRun();
      if (!voids.has(tag)) lines.push('</'+node.localName+'>');
    }
    for (const child of template.content.childNodes) visit(child,false);
    const known=new Set(ids);
    const missingIds=[...new Set(references.map(ref=>ref.id).filter(id=>!known.has(id)))];
    const body=normalize(text.join(''));
    counts.ids=ids.length;
    counts.missingIds=missingIds.length;
    counts.text=Array.from(body).length;
    const signatures={ids:fingerprint(ids.join('\n')),text:fingerprint(body),missingIds:fingerprint(missingIds.join('\n'))};
    for (const [key,items] of Object.entries(values)) signatures[key]=fingerprint(items.join('\n'));
    return {html:lines.join('\n'),at:Date.now(),counts,ids,missingIds,references,sources,signatures,text:body};
  }

  let connection;
  function database() {
    if (!connection) connection=new Promise((resolve,reject)=>{
      const request=indexedDB.open('papersail-lab',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('reports');
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>{connection=undefined;db.close();};
        db.onclose=()=>{connection=undefined;};
        resolve(db);
      };
      request.onerror=()=>{connection=undefined;reject(request.error);};
    });
    return connection;
  }
  async function access(id,change) {
    if (!id) throw Error('未找到本地稿件，请先保存稿件。');
    const key=[String(id),0]; // Preserve the existing key for WeChat reports.
    const db=await database().catch(()=>{ throw Error('无法打开本机诊断库。'); });
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('reports',change?'readwrite':'readonly');
      const store=tx.objectStore('reports');
      const read=store.get(key);
      let result;
      read.onsuccess=()=>{
        result=read.result??null;
        if (!change) return;
        try {
          result=change(result);
          if (result) store.put(result,key);
          else store.delete(key);
        } catch (err) {
          reject(err);
          tx.abort();
        }
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(Error('诊断记录读写失败，请检查本机存储空间。'));
    });
  }
  async function latest(id) {
    return access(id);
  }
  async function record({id,title,account,before,after}) {
    const start=analyze(before), written=analyze(after);
    return access(id,()=>({
      id,title:clean(title),account:clean(account),
      updated:Date.now(),revision:crypto.randomUUID(),before:start,after:written
    }));
  }
  function changed(a,b,key) {
    if (a.counts[key]==null || b.counts[key]==null) return false;
    if (a.counts[key]!==b.counts[key]) return true;
    // Offsets cannot be compared reliably when the text itself was edited.
    if (spacingKeys.includes(key) && a.text!==b.text) return false;
    return a.signatures[key]!==b.signatures[key];
  }
  function describe(a,b) {
    const notes=[];
    const lost=a.ids.filter(value=>!b.ids.includes(value));
    const broken=b.missingIds.filter(value=>!a.missingIds.includes(value));
    if (lost.length) notes.push(lost.length+' 个 ID 消失，包括 '+lost.slice(0,2).join('、')+'。');
    if (broken.length) {
      const ref=b.references.find(r=>r.id===broken[0]);
      notes.push(broken.length+' 个引用目标失联。第 '+ref.line+' 行的 '+ref.id+' 无对应元素。');
    }
    for (const key of ['pointerAnimations','pointerEvents','animate','transform','set','image','images','scroll','snap','indent']) {
      const diff=a.counts[key]-b.counts[key];
      if (diff>0) notes.push(metrics[key]+' 减少 '+diff+' 个。');
    }
    if (a.counts.wideSpaces==null || b.counts.wideSpaces==null) {
      notes.push('缺少行内间距数据，无法比较。');
    } else {
      const differences=spacingKeys.filter(key=>changed(a,b,key)).map(key=>{
        const delta=b.counts[key]-a.counts[key];
        if (!delta) return metrics[key]+'的位置或取值有变化';
        return metrics[key]+(delta>0?'增加 ':'减少 ')+Math.abs(delta)+(key==='inlinePads'?' 处':' 个');
      });
      if (differences.length) notes.push(differences.join('，')+'。请在手机核对字词间距。');
    }
    if (a.counts.img<b.counts.img && !changed(a,b,'images')) notes.push('img 标签增加，有图源的普通图片未变。');
    if (!notes.length && a.html!==b.html) notes.push('源码有变化，可对照下方指标或查看源码。');
    return notes.join(' ') || '脱敏后的正文源码一致。';
  }

  // Align logical lines, with a bounded fallback for very large manuscripts.
  function compare(left,right) {
    const a=left?left.split('\n'):[], b=right?right.split('\n'):[];
    const n=a.length,m=b.length;
    const lcs=n*m<=2000000 && n && m?new Uint32Array((n+1)*(m+1)):null;
    if (lcs) {
      for (let i=n-1;i>=0;i--) for (let j=m-1;j>=0;j--) {
        const at=i*(m+1)+j;
        lcs[at]=a[i]===b[j]?lcs[at+m+2]+1:Math.max(lcs[at+m+1],lcs[at+1]);
      }
    }
    const rows=[];
    let i=0,j=0;
    while (i<n || j<m) {
      if (a[i]===b[j]) {
        rows.push({a:a[i],b:b[j],left:++i,right:++j,same:true});
        continue;
      }
      const start=i,other=j;
      while ((i<n || j<m) && a[i]!==b[j]) {
        if (j===m) i++;
        else if (i===n) j++;
        else if (lcs) {
          const at=i*(m+1)+j;
          if (lcs[at+m+1]>=lcs[at+1]) i++;
          else j++;
        } else if (a[i+1]===b[j]) i++;
        else if (b[j+1]===a[i]) j++;
        else { i++; j++; }
      }
      for (let x=start,y=other;x<i || y<j;x++,y++) {
        rows.push({a:x<i?a[x]:'',b:y<j?b[y]:'',left:x<i?x+1:'',right:y<j?y+1:''});
      }
    }
    return rows;
  }

  function element(tag,cls='',text='') {
    const node=document.createElement(tag);
    node.className=cls;
    node.textContent=text;
    return node;
  }
  function button(text,cls,action) {
    const node=element('button',cls,text);
    node.type='button';
    node.onclick=action;
    return node;
  }
  function overview(report,openSource) {
    const container=element('div','lab-overview');
    const snapshots=[report.before,report.after];
    const spacingChanged=spacingKeys.some(k=>changed(report.before,report.after,k));
    const finding=element('section','lab-insight'+(report.after.missingIds.length||spacingChanged?' lab-warning':''));
    finding.append(element('strong','',labels.join(' → ')),element('span','',describe(report.before,report.after)),
      button('对照源码 ›','lab-link',()=>openSource()));
    container.append(finding);
    const table=element('table','lab-counts');
    const head=table.createTHead().insertRow();
    for (const label of ['结构与样式',...labels]) head.append(element('th','',label));
    const tbody=table.createTBody();
    const keys=Object.keys(metrics).filter(key=>snapshots.some(s=>s?.counts[key]) || key==='wideSpaces');
    const differs=k=>snapshots.some((s,i)=>i && s && changed(snapshots[i-1],s,k));
    keys.sort((a,b)=>Number(differs(b))-Number(differs(a)));
    for (const key of keys) {
      const row=tbody.insertRow();
      row.dataset.metric=key;
      row.append(element('th','',metrics[key]));
      for (const [idx,stage] of snapshots.entries()) {
        const cell=row.insertCell();
        cell.textContent=stage?(stage.counts[key]??'未采集'):'—';
        if (idx && stage && changed(snapshots[idx-1],stage,key)) {
          const delta=stage.counts[key]-snapshots[idx-1].counts[key];
          const label=delta?(delta>0?'+':'−')+Math.abs(delta):'值变更';
          cell.append(element('small','lab-delta',label));
        }
      }
    }
    container.append(table);
    for (const [idx,stage] of snapshots.entries()) {
      if (!stage?.missingIds.length) continue;
      const details=element('details','lab-unresolved');
      details.append(element('summary','',labels[idx]+' · '+stage.missingIds.length+' 个引用目标失联'));
      const missing=new Set(stage.missingIds);
      for (const ref of stage.references.filter(item=>missing.has(item.id))) {
        details.append(button('第 '+ref.line+' 行　'+ref.id+' · '+ref.event,'lab-location',
          ()=>openSource(ref.id)));
      }
      container.append(details);
    }
    container.append(element('p','lab-help','连续普通空格按一组计，忽略排版换行。空格与文字左内边距分别统计，实际显示和交互请用手机确认。'));
    container.append(element('p','lab-help','变化量与上一阶段比较。数量相同但属性值、顺序或间距位置变化时标记“值变更”。'));
    return container;
  }

  function sources(report,search) {
    const container=element('div','lab-sources');
    const tools=element('div','lab-source-tools');
    const query=element('input');
    query.type='search';
    query.value=search;
    query.placeholder='查找标签、ID 或样式';
    query.setAttribute('aria-label','搜索源码');
    const label=element('label'),changes=element('input');
    changes.type='checkbox';
    label.append(changes,'只看变化');
    const total=element('span');
    tools.append(query,label,total);
    const header=element('div','lab-source-head'), code=element('div','lab-code');
    code.tabIndex=0;
    container.append(tools,header,code,element('p','lab-help','左侧为较早版本，右侧为较晚版本。&#x3000; 表示全角空格，&nbsp; 表示不换行空格，&#32; 表示跨标签的普通空格。已移除敏感属性、脚本、链接与图片数据。'));
    const rows=compare(report.before.html,report.after.html);
    function render() {
      const target=query.value.trim().toLowerCase();
      const list=rows.filter(row=>(!changes.checked || !row.same) &&
        (!target || row.a.toLowerCase().includes(target) || row.b.toLowerCase().includes(target)));
      total.textContent=list.length+' 行';
      const body=document.createDocumentFragment();
      if (!list.length) body.append(element('p','lab-empty',target?'没有匹配的行。':'两阶段没有可显示的差异。'));
      for (const row of list) {
        const entry=element('div','lab-line'+(row.same?'':' lab-change'));
        for (const [number,text] of [[row.left,row.a],[row.right,row.b]]) {
          const cell=element('code');
          cell.append(element('span','',number),document.createTextNode(text));
          entry.append(cell);
        }
        body.append(entry);
      }
      code.replaceChildren(body);
      code.scrollTop=0;
    }
    header.replaceChildren(...labels.map(text=>element('span','',text)));
    query.oninput=render;
    changes.onchange=render;
    render();
    return container;
  }

  function saveAs(report) {
    const file=element('a');
    const data=JSON.stringify({
      format:'纸帆正文诊断 1',note:'已对正文源码脱敏与分行。行号对应本报告，图片标记仅供比对。',
      findings:[describe(report.before,report.after)],
      title:report.title,account:report.account,updated:report.updated,
      before:report.before,after:report.after
    },null,2);
    file.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    file.download='纸帆诊断-微信-'+report.updated+'.json';
    file.click();
    setTimeout(()=>URL.revokeObjectURL(file.href),30000);
  }

  async function show(id) {
    const report=await latest(id);
    document.querySelector('dialog.papersail-lab')?.close();
    const modal=element('dialog','papersail-lab');
    modal.setAttribute('aria-label','正文兼容性诊断');
    const head=element('div','lab-head'),heading=element('div','lab-heading');
    const close=button('×','lab-close',()=>modal.close());
    close.setAttribute('aria-label','关闭诊断');
    heading.append(element('h2','','正文兼容性诊断'),element('span','','微信图文'));
    head.append(heading,close);
    modal.append(head);
    if (report) {
      const meta=[report.account,report.title,new Date(report.updated).toLocaleString('zh-CN')].filter(Boolean);
      modal.append(element('div','lab-meta',meta.join('　·　')));
      const tabs=element('div','lab-tabs'),panel=element('div','lab-panel');
      const summary=button('结构变化','',()=>switchView(false));
      const source=button('源码对比','',()=>switchView(true));
      tabs.append(summary,source);
      function switchView(showSource,search='') {
        summary.setAttribute('aria-pressed',!showSource);
        source.setAttribute('aria-pressed',showSource);
        panel.replaceChildren(showSource?sources(report,search):overview(report,q=>switchView(true,q)));
        panel.scrollTop=0;
      }
      switchView(false);
      const foot=element('div','lab-foot');
      const reset=()=>{
        foot.replaceChildren(button('清除记录','lab-remove',confirm),
          element('span','','仅存本机。导出文件含公众号名称、标题和处理过的正文，分享前请检查。'),
          button('导出报告','lab-export',()=>saveAs(report)));
      };
      function confirm() {
        const remove=button('确认清除','lab-remove',async()=>{
          remove.disabled=true;
          try {
            await access(id,current=>{
              if (current && current.revision!==report.revision) throw Error('记录已更新，请重新打开诊断。');
              return null;
            });
            modal.close();
          } catch (err) {
            foot.replaceChildren(element('span','',err.message),button('返回','',reset));
          }
        });
        foot.replaceChildren(element('span','','清除本稿这份诊断？本地稿件不受影响。'),button('取消','',reset),remove);
      }
      reset();
      modal.append(tabs,panel,foot);
    } else {
      modal.append(element('p','lab-empty','本稿尚无微信记录。请先填入图文，再查看诊断。'));
    }
    document.body.append(modal);
    modal.onclose=()=>modal.remove();
    modal.showModal();
    return report;
  }
  async function forget(id) {
    // A manuscript can own multiple historical reports. Delete them only on
    // explicit manuscript deletion, leaving other manuscripts untouched.
    const ids=Array.isArray(id)?id:[id];
    if (!ids.length || ids.some(key=>!key)) throw Error('未找到本地稿件。');
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('reports','readwrite');
      const store=tx.objectStore('reports');
      for (const key of ids) store.delete(IDBKeyRange.bound([String(key),0],[String(key),1]));
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(Error('诊断记录删除失败。'));
    });
  }
  window.labReport={analyze,record,latest,show,forget};
})();
