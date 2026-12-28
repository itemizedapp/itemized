# Spec Delta

## ADDED Requirements

### Requirement: Opt-in partial stock tracking and gated replenish lead time on products
The system SHALL store `track_partial_stock` (boolean defaulting to `false`) and optional `replenish_lead_days` (nullable positive integer) on `Product` records. Omitting either field on create or update requests SHALL default `track_partial_stock` to `false` and `replenish_lead_days` to `null`. When `replenish_lead_days` is non-null on `POST /api/products`, `PATCH /api/products/{id}`, or `new_product` payloads on `POST /api/workflows/purchase` and `POST /api/shopping/cart`, the system SHALL require `track_partial_stock = true`, `minimum_value != null && minimum_value >= 1`, and `replenish_lead_days >= 1`, rejecting violations with HTTP 422 Unprocessable Entity without mutating records.

#### Scenario: New and existing products default to partial stock tracking disabled
- **WHEN** a product is created without specifying `track_partial_stock` or `replenish_lead_days` (or exists prior to migration)
- **THEN** product responses return `track_partial_stock: false` and `replenish_lead_days: null`

#### Scenario: Enabling partial stock tracking with valid minimum and lead days succeeds
- **WHEN** an authenticated client creates or updates a product with `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`
- **THEN** the system persists all three values and returns them on subsequent product responses

#### Scenario: Rejecting replenish_lead_days when prerequisites are missing or invalid
- **WHEN** an authenticated client submits `replenish_lead_days: 7` with `track_partial_stock: false`, or with `minimum_value: null` or `minimum_value: 0`, or submits `replenish_lead_days: 0` or `-3`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity without modifying the database

#### Scenario: Clearing minimum_value or disabling track_partial_stock requires clearing replenish_lead_days
- **WHEN** an existing product has `track_partial_stock: true`, `minimum_value: 1`, and `replenish_lead_days: 7`, and a client sends `PATCH /api/products/{id}` setting `minimum_value: null` (or `0`, or `track_partial_stock: false`) while leaving `replenish_lead_days: 7`
- **THEN** the system rejects the request with HTTP 422 Unprocessable Entity until `replenish_lead_days` is also cleared to `null`

### Requirement: Item remaining percentage tracking with auto-open and lossless undo
The system SHALL store nullable `remaining_percent` (integer `1..100`) and nullable `remaining_updated_at` (`YYYY-MM-DD`) on `Item` records. API requests (`PATCH /api/items/{id}`) setting `remaining_percent` outside `1..100` (including `0`) or passing a malformed `remaining_updated_at` SHALL be rejected with HTTP 422 Unprocessable Entity. Setting `remaining_percent` to a valid integer `1..100`:
- SHALL set `remaining_updated_at` to today's date (`YYYY-MM-DD`) when `remaining_updated_at` is omitted from the request, or store the supplied valid `remaining_updated_at` when explicitly provided (supporting Undo restoration).
- SHALL automatically set `opened_on_date` to today's date when the item is currently unopened (and apply open due-date recalculation when `disable_due_date` is `false`, including any due-date-change label reprint warnings/PDF URLs).
- SHALL broadcast updates on both inventory and `/api/shopping/events` streams.
Setting `remaining_percent` to `null` SHALL clear `remaining_updated_at` to `null` and broadcast inventory and shopping updates. Consuming an item SHALL preserve its stored `remaining_percent` and `remaining_updated_at` (ignored while consumed) so restoring the item recovers its prior partial level losslessly.

#### Scenario: Updating remaining percentage on an opened item re-anchors to today
- **WHEN** an opened item receives `PATCH /api/items/{id}` with `{"remaining_percent": 50}`
- **THEN** the server persists `remaining_percent = 50` and `remaining_updated_at = today` (`YYYY-MM-DD`), recomputes its depletion forecast, broadcasts inventory and shopping SSE events, and returns HTTP 200 with the updated item

#### Scenario: Setting remaining percentage on an unopened item auto-opens it today
- **WHEN** an unopened item receives `PATCH /api/items/{id}` with `{"remaining_percent": 75}`
- **THEN** the server sets `opened_on_date = today`, applies `default_due_days_on_open` when `disable_due_date` is `false`, persists `remaining_percent = 75` and `remaining_updated_at = today`, broadcasts inventory and shopping SSE events, and returns HTTP 200

#### Scenario: Rejecting 0 or out-of-range remaining percentage
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"remaining_percent": 0}`, `{"remaining_percent": -5}`, or `{"remaining_percent": 101}`
- **THEN** the server rejects the request with HTTP 422 Unprocessable Entity without mutating the item

#### Scenario: Clearing remaining percentage clears its anchor date
- **WHEN** a client sends `PATCH /api/items/{id}` with `{"remaining_percent": null}`
- **THEN** the server clears both `remaining_percent` and `remaining_updated_at` to `null` and broadcasts inventory and shopping SSE events

#### Scenario: Consuming and restoring preserves remaining percentage
- **WHEN** a tracked opened item with `remaining_percent = 40` and `remaining_updated_at = "2026-12-20"` is consumed and later restored (`consumed_on_date: null`)
- **THEN** the stored `remaining_percent` and `remaining_updated_at` remain intact and resume forecasting upon restore

### Requirement: Historical consumption baseline and Option A depletion forecasting
For products with `track_partial_stock = true`, the system SHALL compute a `depletion_forecast` (`estimated_remaining_percent`, `estimated_depletion_date`, `days_until_depletion`) on each opened unconsumed item and expose the soonest-depleting opened item's `depletion_forecast` on `Product` responses (returning `null` when `track_partial_stock` is `false` or when no opened item has a forecast). `Product` responses SHALL also include nullable `effective_stock_count` (a floating-point count equal to `unopened_count + sum(estimated_remaining_percent / 100)` across opened in-stock items, rounded to 2 decimal places; `null` when `track_partial_stock` is `false` or `in_stock_count` is `0`) while keeping integer `in_stock_count` unchanged.

The product's historical baseline consumption rate SHALL be derived from past consumed items of that product where `consumed_reason = 'used'` and both `opened_on_date` and `consumed_on_date` are set with `consumed_on_date >= opened_on_date` (clamping same-day duration to `1` day, and excluding `spoiled` and `missing` items), including history recorded before `track_partial_stock` was enabled:
- When the opened item has a positive effective measurement (`item -> variant -> product`) in dimension `D` and at least one eligible historical `used` item also has a positive effective measurement in dimension `D`, the system SHALL normalize matching historical items to canonical base units per day (`g`, `ml`, `m`, `ct`), take the median across recent eligible items (up to 10), and scale to the opened item's base-unit size as `baseline_pct_per_day`.
- Otherwise, the system SHALL fall back to the median `100 / max(days, 1)` (`%/day`) across eligible historical `used` items (up to 10).

For an opened tracked item anchored at `(anchor_date, anchor_percent)`—using `(remaining_updated_at, remaining_percent)` when `remaining_percent` is set (defaulting `anchor_date` to `opened_on_date` if null) or `(opened_on_date, 100)` when unset:
- When `remaining_percent` is set, `< 100`, and `elapsed_days = days(opened_on_date -> anchor_date) >= 1`, the observed rate SHALL be `(100 - remaining_percent) / elapsed_days`.
- When both baseline and observed rates exist, the blended rate SHALL be `w * observed + (1 - w) * baseline` with `w = (100 - remaining_percent) / 100`.
- When only observed rate exists (cold start on a product with no eligible consumed history), the rate SHALL be `observed`.
- When only baseline rate exists (no `%` update yet, same-day update, or `remaining_percent == 100`), the rate SHALL be `baseline`.
- When a positive `rate` exists, `estimated_remaining_percent` SHALL be `clamp(round(anchor_percent - rate * max(days(anchor_date -> today), 0)), 0, 100)`, `estimated_depletion_date` SHALL be `anchor_date + round(anchor_percent / rate)` days, and `days_until_depletion` SHALL be `days(today -> estimated_depletion_date)`.
- When no positive rate exists, `estimated_depletion_date` and `days_until_depletion` SHALL be `null` (with `estimated_remaining_percent` equal to `remaining_percent` or `100`).

#### Scenario: Tracked product exposes fractional effective_stock_count alongside integer in_stock_count
- **WHEN** a tracked product has `1` unopened item and `1` opened item with `estimated_remaining_percent: 50`
- **THEN** `in_stock_count` remains `2` while `effective_stock_count` is `1.5`
- **AND** an untracked product (or a tracked product with `in_stock_count: 0`) returns `effective_stock_count: null`

#### Scenario: Hands-free forecasting uses existing open-to-consume history
- **WHEN** a product with `track_partial_stock = true` has a past `used` 5 lb item consumed in 35 days (`1 lb/week`) and an opened 5 lb item opened 10 days ago with `remaining_percent = null`
- **THEN** the opened item's `depletion_forecast` reports approximately `71%` remaining and `estimated_depletion_date` 25 days from today without requiring any manual `%` update

#### Scenario: Cross-size measurement normalization excludes spoiled and missing items
- **WHEN** a product has a past `used` 2 lb item finished in 14 days (`2/14 lb/day`), a `spoiled` 5 lb item discarded in 2 days, a `missing` 5 lb item, and a currently opened 5 lb item opened 7 days ago
- **THEN** the baseline ignores the `spoiled` and `missing` items, normalizes the 2 lb `used` item to `lb/day` (`g/day`), and forecasts the 5 lb item to last 35 days total (`28` days left, `~80%` remaining)

#### Scenario: Option A blended recalibration weights observed usage by fraction consumed
- **WHEN** a product has a baseline rate of `35` days per unit (`~2.857%/day`), and an item opened 10 days ago is updated to `remaining_percent = 50` (`observed = 5.0%/day`, weight `w = 0.50`)
- **THEN** the blended rate equals `0.50 * 5.0 + 0.50 * 2.857...`, re-anchoring `50%` at today and shifting `estimated_depletion_date` closer accordingly

#### Scenario: Cold-start forecast works on the first unit once remaining percentage is updated
- **WHEN** a tracked product has zero prior consumed items, and its first item was opened 10 days ago and updated today to `remaining_percent = 50`
- **THEN** the observed rate of `5.0%/day` yields `estimated_remaining_percent: 50`, `days_until_depletion: 10`, and `estimated_depletion_date` 10 days from today

#### Scenario: Untracked products omit depletion forecasts
- **WHEN** a product has `track_partial_stock = false`
- **THEN** product and item responses return `depletion_forecast: null`

### Requirement: Backup-aware projected-stock auto-replenishment parity
When a product has `track_partial_stock = true`, `replenish_lead_days != null`, and `minimum_value != null && minimum_value >= 1`, the system SHALL compute `projected_stock` at `horizon = today + replenish_lead_days` as the count of unopened in-stock items plus opened in-stock items whose `estimated_depletion_date` is `null` or strictly after `horizon`. `projected_shortage` SHALL be `max(0, minimum_value - projected_stock)`. Physical `low_stock` and `low_stock_amount` SHALL continue to reflect `in_stock_count < minimum_value`, while shopping-list membership (`on_shopping_list`), effective replenishment floor (`min_needed_quantity`), and `needed_quantity` SHALL use `projected_shortage` consistently across `GET /api/products`, `GET /api/shopping`, `GET /api/shopping-list`, `GET /api/summary`, and daily shopping-list digests. Raising `remaining_percent` so `estimated_depletion_date > horizon` SHALL reversibly drop the product off the shopping list when it is neither manually pinned, quantity-overridden, nor physically below `minimum_value`.

#### Scenario: Last opened unit depleting within lead time triggers replenishment
- **WHEN** a tracked product has `minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`, and its single opened item is forecasted to deplete in `5` days
- **THEN** `projected_stock` is `0` (`< 1`), `projected_shortage` is `1`, `low_stock` remains `false`, `on_shopping_list` is `true`, and shopping-list endpoints include the product with `reason: "depleting"` and `needed_quantity: 1`

#### Scenario: Unopened backup satisfies minimum_value of 1 but not 2
- **WHEN** a tracked product has `replenish_lead_days = 7`, `1` opened item forecasted to deplete in `5` days, and `1` unopened backup (`in_stock_count = 2`)
- **THEN** with `minimum_value = 1`, `projected_stock` is `1` (`>= 1`) and the product is not auto-added (`on_shopping_list: false`)
- **AND** with `minimum_value = 2`, `projected_stock` is `1` (`< 2`) and the product is auto-added with `reason: "depleting"` and `needed_quantity: 1`

#### Scenario: Updating remaining percentage upward reversibly clears shopping list membership
- **WHEN** a non-manual tracked product (`minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`) is on the shopping list with `reason: "depleting"` and the user updates its `remaining_percent` so `estimated_depletion_date` moves to `12` days from today
- **THEN** `projected_stock` becomes `1`, `projected_shortage` becomes `0`, and `on_shopping_list` becomes `false` across catalog, shopping, shopping-list, summary, and digest views

## MODIFIED Requirements

### Requirement: Shopping list and stock status filters
The system SHALL compute stock counts from unconsumed items (`consumed_on_date IS NULL`), determine each product's `next_due_on_date` and `next_location_name` from the unconsumed item with the soonest due date (treating unset due dates last and breaking ties by first entered), identify low-stock (`in_stock_count < minimum_value`), overdue, and due-soon products, and include a product on the shopping list when `manually_added_to_shopping_list` is true, `shopping_list_quantity` is non-null, it is physically low stock, or it has a positive projected-stock shortage from partial-stock depletion forecasting (`projected_shortage > 0`). When a product has `disable_due_date = true`, the system SHALL expose `next_due_on_date: null`, `due_soon: false`, and `overdue: false` across catalog, resolve, and summary responses and determine `next_location_name` and `next_item_id` using FIFO entry order (`id ASC`).

#### Scenario: Low-stock product appears on shopping list
- **WHEN** a product has `minimum_value = 2` and 1 unconsumed item
- **THEN** the product is included in the shopping list with a low-stock shortage of 1

#### Scenario: Depleting tracked product appears under status=shopping_list without flipping physical low_stock
- **WHEN** a tracked product has `minimum_value = 1`, `replenish_lead_days = 7`, `in_stock_count = 1`, and its opened item is forecasted to deplete in 5 days
- **THEN** `GET /api/products?status=shopping_list` and `GET /api/summary` include the product in the shopping list while `low_stock` remains `false`

#### Scenario: Next location reflects soonest-due unconsumed item
- **WHEN** a product's default location is `"Pantry"` and it has two unconsumed items: item A in `"Garage"` due `2026-12-20` and item B in `"Fridge"` due `2026-12-05`
- **THEN** the product's `next_location_name` is `"Fridge"`

#### Scenario: Tie-breaking when due dates are equal or unset
- **WHEN** a product has two unconsumed items with no due date (or the same due date), with item 1 entered first in `"Kitchen"` and item 2 entered later in `"Garage"`
- **THEN** the product's `next_location_name` is `"Kitchen"` (the first item entered)

#### Scenario: Disabled due dates suppress next due, due-soon, and overdue status
- **WHEN** a product has `disable_due_date = true` and an unconsumed legacy item with `due_on_date` in the past
- **THEN** catalog, resolve, and summary responses return `next_due_on_date: null`, `due_soon: false`, and `overdue: false` for that product
- **AND** filtering products by `overdue` or `due_soon` excludes that product

### Requirement: Derived shopping-list item state
Every `ShoppingListItem` SHALL embed its product and expose reason, needed and pending quantities, pending purchase date, checked state, and optional `depletion_forecast`. For effective shortage `s` (equal to `projected_shortage` when partial-stock auto-replenish applies, otherwise physical low-stock shortage) and base need `b=max(s,shopping_list_quantity ?? (manual?1:0))`, it SHALL derive `needed=max(0,b-pending)`, `checked=pending>0`, and `on_shopping_list=manual||shopping_list_quantity!=null||s>0||pending>0`, including on the embedded product. Reason priority SHALL be `manual`, `low_stock` (when physical shortage > 0), `depleting` (when `projected_shortage` > physical shortage), `pending`, then `null`.

#### Scenario: Manual, low-stock, and combined reasons
- **WHEN** items are built for a manual-only product, a low-stock-only product, and a product that is both manual and low stock
- **THEN** their reasons are respectively `manual`, `low_stock`, and `manual`, and needed quantity subtracts pending quantity from `max(low_stock_shortage, 1 when manual otherwise 0)` without becoming negative

#### Scenario: Depleting-only product carries reason depleting and forecast metadata
- **WHEN** a tracked product is neither manual nor physically low stock nor pending, but has `projected_shortage = 1` from an item forecasted to deplete in 5 days
- **THEN** its `ShoppingListItem` has `reason: "depleting"`, `needed_quantity: 1`, `on_shopping_list: true`, and populated `depletion_forecast`

#### Scenario: Pending-only product is checked and on the list
- **WHEN** a product is neither manual nor low stock nor depleting but has pending quantity 2
- **THEN** its item has `pending_quantity: 2`, `needed_quantity: 0`, `checked: true`, `reason: "pending"`, and `on_shopping_list: true`

#### Scenario: Single-item response can be off the list
- **WHEN** a mutation returns a product with no manual flag, low-stock shortage, depleting shortage, or pending quantity
- **THEN** both the item and embedded product have `on_shopping_list: false`, `checked: false`, and `reason: null` rather than inheriting a pre-mutation value

### Requirement: Pending-aware shopping-list listing
`GET /api/shopping-list` SHALL return an `items` array containing products that are manual, low stock, depleting (`projected_shortage > 0`), or pending. It SHALL sort unchecked items before checked items, then by case-insensitive name and product ID, and SHALL return `[]` rather than null. Every listed item SHALL have `on_shopping_list: true`.

#### Scenario: List includes every membership source and excludes unrelated products
- **WHEN** the catalog contains manual, low-stock, depleting, pending-only, and unrelated products
- **THEN** the response includes the first four with complete derived fields and current product stock/category/location data, excludes the unrelated product, and uses deterministic unchecked/name/ID ordering

#### Scenario: Empty shopping list has a stable shape
- **WHEN** no product is manual, low stock, depleting, or pending
- **THEN** the endpoint returns HTTP 200 with `{"items":[]}`

### Requirement: Idempotent shopping-list removal
`DELETE /api/shopping-list/{id}` SHALL atomically delete all `shopping_cart_items` rows for that product and clear the manual flag, broadcast on `/api/shopping/events`, and return HTTP 200 with `ok:true` even when neither existed. It SHALL return `still_on_list` recomputed afterward and `reason:"low_stock"`, `"depleting"`, or `null`; an unknown product SHALL return 404.

#### Scenario: Removing manual-only or pending-only membership
- **WHEN** a product with no low-stock or depleting shortage is removed, whether its membership was manual, in cart, or both
- **THEN** manual and cart state are cleared and the response has `still_on_list:false` and `reason:null`

#### Scenario: Low stock survives removal
- **WHEN** a manually pinned low-stock product is removed
- **THEN** its manual flag and cart rows are cleared but the response has `still_on_list:true` and `reason:"low_stock"`

#### Scenario: Depleting trigger survives removal
- **WHEN** a manually pinned product with `projected_shortage > 0` and physical shortage `0` is removed
- **THEN** its manual flag and cart rows are cleared but the response has `still_on_list:true` and `reason:"depleting"`

#### Scenario: Removal retries and unknown products
- **WHEN** removal is repeated for an existing product, or requested for an unknown product ID
- **THEN** the retry returns the same successful derived result without error, while the unknown ID returns HTTP 404
