export type DraftIndexRow = {
  id: string
  title: string
  alias?: string
  updated: number
  folderId?: string
  trashedAt?: number
}
type Sort = 'newest' | 'oldest' | 'name'

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export const draftName = (r: DraftIndexRow) => r.alias || r.title || '未命名推文'

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

// The editor already materializes the visible text of HTML and component
// blocks. Never search the markup, asset names, image bytes or private notes.
export function indexBodyText(doc: {blocks: readonly {text?: string}[]}) {
  return normalize(doc.blocks.map(b => b.text || '').join('\n')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1'))
}

// The inventory returns a fresh array, newest first. Cache only the active
// scope and sort order. The caller owns the separately loaded plain-text index.
export function createSearch<T extends DraftIndexRow>() {
  let cache: {
    rows: readonly T[]
    view: string
    order: Sort
    entries: { row: T; title: string; name: string }[]
  } | undefined
  return (rows: readonly T[], view: string, order: Sort, query: string, body?: ReadonlyMap<string, string>): T[] => {
    if (!cache || cache.rows !== rows || cache.view !== view || cache.order !== order) {
      const bin = view === 'trash'
      const date = (r: T) => bin ? (r.trashedAt ?? 0) : r.updated
      const scoped = rows.filter(r => bin ? !!r.trashedAt : !r.trashedAt && (
        view === 'all' || view === 'recent' || (view === 'loose' ? !r.folderId : r.folderId === view)
      ))
      const sorted = view === 'recent' ? scoped.slice(0, 20) : scoped
      if (order === 'name') sorted.sort((a, b) => collator.compare(draftName(a), draftName(b)))
      else sorted.sort((a, b) => (date(b) - date(a)) * (order === 'oldest' ? -1 : 1))
      cache = { rows, view, order, entries: sorted.map(row => ({
        row, title: normalize(row.title || ''), name: normalize(draftName(row))
      })) }
    }
    const q = normalize(query)
    return cache.entries.filter(e => !q || e.title.includes(q) || e.name.includes(q)
      || body?.get(e.row.id)?.includes(q)).map(e => e.row)
  }
}
