# Design

## Context

See [proposal.md](proposal.md) for motivation and field scope.

The application already implements an established bulk-edit pattern for items on `/products/:id`:
- `ItemsBulkBar` triggers `ItemEditModal`, which computes per-field consensus across selected items and submits partial updates to `POST /api/items/bulk` (`action: "update"`). As part of this change, `ItemEditModal` is aligned with `ProductBulkEditModal` on a shared iTunes-style checkbox + `"Varies"` mass-edit pattern.
- `POST /api/items/bulk` validates upfront, executes in one atomic SQLite transaction, skips required category custom-field enforcement, and broadcasts SSE updates once on commit.

On the Products list (`web/src/pages/ProductsPage.tsx`):
- `GET /api/products` already returns all fields needed for consensus detection (`category_id`, `default_location_id`, `disable_due_date`, `use_average_for_due_date`, `default_due_days`, `default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`, `minimum_value`, `track_partial_stock`, `replenish_lead_days`, `label_print_mode`).
- `PATCH /api/products/{id}` requires a full `productInput` payload (including `name`, `category_id`, `default_location_id`, and `use_item_measurements`), making it unsuitable for partial bulk patching across heterogeneous products.
- `ProductsBulkBar` uses a fixed 2-primary-slot layout (`Consume` + `Add to List` / `Add to Cart`) with a domain-grouped `More` menu/sheet (`Stock`, `Shopping`, `Catalog`, destructive `Delete Product`).

## Goals / Non-Goals

**Goals:**
- Provide an atomic partial-patch `POST /api/products/bulk` (`action: "update"`) endpoint that mirrors `POST /api/items/bulk`.
- Reuse existing frontend primitives (`ModalSheet`, `HierarchySelect` with inline create, `OptionalNumberInput`) to match `ItemEditModal` and `ProductFormPage`.
- Safely handle coupled product rules (due-date policy & lifecycle days; partial stock, minimum stock, and replenish lead days) without silently clobbering unrelated fields.

**Non-Goals:**
- Editing `name` (handled individually or via `Reclassify`), default measurements, `use_item_names`, `use_item_measurements` (which triggers item backfill), or custom fields.
- Adding a separate bulk edit route or displacing primary actions from `ProductsBulkBar`.
- Editing products from Quick Search modal or `/search`.

## Decisions

### 1. Dedicated `POST /api/products/bulk` (`action: "update"`) endpoint
- **Decision**: Add `POST /api/products/bulk` in `internal/api/server.go` / `internal/api/catalog.go` mirroring `POST /api/items/bulk` (`action: "update"`). Accept `{ action: "update", product_ids: number[], fields: Record<string, any> }`, validate keys/types/references/bounds before mutating, deduplicate IDs, execute all updates in one SQLite transaction, commit, and publish inventory + shopping SSE updates once when `processed > 0`.
- **Alternatives considered**:
  - *Looping `PATCH /api/products/{id}` from the client*: Rejected because `PATCH` expects a full `productInput`, risks partial failures leaving half the batch mutated, triggers `N` SSE broadcasts, and enforces required custom fields per product.
  - *Making `PATCH /api/products/{id}` partial*: Rejected as a larger API surface change affecting existing callers and single-product form assumptions.

### 2. Entry point at top of `Catalog` group in `ProductsBulkBar` `More`
- **Decision**: Add `Edit` (`Pencil` icon) as the first item in the `Catalog` overflow group (above `Merge` and `Reclassify`) whenever `selectedCount >= 1`, and always open `ProductBulkEditModal` for both `1` and `N` products.
- **Alternatives considered**:
  - *Promoting `Edit` to a primary bar/dock slot*: Rejected because the mobile 4-slot dock and desktop floating bar already dedicate both primary slots to high-frequency stock and shopping actions (`Consume`, `Add to List`, `Add to Cart`).
  - *Navigating to `/products/:id/edit` when `N = 1`*: Rejected because keeping edits inside the modal matches the `ItemsBulkBar` -> `ItemEditModal` pattern and preserves list filters, selection context, and scroll position.

### 3. Coupled field modeling in UI and backend
- **Decision**:
  - *Category & Default Location*: Independent `HierarchySelect` fields with inline creation. Changing `Category` does NOT auto-change `Default Location` (matching single-product edit behavior in `ProductFormPage.tsx`).
  - *Due Date Tracking policy*: Model as a single policy selector with consensus across `(disable_due_date, use_average_for_due_date, default_due_days != null)`, sharing one apply-checkbox in bulk mode (`N > 1`): editing either the policy dropdown or `Due Days` checks the box, and unchecking restores both original policy and original days:
    - `Varies` (when products disagree)
    - `Rolling average` -> sets `disable_due_date: false, use_average_for_due_date: true, default_due_days: null`
    - `Fixed days` -> sets `disable_due_date: false, use_average_for_due_date: false, default_due_days: <positive int>` (requiring a valid positive number on save)
    - `Manual only` -> sets `disable_due_date: false, use_average_for_due_date: false, default_due_days: null`
    - `Don't track due dates` -> sets `disable_due_date: true` (non-destructive; omits `use_average_for_due_date` and due-day fields so stored values stay intact)
    - Collapsible `Lifecycle rules` (`default_due_days_on_open`, `default_due_days_on_freeze`, `default_due_days_on_thaw`) hidden only when the effective policy is `Don't track due dates`. In bulk mode, each nullable day input uses `BulkFieldRow` (checking while blank clears to `null` with `"Will clear"` hint).
  - *Stock & Replenishment*: `Track partial stock` uses a select (`Varies` / `Enabled` / `Disabled`). `Minimum stock` (`minimum_value`) and `Replenish lead days` (`replenish_lead_days`) use `BulkFieldRow` in bulk mode.
    - Frontend enables `Replenish lead days` only when every selected product's effective post-patch state is guaranteed to have `track_partial_stock = true` and `minimum_value >= 1`.
    - Backend enforces: explicit non-null `replenish_lead_days` requires every updated product's effective post-patch state to satisfy `track_partial_stock = true && minimum_value >= 1` (else HTTP 422 rollback); omitted/null `replenish_lead_days` auto-clears `replenish_lead_days` to `null` per product whenever that product's effective post-patch state fails either prerequisite.
  - *Label Print Mode*: Rendered only when `printersEnabled` is true (`usePrintersEnabled()`), using a select with `"Varies"` option when products disagree.

### 4. Skip required custom-field checks on bulk product updates
- **Decision**: Mirror `POST /api/items/bulk` by skipping `validateRequiredCustomFields` inside `POST /api/products/bulk` (`action: "update"`). Existing rows in `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values` are untouched when `category_id` changes.
- **Alternatives considered**:
  - *Blocking moves into categories with required fields (422)*: Rejected because it makes reorganizing categories brittle for batches with legacy products.
  - *Dynamically rendering target-category custom fields in the modal*: Rejected as unnecessary complexity beyond Option 2 scope; users can still populate required fields on `/products/:id/edit`.

### 5. Shared iTunes-style `BulkFieldRow` checkbox + `"Varies"` pattern
- **Decision**: Extract `web/src/components/BulkFieldRow.tsx` and use it in both `ProductBulkEditModal` and `ItemEditModal` when `isBulk === true` (`N > 1`):
  - Label aligns above the value column (matching classic iTunes multi-item editing).
  - Apply-checkbox renders directly to the left of the value control and starts unchecked.
  - Single-entity edits (`N = 1`) omit apply-checkboxes completely and render plain un-indented controls (retaining single-item `Clear` links in `ItemEditModal`).
  - Replace `"Mixed — unchanged"` / `"Multiple values (unchanged)"` with concise `"Varies"`.
  - Use an explicit `checkedFields` set to drive bulk submission: editing any field auto-checks its box; unchecking removes the key from `checkedFields` and restores the field's initial shared value or `"Varies"`; checking a blank nullable field marks it to clear (`null`) with a `"Will clear"` hint (omitting redundant bulk `Clear` buttons); manually checking a non-nullable field still showing `"Varies"` displays an inline error on Save.
- **Alternatives considered**:
  - *Inline `"Mixed — unchanged"` copy with dirty-only tracking and per-field `Clear` buttons*: Rejected because repeated long phrases look cluttered and make it harder to scan which fields will actually be overwritten.
  - *Placing the checkbox inline with the field label*: Rejected in favor of iTunes-style placement beside the value control, which directly binds the checkmark to the value being applied.

### 6. Post-save UX and invalidation
- **Decision**: Mirror other `ProductsPage` bulk actions by closing the modal, clearing `selectedIds`, calling `invalidateInventoryQueries(qc)` and `qc.invalidateQueries({ queryKey: ["product"] })`, and showing a confirmation status toast (`Product updated.` / `Updated N products.`). Close the modal automatically when list query parameters (`status`, `category_id`, `location_id`, `q`, `sort`) change.

## Risks / Trade-offs

- **Moving products into a category with required custom fields leaves them without values for those new fields** → Accepted to match `POST /api/items/bulk`; existing values are preserved, and individual edits on `/products/:id/edit` continue to enforce required fields.
- **Switching from `Mixed` / `Rolling` / `Manual` to `Fixed days` without entering days** → Client-side validation catches missing or non-positive `default_due_days` before submitting and surfaces an inline error inside the modal.
- **Submitting an explicit `replenish_lead_days` when a selected product lacks `track_partial_stock` or `minimum_value >= 1`** → Disabled in the modal when the effective state doesn't guarantee prerequisites for all selected products, and strictly enforced server-side with atomic HTTP 422 rollback.
- **Native `<input type="date">` elements cannot render a text placeholder like `"Varies"` inside the empty date mask across all browsers** → Show a subtle `"Varies"` caption or overlay when a date field is unchecked and varying in bulk mode.
