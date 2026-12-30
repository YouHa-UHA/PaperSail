import {readEdition, type Edition} from './editions.ts'
export const projectFormat = 'papersail-1'
type Picture = { name: string; dataUrl: string }
type Block = { type: string; asset?: string; pictures?: string[]; originalAsset?: string; frame?: string }
type Cover = { asset: string; dataUrl?: string }
type Draft = {
  id: string; updated: number; title: string; digest: string; style: object; edition?: Edition
  blocks: Block[]; assets: Record<string,Picture>; covers: Record<string,Cover>
}
export type Scope = 'handoff' | 'backup'

// The library and the isolated storage experiment must select the same file.
// Prefer an actual crop over the source, then the first visible body picture.
export function previewFile(doc: Draft): {dataUrl:string} | undefined {
  for (const name of ['wide','square']) {
    const cover = doc.covers[name]
    if (cover?.dataUrl) return {dataUrl:cover.dataUrl}
    if (cover && doc.assets[cover.asset]) return doc.assets[cover.asset]
  }
  const first = doc.blocks.find(b => b.asset || b.pictures?.length)
  const id = first?.asset || first?.pictures?.[0]
  return id ? doc.assets[id] : undefined
}

function references(doc: Draft) {
  const body = new Set<string>()
  for (const b of doc.blocks) {
    if (b.type === 'html' || b.type === 'interactive') {
      if (!Array.isArray(b.pictures)) throw Error('有一组正文图片不完整，请检查后再试。')
      for (const key of b.pictures) body.add(key)
    } else if (b.type === 'image' || b.type === 'profile') {
      if (!b.asset) throw Error('有一张正文配图缺失，请补图后再试。')
      body.add(b.asset)
    }
  }
  return body
}

// A single file may be used many times, in different slots or with two crops.
// Keep stable asset IDs and placement order. A rendered view needs no crop sources.
function selected(doc: Draft, keys: Set<string>) {
  return Object.fromEntries(Array.from(keys, key => {
    const item = doc.assets[key]
    if (!Object.hasOwn(doc.assets,key) || !item?.dataUrl) throw Error('有素材缺失，请核对正文和封面后重试。')
    return [key, item]
  }))
}

export function bodyOnly(doc: Draft) {
  return { ...doc, assets: selected(doc,references(doc)) }
}

export function planMedia(doc: Draft) {
  const body = references(doc)
  const used = new Set(body)
  const originals = new Set<string>()
  for (const b of doc.blocks) {
    if (b.type !== 'image') continue
    if (b.frame && !b.originalAsset) throw Error('裁切原图缺失，请重新选择图片。')
    if (b.originalAsset) originals.add(b.originalAsset)
  }
  const covers = Object.entries(doc.covers)
  for (const [key, cover] of covers) {
    if (!['wide','square'].includes(key) || !cover?.asset) throw Error('封面数据不完整，请检查后再试。')
    used.add(cover.asset)
    if (cover.dataUrl && cover.dataUrl !== doc.assets[cover.asset]?.dataUrl) originals.add(cover.asset)
  }
  for (const key of originals) used.add(key)
  const referenced = selected(doc, used)
  const unused = Object.keys(doc.assets).filter(key => !used.has(key))
  return { body:body.size, covers:covers.length, originals:originals.size, referenced, unused }
}

// Whitelist manuscript fields so neither library metadata nor AI history is exported.
// Copy block shells before validation, which can normalize an HTML block.
export function portableArticle(doc: Draft, scope: Scope, plan = planMedia(doc)) {
  if (scope !== 'handoff' && scope !== 'backup') throw Error('请选择导出范围。')
  const {id, updated, title, digest, style, covers} = doc
  return { id, updated, title, digest, style, covers, ...(doc.edition?{edition:readEdition(doc.edition)}:{}), blocks:doc.blocks.map(b=>({...b})),
    assets:scope === 'backup' ? {...doc.assets} : plan.referenced }
}

// Count UTF-8 metadata once, add lengths of ASCII data URIs without stringifying
// megapixel images. Packaged PNG paths turn into data URIs during export.
export function estimateBytes(article: Draft, sizes: Record<string,number>): number | null {
  let media = 0, unknown = false
  const shell = JSON.stringify({format:projectFormat,article},(key,value)=>{
    if (key !== 'dataUrl' || typeof value !== 'string') return value
    if (value.startsWith('data:image/')) media += value.length
    else if (Object.hasOwn(sizes,value)) media += 22 + 4 * Math.ceil(sizes[value]! / 3)
    else unknown = true
    return ''
  })
  return unknown ? null : new TextEncoder().encode(shell).length + media
}
