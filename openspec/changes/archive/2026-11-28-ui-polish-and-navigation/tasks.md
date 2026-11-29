# Tasks

## 1. Hide "Enable on This Device" When Already Enrolled

- [x] 1.1 Add `DedupeKey string \`json:"dedupe_key"\`` to `notify.TargetSummary` in `internal/notify/notify.go` (populating it in `UpsertWebPushTarget` and `ListTargetSummaries`) and update `internal/notify/notify_test.go` and `internal/api/notifications_test.go` to verify `dedupe_key` is returned without exposing raw keys (`go test ./internal/notify/... ./internal/api/...`).
- [x] 1.2 Add `dedupe_key` to `NotificationTarget` in `web/src/api.ts` and update `web/src/components/NotificationsCard.tsx` to read the browser's active `PushSubscription`, hash `subscription.endpoint` with SHA-256, and hide the `Enable on This Device` button when a matching target exists in `targets` (re-showing it immediately if that target is removed). Update `web/src/components/NotificationsCard.test.tsx` to cover enrolled, unenrolled, and post-removal states (`npm --prefix web test -- src/components/NotificationsCard.test.tsx`).

## 2. Eliminate iOS Standalone PWA Top Header Blur

- [x] 2.1 Update `web/src/components/Layout.tsx` so `<header>` uses `fixed inset-x-0 top-0 z-30 lg:static` (preserving `h-[calc(4rem+env(safe-area-inset-top))]`, `pt-[env(safe-area-inset-top)]`, solid `bg-white dark:bg-slate-900`, and no `backdrop-blur`) and add matching top offset `pt-[calc(4rem+env(safe-area-inset-top))] lg:pt-0` on the main column wrapper so content and demo banner sit cleanly below the header on mobile. Update `web/src/components/Layout.test.tsx` to verify the fixed mobile header classes, desktop static override, and non-blurred opaque surface (`npm --prefix web test -- src/components/Layout.test.tsx`).

## 3. Match Mobile Search Input Dimensions to Inventory Filter Input

- [x] 3.1 Update `web/src/pages/SearchPage.tsx` so the `"Search products..."` box uses the same `rounded-xl`, `py-2 pl-9 pr-9`, `left-3` search icon, and focus-border dimensions/styling as the `"Filter products..."` input in `web/src/pages/ProductsPage.tsx`, while keeping `<hr>` (`role="separator"`) and results rendering below when a query is present. Add a regression test in `web/src/pages/SearchPage.test.tsx` verifying the input and container sizing classes match (`npm --prefix web test -- src/pages/SearchPage.test.tsx`).

## 4. Product Detail Header Wrapping and Location Removal

- [x] 4.1 Update `web/src/pages/ProductDetailPage.tsx` to remove `truncate` from the product name `<h2>` (using `break-words`) and category `<p>`, align the back button and title stack cleanly (`items-start`), and remove the location (`• {product.next_location_name}`) from the header subtitle while keeping action buttons right-aligned on a single row. Update `web/src/pages/ProductDetailPage.test.tsx` to verify long names/categories wrap without `truncate` and location is omitted from the header (`npm --prefix web test -- src/pages/ProductDetailPage.test.tsx`).

## 5. Product Detail Back Navigation with Filter and Scroll Retention

- [x] 5.1 Create `web/src/scrollRestore.ts` with `saveMainScrollPosition(key)` and `consumeMainScrollPosition(key)` targeting `#main-content` (`scrollTop`), and sync `q` and `sort` in `web/src/pages/ProductsPage.tsx` with URL `searchParams` (`replace: true`), keeping local input/sort state synchronized when `searchParams` changes via sidebar links or `Clear Filters`.
- [x] 5.2 Pass `state: { from: `${location.pathname}${location.search}` }` and call `saveMainScrollPosition` when navigating to `/products/:id` from `ProductsPage` (mobile cards, desktop product links, desktop row clicks), `SearchPage`, and `LocationDetailPage` (`web/src/pages/TaxonomyPages.tsx`); preserve `from` state across `/products/:id/edit` in `ProductDetailPage.tsx` and `ProductFormPage.tsx`; and restore saved scroll position in `ProductsPage`, `SearchPage`, and `LocationDetailPage` once list data is loaded. Add tests in `web/src/pages/ProductsPage.test.tsx` and `web/src/pages/SearchPage.test.tsx` verifying shopping-list + filter + sort + scroll-position retention on Back (`npm --prefix web test -- src/pages/ProductsPage.test.tsx src/pages/SearchPage.test.tsx`).

## 6. Label Designer Mobile Layout Without Horizontal Scrolling

- [x] 6.1 Update `web/src/components/settings/LabelPrintingPanel.tsx` to constrain the Preview label size `<select>`, add-element `<select>`/`+ Add` row, and printer label-size preset `<select>` with `max-w-full min-w-0` (`w-full sm:w-auto`), and render the Selected Cell Elements section as stacked multi-line vertical cards on mobile (`md:hidden`) while retaining the 6-column table on desktop (`hidden md:block`). Add/update tests in `web/src/pages/SettingsPage.test.tsx` verifying mobile card controls, desktop table, and constrained dropdown classes (`npm --prefix web test -- src/pages/SettingsPage.test.tsx`).

## 7. Verification

- [x] 7.1 Run full Go verification: `go test ./...`, `go vet ./...`, and `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), fixing any reported diagnostics.
- [x] 7.2 Run full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and verify zero test or TypeScript/build failures.
