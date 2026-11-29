# Proposal

## Why

Several mobile and PWA polish issues degrade day-to-day usability: the Push Notifications card still shows "Enable on This Device" even when the current device is already enrolled, iOS standalone PWA mode still renders a system blur overlay over the non-fixed top header bar, the mobile Search input box is noticeably taller and bulkier than the Inventory filter box, the Product detail header truncates long product names/categories while displaying redundant location info, and pressing Back on a Product detail page resets the user to the default `In Stock` view instead of returning to their originating list with active filters and scroll position intact.

## What Changes

- **Push Notifications enrollment state**: Expose a non-sensitive endpoint fingerprint (`dedupe_key`, the existing SHA-256 hash of the Web Push endpoint) in notification target summaries so the Settings UI can detect whether the current browser/device's active PushSubscription is already enrolled and hide the "Enable on This Device" button when it is.
- **iOS PWA top header blur fix**: Position the mobile top `<header>` as `fixed` at `top: 0` spanning the full viewport width with an opaque background (with matching top offset on the main column below it) so iOS WebKit registers it as the app's fixed top bar—just like the mobile slide-out drawer—and suppresses the top scroll-edge blur effect.
- **Mobile Search input parity**: Align the dimensions, padding, border radius, and icon layout of the `"Search products..."` input box on `/search` with the `"Filter products..."` input box on the Inventory tab (`/`).
- **Product detail header layout**: Allow long product names and category hierarchies in the `/products/:id` header to wrap cleanly onto multiple lines instead of truncating with ellipses, and remove the location from the header subtitle (since each in-stock item below already displays its own location).
- **Product detail back navigation with filter & scroll retention**: Sync Inventory text filter (`q`) and sort (`sort`) parameters into URL query params, pass the originating route when opening `/products/:id` (from Inventory lists, Search, and Location detail views, and preserve it across `/products/:id/edit`), and capture/restore the `<main id="main-content">` scroll position when returning via the Product detail Back button or browser back navigation.
- **Label Designer mobile layout without horizontal scrolling**: Constrain the Label Designer's preview size and add-element dropdowns within the viewport width on mobile (`w-full max-w-full min-w-0`), and render the selected cell's elements as stacked multi-line cards on mobile (`< md`) instead of a horizontally scrolling table (retaining the table on desktop `>= md`).

## Capabilities

### New Capabilities

_(None — all changes refine existing capabilities.)_

### Modified Capabilities

- `push-notifications`: Hide the "Enable on This Device" enrollment action when the current device's active Web Push subscription is already enrolled, backed by exposing `dedupe_key` on target summaries.
- `web-ui`: Use a fixed opaque mobile top `<header>` to prevent iOS PWA top-edge blur; match `/search` input dimensions to the Inventory filter input; allow wrapping and omit location in the `/products/:id` header; preserve originating list route, filters, sort order, and scroll position when navigating back from `/products/:id`.
- `product-detail-responsive-ui`: Update the `/products/:id` header layout requirement so product names and categories wrap instead of truncating and location is omitted from the header subtitle.
- `label-printing`: Ensure the Label Designer preview size dropdown and selected-cell elements fit cleanly within mobile viewports by wrapping controls onto multiple lines in stacked element cards without horizontal scrolling.

## Impact

- **Backend (Go)**: `internal/notify/notify.go` (`TargetSummary` adds `dedupe_key` JSON field and populates it in `UpsertWebPushTarget` and `ListTargetSummaries`) and `internal/api/notifications_test.go` / `internal/notify/notify_test.go`.
- **Frontend (React / TypeScript)**:
  - `web/src/api.ts` (`NotificationTarget` type adds `dedupe_key`)
  - `web/src/components/NotificationsCard.tsx` (+ tests)
  - `web/src/components/Layout.tsx` (+ tests)
  - `web/src/pages/SearchPage.tsx` (+ tests)
  - `web/src/pages/ProductsPage.tsx` (+ tests)
  - `web/src/pages/ProductDetailPage.tsx` (+ tests)
  - `web/src/pages/ProductFormPage.tsx` & `web/src/pages/TaxonomyPages.tsx` (passing/preserving `from` navigation state)
  - `web/src/components/settings/LabelPrintingPanel.tsx` (+ `web/src/pages/SettingsPage.test.tsx`)
  - Lightweight scroll-position restoration helper (e.g., `web/src/scrollRestore.ts`).
