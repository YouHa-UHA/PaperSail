// The article is one editing surface. draft.blocks remains the interchange and
// storage format. Only changed text nodes are re-encoded, so custom metadata,
// imported HTML, assets and untouched legacy Markdown stay byte-for-byte intact.
import {Schema, Fragment, Slice, DOMParser as ContentParser} from 'prosemirror-model'
import {EditorState, AllSelection, TextSelection, NodeSelection, Selection} from 'prosemirror-state'
import {EditorView} from 'prosemirror-view'
import {baseKeymap, toggleMark} from 'prosemirror-commands'
import {keymap} from 'prosemirror-keymap'

const tags = {bold:'strong', italic:'em', underline:'u', highlight:'mark'}
const names = Object.keys(tags)
const highlight = 'background-color:#ffe49a;color:inherit'
const markSpecs = Object.fromEntries(names.map(name => {
  const tag = tags[name]
  return [name, {
    parseDOM:[{tag}, ...(name==='bold' ? [{tag:'b'}] : name==='italic' ? [{tag:'i'}] : [])],
    toDOM:()=>name==='highlight' ? [tag,{style:highlight},0] : [tag,0]
  }]
}))
const validSize=n=>Number.isInteger(n)&&n>=10&&n<=72
markSpecs.pointSize={
  attrs:{px:{}},
  parseDOM:[{tag:'span[data-point-size]',getAttrs:el=>validSize(+el.dataset.pointSize)?{px:+el.dataset.pointSize}:false}],
  toDOM:mark=>['span',{'data-point-size':mark.attrs.px,style:'font-size:'+mark.attrs.px+'px'},0]
}
const attrs = {id:{default:null},kind:{default:'p'},version:{default:0}}
const line = {group:'block',content:'inline*',attrs,whitespace:'pre',toDOM:()=>['p',0],parseDOM:[{tag:'p'}]}
const schema = new Schema({
  nodes:{
    doc:{content:'block+'},
    line,
    caption:{...line,isolating:true,parseDOM:[]},
    card:{group:'block',atom:true,attrs,toDOM:()=>['div']},
    text:{group:'inline'},
    hard_break:{inline:true,group:'inline',selectable:false,parseDOM:[{tag:'br'}],toDOM:()=>['br'],leafText:()=>'\n'}
  },
  marks:markSpecs
})
const parser = ContentParser.fromSchema(schema)

// Markdown is still readable by v0.9 and AI tools. Additional formatting is a
// structured, untrusted sidecar. It is ignored if the primary text has changed.
function markdown(runs) {
  return runs.map(({text,marks})=>{
    if (text==='\n') return text
    const edge = (marks.includes('bold')?'**':'') + (marks.includes('italic')?'*':'')
    return edge + text + edge
  }).join('')
}
function validRuns(b) {
  const {source,runs} = b.rich || {}
  return source===b.text && Array.isArray(runs) &&
    runs.every(r=>typeof r?.text==='string' && Array.isArray(r.marks) &&
      r.marks.length<=names.length && r.marks.every(m=>names.includes(m))) &&
    markdown(runs)===source
}
function renderInline(b,editing=false) {
  if (!validRuns(b)) return inline(b.text)
  return b.rich.runs.map(({text,marks,px})=>{
    let html = escapeHTML(text).replace(/\n/g,'<br>')
    for (const name of names) {
      if (!marks.includes(name)) continue
      const tag = tags[name]
      const extra = name==='highlight' ? ' style="'+highlight+'"' : ''
      html = '<'+tag+extra+'>'+html+'</'+tag+'>'
    }
    if(validSize(px)) html='<span '+(editing?'data-point-size="'+px+'" ':'')+'style="font-size:'+px+'px">'+html+'</span>'
    return html
  }).join('')
}
function serialize(node, base) {
  const runs = []
  node.forEach(child=>{
    const px=schema.marks.pointSize.isInSet(child.marks)?.attrs.px
    runs.push({text:child.text ?? '\n',marks:child.marks.map(m=>m.type.name).filter(n=>names.includes(n)),...(validSize(px)?{px}:{})})
  })
  const text = markdown(runs)
  const result = {...base, id:node.attrs.id, type:node.attrs.kind, text}
  // Plain paragraphs do not need duplicate storage. Preserve literal asterisks.
  if (text.includes('*') || runs.some(r=>r.marks.length||r.px)) result.rich={source:text,runs}
  else delete result.rich
  return result
}

let view, documentId, version = 0
const indexOfBlocks = (items=draft.blocks) => new Map(items.map(b=>[b.id,b]))
let blocks
function makeNode(b) {
  const data = {id:b.id,kind:b.type,version}
  const caption = b.type==='profile' || (b.type==='image' && b.text)
  if (!caption && (!isText(b) || photoSlot(b))) return schema.nodes.card.create(data)
  const wrapper = document.createElement('div')
  wrapper.innerHTML=renderInline(b,true)
  const content=parser.parseSlice(wrapper,{preserveWhitespace:'full'}).content
  return (caption ? schema.nodes.caption : schema.nodes.line).create(data,content)
}
function blockView(node) {
  const b=blocks.get(node.attrs.id)
  const dom=document.createElement('div')
  dom.className='block'
  dom.dataset.id=b.id
  dom.innerHTML=articleBlock(draft,b,'edit')
  if (node.type===schema.nodes.card) {
    dom.contentEditable='false'
    if (b.type==='interactive' && window.papersailEffects.experimental.includes(b.effect)) {
      const card=dom.querySelector('.lab-card')
      card.classList.add('experimental')
      card.querySelector('small').insertAdjacentHTML('afterend','<small>实验室 · 微信手机预览未通过</small>')
    }
    // Card actions and nested controls belong to their original editors.
    return {dom,ignoreMutation:()=>true,stopEvent:()=>true}
  }
  const contentDOM=dom.querySelector('.edit')
  contentDOM.removeAttribute('contenteditable')
  contentDOM.replaceChildren()
  for (const img of dom.querySelectorAll('img')) img.contentEditable='false'
  return {
    dom,contentDOM,
    update(next) {
      if (!next.sameMarkup(node)) return false
      // Typing or removing a list prefix changes indentation even without
      // remounting the paragraph. Keep the live caret and IME session intact.
      const item=blocks.get(node.attrs.id)
      if (item.role==='schedule') {
        const badge=dom.querySelector('[data-date-badge]')
        if (badge) badge.innerHTML=lectureBadge(item.text)
      }
      if (item.type==='p') {
        const indent=(item.decoration?.indent ?? item.custom?.indent ?? draft.style.classes?.p?.indent ?? draft.style.indent) && !item.center && !item.right &&
          !/^(?:•|\d+[.、]|【配图)/.test(item.text)
        const value=indent?'2em':'0px'
        if (contentDOM.style.textIndent!==value) contentDOM.style.textIndent=value
      }
      return true
    },
    ignoreMutation(m) {
      return m.type!=='selection' && (m.type==='attributes' && m.target===contentDOM || !contentDOM.contains(m.target))
    }
  }
}

function targetId(sel) {
  return sel.node?.attrs.id || sel.$head.parent.attrs.id || sel.$head.nodeBefore?.attrs.id
}
function positionFor(doc,id) {
  let found
  doc.forEach((node,pos)=>{if(node.attrs.id===id) found={node,pos}})
  return found
}
function selectionAt(doc,id,offset=0) {
  const loc=positionFor(doc,id)
  if (!loc) return Selection.atStart(doc)
  if (loc.node.isAtom) return NodeSelection.create(doc,loc.pos)
  return TextSelection.create(doc,loc.pos+1+Math.min(offset,loc.node.content.size))
}
function bookmark() {
  if (!view) return
  const sel=view.state.selection
  if (targetId(sel)!==selected) return
  return {id:documentId,selection:sel.toJSON()}
}
// Keep positions in the current document. Callers never receive mutable nodes,
// DOM references or the full document, and must discard them after a change.
function context() {
  if (!view || !draft || documentId!==draft.id) return null
  const {doc,selection:sel}=view.state
  const ids=[]
  let textOnly=true, sameKind
  function collect(node) {
    if (node.attrs.id) ids.push(node.attrs.id)
    if (node.type!==schema.nodes.line) textOnly=false
    if (sameKind===undefined) sameKind=node.attrs.kind
    else if (sameKind!==node.attrs.kind) sameKind=null
    return false
  }
  if (sel.empty) collect(sel.$head.parent)
  else doc.nodesBetween(sel.from,sel.to,collect)
  const blockId=targetId(sel)
  if (!ids.includes(selected)) {
    const b=current()
    if (!b) return null
    const at=positionFor(doc,b.id)
    if (!at) return null
    const from=at.pos+(at.node.isAtom?0:1)
    return {articleId:documentId,blockId:b.id,blockIds:[b.id],from,to:from,
      fromOffset:0,toOffset:0,text:'',empty:true,composing:view.composing,
      sameKind:b.type,textOnly:at.node.type===schema.nodes.line}
  }
  return {
    articleId:documentId,blockId:blockId||selected,blockIds:ids,
    from:sel.from,to:sel.to,fromOffset:sel.$from.parentOffset,toOffset:sel.$to.parentOffset,
    text:doc.textBetween(sel.from,sel.to,'\n'),empty:sel.empty,composing:view.composing,
    sameKind,textOnly
  }
}
function restore(mark,focus=false) {
  if (!view || !mark || mark.id!==documentId) return
  let selection
  try { selection=Selection.fromJSON(view.state.doc,mark.selection) } catch { return }
  const tr=view.state.tr.setSelection(selection)
  view.dispatch(focus?tr.scrollIntoView():tr)
  if (focus) view.focus()
}
// A paste dialog takes DOM focus. Capture the paragraph split while the selection
// is still in the document. The caller checks document identity and edit serial.
function splitForPaste() {
  if (!view || documentId!==draft?.id || view.composing) return
  const sel=view.state.selection,b=current()
  if (!(sel instanceof TextSelection) || !sel.empty || targetId(sel)!==selected ||
      !b || b.role || b.sampleSlot || !['p','quote'].includes(b.type) || b.arrangement) return
  const node=sel.$from.parent, at=sel.$from.parentOffset
  if (node.type!==schema.nodes.line || at<=0 || at>=node.content.size) return
  const before=serialize(node.cut(0,at),b)
  const after=serialize(node.cut(at),b)
  after.id=uid()
  return [before,after]
}
// A layout component has plain, editable fields. Only offer conversion for
// independent text, never for a caption, linked field or part of a composition.
function canCard(info=context()) {
  if (!info?.textOnly || info.empty || info.composing || !info.text.trim() ||
      info.text.length>5000 || !info.blockIds.length) return false
  return info.blockIds.every(id=>{
    const item=blocks.get(id)
    return item && !item.role && item.sampleSlot==null && !item.arrangement &&
      !item.album && !photoSlot(item)
  })
}
function cardSelection() {
  const info=context(),mark=bookmark()
  if (!mark || !canCard(info)) return
  const {selection:sel}=view.state
  const owner=draft,serial=editSerial,pinned=selected
  const at=draft.blocks.findIndex(b=>b.id===info.blockIds[0])
  const source=draft.blocks.slice(at,at+info.blockIds.length)
  if (at<0 || !source.every((b,i)=>blocks.get(info.blockIds[i])===b)) return
  const before=[],after=[]
  // Use the original ProseMirror slices, not Markdown offsets. This preserves
  // marks, point sizes, soft breaks and paragraph paint on both sides.
  if (sel instanceof TextSelection) {
    const first=sel.$from.parent,last=sel.$to.parent
    if (info.fromOffset>0) before.push(info.fromOffset===first.content.size ?
      source[0] : serialize(first.cut(0,info.fromOffset),source[0]))
    if (info.toOffset<last.content.size) {
      const tail=info.toOffset===0 ? source.at(-1) : serialize(last.cut(info.toOffset),source.at(-1))
      after.push(tail.id===before[0]?.id ? {...tail,id:uid()} : tail)
    }
  } else if (!(sel instanceof AllSelection)) return
  function valid() {
    return owner===draft && draft.id===mark.id && serial===editSerial && pinned===selected &&
      !view?.composing && !switching && !storageError && !shelf.visible() &&
      source.every((b,i)=>draft.blocks[at+i]===b) &&
      JSON.stringify(bookmark()?.selection)===JSON.stringify(mark.selection)
  }
  return {at,count:source.length,text:info.text,before,after,valid,
    cancel:()=>{if(valid())restore(mark,true)},
    apply(card){
      if(!valid()) throw Error('稿件或选区已变化，请重新选择文字。')
      mutate(()=>{
        draft.blocks.splice(at,source.length,...before,card,...after)
        selected=card.id
      })
    }}
}
function focusPhoto(id) {
  const at=view&&positionFor(view.state.doc,id)
  if (!at || !blocks.get(id)?.asset) return
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc,at.pos)))
  view.focus()
}
function focusBlock(id,offset=0) {
  if (!view) return
  const selection=selectionAt(view.state.doc,id,offset)
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView())
  view.focus()
}
function updateToolbar() {
  if (!view) return
  const {doc,selection:sel,storedMarks}=view.state
  for (const name of names) {
    const mark=schema.marks[name]
    const active=targetId(sel)===selected && (sel.empty ? mark.isInSet(storedMarks||sel.$from.marks()) :
      doc.rangeHasMark(sel.from,sel.to,mark))
    $(name)?.setAttribute('aria-pressed',String(Boolean(active)))
  }
  const b=current()
  if (!b) return
  $('bullet')?.setAttribute('aria-pressed',String(/^• /.test(b.text)))
  const align=$('align')
  align.dataset.align=b.center?'center':b.right?'right':'left'
  align.title=b.center?'居中对齐，点击切换为右对齐':b.right?'右对齐，点击切换为左对齐':'左对齐，点击切换为居中'
  align.setAttribute('aria-label',align.title)
}
// Keep marked text in the live view only. Saves, readers and the undo stack
// continue to see the last confirmed article, even while an earlier save runs.
let composition
function beginComposition(event) {
  if (event.target!==view.dom) return // card fields have their own editors
  if (composition?.ended) finishComposition(composition)
  if (!composition) composition={
    article:draft,original:draft.blocks,state:view.state,caret:bookmark(),selected
  }
}
function endComposition(event) {
  const session=composition
  if (!session || event.target!==view.dom) return
  session.ended=true
  session.cancelled=event.data===''
  // This listener runs AFTER ProseMirror's own compositionend listener. Let
  // its queued DOM observer flush the final text before publishing one edit.
  queueMicrotask(()=>finishComposition(session))
}
function finishComposition(session) {
  if (session!==composition) return
  composition=undefined
  if (!view || draft!==session.article || draft.blocks!==session.original) return
  if (session.cancelled || !session.items || view.state.doc.eq(session.state.doc)) {
    blocks=indexOfBlocks()
    // Cancelling a replacement may delete the selection in the native DOM.
    if (session.cancelled) view.updateState(session.state)
  } else {
    checkpoint('',undefined,session)
    draft.blocks=session.items
    changed()
  }
  const id=targetId(view.state.selection)
  if (id && blocks.has(id)) selectBlock(id)
  window.paperContextWriting?.refresh()
}
function dispatchTransaction(tr) {
  const before=view.state
  if (tr.docChanged) {
    const ids=new Set()
    const fixes=[]
    tr.doc.forEach((node,pos)=>{
      if (!node.attrs.id || ids.has(node.attrs.id)) fixes.push([pos,node])
      ids.add(node.attrs.id)
    })
    for (const [pos,node] of fixes) {
      tr.setNodeMarkup(pos,schema.nodes.line,{id:uid(),kind:'p',version})
    }
  }
  let after=before.apply(tr)
  if (tr.docChanged) {
    const old=new Map()
    before.doc.forEach(node=>old.set(node.attrs.id,node))
    const continuation=tr.getMeta('continuation')
    const items=[]
    after.doc.forEach(node=>{
      const b=blocks.get(node.attrs.id) ||
        (continuation?.id===node.attrs.id ? {arrangement:continuation.arrangement} : undefined)
      items.push(node===old.get(node.attrs.id) || node.isAtom ? b : serialize(node,b))
    })
    const group=before.selection.empty && before.doc.childCount===after.doc.childCount &&
      !tr.getMeta('separate') && !tr.getMeta('paste') && tr.steps.length===1
    if (composition) {
      composition.items=items
    } else {
      checkpoint(group ? targetId(before.selection) || '' : '')
      draft.blocks=items
    }
    blocks=indexOfBlocks(items)
    // A structural edit can renumber siblings that ProseMirror otherwise
    // reuses unchanged. Refresh only their node views, not the stored blocks.
    if (!view.composing && items.some(b=>b.arrangement) &&
        (before.doc.childCount!==items.length || items.some(b=>!old.has(b.id)))) {
      const redraw=after.tr
      version++
      after.doc.forEach((node,pos)=>{
        if (blocks.get(node.attrs.id)?.arrangement)
          redraw.setNodeMarkup(pos,node.type,{...node.attrs,version})
      })
      redraw.setSelection(Selection.fromJSON(redraw.doc,after.selection.toJSON()))
      after=after.apply(redraw)
    }
  }
  view.updateState(after)
  if (composition) return
  const id=targetId(after.selection)
  if (id && (selected!==id || tr.docChanged || !part(id)?.classList.contains('focused'))) selectBlock(id)
  if (tr.docChanged) changed()
  updateToolbar()
  window.paperContextWriting?.refresh()
}
function albumTail(tr) {
  const {selection:sel}=tr
  const block=sel.node||sel.$from.parent
  const i=draft.blocks.findIndex(item=>item.id===block.attrs.id)
  if(i<0||!draft.blocks[i].album)return null
  const {end}=paperPhotoLayout.span(draft.blocks,i)
  const last=positionFor(tr.doc,draft.blocks[end].id)
  return last ? last.pos+last.node.nodeSize : null
}
function split(tr) {
  const {selection:sel}=tr
  const next={id:uid(),kind:'p',version}
  if (sel instanceof AllSelection) return tr.deleteSelection()
  const tail=albumTail(tr)
  if (tail!=null || sel instanceof NodeSelection || sel.$from.depth===0) {
    const after=tail??sel.to
    tr.insert(after,schema.nodes.line.create(next))
    return tr.setSelection(TextSelection.create(tr.doc,after+1))
  }
  const arrangement=window.paperTransform?.continuation(draft,sel.$from.parent.attrs.id,
    sel.$from.parentOffset<sel.$from.parent.content.size)
  if (arrangement) tr.setMeta('continuation',{id:next.id,arrangement})
  tr.deleteSelection()
  const at=tr.selection.from
  if (tr.selection.$from.depth===0) {
    tr.insert(at,schema.nodes.line.create(next))
    return tr.setSelection(TextSelection.create(tr.doc,at+1))
  }
  tr.split(at,1,[{type:schema.nodes.line,attrs:next}])
  return tr.setSelection(TextSelection.create(tr.doc,at+2))
}
function paste(v,event) {
  if (!event.clipboardData) return false
  event.preventDefault()
  const images=Array.from(event.clipboardData.files).filter(f=>f.type.startsWith('image/'))
  if (images.length) { addImages(images,'insert'); return true }
  const text=event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n')
  if (!text) return true
  const tr=v.state.tr.setMeta('paste',true)
  const lines=text.split('\n')
  if (tr.selection instanceof NodeSelection || albumTail(tr)!=null) split(tr)
  if (lines.length===1) tr.insertText(text)
  else {
    // A single replacement keeps even long pastes atomic and avoids building
    // thousands of intermediate transaction steps. The open ends merge with
    // the existing text on either side of the selection.
    const nodes=lines.map(s=>schema.nodes.line.create(
      {id:uid(),kind:'p',version},s ? schema.text(s) : null))
    tr.replaceSelection(new Slice(Fragment.fromArray(nodes),1,1))
  }
  v.dispatch(tr.scrollIntoView())
  return true
}
// A point-size mark belongs only to the selected range. Keep the same
// selection while the inspector has focus, with no full-page redraw.
function selectedSize() {
  const info=context()
  if (!info?.textOnly || info.empty) return null
  let found
  view.state.doc.nodesBetween(info.from,info.to,node=>{
    if(!node.isText)return
    const px=schema.marks.pointSize.isInSet(node.marks)?.attrs.px??null
    found=found===undefined?px:found===px?found:null
  })
  return found??null
}
function size(value,mark) {
  if (!view || view.composing || (value!=null&&!validSize(+value)))return false
  if(mark && (mark.id!==documentId||JSON.stringify(mark.selection)!==JSON.stringify(bookmark()?.selection)))return false
  const info=context()
  if(!info?.textOnly||info.empty||!info.text)return false
  const {from,to}=info,style=schema.marks.pointSize
  const tr=view.state.tr.setMeta('separate',true)
  if(value==null)tr.removeMark(from,to,style)
  else tr.addMark(from,to,style.create({px:+value}))
  if(tr.docChanged)view.dispatch(tr)
  return true
}
function format(name) {
  if (!view || composition || !(name in schema.marks)) return
  if (targetId(view.state.selection)!==selected && context()?.empty) focusBlock(selected)
  toggleMark(schema.marks[name])(view.state,tr=>view.dispatch(tr.setMeta('separate',true)))
  view.focus()
}
// List markers travel as ordinary text with the existing article format.
// A deliberate space distinguishes them from dates, decimals and section codes.
const listMarker=/^(?:• |(\d{1,3})[.、] )/
function insertSlash() {
  if (!view || view.composing || !view.state.selection.empty) return
  view.dispatch(view.state.tr.insertText('/').scrollIntoView())
  view.focus()
}
function continueList(v,sel,key) {
  const line=sel.$head.parent
  if (!sel.empty || line.type!==schema.nodes.line || line.attrs.kind!=='p') return false
  const hit=listMarker.exec(line.firstChild?.text||'')
  if (!hit || sel.$head.parentOffset<hit[0].length) return false
  if (key==='Backspace' && sel.$head.parentOffset!==hit[0].length) return false
  const tr=v.state.tr.setMeta('separate',true)
  if (key==='Backspace'||line.content.size===hit[0].length) tr.delete(sel.$head.start(),sel.head)
  else {
    if (hit[1]==='999') return false
    split(tr)
    const prefix=hit[1] ? (Number(hit[1])+1)+hit[0].slice(-2) : '• '
    tr.insert(tr.selection.from,schema.text(prefix))
    // Only advance an adjacent, strictly consecutive sequence. Stop before a
    // hand-numbered section, a component, or a field from a linked sample.
    if (hit[1]) {
      let next=Number(hit[1])+1,pos=tr.selection.$head.after(1)
      const changes=[]
      while (pos<tr.doc.content.size && next<999) {
        const row=tr.doc.nodeAt(pos), b=blocks.get(row.attrs.id)
        const expected=next+hit[0].slice(-2)
        if (row.type!==schema.nodes.line || row.attrs.kind!=='p' || b?.role || b?.sampleSlot!=null ||
            !row.firstChild?.text?.startsWith(expected)) break
        changes.push([pos+1,String(next),row.firstChild.marks])
        pos+=row.nodeSize
        next++
      }
      for (const [at,before,marks] of changes.reverse())
        tr.replaceWith(at,at+before.length,schema.text(String(Number(before)+1),marks))
    }
  }
  v.dispatch(tr.scrollIntoView())
  return true
}
function handleKeyDown(v,event) {
  if (event.isComposing || event.keyCode===229 || v.composing) return false
  const {selection:sel}=v.state
  if ((event.metaKey||event.ctrlKey) && !event.altKey) {
    // ProseMirror consumes Mod-Z before the document handler on both systems.
    const key=event.key.toLowerCase()
    if (!event.defaultPrevented && event.ctrlKey!==event.metaKey &&
        (key==='z' || (event.ctrlKey && key==='y'))) {
      $(event.shiftKey || key==='y' ? 'redo' : 'undo').click()
      return true
    }
    const mark={b:'bold',i:'italic',u:'underline'}[event.key.toLowerCase()]
    if (mark) { format(mark);return true }
    if (event.shiftKey && ['Digit7','Digit8'].includes(event.code) && context()?.textOnly) {
      blockCommand(event.code==='Digit7'?'number':'bullet')
      return true
    }
  }
  if (['/','／'].includes(event.key) && !event.ctrlKey && !event.metaKey && sel.empty &&
      sel.$head.parent.type===schema.nodes.line && !sel.$head.parent.content.size) {
    if (!window.paperContextWriting?.openSlash(v.coordsAtPos(sel.head))) insertMenu()
    return true
  }
  if ((event.key==='Enter'||event.key==='Backspace') && !event.shiftKey && !event.metaKey &&
      !event.ctrlKey && !event.altKey && continueList(v,sel,event.key)) return true
  // A first deletion at a media boundary selects the card. A second
  // intentional deletion can then remove it and remains undoable.
  if (sel.empty && sel.$head.depth===1 && (event.key==='Backspace' || event.key==='Delete')) {
    const left=event.key==='Backspace'
    const head=sel.$head
    if (head.parentOffset===(left?0:head.parent.content.size)) {
      const edge=v.state.doc.resolve(left?head.before(1):head.after(1))
      const other=left?edge.nodeBefore:edge.nodeAfter
      if (other && other.type!==schema.nodes.line) {
        const start=left?edge.pos-other.nodeSize:edge.pos
        v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc,start)).scrollIntoView())
        return true
      }
    }
  }
  if (event.key==='Enter') {
    const tr=v.state.tr.setMeta('separate',true)
    if (event.shiftKey && sel.$from.depth) tr.replaceSelectionWith(schema.nodes.hard_break.create())
    else split(tr)
    v.dispatch(tr.scrollIntoView())
    return true
  }
  return false
}

const plugins=[keymap(baseKeymap)]
function draw() {
  composition=undefined
  window.paperContextWriting?.close()
  documentId=draft.id
  version++
  blocks=indexOfBlocks()
  const doc=schema.nodes.doc.create(null,draft.blocks.map(makeNode))
  const state=EditorState.create({schema,doc,selection:selectionAt(doc,selected),plugins})
  if (view) {
    view.updateState(state)
  } else {
    view=new EditorView({mount:$('article')},{
      state,dispatchTransaction,
      attributes:{role:'textbox','aria-label':'推文正文','aria-multiline':'true',spellcheck:'false'},
      nodeViews:{line:blockView,caption:blockView,card:blockView},
      handleKeyDown,
      handleDOMEvents:{
        paste,
        drop:(_v,event)=>{event.preventDefault();return true},
        beforeinput(v,event) {
          if (event.inputType==='historyUndo' || event.inputType==='historyRedo') {
            event.preventDefault()
            $(event.inputType==='historyUndo'?'undo':'redo').click()
            return true
          }
          return false
        }
      }
    })
    // A cross-paragraph selection can be deleted synchronously by the
    // editor's own start handler. Include that deletion in the same edit.
    view.dom.addEventListener('compositionstart',beginComposition,true)
    view.dom.addEventListener('compositionend',endComposition)
  }
  updateToolbar()
}

function listTransaction(targets,numbered) {
  const pattern=numbered?/^\d{1,3}[.、] /:/^• /
  const items=new Map(targets.map((b,i)=>[b.id,i]))
  const tr=view.state.tr.setMeta('separate',true)
  const edits=[]
  tr.doc.forEach((node,pos)=>{
    const index=items.get(node.attrs.id)
    if (index===undefined || node.type!==schema.nodes.line) return
    const old=listMarker.exec(node.firstChild?.text||'')?.[0]||''
    edits.push({index,old,at:pos+1})
  })
  const clear=edits.every(item=>pattern.test(item.old))
  for (const {index,old,at} of edits.reverse()) {
    const prefix=clear?'':numbered?(index+1)+'、 ':'• '
    if (old===prefix) continue
    if (prefix) tr.replaceWith(at,at+old.length,schema.text(prefix))
    else tr.delete(at,at+old.length)
  }
  return tr
}

function canExtract(info,kind) {
  const sel=view.state.selection,b=current(),node=sel.$from.parent
  return !info.empty && kind!=='p' && b.type==='p' && !b.role && b.sampleSlot==null &&
    sel.$from.depth===1 && sel.$from.sameParent(sel.$to) &&
    (info.fromOffset!==0 || info.toOffset!==node.content.size)
}
// A preview never touches the article DOM, history or an identifier generator.
// Limit the sample but use the same kind extraction and list operation as Apply.
function previewSelection(kind) {
  const info=context()
  if (info?.empty!==false || !info.textOnly || info.composing) return null
  const sample=info.blockIds.slice(0,3).map(id=>blocks.get(id))
  if (kind==='bullet' || kind==='number') {
    const tr=listTransaction(info.blockIds.map(id=>blocks.get(id)),kind==='number')
    return {items:sample.map(item=>serialize(positionFor(tr.doc,item.id).node,item))}
  }
  if (!['p','quote','h2','h3'].includes(kind)) return null
  if (!canExtract(info,kind)) return {items:sample.map(item=>({...item,type:kind}))}
  const cut=view.state.selection.$from.parent.content.cut(info.fromOffset,info.toOffset)
  const item=schema.nodes.line.create({id:sample[0].id,kind,version},cut)
  return {extracted:true,items:[serialize(item,sample[0])]}
}
// A sentence can become an independent pull quote or title without cutting,
// pasting or converting the rest of the paragraph. Bound fields keep their
// original block identity and retain whole-block semantics.
function transformSelection(kind) {
  const info=context()
  if (!info?.textOnly || info.composing || !['p','quote','h2','h3'].includes(kind)) return
  const sel=view.state.selection,b=current(),node=sel.$from.parent
  if (!canExtract(info,kind)) {
    return blockCommand('kind',kind)
  }
  const pieces=[]
  const add=(start,end,type)=>{
    const attrs={id:pieces.length?uid():b.id,kind:type,version}
    const part=schema.nodes.line.create(attrs,node.content.cut(start,end))
    const item=serialize(part,b)
    pieces.push(item)
    return item.id
  }
  if (info.fromOffset) add(0,info.fromOffset,'p')
  const id=add(info.fromOffset,info.toOffset,kind)
  if (info.toOffset<node.content.size) add(info.toOffset,node.content.size,'p')
  mutate(()=>{
    draft.blocks.splice(position(),1,...pieces)
    selected=id
  })
  const {doc,tr}=view.state
  const start=positionFor(doc,id).pos+1,end=start+info.to-info.from
  const range=sel.anchor>sel.head ? [end,start] : [start,end]
  view.dispatch(tr.setSelection(TextSelection.create(doc,...range)))
  view.focus()
}
function blockCommand(command,value) {
  if (composition) return
  const sel=view.state.selection
  const targets=[]
  if (!sel.empty && !context()?.empty) {
    view.state.doc.nodesBetween(sel.from,sel.to,node=>{
      if (node.type===schema.nodes.line) targets.push(blocks.get(node.attrs.id))
      return false
    })
  }
  if (!targets.length && isText(current()) && !photoSlot(current())) targets.push(current())
  if (!targets.length) return
  if (command==='bullet' || command==='number') {
    view.dispatch(listTransaction(targets,command==='number'))
    view.focus()
    return
  }
  const mark=bookmark()
  const center=!current().center && !current().right, right=!!current().center
  mutate(()=>{
    for (const b of targets) {
      if (command==='align') Object.assign(b,{center,right})
      if (command==='kind' && ['p','h2','h3','quote'].includes(value)) b.type=value
    }
  })
  if (mark) restore(mark,true)
  else focusBlock(selected)
}

// The host element belongs to the workspace. Release only this session's
// view, ProseMirror listeners and block index after the final successful save.
function release() {
  window.paperContextWriting?.close()
  composition=undefined
  view?.dom.removeEventListener('compositionstart',beginComposition,true)
  view?.dom.removeEventListener('compositionend',endComposition)
  view?.destroy()
  view=undefined
  documentId=undefined
  blocks=undefined
}

const cursorRect=()=>view?.coordsAtPos(view.state.selection.head)
window.papersailWriting={splitForPaste,canCard,cardSelection,focusPhoto,size,selectedSize,draw,release,bookmark,restore,context,cursorRect,previewSelection,transformSelection,insertSlash,focus:focusBlock,inline:renderInline,format,blockCommand,updateToolbar}
