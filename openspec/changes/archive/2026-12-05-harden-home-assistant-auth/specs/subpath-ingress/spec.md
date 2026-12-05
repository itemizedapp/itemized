# Spec Delta

## MODIFIED Requirements

### Requirement: Logical, request-local, and durable URL ownership
Server responses SHALL distinguish logical app paths, request-local external prefixes, and durable absolute `BASE_URL` URLs: `pdf_urls` and push targets remain logical, while printed QR payloads and Web Push VAPID subscriber identities resolve durable URLs using `BASE_URL` environment variable first, then explicit persisted `base_url`, then a request-derived fallback that never includes an ingress prefix. In `AUTH_MODE=home_assistant` with `HA_APP_SLUG` configured and neither `BASE_URL` env nor an explicit persisted `base_url` override set, the request-derived durable URL SHALL resolve to `<proto>://<host>/app/<HA_APP_SLUG>`, using `X-Forwarded-Proto` and sanitized `X-Forwarded-Host` only when `TRUST_PROXY=true` and the direct TCP peer matches `HA_TRUSTED_PROXIES`, otherwise using request scheme and `Host`. In `AUTH_MODE=local`, `TRUST_PROXY=true` SHALL continue to honor forwarded headers from any peer.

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
- **WHEN** `BASE_URL` is unset, `AUTH_MODE` is `local`, and a request arrives through a dynamic ingress prefix
- **THEN** request-derived durable URLs may include `BASE_PATH` but never include the ingress prefix

#### Scenario: Home Assistant mode derives stable app-panel URL from HA_APP_SLUG
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, neither `BASE_URL` env nor a persisted `base_url` override is set, and a trusted request carries `X-Forwarded-Proto: https` and `X-Forwarded-Host: home.example.com`
- **THEN** the derived durable `base_url` is `https://home.example.com/app/727c692a_itemized` and contains no `/api/hassio_ingress/` token

#### Scenario: Home Assistant mode ignores forwarded headers from untrusted peers
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, no explicit `BASE_URL` or persisted override is set, and a request from a peer outside `HA_TRUSTED_PROXIES` carries `X-Forwarded-Proto: https` and `X-Forwarded-Host: evil.example.com`
- **THEN** the derived durable URL uses the request scheme and `Host` instead of the forwarded values and does not use `evil.example.com`

#### Scenario: Local mode still honors forwarded headers from any peer
- **WHEN** `AUTH_MODE=local`, `TRUST_PROXY=true`, and a request carries `X-Forwarded-Proto: https` and `X-Forwarded-Host: public.example.com`
- **THEN** request-derived durable URLs continue to use the forwarded scheme and host

#### Scenario: Web Push subscriber respects BASE_URL environment variable
- **WHEN** `BASE_URL=https://pantry.example.com` is set without a persisted `base_url` row in SQLite and Web Push sends a notification
- **THEN** the VAPID subscriber hostname is derived from `pantry.example.com` rather than falling back to `itemized.local`

#### Scenario: Persisting an ingress URL as base_url is rejected
- **WHEN** an administrator submits `PATCH /api/settings` with `base_url` containing `/api/hassio_ingress/`
- **THEN** the system rejects the request with HTTP 422 and leaves persisted settings unchanged
