# Spec Delta

## MODIFIED Requirements

### Requirement: Login rate limiting
The system SHALL rate-limit `POST /api/auth/login` per client IP and normalized email (returning HTTP 429). With `TRUSTED_PROXIES` set, it SHALL honor forwarding headers only from matching `RemoteAddr` peers and peel `X-Forwarded-For` right-to-left to the rightmost untrusted IP. With `TRUST_PROXY=true` alone, it SHALL honor forwarding headers only from private/loopback peers using the rightmost valid `X-Forwarded-For` IP (else `X-Real-IP`, then `RemoteAddr`). Otherwise it SHALL use `RemoteAddr`.

#### Scenario: Excessive login attempts from one IP are throttled
- **WHEN** a client IP exceeds the configured login attempt rate limit
- **THEN** subsequent requests to `POST /api/auth/login` from that IP are rejected with HTTP 429 until the rate-limit window replenishes

#### Scenario: Excessive login attempts against one account are throttled
- **WHEN** repeated login attempts target the same email address across different IPs or headers
- **THEN** subsequent requests for that email address are rejected with HTTP 429 until the rate-limit window replenishes

#### Scenario: Reverse-proxied client IP respected when TRUST_PROXY is enabled
- **WHEN** `TRUST_PROXY=true` is set and requests arrive from the same private or loopback reverse proxy `RemoteAddr` with distinct client IPs in `X-Forwarded-For`
- **THEN** rate-limit buckets are tracked per forwarded client IP rather than locking out all users behind the proxy

#### Scenario: LAN client behind appending proxy cannot spoof X-Forwarded-For when TRUST_PROXY is enabled
- **WHEN** `TRUST_PROXY=true` is set without `TRUSTED_PROXIES` and requests arrive from a private proxy `RemoteAddr` carrying `X-Forwarded-For: 198.51.100.1, 192.168.1.50` and `X-Forwarded-For: 198.51.100.2, 192.168.1.50`
- **THEN** both requests resolve to the rightmost valid IP `192.168.1.50` and share the same rate-limit bucket

#### Scenario: Direct untrusted peer cannot spoof X-Forwarded-For when TRUSTED_PROXIES is configured
- **WHEN** `TRUSTED_PROXIES` is configured and a request arrives from a `RemoteAddr` outside `TRUSTED_PROXIES` with a forged `X-Forwarded-For` header
- **THEN** the server ignores `X-Forwarded-For` and `X-Real-IP` and rate-limits based on `RemoteAddr`

#### Scenario: Multi-hop proxy chain peels only TRUSTED_PROXIES hops
- **WHEN** `TRUSTED_PROXIES` includes both the inner reverse proxy CIDR and the outer CDN/proxy CIDR and a request arrives from a trusted proxy with `X-Forwarded-For: <spoofed>, <client>, <outer-proxy>`
- **THEN** the server peels `<outer-proxy>` and rate-limits based on `<client>`

#### Scenario: Forwarding headers ignored when TRUST_PROXY is disabled
- **WHEN** `TRUST_PROXY` is unset or `false` and `TRUSTED_PROXIES` is unset and a client sends varying `X-Forwarded-For` headers
- **THEN** the server ignores `X-Forwarded-For` and rate-limits based on `RemoteAddr`
