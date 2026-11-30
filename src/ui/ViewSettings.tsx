import { useEffect, useRef } from 'react'
import type { WordSettings } from '../native/types'
import {
  SHORTCUTS,
  type ShortcutId,
  type ShortcutPolicy,
  type ShortcutPriority
} from '../editor/shortcuts'
import { UI_TEXT } from './i18n'

interface ViewSettingsProps {
  settings: WordSettings
  onChange: <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => void
  onClose: () => void
  shortcutPolicy: ShortcutPolicy
  onShortcutChange: (id: ShortcutId, priority: ShortcutPriority) => void
}

export function ViewSettings({
  settings,
  onChange,
  onClose,
  shortcutPolicy,
  onShortcutChange
}: ViewSettingsProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const text = UI_TEXT[settings.language]

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.focus({ preventScroll: true })
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target || panelRef.current?.contains(target)) {
        return
      }
      const trigger = target.closest('button')
      if (
        trigger?.textContent?.trim() === text.view ||
        trigger?.getAttribute('aria-label') === text.settings
      ) {
        return
      }
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      if (opener?.isConnected) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [onClose, text.settings, text.view])

  return (
    <div
      ref={panelRef}
      id="word-view-settings"
      className="word-settings"
      role="dialog"
      aria-labelledby="word-view-settings-title"
      tabIndex={-1}
    >
      <div className="word-settings__head">
        <span className="word-settings__title" id="word-view-settings-title">
          {text.view}
        </span>
        <button
          type="button"
          className="word-settings__close"
          onClick={onClose}
          aria-label={text.close}
        >
          ×
        </button>
      </div>

      <label className="word-settings__row">
        <span>{text.language}</span>
        <select
          value={settings.language}
          onChange={(event) => onChange('language', event.target.value as WordSettings['language'])}
        >
          <option value="zh-CN">{text.chinese}</option>
          <option value="en">{text.english}</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>{text.theme}</span>
        <select
          value={settings.theme}
          onChange={(event) => onChange('theme', event.target.value as WordSettings['theme'])}
        >
          <option value="auto">{text.followOrca}</option>
          <option value="light">{text.light}</option>
          <option value="dark">{text.dark}</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>{text.paper}</span>
        <select
          value={settings.paper}
          onChange={(event) => onChange('paper', event.target.value as WordSettings['paper'])}
        >
          <option value="document">{text.documentPaper}</option>
          <option value="warm">{text.warmPaper}</option>
          <option value="dark">{text.darkPaper}</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>{text.density}</span>
        <select
          value={settings.density}
          onChange={(event) => onChange('density', event.target.value as WordSettings['density'])}
        >
          <option value="comfortable">{text.comfortable}</option>
          <option value="compact">{text.compact}</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>{text.zoom}</span>
        <span className="word-settings__zoom">
          <input
            type="range"
            min={60}
            max={200}
            step={5}
            value={settings.zoom}
            onChange={(event) => onChange('zoom', Number(event.target.value))}
          />
          <b>{settings.zoom}%</b>
        </span>
      </label>

      <label className="word-settings__row">
        <span>{text.defaultFont}</span>
        <input
          type="text"
          value={settings.defaultDocumentFont}
          maxLength={64}
          onChange={(event) => onChange('defaultDocumentFont', event.target.value)}
        />
      </label>

      <label className="word-settings__row">
        <span>{text.author}</span>
        <input
          type="text"
          value={settings.reviewAuthor}
          maxLength={80}
          onChange={(event) => onChange('reviewAuthor', event.target.value)}
        />
      </label>

      <div className="word-settings__section">
        <div className="word-settings__section-title">{text.shortcutSection}</div>
        {SHORTCUTS.map((shortcut) => (
          <label className="word-settings__row" key={shortcut.id}>
            <span>
              <kbd className="word-settings__key">Ctrl/⌘+{shortcut.key}</kbd>{' '}
              {text[shortcut.label as keyof typeof text]}
            </span>
            <select
              value={shortcutPolicy[shortcut.id]}
              onChange={(event) =>
                onShortcutChange(shortcut.id, event.target.value as ShortcutPriority)
              }
              aria-label={`${text[shortcut.label as keyof typeof text]} ${text.shortcutSection}`}
            >
              <option value="document">{text.shortcutDocument}</option>
              <option value="orca">{text.shortcutOrca}</option>
            </select>
          </label>
        ))}
        <p className="word-settings__hint">{text.shortcutHint}</p>
      </div>
      <p className="word-settings__hint">{text.hint}</p>
    </div>
  )
}
