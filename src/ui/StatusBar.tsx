import type { FontStatus } from '../native/types'

interface StatusBarProps {
  format: 'docx' | 'doc'
  readOnly: boolean
  dirty: boolean
  saveState: 'saved' | 'saving' | 'error'
  fontStatus: FontStatus
  page: { current: number; total: number } | null
  zoom: number
  settingsOpen: boolean
  onOpenSettings: () => void
  onExportPdf: () => void
  onZoomOut: () => void
  onZoomIn: () => void
  onZoomReset: () => void
}

function fontLabel(status: FontStatus): string {
  if (status.state === 'loading') {
    return `字体 ${status.loaded}/${status.total}`
  }
  if (status.state === 'partial') {
    return '字体部分加载'
  }
  if (status.state === 'error') {
    return '字体加载失败'
  }
  if (status.state === 'ready' && status.message) {
    return status.message
  }
  if (status.state === 'ready') {
    return '字体就绪'
  }
  return '字体待命'
}

function saveLabel(dirty: boolean, state: 'saved' | 'saving' | 'error'): string {
  if (state === 'saving') {
    return '保存中…'
  }
  if (state === 'error') {
    return '保存失败'
  }
  return dirty ? '未保存' : '已保存'
}

export function StatusBar({
  format,
  readOnly,
  dirty,
  saveState,
  fontStatus,
  page,
  zoom,
  settingsOpen,
  onOpenSettings,
  onExportPdf,
  onZoomOut,
  onZoomIn,
  onZoomReset
}: StatusBarProps) {
  const pageLabel = page && page.total > 0 ? `${page.current} / ${page.total} 页` : '—'
  const fontWarning = fontStatus.state === 'partial' || fontStatus.state === 'error'
  const fontTitle =
    fontStatus.message ??
    (fontStatus.state === 'partial'
      ? '部分系统字体未加载，换行和分页可能与 Word 有差异'
      : fontStatus.state === 'error'
        ? '字体加载失败，换行和分页可能与 Word 有差异'
        : '')
  return (
    <div className="word-status" aria-label="文档状态">
      <span className="word-status__item">{format === 'doc' ? 'Word 97-2003' : 'Word'}</span>
      <span className="word-status__item">{pageLabel}</span>
      {readOnly ? <span className="word-status__item word-status__item--warn">只读</span> : null}
      <span className={`word-status__item word-status__save${dirty ? ' word-status__save--dirty' : ''}`}>
        {saveLabel(dirty, saveState)}
      </span>
      <span className="word-status__spacer" />
      <span
        className={`word-status__item word-status__font${fontWarning ? ' word-status__font--warn' : ''}`}
        title={fontTitle}
      >
        {fontLabel(fontStatus)}
      </span>
      <span className="word-status__zoom" aria-label="缩放">
        <button type="button" className="word-status__button" onClick={onZoomOut} aria-label="缩小">
          −
        </button>
        <button
          type="button"
          className="word-status__button word-status__zoom-value"
          onClick={onZoomReset}
          title="重置为 100%"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="word-status__button" onClick={onZoomIn} aria-label="放大">
          +
        </button>
      </span>
      <button type="button" className="word-status__button" onClick={onExportPdf}>
        导出 PDF
      </button>
      <button
        type="button"
        className="word-status__button"
        aria-expanded={settingsOpen}
        aria-controls="word-view-settings"
        onClick={onOpenSettings}
      >
        视图
      </button>
    </div>
  )
}
