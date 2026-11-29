import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DocxEditor, LocaleProvider, type Editor } from '@docx-editor.dev/react'
import zhCN from '@docx-editor.dev/i18n/zh-CN'
import type { DocumentChange } from '@docx-editor.dev/core'
import type { ZoomMode } from '@docx-editor.dev/core/contracts/editor'
import { Banner } from './ui/Banner'
import { FolioReview, type FolioReviewHandle } from './ui/FolioReview'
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
import { createFontResolver } from './native/fonts'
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

const editorLocale = {
  ...zhCN,
  formattingBar: {
    ...zhCN.formattingBar,
    formatPainter: '格式刷',
    formatPainterShortcut: '格式刷（Ctrl+Alt+C、Ctrl+Alt+V）'
  }
}

interface PageState {
  current: number
  total: number
}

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
 * Word's editor surface. The frame owns the document session; Orca owns the
 * file, its dirty state, save shortcut and external-change detection. The
 * worker is only asked for system font bytes and LibreOffice conversions.
 */
export function App() {
  const { settings, setSetting } = useSettings()
  const { colorMode: systemColorMode } = useOrcaTheme()
  const colorMode = effectiveColorMode(settings.theme, systemColorMode)

  const [phase, setPhase] = useState<Phase>('boot')
  const [format, setFormat] = useState<Format>('docx')
  const [documentBytes, setDocumentBytes] = useState<Uint8Array | 'blank' | null>(null)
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
  const [reviewing, setReviewing] = useState(false)
  const [reviewBytes, setReviewBytes] = useState<Uint8Array | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [coexist, setCoexist] = useState<CoexistStatus | null>(null)
  const [coexistDismissed, setCoexistDismissed] = useState(false)
  const [bundleReady, setBundleReady] = useState(false)

  const bundleRef = useRef<DocumentBundle | null>(null)
  const editorRef = useRef<Editor | null>(null)
  const { bridgeRef: imeBridgeRef } = useImeFocusBridge(editorRef)
  const readyRef = useRef(false)
  const dirtyRef = useRef(false)
  const formatRef = useRef<Format>('docx')
  const originalDocBytesRef = useRef<Uint8Array | null>(null)
  const documentBytesRef = useRef<Uint8Array | 'blank' | null>(null)
  const cleanRevisionRef = useRef<number | null>(null)
  const saveLockRef = useRef<Promise<void> | null>(null)
  const saveNowRef = useRef<() => Promise<void>>(async () => {})
  const replaceRef = useRef<(value: Uint8Array) => Promise<void>>(async () => {})
  const commitTimerRef = useRef<number | null>(null)
  const reviewTimerRef = useRef<number | null>(null)
  const reviewRef = useRef<FolioReviewHandle | null>(null)
  const reviewingRef = useRef(false)
  const reviewSaveRef = useRef<() => Promise<void>>(async () => {})
  const composingRef = useRef(false)
  const pendingChangeRef = useRef(false)
  const markChangedRef = useRef<() => void>(() => {})
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  formatRef.current = format
  originalDocBytesRef.current = originalDocBytes
  documentBytesRef.current = documentBytes

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current)
      commitTimerRef.current = null
    }
  }, [])

  const clearReviewTimer = useCallback(() => {
    if (reviewTimerRef.current !== null) {
      window.clearTimeout(reviewTimerRef.current)
      reviewTimerRef.current = null
    }
  }, [])

  const notify = useCallback((text: string) => {
    setNotice(text)
  }, [])

  const fail = useCallback((cause: unknown) => {
    setError(message(cause))
    setPhase((current) => (current === 'boot' || current === 'converting' ? 'error' : current))
  }, [])

  const serialize = useCallback(async (): Promise<Uint8Array | null> => {
    const editor = editorRef.current
    if (!editor) {
      return null
    }
    return new Uint8Array(await editor.save())
  }, [])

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
      setError(message(cause))
    }
  }, [serialize])

  const scheduleCommit = useCallback(() => {
    if (!readyRef.current || formatRef.current !== 'docx') {
      return
    }
    clearCommitTimer()
    const current = documentBytesRef.current
    const size = current && current !== 'blank' ? current.byteLength : 0
    const delay = size > 8 * 1024 * 1024 ? 1500 : 600
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null
      void commitDocx()
    }, delay)
  }, [clearCommitTimer, commitDocx])

  const markChanged = useCallback(() => {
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

  const checkReviewParts = useCallback(
    (bytes: Uint8Array) => {
      if (!entryBaseline || bytes.byteLength === 0) {
        return
      }
      const check = comparePackages(entryBaseline, collectEntries(bytes))
      if (check.criticalMissing.length > 0) {
        throw new Error(
          `保存已阻止：关键部件 ${check.criticalMissing.join('、')} 会丢失。请先导出副本检查文档。`
        )
      }
      if (check.lostParts.length > 0) {
        notify(`保存后可能丢失 ${check.lostParts.length} 个次要部件：${check.lostParts.slice(0, 4).join('、')}`)
      }
    },
    [entryBaseline, notify]
  )

  const saveReviewToSession = useCallback(async () => {
    const bytes = await reviewRef.current?.save()
    if (!bytes || formatRef.current !== 'docx') {
      return
    }
    const bundle = bundleRef.current
    if (!bundle) {
      return
    }
    checkReviewParts(bytes)
    bundle.session.change(bytes)
    setDirty(true)
    dirtyRef.current = true
  }, [checkReviewParts])

  const saveReview = useCallback(async (): Promise<Uint8Array | null> => {
    const bytes = await reviewRef.current?.save()
    if (!bytes) {
      return null
    }
    const bundle = bundleRef.current
    if (!bundle) {
      return null
    }
    clearReviewTimer()
    checkReviewParts(bytes)
    try {
      let output = bytes
      if (formatRef.current === 'doc') {
        setProgress({ phase: 'convert', done: 0, total: 1, label: '正在转换回 .doc' })
        output = await convertDocument('docx-to-doc', bytes, setProgress)
        setOriginalDocBytes(output)
        originalDocBytesRef.current = output
      }
      bundle.session.change(output)
      await bundle.session.flush()
      setEntryBaseline(collectEntries(bytes))
      setDirty(false)
      dirtyRef.current = false
      setSaveState('saved')
      setConflict(null)
      return bytes
    } finally {
      setProgress(null)
    }
  }, [checkReviewParts, clearReviewTimer])

  useEffect(() => {
    reviewSaveRef.current = async () => {
      await saveReview()
    }
  }, [saveReview])

  const markReviewChanged = useCallback(() => {
    if (!reviewingRef.current) {
      return
    }
    setDirty(true)
    dirtyRef.current = true
    if (formatRef.current !== 'docx') {
      return
    }
    clearReviewTimer()
    reviewTimerRef.current = window.setTimeout(() => {
      reviewTimerRef.current = null
      void saveReviewToSession().catch(fail)
    }, 800)
  }, [clearReviewTimer, fail, saveReviewToSession])

  const enterReview = useCallback(async () => {
    if (reviewingRef.current || readOnly) {
      return
    }
    try {
      const bytes = await serialize()
      if (!bytes) {
        throw new Error('编辑器尚未载入文档')
      }
      clearCommitTimer()
      clearReviewTimer()
      readyRef.current = false
      composingRef.current = false
      pendingChangeRef.current = false
      setSettingsOpen(false)
      setReviewBytes(new Uint8Array(bytes))
      setReviewing(true)
      reviewingRef.current = true
      setDirty(false)
      dirtyRef.current = false
      setSaveState('saved')
    } catch (cause) {
      fail(cause)
    }
  }, [clearCommitTimer, clearReviewTimer, fail, readOnly, serialize])

  const exitReview = useCallback(async () => {
    try {
      const bytes = await saveReview()
      if (!bytes) {
        throw new Error('审阅编辑器尚未载入文档')
      }
      setDocumentBytes(new Uint8Array(bytes))
      setReviewBytes(null)
      setReviewing(false)
      reviewingRef.current = false
      setDirty(false)
      dirtyRef.current = false
      setSaveState('saved')
    } catch (cause) {
      fail(cause)
    }
  }, [fail, saveReview])

  useEffect(() => () => clearReviewTimer(), [clearReviewTimer])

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

  const saveNow = useCallback(async (): Promise<void> => {
    if (readOnly) {
      return
    }
    if (reviewingRef.current) {
      return reviewSaveRef.current()
    }
    if (saveLockRef.current) {
      return saveLockRef.current
    }
    const bundle = bundleRef.current
    if (!bundle) {
      return
    }
    clearCommitTimer()
    const task = (async () => {
      setSaveState('saving')
      setConflict(null)
      setError(null)
      const savedRevision = editorRef.current?.getDocumentHandle()?.revision ?? null
      const docx = await serialize()
      if (!docx) {
        throw new Error('编辑器尚未载入文档，无法保存')
      }
      if (entryBaseline && docx.byteLength > 0) {
        const check = comparePackages(entryBaseline, collectEntries(docx))
        if (check.criticalMissing.length > 0) {
          throw new Error(
            `保存已阻止：关键部件 ${check.criticalMissing.join('、')} 会丢失。请先导出副本检查文档。`
          )
        }
        if (check.lostParts.length > 0) {
          notify(`保存后可能丢失 ${check.lostParts.length} 个次要部件：${check.lostParts.slice(0, 4).join('、')}`)
        }
      }
      if (formatRef.current === 'doc') {
        const converted = await convertDocument('docx-to-doc', docx, setProgress)
        bundle.session.change(converted)
        await bundle.session.flush()
        setOriginalDocBytes(converted)
        originalDocBytesRef.current = converted
      } else {
        bundle.session.change(docx)
        await bundle.session.flush()
      }
      setEntryBaseline(collectEntries(docx))
      const currentRevision = editorRef.current?.getDocumentHandle()?.revision ?? null
      const clean = savedRevision === currentRevision
      setDirty(!clean)
      dirtyRef.current = !clean
      setSaveState('saved')
      cleanRevisionRef.current = savedRevision
      if (!clean) {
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
  }, [clearCommitTimer, entryBaseline, notify, readOnly, scheduleCommit, serialize])

  useEffect(() => {
    saveNowRef.current = saveNow
  }, [saveNow])

  useEffect(() => {
    const disposable = orca.on('editor.flush', () => saveNowRef.current())
    return () => disposable.dispose()
  }, [])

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
          setDocumentBytes(docx)
        } else if (bundle.firstBytes.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setDocumentBytes(blank)
          setEntryBaseline(collectEntries(blank))
        } else {
          setDocumentBytes(bundle.firstBytes)
          setEntryBaseline(collectEntries(bundle.firstBytes))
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
          setDocumentBytes(docx)
          setPhase('ready')
        } else if (value.byteLength === 0) {
          const blank = await createBlankDocument(settingsRef.current.defaultDocumentFont)
          setDocumentBytes(blank)
          setEntryBaseline(collectEntries(blank))
        } else {
          setDocumentBytes(value)
          setEntryBaseline(collectEntries(value))
        }
        cleanRevisionRef.current = null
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

  const handleReady = useCallback((editor: Editor) => {
    editorRef.current = editor
    readyRef.current = true
    cleanRevisionRef.current = editor.getDocumentHandle()?.revision ?? null
    const snapshot = editor.snapshot()
    setPage(snapshot.page)
    setZoom(snapshot.zoom)
    setDirty(false)
    dirtyRef.current = false
    composingRef.current = false
    pendingChangeRef.current = false
    clearCommitTimer()
    window.setTimeout(() => {
      editor.focus()
    }, 0)
  }, [clearCommitTimer])

  const handleChange = useCallback((change: DocumentChange) => {
    if (!readyRef.current) {
      return
    }
    if (composingRef.current) {
      pendingChangeRef.current = true
      return
    }
    const clean = cleanRevisionRef.current
    if (clean === null) {
      cleanRevisionRef.current = change.revision
      return
    }
    if (change.revision === clean) {
      if (dirtyRef.current) {
        dirtyRef.current = false
        setDirty(false)
      }
      clearCommitTimer()
      return
    }
    markChanged()
  }, [clearCommitTimer, markChanged])

  useEffect(() => {
    const start = () => {
      composingRef.current = true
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

  useEffect(() => () => clearCommitTimer(), [clearCommitTimer])

  useEffect(() => {
    if (phase !== 'ready') {
      clearCommitTimer()
      return
    }
    const timer = window.setInterval(() => {
      const snapshot = editorRef.current?.snapshot()
      if (snapshot) {
        setPage((current) =>
          current &&
          current.current === snapshot.page.current &&
          current.total === snapshot.page.total
            ? current
            : snapshot.page
        )
        setZoom((current) => (current === snapshot.zoom ? current : snapshot.zoom))
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [clearCommitTimer, phase])



  const fonts = useMemo(
    () => createFontResolver(settings, setFontStatus),
    [settings.loadSystemFontBytes, settings.fontByteLimitMB]
  )

  const zoomMode = useMemo<ZoomMode>(
    () => ({ type: 'fit', fit: 'pageWidth', maxZoom: settings.zoom / 100 }),
    [settings.zoom]
  )

  const changeSetting = useCallback(
    <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => {
      void setSetting(key, value).catch(fail)
    },
    [fail, setSetting]
  )

  const showCoexist =
    coexist?.checked === true && coexist.conflict && !coexistDismissed

  return (
    <div
      className="word-shell"
      data-theme-mode={settings.theme}
      data-color-mode={colorMode}
      data-paper={settings.paper}
      data-density={settings.density}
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
        ) : phase === 'boot' || phase === 'converting' || documentBytes === null ? (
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
        ) : reviewing && reviewBytes ? (
          <div className="word-review" data-paper={settings.paper}>
            <div className="word-review__bar">
              <span className="word-review__title">审阅模式</span>
              <span className="word-review__hint">修订与批注已启用</span>
              <span className="word-status__spacer" />
              <span className="word-review__author">{settings.reviewAuthor}</span>
              <button type="button" className="word-button" onClick={() => void saveNow()}>
                保存
              </button>
              <button type="button" className="word-button" onClick={() => void exitReview()}>
                完成审阅
              </button>
            </div>
            <div className="word-review__body">
              <FolioReview
                ref={reviewRef}
                bytes={reviewBytes}
                author={settings.reviewAuthor}
                colorMode={colorMode}
                onChange={markReviewChanged}
                onError={fail}
              />
            </div>
          </div>
        ) : (
          <div className="word-editor" data-paper={settings.paper}>
            <LocaleProvider i18n={editorLocale}>
              <DocxEditor.Root
                document={documentBytes}
                fonts={fonts}
                locale="zh-CN"
                mode={readOnly ? 'view' : 'edit'}
                zoomMode={zoomMode}
                onReady={handleReady}
                onChange={handleChange}
                onFontError={(fontError) =>
                  setFontStatus({
                    state: 'error',
                    loaded: 0,
                    total: 0,
                    message: fontError.message
                  })
                }
              >
                {settings.showMenuBar ? (
                  <DocxEditor.Menu preset={false}>
                    <DocxEditor.Menu.Format />
                    <DocxEditor.Menu.Insert />
                  </DocxEditor.Menu>
                ) : null}
                <div className="word-toolbar" data-density={settings.density}>
                  <DocxEditor.Toolbar overflow={false}>
                    <DocxEditor.Toolbar.Action
                      label="视图设置"
                      onSelect={() => setSettingsOpen((open) => !open)}
                    >
                      视图
                    </DocxEditor.Toolbar.Action>
                    {readOnly ? null : (
                      <DocxEditor.Toolbar.Action
                        label="审阅与批注"
                        onSelect={() => void enterReview()}
                      >
                        审阅
                      </DocxEditor.Toolbar.Action>
                    )}
                  </DocxEditor.Toolbar>
                  {settingsOpen ? (
                    <ViewSettings
                      settings={settings}
                      onChange={changeSetting}
                      onClose={() => setSettingsOpen(false)}
                    />
                  ) : null}
                </div>
                {settings.showRuler ? <DocxEditor.HorizontalRuler /> : null}
                <div className="word-viewport">
                  <DocxEditor.Viewport>
                    <DocxEditor.Content />
                  </DocxEditor.Viewport>
                </div>
              </DocxEditor.Root>
            </LocaleProvider>
          </div>
        )}

        {reviewing ? (
          <div className="word-status" aria-label="审阅状态">
            <span className="word-status__item">审阅模式</span>
            <span className="word-status__item">{dirty ? '未保存' : '已保存'}</span>
            <span className="word-status__spacer" />
            <span className="word-status__item word-status__font">{settings.reviewAuthor}</span>
          </div>
        ) : (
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
          />
        )}
      </div>
    </div>
  )
}
