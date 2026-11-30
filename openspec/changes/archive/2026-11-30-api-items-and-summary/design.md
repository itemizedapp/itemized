# Design

## Context

See `proposal.md` for motivation and the capability deltas for the external contracts.

- `internal/api/items.go` owns item persistence/read helpers, including `queryItems` and hierarchy-aware location naming. `internal/api/server.go` uses method-aware routes on the authenticated mux, so `GET /api/items` can be registered beside the existing `POST /api/items` without changing item mutations.
- `GET /api/summary` is built from `loadProducts` in `internal/api/catalog.go`. Its single stock-stat query scans unconsumed items in FEFO order and uses the first row per product for `next_due_on_date` and `next_location_name`; selecting the ID from that same row avoids N+1 queries and internal disagreement.
- Date-only item lifecycle fields are nullable SQLite text, while `created_at` is an RFC3339 string. `internal/domain` already provides `DateLayout` and strict `ParseDate`; filters need calendar-date validation, not timezone conversion. Item locations are nullable and may need hierarchy-aware names.
- There is no Go application-version symbol today. The release-managed version lives in `web/package.json`; production wiring must expose it deliberately and the Docker Go build stage currently copies only `web/embed.go` and `web/dist`.
- Personal API Tokens already pass through the same protected-route authentication path as browser sessions. Discovery needs no new auth service, token scope, or administrator check.
- `docs/api.md` is a developer-audience document with executable examples verified by `internal/docsverify`; its `capabilities` frontmatter may cover the forthcoming `integration-discovery` capability before archive. The existing user-audience integrations guide can carry concise setup guidance without another Settings screen declaration.

## Goals / Non-Goals

**Goals:**

- Use one parameterized item query plus the existing single location-hierarchy load, with no per-item queries, and preserve deterministic FEFO behavior across item listing and summary targeting.
- Keep response contracts explicit and additive, with dedicated integration-facing response types where necessary.
- Make discovery static and inexpensive: no database read, runtime detection probe, or new configuration.
- Verify old response shapes as well as the new behavior.

**Non-Goals:**

- Pagination, arbitrary sort options, full item history export, or additional item fields beyond the specified integration contract.
- A general-purpose entity/name-resolution API or any write action associated with `next_item_id`.
- Version negotiation, per-user capabilities, token scopes, HACS/blueprint code, Ingress, or web UI changes.

## Decisions

### 1. Register a separate item GET handler with a dedicated integration projection

- **Choice**: Register `authed.HandleFunc("GET /api/items", s.handleListItems)` in `internal/api/server.go` and implement the handler/query builder in `internal/api/items.go`. Reuse `queryItems` for its non-nil slices and hierarchy-aware location map, then project to a dedicated response struct containing exactly the documented fields.
- **Filtering**: Default `status` to `in_stock`; support `in_stock`, `consumed`, and `all`. Model status solely as consumption state (`in_stock` includes opened units), with `opened_on_date` carrying open state. Validate IDs as positive integers and combine all supplied predicates with `AND`. Unknown but well-formed IDs naturally produce an empty list rather than a 404.
- **Dates**: Validate bounds with `domain.ParseDate`/`domain.DateLayout` and compare stored date text with `due_on_date >= due_after` and `due_on_date <= due_before`. Any bound excludes NULL/empty due dates. Reject malformed dates and reversed ranges with HTTP 400; do not attach a timezone or use the current date.
- **Ordering and serialization**: Order by NULL/empty due dates last, `due_on_date ASC`, then item `id ASC`. Preserve nullable `location_id`; emit `location_name` as the hierarchy path or null when no location exists. Normalize NULL/empty due/opened values to JSON null, keep date-only fields distinct from RFC3339 `created_at`, and return `{"items":[]}` for no matches.
- **Alternative considered**: Serializing the persistence-facing `Item` directly was rejected because it contains unrequested fields and omits some empty names. Joining locations separately in a new hand-rolled scanner was also rejected in favor of the existing hierarchy-aware helper; it performs one location load and one item query, never per-item lookups.

### 2. Carry the next item ID through the existing aggregate without exposing it elsewhere

- **Choice**: Add `id` to the existing stock-stat `SELECT` in `loadProducts`, record it as `nextItemID` in the local `stockStat` only for the first FEFO row per product, and copy it to internal-only `Product.NextItemID *int64` with `json:"-"`. Map that pointer in `toSummaryProduct` to `SummaryProduct.NextItemID *int64` with `json:"next_item_id"` and no `omitempty`.
- **Consistency**: Capturing the ID alongside the current date/location scan preserves the aggregate's exact behavior, including treating both NULL and empty due dates as unset and breaking ties by item ID. Test differing, equal, and unset dates. A shopping-list product with no unconsumed units leaves the pointer nil and serializes JSON `null`.
- **Compatibility**: Do not change summary filtering, counts, sorting, or old struct field types. The `json:"-"` aggregate field prevents accidental expansion of `GET /api/products`; only `SummaryProduct` gains a JSON key.
- **Alternative considered**: Querying the next item once per summary product was rejected because it recreates the N+1 server-side pattern this API is intended to remove. A separate unordered ID lookup was also rejected because it could disagree with the displayed date and location.

### 3. Serve static integration metadata through the authenticated mux

- **Choice**: Add `internal/api/integrations.go` and register `GET /api/integrations` on the authenticated mux. Return top-level `api_version: "1"`, `app_version`, and `capabilities` as `map[string]bool` containing `items.list`, `summary.read`, and `summary.next_item_id`, all `true`.
- **Application version**: Embed `web/package.json` alongside the frontend in `web/embed.go` and expose a `web.AppVersion()` helper returning its release-managed `version` verbatim (for example `"1.2.5"`, without `v`). Add `Server.AppVersion`; assign it from `web.AppVersion()` in `cmd/itemized/main.go`, use `"dev"` when blank/unavailable for in-process servers, and add `COPY web/package.json ./web/package.json` to the Docker Go build stage. Keep `NewServer` signature unchanged.
- **API versioning**: Define API version as a server constant rather than deriving it from the application release. Capability presence/true values are the feature-detection mechanism; absent or false keys mean unavailable, so clients need not infer features from release numbers.
- **Authentication**: Rely on the existing `requireAuthMiddleware`/`RequireAuth` path; do not add role checks, token changes, or a separate integrations secret. Normal demo-mode authentication behavior remains unchanged.
- **Alternative considered**: Build-time ldflags were rejected because local, CI, and Docker builds do not share version injection today and would require broader release-workflow changes. Importing `web` from `internal/api` was rejected to avoid coupling the API package to frontend assets; `main` performs the wiring instead. A public endpoint or nested per-feature versions are unnecessary for this foundation.

### 4. Test contracts at the HTTP boundary and verify documentation

- Add table-driven API tests with consumed, opened, dated, undated, multi-product, and multi-location fixtures. Cover each filter alone and in combination, both inclusive boundaries, invalid input, stable ordering, empty arrays, and unauthenticated requests.
- Exercise `/api/integrations` with both a real `itm_...` token and cookie authentication; set a known `Server.AppVersion` and assert the exact top-level keys, capability keys, version values/types, and development fallback. Keep member access enabled.
- Assert `next_item_id` against known FEFO fixtures in every applicable summary array and null for an out-of-stock shopping-list product. Decode old summary fields separately to confirm their keys, values, and JSON types remain unchanged; also guard against exposing `next_item_id` through product endpoints. Do not rely on docs `expect-keys` for this nested field.
- Extend `docs/api.md` with field/filter tables, explicit date-versus-timestamp semantics, verified `http run` examples, and `integration-discovery` frontmatter coverage. Add concise guidance to `docs/configure/api-tokens-and-integrations.md` while keeping it below 600 words and retaining its leading screenshot/user audience. Rebuild generated help/README output, run docs checks, and add `changelog.d/Added/api-items-and-summary.md` with no upgrade note.

## Risks / Trade-offs

- **A second FEFO expression can drift from existing behavior** → Reuse the established predicate/order where practical and include equal-date, null-date, and consume-next consistency fixtures.
- **An internal aggregate field could accidentally alter another endpoint** → Mark it `json:"-"`, use a dedicated summary DTO, and add response-shape regression tests.
- **Date-only values could be shifted by eager timestamp parsing** → Validate exact calendar dates and compare them directly; never attach a timezone to due/opened dates.
- **Legacy empty or malformed stored date text can violate clean date semantics** → Treat NULL/empty due dates as undated for filtering and ordering, preserve other stored values without attempting a data migration, and cover normal ISO values plus empty dates in tests.
- **Unpaginated `status=all` can grow with household history** → Keep the default limited to in-stock units and encourage narrow filters; defer pagination rather than adding an unrequested contract now.
- **Capability booleans can become stale as features evolve** → Keep them centralized beside the handler, test exact keys, and require future feature changes to update the capability contract deliberately.

## Migration Plan

There is no database or configuration migration. Deploy is additive: existing clients can ignore the new summary key and need not call the new routes. Rollback can remove the new GET behaviors and summary field without data reversal; clients that have started requiring `items.list` or `summary.next_item_id` must use discovery and degrade before rollback.
