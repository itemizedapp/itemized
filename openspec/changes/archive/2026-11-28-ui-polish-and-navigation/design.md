# Design

## Context

See `proposal.md` for motivation and scope. Six targeted adjustments span the Go notification target API (`internal/notify/notify.go`) and the React web application (`Layout.tsx`, `NotificationsCard.tsx`, `SearchPage.tsx`, `ProductsPage.tsx`, `ProductDetailPage.tsx`, `ProductFormPage.tsx`, `TaxonomyPages.tsx`, `LabelPrintingPanel.tsx`).

Two architectural constraints shape the implementation:
1. The app shell (`Layout.tsx`) locks the root container to `h-dvh overflow-hidden` and scrolls page content inside `<main id="main-content" className="flex-1 overflow-y-auto ...">`. Because `<main>` is an inner scroll container rather than `window`, browser native scroll restoration does not restore scroll position across route transitions, and iOS WebKit's top-edge fixed-bar detector does not treat the statically positioned `<header>` as a fixed top bar.
2. `GET /api/notifications/targets` intentionally omits raw Web Push subscription keys (`p256dh`, `auth`) and raw endpoint URLs from `TargetSummary`, while the database already stores `dedupe_key = hex(sha256(endpoint))`.

## Goals / Non-Goals

**Goals:**
- Accurately detect whether the current browser/device is already enrolled for push notifications without exposing raw push credentials or endpoint URLs.
- Eliminate the iOS standalone PWA top scroll-edge blur overlay on the normal top header without breaking desktop sidebar layout, safe-area insets, or z-index layering (drawer, modals, bottom dock).
- Achieve visual and dimensional parity between the mobile `/search` input box and the `/` Inventory filter input box.
- Allow long product names and categories to wrap cleanly in `/products/:id` without horizontal overflow or location clutter.
- Reliably restore originating list URL (status, category, location, text filter `q`, sort order) and `<main id="main-content">` scroll position when navigating back from `/products/:id` via either the in-app Back button or browser/iOS back.

**Non-Goals:**
- Changing the notification database schema or adding new push notification endpoints.
- Refactoring the overall app shell from `h-dvh overflow-hidden` to document-level `window` scrolling (which would affect split-pane desktop layouts on Settings and Help).
- Persisting scroll positions across full browser reloads or separate tabs (in-session restoration is sufficient).

## Decisions

### 1. Detecting whether the current device is already enrolled (`push-notifications`)
- **Decision**: Add `DedupeKey string \`json:"dedupe_key"\`` to `notify.TargetSummary` (already stored on `notification_targets.dedupe_key` as `sha256(endpoint)` hex) and return it in `UpsertWebPushTarget` and `ListTargetSummaries`. On the frontend in `NotificationsCard.tsx`, when `env.isSupported` and `!demoMode`, query `navigator.serviceWorker.getRegistration("/")` → `registration?.pushManager.getSubscription()`, hash `subscription.endpoint` with `crypto.subtle.digest("SHA-256", ...)` into lowercase hex, and compare against `targets.some((t) => t.dedupe_key === localEndpointHash)`. Hide the `Enable on This Device` button when matched.
- **Why**: Comparing SHA-256 hashes keeps raw endpoint URLs and encryption keys out of API responses while giving an exact 1:1 match with the backend's own deduplication key. If the user removes the target for this device from the list, `targets` updates and `Enable on This Device` immediately reappears.
- **Alternatives considered**:
  - *Checking `localStorage` flag*: Breaks if the user removes the device from another device or if the server prunes a stale 404/410 endpoint.
  - *Exposing raw `endpoint` in `TargetSummary`*: Unnecessary exposure of push service capability URLs when `dedupe_key` already exists in the DB.
  - *Checking only `targets.length > 0`*: Wrong for multi-device users (e.g., enrolled on laptop, opening Settings on iPhone).

### 2. Fixing iOS standalone PWA top-edge blur on the normal `<header>` (`web-ui`)
- **Decision**: Position the `<header>` in `Layout.tsx` as `fixed inset-x-0 top-0 z-30 lg:static` (retaining `h-[calc(4rem+env(safe-area-inset-top))]`, `pt-[env(safe-area-inset-top)]`, solid `bg-white dark:bg-slate-900`, and no `backdrop-blur`), and add a matching top offset `pt-[calc(4rem+env(safe-area-inset-top))] lg:pt-0` on the main column wrapper (`<div className="flex min-w-0 flex-1 flex-col overflow-hidden ...">`) so the demo banner and `<main>` start immediately below the fixed header on mobile (`< lg`).
- **Why**: Modern iOS WebKit (iOS 26+) paints a top scroll-edge blur overlay in standalone PWAs unless it detects a full-width `position: fixed` (or root-sticky) opaque element anchored at `top: 0`. The mobile slide-out drawer (`fixed inset-0 z-50`) already satisfies this condition, which is why blur disappears when the drawer opens. Making `<header>` `fixed inset-x-0 top-0 z-30` on mobile (`< lg`) mirrors the drawer's geometry while keeping `z-30` below the mobile bottom dock (`z-40`), slide-out drawer (`z-50`), and modals (`z-50`), and reverting to `lg:static` on desktop where the persistent left sidebar occupies the left 256px.
- **Alternatives considered**:
  - *Converting the whole app shell to document-level scrolling with `sticky top-0`*: Invasive and breaks `splitPane` independent-scroll behavior on `/settings` and `/help`.
  - *Adding a tiny hidden 1px fixed div at `top: 0`*: Fragile against WebKit's minimum height/width sampling heuristics.

### 3. Matching mobile Search input dimensions to Inventory Filter input (`web-ui`)
- **Decision**: Restructure `SearchPage.tsx` so the outer container uses `mx-auto w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus-within:border-indigo-500` (removing the outer `p-4` and `rounded-2xl`), and the search row uses `<div className="relative flex items-center">` with `<Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600 dark:text-slate-400" />`, `<input className="w-full bg-transparent py-2 pl-9 pr-9 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none" />`, and the clear button positioned at `absolute right-3 top-1/2 -translate-y-1/2`. When `showResultsSection` is true, render `<hr className="border-slate-200 dark:border-slate-800" />` followed by a padded results container (`p-2 space-y-1`).
- **Why**: When idle/empty, the `"Search products..."` box has the exact height (`py-2` + 1px border), border radius (`rounded-xl`), icon position (`left-3`, `h-4 w-4`), text inset (`pl-9`), and focus border as `"Filter products..."` on `ProductsPage.tsx`, while preserving `<hr>` (`role="separator"`) and existing results presentation.

### 4. Wrapping title/category and removing location in Product detail header (`web-ui`, `product-detail-responsive-ui`)
- **Decision**: In `ProductDetailPage.tsx`, remove `truncate` from the product `<h2>` (using `break-words`) and category `<p>`, align the back button + title block with `items-start` (adding `mt-0.5` on the back button if needed for optical alignment), and render only `{product.category_name}` in the subtitle (removing `{product.next_location_name ? <> &bull; {product.next_location_name}</> : null}`). Keep `data-testid="product-detail-header-actions"` right-aligned on a single row (`ml-auto flex shrink-0 items-center justify-end`).
- **Why**: Long product names and deep category hierarchies remain readable without ellipses, and removing location eliminates header clutter because each item row/card below already shows its exact location path.

### 5. Preserving originating list, filters, sort order, and scroll position (`web-ui`)
- **Decision**:
  1. **URL-synced Inventory filters**: In `ProductsPage.tsx`, sync `q` and `sort` with URL `searchParams` using `{ replace: true }` (and keep local state synchronized if `searchParams` changes via sidebar links or `Clear Filters`). Omit `sort` when `"name"` (the default) and omit `q` when empty so URLs remain clean.
  2. **Originating route propagation**:
     - Pass `state: { from: `${location.pathname}${location.search}` }` whenever navigating to `/products/:id` from `ProductsPage` (mobile cards, desktop table product `<Link>`, desktop `handleRowClick`), `SearchPage` (already does this), and `LocationDetailPage` (`TaxonomyPages.tsx`).
     - In `ProductDetailPage.tsx`, pass `state={{ from: backTo }}` on the `Edit` link to `/products/:id/edit`, and in `ProductFormPage.tsx`, carry `state: location.state` when returning to `/products/:id` on save/cancel so editing a product does not lose the originating list.
     - Update `ProductDetailPage.tsx` `backLabel` cleanly (e.g., `"Back to search results"` for `/search`, `"Back to location"` for `/locations/`, `"Back to inventory"` otherwise) and keep `Link to={backTo}` (also use `backTo` for the `Esc` shortcut or keep `Layout` consistent).
  3. **Scroll position capture & restoration**:
     - Create a small module (`web/src/scrollRestore.ts`) with an in-memory `Map<string, number>` (keyed by `pathname + search`) plus helper functions `saveMainScrollPosition(key: string)` and `consumeMainScrollPosition(key: string): number | undefined` reading/writing `document.getElementById("main-content")?.scrollTop`.
     - Call `saveMainScrollPosition(currentUrl)` before navigating to `/products/:id` from `ProductsPage`, `SearchPage`, and `LocationDetailPage`.
     - In `ProductsPage` and `SearchPage` (and `LocationDetailPage`), once data is ready (`!isLoading`), check `consumeMainScrollPosition(currentUrl)` and restore `mainEl.scrollTop = savedTop` inside `requestAnimationFrame` (with direct assignment fallback when `requestAnimationFrame` is unavailable or in tests).
- **Why**: Storing scroll positions in a small keyed map handles both the in-app Back `<Link>` AND native browser / iOS swipe-back (`POP`) identically without polluting URLs or depending on `window.scrollY`. Because React Query caches list queries (`staleTime: 15_000`), returning to the list renders cached items immediately and restores scroll position smoothly without flicker.
- **Alternatives considered**:
  - *Using `navigate(-1)` for the Back button*: Fails when a user opens `/products/:id` directly via deep link or after editing a product (`/products/:id` → `/products/:id/edit` → `/products/:id`), where `-1` would loop back to `/edit`. Explicit `backTo` state with `/` fallback avoids this trap.

### 6. Label Designer mobile dropdown width and responsive element cards (`label-printing`)
- **Decision**:
  1. Constrain the Label Designer's preview size `<select>` (`aria-label="Preview label size"`) with `w-full max-w-full min-w-0 sm:w-auto` (and `min-w-0` on its flex header container), and constrain the add-element row (`flex w-full items-center gap-1.5 sm:w-auto`, `min-w-0 flex-1 max-w-full` on the `<select>`, `shrink-0` on the `+ Add` button) as well as the printer form's label size preset `<select>` (`w-full max-w-full min-w-0 sm:w-auto sm:min-w-52 sm:flex-1`) so native `<select>` intrinsic option widths at 16px iOS font size never push the card wider than the mobile viewport.
  2. In the Selected Cell Elements section of `LabelPrintingPanel.tsx`, replace the single horizontally scrolling table on mobile with the same responsive dual-layout pattern used by `ProductDetailPage`:
     - **Mobile (`md:hidden`)**: Stacked vertical cards (`space-y-2.5`), one per element (QR Code or field). Each card puts the element title and action buttons (`Move up`, `Move down`, `Delete`) on a top header row, followed by wrapped multi-line control rows (Alignment + Size + Bold, Icon + Prefix) with `min-w-0 max-w-full` so every control fits within the mobile viewport with zero horizontal scrolling.
     - **Desktop (`hidden md:block`)**: Retain the existing compact 6-column table.
- **Why**: Native `<select>` controls on iOS expand to the width of their longest `<option>` unless explicitly bounded by `max-w-full min-w-0` (especially with the 16px iOS anti-zoom font rule), and a 6-column control table cannot fit in a 375–390px phone viewport without horizontal scrolling. Stacking controls into vertical cards on `< md` matches the established mobile UX pattern in `ProductDetailPage`.
- **Alternatives considered**:
  - *Keeping `overflow-x-auto` on the table*: Explicitly rejected by the user — multi-line stacked controls are much easier to use on mobile than horizontal table scrolling.

## Risks / Trade-offs

- **[Risk] iOS WebKit scroll-edge blur heuristics can vary across iOS beta/point releases** → Mitigation: Positioning `<header>` as `fixed inset-x-0 top-0` with full viewport width, explicit `calc(4rem + env(safe-area-inset-top))` height, and solid opaque `bg-white dark:bg-slate-900` matches the exact DOM geometry of the slide-out drawer that the user confirmed has zero blur on their device.
- **[Risk] `crypto.subtle` is unavailable in non-secure contexts or older jsdom environments** → Mitigation: Push APIs themselves require a secure context (`env.isSupported` is `false` otherwise), and in `NotificationsCard.tsx` we guard `crypto.subtle` cleanly so any environment without it degrades gracefully (leaving `Enable on This Device` visible rather than throwing).
- **[Risk] Scroll restoration firing before list items finish rendering** → Mitigation: Only consume and apply the saved scroll position when `!isLoading` and `products` (or `data`) has rendered, inside `requestAnimationFrame` so the container has its full scrollable height.
- **[Risk] Existing unit tests asserting `Beverages • Fridge` in `ProductDetailPage.test.tsx` or static `<header>` classes in `Layout.test.tsx`** → Mitigation: Update those tests to match the new specs and add dedicated regression tests for each of the 5 adjustments.
