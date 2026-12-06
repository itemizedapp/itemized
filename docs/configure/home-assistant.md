---
title: Home Assistant integration
summary: Connect itemized to Home Assistant via HACS with one-click pairing, live updates, sensors, calendar, two-way shopping list, native actions, and blueprints.
audience: user
entry_point: configure
order: 6
capabilities:
  - subpath-ingress
  - integration-discovery
  - user-auth
  - inventory-catalog
screens: []
---

![Settings page showing the left navigation and Account & Preferences panel](../assets/settings.png)

The [`itemized-hass`](https://github.com/itemizedapp/itemized-hass) custom integration connects any itemized server—or the first-party [Home Assistant App](../self-hosting/home-assistant.md)—to Home Assistant with live updates, entities, and native actions. Prefer zero custom components? See [API tokens and integrations](api-tokens-and-integrations.md) and [Home Assistant blueprints](home-assistant-blueprints.md) for REST-only YAML setup.

## Install via HACS

1. Open HACS in Home Assistant and search for **itemized**—or add `https://github.com/itemizedapp/itemized-hass` as a custom integration repository if not yet in the default store (or use the [My Home Assistant HACS link](https://my.home-assistant.io/redirect/hacs_repository/?owner=itemizedapp&repository=itemized-hass&category=integration)).
2. Download the integration and restart Home Assistant.

Manual installs can copy `custom_components/itemized` from `itemizedapp/itemized-hass` into `config/custom_components/` and restart.

## Connect and pair

Open **Settings → Devices & services → Add integration → itemized** (or click [Add integration](https://my.home-assistant.io/redirect/config_flow_start/?domain=itemized)):

- **Local Home Assistant App**: itemized-hass detects a running local App automatically—no Docker hostname or published port required. Make sure a Home Assistant admin has opened the App from the sidebar once first.
- **External itemized server**: Enter your direct server URL (such as `https://itemized.example.com`). Do not paste `/api/hassio_ingress/...` or `/app/...` URLs.

When prompted, follow the approval link (or open `/pair/<code>` in itemized) to approve the `XXXX-XXXX` code. Itemized mints a dedicated `itm_...` Personal API Token automatically, with manual token entry available as a fallback.

## Entities and live sync

When the server supports `GET /api/events` (`events.stream`), the integration keeps a background Server-Sent Events stream open for instant updates on `inventory.changed` and `shopping_list.changed`, with configurable fallback polling (30–3600 seconds):

- **Sensors**: **Due soon**, **Overdue**, **Shopping list**, and **In stock items** (with `products` attributes).
- **Calendar**: `calendar.itemized_expirations` showing upcoming due dates.
- **Todo**: `todo.itemized_shopping_list` for two-way shopping-list syncing.

## Native actions, Assist, and blueprints

Use six Home Assistant actions directly in automations, scripts, or Assist and LLM pipelines:

- `itemized.resolve_product` — resolve product names to ranked candidates before mutating.
- `itemized.consume_item` — consume a specific item or the soonest-due unit.
- `itemized.add_item` — add stock with quantity, location, due date, and notes.
- `itemized.snooze_item` — push due dates forward for one unit or all overdue stock.
- `itemized.toggle_shopping_list` — add, remove, or toggle shopping-list membership.
- `itemized.print_label` — print product or item QR labels.

`itemized-hass` also ships integration-native blueprints under `blueprints/automation/itemized/` for actionable expiration notifications and store-zone reminders—no `rest_command` YAML or `secrets.yaml` required.

## Reconfigure, reauthenticate, and diagnostics

Open the integration entry menu to **Reconfigure** between the local App and an external URL without losing entities, **Reauthenticate** after token revocation, or **Download diagnostics** with API tokens redacted.
