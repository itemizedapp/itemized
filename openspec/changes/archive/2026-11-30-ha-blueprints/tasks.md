# Tasks

## 1. Dependency and shared REST command package

- [x] 1.1 Add `go.yaml.in/yaml/v3` with `go get go.yaml.in/yaml/v3` and run `go mod tidy`; verify `go list -m go.yaml.in/yaml/v3` resolves and `go.mod`/`go.sum` are tidy
- [x] 1.2 Create `integrations/home-assistant/packages/itemized_rest_commands.yaml` with `itemized_get`, `itemized_post`, and `itemized_patch`, using `url: "{{ base_url }}{{ path }}"`, `Authorization: !secret itemized_auth_header`, `Accept: application/json`, a timeout, and JSON payloads for POST/PATCH; verify no literal host or `itm_` token appears in the file
- [x] 1.3 Create `integrations/home-assistant/blueprints_test.go` in package `homeassistant` using `go.yaml.in/yaml/v3` and `yaml.Node`; assert the package defines the three commands with a templated URL, an `Authorization` header tagged `!secret` with value `itemized_auth_header`, correct methods, and payloads on POST/PATCH, and verify `go test ./integrations/home-assistant` passes

## 2. Expiration actions blueprint

- [x] 2.1 Create `integrations/home-assistant/blueprints/automation/itemized/expiration_actions.yaml` with `blueprint.domain: automation`, a name, inputs for `notify_action` (required text), `notify_time` (default `08:30:00`), `snooze_days` (default 7, 1–60), `max_notifications` (default 5, 1–20), and `base_url` (default `http://homeassistant.local:8080`), top-level variables for each input, `mode: queued`, and `max: 10`; verify every `!input` value matches a declared input
- [x] 2.2 Implement the daily schedule branch: time trigger at `!input notify_time`, `itemized_get` for `/api/summary` with `response_variable: itemized_summary` and `continue_on_error: true`, status-200 guard, overdue-then-due-soon list, null `next_item_id` filtering, `max_notifications` cap, and per-product notification with title, message, tag `itemized-<product.id>`, group `itemized-expiration`, tap URL, and Consumed/Snooze actions; verify the rendered notification structure against a sample summary in Home Assistant template tools or by inspection
- [x] 2.3 Implement the notification action branch: `mobile_app_notification_action` trigger, `ITEMIZED_` prefix condition, underscore parsing, CONSUME via `itemized_post` to `/api/items/<item_id>/consume`, SNOOZE via `itemized_patch` to `/api/items/<item_id>` with a `due_on_date` computed from today plus `snooze_days`, best-effort `clear_notification` by tag, and no-op behavior for unknown or malformed IDs; verify the action branch with Home Assistant's automation trace or a manual event
- [x] 2.4 Extend `blueprints_test.go` to parse the expiration blueprint and assert its metadata, declared inputs, every `!input` reference, every literal `rest_command.*` reference, absence of a literal `itm_` token, and presence of `mobile_app_notification_action`, `ITEMIZED_CONSUME_`, `ITEMIZED_SNOOZE_`, and `clear_notification`; verify `go test ./integrations/home-assistant` passes

## 3. Shopping reminder blueprint

- [x] 3.1 Create `integrations/home-assistant/blueprints/automation/itemized/shopping_reminder.yaml` with `blueprint.domain: automation`, a name, inputs for `person` (person entity), `zone` (zone entity), `notify_action` (required text), `max_items` (default 8, 1–20), and `base_url`; use the classic flat `trigger: zone` with `event: enter`, `itemized_get` for `/api/summary`, a status-200 and positive `counts.shopping_list` guard, capped names with an `and N more` suffix, and a notification with tap-through to `<base_url>/shopping`; verify the file contains `trigger: zone` and `event: enter`
- [x] 3.2 Extend `blueprints_test.go` to parse the shopping blueprint and assert its metadata, declared inputs, every `!input` reference, every literal `rest_command.*` reference, absence of a literal `itm_` token, and the zone/enter trigger; verify `go test ./integrations/home-assistant` passes

## 4. Documentation and integration README

- [x] 4.1 Add `docs/configure/home-assistant-blueprints.md` with the specified front matter (`audience: admin`, `entry_point: configure`, `order: 7`, capabilities `home-assistant-blueprints`, `integration-discovery`, `inventory-catalog`, and `push-notifications`, `screens: []`) and content covering prerequisites (reachable itemized URL, dedicated Member token, HA Companion app, rest_command package, HA 2026+ recommended), `secrets.yaml`, package include and `rest_command.reload`, My Home Assistant import links using `my.home-assistant.io/redirect/blueprint_import` and raw GitHub URLs, input guidance including the `notify.` prefix and Companion App requirement for buttons, Consumed/Snooze semantics and the due-date mutation, zone setup, troubleshooting for 401, connection/404, wrong `notify_action`, disabled automation or missing `rest_command`, and the ingress-only limitation, plus security guidance; verify `make docs-build` and `make docs-check` pass
- [x] 4.2 Add one sentence to `docs/configure/api-tokens-and-integrations.md` linking to the new blueprint page while keeping the page under 600 words; verify the docs word-count check passes
- [x] 4.3 Add `integrations/home-assistant/README.md` as a short pointer to the docs page plus the two raw import URLs, with no duplicated guide; verify every link and URL is valid

## 5. Integration verification

- [x] 5.1 Run `go test ./...`, `go vet ./...`, and `gopls check integrations/home-assistant/blueprints_test.go` (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and fix all failures or diagnostics
- [x] 5.2 Run `make check` and fix any docs, release, or test failures
- [x] 5.3 Confirm the change adds no server endpoints, database migration, or environment variables by inspecting the diff for `internal/api`, migration files, and environment-variable reads; verify existing endpoint contracts are untouched
- [x] 5.4 Complete the manual Home Assistant checklist: `homeassistant.check_config` with the package and secret, `rest_command.reload`, import both blueprints through My Home Assistant, run the expiration automation with a due product, tap Consumed and Snooze, enter the store zone with a non-empty list, confirm no notification for an empty list, and break the token or base URL to confirm the automation fails quietly

## 6. Changelog

- [x] 6.1 Add `changelog.d/Added/ha-blueprints.md` with a bold lead-in bullet and an indented `Upgrade note:` line for copying the package, adding `itemized_auth_header` to `secrets.yaml`, and importing the blueprints; verify `make release-check` passes

## 7. Post-test behavior adjustments

- [x] 7.1 Allow manual automation runs to process the schedule branch while keeping the notification-action branch tied to `mobile_app_notification_action`
- [x] 7.2 Read `GET /api/items` with due-date filters and report only overdue or due-soon unit counts grouped by location in the notification message
- [x] 7.3 Consume and snooze every overdue unit of an overdue product while keeping due-soon actions limited to the single target item
- [x] 7.4 Update the proposal, design, spec delta, docs, and structural tests for the added item lookups and counts
- [x] 7.5 Run `go test ./...`, `go vet ./...`, `gopls check`, `make check`, and `make release-check` after the adjustments
- [x] 7.6 Manually re-import the updated blueprint and verify manual-run notifications, location counts, bulk Consumed, and bulk Snooze in Home Assistant
- [x] 7.7 Separate shopping-list names with semicolons so product names containing commas remain readable
- [x] 7.8 Update docs, spec, design, and structural tests and rerun `go test ./...`, `go vet ./...`, `gopls check`, `make check`, and `make release-check`

## Workflow follow-up

- Archive the change after review and verification, then confirm `openspec/specs/home-assistant-blueprints/spec.md` contains the archived requirements.
