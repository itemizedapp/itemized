# Spec Delta

## ADDED Requirements

### Requirement: Label printing defaults in Settings
**Settings → Admin → Label Printing** SHALL include a compact **Label Printing Defaults** card (auto-saving via `PATCH /api/settings` and invalidating `["settings"]` and `["auth-status"]`) containing:
- A **Default Label Print Mode** selector (always visible) using the localized mode labels (`One label per item`, `Single product label`, `No label`).
- A **Household Default Printer** selector (shown only when 2 or more enabled, policy-allowed printers exist), alongside a subtle `Default` badge on the effective household default printer row in the configured printers list.

**Settings → Account** SHALL include a **Default Printer** selector (shown only when `available_printers.length >= 2`) offering `Household default (<printer name>)` (`null`) followed by each available printer. Changing it SHALL persist via `PATCH /api/auth/account` and update cached `["auth-status"]` (reverting on API failure, or updating local React Query state with a demo notice in Demo Mode). All new labels, options, badges, descriptions, and feedback notices SHALL be localized across `en`, `de`, `es`, `fr`, and `nl`.

#### Scenario: Admin configures household defaults in Label Printing settings
- **WHEN** an administrator changes **Default Label Print Mode** to `No label` or changes **Household Default Printer** in **Settings → Label Printing**
- **THEN** the change saves immediately via `PATCH /api/settings`, invalidates `["settings"]` and `["auth-status"]`, displays a confirmation notice, and moves the `Default` badge to the selected printer row

#### Scenario: Single-printer household hides printer default selectors
- **WHEN** zero or one enabled, policy-allowed printer exists
- **THEN** **Default Label Print Mode** remains visible in **Settings → Label Printing**, while **Household Default Printer** (and the `Default` badge) and **Settings → Account → Default Printer** are hidden

#### Scenario: Multi-printer user selects a personal default printer in Account Preferences
- **WHEN** 2 or more enabled, policy-allowed printers exist and a user (`admin` or `member`) opens **Settings → Account** and selects a printer in **Default Printer**
- **THEN** the UI saves `{ "default_printer_id": <id> }` via `PATCH /api/auth/account`, updates cached `["auth-status"]`, displays a confirmation notice, and reverts the selector with an error message if the request fails

#### Scenario: Adding or deleting a printer updates Settings defaults immediately
- **WHEN** an administrator adds a second printer or deletes a printer in **Settings → Label Printing**
- **THEN** cached `["settings"]` and `["auth-status"]` queries invalidate so the Household Default Printer selector, `Default` badge, and Account Default Printer options stay accurate without a page reload
