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
  const query = new URLSearchParams(location.search);
  const currentSlug = query.get('issue');
  let index = Math.max(0, pages.findIndex(item => item.id===currentSlug));
  const reader = document.querySelector('.reader');
  const pins=Array.from(el('notes').querySelectorAll('a'));
  const workshops = pins.map(pin => pin.getAttribute('href'));
  const mobileLink = document.querySelector('.mobile-try');
  const thumbnails = pages.map(({id}, i) => {
    const button = document.createElement('button');
    const img = document.createElement('img');
    img.src = 'media/edition/' + id + '.jpg';
    img.fetchPriority = 'low';
    img.width = 1653;
    img.height = 951;
    img.alt = button.title = two(i+1) + '　' + JSON.parse(styleFiles[id]).name;
    button.append(img);
    button.setAttribute('aria-controls','issue');
    button.onclick = () => renderBook(i-index);
    el('contents').append(button);
    return button;
  });
  function syncLocation() {
    if (location.protocol === 'file:') return;
    const target = new URL(location.href);
    target.searchParams.set('issue', pages[index].id);
    if (el('notes').hidden) target.searchParams.delete('notes');
    else target.searchParams.set('notes', '1');
    history.replaceState(null, '', target);
  }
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
  function renderBook(step=0) {
    closeNote(el('slip').contains(document.activeElement));
    index = (index + step + pages.length) % pages.length;
    const issue = pages[index], page = two(index+1);
    thumbnails.forEach((button,i) => pressed(button,i===index));
    el('painting').src = 'media/edition/' + issue.id + '.jpg';
    spread.href = 'reading/' + issue.id + '.html';
    spread.setAttribute('aria-label','阅读《' + issue.title.join('') + '》全文');
    pins.forEach((pin,i)=>{
      pin.href = index ? spread.href : workshops[i];
      pin.setAttribute('aria-label', (index ? '查看手记，' : '在线试排，') + pin.textContent);
    });
    mobileLink.href = index ? spread.href : workshops[0];
    mobileLink.firstElementChild.textContent = index ? '读这篇样稿' : '在原文中试排';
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
      syncLocation();
    }
  }
  function annotate(show) {
    closeNote();
    el('notes').hidden = !show;
    pressed(el('clean'), !show);
    pressed(el('annotated'), show);
  }
  el('clean').onclick=()=>{annotate(false);syncLocation()};
  el('annotated').onclick=()=>{annotate(true);syncLocation()};
  el('prev').onclick=()=>renderBook(-1);
  el('next').onclick=()=>renderBook(1);
  el('take').onclick=()=>{
    el('takeTip').textContent='在纸帆的稿件库选择「导入版式试排」，打开 '+el('take').download+'。文件只含版式。';
    el('takeTip').hidden=false;
  };
  document.addEventListener('keydown', e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key==='Escape') closeNote(true);
    if (e.target!==document.body && !reader.contains(e.target)) return;
    if (e.key==='ArrowLeft'||e.key==='ArrowRight') {
      e.preventDefault(); renderBook(e.key==='ArrowLeft'?-1:1);
      if (el('contents').contains(e.target)) thumbnails[index].focus({preventScroll:true});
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
  annotate(query.get('notes')==='1');
})();
