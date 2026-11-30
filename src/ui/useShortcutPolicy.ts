import { useCallback, useEffect, useState } from 'react'

import {
  DEFAULT_SHORTCUT_POLICY,
  parseShortcutPolicy,
  type ShortcutId,
  type ShortcutPolicy,
  type ShortcutPriority
} from '../editor/shortcuts'

const STORAGE_KEY = 'shortcut-policy-v1'

export function useShortcutPolicy(): {
  policy: ShortcutPolicy
  setShortcut: (id: ShortcutId, priority: ShortcutPriority) => void
} {
  const [policy, setPolicy] = useState<ShortcutPolicy>({ ...DEFAULT_SHORTCUT_POLICY })

  useEffect(() => {
    let alive = true
    const storage = orca.storage
    if (!storage) {
      return () => {
        alive = false
      }
    }
    void storage.get(STORAGE_KEY).then((value) => {
      if (alive) {
        setPolicy(parseShortcutPolicy(value))
      }
    }).catch(() => {
      // The default policy remains usable when storage is unavailable.
    })
    return () => {
      alive = false
    }
  }, [])

  const setShortcut = useCallback((id: ShortcutId, priority: ShortcutPriority) => {
    setPolicy((current) => {
      const next = { ...current, [id]: priority }
      void orca.storage?.set(STORAGE_KEY, next).catch(() => {})
      return next
    })
  }, [])

  return { policy, setShortcut }
}
