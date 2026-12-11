# Design

## Context

See [proposal.md](proposal.md) for motivation. Finishing an Inventory Audit in `ScannerDrawer` always submits `POST /api/workflows/inventory/apply` (`internal/api/workflows.go`), which executes within a database transaction for a single `location_id`. Meanwhile, `Layout.tsx` already passes options (`purchaseDestination`, `defaultStoreId`) to `openScanner` and forwards them as props into `ScannerDrawer`.

## Goals / Non-Goals

**Goals:**
- Record `locations.last_audited_at` automatically whenever an audit finishes (even with zero discrepancies).
- Give households a single configurable cadence (`audit_interval_days`, default `90`, `0` to disable) in **Settings → General**.
- Surface audit freshness and a 1-click **Audit** launch button cleanly on `/locations` and `/locations/:id`, avoiding false nags on empty parent container folders.

**Non-Goals:**
- Tracking or nagging about undated ("ghost") items on Inventory status views—undated items are validated during location audits.
- Push notifications or background cron alerts specifically for overdue audits (can be reconsidered later if needed).

## Decisions

### 1. `last_audited_at` on `locations` + direct `item_count`
- **Choice**: Add `last_audited_at TEXT` in an additive SQLite migration (`016_location_last_audited.sql` or next sequential number at apply time). In `listAllLocations` (or `handleListLocations` / `handleGetLocation`), compute direct unconsumed item counts per `location_id` (`SELECT location_id, COUNT(*) FROM items WHERE consumed_on_date IS NULL AND location_id IS NOT NULL GROUP BY location_id`) so `Location` exposes `last_audited_at` and `item_count`.
- **Rationale**: Using direct `item_count > 0` prevents empty parent folders (e.g., `Kitchen` containing `Pantry` and `Fridge`) from showing `"Never audited"` or overdue badges, while still displaying `Audited Xd ago` if someone explicitly audited a location in the past.

### 2. Stamp `last_audited_at` inside `handleInventoryApply` transaction
- **Choice**: Inside `handleInventoryApply`'s transaction (`internal/api/workflows.go`), run `UPDATE locations SET last_audited_at = ?, updated_at = ? WHERE id = ?` for `req.LocationID` regardless of whether `ConsumeItemIDs`, `TransferItemIDs`, or `CreateItems` had entries.
- **Rationale**: Zero-discrepancy ("everything matches") audits are the most common healthy outcome and must reset the audit clock.

### 3. `audit_interval_days` setting exposed on both `/api/settings` and `/api/auth/status`
- **Choice**: Persist `audit_interval_days` in `settings` (default `90`, validated integer `0..3650`, `422` on invalid input). Expose it in `GET /api/settings` (admin) and `GET /api/auth/status` (all authenticated household users, including demo mode) just like `currency_code`.
- **Rationale**: Non-admin household `member` users can view `/locations` and run audits, so the frontend needs `audit_interval_days` without hitting admin-only `/api/settings`.

### 4. Launching `ScannerDrawer` pre-selected to a location
- **Choice**: Add `defaultLocationId?: number | null` to `openScanner` options in `Layout.tsx` and `ScannerDrawerProps` in `ScannerDrawer.tsx`. When `open` transitions to `true` with `requestedMode === "inventory"` and `defaultLocationId`, pre-select that location in `ScannerDrawer`'s Inventory Audit state (clearing on close).
- **Rationale**: Reuses the exact `openScanner` pattern already established by Shopping Mode (`defaultStoreId`, `purchaseDestination`).

## Risks / Trade-offs

- **Existing locations after upgrade have `last_audited_at = NULL` and `item_count > 0`** → Initially flagged as `Never audited` / overdue until audited once (or until the admin sets `audit_interval_days = 0`). This is accurate and immediately actionable via the inline **Audit** button.
- **Migration numbering collision across parallel Wave 1 changes** → At apply time, assign the next sequential migration number under `internal/db/migrations/`.

## Migration Plan

1. Apply additive SQLite migration adding `last_audited_at TEXT` to `locations`.
2. Existing locations start with `last_audited_at = NULL`; `audit_interval_days` defaults to `90` when absent from `settings`.
