// Compositions are a layer over native blocks. Persist only a group id and a
// known layout name. Re-render from current text and original assets, never a
// copy of the selected HTML, so edits survive both regrouping and removal.
window.paperTransform=(()=>{
  'use strict'
  const kinds={
    timeline:['时间轴','按顺序串起每一段','Clock3'],
    chapters:['编号章节','随段落顺序自动编号','ListOrdered'],
    cards:['重点卡片','每段一张，保留文字样式','LayoutTemplate'],
    portrait:['人物名片','照片与介绍排成一张卡片','Image'],
    story:['图文特写','完整保留图片宽度与图注','Images'],
    photoLeft:['图左文右','左放照片，右侧排文字','PanelLeft'],
    photoRight:['文左图右','左排文字，右侧放照片','PanelRight']
  }
  const maxBlocks=50
  const side=kind=>kind==='photoLeft'||kind==='photoRight'
  const groupKey=b=>{
    const a=b?.arrangement
    return a && typeof a.kind==='string' && Object.hasOwn(kinds,a.kind) &&
      typeof a.group==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(a.group) ? a.kind+'/'+a.group : null
  }
  const ordinary=b=>b && isText(b) && !photoSlot(b)
  const eligible=b=>ordinary(b)||b?.type==='image'
  function span(items,index) {
    const group=groupKey(items[index])
    let start=index,end=index
    if (group) {
      while (start>0 && index-start<maxBlocks && groupKey(items[start-1])===group) start--
      while (end-index<maxBlocks && groupKey(items[end+1])===group) end++
    }
    return {start,end}
  }
  // Keep one ProseMirror node per source block. The picture occupies as many
  // grid rows as there are paragraphs, even when it follows them in the model.
  // The rules contain only fixed integers, no manuscript IDs or user CSS.
  const gridRows=document.createElement('style')
  gridRows.textContent=Array.from({length:maxBlocks-1},(_,i)=>
    '#article>.block:has(>[data-tf-rows="'+(i+1)+'"]){grid-row:span '+(i+1)+'}').join('\n')
  document.head.append(gridRows)
  function spread(doc,b,mode) {
    const bare=item=>articleBlock(doc,{...item,arrangement:undefined},mode)
    const at=doc.blocks.indexOf(b)
    if (at<0||!groupKey(b)) return bare(b)
    const {start,end}=span(doc.blocks,at)
    const range=doc.blocks.slice(start,end+1)
    // A deletion or a move can leave part of a former layout isolated.
    // Always show the remaining content, never hide it behind a missing photo.
    if (range.length<2||range.length>maxBlocks||!range.every(eligible)||
        range.filter(item=>item.type==='image').length!==1) return bare(b)
    const left=b.arrangement.kind==='photoLeft'
    const photoPadding='padding:0 '+(left?'4px 0 0':'0 0 4px')+';'
    if (mode==='edit') {
      const photo=b.type==='image'
      const rows=photo?' data-tf-rows="'+(range.length-1)+'"':''
      const position=(photo===left?'left':'right')+(photo?'-photo':'-text')
      return '<section data-tf-column="'+position+'"'+rows+' style="'+(photo?photoPadding:'')+'">'+bare(b)+'</section>'
    }
    if (at!==start) return ''
    const picture=range.find(item=>item.type==='image')
    const cell=(width,style,body)=>'<td style="width:'+width+'%;border:0;vertical-align:top;'+style+'">'+body+'</td>'
    const photo=cell(33.3333,photoPadding,bare(picture))
    const text=cell(66.6667,'padding:0;',range.filter(ordinary).map(bare).join(''))
    return '<table style="width:100%;table-layout:fixed;border:0;border-collapse:collapse;"><tbody><tr>'+
      (left?photo+text:text+photo)+'</tr></tbody></table>'
  }
  function decorate(doc,b,mode,raw) {
    if (!groupKey(b) || !eligible(b)) return raw
    const {kind}=b.arrangement
    const items=doc.blocks
    let at=items.indexOf(b)
    if (at<0) at=items.findIndex(item=>item.id===b.id)
    if (at<0) return raw
    const {start,end}=span(items,at),count=end-start+1
    if (count<2 || count>maxBlocks) return raw
    const first=at===start,last=at===end
    const tone=/^#[a-f0-9]{6}$/i.test(doc.style.color)?doc.style.color:'#176352'
    const pale=tone+'0c', edge=tone+'33'
    const frame=css=>'<section style="box-sizing:border-box;max-width:100%;'+css+'">'+raw+'</section>'
    const editable=mode==='edit'?' contenteditable="false"':''
    if (kind==='portrait'||kind==='story') {
      const range=items.slice(start,end+1)
      if (range.filter(item=>item.type==='image').length!==1 || !range.every(eligible)) return raw
      const narrow=kind==='portrait' && b.type==='image'
      const inner=narrow?'<section style="width:48%;margin:0 auto;">'+raw+'</section>':raw
      // Per-block wrappers keep the image, caption, original crop and each
      // paragraph directly editable in the regular ProseMirror surface.
      const top=first?'border-top:3px solid '+tone+';padding-top:18px;':''
      const bottom=last?'border-bottom:1px solid '+edge+';margin-bottom:18px;':''
      return '<section style="box-sizing:border-box;max-width:100%;background-color:'+pale+
        ';padding:1px 6px;border-left:1px solid '+edge+';border-right:1px solid '+edge+';'+top+bottom+'">'+inner+'</section>'
    }
    if (!ordinary(b)) return raw
    if (kind==='cards') return frame('margin:0 0 12px;padding:12px 5px 1px;background-color:'+pale+
      ';border-top:2px solid '+tone+';border-radius:4px;')
    const timeline=kind==='timeline'
    const badge=timeline?'●':String(at-start+1).padStart(2,'0')
    const labelCss=timeline?
      'font-size:13px;padding:4px 0 0;line-height:1.5;':
      'padding:0 0 8px;font-family:Georgia,serif;font-size:24px;line-height:1.25;font-style:italic;'
    const line=timeline?'border-left:2px solid '+edge+';':''
    const rule=timeline?'':'border-top:1px solid '+edge+';padding-top:10px;'
    return '<section style="'+rule+(last?'margin-bottom:16px;':'')+'">'+
      '<table style="width:100%;border:0;table-layout:fixed;border-collapse:collapse;"><tbody><tr>'+
      '<td'+editable+' style="border:0;width:'+(timeline?'8':'15')+'%;vertical-align:top;text-align:center;text-indent:0;color:'+tone+';'+labelCss+'">'+badge+'</td>'+
      '<td style="border:0;vertical-align:top;padding:0;'+line+'">'+raw+'</td></tr></tbody></table></section>'
  }
  const label=b=>b.type==='image'?'图片 · '+(b.text||draft.assets[b.asset]?.name||'无图注'):
    b.type==='html'?'已排版的组件':b.type==='interactive'?'组图':b.type==='profile'?'人物卡':
    b.text?.replace(/\s+/g,' ').trim()||'空白段落'
  const textRow=b=>ordinary(b) && b.text.trim()
  function initialRange(items) {
    const ctx=papersailWriting.context()
    const ids=new Set(window.paperSelection?.ids() || (ctx?.blockIds?.includes(selected)?ctx.blockIds:[selected]))
    const first=items.findIndex(b=>ids.has(b.id))
    let start=first,end=first+ids.size-1
    if (first<0) return null
    if (start===end && !groupKey(items[first])) {
      const item=items[first]
      if (item.type==='image') {
        if (textRow(items[first+1])) end++
        else if (textRow(items[first-1])) start--
      } else if (textRow(item)) {
        if (items[first-1]?.type==='image') start--
        else if (items[first+1]?.type==='image'||textRow(items[first+1])) end++
        else if (textRow(items[first-1])) start--
      } else if (item.type==='p' && !item.text && textRow(items[first-1])) {
        // A slash on an empty line can style the content immediately above.
        start=end=first-1
        if (!groupKey(items[start]) && (items[start-1]?.type==='image'||textRow(items[start-1]))) start--
      }
    }
    const range={start:span(items,start).start,end:span(items,end).end}
    return {...range,inferred:range.start!==first||range.end!==first+ids.size-1}
  }
  function validate(items,start,end) {
    if (end<start) return '结束位置应在开始位置之后。'
    if (end-start+1>maxBlocks) return '一次最多组合 '+maxBlocks+' 段，请缩小范围。'
    const chosen=items.slice(start,end+1)
    if (chosen.some(b=>b.album)) return '请先将组图拆为独立图片，再与文字组合。'
    if (chosen.some(b=>!eligible(b))) return '范围中有组图、配图占位或现成组件。请只选择普通文字和单张图片。'
    if (chosen.some(b=>ordinary(b)&&!b.text.trim())) return '范围里有空行，请调整起止位置或先补上内容。'
    if (span(items,start).start!==start || span(items,end).end!==end) return '这会拆开已有组合。请选中完整组合，或先还原组合。'
    if (end===start) return chosen[0].type==='image'?'请在图片旁加一段人物介绍，再一起选择。':'请至少选择两段相邻文字，或一张图片和一段文字。'
    if (chosen.filter(b=>b.type==='image').length>1) return '人物名片只需一张图片。多张照片请使用组图。'
    return ''
  }
  function open(prefer) {
    if (!draft || shelf.visible() || switching || window.papersailWorkspace?.composing()) return
    const source=draft,serial=editSerial,items=draft.blocks
    const range=initialRange(items)
    if (!range) return
    let {start,end,inferred}=range
    let chosen=prefer,variants,invalid,frame,owner
    const group=uid(),oldMark=papersailWriting.bookmark()
    const options=items.map((b,i)=>'<option value="'+i+'">'+(i+1)+' · '+e(label(b).slice(0,32))+'</option>').join('')
    const host=dialog('组合排版',
      '<div class="tf-layout"><div class="tf-controls">'+
        '<label>开始位置<select id="tfStart">'+options+'</select></label>'+
        '<label>结束位置<select id="tfEnd">'+options+'</select></label>'+
        '<div class="tf-kinds" role="group" aria-label="组合样式" id="tfKinds"></div>'+
        '<p id="tfHint" role="status"></p></div>'+
        '<div class="tf-columns"><section><header>当前内容</header><div class="tf-page" tabindex="0" id="tfOriginal"></div></section>'+
        '<section><header>试排效果</header><div class="tf-page" tabindex="0" id="tfTrial"></div></section></div></div>',
      '<button class="flat" id="tfRemove" hidden>还原组合</button><span class="push"></span>'+
      '<button id="tfCancel">取消</button><button class="primary" id="tfApply">应用组合</button>','ps-transform')
    $('tfStart').value=String(start)
    $('tfEnd').value=String(end)
    const old=$('tfOriginal'),trial=$('tfTrial')
    const view=(panel,doc,blocks)=>{
      panel.innerHTML=blocks.map(b=>articleBlock(doc,b,'read')).join('')
      panel.scrollTop=0
    }
    function proposed() {
      return items.slice(start,end+1).map(b=>({...b,arrangement:{kind:chosen,group}}))
    }
    function renderTrial() {
      const blocks=proposed()
      const article={...source,blocks:items.slice(0,start).concat(blocks,items.slice(end+1))}
      view(trial,article,blocks)
      $('tfApply').textContent='应用'+kinds[chosen][0]
      for (const btn of $('tfKinds').querySelectorAll('button'))
        btn.setAttribute('aria-pressed',String(btn.dataset.arrange===chosen))
    }
    function refresh(){
      owner=null
      const currentItems=items.slice(start,end+1)
      const partial=span(items,start).start!==start||span(items,end).end!==end
      $('tfRemove').hidden=partial || !currentItems.some(groupKey) || currentItems.length>maxBlocks
      invalid=validate(items,start,end)
      $('tfHint').textContent=invalid||((inferred?'已带入相邻内容，共 ':'共 ')+currentItems.length+' 段。文字与图片仍可单独编辑。')
      $('tfHint').classList.toggle('tf-warning',!!invalid)
      $('tfApply').disabled=!!invalid
      $('tfKinds').replaceChildren()
      old.replaceChildren()
      trial.replaceChildren()
      if (invalid) {
        $('tfApply').textContent='应用组合'
        for (const pane of [old,trial]) {
          const p=document.createElement('p')
          p.className='tf-empty'
          p.textContent=pane===old?'请调整左侧范围':'选择后在这里预览'
          pane.append(p)
        }
        return
      }
      variants=currentItems.some(b=>b.type==='image')?['portrait','story','photoLeft','photoRight']:['timeline','chapters','cards']
      if (!variants.includes(chosen)) chosen=variants.includes(currentItems[0].arrangement?.kind)?
        currentItems[0].arrangement.kind:variants[0]
      $('tfKinds').innerHTML=variants.map(k=>{
        const [title,note,glyph]=kinds[k]
        return '<button type="button" data-arrange="'+k+'">'+icon(glyph)+'<span>'+title+'<small>'+note+'</small></span></button>'
      }).join('')
      view(old,source,currentItems)
      renderTrial()
    }
    function commit(remove) {
      if (!host.active() || (remove?$('tfRemove').hidden:invalid)) return
      if (source!==draft || serial!==editSerial || switching || storageError || shelf.visible()) {
        modal.close()
        toast('稿件已变化，请重新选择要排版的段落')
        return
      }
      const replacement=remove?items.slice(start,end+1).map(b=>{
        const copy={...b}
        delete copy.arrangement
        return copy
      }):proposed()
      modal.close()
      window.paperSelection?.clear()
      mutate(()=>{
        draft.blocks.splice(start,replacement.length,...replacement)
        if (!replacement.some(b=>b.id===selected)) selected=replacement[0].id
      })
      if (oldMark && oldMark.selection.type==='text' && !inferred) papersailWriting.restore(oldMark,false)
      jump(selected)
      toast(remove?'已还原组合，保留了文字和图片改动':'已完成组合排版，可整次撤销')
    }
    for (const key of ['tfStart','tfEnd']) $(key).onchange=()=>{
      start=Number($('tfStart').value)
      end=Number($('tfEnd').value)
      inferred=false
      refresh()
    }
    on('tfKinds',event=>{
      const btn=event.target.closest('[data-arrange]')
      if (!btn || !variants?.includes(btn.dataset.arrange)) return
      chosen=btn.dataset.arrange
      renderTrial()
    })
    on('tfCancel',()=>modal.close())
    on('tfApply',()=>commit(false))
    on('tfRemove',()=>commit(true))
    for (const pane of [old,trial]) {
      const other=pane===old?trial:old
      for(const event of ['pointerdown','wheel','keydown','focus','touchstart'])
        pane.addEventListener(event,()=>owner=pane,{passive:true})
      pane.onscroll=()=>{
        if (owner!==pane) return
        cancelAnimationFrame(frame)
        frame=requestAnimationFrame(()=>{
          other.scrollTop=pane.scrollTop/Math.max(1,pane.scrollHeight-pane.clientHeight)*
            Math.max(0,other.scrollHeight-other.clientHeight)
        })
      }
    }
    host.onDispose(()=>cancelAnimationFrame(frame))
    refresh()
  }
  function continuation(doc,id,inside) {
    const index=doc.blocks.findIndex(b=>b.id===id)
    const item=doc.blocks[index]
    if (!ordinary(item) || !groupKey(item)) return null
    const {start,end}=span(doc.blocks,index)
    if (end-start+1>=maxBlocks || (!inside && index===end)) return null
    const {kind,group}=item.arrangement
    return {kind,group}
  }
  // Show an uncommitted replacement between the same neighbours it will have
  // on the page. Read adjacent groups as a whole so that companion photos and
  // captions retain their real layout. No preview elements enter the article.
  function proof(panel,{at,count,before=[],after=[]}) {
    const items=draft.blocks,next=at+count
    const left=before.length?before:at?items.slice(insertionRange(at-1).start,at):[]
    const right=after.length?after:next<items.length?items.slice(next,insertionRange(next).end+1):[]
    const context=blocks=>blocks.length?renderArticle({...draft,blocks}):''
    const title=!left.length && draft.title?'<h3 class="pf-title">'+e(draft.title)+'</h3>':''
    panel.innerHTML='<div class="pf-near">'+title+context(left)+'</div>'+
      '<div class="pf-target"></div><div class="pf-near">'+context(right)+'</div>'
    const target=panel.querySelector('.pf-target')
    let moved=false,initial=true
    panel.onwheel=panel.onpointerdown=panel.onkeydown=panel.ontouchstart=()=>{moved=true}
    function center() {
      if(!panel.isConnected||!panel.contains(target)||moved)return
      const delta=target.getBoundingClientRect().top-panel.getBoundingClientRect().top
      panel.scrollTop+=delta-Math.max(25,(panel.clientHeight-target.offsetHeight)/2)
    }
    return html=>{
      target.innerHTML=html
      if(!initial)return
      initial=false
      center()
      const pictures=Array.from(panel.querySelectorAll('img'))
      if(pictures.length)Promise.allSettled(pictures.map(img=>img.decode())).then(center)
    }
  }
  const kindLabel=kind=>Object.hasOwn(kinds,kind)?kinds[kind][0]:null
  return {open,decorate,side,spread,span,groupKey,continuation,label:kindLabel,proof}
})()
