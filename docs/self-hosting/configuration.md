---
title: Configuration reference
summary: Complete list of every environment variable read by itemized, with defaults, examples, and UI editability.
audience: admin
entry_point: reference
order: 2
capabilities:
  - self-hosted-deployment
  - subpath-ingress
  - update-checks
  - ui-internationalization
screens: []
---

**No environment variable is mandatory.** Itemized starts out of the box with sensible defaults (`PORT=8080`, `DB_PATH=/data/itemized.db`).

Settings marked **Editable in UI** can be changed anytime under the **Admin** panels in **Settings** (**General**, **Users & SSO**, and **AI & Classification**); values saved in the database take precedence over environment variable defaults, with authoritative exceptions: **`BASE_URL`**, **`DEFAULT_LANGUAGE`**, and **`DISABLE_UPDATE_CHECK`**. When `BASE_URL` or `DEFAULT_LANGUAGE` is set (including `DEFAULT_LANGUAGE=auto`), it overrides the value saved in Settings and renders that field read-only in the UI. When `BASE_URL` is unset, the Base URL saved in Settings is used, falling back to the request host. When `DEFAULT_LANGUAGE` is unset, the **Household Language** saved in Settings is used, falling back to the browser language and then English (or locked to browser auto-detection in Demo Mode).

## Environment variables

| Variable | Default | Example | Editable in UI | Explained in |
| --- | --- | --- | --- | --- |
| `PORT` | `8080` | `8080` | No | [Self-hosting handbook](README.md) |
| `DB_PATH` | `/data/itemized.db` | `/data/itemized.db` | No | [Backups and restore drill](README.md#4-backups-and-restore-drill) |
| `MEDIA_PATH` | `<dirname(DB_PATH)>/media` | `/data/media` | No | [Backups and restore drill](README.md#4-backups-and-restore-drill) |
| `MEDIA_MAX_FILE_SIZE` | `5MB` | `10MB` | No | [Custom field images](#custom-field-images) |
| `PUID` | `1000` | `99` | No | [Unraid Community Apps](unraid.md) |
| `PGID` | `1000` | `100` | No | [Unraid Community Apps](unraid.md) |
| `BASE_URL` | *(request host)* | `https://itemized.example.com` | Only when unset | [Reverse proxy and TLS](README.md#3-reverse-proxy-and-tls) |
| `MCP_OAUTH_ENABLED` | `false` | `true` | No | [OAuth for MCP clients](../configure/mcp-oauth.md) |
| `TRUST_PROXY` | `false` | `true` | No | [Reverse proxy and TLS](README.md#3-reverse-proxy-and-tls) |
| `BASE_PATH` | `/` | `/itemized` | No | [Subpath and Home Assistant Ingress](README.md#subpath-and-home-assistant-ingress) |
| `TRUST_INGRESS_HEADER` | `false` | `true` | No | [Subpath and Home Assistant Ingress](README.md#subpath-and-home-assistant-ingress) |
| `AUTH_MODE` | `local` | `home_assistant` | No | [Home Assistant mode](README.md#home-assistant-mode) |
| `HA_TRUSTED_PROXIES` | `172.30.32.2/32` | `172.30.32.2/32` | No | [Home Assistant mode](README.md#home-assistant-mode) |
| `HA_APP_SLUG` | *(empty)* | `727c692a_itemized` | No | [Home Assistant mode](README.md#home-assistant-mode) |
| `OIDC_ISSUER` | *(disabled)* | `https://auth.example.com/application/o/itemized/` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_CLIENT_ID` | *(empty)* | `itemized-client` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_CLIENT_SECRET` | *(empty)* | `secret-value` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_AUTO_PROVISION` | `false` | `true` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_FORCE` | `false` | `true` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_RECOVERY` | `false` | `true` | No | [Linking accounts to single sign-on](../configure/sso-account-linking.md) |
| `OIDC_SCOPES` | `openid profile email` | `openid profile email groups` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_GROUPS_CLAIM` | `groups` *(when admin group set)* | `entitlements` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `OIDC_ADMIN_GROUP` | *(disabled)* | `itemized-admins` | Yes | [Household accounts and OIDC SSO](../configure/accounts-and-sso.md) |
| `LLM_PROVIDER` | *(disabled)* | `openai-compatible` | Yes | [UPC lookup and AI classification](../configure/upc-and-ai.md) |
| `LLM_MODEL` | *(empty)* | `llama3.2` | Yes | [UPC lookup and AI classification](../configure/upc-and-ai.md) |
| `LLM_RECEIPT_MODEL` | *(empty)* | `gpt-4o` | Yes | Vision model for receipt matching; leave empty to disable. [UPC lookup and AI classification](../configure/upc-and-ai.md) |
| `LLM_BASE_URL` | *(provider default)* | `http://ollama:11434/v1` | Yes | [UPC lookup and AI classification](../configure/upc-and-ai.md) |
| `LLM_API_KEY` | *(empty)* | `sk-...` | Yes | [UPC lookup and AI classification](../configure/upc-and-ai.md) |
| `DEMO_MODE` | `false` | `true` | No | [Demo mode](../get-started/demo-mode.md) |
| `DEMO_RESET_INTERVAL` | `1h` | `30m` | No | [Demo mode](../get-started/demo-mode.md) |
| `DISABLE_UPDATE_CHECK` | `false` | `true` | Only when unset | [Updates and privacy](README.md#updates-and-privacy) |
| `DEFAULT_LANGUAGE` | *(auto / browser)* | `de` or `auto` | Only when unset | [Settings overview](../configure/settings.md) |

### Custom field images

`MEDIA_PATH` sets the local directory where custom field image files are stored. It defaults to `<dirname(DB_PATH)>/media`, which resolves to `/data/media` with the default `DB_PATH=/data/itemized.db`. When running the container as root, the entrypoint creates this directory and assigns it to `PUID:PGID`.

`MEDIA_MAX_FILE_SIZE` caps uploaded custom field images in bytes and accepts human-readable values such as `500KB`, `5MB`, `10MiB`, or a bare integer (case-insensitive; `KB`/`MB`/`GB` are decimal and `KiB`/`MiB`/`GiB` are binary). It defaults to `5MB`. Invalid or non-positive values stop startup with an error. Image uploads are disabled in Demo Mode.

When `DEMO_MODE=true`, LLM configuration is read exclusively from the `LLM_*` environment variables; any `llm_*` values stored in the database are ignored, and visitors cannot change these settings through the UI or `PATCH /api/settings`. `LLM_API_KEY` is never returned by the API, `LLM_BASE_URL` is redacted to an empty string in demo mode, and AI endpoints share a 5-requests-per-minute per-IP rate limit. Leaving `LLM_PROVIDER` unset keeps all LLM features disabled.

`BASE_URL` must be a stable public URL, never a rotating `/api/hassio_ingress/<token>` address. Itemized rejects Base URL values containing `/api/hassio_ingress/`, and an automatic migration removes such values previously saved in Settings.

`MCP_OAUTH_ENABLED=true` enables the optional OAuth 2.1 authorization server for `/mcp`. It requires a configured HTTPS `BASE_URL` (or HTTPS Base URL saved in Settings), is unavailable in demo mode and `AUTH_MODE=home_assistant`, and does not enable dynamic client registration. The client-facing MCP URL must exactly match the configured Base URL plus `/mcp`, including any subpath. See [OAuth for MCP clients](../configure/mcp-oauth.md) for client setup and reverse-proxy discovery routes.

`AUTH_MODE=home_assistant` is an opt-in deployment mode for the `itemized-ha-app` add-on. It trusts `X-Remote-User-*` and `X-Ingress-Path` only from the direct peers in `HA_TRUSTED_PROXIES`, accepts only `itm_...` Personal API Tokens as Bearer credentials, and honors `X-Forwarded-Proto`/`X-Forwarded-Host` for QR/base URLs only from those trusted peers. It disables local/OIDC sign-in and user management, and derives QR label URLs from `HA_APP_SLUG`. Leave `AUTH_MODE` unset or `local` for every other deployment.
