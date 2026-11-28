import {
  createFontSource,
  type FontConfigurationFragment,
  type FontResolutionRequest,
  type FontSource
} from '@docx-editor.dev/core'
import { defineFontResolver } from '@docx-editor.dev/react'
import { gunzipSync } from 'fflate'

import { readCachedFace, writeCachedFace } from './font-cache'
import type { FontStatus, WordSettings } from './types'
import { bytesFromBase64, workerRequest } from './transfer'

const COMPRESSED_CHUNK = 512 * 1024
const MAX_FACE_BYTES = 64 * 1024 * 1024
const CJK_FAMILY =
  /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]|simsun|宋体|nsimsun|simhei|黑体|fangsong|仿宋|kaiti|楷体|microsoft yahei|微软雅黑|dengxian|等线|方正|ms song|ms hei|source han|noto sans cjk|noto serif cjk|hiragino|yu gothic|malgun|batang|mingliu|meiryo/i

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
  gzipSize: number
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

let catalogPromise: Promise<string[]> | null = null

async function fontCatalog(): Promise<string[]> {
  if (!catalogPromise) {
    catalogPromise = workerRequest<{ families: string[] }>('fonts.list')
      .then((value) => (Array.isArray(value?.families) ? value.families : []))
      .catch(() => {
        // A worker that is still starting must not poison every later load.
        catalogPromise = null
        return []
      })
  }
  return catalogPromise
}

const inflightFaces = new Map<string, Promise<Uint8Array>>()

function faceKey(family: string, weight: number, style: string): string {
  return `${family.toLowerCase()}|${weight}|${style}`
}

async function downloadFace(
  face: FaceRequest,
  meta: FaceMeta,
  signal: AbortSignal | undefined
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let offset = 0
  let total = meta.gzipSize
  while (true) {
    if (signal?.aborted) {
      throw new Error('字体加载已取消')
    }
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
  if (signal?.aborted) {
    throw new Error('字体加载已取消')
  }
  return gunzipSync(compressed)
}

async function loadFace(
  face: FaceRequest,
  remainingBytes: number,
  budgetedFaces: Set<string>,
  signal: AbortSignal | undefined
): Promise<LoadedFace | null> {
  const meta = await workerRequest<FaceMeta>('fonts.meta', face)
  const faceIdentity = meta.faceId ?? `${faceKey(face.family, face.weight, face.style)}|${meta.faceIndex}`
  const identity = `system-font|${faceIdentity}|${meta.mtimeMs}|${meta.size}`
  const cached = await readCachedFace(identity)
  if (cached) {
    return { bytes: cached.bytes, faceIndex: cached.faceIndex, identity }
  }
  const alreadyBudgeted = budgetedFaces.has(identity)
  if (!alreadyBudgeted && (meta.size > remainingBytes || meta.size > MAX_FACE_BYTES)) {
    return null
  }
  let pending = inflightFaces.get(identity)
  if (!pending) {
    pending = downloadFace(face, meta, signal).then((bytes) => {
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
  return { bytes, faceIndex: meta.faceIndex, identity }
}

function facesFor(family: string, allFaces: boolean): FaceRequest[] {
  const faces = allFaces || !CJK_FAMILY.test(family) ? SANS_FACES : CJK_FACES
  return faces.map((face) => ({ ...face, family }))
}

/**
 * A resolver is sampled at editor mount. It only reads the families the
 * document names, caches decompressed bytes in IndexedDB, and returns whatever
 * fits the byte budget. A partial answer still lets layout improve from the
 * fixed estimator.
 */
export function createFontResolver(
  settings: WordSettings,
  onStatus: (status: FontStatus) => void
) {
  return defineFontResolver(async (request: FontResolutionRequest): Promise<FontConfigurationFragment> => {
    const supportedFamilies = await fontCatalog()
    const offered = supportedFamilies.length > 0 ? { supportedFamilies } : {}
    if (settings.loadSystemFontBytes === 'never') {
      onStatus({
        state: 'ready',
        loaded: 0,
        total: 0,
        message: '未加载系统字体字节，分页为估算值'
      })
      return offered
    }
    const already = new Set(
      (request.resolvedFaces ?? []).map((face) =>
        faceKey(face.family, face.weight, face.style)
      )
    )
    const families = [request.defaultFamily, ...request.families]
      .map((family) => family.trim())
      .filter((family, index, all) => family.length > 0 && all.indexOf(family) === index)
      .filter((family) => !already.has(faceKey(family, 400, 'normal')))
    const faces = families.flatMap((family) =>
      facesFor(family, settings.loadSystemFontBytes === 'always')
    )
    if (faces.length === 0) {
      onStatus({ state: 'ready', loaded: 0, total: 0 })
      return offered
    }
    const limit = settings.fontByteLimitMB * 1024 * 1024
    const sources: FontSource[] = []
    const budgetedFaces = new Set<string>()
    let used = 0
    let loaded = 0
    const failures: string[] = []
    for (const face of faces) {
      if (request.signal?.aborted) {
        break
      }
      try {
        const result = await loadFace(face, limit - used, budgetedFaces, request.signal)
        if (!result) {
          failures.push(`${face.family} ${face.weight} ${face.style} 超出字体字节预算`)
          continue
        }
        const created = createFontSource(
          result.bytes,
          { ...face, faceIndex: result.faceIndex },
          { maxFontBytes: MAX_FACE_BYTES }
        )
        if ('source' in created) {
          sources.push(created.source)
          if (!budgetedFaces.has(result.identity)) {
            budgetedFaces.add(result.identity)
            used += result.bytes.byteLength
          }
          loaded += 1
        } else {
          failures.push(`${face.family} ${face.weight} ${face.style}: ${created.failure.reason}`)
        }
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
      onStatus({
        state: 'loading',
        loaded,
        total: faces.length,
        message: failures[0]
      })
    }
    onStatus({
      state: failures.length > 0 ? 'partial' : 'ready',
      loaded,
      total: faces.length,
      message: failures[0]
    })
    return sources.length > 0 ? { ...offered, sources } : offered
  })
}
