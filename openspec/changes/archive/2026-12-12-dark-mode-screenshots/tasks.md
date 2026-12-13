# Tasks

## 1. Dual light/dark screenshot capture

- [x] 1.1 Update `web/scripts/docs/screenshots.ts` to initialize desktop and mobile browser contexts with `colorScheme: "light"`, capture both `<name>.png` (light) and `<name>-dark.png` (dark) inside `snap()` and the mobile PWA capture by toggling `page.emulateMedia({ colorScheme })` and waiting for `document.documentElement.classList.contains("dark")` to reflect each theme, and verify `npx tsc --noEmit` in `web/` passes cleanly.

## 2. OpenSpec apply workflow configuration

- [x] 2.1 Update `openspec/config.yaml` (`rules.tasks` and `operations.apply.guidance`) to require `make docs-screenshots && make docs-build` after `make build` on every OpenSpec apply (preserving existing Go test, vet, `gopls check`, build, and changelog rules), and verify YAML syntax and `openspec status --change "dark-mode-screenshots" --json`.

## 3. Regenerate assets and verify

- [x] 3.1 Run `make build`, `make docs-screenshots`, and `make docs-build`, and verify all 15 light PNGs (`docs/assets/<name>.png`) and 15 dark PNGs (`docs/assets/<name>-dark.png`) are written to `docs/assets/` and packaged in `dist/docs/assets/` while `web/public/help-assets/` remains light-only.
- [x] 3.2 Run `make docs-check`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make build`, confirming all checks pass with zero errors. (Internal docs tooling and OpenSpec config only; no `changelog.d` fragment is required.)
