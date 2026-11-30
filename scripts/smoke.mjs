/**
 * Worker smoke test. Runs the real font service and chunked LibreOffice bridge
 * against this machine. No HTTP server, no Orca frame: every assertion is about
 * bytes this plugin produces.
 */
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

import { conversionSupport } from '../lib/convert.mjs'
import { createFontService } from '../lib/font-service.mjs'
import { createSessionRoot } from '../lib/temp.mjs'
import { createTransferManager } from '../lib/transfer.mjs'

const log = (line) => console.log(`  [worker] ${line}`)
const passed = []

function pass(name, detail = '') {
  passed.push(name)
  console.log(`PASS  ${name}${detail ? ` :: ${detail}` : ''}`)
}

const CHUNK = 40 * 1024
const READ = 512 * 1024

async function roundTrip(manager, direction, bytes) {
  const begun = await manager.begin({ direction, size: bytes.byteLength })
  for (let offset = 0; offset < bytes.byteLength; offset += CHUNK) {
    const end = Math.min(bytes.byteLength, offset + CHUNK)
    await manager.write({
      uploadId: begun.uploadId,
      offset,
      data: Buffer.from(bytes.subarray(offset, end)).toString('base64')
    })
  }
  const finished = await manager.finish({ uploadId: begun.uploadId })
  const output = new Uint8Array(finished.size)
  let offset = 0
  while (offset < finished.size) {
    const chunk = await manager.read({
      downloadId: finished.downloadId,
      offset,
      length: Math.min(READ, finished.size - offset)
    })
    const decoded = Buffer.from(chunk.data, 'base64')
    output.set(decoded, offset)
    offset += decoded.byteLength
    if (chunk.eof || decoded.byteLength === 0) {
      break
    }
  }
  await manager.release({ transferId: finished.downloadId })
  assert.equal(offset, finished.size, `${direction} 输出长度`)
  return output
}

const root = await createSessionRoot()
const manager = createTransferManager({ root, log, getSettings: async () => ({}) })
const fonts = createFontService({ log })

try {
  const support = conversionSupport()
  assert.equal(support.available, true, 'LibreOffice 必须可用')
  pass('LibreOffice 可用', support.path)

  const { families, complete } = await fonts.list()
  assert.equal(complete, true, '字体目录应完整')
  assert.ok(families.length > 20, `字体族数量 ${families.length}`)
  assert.ok(families.includes('等线'), '字体目录包含等线')
  pass('字体目录', `${families.length} 个家族`)

  const meta = await fonts.meta({ family: 'Calibri', weight: 400, style: 'normal' })
  assert.ok(meta.size > 100_000, 'Calibri 字面大小')
  assert.equal('gzipSize' in meta, false, 'meta 不应压缩字体')
  const chunks = []
  let offset = 0
  let total = 0
  for (;;) {
    const part = await fonts.chunk({
      family: 'Calibri',
      weight: 400,
      style: 'normal',
      offset,
      length: 512 * 1024
    })
    const data = Buffer.from(part.data, 'base64')
    chunks.push(data)
    offset += data.byteLength
    total = part.total
    if (part.eof) {
      break
    }
  }
  const compressed = Buffer.concat(chunks)
  assert.equal(compressed.byteLength, total, 'gzip 分块总长')
  const font = gunzipSync(compressed)
  const magic = font.subarray(0, 4).toString('latin1')
  assert.ok(
    magic === 'OTTO' || magic === 'ttcf' || font.readUInt32BE(0) === 0x00010000,
    `字体魔数 ${magic}`
  )
  assert.equal(font.byteLength <= meta.size, true, '解压不超过声明大小')
  pass('字体分块与 gzip', `${meta.size} → ${compressed.byteLength} 字节首块`)

  const docx = new Uint8Array(await readFile(path.resolve('test/fixtures/sample.docx')))
  assert.equal(Buffer.from(docx.subarray(0, 2)).toString('latin1'), 'PK')

  const pdf = await roundTrip(manager, 'docx-to-pdf', docx)
  assert.equal(Buffer.from(pdf.subarray(0, 4)).toString('latin1'), '%PDF')
  pass('DOCX → PDF', `${pdf.byteLength} 字节`)

  const legacy = await roundTrip(manager, 'docx-to-doc', docx)
  assert.deepEqual([...legacy.subarray(0, 4)], [0xd0, 0xcf, 0x11, 0xe0])
  pass('DOCX → DOC', `${legacy.byteLength} 字节`)

  const back = await roundTrip(manager, 'doc-to-docx', legacy)
  assert.equal(Buffer.from(back.subarray(0, 2)).toString('latin1'), 'PK')
  pass('DOC → DOCX', `${back.byteLength} 字节`)

  await manager.cleanup()
  await assert.rejects(stat(root), '临时目录应被删除')
  pass('转换目录清理')
} finally {
  await manager.cleanup().catch(() => {})
}

console.log(`\n${passed.length}/${passed.length} checks passed`)
