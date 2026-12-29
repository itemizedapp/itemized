# Tasks

## 1. Fix Bulk Consume All Modal Dismissal

- [x] 1.1 In `web/src/pages/ProductsPage.tsx`, add `setBulkConfirm(null);` to `executeBulkConsumeAll`'s `finally` block (around line 765) and remove the stray `setBulkConfirm(null);` from `handleBulkRemoveFromList`'s `finally` block (around line 955), matching `executeBulkDelete`; verify with `git diff web/src/pages/ProductsPage.tsx`.

## 2. Regression Tests

- [x] 2.1 In `web/src/pages/ProductsPage.test.tsx`, assert `expect(screen.queryByRole("dialog", { name: "Consume All Items" })).not.toBeInTheDocument()` after confirming in the desktop single-product, mobile multi-product, partial-failure, and location-scoped Consume All tests.
- [x] 2.2 Run the web test suite (`cd web && npm test`) and confirm all tests pass.

## 3. Verification & Build

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build`, `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized` without regenerating screenshots), and confirm all checks succeed.

## 4. Changelog

- [x] 4.1 Add a user-facing changelog fragment at `changelog.d/Fixed/fix-bulk-consume-all-modal-close.md` following `.agents/rules/changelog.md` and run `make release-check` to confirm fragment formatting passes.
