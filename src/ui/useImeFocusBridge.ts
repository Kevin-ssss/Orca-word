import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { DocxEditorRef } from '@stll/folio-react/compat/eigenpal'

const EDITOR_SURFACE = '.ProseMirror'

/**
 * Orca's isolated webview does not attach a native IME context when the engine
 * focuses its contenteditable programmatically. A real editable must take
 * native focus first; this bridge does that on the first left click in the
 * document and hands focus back to the engine before the user types.
 */
export function useImeFocusBridge(editorRef: RefObject<DocxEditorRef | null>) {
  const bridgeRef = useRef<HTMLTextAreaElement | null>(null)
  const primedRef = useRef(false)
  const frameRef = useRef<number | null>(null)

  const prime = useCallback(() => {
    if (primedRef.current || !editorRef.current) {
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
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      if (document.activeElement === bridge) {
        editorRef.current?.focus()
      }
    })
  }, [editorRef])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return
      }
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(EDITOR_SURFACE)) {
        prime()
      }
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(EDITOR_SURFACE)) {
        prime()
      }
    }
    const reset = () => {
      primedRef.current = false
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        primedRef.current = false
      }
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
      }
    }
  }, [prime])

  return { bridgeRef }
}
