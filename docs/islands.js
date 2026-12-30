'use strict';
(() => {
  const el = id => document.getElementById(id);
  const album = el('album'), fold = el('fold'), stage = el('leaves');
  const overview = stage.querySelector('.print'), mini = fold.querySelector('.print');
  const route = el('route'), frames = el('frames');
  const reduce = matchMedia('(prefers-reduced-motion:reduce)');
  const portrait = matchMedia('(max-width:740px) and (orientation:portrait)');
  const stops = [
    ['环岛全景', '沿着海岸走一圈，翻看八站的三十九幅画。', 0],
    ['灯塔岬', '渡船开出很远，回头还看得见塔身上那道红。', 6],
    ['白帆湾', '湾里没有钟表。船帆的影子挪到了哪一级石阶，渔人一看便知。', 5],
    ['红瓦街', '晒过一天的屋瓦，到傍晚还有些烫。', 5],
    ['弦月桥', '走到桥中央，才发觉脚下的小船和我同路。', 5],
    ['风车坡', '风从海面赶到山坡。三架风车，慢了半拍的总是最远那一架。', 5],
    ['候鸟滩', '沙滩上密密的一行脚印，走到水边，忽然断了。', 5],
    ['海岸线', '靠海那一侧的车窗，映出两排并肩走的山。', 5],
    ['回声谷', '喊一声船名，等两岸各自答过一遍，今天的船也该回来了。', 3]
  ];
  const art = (n,k) => 'media/product/isle-'+n+'-'+k+'.webp';
  const two = n => String(n).padStart(2,'0');
  let place = 0, frame = 0, anim = 0, origin, closing = false;

  // Each leaf is projected about its outer vertical hinge. The homogeneous
  // coordinate is 1 at the ridge and 1+q at the recessed joint. Dividing by
  // it contracts the far edge while adjoining leaves keep the same endpoints.
  const count = 10;
  function makeSheet(sheet) {
    const leaves = [];
    for (let i=0; i<count; i++) {
      const leaf = document.createElement('span');
      leaf.className = 'leaf';
      leaf.style.left = i*100/count+'%';
      leaf.style.width = 'calc('+100/count+'% + '+(i===count-1?0:.65)+'px)';
      leaf.style.backgroundPositionX = (100*i/(count-1))+'%';
      leaves.push(leaf);
    }
    sheet.replaceChildren(...leaves);
    return function project(depth,width) {
      const q = depth*.135;
      sheet.style.setProperty('--depth', depth);
      leaves.forEach((leaf,i) => {
        const z = q*count/Math.max(1,width)*(i%2 ? -1 : 1);
        leaf.style.transform = 'matrix3d('+(1+q)+',0,0,'+z+',0,1,0,0,0,0,1,0,0,0,0,1)';
      });
    };
  }
  const thumbSheet=makeSheet(mini), largeSheet=makeSheet(overview);
  const resize = () => thumbSheet(1,mini.clientWidth);
  resize();
  new ResizeObserver(resize).observe(fold);

  // Reverse the same motion on return. Endpoints are measured after the
  // dialog enters the top layer, including when it was opened by keyboard.
  function unfold(opening, done) {
    cancelAnimationFrame(anim);
    const from=mini.getBoundingClientRect(), to=overview.getBoundingClientRect();
    const dx=from.x-to.x+(from.width-to.width)/2;
    const dy=from.y-to.y+(from.height-to.height)/2;
    const duration=reduce.matches?0:opening?760:540;
    const start=performance.now();
    const initial=Number(overview.dataset.depth ?? (opening ? 1 : 0));
    const startDepth=opening?sheetDepth:1;
    album.classList.add('playing');
    overview.classList.remove('flat');
    mini.style.visibility='hidden';
    function tick(now){
      const t=duration ? Math.min(1,Math.max(0,(now-start)/duration)) : 1;
      const p=.5-.5*Math.cos(Math.PI*t);
      const depth=initial*(1-p)+(opening?0:p);
      overview.dataset.depth=depth;
      const x=1+(from.width/to.width-1)*depth;
      const y=1+(from.height/to.height-1)*depth;
      overview.style.transform='translate('+dx*depth+'px,'+dy*depth+'px) scale('+x+','+y+')';
      album.style.setProperty('--veil',String(1-depth*depth));
      largeSheet(depth*startDepth,to.width);
      if (t<1) {anim=requestAnimationFrame(tick);return;}
      anim=0;
      overview.style.transform='';
      overview.classList.add('flat');
      album.classList.remove('playing');
      done?.();
    }
    tick(start);
  }
  function open(e) {
    if (album.open||closing) return;
    origin=e.currentTarget;
    closing=false;
    album.showModal();
    album.scrollTop=0;
    travel(0);
    unfold(true);
  }
  function close() {
    if (closing) return;
    closing=true;
    if (place) travel(0);
    unfold(false,()=>{
      closing=false;
      rest();
      mini.style.visibility='';
      album.close();
      origin.focus({preventScroll:true});
    });
  }
  // The paper can be pulled from either side. Leave vertical pans to the
  // browser. Losing capture before pointerup never opens the reader.
  let pull, sheetDepth=1, suppress=false;
  function bend(d) {
    sheetDepth=d;
    mini.style.transform='scaleX('+(1+(1-d)*.088)+')';
    thumbSheet(d,mini.clientWidth);
  }
  function rest() {
    pull=null;
    bend(1);
  }
  fold.onpointerdown=e=>{
    if (!e.isPrimary||e.button!==0) return;
    suppress=false;
    fold.setPointerCapture(e.pointerId);
    const rect=fold.getBoundingClientRect();
    pull={id:e.pointerId,x:e.clientX,y:e.clientY,direction:e.clientX>rect.x+rect.width/2?1:-1,width:rect.width};
  };
  fold.onpointermove=e=>{
    if (e.pointerId!==pull?.id) return;
    const distance=(e.clientX-pull.x)*pull.direction;
    if (Math.abs(distance)<5&&!suppress) return;
    suppress=true;
    if(!reduce.matches) bend(Math.max(.12,Math.min(2.4,1-distance*4/pull.width)));
  };
  fold.onpointerup=e=>{
    if(e.pointerId!==pull?.id) return;
    const dx=e.clientX-pull.x,dy=e.clientY-pull.y;
    const inside=fold.matches(':hover')||e.pointerType==='touch';
    const expand=Math.abs(dx)>Math.max(30,pull.width*.09)&&Math.abs(dx)>1.5*Math.abs(dy);
    pull=null;
    if(expand) open(e);
    else {
      suppress=suppress||!inside||Math.hypot(dx,dy)>10;
      rest();
    }
  };
  fold.onlostpointercapture=fold.onpointercancel=e=>{if(e.pointerId===pull?.id)rest();};
  fold.onclick=e=>{if(!e.detail||!suppress)open(e);};
  el('unfold').onclick=open;
  // A link to the foldout should arrive at the first spread, ready to read.
  if (location.hash === '#fold') window.addEventListener('load', () => {
    if (location.hash !== '#fold' || document.querySelector('dialog[open]')) return;
    fold.scrollIntoView({block:'center',behavior:'instant'});
    fold.click();
  }, {once:true});
  el('refold').onclick=close;
  album.oncancel=e=>{e.preventDefault();close();};

  function view(k) {
    frame=k;
    const [name]=stops[place];
    el('postcard').src=art(place,k);
    el('postcard').alt=name+' · '+(k?'插画 '+two(k):'扉页');
    for(const button of frames.children) {
      button.setAttribute('aria-pressed', String(Number(button.value)===frame));
    }
  }
  function travel(index) {
    place=(index+stops.length)%stops.length;
    const [name,caption,total]=stops[place];
    const solo=portrait.matches;
    const hadFocus=frames.contains(document.activeElement);
    for(const link of route.children) link.setAttribute('aria-pressed',String(Number(link.value)===place));
    el('place').textContent=place?two(place)+'　'+name:name;
    el('sentence').textContent=caption;
    overview.hidden=!!place;
    el('station').hidden=!place;
    frames.replaceChildren();
    if (!place) {
      const first=document.createElement('button');
      first.className='departure';
      first.append('从灯塔岬出发 ');
      const arrow=document.createElement('i');
      arrow.className='i ArrowRight';
      first.append(arrow);
      first.onclick=()=>travel(1);
      frames.append(first);
    } else {
      el('plate').src=art(place,0);
      el('plate').alt=name+' · 扉页';
      for(let k=solo?0:1;k<total;k++){
        const button=document.createElement('button');
        const thumb=new Image(90,60);
        thumb.src=art(place,k);
        thumb.alt='';
        button.value=k;
        button.setAttribute('aria-label',name+'，'+(k?'插画 '+k:'扉页'));
        button.append(thumb);
        button.onclick=()=>view(k);
        frames.append(button);
      }
      view(solo?0:1);
      if(!reduce.matches) el('station').animate([{opacity:.5,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:260});
    }
    if(hadFocus) route.children[place].focus({preventScroll:true});
  }
  stops.forEach(([name],n)=>{
    const link=document.createElement('button');
    link.value=n;
    if (n) {
      const number=document.createElement('em');
      number.textContent=two(n);
      link.append(number);
    }
    link.append(n?name:'全景');
    link.onclick=()=>{if(!anim)travel(n);};
    route.append(link);
  });
  portrait.onchange=()=>{
    if (!album.open || !place) return;
    const keep=frame;
    travel(place);
    view(!keep&&!portrait.matches?1:keep);
  };
  el('art').onclick=()=>{
    const next=(frame+1)%stops[place][2];
    view(!next&&!portrait.matches?1:next);
  };
  el('back').onclick=()=>{if(!anim)travel(place-1);};
  el('forth').onclick=()=>{if(!anim)travel(place+1);};
  album.onkeydown=e=>{
    if (e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||closing) return;
    const target={ArrowLeft:place-1,ArrowRight:place+1,Home:0,End:stops.length-1}[e.key];
    if (target==null) return;
    e.preventDefault();
    if (anim) return;
    travel(target);
    if (route.contains(document.activeElement)) route.children[place].focus({preventScroll:true});
  };
  let start,swiped=false;
  stage.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||anim) return;
    swiped=false;
    start=e;
    e.target.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('click',event=>{
    if(swiped && event.detail) event.stopPropagation();
  },true);
  stage.onpointercancel=()=>{start=null;};
  stage.onpointerup=e=>{
    if (!start||start.pointerId!==e.pointerId) return;
    const dx=e.clientX-start.clientX,dy=e.clientY-start.clientY;
    start=null;
    if(Math.abs(dx)>38&&Math.abs(dx)>1.4*Math.abs(dy)){
      swiped=true;
      travel(place+(dx<0?1:-1));
    }
  };
})();
