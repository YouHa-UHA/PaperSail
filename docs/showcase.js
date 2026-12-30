'use strict';
(() => {
  const el = id => document.getElementById(id);
  const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
  const setDownload = (name, contents) => {
    const a = el(name);
    a.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(contents);
  };
  const spread = el('read');
  const pages = [
    {id:'last-ferry', tag:'下班以后　 /　 第四期', title:['最后一班','船的声音'], quote:['那只旧录音笔里，','有一条可以闭着眼睛走完的回家路。'], x:86, y:79},
    {id:'coast', tag:'风屿岛　 /　 自然笔记', title:['海岸','观察课'], quote:['海水退去，沙滩上留下了','一条弯弯曲曲的线。'], x:85, y:42},
    {id:'island', tag:'岛屿手记　 /　 第七期', title:['跟着','红色走'], quote:['我们约好，在每个路口，','往能看见红色的那边拐。'], x:90, y:68},
    {id:'annual', tag:'风屿岛　 /　 年度特刊', title:['这一年','我们在岛上'], quote:['春天的第一站，','风从海上来。'], x:80, y:77},
    {id:'lecture', tag:'海岸研究社　 /　 讲座', title:['潮汐','与城市'], quote:['两张同一地点的旧照片，','这段距离是怎样量出来的？'], x:86, y:80},
    {id:'invitation', tag:'一封邀请函　 /　 读书会', title:['第七十九页','邀请函'], quote:['那天从码头上车，','读到第七十九页就到站了。'], x:82, y:78}
  ];
  // Only the opening story has a hands-on workshop. The other spreads
  // carry short, issue-specific notes, linked to their single-column text.
  const marginalia = {
    coast: [
      '「海岸」单独放在第一行。翻到正文，五件观察任务各有自己的编号。',
      '开篇只写退潮以后留下的那条线。再往下读，贝壳、海藻和脚印才一件件出现。',
      '灯塔靠右，帆船留在海中央。左页的天光恰好够写下四行字。'
    ],
    island: [
      '原文的小标题旁有一道暗红色的细线，和沿途的屋瓦同色。',
      '在两个人决定往哪里拐的地方断行。顺着第二行的「红色」，就看见了屋顶。',
      '窗和山坡在原文里并排。到了桥上，画面改成横向滑动，沿着海岸往前看。'
    ],
    annual: [
      '「这一年」占一行，下面才是地点。翻开正文，十二次出发收在同一张年表里。',
      '一整年的故事，从春天的第一站写起。次数和百分比，放到了正文里的统计图旁。',
      '帆船和落日都在两块礁石之间，船帆尖上也留了一点金黄。'
    ],
    lecture: [
      '把四个字分成两行。完整的讲题、时间和地点写在单栏稿的开头。',
      '原文里，两张旧照片之间隔了二十年。这里摘出那个问题，留给读者想一想。',
      '吊臂的斜线落向海堤。给堤脚的白浪留一点位置，潮水的高度就有了参照。'
    ],
    invitation: [
      '这封信从一张充当书签的车票写起。车票夹在哪一页，哪一页就做了题头。',
      '信里没有首行缩进。每段从左边写起，和开头的「见字如面」对齐。',
      '桥从一页牵到另一页。桥下的小船，刚好落在收信人读完末行的地方。'
    ]
  };
  const styleFiles = JSON.parse(el('sampleStyles').textContent);
  const two = number => String(number).padStart(2,'0');
  const lines = (id, parts) => el(id).replaceChildren(parts[0], document.createElement('br'), parts[1]);
  const currentSlug = new URLSearchParams(location.search).get('issue');
  let index = Math.max(0, pages.findIndex(item => item.id===currentSlug));
  const reader = document.querySelector('.reader');
  const pins=Array.from(el('notes').querySelectorAll('a'));
  let lastPin;
  function closeNote(restoreFocus=false){
    el('slip').hidden=true;
    if (restoreFocus && lastPin) lastPin.focus({preventScroll:true});
    lastPin=null;
    for(const pin of pins) pin.removeAttribute('aria-expanded');
  }
  pins.forEach((pin,n)=>{
    pin.onclick=e=>{
      const issue=pages[index], notes=marginalia[issue.id];
      if (!notes) return;
      e.preventDefault();
      if(lastPin===pin){closeNote();return}
      closeNote();
      lastPin=pin;
      el('slipLabel').textContent='排版手记　/　'+pin.textContent;
      el('slipText').textContent=notes[n];
      el('slipRead').href=spread.href;
      el('slip').hidden=false;
      pin.setAttribute('aria-expanded','true');
      el('closeSlip').focus({preventScroll:true});
    };
  });
  el('closeSlip').onclick=()=>closeNote(true);
  reader.addEventListener('keydown',e=>{if(e.key==='Escape')closeNote(true)});
  function renderBook(step=0) {
    closeNote();
    index = (index + step + pages.length) % pages.length;
    const issue = pages[index], page = two(index+1);
    el('painting').src = 'media/edition/' + issue.id + '.jpg';
    spread.href = 'reading/' + issue.id + '.html';
    spread.setAttribute('aria-label','阅读《' + issue.title.join('') + '》全文');
    pins.forEach((pin,i)=>{
      pin.href=index ? spread.href : ['#type','#pause','#covers'][i];
    });
    el('folioTag').textContent = issue.tag;
    lines('folioTitle',issue.title);
    lines('folioQuote',issue.quote);
    el('issue').dataset.slug = issue.id;
    el('issue').style.setProperty('--pin-w', (106.3-issue.x)+'%');
    el('issue').style.setProperty('--pin-y', issue.y+'%');
    el('count').textContent = page+' / '+two(pages.length);
    document.querySelector('.pages span').textContent = page;
    el('take').download = issue.id+'.style.json';
    setDownload('take',styleFiles[issue.id]);
    el('takeTip').hidden = true;
    if (step) {
      spread.classList.remove('turn');
      spread.style.setProperty('--from', step>0?'9px':'-9px');
      void spread.offsetWidth;
      spread.classList.add('turn');
      if (location.protocol !== 'file:') {
        const target = new URL(location.href);
        target.searchParams.set('issue', issue.id);
        history.replaceState(null,'',target);
      }
    }
  }
  function annotate(show) {
    closeNote();
    el('notes').hidden = !show;
    pressed(el('clean'), !show);
    pressed(el('annotated'), show);
  }
  el('clean').onclick=()=>annotate(false);
  el('annotated').onclick=()=>annotate(true);
  el('prev').onclick=()=>renderBook(-1);
  el('next').onclick=()=>renderBook(1);
  el('take').onclick=()=>{
    el('takeTip').textContent='在纸帆的稿件库选择「导入版式试排」，打开 '+el('take').download+'。文件只含版式。';
    el('takeTip').hidden=false;
  };
  reader.addEventListener('keydown', e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key==='ArrowLeft'||e.key==='ArrowRight') {
      e.preventDefault(); renderBook(e.key==='ArrowLeft'?-1:1);
    }
  });
  let start, suppressUntil=0;
  spread.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    start=e;
    spread.setPointerCapture(e.pointerId);
  });
  spread.addEventListener('pointercancel',()=>{start=null;});
  spread.addEventListener('pointerup',e=>{
    if(!start||e.pointerId!==start.pointerId)return;
    const dx=e.clientX-start.clientX, dy=e.clientY-start.clientY;
    start=null;
    if(Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)*1.5) {
      suppressUntil=performance.now()+380;
      renderBook(dx<0?1:-1);
    } else if(Math.hypot(dx,dy)>15) suppressUntil=performance.now()+380;
  });
  spread.addEventListener('click',e=>{if(e.detail&&performance.now()<suppressUntil)e.preventDefault()});
  renderBook();
  annotate(new URLSearchParams(location.search).get("notes")==="1");

  // The two editable headings belong only to this demonstration.
  const texts = [
    {title:'一条看不见的路', src:'harbor.jpg', caption:'末班船开走时，码头才真正安静下来。',
     intro:el('excerpt').textContent, text:el('continuation').textContent},
    {title:'一段空白的七秒', src:'isle-5-1.jpg', caption:'沿途的三段风景',
     intro:'下班以后，她会绕远一点。录音笔待在帆布袋的外兜里，罩着一只灰色的绒球，一路从售票亭经过修车铺、石桥和晒网场。',
     text:'修车铺换了招牌，石桥的木板铺成了石板。那家每天傍晚六点半放戏曲的小店，去年冬天也关了门。'}
  ];
  const variants = Array.from(el('choices').querySelectorAll('button'));
  const original = () => [{rule:'side',weight:700,size:22},{rule:'bookends',weight:700,size:22}];
  let heading=0, pair=original(), compare=false;
  const back=[],forward=[];
  function styleHeading(id, n) {
    const node=el(id), style=pair[n];
    node.className='treatment '+style.rule;
    node.style.fontWeight=style.weight;
    node.style.fontSize=(style.size / 17).toFixed(3)+'em';
    node.textContent=texts[n].title;
  }
  function syncFile(){
    const look=JSON.parse(styleFiles['last-ferry']);
    const style=pair[heading], gap=Number(el('space').value);
    look.name='下班以后 · 试排';
    look.style.classes.h2={...style,tracking:1,color:style.rule==='plain'?'#10262c':'#9A4D36'};
    look.style.classes.quote.gap=gap;
    setDownload('exportLook',JSON.stringify(look,null,2)+'\n');
    el('exportLook').download='last-ferry-custom.style.json';
    el('scope').textContent='保存第'+(heading?'二':'一')+'节的标题样式和引文段距（'+gap+' px），用在自己的文章里。';
    el('importHint').hidden=true;
  }
  function redraw(message=''){
    const current=texts[heading], style=pair[heading];
    for(const v of variants){
      pressed(v,style.rule===v.dataset.look);
      v.firstElementChild.textContent=current.title;
      v.setAttribute('aria-label',v.title+'，'+current.title);
    }
    styleHeading('demoTitle', heading);
    styleHeading('otherTitle',1-heading);
    el('chapter').value=String(heading);
    el('subject').src='media/showcase/'+current.src;
    el('subject').alt=heading?'风屿岛沿途风景':'落日下，一艘小船驶过山脚';
    el('subject').nextElementSibling.textContent=current.caption;
    el('excerpt').textContent=current.intro;
    el('continuation').textContent=current.text;
    el('otherText').textContent=texts[1-heading].text;
    el('versus').hidden=!compare;
    el('versus').parentElement.classList.toggle('comparing',compare);
    el('size').value=style.size;
    el('smaller').disabled=style.size<=17;
    el('bigger').disabled=style.size>=27;
    pressed(el('weight'),style.weight===700);
    pressed(el('compare'),compare);
    el('undo').disabled=!back.length;
    el('redo').disabled=!forward.length;
    el('lookStatus').textContent=message;
    syncFile();
  }
  const snapshot=()=>({heading,pair,compare});
  function edit(next, note, both=false){
    if (JSON.stringify(pair)!==JSON.stringify(next)){
      back.push(snapshot());
      if(back.length>80)back.shift();
      forward.length=0;
    }
    pair=next;
    if(both)compare=true;
    redraw(note);
  }
  function travel(from,to,note){
    if(!from.length)return;
    to.push(snapshot());
    ({heading,pair,compare}=from.pop());
    redraw(note);
  }
  function keepHeadingsVisible(){
    if (!matchMedia('(max-width: 840px)').matches) return;
    const target = el('demoTitle'), bounds=target.getBoundingClientRect();
    const bottom=(compare?el('otherTitle'):target).getBoundingClientRect().bottom;
    if (bounds.top<20 || bottom>innerHeight-20) {
      target.scrollIntoView({block:'center',inline:'nearest'});
    }
  }
  const change = patch=>edit(pair.map((s,i)=>i===heading?{...s,...patch}:s));
  for (const button of variants) button.onclick=()=>{change({rule:button.dataset.look});keepHeadingsVisible()};
  el('brush').onclick=()=>variants[(variants.findIndex(b=>b.dataset.look===pair[heading].rule)+1)%variants.length].click();
  el('chapter').onchange=e=>{heading=Number(e.target.value);redraw()};
  el('smaller').onclick=()=>change({size:pair[heading].size-1});
  el('bigger').onclick=()=>change({size:pair[heading].size+1});
  el('weight').onclick=()=>change({weight:pair[heading].weight===700?400:700});
  el('compare').onclick=()=>{compare=!compare;redraw(compare?'正在对照两处小标题。':'')};
  el('apply').onclick=()=>{edit(pair.map(()=>({...pair[heading]})),'两节标题已用同一种样式。',true);keepHeadingsVisible()};
  el('undo').onclick=()=>travel(back,forward,'已撤销。');
  el('redo').onclick=()=>travel(forward,back,'已重做。');
  el('reset').onclick=()=>{edit(original(),'已还原两节标题。');heading=0;compare=false;redraw('已还原两节标题。')};
  function setSpace(){
    const pixels=Number(el('space').value);
    el('gap').value=pixels+' px';
    el('quote').style.marginBottom=pixels+'px';
    el('quote').parentElement.style.setProperty('--gap',pixels+'px');
    syncFile();
  }
  el('space').oninput=setSpace;
  el('restoreGap').onclick=()=>{el('space').value='18';setSpace()};
  el('exportLook').onclick=()=>{el('importHint').hidden=false};
  redraw();setSpace();
  el('copy').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(el('request').textContent);
      el('copy').textContent='已复制';
    }catch{
      const range=document.createRange();
      range.selectNodeContents(el('request'));
      const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
      el('copy').textContent='已选中，请手动复制';
    }
  };
})();
