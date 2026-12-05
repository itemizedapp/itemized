# Spec Delta

## MODIFIED Requirements

### Requirement: Label print mode enforcement
When items are created in Purchase or Quick Add mode, the system SHALL respect `label_print_mode` (`none`, `single`, or `per_item`), encoding a stable durable `<BASE_URL>/go/{i,p,l}/<id>` in QR payloads and never encoding a request-local ingress prefix, printing to enabled network printers, and returning consolidated logical `pdf_urls` for enabled `browser_pdf` printers. In `AUTH_MODE=home_assistant` with `HA_APP_SLUG` set and no explicit `BASE_URL` or persisted override, QR payloads SHALL encode `<ha-origin>/app/<HA_APP_SLUG>/go/{i,p,l}/<id>` (or the configured canonical `base_url` override when set). For `per_item` products, opening or transferring an item that changes `due_on_date` SHALL print an updated `item` label to network printers and return `pdf_urls` for `browser_pdf` printers.

#### Scenario: Per-item batch print
- **WHEN** 3 items are purchased with `label_print_mode=per_item` and an active network printer is configured
- **THEN** the server sends 3 `item` label jobs, each encoding its own integer item ID in `/go/i/<id>`

#### Scenario: QR payloads use stable BASE_URL and exclude ingress tokens
- **WHEN** a trusted `X-Ingress-Path` header is present and a stable `BASE_URL` such as `https://home.example.com/itemized` is configured while any product, item, or location label is generated, previewed, or test-printed
- **THEN** every QR payload uses `https://home.example.com/itemized/go/{i,p,l}/<id>` and contains no ingress prefix or token

#### Scenario: QR payloads in Home Assistant mode target the HA app panel URL
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, no explicit `BASE_URL` or persisted override is set, and a request arrives via Ingress with `X-Forwarded-Proto: https` and `X-Forwarded-Host: abc.ui.nabu.casa`
- **THEN** generated QR payloads encode `https://abc.ui.nabu.casa/app/727c692a_itemized/go/{i,p,l}/<id>` with no `/api/hassio_ingress/` token
- **AND** if an admin has configured a canonical persisted `base_url` override (for example `https://abc.ui.nabu.casa/app/727c692a_itemized`), labels printed from a LAN browser still encode that canonical URL

#### Scenario: Auto-reprint on Open when due date changes
- **WHEN** an item belonging to a `per_item` product is opened and `default_due_days_on_open` shortens its `due_on_date`
- **THEN** the server automatically prints a new `item` label with the updated due date to enabled network printers and returns `pdf_urls` for enabled `browser_pdf` printers, which the web application opens for browser printing

#### Scenario: Auto-reprint on Freeze or Thaw transfer when due date changes
- **WHEN** an item belonging to a `per_item` product is transferred into or out of a freezer location and its `due_on_date` changes
- **THEN** the server automatically prints a new `item` label with the updated due date to enabled network printers and returns `pdf_urls` for enabled `browser_pdf` printers, which the web application opens for browser printing

#### Scenario: Background auto-print skips browser_pdf printers
- **WHEN** an item is purchased, opened, or transferred and only a `browser_pdf` printer is enabled
- **THEN** the server completes the inventory workflow without attempting a network print or returning printer warnings, and includes `pdf_urls` in the HTTP response when labels are due to print

#### Scenario: No reprint when due date is unchanged or mode is not per_item
- **WHEN** an item is opened or transferred without changing its `due_on_date`, or its product uses `label_print_mode` `single` or `none`
- **THEN** no item label print job or `pdf_urls` entry is triggered
