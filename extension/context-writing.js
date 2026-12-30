// Editing affordances are outside the ProseMirror DOM. All text changes go
// through the shared editor or the host's existing undoable insert actions.
window.paperContextWriting=(()=>{
  const writing=window.papersailWriting
  const article=document.getElementById('article')
  const scroll=document.getElementById('scroll')
  let bar,menu,frame=0,dragging=false,composition=false,ignored='',sampleTimer,placeMenu
  const marks=[
    ['bold','Bold','加粗'],['italic','Italic','斜体'],
    ['underline','Underline','下划线'],['highlight','Highlighter','高亮']
  ]
  const structure=[
    ['h2','Heading2','章节标题'],['h3','Heading3','小标题'],['quote','Quote','引文'],
    ['bullet','List','项目列表'],['number','ListOrdered','编号列表']
  ]
  const inserts=[
    ['h2','Heading2','章节标题','h2 biaoti chapter'],
    ['h3','Heading3','小标题','h3 biaoti subtitle'],
    ['quote','Quote','引文','引言 引用 quote yinyan'],
    ['bullet','List','项目列表','无序 list bullet liebiao'],
    ['number','ListOrdered','编号列表','有序 number 123 bianhao'],
    ['arrange','LayoutTemplate','组合排版','时间轴 编号章节 重点卡片 人物名片 图文特写 转换 transform zuhe'],
    ['image','ImagePlus','本地图片','相册 插图 photo picture image tupian'],
    ['interactive','LayoutTemplate','组件库','组图 layout component zujian'],
    ['date','CalendarDays','日期卡片','活动 时间 date calendar riqi'],
    ['html','FileCode2','HTML 版式','html 导入 daoru'],
    ['p','Pilcrow','正文','段落 paragraph zhengwen'],
    ['parts','Folder','我的组件','自定义 我的组件 parts'],
    ['compare','Files','试排版式','排版 设计 预览 compare shipai']
  ]
  const stamp=c=>[c.articleId,c.from,c.to,c.blockId].join(':')
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
  function clearSample() {
    clearTimeout(sampleTimer)
    bar?.querySelector('#writingSample')?.remove()
  }
  // Show the actual article renderer on a temporary sample. A short dwell
  // avoids flashing previews as the pointer moves between toolbar actions.
  function preview(event) {
    clearSample()
    const btn=event.target.closest('button')
    const action=btn?.dataset.writingAction
    if (!structure.some(([key])=>key===action)) return
    sampleTimer=setTimeout(()=>{
      if (bar.hidden) return
      const info=writing.context()
      const kind=info?.sameKind===action?'p':action
      const result=writing.previewSelection(kind)
      if (!result) return
      const paper=document.createElement('div')
      paper.id='writingSample'
      paper.setAttribute('aria-hidden','true')
      const position=result.extracted?'只转换选中文字':info.blockIds.length>1?
        '应用到 '+info.blockIds.length+' 段':'应用到整段'
      const caption=document.createElement('div')
      caption.className='ws-label'
      caption.textContent=btn.title+' · '+position
      const content=document.createElement('div')
      content.className='ws-example'
      content.innerHTML=result.items.map(item=>articleBlock(draft,item,'read')).join('')
      paper.append(caption,content)
      bar.append(paper)
      const bounds=bar.getBoundingClientRect()
      const left=clamp(bounds.x+(bounds.width-paper.offsetWidth)/2,8,innerWidth-paper.offsetWidth-8)
      const rect=getSelection()?.rangeCount && getSelection().getRangeAt(0).getBoundingClientRect()
      const below=Math.max(bounds.bottom,rect?.bottom||0)+8
      const above=Math.min(bounds.top,rect?.top||Infinity)-paper.offsetHeight-8
      // For long selections, keep the panel next to the controls.
      const top=above>8?above:below+paper.offsetHeight<innerHeight-8?below:
        clamp(bounds.bottom+8,8,innerHeight-paper.offsetHeight-8)
      paper.style.left=Math.round(left)+'px'
      paper.style.top=Math.round(top)+'px'
    },210)
  }
  function close() {
    clearSample()
    cancelAnimationFrame(frame)
    frame=0
    if (bar) bar.hidden=true
    const opened=menu
    menu=null
    placeMenu=null
    opened?.remove()
  }
  function apply(action) {
    clearSample()
    const info=writing.context()
    if (!info || info.composing) return
    if (action==='arrange') return window.paperTransform?.open()
    if (action==='card') return papersailComponents.fromSelection()
    if (!info.textOnly) return
    if (info.blockId!==selected) selectBlock(info.blockId)
    if (marks.some(mark=>mark[0]===action)) writing.format(action)
    else if (action==='number' || action==='bullet') writing.blockCommand(action)
    else if (['h2','h3','quote','p'].includes(action))
      writing.transformSelection(info.sameKind===action?'p':action)
    refresh()
  }
  function ensureBar() {
    if (bar) return
    bar=document.createElement('div')
    bar.id='writingContext'
    bar.setAttribute('role','toolbar')
    bar.setAttribute('aria-label','选中文字后排版')
    bar.hidden=true
    const buttons=items=>items.map(([name,glyph,label])=>
      '<button type="button" tabindex="-1" data-writing-action="'+name+'" title="'+label+
      '" aria-label="'+label+'">'+icon(glyph)+'</button>').join('')
    bar.innerHTML=buttons(marks)+'<i aria-hidden="true"></i>'+buttons(structure)+
      '<i aria-hidden="true"></i><button id="writingCard" type="button" tabindex="-1" '+
      'data-writing-action="card" aria-haspopup="dialog" title="将选中文字转为卡片" aria-label="将选中文字转为卡片">'+
      icon('FileText')+'<span>转卡片</span></button><button id="writingArrange" type="button" tabindex="-1" '+
      'data-writing-action="arrange" aria-label="组合排版" title="组合排版">'+icon('LayoutTemplate')+'<span>组合</span></button>'
    for (const btn of bar.querySelectorAll('button')) {
      btn.addEventListener('pointerenter',preview)
      btn.addEventListener('focus',preview)
      btn.addEventListener('pointerleave',clearSample)
      btn.addEventListener('blur',clearSample)
    }
    bar.addEventListener('mousedown',e=>e.preventDefault())
    bar.addEventListener('click',e=>{
      const btn=e.target.closest('button')
      if (btn) apply(btn.dataset.writingAction)
    })
    bar.addEventListener('keydown',e=>{
      const dirs={ArrowLeft:-1,ArrowRight:1}
      if (!(e.key in dirs) && !['Home','End','Tab','Escape'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.key==='Escape'||e.key==='Tab') {
        article.focus({preventScroll:true})
        dismissBar()
        return
      }
      const buttons=Array.from(bar.querySelectorAll('button:not([hidden])'))
      const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:
        (buttons.indexOf(e.target)+dirs[e.key]+buttons.length)%buttons.length
      buttons[next].focus({preventScroll:true})
    })
    document.body.append(bar)
  }
  function dismissBar(){
    // Undo can restore a selection before the next frame shows its toolbar.
    // Remember Escape for that selection even when the bar is still hidden.
    if (menu || composition || dragging) return false
    const info=writing.context()
    if (!info || info.empty || info.composing || ignored===stamp(info)) return false
    if (!info.textOnly && (info.blockIds.length<2 || !window.paperTransform)) return false
    ignored=stamp(info)
    clearSample()
    if (bar) bar.hidden=true
    return true
  }
  let lastSelection=''
  function updateBar() {
    frame=0
    window.paperSelection?.scheduleBrush()
    const selectedInfo=writing.context()
    const key=selectedInfo&&!selectedInfo.empty?stamp(selectedInfo):''
    if(lastSelection!==key&&!composition&&!selectedInfo?.composing){
      lastSelection=key
      if(draft&&!shelf.visible()&&!document.querySelector('#psComparison,dialog[open]'))
        window.paperStudio?.inspect(current())
    }
    if (!article || menu || dragging || composition || document.querySelector('#psComparison,#psHeadingMenu') || document.querySelector('dialog[open]') ||
        (document.activeElement!==article && !bar?.contains(document.activeElement))) {
      if (bar) bar.hidden=true
      return
    }
    const info=writing.context()
    if (!info || info.empty || info.composing ||
        (!info.textOnly && (info.blockIds.length<2 || !window.paperTransform)) || ignored===stamp(info)) {
      if (bar) bar.hidden=true
      if (info?.empty) ignored=''
      return
    }
    ignored=''
    const sel=getSelection()
    if (!sel?.rangeCount || sel.isCollapsed || !article.contains(sel.anchorNode) ||
      !article.contains(sel.focusNode)) {
      if (bar && !bar.contains(document.activeElement)) bar.hidden=true
      return
    }
    const area=scroll.getBoundingClientRect()
    const range=sel.getRangeAt(0)
    const rects=Array.from(range.getClientRects()).filter(r=>r.width>1 && r.height>1 &&
      r.bottom>area.top && r.top<area.bottom && r.left<area.right && r.right>area.left)
    if (!rects.length) { if (bar) bar.hidden=true; return }
    ensureBar()
    bar.hidden=false
    for (const child of bar.children) {
      if (child.id==='writingSample') continue
      child.hidden=child.id==='writingCard'?!writing.canCard(info):
        child.id==='writingArrange'?!window.paperTransform:!info.textOnly
    }
    const first=rects[0],last=rects.at(-1)
    const {width,height}=bar.getBoundingClientRect()
    const above=first.top-height-9
    const anchor=above>area.top ? first : last
    const top=above>area.top ? above : clamp(last.bottom+9,area.top+3,area.bottom-height-5)
    const left=clamp((anchor.left+anchor.right-width)/2,8,innerWidth-width-8)
    bar.style.top=Math.round(top)+'px'
    bar.style.left=Math.round(left)+'px'
    for (const button of bar.querySelectorAll('button')) {
      const name=button.dataset.writingAction
      if (name==='arrange' || name==='card') continue
      const kind=info.sameKind===name
      const pressed=kind || document.getElementById(name)?.getAttribute('aria-pressed')==='true' ||
        (name==='number' && /^\d{1,3}[.、] /.test(current()?.text))
      button.setAttribute('aria-pressed',String(!!pressed))
      if (['quote','h2','h3'].includes(name))
        button.title=kind?'转回正文':button.getAttribute('aria-label')
    }
  }
  function refresh() {
    if (bar) clearSample()
    if (!frame && !menu) frame=requestAnimationFrame(updateBar)
  }
  function openSlash(anchor=writing.cursorRect()) {
    const info=writing.context()
    if (!anchor || !info?.empty || info.composing || composition || !info.textOnly) return false
    close()
    const container=document.createElement('section')
    container.id='writingSlash'
    container.setAttribute('aria-label','插入内容')
    container.innerHTML='<label>'+icon('Search')+
      '<input type="text" aria-label="搜索插入命令" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="slashChoices" placeholder="查找功能或组件">'+
      '<kbd>esc</kbd></label><div id="slashChoices" role="listbox" aria-label="可用命令"></div>'+
      '<p role="status" hidden>未找到命令，试试「标题」或「图片」</p>'
    menu=container
    document.body.append(container)
    const input=container.querySelector('input')
    const list=container.querySelector('#slashChoices')
    const options=inserts.filter(([id])=>id==='arrange'?!!window.paperTransform:
      !['compare','parts'].includes(id)||typeof window.paperStudio?.[id]==='function')
    let active=0,composing=false
    function place(){
      anchor=writing.cursorRect()||anchor
      const box=container.getBoundingClientRect()
      const top=anchor.bottom+7, above=anchor.top-7
      const down=innerHeight-top>box.height+8 || innerHeight-top>=above
      list.style.maxHeight=Math.max(64,Math.min(319,(down?innerHeight-top:above)-65))+'px'
      container.style.left=clamp(anchor.left-12,9,innerWidth-box.width-9)+'px'
      container.style.top=clamp(down?top:above-container.offsetHeight,8,innerHeight-container.offsetHeight-8)+'px'
    }
    function activate(index) {
      const items=list.children,n=items.length
      if (!n) {input.removeAttribute('aria-activedescendant');return}
      active=(index+n)%n
      for (let i=0;i<n;i++) items[i].setAttribute('aria-selected',String(i===active))
      input.setAttribute('aria-activedescendant',items[active].id)
      items[active].scrollIntoView({block:'nearest'})
    }
    function filter() {
      const query=input.value.trim().toLowerCase()
      list.innerHTML=options.filter(([id,_,name,keys])=>(id+' '+name+' '+keys).toLowerCase().includes(query))
        .map(([id,glyph,label])=>'<button type="button" role="option" tabindex="-1" id="insert-'+id+
          '" data-cmd="'+id+'">'+icon(glyph)+'<span>'+label+'</span><kbd>↵</kbd></button>').join('')
      container.querySelector('p').hidden=!!list.childElementCount
      list.hidden=!list.childElementCount
      place()
      activate(0)
    }
    function finish(cmd) {
      if (menu!==container || composing) return
      close()
      const now=writing.context()
      if (!now || stamp(now)!==stamp(info) || now.composing) return
      article.focus({preventScroll:true})
      if (!cmd) return
      if (cmd==='date') papersailWorkspace.dateCard()
      else if (cmd==='interactive') openLab()
      else if (cmd==='html') openHtmlImport()
      else if (cmd==='image') pickImages('insert')
      else if (cmd==='parts' || cmd==='compare') window.paperStudio[cmd]()
      else if (cmd==='literal') writing.insertSlash()
      else if (cmd==='p' || cmd===info.sameKind) writing.blockCommand('kind',cmd)
      else apply(cmd)
    }
    input.addEventListener('compositionstart',()=>{composing=true})
    input.addEventListener('compositionend',()=>{composing=false;filter()})
    input.addEventListener('input',()=>{if(!composing)filter()})
    input.addEventListener('keydown',event=>{
      event.stopPropagation()
      if (event.isComposing || composing || event.keyCode===229) return
      const key=event.key
      if (key==='Escape'||key==='Tab'||(key==='Backspace'&&!input.value)) finish()
      else if (key==='/' && !input.value) finish('literal')
      else if (key==='Enter') {if (list.children[active]) finish(list.children[active].dataset.cmd)}
      else if (key==='ArrowDown'||key==='ArrowUp') activate(active+(key==='ArrowDown'?1:-1))
      else return
      event.preventDefault()
    })
    list.addEventListener('mousedown',e=>e.preventDefault())
    list.addEventListener('pointermove',event=>{
      const btn=event.target.closest('button')
      if (btn && list.children[active]!==btn) activate(Array.from(list.children).indexOf(btn))
    })
    list.addEventListener('click',event=>{
      const btn=event.target.closest('button')
      if (btn) finish(btn.dataset.cmd)
    })
    placeMenu=place
    filter()
    input.focus({preventScroll:true})
    return true
  }
  document.addEventListener('selectionchange',refresh)
  document.addEventListener('focusin',e=>{
    if(menu && !menu.contains(e.target)) close()
    refresh()
  })
  document.addEventListener('pointerdown',e=>{
    if (menu && !menu.contains(e.target)) close()
    if (article?.contains(e.target)) {
      dragging=true
      ignored=''
      if (bar) bar.hidden=true
    } else if (!bar?.contains(e.target) && bar) bar.hidden=true
  },true)
  for (const event of ['pointerup','pointercancel']) document.addEventListener(event,()=>{
    if (dragging) {dragging=false;refresh()}
  },true)
  article?.addEventListener('compositionstart',()=>{composition=true;close()})
  article?.addEventListener('compositionend',()=>{composition=false;refresh()})
  article?.addEventListener('keydown',e=>{
    if (e.isComposing || e.defaultPrevented) return
    if (e.key==='Escape' && dismissBar()) e.preventDefault()
    else if (bar && !bar.hidden && e.altKey && e.key==='F10') {
      bar.querySelector('button:not([hidden])').focus({preventScroll:true})
      e.preventDefault()
    }
  })
  function reposition(){
    // Enter can queue a scroll right before the slash command is opened.
    // Re-anchor the search without dropping typed characters or focus.
    if(menu) {placeMenu?.();return}
    refresh()
  }
  scroll?.addEventListener('scroll',reposition,{passive:true})
  window.addEventListener('resize',reposition)
  window.addEventListener('blur',()=>{dragging=false;close()})
  return {refresh,openSlash,close}
})()
