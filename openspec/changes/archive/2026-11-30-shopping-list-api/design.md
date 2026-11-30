# Design

## Context

See `proposal.md` for motivation and the three capability deltas for the external contracts.

- `internal/api/catalog.go` currently derives product stock and shopping-list fields in `loadProducts`; `getProductByID` also uses that loader. The existing `Product.OnShoppingList` value knows only manual/low-stock membership, so the new response must deliberately overwrite it with pending-aware state rather than reuse it blindly.
- `internal/api/server.go` already provides the common authenticated mux used by browser sessions and Personal API Tokens. The new resource needs no role check, token scope, or separate middleware.
- Product creation already has `productInput`, validation, normalized-name lookup, and merge-ID-safe `insertProduct`. `insertProduct` accepts the small `sqlExecer` interface implemented by both `*sql.DB` and `*sql.Tx`, which allows add-by-name find-or-create to remain atomic without another INSERT statement.
- `handleCreateItems` establishes the desired put-away pattern: load product/default location, resolve purchase and automatic due dates before the write transaction, insert a bounded batch, clear manual shopping-list state in that transaction, reload created items after commit, and call `printBatchForPurchase` plus `purchasePDFURLs`.
- Shopping Mode commit already deduplicates manual-flag clearing with `clearedProducts`; pending deletion belongs in that same per-product block. Direct item creation and purchase workflow each have one equivalent clear immediately before commit.
- SQLite migrations are embedded and run lexically in a transaction. The DB uses one open connection, so handlers must not call DB-backed helpers such as `loadProducts` or `computeProductDueDate` while holding a transaction; precompute values and reload responses after commit.
- `docs/api.md` examples execute sequentially in one in-process server. The captured `product_id`, `category_id`, and `location_id` already exist before the items section, and the preceding consume-next example leaves that product with no stock or minimum. This supports the required pending-only off-list assertion without new fixtures or changes to summary examples.

## Goals / Non-Goals

**Goals:**

- Keep one source of truth for pending-aware derivation across list and single-item responses.
- Make retry behavior explicit in request decoding and SQL updates, while serializing all related mutations in transactions.
- Reuse catalog, item-creation, due-date, and label-printing behavior without changing their existing endpoint contracts.
- Bound list loading and avoid per-product pending queries.
- Make the documented executable sequence prove partial put-away and the pending-only off-list transition.

**Non-Goals:**

- A general purchase-service refactor or changes to purchase workflow/Shopping Mode response shapes.
- Changing the existing product-level `OnShoppingList` calculation outside `ShoppingListItem`, or adding pending fields to summary/products APIs.
- Layout-aware pending state, per-user check-off, expiration inference at check-off, or idempotency keys for put-away.
- New UI, Home Assistant code, list filters, bulk operations, or server-side category/location defaults.

## Decisions

### 1. Store pending state in a product-keyed table and merge it in Go

Add `internal/db/migrations/009_shopping_list_pending.sql` with exactly the agreed columns and constraints:

```sql
CREATE TABLE shopping_list_pending (
    product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    purchased_on_date TEXT,
    created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
```

The primary key supplies the only needed index and enforces one household-shared row per product. A private Go pending struct uses zero quantity for “no row”; there is no separate checked boolean. Store UTC RFC3339 creation/update timestamps with `db.NowUTC()` and date-only purchases with `domain.DateLayout`.

For `GET /api/shopping-list`, call `loadProducts(ctx, "")`, load every pending row in one additional query into a product-ID map, and merge in Go. Filter to manual, shortage, or pending membership, then sort by checked ascending, `strings.ToLower(name)`, and ID. This preserves the existing stock/category/location aggregates and avoids N+1 pending queries. Single-item handlers may load the one product and its one pending row after their mutation, but must use the same derivation helper.

**Alternative considered:** Adding pending columns or nullable layout references to Shopping Mode was rejected because pending purchases are layout-independent and have a different lifecycle from a shopping session. SQL joins duplicating `loadProducts` were rejected because they would drift from its stock and hierarchy behavior.

### 2. Centralize pending-aware projection in `buildShoppingListItem`

Define `ShoppingListItem` with an embedded `Product` value plus `Reason *string`, `NeededQuantity int`, `PendingQuantity int`, `PendingPurchasedOnDate *string`, and `Checked bool`. Use the embedded product's existing JSON `on_shopping_list` field; do not declare a duplicate field. `buildShoppingListItem` computes:

```text
shortage = minimum_value - in_stock_count when a minimum exists and stock is below it, else 0
base_need = max(shortage, 1 when manually_added else 0)
needed_quantity = max(0, base_need - pending_quantity)
checked = pending_quantity > 0
on_shopping_list = manually_added || shortage > 0 || pending_quantity > 0
reason = manual, else low_stock, else pending, else null
```

Assign the computed on-list value to the embedded `Product.OnShoppingList` before returning. Preserve the product's existing `LowStock` and `LowStockAmount` values. Use the helper for every GET element and every PUT/POST response. DELETE uses the same post-mutation computation to populate `still_on_list` and reason, even though it returns the smaller response shape.

This explicitly handles two non-obvious states: a list element is always on-list, while a single-item response can be off-list after uncheck; and a partial put-away can clear manual membership while pending quantity keeps the product on-list.

**Alternative considered:** Hardcoding `OnShoppingList=true` for this resource was rejected because single-item responses include off-list transitions. Deriving fields independently in each handler was rejected because reason priority and needed quantity would drift.

### 3. Decode check-off by field presence and update rather than accumulate

Implement `PUT /api/shopping-list/{id}` with pointer/presence-aware request fields so absent `checked`, explicit `false`, omitted optional fields, and zero quantities are distinguishable. Reject absent/non-boolean `checked`, non-integral or out-of-range quantity, and malformed purchase dates with 422; return 404 for an unknown product.

- `checked:false`: delete any pending row and never update the product's manual flag. Commit, reload, and return the derived item.
- `checked:true`, no row: use explicit quantity or `max(base_need,1)`, explicit date or `todayUTC()`, and `auth.UserFromContext(ctx).ID` when available for `created_by_user_id`.
- `checked:true`, existing row: update only quantity/date fields present in the request, preserving creator and all omitted values. If neither is present, perform no write. Repeating a request assigns the same values rather than adding quantity.

Use a short write transaction for the pending read and insert/update so a retry cannot create a second conceptual row or race a delete. Do not hold that transaction while calling `loadProducts`; reload the response after commit.

**Alternative considered:** A toggle endpoint or `quantity += incoming` upsert was rejected because Home Assistant retries would flip state or inflate purchases. A boolean `checked` column was rejected because positive pending quantity already represents completion.

### 4. Make add-by-name a transactional find-or-pin/create operation

For `POST /api/shopping-list`, enforce exactly one request mode before writing.

- By product ID, verify the product and set `manually_added_to_shopping_list=1`; return 200 with `created:false` whether it was already pinned or not.
- By name, trim and call `findProductByNormalizedName` inside a transaction. If found, pin that ID and return 200 with `created:false`, ignoring unnecessary creation fields.
- If no name match exists, require positive category/default-location IDs and verify both records exist. Populate `productInput` with the supplied name/taxonomy, optional minimum, `LabelPrintMode:"per_item"`, and `ManuallyAddedToShoppingList:true`; validate and call `insertProduct` with the transaction. Return 201 with `created:true`.

Commit before loading the `ShoppingListItem` response. This preserves merge-safe ID assignment and prevents two name requests from intentionally creating separate products. Validation errors are 422; unknown product IDs are 404.

**Alternative considered:** Calling the public create-product handler or hand-writing an INSERT was rejected because the former is not composable/transactional and the latter bypasses merge aliases and existing validation. Guessing a category/location was rejected because integration configuration must supply those choices explicitly.

### 5. Recompute DELETE results after one atomic clear

In one transaction, verify the product exists, delete its pending row, and set its manual flag to false. Do not make either row's prior existence a success condition. After commit, reload the product with no pending state and run the shared helper. Return HTTP 200 with `ok:true`, `still_on_list` equal to the recomputed on-list value, and reason limited to `low_stock` or null. Missing products return 404.

**Alternative considered:** Returning success based on rows affected was rejected because removal must be idempotent even when both states are already absent. Treating low stock as an error was rejected because derived low-stock membership cannot be removed by this operation.

### 6. Revalidate put-away inside its item-creation transaction

Extract the narrow item INSERT loop from `handleCreateItems` into a transaction-scoped helper accepting the product ID, optional variant, location, purchase/due dates, notes, quantity, and timestamp. Reuse it in both handlers without moving either handler's status code, manual/pending clearing, or printing policy into the helper. Put-away supplies no variant.

For put-away, load the product and initial pending snapshot before the transaction, then resolve request defaults:

- quantity: full pending quantity, with explicit values restricted to 1 through the authoritative pending quantity;
- location: explicit ID or product default;
- purchase date: explicit valid date, pending date, then today UTC;
- due date: explicit valid date, with nil/empty triggering `computeProductDueDate` using the effective purchase date;
- label mode: explicit `none|single|per_item` or the product's mode;
- notes: pass through using existing item semantics.

Start the transaction and re-read pending state before inserting. Return the exact 409 response if it is gone. This second check is required even though an initial snapshot was used for defaults: a completed earlier call must never create duplicates. Create the requested items through the shared helper, update pending to `quantity-requestQuantity` or delete at zero, and clear the manual flag in the same transaction. After commit, reload created items and call the existing purchase print/PDF helpers with the effective mode. Return HTTP 200 with `items`, `print_warnings`, `pdf_urls`, and `remaining_pending_quantity`.

Label failures remain post-commit warnings, matching `POST /api/items`; they do not roll back inventory or pending state. Partial put-away still clears the manual flag, and remaining pending quantity preserves list membership.

**Alternative considered:** Making put-away idempotent with a client key was rejected because no such contract or persistence is needed; absence of pending state is the agreed duplicate guard. Calling `handleCreateItems` internally was rejected because it would clear all pending state, return 201, and obscure the atomic partial decrement. Printing before commit was rejected because failed transactions must not produce labels.

### 7. Clear pending state in every established purchase transaction

Add `DELETE FROM shopping_list_pending WHERE product_id = ?` beside the existing manual-flag clear in:

- `handleCreateItems`, before its existing commit;
- `handlePurchaseWorkflow`, before its existing commit;
- `handleCommitShoppingSession`, inside the `!clearedProducts[productID]` block so it runs once per committed product.

Keep each delete in the same transaction as item creation and manual clearing. Do not extend this behavior to transfers, opens, consumes, or the legacy manual toggle.

**Alternative considered:** A post-commit cleanup or periodic reconciliation was rejected because failures would leave stale checked-off quantities and duplicate future put-away work.

### 8. Treat capability discovery, documentation, and tests as contract surfaces

Add the five static `shopping_list.*` keys to the existing API version 1 map and exact-key discovery tests. Keep API version and application version behavior unchanged.

Add a developer-audience Shopping list section to `docs/api.md` immediately after the items examples. Document derived formulas/fields, reason priority, sorting, idempotent operations, required add-by-name taxonomy, low-stock DELETE behavior, non-idempotent put-away/409, unchanged summary behavior, and the future HACS mapping (`uid=id`, `summary=name`, completed status from `checked`, description from reason/needed quantity). Use the locked seven-step executable sequence: pin by ID, list, check quantity 2, put away 1 with no labels, uncheck to off-list, create `API Oat Milk` by name, then delete it. The partial put-away and final uncheck must occur before later summary examples add stock.

Create `internal/api/shopping_list_test.go` with HTTP-boundary tests for every scenario category in the request, including derived state combinations, ordering/empty arrays, retry safety, validation/authentication, add/create/remove, full/partial/repeated put-away, locations/dates/labels, pending-only off-list responses, and all three legacy purchase cleanup paths. Extend `internal/api/integrations_test.go` and add migration assertions for constraints/foreign keys where practical. Leave `docs/use/shopping-list.md`, summary handlers, and frontend files untouched.

**Alternative considered:** Testing only SQL state or only docs top-level keys was rejected because nested derived response fields and exact transitions need Go assertions, while the executable docs must independently prove that the published sequence works.

## Risks / Trade-offs

- **Reusing a product's pre-pending on-list value produces incorrect single-item responses** → Always overwrite it in the shared helper and test pending-only check/uncheck plus partial put-away.
- **Concurrent or repeated put-away calls can duplicate items** → Re-read pending inside the write transaction, reject absence with 409, create/decrement/clear atomically, and print only after commit.
- **Home Assistant retries can accidentally inflate quantity** → Update only supplied fields, never accumulate, and test identical retries with and without optional fields.
- **Other purchase flows can strand pending rows** → Delete pending in all three existing transactions and add one regression test per flow, including duplicate-product cart entries.
- **Single-connection SQLite can deadlock if response loading occurs inside a transaction** → Precompute due dates/default snapshots, keep transactions limited to SQL writes and authoritative pending checks, and reload after commit.
- **Initial pending snapshots can become stale before put-away commits** → Treat the transaction's pending row as authoritative for existence/quantity and keep the duplicate guard independent of the initial read.
- **Post-commit printer failure can make clients unsure whether put-away succeeded** → Preserve established purchase semantics by returning committed items and print warnings; clients must not interpret a warning as permission to retry inventory creation.
- **Executable docs can contaminate later examples** → Use `label_print_mode:"none"`, remove the remaining pending row, delete the add-by-name product, and run the docs verifier to catch sequence regressions.
- **The new table remains after a code rollback** → Use an additive migration with no destructive down step; older code ignores the table, and rolling forward again retains any pending state not cleared by purchases.

## Migration Plan

1. Deploy migration 009 with the new API. It runs automatically in a transaction at startup and does not alter existing products, items, sessions, or manual flags.
2. Existing clients and blueprints can continue unchanged. New clients should discover the `shopping_list.*` capabilities before using the endpoints.
3. No operator step, environment change, data backfill, or frontend deployment dependency is required for this API-only change.
4. Rollback may remove the new routes and cleanup statements while leaving migration 009 in place. Pending data becomes unused by older code; do not drop the table during rollback because that would discard household purchase state. A later rollout can resume from the retained rows.
5. Ship `shopping-list-put-away-ui` before announcing HACS todo support so users can resolve pending purchases from the web app as well as the API.
