# Proposal

## Why

A code audit identified three concrete security gaps in Itemized:

1. **Web Push SSRF:** `UpsertWebPushTarget` validates push endpoints with `strings.HasPrefix` (allowing `http://127.0.0.1.evil.com`, `http://localhost.evil.com`, and direct `http://127.0.0.1`), while `WebPushChannel` uses a bare `http.Client` with no IP-filtering `DialContext`, no redirect rejection, and copies up to 256 bytes of non-2xx upstream response bodies into `last_error`. Any non-admin `member` can register a target and trigger `POST /api/notifications/test` for partial-read SSRF.
2. **Missing baseline HTTP security headers:** The SPA shell and JSON API responses omit `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy` (only custom-field image responses currently set `Content-Security-Policy` and `X-Content-Type-Options`).
3. **Spoofable per-IP rate limiting under `TRUST_PROXY=true`:** `clientIP` in `internal/api/ratelimit.go` scans `X-Forwarded-For` right-to-left skipping all private and local IPs, so a LAN client—either connecting directly or through a proxy that appends the LAN client IP—can spoof `X-Forwarded-For` with arbitrary public IPs to bypass per-IP login, pairing, and demo rate limits.

This change is Wave 1 of a three-wave plan (Security → Concurrency → Maintainability) to close these gaps before adding concurrency tests and refactoring large handlers.

## What Changes

- **Strict Web Push endpoint validation and SSRF protection:**
  - Replace the prefix check in `internal/notify/notify.go` with proper URL parsing requiring `https://`, a non-empty non-localhost host, no credentials, no fragments, and no disallowed IP literals.
  - Harden `WebPushChannel` in `internal/notify/webpush.go` with a custom `DialContext` that validates every resolved IP (blocking loopback, RFC1918/ULA private, link-local including `169.254.169.254`, unspecified, and multicast addresses before dialing the validated IP literal), `CheckRedirect` refusing all redirects, defense-in-depth endpoint validation at send time, and sanitized non-2xx errors that omit raw upstream response body bytes.
  - Provide an explicit test-only mechanism so unit tests backed by `httptest.NewServer` keep working without weakening production defaults.
- **Baseline HTTP security headers and Content Security Policy:**
  - Add a global security headers middleware setting `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: SAMEORIGIN` (preserving same-origin Home Assistant ingress iframe embedding).
  - Emit a Content Security Policy on SPA shell responses (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`), preserving the stricter `Content-Security-Policy: default-src 'none'` on custom-field images.
  - Extract the inline dark-mode initialization `<script>` from `web/index.html` into `web/public/theme-init.js` referenced via `<script src="./theme-init.js"></script>` so `script-src` needs no `'unsafe-inline'` and `transformSPAShell` rewrites the path cleanly under subpaths and ingress prefixes.
- **Rate-limiter proxy trust hardening (Option A — backwards-compatible single-hop + optional `TRUSTED_PROXIES`):**
  - Introduce optional `TRUSTED_PROXIES` environment variable accepting a comma-separated list of IP addresses or CIDR prefixes (failing fast on startup when invalid, ignored when `DisableEnvFallback` is true).
  - When `TRUSTED_PROXIES` is configured, honor forwarding headers only when the direct TCP peer (`r.RemoteAddr`) matches `TRUSTED_PROXIES`, and peel `X-Forwarded-For` from right to left stopping at the rightmost valid IP not in `TRUSTED_PROXIES`.
  - When `TRUST_PROXY=true` and `TRUSTED_PROXIES` is unset, honor forwarding headers only when `r.RemoteAddr` is private or loopback and use the rightmost valid `X-Forwarded-For` entry (single-hop proxy default, stopping LAN clients from spoofing public IPs behind an appending proxy while remaining compatible with existing single-proxy homelab setups).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `push-notifications`: Add strict `https://`-only Web Push endpoint validation, outbound SSRF protections (IP filtering on dial, redirect refusal, defense-in-depth validation on send), and sanitized upstream error messages.
- `user-auth`: Update login rate limiting requirements to define `TRUSTED_PROXIES` CIDR peer verification and right-to-left peeling, plus tightened single-hop `TRUST_PROXY=true` behavior when `RemoteAddr` is private or loopback.
- `self-hosted-deployment`: Add baseline HTTP security headers and SPA Content Security Policy (preserving Home Assistant ingress and `zxing-wasm` scanning) and optional `TRUSTED_PROXIES` CIDR configuration.

## Impact

- **Backend:** `internal/notify/notify.go`, `internal/notify/webpush.go`, `internal/notify/notify_test.go`, `internal/api/notifications.go`, `internal/api/notifications_test.go`, `internal/api/server.go`, `internal/api/ratelimit.go`, `internal/api/ratelimit_test.go`, `internal/api/authconfig.go`, `internal/api/api_test.go`, `internal/api/env_isolation_test.go`, `cmd/itemized/main.go`, `app/app.go`.
- **Frontend:** `web/index.html`, `web/public/theme-init.js`.
- **Docs & release notes:** `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, `SECURITY.md`, `changelog.d/Security/harden-web-push-headers-and-proxy-trust.md`.
- **Database:** No SQLite schema migrations.
- **Dependencies:** No new external dependencies.
