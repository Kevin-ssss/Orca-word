# Orca Word

English | [简体中文](README.md)

[![CI](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml/badge.svg)](https://github.com/Kevin-ssss/Orca-word/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

A native Word document editor plugin for Orca. Open, edit and save `.docx`,
`.docm` and `.dotx` files in an Orca editor tab. Legacy `.doc` files and PDF
export use a locally installed LibreOffice installation. File I/O goes through
Orca's document session; the plugin does not start a local HTTP server.

**Version 2.1.0. Windows is the stable platform; macOS/Linux are experimental.**

## Install

### Install a release

1. Download `orca-word-2.1.0.zip` from [Releases](https://github.com/Kevin-ssss/Orca-word/releases).
2. Extract it to a normal folder. The folder must contain `orca-plugin.json`
   directly.
3. Open Orca → **Settings → Plugins** and enable **Plugin system**.
4. Choose **Install plugin → Local folder** and select the extracted folder.
5. Approve the capability request shown on first load.

Requirements:

- Orca 1.4.248 or newer.
- LibreOffice for `.doc` and PDF export. Orca Word checks the usual Windows,
  macOS and Linux locations and accepts a custom executable path in settings.
- Word-accurate system-font layout is currently implemented for Windows.
  macOS/Linux use embedded document fonts and estimated pagination.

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

- Edit and save `.docx`, `.docm` and `.dotx`; create blank documents.
- Word-style ribbon for fonts, paragraphs, tables and images.
- Light, dark and follow-Orca themes, with document, warm or dark paper.
- System-font bytes with an IndexedDB cache for Word-like layout on Windows.
- Autosave through Orca's document session; `Ctrl+S` is owned by Orca.
- External-change detection, conflict handling and export-a-copy.
- PDF export through LibreOffice.
- Legacy `.doc` open/save-through conversion through LibreOffice.
- Chinese IME composition inside Orca's isolated frame.
- **Review mode**: the toolbar **Review** action opens the Folio editor with
  tracked changes, markup views, comments, replies and the right-side comments
  column; saving writes the document back to the current editor.
- Comments and revisions are saved as standard OOXML (`comments.xml`, `w:ins`,
  `w:del`) and are directly readable by an Agent.
- Chinese UI; bilingual project documentation.

Review mode loads [Folio](https://github.com/stella/folio), an Apache-2.0
editor. Normal writing stays on the existing engine and system-font layout; the
two editors exchange only standard DOCX bytes.

## Usage

| Action | How |
|---|---|
| Open | Click a `.docx`, `.docm`, `.dotx` or `.doc` in the Orca file tree |
| New document | Tab **+** → **Word document**, or the matching command |
| Save | `Ctrl+S`; Orca writes the file |
| Export a copy | The action in a conflict or error banner |
| Export PDF | **Export PDF** in the status bar |
| Find | `Ctrl+F` |
| Close | Close the Orca tab; Orca prompts for unsaved changes |

`Ctrl+S` is captured by Orca. The frame flushes the latest bytes through
`orca.on('editor.flush')`; there is no second save path in the toolbar.

## Platform support

| Platform | Status | Notes |
|---|---|---|
| Windows 10/11 | Stable | System fonts, LibreOffice, PDF and `.doc` |
| macOS | Experimental | Editing and LibreOffice conversion; system-font layout not implemented |
| Linux | Experimental | Editing and LibreOffice conversion; system-font layout not implemented |

## Architecture

```mermaid
flowchart LR
  A[Orca file tree] --> B[Word editor frame]
  B --> C[orca.document.session]
  C --> D[Orca disk write / change detection]
  B --> E[Toolbar / status bar / theme]
  B -->|chunked plugin requests| F[Plugin worker]
  F --> G[fonts.mjs]
  F --> H[convert.mjs / LibreOffice]
```

- The editing engine runs in the frame and serializes the complete DOCX package
  after the user stops typing.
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
pnpm run archive     # release/orca-word-2.1.0.zip
```

CI runs typecheck, build, pack and archive on Linux. `types/` is a checked-in
snapshot of the Orca plugin API, so CI does not require the desktop app.

## Known limitations

- `.doc` depends on LibreOffice; complex layout may differ after conversion.
- macOS/Linux system-font layout is not implemented yet.
- The isolated frame requires the documented hidden IME focus handoff.
- Complex OOXML features such as some text boxes, SmartArt and field code may
  be simplified; keep a copy before saving critical documents.
- Review mode uses Folio's independent layout; fonts and pagination may differ
  slightly from the normal editor. It is intended for comments and revisions.
- No LibreOffice means `.doc` and PDF export are unavailable; `.docx` editing is
  unaffected.

## License

Apache License 2.0. See [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
and `licenses/`.

Report security issues privately through GitHub Security Advisories. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
