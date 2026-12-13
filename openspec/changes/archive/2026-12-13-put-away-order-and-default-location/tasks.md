# Tasks

## 1. Backend Put Away Ordering, Selective Done, and Freezer Reconciliation

- [x] 1.1 Update `loadShoppingPutAwayItems` in `internal/api/shopping.go` to order by `pa.item_id ASC` so `GET /api/shopping` returns `put_away_items` in first-printed-first label printout order; verify with `go test ./internal/api -run TestShopping`.
- [x] 1.2 Extract a shared Put Away placement and freezer-baseline reconciliation helper in `internal/api/shopping.go` used by both `handleTransferPutAwayItems` (`Set Location`) and `handleCompletePutAway` (`Default Location` / `Done`): reconcile `going_to_freezer` vs destination `is_freezer` (applying `default_due_days_on_freeze` on non-freezer-to-freezer transitions and restoring `non_freezer_due_on_date` — or `NULL` when `non_freezer_due_on_date` is empty/null — on freezer-to-non-freezer transitions), batch-reprint `per_item` labels when `due_on_date` changes, and publish `put_away_updated` + inventory SSE events; verify with `go test ./internal/api -run TestShopping`.
- [x] 1.3 Extend `handleCompletePutAway` (`POST /api/shopping/put-away/done`) in `internal/api/shopping.go` to decode optional `{ "item_ids": [...] }` (preserving backward compatibility when the body is empty or omitted to clear all remaining items) and return `{ "shopping", "placed", "remaining", "print_warnings", "pdf_urls" }`; verify with `go test ./internal/api -run TestShopping`.
- [x] 1.4 Add backend tests in `internal/api/shopping_test.go` verifying `pa.item_id ASC` Put Away ordering matching printout order, selective `item_ids` vs full `Done`, freezer-mismatch due-date updates and `per_item` label reprints in both directions (including `non_freezer_due_on_date = NULL`), and no reprints when freezer state matches; verify `go test ./internal/api -v -run TestShopping` passes.

## 2. Frontend Put Away Default Location UX and Docs

- [x] 2.1 Add `ShoppingPutAwayDoneResponse` in `web/src/api.ts` and update `web/src/pages/ShoppingPage.tsx` so both the desktop Put Away bar and the mobile 50/50 bottom dock show **`Done`** when zero items are checked and **`Default Location`** when one or more items are checked.
- [x] 2.2 Update `handleDonePutAway` in `web/src/pages/ShoppingPage.tsx` so **`Default Location`** sends `{ item_ids: selectedPutAwayIds }`, invalidates inventory queries, surfaces `print_warnings` and opens `pdf_urls`, shows `"Placed N item(s) in default location."`, and stays on the `Put Away` tab (rendering the empty state if all items were cleared), while **`Done`** (zero selected) sends an empty request, invalidates inventory queries, surfaces `print_warnings` / opens `pdf_urls`, and returns to `List`; also preserve `putAwayItems` display order when filtering selected IDs for **`Reprint Labels`**.
- [x] 2.3 Add frontend tests in `web/src/pages/ShoppingPage.test.tsx` covering desktop and mobile dock button transitions (`Done` <-> `Default Location`), partial selection staying on `Put Away`, all-items selection rendering the `Put Away` empty state, zero-selection `Done` returning to `List`, and surfacing `print_warnings` / opening `pdf_urls` from `/api/shopping/put-away/done`; verify `npm --prefix web test -- ShoppingPage.test.tsx` passes.
- [x] 2.4 Update `docs/use/shopping-mode.md` to document first-printed-first Put Away ordering and the **`Default Location`** / **`Done`** behavior; verify updated wording matches UI labels and flows.

## 3. Full Verification and Changelog

- [x] 3.1 Run `go test ./...`, `go vet ./...`, `gopls check` on Go files, `npm --prefix web test -- --run`, and `make build`, followed by `make docs-screenshots && make docs-build`, and confirm all checks, builds, screenshots, and generated docs succeed cleanly.
- [x] 3.2 Add a changelog fragment at `changelog.d/Changed/put-away-order-and-default-location.md` following `.agents/rules/changelog.md` and verify it passes `make release-check`.
