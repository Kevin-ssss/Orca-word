import { blankDocumentBytes } from '@docx-editor.dev/core'
import { unzipSync, zipSync } from 'fflate'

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
 * Word's blank package defaults to Calibri. For a new Chinese document that is
 * the wrong default, so replace the docDefaults face before the first save.
 * The template is the engine's own, and only that one attribute group changes.
 */
export async function createBlankDocument(fontFamily: string): Promise<Uint8Array> {
  const template = new Uint8Array(await blankDocumentBytes())
  const family = fontFamily.trim()
  if (family.length === 0) {
    return template
  }
  const escaped = family.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const files = unzipSync(template)
  const styles = new TextDecoder().decode(files['word/styles.xml'])
  const next = styles.replaceAll(
    'w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"',
    `w:ascii="${escaped}" w:hAnsi="${escaped}" w:eastAsia="${escaped}" w:cs="${escaped}"`
  )
  if (next === styles) {
    return template
  }
  files['word/styles.xml'] = new TextEncoder().encode(next)
  return zipSync(files, { level: 6 })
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
