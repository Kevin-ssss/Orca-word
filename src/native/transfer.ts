import type {
  ConversionDirection,
  CoexistStatus,
  DocStatus,
  TransferProgress
} from './types'

const UPLOAD_CHUNK = 40 * 1024
const DOWNLOAD_CHUNK = 512 * 1024
const FINISH_TIMEOUT_MS = 200_000
const PROGRESS_INTERVAL_MS = 100

type Request = (
  name: string,
  input?: unknown,
  options?: { timeoutMs?: number; signal?: AbortSignal }
) => Promise<unknown>

function request(): Request {
  const bridge = orca?.plugin
  if (!bridge) {
    throw new Error('此页面不在 Orca 插件 frame 中运行')
  }
  return bridge.request as unknown as Request
}

export async function workerRequest<T>(
  name: string,
  input?: unknown,
  timeoutMs?: number
): Promise<T> {
  return (await request()(name, input, timeoutMs ? { timeoutMs } : undefined)) as T
}

export async function docStatus(): Promise<DocStatus> {
  return (await request()('doc.status')) as DocStatus
}

export async function coexistStatus(): Promise<CoexistStatus> {
  return (await request()('coexist.status')) as CoexistStatus
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let offset = 0; offset < bytes.length; offset += step) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + step))
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

export function bytesFromBase64(value: string): Uint8Array {
  if (value.length === 0) {
    return new Uint8Array()
  }
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

async function release(transferId: string): Promise<void> {
  try {
    await request()('doc.release', { transferId })
  } catch {
    // The idle sweep in the worker will collect a lost transfer.
  }
}

/**
 * Converts a document through the worker in bounded chunks. The document never
 * travels as one giant JSON string, and a failed conversion releases its scratch
 * directory before the error reaches the UI.
 */
export async function convertDocument(
  direction: ConversionDirection,
  bytes: Uint8Array,
  onProgress?: (progress: TransferProgress) => void,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (bytes.byteLength === 0) {
    throw new Error('空文档不能转换')
  }
  const bridge = request()
  const call = (name: string, input?: unknown, options?: { timeoutMs?: number }) =>
    bridge(name, input, { ...options, signal })
  const begin = (await call('doc.begin', {
    direction,
    size: bytes.byteLength
  })) as { uploadId: string }
  const cancelWorker = () => {
    void bridge('doc.cancel', { transferId: begin.uploadId }).catch(() => {})
  }
  signal?.addEventListener('abort', cancelWorker, { once: true })
  let downloadId: string | null = null
  let lastProgressAt = Number.NEGATIVE_INFINITY
  const reportProgress = (next: TransferProgress) => {
    const now = performance.now()
    if (now - lastProgressAt < PROGRESS_INTERVAL_MS && next.done < next.total) {
      return
    }
    lastProgressAt = now
    onProgress?.(next)
  }
  try {
    onProgress?.({ phase: 'upload', done: 0, total: bytes.byteLength, label: '上传文档' })
    for (let offset = 0; offset < bytes.byteLength; offset += UPLOAD_CHUNK) {
      if (signal?.aborted) {
        throw new Error('转换已取消')
      }
      const end = Math.min(bytes.byteLength, offset + UPLOAD_CHUNK)
      await call('doc.write', {
        uploadId: begin.uploadId,
        offset,
        data: toBase64(bytes.subarray(offset, end))
      })
      reportProgress({
        phase: 'upload',
        done: end,
        total: bytes.byteLength,
        label: '上传文档'
      })
    }
    onProgress?.({ phase: 'convert', done: 0, total: 1, label: 'LibreOffice 转换' })
    const result = (await call(
      'doc.finish',
      { uploadId: begin.uploadId },
      { timeoutMs: FINISH_TIMEOUT_MS }
    )) as { downloadId: string; size: number; extension: string }
    downloadId = result.downloadId
    const output = new Uint8Array(result.size)
    let offset = 0
    while (offset < result.size) {
      const chunk = (await call('doc.read', {
        downloadId,
        offset,
        length: Math.min(DOWNLOAD_CHUNK, result.size - offset)
      })) as { data: string; bytes: number; eof: boolean }
      const decoded = bytesFromBase64(chunk.data)
      output.set(decoded, offset)
      offset += decoded.byteLength
      reportProgress({
        phase: 'download',
        done: offset,
        total: result.size,
        label: '下载结果'
      })
      if (chunk.eof || decoded.byteLength === 0) {
        break
      }
    }
    if (offset !== result.size) {
      throw new Error(`转换结果不完整：期望 ${result.size} 字节，收到 ${offset} 字节`)
    }
    return output
  } finally {
    signal?.removeEventListener('abort', cancelWorker)
    if (downloadId) {
      await release(downloadId)
    }
    await release(begin.uploadId)
  }
}
