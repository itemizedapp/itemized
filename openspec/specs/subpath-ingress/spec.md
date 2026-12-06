# subpath-ingress Specification

## Purpose
Lets one unchanged itemized binary and frontend build run at the origin root, beneath a stable public subpath, or behind Home Assistant Ingress with a per-request dynamic prefix while keeping assets, routing, sessions, and durable URLs correct.

## Requirements

### Requirement: Runtime deployment-prefix resolution
The server SHALL resolve one external deployment base path per request from a valid `X-Ingress-Path` header when header trust is enabled, otherwise from `BASE_PATH`, otherwise `/`; validate configured and header values with one shared normalizer; expose the result to handlers; and route preserved and already-stripped request paths equivalently.

#### Scenario: Root deployment remains the default
- **WHEN** `BASE_PATH` is unset and ingress-header trust is disabled
- **THEN** the resolved base path is `/`, unprefixed requests behave exactly as before the change, and `/up` returns `200 OK`

#### Scenario: Static subpath configuration is normalized and validated
- **WHEN** `BASE_PATH` is set to `/itemized` or `/api/hassio_ingress/token`, with or without a trailing slash
- **THEN** the server resolves that value as the base path, normalizing a trailing slash except for root, and rejects at startup values containing a scheme or host, `//`, backslashes, control characters or CRLF, query or fragment components, dot or `..` segments, or encoded traversal or separators

#### Scenario: Trusted ingress header takes precedence
- **WHEN** `TRUST_INGRESS_HEADER=true` and a request carries `X-Ingress-Path: /api/hassio_ingress/abc123` while `BASE_PATH=/itemized`
- **THEN** that request resolves `/api/hassio_ingress/abc123` as its external base path and `Vary: X-Ingress-Path` is set on responses that vary with it

#### Scenario: Untrusted or malformed ingress headers are not trusted
- **WHEN** a client sends `X-Ingress-Path` while header trust is disabled
- **THEN** the header is ignored and cannot affect HTML, redirects, cookies, or generated URLs
- **AND** when header trust is enabled and the header is present but fails validation, the server responds with HTTP 400 instead of generating URLs from it

#### Scenario: Preserved and already-stripped upstream paths both route
- **WHEN** a request arrives with `BASE_PATH=/itemized` as `/itemized/api/products` (prefix preserved by a proxy) or `/api/products` (prefix stripped by a proxy)
- **THEN** both requests reach the same API handler with the same resolved base path, and an unprefixed `/up` health check continues to work

#### Scenario: Prefix stripping respects segment boundaries
- **WHEN** the resolved base path is `/itemized` and a request targets `/itemizedevil/api/products`
- **THEN** the server does not treat `/itemized` as a matched prefix and does not strip it

#### Scenario: RawPath is stripped consistently or cleared
- **WHEN** a preserved-prefix request carries an empty, matching, or inconsistent `URL.RawPath`
- **THEN** the server clones the request, strips the decoded path only on an exact or segment-boundary match, updates a matching escaped `RawPath`, clears any `RawPath` that cannot be stripped consistently, preserves the query and other request state, and normalizes an empty stripped path to `/`

#### Scenario: Preserved prefix without a trailing slash redirects
- **WHEN** a browser requests the configured `/itemized` without a trailing slash and with a query string
- **THEN** the server responds with a non-permanent redirect to `/itemized/` while preserving the query string

#### Scenario: Deep SPA routes are served under the prefix
- **WHEN** an authenticated or unauthenticated browser reloads `/itemized/products/42` or a dynamic ingress equivalent
- **THEN** the server serves the SPA shell for that deep route rather than a 404

### Requirement: Single-build SPA shell and assets
The server SHALL serve one embedded frontend build unchanged at root, a static subpath, and a dynamic ingress prefix, injecting the resolved external prefix into every SPA shell response and rewriting built relative asset and public-file references to absolute URLs under that prefix.

#### Scenario: Identical embedded build serves every prefix
- **WHEN** the same container image is deployed at `/`, `/itemized`, or a Home Assistant ingress path
- **THEN** no frontend rebuild is required, and JavaScript, CSS, lazy-loaded chunks, and the scanner WASM load successfully beneath every prefix

#### Scenario: Deep-link shell contains the correct base and absolute references
- **WHEN** the SPA shell is returned for a deep link under `/itemized` or `/api/hassio_ingress/<token>`
- **THEN** the HTML contains a base-path meta element with that resolved prefix, and its script, stylesheet, favicon, Apple-touch-icon, and manifest references are absolute URLs under that prefix so they do not resolve relative to the deep route

#### Scenario: Public links are emitted as relative references
- **WHEN** the production build is inspected or served
- **THEN** the source `web/index.html` favicon, Apple-touch-icon, and manifest hrefs use `./...` values that the server rewrites cleanly, and Vite emits relative asset and WASM URLs

#### Scenario: No global base element is injected
- **WHEN** the SPA shell is generated at a non-root prefix
- **THEN** the server does not add an HTML `<base>` element, preserving `#fragment` navigation and skip-link behavior

#### Scenario: Shell caching cannot leak a dynamic prefix
- **WHEN** two requests carry different trusted ingress prefixes
- **THEN** each response contains its own base path plus `Cache-Control: no-store` and `Vary: X-Ingress-Path`, so a cached shell for one token is never reused for another
- **AND** the Service Worker script response retains `Cache-Control: no-cache` after prefix handling

### Requirement: Browser resolution of logical app paths
The browser SHALL resolve logical same-origin app paths through one idempotent base-path helper that reads the runtime deployment prefix, for routing, API/SSE/PDF requests, OIDC navigation, Service Worker registration and lookup, and generated Help links and assets, while leaving absolute and blob URLs untouched.

#### Scenario: Router renders logical routes under every prefix
- **WHEN** a user opens a deep `/itemized/go/i/42` or dynamic ingress URL
- **THEN** React Router matches the logical `/go/i/42` route, generated `Link` targets remain basename-aware, and logout navigates within the prefix

#### Scenario: Logical paths are joined exactly once
- **WHEN** a client helper joins `/api/products` under `/itemized`
- **THEN** the result is `/itemized/api/products`, an already-prefixed `/itemized/api/products` remains unchanged, `/itemizedevil/api` is not treated as already prefixed, and root mode leaves `/api/products` unchanged

#### Scenario: Queries, fragments, and slashes are preserved
- **WHEN** a client joins `/`, `/?status=due_soon`, or `/help/configure/label-printing#section` under a prefix
- **THEN** queries and fragments are preserved and no duplicate slashes are introduced

#### Scenario: Absolute and blob URLs are not rewritten
- **WHEN** a client resolves `http://example.test/a`, `https://example.test/a`, `blob:https://example.test/123`, or a protocol-relative `//example.test/a`
- **THEN** the value passes through untouched and is not treated as a logical app path

#### Scenario: API, PDF, SSE, and direct fetches use the prefix
- **WHEN** the app runs at a non-root prefix
- **THEN** `apiFetch`, `openPDFForPrint`, the direct label-preview request, and the shopping-session `EventSource` all request the corresponding path under that prefix, with blob preview and print URLs left unprefixed

#### Scenario: OIDC login and post-login navigation are prefix-aware
- **WHEN** a user initiates OIDC sign-in from a prefixed URL
- **THEN** the browser navigates to the OIDC login endpoint under the runtime prefix while the `next` value remains a logical app-relative path that excludes the ingress token

#### Scenario: Service Worker registration and lookup follow the runtime scope
- **WHEN** the app registers or looks up the Service Worker under a static or dynamic prefix
- **THEN** the script URL and registration scope are derived from the resolved runtime base, and notification icons and logical click targets resolve against that registration scope

#### Scenario: The web manifest resolves against the prefix
- **WHEN** a browser reads the manifest at `/`, `/itemized/`, or an ingress path
- **THEN** `start_url`, `scope`, and icon URLs are manifest-relative so they resolve to `/`, `/itemized/`, or the current ingress path rather than always to `/`

#### Scenario: Generated Help content resolves under the prefix
- **WHEN** full Help or contextual Help renders generated `/help/...` links or `/help-assets/...` images under a non-root prefix
- **THEN** images load and in-app Help links navigate correctly under that prefix, while blob preview and print URLs remain unprefixed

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

### Requirement: Home Assistant app-panel deep-link routing
When running embedded inside a parent Home Assistant window (`window.parent !== window`) in Home Assistant mode or under an ingress prefix, the web application SHALL subscribe to Home Assistant panel updates via `postMessage` (`{ type: "home-assistant/subscribe-properties" }`), validate incoming `home-assistant/properties` messages against both `event.source === window.parent` and `event.origin === window.location.origin`, sanitize `event.data.route.path`, navigate the client router to that logical in-app route when non-empty and changed, and send `{ type: "home-assistant/unsubscribe-properties" }` on unmount.

#### Scenario: App-panel deep link navigates to QR quick action inside iframe
- **WHEN** itemized loads inside a Home Assistant `ha-panel-app` iframe at `/app/727c692a_itemized/go/i/42` (or `/727c692a_itemized/go/i/42`) and Home Assistant posts `home-assistant/properties` with `route: { prefix: "/app/727c692a_itemized", path: "/go/i/42" }`
- **THEN** the web application navigates React Router to `/go/i/42` and renders the item QR quick-action screen

#### Scenario: Untrusted origin or unsafe route path is ignored
- **WHEN** an embedded instance receives a `home-assistant/properties` message from a different origin, a non-parent source, or with an unsafe path such as `//evil.example` or `https://evil.example`
- **THEN** the web application ignores the message and does not navigate outside the app

### Requirement: Home Assistant panel pairing deep links and dark-mode sync
When embedded inside a parent Home Assistant window and subscribed to `home-assistant/properties` updates, the web application SHALL route `/pair/:code` app-panel deep links cleanly and propagate any optional boolean `darkMode` (or `themes.darkMode`) property from validated same-origin parent messages to the client theme state.

#### Scenario: App-panel deep link navigates to pairing approval inside iframe
- **WHEN** itemized loads inside a Home Assistant `ha-panel-app` iframe for `/app/727c692a_itemized/pair/ABCD-1234` and Home Assistant posts `home-assistant/properties` with `route: { prefix: "/app/727c692a_itemized", path: "/pair/ABCD-1234" }`
- **THEN** the web application navigates React Router to `/pair/ABCD-1234` and renders the pairing approval screen for code `ABCD-1234`

#### Scenario: Home Assistant properties propagate dark-mode state
- **WHEN** Home Assistant posts a validated `home-assistant/properties` message with `darkMode: true` (or `themes: { darkMode: true }`)
- **THEN** the web application updates its external host dark-mode state so a `system` theme preference tracks Home Assistant's theme

#### Scenario: Untrusted origin dark-mode message is ignored
- **WHEN** an embedded instance receives a `home-assistant/properties` message from a different origin or a non-parent source
- **THEN** the web application ignores the message and does not navigate or update theme state

### Requirement: Preserve in-app navigation after Home Assistant deep links
While embedded in Home Assistant, `useHomeAssistantPanel` SHALL keep a single `home-assistant/subscribe-properties` subscription across in-app route changes and SHALL navigate the client router only when the parent host's `route.path` changes to a new non-empty valid path, ignoring repeated broadcasts carrying the same host `route.path`.

#### Scenario: In-app navigation from /pair to /pair/:code is preserved
- **WHEN** the user opens `/app/<slug>/pair` (host `route.path` is `"/pair"`), enters either a valid or invalid pairing code, and submits to navigate to `/pair/<code>`
- **THEN** the web application keeps its existing subscription without unsubscribing/re-subscribing and remains on `/pair/<code>` (showing the approval screen or not-found error)

#### Scenario: Repeated host property broadcasts do not override in-app navigation
- **WHEN** the user has navigated in-app from `/pair` to `/pair/82XG-ANSQ` and Home Assistant subsequently broadcasts `home-assistant/properties` with `darkMode: true` and the unchanged `route: { path: "/pair" }`
- **THEN** the web application updates dark-mode state and stays on `/pair/82XG-ANSQ` without navigating back to `/pair`

#### Scenario: New host deep link still navigates the iframe
- **WHEN** Home Assistant posts a different non-empty valid `route.path` (such as `"/go/i/42"`), or clears `route.path` to `""` and later posts `"/pair"` again
- **THEN** the web application navigates React Router to that new host `route.path`

#### Scenario: Messages omitting route do not reset tracked host route
- **WHEN** Home Assistant posts `home-assistant/properties` without a `route` field after previously sending `route: { path: "/pair" }`, and later repeats `route: { path: "/pair" }` while the iframe is at `/pair/82XG-ANSQ`
- **THEN** the tracked host route remains `"/pair"` and the iframe does not snap back to `/pair`
