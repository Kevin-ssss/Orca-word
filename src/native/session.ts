import type { EditorContent, EditorSession } from 'orca/frame'

export interface DocumentBundle {
  session: EditorSession<Uint8Array>
  firstBytes: Uint8Array
  fileType: string
  readOnly: boolean
}

function readBytes(content: EditorContent): Uint8Array {
  if (content.kind !== 'bytes') {
    throw new Error('Orca Word 需要字节文档内容')
  }
  return new Uint8Array(content.bytes)
}

let bundlePromise: Promise<DocumentBundle> | null = null

async function createBundle(): Promise<DocumentBundle> {
  const api = orca.document
  if (!api) {
    throw new Error('此文件必须由 Orca 的 Word 编辑器打开')
  }
  const first = await api.get()
  if (first.content.kind !== 'bytes') {
    throw new Error('Orca Word 需要字节文档内容')
  }
  const session = await api.session<Uint8Array>({
    decode: (content) => readBytes(content),
    encode: (value) => ({
      kind: 'bytes',
      bytes: value.buffer.slice(
        value.byteOffset,
        value.byteOffset + value.byteLength
      ) as ArrayBuffer
    }),
    debounceMs: 250
  })
  return {
    session,
    firstBytes: readBytes(first.content),
    fileType: first.fileType ?? '',
    readOnly: session.readOnly
  }
}

/** One document session per frame; React remounts must not create competing sessions. */
export function getDocumentBundle(): Promise<DocumentBundle> {
  bundlePromise ??= createBundle().catch((error) => {
    // Let a later mount retry a transient Orca session failure.
    bundlePromise = null
    throw error
  })
  return bundlePromise
}
