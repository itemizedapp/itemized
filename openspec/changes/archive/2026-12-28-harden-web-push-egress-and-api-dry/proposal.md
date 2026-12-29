# Proposal

## Why

Follow-up review of the recent security, concurrency, and refactoring waves surfaced four targeted gaps worth fixing immediately:

1. `notify.ValidatePublicIP` relies on Go's `netip.Addr.IsPrivate()`, which does not block RFC 6598 shared address space (`100.64.0.0/10`, used by Tailscale and CGNAT) or other non-public IANA special-purpose ranges—allowing SSRF toward tailnet peers on deployments that follow our Tailscale guidance.
2. `newWebPushHTTPClient` clones `http.DefaultTransport` (preserving `Proxy: http.ProxyFromEnvironment`) while forcing `safeWebPushDialContext`, causing Web Push delivery to fail when an operator runs behind an `HTTPS_PROXY`/`HTTP_PROXY` on a private IP.
3. Reverse-proxy setup docs (`docs/self-hosting/README.md` Section 3, `docker-compose.md`, `docker-run.md`, and `binary.md`) still lead with `TRUST_PROXY=true` alone without recommending `TRUSTED_PROXIES`.
4. Small, high-value DRY duplication remains in `internal/api/ratelimit.go` (`Allow` vs `AllowN`), `internal/api/items.go`/`catalog.go` (repeated 28-column item `SELECT` and due-date `ORDER BY` SQL), and four copies of the guarded single-item consume `UPDATE`.

## What Changes

- Extend `notify.ValidatePublicIP` to reject RFC 6598 shared address space (`100.64.0.0/10`) and IANA non-public special-purpose IPv4/IPv6 ranges (including IPv4-mapped IPv6 equivalents).
- Replace the single Web Push transport with a two-transport `webPushRoundTripper`: direct egress (when no proxy applies) always uses a `Proxy: nil` transport with `safeWebPushDialContext`, while requests matching an operator-configured `HTTPS_PROXY`/`HTTP_PROXY` route through a dedicated proxy transport using a standard dialer so private-IP egress proxies work while endpoint validation and redirect rejection remain enforced.
- Promote `TRUSTED_PROXIES` into Section 3 (*Reverse proxy and TLS*) of `docs/self-hosting/README.md` and as commented examples in `docs/self-hosting/docker-compose.md`, `docs/self-hosting/docker-run.md`, and `docs/self-hosting/binary.md`, and document that operator-configured outbound proxies enforce their own LAN egress ACLs in `docs/self-hosting/README.md` and `SECURITY.md`.
- Clean up targeted duplication: delegate `loginRateLimiter.Allow` to `AllowN(key, 1)`, extract shared `itemSelectFromSQL` and `itemDueDateOrderExpr` constants in `internal/api/items.go` (reused in `internal/api/catalog.go`), and extract `consumeItemTx` (reused in `internal/api/items.go` and `internal/api/workflows.go`).
- Explicitly out of scope: splitting `shopping.go`, `items.go`, or `workflows.go` into smaller files (deferred).

## Capabilities

### New Capabilities

### Modified Capabilities
- `push-notifications`: Extend Web Push endpoint/IP SSRF validation to block RFC 6598 shared address space (`100.64.0.0/10`) and IANA non-public special-purpose ranges, and honor operator-configured outbound HTTP proxies (`HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`) via a separate transport while preserving endpoint validation and redirect blocking.

## Impact

- Code: `internal/notify/webpush.go`, `internal/notify/webpush_test.go`, `internal/api/ratelimit.go`, `internal/api/items.go`, `internal/api/catalog.go`, `internal/api/workflows.go`
- Docs & security policy: `docs/self-hosting/README.md`, `docs/self-hosting/configuration.md`, `docs/self-hosting/docker-compose.md`, `docs/self-hosting/docker-run.md`, `docs/self-hosting/binary.md`, `SECURITY.md`
- Changelog: `changelog.d/Security/harden-web-push-egress-and-api-dry.md`
- No schema migrations, no new environment variables, no breaking API changes.
