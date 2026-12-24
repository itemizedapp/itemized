# Design

## Context

See [proposal.md](proposal.md) for motivation. Currently, all three item-addition/staging forms (`AddItemModal`, `ScannerDrawer`, and `CartReviewModal`) share `PurchaseItemForm`, which displays `Item Measurement` and enables `Unit` price mode whenever `useItemMeasurements` is `true` **or** `itemMeasurement` has a `type` and `unit` (`web/src/components/shopping/PurchaseItemForm.tsx`). However:

- `AddItemModal` and `ScannerDrawer` only initialize `itemMeasurement` from the product entity (`measurementFromEntity(product)`), which for `use_item_measurements = true` products is typically unit-only (empty `value`). Neither updates `itemMeasurement` when a variant is selected or scanned.
- `CartReviewModal` copies a selected/scanned variant's measurement into `variantMeasurement` (which is hidden once `variantId != null`) rather than `itemMeasurement`.
- `POST /api/scan/resolve` (`kind: "barcode"`) in `internal/api/workflows.go` returns `variant_id` and `variant_name`, omitting the matched variant's measurement columns, so `ScannerDrawer` and `CartReviewModal` do not have variant measurements synchronously on scan until `GET /api/products/:id` finishes.

## Goals / Non-Goals

**Goals:**
- Pre-fill `Item Measurement` from a selected/scanned variant (or inline/UPC+LLM-classified variant measurement) whenever `use_item_measurements` is `true` and the user has not manually edited `Item Measurement`.
- Revert to the product's default unit (empty value) when switching to an unmeasured variant or clearing variant selection before manual editing.
- Keep `Item Measurement` editable and persist the pre-filled (or tweaked) value on submit.
- Provide variant measurement fields synchronously on `POST /api/scan/resolve` (`kind: "barcode"`) with a backwards-compatible additive `variant` object.
- Preserve existing staged measurements on cart entries when reopening `CartReviewModal`.

**Non-Goals:**
- Changing `ItemEditModal`: reassigning a variant on an already-created item (or during bulk edit) must not silently overwrite its recorded item measurement.
- Pre-filling `Item Measurement` when `use_item_measurements` is `false`: doing so would unintentionally reveal per-item measurement inputs and `Unit` price mode in `PurchaseItemForm`.
- Changing backend `EffectiveMeasurement` fallback logic in `internal/domain/price.go` or `Items in Stock` / `In Cart` display rendering.
- Database schema changes or new environment variables.

## Decisions

### 1. Additive `variant` object on `POST /api/scan/resolve` (`kind: "barcode"`)
- **Choice**: In `internal/api/workflows.go` (`handleScanResolve`, retail barcode branch), select `v.volume_value, v.volume_unit, v.weight_value, v.weight_unit, v.length_value, v.length_unit, v.count_value, v.count_unit` from `variants v` and include an additive `"variant"` object (`id`, `product_id`, `name`, and the 8 nullable measurement fields) alongside existing top-level `"variant_id"` and `"variant_name"`. Update `ScanResolution` in `web/src/api.ts` so `kind: "barcode"` includes optional `variant?: HasMeasurement & { id: number; name: string; product_id?: number }`.
- **Rationale**: Eliminates any flash of an empty `Item Measurement` input after scanning a known barcode while keeping the response strictly backwards-compatible with existing clients and tests.
- **Alternative considered**: Relying solely on the async `GET /api/products/:id` query. Rejected because users scanning with a fast HID scanner or switching straight to `Unit` price mode would briefly see an empty field (or stale unit-only default).

### 2. Shared helpers in `web/src/components/MeasurementFields.tsx`
- **Choice**: Add two small pure helpers:
  - `hasPositiveMeasurement(draft: MeasurementDraft): boolean` — returns `true` when `draft.type`, `draft.unit`, and a parsed positive finite numeric `draft.value` are present.
  - `resolveItemMeasurementDraft(product: HasMeasurement | null | undefined, variant?: HasMeasurement | null): MeasurementDraft` — returns `measurementFromEntity(variant)` when `variant` has a positive measurement; otherwise returns `product ? measurementFromEntity(product) : { ...EMPTY_MEASUREMENT }`.
- **Rationale**: Ensures identical fallback and positive-value semantics across `AddItemModal`, `ScannerDrawer`, and `CartReviewModal` without duplicating parsing logic.

### 3. Per-form manual-edit guard and `use_item_measurements` gating
All three forms share one invariant:
- **Never** set `itemMeasurement` from a variant when `use_item_measurements` is `false`.
- Track manual user edits via `userEditedItemMeasRef = useRef(false)` (reset when opening/switching item or product context, set to `true` in `onItemMeasurementChange`).
- When a variant is selected/scanned/cleared and `use_item_measurements && !userEditedItemMeasRef.current`, update `itemMeasurement` via `resolveItemMeasurementDraft(product, selectedVariant)`.
- When creating/editing an inline variant (`variantId == null`) and `use_item_measurements && !userEditedItemMeasRef.current`, update `itemMeasurement` from `onVariantMeasurementChange(next)` using `hasPositiveMeasurement(next) ? next : productDefaultDraft`.

Specific per-form wiring:

- **`AddItemModal.tsx`**:
  - Add `userEditedItemMeasRef = useRef(false)`; mark `true` in `onItemMeasurementChange`.
  - In `onVariantIdChange(id)`: when `product.use_item_measurements && !userEditedItemMeasRef.current`, call `setItemMeasurement(resolveItemMeasurementDraft(product, variants.find((v) => v.id === id)))`.
  - In `onVariantMeasurementChange(next)`: when `product.use_item_measurements && variantId == null && !userEditedItemMeasRef.current`, apply `hasPositiveMeasurement(next) ? next : measurementFromEntity(product)`.

- **`ScannerDrawer.tsx`**:
  - Extend `applyPurchaseProduct` options with optional `variantMeasurement?: MeasurementDraft`. When `p.use_item_measurements`, initialize `itemMeasurement` to `opts?.variantMeasurement && hasPositiveMeasurement(opts.variantMeasurement) ? opts.variantMeasurement : measurementFromEntity(p)`.
  - In `handlePurchaseScan` (`res.kind === "barcode"`), pass `variantMeasurement: res.variant ? measurementFromEntity(res.variant) : undefined`.
  - In `handlePurchaseScan` (unknown barcode LLM match `clsRes.matched_product`), pass `variantMeasurement: llmMeas` into `applyPurchaseProduct`.
  - Add a fallback `useEffect` watching `[purchaseProduct, creatingNew, variantId, purchaseProductVariants]`: when `purchaseProduct?.use_item_measurements && !creatingNew && variantId != null && !userEditedItemMeasRef.current && !hasPositiveMeasurement(itemMeasurement)`, look up the variant in `purchaseProductVariants` and populate `itemMeasurement` if it has a positive measurement. This covers async loading and legacy/mocked `/api/scan/resolve` responses that omit `variant`.
  - In `onVariantIdChange(id)` and `onVariantMeasurementChange(next)`, apply the same `use_item_measurements && !userEditedItemMeasRef.current` pre-fill/revert logic (including when `creatingNew && newProdUseItemMeasurements` for inline `variantMeasurement`).

- **`CartReviewModal.tsx`**:
  - When initializing an existing `activeCartItem` that already has a positive `cartMeas`, set `userEditedItemMeasRef.current = true` so staged cart measurements are never overwritten by variant loading or re-initialization effects.
  - When `useVariable` is `true`, no cart measurement is staged, and `!userEditedItemMeasRef.current`, resolve initial `itemMeasurement` from the matched `variantId` (once `variants` loads) falling back to the product default measurement; avoid prematurely locking `itemMeasInitializedKeyRef` before `variants` loads when `variantId != null`.
  - In `handleBarcodeScan`: for `res.kind === "barcode"`, resolve variant measurement from `res.variant` or `variants.find((v) => v.id === res.variant_id)` and pre-fill `itemMeasurement` when `useVariable && !userEditedItemMeasRef.current`; for unknown barcode UPC+LLM `llmMeas`, also pre-fill `itemMeasurement` when `useVariable && !userEditedItemMeasRef.current`.
  - In `onVariantIdChange(id)` and `onVariantMeasurementChange(next)`, update/revert `itemMeasurement` when `useVariable && !userEditedItemMeasRef.current`.

### 4. Persist pre-filled measurement on submit
- **Choice**: Submit the pre-filled (or user-tweaked) `itemMeasurement` normally to `POST /api/workflows/purchase` and `POST`/`PATCH /api/shopping/cart`.
- **Rationale**: Matches what the user sees in the form (WYSIWYG), unblocks `Unit` price mode validation immediately, displays the measurement badge on `Items in Stock` / `In Cart` / `Put Away` cards, and preserves the historical measurement snapshot on the item even if the variant is later edited.

## Risks / Trade-offs

- **[Risk] Pre-filling `itemMeasurement` on a fixed-measurement product would unexpectedly show `Item Measurement` and `Unit` price mode** -> Mitigation: Guard every pre-fill site with `use_item_measurements === true` (or `creatingNew && newProdUseItemMeasurements`), and cover this explicitly in unit tests for all three forms.
- **[Risk] Async `variants` fetch in `CartReviewModal` or `ScannerDrawer` could race with manual user edits** -> Mitigation: Check `!userEditedItemMeasRef.current` before every async/effect update, and set `userEditedItemMeasRef.current = true` on any staged cart measurement and any `onItemMeasurementChange` call.
- **[Risk] `CartReviewModal` opening an existing cart item with `variant_id != null` and no staged measurement could lock initialization before `variants` arrives** -> Mitigation: Wait until `productDetail` (or `variants`) finishes loading before marking `itemMeasInitializedKeyRef` as finalized when `variantId != null` and no item measurement is staged.
- **[Risk] Existing clients/tests mocking `/api/scan/resolve` without the new `variant` field** -> Mitigation: Keep `variant` optional on the TypeScript `ScanResolution` type and keep the async `purchaseProductVariants` / `variants` fallback lookup in both `ScannerDrawer` and `CartReviewModal`.
