# Third-party notices

Orca Word is distributed under the Apache License 2.0. Its runtime bundle
contains modified, minified and tree-shaken copies of the following
open-source packages. Their licenses are reproduced in the `licenses/`
directory and linked below.

## Runtime packages

| Package | Version | License | Source |
|---|---|---|---|
| `@stll/folio-react` | 0.42.5 | Apache-2.0 | https://github.com/stella/folio |
| `@stll/folio-core` | 0.86.4 | Apache-2.0 | https://github.com/stella/folio |
| `@stll/folio-fonts` | 0.1.0 | OFL-1.1 AND Apache-2.0 | https://github.com/stella/folio |
| `react` | 19.3.0 | MIT | https://github.com/facebook/react |
| `react-dom` | 19.3.0 | MIT | https://github.com/facebook/react |
| `fflate` | 0.8.x | MIT | https://github.com/101arrowz/fflate |
| `harfbuzzjs` | 1.6.1 | MIT | https://github.com/harfbuzz/harfbuzzjs |
| ProseMirror packages | 1.25–1.44 | MIT | https://github.com/ProseMirror |
| `yjs` / `y-protocols` | 13.6 / 1.0 | MIT | https://github.com/yjs/yjs |
| `use-intl` | 4.15 | MIT | https://github.com/amannn/next-intl |
| `@base-ui/react` | 1.9 | MIT | https://github.com/mui/base-ui |
| `lucide-react` | 1.73 | ISC | https://github.com/lucide-icons/lucide |

The editor is Folio. It began as a private fork of EigenPal's docx-editor;
its `NOTICE.md` preserves the upstream MIT license. Folio and its engine are
distributed under Apache-2.0. The bundled Folio font assets are under
OFL-1.1 and Apache-2.0; family-level notices are in
`licenses/Folio-Fonts-NOTICE.md` and `licenses/folio-fonts/`.

The editor bundle also contains code from other open-source projects that the
editor packages inline. The authoritative list for those packages is shipped
inside the Folio packages as their own license and notice files.

## License files

- `LICENSE`: Apache License 2.0 for Orca Word.
- `licenses/Folio-LICENSE.txt`: Folio Apache-2.0 license.
- `licenses/Folio-Core-LICENSE.txt`: Folio engine Apache-2.0 license.
- `licenses/Folio-NOTICE.md`: Folio upstream notice and MIT text.
- `licenses/Folio-Fonts-LICENSE.txt`: Folio fonts Apache-2.0 code license.
- `licenses/Folio-Fonts-NOTICE.md`: font family attributions and OFL notices.
- `licenses/folio-fonts/`: full OFL texts for the bundled font families.
- `licenses/HarfBuzz-COPYING.txt`: HarfBuzz MIT license.
- `licenses/React-LICENSE.txt`: React MIT license.
- `licenses/fflate-LICENSE.txt`: fflate MIT license.

Build tools such as Vite, TypeScript and the React type definitions are used
only during development and are not part of the installed plugin tree.
