# Tasks

## 1. Update Label Printing Screenshot Capture

- [x] 1.1 Update `web/scripts/docs/screenshots.ts` to pass a `setup` callback when capturing `settings-printers.png` on `/settings?tab=printing` that waits for the Label Designer live preview `<img>` (`img[alt*="label preview"]`) to be visible and loaded (`complete && naturalWidth > 0`) and scrolls the **Label Designer** `<section>` to the top of the scrollable Settings content pane (preserving ~24px top breathing margin), then run `make docs-screenshots` and visually inspect `docs/assets/settings-printers.png` to confirm the Label Designer heading, rendered live preview, and 3×3 layout grid are cleanly framed.
- [x] 1.2 Update the `settings-printers.png` alt text in `docs/configure/label-printing.md` and `web/scripts/docs/readme.ts` if needed to accurately describe the Label Designer view, run `make docs-build` to regenerate `README.md` and `web/src/generated/help/`, and verify `make docs-check` passes with zero errors.
- [x] 1.3 Update the live preview sample `ProductName` in `internal/api/workflows.go` from `"Organic Whole Milk"` to `"Milk, Whole"`, re-run `make docs-screenshots` and `make docs-build`, and visually inspect `docs/assets/settings-printers.png` to confirm the live preview renders `"Milk, Whole"`.

## 2. Verification

- [x] 2.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files, plus `cd web && npm test` and `make docs-check`, verifying all checks pass with zero errors.
