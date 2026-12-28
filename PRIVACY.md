# Privacy

itemized is designed to run on your own hardware with no account or cloud dependency. To notify administrators when a new stable release is available and help maintainers understand active adoption, standalone instances perform a minimal, privacy-respecting update check once every 24 hours.

This document describes the exact data sent, how it is processed, where the code lives, and how to turn it off.

## What is sent

When update checks are enabled on a standalone, non-demo release build, itemized sends an HTTPS `GET` request to `https://updates.itemizedapp.com/latest.json` with a 3-second timeout and strictly these headers:

| Header | Example | Purpose |
| --- | --- | --- |
| `X-Itemized-Instance-Id` | `3f8b4e2a-...` (random UUIDv4) | Deduplicates daily/monthly active instances without identifying you |
| `X-Itemized-Version` | `1.17.0` | Tracks active release distribution |
| `X-Itemized-OS` | `linux` | Tracks operating system support (`runtime.GOOS`) |
| `X-Itemized-Arch` | `amd64` / `arm64` | Tracks CPU architecture support (`runtime.GOARCH`) |
| `X-Itemized-Install-Method` | `docker`, `ha_app`, or `binary` | Tracks deployment method support |
| `User-Agent` | `itemized/1.17.0` | Standard HTTP client identifier |

No query parameters or request body are sent.

## What is never collected

itemized never transmits or stores:

- Inventory data, product names, categories, locations, prices, barcodes, or images
- User accounts, email addresses, usernames, or user counts
- Hostnames, domain names, reverse-proxy URLs (`BASE_URL`), or LAN addresses
- IP addresses (`CF-Connecting-IP`, `X-Forwarded-For`, or Cloudflare `request.cf` metadata)
- API keys, OIDC credentials, printer endpoints, or crash/error logs

Development builds (`dev`), Demo Mode (`DEMO_MODE=true`), and embedded library instances (`app.New`) never send update checks and never generate an `instance_id`.

## How the receiver processes check-ins

The update receiver is an open-source Cloudflare Worker backed by D1:

- **No IP or request-log retention**: Worker code never reads `CF-Connecting-IP` or `request.cf`, and Cloudflare Workers Logs & Traces are explicitly disabled (`observability.enabled = false`) in [`workers/updates/wrangler.toml`](workers/updates/wrangler.toml).
- **Monthly salted hashing**: The raw `instance_id` is never persisted. Before writing to D1, the Worker hashes it with a secret salt and the current UTC month:
  ```text
  SHA-256(instance_id + ":" + YYYY-MM + ":" + SECRET_SALT)
  ```
  When the UTC month rolls over, every instance produces a new, cryptographically unlinkable hash, preventing cross-month tracking.
- **Same-day deduplication**: Check-ins are upserted on `(day, instance_hash)`, so repeated restarts on the same day update one row rather than double-counting.
- **Public aggregate statistics**: Aggregate counts (`dau` spanning today and yesterday UTC, `mau`, `new_2d` for instances first seen over the past 2 UTC days, `dropped_2d` for instances that stopped checking in after a 1-day grace buffer—both suppressed to `null` during UTC days 1–4 to preserve monthly unlinkability—and coarse breakdowns by `version`, `install_method`, `os`, and `arch`) are published without identifiers or hashes at `https://updates.itemizedapp.com/stats` (edge-cached for 5 minutes).

## Auditable source code

- Go client & lazy `instance_id` generation: [`internal/updates/`](internal/updates/)
- Cloudflare Worker receiver & hashing logic: [`workers/updates/src/index.ts`](workers/updates/src/index.ts)
- Worker configuration (`observability.enabled = false`): [`workers/updates/wrangler.toml`](workers/updates/wrangler.toml)
- D1 schema: [`workers/updates/migrations/0001_initial.sql`](workers/updates/migrations/0001_initial.sql)
- Public deployment workflow: [`.github/workflows/deploy-update-worker.yml`](.github/workflows/deploy-update-worker.yml)
- Stable release publishing step: [`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml)

## How to opt out

You can disable update checks in either of two ways:

1. **Environment variable (locks the UI toggle):** Set `DISABLE_UPDATE_CHECK=true` and restart itemized. When set before first boot, no `instance_id` is ever generated.
2. **Admin UI:** Open **Settings → Admin → General → Updates & Version** and uncheck **Check for updates automatically**. This stops future checks immediately without a restart.

Air-gapped instances require no configuration—failed or timed-out update checks fail silently after 3 seconds without affecting startup, shutdown, or normal use.
