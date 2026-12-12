# Design

## Context

See [proposal.md](proposal.md) for motivation. In `web/src/components/ScannerDrawer.tsx`, the mode tabs are driven by `MODES` (`{ id: ScanMode; label: string; activeClass: string }`) where the 5th entry is `{ id: "inventory", label: "Inventory", activeClass: "bg-indigo-600 text-white shadow" }`. That `id` (`"inventory"`) is also persisted in `localStorage` under `itemized.scanMode` and passed to `openScanner("inventory", ...)` in `Layout.tsx` / `TaxonomyPages.tsx`, while the backend exposes `/api/workflows/inventory/summary` and `/api/workflows/inventory/apply`.

## Goals / Non-Goals

**Goals:**
- Display `"Audit"` as the fifth mode tab label in `Scan` so it matches the `"Location to Audit"` label, `"Audit"` action buttons on `/locations` and `/locations/:id`, and user documentation.
- Maintain complete backwards compatibility for saved browser preferences and internal/API identifiers.

**Non-Goals:**
- Changing the `ScanMode` TypeScript type (`"inventory"`), `localStorage` value (`"inventory"`), or backend endpoints (`/api/workflows/inventory/{summary,apply}`).
- Altering any audit behavior, styling, or color tokens (`indigo` tab, `emerald` `Apply Reconciliation` button).

## Decisions

### 1. Label-only rename in `MODES` (`ScannerDrawer.tsx`)
- **Choice**: Change only `label: "Inventory"` to `label: "Audit"` on the `id: "inventory"` entry in `MODES` (plus updating tests and user docs to say **Audit**).
- **Rationale**: Eliminates user-facing confusion between the top-level `"Inventory"` navigation tab and the scanner's audit workflow with zero risk to existing `localStorage` state (`itemized.scanMode`) or API integrations.
- **Alternatives considered**: Renaming `ScanMode` and `localStorage` values from `"inventory"` to `"audit"` with a read-time migration—rejected as unnecessary churn for internal identifiers that never appear in URLs or API payloads.

## Risks / Trade-offs

- **Existing tests or user docs referencing the `"Inventory"` scanner tab** → Update `web/src/components/Scanner.test.tsx`, `docs/use/barcode-scanning.md`, and `docs/use/locations-and-categories.md`, and regenerate help via `make docs-build` in the same change.
