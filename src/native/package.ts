import { unzipSync } from 'fflate'

export * from './formats'

const CRITICAL_ENTRIES = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']
const MACRO_ENTRY = 'word/vbaProject.bin'
const CONTENT_TYPES = '[Content_Types].xml'
const ROOT_RELS = '_rels/.rels'


/**
 * Read the ZIP central directory without inflating every part. A malformed
 * package returns null; callers must not treat an unreadable package as an
 * empty but valid one.
 */
export function collectEntries(bytes: Uint8Array): Set<string> | null {
  const names = new Set<string>()
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.add(file.name)
        return false
      }
    })
    return names
  } catch {
    return null
  }
}

export interface PackageBaseline {
  entries: Set<string>
  hashes: Map<string, string>
}

function hashBytes(bytes: Uint8Array): string {
  let hash = 2166136261
  for (const byte of bytes) {
    hash ^= byte
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16)
}

function partHash(bytes: Uint8Array, name: string): string | null {
  try {
    const parts = unzipSync(bytes, { filter: (file) => file.name === name })
    const part = parts[name]
    return part ? hashBytes(part) : null
  } catch {
    return null
  }
}

export function baselinePackage(bytes: Uint8Array): PackageBaseline | null {
  const entries = collectEntries(bytes)
  if (!entries) {
    return null
  }
  const hashes = new Map<string, string>()
  for (const name of [MACRO_ENTRY, CONTENT_TYPES, ROOT_RELS]) {
    const hash = partHash(bytes, name)
    if (hash) {
      hashes.set(name, hash)
    }
  }
  return { entries, hashes }
}

export interface PackageCheck {
  criticalMissing: string[]
  lostParts: string[]
  invalid: string[]
}

export function comparePackages(before: Set<string>, after: Set<string>): PackageCheck {
  const criticalMissing = CRITICAL_ENTRIES.filter((name) => !after.has(name))
  if (before.has(MACRO_ENTRY) && !after.has(MACRO_ENTRY)) {
    criticalMissing.push(MACRO_ENTRY)
  }
  const lostParts = [...before].filter((name) => !after.has(name) && !criticalMissing.includes(name))
  return { criticalMissing, lostParts, invalid: [] }
}

function textPart(bytes: Uint8Array, name: string): string | null {
  try {
    const parts = unzipSync(bytes, {
      filter: (file) => file.name === name
    })
    const part = parts[name]
    return part ? new TextDecoder().decode(part) : null
  } catch {
    return null
  }
}

/**
 * Structural checks that names alone cannot make: the package is readable,
 * the main document is registered in [Content_Types].xml, and the package
 * relationship still points at it. Engine fidelity beyond these checks still
 * needs a Word round-trip.
 */
export function inspectPackage(
  bytes: Uint8Array,
  before: Set<string> | PackageBaseline | null
): PackageCheck {
  const after = collectEntries(bytes)
  if (!after) {
    return { criticalMissing: [], lostParts: [], invalid: ['文件不是可读取的 DOCX ZIP 包'] }
  }
  const beforeEntries = before instanceof Set ? before : before?.entries ?? null
  const check = beforeEntries ? comparePackages(beforeEntries, after) : {
    criticalMissing: CRITICAL_ENTRIES.filter((name) => !after.has(name)),
    lostParts: [],
    invalid: []
  }
  if (before && !(before instanceof Set) && after.has(MACRO_ENTRY)) {
    const previous = before.hashes.get(MACRO_ENTRY)
    const current = partHash(bytes, MACRO_ENTRY)
    if (previous && current && previous !== current) {
      check.invalid.push('宏部件 vbaProject.bin 内容已改变')
    }
  }
  const contentTypes = textPart(bytes, CONTENT_TYPES)
  if (!contentTypes) {
    check.invalid.push('缺少 [Content_Types].xml')
  } else if (!/PartName\s*=\s*["']\/word\/document\.xml["']/i.test(contentTypes)) {
    check.invalid.push('[Content_Types].xml 未登记 word/document.xml')
  }
  const rootRels = textPart(bytes, ROOT_RELS)
  if (!rootRels) {
    check.invalid.push('缺少 _rels/.rels')
  } else if (!/Target\s*=\s*["'](?:\.\/)?\/?word\/document\.xml["']/i.test(rootRels)) {
    check.invalid.push('_rels/.rels 未指向 word/document.xml')
  }
  return check
}
