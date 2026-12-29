# Design

## Context

See [proposal.md](proposal.md) for the security findings driving this change. Key codebase facts that constrain the design:

- `internal/notify/notify.go` validates Web Push endpoints with `strings.HasPrefix` and `internal/notify/webpush.go` uses `&http.Client{Timeout: 15 * time.Second}` with no custom `DialContext` or `CheckRedirect`. Non-2xx responses append up to 256 bytes of response body directly into the returned error (which `RecordTargetError` stores in `notification_targets.last_error`). Existing unit tests in `internal/notify/notify_test.go` and `internal/api/notifications_test.go` rely on `httptest.NewServer` (`http://127.0.0.1`).
- `internal/printer/printer.go` and `internal/printer/drivers.go` already establish the repository's outbound `DialContext` pattern (`ValidatePrinterIP` + DNS resolution check before dialing the resolved IP literal). Unlike printers (which intentionally reach private LAN IPs and loopback CUPS), real Web Push endpoints are always public HTTPS services.
- `web/index.html` contains one inline `<script>` for zero-FOUC dark-mode initialization. `internal/api/server.go`'s `transformSPAShell` already rewrites `<script src="./...">` to `<basePath>/...` for static subpaths and Home Assistant ingress prefixes.
- `web/src/components/BarcodeScanner.tsx` uses `zxing-wasm/reader` (`zxing_reader.wasm`), React uses inline `style={{ ... }}`, and image resize/label previews use `URL.createObjectURL(blob)`. Home Assistant ingress embeds the SPA in a same-origin `<iframe>`.
- `internal/api/authconfig.go` already defines `ParseTrustedProxies` for `HA_TRUSTED_PROXIES`. `internal/api/ratelimit.go`'s `clientIP(r, trustProxy)` currently scans `X-Forwarded-For` right-to-left skipping all private/local IPs.
- `internal/docsverify/envvars_test.go` enforces that every environment variable read in `cmd/` or `internal/` appears in `docs/self-hosting/configuration.md`.
- `app/app.go` exposes `Config.DisableEnvFallback` so embedded instances stay isolated from process env vars.

## Goals / Non-Goals

**Goals:**
- Prevent SSRF (including DNS rebinding, redirect bypass, spoofed hostname prefixes, and partial response-body exfiltration) through Web Push target registration and delivery.
- Add baseline HTTP security headers across all responses and a practical CSP on SPA shell responses without breaking `zxing-wasm`, camera scanning, blob previews, Browser PDF printing, dark-mode init, subpath/ingress deployments, or Home Assistant ingress iframes.
- Close LAN `X-Forwarded-For` rate-limit spoofing for both existing single-proxy `TRUST_PROXY=true` deployments (non-breaking) and multi-hop or explicit proxy deployments via `TRUSTED_PROXIES`.
- Keep all existing unit tests fast and deterministic without weakening production SSRF defaults.

**Non-Goals:**
- Restricting `llm_base_url` or printer endpoints (printers and Ollama intentionally target LAN/loopback; link-local metadata blocking for LLM endpoints is separate).
- Adding `Sec-Fetch-Site` CSRF checks on local cookie auth or gating cookie `Secure` flag on `TrustProxy` (deferred outside Wave 1).
- Refactoring large API handlers or addressing SQLite concurrency (Waves 2 and 3).
- Any SQLite schema migration or renaming of existing migration files.

## Decisions

### 1. Web Push endpoint validation and SSRF hardening

- **`ValidateWebPushEndpoint(raw string) (string, error)`** in `internal/notify/webpush.go` (or `notify.go`):
  - Trim whitespace and parse with `url.Parse`.
  - Require `strings.EqualFold(u.Scheme, "https")`.
  - Require `u.User == nil` (no embedded credentials) and `u.Fragment == "" && u.RawFragment == ""`.
  - Require non-empty `host := strings.ToLower(strings.TrimSpace(u.Hostname()))` with no whitespace or slashes.
  - Validate port if present (1–65535).
  - Reject `host == "localhost"` or `strings.HasSuffix(host, ".localhost")`.
  - If `ip := net.ParseIP(host); ip != nil`, reject any address failing `ValidatePublicIP(ip)` (`!addr.IsValid() || !addr.IsGlobalUnicast() || addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified()`).
  - Return `raw` (trimmed) normalized without loosening scheme or host checks.
- **Note on `addr.IsGlobalUnicast()` / `netip`:** `addr = addr.Unmap()` before checking so IPv4-mapped IPv6 addresses such as `::ffff:127.0.0.1` or `::ffff:169.254.169.254` are evaluated as their underlying IPv4 address.
- **Note on `safeWebPushDialContext`:** Mirrors `safePrinterDialContext` in `internal/printer/drivers.go`, except it enforces `ValidatePublicIP` (blocking RFC1918/ULA private and loopback in addition to link-local, unspecified, and multicast):
  - Splits `addr` into host/port.
  - If `host` is an IP literal, validate immediately and dial directly.
  - Otherwise resolve via `net.DefaultResolver.LookupIPAddr(ctx, host)`, verify every resolved IP passes `ValidatePublicIP`, then dial the validated IP literal directly (eliminating DNS rebinding TOCTOU).
- **`NewWebPushChannel` default `HTTPClient`:**
  - Clones `http.DefaultTransport` (preserving proxy/TLS defaults while setting `DialContext = safeWebPushDialContext`).
  - Sets `Timeout: 15 * time.Second`.
  - Sets `CheckRedirect` to return `errors.New("web push redirects are not allowed")`.
- **Defense-in-depth in `WebPushChannel.Send`:**
  - Re-validate `cfg.Endpoint` with `ValidateWebPushEndpoint` before issuing the HTTP request (protects against pre-existing database rows created before this hardening).
  - On non-2xx responses (other than 404/410 which map to `ErrTargetGone`), drain and discard up to 4 KiB and return `fmt.Errorf("push service returned status %d", resp.StatusCode)` — never echoing upstream response body text into `last_error` or API responses. Log diagnostic context server-side if needed without exposing secrets or raw HTML/body content.
- **Test-only escape hatch:**
  - Add unexported or clearly named test-only flags (`allowInsecureEndpoints bool` or exported `SetAllowInsecureEndpointsForTest` / `AllowInsecureEndpoints` field on `Store` and `WebPushChannel`—prefer unexported helpers inside `internal/notify` tests and an explicit `AllowInsecureEndpointsForTest bool` or custom validator hook avoided in `cmd/itemized` and `app.New`) so tests using `httptest.NewServer` pass without keeping `http://127.0.0.1` in production validation logic.
  - For API tests in `internal/api/notifications_test.go`, either use `httptest.NewTLSServer` with a custom `HTTPClient` + test flag on `NotifyStore` / `WebPushChannel`, or validate endpoint rejection with unit tests while testing enrollment/delivery through the test helper.
- *Alternative considered:* Allowing private IPs via an env var for self-hosted Gotify/ntfy-style relays. Rejected because Web Push (VAPID/RFC 8291) endpoints are browser-vendor push services (FCM, Apple Push, Mozilla AutoPush, WNS) that are always public HTTPS.

### 2. Baseline HTTP security headers and SPA CSP

- **Global headers middleware (`securityHeadersMiddleware`)** applied inside `Server.Handler()` (wrapping `mux` inside `basepath.MiddlewareWithTrust` or outermost on the returned handler so `/up`, `/api/*`, and SPA responses all receive baseline headers):
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `X-Frame-Options: SAMEORIGIN`
- **CSP header scoping:**
  - On SPA HTML responses in `spaHandler()`:
    ```text
    default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
    ```
  - On custom-field image responses in `handleGetCustomFieldImage`: keep the existing stricter `Content-Security-Policy: default-src 'none'` (middleware does not overwrite a CSP header already set by a handler).
  - Do not set a restrictive script CSP on `/api/labels/.../pdf` so browser PDF viewers continue to render smoothly while still inheriting `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Frame-Options: SAMEORIGIN`.
- **Inline script extraction:**
  - Move the theme init IIFE from `web/index.html` into `web/public/theme-init.js`.
  - Replace the inline `<script>...</script>` block in `web/index.html` with `<script src="./theme-init.js"></script>` (kept synchronous in `<head>` to avoid dark-mode flash).
  - Verify `transformSPAShell` rewrites `src="./theme-init.js"` to `<basePath>/theme-init.js` for root (`/`), static subpath (`/itemized/`), and dynamic ingress prefixes (`/api/hassio_ingress/<token>/`).
- **Why each directive is present:**
  - `'wasm-unsafe-eval'` — required for `zxing-wasm/reader` barcode scanning on browsers without native `BarcodeDetector`.
  - `style-src 'self' 'unsafe-inline'` — required for React inline `style={{ ... }}` attributes.
  - `img-src 'self' data: blob:` — required for canvas/object-URL previews and inline SVG data URLs.
  - `media-src 'self' blob:` — required for camera video streams in `BarcodeScanner`.
  - `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` — blocks cross-origin clickjacking while keeping Home Assistant ingress same-origin iframe embedding working.
- *Alternative considered:* Using CSP nonces for the inline theme script. Rejected because extracting 12 static lines into `web/public/theme-init.js` is simpler, cacheable, requires zero per-request HTML rewriting beyond what `transformSPAShell` already does, and keeps `script-src` completely free of `'unsafe-inline'`.

### 3. Rate-limiter proxy trust (Option A)

- **Shared CIDR parsing helper** in `internal/api/authconfig.go`:
  - Extract `parseCIDRList(envName, raw string) ([]netip.Prefix, error)` accepting comma-separated CIDRs or bare IPv4/IPv6 addresses (unmapping IPv4-mapped IPv6 addresses to `/32`, bare IPv6 to `/128`).
  - Keep `ParseTrustedProxies(raw string)` defaulting empty input to `DefaultHATrustedProxies` with error prefix `HA_TRUSTED_PROXIES`.
  - Add `ParseOptionalTrustedProxies(raw string) ([]netip.Prefix, error)` returning `nil, nil` when `strings.TrimSpace(raw) == ""` and error prefix `TRUSTED_PROXIES` on invalid entries.
- **Wiring on `Server`, `cmd/itemized`, and `app`:**
  - Add `TrustedProxies []netip.Prefix` field to `api.Server`.
  - In `cmd/itemized/main.go`, parse `os.Getenv("TRUSTED_PROXIES")` via `api.ParseOptionalTrustedProxies` and `log.Fatalf` on invalid entries; assign `srv.TrustedProxies`.
  - In `app/app.go`, optionally expose `TrustedProxies []netip.Prefix` on `Config` (or leave unset so embedded instances stay isolated when `DisableEnvFallback` is true; `app.New` never reads `TRUSTED_PROXIES` from env when `DisableEnvFallback` is true).
- **Updated `clientIP(r *http.Request, trustProxy bool, trustedProxies []netip.Prefix) string`** (plus `s.clientIP(r)` method used by login, pairing, demo UPC, and demo LLM limiters):
  1. Parse `remote := stripPort(r.RemoteAddr)` and `remoteAddr, remoteOK := netip.ParseAddr(remote)` (unmapped if valid).
  2. **Explicit `TRUSTED_PROXIES` mode (`len(trustedProxies) > 0`):**
     - If `!remoteOK` or `!addrInPrefixes(remoteAddr, trustedProxies)`, return `remote` immediately (ignore `X-Forwarded-For` and `X-Real-IP`).
     - Scan `X-Forwarded-For` right-to-left: skip entries matching `trustedProxies`; return the first (rightmost) valid IP NOT in `trustedProxies`.
     - If `X-Forwarded-For` contains no untrusted valid IP (e.g., empty or all hops trusted), check `X-Real-IP` (if valid IP), else return `remote`.
  3. **Legacy single-hop `TRUST_PROXY=true` mode (`trustProxy && len(trustedProxies) == 0`):**
     - If `!remoteOK` or `!isPrivateOrLocal(remoteAddr)`, return `remote` immediately (a direct public peer cannot spoof forwarding headers even with `TRUST_PROXY=true`).
     - Scan `X-Forwarded-For` right-to-left and return the **rightmost** valid IP without skipping private/local IPs. Thus a LAN client sending `X-Forwarded-For: 1.2.3.4` through a proxy that appends `192.168.1.50` is bucketed as `192.168.1.50`, not `1.2.3.4`.
     - If `X-Forwarded-For` has no valid IP, fall back to valid `X-Real-IP`, then `remote`.
  4. **Default untrusted mode (`!trustProxy && len(trustedProxies) == 0`):** return `remote`.
- *Note on `requestBaseURL`:* `requestBaseURL` continues using `s.trustForwardedHeaders(r)` for `X-Forwarded-Proto` / `X-Forwarded-Host`; this change scopes `TRUSTED_PROXIES` cleanly to rate-limit client IP extraction (or documents clearly in `docs/self-hosting/configuration.md` that `TRUSTED_PROXIES` governs forwarding-header trust for client IP extraction).
- *Alternative considered:* Requiring `TRUSTED_PROXIES` whenever `TRUST_PROXY=true`. Rejected because it would break existing single-proxy Docker/homelab upgrades (Option B).

## Risks / Trade-offs

- **Risk:** Existing multi-hop homelab setups relying on `TRUST_PROXY=true` without `TRUSTED_PROXIES` (e.g., Cloudflare → Nginx → Itemized) will see the inner proxy's IP as the rightmost XFF hop instead of the original client. → **Mitigation:** Document `TRUSTED_PROXIES` clearly in `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, and the release `Upgrade note:` so multi-hop operators add their proxy CIDR(s).
- **Risk:** Browser-cached or pre-existing DB push target rows pointing to non-HTTPS or internal endpoints will fail delivery after upgrade. → **Mitigation:** Expected security behavior; `Send` rejects them cleanly without making outbound requests and without leaking upstream bodies.
- **Risk:** CSP could accidentally block an unexpected asset (e.g., inline `<style>` injected by a library or `zxing-wasm` worker/blob loading). → **Mitigation:** Keep `style-src 'self' 'unsafe-inline'`, `script-src 'self' 'wasm-unsafe-eval'`, `img-src 'self' data: blob:`, `media-src 'self' blob:`, and `worker-src 'self'`; verify built assets and Vitest/build checks (`make build`).
- **Risk:** `TRUSTED_PROXIES` read in `cmd/itemized/main.go` must match `docs/self-hosting/configuration.md` or `internal/docsverify` will fail. → **Mitigation:** Add the `TRUSTED_PROXIES` row to `docs/self-hosting/configuration.md` in the same change and run `go test ./internal/docsverify`.

## Migration Plan

- No database migrations required.
- Deploy updated binary/image normally.
- Single-proxy `TRUST_PROXY=true` deployments continue working with improved LAN spoofing protection.
- Multi-hop reverse-proxy deployments (e.g., Cloudflare → Caddy/Nginx → Itemized) should set `TRUSTED_PROXIES` to the comma-separated proxy IP/CIDR list so rate limits see the true client IP.
- Rollback requires only reverting to the previous binary/image tag.
