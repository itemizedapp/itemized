# Spec Delta

## MODIFIED Requirements

### Requirement: Inventory Audit workflow
In `Inventory` mode, the user SHALL select, scan, or pre-select a `Location`, scan present items/products, review the reconciliation summary, toggle checkboxes, and apply selected actions in one batch—applying freeze/thaw due dates on transfers, default/rolling-average due dates on created items, and stamping `locations.last_audited_at` even on zero-change clean audits.

#### Scenario: Reconciling a location audit
- **WHEN** a user finishes scanning a location and submits the reconciliation summary (with item changes or with zero discrepancies)
- **THEN** the system atomically applies all selected consume, transfer (updating freeze/thaw due dates), and create actions, updates `locations.last_audited_at` to the current UTC timestamp, and reports the summary counts

#### Scenario: Opening Scanner directly in Audit mode for a specific location
- **WHEN** a user clicks **Audit** on a location from `/locations` or `/locations/:id`
- **THEN** the shared Scanner opens in `Inventory` mode with that location pre-selected and ready for scanning
