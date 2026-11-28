/**
 * Detect another installed plugin that claims `.docx`.
 *
 * The editor cannot inspect Orca's plugin registry itself, but its worker can
 * run the Orca CLI. The answer is advisory: when the CLI is missing or still
 * starting, the editor stays usable and says nothing.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const EXECUTABLE_NAMES =
  process.platform === 'win32' ? ['orca.exe', 'orca.cmd', 'orca.bat'] : ['orca']
const CACHE_MS = 60_000
const OFFICIAL_KEYS = new Set(['stablyai.orca-docx', 'orca-docx'])
/** This plugin's own rows, including the dev-folder and Git-install keys. */
const OWN_KEYS = new Set(['local.word', 'ywk.word'])
const OWN_NAME = 'Orca Word'

let resolvedCli
let cached = { at: 0, value: null }

function cliEnv(base = process.env) {
  const env = { ...base }
  if (process.platform !== 'win32' || env.APPDATA) {
    return env
  }
  const roaming = path.join(env.USERPROFILE || env.HOME || os.homedir(), 'AppData', 'Roaming')
  if (roaming.length > 0) {
    env.APPDATA = roaming
  }
  return env
}

function resolveCli() {
  if (resolvedCli !== undefined) {
    return resolvedCli
  }
  const configured = process.env.ORCA_CLI_COMMAND
  if (typeof configured === 'string' && configured.length > 0 && existsSync(configured)) {
    resolvedCli = configured
    return resolvedCli
  }
  const searchPath = process.env.PATH ?? ''
  for (const directory of searchPath.split(path.delimiter)) {
    if (!directory) {
      continue
    }
    for (const name of EXECUTABLE_NAMES) {
      const candidate = path.join(directory, name)
      if (existsSync(candidate)) {
        resolvedCli = candidate
        return resolvedCli
      }
    }
  }
  resolvedCli = null
  return resolvedCli
}

function runCli(args, { timeoutMs = 15_000 } = {}) {
  return new Promise((resolve) => {
    const cli = resolveCli()
    if (!cli) {
      resolve({ ok: false, error: 'orca CLI 不在 PATH 中' })
      return
    }
    let child
    try {
      child = spawn(cli, args, {
        shell: /\.(cmd|bat)$/i.test(cli),
        windowsHide: true,
        env: cliEnv(),
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({ ok: false, error: error instanceof Error ? error.message : String(error) })
      return
    }
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        child.kill()
        resolve({ ok: false, error: 'orca CLI 超时' })
      }
    }, timeoutMs)
    const stdout = []
    const stderr = []
    child.stdout?.on('data', (chunk) => stdout.push(chunk))
    child.stderr?.on('data', (chunk) => stderr.push(chunk))
    child.on('error', (error) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve({ ok: false, error: error.message })
      }
    })
    child.on('close', (code) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      const out = Buffer.concat(stdout).toString('utf8').trim()
      if (code !== 0) {
        const detail = Buffer.concat(stderr).toString('utf8').trim() || out
        resolve({ ok: false, error: detail || `orca 退出码 ${code}` })
        return
      }
      try {
        resolve({ ok: true, value: out ? JSON.parse(out) : null })
      } catch {
        resolve({ ok: false, error: 'orca 返回了无法解析的 JSON' })
      }
    })
  })
}

function isOwnPlugin(plugin) {
  return (
    Boolean(plugin) &&
    (OWN_KEYS.has(plugin.pluginKey) || plugin.name === OWN_NAME)
  )
}

function claimsDocx(plugin) {
  if (!plugin || typeof plugin !== 'object') {
    return false
  }
  if (OFFICIAL_KEYS.has(plugin.pluginKey)) {
    return true
  }
  const editors = Array.isArray(plugin.customEditors) ? plugin.customEditors : []
  return editors.some((editor) => {
    const extensions = Array.isArray(editor?.extensions) ? editor.extensions : []
    return extensions.some((extension) => String(extension).toLowerCase() === '.docx')
  })
}

export async function checkOfficialWordPlugin(force = false) {
  if (!force && cached.value && Date.now() - cached.at < CACHE_MS) {
    return cached.value
  }
  const result = await runCli(['plugin', 'list', '--json'])
  let value
  if (!result.ok) {
    value = { checked: false, conflict: false, error: result.error }
  } else {
    const plugins = result.value?.result?.plugins
    const rows = Array.isArray(plugins) ? plugins : []
    const match = rows.find(
      (plugin) => !isOwnPlugin(plugin) && claimsDocx(plugin) && plugin.status !== 'disabled'
    )
    value = {
      checked: true,
      conflict: Boolean(match),
      plugin: match
        ? {
            key: String(match.pluginKey ?? ''),
            name: String(match.name ?? ''),
            version: String(match.version ?? ''),
            status: String(match.status ?? '')
          }
        : null
    }
  }
  cached = { at: Date.now(), value }
  return value
}
