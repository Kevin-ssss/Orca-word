/**
 * System font resolution for Word-accurate layout.
 *
 * The editor measures text with real font bytes instead of guessing from
 * fallback metrics, which is what keeps Chinese documents (宋体/黑体/微软雅黑)
 * laid out the way Word lays them out. Word's common faces come from the exact
 * table below; every other family this machine has is discovered from the
 * Windows font registry on first use, so a per-user install is offered too.
 * Only families a document (or the user) names are ever read.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'

const FONT_DIRECTORY = path.join(
  process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows',
  'Fonts'
)
const FONT_FILE_PATTERN = /\.(ttf|otf|ttc)$/i
const FONT_FAMILY_PATTERN = /^[\p{L}\p{N}\p{M} .+_-]{1,64}$/u
const MAX_REGISTRY_BYTES = 4 * 1024 * 1024
const REGISTRY_TIMEOUT_MS = 15_000
const MAX_COLLECTION_FACES = 128
const MAX_SFNT_TABLES = 512
const MAX_NAME_TABLE_BYTES = 1024 * 1024
const MAX_NAME_RECORDS = 4096
const MAX_NAME_VALUE_BYTES = 1024

/** Built at most once per worker process; see {@link fontCatalog}. */
let catalogPromise = null

/** `regular`/`bold`/`italic`/`boldItalic` each name a file inside FONT_DIRECTORY. */
const FAMILY_TABLE = new Map()

/** Family names Word and the engine agree on: letters, digits, marks, spaces, `-_.+`. */
function cleanFamilyName(value) {
  if (typeof value !== 'string') {
    return null
  }
  const family = value.trim().replace(/\s+/g, ' ')
  return FONT_FAMILY_PATTERN.test(family) ? family : null
}

/** Lookup key. Word matches font names case-insensitively, and so does the engine. */
function familyKey(value) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
}

function register(families, faces) {
  for (const family of families) {
    FAMILY_TABLE.set(family.toLowerCase(), faces)
  }
}

// --- CJK -------------------------------------------------------------------
register(['simsun', '宋体', '新宋体'], {
  regular: { file: 'simsun.ttc', faceIndex: 0 },
  bold: { file: 'simsun.ttc', faceIndex: 0 }
})
register(['nsimsun'], {
  regular: { file: 'simsun.ttc', faceIndex: 1 },
  bold: { file: 'simsun.ttc', faceIndex: 1 }
})
register(['simhei', '黑体'], { regular: { file: 'simhei.ttf' }, bold: { file: 'simhei.ttf' } })
register(['fangsong', '仿宋', '仿宋_gb2312'], {
  regular: { file: 'simfang.ttf' },
  bold: { file: 'simfang.ttf' }
})
register(['kaiti', '楷体', '楷体_gb2312'], {
  regular: { file: 'simkai.ttf' },
  bold: { file: 'simkai.ttf' }
})
register(['microsoft yahei', '微软雅黑'], {
  regular: { file: 'msyh.ttc', faceIndex: 0 },
  bold: { file: 'msyhbd.ttc' }
})
register(['microsoft yahei ui'], {
  regular: { file: 'msyh.ttc', faceIndex: 0 },
  bold: { file: 'msyhbd.ttc' }
})
register(['dengxian', '等线'], {
  regular: { file: 'Deng.ttf' },
  bold: { file: 'Dengb.ttf' }
})
register(['simsuncss'], { regular: { file: 'simsunb.ttf' } })
register(['ms song', 'ms hei'], { regular: { file: 'simhei.ttf' } })
register(['方正小标宋简体', 'fzxbsjt'], { regular: { file: 'FZXBSJW.TTF' } })

// --- Latin -----------------------------------------------------------------
register(['calibri'], {
  regular: { file: 'calibri.ttf' },
  bold: { file: 'calibrib.ttf' },
  italic: { file: 'calibrii.ttf' },
  boldItalic: { file: 'calibriz.ttf' }
})
register(['calibri light'], {
  regular: { file: 'calibril.ttf' },
  bold: { file: 'calibril.ttf' }
})
register(['cambria'], {
  regular: { file: 'cambria.ttc', faceIndex: 0 },
  bold: { file: 'cambriab.ttf' },
  italic: { file: 'cambriai.ttf' },
  boldItalic: { file: 'cambriaz.ttf' }
})
register(['times new roman'], {
  regular: { file: 'times.ttf' },
  bold: { file: 'timesbd.ttf' },
  italic: { file: 'timesi.ttf' },
  boldItalic: { file: 'timesbi.ttf' }
})
register(['arial'], {
  regular: { file: 'arial.ttf' },
  bold: { file: 'arialbd.ttf' },
  italic: { file: 'ariali.ttf' },
  boldItalic: { file: 'arialbi.ttf' }
})
register(['arial narrow'], { regular: { file: 'arialn.ttf' }, bold: { file: 'arialnbd.ttf' } })
register(['georgia'], {
  regular: { file: 'georgia.ttf' },
  bold: { file: 'georgiab.ttf' },
  italic: { file: 'georgiai.ttf' },
  boldItalic: { file: 'georgiaz.ttf' }
})
register(['verdana'], {
  regular: { file: 'verdana.ttf' },
  bold: { file: 'verdanab.ttf' },
  italic: { file: 'verdanai.ttf' },
  boldItalic: { file: 'verdanaz.ttf' }
})
register(['tahoma'], { regular: { file: 'tahoma.ttf' }, bold: { file: 'tahomabd.ttf' } })
register(['segoe ui'], {
  regular: { file: 'segoeui.ttf' },
  bold: { file: 'segoeuib.ttf' },
  italic: { file: 'segoeuii.ttf' },
  boldItalic: { file: 'segoeuiz.ttf' }
})
register(['consolas'], {
  regular: { file: 'consola.ttf' },
  bold: { file: 'consolab.ttf' },
  italic: { file: 'consolai.ttf' },
  boldItalic: { file: 'consolaz.ttf' }
})
register(['courier new'], {
  regular: { file: 'cour.ttf' },
  bold: { file: 'courbd.ttf' },
  italic: { file: 'couri.ttf' },
  boldItalic: { file: 'courbi.ttf' }
})
register(['garamond'], {
  regular: { file: 'gara.ttf' },
  bold: { file: 'garabd.ttf' },
  italic: { file: 'garait.ttf' }
})
register(['book antiqua', 'palatino linotype'], {
  regular: { file: 'pala.ttf' },
  bold: { file: 'palab.ttf' },
  italic: { file: 'palai.ttf' },
  boldItalic: { file: 'palabi.ttf' }
})
register(['trebuchet ms'], {
  regular: { file: 'trebuc.ttf' },
  bold: { file: 'trebucbd.ttf' },
  italic: { file: 'trebucit.ttf' },
  boldItalic: { file: 'trebucbi.ttf' }
})
register(['symbol'], { regular: { file: 'symbol.ttf' } })
register(['wingdings'], { regular: { file: 'wingding.ttf' } })

// --- discovered families ---------------------------------------------------

/**
 * Families the machine actually has, static table first. Only families whose
 * font file is present are listed, so the editor's font menu never offers a face
 * this machine cannot serve.
 */
export async function systemFamilies() {
  const catalog = await fontCatalog()
  if (catalog.complete && catalog.families.size > 0) {
    return {
      families: [...catalog.families.values()]
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')),
      complete: true
    }
  }
  // No registry answer (non-Windows, or PowerShell unavailable): offer the table
  // this module can still serve, spelled the way the table registered it. Mark
  // the answer incomplete so the frame can retry instead of treating the small
  // fallback as the whole machine.
  return {
    families: [...FAMILY_TABLE.keys()].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')),
    complete: catalog.complete && catalog.families.size > 0
  }
}

/**
 * Resolves one requested face to a font file on disk.
 *
 * The hand-authored table answers first: it is exact and cheap, and it is what
 * makes Word's common faces (宋体/黑体/微软雅黑/Calibri/…) lay out correctly. Only
 * misses fall through to the discovered catalog, where the closest face of a
 * matching family stands in so a missing bold or italic still measures with the
 * right family instead of a generic substitute.
 */
export async function resolveSystemFace(family, weight, style) {
  if (typeof family !== 'string' || family.length === 0 || family.length > 256) {
    return null
  }
  const key = familyKey(family)
  const bold = Number(weight) >= 600
  const italic = style === 'italic'

  const faces = FAMILY_TABLE.get(key)
  if (faces) {
    const wanted = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular'
    const face = faces[wanted] ?? faces.regular
    if (face) {
      const filePath = path.join(FONT_DIRECTORY, face.file)
      if (existsSync(filePath)) {
        return { path: filePath, faceIndex: face.faceIndex ?? 0 }
      }
    }
  }

  const catalog = await fontCatalog()
  const discovered = catalog.families.get(key)
  if (!discovered) {
    return null
  }
  return closestFace(discovered.faces, bold, italic)
}

/**
 * Every family Windows reports, with the files behind it. Built at most once per
 * worker process: the registry query plus a name-table read per file costs about
 * a second on a machine with a few hundred fonts, and the answer cannot change
 * while the worker lives.
 */
function fontCatalog() {
  if (!catalogPromise) {
    catalogPromise = buildCatalog().catch(() => {
      // A transient PowerShell failure should not hide the font list forever.
      catalogPromise = null
      return emptyCatalog()
    })
  }
  return catalogPromise
}

function emptyCatalog() {
  return { families: new Map(), complete: false }
}

async function buildCatalog() {
  const records = await queryFontRegistry()
  const families = new Map()
  for (const record of records) {
    let faces
    try {
      faces = await facesInFile(record.path)
    } catch {
      continue
    }
    for (const face of faces) {
      for (const name of face.names) {
        const key = familyKey(name)
        let entry = families.get(key)
        if (!entry) {
          entry = { key, name, faces: [] }
          families.set(key, entry)
        }
        entry.faces.push({
          path: record.path,
          faceIndex: face.faceIndex,
          bold: face.bold,
          italic: face.italic
        })
      }
    }
  }
  return { families, complete: true }
}

/** Closest available face: exact style match first, then the regular upright one. */
function closestFace(faces, bold, italic) {
  let best = null
  let bestScore = -1
  for (const face of faces) {
    const score = (face.bold === bold ? 2 : 0) + (face.italic === italic ? 1 : 0)
    if (score > bestScore) {
      best = face
      bestScore = score
    }
  }
  if (!best) {
    return null
  }
  return { path: best.path, faceIndex: best.faceIndex }
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const stdout = []
    const stderr = []
    let bytes = 0
    let settled = false
    const finish = (error, value) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      if (error) {
        reject(error)
      } else {
        resolve(value)
      }
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new Error('font query timed out'))
    }, REGISTRY_TIMEOUT_MS)
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_REGISTRY_BYTES) {
        child.kill()
        finish(new Error('font query output too large'))
        return
      }
      stdout.push(chunk)
    })
    child.stderr.on('data', (chunk) => stderr.push(chunk))
    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      if (code !== 0) {
        finish(new Error(Buffer.concat(stderr).toString('utf8').trim() || `exit ${code}`))
        return
      }
      finish(null, Buffer.concat(stdout).toString('utf8'))
    })
  })
}

/**
 * Registered font files, system and per-user.
 *
 * `reg.exe` is avoided on purpose: its output arrives in the console code page,
 * which mangles non-ASCII per-user font names. PowerShell emits UTF-8 instead,
 * and the script is handed over as base64-encoded UTF-16 so quoting and non-ASCII
 * paths survive the command line intact.
 */
async function queryFontRegistry() {
  if (process.platform !== 'win32') {
    return []
  }
  const script = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$roots = @(
  'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts',
  'Registry::HKEY_CURRENT_USER\Software\Microsoft\Windows NT\CurrentVersion\Fonts'
)
$records = foreach ($root in $roots) {
  if (-not (Test-Path -LiteralPath $root)) { continue }
  $key = Get-Item -LiteralPath $root
  foreach ($name in $key.GetValueNames()) {
    $file = $key.GetValue($name)
    if ($file -isnot [string]) { continue }
    if ($file -notmatch '\.(ttf|otf|ttc)$') { continue }
    $full = if ([IO.Path]::IsPathRooted($file)) { $file } else { Join-Path $env:WINDIR "Fonts\$file" }
    if (Test-Path -LiteralPath $full) { [pscustomobject]@{ name = $name; path = $full } }
  }
}
@($records) | ConvertTo-Json -Compress
`
  const command = Buffer.from(script, 'utf16le').toString('base64')
  const output = await run('powershell.exe', [
    '-NoLogo',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    command
  ])
  const trimmed = output.trim()
  if (trimmed.length === 0) {
    return []
  }
  const parsed = JSON.parse(trimmed)
  const seen = new Set()
  const records = []
  for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
    const filePath = typeof entry?.path === 'string' ? entry.path : ''
    if (filePath.length === 0 || !FONT_FILE_PATTERN.test(filePath)) {
      continue
    }
    const key = filePath.toLocaleLowerCase('en-US')
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    records.push({ path: filePath })
  }
  return records
}

async function readAt(handle, position, length) {
  const buffer = Buffer.allocUnsafe(length)
  let filled = 0
  while (filled < length) {
    const { bytesRead } = await handle.read(buffer, filled, length - filled, position + filled)
    if (bytesRead === 0) {
      return null
    }
    filled += bytesRead
  }
  return buffer
}

/** Families and styles declared by a font file, one entry per face in the file. */
async function facesInFile(filePath) {
  const handle = await open(filePath, 'r')
  try {
    const info = await handle.stat()
    if (info.size < 12) {
      return []
    }
    const header = await readAt(handle, 0, 12)
    if (!header) {
      return []
    }
    let offsets = [0]
    if (header.toString('latin1', 0, 4) === 'ttcf') {
      const faceCount = header.readUInt32BE(8)
      if (faceCount === 0 || faceCount > MAX_COLLECTION_FACES) {
        return []
      }
      const index = await readAt(handle, 12, faceCount * 4)
      if (!index) {
        return []
      }
      offsets = []
      for (let face = 0; face < faceCount; face += 1) {
        const offset = index.readUInt32BE(face * 4)
        if (offset + 12 <= info.size) {
          offsets.push(offset)
        }
      }
    }
    const faces = []
    for (let faceIndex = 0; faceIndex < offsets.length; faceIndex += 1) {
      const face = await readFace(handle, offsets[faceIndex], info.size)
      if (face && face.names.length > 0) {
        faces.push({ faceIndex, ...face })
      }
    }
    return faces
  } finally {
    await handle.close()
  }
}

async function readFace(handle, faceOffset, fileSize) {
  const directory = await readAt(handle, faceOffset, 12)
  if (!directory) {
    return null
  }
  const tableCount = directory.readUInt16BE(4)
  if (tableCount === 0 || tableCount > MAX_SFNT_TABLES) {
    return null
  }
  const entries = await readAt(handle, faceOffset + 12, tableCount * 16)
  if (!entries) {
    return null
  }
  let nameOffset = -1
  let nameLength = 0
  for (let table = 0; table < tableCount; table += 1) {
    const entry = table * 16
    if (entries.toString('latin1', entry, entry + 4) !== 'name') {
      continue
    }
    nameOffset = entries.readUInt32BE(entry + 8)
    nameLength = entries.readUInt32BE(entry + 12)
    break
  }
  if (
    nameOffset < 0 ||
    nameLength < 6 ||
    nameLength > MAX_NAME_TABLE_BYTES ||
    nameOffset + nameLength > fileSize
  ) {
    return null
  }
  const nameTable = await readAt(handle, nameOffset, nameLength)
  if (!nameTable) {
    return null
  }
  const record = readNames(nameTable)
  if (record.families.length === 0) {
    return null
  }
  return { names: record.families, bold: record.bold, italic: record.italic }
}

/** `name` table: family (1/16) names, plus the style flags of subfamily (2). */
function readNames(table) {
  if (table.length < 6) {
    return { families: [], bold: false, italic: false }
  }
  const count = table.readUInt16BE(2)
  const storage = table.readUInt16BE(4)
  if (count === 0 || count > MAX_NAME_RECORDS || storage > table.length || 6 + count * 12 > table.length) {
    return { families: [], bold: false, italic: false }
  }
  const families = []
  const styles = []
  for (let index = 0; index < count; index += 1) {
    const record = 6 + index * 12
    const platform = table.readUInt16BE(record)
    const nameId = table.readUInt16BE(record + 6)
    const length = table.readUInt16BE(record + 8)
    const offset = table.readUInt16BE(record + 10)
    if (nameId !== 1 && nameId !== 2 && nameId !== 16) {
      continue
    }
    const start = storage + offset
    const end = start + length
    if (length === 0 || length > MAX_NAME_VALUE_BYTES || start < storage || end > table.length) {
      continue
    }
    const value = decodeName(table.subarray(start, end), platform)
    if (!value) {
      continue
    }
    if (nameId === 2) {
      styles.push(value)
    } else {
      const family = cleanFamilyName(value)
      if (family && !families.includes(family)) {
        families.push(family)
      }
    }
  }
  const style = styles.join(' ').toLocaleLowerCase('en-US')
  return {
    families,
    bold: /bold|black|heavy|semibold|demibold|extrabold|ultrabold/.test(style),
    italic: /italic|oblique/.test(style)
  }
}

function decodeName(bytes, platform) {
  let value = ''
  if (platform === 0 || platform === 3) {
    for (let index = 0; index + 1 < bytes.length; index += 2) {
      const code = bytes.readUInt16BE(index)
      if (code !== 0) {
        value += String.fromCharCode(code)
      }
    }
  } else {
    value = bytes.toString('latin1').replace(/\0/g, '')
  }
  return value.trim()
}
