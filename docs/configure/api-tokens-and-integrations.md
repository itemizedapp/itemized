---
title: API tokens and external integrations
summary: Create long-lived Personal API Tokens and connect itemized to Home Assistant REST sensors, iOS Shortcuts, and custom scripts.
audience: user
entry_point: configure
order: 7
capabilities:
  - user-auth
  - inventory-catalog
screens:
  - settings/api-tokens
  - pair
  - pair-code
---

![Settings page showing the left navigation and Account & Preferences panel](../assets/settings.png)

Personal API Tokens let external tools—such as **Home Assistant**, **iOS Shortcuts**, **Mealie/Tandoor bridges**, or shell scripts—authenticate with itemized without relying on short-lived browser cookies or local password login (even when **Force OIDC** is enabled).

## Creating and revoking tokens

1. Open **Settings → API Tokens**.
2. Enter a descriptive **Token name** (for example, `Home Assistant`) and choose an optional expiration (`Never expires`, `30 days`, `90 days`, or `1 year`).
3. Select **Create Token** and copy the `itm_...` value immediately—for security, itemized stores only a SHA-256 hash and will not show the plaintext token again.
4. Pass the token in the `Authorization` header of any `/api/*` request:

```bash
curl -H "Authorization: Bearer itm_your_token_here" \
  https://itemized.example.com/api/summary
```

Tokens inherit your account's role (**Member** or **Admin**) and survive web logouts and password rotations. If a device or key is ever compromised, click **Revoke** next to the token in **Settings → API Tokens** to invalidate it immediately.

## Browser pairing (`/pair`)

Clients that support browser-mediated pairing (such as the `itemized-hass` Home Assistant integration) can request a one-time pairing code via `POST /api/auth/pairing` and open `/pair/<code>` in your browser. Approving the request mints a standard `itm_...` Personal API Token for your account without copying secrets manually.

## Home Assistant integration

For most setups, install the first-party [Home Assistant integration](home-assistant.md) (`itemized-hass` via HACS) for local App auto-detection, `/pair` browser pairing, SSE live sync, sensors, expiration calendar, two-way `todo` shopping list, and native actions.

Prefer a **zero-HACS** YAML setup? Itemized provides a dedicated `GET /api/summary` endpoint that returns stock, expiration, and shopping-list counts alongside lightweight product lists in one JSON response, which you can poll using Home Assistant's built-in **REST** integration. For zero-HACS actionable notifications, see [Home Assistant blueprints](home-assistant-blueprints.md).

Add your token to Home Assistant's `secrets.yaml`:

```yaml
itemized_api_token: "Bearer itm_your_token_here"
```

Then add a `rest:` block to `configuration.yaml`:

```yaml
rest:
  - resource: https://itemized.example.com/api/summary
    scan_interval: 300
    headers:
      Authorization: !secret itemized_api_token
    sensor:
      - name: "Itemized Due Soon"
        unique_id: itemized_due_soon
        value_template: "{{ value_json.counts.due_soon }}"
        json_attributes:
          - due_soon_products
        icon: mdi:clock-alert-outline

      - name: "Itemized Overdue"
        unique_id: itemized_overdue
        value_template: "{{ value_json.counts.overdue }}"
        json_attributes:
          - overdue_products
        icon: mdi:alert-circle-outline

      - name: "Itemized Shopping List"
        unique_id: itemized_shopping_list
        value_template: "{{ value_json.counts.shopping_list }}"
        json_attributes:
          - shopping_list_products
        icon: mdi:cart-outline

      - name: "Itemized In Stock Items"
        unique_id: itemized_in_stock_items
        value_template: "{{ value_json.counts.in_stock_items }}"
        icon: mdi:package-variant-closed
```

### Example daily expiration alert automation

```yaml
automation:
  - alias: "Itemized: Daily expiring food digest"
    trigger:
      - platform: time
        at: "08:30:00"
    condition:
      - condition: template
        value_template: >
          {{ (states('sensor.itemized_overdue') | int(0)) > 0
             or (states('sensor.itemized_due_soon') | int(0)) > 0 }}
    action:
      - service: notify.mobile_app_your_phone
        data:
          title: "Pantry check"
          message: >
            {{ states('sensor.itemized_overdue') }} overdue and
            {{ states('sensor.itemized_due_soon') }} due soon in itemized.
```

## iOS Shortcuts and scripts

Use the **Get Contents of URL** action in Apple Shortcuts with header `Authorization: Bearer itm_...` to:

- Check what is expiring today via `GET /api/summary`.
- List individual units with filters such as `GET /api/items?status=in_stock&due_after=2026-12-01&due_before=2026-12-07`, or recently consumed items via `GET /api/items?status=consumed&consumed_after=2026-12-01&consumed_before=2026-12-07`. Each item includes `variant_id`, `variant_name`, `notes`, and resolved non-sensitive `custom_fields`.
- Search your pantry by name or barcode via `GET /api/products?status=all&q=milk`.
- Resolve a spoken or typed product name to ranked candidates via `GET /api/resolve?q=milk`.
- Quick-open the next-due unopened unit of a product via `POST /api/products/{id}/open-next`.
- Quick-consume the next-due unit of a product via `POST /api/products/{id}/consume-next`.
- Pin a product to your shopping list via `POST /api/products/{id}/toggle-shopping-list`.

`GET /api/integrations` reports `api_version`, `app_version`, and a `capabilities` object including `items.list`, `items.custom_fields`, `items.notes`, `items.consumed_filters`, and `summary.next_item_id`. Check those booleans instead of parsing versions; a missing or `false` capability means the feature is unavailable, so your automation can degrade gracefully. Summary products also include `next_item_id`, which points at the same soonest-due unit used for `next_due_on_date`, letting an action target one unit without a second lookup.

For safety, fields marked **Sensitive** on a category are always omitted from `GET /api/items` and `GET /api/products`, and `itm_...` Personal API Tokens receive HTTP `403 Forbidden` if they request `GET /api/products/{id}?include_sensitive=true`. Sensitive values are intended as display and API hygiene rather than encrypted-at-rest storage.

See the [HTTP API reference](../api.md) for the complete list of verified endpoints.
