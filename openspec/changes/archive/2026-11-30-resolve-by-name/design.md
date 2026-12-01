# Design

## Context

See `proposal.md` for motivation. The existing pieces this design builds on:

- `domain.MatchProductSearch` scores a product name against `domain.NormalizeSearchQuery` output and a `domain.SearchKeywords` list, returning a tier (`MatchTierExact` through `MatchTierFuzzy`) plus trigram similarity. `loadProducts` already uses it for `GET /api/products?q=...`.
- `s.loadProducts(ctx, "")` returns every product with `InStockCount`, `NextDueOnDate`, `NextItemID`, `LowStock`, `LowStockAmount`, `OnShoppingList`, and resolved hierarchy names. It is the same data source used by `GET /api/summary` and product detail responses.
- The authenticated mux in `internal/api/server.go` is where read routes such as `GET /api/summary` and `GET /api/products` are registered.
- `writeJSON` and the 400 error convention used by `GET /api/items` are available for consistent responses.

`POST /api/scan/resolve` resolves QR paths, UUIDs, and barcodes and intentionally returns `kind: "unknown"` for anything else; it is not a name resolver.

## Goals / Non-Goals

**Goals:**

- Resolve a product name in one request with ranked, deterministic candidates and enough fields for `consume_item`, `add_item`, `toggle_shopping_list`, and `print_label`.
- Make ambiguity explicit so integrations can stop before a destructive action.
- Reuse existing search and stock calculation code rather than duplicating rules.

**Non-Goals:**

- No name resolution in `POST /api/scan/resolve`.
- No variant names, merge aliases, category names, or location names in matching.
- No stock-, due-date-, or shopping-list-based ranking.
- No auto-consume, auto-add, auto-create, or auto-merge.
- No schema migration, frontend work, or HACS Python code.

## Decisions

### Dedicated `GET /api/resolve` instead of extending scan resolve

`POST /api/scan/resolve` accepts an opaque input and returns a single resolved object; adding a name mode would make its response shape conditional and could change existing barcode/QR behavior. A dedicated endpoint has a stable response contract, is cacheable as a read, and leaves scan resolve untouched.

### Load all products with an empty search query

Calling `s.loadProducts(ctx, q)` would trigger its barcode branch for 8–14 digit input and would filter before the handler can compute metadata. The handler calls `s.loadProducts(ctx, "")` and applies `domain.MatchProductSearch` itself. This also guarantees the candidate stock, due-date, and shopping-list fields match `GET /api/summary`, because both use the same product-loading path.

Alternative considered: query products directly with SQL. Rejected because it would duplicate the unconsumed-item aggregation and hierarchy-name resolution that `loadProducts` already implements.

### Reuse search tiers with deterministic ID tiebreak

Ranking uses the same tier and similarity order as product search, then adds case-insensitive name and product ID tiebreaks. The ID tiebreak makes ordering stable for duplicate names, which duplicate product names can create through legacy data or direct DB insertion even though the create-product API rejects them.

`MatchProductSearch` returns `Similarity` computed against the normalized query. Sorting uses tier descending, similarity descending, `strings.ToLower(name)` ascending, then `ID` ascending.

### Compute ambiguity before applying the limit

The full ranked slice is built first, then `exact_match` and `ambiguous` are derived from the top entries, then candidates are truncated to `limit`. Otherwise `limit=1` would report `ambiguous: false` even when a second equally ranked candidate exists. `ambiguous` is only a top-tier tie signal; callers must still require `match_type == "exact"` for destructive actions.

### Non-null candidate fields

`Product.CategoryID` and `Product.DefaultLocationID` are non-null in the database, and `loadProducts` resolves hierarchy names for every product. `ResolveCandidate` therefore uses plain `int64` and `string` for these four fields instead of the `omitempty` names on `Product`, keeping the integration contract stable.

The candidate deliberately omits measurements, timestamps, and due-soon flags to focus on the HACS actions.

### Query validation

The handler trims `q` and rejects an empty value with `400 "q is required"`. It then normalizes with `domain.NormalizeSearchQuery` and rejects a normalized-empty value (punctuation-only) with `400 "q must contain at least one letter or number"`. `limit` defaults to 10 and is parsed as an integer; values outside 1–50, zero, negatives, and non-integers return `400 "invalid limit"`. These are query-parameter errors, so 400 matches `GET /api/items` rather than 422.

### Capability advertisement

`products.resolve` is added to the fixed map in `internal/api/integrations.go`. Because the endpoint lives on the authenticated mux, session cookies, Personal API Tokens, and demo-mode read access all work without extra auth code.

## Risks / Trade-offs

- **Loading every product for each resolve request** → Acceptable for a single-household catalog and required for correct summary-consistent statistics. If catalog size becomes a problem, add a targeted product-ID query later without changing the response contract.
- **Top-tier ambiguity is a heuristic** → Two fuzzy matches make `ambiguous: true` even if one is more similar; integrations are instructed to require `exact` for destructive actions, so this is safe.
- **Duplicate exact names can exist via legacy data** → Both are returned with `ambiguous: true`; the integration must ask the user or pick a deterministic ID. The endpoint never merges or mutates.
- **Numeric input is a name, not a barcode** → Callers that scan barcodes must use `POST /api/scan/resolve`. Documented explicitly to prevent silent misrouting.
- **Search behavior changes if `MatchProductSearch` changes** → Intended coupling: the new endpoint and product search stay consistent. Tests cover the tier ordering and fuzzy case.

## Migration Plan

No migration or deployment step is required. The route and capability are additive. Rolling back consists of removing the route registration, handler, capability key, tests, and docs; no stored data is affected.
