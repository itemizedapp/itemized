# Design

## Context

See `proposal.md` for motivation. The existing server surface is already sufficient:

- `GET /api/summary` returns `counts` plus `overdue_products`, `due_soon_products`, and `shopping_list_products`. Each summary product carries `id`, `name`, `in_stock_count`, `next_due_on_date`, `next_location_name`, `next_item_id`, and shopping-list flags.
- `POST /api/items/{id}/consume` is idempotent and reports `already_consumed: true` when the unit was already consumed.
- `PATCH /api/items/{id}` accepts partial JSON updates, including `due_on_date`.
- Authentication uses the existing `Authorization: Bearer itm_...` Personal API Token path documented in `docs/configure/api-tokens-and-integrations.md`.

Home Assistant constraints shape the implementation:

- Home Assistant has no built-in HTTP request action. `rest_command` is the supported path and is YAML-only, so the blueprints require a package file. This is zero-HACS, not zero-YAML.
- `notify.send_message` cannot send `data.actions`; actionable notifications must call a legacy per-device notify action, which is why the blueprint takes a full `notify_action` string.
- `!secret` is valid in package YAML but not in blueprint inputs, and `!input` cannot be used directly inside a Jinja template.
- The repository has no `integrations/` tree yet, and the docs pipeline requires front matter, capability coverage, and regenerated in-app help/README output.

## Goals / Non-Goals

**Goals:**

- Ship blueprints that import cleanly and work against any reachable itemized instance without server changes.
- Keep the token out of automation storage and blueprint inputs.
- Make the package the single place that knows how to call itemized, with the host supplied at call time.
- Validate the YAML structure in CI so input, command, and token drift is caught without a Home Assistant runtime.

**Non-Goals:**

- HACS packaging, MQTT discovery, webhooks, or a custom component.
- Ingress or subpath-aware URLs; this baseline requires a LAN or reverse-proxy base URL.
- Notification-only snooze state, helper entities, or per-product Home Assistant entities.
- Shopping-list completion from the notification.
- Name resolution or any new server endpoint.

## Decisions

### 1. Put all HTTP calls in a three-command `rest_command` package

- **Choice**: Add `integrations/home-assistant/packages/itemized_rest_commands.yaml` with `itemized_get`, `itemized_post`, and `itemized_patch`. Each command uses `url: "{{ base_url }}{{ path }}"`, an `Authorization: !secret itemized_auth_header` header, `Accept: application/json`, and a timeout. The write commands set `content_type: application/json` and `payload: "{{ payload | default('{}') }}"`.
- **Why**: `rest_command` is the only supported built-in HTTP action, supports templated URL/headers/payload and `response_variable`, and lets the blueprint call a fixed command name while varying the instance URL per call. The token stays in `secrets.yaml` and never enters a blueprint input or automation storage.
- **Alternatives considered**: The `rest:` sensor integration was rejected because it is a poller, not a callable action. `shell_command` with `curl` was rejected because it is not portable across HAOS installations. Hardcoding the host in the package was rejected because blueprints are shared across households.

### 2. Use a required text `notify_action` input and copy inputs into top-level variables

- **Choice**: Both blueprints take `notify_action` as a required text input with no default, described as the full action including the `notify.` prefix. The expiration blueprint also takes `notify_time` (default `08:30:00`), `snooze_days` (default 7, 1–60), `max_notifications` (default 5, 1–20), and `base_url` (default `http://homeassistant.local:8080`). All inputs are assigned to top-level `variables:` before use in templates. The expiration automation uses `mode: queued` with `max: 10`.
- **Why**: Companion App notify action names do not reliably match notify entity IDs, and renamed devices or older HA versions break entity-based selection. A text input lets users paste exactly what Developer Tools → Actions shows. Top-level variables are required because `!input` is not available inside Jinja expressions.
- **Alternatives considered**: A `notify` entity selector was rejected for the mismatch above. A `device_id` selector was rejected because it would force Companion App devices and still require a service-name lookup. A default notify action was rejected because there is no portable default.

### 3. Send one actionable notification per eligible product

- **Choice**: The schedule branch calls `rest_command.itemized_get` with `path: /api/summary` and `response_variable: itemized_summary`, with `continue_on_error: true`. It proceeds only when `itemized_summary` is defined and `itemized_summary.status == 200`. It then calls `GET /api/items?status=in_stock` with `due_before=<today>` for overdue units and with `due_after=<today>&due_before=<today+7>` for due-soon units, keeping each response in a `response_variable`. It builds the candidate list from `overdue_products` followed by `due_soon_products`, drops entries with null `next_item_id`, preserves summary order, and slices to `max_notifications`. For each candidate it groups the matching items by `location_name` and calls `"{{ notify_action }}"` with a title, a message of the form `2 overdue in Storage room, 1 overdue in Kitchen`, tag, group, tap-through URL, and two inline actions.
- **Why**: Per-product notifications let each notification carry the correct item ID for Consumed/Snooze and a stable tag for replacement. A single digest cannot express per-product actions without a second lookup or a callback service.
- **Payload details**: `data.tag` is `itemized-<product.id>`, so repeat runs replace rather than stack. `data.group` is `itemized-expiration`. `data.url` and `data.clickAction` point to `<base_url>/products/<product.id>`. Actions are `ITEMIZED_CONSUME_<product_id>_<item_id>` titled `Consumed` and `ITEMIZED_SNOOZE_<product_id>_<item_id>` titled `Snooze <n>d`. Android supports up to three inline actions; two keeps both platforms comfortable.
- **Ordering and title**: Overdue products come first because they are concatenated first. A product is titled `Overdue: <name>` when it came from `overdue_products`; otherwise the title is the product name. The message reports only the qualifying units, grouped by location, for example `2 overdue in Storage room, 1 overdue in Kitchen` or `2 due soon in Pantry`. It intentionally does not report the product's total `in_stock_count`, and it falls back to the stock count only if the item lookup fails. An empty candidate list is a no-op.
- **Alternatives considered**: Sending a digest with a generic "open itemized" action was rejected because it does not satisfy the actionable requirement. Querying `/api/items` per product was rejected because the summary already supplies the target item ID.

### 4. Parse action IDs with a fixed underscore grammar

- **Choice**: The event trigger listens for `mobile_app_notification_action` and the condition accepts only `trigger.event.data.action` values starting with `ITEMIZED_`. The action is split on `_`; `ITEMIZED_CONSUME_12_34` becomes verb `CONSUME`, product `12`, item `34`, and `ITEMIZED_SNOOZE_12_34` becomes verb `SNOOZE`. The action branch re-reads `GET /api/items?status=in_stock&product_id=<product_id>&due_before=<today>` to find every overdue unit of the product. If any overdue units exist, CONSUME calls `rest_command.itemized_post` for each with `path: /api/items/<id>/consume`, and SNOOZE calls `rest_command.itemized_patch` for each with `{"due_on_date": "<today plus N days>"}`. If none exist, the action targets the single `item_id` from the notification. SNOOZE computes the date with `(now().date() + timedelta(days=snooze_days | int)).isoformat()`. Both branches then clear tag `itemized-<product_id>` with `message: clear_notification`, using `continue_on_error: true`.
- **Why**: Product and item IDs are numeric and action names are generated by the blueprint, so a simple underscore grammar is unambiguous. Re-reading the overdue units at action time makes Consumed and Snooze cover every expired unit instead of only the first one. Using `now().date()` avoids timezone shifts from timestamp arithmetic. Snooze mutating `due_on_date` is a deliberate semantic: itemized has no separate notification-snooze state, and adding helper state is out of scope. Due-soon notifications still act on one unit because consuming or snoozing every soon-to-expire unit would be surprising.
- **Alternatives considered**: Helper `input_datetime`/`input_number` snooze state was rejected because it would make the notification diverge from the real inventory and add setup burden. A separate snooze endpoint was rejected because it would change the server surface.
- **Failure behavior**: Unknown verbs, missing numeric parts, or malformed IDs are ignored. API failures do not block the notification-clear attempt because it uses `continue_on_error`.

### 5. Use the classic flat `zone` trigger for the shopping reminder

- **Choice**: `shopping_reminder.yaml` triggers on `trigger: zone` with `entity_id: !input person`, `zone: !input zone`, and `event: enter`. It calls `itemized_get` for `/api/summary`, proceeds only on status 200 and `counts.shopping_list > 0`, builds names from `shopping_list_products`, caps at `max_items`, and joins the names with semicolons so commas inside product names stay unambiguous, appending `and N more` when truncated. It sends one notification with the count and names, tap-through to `<base_url>/shopping`, and no actions.
- **Why**: The flat zone trigger is broadly compatible across HA versions, while `zone.entered` is newer. The reminder is read-only because auto low-stock items are not completable until the later shopping-list API change.
- **Alternatives considered**: A state trigger on the person entity was rejected because it loses the zone context. A `zone.entered` trigger was rejected for compatibility.

### 6. Validate YAML structurally with `yaml.Node`

- **Choice**: Add `integrations/home-assistant/blueprints_test.go` in package `homeassistant` and use `go.yaml.in/yaml/v3` with `yaml.Node`. Parse both blueprints and the package. Assert each blueprint has `blueprint.domain == automation`, a name, and an input mapping. Walk all nodes and assert every `!input` value is a declared input. Walk scalar nodes and assert any literal `rest_command.*` reference is one of the three package commands. Assert no blueprint contains a literal `itm_` token. Assert the package defines the three commands with a templated URL, an `Authorization` header tagged `!secret` with value `itemized_auth_header`, and the correct method; POST and PATCH also have a payload. Assert the expiration blueprint contains `mobile_app_notification_action`, `ITEMIZED_CONSUME_`, `ITEMIZED_SNOOZE_`, and `clear_notification`. Assert the shopping blueprint contains `trigger: zone` and `event: enter`.
- **Why**: `yaml.Node` preserves custom tags such as `!input` and `!secret`, which `map[string]any` decoding would either reject or flatten. The checks catch renamed inputs, stale command names, and accidental token leakage without trying to render Jinja or run Home Assistant.
- **Alternatives considered**: A Python or Node YAML validator was rejected to keep validation in the existing Go test suite. A full template renderer was rejected as disproportionate and brittle.
- **Limitation**: The test is structural only; template logic is covered by the manual Home Assistant checklist.

### 7. Document the package as a required setup step and keep the pointer short

- **Choice**: Add `docs/configure/home-assistant-blueprints.md` with admin audience, `entry_point: configure`, `order: 7`, capabilities `home-assistant-blueprints`, `integration-discovery`, `inventory-catalog`, and `push-notifications`, and no screens. Cover prerequisites (including HA 2026+ recommended), the `secrets.yaml` entry, package include and `rest_command.reload`, import links built from `my.home-assistant.io/redirect/blueprint_import` with raw GitHub URLs, input guidance, Consumed/Snooze semantics, zone setup, troubleshooting, security, and the ingress-only limitation. Add a one-sentence link from `docs/configure/api-tokens-and-integrations.md` and keep that user page under 600 words. Add a short `integrations/home-assistant/README.md` pointer to the docs page plus raw import URLs.
- **Why**: The docs check requires every capability to appear in some page's `capabilities:` front matter, and the import flow needs an exact raw URL. The admin page can carry the longer setup and caveats that would push the user-facing API tokens page over its word limit.
- **Alternatives considered**: Folding the full guide into the API tokens page was rejected because it is a user guide with a screenshot-first, under-600-word contract. Duplicating the guide in the integration README was rejected to avoid drift.

## Risks / Trade-offs

- **Wrong `notify_action` silently sends nothing** → Document the Developer Tools → Actions lookup, explain the Companion App requirement for buttons, and include a troubleshooting entry.
- **Tag clearing is best-effort for YAML notify groups** → Use `continue_on_error: true` and document that clearing works reliably for Companion App devices, while grouped notifications may leave a stale notification.
- **Snooze changes real inventory dates** → Document the mutation explicitly, keep the default at 7 days, and scope PATCH to the overdue units of one product so other units are unaffected.
- **Extra item lookups add API calls** → Limit the detail calls to two bulk `GET /api/items` requests per schedule run and one per notification action, all with `continue_on_error: true` and a summary/stock fallback.
- **An ingress-only URL breaks tap-through and `rest_command`** → Document that this baseline requires a LAN or reverse-proxy URL and defer Ingress to the later change.
- **Repeated scheduled runs can stack notifications** → Use a stable per-product tag, `group: itemized-expiration`, and `mode: queued`.
- **Action ID grammar can break if names gain underscores** → Generate only `ITEMIZED_<VERB>_<numeric product>_<numeric item>` and ignore anything that does not parse.
- **Structural YAML tests do not evaluate Jinja** → Keep the test focused on contracts and cover behavior with the manual HA checklist.
- **A new direct Go dependency is easy to leave untidy** → Add `go.yaml.in/yaml/v3` with `go get`, run `go mod tidy`, and keep the import confined to the integration test.
- **Docs capability coverage can fail the build** → Add `home-assistant-blueprints` to the new page's front matter, run `make docs-build` and `make docs-check`, and keep the generated help/README in sync.

## Migration Plan

There is no database or runtime migration. Deployment is documentation and repository assets only.

Operator steps: copy `integrations/home-assistant/packages/itemized_rest_commands.yaml` into the Home Assistant packages directory, add `itemized_auth_header` to `secrets.yaml`, include the package from `configuration.yaml`, reload `rest_command`, and import both blueprints through My Home Assistant.

Rollback: remove the two blueprint-based automations, remove the package include and file, and remove the secret. No itemized data changes are required, though snooze actions already applied remain as real due-date changes.
