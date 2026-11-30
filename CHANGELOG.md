# Changelog

## 3.2.0 — 2026-11-30

- Added per-shortcut priority in the Word view settings. Bold, italic,
  underline, find, print and paragraph alignment can run the document command
  or be left to Orca's global shortcut.
- Added `Ctrl/⌘+B`, `I`, `U`, `F`, `P`, `L`, `E` and `R` handling inside the
  ProseMirror surface. Document priority runs the corresponding Folio command;
  Orca priority leaves the event untouched.
- Added persistent shortcut policy storage, a settings hint for conflicts with
  Orca global keybindings, and bilingual labels.
- Verified the shortcut row renders eight choices, `Ctrl+B` toggles bold in the
  browser harness, and `Ctrl+F` opens the editor find dialog.

## 3.1.0 — 2026-11-30

- Font commands now map selections through the live paragraph's physical text.
  A tracked deletion before the selection can no longer shift the format onto
  the preceding run; tracked formatting records `w:rPrChange` with the configured
  author.
- Font and size changes on a collapsed caret update only stored marks, so they
  no longer mark the document dirty or schedule an empty save.
- The font row is persistent at every window width, uses the same command path
  as the native toolbar, and fixes the system-font catalog memo dependency.
- Autosave reports `已保存` after the session accepts committed bytes; export
  and settings failures no longer show as save failures.
- DOCX validation rejects unreadable ZIPs, checks the main part registration and
  root relationship, and preserves macro-package baselines. `.docm` and `.dotx`
  keep their own MIME types and copy suffixes.
- Native font metadata no longer gzips a face before the IndexedDB cache is
  consulted; TTC faces are extracted to standalone SFNTs, cache hits obey the
  byte budget, incomplete catalogs retry, and shared downloads are no longer
  cancelled by one caller's abort.
- LibreOffice lookup no longer caches missing results; conversion transfers
  validate output size and length, and support cancellation.
- Settings close through the gear as well as the status-bar entry, return focus,
  and Escape closes the panel.
- English toolbar labels are styled by the same selectors as Chinese.

## 3.0.9 — 2026-11-29

- Removed the font loading mode setting. Local font bytes are always fetched
  for document fonts and for a selected family; there is no separate
  "auto/always/never" behaviour.
- Font family changes now write all script slots (`ascii`, `hAnsi`, `eastAsia`,
  `cs`) through canonical run-property operations. Chinese text no longer stays
  on SimSun when the toolbar says 黑体.
- Font changes made through canonical operations explicitly mark the document
  dirty, so autosave and Ctrl+S see them.
- Verified against actual `simhei.ttf`: the body text changes from SimSun to
  SimHei, the font bar shows 黑体, autosave fires, and explicit save ends at
  已保存.

## 3.0.8 — 2026-11-29

- Treat any interaction inside the Word shell (font row, review controls,
  comments, status bar) as user activity, so font and comment edits reliably
  mark the document dirty and autosave.
- Validate the package before autosave too; when selective serialization omits
  a critical part, retry once with a full save instead of blocking the change.
- Reject empty serialization output instead of writing an empty document.
- Keep selected font faces outside the document-font set so a later font reload
  cannot revoke a face the user just selected.
- Retry an empty system-font catalog, match catalog aliases when checking
  installed families, and register the common 华文/仿宋/楷体/等线 aliases.
- Support half-point font sizes and expand the class-singleton deduplication to
  Folio, docx-core, React and Yjs.
- The visible font catalog and on-demand 黑体 loading now use the real installed
  font bytes and aliases.

## 3.0.7 — 2026-11-29

- Populated the font picker from the complete system font catalog instead of
  only a fixed short list.
- Load a selected system font's real bytes on demand and register it with the
  browser, then relayout the document. A selected 黑体 now renders with
  `simhei.ttf` rather than a fallback face.
- Registered Chinese/English aliases (`黑体`/`SimHei`, `宋体`/`SimSun`,
  `微软雅黑`/`Microsoft YaHei`, `等线`/`DengXian`, and the other common
  families) so the engine's CSS fallback stack finds the loaded face.
- Verified the system catalog contains 298 installed families on this machine.

## 3.0.6 — 2026-11-29

- Fixed Ctrl+S reporting a failure after a successful save: explicit saves use
  the full package, serialization calls are ordered, and Folio's selective-save
  fidelity fallback is shown as a normal notice instead of an error.
- Fixed the font bar staying stale when the selected run inherits its font from
  a paragraph style: selection formatting now resolves style fallbacks and
  clears when the selection carries no font information.
- Font family and size apply on every change, including choosing the value
  already shown; removed a false "could not apply" error after a successful
  size change.
- Verified selection changes, family and size application, and Ctrl+S against
  a real ProseMirror backing editor.

## 3.0.5 — 2026-11-29

- Fixed cut, copy and paste failing with `Input insertFromPaste is
  unavailable in this session.` The bundle carried two ProseMirror model
  versions; parsing a clipboard slice threw before the editor could handle the
  paste, so the native paste fell through to the canonical session and was
  refused.
- Pinned every ProseMirror package and added Vite resolve deduplication, so one
  model class is shared by the editor, tables, clipboard parsing and drops.
- Verified cut/paste, rich HTML paste (bold preserved), bold shortcut,
  Enter/Backspace and undo/redo without session-input refusals.

## 3.0.4 — 2026-11-29

- Restored the standard blinking input caret.
- Added high-contrast SVG mouse pointers for the document page and text:
  a black arrow/beam with a white outline on document and warm paper, and a
  white arrow/beam with a black outline on dark paper.
- The pointer no longer blends into the white sheet or changes appearance
  between the page background and text.

## 3.0.3 — 2026-11-29

- Disabled the blinking animation on Folio’s custom caret so it stays solid
  while the editor is focused.
- Kept the caret hidden when the editor loses focus.
- Set the caret color from the paper foreground so it stays visible on
  document, warm and dark paper.

## 3.0.2 — 2026-11-29

- Closed the document outline by default and added an outline toggle to the
  compact font row and the status bar.
- Styled the outline panel and its heading-depth selector from the application
  palette, removing the white panel/control in dark mode.
- Removed Folio's transient right-side page-of-total overlay, which appeared
  as a white box while scrolling; the status bar already shows the page.

## 3.0.1 — 2026-11-29

- Fixed table column and row insertion failing with
  `Unclassified native text is unavailable in this session.` Table commands
  now go through Folio document operations instead of raw host transactions.
- Added Chinese/English interface switch, persisted in settings.
- Added language and settings buttons to the compact font row.
- Localized remaining English hover titles and aria labels for Add comment and
  table row/column actions.
- Kept the status-bar zoom controls visible in both languages.
- Updated Folio to 0.42.6 / 0.87.0.

## 3.0.0 — 2026-11-29

- Replaced the dual-editor review overlay with a single Folio editing surface.
  Comments, replies, tracked changes, markup views and the right-side column
  now operate on the same document and selection.
- Rebuilt the chrome around Folio: custom status bar, page/zoom tracking,
  compact font row for narrow windows, responsive ribbon and Word-like light
  and dark tokens.
- Removed `@docx-editor.dev` runtime dependencies and the mode-switch state.
- The default font mode now uses local fonts directly. Optional system-font
  bytes are registered as in-memory `FontFace` objects because Orca plugin
  frames block blob: font sources.
- Updated settings: initial zoom defaults to 100%; obsolete menu/ruler
  toggles were removed in favor of the Folio toolbar.
- Updated the release package, documentation and third-party notices for
  Folio-only distribution.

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
