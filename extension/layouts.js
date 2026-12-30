// A layout compiles to a normal papersail-1 HTML block. Only the local project retains
// the source fields. Reuse them only if they still describe the stored HTML.
const papersailLayouts=(()=>{
  const definitions=[
    ['masthead','杂志题头','标题与章节','#184b49',[
      ['series','栏目','岛屿手记'],['issue','期号','VOL. 01'],['title','主标题','沿着潮线去散步'],['subtitle','副标题','一场关于海岸的观察课']]],
    ['chapter','编号章节','标题与章节','#a55039',[
      ['number','编号','01'],['label','题签','CHAPTER'],['title','章节标题','我们在这里相遇']]],
    ['event','日期地点','活动信息','#285b83',[
      ['title','活动名称','海岸观察课'],['month','月份','五月'],['day','日期','18'],['time','时间','14:00 — 15:30'],['place','地点','海边书房']]],
    ['quote','大字引文','引用与重点','#83613b',[
      ['text','引文','把一次相遇，写成一段共同的记忆。',true],['source','出处','校园手记']]],
    ['profile','人物名片','引用与重点','#4f617d',[
      ['badge','题签','讲'],['name','姓名','主讲人姓名'],['role','身份','职务 · 所属单位'],['bio','简介','填写人物介绍或本次分享的相关信息。',true]]],
    ['timeline','活动流程','活动信息','#176b5c',[
      ['title','标题','活动流程'],['rows','时间与事项','13:00｜入场签到\n13:30｜主题分享\n14:30｜交流讨论',true]]],
    ['number','数据比例','引用与重点','#96513b',[
      ['label','指标名称','报名进度'],['percent','百分比（0–100）','72'],['note','说明','已报名 72 人 · 共 100 个名额']]],
    ['notice','提示卡片','活动信息','#2c6255',[
      ['label','标签','报名截止'],['title','重点信息','5 月 16 日 20:00'],['text','补充说明','请在截止时间前提交报名信息。',true]]],
    ['divider','留白分隔','分隔与署名','#35688a',[['text','分隔文字','间  奏']]],
    ['credits','双列署名','分隔与署名','#374658',[
      ['label','栏目','岛屿手记'],['issue','期号','VOL. 01'],['rows','分工与姓名','文字｜作者姓名\n摄影｜摄影姓名\n编辑｜编辑姓名',true]]]
  ];
  const all=definitions.map(([id,name,group,color,fields])=>({id,name,group,color,
    fields:fields.map(([key,label,sample,multiline])=>({key,label,sample,multiline:!!multiline}))}));
  const find=id=>all.find(x=>x.id===id);
  const examples=d=>Object.fromEntries(d.fields.map(f=>[f.key,f.sample]));
  const describe=()=>all.map(({id,name,fields})=>({id,name,
    fields:Object.fromEntries(fields.map(f=>[f.key,f.label+(f.key==='rows'?'，每行 左列｜右列':'')]))}));
  const pairRows=raw=>raw.split('\n').filter(x=>x.trim()).map(row=>{
    const split=row.search(/[|｜]/);
    if(split<1 || !row.slice(0,split).trim() || !row.slice(split+1).trim())
      throw Error('每行填写两列，用「｜」分开。');
    return [row.slice(0,split).trim(),row.slice(split+1).trim()];
  });
  function normalize({preset,values,color}){
    const d=find(preset);
    if(!d) throw Error('未知排版组件，请查看 list_components 的 layouts。');
    if(!values || typeof values!=='object' || Array.isArray(values) ||
      Object.keys(values).some(k=>!d.fields.some(f=>f.key===k))) throw Error('组件字段与版式不匹配。');
    if(color===undefined) color=d.color;
    if(typeof color!=='string'||!/^#[a-f0-9]{6}$/i.test(color)) throw Error('组件颜色应为 #RRGGBB。');
    const data={};
    for(const {key,label} of d.fields){
      const value=Object.hasOwn(values,key)?values[key]:'';
      if(typeof value!=='string'||value.length>5000||value.includes('\0')) throw Error(label+'需为 5000 字以内的文本。');
      data[key]=value.replace(/\r\n?/g,'\n').trim();
    }
    if(!Object.values(data).some(Boolean) && preset!=='divider') throw Error('请先填写组件内容。');
    if('rows' in data){
      if(!data.rows) throw Error('请至少填写一行。');
      if(pairRows(data.rows).length>50) throw Error('每个组件最多 50 行。');
    }
    if(preset==='number'&&(!/^\d{1,3}(\.\d{1,2})?$/.test(data.percent)||Number(data.percent)>100))
      throw Error('请输入 0 到 100 的百分比，最多两位小数。');
    return {preset,values:data,color};
  }
  const esc=s=>escapeHTML(s).replace(/\n/g,'<br>');
  function render({preset,color:c,values:v},classicCredits=false){
    const t=Object.fromEntries(Object.entries(v).map(([k,s])=>[k,esc(s)]));
    const box=(css,body)=>'<section style="box-sizing:border-box;max-width:100%;margin:12px 0 20px;text-indent:0;word-break:break-word;overflow-wrap:anywhere;line-height:1.65;font-size:15px;color:#253635;'+css+'">'+body+'</section>';
    const p=(text,css='')=>text?'<p style="margin:0;text-indent:0;'+css+'">'+text+'</p>':'';
    const table=rows=>'<table style="width:100%;table-layout:fixed;border:0;border-collapse:collapse"><tbody>'+rows+'</tbody></table>';
    const row=(l,r,width='30%',a='',b='')=>'<tr><td style="padding:0;vertical-align:middle;border:0;width:'+width+';'+a+'">'+l+'</td><td style="padding:0;vertical-align:middle;border:0;'+b+'">'+r+'</td></tr>';
    const sub='font-size:13px;color:#5a6a6c;';
    const bold='font-weight:650;line-height:1.45;font-size:19px;';
    const label='font-size:12px;letter-spacing:2px;';
    const pad='padding:18px 20px;';
    const rule='border-top:1px solid #dce5e2;';
    const pale='background-color:'+c+'0e;';
    const ink='color:'+c+';';
    const inv=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)).reduce((sum,x,i)=>sum+x*[.299,.587,.114][i],0)>155?'#152f32':'#ffffff';
    switch(preset){
      case 'masthead':return box(pad+'background-color:'+c+';color:'+inv+';',
        table(row(p(t.series,label),p(t.issue,label+'text-align:right;'),'57%'))+
        p(t.title,bold+'font-size:24px;margin-top:22px;letter-spacing:1px;')+
        p(t.subtitle,'font-size:13px;margin-top:7px;'));
      case 'chapter':return box(ink+'border-top:2px solid '+c+';padding-top:12px;',
        table(row(p(t.number,'font-size:38px;line-height:1.1;font-family:Georgia,serif;'),
          p(t.label,label)+p(t.title,bold+'color:#203536;'),'23%','','padding-left:8px;')));
      case 'event':return box(pale+pad, p(t.title,bold+'margin-bottom:13px;')+
        table(row(p(t.month,'font-size:13px;')+p(t.day,'font-family:Georgia,serif;font-size:36px;line-height:1.12;'),
          p(t.time,'font-weight:650;font-size:16px;')+p(t.place,sub+'margin-top:4px;'),'29%',
          ink+'text-align:center;padding-right:10px;','padding-left:16px;border-left:1px solid '+c+';')));
      case 'profile':return box(pad+'border:1px solid #dfe7e5;',
        table(row(p(t.badge,'font-size:19px;font-weight:600;padding:9px 3px;'),p(t.name,bold)+p(t.role,sub),
          '20%','text-align:center;background-color:'+c+';color:'+inv+';','padding-left:14px;'))+
        p(t.bio,'margin-top:12px;font-size:14px;line-height:1.85;'));
      case 'quote':return box('padding:10px 20px 13px;border-left:3px solid '+c+';'+pale,
        p('“',ink+'font-family:Georgia,serif;font-size:40px;line-height:1;height:24px;')+
        p(t.text,'font-size:17px;line-height:1.85;font-family:Georgia,Songti SC,SimSun,serif;')+
        p(t.source?'—　'+t.source:'',ink+'text-align:right;font-size:13px;margin-top:9px;'));
      case 'number': {
        const n=Number(v.percent);
        const bar='height:7px;line-height:1px;font-size:1px;background-color:';
        return box(pad+pale,p(t.label,sub)+p(t.percent+'%',ink+'font-family:Georgia,serif;font-size:35px;line-height:1.6;')+
          (n===0||n===100?'<section style="'+bar+(n?c:'#dfe6e3')+';">&nbsp;</section>':
          table(row('&nbsp;','&nbsp;',n+'%',bar+c+';',bar+'#dfe6e3;')))+p(t.note,sub+'margin-top:10px;'));
      }
      case 'divider':return box('text-align:center;'+ink,
        p('●　◐　○','font-size:12px;letter-spacing:3px;')+p(t.text,label+'margin-top:6px;'));
      case 'timeline':return box('padding:8px 10px;',p(t.title,bold+ink+'margin-bottom:12px;')+
        table(pairRows(v.rows).map(([l,r])=>row(esc(l),esc(r),'27%',rule+ink+'font-weight:600;padding:9px 8px 9px 0;vertical-align:top;',rule+'padding:9px 0 9px 8px;')).join('')));
      case 'notice':return box(pad+pale+'border-top:3px solid '+c+';',p(t.label,ink+label)+p(t.title,bold+'margin:7px 0;')+
        p(t.text,sub+'padding-top:10px;'+rule));
      case 'credits':
        if(!t.label&&!t.issue&&!classicCredits){
          return box('padding:13px 4px;border-top:2px solid '+c+';',
            table(pairRows(v.rows).map(([l,r])=>row(esc(l),esc(r),'36%',ink+'font-size:14px;font-weight:600;padding:3px 0;',
              'text-align:right;font-size:14px;padding:3px 0 3px 10px;')).join('')));
        }
        return box('padding:16px 4px;border-top:2px solid '+c+';',
        table(row(p(t.label,ink+'font-size:16px;font-weight:650;')+p(t.issue,sub+label),
          table(pairRows(v.rows).map(([l,r])=>row(esc(l),esc(r),'40%',sub+'padding:2px 6px;', 'text-align:right;font-size:13px;')).join('')),
          '40%','vertical-align:top;padding-right:5px;','border-left:1px solid #d8dfdd;padding-left:9px;')));
    }
  }
  function make(input){
    const layout=normalize(input);
    const b=parsePaperSailHtml(render(layout),{},{whole:true}).blocks[0];
    return {...b,layout};
  }
  const memo=new WeakMap();
  function source(b){
    if(b?.type!=='html'||!b.layout) return null;
    const cached=memo.get(b);
    if(cached && cached.html===b.html && cached.layout===b.layout) return cached.data;
    let data=null;
    try{
      const parsed=make(b.layout);
      if(!b.pictures?.length){
        const layout=parsed.layout;
        if(parsed.html===b.html)data=layout;
        // Previously saved two-column credits remain editable only if the
        // stored HTML still exactly matches the original rendering.
        else if(layout.preset==='credits' && !layout.values.label && !layout.values.issue &&
          parsePaperSailHtml(render(layout,true),{},{whole:true}).blocks[0]?.html===b.html)data=layout;
      }
    }catch{}
    memo.set(b,{html:b.html,layout:b.layout,data});
    return data;
  }
  return {all,find,examples,describe,make,render,source};
})();
