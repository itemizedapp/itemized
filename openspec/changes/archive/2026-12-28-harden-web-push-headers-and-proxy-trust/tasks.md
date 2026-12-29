# Tasks

## 1. Web Push Endpoint Validation and SSRF Hardening

- [x] 1.1 Add `ValidatePublicIP` and `ValidateWebPushEndpoint` in `internal/notify/` enforcing `https://`, no userinfo, no fragments, valid port, non-localhost host, and public unicast IP checks (unmapping IPv4-mapped IPv6 addresses), and replace the `strings.HasPrefix` check in `Store.UpsertWebPushTarget` (`internal/notify/notify.go`). Add an explicit test-only hook so `httptest.NewServer` unit tests continue to work without weakening production validation. Verify with `go test ./internal/notify/...`.
- [x] 1.2 Harden `WebPushChannel` in `internal/notify/webpush.go`: configure the default `HTTPClient` transport with `safeWebPushDialContext` (resolving hostnames and rejecting non-public IPs before dialing the validated IP literal), set `CheckRedirect` to reject all redirects, re-validate `cfg.Endpoint` inside `Send`, and sanitize non-2xx errors (other than `404`/`410`) to report only the HTTP status code without echoing upstream response body bytes into `last_error`. Verify with `go test ./internal/notify/...`.
- [x] 1.3 Add unit and API tests in `internal/notify/notify_test.go` and `internal/api/notifications_test.go` covering spoofed prefixes (`http://127.0.0.1.evil.com`, `http://localhost:8080`, `http://127.0.0.1`), private/loopback/link-local/IPv4-mapped IP rejection, redirect refusal, pre-existing bad DB rows rejected on send, and sanitized non-2xx error messages (no response body leakage). Verify with `go test ./internal/notify/... ./internal/api -run 'Test.*Push|Test.*Notif'`.

## 2. Baseline HTTP Security Headers and Content Security Policy

- [x] 2.1 Extract the inline dark-mode initialization `<script>` from `web/index.html` into `web/public/theme-init.js` and reference `<script src="./theme-init.js"></script>` in `<head>` (keeping it synchronous for zero-FOUC dark mode). Verify `transformSPAShell` rewrites it under root, static subpath, and ingress prefixes and run `npm --prefix web test`.
- [x] 2.2 Add baseline security headers middleware (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`) to `Server.Handler()` and set the SPA `Content-Security-Policy` (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`) on HTML responses in `spaHandler()` without overwriting the stricter `default-src 'none'` CSP on `GET /api/custom-field-images/{id}`. Verify with new assertions in `internal/api/api_test.go` (including subpath/ingress shell rewriting of `./theme-init.js`) and `go test ./internal/api -run 'TestSecurity|TestCustomFieldImage|TestSubpath'`.

## 3. Rate-Limiter Proxy Trust Hardening (`TRUSTED_PROXIES` and Single-Hop `TRUST_PROXY`)

- [x] 3.1 Refactor `ParseTrustedProxies` in `internal/api/authconfig.go` to share a CIDR/IP list parser and add `ParseOptionalTrustedProxies` returning `(nil, nil)` when empty and descriptive `TRUSTED_PROXIES` errors on malformed entries. Add `TrustedProxies []netip.Prefix` on `api.Server`, wire `TRUSTED_PROXIES` in `cmd/itemized/main.go` (failing fast on invalid values), and verify embedded isolation in `app/app.go` and `internal/api/env_isolation_test.go` when `DisableEnvFallback` is `true`. Verify with `go test ./internal/api -run 'Test.*Env|Test.*HA|Test.*TrustedProxies' ./app/...`.
- [x] 3.2 Update `clientIP` in `internal/api/ratelimit.go` (and add a `s.clientIP(r)` helper used by all login, pairing, and demo rate limiters): when `TrustedProxies` is non-empty, trust forwarding headers only from matching `RemoteAddr` peers and peel `X-Forwarded-For` right-to-left skipping only `TrustedProxies`; when `TrustProxy` is `true` without `TrustedProxies`, trust forwarding headers only from private/loopback `RemoteAddr` peers and return the rightmost valid `X-Forwarded-For` IP (no private-IP skipping). Add tests in `internal/api/ratelimit_test.go` and `internal/api/api_test.go` covering single-hop LAN spoofing, untrusted direct peers, multi-hop `TRUSTED_PROXIES` peeling, and startup validation. Verify with `go test ./internal/api -run 'TestLoginRateLimiter|TestSecurity|TestClientIP'`.

## 4. Documentation

- [x] 4.1 Update `docs/self-hosting/configuration.md` to document `TRUSTED_PROXIES` (default empty, example CIDRs, relationship to `TRUST_PROXY`) and update `docs/self-hosting/README.md` and `SECURITY.md` with the tightened single-hop `TRUST_PROXY=true` behavior and multi-hop `TRUSTED_PROXIES` guidance (ensuring `audience: user` docs remain concise and compliant with `docs-check` rules). Verify with `go test ./internal/docsverify`.

## 5. Verification

- [x] 5.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `npm --prefix web test`, `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`). Fix any diagnostics or failures reported.

## 6. Changelog Fragment

- [x] 6.1 Add `changelog.d/Security/harden-web-push-headers-and-proxy-trust.md` following `.agents/rules/changelog.md` summarizing the Web Push SSRF hardening, baseline security headers/CSP, and rate-limiter proxy trust fixes, including an indented `Upgrade note:` documenting the optional `TRUSTED_PROXIES` environment variable and single-hop `TRUST_PROXY=true` behavior. Verify formatting with `make release-check`.

## Workflow follow-up

- Review implementation and run security checks before opening or merging a PR.
- Archive `harden-web-push-headers-and-proxy-trust` with `/openspec-archive-change` once implemented and verified.
