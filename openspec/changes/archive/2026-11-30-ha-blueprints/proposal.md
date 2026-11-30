# Proposal

## Why

Home Assistant users can already read itemized through the REST integration, but they still have to hand-build every automation and cannot act on a notification without opening the app. Shipping importable blueprints and a small `rest_command` package gives them actionable expiration alerts and a grocery-trip reminder on the zero-HACS baseline, while the existing API already provides everything those automations need.

## What Changes

- Add a Home Assistant `rest_command` package at `integrations/home-assistant/packages/itemized_rest_commands.yaml` with `itemized_get`, `itemized_post`, and `itemized_patch`. Each command uses a blueprint-supplied `base_url` plus `path`, an `Authorization: !secret itemized_auth_header` header, and JSON content for writes; the host and token are never hardcoded.
- Add an importable expiration blueprint at `integrations/home-assistant/blueprints/automation/itemized/expiration_actions.yaml`. On a daily schedule or a manual run it reads `GET /api/summary`, prioritizes overdue products, skips products without a `next_item_id`, caps the number of notifications, and sends one actionable notification per product with **Consumed** and **Snooze N days** buttons. It also reads `GET /api/items` with due-date filters so the message reports only the overdue or due-soon units, grouped by location, instead of the product's total stock count.
- Wire the expiration actions to the existing API: **Consumed** consumes every overdue unit of an overdue product, or the single next item of a due-soon product, with idempotent `POST /api/items/{id}/consume`. **Snooze** shifts every overdue unit of an overdue product, or the single next item of a due-soon product, with `PATCH /api/items/{id}` and a recomputed `due_on_date`. Both clear the matching notification by tag on a best-effort basis. Snooze intentionally mutates real due dates; there is no notification-only snooze state.
- Add an importable shopping blueprint at `integrations/home-assistant/blueprints/automation/itemized/shopping_reminder.yaml` that uses the classic `zone` trigger to notify a selected person on entering a selected store zone, listing the capped shopping-list product names and doing nothing when the list is empty.
- Add `integrations/home-assistant/blueprints_test.go`, a structural Go test using `go.yaml.in/yaml/v3` and `yaml.Node` so `!input` and `!secret` tags parse. It verifies blueprint metadata, declared inputs, known `rest_command` references, the absence of literal tokens, package command shapes, and the presence of the action/trigger contracts.
- Add `docs/configure/home-assistant-blueprints.md` with prerequisites, `secrets.yaml` setup, package installation, import links, input guidance, Consumed/Snooze semantics, zone setup, troubleshooting, and security notes. Add a one-sentence link from the existing API tokens and integrations page, and add a short `integrations/home-assistant/README.md` pointer with raw import URLs.
- Add the required `changelog.d/Added/ha-blueprints.md` fragment with an upgrade note for copying the package and adding the secret.
- Do not add server endpoints, database migrations, environment variables, HACS/custom components, MQTT, webhooks, shopping-list completion APIs, name resolution, Ingress/subpath support, or Home Assistant entities.

## Capabilities

### New Capabilities

- `home-assistant-blueprints`: Distribution and behavior of importable Home Assistant automation blueprints and the `rest_command` package that let users receive actionable expiration notifications and grocery-trip shopping reminders from itemized's existing REST API without a custom component.

### Modified Capabilities

None. The blueprints consume existing `GET /api/summary`, `GET /api/items`, `POST /api/items/{id}/consume`, and `PATCH /api/items/{id}` contracts without changing them.

## Impact

- **Home Assistant integration assets (`integrations/home-assistant/`)**: New package YAML, two blueprint YAML files, a short README pointer, and a structural Go validation test.
- **Go module (`go.mod`, `go.sum`)**: Add the direct `go.yaml.in/yaml/v3` dependency used only by the blueprint validation test.
- **Documentation (`docs/configure/`)**: New admin-audience blueprint page covering the required YAML package and the zero-HACS limitation, plus a link from the existing API tokens page.
- **Release notes (`changelog.d/Added/`)**: One user-facing fragment with an operator upgrade note for the package and secret.
- **No runtime changes**: No Go server behavior, API contract, SQLite schema, environment variable, or web UI changes.
