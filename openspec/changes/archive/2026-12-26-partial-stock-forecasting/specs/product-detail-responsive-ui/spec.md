# Spec Delta

## ADDED Requirements

### Requirement: Partial stock level display and quick-update controls on product detail
When `product.track_partial_stock` is `true`, `/products/:id` (including QR deep links redirected from `/go/i/:id` to `/products/:productId?item=:itemId`) SHALL display a **single** color-coded interactive remaining-level slider (`1..100`, filled emerald above 45%, amber 21–45%, rose at 20% or below, or neutral when unopened) whose top-left readout (`~X% left` or `Unopened`) updates live while dragging, alongside the estimated depletion date (when forecasted) and `75%`, `50%`, and `25%` preset buttons—without a separate static progress bar or duplicate percentage readout beside the presets—on both opened and unopened in-stock items. Updating `remaining_percent` on an unopened item SHALL auto-open it today via `PATCH /api/items/:id` and display an undo toast restoring prior `opened_on_date`, `due_on_date`, `remaining_percent`, and `remaining_updated_at`. In `ItemEditModal`, when `product.track_partial_stock` is `true`, the modal SHALL provide an optional `remaining_percent` (`1..100`) input that submits via `PATCH /api/items/:id` (auto-opening if unopened when set). In the desktop items table on `/products/:id`, tracked products SHALL render a dedicated `Level` column (positioned before `Actions`) containing a compact, borderless variant of the partial-stock slider and presets matching the 2-line cadence of `Purchase` and `Due` (rather than nesting a bordered card under `Item / Variant`), while mobile cards retain the card layout. Products with `track_partial_stock = false` SHALL omit the `Level` column and all partial-stock level sliders and controls.

#### Scenario: Opened tracked item displays single interactive level slider, depletion estimate, and quick presets
- **WHEN** a user views `/products/:id` for a tracked product with an opened item whose `depletion_forecast` is `~45%` remaining and depleting in `8` days
- **THEN** the item displays a single color-coded `1..100` slider (no separate static progress bar or duplicate percentage readout beside the presets), the live top-left `~45% left` readout, the depletion estimate (`Est. empty in 8d`), and `75%` / `50%` / `25%` preset buttons—borderless inside a dedicated `Level` column on the desktop table and inside the card layout on mobile

#### Scenario: Setting remaining percentage on an unopened item auto-opens it with Undo
- **WHEN** a user clicks the `75%` preset on an unopened item of a tracked product on `/products/:id`
- **THEN** the client sends `PATCH /api/items/:id` with `{"remaining_percent": 75}`, refreshes the product detail view showing the item as opened today at `75%`, and displays a toast with **Undo** restoring its prior unopened state, due date, and remaining fields

#### Scenario: Slider clamps minimum to 1% to prevent accidental consumption
- **WHEN** a user interacts with the partial-stock slider on `/products/:id` or in `ItemEditModal`
- **THEN** the slider enforces `min="1"` and `max="100"` and never sends `0` or triggers consumption

#### Scenario: ItemEditModal allows editing or clearing remaining percentage for tracked products
- **WHEN** a user opens **Edit Item** for an item belonging to a product with `track_partial_stock = true`
- **THEN** the modal displays a `Remaining %` field (`1..100`, optional), sends changes via `PATCH /api/items/:id`, and allows clearing the field to `null`
