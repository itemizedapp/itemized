# Proposal

## Why

The new `AUTH_MODE=home_assistant` path currently accepts any valid Bearer token, including legacy local session tokens, even though only `itm_...` Personal API Tokens are meant to bypass trusted-header authentication. It also honors `X-Forwarded-Proto`/`X-Forwarded-Host` from any direct peer when `TRUST_PROXY=true`, so a client reaching a published port directly can influence derived QR/base URLs. Both weaken the mode's fail-closed trust boundary.

## What Changes

- In `AUTH_MODE=home_assistant`, accept only `Authorization: Bearer itm_...` Personal API Tokens from arbitrary peers. Reject non-`itm_` Bearer tokens (including legacy local session tokens) with HTTP 401, without falling back to trusted-header authentication.
- Keep trusted Bearer tokens authoritative over Home Assistant headers in HA mode.
- In `AUTH_MODE=home_assistant`, honor `X-Forwarded-Proto` and `X-Forwarded-Host` for durable URL derivation only when the direct TCP peer matches `HA_TRUSTED_PROXIES`. Untrusted direct requests use the request scheme and `Host`.
- Leave `AUTH_MODE=local` forwarding behavior unchanged: `TRUST_PROXY=true` continues to trust forwarded headers from any peer as before.
- Document the HA-mode token restriction and forwarded-header trust boundary, and add regression tests for legacy session tokens, `itm_` tokens, trusted/untrusted forwarded hosts, and local-mode compatibility.

## Capabilities

### New Capabilities
<!-- None. -->

### Modified Capabilities
- `user-auth`: Restrict Home Assistant mode Bearer authentication to `itm_...` Personal API Tokens and reject legacy session tokens from any peer.
- `subpath-ingress`: Restrict Home Assistant mode forwarded-header URL derivation to trusted `HA_TRUSTED_PROXIES` peers while preserving local-mode behavior.

## Impact

- Backend: `internal/api/server.go`, `internal/api/ha_auth.go`, `internal/api/authconfig.go`
- Tests: `internal/api/ha_mode_test.go`, `internal/api/subpath_test.go`
- Docs: `docs/self-hosting/README.md`, `docs/configure/accounts-and-sso.md`
- Changelog: `changelog.d/Security/harden-home-assistant-auth.md`
