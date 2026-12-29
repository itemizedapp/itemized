---
title: Self-hosting handbook
summary: Deploy itemized on your own host with TLS, tested SQLite backups, monitoring, and hardening.
audience: admin
entry_point: self-host
order: 1
capabilities:
  - self-hosted-deployment
  - subpath-ingress
  - update-checks
screens: []
---

Follow these eight sections in order to go from an empty host to a production itemized instance with HTTPS, tested backups, and health monitoring.

## 1. Install

Itemized ships as a single Go binary with an embedded React SPA and a single SQLite database file (`WAL` mode). Choose your deployment method:

| Platform | Guide | Best for |
| --- | --- | --- |
| Docker Compose | [Docker Compose](docker-compose.md) | Recommended for Linux servers and homelabs |
| Docker Run | [Docker Run](docker-run.md) | Quick single-container deployments |
| Unraid | [Unraid Community Apps](unraid.md) | Unraid NAS appliances using the Community Apps template in [itemizedapp/itemized-unraid](https://github.com/itemizedapp/itemized-unraid) |
| Home Assistant | [Home Assistant App](home-assistant.md) | Home Assistant OS / Supervised via [itemizedapp/itemized-ha-app](https://github.com/itemizedapp/itemized-ha-app) with Ingress and HA user sign-in |
| Single Binary | [Single Binary](binary.md) | Bare-metal Linux/macOS or systemd without containers |

## 2. First run

1. Open your itemized URL (`http://localhost:8080` or your reverse-proxy HTTPS URL).
2. Complete the **Create Admin Account** screen with an email address and a strong password (at least 8 characters).
3. Open **Settings → Instance Configuration** and confirm **Base URL** matches your public HTTPS URL so printed QR labels resolve cleanly. If you set `BASE_URL` in the container environment, it overrides this field and the field is shown read-only.

## 3. Reverse proxy and TLS

> **Important**: Modern mobile browsers (including iOS Safari and Chrome/Firefox on iOS) disable camera access (`navigator.mediaDevices`) on plain `http://` LAN URLs. Serve itemized over **HTTPS** to use live camera barcode scanning on phones.

Set `TRUST_PROXY=true`, `TRUSTED_PROXIES=<proxy-ip-or-cidr>` (for example `127.0.0.1/32` or `172.18.0.2/32`), and `BASE_URL=https://itemized.example.com` whenever running behind a reverse proxy. `TRUST_PROXY=true` alone trusts forwarding headers from any private or loopback peer, so if port `8080` is reachable directly on the LAN a client can still spoof `X-Forwarded-For` to bypass per-IP rate limiting; setting `TRUSTED_PROXIES` restricts header trust strictly to your proxy. `BASE_URL` is authoritative: it overrides the Base URL stored in Settings (the Settings field becomes read-only), so container environment changes take effect on the next restart.

### Caddy

```caddyfile
itemized.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

### nginx

```nginx
server {
    listen 443 ssl http2;
    server_name itemized.example.com;

    ssl_certificate     /etc/letsencrypt/live/itemized.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/itemized.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Traefik

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.itemized.rule=Host(`itemized.example.com`)"
  - "traefik.http.routers.itemized.entrypoints=websecure"
  - "traefik.http.routers.itemized.tls.certresolver=letsencrypt"
  - "traefik.http.services.itemized.loadbalancer.server.port=8080"
```

### Subpath and Home Assistant Ingress

itemized serves the same binary and image at the origin root (the default), beneath a stable public subpath, or behind Home Assistant Ingress. The embedded SPA is never rebuilt per deployment.

> **Using Home Assistant OS or Supervised?** Install the first-party [Home Assistant App](home-assistant.md) instead of configuring `TRUST_INGRESS_HEADER` manually—it enables [Home Assistant mode](#home-assistant-mode), sidebar Ingress, synced dark mode, and stable `/app/<slug>` QR labels out of the box.

**Static public subpath**

Set `BASE_PATH=/itemized` and `BASE_URL=https://home.example.com/itemized`. The reverse proxy may either preserve `/itemized` when forwarding or strip it; both request shapes are supported. For example:

```nginx
location /itemized/ {
    # Trailing slash on proxy_pass strips the /itemized prefix.
    proxy_pass http://127.0.0.1:8080/;
    # Use proxy_pass http://127.0.0.1:8080; to preserve the prefix instead.
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

- `BASE_URL` must include the public subpath (for example `https://home.example.com/itemized`). Printed QR labels and the OIDC `RedirectURL` use this durable value. When set, `BASE_URL` overrides any Base URL saved in Settings and locks that field read-only.
- Requests for `/itemized` without a trailing slash receive a non-permanent redirect to `/itemized/`.
- `GET /up` always works unprefixed. External monitoring may also use `/itemized/up` when the proxy exposes only the subpath.

**Home Assistant Ingress**

Set `TRUST_INGRESS_HEADER=true` to trust Home Assistant's `X-Ingress-Path` header, which supplies the per-request `/api/hassio_ingress/<token>` prefix. Home Assistant usually strips that prefix before forwarding, and both stripped and preserved shapes work.

> **Warning**: only trust `X-Ingress-Path` when itemized is reachable exclusively through a proxy you control. A trusted header controls generated links and cookie paths; a malformed value is rejected with HTTP 400.

- Keep a stable direct `BASE_URL` (for example `https://home.example.com/itemized`) for printed labels. Never use an ingress URL as `BASE_URL`, because tokens change and printed labels would stop resolving. Values containing `/api/hassio_ingress/` are rejected, and previously saved ingress URLs are removed automatically by a migration.
- Continue to use normal itemized login. The session cookie uses the resolved prefix as its `Path`. When Home Assistant issues a new ingress token, the exact-path cookie no longer matches and you must sign in again; a stable direct URL avoids this.
- OIDC is not guaranteed through dynamic ingress prefixes because per-session callback URLs cannot satisfy fixed identity-provider redirect registration. Use local itemized login under Home Assistant, or a stable direct subpath for OIDC.

### Home Assistant mode

The [`itemized-ha-app`](https://github.com/itemizedapp/itemized-ha-app) add-on can run itemized in an opt-in Home Assistant mode that removes the separate itemized sign-in step. The wrapper exports:

```yaml
AUTH_MODE: home_assistant
TRUST_INGRESS_HEADER: "true"
TRUST_PROXY: "true"
HA_APP_SLUG: <add-on slug from Supervisor>
```

- `AUTH_MODE=home_assistant` authenticates each browser request from Supervisor's `X-Remote-User-Id`, `X-Remote-User-Name`, `X-Remote-User-Display-Name`, and `X-Remote-User-Groups` headers. These headers, `X-Ingress-Path`, and forwarded `X-Forwarded-Proto`/`X-Forwarded-Host` values used for QR/base URLs are trusted only when the direct TCP peer matches `HA_TRUSTED_PROXIES` (default `172.30.32.2/32`). `X-Forwarded-For` is never used for this trust decision, so publishing port `8080` to the LAN does not expose header-based admin access or let a direct client choose the QR host. If you widen `HA_TRUSTED_PROXIES` to include another proxy, that proxy must strip client-supplied `X-Remote-User-*` and `X-Forwarded-*` headers.
- `system-admin` maps to the itemized **Admin** role; all other users map to **Member**. Roles and display names sync on each request, so Home Assistant remains the source of truth.
- Local password setup/login/logout, OIDC, user creation, role editing, and password reset are disabled with HTTP 403. Only Personal API tokens (`Authorization: Bearer itm_...`) are accepted from arbitrary clients; any other Bearer token, including a legacy local session token, is rejected with HTTP 401. Administrators can still delete departed or legacy accounts.
- `HA_APP_SLUG` makes QR labels encode `<proto>://<host>/app/<slug>/go/{i,p,l}/<id>` by default. Set a canonical `BASE_URL` (for example a Nabu Casa URL) in Settings → General if you need labels printed from a LAN browser to resolve remotely.
- Panel deep links & dark-mode sync: embedded app-panel broadcasts keep client navigation in sync with Home Assistant's route and automatically reflect Home Assistant dark mode when your appearance preference is set to **System**.
- Browser sessions are stateless in this mode: no `itemized_session` cookie or session row is created, so rotating ingress tokens do not sign users out.
- Integration pairing & live sync: clients such as `itemized-hass` can pair via `/pair/<code>` (`POST /api/auth/pairing` + `POST /api/auth/pairing/poll`) to receive an explicit-approval `itm_...` token without manual copy-paste, and subscribe to `GET /api/events` (advertised as `events.stream: true` on `GET /api/integrations`) for real-time `inventory.changed` and `shopping_list.changed` updates. See the [Home Assistant integration](../configure/home-assistant.md) guide to connect sensors, calendar, shopping list, and actions.

Leave `AUTH_MODE` unset or set it to `local` for Docker Compose, Unraid, binary, or reverse-proxy deployments. Flipping back to `local` re-enables local sign-in, and itemized allows first-run admin setup when no local password accounts remain.

## 4. Backups and restore drill

Itemized stores structured state in a single SQLite database (`WAL` mode) at `/data/itemized.db` and stores custom field image files in the media directory (`MEDIA_PATH`, defaulting to `/data/media`).

> **Important**: Custom field image bytes live outside SQLite. If you back up only raw `itemized.db`, you must also back up `MEDIA_PATH`; alternatively back up the entire `/data` volume so database and media stay together.

### Create a consistent backup

Use SQLite's online `.backup` command (or stop the container briefly) rather than copying raw files while writes are in flight, and copy the media directory alongside the database:

```bash
sqlite3 ./data/itemized.db ".backup '/backups/itemized-$(date +%F).db'"
cp -a ./data/media "/backups/itemized-media-$(date +%F)"
```

### Run a restore drill

Verify your backup periodically by restoring it into a scratch container and checking both `/up` and your product/item counts:

```bash
mkdir -p /tmp/itemized-restore
cp /backups/itemized-latest.db /tmp/itemized-restore/itemized.db
cp -a /backups/itemized-media-latest /tmp/itemized-restore/media

docker run -d --rm \
  --name itemized-restore-drill \
  -p 18080:8080 \
  -v /tmp/itemized-restore:/data \
  ghcr.io/itemizedapp/itemized:latest

curl -fsS http://127.0.0.1:18080/up
sqlite3 /tmp/itemized-restore/itemized.db "SELECT (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM items) AS items;"

docker stop itemized-restore-drill
rm -rf /tmp/itemized-restore
```

## 5. Upgrading

Database migrations run automatically on startup. Before upgrading:

1. Take a fresh SQLite backup (see [Backups and restore drill](#4-backups-and-restore-drill)).
2. Pull the new image or binary (`docker compose pull && docker compose up -d`).
3. Verify `GET /up` returns `{"status":"ok"}` and inspect container logs for migration output.

## 6. Monitoring

- **Health endpoint**: Poll `GET /up`. A healthy server responds with HTTP `200` and `{"status":"ok"}` without requiring authentication.
- **Logs**: Itemized logs HTTP startup, migration, and error events to `stderr`/`stdout` for collection by Docker, journald, or Loki.

### Updates and privacy

Standalone instances check `https://updates.itemizedapp.com/latest.json` once every 24 hours (3-second timeout, silent failure on air-gapped hosts) to notify admins when a new stable release is available. Only minimal technical headers (`X-Itemized-Instance-Id`, `X-Itemized-Version`, `X-Itemized-OS`, `X-Itemized-Arch`, `X-Itemized-Install-Method`) are sent; the open-source Cloudflare Worker strips network metadata, disables Workers Logs/Traces, and hashes the random UUIDv4 with a secret salt and the current UTC month. Set `DISABLE_UPDATE_CHECK=true` to disable checks and lock the toggle in **Settings → General**, or turn it off anytime in the UI. See [`PRIVACY.md`](https://github.com/itemizedapp/itemized/blob/main/PRIVACY.md) for full details and links to the client and Worker source.

## 7. Hardening

- Serve itemized exclusively over HTTPS behind a reverse proxy.
- Set `TRUST_PROXY=true` only when a trusted reverse proxy sets `X-Forwarded-For` / `X-Real-IP`. Without `TRUSTED_PROXIES`, itemized trusts forwarding headers only from private or loopback peers and uses the rightmost valid `X-Forwarded-For` hop (single-hop proxy). For multi-hop proxy chains (such as Cloudflare -> Caddy/nginx) or deployments reachable directly on the LAN alongside a proxy, set `TRUSTED_PROXIES` to the comma-separated proxy IP/CIDR list.
- If you configure `HTTPS_PROXY` or `HTTP_PROXY` for outbound Web Push notifications, that egress proxy performs target DNS resolution and TCP dialing, so configure private-network egress ACLs on the proxy itself. Itemized still validates push URLs and blocks redirects.
- Run the container as a non-root `PUID`/`PGID` (default `1000:1000`; `99:100` on Unraid).
- Restrict LAN/firewall access if itemized does not need to be exposed to the public internet (e.g., use Tailscale or VPN).
- Consider enabling [OIDC SSO](../configure/accounts-and-sso.md) with `OIDC_FORCE=true` if you already run an identity provider.
- Schedule automated SQLite `.backup` runs and test a restore drill at least quarterly.

## 8. Sizing

Itemized has a minimal footprint suitable for a Raspberry Pi, mini-PC, or NAS:

- **Memory**: ~25–50 MiB RAM at idle; plan for 128 MiB limit with comfortable headroom for FTS5 search and image/barcode assets.
- **CPU**: Minimal; 1 vCPU is more than sufficient for a household.
- **Disk**: The single binary/image is under 40 MB. A household catalog of 1,000 products and 5,000 item records typically uses under 5 MB in SQLite (including WAL and FTS5 indexes).
