# Tasks

## 1. Go base-path parser and configuration

- [x] 1.1 Add a base-path parser/normalizer that accepts `/`, `/itemized`, and `/api/hassio_ingress/token` and rejects schemes/hosts, `//`, backslashes, control characters/CRLF, query/fragment, dot segments, and encoded traversal/separators; verify with table-driven unit tests covering every accepted and rejected case.
- [x] 1.2 Wire `BASE_PATH` and `TRUST_INGRESS_HEADER` into `cmd/itemized/main.go` and server configuration, defaulting to `/` and `false`; verify invalid static configuration exits with a clear startup error and valid values are stored on the server.
- [x] 1.3 Add both variables to `docs/self-hosting/configuration.md` with defaults, examples, UI editability, and explanatory links; verify `go test ./internal/docsverify -run TestConfigurationReferenceMatchesEnvVars` passes.
- [x] 1.4 Add an idempotent request-context accessor for the resolved base path and a cookie-path helper; verify unit tests cover root, static, and dynamic values with no `internal/api` import cycle.

## 2. Go request resolution and prefix middleware

- [x] 2.1 Implement per-request precedence (trusted valid `X-Ingress-Path`, then `BASE_PATH`, then `/`) and HTTP 400 for a present-but-malformed trusted header; verify `httptest` cases for precedence, untrusted-header ignoring, and malformed-header rejection.
- [x] 2.2 Implement prefix stripping for both preserved (`/itemized/...`) and already-stripped (`/...`) paths with segment-boundary matching and the `/itemized` → `/itemized/` non-permanent redirect that preserves the query; verify `/itemizedevil` is not stripped and both upstream shapes reach the same handler.
- [x] 2.3 Implement `RawPath`-safe stripping: clone the request and URL, update a consistent escaped prefix, clear inconsistent `RawPath`, preserve query/state, and normalize an empty result to `/`; verify table-driven tests for empty, matching, and mismatched `RawPath`, segment boundaries, and query preservation.
- [x] 2.4 Wire the middleware outside demo-reset and the `ServeMux` so `/up`, `/api/*`, and SPA routes behave unchanged after stripping; verify tests for unprefixed and prefixed `/up`, public/protected API, static files, and deep SPA routes.

## 3. Go SPA shell transformation and caching

- [x] 3.1 Inject `<meta name="itemized-base-path" content="...">` into every SPA `index.html` response, including deep links, using the resolved prefix and escaping the attribute value; verify `httptest` responses at `/`, `/itemized`, and a dynamic ingress path.
- [x] 3.2 Rewrite built `./...` script, stylesheet, favicon, Apple-touch-icon, and manifest references to absolute URLs under the resolved prefix without adding a `<base>` element; verify tests cover every public reference at root, static subpath, and ingress.
- [x] 3.3 Set `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, and `Vary: X-Ingress-Path` on generated shells, while preserving `Cache-Control: no-cache` for `sw.js`; verify responses for two different trusted ingress tokens differ and carry the expected headers.
- [x] 3.4 Use a fake embedded SPA FS to test deep-link fallback and static-file serving after prefix handling; verify existing root SPA/file tests continue to pass unchanged.

## 4. Go authentication, redirects, and durable URLs

- [x] 4.1 Add an explicit cookie `path` argument to session set/clear functions and pass the resolved base from API handlers; verify login, setup, OIDC issuance, and logout produce `Path=/`, `Path=/itemized`, and `Path=/api/hassio_ingress/token` while retaining `HttpOnly`, `SameSite=Lax`, conditional `Secure`, and TTL.
- [x] 4.2 Keep OIDC `next` sanitization logical and join the validated value to the resolved base on callback; verify static-subpath callbacks redirect under `/itemized`, unsafe external `next` values fall back to the deployment root, and the callback `RedirectURL` continues to use stable `BASE_URL`.
- [x] 4.3 Ensure request-derived durable URLs include `BASE_PATH` but never `X-Ingress-Path`, and keep QR generation, preview, and test-label payloads on stable `BASE_URL`; verify product, item, and location label tests contain no ingress token when a trusted header is present.
- [x] 4.4 Keep `pdf_urls` logical and push payload targets logical; verify API tests assert `/api/labels/...` and `/?status=...`/`/settings` shapes under a non-root prefix.

## 5. Frontend build and base-path helper

- [x] 5.1 Set `base: "./"` in `web/vite.config.ts` and change the public `<link>` hrefs in `web/index.html` to `./favicon.svg`, `./favicon-32x32.png`, `./apple-touch-icon.png`, and `./manifest.json`; verify `npm --prefix web run build` emits relative asset URLs and no root-absolute scanner WASM reference remains in the built bundle.
- [x] 5.2 Add the frontend base-path module reading the meta value once, with normalized `appBasePath`, idempotent `withBase`, and segment-boundary `withoutBase`; verify Vitest cases for root, `/itemized`, and `/api/hassio_ingress/token`, including queries/fragments, duplicate slashes, already-prefixed paths, `/itemizedevil`, absolute URLs, blob URLs, and protocol-relative URLs.
- [x] 5.3 Update `web/src/pwa.test.ts` to expect the new `./...` public link values including favicons, Apple-touch-icon, and manifest; verify the PWA test passes.

## 6. Frontend routing and direct integrations

- [x] 6.1 Pass the normalized base as `BrowserRouter basename`, keeping route definitions, `Link`s, and `navigate` calls logical; verify tests resolve deep `/itemized/go/i/42` and ingress URLs and generate basename-aware links/logout navigation.
- [x] 6.2 Apply the helper in `apiFetch` and `openPDFForPrint`; verify logical API and PDF paths are prefixed exactly once at each base, root remains unchanged, and blob URLs pass through untouched.
- [x] 6.3 Apply the helper to the label-preview fetch and shopping-session `EventSource`; verify tests assert the resolved request URLs under a subpath.
- [x] 6.4 Derive OIDC `next` from React Router's basename-aware location, build the login URL with the runtime prefix, and navigate post-login under the prefix; verify `next` stays logical and excludes the ingress token while the endpoint is prefixed.

## 7. PWA and generated Help

- [x] 7.1 Make `web/public/manifest.json` portable with manifest-relative `start_url`, explicit `scope`, and relative icon URLs; verify resolution to `/`, `/itemized/`, and an ingress path in tests.
- [x] 7.2 Register and look up the Service Worker at the runtime base/scope in `main.tsx` and `NotificationsCard.tsx`, and resolve `sw.js` icons plus logical notification targets against `self.registration.scope`; verify Vitest covers script/scope values and click-target resolution at each prefix.
- [x] 7.3 Resolve generated `/help/...` links and `/help-assets/...` images through the shared helper in full Help and contextual Help, including click interception; verify tests load images and navigate links under a subpath while blob URLs remain untouched.

## 8. Documentation, generated outputs, and changelog

- [x] 8.1 Expand `docs/self-hosting/README.md` with static `/itemized` reverse-proxy guidance, `BASE_PATH`, stable `BASE_URL` semantics including the public subpath, preserved/stripped proxy behavior, `/itemized/up` external checks, HA `X-Ingress-Path` trust warning, normal itemized login plus exact-path cookie/re-login consequence, dynamic-OIDC limitation, and the warning never to use an ingress URL as durable `BASE_URL`.
- [x] 8.2 Update OIDC/troubleshooting guidance where needed and add the `subpath-ingress` capability to relevant docs `capabilities:` front matter; verify `make docs-check` passes capability coverage and links.
- [x] 8.3 Update `web/scripts/docs/readme.ts` summary if needed and run `make docs-build` to regenerate `README.md`, in-app Help, and static docs; verify generated files change only through the build and the docs build succeeds.
- [x] 8.4 Add `changelog.d/Added/subpath-ingress.md` with 1–2 user-facing sentences and an indented `Upgrade note:` covering both optional variables and proxy/HA operator steps, stating that existing `/` installations need no changes; verify `make release-check` passes.

## 9. Full verification and smoke matrix

- [x] 9.1 Run `go test ./...`, `go vet ./...`, and `gopls check` on modified/all Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), fixing all diagnostics.
- [x] 9.2 Run `npm --prefix web test` and `npm --prefix web run build`, fixing all failures and confirming the built HTML uses relative Vite assets.
- [x] 9.3 Run `make docs-build`, `make docs-check`, and `make release-check`, fixing all failures.
- [x] 9.4 Smoke-test `/`, `/itemized` with both preserved and stripped proxy forms, and two different simulated `X-Ingress-Path` tokens: reload a deep link, inspect all public HTML links, authenticate against the API, inspect cookie `Path` on login/logout, open a PDF, connect SSE, load the manifest and Service Worker at the expected scope, load Help images, exercise encoded/`RawPath` paths, verify URL joining is idempotent, and confirm QR payloads contain no ingress token.

## Workflow follow-up

- Archive the change after implementation and review requirements are satisfied.
