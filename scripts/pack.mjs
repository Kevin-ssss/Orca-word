/**
 * Copies the runtime files of the plugin into `dist-plugin/` so it can be
 * installed through Settings -> Plugins -> Install plugin -> local folder
 * without dragging `node_modules`, sources, or build tooling along.
 *
 * Usage: node scripts/pack.mjs
 */
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TARGET = path.join(ROOT, 'dist-plugin')

const ENTRIES = [
  'orca-plugin.json',
  'main.mjs',
  'lib',
  'web',
  'README.md',
  'README.en.md',
  'LICENSE',
  'NOTICE',
  'THIRD_PARTY_NOTICES.md',
  'licenses'
]

/** Orca's installer limits (`out/main/index.js`, plugin tree walk). */
const MAX_ENTRIES = 2000
const MAX_BYTES = 50 * 1024 * 1024
const WINDOWS_DEVICE_NAME_RE =
  /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?$/i

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

/** Same segment rules as Orca's `plugin-path-safety.js`. */
function segmentError(segment) {
  if (segment.length === 0 || segment === '.' || segment === '..') {
    return 'empty and dot path segments are not allowed'
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    return 'path segments may not end with a dot or space'
  }
  if (/[<>:"|?*]/.test(segment) || [...segment].some((c) => c.charCodeAt(0) <= 31)) {
    return 'path segment contains a Windows-forbidden character'
  }
  if (WINDOWS_DEVICE_NAME_RE.test(segment)) {
    return 'path segment is a Windows reserved device name'
  }
  return null
}

/**
 * Mirrors Orca's plugin tree walk: reject symlinks and unsafe segments, cap the
 * tree at 2000 entries / 50 MB, and return the files in hash order.
 */
async function collect(rootDir, dir = rootDir, files = [], state = { entries: 0, bytes: 0 }) {
  const entries = await readdir(dir, { withFileTypes: true })
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    const problem = segmentError(entry.name)
    if (problem) {
      throw new Error(`不安全的路径片段 "${entry.name}"：${problem}`)
    }
    const absolute = path.join(dir, entry.name)
    const info = await lstat(absolute)
    state.entries += 1
    if (state.entries > MAX_ENTRIES) {
      throw new Error(`插件超过 ${MAX_ENTRIES} 个条目的安装上限`)
    }
    if (info.isSymbolicLink()) {
      throw new Error(`插件内容不允许符号链接：${path.relative(rootDir, absolute)}`)
    }
    if (info.isDirectory()) {
      await collect(rootDir, absolute, files, state)
    } else if (info.isFile()) {
      state.bytes += info.size
      if (state.bytes > MAX_BYTES) {
        throw new Error(`插件超过 ${MAX_BYTES} 字节的安装上限`)
      }
      files.push({ absolute, relative: path.relative(rootDir, absolute).replaceAll('\\', '/'), size: info.size })
    } else {
      throw new Error(`不支持的条目类型：${path.relative(rootDir, absolute)}`)
    }
  }
  return files
}

function writeBigUInt64(hash, value) {
  const buffer = Buffer.allocUnsafe(8)
  buffer.writeBigUInt64BE(BigInt(value))
  hash.update(buffer)
}

/** Orca names the installed directory after this hash, so print the same one. */
async function treeHash(files) {
  const hash = createHash('sha256')
  hash.update('orca-plugin-tree-v1\0')
  for (const file of files) {
    writeBigUInt64(hash, Buffer.byteLength(file.relative, 'utf8'))
    hash.update(file.relative, 'utf8')
    writeBigUInt64(hash, file.size)
    hash.update(await readFile(file.absolute))
  }
  return hash.digest('hex')
}

async function main() {
  if (!(await exists(path.join(ROOT, 'web', 'index.html')))) {
    throw new Error('web/index.html 不存在，请先运行 pnpm build')
  }
  await rm(TARGET, { recursive: true, force: true })
  await mkdir(TARGET, { recursive: true })
  for (const entry of ENTRIES) {
    const source = path.join(ROOT, entry)
    if (!(await exists(source))) {
      throw new Error(`缺少 ${entry}`)
    }
    await cp(source, path.join(TARGET, entry), { recursive: true })
  }

  const files = await collect(TARGET)
  const bytes = files.reduce((total, file) => total + file.size, 0)
  console.log(`打包完成：${TARGET}`)
  console.log(`  文件 ${files.length} 个 / ${(bytes / 1024).toFixed(1)} KB`)
  console.log(`  contentHash ${await treeHash(files)}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
