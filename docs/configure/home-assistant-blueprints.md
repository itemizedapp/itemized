---
title: Home Assistant blueprints
summary: Import zero-HACS itemized automation blueprints for actionable expiration alerts and grocery-trip shopping reminders using the REST command package.
audience: admin
entry_point: configure
order: 8
capabilities:
  - home-assistant-blueprints
  - integration-discovery
  - inventory-catalog
  - push-notifications
screens: []
---

> **Using the `itemized-hass` HACS integration?** Follow the [Home Assistant integration](home-assistant.md) guide instead—`itemized-hass` ships integration-native expiration and shopping-reminder blueprints that work directly with native actions and need no `rest_command` package or `secrets.yaml`.

This guide covers the **zero-HACS REST alternative**: itemized ships a small `rest_command` package plus two importable automation blueprints so you only add one package file, one secret, and import the blueprints you want. Home Assistant 2026 or newer is recommended.

The blueprints use only existing itemized endpoints: `GET /api/summary`, `GET /api/items`, `POST /api/items/{id}/consume`, and `PATCH /api/items/{id}`. See [API tokens and Home Assistant](api-tokens-and-integrations.md) for the token model and the read-only REST sensor alternative.

## Prerequisites

- A reachable itemized URL from Home Assistant, without a trailing slash. Use a LAN address or a reverse-proxy hostname, for example `https://itemized.example.com`. An Ingress-only URL does not work because the package and notifications need a routable address.
- A dedicated **Member** Personal API Token created under **Settings → API Tokens**. Copy the `itm_...` value once; itemized stores only its hash.
- The Home Assistant Companion App on the phone that should receive buttons. Legacy notify actions on a mobile app device support `data.actions`; `notify.send_message` targets do not.
- The `itemized_rest_commands.yaml` package installed and reloaded.

## Add the secret

Put the whole header value in `secrets.yaml`, including the `Bearer ` prefix:

```yaml
itemized_auth_header: "Bearer itm_your_token_here"
```

The blueprints and package never contain the token. Keep `secrets.yaml` out of source control and revoke the token from **Settings → API Tokens** if it leaks.

## Install the REST command package

Copy [`integrations/home-assistant/packages/itemized_rest_commands.yaml`](https://github.com/itemizedapp/itemized/blob/main/integrations/home-assistant/packages/itemized_rest_commands.yaml) into your Home Assistant packages directory as `itemized_rest_commands.yaml`.

If you already use packages, include the directory in `configuration.yaml`:

```yaml
homeassistant:
  packages: !include_dir_named packages
```

Then reload the commands instead of restarting:

1. Open **Developer Tools → Actions**.
2. Run `homeassistant.reload_all` or restart Home Assistant, then run `rest_command.reload`.
3. Confirm `rest_command.itemized_get`, `rest_command.itemized_post`, and `rest_command.itemized_patch` appear in the action list.

The package composes requests from a call-time `base_url` and `path`, reads the `itemized_auth_header` secret, sends `Accept: application/json`, and uses JSON payloads for POST and PATCH. It defines no host or token of its own.

## Import the blueprints

Use My Home Assistant to import each blueprint directly:

- [Import the expiration actions blueprint](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fraw.githubusercontent.com%2Fitemizedapp%2Fitemized%2Fmain%2Fintegrations%2Fhome-assistant%2Fblueprints%2Fautomation%2Fitemized%2Fexpiration_actions.yaml)
- [Import the shopping reminder blueprint](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fraw.githubusercontent.com%2Fitemizedapp%2Fitemized%2Fmain%2Fintegrations%2Fhome-assistant%2Fblueprints%2Fautomation%2Fitemized%2Fshopping_reminder.yaml)

After importing, create an automation from the blueprint and fill in the inputs.

## Input guidance

**Notification action.** Paste the full action as shown in **Developer Tools → Actions**, including the `notify.` prefix, for example `notify.mobile_app_your_phone`. Do not paste just the device name. Companion App actions are required for the expiration buttons to appear.

**Notification time.** The daily check time for the expiration blueprint. The default is `08:30:00`.

**Snooze days.** Days to move the due date forward, from 1 to 60. The default is 7.

**Maximum notifications.** Cap on product notifications per run, from 1 to 20. The default is 5. Overdue products are sent before due-soon products.

**Base URL.** The reachable itemized URL used for API calls and tap-through links. The default is `http://homeassistant.local:8080`; change it to your real address.

**Person and zone.** For the shopping reminder, choose the person entity and the store zone entity. The blueprint uses the zone `enter` event, so create the zone first under **Settings → Areas & Zones → Zones** if it does not exist.

**Maximum items.** Cap on shopping-list names in the reminder, from 1 to 20. The default is 8; names are separated with semicolons so product names that contain commas stay readable, and longer lists end with `and N more`.

## Notification counts and actions

The notification message reports only the units that qualify, grouped by location. If a product has 10 units in stock but 3 are overdue, the message is `2 overdue in Storage room, 1 overdue in Kitchen`, not `10 in stock`. Due-soon notifications use the same format, for example `2 due soon in Pantry`. Products without a `next_item_id` are skipped.

The blueprint makes extra read-only `GET /api/items` calls with due-date filters to build these counts and to find all affected units.

Each expiration notification carries the product ID and the `next_item_id` target.

- **Consumed** on an overdue notification consumes every overdue unit of that product. Each unit is consumed with `POST /api/items/{id}/consume`, which is idempotent.
- **Consumed** on a due-soon notification consumes only the single next item, so you do not consume every unit that happens to expire soon.
- **Snooze** on an overdue notification moves every overdue unit of that product to today plus the configured snooze days. On a due-soon notification it moves only the single next item.

Snooze changes the real due dates; there is no separate notification-only snooze state. Other units of the same product are unaffected. Both actions then try to clear the notification tag `itemized-<product id>` on a best-effort basis. Clearing works reliably on Companion App devices; grouped notifications on some platforms may leave a stale entry.

Running the automation manually with **Run** or **Run actions** processes notifications immediately, using the same schedule path. The normal daily trigger uses the configured notification time.

## Troubleshooting

**401 Unauthorized.** The secret is missing, malformed, or revoked. `itemized_auth_header` must include `Bearer ` and a valid `itm_...` token from a Member account. Reload the package after editing `secrets.yaml`.

**Connection error or 404.** The base URL is unreachable from Home Assistant or does not point at itemized. Use a LAN address or reverse-proxy hostname without a path or trailing slash. An Ingress-only URL is not supported in this baseline.

**No notification arrives.** Check that the automation is enabled, the `notify_action` value matches **Developer Tools → Actions** exactly, and `rest_command.itemized_get` exists. An empty expiration or shopping list correctly sends nothing. Test the REST command manually with `path: /api/summary`.

**Buttons do not appear.** The target must be a Companion App notify action. `notify.send_message` targets and some group targets do not render `data.actions`.

**Action does nothing.** Unknown verbs and malformed IDs are ignored by design. Confirm the notification came from this blueprint and still carries an `ITEMIZED_...` action.

## Security notes

Use a dedicated Member token so a leak cannot perform Admin actions, and set an expiration when creating it. Keep the token in `secrets.yaml` only. The blueprints store no credentials and accept the token only through the package secret. Revoke and replace the token if you export or share your Home Assistant configuration.
