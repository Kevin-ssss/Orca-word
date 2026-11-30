/**
 * Chunked document conversion bridge.
 *
 * `plugin.request` carries at most 64 KiB of input and 1 MiB of output, while a
 * DOCX may be tens of megabytes. Uploads are written straight to a scratch file
 * at their offset; downloads are read at their offset. No handler ever holds the
 * whole document in a JSON string, and every transfer is released explicitly or
 * by the idle sweep.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, open, rm, stat } from 'node:fs/promises'
import path from 'node:path'

import {
  conversionSupport,
  convertDocxToLegacyDoc,
  convertDocxToPdf,
  convertLegacyDocToDocx
} from './convert.mjs'
import { removeDirectoryWithRetry } from './temp.mjs'

const MAX_BYTES = 64 * 1024 * 1024
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024
const UPLOAD_CHUNK = 40 * 1024
const DOWNLOAD_CHUNK = 512 * 1024
const IDLE_MS = 5 * 60_000
const SWEEP_MS = 60_000

const DIRECTIONS = {
  'doc-to-docx': { input: 'doc', output: 'docx', convert: convertLegacyDocToDocx },
  'docx-to-doc': { input: 'docx', output: 'doc', convert: convertDocxToLegacyDoc },
  'docx-to-pdf': { input: 'docx', output: 'pdf', convert: convertDocxToPdf }
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function positiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw fail('invalid_params', `${name} 必须是非负整数`)
  }
  return value
}

function base64Bytes(value, limit) {
  if (typeof value !== 'string' || value.length === 0) {
    throw fail('invalid_params', '缺少分块数据')
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.byteLength === 0 || bytes.byteLength > limit) {
    throw fail('invalid_params', `分块大小必须在 1..${limit} 字节之间`)
  }
  return bytes
}

/**
 * @param {{ root: string, log: (line: string) => void, getSettings: () => Promise<Record<string, unknown>> }} options
 */
export function createTransferManager({ root, log, getSettings }) {
  const uploads = new Map()
  const downloads = new Map()
  const active = new Map()
  let stopped = false

  const timer = setInterval(() => {
    void sweep()
  }, SWEEP_MS)
  timer.unref?.()

  async function sweep() {
    const now = Date.now()
    for (const [id, transfer] of uploads) {
      if (now - transfer.lastUsed > IDLE_MS) {
        await release({ id }).catch(() => {})
      }
    }
    for (const [id, transfer] of downloads) {
      if (now - transfer.lastUsed > IDLE_MS) {
        await release({ id }).catch(() => {})
      }
    }
  }

  async function getSettingsSafe() {
    try {
      return await getSettings()
    } catch {
      return {}
    }
  }

  async function begin(input) {
    const direction = DIRECTIONS[input?.direction]
    if (!direction) {
      throw fail('invalid_params', '不支持的转换方向')
    }
    const size = positiveInteger(input?.size, 'size')
    if (size === 0 || size > MAX_BYTES) {
      throw fail('too_large', `文档大小必须在 1..${MAX_BYTES} 字节之间`)
    }
    const id = randomBytes(12).toString('hex')
    const directory = path.join(root, id)
    await mkdir(directory, { recursive: true })
    const filePath = path.join(directory, `input.${direction.input}`)
    const handle = await open(filePath, 'w+')
    uploads.set(id, {
      id,
      directory,
      filePath,
      handle,
      direction,
      size,
      received: 0,
      lastUsed: Date.now()
    })
    return { uploadId: id }
  }

  async function write(input) {
    const transfer = uploads.get(input?.uploadId)
    if (!transfer) {
      throw fail('invalid_params', '上传会话不存在或已过期')
    }
    const offset = positiveInteger(input?.offset, 'offset')
    if (offset !== transfer.received) {
      throw fail('invalid_params', `分块顺序错误：期望 ${transfer.received}，收到 ${offset}`)
    }
    const bytes = base64Bytes(input?.data, UPLOAD_CHUNK)
    if (transfer.received + bytes.byteLength > transfer.size) {
      throw fail('invalid_params', '分块超出声明大小')
    }
    await transfer.handle.write(bytes, 0, bytes.byteLength, offset)
    transfer.received += bytes.byteLength
    transfer.lastUsed = Date.now()
    return { received: transfer.received, size: transfer.size }
  }

  async function finish(input, signal) {
    const transfer = uploads.get(input?.uploadId)
    if (!transfer) {
      throw fail('invalid_params', '上传会话不存在或已过期')
    }
    uploads.delete(transfer.id)
    await transfer.handle.close()
    if (transfer.received !== transfer.size) {
      await removeDirectoryWithRetry(transfer.directory, 2).catch(() => {})
      throw fail('invalid_params', '上传未完成，不能开始转换')
    }
    const settings = await getSettingsSafe()
    const outputDirectory = path.join(transfer.directory, 'out')
    const profileDirectory = path.join(transfer.directory, 'profile')
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) {
      controller.abort()
    }
    active.set(transfer.id, { controller, directory: transfer.directory })
    try {
      const outputPath = await transfer.direction.convert({
        sourcePath: transfer.filePath,
        outputDirectory,
        profileDirectory,
        sofficeOverride: typeof settings.libreOfficePath === 'string' ? settings.libreOfficePath : '',
        signal: controller.signal
      })
      const info = await stat(outputPath)
      if (info.size === 0 || info.size > MAX_OUTPUT_BYTES) {
        throw fail('too_large', `转换结果大小无效（${info.size} 字节）`)
      }
      const handle = await open(outputPath, 'r')
      const id = randomBytes(12).toString('hex')
      downloads.set(id, {
        id,
        directory: transfer.directory,
        handle,
        size: info.size,
        lastUsed: Date.now()
      })
      // The input half is no longer needed; keep the directory for the output.
      await rm(transfer.filePath, { force: true }).catch(() => {})
      log(`converted ${transfer.direction.input} → ${transfer.direction.output} (${info.size} bytes)`)
      return { downloadId: id, size: info.size, extension: transfer.direction.output }
    } catch (error) {
      await removeDirectoryWithRetry(transfer.directory, 2).catch(() => {})
      throw error
    } finally {
      signal?.removeEventListener('abort', abort)
      active.delete(transfer.id)
    }
  }

  async function cancel(input) {
    const id = input?.transferId ?? input?.uploadId ?? input?.downloadId
    const task = typeof id === 'string' ? active.get(id) : undefined
    if (!task) {
      return { cancelled: false }
    }
    task.controller.abort()
    active.delete(id)
    await removeDirectoryWithRetry(task.directory, 2).catch(() => {})
    return { cancelled: true }
  }

  async function read(input) {
    const transfer = downloads.get(input?.downloadId)
    if (!transfer) {
      throw fail('invalid_params', '下载会话不存在或已过期')
    }
    const offset = positiveInteger(input?.offset, 'offset')
    const length = positiveInteger(input?.length, 'length')
    if (length === 0 || length > DOWNLOAD_CHUNK) {
      throw fail('invalid_params', `下载块大小必须在 1..${DOWNLOAD_CHUNK} 之间`)
    }
    if (offset > transfer.size) {
      throw fail('invalid_params', '下载偏移超出文件大小')
    }
    const buffer = Buffer.allocUnsafe(Math.min(length, transfer.size - offset))
    const { bytesRead } = await transfer.handle.read(buffer, 0, buffer.byteLength, offset)
    transfer.lastUsed = Date.now()
    return {
      data: buffer.subarray(0, bytesRead).toString('base64'),
      offset,
      bytes: bytesRead,
      size: transfer.size,
      eof: offset + bytesRead >= transfer.size
    }
  }

  async function release(input) {
    const id = input?.transferId ?? input?.id ?? input?.uploadId ?? input?.downloadId
    const transfer = uploads.get(id) ?? downloads.get(id)
    if (!transfer) {
      return { released: false }
    }
    uploads.delete(id)
    downloads.delete(id)
    await transfer.handle?.close?.().catch(() => {})
    await removeDirectoryWithRetry(transfer.directory, 2).catch(() => {})
    return { released: true }
  }

  async function status() {
    const settings = await getSettingsSafe()
    return conversionSupport(
      typeof settings.libreOfficePath === 'string' ? settings.libreOfficePath : ''
    )
  }

  async function cleanup() {
    stopped = true
    clearInterval(timer)
    for (const id of [...uploads.keys()]) {
      await release({ id }).catch(() => {})
    }
    for (const id of [...downloads.keys()]) {
      await release({ id }).catch(() => {})
    }
    for (const task of active.values()) {
      task.controller.abort()
      await removeDirectoryWithRetry(task.directory, 2).catch(() => {})
    }
    active.clear()
    await removeDirectoryWithRetry(root, 3).catch(() => {})
  }

  return {
    begin,
    write,
    finish,
    read,
    release,
    cancel,
    status,
    cleanup,
    isRunning: () => !stopped
  }
}
