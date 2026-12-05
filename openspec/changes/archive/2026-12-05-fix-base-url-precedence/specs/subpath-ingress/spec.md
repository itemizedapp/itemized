# Spec Delta

## MODIFIED Requirements

### Requirement: Logical, request-local, and durable URL ownership
Server responses SHALL distinguish logical app paths, request-local external prefixes, and durable absolute `BASE_URL` URLs: `pdf_urls` and push targets remain logical, while printed QR payloads and Web Push VAPID subscriber identities resolve durable URLs using strict precedence: `BASE_URL` environment variable first, then explicit persisted `base_url` setting, then a request-derived fallback (`X-Forwarded-Proto` / `X-Forwarded-Host` when `TRUST_PROXY=true`, otherwise request scheme and `Host`, joined with static `BASE_PATH`) that is never auto-persisted and never includes an ingress prefix. Resolved durable URLs SHALL trim trailing slashes, and `PATCH /api/settings` SHALL reject `base_url` values containing `/api/hassio_ingress/` with HTTP 422.

#### Scenario: PDF URLs remain logical
- **WHEN** a workflow returns `pdf_urls` for browser printing
- **THEN** each value remains a logical `/api/labels/...` path, and the browser resolves it under the current deployment prefix

#### Scenario: Push payload targets remain logical
- **WHEN** the server builds scheduled or test notification payloads
- **THEN** their target paths remain logical `/?status=...` or `/settings` paths that the Service Worker resolves against its registration scope

#### Scenario: QR labels use a stable durable URL
- **WHEN** a trusted ingress header is present and a stable `BASE_URL` such as `https://home.example.com/itemized/` is configured, and a product, item, or location label is generated, previewed, or test-printed
- **THEN** every QR payload uses the normalized stable `BASE_URL` (`https://home.example.com/itemized`) plus `/go/{i,p,l}/<id>` and contains no ingress token

#### Scenario: Request-derived durable URLs exclude the ingress prefix
- **WHEN** `BASE_URL` is unset, no persisted `base_url` override is set, and a request arrives through a dynamic ingress prefix
- **THEN** request-derived durable URLs use `X-Forwarded-Proto` and sanitized `X-Forwarded-Host` when `TRUST_PROXY=true` (otherwise request scheme and `Host`) plus static `BASE_PATH`, never include the ingress header, and are never persisted to the database

#### Scenario: Web Push subscriber respects BASE_URL environment variable
- **WHEN** `BASE_URL=https://pantry.example.com` is set without a persisted `base_url` row in SQLite and Web Push sends a notification
- **THEN** the VAPID subscriber hostname is derived from `pantry.example.com` rather than falling back to `itemized.local`

#### Scenario: Persisting an ingress URL as base_url is rejected
- **WHEN** an administrator submits `PATCH /api/settings` with `base_url` containing `/api/hassio_ingress/`
- **THEN** the system rejects the request with HTTP 422 and leaves persisted settings unchanged
