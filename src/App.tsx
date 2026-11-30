import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  DocxEditor,
  type DocxEditorRef
} from '@stll/folio-react/compat/eigenpal'
import type { EditorView } from 'prosemirror-view'
import {
  createStyleResolver,
  setFontFamily,
  setFontSize
} from '@stll/folio-core/prosemirror'
import { buildFontOperations } from './editor/fontRange'
import { useShortcutPriority } from './editor/shortcuts'
import { Banner } from './ui/Banner'
import { Loading } from './ui/Loading'
import { StatusBar } from './ui/StatusBar'
import { ViewSettings } from './ui/ViewSettings'
import { useFolioAttributeText } from './ui/useFolioAttributeText'
import { UI_TEXT } from './ui/i18n'
import { useImeFocusBridge } from './ui/useImeFocusBridge'
import { useShortcutPolicy } from './ui/useShortcutPolicy'
import {
  baselinePackage,
  copyName,
  createBlankDocument,
  documentFormat,
  documentMime,
  inspectPackage,
  type DocumentFormat,
  type PackageBaseline
} from './native/docx'
import {
  collectDocumentFontFamilies,
  loadFolioFonts,
  loadFontCatalog,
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
type Format = DocumentFormat

interface PageState {
  current: number
  total: number
}

type TableCommand =
  | { type: 'insertTableColumn'; position: 'before' | 'after' }
  | { type: 'insertTableRow'; position: 'before' | 'after' }
  | { type: 'deleteTableColumn' }
  | { type: 'deleteTableRow' }

const TABLE_COMMANDS: Record<string, TableCommand> = {
  '在左侧插入列': { type: 'insertTableColumn', position: 'before' },
  '在右侧插入列': { type: 'insertTableColumn', position: 'after' },
  'Insert column to the left': { type: 'insertTableColumn', position: 'before' },
  'Insert column to the right': { type: 'insertTableColumn', position: 'after' },
  'Insert column left': { type: 'insertTableColumn', position: 'before' },
  'Insert column right': { type: 'insertTableColumn', position: 'after' },
  '在上方插入行': { type: 'insertTableRow', position: 'before' },
  '在下方插入行': { type: 'insertTableRow', position: 'after' },
  'Insert row above': { type: 'insertTableRow', position: 'before' },
  'Insert row below': { type: 'insertTableRow', position: 'after' },
  '删除列': { type: 'deleteTableColumn' },
  'Delete column': { type: 'deleteTableColumn' },
  '删除行': { type: 'deleteTableRow' },
  'Delete row': { type: 'deleteTableRow' }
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

/** Word stores a run font as per-script slots; Chinese selections read eastAsia. */
function fontFamilyName(value: unknown, preferEastAsia = false): string | null {
  if (typeof value === 'string') {
    return value.trim().length > 0 ? value : null
  }
  if (value === null || typeof value !== 'object') {
    return null
  }
  const keys = preferEastAsia
    ? ['eastAsia', 'hAnsi', 'ascii']
    : ['ascii', 'hAnsi', 'eastAsia']
  for (const key of keys) {
    const candidate = Reflect.get(value, key)
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate
    }
  }
  for (const candidate of Object.values(value)) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate
    }
  }
  return null
}

/**
 * The frame owns the document session; Orca owns the file, its dirty state,
 * save shortcut and external-change detection. The worker supplies system
 * font bytes and LibreOffice conversions. Folio is the only editor surface,
 * so comments, revisions and normal typing share one document model.
 */
export function App() {
  const { settings, setSetting } = useSettings()
  const { policy: shortcutPolicy, setShortcut } = useShortcutPolicy()
  const { colorMode: systemColorMode } = useOrcaTheme()
  const colorMode = effectiveColorMode(settings.theme, systemColorMode)
  const text = UI_TEXT[settings.language]
  useFolioAttributeText(settings.language)

  const [phase, setPhase] = useState<Phase>('boot')
  const [format, setFormat] = useState<Format>('docx')
  const [editingMode, setEditingMode] = useState<'editing' | 'suggesting'>('editing')
  const [documentBytes, setDocumentBytes] = useState<Uint8Array | null>(null)
  const [originalDocBytes, setOriginalDocBytes] = useState<Uint8Array | null>(null)
  const [entryBaseline, setEntryBaseline] = useState<PackageBaseline | null>(null)
  const [readOnly, setReadOnly] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [fontStatus, setFontStatus] = useState<FontStatus>({ state: 'idle', loaded: 0, total: 0 })
  const [page, setPage] = useState<PageState | null>(null)
  const [zoom, setZoom] = useState(1)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [editorReady, setEditorReady] = useState(false)
  const [selectedFontSize, setSelectedFontSize] = useState<number | null>(null)
  const [selectedFontFamily, setSelectedFontFamily] = useState<string | null>(null)
  const [fontSizeDraft, setFontSizeDraft] = useState('')
  const [documentFamilies, setDocumentFamilies] = useState<readonly string[]>([])
  const [systemFontFamilies, setSystemFontFamilies] = useState<readonly string[]>([])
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
  const entryBaselineRef = useRef<PackageBaseline | null>(null)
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
  const loadedFontFamiliesRef = useRef<Set<string>>(new Set())
  const loadingFontFamiliesRef = useRef<Map<string, Promise<boolean>>>(new Map())
  const extraFontFacesRef = useRef<FontFace[]>([])
  const fontGenerationRef = useRef(0)
  const documentGenerationRef = useRef(0)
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
  }, [])

  const handleEditorError = useCallback((cause: Error) => {
    const text = message(cause)
    if (text.startsWith('Canonical save used a fidelity fallback:')) {
      // Folio reports a successful full-package fallback through onError.
      setNotice(settingsRef.current.language === 'zh-CN'
        ? '保存已自动切换到完整文档模式。'
        : 'Saved using the full document mode.')
      return
    }
    fail(cause)
  }, [fail])

  const serializeChainRef = useRef<Promise<unknown>>(Promise.resolve())
  const serialize = useCallback(
    (selective = true): Promise<Uint8Array | null> => {
      const task = serializeChainRef.current
        .catch(() => {})
        .then(async () => {
          const editor = editorRef.current
          if (!editor) {
            return null
          }
          const save = async (useSelective: boolean) => {
            try {
              return await editor.save({ selective: useSelective })
            } catch (cause) {
              if (useSelective) {
                return null
              }
              throw cause
            }
          }
          let output = await save(selective)
          if ((!output || output.byteLength === 0) && selective) {
            output = await save(false)
          }
          return output && output.byteLength > 0 ? new Uint8Array(output) : null
        })
      serializeChainRef.current = task
      return task
    },
    []
  )

  const checkPackage = useCallback(
    (bytes: Uint8Array) => {
      const baseline = entryBaselineRef.current
      if (bytes.byteLength === 0) {
        return
      }
      const check = inspectPackage(bytes, baseline)
      if (check.invalid.length > 0) {
        throw new Error(`保存已阻止：${check.invalid.join('；')}。请先导出副本检查文档。`)
      }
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
    const generation = documentGenerationRef.current
    const sequence = changeSeqRef.current
    const bytes = await serialize()
    if (!bytes || bytes.byteLength === 0 || generation !== documentGenerationRef.current) {
      return
    }
    const accept = () => {
      if (generation !== documentGenerationRef.current) {
        return
      }
      const unchanged = sequence === changeSeqRef.current
      setDirty(!unchanged)
      dirtyRef.current = !unchanged
      setSaveState('saved')
    }
    try {
      try {
        checkPackage(bytes)
      } catch (cause) {
        const full = await serialize(false)
        if (!full || full.byteLength === 0 || generation !== documentGenerationRef.current) {
          throw cause
        }
        checkPackage(full)
        bundle.session.change(full)
        accept()
        return
      }
      bundle.session.change(bytes)
      accept()
    } catch (cause) {
      const text = message(cause)
      if (/changed outside|conflict/i.test(text)) {
        setConflict('磁盘上的文件已被其他程序修改，本次自动保存被拒绝。')
      } else {
        setError(text)
      }
      setSaveState('error')
    }
  }, [checkPackage, serialize])

  const scheduleCommit = useCallback(() => {
    if (!readyRef.current || formatRef.current === 'doc') {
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

  const markShortcutEdit = useCallback(() => markChangedRef.current(), [])
  useShortcutPriority(editorRef, shortcutPolicy, markShortcutEdit)

  const selectedBlockId = useCallback((): string | null => {
    const selection = window.getSelection()
    const anchor = selection?.anchorNode
    const element = anchor instanceof Element ? anchor : anchor?.parentElement
    const paragraph = element?.closest('[data-para-id]')
    const fromDom = paragraph?.getAttribute('data-para-id')
    if (fromDom) {
      return fromDom
    }
    const state = editorRef.current?.getEditor()?.getState()
    if (!state) {
      return null
    }
    const { $from } = state.selection
    for (let depth = $from.depth; depth >= 0; depth -= 1) {
      const node = $from.node(depth)
      const paraId = node.attrs?.paraId
      if (node.type.name === 'paragraph' && typeof paraId === 'string' && paraId.length > 0) {
        return paraId
      }
    }
    return null
  }, [])

  const runTableCommand = useCallback((command: TableCommand) => {
    const editor = editorRef.current
    const blockId = selectedBlockId()
    const snapshot = editor?.createAIEditSnapshot()
    if (!editor || !blockId || !snapshot) {
      setError(text.tableAnchor)
      return
    }
    try {
      const result = editor.applyDocumentOperations({
        snapshot,
        undefinedReferences: 'refuse',
        batch: {
          version: 1,
          mode: editingMode === 'suggesting' ? 'tracked-changes' : 'direct',
          operations: [
            {
              id: `${Date.now()}`,
              blockId,
              ...command
            }
          ]
        }
      })
      if (result.applied.length === 0) {
        setError(`${text.tableError}: ${result.skipped[0]?.message ?? result.skipped[0]?.reason ?? text.tableFailed}`)
      } else {
        markChangedRef.current()
      }
      window.requestAnimationFrame(() => {
        editorRef.current?.focus()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
    } catch (cause) {
      setError(message(cause))
    }
  }, [editingMode, selectedBlockId, text])

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) {
        return
      }
      const button = event.target.closest('.docx-text-context-menu-item, [role="menuitem"]')
      if (!(button instanceof HTMLElement)) {
        return
      }
      const label = (
        button.getAttribute('aria-label') ??
        button.getAttribute('title') ??
        button.textContent ??
        ''
      ).trim()
      const command = TABLE_COMMANDS[label]
      if (!command) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      runTableCommand(command)
    }
    window.addEventListener('click', onClick, true)
    return () => window.removeEventListener('click', onClick, true)
  }, [runTableCommand])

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
    const generation = documentGenerationRef.current
    const task = (async () => {
      setSaveState('saving')
      setConflict(null)
      setError(null)
      const docx = await serialize(false)
      if (!docx || docx.byteLength === 0) {
        throw new Error('编辑器尚未载入文档，无法保存')
      }
      if (generation !== documentGenerationRef.current) {
        return
      }
      checkPackage(docx)
      let output = docx
      if (formatRef.current === 'doc') {
        output = await convertDocument('docx-to-doc', docx, setProgress)
      }
      if (generation !== documentGenerationRef.current) {
        return
      }
      bundle.session.change(output)
      await bundle.session.flush()
      if (generation !== documentGenerationRef.current) {
        return
      }
      const entries = baselinePackage(docx)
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
    const format = state && typeof state === 'object'
      ? Reflect.get(state, 'textFormatting')
      : null
    if (!format || typeof format !== 'object') {
      setSelectedFontFamily(null)
      setSelectedFontSize(null)
      setFontSizeDraft('')
      return
    }
    const view = editorRef.current?.getEditorRef()?.getActiveView()
    const selectedText = view && !view.state.selection.empty
      ? view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, ' ')
      : ''
    const preferEastAsia = /[\u3400-\u9fff]/.test(selectedText)
    let family = fontFamilyName(Reflect.get(format, 'fontFamily'), preferEastAsia)
    let halfPoints = Reflect.get(format, 'fontSize')
    if (typeof halfPoints !== 'number') {
      halfPoints = undefined
    }
    const styleId = state && typeof state === 'object'
      ? Reflect.get(state, 'styleId')
      : null
    if ((family === null || halfPoints === undefined) && typeof styleId === 'string') {
      const styles = editorRef.current?.getDocument()?.package.styles
      if (styles) {
        const resolved = createStyleResolver(styles).resolveParagraphStyle(styleId)
        if (family === null) {
          family = fontFamilyName(resolved.runFormatting?.fontFamily, preferEastAsia)
        }
        if (halfPoints === undefined && typeof resolved.runFormatting?.fontSize === 'number') {
          halfPoints = resolved.runFormatting.fontSize
        }
      }
    }
    const points = typeof halfPoints === 'number' && halfPoints >= 2
      ? halfPoints / 2
      : null
    setSelectedFontFamily(family)
    setSelectedFontSize(points)
    setFontSizeDraft(points === null ? '' : String(points))
  }, [])

  useEffect(() => {
    if (!editorReady) {
      return
    }
    let alive = true
    let attempts = 0
    let retry = 0
    const load = () => {
      void loadFontCatalog().then((catalog) => {
        if (!alive) {
          return
        }
        setSystemFontFamilies(catalog.families)
        if (!catalog.complete && attempts < 2) {
          attempts += 1
          retry = window.setTimeout(load, 1000)
        }
      })
    }
    load()
    return () => {
      alive = false
      if (retry !== 0) {
        window.clearTimeout(retry)
      }
    }
  }, [editorReady])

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
        loadedFontFamiliesRef.current = new Set([
          ...extraFontFacesRef.current.map((face) => face.family.toLowerCase()),
          ...loaded.faces.map((face) => face.family.toLowerCase())
        ])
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
    settings.language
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
      if (target?.closest('.word-shell')) {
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
    for (const face of extraFontFacesRef.current) {
      document.fonts.delete(face)
    }
    extraFontFacesRef.current = []
    clearCommitTimer()
  }, [clearCommitTimer])

  useEffect(() => {
    documentGenerationRef.current += 1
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
        const documentType = documentFormat(bundle.fileType)
        setFormat(documentType)
        formatRef.current = documentType
        if (documentType === 'doc') {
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
          setEntryBaseline(baselinePackage(docx))
          entryBaselineRef.current = baselinePackage(docx)
          setDocumentBytes(docx)
        } else if (bundle.firstBytes.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setEntryBaseline(baselinePackage(blank))
          entryBaselineRef.current = baselinePackage(blank)
          setDocumentBytes(blank)
        } else {
          setEntryBaseline(baselinePackage(bundle.firstBytes))
          entryBaselineRef.current = baselinePackage(bundle.firstBytes)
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
      documentGenerationRef.current += 1
      changeSeqRef.current = 0
      selectionRef.current = null
      setOutlineOpen(false)
      setSelectedFontFamily(null)
      setSelectedFontSize(null)
      setFontSizeDraft('')
      fontAbortRef.current?.abort()
      fontGenerationRef.current += 1
      loadedFontFamiliesRef.current.clear()
      loadingFontFamiliesRef.current.clear()
      const previousFonts = fontSetRef.current
      fontSetRef.current = null
      if (previousFonts) {
        window.setTimeout(() => previousFonts.revoke(), 3000)
      }
      const previousExtraFaces = extraFontFacesRef.current
      extraFontFacesRef.current = []
      if (previousExtraFaces.length > 0) {
        window.setTimeout(() => {
          for (const face of previousExtraFaces) {
            document.fonts.delete(face)
          }
        }, 3000)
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
          setEntryBaseline(baselinePackage(docx))
          entryBaselineRef.current = baselinePackage(docx)
          setDocumentBytes(docx)
        } else if (value.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setEntryBaseline(baselinePackage(blank))
          entryBaselineRef.current = baselinePackage(blank)
          setDocumentBytes(blank)
        } else {
          setEntryBaseline(baselinePackage(value))
          entryBaselineRef.current = baselinePackage(value)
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
      const bytes = await serialize(false)
      if (!bytes) {
        throw new Error('编辑器尚未载入文档')
      }
      if (!orca.files) {
        throw new Error('Orca 保存对话框不可用')
      }
      let output = bytes
      let outputFormat = formatRef.current
      if (outputFormat === 'doc') {
        setProgress({ phase: 'convert', done: 0, total: 1, label: '正在转换回 .doc' })
        output = await convertDocument('docx-to-doc', bytes, setProgress)
      }
      const mime = documentMime(outputFormat)
      const name = copyName(outputFormat)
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
      const bytes = await serialize(false)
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

  const closeSettings = useCallback(() => setSettingsOpen(false), [])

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
      selectionRef.current = null
      editor.setSelection(saved.from, saved.to)
    }
    return editor
  }, [])

  const ensureFontFamily = useCallback((family: string): Promise<boolean> => {
    const key = family.trim().toLowerCase()
    if (key.length === 0) {
      return Promise.resolve(false)
    }
    if (loadedFontFamiliesRef.current.has(key)) {
      return Promise.resolve(true)
    }
    const pending = loadingFontFamiliesRef.current.get(key)
    if (pending) {
      return pending
    }
    const generation = fontGenerationRef.current
    const task = loadFolioFonts(
      [family],
      settingsRef.current,
      setFontStatus
    )
      .then((loaded) => {
        if (loaded.faces.length === 0) {
          if (settingsRef.current.language === 'zh-CN') {
            notify(`本机未找到字体 ${family}`)
          } else {
            notify(`Font ${family} was not found on this machine`)
          }
          return false
        }
        if (generation !== fontGenerationRef.current) {
          return false
        }
        for (const face of loaded.faces) {
          document.fonts.add(face)
          extraFontFacesRef.current.push(face)
          loadedFontFamiliesRef.current.add(face.family.toLowerCase())
        }
        loadedFontFamiliesRef.current.add(key)
        editorRef.current?.getEditorRef()?.relayout()
        return true
      })
      .catch((cause) => {
        if (settingsRef.current.language === 'zh-CN') {
          notify(`无法加载字体 ${family}：${message(cause)}`)
        } else {
          notify(`Could not load ${family}: ${message(cause)}`)
        }
        return false
      })
      .finally(() => {
        loadingFontFamiliesRef.current.delete(key)
      })
    loadingFontFamiliesRef.current.set(key, task)
    return task
  }, [notify])

  const applyFontFamily = useCallback((family: string) => {
    const editor = restoreSelection()
    if (!editor) {
      return
    }
    const liveSelection = editor.getState()?.selection
    if (
      selectedFontFamily === family &&
      liveSelection &&
      !liveSelection.empty
    ) {
      return
    }
    const docxEditor = editorRef.current
    const activeView = docxEditor?.getEditorRef()?.getActiveView()
    const bodyView = docxEditor?.getEditorRef()?.getView()
    const selection = activeView?.state.selection
    const snapshot = activeView === bodyView && docxEditor
      ? docxEditor.createAIEditSnapshot()
      : null
    let partial = false
    if (activeView && snapshot && selection && !selection.empty) {
      const result = buildFontOperations(
        activeView,
        snapshot,
        family,
        editingMode === 'suggesting',
        settingsRef.current.reviewAuthor
      )
      partial = result.unsupportedBlock || result.unsupportedBoundary
      if (result.operations.length > 0) {
        const applied = editor.applyCanonicalOperations(result.operations)
        if (applied) {
          markChangedRef.current()
          setSelectedFontFamily(family)
          void ensureFontFamily(family)
          if (partial) {
            notify(text.fontApplyPartial)
          }
          return
        }
        if (selectedFontFamily !== family) {
          partial = true
        }
      }
    }
    const applied = editor.executeCommand(setFontFamily(family))
    if (!applied) {
      if (selectedFontFamily !== family) {
        notify(text.fontApplyFailed)
      }
      return
    }
    if (selection && !selection.empty) {
      markChangedRef.current()
    }
    setSelectedFontFamily(family)
    void ensureFontFamily(family)
    if (partial || !snapshot) {
      notify(text.fontApplyPartial)
    }
  }, [editingMode, ensureFontFamily, notify, restoreSelection, selectedFontFamily, text.fontApplyFailed, text.fontApplyPartial])

  const applyFontSize = useCallback((size: number) => {
    if (!Number.isFinite(size) || size <= 0) {
      return
    }
    const points = Math.min(400, Math.max(1, Math.round(size * 2) / 2))
    const editor = restoreSelection()
    if (!editor) {
      return
    }
    const selection = editor.getState()?.selection
    if (
      selectedFontSize === points &&
      selection &&
      !selection.empty
    ) {
      return
    }
    if (!editor.executeCommand(setFontSize(points * 2))) {
      if (selectedFontSize !== points) {
        notify(text.fontApplyFailed)
      }
      return
    }
    if (selection && !selection.empty) {
      markChangedRef.current()
    }
    setSelectedFontSize(points)
    setFontSizeDraft(String(points))
  }, [notify, restoreSelection, selectedFontSize, text.fontApplyFailed])

  useEffect(() => {
    if (selectedFontSize !== null) {
      setFontSizeDraft(String(selectedFontSize))
    }
  }, [selectedFontSize])

  const fontFamilies = useMemo(() => {
    const families = new Set(COMMON_FONT_FAMILIES)
    for (const family of systemFontFamilies) {
      families.add(family)
    }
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
  }, [documentFamilies, selectedFontFamily, settings.defaultDocumentFont, systemFontFamilies])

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
              <span className="word-banner__muted">{text.coexistAction}</span>
            }
          >
            {text.coexist}
            {coexist?.plugin?.name ? ` (${coexist.plugin.name})` : ''}.
            {settings.language === 'zh-CN'
              ? ' Orca Word 需要独占 Word 编辑器；两个插件同时启用会让同一个文件出现两套保存状态。'
              : ' Orca Word needs exclusive ownership of the Word editor; running both plugins creates two save states for one file.'}
          </Banner>
        ) : null}

        {readOnly ? <Banner tone="info">{text.readOnlyBanner}</Banner> : null}

        {conflict ? (
          <Banner
            tone="warn"
            actions={
              <>
                <button type="button" className="word-button" onClick={() => void exportCopy()}>
                  {text.exportMine}
                </button>
                <button type="button" className="word-button" onClick={() => window.location.reload()}>
                  {text.reloadDisk}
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
                {text.exportCopy}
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
            <h1>{text.fatalTitle}</h1>
            <p>{error ?? text.unknownError}</p>
            <div className="word-fatal__actions">
              <button type="button" className="word-button" onClick={() => window.location.reload()}>
                {text.reload}
              </button>
            </div>
          </div>
        ) : phase === 'boot' || phase === 'converting' || !documentBytes ? (
          <Loading
            title={
              phase === 'converting'
                ? progress?.label ?? text.converting
                : text.loadingOrca
            }
            detail={phase === 'converting' ? text.docConvertDetail : undefined}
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
                aria-label={text.font}
              >
                <select
                  className="word-fontbar__family"
                  aria-label={text.font}
                  onPointerDown={rememberSelection}
                  value={selectedFontFamily ?? ''}
                  onChange={(event) => {
                    if (event.target.value) {
                      applyFontFamily(event.target.value)
                    }
                  }}
                >
                  <option value="" disabled>
                    {text.font}
                  </option>
                  {fontFamilies.map((family) => (
                    <option key={family} value={family}>
                      {family}
                    </option>
                  ))}
                </select>
                <input
                  className="word-fontbar__size"
                  aria-label={text.fontSize}
                  type="number"
                  onPointerDown={rememberSelection}
                  min={1}
                  max={400}
                  step={0.5}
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
                <button
                  type="button"
                  className={`word-fontbar__icon${outlineOpen ? ' word-fontbar__icon--active' : ''}`}
                  title={text.toggleOutline}
                  aria-label={text.toggleOutline}
                  aria-pressed={outlineOpen}
                  onClick={() => setOutlineOpen((open) => !open)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  className="word-fontbar__icon"
                  title={text.switchLanguage}
                  aria-label={text.switchLanguage}
                  onClick={() => {
                    void changeSetting('language', settings.language === 'zh-CN' ? 'en' : 'zh-CN')
                  }}
                >
                  {settings.language === 'zh-CN' ? 'EN' : '中'}
                </button>
                <button
                  type="button"
                  className="word-fontbar__icon"
                  title={text.settings}
                  aria-label={text.settings}
                  onPointerDown={(event) => event.currentTarget.focus()}
                  onClick={() => setSettingsOpen((open) => !open)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm8.2 5.1.1-1.3-.1-1.3-2-.5a6.6 6.6 0 0 0-.5-1.1l1.1-1.7-1.8-1.8-1.7 1.1a6.6 6.6 0 0 0-1.1-.5l-.5-2h-2.6l-.5 2a6.6 6.6 0 0 0-1.1.5L7.8 5.6 6 7.4l1.1 1.7a6.6 6.6 0 0 0-.5 1.1l-2 .5-.1 1.3.1 1.3 2 .5c.1.4.3.8.5 1.1l-1.1 1.7L7.8 19l1.7-1.1c.4.2.8.4 1.1.5l.5 2h2.6l.5-2c.4-.1.8-.3 1.1-.5l1.7 1.1 1.8-1.8-1.1-1.7c.2-.3.4-.7.5-1.1l2-.5Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
            )}
            <DocxEditor
              ref={editorRef}
              accessibleName="Word 文档"
              className="word-folio"
              documentBuffer={documentBytes}
              author={settings.reviewAuthor}
              mode={readOnly ? 'viewing' : editingMode}
              onModeChange={(mode) => {
                if (mode !== 'viewing') {
                  setEditingMode(mode)
                }
              }}
              colorMode={colorMode}
              locale={settings.language}
              readOnly={readOnly}
              initialZoom={settings.zoom / 100}
              showToolbar={!readOnly}
              showZoomControl
              showReviewControls
              showOutline={outlineOpen}
              keyboardShortcuts="document"
              autoOpenReviewSidebar
              fontFamilies={fontFamilies}
              onEditorViewReady={handleEditorViewReady}
              onChange={handleEditorChange}
              onCommentsChange={handleCommentsChange}
              onSelectionChange={handleSelectionChange}
              onError={handleEditorError}
              onReadonlyEditAttempt={() => notify(text.readOnlyBanner)}
              style={{ height: '100%' }}
            />
          </div>
        )}

        {settingsOpen ? (
          <ViewSettings
            settings={settings}
            onChange={changeSetting}
            onClose={closeSettings}
            shortcutPolicy={shortcutPolicy}
            onShortcutChange={setShortcut}
          />
        ) : null}

        <StatusBar
          language={settings.language}
          format={format}
          readOnly={readOnly}
          dirty={dirty}
          saveState={saveState}
          fontStatus={fontStatus}
          page={page}
          zoom={zoom}
          outlineOpen={outlineOpen}
          settingsOpen={settingsOpen}
          onOpenSettings={() => setSettingsOpen((open) => !open)}
          onExportPdf={() => void exportPdf()}
          onToggleOutline={() => setOutlineOpen((open) => !open)}
          onZoomOut={() => changeZoom(-0.1)}
          onZoomIn={() => changeZoom(0.1)}
          onZoomReset={() => editorRef.current?.setZoom(1)}
        />
      </div>
    </div>
  )
}
