# Spec Delta

## ADDED Requirements

### Requirement: Per-user default printer preference
The system SHALL persist a nullable `users.default_printer_id` column (`INTEGER REFERENCES printers(id) ON DELETE SET NULL`) and include `default_printer_id` (`number | null`) on `User` payloads. `PATCH /api/auth/account` SHALL accept a tri-state optional `default_printer_id` field in both `local` and `home_assistant` modes: omitting the field leaves it unchanged, `null` clears it to inherit the household default, and a positive integer validates that the printer exists, is enabled, and is allowed by `DisableNetworkPrinters` (returning HTTP `403 Forbidden` for a disallowed network printer and HTTP `422 Unprocessable Entity` for missing, disabled, or invalid values). `GET /api/auth/status` SHALL include `default_printer_id` (the household default printer ID or `null`) and `available_printers` (sanitized `{ id, name, driver, label_width_mm, label_height_mm }` records for enabled, policy-allowed printers, **omitting `endpoint`**) **only** for authenticated users (and in demo mode), never for unauthenticated responses. In demo mode, `PATCH /api/auth/account` continues to return HTTP `403 Forbidden` while the web UI updates local client state with a demo notice matching `quick_actions_enabled` and `language`.

#### Scenario: Member updates and clears personal default printer
- **WHEN** an authenticated `member` sends `PATCH /api/auth/account` with `{ "default_printer_id": <id> }` for an enabled, allowed printer and later sends `{ "default_printer_id": null }`
- **THEN** the first request persists `users.default_printer_id` and returns the updated `user`, and the second clears it back to `null` (inheriting the household default)

#### Scenario: Omitting default_printer_id preserves existing preference
- **WHEN** a user sends `PATCH /api/auth/account` updating `theme` or `language` without including `default_printer_id`
- **THEN** `users.default_printer_id` remains unchanged

#### Scenario: Unauthenticated auth status hides printer list and household default
- **WHEN** an unauthenticated client requests `GET /api/auth/status` on a standard instance
- **THEN** the response omits `available_printers` and `default_printer_id` (while still returning `default_label_print_mode` and `printers_enabled`)

#### Scenario: Authenticated auth status returns sanitized available_printers without endpoints
- **WHEN** an authenticated `member` or `admin` (or a demo-mode client) requests `GET /api/auth/status`
- **THEN** the response includes `default_printer_id` and `available_printers` listing only enabled, policy-allowed printers with `id`, `name`, `driver`, `label_width_mm`, and `label_height_mm`, and never includes `endpoint`

#### Scenario: Deleting a printer clears users.default_printer_id via foreign key
- **WHEN** a user has `default_printer_id` pointing to Printer A and an admin deletes Printer A
- **THEN** `users.default_printer_id` is automatically set to `NULL` by SQLite `ON DELETE SET NULL`

#### Scenario: Home Assistant mode allows updating personal default printer
- **WHEN** `AUTH_MODE=home_assistant` and an authenticated user sends `PATCH /api/auth/account` with `{ "default_printer_id": <id> }`
- **THEN** the server persists and returns the updated `user.default_printer_id` without rejecting it as Home Assistant-managed
