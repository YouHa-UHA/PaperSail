'use strict';
(() => {
  const el = id => document.getElementById(id);
  const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
  const setDownload = (name, contents) => {
    const a = el(name);
    a.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(contents);
  };
  const styleFiles = JSON.parse(el('sampleStyles').textContent);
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
  // A shared preview link can select a style for the first heading.
  const preset = new URLSearchParams(location.search).get('look');
  if (variants.some(button => button.dataset.look === preset)) pair[0].rule = preset;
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
