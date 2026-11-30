import { gunzipSync } from 'fflate'

import { readCachedFace, writeCachedFace } from './font-cache'
import type { FontStatus, WordSettings } from './types'
import { bytesFromBase64, workerRequest } from './transfer'

const COMPRESSED_CHUNK = 512 * 1024
const MAX_FACE_BYTES = 64 * 1024 * 1024
const CJK_FAMILY =
  /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]|simsun|宋体|nsimsun|simhei|黑体|fangsong|仿宋|kaiti|楷体|microsoft yahei|微软雅黑|dengxian|等线|方正|ms song|ms hei|source han|noto sans cjk|noto serif cjk|hiragino|yu gothic|malgun|batang|mingliu|meiryo/i

const FAMILY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  黑体: ['SimHei'],
  simhei: ['黑体'],
  宋体: ['SimSun'],
  simsun: ['宋体'],
  新宋体: ['NSimSun'],
  nsimsun: ['新宋体'],
  仿宋: ['FangSong'],
  fangsong: ['仿宋'],
  仿宋_gb2312: ['FangSong_GB2312'],
  fangsong_gb2312: ['仿宋_GB2312'],
  楷体: ['KaiTi'],
  kaiti: ['楷体'],
  楷体_gb2312: ['KaiTi_GB2312'],
  kaiti_gb2312: ['楷体_GB2312'],
  微软雅黑: ['Microsoft YaHei'],
  'microsoft yahei': ['微软雅黑'],
  '微软雅黑 light': ['Microsoft YaHei Light'],
  'microsoft yahei light': ['微软雅黑 Light'],
  等线: ['DengXian'],
  dengxian: ['等线'],
  '等线 light': ['DengXian Light'],
  'dengxian light': ['等线 Light'],
  方正小标宋简体: ['FZXiaoBiaoSong-B05S'],
  fzxiaobiaosongb05s: ['方正小标宋简体'],
  华文宋体: ['STSong'],
  stsong: ['华文宋体'],
  华文黑体: ['STHeiti'],
  stheiti: ['华文黑体'],
  华文楷体: ['STKaiti'],
  stkaiti: ['华文楷体'],
  华文仿宋: ['STFangsong'],
  stfangsong: ['华文仿宋'],
  华文细黑: ['STXihei'],
  stxihei: ['华文细黑'],
  华文琥珀: ['STHupo'],
  sthupo: ['华文琥珀'],
  华文中宋: ['STZhongsong'],
  stzhongsong: ['华文中宋'],
  华文彩云: ['STCaiyun'],
  stcaiyun: ['华文彩云'],
  华文行楷: ['STXingkai'],
  stxingkai: ['华文行楷'],
  华文新魏: ['STXinwei'],
  stxinwei: ['华文新魏'],
  华文隶书: ['STLiti'],
  stliti: ['华文隶书'],
  华文姚体: ['STYaoTi'],
  styaoti: ['华文姚体']
}

function familyAliases(family: string): string[] {
  return [...new Set([family, ...(FAMILY_ALIASES[family.toLowerCase()] ?? [])])]
}

interface FaceRequest {
  family: string
  weight: number
  style: 'normal' | 'italic'
}

interface FaceMeta {
  faceId?: string
  faceIndex: number
  mtimeMs: number
  size: number
}

interface FaceChunk {
  data: string
  faceId?: string
  faceIndex: number
  mtimeMs: number
  size: number
  total: number
  eof: boolean
}

interface LoadedFace {
  bytes: Uint8Array
  faceIndex: number
  identity: string
}

const SANS_FACES: readonly Omit<FaceRequest, 'family'>[] = [
  { weight: 400, style: 'normal' },
  { weight: 700, style: 'normal' },
  { weight: 400, style: 'italic' },
  { weight: 700, style: 'italic' }
]
const CJK_FACES: readonly Omit<FaceRequest, 'family'>[] = [
  { weight: 400, style: 'normal' },
  { weight: 700, style: 'normal' }
]

export interface FontCatalog {
  families: string[]
  complete: boolean
}

let catalogPromise: Promise<FontCatalog> | null = null

async function fontCatalog(): Promise<FontCatalog> {
  if (!catalogPromise) {
    catalogPromise = workerRequest<{ families: string[]; complete?: boolean }>('fonts.list')
      .then((value) => {
        const families = Array.isArray(value?.families) ? value.families : []
        const complete = value?.complete !== false && families.length > 0
        if (!complete) {
          catalogPromise = null
        }
        return { families, complete }
      })
      .catch(() => {
        catalogPromise = null
        return { families: [], complete: false }
      })
  }
  return catalogPromise
}

const inflightFaces = new Map<string, Promise<Uint8Array>>()

function faceKey(family: string, weight: number, style: string): string {
  return `${family.toLowerCase()}|${weight}|${style}`
}

async function downloadFace(face: FaceRequest): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let offset = 0
  let total = 0
  while (true) {
    const chunk = await workerRequest<FaceChunk>('fonts.chunk', {
      ...face,
      offset,
      length: COMPRESSED_CHUNK
    })
    const data = bytesFromBase64(chunk.data)
    if (data.byteLength === 0) {
      break
    }
    chunks.push(data)
    offset += data.byteLength
    total = chunk.total
    if (chunk.eof) {
      break
    }
  }
  if (chunks.length === 0) {
    throw new Error('字体分块为空')
  }
  const compressed = new Uint8Array(total)
  let cursor = 0
  for (const chunk of chunks) {
    compressed.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  if (cursor !== total) {
    throw new Error('字体分块总长与声明不一致')
  }
  return gunzipSync(compressed)
}

async function loadFace(
  face: FaceRequest,
  remainingBytes: number,
  budgetedFaces: Set<string>,
  signal: AbortSignal | undefined
): Promise<LoadedFace | null> {
  if (signal?.aborted) {
    throw new Error('字体加载已取消')
  }
  const meta = await workerRequest<FaceMeta>('fonts.meta', face)
  const faceIdentity = meta.faceId ?? `${faceKey(face.family, face.weight, face.style)}|${meta.faceIndex}`
  const identity = `system-font|${faceIdentity}|${meta.mtimeMs}|${meta.size}`
  const alreadyBudgeted = budgetedFaces.has(identity)
  if (!alreadyBudgeted && (meta.size > remainingBytes || meta.size > MAX_FACE_BYTES)) {
    return null
  }
  const cached = await readCachedFace(identity)
  if (cached) {
    return { bytes: cached.bytes, faceIndex: cached.faceIndex, identity }
  }
  let pending = inflightFaces.get(identity)
  if (!pending) {
    pending = downloadFace(face).then((bytes) => {
      void writeCachedFace({
        key: identity,
        bytes,
        faceIndex: meta.faceIndex,
        mtimeMs: meta.mtimeMs,
        size: meta.size,
        lastUsed: Date.now()
      })
      return bytes
    })
    inflightFaces.set(identity, pending)
    pending.then(
      () => inflightFaces.delete(identity),
      () => inflightFaces.delete(identity)
    )
  }
  const bytes = await pending
  if (signal?.aborted) {
    throw new Error('字体加载已取消')
  }
  return { bytes, faceIndex: meta.faceIndex, identity }
}

function facesFor(family: string): FaceRequest[] {
  const faces = CJK_FAMILY.test(family) ? CJK_FACES : SANS_FACES
  return faces.map((face) => ({ ...face, family }))
}

function addFamily(found: Set<string>, value: unknown): void {
  if (typeof value !== 'string') {
    return
  }
  const family = value.trim()
  if (family.length > 0 && family.length <= 256) {
    found.add(family)
  }
}

function walkFonts(value: unknown, found: Set<string>, seen: WeakSet<object>): void {
  if (value === null || typeof value !== 'object') {
    return
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Date) {
    return
  }
  if (seen.has(value)) {
    return
  }
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      walkFonts(item, found, seen)
    }
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'fontFamily' && child && typeof child === 'object') {
      for (const face of Object.values(child)) {
        addFamily(found, face)
      }
      continue
    }
    if (key === 'typeface') {
      addFamily(found, child)
      continue
    }
    if (key === 'fontScheme' || key === 'majorFont' || key === 'minorFont') {
      walkFonts(child, found, seen)
      continue
    }
    if (child && typeof child === 'object') {
      walkFonts(child, found, seen)
    }
  }
}

export async function loadFontCatalog(): Promise<FontCatalog> {
  return fontCatalog()
}

export function collectDocumentFontFamilies(document: unknown, defaultFamily: string): string[] {
  const found = new Set<string>()
  walkFonts(document, found, new WeakSet())
  addFamily(found, defaultFamily)
  return [...found]
}

export interface LoadedFontSet {
  faces: FontFace[]
  families: string[]
  revoke: () => void
}

const emptySet = (): LoadedFontSet => ({
  faces: [],
  families: [],
  revoke: () => {}
})

/**
 * Resolve the fonts named by one document through the worker. Orca's plugin
 * frames block blob: font sources, so the faces are loaded from memory and
 * attached directly to document.fonts. The IndexedDB cache keeps the
 * decompressed bytes, so reopening a document does not move the same font
 * twice.
 */

function tableOffset(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0
}

/**
 * FontFace cannot select a face inside a TTC collection. Extract the requested
 * SFNT so 新宋体 (simsun.ttc face 1) does not silently render as SimSun.
 */
function standaloneFace(bytes: Uint8Array, faceIndex: number): Uint8Array {
  if (bytes.byteLength < 12 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'ttcf') {
    return bytes
  }
  const count = tableOffset(bytes, 8)
  if (count === 0 || faceIndex < 0 || faceIndex >= count || 12 + count * 4 > bytes.byteLength) {
    return bytes
  }
  const faceOffset = tableOffset(bytes, 12 + faceIndex * 4)
  if (faceOffset + 12 > bytes.byteLength) {
    return bytes
  }
  const tables = (bytes[faceOffset + 4]! << 8) | bytes[faceOffset + 5]!
  const directoryEnd = faceOffset + 12 + tables * 16
  if (tables === 0 || directoryEnd > bytes.byteLength) {
    return bytes
  }
  const header = bytes.subarray(faceOffset, faceOffset + 12)
  let dataOffset = 12 + tables * 16
  const records: { sourceOffset: number; length: number }[] = []
  let total = dataOffset
  for (let index = 0; index < tables; index += 1) {
    const record = faceOffset + 12 + index * 16
    if (record + 16 > bytes.byteLength) {
      return bytes
    }
    const sourceOffset = tableOffset(bytes, record + 8)
    const length = tableOffset(bytes, record + 12)
    if (sourceOffset + length > bytes.byteLength) {
      return bytes
    }
    records.push({ sourceOffset, length })
    total += length
    total = (total + 3) & ~3
  }
  const output = new Uint8Array(total)
  output.set(header, 0)
  let cursor = 12 + tables * 16
  for (let index = 0; index < tables; index += 1) {
    const record = faceOffset + 12 + index * 16
    const destination = 12 + index * 16
    output.set(bytes.subarray(record, record + 16), destination)
    const recordView = new DataView(output.buffer, output.byteOffset + destination + 8, 4)
    recordView.setUint32(0, cursor)
    output.set(bytes.subarray(records[index]!.sourceOffset, records[index]!.sourceOffset + records[index]!.length), cursor)
    cursor += records[index]!.length
    cursor = Math.min(total, (cursor + 3) & ~3)
  }
  return output
}

export async function loadFolioFonts(
  requested: readonly string[],
  settings: WordSettings,
  onStatus: (status: FontStatus) => void,
  signal?: AbortSignal
): Promise<LoadedFontSet> {
  const families = [...new Set(
    requested
      .map((family) => family.trim())
      .filter((family) => family.length > 0 && family.length <= 256)
  )]
  if (families.length === 0) {
    onStatus({
      state: 'ready',
      loaded: 0,
      total: 0,
      message: settings.language === 'en' ? 'Local fonts' : '本机字体'
    })
    return { ...emptySet(), families }
  }

  const catalog = await fontCatalog()
  const supported = catalog.complete && catalog.families.length > 0
    ? new Set(catalog.families.map((family) => family.toLowerCase()))
    : null
  const usable = supported
    ? families.filter((family) =>
        familyAliases(family).some((alias) => supported.has(alias.toLowerCase()))
      )
    : families
  const requests = usable.flatMap((family) => facesFor(family))
  if (requests.length === 0) {
    onStatus({ state: 'ready', loaded: 0, total: 0 })
    return { ...emptySet(), families: usable }
  }

  const limit = settings.fontByteLimitMB * 1024 * 1024
  const faces: FontFace[] = []
  const budgetedFaces = new Set<string>()
  const failures: string[] = []
  let used = 0
  let loaded = 0

  for (const face of requests) {
    if (signal?.aborted) {
      break
    }
    try {
      const result = await loadFace(face, limit - used, budgetedFaces, signal)
      if (!result) {
        failures.push(`${face.family} ${face.weight} ${face.style} 超出字体字节预算`)
        continue
      }
      const standalone = standaloneFace(result.bytes, result.faceIndex)
      const faceBytes = standalone.buffer.slice(
        standalone.byteOffset,
        standalone.byteOffset + standalone.byteLength
      ) as ArrayBuffer
      const fontFace = new FontFace(face.family, faceBytes, {
        weight: String(face.weight),
        style: face.style
      })
      await fontFace.load()
      faces.push(fontFace)
      for (const alias of familyAliases(face.family)) {
        if (alias !== face.family) {
          const aliasFace = new FontFace(alias, faceBytes, {
            weight: String(face.weight),
            style: face.style
          })
          await aliasFace.load()
          faces.push(aliasFace)
        }
      }
      if (!budgetedFaces.has(result.identity)) {
        budgetedFaces.add(result.identity)
        used += result.bytes.byteLength
      }
      loaded += 1
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error))
    }
    onStatus({
      state: 'loading',
      loaded,
      total: requests.length,
      ...(failures[0] ? { message: failures[0] } : {})
    })
  }

  onStatus({
    state: failures.length > 0 ? 'partial' : 'ready',
    loaded,
    total: requests.length,
    ...(failures[0] ? { message: failures[0] } : {})
  })

  return {
    faces,
    families: usable,
    revoke: () => {
      for (const face of faces) {
        document.fonts.delete(face)
      }
    }
  }
}
