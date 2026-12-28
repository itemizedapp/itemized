# Design

## Context

See [proposal.md](proposal.md) for motivation and scope, and the delta specs under `specs/` for updated requirements.

This is a frontend-only change (`web/src/` plus docs). The Go backend continues encoding durable `<BASE_URL>/go/{i,p,l}/<id>` QR payloads and resolving integer IDs, `legacy_uuid` tokens, and merged product aliases via `POST /api/scan/resolve` with zero backend or schema changes. `ProductDetailPage` already supports `?notice=item_already_consumed` toast handling.

## Goals / Non-Goals

**Goals:**
- Preserve 100% compatibility with existing printed QR stickers (`/go/i/:id`, `/go/p/:id`, `/go/l/:id`, legacy UUIDs, and merged product aliases) by keeping `/go/:kind/:id` as a thin redirect route.
- Highlight and scroll directly to a scanned `?item=:itemId` on `ProductDetailPage` (including auto-expanding **Consumed History** when the item is in `recent_consumed`).
- Share one canonical destination URL helper (`qrPathFromScanResolution`) across both `QrActionPage` and `QuickSearch`.
- Remove the superseded quick-action UI, uncommitted `TransferModal`, and unused `qr.*` locale strings across all five locales.

**Non-Goals:**
- Changing backend endpoints, label URL format, or SQLite schema.
- Adding inline consume/open/filter controls to `LocationDetailPage`.
- Regenerating documentation screenshots (only done during `release-prepare`).

## Decisions

### 1. Single Canonical Destination Builder (`qrPathFromScanResolution`)
Update `qrPathFromScanResolution(resolved: ScanResolution)` in `web/src/utils/qrNavigation.ts`:
- `kind === "item"`: return `/products/${resolved.item.product_id}?item=${resolved.item.id}` (appending `&notice=item_already_consumed` when `resolved.item.consumed_on_date` is set).
- `kind === "product"`: return `/products/${resolved.product.id}`.
- `kind === "location"`: return `/locations/${resolved.location.id}`.
- Otherwise: return `null`.

Both `QrActionPage` and `QuickSearch` call this helper so bare UUID scans in Quick Search jump straight to the real detail page with no extra redirect hop.

### 2. Thin `QrActionPage` Redirect Resolver
Keep the `/go/:kind/:id` route in `web/src/App.tsx` and screen ID `qr-action` in `web/src/screens.ts`, but reduce `web/src/pages/QrActionPage.tsx` to a lightweight resolver:
- Validate `:kind` (`i`, `p`, `l`) and non-empty token.
- Query `POST /api/scan/resolve` with `{ input: `/go/${normalizedKind}/${token}` }`.
- When resolved, compute `target = qrPathFromScanResolution(resolved)` and render `<Navigate to={target} replace />`.
- When `:kind` is invalid, `resolved.kind === "unknown"`, `target === null`, or the request fails, render a clean flat card (`rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900/60`) with the invalid-link / not-found message and a **Back to Inventory** link (`/`).

### 3. `ProductDetailPage` Deep-Link Highlight (`?item=<itemId>`)
In `web/src/pages/ProductDetailPage.tsx`:
- Parse `highlightedItemId`: read `searchParams.get("item")`, accepting only strictly positive integer strings (`/^\d+$/`). Ignore invalid or non-positive values (`null`).
- **In-stock match** (`items.some((it) => it.id === highlightedItemId)`):
  - Set `data-highlighted="true"` on the matching desktop table row and mobile card, and apply a visible indigo accent highlight (`ring-2 ring-inset ring-indigo-500/70 bg-indigo-50/70 dark:ring-indigo-400/70 dark:bg-indigo-500/15`, or combining cleanly with selection state).
- **Consumed match** (absent from `items`, present in `recentConsumed`):
  - Track a `useRef<string | null>(null)` keyed by `${id}:${highlightedItemId}` so **Consumed History** auto-expands once on entry without overriding a later manual collapse.
  - Set `data-highlighted="true"` and visible indigo highlight accent on the matching `consumed-history-item-${it.id}` row beside its **Restore** button.
- **Scroll into view**:
  - Track a `useRef<string | null>(null)` keyed by `${id}:${highlightedItemId}` and call `el?.scrollIntoView?.({ behavior: "smooth", block: "center" })` once after data loads (and after **Consumed History** expands when applicable). Guard with optional chaining so jsdom tests without `scrollIntoView` run cleanly.

### 4. Cleanup of Superseded Quick-Action Code & Locales
- Remove the superseded uncommitted `web/src/components/TransferModal.tsx` and `web/src/components/TransferModal.test.tsx` created for the earlier quick-action redesign.
- Remove `transferModal.*` and unused `qr.*` keys from `web/src/locales/{en,de,fr,es,nl}.json`, keeping only:
  - `qr.loading`
  - `qr.invalidLinkTitle`
  - `qr.invalidLinkDescription`
  - `qr.notFound.*`

## Risks / Trade-offs

- **[Risk] Extra click when scanning a location QR to consume an item** -> Mitigation: Clicking an item on `LocationDetailPage` goes straight to `/products/:id`, and **Audit** remains one click in the header — trading a redundant hidden UI for one consistent app experience.
- **[Risk] Older consumed items beyond the 20-item `recent_consumed` limit won't appear in Consumed History** -> Mitigation: The `?notice=item_already_consumed` toast still displays clearly with no error state.
- **[Risk] `QuickSearch` or `qrNavigation` unit tests asserting `/go/{i,p,l}/:id`** -> Mitigation: Update `web/src/utils/qrNavigation.test.ts` and check `web/src/components/QuickSearch.test.tsx` to assert direct `/products/:id` and `/locations/:id` destinations.
- **[Risk] Locale key drift when pruning `qr.*`** -> Mitigation: Prune all five locale files programmatically in lockstep and verify with `cd web && npx tsx scripts/i18n/check.ts`.
