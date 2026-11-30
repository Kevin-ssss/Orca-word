import { createDocx, createEmptyDocument } from '@stll/folio-react'

export * from './package'

/**
 * Build the new-document package with Folio's own model. Only the docDefaults
 * face changes, so the default Chinese face is not left as Calibri.
 */
export async function createBlankDocument(fontFamily: string): Promise<Uint8Array> {
  const document = createEmptyDocument()
  const family = fontFamily.trim()
  const font = document.package.styles?.docDefaults?.rPr?.fontFamily
  if (family.length > 0 && font) {
    font.ascii = family
    font.hAnsi = family
    font.eastAsia = family
    font.cs = family
  }
  return new Uint8Array(await createDocx(document))
}
