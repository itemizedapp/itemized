# Proposal

## Why

The fifth mode tab in the `Scan` modal is currently labeled `Inventory`, which clashes with the top-level `Inventory` workspace tab while the rest of the application—including the `Location to Audit` picker inside that tab, the `Audit` action buttons on `/locations` and `/locations/:id`, and user documentation—refers to this workflow as **Audit**. Renaming the tab label to **Audit** aligns the scanner with the rest of the app and clarifies its purpose immediately.

## What Changes

- Rename the fifth mode tab label in `Scan` (`web/src/components/ScannerDrawer.tsx`) from `Inventory` to `Audit`.
- Preserve the internal `ScanMode` identifier (`"inventory"`), browser `localStorage` persistence key/value (`itemized.scanMode = "inventory"`), and existing backend API routes (`/api/workflows/inventory/summary`, `/api/workflows/inventory/apply`) so stored user preferences and API clients remain 100% backwards-compatible.
- Update user-facing documentation (`docs/use/barcode-scanning.md`, `docs/use/locations-and-categories.md`, and regenerated in-app help via `make docs-build`) and frontend unit tests (`web/src/components/Scanner.test.tsx`) to reference the `Audit` mode tab label.

## Capabilities

### New Capabilities
<!-- None; modifies existing barcode-scanning and web-ui specs. -->

### Modified Capabilities
- `barcode-scanning`: Update the `Scan` mode switcher label from `Inventory` to `Audit` across the mode switcher and audit workflow requirements.
- `web-ui`: Update the Locations management requirement to reflect opening `Scan` in `Audit` mode.

## Impact

- **Frontend UI & Tests**: `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx`.
- **Documentation & Generated Help**: `docs/use/barcode-scanning.md`, `docs/use/locations-and-categories.md`, `web/src/generated/help/index.ts` (regenerated via `make docs-build`).
- **Backend / Storage**: No API route, database, or `localStorage` schema changes.
