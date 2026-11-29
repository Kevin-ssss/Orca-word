import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_SETTINGS, type WordSettings } from './types'

function number(value: unknown, fallback: number, minimum: number, maximum: number): number {
  const next = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(maximum, Math.max(minimum, next))
}

function normalize(raw: Record<string, unknown>): WordSettings {
  return {
    theme:
      raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'auto'
        ? raw.theme
        : DEFAULT_SETTINGS.theme,
    paper:
      raw.paper === 'document' || raw.paper === 'warm' || raw.paper === 'dark'
        ? raw.paper
        : DEFAULT_SETTINGS.paper,
    density:
      raw.density === 'compact' || raw.density === 'comfortable'
        ? raw.density
        : DEFAULT_SETTINGS.density,
    showMenuBar:
      typeof raw.showMenuBar === 'boolean' ? raw.showMenuBar : DEFAULT_SETTINGS.showMenuBar,
    showRuler: typeof raw.showRuler === 'boolean' ? raw.showRuler : DEFAULT_SETTINGS.showRuler,
    zoom: number(raw.zoom, DEFAULT_SETTINGS.zoom, 60, 200),
    defaultDocumentFont:
      typeof raw.defaultDocumentFont === 'string' && raw.defaultDocumentFont.length > 0
        ? raw.defaultDocumentFont
        : DEFAULT_SETTINGS.defaultDocumentFont,
    reviewAuthor:
      typeof raw.reviewAuthor === 'string' && raw.reviewAuthor.trim().length > 0
        ? raw.reviewAuthor.trim().slice(0, 80)
        : DEFAULT_SETTINGS.reviewAuthor,
    loadSystemFontBytes:
      raw.loadSystemFontBytes === 'auto' ||
      raw.loadSystemFontBytes === 'always' ||
      raw.loadSystemFontBytes === 'never'
        ? raw.loadSystemFontBytes
        : DEFAULT_SETTINGS.loadSystemFontBytes,
    fontByteLimitMB: number(raw.fontByteLimitMB, DEFAULT_SETTINGS.fontByteLimitMB, 8, 128),
    libreOfficePath:
      typeof raw.libreOfficePath === 'string' ? raw.libreOfficePath : '',
    legacyDoc: typeof raw.legacyDoc === 'boolean' ? raw.legacyDoc : DEFAULT_SETTINGS.legacyDoc
  }
}

export async function readSettings(): Promise<WordSettings> {
  try {
    return normalize(await orca.settings.get())
  } catch (cause) {
    console.warn('[orca-word] failed to read settings', cause)
    return DEFAULT_SETTINGS
  }
}

export function useSettings(): {
  settings: WordSettings
  setSetting: <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => Promise<void>
} {
  const [settings, setSettings] = useState<WordSettings>(DEFAULT_SETTINGS)
  const latestRef = useRef(settings)
  latestRef.current = settings

  useEffect(() => {
    let alive = true
    const load = () => {
      void readSettings().then((next) => {
        if (alive) {
          setSettings(next)
        }
      })
    }
    load()
    const disposable = orca.settings.onDidChange(load)
    return () => {
      alive = false
      disposable.dispose()
    }
  }, [])

  const setSetting = useCallback(
    async <K extends keyof WordSettings>(key: K, value: WordSettings[K]) => {
      const previous = latestRef.current
      const next = { ...previous, [key]: value }
      latestRef.current = next
      setSettings(next)
      try {
        await orca.settings.set(key, value as never)
      } catch (cause) {
        latestRef.current = previous
        setSettings(previous)
        throw cause
      }
    },
    []
  )

  return { settings, setSetting }
}
