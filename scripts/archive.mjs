import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = path.join(ROOT, 'dist-plugin')
const packageJson = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'))
const output = path.join(ROOT, 'release', `orca-word-${packageJson.version}.zip`)

async function collect(dir, base, files) {
  const entries = await readdir(dir, { withFileTypes: true })
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name)
    const relative = path.posix.join(base, entry.name)
    if (entry.isDirectory()) {
      await collect(absolute, relative, files)
    } else if (entry.isFile()) {
      files[relative] = new Uint8Array(await readFile(absolute))
    }
  }
}

const files = {}
await collect(SOURCE, '', files)
const archive = zipSync(files, {
  level: 6,
  // fflate writes this date with local getters. A UTC instant can fall in
  // 1979 west of Greenwich, which fflate rejects; use a local 1980 date so the
  // encoded ZIP timestamp is identical in every timezone.
  mtime: new Date(1980, 0, 1, 0, 0, 0)
})
await mkdir(path.dirname(output), { recursive: true })
await writeFile(output, archive)
console.log(`发布包: ${output}`)
console.log(`  文件 ${Object.keys(files).length} 个 / ${(archive.byteLength / 1024).toFixed(1)} KB`)
