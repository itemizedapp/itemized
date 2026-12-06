---
title: Home Assistant App
summary: Run itemized directly inside Home Assistant OS or Supervised using the first-party itemized-ha-app with Ingress, native user sign-in, and automatic QR panel URLs.
audience: admin
entry_point: self-host
order: 5
capabilities:
  - self-hosted-deployment
  - subpath-ingress
screens: []
---

The first-party Home Assistant App ([`itemizedapp/itemized-ha-app`](https://github.com/itemizedapp/itemized-ha-app)) packages the official multi-architecture `itemized` container image for one-click deployment on Home Assistant OS and Supervised systems. It opens directly in your Home Assistant sidebar through Ingress with no reverse proxy or port forwarding required, and keeps all data in `/data/itemized.db`.

## Install

### One-click (My Home Assistant)

1. [Add the itemized App repository in Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fitemizedapp%2Fitemized-ha-app).
2. Install **itemized** from the App store and click **Start**.

### Manual

1. In Home Assistant, open **Settings → Apps → App Store** (or **Settings → Add-ons → Add-on Store**).
2. Open the three-dot menu, choose **Repositories**, and add `https://github.com/itemizedapp/itemized-ha-app`.
3. Install **itemized**, start it, and open it from the sidebar.

## Authentication and theme sync

By default, the App runs in Home Assistant mode (`auth_mode: home_assistant`), removing any separate login step:

- Your existing Home Assistant user signs you in automatically through Supervisor's trusted `X-Remote-User-*` headers.
- The first Home Assistant administrator (`system-admin`) to open the sidebar panel becomes an **Admin**; other users map to **Member**, with roles and display names synced on every request.
- Browser sessions are stateless (no `itemized_session` cookie), so rotating Ingress tokens never signs users out.
- Home Assistant dark mode automatically synchronizes whenever your appearance preference in itemized is set to **System**.

Local authentication (`auth_mode: local`) and an optional published port (`8080/tcp`) remain available in the App **Configuration** tab for direct LAN browser access or troubleshooting. In `home_assistant` mode, the direct port accepts only `itm_...` Personal API Token `Bearer` requests and returns `403` for unauthenticated browser UI visits.

## QR labels and `base_url`

By default, Supervisor exposes the App slug (`HA_APP_SLUG`), so itemized derives stable panel deep links for printed QR labels:

```text
https://<your-ha>/app/<repo-id>_itemized/go/i/42
```

Home Assistant opens a fresh Ingress session when you scan that label and routes straight to the matching item without exposing an Ingress token or published port.

Leave the App's advanced `base_url` option empty unless labels printed from a LAN browser must resolve remotely (for example, set your Nabu Casa or HTTPS reverse-proxy URL). Never enter a rotating `/api/hassio_ingress/<token>` URL—itemized rejects Ingress URLs for `base_url`.

## Backups and updates

The App configures `backup: cold` so Home Assistant briefly stops itemized while backing up `/data/itemized.db` to capture a consistent SQLite WAL snapshot. Database migrations run automatically on startup; take a backup before downgrading.

## Next steps

- Pair Home Assistant sensors, calendar, shopping list, and Assist actions using the [Home Assistant integration](../configure/home-assistant.md).
- Review security guarantees and trusted-proxy headers in [Home Assistant mode](README.md#home-assistant-mode).
