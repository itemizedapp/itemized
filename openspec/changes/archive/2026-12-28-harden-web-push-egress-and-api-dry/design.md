# Design

## Context

See `proposal.md` for motivation. Currently:
- `internal/notify/webpush.go` validates IPs using `netip.Addr` predicates (`IsGlobalUnicast`, `IsPrivate`, `IsLoopback`, `IsLinkLocal*`, `IsMulticast`, `IsUnspecified`), which allow RFC 6598 (`100.64.0.0/10`) and other non-public IANA special-purpose ranges.
- `newWebPushHTTPClient` clones `http.DefaultTransport` (inheriting `Proxy: http.ProxyFromEnvironment`) while overriding `DialContext` with `safeWebPushDialContext`, blocking connections to private-IP outbound HTTP proxies.
- `internal/api/ratelimit.go` duplicates sliding-window logic between `Allow` and `AllowN`.
- `internal/api/items.go`, `internal/api/catalog.go`, and `internal/api/workflows.go` duplicate the 28-column item `SELECT`, the due-date `ORDER BY` expression, and the guarded single-item consume `UPDATE`.
- `docs/self-hosting/README.md` Section 3 and the copy-paste deployment guides show `TRUST_PROXY=true` without pairing `TRUSTED_PROXIES`.

## Goals / Non-Goals

**Goals:**
- Close the RFC 6598 (`100.64.0.0/10`) and IANA special-purpose IP SSRF bypass in `notify.ValidatePublicIP`.
- Allow operator-configured outbound proxies (`HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`) to function for Web Push while keeping direct connections strictly validated against public unicast IPs.
- Surface `TRUSTED_PROXIES` where operators actually configure reverse proxies, and note outbound proxy egress ACL responsibility.
- Eliminate the three small, verified DRY duplications without altering runtime behavior.

**Non-Goals:**
- Do not add `100.64.0.0/10` to `isPrivateOrLocal` in `internal/api/ratelimit.go` (Tailscale peers must not be auto-trusted as reverse proxies without explicit `TRUSTED_PROXIES`).
- Do not split `shopping.go`, `items.go`, or `workflows.go` into smaller files (deferred).
- Do not add new environment variables or database migrations.

## Decisions

### 1. Explicit non-public IANA prefix list in `internal/notify/webpush.go`
Define a package-level slice `nonPublicIPPrefixes` using `netip.MustParsePrefix`:
- IPv4: `0.0.0.0/8`, `100.64.0.0/10`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `240.0.0.0/4`
- IPv6: `100::/64`, `2001:db8::/32`, `64:ff9b::/96`, `64:ff9b:1::/48`

In `ValidatePublicIP(ip net.IP)`, after `addr = addr.Unmap()` and the existing `netip.Addr` predicate checks, reject if any prefix in `nonPublicIPPrefixes` contains `addr`.

*Rationale:* Unmapping IPv4-mapped IPv6 addresses first ensures `::ffff:100.64.0.1` and similar forms are caught by the same IPv4 prefixes. Updating `internal/notify/webpush_test.go` will move `198.51.100.10` (TEST-NET-2) to the invalid list and use a real public unicast literal (such as `93.184.216.34`) for the valid list.

### 2. Two-transport `webPushRoundTripper` (Option B)
Replace the single transport in `newWebPushHTTPClient` with a `webPushRoundTripper` constructed via `newWebPushHTTPClientWithProxy(proxyFunc func(*http.Request) (*url.URL, error))`:
- `directTransport`: cloned from `http.DefaultTransport` with `Proxy: nil` and `DialContext: safeWebPushDialContext`.
- `proxyTransport`: cloned from `http.DefaultTransport` with `Proxy: proxyFunc` and a standard `net.Dialer` (`Timeout: 10s`, `KeepAlive: 30s`) so it can connect to private-IP proxies.
- `RoundTrip(req)`: calls `proxyFunc(req)`. If it returns an error, fail immediately. If it returns `nil`, route to `directTransport`. Otherwise route to `proxyTransport`.

`newWebPushHTTPClient()` passes `http.ProxyFromEnvironment`. Both paths inherit `Client.CheckRedirect = rejectWebPushRedirect` and `ValidateWebPushEndpoint` continues to run on registration and prior to send.

*Alternative considered:* Setting `transport.Proxy = nil` (Option A) would give a stricter SSRF guarantee with less code, but breaks self-hosters who route all outbound traffic through an internal egress proxy. The user chose Option B so proxy-based deployments keep working cleanly.

### 3. Reverse-proxy and egress-proxy documentation updates
- `docs/self-hosting/README.md` Section 3 (*Reverse proxy and TLS*): recommend pairing `TRUSTED_PROXIES` with `TRUST_PROXY=true`, explaining that `TRUST_PROXY=true` alone still lets a direct LAN peer spoof `X-Forwarded-For` if port `8080` is reachable.
- `docs/self-hosting/docker-compose.md`, `docker-run.md`, `binary.md`: add commented `TRUSTED_PROXIES` example lines.
- `docs/self-hosting/README.md` Section 7 (*Hardening*) and `SECURITY.md`: add a concise note that when `HTTPS_PROXY`/`HTTP_PROXY` is configured for outbound Web Push, the egress proxy performs target DNS resolution and TCP dialing and must enforce its own private-network egress ACLs.
- `docs/self-hosting/configuration.md`: keep the existing `TRUSTED_PROXIES` entry aligned with the Section 3 guidance if wording needs tightening.

### 4. Targeted DRY cleanups
- `internal/api/ratelimit.go`: replace `Allow(key)` body with `return l.AllowN(key, 1)`. The boundary check `len(kept)+1 > l.limit` is mathematically identical to `len(kept) >= l.limit`.
- `internal/api/items.go` and `internal/api/catalog.go`:
  - Extract `const itemSelectFromSQL` for the 28-column `SELECT ... FROM items i JOIN products p ... LEFT JOIN variants v ... LEFT JOIN store_layouts sl ...` repeated six times in `internal/api/items.go`.
  - Extract `const itemDueDateOrderExpr = "CASE WHEN p.disable_due_date != 0 OR i.due_on_date IS NULL OR i.due_on_date = '' THEN 1 ELSE 0 END ASC, CASE WHEN p.disable_due_date != 0 THEN '' ELSE COALESCE(i.due_on_date, '') END ASC, i.id ASC"` reused six times in `internal/api/items.go` (`ORDER BY ` + `itemDueDateOrderExpr`) and once in `internal/api/catalog.go` (`ORDER BY i.product_id ASC, ` + `itemDueDateOrderExpr`).
- `internal/api/items.go` and `internal/api/workflows.go`:
  - Extract `func consumeItemTx(ctx context.Context, tx *sql.Tx, id int64, today, reason, now string) (bool, error)` encapsulating the guarded `UPDATE items SET consumed_on_date = ?, consumed_reason = ?, updated_at = ? WHERE id = ? AND consumed_on_date IS NULL` and `RowsAffected()` check, replacing the four duplicated call sites (`handleConsumeItem`, `handleConsumeNextProductItem`, `handleBulkItems`, and `handleInventoryApply`).

## Risks / Trade-offs

- **Outbound proxy DNS/SSRF delegation** → When `HTTPS_PROXY`/`HTTP_PROXY` is set, the proxy performs target DNS resolution and TCP dialing, so `itemized` cannot validate the resolved target IP itself. Mitigation: `ValidateWebPushEndpoint` still blocks non-HTTPS, credentials, fragments, `.localhost`, and non-public IP literals (including `100.64.0.0/10`); redirects remain blocked; docs instruct operators to enforce LAN egress ACLs on their proxy.
- **Test-only IP literals in existing tests** → Moving `198.51.100.10` (TEST-NET-2) to invalid requires updating `internal/notify/webpush_test.go` to use a real public IP literal (e.g. `93.184.216.34`) without making any network connection.
- **SQL constant concatenation** → Keep trailing/leading whitespace explicit when composing `itemSelectFromSQL` and `itemDueDateOrderExpr` and verify all existing `internal/api` tests pass.
