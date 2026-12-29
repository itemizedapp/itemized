# Spec Delta

## ADDED Requirements

### Requirement: Baseline HTTP security headers and Content Security Policy
The server SHALL emit `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `X-Frame-Options: SAMEORIGIN` on HTTP responses. SPA HTML responses SHALL emit a `Content-Security-Policy` without script `'unsafe-inline'`, allowing `'wasm-unsafe-eval'`, `blob:`/`data:` previews, and `frame-ancestors 'self'` for Home Assistant ingress. Theme initialization SHALL load from an external `./theme-init.js` script rewritten for subpaths and ingress.

#### Scenario: SPA shell emits CSP and baseline security headers
- **WHEN** a client requests the SPA shell at `/` or beneath a configured subpath or trusted ingress prefix
- **THEN** the response includes `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, and a `Content-Security-Policy` header with `frame-ancestors 'self'`, `'wasm-unsafe-eval'`, and no `'unsafe-inline'` in `script-src`
- **AND** the HTML loads `./theme-init.js` rewritten to the active base path rather than an inline `<script>` block

#### Scenario: Custom field images retain stricter CSP
- **WHEN** an authenticated client fetches an uploaded custom field image from `GET /api/custom-field-images/{id}`
- **THEN** the response preserves `Content-Security-Policy: default-src 'none'` alongside `X-Content-Type-Options: nosniff`

### Requirement: Optional TRUSTED_PROXIES CIDR configuration
The server SHALL support an optional `TRUSTED_PROXIES` environment variable accepting a comma-separated list of IP addresses or CIDR prefixes used to verify reverse-proxy peers and peel trusted `X-Forwarded-For` hops for rate limiting. Invalid entries SHALL cause server startup to fail with a clear error, and `TRUSTED_PROXIES` SHALL be documented in `docs/self-hosting/configuration.md` and ignored when `DisableEnvFallback` is `true`.

#### Scenario: Invalid TRUSTED_PROXIES fails fast on startup
- **WHEN** the server starts with a malformed `TRUSTED_PROXIES` value such as `not-a-cidr`
- **THEN** the server logs a descriptive error referencing `TRUSTED_PROXIES` and exits non-zero before serving requests

#### Scenario: Embedded instance ignores TRUSTED_PROXIES env var
- **WHEN** an embedded server is created with `DisableEnvFallback: true` while `TRUSTED_PROXIES` is set in the process environment
- **THEN** the embedded instance does not inherit `TRUSTED_PROXIES` from the environment
