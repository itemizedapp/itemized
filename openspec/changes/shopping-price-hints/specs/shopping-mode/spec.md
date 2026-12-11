# Spec Delta

## ADDED Requirements

### Requirement: Shopping list price hints and shelf deal awareness
`GET /api/shopping` SHALL attach an optional `price_hint` to each list and cart item (`null` when unpriced), preferring the selected store's latest price or falling back to the latest price anywhere, and surfacing `cheaper_store` only when a store is selected and another store is `>= 10%` cheaper. `/shopping` SHALL render these hints on `List` cards and in cart price forms without displaying trip or cart totals.

#### Scenario: List card shows store-specific price and cheaper-store nudge when store is selected
- **WHEN** store `"Whole Foods"` is selected on `/shopping` and a list product was most recently bought at `"Whole Foods"` for `$5.99` (`16 oz`) and most recently bought at `"Costco"` for `$6.40` (`32 oz`, `$0.20 / oz` vs `$0.37 / oz`)
- **THEN** `GET /api/shopping?store_layout_id=<wholeFoodsId>` includes `price_hint` with `from_selected_store: true`, `last_price_cents: 599`, and `cheaper_store` naming `"Costco"` with `compared_by: "unit_price"`
- **AND** the `List` card displays `~$5.99` and a subtle `"Cheaper at Costco"` hint (without any trip or cart total)

#### Scenario: List card falls back to another store's last price when never bought at selected store
- **WHEN** store `"Trader Joe's"` is selected on `/shopping` and a list product has never been purchased at `"Trader Joe's"` but was last purchased at `"Aldi"` for `$3.49`
- **THEN** `price_hint` returns `from_selected_store: false`, `last_price_cents: 349`, `last_store_name: "Aldi"`, and the `List` card displays `~$3.49 · Aldi`

#### Scenario: Unfiltered Shopping List shows last price and store without cross-store nudges
- **WHEN** no store is selected on `/shopping` and a list product was last purchased at `"Costco"` for `$3.99`
- **THEN** `price_hint` returns `cheaper_store: null` and the `List` card displays `~$3.99 · Costco` without a `"Cheaper at ..."` nudge

#### Scenario: Product without price history shows no placeholder price
- **WHEN** a product on `/shopping` has no priced `items`
- **THEN** `price_hint` is `null` and the `List` card and cart modals render cleanly without `$0.00` or empty price badges

#### Scenario: Cart modals display historical price reference while editing shelf price
- **WHEN** a user opens **Add to Cart** or **Edit Cart Item** for a product with `last_price_cents: 399` (`"Costco"`) and `lowest_price_cents: 349` (`"Aldi"`)
- **THEN** the price field displays a muted reference line showing the last paid and lowest recorded prices alongside their stores
