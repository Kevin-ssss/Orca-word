/**
 * Session scratch space. Every plugin worker owns one directory; conversions
 * and chunked transfers live inside it. A crashed worker leaves a directory
 * behind, so startup sweeps dirs whose owner pid is gone or that are a day old.
 */
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export async function createSessionRoot() {
  return await mkdtemp(path.join(os.tmpdir(), `orca-word-${process.pid}-`))
}

/** Windows holds directory handles briefly after a child exits, so retry. */
export async function removeDirectoryWithRetry(target, attempts = 8) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rm(target, { recursive: true, force: true })
      return
    } catch (error) {
      if (attempt >= attempts) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 120 * attempt))
    }
  }
}

export async function cleanStaleSessions() {
  const base = os.tmpdir()
  let entries = []
  try {
    entries = await readdir(base, { withFileTypes: true })
  } catch {
    return
  }
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('orca-word-')) {
      continue
    }
    const target = path.join(base, entry.name)
    const pid = Number.parseInt(entry.name.split('-')[2] ?? '', 10)
    const ownerGone = Number.isFinite(pid) && pid > 0 && !isProcessAlive(pid)
    try {
      const info = await stat(target)
      if (ownerGone || info.mtimeMs < cutoff) {
        await removeDirectoryWithRetry(target, 2)
      }
    } catch {
      // Best effort: another process may still own it.
    }
  }
}

function isProcessAlive(pid) {
  if (pid === process.pid) {
    return true
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}
