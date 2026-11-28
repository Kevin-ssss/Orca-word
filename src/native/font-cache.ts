/**
 * IndexedDB cache for decompressed system font faces. A face is keyed by its
 * family/style plus the file's size and mtime, so a font update invalidates the
 * entry. The store is pruned by count and total bytes, oldest use first.
 */
const DB_NAME = 'orca-word-fonts'
const STORE = 'faces'
const MAX_ENTRIES = 12
const MAX_BYTES = 128 * 1024 * 1024

export interface CachedFace {
  key: string
  bytes: Uint8Array
  faceIndex: number
  mtimeMs: number
  size: number
  lastUsed: number
}

let database: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'key' })
        store.createIndex('lastUsed', 'lastUsed')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开字体缓存'))
  })
  return database
}

export async function readCachedFace(key: string): Promise<CachedFace | null> {
  try {
    const db = await openDatabase()
    return await new Promise((resolve) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      request.onsuccess = () => resolve((request.result as CachedFace | undefined) ?? null)
      request.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

interface FaceSummary {
  key: string
  bytes: number
  lastUsed: number
}

async function prune(db: IDBDatabase): Promise<void> {
  const summaries = await new Promise<FaceSummary[]>((resolve) => {
    const rows: FaceSummary[] = []
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) {
        resolve(rows)
        return
      }
      const value = cursor.value as CachedFace
      rows.push({ key: value.key, bytes: value.bytes.byteLength, lastUsed: value.lastUsed })
      cursor.continue()
    }
    request.onerror = () => resolve([])
  })
  if (summaries.length === 0) {
    return
  }
  summaries.sort((left, right) => left.lastUsed - right.lastUsed)
  let count = summaries.length
  let total = summaries.reduce((sum, row) => sum + row.bytes, 0)
  const remove: string[] = []
  for (const row of summaries) {
    if (count <= MAX_ENTRIES && total <= MAX_BYTES) {
      break
    }
    remove.push(row.key)
    count -= 1
    total -= row.bytes
  }
  if (remove.length === 0) {
    return
  }
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    for (const key of remove) {
      store.delete(key)
    }
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => resolve()
  })
}

export async function writeCachedFace(face: CachedFace): Promise<void> {
  try {
    const db = await openDatabase()
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(STORE, 'readwrite')
      transaction.objectStore(STORE).put(face)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
    })
    await prune(db)
  } catch {
    // A full or unavailable IndexedDB cache only costs a re-download.
  }
}
