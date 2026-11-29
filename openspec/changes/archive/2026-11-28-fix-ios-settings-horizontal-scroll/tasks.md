# Tasks

## 1. Prevent iOS WebKit Horizontal Scroll Overflow

- [x] 1.1 Add `max-width: 100%; overflow: hidden; text-overflow: ellipsis;` for `select` in `@layer base` of `web/src/index.css` and add `overflow-x-hidden` to `<main id="main-content">` in `web/src/components/Layout.tsx`, `md:overflow-x-hidden` to `contentRef` in `web/src/components/SectionNavLayout.tsx`, and `overflow-x-hidden` to both `<section>` cards in `web/src/components/settings/LabelPrintingPanel.tsx`. Update `web/src/components/Layout.test.tsx` to verify `<main id="main-content">` includes `overflow-x-hidden` (`npm --prefix web test -- src/components/Layout.test.tsx src/pages/SettingsPage.test.tsx`).

## 2. Verification

- [x] 2.1 Run full Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on Go files, resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero failures or diagnostics.
- [x] 2.2 Run full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and verify zero test or build failures.
