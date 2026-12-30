'use strict';
// This panel is only reachable from the local editor, never from the web view.
async function openConnectionCenter() {
  const api=window.papersail.connections;
  const panel=dialog(papersailCore.development?'AI 连接 · 纸帆 3':'AI 连接', '<section id="connectionSurface"><p class="message">正在读取本机设置…</p></section>',
    '<button id="agentToggle" class="flat"></button><span class="push"></span>'+
    '<button class="flat" id="exampleGallery">'+icon('Files')+'组件示例</button>'+
    '<button class="outline" id="runDiagnosis">'+icon('RefreshCw')+'本机检测</button>','connect-ui');
  const root=$('connectionSurface');
  const alive=panel.active;
  let active='codex',info,caps,busy=false,failed='',failure='',seq=0;
  const windows=window.papersail.windows;
  const quitHost=windows?'从任务栏托盘退出':'按 ⌘Q 退出';
  const quote=arg=>windows?"& '"+arg.replaceAll("'","''")+"'":"'"+arg.replaceAll("'","'\\''")+"'";
  const still=()=>alive()&&$('connectionReport');
  const call=async promise=>{
    const response=await promise;
    if (!response.ok) throw Error(response.error);
    return response.data;
  };
  const btn=(id,text,glyph='',cls='outline')=>'<button type="button" class="'+cls+'" id="'+id+'">'+(glyph?icon(glyph):'')+e(text)+'</button>';
  function feedback(text,error=false) {
    if(!still()) return;
    const report=$('connectionReport');
    report.textContent=text;
    report.classList.toggle('problem',error);
    report.hidden=!text;
  }
  function copy(id,value) {
    const button=$(id);
    if (!button) return;
    button.onclick=async()=>{
      if (button.disabled) return;
      const original=button.innerHTML;
      button.disabled=true;
      try {
        await navigator.clipboard.writeText(value);
        button.innerHTML=icon('Check')+'已复制';
        const result=$('copyResult');
        if(result && button.isConnected && ['copyVerify','copySetup','copyDemo'].includes(id)) {
          result.textContent='已复制。请在 '+result.dataset.host+' 的新会话里按 '+(windows?'Ctrl+V':'⌘V')+' 粘贴并发送。';
        }
        setTimeout(()=>{button.innerHTML=original;button.disabled=false;},1800);
      } catch {
        button.disabled=false;
        const pre=button.closest('.config-code')?.querySelector('pre');
        if(pre) window.getSelection().selectAllChildren(pre);
        else if(still()) {
          const box=document.createElement('pre');box.textContent=value;button.after(box);
          window.getSelection().selectAllChildren(box);
        }
        feedback('请按 '+(windows?'Ctrl+C':'⌘C')+' 复制已选中的文字。',true);
      }
    };
  }
  const snippet=(label,value,id)=>'<div class="config-code"><div><b>'+label+'</b>'+btn(id,'复制','Copy')+'</div><pre tabindex="0">'+e(value)+'</pre></div>';
  const record=id=>info.clients.find(c=>c.id===id);
  const names={other:'其他 AI',cli:'命令行',docs:'能力文档'};
  const nameOf=id=>record(id)?.name||names[id];
  const automatic=id=>id==='codex'||id==='workbuddy';
  function state(id) {
    const link=info.links[id],config=record(id)?.config;
    if(!link) return '';
    if(record(id)?.recovery==='blocked') return '待恢复';
    if(link.enabled){
      if(pausedAgent()) return '已暂停';
      if(automatic(id) && !link.manual && config==='moved') return '待更新';
      if(automatic(id) && !link.manual && config!=='matched') return '待设置';
      if(automatic(id) && !link.manual && record(id).skill!=='current') return '可更新';
      return link.verified?'已验证':'待验证';
    }
    if(config==='moved') return '待更新';
    if(config==='disabled') return '已停用';
    return '未连接';
  }
  function documentation() {
    return '<h3>能力文档</h3><p>纸帆 '+e(info.version)+' · '+info.tools.length+' 个工具</p>'+
      (caps?'<p>'+e(caps.compatibility.scope)+'</p><p>可用组件　'+caps.components.effects.map(x=>e(x.name)).join('、')+
        '</p><p>不开放生成　'+caps.compatibility.blocked.map(x=>e(x.name)).join('、')+'</p>'+
        '<details><summary>排版、HTML、素材与预览参数</summary><pre>'+e(JSON.stringify(caps,null,2))+'</pre></details>':
        '<p>点「本机检测」可查看当前的排版参数与微信兼容范围。</p>')+
      info.tools.map(t=>'<details><summary><code>'+e(t.name)+'</code><small>'+(t.annotations.readOnlyHint?'读取':'操作')+'</small></summary><p>'+
        e(t.description)+'</p><pre>'+e(JSON.stringify(t.inputSchema,null,2))+'</pre></details>').join('');
  }
  const scope='<p class="access-note">连接后可读写本机全部稿件、整理文件夹、查询和新建样刊。内容可能交给所选模型处理。AI 无法操作微信后台。</p>';
  function select(id) {
    active=id;
    const panel=$('connectionPanel');
    panel.scrollTop=0;
    root.querySelectorAll('[data-connect]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.connect===id)));
    if(id==='docs'){panel.innerHTML=documentation();return;}
    const client=record(id),name=nameOf(id),auto=automatic(id),link=info.links[id];
    const enabled=link.enabled,status=state(id),verified=status==='已验证',paused=pausedAgent();
    const config=client?.config,cli=id==='cli',needsSetup=auto && enabled && ['待设置','待更新','可更新'].includes(status);
    const header='<div class="connect-heading"><h3>'+e(name)+'</h3><span class="connect-chip'+(verified?' verified':'')+'">'+status+'</span></div>';
    const disconnect=enabled?btn('disconnectPaperSail','断开连接','','flat disconnect'):'';
    const cmd=quote(info.command);
    const probe=cmd+" get_capabilities --json '{}'";
    const manualPreview=info.isolated&&!cli;
    const alias=info.connector;
    const snippetText=client?.snippet||info.configJson;
    const service='纸帆 3（'+alias+'）';
    const verify='请用'+service+'连接器调用 get_capabilities，告诉我纸帆版本和工具数量。只验证连接，不读取或修改稿件。';
    const manual='请帮我配置本机'+service+'的 MCP 服务。先检查现有文件是否完整。仅设置 '+alias+'，已配置时核对启动路径，不要重复添加。只合并这一条，保留其他服务与设置。文件格式错误、服务已停用、有其他同名服务时，先停下告诉我原因。\n'+snippetText+
      (manualPreview?'\n保留原有 papersail 服务和 Skills。纸帆 3 的技能说明可从 '+info.skillPath+(windows?'\\':'/')+'SKILL.md 读取，无需安装。':auto?'\n纸帆已经内置排版技能，不要另外下载。':'')+'\n完成后告诉我怎样在新会话中验证连接。';
    const problem=failed===id && failure;
    const launch=client?.host?btn('launchHost','打开 '+client.host,'ExternalLink','flat host-link'):'';
    const label=auto?'连接 '+name:cli?'启用命令行':'启用此连接';
    const flow=(items)=>'<ol class="connect-steps">'+items.map(([head,detail])=>
      '<li><div><b>'+e(head)+'</b><small>'+e(detail)+'</small></div></li>').join('')+'</ol>';
    const step=id==='workbuddy'?'保存手头工作，'+quitHost+'并重开 WorkBuddy。再到「发现 → 插件 → 我的 → 添加 → 自定义连接器」找到'+service+'，核对来源后点「信任」并确认已启用。':
      client?.host==='ChatGPT'?'打开 ChatGPT，进入 Codex 后新建会话。':'在 '+name+' 中新建会话。';
    const example='请使用'+service+'新建一篇演示推文，自由决定内容和排版。只创建新稿，保留已有稿件。完成后告诉我稿件标题。';
    const testButton=btn('copyVerify','复制验证指令','Copy',verified?'outline':'primary');
    const setupButton=btn('copySetup','复制设置指令','Copy','primary');
    const actions=content=>'<div class="connect-actions">'+content+'</div>';
    const needsManual=enabled&&!cli&&!verified&&(!auto||link.manual);
    const advancedStart=auto&&!enabled&&!problem&&!manualPreview;
    const recovery=client?.recovery;
    const blocked=recovery==='blocked';
    const notice=recovery==='restored'?'上次设置中断，纸帆已撤回那次改动。':
      recovery==='modified'?'上次设置中断。检测到其他改动，已保留当前文件。请核对后再连接。':'';
    let main='';
    if (blocked) {
      main='<div class="connect-error" role="alert">'+icon('CircleAlert')+
        '<div><b>上次设置还未恢复</b><p>纸帆暂时无法核对或还原文件。请关闭其他正在设置此连接的窗口，检查 '+e(name)+' 的配置目录能否读写，再重试。</p></div></div>'+
        '<p>重试只处理上次中断的设置，不会启用新连接。</p>'+
        actions(btn('retryRecovery','重试恢复','RefreshCw','primary')+disconnect);
    } else if (paused) {
      main='<p class="connect-intro">全部 AI 连接已暂停</p><p>点左下角「恢复全部连接」，原来的连接就能继续使用。</p>'+disconnect;
    } else if(problem) {
      main='<div class="connect-error" role="alert">'+icon('CircleAlert')+
        '<div><b>暂时无法连接</b><p>'+e(problem)+'</p></div></div>'+
        '<p>检查后可重试，或启用手动连接，把设置指令交给 '+e(name)+'。</p>'+scope+
        actions(btn('connectPaperSail','重新连接','RefreshCw','primary')+btn('manualPaperSail','启用手动连接')+disconnect);
    } else if(manualPreview&&!enabled) {
      main='<h4>为纸帆 3 单独连接 '+e(name)+'</h4>'+
        '<p>保留原有纸帆连接。先把纸帆 3 放到固定位置，移动后需要更新路径。</p>'+
        flow([['启用本机连接','只开放这份公开版的稿件库。'],['把设置指令发给 '+name,'使用独立名称 '+e(alias)+'。完成后新建会话，验证版本和工具数量。']])+
        scope+actions(btn('connectPaperSail','启用并查看设置指令','','primary'));
    } else if(!enabled || needsSetup) {
      const headline=config==='moved'?'纸帆的安装位置已更改':
        config==='disabled'?'此连接在 '+name+' 中已停用':config==='different'?'请先核对已有的同名服务':
        config==='unknown'?'暂时无法读取 '+name+' 的设置':needsSetup?'更新本机连接':
        auto?'在 '+name+' 里直接使用稿件库':cli?'通过本机终端使用纸帆':'通过 MCP 接入纸帆';
      const intro=config==='disabled'?'请先在 '+name+' 中启用纸帆连接器，再回到这里重新连接。':
        config==='different'?'已有同名服务时，纸帆会先检查来源，保留其他程序的设置。':
        config==='moved'?'连接路径将改为当前纸帆的位置。更新后请重开 '+name+' 并验证连接。':
        auto?(!client.installed&&config==='missing'?'未在常用位置找到 '+name+'。请先安装并打开应用，再连接纸帆。':
          '可以查找稿件、创建副本、插入图片和调整排版。'):
        cli?'同一 '+(windows?'Windows':'Mac')+' 用户下的本地程序都能使用这个入口。无需另装 Node.js。':
          '确认应用支持本机 stdio 服务。启用后可复制设置指令。';
      const title=auto&&['moved','legacy'].includes(config)?'更新并连接':needsSetup?'更新连接':label;
      main='<h4>'+e(headline)+'</h4><p>'+e(intro)+'</p>'+
        (auto?flow([['连接本机应用','纸帆会自动设置连接并安装内置技能，更改前备份当前设置。'],
          ['在 '+name+' 里验证',id==='workbuddy'?'在 WorkBuddy 里确认信任，再发一条验证指令。':'连接后复制一条指令，到新会话中发送。']]):'')+
        scope+actions(btn('connectPaperSail',title,'','primary')+disconnect);
    } else if(verified) {
      main='<div class="verified-summary">'+icon('CircleCheck')+'<span><b>已收到 '+(cli?'命令行':e(name))+' 的验证请求</b><small>上次验证　'+
        e(new Date(link.verified).toLocaleString('zh-CN',{hour12:false}))+'</small></span></div>'+
        '<h4>现在可以直接处理稿件了</h4><p>可以查找手写稿、创建副本或调整排版。新稿会出现在稿件库，原稿改动前会保留上一版。</p>'+
        (cli?snippet('再次验证',probe,'copyProbe'):
          '<p>想试一次？复制体验指令，在 '+e(name)+' 的新会话中发送。只会要求创建一篇演示稿。</p>'+
          actions(btn('copyDemo','复制体验指令','Copy','primary')+launch+testButton)+
          '<div id="copyResult" role="status"></div>')+
        '<p class="access-note">已开放本机稿件库。断开后保留应用设置和技能。</p>'+disconnect;
    } else if(cli) {
      main='<h4>在 '+(windows?'PowerShell':'终端')+' 验证</h4><p>复制并执行下方命令，纸帆收到查询后会自动更新状态。</p>'+snippet('查询版本',probe,'copyProbe')+disconnect;
    } else {
      main='<h4>'+(needsManual?'在应用中完成设置':'最后一步，在 '+e(name)+' 里验证')+'</h4>'+
        (needsManual?'<p>将设置指令交给 '+e(name)+'，保留其他连接。'+(manualPreview?'请确认连接名为 '+e(alias)+'。':'')+(id==='workbuddy'?''+quitHost+'并重开 WorkBuddy，找到纸帆 3（'+e(alias)+'），核对来源后点「信任」并确认已启用。':'')+'设置完成后新建会话，再发送验证指令。</p>':
        flow([[id==='workbuddy'?'重开 WorkBuddy 并确认连接':'打开新会话',step],
          [id==='workbuddy'?'新建任务，粘贴并发送验证指令':'粘贴并发送验证指令','只查询纸帆版本和工具数量。成功后这里会自动显示验证时间。']]))+
        actions(needsManual?setupButton+btn('copyVerify','复制验证指令','Copy'):testButton+launch)+
        '<div id="copyResult" role="status"></div>'+
        '<details class="verify-help"><summary>没有收到验证结果？</summary><p>'+
        (id==='workbuddy'?'在「发现 → 插件 → 我的 → 添加 → 自定义连接器」查看'+e(service)+'。若列表没有更新，先保存手头工作，'+quitHost+'并重开 WorkBuddy，再确认信任并启用。':'确认应用中已启用'+e(service)+'。必要时完全退出并重开应用。')+
        '在新会话中重试，仍无响应可点「本机检测」。</p></details>'+disconnect;
    }
    const extra=cli?snippet('工具清单',cmd+' tools','copyTools')+snippet('参数示例',cmd+' create_article --help','copyHelp'):
      '<p>只更新'+e(service)+'条目，保留其他连接。'+(advancedStart?'先启用手动连接，再复制指令。':'')+'</p>'+
      (advancedStart?actions(btn('manualPaperSail','启用手动连接')):!needsManual?actions(btn('copySetup','复制设置指令','Copy')):'')+
      snippet(id==='codex'?'MCP · TOML':'MCP · JSON',snippetText,'copyMcp')+
      snippet('技能位置',info.skillPath,'copySkillPath');
    panel.innerHTML=header+(notice?'<p class="recovery-note" role="status">'+notice+'</p>':'')+main+(!paused&&!blocked&&config!=='conflict'&&(!manualPreview||enabled)?'<details class="advanced"><summary>'+(cli?'更多命令':'手动设置')+'</summary>'+extra+'</details>':'');
    if ($('retryRecovery')) on('retryRecovery',()=>task(async()=>{
      failed='';
      try {await call(api.recover(id));}
      catch {feedback('暂时无法恢复。请检查权限并保留原文件和备份，稍后重试。',true);return;}
      await refresh();
      if(alive()) ($('connectPaperSail')||$('copyVerify'))?.focus();
    }));
    if ($('launchHost')) on('launchHost',async()=>{
      try {await call(api.launch(id));} catch(err){feedback(err.message,true);}
    });
    if ($('copyResult')) $('copyResult').dataset.host=name;
    copy('copyDemo',example);copy('copyVerify',verify);copy('copySetup',manual);copy('copyMcp',snippetText);copy('copySkillPath',info.skillPath);
    copy('copyProbe',probe);copy('copyTools',cmd+' tools');copy('copyHelp',cmd+' create_article --help');
    for(const [key,operation] of [['connectPaperSail','connect'],['manualPaperSail','manual'],['disconnectPaperSail','disconnect']]) {
      if ($(key)) on(key,()=>change(id,operation));
    }
  }
  function draw() {
    const nav=id=>'<button data-connect="'+id+'">'+e(nameOf(id))+
      (state(id)?'<small class="'+(state(id)==='已验证'?'match':'')+'">'+state(id)+'</small>':'')+'</button>';
    root.innerHTML='<div class="link-body"><nav aria-label="选择 AI 工具">'+['codex','workbuddy','claude','other'].map(nav).join('')+
      '<hr>'+nav('cli')+nav('docs')+'</nav><section id="connectionPanel"></section></div><div id="connectionReport" role="status" hidden></div>';
    for (const b of root.querySelectorAll('[data-connect]')) b.onclick=()=>{failed='';feedback('');select(b.dataset.connect);};
    $('agentToggle').hidden=!pausedAgent()&&!Object.values(info.links).some(link=>link.enabled);
    $('agentToggle').textContent=pausedAgent()?'恢复全部连接':'暂停全部连接';
    select(active);
  }
  async function refresh() {
    const n=++seq;
    const data=await call(api.inspect());
    if (!alive()||n!==seq) return;
    if (!info) {
      const autoClients=data.clients.filter(c=>automatic(c.id));
      active=autoClients.find(c=>c.recovery==='blocked')?.id ||
        autoClients.find(c=>['modified','restored'].includes(c.recovery))?.id ||
        autoClients.find(c=>data.links[c.id].enabled&&!data.links[c.id].verified)?.id ||
        autoClients.find(c=>c.installed)?.id || active;
    }
    info=data;draw();
  }
  async function task(fn) {
    if (busy || !alive()) return;
    busy=true;
    const buttons=Array.from(modal.querySelectorAll('button:not(#close)'));
    buttons.forEach(b=>b.disabled=true);
    try {await fn();}
    catch(err) {
      if(!alive()) return;
      if (!info) {
        root.textContent='无法读取本机设置。请点「本机检测」重试。';
        return;
      }
      feedback(err.message,true);
    } finally {
      busy=false;buttons.forEach(b=>b.disabled=false);
      if (changedWhileBusy && alive()) {changedWhileBusy=false;task(refresh);}
    }
  }
  function change(id,op) {
    return task(async()=>{
      failed='';
      const off=op==='disconnect';
      feedback(off?'正在断开…':'正在设置本机连接…');
      try {await call(off?api.disconnect(id):api.connect(id,op==='manual'));}
      catch(err) {
        if(!alive()) return;
        if(off||!automatic(id)) throw err;
        failed=id;
        failure=err.message.replace('请打开「手动设置」查看本机配置，其他连接保持原样。','原有设置已保留。');
        await refresh();
        if(alive()) ($('retryRecovery')||$('connectPaperSail'))?.focus();
        return;
      }
      await refresh();
      if(!alive()) return;
      if(off) feedback('已断开此连接。已安装的技能和本机设置保留，可随时重新连接。');
      else ($('copySetup')?.offsetParent?$('copySetup'):$('copyVerify')||$('copyProbe'))?.focus();
    });
  }
  on('agentToggle',()=>{
    if (!info||busy) return;
    localStorage.setItem('papersail-agent-paused',pausedAgent()?'no':'yes');
    draw();
  });
  on('runDiagnosis',()=>task(async()=>{
    if(!info) await refresh();
    if(pausedAgent()) return feedback('请先恢复全部连接。');
    feedback('正在检测本机接口…');
    caps=await call(api.diagnose());
    await refresh();
    feedback('本机接口正常，共 '+caps.tools.length+' 个工具。各应用的验证状态单独显示。');
  }));
  on('exampleGallery',()=>task(()=>call(api.examples())));
  let changedWhileBusy=false;
  const unsubscribe=api.onVerified(()=>{
    if (!alive()) return;
    if (busy) changedWhileBusy=true;
    else task(refresh);
  });
  panel.onDispose(unsubscribe);
  await task(refresh);
}
