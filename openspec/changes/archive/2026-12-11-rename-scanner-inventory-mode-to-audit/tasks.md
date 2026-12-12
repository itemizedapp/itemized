# Tasks

## 1. Frontend UI & Tests

- [x] 1.1 Update the fifth `MODES` entry label in `web/src/components/ScannerDrawer.tsx` from `"Inventory"` to `"Audit"` (preserving `id: "inventory"` and `itemized.scanMode` `localStorage` compatibility), update `web/src/components/Scanner.test.tsx` assertions to target the `"Audit"` mode button, and verify with `npm --prefix web test -- Scanner.test.tsx`.

## 2. Documentation & In-App Help

- [x] 2.1 Update `docs/use/barcode-scanning.md` and `docs/use/locations-and-categories.md` to refer to the **Audit** scanner mode consistently, run `make docs-build` to regenerate `web/src/generated/help/index.ts` and `README.md`, and verify docs checks pass.

## 3. Verification & Changelog

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, and `make check`, confirming all backend, frontend, API doc contract, and documentation checks pass with zero errors.
- [x] 3.2 Add a changelog fragment at `changelog.d/Changed/rename-scanner-inventory-mode-to-audit.md` following `.agents/rules/changelog.md` and verify with `make release-check`.
