# Tasks

## 1. Restrict Home Assistant Bearer Authentication

- [x] 1.1 Centralize HA-mode Bearer classification so only `Authorization: Bearer itm_...` values are validated; return HTTP 401 for any other Bearer value in protected routes, and treat non-`itm_` Bearer values as unauthenticated in `GET /api/auth/status` without falling back to HA headers. Verify with the existing HA-mode integration tests and targeted new cases.
- [x] 1.2 Add regression tests covering a valid legacy local session token returning 401, a non-`itm_` Bearer plus valid HA headers on a trusted peer returning 401, and a valid `itm_` token from an untrusted peer returning 200; verify with `go test ./internal/api -run 'HomeAssistant'`.

## 2. Bound Forwarded-Header Trust in Home Assistant Mode

- [x] 2.1 Update request-derived URL resolution so `X-Forwarded-Proto` and sanitized `X-Forwarded-Host` are honored only when `TRUST_PROXY=true` and, in `AUTH_MODE=home_assistant`, the direct peer matches `HA_TRUSTED_PROXIES`; leave `AUTH_MODE=local` behavior unchanged. Verify with `internal/api/subpath_test.go`.
- [x] 2.2 Add URL-derivation tests proving HA mode ignores spoofed forwarded host/proto from an untrusted peer, honors them from a trusted peer, and local mode still honors forwarded headers with `TRUST_PROXY=true`; verify with `go test ./internal/api -run 'Subpath|HomeAssistant'`.

## 3. Documentation and Changelog

- [x] 3.1 Document in `docs/self-hosting/README.md`, `docs/self-hosting/configuration.md`, and `docs/configure/accounts-and-sso.md` that HA mode accepts only `itm_` Personal API Tokens and honors forwarded headers only from `HA_TRUSTED_PROXIES` peers; verify with `make docs-build` and `make docs-check`.
- [x] 3.2 Add `changelog.d/Security/harden-home-assistant-auth.md` following `.agents/rules/changelog.md`, including an indented `Upgrade note:` about legacy local session Bearer tokens no longer working in HA mode; verify with `make release-check`.

## 4. Final Verification

- [x] 4.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on all modified Go files; fix any diagnostics and confirm all checks pass.
