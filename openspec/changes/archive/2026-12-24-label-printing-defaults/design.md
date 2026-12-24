# Design

## Context

See `proposal.md` for motivation (GitHub issues #90 and #93).

Today in the codebase:
- `label_print_mode` defaults to hardcoded `"per_item"` in `internal/api/catalog.go` (`productInput.validate`), `internal/api/shopping_list.go` (quick-create), `web/src/components/ScannerDrawer.tsx` (initial state, `resetSubState`, unknown barcode, text search), and `web/src/pages/ProductFormPage.tsx` (`/products/new`). Additionally, clicking `"Create new product instead"` in `ScannerDrawer` after an LLM match leaves `purchasePrintMode` set to the matched product's mode.
- Printer dispatch in `internal/api/workflows.go` (`printBatchToActivePrinters`, `browserBatchPDFURLs`, `browserMixedBatchPDFURLs`) loops over all enabled printers, broadcasting every print job to every enabled printer (including simultaneously sending a network job and returning `pdf_urls` for `browser_pdf`).
- `GET /api/printers` is admin-only and includes raw LAN `endpoint` addresses.
- Settings follow a clear three-tier pattern: household `settings` table (`GET/PATCH /api/settings`, surfaced via `GET /api/auth/status`), per-user `users` columns (`PATCH /api/auth/account` in local and Home Assistant modes, matching `theme`, `quick_actions_enabled`, and `language`), and device-local `localStorage` (not used here).
- SQLite `PRAGMA foreign_keys = ON` is enforced on connections in `internal/db/db.go`. The latest migration is `026_printer_rotation.sql`.

## Goals / Non-Goals

**Goals:**
- Provide a household `default_label_print_mode` applied strictly to new products (backend fallbacks and frontend defaults).
- Route every non-test label print trigger to **one** resolved printer using `user default -> household default -> first enabled allowed printer`.
- Let `member` and `admin` users pick a personal default printer without exposing admin-only printer endpoints/addresses or unauthenticated printer metadata.
- Keep `DisableNetworkPrinters`, Demo Mode, Home Assistant Mode, and printer deletion/disable handling consistent and safe.

**Non-Goals:**
- Per-printer label template associations (future work).
- Per-device `localStorage` printer overrides or `"remember last used"` print mode.
- Environment variable overrides (`DEFAULT_LABEL_PRINT_MODE`, `DEFAULT_PRINTER_ID`).
- Overriding an existing product's stored `label_print_mode` during scanning sessions.

## Decisions

### 1. Storage: `settings` table for household defaults, `users.default_printer_id` migration for per-user override
- Household defaults live in the existing `settings` key-value table:
  - `default_label_print_mode`: `"per_item"` (default when absent), `"single"`, or `"none"`.
  - `default_printer_id`: decimal integer string, or absent/deleted when unset.
- Per-user override uses a new migration `internal/db/migrations/027_user_default_printer.sql`:
  ```sql
  ALTER TABLE users ADD COLUMN default_printer_id INTEGER REFERENCES printers(id) ON DELETE SET NULL;
  ```
- **Why**: Mirrors `default_language` + `users.language` directly. Zero extra tables, automatic cleanup on printer deletion via SQLite `ON DELETE SET NULL`, and works automatically across API token calls without threading a `printer_id` header/param through every print endpoint.
- **Alternative considered**: `localStorage` per-device printer selection. Rejected because it requires passing a printer selector on every print-capable API call and doesn't work for Personal API Tokens or sync across a user's devices.

### 2. Single-printer resolution helper (`resolveTargetPrinter`)
- Centralize printer resolution in `internal/api/workflows.go`:
  - `listAllowedEnabledPrinters(ctx)` returns enabled printers ordered by `id ASC`, filtering out non-`browser_pdf` drivers when `s.DisableNetworkPrinters` is `true`.
  - `resolveTargetPrinter(ctx)` inspects `auth.UserFromContext(ctx)`:
    1. If `u != nil && u.DefaultPrinterID != nil`, return that printer if present in `listAllowedEnabledPrinters(ctx)`.
    2. If household `settings["default_printer_id"]` parses to a positive int, return that printer if present in `listAllowedEnabledPrinters(ctx)`.
    3. Return the first printer in `listAllowedEnabledPrinters(ctx)` (deterministic `ORDER BY id ASC`), or `nil` if none exist.
- Update `printBatchToActivePrinters`, `browserBatchPDFURLs`, and `browserMixedBatchPDFURLs` to use `resolveTargetPrinter(ctx)`:
  - If resolved printer is `nil`, do nothing.
  - If resolved printer driver is `browser_pdf`: `printBatchToActivePrinters` returns `nil` (no network dispatch), and `browser*PDFURLs` returns a single URL with `?printer_id=<resolved.ID>`.
  - Otherwise (network driver): `printBatchToActivePrinters` sends the batch only to that printer, and `browser*PDFURLs` returns `nil`.
- `POST /api/printers/{id}/test` and `GET /api/labels/.../pdf?printer_id=...` continue to honor an explicit `printer_id`.
- `resolvePDFMedia` falls back to `resolveTargetPrinter(ctx)` when `?printer_id=` is omitted.
- **Why**: Guarantees a single source of truth across Purchase, Quick Add, Open, Freeze/Thaw Transfer, manual Print Label, bulk Reprint Labels, Shopping Cart Commit, and API token actions.
- **Alternative considered**: Keep broadcasting when no explicit default is set. Rejected because broadcasting creates surprising double-prints and contradicts the user's explicit preference for single-printer routing.

### 3. Tri-state nullable JSON decoding for `default_printer_id`
- In `PATCH /api/auth/account`: define a small `optionalInt64` wrapper (with `Set bool` and `Value *int64`, matching a standard `UnmarshalJSON` tri-state pattern) so the handler distinguishes:
  - Field omitted → keep existing `users.default_printer_id`.
  - Field `null` → set `users.default_printer_id = NULL`.
  - Positive integer → validate printer exists, is enabled, and is allowed under `DisableNetworkPrinters`.
  - Invalid type / `<= 0` → HTTP `422 Unprocessable Entity`.
- In `PATCH /api/settings`: check `raw, has := req["default_printer_id"]` in the existing `map[string]any` body:
  - Absent → unchanged.
  - `nil` (JSON `null`) → `deleteSetting("default_printer_id")`.
  - `float64` (whole positive integer) → validate printer exists, is enabled, and is allowed under `DisableNetworkPrinters` (HTTP `403` for disallowed network printer, HTTP `422` for missing/disabled/non-integer).
- **Printer deletion cleanup**: `handleDeletePrinter` deletes `settings["default_printer_id"]` if its value matches the deleted printer ID. (Database FK `ON DELETE SET NULL` clears `users.default_printer_id` automatically.)

### 4. Privacy-preserving `GET /api/auth/status`
- `default_label_print_mode` is safe household UI state and returned alongside `printers_enabled` / `default_language`.
- `default_printer_id` (household default `*int64`, returning `null` if unset or no longer enabled/allowed) and `available_printers` (`[]AvailablePrinter` with `{ id, name, driver, label_width_mm, label_height_mm }` — **no `endpoint`**) are returned **only** when `currentUser != nil` (or `s.DemoMode`). Unauthenticated requests omit both fields.
- **Why**: Prevents leaking LAN printer names/configuration to unauthenticated visitors while allowing authenticated `member` users to pick a printer without accessing admin-only `/api/printers`.

### 5. Backend new-product fallbacks
- Add helper `s.defaultLabelPrintMode(ctx)` returning `per_item`, `single`, or `none` (falling back to `"per_item"` on missing or invalid value).
- Apply `s.defaultLabelPrintMode(ctx)` when creating new products with empty `label_print_mode` in:
  - `POST /api/products` (`internal/api/catalog.go`)
  - `POST /api/workflows/purchase` (`internal/api/workflows.go`)
  - `POST /api/shopping/cart` (`internal/api/shopping.go`)
  - `POST /api/shopping-list` quick-create (`internal/api/shopping_list.go`, replacing hardcoded `"per_item"`)
- **Important**: Pass the default explicitly (or update `productInput.validateWithDefault(defaultMode)`) so `productInput.validate()` stays pure and existing validation tests continue to work cleanly.

### 6. Frontend state & UI placement
- Add `default_label_print_mode?: "per_item" | "single" | "none"`, `default_printer_id?: number | null`, and `available_printers?: AvailablePrinter[]` to `AuthStatus`; add `default_printer_id?: number | null` to `User`; add `default_label_print_mode` and `default_printer_id` to `AppSettings`.
- `SettingsPage.tsx` passes `settings` into `LabelPrintingPanel`.
- `LabelPrintingPanel.tsx`: add a compact **Label Printing Defaults** card above the printers list (or directly at the top of the panel) with:
  - **Default Label Print Mode** `<select>` (always visible; auto-saves via `PATCH /api/settings`, invalidates `["settings"]` and `["auth-status"]`).
  - **Household Default Printer** `<select>` (rendered only when 2+ enabled, allowed printers exist; auto-saves via `PATCH /api/settings`, invalidates `["settings"]` and `["auth-status"]`).
  - Subtle `Default` badge next to the effective household default printer in the configured printers list when 2+ enabled, allowed printers exist.
  - Adding or deleting a printer invalidates `["settings"]` as well as `["printers"]` and `["auth-status"]`.
- `AccountPreferencesPanel.tsx`: add a **Default Printer** `<select>` (rendered only when `availablePrinters.length >= 2`) with `Household default (<name>)` (`""` → `null`) and each printer, following the exact save/revert/demo-mode pattern of the **Language** selector.
- `ProductFormPage.tsx`: initialize `printMode` on `/products/new` from `defaultLabelPrintMode` (using a ref so user edits are never overwritten if `auth-status` refetches); `/products/:id/edit` continues to load `existing.product.label_print_mode`.
- `ScannerDrawer.tsx`: pass `defaultLabelPrintMode` (default `"per_item"`) and use it in initial state, `resetSubState`, unknown barcode scan, text search reset, and the **"Create new product instead"** button after an LLM match. Keep `applyPurchaseProduct` loading `p.label_print_mode` for existing products.

### 7. Localization & Documentation
- Add translation keys under `settings.printing.defaults.*` and `settings.account.defaultPrinter*` across `en.json`, `de.json`, `es.json`, `fr.json`, and `nl.json`.
- Update `docs/configure/label-printing.md` with concise sections covering default label print mode and choosing household/personal default printers (keeping it under 1,000 words, with existing leading screenshot, lowercase `itemized` outside sentence starts, and accurate front matter).

## Risks / Trade-offs

- **Behavior change for multi-printer households**: Users who previously relied on both a LAN printer and a `browser_pdf` printer firing simultaneously will now only print to one resolved printer. → Mitigation: Call this out prominently in `proposal.md`, the `upgrade note` in `changelog.d/Added/label-printing-defaults.md`, and `docs/configure/label-printing.md`.
- **Legacy `default_printer_id` pointing to a network printer when `DisableNetworkPrinters` is later enabled**: → Mitigation: `listAllowedEnabledPrinters` filters it out automatically so resolution falls back to an allowed `browser_pdf` printer with zero outbound dialing; `GET /api/auth/status` returns `default_printer_id: null` when the stored household default is disallowed/disabled.
- **Unauthenticated exposure of printer names**: → Mitigation: `available_printers` and `default_printer_id` are included on `GET /api/auth/status` only when authenticated (or in demo mode), and `endpoint` is never included in `available_printers`.
- **Stale React Query state after adding/deleting printers**: → Mitigation: `LabelPrintingPanel` invalidates `["printers"]`, `["settings"]`, and `["auth-status"]` on printer create/update/delete.

## Migration Plan

1. On startup, `internal/db` automatically applies `027_user_default_printer.sql`, adding nullable `users.default_printer_id` (`NULL` for all existing users).
2. Existing households have no `default_label_print_mode` or `default_printer_id` rows in `settings`, so `default_label_print_mode` evaluates to `"per_item"` and printer resolution falls back to the first enabled allowed printer (`ORDER BY id ASC`).
3. Rollback only requires reverting the application binary; the nullable column and optional `settings` keys are harmless to older binaries.
