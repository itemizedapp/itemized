# Tasks

## 1. Database Schema & Domain Helpers

- [x] 1.1 Add `internal/db/migrations/008_shopping_mode.sql` creating `store_layouts`, `store_layout_categories`, `shopping_sessions` (with partial unique index enforcing one active session per layout), `shopping_session_dismissals`, `shopping_cart_items`, and `shopping_session_committed_items`; verify via `go test ./internal/db/...` that migrations apply cleanly on fresh and upgraded databases.
- [x] 1.2 Add domain helpers in `internal/domain` for computing effective staged cart due dates (applying `default_due_days_on_freeze` over entered/default non-freezer due dates when `going_to_freezer` is true) and resolving tree-aware Store Layout category ordering and parent-exclusion inheritance; verify with unit tests in `internal/domain/domain_test.go`.

## 2. Store Layout & Shopping Session Backend API

- [x] 2.1 Implement Store Layout CRUD handlers (`GET/POST /api/store-layouts`, `GET/PATCH/DELETE /api/store-layouts/{id}`) accessible to any authenticated user, including active session summary per layout and HTTP 409 guard when deleting a layout with an active session; verify with API tests covering member/admin access, hierarchy exclusions, and delete conflict.
- [x] 2.2 Implement in-memory Go stdlib SSE broker on `Server` and `GET /api/shopping/sessions/{id}/events` streaming `session_updated`, `phase_changed`, and `session_closed` events with flush and keepalive pings; verify with Go HTTP streaming tests confirming multi-subscriber delivery and clean disconnect.
- [x] 2.3 Implement Shopping Session lifecycle, dismissal, and staged cart endpoints (`GET /api/shopping/sessions/active`, `POST /api/shopping/sessions` auto-join/create, `GET /api/shopping/sessions/{id}` with grouped shopping list and progress counts, `POST/DELETE .../dismiss`, `POST/PATCH/DELETE .../cart` supporting unknown-barcode new-product catalog creation, and `POST .../cancel`); verify with API tests covering auto-join, partial-quantity progress, dismissal isolation, unknown-barcode product creation, and cancel leaving inventory untouched.
- [x] 2.4 Implement atomic commit and deferred batch label printing (`POST /api/shopping/sessions/{id}/commit`) creating `items` rows with `default_location_id` and effective due dates, clearing `manually_added_to_shopping_list`, batch-printing to network printers and/or returning a consolidated `browser_pdf` URL, transitioning to `transferring`, and rejecting concurrent commits with HTTP 409; verify with API and label-printing tests.
- [x] 2.5 Implement Transfer Mode and completion endpoints (`POST /api/shopping/sessions/{id}/transfer`, `POST /api/shopping/sessions/{id}/complete`) honoring each item's staged `going_to_freezer` baseline to avoid spurious freeze/thaw reprints, auto-completing when zero untransferred items remain, and supporting early completion; verify with API tests covering freezer/non-freezer baseline scenarios and auto-complete.
- [x] 2.6 Update API documentation in `docs/` for the new Store Layout and Shopping Mode endpoints and verify `go test ./internal/docsverify/...` passes.

## 3. Frontend Shopping Mode & Store Layout UI

- [x] 3.1 Add TypeScript API types and helpers in `web/src/api.ts` for Store Layouts, Shopping Sessions, SSE subscription hook with fallback refetch, and navigation route registration in `web/src/App.tsx` and `web/src/screens.ts`; verify TypeScript compilation (`npm --prefix web run build` or `tsc`).
- [x] 3.2 Add Shopping Mode entry points: a prominent "Start Shopping" / "Resume Shopping" button on the Shopping List view and a sidebar navigation link in `web/src/components/Layout.tsx` displaying a live active-session badge; verify with Vitest tests in `web/src/components/Layout.test.tsx` and `web/src/pages/ProductsPage.test.tsx`.
- [x] 3.3 Build the Shopping Mode layout selector and shared Store Layout editor (create/edit/delete layouts, drag/reorder or move categories, toggle excluded categories across the category tree, and show active-session auto-join indicators); verify with Vitest tests covering layout creation, ordering, and exclusions.
- [x] 3.4 Build Phase 1 (Shopping) UI: category-grouped shopping list with partial-quantity progress (`in_cart / needed`), per-session dismiss + collapsible undoable Dismissed section, barcode scan + tap-to-buy purchase sheet (reusing UPC/AI new-product creation and adding the `going_to_freezer` toggle defaulted from `default_location.is_freezer`), running Cart list with edit/remove, Cancel Trip action, and Finish Shopping (& Print) button respecting `printers_enabled`; verify with Vitest tests.
- [x] 3.5 Build Phase 2 (Transferring) UI: synced list of untransferred committed items grouped/selectable individually with default-location hints, location QR scanner and location picker (plus one-tap confirm default), consolidated `browser_pdf` opening on commit, auto-exit when empty, and early-exit "Done" button; verify with Vitest tests.
- [x] 3.6 Add contextual help documentation for Shopping Mode and Store Layouts and verify `npm --prefix web test -- --run` passes (including `docs-check.test.ts`).

## 4. End-to-End Verification

- [x] 4.1 Run full Go verification: `go test ./...`, `go vet ./...`, and `gopls check` on all modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), fixing any reported diagnostics.
- [x] 4.2 Run full frontend test suite and production build (`npm --prefix web test -- --run && npm --prefix web run build`) and verify zero errors.

## 5. Post-Review Fixes & Drawer Refinements

- [x] 5.1 Fix SQLite single-connection nested-row deadlock in `loadShoppingSessionDetail` and `loadShoppingCartItems` (close `*sql.Rows` before running per-product rolling-average queries) and add a regression test in `internal/api/shopping_test.go` rejoining an active session with `use_average_for_due_date = true` products in the cart and shopping list; verify via `go test ./internal/api/...`.
- [x] 5.2 Replace the separate barcode + purchase modals with a right-side Shopping Scan / Add drawer matching `ScannerDrawer` (`"Scan barcode or type to search..."`, live product search, unknown-barcode and name-based new-product creation), center `StoreLayoutEditorModal` (`flex items-center justify-center`), and pre-populate the Due Date input with the product's computed default due date; verify with updated Vitest tests in `web/src/pages/ShoppingPage.test.tsx`.
- [x] 5.3 Re-run full verification (`go test ./...`, `go vet ./...`, `gopls check` on modified Go files, `npm --prefix web test -- --run`, and `npm --prefix web run build`) and verify zero errors.

## 6. UI Polish

- [x] 6.1 Remove the duplicate `"Search catalog products"` input in `ShoppingPurchaseModal.tsx` by wiring live product search directly to `BarcodeScanner`'s `"Scan barcode or type to search..."` input (via optional `onInputChange` on `BarcodeScanner`), remove the "Live synced" / Wi-Fi indicator from the Shopping Mode header in `ShoppingPage.tsx`, and move the Transfer Mode target location bar below the untransferred items list; verify with updated Vitest tests in `web/src/pages/ShoppingPage.test.tsx`.
- [x] 6.2 Re-run frontend tests and production build (`npm --prefix web test -- --run && npm --prefix web run build`) and verify zero errors.

## 7. Sidebar Placement, Mobile Dock Takeover & Screenshots

- [x] 7.1 Move the **Shopping Mode** sidebar link between **Scan / Action** and **Quick Search** in `web/src/components/Layout.tsx` (remaining visible in the mobile drawer) and add a `MobileDockContext` allowing active Shopping Mode sessions in `web/src/pages/ShoppingPage.tsx` to take over the mobile bottom nav bar with **Scan / Add Item** and **Finish Shopping & Print** (or **Finish Shopping**), updating tests in `web/src/components/Layout.test.tsx` and `web/src/pages/ShoppingPage.test.tsx`.
- [x] 7.2 Add Shopping Mode screenshot capture(s) to `web/scripts/docs/screenshots.ts`, run `npm --prefix web run docs:screenshots`, embed the new screenshot(s) in `docs/use/shopping-mode.md`, and run `npm --prefix web run docs:build && npm --prefix web run docs:check`.
- [x] 7.3 Re-run full verification (`go test ./...`, `go vet ./...`, `npm --prefix web test -- --run`, and `npm --prefix web run build`) and verify zero errors.

## 8. Demo Mode Reset & Seeding

- [x] 8.1 Add the six Shopping Mode tables (`shopping_session_committed_items`, `shopping_cart_items`, `shopping_session_dismissals`, `shopping_sessions`, `store_layout_categories`, `store_layouts`) to `internal/demo/manager.go` (`resetLocked`) in foreign-key-safe order, seed a sample Store Layout in `internal/demo/seed.go`, and add a regression test in `internal/demo/demo_test.go` verifying layouts and active sessions are wiped and re-seeded cleanly on `Manager.Reset`; verify via `go test ./internal/demo/...`.
- [x] 8.2 Re-run full Go verification (`go test ./...`, `go vet ./...`, `gopls check` on modified Go files) and verify zero errors.
