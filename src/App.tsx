import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  DocxEditor,
  type DocxEditorRef
} from '@stll/folio-react/compat/eigenpal'
import type { EditorView } from 'prosemirror-view'
import { setFontFamily, setFontSize } from '@stll/folio-core/prosemirror'
import { Banner } from './ui/Banner'
import { Loading } from './ui/Loading'
import { StatusBar } from './ui/StatusBar'
import { ViewSettings } from './ui/ViewSettings'
import { useImeFocusBridge } from './ui/useImeFocusBridge'
import {
  collectEntries,
  comparePackages,
  copyName,
  createBlankDocument,
  documentMime,
  isLegacyDoc
} from './native/docx'
import {
  collectDocumentFontFamilies,
  loadFolioFonts,
  type LoadedFontSet
} from './native/fonts'
import { useSettings } from './native/settings'
import { getDocumentBundle, type DocumentBundle } from './native/session'
import { effectiveColorMode, useOrcaTheme } from './native/theme'
import { coexistStatus, convertDocument, docStatus } from './native/transfer'
import type {
  CoexistStatus,
  FontStatus,
  TransferProgress,
  WordSettings
} from './native/types'

type Phase = 'boot' | 'converting' | 'ready' | 'error'
type SaveState = 'saved' | 'saving' | 'error'
type Format = 'docx' | 'doc'

interface PageState {
  current: number
  total: number
}

const COMMON_FONT_FAMILIES = [
  '等线',
  '宋体',
  '黑体',
  '微软雅黑',
  '仿宋',
  '楷体',
  'Arial',
  'Calibri',
  'Cambria',
  'Times New Roman',
  'Segoe UI',
  'Courier New'
]

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function progressValue(progress: TransferProgress | null): number | undefined {
  if (!progress || progress.phase === 'convert' || progress.total <= 0) {
    return undefined
  }
  return progress.done / progress.total
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

/**
 * The frame owns the document session; Orca owns the file, its dirty state,
 * save shortcut and external-change detection. The worker supplies system
 * font bytes and LibreOffice conversions. Folio is the only editor surface,
 * so comments, revisions and normal typing share one document model.
 */
export function App() {
  const { settings, setSetting } = useSettings()
  const { colorMode: systemColorMode } = useOrcaTheme()
  const colorMode = effectiveColorMode(settings.theme, systemColorMode)

  const [phase, setPhase] = useState<Phase>('boot')
  const [format, setFormat] = useState<Format>('docx')
  const [documentBytes, setDocumentBytes] = useState<Uint8Array | null>(null)
  const [originalDocBytes, setOriginalDocBytes] = useState<Uint8Array | null>(null)
  const [entryBaseline, setEntryBaseline] = useState<Set<string> | null>(null)
  const [readOnly, setReadOnly] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [fontStatus, setFontStatus] = useState<FontStatus>({ state: 'idle', loaded: 0, total: 0 })
  const [page, setPage] = useState<PageState | null>(null)
  const [zoom, setZoom] = useState(1)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editorReady, setEditorReady] = useState(false)
  const [selectedFontSize, setSelectedFontSize] = useState<number | null>(null)
  const [selectedFontFamily, setSelectedFontFamily] = useState<string | null>(null)
  const [fontSizeDraft, setFontSizeDraft] = useState('')
  const [documentFamilies, setDocumentFamilies] = useState<readonly string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [coexist, setCoexist] = useState<CoexistStatus | null>(null)
  const [coexistDismissed, setCoexistDismissed] = useState(false)
  const [bundleReady, setBundleReady] = useState(false)

  const bundleRef = useRef<DocumentBundle | null>(null)
  const editorRef = useRef<DocxEditorRef | null>(null)
  const { bridgeRef: imeBridgeRef } = useImeFocusBridge(editorRef)
  const readyRef = useRef(false)
  const editorReadyRef = useRef(false)
  const dirtyRef = useRef(false)
  const formatRef = useRef<Format>('docx')
  const originalDocBytesRef = useRef<Uint8Array | null>(null)
  const documentBytesRef = useRef<Uint8Array | null>(null)
  const entryBaselineRef = useRef<Set<string> | null>(null)
  const saveLockRef = useRef<Promise<void> | null>(null)
  const saveNowRef = useRef<() => Promise<void>>(async () => {})
  const replaceRef = useRef<(value: Uint8Array) => Promise<void>>(async () => {})
  const commitTimerRef = useRef<number | null>(null)
  const composingRef = useRef(false)
  const pendingChangeRef = useRef(false)
  const interactedRef = useRef(false)
  const changeSeqRef = useRef(0)
  const fontAbortRef = useRef<AbortController | null>(null)
  const fontSetRef = useRef<LoadedFontSet | null>(null)
  const selectionRef = useRef<{ from: number; to: number } | null>(null)
  const zoomSettingRef = useRef(settings.zoom)
  const markChangedRef = useRef<() => void>(() => {})
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  formatRef.current = format
  originalDocBytesRef.current = originalDocBytes
  documentBytesRef.current = documentBytes
  entryBaselineRef.current = entryBaseline

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current)
      commitTimerRef.current = null
    }
  }, [])

  const notify = useCallback((text: string) => {
    setNotice(text)
  }, [])

  const fail = useCallback((cause: unknown) => {
    setError(message(cause))
    setPhase((current) => (current === 'boot' || current === 'converting' ? 'error' : current))
    setSaveState('error')
  }, [])

  const serialize = useCallback(async (): Promise<Uint8Array | null> => {
    const editor = editorRef.current
    if (!editor) {
      return null
    }
    const output = await editor.save()
    return output ? new Uint8Array(output) : null
  }, [])

  const checkPackage = useCallback(
    (bytes: Uint8Array) => {
      const baseline = entryBaselineRef.current
      if (!baseline || bytes.byteLength === 0) {
        return
      }
      const check = comparePackages(baseline, collectEntries(bytes))
      if (check.criticalMissing.length > 0) {
        throw new Error(
          `保存已阻止：关键部件 ${check.criticalMissing.join('、')} 会丢失。请先导出副本检查文档。`
        )
      }
      if (check.lostParts.length > 0) {
        notify(`保存后可能丢失 ${check.lostParts.length} 个次要部件：${check.lostParts.slice(0, 4).join('、')}`)
      }
    },
    [notify]
  )

  const commitDocx = useCallback(async () => {
    const bundle = bundleRef.current
    if (!bundle) {
      return
    }
    const bytes = await serialize()
    if (!bytes) {
      return
    }
    try {
      bundle.session.change(bytes)
    } catch (cause) {
      const text = message(cause)
      if (/changed outside|conflict/i.test(text)) {
        setConflict('磁盘上的文件已被其他程序修改，本次自动保存被拒绝。')
      } else {
        setError(text)
      }
      setSaveState('error')
    }
  }, [serialize])

  const scheduleCommit = useCallback(() => {
    if (!readyRef.current || formatRef.current !== 'docx') {
      return
    }
    clearCommitTimer()
    const current = documentBytesRef.current
    const size = current ? current.byteLength : 0
    const delay = size > 8 * 1024 * 1024 ? 1500 : 800
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null
      void commitDocx()
    }, delay)
  }, [clearCommitTimer, commitDocx])

  const markChanged = useCallback(() => {
    changeSeqRef.current += 1
    if (!dirtyRef.current) {
      dirtyRef.current = true
      setDirty(true)
      if (formatRef.current === 'doc' && originalDocBytesRef.current) {
        try {
          bundleRef.current?.session.change(originalDocBytesRef.current)
        } catch {
          // The explicit save path still converts the current document.
        }
      }
    }
    scheduleCommit()
  }, [scheduleCommit])
  markChangedRef.current = markChanged

  const saveNow = useCallback(async (): Promise<void> => {
    if (readOnly) {
      return
    }
    if (saveLockRef.current) {
      return saveLockRef.current
    }
    const bundle = bundleRef.current
    if (!bundle) {
      return
    }
    clearCommitTimer()
    const sequence = changeSeqRef.current
    const task = (async () => {
      setSaveState('saving')
      setConflict(null)
      setError(null)
      const docx = await serialize()
      if (!docx) {
        throw new Error('编辑器尚未载入文档，无法保存')
      }
      checkPackage(docx)
      let output = docx
      if (formatRef.current === 'doc') {
        output = await convertDocument('docx-to-doc', docx, setProgress)
      }
      bundle.session.change(output)
      await bundle.session.flush()
      const entries = collectEntries(docx)
      setEntryBaseline(entries)
      entryBaselineRef.current = entries
      if (formatRef.current === 'doc') {
        setOriginalDocBytes(output)
        originalDocBytesRef.current = output
      }
      const unchanged = sequence === changeSeqRef.current
      setDirty(!unchanged)
      dirtyRef.current = !unchanged
      setSaveState('saved')
      if (!unchanged) {
        scheduleCommit()
      }
    })()
      .catch((cause) => {
        const text = message(cause)
        if (/changed outside|conflict/i.test(text)) {
          setConflict('磁盘上的文件已被其他程序修改，本次保存被拒绝。')
        } else {
          setError(text)
        }
        setSaveState('error')
        setDirty(true)
        dirtyRef.current = true
        throw cause
      })
      .finally(() => {
        saveLockRef.current = null
        setProgress(null)
      })
    saveLockRef.current = task
    return task
  }, [checkPackage, clearCommitTimer, readOnly, scheduleCommit, serialize])

  useEffect(() => {
    saveNowRef.current = saveNow
  }, [saveNow])

  useEffect(() => {
    const disposable = orca.on('editor.flush', () => saveNowRef.current())
    return () => disposable.dispose()
  }, [])

  const updatePageState = useCallback(() => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const total = editor.getTotalPages()
    if (total > 0) {
      const current = editor.getCurrentPage()
      setPage((previous) =>
        previous && previous.current === current && previous.total === total
          ? previous
          : { current, total }
      )
    }
    const nextZoom = editor.getZoom()
    if (Number.isFinite(nextZoom) && nextZoom > 0) {
      setZoom(nextZoom)
    }
  }, [])

  const handleEditorViewReady = useCallback(
    (view: EditorView | null) => {
      if (!view) {
        return
      }
      editorReadyRef.current = true
      readyRef.current = true
      setEditorReady(true)
      window.requestAnimationFrame(() => updatePageState())
    },
    [updatePageState]
  )

  const handleEditorChange = useCallback(() => {
    if (!editorReadyRef.current || !interactedRef.current) {
      return
    }
    if (composingRef.current) {
      pendingChangeRef.current = true
      return
    }
    markChangedRef.current()
  }, [])

  const handleCommentsChange = useCallback(() => {
    if (!editorReadyRef.current || !interactedRef.current) {
      return
    }
    markChangedRef.current()
  }, [])

  const handleSelectionChange = useCallback((state: unknown) => {
    if (!state || typeof state !== 'object' || !('textFormatting' in state)) {
      return
    }
    const textFormatting = state.textFormatting
    if (!textFormatting || typeof textFormatting !== 'object' || !('fontSize' in textFormatting)) {
      return
    }
    const size = textFormatting.fontSize
    if (typeof size === 'number' && size >= 2) {
      setSelectedFontSize(size / 2)
    }
    if ('fontFamily' in textFormatting) {
      const family = textFormatting.fontFamily
      const candidates =
        family && typeof family === 'object' ? Object.values(family) : [family]
      const next = candidates.find((value): value is string => typeof value === 'string' && value.length > 0)
      if (next) {
        setSelectedFontFamily(next)
      }
    }
  }, [])

  useEffect(() => {
    if (!editorReady) {
      return
    }
    const abort = new AbortController()
    fontAbortRef.current?.abort()
    fontAbortRef.current = abort
    const folioDocument = editorRef.current?.getDocument()
    const families = collectDocumentFontFamilies(folioDocument, settingsRef.current.defaultDocumentFont)
    setDocumentFamilies(families)
    void loadFolioFonts(
      families,
      settingsRef.current,
      (status) => {
        if (!abort.signal.aborted) {
          setFontStatus(status)
        }
      },
      abort.signal
    )
      .then((loaded) => {
        if (abort.signal.aborted) {
          loaded.revoke()
          return
        }
        fontSetRef.current?.revoke()
        for (const face of loaded.faces) {
          document.fonts.add(face)
        }
        fontSetRef.current = loaded
        window.requestAnimationFrame(() => {
          editorRef.current?.getEditorRef()?.relayout()
        })
      })
      .catch((cause) => {
        if (!abort.signal.aborted) {
          setFontStatus({
            state: 'error',
            loaded: 0,
            total: 0,
            message: message(cause)
          })
        }
      })
    return () => {
      abort.abort()
    }
  }, [
    editorReady,
    settings.defaultDocumentFont,
    settings.fontByteLimitMB,
    settings.loadSystemFontBytes
  ])

  useEffect(() => {
    if (!editorReady) {
      return
    }
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const root = editor.getScrollRoot()
    let frame = 0
    const update = () => {
      if (frame !== 0) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        updatePageState()
      })
    }
    update()
    root?.addEventListener('scroll', update, { passive: true })
    const unsubscribeLayout = editor.onLayoutChange(update)
    const observer = root ? new ResizeObserver(update) : null
    if (root && observer) {
      observer.observe(root)
    }
    return () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame)
      }
      root?.removeEventListener('scroll', update)
      unsubscribeLayout()
      observer?.disconnect()
    }
  }, [documentBytes, editorReady, updatePageState])

  useEffect(() => {
    if (zoomSettingRef.current === settings.zoom) {
      return
    }
    zoomSettingRef.current = settings.zoom
    if (editorReady) {
      editorRef.current?.setZoom(settings.zoom / 100)
    }
  }, [editorReady, settings.zoom])

  useEffect(() => {
    const start = () => {
      composingRef.current = true
      interactedRef.current = true
    }
    const end = () => {
      composingRef.current = false
      if (pendingChangeRef.current) {
        pendingChangeRef.current = false
        markChangedRef.current()
      }
    }
    const flush = () => {
      if (!composingRef.current) {
        return
      }
      composingRef.current = false
      if (pendingChangeRef.current) {
        pendingChangeRef.current = false
        markChangedRef.current()
      }
    }
    window.addEventListener('compositionstart', start, true)
    window.addEventListener('compositionend', end, true)
    window.addEventListener('blur', flush)
    return () => {
      window.removeEventListener('compositionstart', start, true)
      window.removeEventListener('compositionend', end, true)
      window.removeEventListener('blur', flush)
      clearCommitTimer()
    }
  }, [clearCommitTimer])

  useEffect(() => {
    const markInteraction = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.folio-editor')) {
        interactedRef.current = true
      }
    }
    window.addEventListener('pointerdown', markInteraction, true)
    window.addEventListener('keydown', markInteraction, true)
    return () => {
      window.removeEventListener('pointerdown', markInteraction, true)
      window.removeEventListener('keydown', markInteraction, true)
    }
  }, [])

  useEffect(() => () => {
    fontAbortRef.current?.abort()
    const current = fontSetRef.current
    fontSetRef.current = null
    current?.revoke()
    clearCommitTimer()
  }, [clearCommitTimer])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const bundle = await getDocumentBundle()
        if (!alive) {
          return
        }
        bundleRef.current = bundle
        setReadOnly(bundle.readOnly)
        setBundleReady(true)
        const legacy = isLegacyDoc(bundle.fileType)
        setFormat(legacy ? 'doc' : 'docx')
        formatRef.current = legacy ? 'doc' : 'docx'
        if (legacy) {
          if (!settingsRef.current.legacyDoc) {
            throw new Error('旧版 .doc 兼容转换已在设置中关闭。')
          }
          const support = await docStatus()
          if (!support.available) {
            throw new Error(
              '未检测到 LibreOffice。请安装 LibreOffice，或在 Orca Word 设置中填写 soffice.exe 路径。'
            )
          }
          setPhase('converting')
          const docx = await convertDocument('doc-to-docx', bundle.firstBytes, setProgress)
          if (!alive) {
            return
          }
          setOriginalDocBytes(bundle.firstBytes)
          originalDocBytesRef.current = bundle.firstBytes
          setEntryBaseline(collectEntries(docx))
          entryBaselineRef.current = collectEntries(docx)
          setDocumentBytes(docx)
        } else if (bundle.firstBytes.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setEntryBaseline(collectEntries(blank))
          entryBaselineRef.current = collectEntries(blank)
          setDocumentBytes(blank)
        } else {
          setEntryBaseline(collectEntries(bundle.firstBytes))
          entryBaselineRef.current = collectEntries(bundle.firstBytes)
          setDocumentBytes(bundle.firstBytes)
        }
        setPhase('ready')
        setProgress(null)
      } catch (cause) {
        if (alive) {
          fail(cause)
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [fail])

  useEffect(() => {
    if (!bundleReady || !bundleRef.current) {
      return
    }
    const disposable = bundleRef.current.session.onReplace((value) => {
      void replaceRef.current(value)
    })
    return () => disposable.dispose()
  }, [bundleReady])

  const handleReplace = useCallback(
    async (value: Uint8Array) => {
      clearCommitTimer()
      composingRef.current = false
      pendingChangeRef.current = false
      interactedRef.current = false
      readyRef.current = false
      editorReadyRef.current = false
      setEditorReady(false)
      changeSeqRef.current = 0
      selectionRef.current = null
      setSelectedFontFamily(null)
      setSelectedFontSize(null)
      setFontSizeDraft('')
      fontAbortRef.current?.abort()
      const previousFonts = fontSetRef.current
      fontSetRef.current = null
      if (previousFonts) {
        window.setTimeout(() => previousFonts.revoke(), 3000)
      }
      try {
        setDirty(false)
        dirtyRef.current = false
        setSaveState('saved')
        setConflict(null)
        if (formatRef.current === 'doc') {
          setPhase('converting')
          const docx = await convertDocument('doc-to-docx', value, setProgress)
          setOriginalDocBytes(value)
          originalDocBytesRef.current = value
          setEntryBaseline(collectEntries(docx))
          entryBaselineRef.current = collectEntries(docx)
          setDocumentBytes(docx)
        } else if (value.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setEntryBaseline(collectEntries(blank))
          entryBaselineRef.current = collectEntries(blank)
          setDocumentBytes(blank)
        } else {
          setEntryBaseline(collectEntries(value))
          entryBaselineRef.current = collectEntries(value)
          setDocumentBytes(value)
        }
        setPhase('ready')
      } catch (cause) {
        fail(cause)
      } finally {
        setProgress(null)
      }
    },
    [clearCommitTimer, fail]
  )

  useEffect(() => {
    replaceRef.current = handleReplace
  }, [handleReplace])

  useEffect(() => {
    formatRef.current = format
  }, [format])

  useEffect(() => {
    originalDocBytesRef.current = originalDocBytes
  }, [originalDocBytes])

  useEffect(() => {
    let alive = true
    void coexistStatus()
      .then((status) => {
        if (alive) {
          setCoexist(status)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const exportCopy = useCallback(async () => {
    try {
      const bytes = await serialize()
      if (!bytes) {
        throw new Error('编辑器尚未载入文档')
      }
      if (!orca.files) {
        throw new Error('Orca 保存对话框不可用')
      }
      let output = bytes
      let mime = documentMime('docx')
      let name = copyName('docx')
      if (formatRef.current === 'doc') {
        setProgress({ phase: 'convert', done: 0, total: 1, label: '正在转换回 .doc' })
        output = await convertDocument('docx-to-doc', bytes, setProgress)
        mime = documentMime('doc')
        name = copyName('doc')
      }
      const saved = await orca.files.saveAs({
        suggestedName: name,
        mimeType: mime,
        data: toArrayBuffer(output)
      })
      if (saved.status === 'saved') {
        setNotice('副本已通过 Orca 保存对话框写出。')
      }
    } catch (cause) {
      fail(cause)
    } finally {
      setProgress(null)
    }
  }, [fail, serialize])

  const exportPdf = useCallback(async () => {
    try {
      const bytes = await serialize()
      if (!bytes) {
        throw new Error('编辑器尚未载入文档')
      }
      if (!orca.files) {
        throw new Error('Orca 保存对话框不可用')
      }
      const pdf = await convertDocument('docx-to-pdf', bytes, setProgress)
      const saved = await orca.files.saveAs({
        suggestedName: 'Orca Word 文档.pdf',
        mimeType: 'application/pdf',
        data: toArrayBuffer(pdf)
      })
      if (saved.status === 'saved') {
        setNotice('PDF 已通过 Orca 保存对话框写出。')
      }
    } catch (cause) {
      fail(cause)
    } finally {
      setProgress(null)
    }
  }, [fail, serialize])

  const changeSetting = useCallback(
    <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => {
      void setSetting(key, value).catch(fail)
    },
    [fail, setSetting]
  )

  const changeZoom = useCallback((delta: number) => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const current = editor.getZoom()
    const next = Math.min(4, Math.max(0.25, Math.round((current + delta) * 100) / 100))
    editor.setZoom(next)
  }, [])

  const rememberSelection = useCallback(() => {
    const selection = editorRef.current?.getEditor()?.getState()?.selection
    if (selection) {
      selectionRef.current = { from: selection.from, to: selection.to }
    }
  }, [])

  const restoreSelection = useCallback(() => {
    const editor = editorRef.current?.getEditor()
    if (!editor) {
      return null
    }
    const saved = selectionRef.current
    editor.focus()
    if (saved) {
      editor.setSelection(saved.from, saved.to)
    }
    return editor
  }, [])

  const applyFontFamily = useCallback((family: string) => {
    if (family === selectedFontFamily) {
      return
    }
    const editor = restoreSelection()
    if (!editor) {
      return
    }
    editor.executeCommand(setFontFamily(family))
    setSelectedFontFamily(family)
  }, [restoreSelection, selectedFontFamily])

  const applyFontSize = useCallback((size: number) => {
    if (!Number.isFinite(size) || size <= 0) {
      return
    }
    const points = Math.min(400, Math.max(1, Math.round(size)))
    if (points === selectedFontSize) {
      return
    }
    const editor = restoreSelection()
    if (!editor) {
      return
    }
    editor.executeCommand(setFontSize(points * 2))
    setSelectedFontSize(points)
    setFontSizeDraft(String(points))
  }, [restoreSelection, selectedFontSize])

  useEffect(() => {
    if (selectedFontSize !== null) {
      setFontSizeDraft(String(selectedFontSize))
    }
  }, [selectedFontSize])

  const fontFamilies = useMemo(() => {
    const families = new Set(COMMON_FONT_FAMILIES)
    for (const family of documentFamilies) {
      families.add(family)
    }
    const defaultFamily = settings.defaultDocumentFont.trim()
    if (defaultFamily.length > 0) {
      families.add(defaultFamily)
    }
    if (selectedFontFamily) {
      families.add(selectedFontFamily)
    }
    return [...families]
  }, [documentFamilies, selectedFontFamily, settings.defaultDocumentFont])

  const showCoexist =
    coexist?.checked === true && coexist.conflict && !coexistDismissed

  return (
    <div
      className="word-shell"
      data-theme-mode={settings.theme}
      data-color-mode={colorMode}
      data-paper={settings.paper}
      data-density={settings.density}
      style={
        {
          // A quoted string lets CSS `content: var(...)` render the selection
          // size; React's CSSProperties type has no custom-property index.
          '--word-selection-font-size': selectedFontSize ? `"${selectedFontSize}pt"` : ''
        } as CSSProperties
      }
    >
      <textarea
        ref={imeBridgeRef}
        className="word-ime-bridge"
        tabIndex={-1}
        aria-hidden="true"
      />
      <div className="word-main">
        {showCoexist ? (
          <Banner
            tone="warn"
            onDismiss={() => setCoexistDismissed(true)}
            actions={
              <span className="word-banner__muted">
                请在 Settings → Plugins 中禁用官方 Word 预览插件
              </span>
            }
          >
            检测到与 Orca Word 争用 `.docx` 的插件
            {coexist?.plugin?.name ? `「${coexist.plugin.name}」` : ''}。Orca Word
            需要独占 Word 编辑器；两个插件同时启用会让同一个文件出现两套保存状态。
          </Banner>
        ) : null}

        {readOnly ? (
          <Banner tone="info">此文件为只读，编辑和保存已关闭。</Banner>
        ) : null}

        {conflict ? (
          <Banner
            tone="warn"
            actions={
              <>
                <button type="button" className="word-button" onClick={() => void exportCopy()}>
                  导出我的修改
                </button>
                <button type="button" className="word-button" onClick={() => window.location.reload()}>
                  重新加载磁盘版本
                </button>
              </>
            }
          >
            {conflict}
          </Banner>
        ) : null}

        {error ? (
          <Banner
            tone="error"
            onDismiss={() => setError(null)}
            actions={
              <button type="button" className="word-button" onClick={() => void exportCopy()}>
                导出副本
              </button>
            }
          >
            {error}
          </Banner>
        ) : null}

        {notice ? (
          <Banner tone="info" onDismiss={() => setNotice(null)}>
            {notice}
          </Banner>
        ) : null}

        {progress && phase === 'ready' ? (
          <Banner tone="info">
            {progress.label}
            {progressValue(progress) !== undefined
              ? ` ${Math.round((progressValue(progress) ?? 0) * 100)}%`
              : '…'}
          </Banner>
        ) : null}

        {phase === 'error' ? (
          <div className="word-fatal">
            <h1>无法打开文档</h1>
            <p>{error ?? '未知错误'}</p>
            <div className="word-fatal__actions">
              <button type="button" className="word-button" onClick={() => window.location.reload()}>
                重新加载
              </button>
            </div>
          </div>
        ) : phase === 'boot' || phase === 'converting' || !documentBytes ? (
          <Loading
            title={
              phase === 'converting'
                ? progress?.label ?? '正在转换文档…'
                : '正在连接 Orca…'
            }
            detail={
              phase === 'converting'
                ? '旧版 .doc 会先由本机 LibreOffice 转换为可编辑的 .docx，保存时再转换回 .doc。'
                : undefined
            }
            progress={progressValue(progress)}
          />
        ) : (
          <div
            className={`word-editor${colorMode === 'dark' ? ' dark' : ''}`}
            data-paper={settings.paper}
          >
            {readOnly || !editorReady || !page ? null : (
              <div
                className="word-fontbar"
                role="toolbar"
                aria-label="字体"
                onPointerDown={rememberSelection}
              >
                <select
                  className="word-fontbar__family"
                  aria-label="字体"
                  value={selectedFontFamily ?? ''}
                  onChange={(event) => {
                    if (event.target.value) {
                      applyFontFamily(event.target.value)
                    }
                  }}
                >
                  <option value="" disabled>
                    字体
                  </option>
                  {fontFamilies.map((family) => (
                    <option key={family} value={family}>
                      {family}
                    </option>
                  ))}
                </select>
                <input
                  className="word-fontbar__size"
                  aria-label="字号"
                  type="number"
                  min={1}
                  max={400}
                  step={1}
                  value={fontSizeDraft}
                  onChange={(event) => setFontSizeDraft(event.target.value)}
                  onBlur={() => applyFontSize(Number(fontSizeDraft))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      applyFontSize(Number(fontSizeDraft))
                    }
                  }}
                />
              </div>
            )}
            <DocxEditor
              ref={editorRef}
              accessibleName="Word 文档"
              className="word-folio"
              documentBuffer={documentBytes}
              author={settings.reviewAuthor}
              colorMode={colorMode}
              locale="zh-CN"
              readOnly={readOnly}
              initialZoom={settings.zoom / 100}
              showToolbar={!readOnly}
              showZoomControl
              showReviewControls
              keyboardShortcuts="document"
              autoOpenReviewSidebar
              fontFamilies={fontFamilies}
              onEditorViewReady={handleEditorViewReady}
              onChange={handleEditorChange}
              onCommentsChange={handleCommentsChange}
              onSelectionChange={handleSelectionChange}
              onError={fail}
              onReadonlyEditAttempt={() => notify('此文件为只读，无法编辑。')}
              style={{ height: '100%' }}
            />
          </div>
        )}

        {settingsOpen ? (
          <ViewSettings
            settings={settings}
            onChange={changeSetting}
            onClose={() => setSettingsOpen(false)}
          />
        ) : null}

        <StatusBar
          format={format}
          readOnly={readOnly}
          dirty={dirty}
          saveState={saveState}
          fontStatus={fontStatus}
          page={page}
          zoom={zoom}
          settingsOpen={settingsOpen}
          onOpenSettings={() => setSettingsOpen((open) => !open)}
          onExportPdf={() => void exportPdf()}
          onZoomOut={() => changeZoom(-0.1)}
          onZoomIn={() => changeZoom(0.1)}
          onZoomReset={() => editorRef.current?.setZoom(1)}
        />
      </div>
    </div>
  )
}
