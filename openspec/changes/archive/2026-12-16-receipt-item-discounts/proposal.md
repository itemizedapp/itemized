# Proposal

## Why

Grocery receipts frequently list item-level rebates, coupons, and instant savings on a separate line below the purchased item—most visibly Costco's `<promo_code> /<item_number> <amount>-` format (for example, `1726089 KS HOUSE 17.99` followed by `0000406416 /1726089 5.00-`). Currently, `buildReceiptPrompt` in `internal/llm/receipt.go` requires non-negative prices without explaining discounts or rebates, and `ParseReceipt` strips negative prices to `null`, leaving rebate lines as unmatched noise while the purchased item retains its full pre-discount price.

## What Changes

- Extend receipt line extraction (`internal/llm/receipt.go`) with an optional `discount_cents` field on `ReceiptLineMatch` (positive minor units when present, omitted/null otherwise) and update `buildReceiptPrompt` to instruct the vision model to extract pre-discount printed prices plus item-level `discount_cents`, omit item-level rebate/coupon lines from `lines` (with Costco's `0000406416 /1726089 5.00-` format as an explicit example), and ignore basket-level discounts.
- Add deterministic Go post-processing in `ParseReceipt`:
  - Before negative-price sanitization, detect and fold any stray Costco-style `<promo> /<sku>` rebate lines emitted separately by the LLM into the nearest preceding line containing `<sku>` (without double-subtracting if that parent line already carries `discount_cents > 0`), and drop the stray rebate line.
  - Deterministically subtract `discount_cents` from each line's gross total (clamping net price at `0` and `discount_cents` to at most the gross price), recomputing `item_price_cents` when a printed `quantity > 0` or explicit `item_price_cents` is present while preserving `item_price_cents: null` for quantity-absent single-price lines.
  - Preserve existing validation (clearing invalid store/cart IDs, clearing negative prices on normal lines, validating `YYYY-MM-DD` dates, and computing `unmatched_line_indices` after stray rebate lines are removed).
- Add optional `discount_cents?: number | null` to `ReceiptMatchLine` in `web/src/api.ts`, and update `web/src/components/shopping/ReceiptMatchModal.tsx` to display `Includes -<formatted amount> discount` (e.g. `Includes -$5.00 discount`) on matched rows and `(-<formatted amount> discount)` on unmatched receipt lines when `discount_cents > 0`, while keeping pre-filled price inputs set to the net price.
- Add Go and Vitest unit tests, update `docs/api.md` and `docs/use/shopping-mode.md`, rebuild generated docs and binary, and add a `changelog.d/Fixed/receipt-item-discounts.md` fragment.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `receipt-price-scanning`: Fold item-level receipt discounts/rebates (including Costco `/<sku>` instant savings) deterministically into net line prices via `discount_cents`, and display an `Includes -<formatted amount> discount` indicator in `ReceiptMatchModal`.

## Impact

- **Backend Go & LLM**: `internal/llm/receipt.go`, `internal/llm/llm_test.go`, `internal/api/receipt_test.go`.
- **Frontend UI & Tests**: `web/src/api.ts`, `web/src/components/shopping/ReceiptMatchModal.tsx`, `web/src/components/shopping/ReceiptMatchModal.test.tsx`.
- **Documentation & Changelog**: `docs/api.md`, `docs/use/shopping-mode.md`, `changelog.d/Fixed/receipt-item-discounts.md`.
- **Compatibility**: Additive, backwards-compatible API change (`discount_cents` is optional/omitted when absent; net prices remain in `total_price_cents` / `item_price_cents`); no SQLite migration required.
