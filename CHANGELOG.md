# Changelog

## 2.1.0 — 2026-11-29

- Added review mode backed by the Apache-2.0 Folio editor.
- Added the right-side comments column, comment threads, tracked changes,
  markup views and author settings.
- Added standard `comments.xml` and `w:ins`/`w:del` output for Agent workflows.
- Added Orca document-session save/flush handling for review mode.
- Added Folio licenses and third-party notices.

## 2.0.1 — 2026-11-29

- Unified the header/footer hover hint with the neutral menu and tooltip
  surface.
- Localized the header/footer hover hint text for the Chinese UI.

## 2.0.0 — 2026-11-29

- Rebuilt the editor around `@docx-editor.dev/core` and React with a Word-style
  ribbon, light/dark themes and a compact density mode.
- Added byte-backed Orca document sessions, autosave, conflict handling, PDF
  export and legacy `.doc` conversion through LibreOffice.
- Added Windows system-font resolution for Word-accurate layout, with an
  IndexedDB cache and chunked worker transfer.
- Added the isolated-frame IME focus bridge so Chinese input works inside
  Orca's sandboxed webview.
- Added bilingual project documentation, third-party notices, Apache-2.0
  licensing and a clean GitHub release package.
