# Tasks

## 1. Fix Mobile & Desktop Horizontal Overflow in Label Printing Settings

- [x] 1.1 Update `web/src/components/settings/LabelPrintingPanel.tsx` to constrain all remaining unconstrained controls: add `w-full max-w-full min-w-0` to `Printer name` `<input>`, `Printer driver` `<select>`, and endpoint `<input>`; add `flex-wrap max-w-full` to the dimension/unit and DPI/media flex rows; add `min-w-0` and `break-all` to printer list metadata/endpoints; and add `min-w-0 overflow-hidden` (with `max-w-full break-words` badges) to 3×3 grid cell buttons.
- [x] 1.2 Update the Selected Cell Elements container in `web/src/components/settings/LabelPrintingPanel.tsx` to use `@container` (`@[680px]:hidden` for stacked multi-line element cards, `hidden @[680px]:block` for the compact 6-column table with tightened `w-24` prefix input and compact selects so all 6 columns including `Actions` fit without horizontal scrolling). Update `web/src/pages/SettingsPage.test.tsx` to verify `Printer driver` dropdown constraints, `@container` / `@[680px]` element card/table switching, and absence of `overflow-x-auto` (`npm --prefix web test -- src/pages/SettingsPage.test.tsx`).

## 2. Verification

- [x] 2.1 Run full Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on Go files, resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero failures or diagnostics.
- [x] 2.2 Run full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and verify zero test or build failures.
