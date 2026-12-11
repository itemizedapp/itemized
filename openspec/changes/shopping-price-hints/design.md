# Design

## Context

See [proposal.md](proposal.md) for motivation. `internal/api/store_price.go` already computes per-product `PriceHistory` (`last_purchase`, `lowest_price`, normalized unit prices via `domain.CalculateUnitPrice`) on `GET /api/products/{id}`. `internal/api/shopping.go` (`loadShoppingState`) already loads all shopping list products and cart items for `GET /api/shopping`.

## Goals / Non-Goals

**Goals:**
- Compute `price_hint` for all list and cart products in `GET /api/shopping` in a single batched query (no N+1 queries per product).
- Reuse `domain.CalculateUnitPrice` so cross-store comparisons handle multi-size variants honestly.
- Keep `List` cards and cart forms clean and readable without bogus `$0.00` placeholders or tax-blind totals.

**Non-Goals:**
- Estimated trip totals on `List` or cart subtotals on `In Cart` (explicitly excluded because taxability varies by item and store).
- Historical price trend charts or multi-store spreadsheets in Shopping Mode.

## Decisions

### 1. Single batched price-hint query in `loadShoppingState`
- **Choice**: Collect the unique `product_id`s appearing on the Shopping List and In Cart, query all priced `items` (`price_cents IS NOT NULL`, `store_id` optional) joined with `variants`, `products`, and `store_layouts` ordered by `COALESCE(NULLIF(i.purchased_on_date, ''), substr(i.created_at, 1, 10)) DESC, i.id DESC`, and compute `ShoppingPriceHint` in Go memory for each product.
- **Rationale**: Avoids running `buildProductPriceHistory` N times per `/api/shopping` request and shares the same measurement fallback (`variant` then `product` via `domain.CalculateUnitPrice`).

### 2. Recent-per-store comparison with >= 10% threshold
- **Choice**: For each `product_id`, track:
  - Overall `last_purchase` (first row seen in descending date order)
  - Overall `lowest_price` (minimum `price_cents` across all rows, or lowest normalized unit price when measurements exist—specifically keeping `lowest_price_cents` consistent with `store_price.go`'s `LowestPrice` by `price_cents` for clear display alongside `Last` in the modal)
  - Latest priced purchase **per `store_id`** (`storeLatest[storeID]`)
  When `storeLayoutID != nil`:
  - Preferred reference (`last_*`) comes from `storeLatest[*storeLayoutID]` (`from_selected_store = true`), or falls back to overall `last_purchase` (`from_selected_store = false`).
  - `cheaper_store` checks every other store's `storeLatest[otherStoreID]` against `storeLatest[*storeLayoutID]` (only when the product actually has a recent price at the selected store, or also against the fallback? Specifically: comparing against the selected store's latest price when present, OR when `from_selected_store == false`, comparing against the fallback store if another store is >= 10% cheaper—Wait: if never bought at selected store, telling the user `~$4.29 · Target` + `Cheaper at Costco` is helpful too, or keeping it anchored to `last_*` is uniform and intuitive!).
  - Comparison rule: if both rows have `CalculateUnitPrice != nil` and equal `Unit`, compare `UnitPrice.Cents` (`compared_by = "unit_price"`); else if neither has a `CalculateUnitPrice` (no measurements), compare `float64(price_cents)` (`compared_by = "package_price"`); else skip that pair. Require `(ref - cand) / ref >= 0.10` (`>= 10%` savings) and pick the store with greatest savings.
- **Alternatives considered**: Comparing against `lowest_price` across all time—rejected because a 2-year-old clearance price creates noisy false-positive nudges at the grocery shelf.

### 3. UI presentation in `ShoppingPage` and `PurchaseItemForm`
- **Choice**:
  - On `List` cards: render a compact metadata line/pill only when `price_hint` is non-null (`~$4.29` or `~$4.29 · Costco`, plus a subtle `Cheaper at <Store>` pill/text when `cheaper_store != null`).
  - On `PurchaseItemForm` (used by **Add to Cart** and **Edit Cart Item**): accept an optional `priceHint` prop and display `Last: $X.XX (Store) · Lowest: $Y.YY (Store)` in muted helper text right beneath the price input.

## Risks / Trade-offs

- **Items with `store_id = NULL` (e.g., quick-added with price but no store)** → Included in overall `last_*` and `lowest_*` hints (with empty store name), excluded from `cheaper_store` candidates since there is no store to recommend.
- **Small absolute price differences on cheap items (e.g., $0.99 vs $0.89)** → The `>= 10%` threshold prevents tiny noise while surfacing meaningful percentage differences; could optionally also check absolute savings if desired, though `>= 10%` is predictable across currencies (`USD`, `JPY`, etc.).
