# Spec Delta

## ADDED Requirements

### Requirement: Partial stock tracking settings on product form
The Product create and edit form (`/products/new` and `/products/:id/edit`) SHALL group **Minimum Stock**, the opt-in **Track partial stock** (`track_partial_stock`) toggle (right-aligned in the card header, OFF by default on new products), and **Replenish lead days** (`replenish_lead_days`) into a single **Stock & Replenishment** card matching the **Due Date Tracking** card layout. When **Track partial stock** is OFF, the card SHALL show **Minimum Stock** with its *Shopping List threshold* hint and omit **Replenish lead days**. When **Track partial stock** is ON, the card SHALL display a concise partial-stock description under the heading and arrange **Minimum Stock** and **Replenish lead days** side by side in a 2-column responsive grid, where **Replenish lead days** is enabled when `minimum_value >= 1` (showing *"Days before est. empty to add"*) and disabled when `minimum_value` is blank or `0` (showing helper text explaining that minimum stock must be at least 1 and submitting `null` on save). When printers are enabled, **Label Print Mode** SHALL render on its own row below the **Stock & Replenishment** card. Inline new-product creation in `Scan -> Purchase` (`Create Product & Add Items`) SHALL also provide a compact flex-wrap row leading with the `Track partial stock` checkbox on the left (vertically aligned with `Track due dates` and `Variable measurement per item`), followed by an always-editable `Min stock` input and a conditional `Lead days` input revealed when checked and disabled until `Min stock >= 1`, submitting `minimum_value`, `track_partial_stock`, and gated `replenish_lead_days` inside `new_product` on both `POST /api/workflows/purchase` and `POST /api/shopping/cart`. All UI labels and helper text SHALL be localized across all 18 supported locale files under `web/src/locales/`.

#### Scenario: Creating a new product defaults Track partial stock OFF inside the unified card
- **WHEN** a user opens `/products/new`
- **THEN** the **Stock & Replenishment** card renders with `Track partial stock` unchecked in the card header, `Minimum Stock` visible with its *Shopping List threshold* hint, and `Replenish lead days` omitted
- **AND** when printers are enabled, `Label Print Mode` renders below the **Stock & Replenishment** card rather than sharing a row with `Minimum Stock`

#### Scenario: Enabling Track partial stock with minimum stock 1 unlocks side-by-side Replenish lead days
- **WHEN** a user sets `Minimum Stock` to `1`, enables `Track partial stock`, enters `7` for `Replenish lead days` in the right column of the **Stock & Replenishment** card, and saves
- **THEN** the card displays the partial-stock description under the heading and renders `Minimum Stock` and `Replenish lead days` side by side with *"Days before est. empty to add"*
- **AND** the form submits `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`

#### Scenario: Clearing minimum stock clears and disables Replenish lead days
- **WHEN** a user edits a product with `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`, clears `Minimum Stock` (or sets it to `0`), and saves
- **THEN** `Replenish lead days` becomes disabled in the right column with helper text explaining the prerequisite and the save payload sends `replenish_lead_days: null`

#### Scenario: Inline new-product creation in Scan -> Purchase supports Min stock, Track partial stock, and gated Lead days
- **WHEN** a user creates a new product inline inside `Scan -> Purchase` (`Create Product & Add Items`)
- **THEN** `Track partial stock` renders first on the left (aligning the checkbox column with `Track due dates` and `Variable measurement per item`), followed by `Min stock` editable even when `Track partial stock` is unchecked (submitting `minimum_value` with `track_partial_stock: false` and `replenish_lead_days: null`)
- **AND** checking `Track partial stock` reveals `Lead days` disabled until `Min stock >= 1`, and submitting sends `minimum_value`, `track_partial_stock`, and `replenish_lead_days` inside `new_product` for both `POST /api/workflows/purchase` and `POST /api/shopping/cart`

### Requirement: Compact partial stock level indicator on products list
On `/`, tracked products (`track_partial_stock = true`) with a non-null `effective_stock_count` SHALL display that fractional count formatted via `Intl.NumberFormat` (up to 2 decimal places, trailing zeros stripped; e.g., `1.5 in stock`, `0.75 in stock`, or `~0 in stock` with a tooltip showing physical count when estimated stock has decayed to `0` while units remain unconsumed) directly inside the existing stock pill on mobile cards and desktop table rows, without rendering a separate blue percentage/days badge next to the stock pill. The **Shopping List** status filter SHALL include products triggered by forecasted depletion (`on_shopping_list = true`). Untracked products SHALL remain unchanged.

#### Scenario: Tracked product displays fractional stock inside existing stock pill on ProductsPage
- **WHEN** a product has `track_partial_stock = true`, `in_stock_count = 2`, and `effective_stock_count = 1.5`
- **THEN** mobile cards show `1.5 in stock` and desktop table rows show `1.5` inside the existing stock pill without an extra blue percentage/days pill next to it
- **AND** when `in_stock_count = 1` and `effective_stock_count = 0` (decayed past projected empty), the stock pill renders `~0 in stock` (or `~0` on desktop) with a tooltip describing the physical unit count

#### Scenario: Shopping List filter on ProductsPage includes depleting tracked products
- **WHEN** a user selects the `Shopping List` filter on `/` and a tracked product is auto-added via projected-stock depletion
- **THEN** the product appears in the filtered list and count badge
