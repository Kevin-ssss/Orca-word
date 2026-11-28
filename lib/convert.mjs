/**
 * LibreOffice bridge.
 *
 * The editor itself reads and writes DOCX in the browser. LibreOffice is kept
 * for formats and outputs the browser engine cannot produce on its own:
 * Word 97-2003 `.doc` and PDF. Conversions are serialized because concurrent
 * soffice runs against one user profile collide, and each run gets a private
 * profile directory.
 */
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const CONVERT_TIMEOUT_MS = 120_000
const PDF_TIMEOUT_MS = 180_000

function candidatePaths() {
  const candidates = []
  if (process.platform === 'win32') {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      if (root) {
        candidates.push(path.join(root, 'LibreOffice', 'program', 'soffice.exe'))
      }
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/LibreOffice.app/Contents/MacOS/soffice')
  } else {
    candidates.push('/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice')
  }
  return candidates
}

function executableName() {
  return process.platform === 'win32' ? 'soffice.exe' : 'soffice'
}

/** Accepts an executable, a program directory, or an empty value. */
function normalizeSoffice(value) {
  if (typeof value !== 'string') {
    return null
  }
  const candidate = value.trim()
  if (candidate.length === 0) {
    return null
  }
  try {
    if (statSync(candidate).isDirectory()) {
      const inside = path.join(candidate, executableName())
      return existsSync(inside) ? inside : null
    }
    return candidate
  } catch {
    return null
  }
}

const cachedSoffice = new Map()

/** A settings change may point at a newly installed or moved LibreOffice. */
export function clearSofficeCache() {
  cachedSoffice.clear()
}

/** Absolute path of the LibreOffice CLI, or null when it is not installed. */
export function findSoffice(override = '') {
  const key = typeof override === 'string' ? override.trim().toLowerCase() : ''
  if (cachedSoffice.has(key)) {
    return cachedSoffice.get(key)
  }
  const explicit = normalizeSoffice(override)
  if (explicit) {
    cachedSoffice.set(key, explicit)
    return explicit
  }
  if (key.length > 0) {
    cachedSoffice.set(key, null)
    return null
  }
  const searchPath = process.env.PATH ?? ''
  for (const directory of searchPath.split(path.delimiter)) {
    if (!directory) {
      continue
    }
    const candidate = path.join(directory, executableName())
    if (existsSync(candidate)) {
      cachedSoffice.set(key, candidate)
      return candidate
    }
  }
  for (const candidate of candidatePaths()) {
    if (existsSync(candidate)) {
      cachedSoffice.set(key, candidate)
      return candidate
    }
  }
  cachedSoffice.set(key, null)
  return null
}

export function conversionSupport(override = '') {
  const soffice = findSoffice(override)
  return {
    available: soffice !== null,
    engine: soffice ? 'libreoffice' : null,
    path: soffice
  }
}

let queue = Promise.resolve()

/**
 * Converts `sourcePath` into `targetExtension` inside `outputDirectory`.
 * Serialized: concurrent LibreOffice runs against one user profile collide.
 */
export function convertDocument({
  sourcePath,
  targetExtension,
  outputDirectory,
  profileDirectory,
  sofficeOverride = '',
  signal
}) {
  const run = () =>
    convertOnce({
      sourcePath,
      targetExtension,
      outputDirectory,
      profileDirectory,
      sofficeOverride,
      signal
    })
  const result = queue.then(run, run)
  queue = result.then(
    () => undefined,
    () => undefined
  )
  return result
}

function cancelledError() {
  const error = new Error('转换已取消')
  error.code = 'cancelled'
  return error
}

/** soffice.exe launches soffice.bin; killing only the wrapper leaves it running. */
function killProcessTree(child) {
  const pid = child?.pid
  if (!pid) {
    return
  }
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.on('error', () => {})
    } catch {
      child.kill()
    }
    return
  }
  child.kill('SIGKILL')
}

async function convertOnce({
  sourcePath,
  targetExtension,
  outputDirectory,
  profileDirectory,
  sofficeOverride,
  signal
}) {
  if (signal?.aborted) {
    throw cancelledError()
  }
  const soffice = findSoffice(sofficeOverride)
  if (!soffice) {
    const error = new Error('未检测到 LibreOffice，无法处理旧版 .doc 或导出 PDF')
    error.code = 'unavailable'
    throw error
  }
  await mkdir(outputDirectory, { recursive: true })
  await mkdir(profileDirectory, { recursive: true })
  const expectedPath = path.join(
    outputDirectory,
    `${path.basename(sourcePath, path.extname(sourcePath))}.${targetExtension}`
  )
  const args = [
    '--headless',
    '--norestore',
    '--nolockcheck',
    '--nodefault',
    '--nofirststartwizard',
    `-env:UserInstallation=${pathToFileURL(profileDirectory).href}`,
    '--convert-to',
    targetExtension,
    '--outdir',
    outputDirectory,
    sourcePath
  ]
  const timeoutMs = targetExtension === 'pdf' ? PDF_TIMEOUT_MS : CONVERT_TIMEOUT_MS

  await new Promise((resolve, reject) => {
    const child = spawn(soffice, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let settled = false
    const finish = (error) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    const timer = setTimeout(() => {
      killProcessTree(child)
      finish(new Error(`LibreOffice 转换超时（${timeoutMs / 1000}s）`))
    }, timeoutMs)
    const onAbort = () => {
      killProcessTree(child)
      finish(cancelledError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const stderr = []
    child.stderr?.on('data', (chunk) => stderr.push(chunk))
    child.on('error', (error) => {
      const wrapped = new Error(`LibreOffice 启动失败：${error.message}`)
      wrapped.code = 'unavailable'
      finish(wrapped)
    })
    child.on('close', (code) => {
      if (code === 0) {
        finish(null)
        return
      }
      const detail = Buffer.concat(stderr).toString('utf8').trim()
      finish(new Error(`LibreOffice 转换失败（退出码 ${code}）${detail ? `：${detail}` : ''}`))
    })
  })

  if (existsSync(expectedPath)) {
    return expectedPath
  }
  // LibreOffice occasionally writes an upper/lower-case variant of the extension.
  const produced = (await readdir(outputDirectory)).find(
    (name) =>
      name.toLowerCase() === path.basename(expectedPath).toLowerCase() &&
      !name.startsWith('.')
  )
  if (produced) {
    return path.join(outputDirectory, produced)
  }
  throw new Error('LibreOffice 未产出转换结果')
}

/** Converts a legacy `.doc` into an editable `.docx` inside the session directory. */
export function convertLegacyDocToDocx(options) {
  return convertDocument({ ...options, targetExtension: 'docx' })
}

/** Converts an edited `.docx` back into the legacy `.doc` format. */
export function convertDocxToLegacyDoc(options) {
  return convertDocument({ ...options, targetExtension: 'doc' })
}

/** Renders a DOCX to PDF with the same serialized LibreOffice queue. */
export function convertDocxToPdf(options) {
  return convertDocument({ ...options, targetExtension: 'pdf' })
}
