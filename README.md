<!-- Generated from docs/ by `make docs-build`. Do not edit by hand; update files under docs/ or web/scripts/docs/readme.ts instead. -->

<p align="center">
  <img src="web/public/icon-192.png" alt="itemized logo" width="96" height="96" />
</p>

<h1 align="center">itemized</h1>

<p align="center">
  <strong>Self-hosted household inventory management, expiration tracking, barcode scanning, push notifications, and universal QR label printing.</strong>
</p>

<p align="center">
  <a href="https://demo.itemizedapp.com"><strong>🚀 Try the Live Demo</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/get-started/getting-started.md">User Guide</a>
  &nbsp;·&nbsp;
  <a href="docs/self-hosting/README.md">Self-Hosting</a>
  &nbsp;·&nbsp;
  <a href="docs/api.md">API</a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <sub>No login required on the live demo — sample household data resets automatically every hour.</sub>
</p>

<p align="center">
  <img src="docs/assets/inventory.png" alt="Itemized inventory dashboard showing In Stock products, sidebar counts, and location tree" width="900" />
</p>

---

## What itemized does

Itemized is designed to make tracking everything in your pantry, fridge, freezers, and storage shelves fast and effortless—from your phone at the grocery store or a desktop with a USB barcode scanner.

- **[Inventory and expiration tracking](docs/use/inventory-and-expiration.md)**: Track stock quantities, Due Soon and Overdue alerts, rolling-average due dates, one-tap quick-consume, and bulk item actions.
- **[Locations and categories](docs/use/locations-and-categories.md)**: Organize storage areas and product categories in nested trees, mark freezers, and print location QR labels.
- **[Barcode scanning and workflows](docs/use/barcode-scanning.md)**: Use your phone camera, native QR quick actions, or a USB/Bluetooth scanner to Purchase, Consume, Open, Transfer, and Audit stock.
- **[Variants and barcodes](docs/use/variants-and-barcodes.md)**: Group brands and package sizes under one product, attach multiple barcodes, and merge duplicate products.
- **[Shopping list and minimum stock](docs/use/shopping-list.md)**: Surface low-stock items automatically, add items with Add to Cart, and keep household inventory synced.
- **[Search and keyboard shortcuts](docs/use/search-and-shortcuts.md)**: Find products instantly with typo-tolerant FTS5 search and navigate desktop views with Gmail-style shortcuts.
- **[Shopping workspace and stores](docs/use/shopping-mode.md)**: Organize your shopping list by store aisles, stage purchases with optional store and price details into In Cart, batch-print labels, and Put Away groceries.
- **[Label printing and visual label designer](docs/configure/label-printing.md)**: Print scannable QR labels to Zebra, Brother QL, TSPL, CUPS/IPP, or local browser printers at any label size with the visual label designer.
- **[UPC lookup and AI classification](docs/configure/upc-and-ai.md)**: Automatically look up unknown retail barcodes across the Open Facts databases and optionally normalize names with an LLM.
- **[Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md)**: Manage household users, Admin and Member roles, passwords, appearance, quick actions, and optional OpenID Connect single sign-on.
- **[Linking accounts to single sign-on](docs/configure/sso-account-linking.md)**: How an existing itemized account gets linked to an OIDC identity, and how to recover when you cannot sign in.
- **[Settings overview](docs/configure/settings.md)**: Navigate Personal and Admin Settings panels for Account, Language & Preferences, Notifications, API Tokens, General, Users & SSO, AI, and Label Printing.
- **[Push notifications](docs/configure/push-notifications.md)**: Enable daily PWA push digests for expiring items and your shopping list on iOS, Android, and desktop.
- **[Home Assistant integration](docs/configure/home-assistant.md)**: Connect itemized to Home Assistant via HACS with one-click pairing, live updates, sensors, calendar, two-way shopping list, native actions, and blueprints.
- **[API tokens and external integrations](docs/configure/api-tokens-and-integrations.md)**: Create long-lived Personal API Tokens and connect itemized to Home Assistant REST sensors, iOS Shortcuts, and custom scripts.
- **[Home Assistant blueprints](docs/configure/home-assistant-blueprints.md)**: Import zero-HACS itemized automation blueprints for actionable expiration alerts and grocery-trip shopping reminders using the REST command package.
- **[MCP server](docs/configure/mcp-server.md)**: Connect AI assistants (Claude, Vibe, etc.) to your itemized inventory using the Model Context Protocol.
- **[OAuth for MCP clients](docs/configure/mcp-oauth.md)**: Connect claude.ai, Home Assistant, and Claude Code to itemized with OAuth 2.1 and PKCE.

---

## Languages

Itemized ships with **18 built-in languages** embedded directly in the binary (lazy-loaded on demand with no external CDN requests):

English · Deutsch · Français · Español · Nederlands · Italiano · Português (Brasil) · Polski · Svenska · Norsk bokmål · Dansk · Suomi · Čeština · 日本語 · 简体中文 · 繁體中文 · 한국어 · Türkçe

Each household member can choose their own UI language or inherit browser auto-detection, while **Household Language** (`DEFAULT_LANGUAGE` or **Settings → General**) keeps OpenFoodFacts localized title lookups, optional AI product naming, and receipt matching consistent across your shared catalog. See [Settings overview](docs/configure/settings.md) and [Household language behavior](docs/configure/upc-and-ai.md#household-language-behavior).

---

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <a href="docs/use/barcode-scanning.md"><img src="docs/assets/scanner.png" alt="Scan drawer showing camera scanner and workflow mode tabs" width="440" /></a><br />
      <strong><a href="docs/use/barcode-scanning.md">Barcode scanning and workflows</a></strong>
    </td>
    <td align="center" width="50%">
      <a href="docs/use/shopping-list.md"><img src="docs/assets/shopping-list.png" alt="Shopping List view showing store-organized categories and Add to Cart actions" width="440" /></a><br />
      <strong><a href="docs/use/shopping-list.md">Shopping list and minimum stock</a></strong>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/use/inventory-and-expiration.md"><img src="docs/assets/product-detail.png" alt="Product detail page with expiration tracking in itemized" width="440" /></a><br />
      <strong><a href="docs/use/inventory-and-expiration.md">Inventory and expiration tracking</a></strong>
    </td>
    <td align="center" width="50%">
      <a href="docs/configure/label-printing.md"><img src="docs/assets/settings-printers.png" alt="Label Printing panel in Settings showing the Visual Label Designer with live preview and 3×3 layout grid" width="440" /></a><br />
      <strong><a href="docs/configure/label-printing.md">Label printing and visual label designer</a></strong>
    </td>
  </tr>
</table>

<p align="center">
  <a href="docs/get-started/install-pwa.md"><img src="docs/assets/mobile-pwa.png" alt="Itemized running on a mobile phone with top Inventory and Shopping tabs and bottom Scan dock" width="260" /></a><br />
  <strong><a href="docs/get-started/install-pwa.md">Install itemized on your phone</a></strong>
</p>

---

## Quick Start

Pre-built multi-architecture images (`linux/amd64` and `linux/arm64`) are published to GitHub Container Registry at `ghcr.io/itemizedapp/itemized:latest`.

### Docker Compose (Recommended)

```yaml
services:
  itemized:
    image: ghcr.io/itemizedapp/itemized:latest
    container_name: itemized
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - ./data:/data
    environment:
      BASE_URL: https://itemized.example.com
      TRUST_PROXY: "true"
      TZ: America/New_York
```

```bash
docker compose up -d
```

### Docker Run

```bash
docker run -d \
  --name itemized \
  --restart unless-stopped \
  -p 8080:8080 \
  -v /path/to/appdata/itemized:/data \
  -e BASE_URL=https://itemized.example.com \
  -e TRUST_PROXY=true \
  -e TZ=America/New_York \
  ghcr.io/itemizedapp/itemized:latest
```

Open `http://localhost:8080` (or your reverse-proxy URL) to complete first-run administrator setup.

### Other Deployment Options

| Platform | Guide | Best for |
| --- | --- | --- |
| Docker Compose | [Docker Compose](docs/self-hosting/docker-compose.md) | Recommended for Linux servers and homelabs |
| Docker Run | [Docker Run](docs/self-hosting/docker-run.md) | Quick single-container deployments |
| Unraid | [Unraid Community Apps](docs/self-hosting/unraid.md) | Unraid NAS appliances using the Community Apps template in [itemizedapp/itemized-unraid](https://github.com/itemizedapp/itemized-unraid) |
| Home Assistant | [Home Assistant App](docs/self-hosting/home-assistant.md) | Home Assistant OS / Supervised via [itemizedapp/itemized-ha-app](https://github.com/itemizedapp/itemized-ha-app) with Ingress and HA user sign-in |
| Single Binary | [Single Binary](docs/self-hosting/binary.md) | Bare-metal Linux/macOS or systemd without containers |

---

## HTTPS & Reverse Proxy

Modern mobile browsers (including iOS Safari and Chrome/Firefox on iOS) disable camera access (`navigator.mediaDevices`) and PWA push notifications on plain `http://` LAN URLs. Serve itemized over **HTTPS** behind a reverse proxy (Caddy, nginx, Traefik, or Tailscale Serve) with `TRUST_PROXY=true` and `BASE_URL=https://itemized.example.com`.

See [Reverse proxy and TLS](docs/self-hosting/README.md#3-reverse-proxy-and-tls) for ready-to-use Caddy, nginx, and Traefik configurations.

---

## Configuration

**No environment variable is mandatory.** Settings marked **Editable in UI** can be changed anytime under the **Admin** panels in **Settings** (**General**, **Users & SSO**, and **AI & Classification**); values saved in the database take precedence over environment variable defaults. See [Configuration reference](docs/self-hosting/configuration.md) for full details.

| Variable | Default | Example | Editable in UI | Explained in |
| --- | --- | --- | --- | --- |
| `PORT` | `8080` | `8080` | No | [Self-hosting handbook](docs/self-hosting/README.md) |
| `DB_PATH` | `/data/itemized.db` | `/data/itemized.db` | No | [Backups and restore drill](docs/self-hosting/README.md#4-backups-and-restore-drill) |
| `MEDIA_PATH` | `<dirname(DB_PATH)>/media` | `/data/media` | No | [Backups and restore drill](docs/self-hosting/README.md#4-backups-and-restore-drill) |
| `MEDIA_MAX_FILE_SIZE` | `5MB` | `10MB` | No | [Custom field images](docs/self-hosting/configuration.md#custom-field-images) |
| `PUID` | `1000` | `99` | No | [Unraid Community Apps](docs/self-hosting/unraid.md) |
| `PGID` | `1000` | `100` | No | [Unraid Community Apps](docs/self-hosting/unraid.md) |
| `BASE_URL` | *(request host)* | `https://itemized.example.com` | Only when unset | [Reverse proxy and TLS](docs/self-hosting/README.md#3-reverse-proxy-and-tls) |
| `MCP_OAUTH_ENABLED` | `false` | `true` | No | [OAuth for MCP clients](docs/configure/mcp-oauth.md) |
| `TRUST_PROXY` | `false` | `true` | No | [Reverse proxy and TLS](docs/self-hosting/README.md#3-reverse-proxy-and-tls) |
| `BASE_PATH` | `/` | `/itemized` | No | [Subpath and Home Assistant Ingress](docs/self-hosting/README.md#subpath-and-home-assistant-ingress) |
| `TRUST_INGRESS_HEADER` | `false` | `true` | No | [Subpath and Home Assistant Ingress](docs/self-hosting/README.md#subpath-and-home-assistant-ingress) |
| `AUTH_MODE` | `local` | `home_assistant` | No | [Home Assistant mode](docs/self-hosting/README.md#home-assistant-mode) |
| `HA_TRUSTED_PROXIES` | `172.30.32.2/32` | `172.30.32.2/32` | No | [Home Assistant mode](docs/self-hosting/README.md#home-assistant-mode) |
| `HA_APP_SLUG` | *(empty)* | `727c692a_itemized` | No | [Home Assistant mode](docs/self-hosting/README.md#home-assistant-mode) |
| `OIDC_ISSUER` | *(disabled)* | `https://auth.example.com/application/o/itemized/` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_CLIENT_ID` | *(empty)* | `itemized-client` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_CLIENT_SECRET` | *(empty)* | `secret-value` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_AUTO_PROVISION` | `false` | `true` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_FORCE` | `false` | `true` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_RECOVERY` | `false` | `true` | No | [Linking accounts to single sign-on](docs/configure/sso-account-linking.md) |
| `OIDC_SCOPES` | `openid profile email` | `openid profile email groups` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_GROUPS_CLAIM` | `groups` *(when admin group set)* | `entitlements` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `OIDC_ADMIN_GROUP` | *(disabled)* | `itemized-admins` | Yes | [Household accounts and OIDC SSO](docs/configure/accounts-and-sso.md) |
| `LLM_PROVIDER` | *(disabled)* | `openai-compatible` | Yes | [UPC lookup and AI classification](docs/configure/upc-and-ai.md) |
| `LLM_MODEL` | *(empty)* | `llama3.2` | Yes | [UPC lookup and AI classification](docs/configure/upc-and-ai.md) |
| `LLM_RECEIPT_MODEL` | *(empty)* | `gpt-4o` | Yes | Vision model for receipt matching; leave empty to disable. [UPC lookup and AI classification](docs/configure/upc-and-ai.md) |
| `LLM_BASE_URL` | *(provider default)* | `http://ollama:11434/v1` | Yes | [UPC lookup and AI classification](docs/configure/upc-and-ai.md) |
| `LLM_API_KEY` | *(empty)* | `sk-...` | Yes | [UPC lookup and AI classification](docs/configure/upc-and-ai.md) |
| `DEMO_MODE` | `false` | `true` | No | [Demo mode](docs/get-started/demo-mode.md) |
| `DEMO_RESET_INTERVAL` | `1h` | `30m` | No | [Demo mode](docs/get-started/demo-mode.md) |
| `DISABLE_UPDATE_CHECK` | `false` | `true` | Only when unset | [Updates and privacy](docs/self-hosting/README.md#updates-and-privacy) |
| `DEFAULT_LANGUAGE` | *(auto / browser)* | `de` or `auto` | Only when unset | [Settings overview](docs/configure/settings.md) |

---

## Development

```bash
# Run docs checks, Go vet/tests, and frontend tests
make check

# Build full single binary (embeds web/dist)
make build

# Regenerate static docs, in-app Help, and README.md
make docs-build

# Run locally in demo mode
DEMO_MODE=true DB_PATH=/tmp/itemized-demo.db go run ./cmd/itemized

# Build Docker image locally
docker build -t itemized:local .
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for our contribution policy (bug reports & feature ideas welcome; external PRs not accepted), local development setup, architecture tour, and package map.

---

## AI-Assisted Development & OpenSpec

AI coding assistants are actively used in the development of itemized—helping author specifications, code, tests, and documentation—under human direction and review. To keep changes intentional and reliable, itemized follows a spec-driven workflow with **OpenSpec** (`openspec/`):

- **Spec-first planning**: Changes are proposed, specified, and reviewed before implementation begins.
- **Living specifications**: Archived changes update `openspec/specs/` so humans and AI agents always share an authoritative behavioral contract.
- **Automated verification**: All changes are validated with `make check` (Go tests/vet, API doc contract checks, Vitest frontend tests, and docs/link/freshness checks).

Learn more in the [OpenSpec workflow guide](docs/contributing/openspec.md).

---

## Security

To report a security vulnerability, please see [SECURITY.md](SECURITY.md).

## Privacy

To see how optional update checks protect your privacy (and how to opt out with `DISABLE_UPDATE_CHECK=true`), see [PRIVACY.md](PRIVACY.md).

## License

itemized is licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).
