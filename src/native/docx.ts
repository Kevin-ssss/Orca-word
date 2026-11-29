import { createDocx, createEmptyDocument } from '@stll/folio-react'
import { unzipSync } from 'fflate'

const CRITICAL_ENTRIES = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']
const MACRO_ENTRY = 'word/vbaProject.bin'

export function isLegacyDoc(fileType: string | undefined): boolean {
  return (fileType ?? '').toLowerCase() === 'doc'
}

export function documentMime(fileType: string | undefined): string {
  return isLegacyDoc(fileType)
    ? 'application/msword'
    : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}

export function copyName(fileType: string | undefined): string {
  return isLegacyDoc(fileType) ? 'Orca Word 副本.doc' : 'Orca Word 副本.docx'
}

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

/**
 * Read the ZIP central directory without inflating every part. `filter` gets
 * each entry and `false` keeps the bytes out of memory.
 */
export function collectEntries(bytes: Uint8Array): Set<string> {
  const names = new Set<string>()
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.add(file.name)
        return false
      }
    })
  } catch {
    return names
  }
  return names
}

export interface PackageCheck {
  criticalMissing: string[]
  lostParts: string[]
}

export function comparePackages(before: Set<string>, after: Set<string>): PackageCheck {
  const criticalMissing = CRITICAL_ENTRIES.filter(
    (name) => before.has(name) && !after.has(name)
  )
  if (before.has(MACRO_ENTRY) && !after.has(MACRO_ENTRY)) {
    criticalMissing.push(MACRO_ENTRY)
  }
  const lostParts = [...before].filter((name) => !after.has(name) && !criticalMissing.includes(name))
  return { criticalMissing, lostParts }
}
