# Proposal

## Why

Households already record store and price history on items via Shopping Mode and Match Receipt, but that data is currently invisible on the `/shopping` workspace. Surfacing per-item historical price context and meaningful cross-store deal nudges right on Shopping List cards and cart price inputs helps shoppers judge whether a shelf price is a good deal—without adding misleading tax-blind trip or cart totals.

## What Changes

- Compute lightweight, read-only `price_hint` metadata for shopping list and cart products in `GET /api/shopping` across active and consumed priced items (zero database migrations).
- Surface last-paid price context on `/shopping` `List` cards: when a store is selected, show the last price at that store (or fall back to the most recent price anywhere with its store name) plus a quiet `"Cheaper at <Store>"` nudge when another store's most recent price is at least 10% lower; when no store is selected, show the most recent price and store name without cross-store nudges.
- Display a muted historical price reference (`Last` and `Lowest`) beside the price input inside **Add to Cart** and **Edit Cart Item** (`PurchaseItemForm`) when price history exists.
- Explicitly omit trip/cart subtotals because taxability varies by item and jurisdiction.

## Capabilities

### New Capabilities
<!-- No standalone new capability needed; extends shopping-mode and store-and-price-tracking. -->

### Modified Capabilities
- `shopping-mode`: Expose optional `price_hint` metadata in `GET /api/shopping` and render per-item shelf deal hints on `List` cards and in cart price entry forms (without trip or cart totals).
- `store-and-price-tracking`: Define cross-store recent price comparison rules (comparing each store's most recent priced purchase using normalized unit prices when canonical units match, raw package prices when neither has measurements, and skipping incomparable cases).

## Impact

- **Database**: None (uses existing `items.store_id`, `items.price_cents`, `variants`, `products`, and `store_layouts` tables).
- **Backend API**: `internal/domain/price.go`, `internal/api/shopping.go`, `internal/api/store_price.go`, `internal/api/shopping_test.go`, `internal/api/store_price_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/pages/ShoppingPage.tsx`, `web/src/components/shopping/PurchaseItemForm.tsx`, `web/src/pages/ShoppingPage.test.tsx`.
- **Docs**: `docs/api.md`, `docs/use/shopping-mode.md`, `docs/use/shopping-list.md`.
