import { useEffect, useRef } from 'react'
import type { WordSettings } from '../native/types'

interface ViewSettingsProps {
  settings: WordSettings
  onChange: <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => void
  onClose: () => void
}

export function ViewSettings({ settings, onChange, onClose }: ViewSettingsProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (!target || panelRef.current?.contains(target)) {
        return
      }
      if (target.closest('button')?.textContent?.trim() === '视图') {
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
    }
  }, [onClose])

  return (
    <div
      ref={panelRef}
      id="word-view-settings"
      className="word-settings"
      role="dialog"
      aria-labelledby="word-view-settings-title"
    >
      <div className="word-settings__head">
        <span className="word-settings__title" id="word-view-settings-title">
          视图
        </span>
        <button type="button" className="word-settings__close" onClick={onClose} aria-label="关闭视图设置">
          ×
        </button>
      </div>

      <label className="word-settings__row">
        <span>主题</span>
        <select
          value={settings.theme}
          onChange={(event) => onChange('theme', event.target.value as WordSettings['theme'])}
        >
          <option value="auto">跟随 Orca</option>
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>纸张</span>
        <select
          value={settings.paper}
          onChange={(event) => onChange('paper', event.target.value as WordSettings['paper'])}
        >
          <option value="document">文档原色</option>
          <option value="warm">暖色纸张</option>
          <option value="dark">暗色纸张</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>工具栏</span>
        <select
          value={settings.density}
          onChange={(event) => onChange('density', event.target.value as WordSettings['density'])}
        >
          <option value="comfortable">舒适</option>
          <option value="compact">紧凑</option>
        </select>
      </label>

      <label className="word-settings__row word-settings__row--check">
        <input
          type="checkbox"
          checked={settings.showMenuBar}
          onChange={(event) => onChange('showMenuBar', event.target.checked)}
        />
        <span>显示菜单栏</span>
      </label>

      <label className="word-settings__row word-settings__row--check">
        <input
          type="checkbox"
          checked={settings.showRuler}
          onChange={(event) => onChange('showRuler', event.target.checked)}
        />
        <span>显示标尺</span>
      </label>

      <label className="word-settings__row">
        <span>默认缩放</span>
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
        <span>系统字体</span>
        <select
          value={settings.loadSystemFontBytes}
          onChange={(event) =>
            onChange('loadSystemFontBytes', event.target.value as WordSettings['loadSystemFontBytes'])
          }
        >
          <option value="auto">自动</option>
          <option value="always">始终加载</option>
          <option value="never">从不加载</option>
        </select>
      </label>

      <label className="word-settings__row">
        <span>默认字体</span>
        <input
          type="text"
          value={settings.defaultDocumentFont}
          maxLength={64}
          onChange={(event) => onChange('defaultDocumentFont', event.target.value)}
        />
      </label>

      <label className="word-settings__row">
        <span>修订作者</span>
        <input
          type="text"
          value={settings.reviewAuthor}
          maxLength={80}
          onChange={(event) => onChange('reviewAuthor', event.target.value)}
        />
      </label>

      <p className="word-settings__hint">
        更完整的设置位于 Settings → Plugins → Orca Word；这里修改的选项会立即保存。
      </p>
    </div>
  )
}
