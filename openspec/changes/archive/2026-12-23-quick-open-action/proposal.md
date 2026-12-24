# Proposal

## Why

For pantry and cooking staples such as oils, vinegars, herbs, and spices, opening an unopened container is often a more frequent action than consuming one (GitHub issue #92). Currently, inventory product lists (`ProductsPage`) only offer an inline `Consume` quick action, and the product list bulk bar has no `Open` action—forcing users to drill into product detail or scan a QR label just to record that a container was opened.

## What Changes

- Expose `unopened_count` on `Product` responses (`GET /api/products` and `GET /api/products/{id}`), counting in-stock items that have not been opened yet.
- Add `POST /api/products/{id}/open-next` to open the soonest-due unopened, unconsumed item of a product (FEFO order, FIFO when `disable_due_date` is enabled, tie-broken by oldest `id`), recalculating `due_on_date` when configured, triggering due-date-change label reprints and returning `pdf_urls`/`print_warnings`, and returning `previous` state for Undo.
- Add an inline **`Open`** quick action (`PackageOpen` icon) to the left of **`Consume`** on inventory product lists (desktop trailing actions column and mobile product card footer) whenever `quick_actions_enabled` is true and `unopened_count > 0` (even when `default_due_days_on_open` is unset). Hide **`Open`** when `unopened_count === 0` so **`Consume`** stays vertically aligned across rows.
- Generalize the 8-second Undo toast on `ProductsPage` so undoing an `Open` restores both `previous.opened_on_date` and `previous.due_on_date` via `PATCH /api/items/{id}`, while opening any returned `pdf_urls` for printing and surfacing any `print_warnings`.
- Add bulk **`Open`** (`PackageOpen` icon) at the top of the Stock group inside `ProductsBulkBar`'s `More` overflow menu (desktop popover and mobile upward sheet) whenever at least one selected product has `unopened_count > 0`, with partial-failure retention, dismissible floating bottom error toast, label printing/warnings, and batch Undo—keeping `Open` reachable on Stock lists even when `quick_actions_enabled` is `false`.
- Keep Account Settings as the existing `Enabled | Disabled` segmented control (no per-action customization), updating `quickActionsDescription` to mention `Open`, `Consume`, and `Add to Cart`, adding new localized strings across all 5 locales (`en`, `de`, `es`, `fr`, `nl`), and updating user and API documentation.

## Capabilities

### New Capabilities
<!-- None; this extends existing catalog and web UI behaviors. -->

### Modified Capabilities
- `inventory-catalog`: Add `unopened_count` to product responses and add `POST /api/products/{id}/open-next` for opening the next-due unopened in-stock item.
- `web-ui`: Add inline `Open` quick action with Undo and label reprint handling on inventory product lists, add bulk `Open` to the `ProductsBulkBar` `More` overflow menu, and update Account Settings `Quick Actions` helper copy.

## Impact

- **Backend**: `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/server.go`, and Go API tests (e.g., `internal/api/quick_open_test.go` or `internal/api/quick_consume_test.go`).
- **Frontend**: `web/src/api.ts`, `web/src/pages/ProductsPage.tsx`, `web/src/components/ProductsBulkBar.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`, and frontend unit tests (`web/src/pages/ProductsPage.test.tsx`, `web/src/components/ProductsBulkBar.test.tsx`, `web/src/pages/SettingsPage.test.tsx`).
- **Docs**: `docs/use/inventory-and-expiration.md`, `docs/configure/settings.md`, `docs/configure/accounts-and-sso.md`, `docs/api.md`, and `docs/configure/api-tokens-and-integrations.md`.
- **Database / Migrations / Env Vars**: None.
