# Proposal

## Why

`web/scripts/docs/screenshots.ts` currently captures only light-mode screenshots into `docs/assets/*.png`, so downstream consumers (starting with `itemized-website` marketing pages) cannot display dark-mode UI screenshots matching a visitor's system theme. In addition, `openspec/config.yaml` does not currently instruct OpenSpec apply runs to regenerate screenshots and rebuild docs, allowing screenshots to drift behind UI changes.

## What Changes

- Update `web/scripts/docs/screenshots.ts` to capture both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) screenshots for every documented view (15 desktop and mobile views -> 30 PNGs total) by toggling Playwright `emulateMedia({ colorScheme: "light" | "dark" })` and waiting for the `.dark` root class to update.
- Regenerate `docs/assets/*.png` and `docs/assets/*-dark.png` and rebuild docs (`make docs-build`) so `dist/docs/assets/` (and release `itemized-docs.tar.gz`) includes both light and dark sets.
- Update `openspec/config.yaml` (`rules.tasks` and `operations.apply.guidance`) so every OpenSpec apply unconditionally runs `make docs-screenshots && make docs-build` alongside the existing Go checks and `make build`.

**Out of scope:** Updating static `/docs/` HTML rendering, `README.md`, or in-app `/help` to display dark screenshots (those continue referencing `<name>.png` for now; dark screenshot display starts on `itemized-website` marketing pages).

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `documentation`: Automated screenshot capture produces both light (`docs/assets/<name>.png`) and dark (`docs/assets/<name>-dark.png`) variants for every captured view, and `make docs-build` packages both sets into `dist/docs/assets/`.

## Impact

- `web/scripts/docs/screenshots.ts`
- `docs/assets/*.png` and `docs/assets/*-dark.png`
- `openspec/config.yaml`
- `openspec/specs/documentation/spec.md`
