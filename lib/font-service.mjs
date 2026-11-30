/**
 * Font byte service for the editor frame.
 *
 * The frame cannot read disk and its host bridge moves at most 1 MiB per
 * response, so a system font is gzipped once in the worker and served in
 * chunks. The LRU keeps a few recently used faces compressed, which makes
 * reopening the same document cheap; the frame keeps its own IndexedDB cache.
 */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzip as gzipCallback } from 'node:zlib'

import { resolveSystemFace, systemFamilies } from './fonts.mjs'

const gzip = promisify(gzipCallback)
const MAX_FACE_BYTES = 64 * 1024 * 1024
const CHUNK_BYTES = 512 * 1024
const MAX_CACHED_FACES = 4
const MAX_CACHED_BYTES = 96 * 1024 * 1024

const STYLE_VALUES = new Set(['normal', 'italic'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function validateFace(input) {
  if (typeof input?.family !== 'string' || input.family.trim().length === 0 || input.family.length > 256) {
    throw fail('invalid_params', '字体族名称无效')
  }
  const weight = Number(input.weight ?? 400)
  if (!Number.isFinite(weight) || weight < 1 || weight > 1000) {
    throw fail('invalid_params', '字体字重无效')
  }
  const style = input.style === 'italic' ? 'italic' : 'normal'
  if (!STYLE_VALUES.has(style)) {
    throw fail('invalid_params', '字体样式无效')
  }
  return { family: input.family, weight, style }
}

export function createFontService({ log }) {
  const cache = new Map()

  function evict() {
    const entries = [...cache.values()]
      .filter((entry) => entry.gzip)
      .sort((left, right) => left.lastUsed - right.lastUsed)
    let total = entries.reduce((sum, entry) => sum + entry.gzip.byteLength, 0)
    while (entries.length > MAX_CACHED_FACES || total > MAX_CACHED_BYTES) {
      const entry = entries.shift()
      if (!entry) {
        break
      }
      cache.delete(entry.key)
      total -= entry.gzip.byteLength
    }
  }

  async function metadataEntry(input) {
    const request = validateFace(input)
    const face = await resolveSystemFace(request.family, request.weight, request.style)
    if (!face) {
      throw fail('not_found', `本机没有字体 ${request.family} 的 ${request.weight} ${request.style} 字面`)
    }
    const info = await stat(face.path)
    const key = `${face.path}\u0000${face.faceIndex}`
    const faceId = createHash('sha256').update(key).digest('hex').slice(0, 16)
    const existing = cache.get(key)
    if (existing && existing.mtimeMs === info.mtimeMs && existing.size === info.size) {
      existing.lastUsed = Date.now()
      existing.faceId = faceId
      return existing
    }
    const entry = {
      key,
      path: face.path,
      faceIndex: face.faceIndex,
      faceId,
      mtimeMs: info.mtimeMs,
      size: info.size,
      gzip: null,
      lastUsed: Date.now()
    }
    cache.set(key, entry)
    return entry
  }

  async function compressedBytes(entry) {
    if (entry.gzip) {
      entry.lastUsed = Date.now()
      return entry.gzip
    }
    const bytes = await readFile(entry.path)
    if (bytes.byteLength > MAX_FACE_BYTES) {
      throw fail('too_large', '字体文件超过单个字面字节上限')
    }
    const compressed = await gzip(bytes, { level: 6 })
    entry.gzip = compressed
    entry.lastUsed = Date.now()
    evict()
    log(`font ${entry.path}#${entry.faceIndex}: ${entry.size} → ${compressed.byteLength} bytes`)
    return compressed
  }

  return {
    async list() {
      return await systemFamilies()
    },

    async meta(input) {
      const entry = await metadataEntry(input)
      return {
        faceId: entry.faceId,
        faceIndex: entry.faceIndex,
        mtimeMs: entry.mtimeMs,
        size: entry.size
      }
    },

    async chunk(input) {
      const offset = Number(input?.offset ?? 0)
      const length = Number(input?.length ?? CHUNK_BYTES)
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw fail('invalid_params', '字体偏移无效')
      }
      if (!Number.isSafeInteger(length) || length <= 0 || length > CHUNK_BYTES) {
        throw fail('invalid_params', `字体分块必须在 1..${CHUNK_BYTES} 字节之间`)
      }
      const entry = await metadataEntry(input)
      const gzip = await compressedBytes(entry)
      const total = gzip.byteLength
      if (offset >= total) {
        return {
          data: '',
          faceId: entry.faceId,
          faceIndex: entry.faceIndex,
          mtimeMs: entry.mtimeMs,
          size: entry.size,
          total,
          eof: true
        }
      }
      const end = Math.min(total, offset + length)
      return {
        data: gzip.subarray(offset, end).toString('base64'),
        faceId: entry.faceId,
        faceIndex: entry.faceIndex,
        mtimeMs: entry.mtimeMs,
        size: entry.size,
        total,
        eof: end >= total
      }
    },

    clear() {
      cache.clear()
    }
  }
}
