# Proposal

## Why

itemized currently assumes it owns the origin root. That assumption is baked into Go routing, session-cookie paths, Vite asset URLs, React Router, API/PDF/SSE requests, OIDC navigation, PWA metadata and Service Worker registration, and generated Help HTML. Operators who mount the app on `https://home.example.com/itemized`, or who expose it through Home Assistant Ingress (which supplies a dynamic `/api/hassio_ingress/<token>` prefix per request in `X-Ingress-Path`), get broken assets, cookies, redirects, and links. Supporting these deployments should not require a custom frontend build or a second binary.

## What Changes

- Add runtime deployment-prefix resolution in Go with two optional environment variables: `BASE_PATH` (static prefix, default `/`) and `TRUST_INGRESS_HEADER` (trust `X-Ingress-Path`, default `false`). One shared normalizer/validator handles configuration and the trusted header; malformed trusted headers return HTTP 400 and invalid static configuration fails startup.
- Add outer prefix middleware that resolves the external base per request, stores it in request context, and strips a preserved static prefix with `RawPath`-safe semantics. Accept both preserved prefixes (ordinary reverse proxies) and already-stripped paths (Home Assistant). Redirect `/itemized` to `/itemized/`; keep `/up` unprefixed and also working when prefixed.
- Serve one embedded SPA build at any prefix: Vite emits relative asset/WASM URLs, `web/index.html` uses `./...` public links, and the Go SPA handler injects a base-path meta tag and rewrites built `./...` references to absolute URLs under the resolved prefix for every shell response, including deep links.
- Add a small frontend base-path module that reads the meta tag once and exposes idempotent join/strip helpers. Use it for the router basename, `apiFetch`, `openPDFForPrint`, the label-preview fetch, shopping-session `EventSource`, OIDC login/navigation, Service Worker registration/lookup, and Help HTML link/asset resolution. React Router routes and `Link`/`navigate` paths stay logical.
- Make session cookies use the resolved deployment prefix as their `Path` on both set and clear, while preserving `HttpOnly`, `SameSite=Lax`, existing `Secure` behavior, Bearer tokens, and normal authorization. Keep OIDC `next` logical and app-relative, join it to the resolved prefix on callback, and keep HA on normal itemized local authentication.
- Separate three URL concepts: logical app paths, request-local external base paths, and durable absolute `BASE_URL` values. QR payloads continue to use stable `BASE_URL` and never include an ingress token; `pdf_urls` and push payloads remain logical.
- Make the PWA portable: manifest-relative `start_url`, `scope`, and icons; Service Worker registration at the runtime base; `sw.js` resolves icons and click targets against `self.registration.scope`; Help HTML resolves `/help` and `/help-assets` through the shared helper.
- Document the new variables, static-subpath and HA ingress proxy patterns, durable `BASE_URL` semantics, cookie-path/re-login consequences, and dynamic-ingress OIDC limitation. Add a changelog fragment.

No breaking change for existing root deployments: with `BASE_PATH` unset and ingress-header trust disabled, behavior is unchanged.

## Capabilities

### New Capabilities

- `subpath-ingress`: Runtime deployment-prefix resolution and request handling, single-build SPA/browser URL handling, prefix-aware session/auth behavior, and logical/request-local/durable URL ownership for subpath and Home Assistant Ingress deployments.

### Modified Capabilities

- `self-hosted-deployment`: The single-container embedded deployment requirement now covers serving the same image/binary at `/` by default and beneath static or dynamic Home Assistant prefixes without rebuilding.
- `user-auth`: Local authentication session-cookie paths follow the validated deployment prefix, OIDC `next`/callback redirects are prefix-aware, and HA ingress does not bypass itemized authentication.
- `label-printing`: QR payloads always use stable public `BASE_URL` (never an ephemeral ingress prefix), and `pdf_urls` remain logical app-relative paths resolved by the browser under the current prefix.
- `push-notifications`: Service Worker registration/lookup follows the runtime deployment scope, and notification icons/click targets resolve logical paths against that scope while retaining existing root behavior.

## Impact

- Go: `cmd/itemized/main.go` (configuration and startup validation), `internal/api/server.go` (middleware wiring, SPA HTML transformation, cache headers), `internal/api` handlers (cookie path plumbing, OIDC redirects, QR/base-URL behavior), `internal/auth/auth.go` (explicit cookie path), and new base-path parsing/middleware code and tests.
- Frontend: `web/vite.config.ts`, `web/index.html`, new base-path module and tests, `web/src/App.tsx`, `web/src/api.ts`, `AuthPage.tsx`, `LabelPrintingPanel.tsx`, `useShoppingSessionStream.ts`, `main.tsx`, `NotificationsCard.tsx`, `HelpPage.tsx`, `ContextualHelpDrawer.tsx`, `web/public/manifest.json`, `web/public/sw.js`, and `web/src/pwa.test.ts`.
- Docs and generated outputs: `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, related OIDC/troubleshooting guidance, docs capability front matter, generated README/in-app Help/static docs, and `changelog.d/Added/subpath-ingress.md`.
- No database schema or migration changes. No Home Assistant add-on packaging, authentication bypass, or user mapping. No per-deployment frontend rebuild.
