import { useEffect, useState } from 'react'
import type { ColorMode, ThemeSetting } from './types'

export function effectiveColorMode(setting: ThemeSetting, system: ColorMode): ColorMode {
  return setting === 'auto' ? system : setting
}

export function useOrcaTheme(): { colorMode: ColorMode } {
  const [colorMode, setColorMode] = useState<ColorMode>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  )

  useEffect(() => {
    const theme = orca.on('theme', (payload) => {
      setColorMode(payload.colorScheme === 'dark' ? 'dark' : 'light')
    })
    return () => theme.dispose()
  }, [])

  return { colorMode }
}
