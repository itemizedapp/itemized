# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. On `v1.27.0`:

- `MeasurementFields.tsx` already parses unit-only product defaults (`value == null` with a valid `unit`) via `measurementFromEntity(entity)`, provides `hasPositiveMeasurement(draft)` and `resolveItemMeasurementDraft(product, variant)`, and serializes blank values to all `null`s when `allowUnitOnly` is `false`.
- `ItemEditModal.tsx` and `ReceiptMatchModal.tsx` already fall back to the product's unit-only default when editing/matching unmeasured entries.
- `VariantModal.tsx` (`ProductDetailPage.tsx`) receives no product default measurement and always starts new variants collapsed and empty.
- Inline `Variant Measurement` in `AddItemModal.tsx`, `ScannerDrawer.tsx`, and `CartReviewModal.tsx` always starts empty, and `isCreatingVariant` checks `Boolean(variantMeasurement.type)` across `PurchaseItemForm.tsx`, `AddItemModal.tsx`, `ScannerDrawer.tsx`, and `CartReviewModal.tsx`.
- `CartReviewModal.tsx` runs two separate `useEffect` hooks on `activeKey` transitions: Effect 1 queues `setItemMeasurement(EMPTY_MEASUREMENT)` and clears `itemMeasInitializedKeyRef`, while Effect 2 runs in the same commit with the stale `itemMeasurement` from the previous queue item, skipping pre-fill and locking `itemMeasInitializedKeyRef.current = activeKey`.
- `ProductDetailPage.tsx` uses `formatMeasurement(product)` in the metadata summary card, which returns `null` when `value` is `null`.
- `ProductFormPage.tsx` and `ScannerDrawer.tsx` toggle `use_item_measurements` without clearing a previously entered numeric `value` in the draft.
- `handleUpdateProduct` in `internal/api/catalog.go` unconditionally calls `preserveUnitClearValue(prior)` when `currentUseMeasurements == 0 && req.UseItemMeasurements` and `prior` has a fixed measurement, overwriting any newly chosen unit sent in `req`.

## Goals / Non-Goals

**Goals:**
- Consistently propagate a `use_item_measurements: true` product's default measurement type and unit (`value: ""`) to `VariantModal` (new and unmeasured edited variants), inline `Variant Measurement` across all purchase/cart forms, and unmeasured items in `CartReviewModal`'s multi-item review queue.
- Ensure unit-only pre-fills never falsely trigger inline variant creation or required variant custom-field validation, never block UPC/LLM barcode lookup overrides, and serialize cleanly to `null`s if left blank on variants.
- Surface unit-only defaults visibly on `/products/:id` without adding new i18n keys.
- Eliminate silent value submission when toggling `Variable measurement per item` ON and preserve explicitly chosen units during fixed-to-variable `PATCH /api/products/:id`.

**Non-Goals:**
- Pre-filling variant measurements for fixed-measurement products (`use_item_measurements: false`).
- Changing `ItemEditModal` or `ReceiptMatchModal` default-unit fallback behavior.
- Persisting unit-only measurements on `variants`, `items`, or `shopping_cart_items` (backend validation remains strict).
- Database migrations, new environment variables, or new locale keys.

## Decisions

### 1. Shared unit-only default helper in `web/src/components/MeasurementFields.tsx`
- **Choice**: Add a small pure helper `productDefaultUnitDraft(entity: HasMeasurement | null | undefined): MeasurementDraft` returning `{ type: d.type, value: "", unit: d.unit }` when `measurementFromEntity(entity)` has both `type` and `unit`, otherwise `{ ...EMPTY_MEASUREMENT }`.
- **Rationale**: Keeps unit-only default derivation identical across `ProductDetailPage`, `VariantModal`, `AddItemModal`, `ScannerDrawer`, and `CartReviewModal` and guarantees a numeric `value` from an existing entity can never leak into a unit-only pre-fill.
- **Alternative considered**: Duplicating `{ ...measurementFromEntity(product), value: "" }` inline at each call site. Rejected because subtle drift (such as omitting the `type && unit` guard) already caused inconsistency across forms.

### 2. `VariantModal` default unit pre-fill (new and unmeasured edit)
- **Choice**: Add optional `defaultMeasurement?: MeasurementDraft` prop to `VariantModal`. From `ProductDetailPage.tsx`, pass `product.use_item_measurements ? productDefaultUnitDraft(product) : undefined`. Inside `VariantModal`:
  - Compute `existingMeas = variant ? measurementFromEntity(variant) : EMPTY_MEASUREMENT`.
  - Initialize `measurement` to `existingMeas.type && existingMeas.unit ? existingMeas : (defaultMeasurement?.type && defaultMeasurement.unit ? { ...defaultMeasurement, value: "" } : EMPTY_MEASUREMENT)`.
  - Set `measurementDefaultOpen = Boolean(initialMeasurement.type)` so pre-filled defaults auto-expand `Measurement (Optional)`.
  - Leave `userEditedMeasRef.current = false` on initialization so UPC/LLM barcode lookup in Add Variant can replace the pre-fill if the user has not edited it.
  - Keep `measurementToPayload(measurement)` with default `allowUnitOnly: false` on submit so leaving the numeric value blank persists all `null` measurement columns cleanly.
- **Rationale**: Matches `ItemEditModal`'s pattern for unmeasured items while preserving existing variant measurements and UPC/LLM auto-fill ergonomics.

### 3. Inline `Variant Measurement` seeding and `isCreatingVariant` guard
- **Choice**:
  - Update `isCreatingVariant` in `PurchaseItemForm.tsx`, `AddItemModal.tsx`, `ScannerDrawer.tsx`, and `CartReviewModal.tsx` to replace `Boolean(variantMeasurement.type)` with `hasPositiveMeasurement(variantMeasurement)`.
  - **`AddItemModal.tsx`**: Initialize `variantMeasurement` to `product.use_item_measurements ? productDefaultUnitDraft(product) : EMPTY_MEASUREMENT`. When clearing the existing variant selector (`id == null`) and `!userEditedVarMeasRef.current`, reset `variantMeasurement` to `productDefaultUnitDraft(product)` (when variable) or `EMPTY_MEASUREMENT`.
  - **`ScannerDrawer.tsx`**: Track `userEditedVarMeasRef` cleanly in `applyPurchaseProduct` and reset `variantMeasurement` to `opts?.variantMeasurement ?? (p.use_item_measurements ? productDefaultUnitDraft(p) : EMPTY_MEASUREMENT)`. During inline new-product creation, when `newProdUseItemMeasurements` is toggled ON or `newProdMeasurement` changes and `!userEditedVarMeasRef.current`, sync `variantMeasurement` to `productDefaultUnitDraft` from `newProdMeasurement`. When switching away from a variable product or selecting a fixed product, reset `variantMeasurement` to `EMPTY_MEASUREMENT`.
  - **`CartReviewModal.tsx`**: When initializing an active cart/list item or clearing `variantId` to `null` (when `!userEditedVarMeasRef.current`), seed `variantMeasurement` from `effectiveUseItemMeasurements ? productDefaultUnitDraft(productMeasSource) : EMPTY_MEASUREMENT`. Also populate `variantMeasurement` once `productDetail` arrives if `variantId == null && effectiveUseItemMeasurements && !userEditedVarMeasRef.current && !variantMeasurement.type`.
- **Rationale**: Without changing `isCreatingVariant` to `hasPositiveMeasurement`, seeding `{ type, unit, value: "" }` would falsely mark every submission as creating a new variant and trigger required product-scoped custom-field validation on products with required custom fields.

### 4. Eliminating the `CartReviewModal` multi-item review queue stale-closure race
- **Choice**: In `CartReviewModal.tsx`, move initial item-measurement resolution directly into the `activeKey` initialization effect (computing the draft from `activeCartItem`'s staged measurement first, otherwise falling back to `productMeasSource`'s default unit when `use_item_measurements` is `true`, and defaulting `priceMode` to `"unit"` when unpriced). Guard the secondary async initialization effect with a ref (`itemMeasResetKeyRef` or checking `itemMeasInitializedKeyRef.current !== activeKey` only after the `activeKey` reset commit has applied) so it never reads the prior item's `itemMeasurement` during the same commit that changes `activeKey`.
- **Rationale**: Reading React state written by an earlier `useEffect` in the same commit is inherently stale. Computing the synchronous default inside the `activeKey` effect guarantees the new item starts cleanly on the very next render, while the secondary effect only handles async `productDetail` / `variants` arrival.

### 5. Product Detail `Default Unit` metadata tile
- **Choice**: In `ProductDetailPage.tsx`'s metadata summary card, when `formatMeasurement(product)` is `null` and `product.use_item_measurements` is `true`, check `productDefaultUnitDraft(product)`. If it has a `type` and `unit`, include the tile in `tileCount` and display label `t("measurement.defaultUnit")` with value `defaultUnit.unit`.
- **Rationale**: Reuses the existing localized `measurement.defaultUnit` key across all 18 locales (zero translation churn) and immediately confirms to the user that their default unit was saved.

### 6. Clearing hidden numeric value on `Variable measurement per item` toggle ON
- **Choice**:
  - In `ProductFormPage.tsx`: When toggling `useItemMeasurements` from `false` to `true`, call `setMeasurement((prev) => ({ ...prev, value: "" }))`.
  - In `ScannerDrawer.tsx`: Inside `onNewProdUseItemMeasurementsChange(checked)`, when `checked` is `true`, clear `newProdMeasurement.value` via `setNewProdMeasurement((prev) => ({ ...prev, value: "" }))`.
- **Rationale**: `MeasurementFields` hides the value input when `allowUnitOnly` is `true`, so leaving a stale `value` in state causes a confusing mismatch between UI and submitted payload.

### 7. Preserving an explicitly chosen unit on fixed-to-variable `PATCH /api/products/:id`
- **Choice**: In `internal/api/catalog.go` (`handleUpdateProduct`), inside the `if currentUseMeasurements == 0 && req.UseItemMeasurements` branch:
  - Still capture `backfillPrior = prior` and set `backfillEnabled = true` so unmeasured existing items receive the prior fixed measurement.
  - Check whether `req` explicitly provided a unit-only measurement (at least one dimension with `unit != nil && *unit != ""` and all dimension `value == nil`). Only overwrite `req`'s measurement fields with `preserveUnitClearValue(prior)` when `req` did **not** already specify a valid unit-only default (for example, when a client only flipped `use_item_measurements: true` while leaving the old fixed measurement or omitting measurement fields).
- **Rationale**: Preserves backwards compatibility with the existing backfill-and-clear scenario while honoring an explicit unit change (e.g., `500 g` -> variable `kg`) made in the same save.

## Risks / Trade-offs

- **[Risk] Toggling `Variable measurement per item` ON and then back OFF before saving clears the previously typed number** → Mitigation: Acceptable UX tradeoff because users switching into unit-only mode expect the fixed value to be cleared rather than silently persisting a hidden value; when editing an existing product, `Cancel` still discards unsaved changes.
- **[Risk] `CartReviewModal` async `productDetail` arriving after queue step** → Mitigation: Wait to finalize `itemMeasInitializedKeyRef` until `productDetail` loads when `variantId != null` and no staged item measurement exists, while still guarding every async update with `!userEditedItemMeasRef.current`.
- **[Risk] `isCreatingVariant` change could affect a user who deliberately types a blank-valued variant measurement expecting it to create a variant** → Mitigation: Backend validation (`domain.ValidateMeasurement`) already rejects unit-only variant measurements, so a variant without a name, barcode, or positive measurement could never validly be created with measurement alone.
