# Tasks

## 1. Frontend Scan Destination Order & Tests

- [x] 1.1 In `web/src/components/ScannerDrawer.tsx` (lines 1532–1565), swap the two `<button role="radio">` elements inside the `Purchase destination` radiogroup so **`Put Away Immediately`** (`purchaseDestination === "immediate"`) renders first (left) and **`Add to Cart`** (`purchaseDestination === "cart"`) renders second (right), keeping all attributes, handlers, and styles unchanged; verify `npm --prefix web run typecheck` (or `npx --prefix web tsc --noEmit`) passes.
- [x] 1.2 In `web/src/components/Scanner.test.tsx` (Purchase destination tests around lines 3342–3396), add assertions verifying that `within(destGroup).getAllByRole("radio")` returns `["Put Away Immediately", "Add to Cart"]` in left-to-right order while preserving existing default-selection assertions for both `defaultPurchaseDestination="cart"` and omitted default; verify with `npm --prefix web test -- --run Scanner.test.tsx`.

## 2. Documentation

- [x] 2.1 Update `docs/use/barcode-scanning.md` (line 35) so the Purchase mode description reads `**Put Away Immediately** / **Add to Cart** switches between immediate stock and cart staging (enriching **Needs details** cart matches)`; verify the updated wording matches the UI labels and order.

## 3. Verification and Changelog

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `npm --prefix web test -- --run`, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `itemized` binary), confirming all checks and builds pass cleanly.
- [x] 3.2 Add a changelog fragment at `changelog.d/Changed/reorder-scan-purchase-destination-toggle.md` following `.agents/rules/changelog.md` and verify it passes `make release-check`.
