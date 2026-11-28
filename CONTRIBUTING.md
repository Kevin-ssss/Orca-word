# Contributing

## Development setup

Requirements:

- Node.js 20.19 or newer
- pnpm 12
- Orca desktop 1.4.248 or newer for the runtime integration test

```bash
pnpm install
orca plugin types .   # refresh .orca/types when the Orca SDK changes
pnpm build
pnpm typecheck
pnpm pack
```

The repository includes a checked-in `types/` snapshot of the Orca plugin API,
so `pnpm build` and `pnpm typecheck` work in a fresh clone. When the Orca SDK
changes, refresh `.orca/types` and copy the updated declarations into `types/`.

## Checks

```bash
pnpm build
pnpm run pack
pnpm run archive
```

On Windows with LibreOffice and the system fonts installed, the full worker
smoke test is available:

```bash
pnpm smoke
```

The document-session integration test requires Orca:

```bash
pnpm test
```

## Pull requests

- Keep source, generated `web/` assets and `orca-plugin.json` in sync when the
  manifest or runtime behavior changes.
- Do not commit `node_modules/`, `dist-plugin/`, `.orca/` or `release/`.
- Add a changelog entry for user-visible behavior changes.
- Keep comments and UI text concise; preserve the existing Word visual
  language and the documented platform limits.
