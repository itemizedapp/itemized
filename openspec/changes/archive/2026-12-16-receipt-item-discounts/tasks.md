# Tasks

## 1. Backend Receipt Discount Extraction and Folding

- [x] 1.1 Update `internal/llm/receipt.go` to add `DiscountCents *int64` (`json:"discount_cents,omitempty"`) to `ReceiptLineMatch` and `rawReceiptLine`, update `buildReceiptPrompt` with item-level discount/rebate instructions and an explicit Costco `<promo> /<sku> <amount>-` example (while ignoring basket-level discounts), implement the Costco `/<sku>` fallback folding helper before negative-price stripping (preventing double-subtraction), and deterministically compute net `total_price_cents` and `item_price_cents` (clamped at zero and preserving `item_price_cents: null` when no printed quantity or item price exists); verify with `go build ./internal/llm/...`.
- [x] 1.2 Add unit tests in `internal/llm/llm_test.go` and `internal/api/receipt_test.go` covering prompt instructions, Costco `discount_cents` extraction, stray Costco `/<sku>` fallback (`-500`, `+500`, and no double-subtraction when `discount_cents` is already present), multi-quantity discount recalculation, zero-floor clamping, and preservation of existing negative-price clearing on non-rebate lines; verify with `go test ./internal/llm/... ./internal/api/...`.

## 2. Frontend Types, Review UI Indicator, and Tests

- [x] 2.1 Add optional `discount_cents?: number | null` to `ReceiptMatchLine` in `web/src/api.ts`, and update `web/src/components/shopping/ReceiptMatchModal.tsx` to display `Includes -<formatted amount> discount` on matched cart rows and `(-<formatted amount> discount)` on unmatched receipt lines when `discount_cents > 0` (formatted via `formatMinorUnits`); verify TypeScript compilation via `cd web && npx tsc --noEmit`.
- [x] 2.2 Add Vitest coverage in `web/src/components/shopping/ReceiptMatchModal.test.tsx` for matched and unmatched discounted receipt lines (verifying net price pre-fill, **Total** mode default when quantity is null, **Each** mode with quantity, and discount indicator text); verify with `cd web && npx vitest run src/components/shopping/ReceiptMatchModal.test.tsx`.

## 3. Documentation

- [x] 3.1 Update `docs/api.md` (document optional `discount_cents` on `POST /api/shopping/cart/match-receipt` lines and net pricing) and `docs/use/shopping-mode.md` (note automatic item-level rebate/discount folding and discount callout in **Match Receipt**); verify with `rg -n "discount_cents|discount" docs/api.md docs/use/shopping-mode.md`.

## 4. Verification and Changelog

- [x] 4.1 Run full verification checks: `cd web && npm test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and `./itemized`), confirming zero failures or diagnostics.
- [x] 4.2 Add a changelog fragment at `changelog.d/Fixed/receipt-item-discounts.md` following `.agents/rules/changelog.md` and verify formatting with `make release-check`.

## Workflow follow-up

- Archive the change (`openspec-archive-change`) once implementation, verification checks, docs build, and changelog validation are complete.
