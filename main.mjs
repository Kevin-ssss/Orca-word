/**
 * Orca Word worker.
 *
 * The editor frame owns the document and talks to Orca's document session
 * directly. This worker only supplies the two things a sandboxed frame cannot
 * reach on its own: system font bytes for Word-accurate layout, and LibreOffice
 * for legacy `.doc` and PDF conversion. There is no HTTP server, no browser tab
 * and no long-lived file handle outside an explicit transfer.
 */
import { checkOfficialWordPlugin } from './lib/coexist.mjs'
import { clearSofficeCache, conversionSupport } from './lib/convert.mjs'
import { createFontService } from './lib/font-service.mjs'
import { cleanStaleSessions, createSessionRoot } from './lib/temp.mjs'
import { createTransferManager } from './lib/transfer.mjs'

const SETTINGS_TTL_MS = 5_000
let activeCleanup = null

export default function activate(orca) {
  const log = (message) => {
    try {
      orca.log(`[orca-word] ${message}`)
    } catch {
      // Logging must never break a request.
    }
  }

  let initPromise = null
  let fontService = null
  let transfers = null
  let settingsCache = { at: 0, value: {} }

  const readSettings = async () => {
    if (Date.now() - settingsCache.at < SETTINGS_TTL_MS) {
      return settingsCache.value
    }
    try {
      const value = await orca.settings.get()
      settingsCache = { at: Date.now(), value: value ?? {} }
    } catch (error) {
      log(`settings.get failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    return settingsCache.value
  }

  const ensureRuntime = async () => {
    if (!initPromise) {
      initPromise = (async () => {
        fontService = createFontService({ log })
        const root = await createSessionRoot()
        transfers = createTransferManager({ root, log, getSettings: readSettings })
        activeCleanup = async () => {
          await transfers?.cleanup()
          fontService?.clear()
        }
        log(`scratch directory ${root}`)
      })().catch((error) => {
        initPromise = null
        throw error
      })
    }
    await initPromise
    if (!fontService || !transfers) {
      throw new Error('worker runtime failed to start')
    }
    return { fontService, transfers }
  }

  const handle = (name, run) => {
    orca.panels.handle(name, async (input, context) => {
      const runtime = await ensureRuntime()
      return await run(runtime, input, context)
    })
  }

  orca.panels.handle('fonts.list', async () => {
    const runtime = await ensureRuntime()
    return await runtime.fontService.list()
  })

  orca.panels.handle('fonts.meta', async (input) => {
    const runtime = await ensureRuntime()
    return await runtime.fontService.meta(input)
  })

  orca.panels.handle('fonts.chunk', async (input) => {
    const runtime = await ensureRuntime()
    return await runtime.fontService.chunk(input)
  })

  orca.panels.handle('doc.status', async () => {
    const settings = await readSettings()
    return conversionSupport(
      typeof settings.libreOfficePath === 'string' ? settings.libreOfficePath : ''
    )
  })

  handle('doc.begin', (runtime, input) => runtime.transfers.begin(input))
  handle('doc.write', (runtime, input) => runtime.transfers.write(input))
  handle('doc.finish', (runtime, input, context) =>
    runtime.transfers.finish(input, context.signal)
  )
  handle('doc.read', (runtime, input) => runtime.transfers.read(input))
  handle('doc.release', (runtime, input) => runtime.transfers.release(input))
  handle('doc.cancel', (runtime, input) => runtime.transfers.cancel(input))

  orca.panels.handle('coexist.status', async () => await checkOfficialWordPlugin())

  orca.settings.onDidChange(() => {
    settingsCache = { at: 0, value: {} }
    clearSofficeCache()
  })

  void cleanStaleSessions().catch((error) => {
    log(`stale session sweep failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  log('worker activated')
}

export async function deactivate() {
  const cleanup = activeCleanup
  activeCleanup = null
  if (cleanup) {
    await cleanup()
  }
}
