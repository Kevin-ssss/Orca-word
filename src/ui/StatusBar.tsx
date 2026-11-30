import type { FontStatus, Language } from '../native/types'
import type { DocumentFormat } from '../native/docx'
import { UI_TEXT } from './i18n'

interface StatusBarProps {
  language: Language
  format: DocumentFormat
  readOnly: boolean
  dirty: boolean
  saveState: 'saved' | 'saving' | 'error'
  fontStatus: FontStatus
  page: { current: number; total: number } | null
  zoom: number
  outlineOpen: boolean
  settingsOpen: boolean
  onOpenSettings: () => void
  onExportPdf: () => void
  onToggleOutline: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  onZoomReset: () => void
}

export function StatusBar({
  language,
  format,
  readOnly,
  dirty,
  saveState,
  fontStatus,
  page,
  zoom,
  outlineOpen,
  settingsOpen,
  onOpenSettings,
  onExportPdf,
  onToggleOutline,
  onZoomOut,
  onZoomIn,
  onZoomReset
}: StatusBarProps) {
  const text = UI_TEXT[language]
  const pageLabel =
    page && page.total > 0
      ? language === 'en'
        ? `${page.current} / ${page.total} ${text.pages}`
        : `${page.current} / ${page.total} ${text.pages}`
      : '—'
  const fontWarning = fontStatus.state === 'partial' || fontStatus.state === 'error'
  const fontLabel =
    fontStatus.state === 'loading'
      ? `${text.font} ${fontStatus.loaded}/${fontStatus.total}`
      : fontStatus.state === 'partial'
        ? text.fontPartial
        : fontStatus.state === 'error'
          ? text.fontError
          : fontStatus.state === 'ready'
            ? (fontStatus.message ?? text.fontReady)
            : text.fontIdle
  const saveLabel =
    saveState === 'saving'
      ? text.saving
      : saveState === 'error'
        ? text.saveFailed
        : dirty
          ? text.unsaved
          : text.saved
  const fontTitle =
    fontStatus.message ??
    (fontStatus.state === 'partial'
      ? language === 'en'
        ? 'Some system fonts are unavailable; line breaks may differ from Word'
        : '部分系统字体未加载，换行和分页可能与 Word 有差异'
      : fontStatus.state === 'error'
        ? language === 'en'
          ? 'Font loading failed; line breaks may differ from Word'
          : '字体加载失败，换行和分页可能与 Word 有差异'
        : '')
  return (
    <div className="word-status" aria-label={language === 'en' ? 'Document status' : '文档状态'}>
      <span className="word-status__item">{format === 'doc' ? text.word97 : text.word}</span>
      <span className="word-status__item">{pageLabel}</span>
      {readOnly ? <span className="word-status__item word-status__item--warn">{text.readOnly}</span> : null}
      <span className={`word-status__item word-status__save${dirty ? ' word-status__save--dirty' : ''}`}>
        {saveLabel}
      </span>
      <span className="word-status__spacer" />
      <button
        type="button"
        className={`word-status__button word-status__outline${outlineOpen ? ' word-status__outline--active' : ''}`}
        aria-pressed={outlineOpen}
        onClick={onToggleOutline}
      >
        {text.outline}
      </button>
      <span
        className={`word-status__item word-status__font${fontWarning ? ' word-status__font--warn' : ''}`}
        title={fontTitle}
      >
        {fontLabel}
      </span>
      <span className="word-status__zoom" aria-label={language === 'en' ? 'Zoom' : '缩放'}>
        <button type="button" className="word-status__button" onClick={onZoomOut} aria-label={text.zoomOut}>
          −
        </button>
        <button
          type="button"
          className="word-status__button word-status__zoom-value"
          onClick={onZoomReset}
          title={text.resetZoom}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="word-status__button" onClick={onZoomIn} aria-label={text.zoomIn}>
          +
        </button>
      </span>
      <button type="button" className="word-status__button" onClick={onExportPdf}>
        {text.exportPdf}
      </button>
      <button
        type="button"
        className="word-status__button"
        aria-expanded={settingsOpen}
        aria-controls="word-view-settings"
        onClick={onOpenSettings}
      >
        {text.view}
      </button>
    </div>
  )
}
