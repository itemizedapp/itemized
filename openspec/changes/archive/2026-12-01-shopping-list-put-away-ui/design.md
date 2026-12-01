# Design

## Context

See `proposal.md`. The backend endpoints from `shopping-list-api` are already merged; this change is limited to the React client, user docs, and the docs screenshot pipeline. `ProductsPage` currently owns both inventory list views and the `/?status=shopping_list` view and queries `/api/products?status=shopping_list` for both. `ShoppingPurchaseModal` already contains the due-date helpers and the printer-parity behavior the new Put-Away dialog must match.

The Shopping List API has no query parameters. Its `ShoppingListItem` embeds `Product` fields plus `reason`, `needed_quantity`, `pending_quantity`, `pending_purchased_on_date`, and `checked`. The API exposes each product's default location, not every item location, so location filtering on this view is necessarily an approximation.

## Goals / Non-Goals

**Goals:**

- Isolate the Shopping List data path and UI from the legacy product-status query.
- Keep mutations small, explicit, and refresh-driven instead of optimistic.
- Share the due-date math with Shopping Mode without changing its behavior.
- Make the pending queue, empty states, 409 conflict, and printer behavior directly testable.

**Non-Goals:**

- No backend, DB, migration, or Shopping Mode changes.
- No batch put-away, sidebar badge change, new screen registration, or Help dialog.
- No generic query/filter layer for `/api/shopping-list`.

## Decisions

### Separate query path inside `ProductsPage`

The page keeps its existing `/api/products` query for inventory views but disables it when `status === "shopping_list"`, and adds a second query with key `["shopping-list"]` that is enabled only for that status. This preserves the shared toolbar, sort state, scroll restoration, and product-detail navigation while removing the legacy source from the Shopping List view.

Alternative considered: a separate route component. Rejected because the URL, scroll restoration, and toolbar are already owned by `ProductsPage`, and moving them would expand the change surface.

### Client-side filter and sort helper

Add a pure helper (co-located with the page or in a small module) with the shape `filterShoppingListItems(items, { q, categoryId, locationId })`, plus a comparator for the active `sort` value. `q` matches name, category name, and default location name case-insensitively. Category and location filters expand descendants with `collectDescendantIds` from `HierarchySelect`. The `shopping_list` sort orders unchecked before checked, then needed quantity descending, then name. The active list always excludes `checked` items, so checked ordering matters only if the helper is reused.

Alternative considered: adding query parameters to the API. Rejected by the locked API contract and unnecessary for household-sized lists.

### Page-owned mutations, presentational pending queue

`ProductsPage` owns check-off, uncheck, quantity correction, removal, and put-away result handling. A new `ShoppingListPendingSection` receives pending items and callbacks. This keeps network/error/notice state in one place and lets the section stay a focused presentational component.

Check-off and uncheck use `apiFetch` plus `invalidateInventoryQueries`; `invalidateInventoryQueries` also invalidates `["shopping-list"]`. In-flight item IDs disable only the relevant control. Errors and notices render inline with `role="alert"` or a status element instead of `window.alert`.

The active table and mobile cards reuse the existing `products-table` / `products-card-list` test IDs, with a check-off checkbox in the first column replacing bulk selection. The table header's first cell is empty; the bulk bar, select-all, merge, reclassify, and bulk delete are not rendered on this view.

### Shopping Mode remains a parallel path, tied through shared membership

Shopping Mode keeps its store-layout list, cart, commit, and transfer phases. The tie to the new pending queue is backend membership plus query invalidation, not shared UI state:

- The Shopping List check-off stores a `shopping_list_pending` row ("bought, not yet stored").
- The Put-Away endpoint converts that row into `items`, clears the manual flag, and decrements or deletes the pending row.
- Shopping Mode cart commit creates `items`, clears the manual flag, and deletes any `shopping_list_pending` row for the same product.
- Shopping Mode transfer only moves committed items, recalculates freezer due dates, and completes the session.
- Both paths call `invalidateInventoryQueries`; extending it with `["shopping-list"]` makes the Ready to put away queue refresh after Shopping Mode commit/transfer without changing `ShoppingPage`.

Shopping Mode does not subtract pending quantities when building its store-layout list; it derives need from stock, minimum, and the manual flag. As a result, an item checked off on the Shopping List can still appear in Shopping Mode, and committing it clears the pending row. That is the accepted v1 behavior for keeping Shopping Mode unchanged; the user guide should present the two paths as alternatives for the same trip rather than as synchronized carts.

### Three ordered empty states

The render branches in this exact order: empty API list → "Shopping list is empty."; non-empty API list with zero filtered items → "No items match your filters." plus Clear filters; non-empty filtered list with zero active items → "Nothing left to buy" while still rendering the pending section. This prevents the filtered-empty state from masking the pending queue.

### Due-date helper extraction

Move `addDaysISO`, `todayISO`, and `computeDefaultDueISO` into `web/src/utils/dueDate.ts` unchanged. `ShoppingPurchaseModal` imports them; no logic or JSX changes. The Put-Away dialog imports the same functions. Unit tests cover freezer precedence (`freezeDays > 0` wins when going to a freezer), calculated-days precedence over default days, default days, the empty result when no due days exist, and zero/same-day cases.

### Put-Away dialog state and recomputation

The dialog seeds quantity from `pending_quantity`, location from `default_location_id`, purchased date from `pending_purchased_on_date || todayISO()`, due date from `computeDefaultDueISO(...)`, and label mode from the product. A `dueManuallyEdited` flag stops automatic due-date recomputation after a user edit. Location and purchase-date changes recompute the default due date. The location selector is the existing `HierarchySelect` with freezer support and inline location creation posting to `/api/locations` and invalidating `["locations"]`.

On submit the dialog always includes `label_print_mode`, even when the select is hidden because `usePrintersEnabled()` is false. `ApiError` with status 409 calls `onConflict`; other failures stay in the dialog as an inline alert.

### Printer parity is owned by page-level result handling

The dialog returns the response through `onSaved`. `ProductsPage` then closes the dialog, invalidates queries, renders any `print_warnings`, opens each `pdf_urls` entry with `openPDFForPrint`, and reports remaining pending quantity. No `printersEnabled` guard wraps warning or PDF handling. Tests for `openPDFForPrint` and warnings therefore live in `ProductsPage.test.tsx`, where `onSaved` is exercised end to end.

Alternative considered: handling PDFs inside the modal. Rejected because it would duplicate Shopping Mode behavior and make the modal responsible for page-level notices.

### Removal rules

Remove renders only for `reason === "manual" && !low_stock`. Low-stock items show a non-interactive "Low stock" badge. A successful DELETE always invalidates inventory queries; when `still_on_list` is true the page explains that stock is still below its minimum. The legacy product-detail/QR toggle is untouched.

### Screenshot staging uses the authenticated Playwright request

`web/scripts/docs/screenshots.ts` stages the checked-off demo item through `page.request`, which shares the browser context's auth cookies, instead of bare `fetch`. It reads `/api/shopping-list`, selects an item with `pending_quantity === 0`, PUTs `{checked: true}`, captures the page, and always restores `{checked: false}` in a `finally` block. If staging fails, the normal list is captured.

### Tests

- `dueDate.test.ts` covers the extracted helper.
- `ShoppingPutAwayModal.test.tsx` covers defaults, freezer-aware recomputation, partial quantity, payload fields including the hidden label mode, 409 callback, and inline errors. It does not assert `openPDFForPrint` or `print_warnings`.
- `ProductsPage.test.tsx` adds a full `SHOPPING_LIST_ITEMS` fixture, migrates the two existing Shopping List tests to mock `/api/shopping-list`, and covers active/pending split, check-off/uncheck, quantity edit, Remove visibility, put-away payload/success, 409 refresh/notice, no-store-layout behavior, Start/Resume Shopping, all three empty states, and PDF/warning handling.
- `ShoppingPage.test.tsx` runs unchanged to prove the due-date extraction does not change purchase or freezer behavior.

## Risks / Trade-offs

- [Location filtering approximates item locations by default location] → Document the approximation in the design and user guide; do not imply exact per-item filtering.
- [List and pending mutations can race across devices] → Keep the UI non-optimistic; invalidate after every mutation and treat 409 as a refresh signal.
- [A checked-off item still appears in an already-open Shopping Mode list] → Document the two paths as alternatives, rely on commit clearing the pending row, and do not change Shopping Mode list derivation in this change.
- [Hidden label select could silently send `none`] → Initialize from `item.label_print_mode`, always include the field in the payload, and test the printers-disabled parity case.
- [The screenshot staging mutates demo data] → Use `page.request`, always uncheck in `finally`, and fall back to an unstaged capture on failure.
- [`ProductsPage` grows further] → Keep filtering, pending queue, and dialog in focused helpers/components; keep mutations in the page.
- [Existing `web-ui` requirement is already long] → Change only the parts needed to scope bulk actions away from the Shopping List; do not restructure the legacy requirement in this change.

## Migration Plan

No data migration or feature flag. Deploy the frontend with the merged API and refresh caches through existing query invalidation. Rolling back the frontend restores the legacy `/api/products?status=shopping_list` read; pending rows remain valid in the database.

## Open Questions

None.
