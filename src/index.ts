declare const __PAPERSAIL_VERSION__: string
export const version = __PAPERSAIL_VERSION__
declare const __PAPERSAIL_CHANNEL__: string
export const development = __PAPERSAIL_CHANNEL__ !== 'stable'
export { blockIdentity, blockReceipt } from './core/blocks.ts'
declare const __PAPERSAIL_CONNECTOR__: string
export const connector = __PAPERSAIL_CONNECTOR__
export { createSearch, draftName, indexBodyText } from './core/shelf.ts'
export { mountSearch } from './ui/SearchField.ts'
declare const __PAPERSAIL_ORIGINAL_SIZES__: Record<string,number>
export const originalSizes = __PAPERSAIL_ORIGINAL_SIZES__
export { projectFormat, previewFile, planMedia, portableArticle, estimateBytes, bodyOnly } from './core/media.ts'
export { createDialogHost, mountNameField, bindDialogForm } from './ui/Dialog.ts'
export * as editions from './core/editions.ts'

export * as design from './core/design.ts'
