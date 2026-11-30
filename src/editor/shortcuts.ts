import { useEffect, type RefObject } from 'react'
import type { DocxEditorRef } from '@stll/folio-react/compat/eigenpal'
import {
  alignCenter,
  alignLeft,
  alignRight,
  toggleBold,
  toggleItalic,
  toggleUnderline
} from '@stll/folio-core/prosemirror'
import type { Command } from 'prosemirror-state'

export type ShortcutId =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'find'
  | 'print'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'

export type ShortcutPriority = 'document' | 'orca'
export type ShortcutPolicy = Record<ShortcutId, ShortcutPriority>

export interface ShortcutDefinition {
  id: ShortcutId
  key: string
  label: string
}

export const SHORTCUTS: readonly ShortcutDefinition[] = [
  { id: 'bold', key: 'B', label: 'shortcutBold' },
  { id: 'italic', key: 'I', label: 'shortcutItalic' },
  { id: 'underline', key: 'U', label: 'shortcutUnderline' },
  { id: 'find', key: 'F', label: 'shortcutFind' },
  { id: 'print', key: 'P', label: 'shortcutPrint' },
  { id: 'alignLeft', key: 'L', label: 'shortcutAlignLeft' },
  { id: 'alignCenter', key: 'E', label: 'shortcutAlignCenter' },
  { id: 'alignRight', key: 'R', label: 'shortcutAlignRight' }
]

export const DEFAULT_SHORTCUT_POLICY: ShortcutPolicy = {
  bold: 'document',
  italic: 'document',
  underline: 'document',
  find: 'document',
  print: 'document',
  alignLeft: 'document',
  alignCenter: 'document',
  alignRight: 'document'
}

export function parseShortcutPolicy(value: unknown): ShortcutPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_SHORTCUT_POLICY }
  }
  const next = { ...DEFAULT_SHORTCUT_POLICY }
  for (const shortcut of SHORTCUTS) {
    const candidate = Reflect.get(value, shortcut.id)
    if (candidate === 'orca' || candidate === 'document') {
      next[shortcut.id] = candidate
    }
  }
  return next
}

const COMMANDS: Partial<Record<ShortcutId, Command>> = {
  bold: toggleBold,
  italic: toggleItalic,
  underline: toggleUnderline,
  alignLeft,
  alignCenter,
  alignRight
}

function shortcutForEvent(event: KeyboardEvent): ShortcutId | null {
  if (
    event.repeat ||
    event.isComposing ||
    event.altKey ||
    event.shiftKey ||
    !(event.ctrlKey || event.metaKey)
  ) {
    return null
  }
  const key = event.key.toLowerCase()
  return SHORTCUTS.find((shortcut) => shortcut.key.toLowerCase() === key)?.id ?? null
}

/**
 * Intercept Word editing chords inside the document before Folio or Orca consume
 * them. The editor owns the shortcut only when the policy says "document";
 * "orca" leaves the event untouched for Orca's global keybindings.
 */
export function useShortcutPriority(
  editorRef: RefObject<DocxEditorRef | null>,
  policy: ShortcutPolicy,
  onDocumentEdit: () => void
) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return
      }
      const target = event.target instanceof Element ? event.target : null
      if (!target?.closest('.ProseMirror')) {
        return
      }
      const shortcut = shortcutForEvent(event)
      if (!shortcut || policy[shortcut] !== 'document') {
        return
      }
      const docxEditor = editorRef.current
      const editor = docxEditor?.getEditor()
      if (!docxEditor || !editor) {
        return
      }
      if (shortcut === 'find') {
        event.preventDefault()
        event.stopImmediatePropagation()
        docxEditor.openFind()
        return
      }
      if (shortcut === 'print') {
        event.preventDefault()
        event.stopImmediatePropagation()
        docxEditor.print()
        return
      }
      const command = COMMANDS[shortcut]
      if (!command) {
        return
      }
      const applied = editor.executeCommand(command)
      event.preventDefault()
      event.stopImmediatePropagation()
      if (applied) {
        onDocumentEdit()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [editorRef, onDocumentEdit, policy])
}
