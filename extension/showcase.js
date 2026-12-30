// Packaged material only. No external URL, live team data or previous article is used.
window.paperShowcase=(()=>{
  const samples=[
    ['海岸观察课','起步 · 图组与手记','海岸潮线、环岛插画与八幅可以翻阅的风景。',0,0],
    ['下班以后','人物 · 杂志长文','最后一班渡船，和一个专门替人收集声音的人。',1,1],
    ['潮汐与城市','学术 · 讲座预告','保留长标题，试试讲者介绍、活动日程和两张封面。',2,1],
    ['这一年，我们在岛上','专题 · 年度回顾','用数字讲故事，穿插手记、图册和活动时间轴。',7,0],
    ['岛屿手记','画册 · 双栏与滑动','跟一件红色的东西走，绕岛一周。',2,3],
    ['一封邀请函','短笺 · 留白与落款','星期五，带一本不打算读完的书来。',3,0]
  ];
  const art=(i,n=0)=>papersailUnion.departments[i].photos[n];
  function asset(doc,i,n){
    const pic=art(i,n);
    const id=uid();doc.assets[id]={name:pic.name+'.png',width:pic.width,height:pic.height,dataUrl:pic.path};
    return id;
  }
  const layout=(preset,values,color)=>papersailLayouts.make({preset,values,color});
  async function create(n){
    if(n===0)return window.paperLesson();
    if(n===2)return makeLecture({topic:'潮汐与城市：从一条旧海堤，读懂海岸带的空间变化与社区记忆',speaker:'林澄老师',
      date:'9月17日',time:'14:00—15:30',organizer:'风屿岛海岸研究社',venue:'东岸图书馆 · 二层报告厅',
      intro:'两张同一地点的旧照片，海堤在第一张的正中，在第二张却只剩一角。这段距离是怎样量出来的？',
      bio:'林澄从事沿海聚落的口述史研究。这次她带来三份潮位表、两张旧地图和一只刻着水线的木尺。',
      outline:'找出参照物｜如何对准两幅相隔二十年的街景？\n读懂潮位｜同一段石阶，什么时候会在海面下消失？\n把记忆放回地图｜将访谈里的方向、路程和地名对应到今天的街道。',
      registration:'讲座练习样稿。人物与活动均为虚构，不开放报名。',photo:{...window.sampleArticle.assets.portrait}},papersailCore.editions.builtins()[1].design);
    const feature=n===1;
    const doc=createDraft({style:structuredClone(papersailCore.design.schemes[feature?'letter':'coast'].style),blocks:[]});
    const pic=(i,k,cap)=>block('image',cap,asset(doc,i,k));
    const photo=pic(samples[n][3],samples[n][4],feature?'末班船开走时，码头才真正安静下来。':'春天的第一站，风从海上来。');
    const album=(title,effect,indices)=>labBlock(uid(),title,effect,labItems({photos:indices.map(([i,k])=>art(i,k))}),doc.assets);
    if(n===4){
      doc.title='岛屿手记｜找一种红，走完一座岛';
      doc.digest='没带地图的那天，我们跟着一抹红，绕回了早上出发的地方。';
      doc.style={...doc.style,color:'#9A482F',indent:false,gap:16,inset:12,
        classes:{h2:{rule:'side',weight:600,before:22,size:20},image:{gap:8,radius:3},quote:{rule:'plain',face:'song',size:18}}};
      const roof=pic(2,1,'街角，第一扇窗。'), hill=pic(4,2,'山坡，第一阵风。');
      const group=uid();for(const b of [roof,hill])b.album={effect:'pair',group};
      photo.text='七点十五分，红瓦街。';
      doc.blocks=[
        layout('masthead',{series:'岛屿手记',issue:'NO. 07',title:'跟着红色走',subtitle:'风屿岛 · 从清晨到日落'},doc.style.color),
        photo,block('p','旅店老板在地图上画了一条线。早上出门，才发现地图留在了桌上。我们约好，在每个路口，往能看见红色的那边拐。'),
        block('h2','屋顶下面'),roof,hill,
        block('p','街角的早餐铺收起了红布篷。正发愁下一步往哪走，山坡上有片风车叶转了过来。'),
        block('h2','从桥上往外看'),
        album('横滑，沿着海岸走','gallery',[[3,1],[0,1],[1,1]]),
        block('p','桥的尽头有艘小船，红漆剥得只剩一个船名。顺着船头的方向看过去，远处灯塔顶上，也有一小截相同的颜色。'),
        pic(6,1,'十八点四十分，海岸线。'),
        block('quote','太阳快沉下去的时候，往哪儿走都行了。'),
        block('p','回到旅店，我们把拍下来的地方标到地图上。老板早上画的那条线，恰好是反方向。')
      ];
      doc.covers=await paperCoverDesigner.fromImage(doc,photo.asset,'flora','跟着红色走','岛屿手记  /  07');
      return doc;
    }
    if(n===5){
      doc.title='一封邀请函｜请带一本没读完的书';
      doc.digest='星期五晚上，把书翻到上次停下的那一页。';
      doc.style={theme:'essay',color:'#365C56',face:'song',size:17,line:2.1,gap:18,indent:false,inset:20,
        classes:{h2:{rule:'plain',face:'song',weight:600,size:21},quote:{face:'song',rule:'side',size:16}}};
      doc.blocks=[
        block('h2','见字如面，'),
        block('p','我在一本旧书里找到一张车票。那天从码头上车，读到第七十九页就到站了。后来搬了两次家，书签一直夹在那里。'),
        block('p','星期五想请你来坐坐。带一本也曾被什么事打断的书，翻到那一页。'),
        block('quote','读一段给我们听，或者讲讲那天你为什么合上了书。'),
        block('p','我们在旧书店的二楼等你。楼梯有点窄，转弯时，记得低头。'),
        layout('event',{month:'九月',day:'18',title:'第七十九页',time:'周五晚 19:00 — 20:30',place:'风屿岛旧书店 · 二楼'},doc.style.color),
        {...block('p','惦记那一页的朋友'),right:true},{...block('p','九月十日'),right:true}
      ];
      doc.covers=await paperCoverDesigner.fromImage(doc,photo.asset,'book','第七十九页','一封邀请函');
      return doc;
    }
    if(feature){
      doc.title='下班以后｜把最后一班船的声音带回家';
      doc.digest='周四傍晚，我们跟着程晚去码头收集声音。那只旧录音笔里，有一条可以闭着眼睛走完的回家路。';
      doc.blocks=[
        layout('masthead',{series:'下班以后',issue:'VOL. 04',title:'当船离开码头',subtitle:'风屿岛人物手记 · 程晚'},'#954a35'),photo,
        block('p','程晚把左耳的耳机递给我。先是有人把硬币投进铁盒的声音，接着是一声很短的汽笛，再接着，什么也听不见了。'),
        block('quote','“别摘，等一下。马上就到我家了。”'),
        block('p','第七秒，响起了一串清脆的撞击声。她说，那是母亲在阳台上收衣架。'),
        block('h2','一条看不见的路'),
        block('p','白天，程晚在渡口售票。玻璃窗上贴着船班时间表，她从小孔里收过零钱，撕下纸票，告诉每个人往哪边走。'),
        block('p','下班以后，她会绕远一点。录音笔待在帆布袋的外兜里，罩着一只灰色的绒球，一路从售票亭经过修车铺、石桥和晒网场。'),
        album('沿途的三段风景','gallery',[[5,1],[2,1],[4,1]]),
        block('h2','一段空白的七秒'),
        block('p','修车铺换了招牌，石桥的木板铺成了石板。那家每天傍晚六点半放戏曲的小店，去年冬天也关了门。'),
        block('p','我问她，为什么不把那些空白剪掉？她把进度条拉回起点，叫我跟着数步子。从拐角到楼下，正好七秒。'),
        block('quote','“剪掉了，我回家就太快了。”'),
        block('p','离开时，程晚把那只绒球收进包里。我们走过一段路，谁都没说话。隔着半条街，衣架响了。'),
        layout('credits',{label:'风屿岛自然笔记',issue:'04',rows:'采访｜小屿\n插画｜风屿岛手记\n说明｜人物与故事均为虚构'},'#904832')
      ];
    }else{
      doc.title='这一年，我们在岛上｜十二次出发，八座小小的地标';
      doc.digest='从第一张手绘海图，到年末的八站散步路线。把脚步、数字和一些没有写进计划的瞬间留在同一页。';
      doc.blocks=[
        layout('masthead',{series:'风屿岛自然笔记',issue:'年度特刊',title:'十二次出发',subtitle:'这一年，我们在岛上'},'#13594d'),photo,
        block('p','年初，大家在地图上贴了八枚小圆点。到冬天，每一枚圆点边上都有了自己的名字。'),
        block('h2','十二场散步，九场听到了海'),
        layout('number',{label:'从海边出发的散步',percent:'75',note:'全年 12 次，其中 9 次从海边出发。'},'#146759'),
        block('p','剩下三次，我们进了山。有人用树枝给同行的人画了地图，也有人带着一袋捡来的松果回家。'),
        block('h2','在四季之间'),
        layout('timeline',{title:'四次相遇',rows:'三月｜在灯塔下画第一条潮线\n六月｜闭上眼睛，给海浪记谱\n九月｜带两张旧地图去找旧堤\n十二月｜把全年的手记摊开，拼成环岛路线'},'#196859'),
        album('从春到冬','magazine',[[0,1],[2,0],[3,1],[5,0],[6,0]]),
        block('h2','留一页给明年'),
        block('quote','小朋友在地图的空白处画了一条虚线。他说，那是明年坐船出去的路。'),
        album('回看三张明信片','fade',[[0,2],[4,0],[7,1]]),
        layout('credits',{label:'年度手记',issue:'风屿岛',rows:'制图｜海岸观察小组\n说明｜全部数据、人物与活动均为虚构'},'#196859')
      ];
    }
    doc.covers=await paperCoverDesigner.fromImage(doc,photo.asset,feature?'night':'bay',feature?'最后一班船的声音':'这一年，我们在岛上',feature?'下班以后  /  人物手记':'风屿岛自然笔记  ·  年度特刊');
    return doc;
  }
  function browse(){
    const ui=dialog('创作示例',`<div class="ps-specimens">${samples.map(([title,note,desc,j,k],i)=>`<button data-example="${i}">
      <img src="${art(j,k).preview}" alt=""><span><small>${note}</small><strong>${title}</strong>${desc}</span></button>`).join('')}</div>
      <p class="hint" id="psExampleHint">示例内容均为虚构。改动后自动保存为个人副本。</p>`,'','ps-examples');
    for(const btn of $$('[data-example]'))btn.onclick=async()=>{
      for(const b of $$('[data-example]'))b.disabled=true;
      try{
        const doc=await create(+btn.dataset.example);
        if(ui.active())await openDraft(doc,{practice:true});
      }catch(error){if(ui.active())$('psExampleHint').textContent=error.message;}
      finally{if(ui.active())for(const b of $$('[data-example]'))b.disabled=false;}
    };
  }
  return {browse,create,names:()=>samples.map(row=>row[0])};
})();
