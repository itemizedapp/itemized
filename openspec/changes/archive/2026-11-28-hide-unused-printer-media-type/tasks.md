# Tasks

## 1. Driver-Aware Media Type UI in Label Printing Settings

- [x] 1.1 In `web/src/components/settings/LabelPrintingPanel.tsx`, add `supportsMediaType` to `DRIVER_OPTIONS` (`true` for `brother_ql_tcp` and `tspl_tcp`; `false` for `ipp_pdf`, `raw_tcp_zpl`, `ipp_zpl`, and `browser_pdf`) and a `driverSupportsMediaType(driver)` helper; conditionally render the `Media type` `<select>` in the add/edit printer form and the `Die-Cut` / `Continuous` metadata segment in the configured printers list only when `driverSupportsMediaType(...)` is `true`, send `media_type: supportsMediaType ? pMediaType : "die_cut"` on form submit, and match presets by dimensions alone in `startEditPrinter` when `!driverSupportsMediaType(pr.driver)`. Verify `cd web && npm run build` passes with zero TypeScript errors.
- [x] 1.2 In `web/src/pages/SettingsPage.test.tsx`, add/update tests verifying that the `Media type` selector is rendered for `brother_ql_tcp` and `tspl_tcp`, omitted for `raw_tcp_zpl`, `ipp_zpl`, `ipp_pdf`, and `browser_pdf`, that saving a non-media-type printer after selecting a continuous preset still submits `media_type: "die_cut"`, and that configured printer list items show `Die-Cut`/`Continuous` only for `brother_ql_tcp` and `tspl_tcp`. Verify `cd web && npm test` passes.
- [x] 1.3 Update `docs/configure/label-printing.md` to clarify that the **Die-Cut / Continuous** media type option applies to Brother QL and TSPL printers, and regenerate the bundled help index with `cd web && npm run docs:build`. Verify `cd web && npm run docs:check` passes.

## 2. Final Verification

- [x] 2.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (plus `cd web && npm test && npm run build`) and verify all checks pass with zero errors or diagnostics.
