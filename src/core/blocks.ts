// A saved layout is HTML plus editable fields. Only the renderer knows whether
// those fields still match the HTML. Never infer editability from metadata alone.
type StoredBlock = { id: string; type: string }
type Layout = { preset: string; values: Record<string, string>; color: string }
type Outline = { id: string; type: string; storedType: string; preset?: string }

export function blockIdentity(block: StoredBlock, layout: Layout | null): Outline {
  const { id, type: storedType } = block
  if (storedType === 'html' && layout) {
    return { id, type: 'layout', storedType, preset: layout.preset }
  }
  return { id, type: storedType, storedType }
}

export function blockReceipt<B extends StoredBlock>(
  doc: { revision: string; blocks: B[] },
  source: (block: B) => Layout | null,
  appliedRevision: string = doc.revision
) {
  // A retry can outlive subsequent edits. Never attribute new blocks to the
  // old request or reconstruct the old revision from today's document.
  return {
    appliedRevision,
    ...(appliedRevision === doc.revision
      ? { blocks: doc.blocks.map(block => blockIdentity(block, source(block))) }
      : { requiresRead: true })
  }
}
