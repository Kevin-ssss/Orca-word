import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { IntlProvider } from 'use-intl'
import { DocxEditor, type DocxEditorRef } from '@stll/folio-react'
import { getFolioMessages } from '@stll/folio-react/messages'
import '@stll/folio-react/standalone.css'

function download(buffer: ArrayBuffer) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'folio-spike-saved.docx'
  link.click()
  URL.revokeObjectURL(url)
}

function App() {
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const editorRef = useRef<DocxEditorRef | null>(null)

  useEffect(() => {
    ;(window as Window & { __folioSave?: () => Promise<number> }).__folioSave = async () => {
      const output = await editorRef.current?.save()
      if (!output) {
        return 0
      }
      ;(window as Window & { __folioBytes?: Uint8Array }).__folioBytes = new Uint8Array(output)
      download(output)
      return output.byteLength
    }
  }, [])

  useEffect(() => {
    fetch('/sample.docx')
      .then((response) => {
        if (!response.ok) {
          throw new Error(`sample.docx ${response.status}`)
        }
        return response.arrayBuffer()
      })
      .then(setBuffer)
      .catch((cause: unknown) => setError(String(cause)))
  }, [])

  return (
    <IntlProvider locale="zh-CN" messages={getFolioMessages('zh-CN')}>
      <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
        {error ? <p style={{ color: '#b42318', padding: 16 }}>{error}</p> : null}
        {buffer ? (
          <div style={{ minHeight: 0, flex: '1 1 auto', position: 'relative' }}>
            <button
              type="button"
              onClick={() => void (window as Window & { __folioSave?: () => Promise<number> }).__folioSave?.()}
              style={{ position: 'absolute', zIndex: 100, top: 8, right: 8 }}
            >
              保存 DOCX
            </button>
            <DocxEditor
              ref={editorRef}
              accessibleName="Folio 文档编辑器"
              documentBuffer={buffer}
              author="Kevin-ssss"
              initialZoom="fit-width"
              autoOpenReviewSidebar
              onSave={download}
              onError={(cause) => setError(cause.message)}
              style={{ height: '100%' }}
            />
          </div>
        ) : (
          <p style={{ padding: 16 }}>正在加载 sample.docx…</p>
        )}
      </div>
    </IntlProvider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
