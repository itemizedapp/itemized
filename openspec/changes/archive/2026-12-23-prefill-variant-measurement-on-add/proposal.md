# Proposal

## Why

In GitHub issue #96, when a product enables **Variable measurement per item** (`use_item_measurements = true`) and a variant defines a measurement (for example, `750 ml` with a barcode), selecting or scanning that variant when adding an item to stock or staging it in the shopping cart leaves the **Item Measurement** input empty (or populated only with the product's unit-only default). Users are forced to re-type the measurement already stored on the variant, and entering a price in `Unit` mode blocks submission until they do.

## What Changes

- Return the matched variant's optional measurement fields (`volume_value`/`volume_unit`, `weight_value`/`weight_unit`, `length_value`/`length_unit`, `count_value`/`count_unit`) in an additive `variant` object on `POST /api/scan/resolve` (`kind: "barcode"`) alongside existing `variant_id` and `variant_name` fields.
- Pre-fill **Item Measurement** from the selected or scanned variant's measurement across `AddItemModal`, `ScannerDrawer`, and `CartReviewModal` whenever `use_item_measurements` is `true` and the user has not manually edited **Item Measurement**, reverting to the product's default unit when switching to an unmeasured variant or clearing variant selection.
- Also pre-fill **Item Measurement** from newly entered or UPC/LLM-classified inline variant measurements when `use_item_measurements` is `true` and the user has not manually edited **Item Measurement**.
- Keep **Item Measurement** editable so users can tweak it before saving, and persist the resulting measurement on the created item or staged cart row on submit.
- Preserve existing staged item measurements when opening `CartReviewModal` to edit or enrich a cart item, and leave `ItemEditModal` unchanged so reassigning a variant on existing items does not silently overwrite recorded measurements.
- Leave products with `use_item_measurements = false` untouched so per-item measurement fields remain hidden and backend `EffectiveMeasurement` continues handling fallback for unit pricing.

## Capabilities

### New Capabilities

_(None)_

### Modified Capabilities

- `web-ui`: Pre-fill `Item Measurement` from selected measured variants and inline variant measurements inside `AddItemModal` on `/products/:id` when `use_item_measurements` is `true` (preserving manual edits and leaving `use_item_measurements = false` products untouched).
- `barcode-scanning`: Include matched variant measurement fields in an additive `variant` object on `POST /api/scan/resolve` (`kind: "barcode"`), and pre-fill `Item Measurement` in `Scan -> Purchase` from scanned barcodes, selected variants, UPC+LLM matched measurements, and inline variant measurements when `use_item_measurements` is `true`.
- `shopping-mode`: Pre-fill `Item Measurement` in `CartReviewModal` (`Add to Cart`, `Add Details`, `Edit`) from selected/scanned variants, existing cart `variant_id` without a staged item measurement, and inline/LLM-classified variant measurements when `use_item_measurements` is `true`, without overwriting already-staged item measurements.

## Impact

- **Backend**: `internal/api/workflows.go` (`handleScanResolve`), plus scan resolution tests in `internal/api/api_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/components/MeasurementFields.tsx`, `web/src/components/products/AddItemModal.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/shopping/CartReviewModal.tsx`, and their Vitest test files (`web/src/pages/ProductDetailPage.test.tsx`, `web/src/components/Scanner.test.tsx`, `web/src/components/shopping/CartReviewModal.test.tsx`).
- **Compatibility**: Additive API change on `POST /api/scan/resolve`; existing top-level `variant_id` and `variant_name` fields remain unchanged. No database migrations or environment variable changes.
