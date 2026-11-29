# Folio review spike

This branch is an isolated feasibility spike for replacing the editor's review
layer with [Folio](https://github.com/stella/folio), an Apache-2.0 fork of the
same upstream editor. It does not change the published plugin and it is not a
release branch.

## Run

```bash
pnpm install
pnpm exec vite --config vite.config.spike.ts
```

Open `http://127.0.0.1:5181/`.

## Verified in the browser

- The sample DOCX renders with paginated pages and images.
- The toolbar exposes `Tracking: On/Off`, the markup display selector and a
  Comments button.
- Adding a comment opens the right-side comments column with the author and
  timestamp.
- Suggested edits are painted inline with the author attribution.
- Saving produces standard OOXML: `word/comments.xml`,
  `word/commentsExtended.xml`, comment range/reference markers and `w:ins`
  revisions. This is directly readable by an Agent.
- The production build is about 11 MB with 300 files, within Orca's plugin
  limits.

## License

Folio is Apache-2.0. Its upstream notice is preserved in
`spike/FOLIO-NOTICE.md`. The published plugin remains on the current Apache-2.0
core and does not use EigenPal Pro or any Pro implementation.

## Not done yet

- Orca document-session wiring, autosave and flush handling.
- Orca theme tokens, system fonts and IME focus bridge.
- Comments sidebar toggle integration with the Orca shell.
- Deciding between a full editor migration and a review-mode overlay that keeps
  the current editor for normal writing.
- A migration regression suite against the current sample and styles.
