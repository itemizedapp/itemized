# Proposal

## Why

GitHub issue [#110](https://github.com/itemizedapp/itemized/issues/110) reports that when a user creates a product with **Variable measurement per item** (`use_item_measurements: true`) and a default measurement type and unit (for example, `weight` and `kg`), that default unit is not applied to new variants or new items. Auditing `v1.27.0` revealed several concrete gaps across variant creation/editing, inline variant measurements, the multi-item Shopping review queue, and product form/detail/update edge cases that break or obscure the product's default unit.

## What Changes

All pre-fill behavior is strictly gated to products with `use_item_measurements: true` (products with `use_item_measurements: false` remain unchanged).

- **Variant modal default unit pre-fill (`VariantModal` on `/products/:id`)**: Pass the product's unit-only default measurement when `product.use_item_measurements` is `true`, pre-filling `{ type, unit, value: "" }` and auto-expanding `Measurement (Optional)` when creating a new variant or editing an existing variant that currently has no measurement. Keep manual-edit tracking clean so UPC/LLM barcode lookup in `Add Variant` can still override the pre-fill, and keep saving a blank value safe (submitting `null` measurement fields on the variant).
- **Inline `Variant Measurement` default unit pre-fill and `isCreatingVariant` fix**: Seed inline `Variant Measurement` with `{ type, unit, value: "" }` from the product's default unit when `use_item_measurements` is `true` across `AddItemModal`, `ScannerDrawer` (including resetting on product switch and syncing during inline new-product creation), and `CartReviewModal`. Update `isCreatingVariant` checks across `PurchaseItemForm`, `AddItemModal`, `ScannerDrawer`, and `CartReviewModal` to require a positive numeric measurement so an untouched unit-only default never falsely triggers variant creation or required variant custom-field validation.
- **`CartReviewModal` multi-item review queue fix**: Eliminate the stale-closure race between the active-item reset effect and the default-measurement initialization effect so advancing from a measured cart item to an unmeasured `use_item_measurements: true` item reliably pre-fills the product's default unit (and `Unit` price mode when unpriced).
- **Product detail metadata card default-unit display**: When `product.use_item_measurements` is `true` and the product stores a unit-only default (value `null`, unit set), display a `Default Unit` metadata tile on `/products/:id` using the existing `measurement.defaultUnit` translation key so the saved default is visibly confirmed.
- **Clear hidden numeric value when enabling `Variable measurement per item`**: In `ProductFormPage` and `ScannerDrawer` inline product creation, clear any previously typed numeric value when toggling `use_item_measurements` ON so hidden values are never submitted.
- **Preserve explicitly chosen unit on fixed-to-variable conversion (`PATCH /api/products/:id`)**: When `PATCH /api/products/:id` converts an existing fixed-measurement product to `use_item_measurements: true`, still backfill the prior fixed measurement onto unmeasured items, but preserve an explicitly submitted new unit-only default in the request instead of overwriting it with the prior unit.
- **Test coverage**: Add unit tests covering unit-only variable product creation (`ProductFormPage.test.tsx`), `VariantModal` new and unmeasured-edit pre-fill (`VariantModal.test.tsx`, `ProductDetailPage.test.tsx`), inline variant pre-fill and `isCreatingVariant` gating (`ProductDetailPage.test.tsx`, `Scanner.test.tsx`, `CartReviewModal.test.tsx`), `CartReviewModal` multi-item queue transitions (`CartReviewModal.test.tsx`), product detail `Default Unit` metadata display (`ProductDetailPage.test.tsx`), and fixed-to-variable unit preservation (`internal/api/api_test.go`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `variant-and-barcode-management`: Pre-fill and auto-expand `Measurement (Optional)` with the product's default type/unit on new variants and unmeasured edited variants when `use_item_measurements` is `true`.
- `web-ui`: Display a `Default Unit` metadata tile on `/products/:id` for unit-only variable products, pre-fill inline `Variant Measurement` in `Add Item` without falsely triggering inline variant creation, and clear hidden numeric values when toggling `Variable measurement per item` ON in product forms.
- `barcode-scanning`: Pre-fill and reset inline `Variant Measurement` on `use_item_measurements: true` products in `Scan -> Purchase`, ignore untouched unit-only drafts in `isCreatingVariant`, and clear hidden numeric values when toggling `Variable measurement per item` ON inline.
- `shopping-mode`: Reliably pre-fill `Item Measurement` from the product default unit across multi-item review queue transitions in `CartReviewModal`, and seed inline `Variant Measurement` without falsely triggering inline variant creation.
- `inventory-catalog`: Preserve an explicitly submitted new unit-only default on `PATCH /api/products/:id` when converting a fixed-measurement product to `use_item_measurements: true` while still backfilling the prior fixed measurement onto unmeasured items.

## Impact

- **Frontend**: `web/src/components/MeasurementFields.tsx`, `web/src/components/products/VariantModal.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/pages/ProductDetailPage.tsx`, `web/src/pages/ProductFormPage.tsx`
- **Backend**: `internal/api/catalog.go` (`handleUpdateProduct`)
- **Tests**: `web/src/pages/ProductFormPage.test.tsx`, `web/src/components/products/VariantModal.test.tsx`, `web/src/pages/ProductDetailPage.test.tsx`, `web/src/components/Scanner.test.tsx`, `web/src/components/shopping/CartReviewModal.test.tsx`, `internal/api/api_test.go`
- **Schema / Config / i18n**: No SQLite migrations, no new environment variables, no new locale keys (reuses existing `measurement.defaultUnit`).
