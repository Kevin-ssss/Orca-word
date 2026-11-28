# Third-party notices

Orca Word is distributed under the Apache License 2.0. Its runtime bundle
contains modified, minified and tree-shaken copies of the following
open-source packages. Their licenses are reproduced in the `licenses/`
directory and linked below.

## Runtime packages

| Package | Version | License | Source |
|---|---|---|---|
| `@docx-editor.dev/core` | 2.21.0 | Apache-2.0 | https://github.com/eigenpal/docx-editor |
| `@docx-editor.dev/react` | 2.21.0 | Apache-2.0 | https://github.com/eigenpal/docx-editor |
| `@docx-editor.dev/i18n` | 2.21.0 | Apache-2.0 | https://github.com/eigenpal/docx-editor |
| `react` | 19.3.0 | MIT | https://github.com/facebook/react |
| `react-dom` | 19.3.0 | MIT | https://github.com/facebook/react |
| `fflate` | 0.8.x | MIT | https://github.com/101arrowz/fflate |
| `harfbuzzjs` | 1.6.1 | MIT | https://github.com/harfbuzz/harfbuzzjs |

The editor bundle also contains code from other open-source projects that the
editor packages inline. The authoritative list for those packages is shipped
inside the `@docx-editor.dev/core` package as `THIRD_PARTY_NOTICES.md`.

## License files

- `LICENSE`: Apache License 2.0 for Orca Word.
- `licenses/HarfBuzz-COPYING.txt`: HarfBuzz MIT license.
- `licenses/React-LICENSE.txt`: React MIT license.
- `licenses/fflate-LICENSE.txt`: fflate MIT license.

Build tools such as Vite, TypeScript and the React type definitions are used
only during development and are not part of the installed plugin tree.
