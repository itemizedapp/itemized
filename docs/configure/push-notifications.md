---
title: Push notifications
summary: Enable daily PWA push digests for expiring items and your shopping list on iOS, Android, and desktop.
audience: user
entry_point: configure
order: 5
capabilities:
  - push-notifications
  - subpath-ingress
screens:
  - settings/notifications
---

![Settings Notifications panel showing device enrollment and daily digest schedule](../assets/settings-notifications.png)

Itemized sends per-user daily digest push notifications directly to your phone or desktop browser using standard Web Push (VAPID)—no external push service account or API key required.

## Prerequisites

- **HTTPS required**: Browsers only allow Web Push enrollment over HTTPS (or `localhost`). Serve itemized behind a reverse proxy, Tailscale HTTPS, or Cloudflare Tunnel. See [Self-hosting: Reverse proxy and TLS](../self-hosting/README.md#3-reverse-proxy-and-tls).
- **iOS Home Screen app**: On iPhone and iPad, Safari requires installing itemized to your Home Screen first (**Share → Add to Home Screen**) and opening it from that icon before enabling notifications. See [Install itemized on your phone](../get-started/install-pwa.md).

## Enrolling a device

1. Open **Settings → Notifications** on the device you want to receive alerts.
2. Select **Enable on This Device** and grant browser notification permission.
3. Click **Send Test Notification** to confirm end-to-end delivery.

Each household member manages their own enrolled devices and can remove old devices anytime from **Settings → Notifications**. Stale browser subscriptions are pruned automatically.

## Digest schedule

Under **Daily Digest Schedule**, configure each digest independently with its own send time and day-of-week selector (ordered Monday through Sunday):

- **Expiring & Overdue Items**: Sends a summary on the selected days when items are due soon or overdue, opening directly to **Due Soon** or **Overdue** when tapped. Items with an individual name are formatted as `Product Name (Item Name)` in the alert preview, while unnamed items show `Product Name`. Skipped automatically when nothing is expiring.
- **Shopping List / Low Stock**: Sends a separate alert on the selected days when products are on your shopping list, opening directly to **Shopping List** when tapped. Skipped when empty.
- **Send time & days**: Each digest uses its own 24-hour send time (default `08:30`) and weekday toggles (defaulting to all 7 days), evaluated in the household timezone. Unchecking all 7 days disables that digest; re-enabling restores all 7 days (or your prior selection when turned off with the checkbox). Set an IANA **Timezone** (for example `America/New_York`) under **Settings → General** to use a zone other than the server's local timezone; leaving it blank falls back to the container `TZ`.

Select **Save Digest Preferences** to apply changes. Push notifications are disabled in [demo mode](../get-started/demo-mode.md).
