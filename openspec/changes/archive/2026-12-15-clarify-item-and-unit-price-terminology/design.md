# Design

## Context

See `proposal.md` for motivation. Across Itemized today:
- `shopping_cart_items` stores the per-item shelf price in `unit_price_cents` (`internal/db/migrations/011_store_and_price_tracking.sql`), which `POST /api/shopping/cart/commit` copies straight into `items.price_cents`.
- `POST /api/shopping/cart/match-receipt` and `POST /api/shopping/cart/apply-receipt` (`internal/llm/receipt.go`, `internal/api/receipt.go`) use `unit_price_cents` alongside `total_price_cents` for per-item prices.
- `ShoppingCheaperStore.compared_by` (`internal/api/store_price.go`) emits `"unit_price"` vs `"package_price"`.
- Meanwhile, `domain.CalculateUnitPrice`, `PriceHistory` (`last_purchase`, `lowest_price`, `entries`), and `ShoppingCheaperStore.unit_price_cents` + `unit_price_unit` compute and expose normalized cost per canonical measurement unit (`oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, `ct`).
- On the frontend, `PurchaseItemForm.tsx` (shared by `ScannerDrawer.tsx`, `AddItemModal.tsx`, `CartReviewModal.tsx`) labels the `Each` field `Unit Price (<CURRENCY>, optional)`, while `ItemEditModal.tsx` labels it `Price (<CURRENCY>)`.
- Checked `integrations/` (Home Assistant integration) and confirmed zero price field references exist there.

## Goals / Non-Goals

**Goals:**
- Enforce a clean, unambiguous split across database, REST API, LLM extraction, TypeScript types, UI forms, and docs:
  - **Unit Price** (`unit_price_cents` + `unit_price_unit`, `compared_by: "unit_price"`): strictly normalized cost per measurement unit.
  - **Item Price** (`item_price_cents` on cart/receipt payloads, `items.price_cents` on physical items, `compared_by: "item_price"`): per-item (`Each`) shelf price.
  - **Total Price** (`total_price_cents` on receipt lines, `Total Price` in `Total` UI mode): multi-quantity line total.
- Rename `shopping_cart_items.unit_price_cents` -> `item_price_cents` via an automatic SQLite migration without data loss.
- Standardize all UI form labels, `aria-label` attributes, validation error strings, and docs.

**Non-Goals:**
- Renaming `items.price_cents` (already unambiguously one physical item's price).
- Changing price math, rounding, currency formatting, or `domain.CalculateUnitPrice` normalization.
- Implementing issue #59's price history chart or store comparison UI.

## Decisions

1. **Breaking SQLite & REST API rename (`unit_price_cents` -> `item_price_cents`, `"package_price"` -> `"item_price"`):**
   - **Migration (`internal/db/migrations/019_rename_item_price_cents.sql`):**
     ```sql
     ALTER TABLE shopping_cart_items RENAME COLUMN unit_price_cents TO item_price_cents;
     ```
     SQLite preserves the existing `CHECK (item_price_cents IS NULL OR item_price_cents >= 0)` constraint and all row values in place.
   - **Go backend (`internal/api/shopping.go`, `internal/api/receipt.go`, `internal/api/store_price.go`, `internal/llm/receipt.go`):**
     - Rename `ShoppingCartItem.UnitPriceCents` / `json:"unit_price_cents"` and `CartItem` request parsing (`"unit_price_cents"`) to `ItemPriceCents` / `"item_price_cents"`.
     - Rename `ReceiptApplyUpdate.UnitPriceCents` (`receipt.go`) and `ReceiptMatchLine.UnitPriceCents` / `rawReceiptLine.UnitPriceCents` / prompt JSON schema (`llm/receipt.go`) to `ItemPriceCents` / `"item_price_cents"`.
     - Update `compareShoppingPricePoints` in `internal/api/store_price.go` to return `"item_price"` instead of `"package_price"`.
   - *Rationale:* Making the breaking cleanup now eliminates permanent terminology drift before #59 and future price features build on it, with zero impact on `integrations/`.
   - *Alternative considered:* Dual-accepting `unit_price_cents` and `item_price_cents` as aliases. Rejected to avoid maintaining ambiguous legacy fields while user adoption is still early.

2. **Frontend API types, helper, and UI form standardization:**
   - `web/src/api.ts`: update `ShoppingCartItem`, `ReceiptMatchLine`, and `ReceiptApplyUpdate` to `item_price_cents`, and `ShoppingCheaperStore.compared_by` to `"unit_price" | "item_price"`.
   - `web/src/utils/currency.ts`: rename `computeUnitPriceMinorUnits` -> `computeItemPriceMinorUnits` (keeping `formatUnitPrice` strictly for normalized measurement unit prices).
   - `web/src/components/shopping/PurchaseItemForm.tsx`: rename props `unitPriceInput` / `onUnitPriceInputChange` -> `itemPriceInput` / `onItemPriceInputChange`, label `Each` mode `Item Price (${currencyCode}, optional)` (`aria-label="Item price"`), and keep `Total Price (${currencyCode}, optional)` (`aria-label="Total price"`).
   - `web/src/components/products/ItemEditModal.tsx`: label non-total mode `Item Price (${currencyCode})` (`aria-label="Edit item price"`), keep `Total Price (${currencyCode})` (`aria-label="Edit total price"`), and update validation text to `"Enter a valid non-negative item price."`.
   - `web/src/components/ScannerDrawer.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/shopping/CartReviewModal.tsx`: rename state/props to `itemPriceInput` / `setItemPriceInput`, send `item_price_cents` where targeting cart endpoints, and update non-total error text to `"Enter a valid non-negative item price."`.
   - `web/src/components/shopping/ReceiptMatchModal.tsx`: read/send `item_price_cents`.

3. **Documentation updates:**
   - `docs/use/shopping-mode.md`: replace "unit price" with "item price" on lines 36 and 45.
   - `docs/api.md`: update line 504 (and any other cart/receipt field references) to document `item_price_cents` on cart/receipt payloads, `items.price_cents` on inventory items, `"item_price"` on `compared_by`, and `unit_price_cents` + `unit_price_unit` strictly on normalized `price_history` / `cheaper_store`.

## Risks / Trade-offs

- **Breaking API & DB schema change for existing deployments** → Documented in `changelog.d/Changed/clarify-item-and-unit-price-terminology.md` with an `Upgrade note:` detailing migration `019` and the JSON field renames (`unit_price_cents` -> `item_price_cents`, `compared_by: "package_price"` -> `"item_price"`).
- **LLM receipt extraction accuracy after JSON key rename** → Update `internal/llm/receipt.go` system prompt and JSON examples to explicitly define `"item_price_cents"` as per-item price and `"total_price_cents"` as line total, and verify with `internal/llm/llm_test.go`.
- **Cross-cutting test updates** → Update Go tests (`db_test.go`, `shopping_test.go`, `receipt_test.go`, `store_price_test.go`, `llm_test.go`) and Vitest tests (`currency.test.ts`, `PurchaseItemForm.test.tsx`, `CartReviewModal.test.tsx`, `ReceiptMatchModal.test.tsx`, `ProductDetailPage.test.tsx`, `Scanner.test.tsx`, `ShoppingPage.test.tsx`) in lockstep.

## Migration Plan

1. On server startup after upgrade, the Go migrator applies `019_rename_item_price_cents.sql`, renaming `shopping_cart_items.unit_price_cents` to `item_price_cents` in place with all existing cart prices preserved.
2. Frontend assets are rebuilt together via `make build`, so UI clients immediately use `item_price_cents` and `"item_price"`.
3. Rollback, if ever needed prior to shipping, is a reverse `ALTER TABLE shopping_cart_items RENAME COLUMN item_price_cents TO unit_price_cents;`.
