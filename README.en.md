# Orca Word

English | [简体中文](README.md)

[![CI](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml/badge.svg)](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

A native Word document editor plugin for Orca. Open, edit, comment and review
`.docx`, `.docm` and `.dotx` files in an Orca editor tab. One Folio surface
owns the body, comments, tracked changes and the right-side comment column.
Legacy `.doc` files and PDF export use a locally installed LibreOffice. File
I/O goes through Orca's document session; the plugin does not start a local
HTTP server.

**Version 3.2.0. Windows is the stable platform; macOS/Linux are experimental.**

## Install

### Install a release

1. Download `orca-word-3.2.0.zip` from [Releases](https://github.com/Kevin-ssss/Orca-word/releases).
2. Extract it to a normal folder. The folder must contain `orca-plugin.json`
   directly.
3. Open Orca → **Settings → Plugins** and enable **Plugin system**.
4. Choose **Install plugin → Local folder** and select the extracted folder.
5. Approve the capability request shown on first load.

Requirements:

- Orca 1.4.248 or newer.
- LibreOffice for `.doc` and PDF export. Orca Word checks the usual Windows,
  macOS and Linux locations and accepts a custom executable path in settings.
- System-font discovery is implemented for Windows. macOS/Linux use locally
  available and bundled fonts and are experimental.

### Build from source

```bash
pnpm install
orca plugin types .
pnpm build
pnpm run pack
```

Select `dist-plugin/` in Orca. For development, `orca plugin dev load .` loads
the repository and hot-reloads after `pnpm build`.

Do not install the repository root: `node_modules` exceeds Orca's 50 MB plugin
limit and symbolic links are rejected. `dist-plugin/` is the clean export.

## Features

- One Folio editing surface for fonts, paragraphs, tables, images, find and
  zoom.
- Track changes, markup views and the comments column live in the same ribbon
  and document, not in a separate review mode.
- Select text and add a comment; reply and resolve from the right-side column.
- Standard OOXML output: `comments.xml`, `commentsExtended.xml`, `w:ins` and
  `w:del`.
- Author name for comments and revisions is configurable.
- Light, dark and follow-Orca themes, with document, warm or dark paper.
- A persistent font row above the ribbon keeps family, size, outline, language
  and settings visible at every window width.
- Status bar with page, save state, font state, zoom stepper and PDF export.
- Per-shortcut priority for bold, italic, underline, find, print and alignment:
  document or Orca.
- Local fonts are always fetched in chunks, cached in IndexedDB and registered
  as in-memory `FontFace` objects; no blob: font source is used.
- Autosave through Orca's document session; `Ctrl+S` is owned by Orca.
- External-change detection, conflict handling and export-a-copy.
- PDF export and legacy `.doc` conversion through LibreOffice.
- Chinese IME composition inside Orca's isolated frame.
- Chinese UI; bilingual project documentation.

## Usage

| Action | How |
|---|---|
| Open | Click a `.docx`, `.docm`, `.dotx` or `.doc` in the Orca file tree |
| New document | Tab **+** → **Word document**, or the matching command |
| Save | `Ctrl+S`; Orca writes the file |
| Add a comment | Select text, then use the floating comment button |
| Track changes | **Track Changes** in the toolbar; the markup selector controls the view |
| Find | `Ctrl+F` |
| Export PDF | **Export PDF** in the status bar |
| Close | Close the Orca tab; Orca prompts for unsaved changes |

`Ctrl+S` is captured by Orca. The frame flushes the latest bytes through
`orca.on('editor.flush')`; there is no second save path in the toolbar.

## Platform support

| Platform | Status | Notes |
|---|---|---|
| Windows 10/11 | Stable | System fonts, LibreOffice, PDF and `.doc` |
| macOS | Experimental | Editing and LibreOffice conversion; system-font discovery not implemented |
| Linux | Experimental | Editing and LibreOffice conversion; system-font discovery not implemented |

## Architecture

```mermaid
flowchart LR
  A[Orca file tree] --> B[Word editor frame]
  B --> C[orca.document.session]
  C --> D[Orca disk write / change detection]
  B --> E[Folio editing, comments, revisions]
  B -->|chunked plugin requests| F[Plugin worker]
  F --> G[fonts.mjs]
  F --> H[convert.mjs / LibreOffice]
```

- The editor engine runs in the frame and serializes the complete DOCX package
  after the user stops typing.
- There is one document model and one surface for typing, comments and tracked
  changes.
- A trusted worker reads system fonts in chunks and runs serialized LibreOffice
  conversions in private temporary profiles.
- The plugin checks critical OOXML parts before handing bytes back to Orca and
  blocks a save that would drop them.
- The isolated webview needs a native editable focus handoff before the IME can
  start composition; the plugin uses a hidden native editable for that handoff.

## Development

```bash
pnpm install
orca plugin types .  # refresh Orca SDK types; types/ is checked in
pnpm build
pnpm typecheck
pnpm smoke           # Windows + LibreOffice worker smoke test
orca plugin test .   # document-session integration test
pnpm run pack
pnpm run archive     # release/orca-word-3.2.0.zip
```

CI runs typecheck, build, pack and archive on Linux. `types/` is a checked-in
snapshot of the Orca plugin API, so CI does not require the desktop app.

## Known limitations

- `.doc` depends on LibreOffice; complex layout may differ after conversion.
- `.docm` macros survive only if the saved package still contains
  `vbaProject.bin`; saving is blocked when that part would be lost. `.dotx` keeps
  the template package; keep a copy for the first save.
- macOS/Linux system-font discovery is not implemented yet.
- The isolated frame requires the documented hidden IME focus handoff.
- System-font byte loading can take several seconds for large CJK families on
  first use; later loads come from the IndexedDB cache.
- Complex OOXML features such as some text boxes, SmartArt and field code may
  be simplified; keep a copy before saving critical documents.
- Narrow windows move secondary formatting and revision actions into the
  toolbar's **More formatting** menu; font family and size stay in the quick
  font row.
- No LibreOffice means `.doc` and PDF export are unavailable; `.docx` editing
  is unaffected.

## License

Apache License 2.0. See [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
and `licenses/`.

Report security issues privately through GitHub Security Advisories. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
