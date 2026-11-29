import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef
} from 'react'
import {
  DocxEditor,
  LocaleProvider,
  type DocxEditorRef
} from '@stll/folio-react/compat/eigenpal'
import '@stll/folio-react/standalone.css'

export interface FolioReviewHandle {
  save: () => Promise<Uint8Array | null>
}

interface FolioReviewProps {
  bytes: Uint8Array
  author: string
  colorMode: 'light' | 'dark'
  onChange: () => void
  onError: (cause: Error) => void
}

export const FolioReview = forwardRef<FolioReviewHandle, FolioReviewProps>(
  function FolioReview({ bytes, author, colorMode, onChange, onError }, ref) {
    const editorRef = useRef<DocxEditorRef | null>(null)
    const bridgeRef = useRef<HTMLTextAreaElement | null>(null)
    const primedRef = useRef(false)

    useEffect(() => {
      const onPointerDown = (event: PointerEvent) => {
        if (event.button !== 0 || primedRef.current) {
          return
        }
        const target = event.target instanceof Element ? event.target : null
        if (!target?.closest('.ProseMirror')) {
          return
        }
        const bridge = bridgeRef.current
        if (!bridge) {
          return
        }
        bridge.focus({ preventScroll: true })
        if (document.activeElement !== bridge) {
          return
        }
        primedRef.current = true
        requestAnimationFrame(() => {
          if (document.activeElement === bridge) {
            document.querySelector<HTMLElement>('.folio-review-editor .ProseMirror')?.focus()
          }
        })
      }
      const reset = () => {
        primedRef.current = false
      }
      window.addEventListener('pointerdown', onPointerDown, true)
      window.addEventListener('blur', reset)
      return () => {
        window.removeEventListener('pointerdown', onPointerDown, true)
        window.removeEventListener('blur', reset)
      }
    }, [])

    useImperativeHandle(ref, () => ({
      async save() {
        const output = await editorRef.current?.save()
        return output ? new Uint8Array(output) : null
      }
    }))

    return (
      <>
        <textarea
          ref={bridgeRef}
          className="word-ime-bridge"
          tabIndex={-1}
          aria-hidden="true"
        />
        <LocaleProvider locale="zh-CN">
          <div className={`folio-review-editor${colorMode === 'dark' ? ' dark' : ''}`}>
            <DocxEditor
              ref={editorRef}
              accessibleName="审阅文档编辑器"
              documentBuffer={bytes}
              author={author}
              colorMode={colorMode}
              locale="zh-CN"
              initialZoom="fit-width"
              autoOpenReviewSidebar
              onChange={onChange}
              onCommentsChange={onChange}
              onError={onError}
              style={{ height: '100%' }}
            />
          </div>
        </LocaleProvider>
      </>
    )
  }
)
