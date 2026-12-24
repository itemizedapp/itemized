# Proposal

## Why

Users bulk-adding new items in scanning mode currently have to change **Label Mode** away from the hardcoded `per_item` default on every single new product (itemizedapp/itemized#90). In addition, households with multiple printers configured have no way to choose a household default or per-user default printer—every print job broadcasts to all enabled printers simultaneously (itemizedapp/itemized#93).

## What Changes

- **Household default label print mode (new products only, #90)**:
  - Add an admin-configured `default_label_print_mode` setting (`"per_item"`, `"single"`, or `"none"`, defaulting to `"per_item"`) stored in the existing `settings` table and exposed on `GET /api/settings` and `GET /api/auth/status`.
  - Apply it as the backend fallback whenever a new product is created without an explicit `label_print_mode` (`POST /api/products`, `POST /api/workflows/purchase`, `POST /api/shopping/cart`, and `POST /api/shopping-list`).
  - Initialize frontend new-product flows (`ScannerDrawer` and `/products/new`) from `default_label_print_mode`, and fix the **"Create new product instead"** reset in `ScannerDrawer` so it resets `purchasePrintMode` to `default_label_print_mode` instead of retaining an LLM-matched product's mode.
  - Keep existing products authoritative: purchasing or reviewing an existing product continues to pre-fill from `product.label_print_mode`, and editing `/products/:id/edit` preserves the stored value.
- **Single-printer routing with household default and per-user override (#93)**:
  - **BREAKING (behavior change for multi-printer setups)**: Replace broadcasting every print job to all enabled printers with routing each print trigger to **one** resolved printer:
    1. Authenticated user's `users.default_printer_id` (if set, exists, enabled, and allowed by policy)
    2. Household `settings["default_printer_id"]` (if set, exists, enabled, and allowed by policy)
    3. First enabled, policy-allowed printer (`ORDER BY id ASC`)
  - Add nullable `users.default_printer_id` (`REFERENCES printers(id) ON DELETE SET NULL`) via SQLite migration `027_user_default_printer.sql`, exposed on `User` and writable via tri-state `PATCH /api/auth/account` in local and Home Assistant modes.
  - Store the household `default_printer_id` in `settings` (`GET/PATCH /api/settings`), clearing it automatically when that printer is deleted via `DELETE /api/printers/{id}`.
  - Expose `default_printer_id` and a sanitized `available_printers` list (omitting `endpoint` so LAN addresses remain admin-only) on `GET /api/auth/status` only when authenticated (or in demo mode).
  - Enforce `DisableNetworkPrinters` across `available_printers`, printer resolution, and `default_printer_id` updates (HTTP 403 when selecting a network printer while disabled).
- **Settings UI and documentation**:
  - Add a **Label Printing Defaults** card in **Settings → Label Printing** (Admin) with **Default Label Print Mode** (always visible) and **Household Default Printer** (shown when 2+ enabled, allowed printers exist), plus a subtle `Default` badge on the household default printer row.
  - Add a **Default Printer** selector in **Settings → Account** (shown only when `available_printers.length >= 2`) allowing any user to inherit the household default or pick a personal default printer.
  - Localize all new UI strings across `en`, `de`, `es`, `fr`, and `nl` and update `docs/configure/label-printing.md`.

### Non-Goals

- Per-printer label template mapping (noted in #93 as a potential future enhancement).
- Per-device (`localStorage`) printer selection or `"remember last used"` print mode.
- Environment variable overrides for `default_label_print_mode` or `default_printer_id`.
- Overriding an existing product's saved `label_print_mode` during scanning sessions.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `label-printing`: Add household `default_label_print_mode` for new products, household/per-user `default_printer_id` resolution with single-printer routing, replace the `Server-side print alongside browser_pdf` broadcast scenario, update the hidden-mode fallback when `printers_enabled` is `false`, and enforce `DisableNetworkPrinters` on `available_printers` and default printer updates.
- `barcode-scanning`: Update `Streamlined Purchase workflow` so new-product initialization (including **"Create new product instead"** after an LLM match) uses `default_label_print_mode` while existing products continue to pre-fill from `product.label_print_mode`.
- `user-auth`: Add per-user `default_printer_id` preference on `User` and `PATCH /api/auth/account`, plus authenticated-only `default_printer_id` and sanitized `available_printers` on `GET /api/auth/status`.
- `web-ui`: Add requirements for the **Label Printing Defaults** card (with `Default` printer badge) in **Settings → Label Printing** and the conditional **Default Printer** selector in **Settings → Account**.

## Impact

- **Database**: New migration `internal/db/migrations/027_user_default_printer.sql` adding nullable `default_printer_id` FK column to `users` (`ON DELETE SET NULL`).
- **Backend**: `internal/auth/auth.go`, `internal/api/server.go`, `internal/api/workflows.go`, `internal/api/catalog.go`, `internal/api/shopping.go`, `internal/api/shopping_list.go`, `internal/api/items.go` (plus tests).
- **Frontend**: `web/src/api.ts`, `web/src/pages/SettingsPage.tsx`, `web/src/components/settings/LabelPrintingPanel.tsx`, `web/src/components/settings/AccountPreferencesPanel.tsx`, `web/src/components/ScannerDrawer.tsx`, `web/src/pages/ProductFormPage.tsx`, and locale files `web/src/locales/{en,de,es,fr,nl}.json` (plus Vitest tests).
- **Docs & Release**: `docs/configure/label-printing.md` (rebuilt via `make docs-build` and checked via `make docs-check`) and a changelog fragment under `changelog.d/Added/label-printing-defaults.md` with an `Upgrade note:`.
- **Behavioral impact**: Multi-printer households that previously had both a LAN printer and a `browser_pdf` printer enabled will now route each print to only the single resolved printer (user default → household default → first enabled allowed printer). Settings **Test Print** continues to target the explicitly selected printer ID.
