# Design

## Context

See [proposal.md](./proposal.md) for motivation. In the current codebase (`internal/demo/seed.go`):
- `Seed(ctx, tx, now)` runs inside a single SQLite transaction at startup and on every hourly demo reset.
- `insertProduct` and `insertVariant` only insert `volume_*` and `weight_*` columns (`count_value` / `count_unit` are omitted, even though migrations `018_count_measurement.sql` added them).
- Three volume-measured products (`Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish`) pass `"fl oz"` with a space instead of `"fl_oz"`, which `domain.CalculateUnitPrice` (`internal/domain/price.go`) fails to match, returning `nil`.
- `GET /api/products/{id}/price-history` (`internal/api/store_price.go`) filters `3m` using `now.AddDate(0, -3, 0)` (~89–92 days depending on month) and `1y` using `now.AddDate(-1, 0, 0)` (~365–366 days).
- `buildShoppingPriceHints` compares each store's **most recent** priced `Item` purchase when emitting `cheaper_store` (>= 10% normalized unit-price savings).

## Goals / Non-Goals

**Goals:**
- Provide realistic 16–18 month multi-store pricing across all 14 store-bought products using deterministic UTC-relative dates (`today.AddDate(0, 0, days)`).
- Showcase every shipped price-analytics capability: 3 colored store series, `3M` / `1Y` / `All` range switching, Unit Price vs. Item Price flips across pack sizes, imperial <-> metric conversion (`oz` <-> `100g`), shrinkflation, mixed trend directions (`up`, `down`, `steady`), `Lowest` / `Near lowest` deal badges, grouped multi-quantity rows, product-level measurement fallback (`Salsa, Fresh`), count-based unit pricing (`ct`), and cross-store Shopping List `cheaper_store` hints.
- Keep existing product names (15 standardized LLM names), active stock counts, status distributions (`In Stock`, `Due Soon`, `Overdue`, `Opened`, `Low Stock`), rolling-average due date on `Milk, Whole`, and `Leftovers` intact.

**Non-Goals:**
- No SQLite schema changes or migrations.
- No changes to price analytics math (`internal/domain/price.go`, `internal/api/store_price.go`) or frontend chart components (`PriceHistoryChart.tsx`, `PriceHistorySection.tsx`).
- No screenshot regeneration during implementation (screenshots are regenerated only during `/release-prepare`).

## Decisions

### 1. Three Seeded Stores
Seed three stores in `store_layouts`:
1. **`Neighborhood Market`** (keeps existing aisle layout category ordering and `Cleaning` exclusion) — primary local grocery store, standard package sizes, baseline/higher unit prices.
2. **`Valley Bulk Club`** (no layout rules) — warehouse club carrying larger multi-packs, club bags, family cartons, and bulk tins/refills at higher register prices (`Item Price`) but lower normalized unit prices (`Unit Price`).
3. **`Corner Co-op`** (no layout rules) — specialty/organic/imported grocer carrying mid-size or metric packs (e.g., `Imported Fusilli 500 g Bag`, organic broth, specialty coffee) to create clear 3-line charts and varied store comparison cards.

*Alternative considered*: Keeping 2 stores. Adding `Corner Co-op` creates 3 distinct chart polylines and avoids making every comparison binary while keeping store summary cards compact (3 cards fit cleanly in the responsive 2-column grid).

### 2. Seed Helper Extensions & Canonical Unit Fixes (`internal/demo/seed.go`)
- **Fix `"fl oz"` -> `"fl_oz"`** on `Stock, Chicken`, `Water, Sparkling`, and `Soap, Dish` (both products and variants).
- **Add `cntVal *float64` and `cntUnit *string`** to `productSeed`, `insertProduct`, and `insertVariant`, persisting `count_value` and `count_unit` so `Paper Towels` (`6 ct`, `12 ct`) resolves canonical `"ct"` unit prices.
- **Add a compact consumed-history helper** (e.g., `historyPurchase` struct with `qty`, `purchasedDaysAgo`, `lifeDays` / `consumedDaysAgo`, `storeID`, `variantID`, `priceCents`) that loops `qty` times to insert consumed `items` rows with `name = NULL`, `purchased_on_date`, `due_on_date`, and `consumed_on_date`.
  - Why: Keeps `seed.go` concise and readable across ~220–260 historical items without duplicating `insertItem` boilerplate, and guarantees `purchased_on_date <= consumed_on_date < today` and SQL `NULL` in `items.name`.

### 3. Safe Date-Window Bucketing for `3M`, `1Y`, and `All`
Because `parsePriceHistoryRange` computes `3m` via `now.AddDate(0, -3, 0)` (89–92 days) and `1y` via `now.AddDate(-1, 0, 0)` (365–366 days) depending on the calendar month/leap year when a reset occurs:
- Place **`All`-only** entries at **`-520` to `-380` days** (always strictly older than 1 year).
- Place **`1Y`-only** entries at **`-350` to `-100` days** (always inside `1y` and strictly outside `3m`).
- Place **`3M`** entries at **`-85` to `-2` days** (always inside `3m`).

This avoids calendar boundary flakiness on any reset date throughout the year.

### 4. Complete 15-Product Dataset Plan

All active unconsumed items keep the existing counts, locations, opened/overdue/due-soon states, low-stock thresholds, manual shopping flags, and notes from `internal/demo/seed.go`, updated only to attach realistic `variantID`, `storeID`, and `priceCents` where applicable:

| Product | Variants (Measurement) | Active Items (Unchanged Counts) | History Span & Cadence | Price Analytics Story |
|---|---|---|---|---|
| **Milk, Whole** | `1 Gallon Jug` (`1 gal`, BC `004190007561`), `Half Gallon Carton` (`64 fl_oz`, BC) | 1 × `1 Gallon Jug` (Fridge, opened, due `+2d`) | ~13 dates (`-500d..-6d`), >=3 in `3M`, 3 stores | Unit vs Item price flip (`64 fl_oz` cheaper at register, higher `/ fl_oz`); latest 3 consumed maintain ~9–10d intervals for rolling-avg due date |
| **Spinach, Baby** | `5 oz Clamshell` (`5 oz`), `16 oz Club Tub` (`16 oz`) | 1 × `5 oz Clamshell` (Crisper, due `+3d`) | ~10 dates (`-490d..-4d`), >=3 in `3M`, 3 stores | Seasonal price variation; `16 oz Club Tub` bulk unit discount vs `5 oz` clamshell |
| **Yogurt, Greek** | `Plain 32 oz Tub` (`32 oz`, BC `089470001004`), `Plain 24 oz Tub` (`24 oz`) | 1 × `Plain 24 oz Tub` (Fridge, opened, due `+2d`) | ~10 dates (`-505d..-9d`), >=3 in `3M`, 3 stores | **Shrinkflation**: older `32 oz` tubs (`$5.49–$5.99`, `~$0.17–$0.19/oz`) vs recent `24 oz` tubs (`$5.29`, `$0.22/oz`) -> `↑ Unit price up` despite lower register price |
| **Stock, Chicken** | `Low Sodium 32 fl_oz Carton` (`32 fl_oz`, BC `005100001251`), `Organic 48 fl_oz Carton` (`48 fl_oz`) | 1 overdue+opened (Fridge) + 2 (Pantry) | ~9 dates (`-510d..-20d`), >=2 in `3M`, 3 stores | Fixes `"fl oz"` bug; **steady** unit-price trend across 3 stores |
| **Salsa, Fresh** | *None* (product fallback `16 oz`) | 1 overdue+opened (Fridge) | ~9 dates (`-480d..-12d`), >=3 in `3M`, `Neighborhood Market` & `Corner Co-op` | Proves unit prices & charts work via product-level measurement fallback without variants |
| **Pasta, Whole Grain** | `Penne 16 oz Box` (`16 oz`, BC `007680828009`), `Spaghetti 16 oz Box` (`16 oz`, BC `007680828008`), `Imported Fusilli 500 g Bag` (`500 g`) | 2 Penne + 1 Spaghetti (Pantry) | ~10 dates (`-515d..-15d`), >=3 in `3M`, 3 stores | **Imperial <-> metric conversion** (`16 oz` converted to `100g` / `500 g` converted to `oz` on unified axis) |
| **Oil, Olive, Extra Virgin** | `500 ml Bottle` (`500 ml`), `750 ml Bottle` (`750 ml`), `1 L Bulk Tin` (`1 l`) | 1 × `750 ml Bottle` (Pantry, opened, purchased `-40d`) | ~7 dates (`-520d..-40d`), **1 in `3M`**, >=3 in `1Y`/`All`, 3 stores | Slower-moving pantry item: `3M` shows single-purchase prompt; `1Y`/`All` show `100ml` bulk tin savings |
| **Beans, Black** | `15 oz Can` (`15 oz`, BC `003940001614`), `29 oz Family Can` (`29 oz`) | 4 × `15 oz Can` (Pantry, purchased `-30d` at `Valley Bulk Club`) | ~9 dates (`-500d..-30d`), >=3 in `3M`, multi-qty `×4`/`×6` batches | Grouped multi-quantity entries; **downward trend + `Lowest` deal badge** |
| **Berries, Mixed** | `16 oz Bag` (`16 oz`), `48 oz Club Bag` (`48 oz`) | 2 × `48 oz Club Bag` (Freezer) | ~9 dates (`-510d..-25d`), >=3 in `3M`, 3 stores | Seasonal summer dip vs winter peak + **`Near lowest` deal badge** |
| **Beef, Ground** | `1 lb Pack` (`1 lb`), `3 lb Family Pack` (`3 lb`) | 3 × `1 lb Pack` (Chest Freezer, note preserved) | ~11 dates (`-515d..-14d`), >=3 in `3M`, 3 stores | Gradual **inflation (`↑ Unit price up`)**; `3 lb` pack consistently beats `1 lb` per `oz` |
| **Paper Towels** | `6-Roll Pack` (`6 ct`), `12-Roll Mega Pack` (`12 ct`) | 1 × `6-Roll Pack` (Storage Shelf, `minValue: 2`) | ~9 dates (`-510d..-10d`), >=2 in `3M`, 3 stores | **Count (`ct`) unit pricing** + Shopping List `cheaper_store` (`Valley Bulk Club` >= 10% cheaper per `ct` vs `Neighborhood Market` latest) |
| **Water, Sparkling** | `Lime 12-Pack` (`12 fl_oz`, BC `001299310101`, `default_qty: 12`), `Grapefruit 16 fl_oz Can` (`16 fl_oz`) | 2 × `Lime 12-Pack` cans (Pantry, `minValue: 4`) | ~10 dates (`-495d..-12d`), >=3 in `3M`, grouped `×12` batches | Fixes `"fl oz"` bug + grouped `×12` entries + Shopping List `cheaper_store` (`Valley Bulk Club` >= 10% cheaper per `fl_oz`) |
| **Coffee, Whole Bean** | `12 oz Roaster Bag` (`12 oz`), `2 lb Club Bag` (`2 lb`) | 1 × `12 oz Roaster Bag` (Pantry, opened, `manualShop: true`) | ~11 dates (`-520d..-14d`), >=3 in `3M`, 3 stores | Rising unit prices (`↑ Unit price up`) + Shopping List `cheaper_store` (`Valley Bulk Club` >= 10% cheaper per `oz`) |
| **Soap, Dish** | `24 fl_oz Bottle` (`24 fl_oz`), `56 fl_oz Refill Jug` (`56 fl_oz`) | 2 × `24 fl_oz Bottle` (Kitchen, purchased `-20d`) | ~7 dates (`-505d..-20d`), **1 in `3M`**, >=3 in `1Y`/`All`, 3 stores | Fixes `"fl oz"` bug; slower-moving household item (`3M` single-purchase note), large refill jug unit savings |
| **Leftovers** | *None* | 3 named items (`Chicken Tortilla Soup`, `Beef Chili`, `Roasted Vegetable Lasagna`) | Unpriced | Homemade items (`use_item_names = true`), exact dates preserved |

### 5. Shopping List `cheaper_store` Guarantee
`buildShoppingPriceHints` compares each store's **latest** priced item. For all three Shopping List products (`Coffee, Whole Bean`, `Paper Towels`, `Water, Sparkling`), `Neighborhood Market`'s latest purchase will be at a standard smaller pack price and `Valley Bulk Club`'s latest purchase will be >= 15% cheaper per normalized unit (comfortably above the 10% threshold), ensuring `GET /api/shopping?store=<Neighborhood Market>` reliably surfaces `cheaper_store` hints.

## Risks / Trade-offs

- **Seed row volume increases (~30 -> ~240 `items` rows)** → Single-transaction inserts in SQLite still execute in a few milliseconds, well within startup and hourly demo reset budgets.
- **Rolling-average due date drift on `Milk, Whole`** → Keep `Milk, Whole`'s 3 most recent consumed items with ~10-day purchase-to-due / purchase-to-consume spans (`dueDays = 10`) so `use_average_for_due_date` behavior remains realistic and unchanged.
- **Existing test assertions on `internal/demo/demo_test.go`** → Preserve all 15 exact product names, `Leftovers` dates/search behavior, and `Neighborhood Market` / `Valley Bulk Club` checks while extending assertions to cover `Corner Co-op`, valid canonical units, multi-range histories, variant counts, and Shopping List hints.
