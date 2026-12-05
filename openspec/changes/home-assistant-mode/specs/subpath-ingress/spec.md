# Spec Delta

## MODIFIED Requirements

### Requirement: Prefix-aware session authentication
When `AUTH_MODE` is `local`, session cookies SHALL be set and cleared with the validated resolved deployment prefix as their `Path` while preserving existing security attributes, Bearer-token support, normal authorization, and itemized authentication under Home Assistant ingress. OIDC `next` values SHALL remain safe logical app paths and callback redirects SHALL join them to the resolved prefix. When `AUTH_MODE=home_assistant` is enabled, `X-Ingress-Path` SHALL be trusted only from peers matching `HA_TRUSTED_PROXIES`, and browser authentication SHALL use stateless per-request trusted HA headers rather than issuing `itemized_session` cookies.

#### Scenario: Cookie Path matches the deployed prefix
- **WHEN** `AUTH_MODE` is `local` and a user logs in or completes setup at `/`, `/itemized`, or `/api/hassio_ingress/<token>`
- **THEN** the session cookie is set with `Path=/`, `Path=/itemized`, or `Path=/api/hassio_ingress/<token>` respectively, while retaining `HttpOnly`, `SameSite=Lax`, and the existing conditional `Secure` behavior

#### Scenario: Logout clears the same cookie path
- **WHEN** `AUTH_MODE` is `local` and a user logs out at a non-root prefix
- **THEN** the session cookie is cleared with the same resolved `Path` used to set it

#### Scenario: Bearer authentication is unchanged
- **WHEN** an API client authenticates with an `Authorization: Bearer <token>` header instead of a cookie
- **THEN** the request succeeds unchanged at every deployment prefix in both `local` and `home_assistant` modes

#### Scenario: Spoofed ingress headers cannot alter session behavior
- **WHEN** a client sends an untrusted `X-Ingress-Path` header during login or logout (or from a peer outside `HA_TRUSTED_PROXIES` in `home_assistant` mode)
- **THEN** the header is ignored and cannot change the issued/cleared cookie path or SPA base path

#### Scenario: Home Assistant ingress keeps itemized authentication
- **WHEN** `AUTH_MODE` is `local` (or unset) and a request arrives through Home Assistant Ingress
- **THEN** normal itemized local login and session authorization remain mandatory; ingress headers do not bypass authentication, trust `X-Remote-User-*`, map Home Assistant users, or auto-provision accounts

#### Scenario: Static OIDC callback returns beneath the subpath
- **WHEN** `AUTH_MODE` is `local`, OIDC is configured at a static `BASE_URL` that includes `/itemized`, and a user completes the callback with `next=/go/i/42`
- **THEN** the server redirects to `/itemized/go/i/42`, and an unsafe external `next` value is still ignored in favor of the app root

#### Scenario: Home Assistant mode issues no session cookies
- **WHEN** `AUTH_MODE=home_assistant` and an authenticated request arrives from a trusted Supervisor peer over `/api/hassio_ingress/<token>`
- **THEN** the response sets no `itemized_session` cookie and succeeds across rotating ingress tokens

### Requirement: Logical, request-local, and durable URL ownership
Server responses SHALL distinguish logical app paths, request-local external prefixes, and durable absolute `BASE_URL` URLs: `pdf_urls` and push targets remain logical, while printed QR payloads and Web Push VAPID subscriber identities resolve durable URLs using `BASE_URL` environment variable first, then explicit persisted `base_url`, then a request-derived fallback that never includes an ingress prefix. In `AUTH_MODE=home_assistant` with `HA_APP_SLUG` configured and neither `BASE_URL` env nor an explicit persisted `base_url` override set, the request-derived durable URL SHALL resolve to `<proto>://<host>/app/<HA_APP_SLUG>` (using `X-Forwarded-Proto` and sanitized `X-Forwarded-Host` when `TRUST_PROXY=true`, else request scheme and `Host`).

#### Scenario: PDF URLs remain logical
- **WHEN** a workflow returns `pdf_urls` for browser printing
- **THEN** each value remains a logical `/api/labels/...` path, and the browser resolves it under the current deployment prefix

#### Scenario: Push payload targets remain logical
- **WHEN** the server builds scheduled or test notification payloads
- **THEN** their target paths remain logical `/?status=...` or `/settings` paths that the Service Worker resolves against its registration scope

#### Scenario: QR labels use a stable durable URL
- **WHEN** a trusted ingress header is present and a stable `BASE_URL` such as `https://home.example.com/itemized` is configured, and a product, item, or location label is generated, previewed, or test-printed
- **THEN** every QR payload uses the stable `BASE_URL` plus `/go/{i,p,l}/<id>` and contains no ingress token

#### Scenario: Request-derived durable URLs exclude the ingress prefix
- **WHEN** `BASE_URL` is unset, `AUTH_MODE` is `local`, and a request arrives through a dynamic ingress prefix
- **THEN** request-derived durable URLs may include `BASE_PATH` but never include the ingress prefix

#### Scenario: Home Assistant mode derives stable app-panel URL from HA_APP_SLUG
- **WHEN** `AUTH_MODE=home_assistant`, `HA_APP_SLUG=727c692a_itemized`, neither `BASE_URL` env nor a persisted `base_url` override is set, and a trusted request carries `X-Forwarded-Proto: https` and `X-Forwarded-Host: home.example.com`
- **THEN** the derived durable `base_url` is `https://home.example.com/app/727c692a_itemized` and contains no `/api/hassio_ingress/` token

## ADDED Requirements

### Requirement: Home Assistant app-panel deep-link routing
When running embedded inside a parent Home Assistant window (`window.parent !== window`) in Home Assistant mode or under an ingress prefix, the web application SHALL subscribe to Home Assistant panel updates via `postMessage` (`{ type: "home-assistant/subscribe-properties" }`), validate incoming `home-assistant/properties` messages against both `event.source === window.parent` and `event.origin === window.location.origin`, sanitize `event.data.route.path`, navigate the client router to that logical in-app route when non-empty and changed, and send `{ type: "home-assistant/unsubscribe-properties" }` on unmount.

#### Scenario: App-panel deep link navigates to QR quick action inside iframe
- **WHEN** itemized loads inside a Home Assistant `ha-panel-app` iframe at `/app/727c692a_itemized/go/i/42` (or `/727c692a_itemized/go/i/42`) and Home Assistant posts `home-assistant/properties` with `route: { prefix: "/app/727c692a_itemized", path: "/go/i/42" }`
- **THEN** the web application navigates React Router to `/go/i/42` and renders the item QR quick-action screen

#### Scenario: Untrusted origin or unsafe route path is ignored
- **WHEN** an embedded instance receives a `home-assistant/properties` message from a different origin, a non-parent source, or with an unsafe path such as `//evil.example` or `https://evil.example`
- **THEN** the web application ignores the message and does not navigate outside the app
