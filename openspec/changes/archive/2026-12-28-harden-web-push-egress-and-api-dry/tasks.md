# Tasks

## 1. Web Push IP Validation and Outbound Proxy Routing

- [x] 1.1 Extend `ValidatePublicIP` in `internal/notify/webpush.go` with explicit `nonPublicIPPrefixes` covering RFC 6598 (`100.64.0.0/10`) and IANA non-public special-purpose IPv4/IPv6 ranges (`0.0.0.0/8`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `240.0.0.0/4`, `100::/64`, `2001:db8::/32`, `64:ff9b::/96`, `64:ff9b:1::/48`) and leave `isPrivateOrLocal` in `internal/api/ratelimit.go` unchanged; update `internal/notify/webpush_test.go` to move `198.51.100.10` to invalid, use a public IP literal (`93.184.216.34`) as valid, and verify `100.64.0.1`, `100.100.100.100`, `::ffff:100.64.0.1`, `198.18.0.1`, `2001:db8::1`, and `64:ff9b::10.0.0.1` are rejected by `go test ./internal/notify`.
- [x] 1.2 Replace the single transport in `newWebPushHTTPClient` (`internal/notify/webpush.go`) with a two-transport `webPushRoundTripper` and `newWebPushHTTPClientWithProxy(proxyFunc)` helper so direct requests (`proxyFunc` returns `nil`) use `Proxy: nil` + `safeWebPushDialContext` while proxied requests use a standard `net.Dialer` (`Timeout: 10s`, `KeepAlive: 30s`), keeping `CheckRedirect: rejectWebPushRedirect` on both paths; add unit tests in `internal/notify/webpush_test.go` verifying direct private/CGNAT blocking and forwarding through a local `httptest.NewServer` proxy, confirmed via `go test ./internal/notify`.

## 2. Proxy and Egress Documentation

- [x] 2.1 Promote `TRUSTED_PROXIES` into Section 3 (*Reverse proxy and TLS*) of `docs/self-hosting/README.md` (explaining why `TRUST_PROXY=true` alone lets direct LAN peers spoof `X-Forwarded-For` when port `8080` is reachable) and add commented `TRUSTED_PROXIES` examples to `docs/self-hosting/docker-compose.md`, `docs/self-hosting/docker-run.md`, and `docs/self-hosting/binary.md`; verify `docs/self-hosting/configuration.md` remains consistent with Section 3.
- [x] 2.2 Document in `docs/self-hosting/README.md` (Section 7 *Hardening*) and `SECURITY.md` that when `HTTPS_PROXY`/`HTTP_PROXY` is set for outbound Web Push, the egress proxy performs DNS resolution and dialing and must enforce its own private-network egress ACLs; verify links and wording during `make docs-check`.

## 3. Targeted API DRY Cleanups

- [x] 3.1 Simplify `loginRateLimiter.Allow` in `internal/api/ratelimit.go` to delegate directly to `l.AllowN(key, 1)` and verify `go test ./internal/api -run TestLoginRateLimiter` (or the rate limiter tests in `internal/api/ratelimit_test.go`) passes.
- [x] 3.2 Extract `const itemSelectFromSQL` and `const itemDueDateOrderExpr` in `internal/api/items.go` to replace the 6 repeated 28-column item `SELECT` blocks and 7 repeated due-date `ORDER BY` expressions across `internal/api/items.go` and `internal/api/catalog.go`, and extract `consumeItemTx(ctx, tx, id, today, reason, now) (bool, error)` to replace the 4 duplicated guarded single-item consume `UPDATE` blocks in `internal/api/items.go` and `internal/api/workflows.go`; verify `go test -race -timeout 60s ./internal/api -run TestConcurrent` passes.

## 4. Verification and Changelog

- [x] 4.1 Run `go test ./...`, `go vet ./...`, `gopls check` on all modified Go files, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`, resolving any diagnostics or errors and noting any 800+ word warnings.
- [x] 4.2 Add `changelog.d/Security/harden-web-push-egress-and-api-dry.md` following `.agents/rules/changelog.md` summarizing the CGNAT/special-purpose IP blocking and outbound proxy handling for Web Push, and verify formatting with `make release-check`.
