// Technical checks for independent agent calls. Measure only sanitized HTML, in a
// detached styling context. Never fetch or duplicate the original image bytes.
window.papersailDesign=(()=>{
  const widths=[320,390,430];
  const pixel=n=>Math.round(n*10)/10;
  function check(doc) {
    const errors=[],issues=[];
    const add=(message,b,n)=>issues.push({message:(b?'第 '+(n+1)+' 段 · ':'')+message,id:b?.id});
    const s=doc.style,hasBody=doc.blocks.some(b=>b.type==='p'&&b.text.trim());
    if (hasBody && s.size<14) add('正文字号较小，建议在手机上核对可读性。');
    if (hasBody && s.line<1.5) add('正文行距较紧，建议检查长段阅读效果。');
    if (hasBody && s.inset*2+s.size*11>288) add('窄屏每行不足 11 个汉字，可适当减少两侧留白。');
    const color=s.color?.slice(1);
    if (color?.length===6 && doc.blocks.some(b=>['quote','profile','h2','h3'].includes(b.type))) {
      const [r,g,b]=color.match(/../g).map(h=>parseInt(h,16)/255)
        .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      if (1.05/(.2126*r+.7152*g+.0722*b+.05)<3) add('主题色在白底上偏浅，建议加深标题与引文颜色。');
    }
    const host=document.createElement('div');
    host.style.cssText='position:fixed;top:0;left:-10000px;visibility:hidden;pointer-events:none;contain:strict;width:288px;height:1px;';
    host.setAttribute('aria-hidden','true');
    const root=host.attachShadow({mode:'closed'});
    const style=document.createElement('style');
    style.textContent='*{box-sizing:border-box}h1,h2,h3,p{margin:0}div{overflow-wrap:anywhere}';
    root.append(style);
    const measurements=[];
    doc.blocks.forEach((b,n)=>{
      if (b.type==='interactive') {
        const advice=papersailEffects.photoAdvice(b.effect,b.pictures.map(key=>doc.assets[key]));
        if (advice) add(advice,b,n);
      }
      if (b.type!=='html') return;
      const tree=papersailHtml.verify(b,doc);
      tree.querySelectorAll('img').forEach(img=>{
        const key=img.getAttribute('src')?.slice(6);
        const photo=doc.assets[key];
        img.removeAttribute('src');
        img.removeAttribute('alt');
        if (photo?.height && photo.width) img.style.aspectRatio=photo.width+' / '+photo.height;
      });
      root.append(tree);
      measurements.push({b,n,tree});
    });
    if (measurements.length) {
      document.body.append(host);
      try {
        for (const {b,n,tree} of measurements) {
          if (tree.scrollWidth>tree.clientWidth+1) add('在 320 px 预览中超出正文宽度，检查固定宽度、表格与不换行样式。',b,n);
          let smallest=Infinity,compact=false;
          const walker=document.createTreeWalker(tree,NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node=walker.currentNode,txt=node.textContent.trim();
            if (!txt || node.parentElement.closest('sub,sup')) continue;
            const css=getComputedStyle(node.parentElement);
            const size=parseFloat(css.fontSize);
            if (size<12 || (txt.length>=45 && size<14)) smallest=Math.min(size,smallest);
            if (txt.length>=45 && parseFloat(css.lineHeight)<size*1.35) compact=true;
          }
          if (isFinite(smallest)) add('有 '+pixel(smallest)+' px 的小字，请核对手机可读性。',b,n);
          if (compact) add('长段文字行距较紧，请检查换行后的间距。',b,n);
        }
      } finally {host.remove();}
    }
    const warnings=issues.slice(0,24).map(i=>i.message);
    if (issues.length>24) warnings.push('另有 '+(issues.length-24)+' 处提醒，可在纸帆预览中查看。');
    return {warnings,errors,issues};
  }
  function preview() {
    const doc=draft;
    const missing=unresolvedMedia(doc).length;
    const views=[['body','正文'],['wide','横版封面'],['square','方形封面']];
    const buttons=views.map(([key,name])=>`<button data-view="${key}" aria-pressed="${key==='body'}" ${key!=='body'&&!coverData(doc,key)?'disabled':''}>${name}</button>`).join('');
    const sizes=widths.map(w=>`<button data-px="${w}" aria-label="${w} 像素" aria-pressed="${w===430}">${w}</button>`).join('');
    const previewPanel=dialog('手机预览',`
      ${missing?'<p class="hint" role="status">预览已略去 '+missing+' 处未补的配图。</p>':''}<div class="proof-surface">
        <article id="proofSheet"><div class="reader-title">${e(cleanMediaText(doc.title))}</div>${renderArticle(doc)}</article>
        <figure id="proofImage" hidden><img alt=""><figcaption></figcaption></figure>
      </div>`,'','reader');
    const pane=$('dialogBody'),sheet=$('proofSheet'),image=$('proofImage');
    $('close').insertAdjacentHTML('beforebegin',`<div id="proofTools"><div role="group" aria-label="预览内容">${buttons}</div>
      <div id="proofSizes" role="group" aria-label="屏幕宽度（像素）">${sizes}<small>px</small></div></div>`);
    const tools=$('proofTools');
    const press=(selector,chosen)=>tools.querySelectorAll(selector).forEach(btn=>btn.setAttribute('aria-pressed',btn===chosen));
    let bodyTop=0;
    tools.onclick=event=>{
      const btn=event.target.closest('button');
      if (!btn) return;
      if (btn.dataset.px) {
        press('[data-px]',btn);
        const ratio=pane.scrollTop/Math.max(1,pane.scrollHeight-pane.clientHeight);
        sheet.style.width=btn.dataset.px+'px';
        pane.scrollTop=ratio*(pane.scrollHeight-pane.clientHeight);
        return;
      }
      const key=btn.dataset.view;
      if (!sheet.hidden) bodyTop=pane.scrollTop;
      press('[data-view]',btn);
      sheet.hidden=key!=='body';
      image.hidden=!sheet.hidden;
      $('proofSizes').hidden=sheet.hidden;
      if (sheet.hidden) {
        image.querySelector('img').src=coverData(doc,key);
        image.querySelector('img').alt=coverName(key);
        image.querySelector('figcaption').textContent=coverName(key);
        pane.scrollTop=0;
      } else pane.scrollTop=bodyTop;
    };
    previewPanel.onDispose(()=>tools.remove());
  }
  return {check,preview};
})();
