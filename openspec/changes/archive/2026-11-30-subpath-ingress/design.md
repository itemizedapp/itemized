# Design

## Context

See `proposal.md` for the motivation. The current server builds a root-relative `http.ServeMux` and serves the embedded SPA unchanged; the frontend uses root-absolute Vite assets, no router basename, and direct `fetch`/`EventSource` calls. Session cookies are hard-coded to `Path=/`, `baseURL()` mixes a configured public URL with request-derived values, and PWA/Help assets assume the origin root.

Two upstream request shapes must coexist:

- **Home Assistant Ingress** strips its dynamic `/api/hassio_ingress/<token>` prefix before forwarding and supplies the external prefix in `X-Ingress-Path`; a request therefore usually arrives already stripped.
- **Ordinary reverse proxies** mounting a static `/itemized` may preserve the prefix or strip it, depending on configuration.

The design keeps the existing root-relative route table intact and adapts requests around it rather than generating a second route table per prefix.

## Goals / Non-Goals

**Goals:**

- One resolver and one normalizer decide the external base for every request, with unambiguous precedence and strict validation.
- The embedded SPA build is prefix-agnostic: the same bytes work at `/`, a static subpath, and a dynamic ingress prefix.
- Every browser-originated request and URL is derived from the resolved base instead of hard-coded root paths.
- Printed/durable URLs never depend on a request-local ingress token.
- Existing root deployments observe no behavioral change.

**Non-Goals:**

- Persisting a base path or changing SQLite schema.
- Packaging a Home Assistant add-on or integrating HA identity.
- Guaranteeing OIDC through dynamic per-session ingress callbacks.
- Rewriting every React Router route or adding a global `<base>` element.
- New Service Worker fetch interception or offline caching.

## Decisions

### 1. Go resolver and prefix middleware

**Decision:** Introduce a self-contained base-path package (parser + request resolver) used by `cmd/itemized` and `internal/api`. `BASE_PATH` is parsed and validated at startup; an invalid value exits with a clear log message. `TRUST_INGRESS_HEADER` is parsed as a boolean (default false). On each request, the resolver chooses:

1. a validated `X-Ingress-Path` when trust is enabled;
2. the static configured value;
3. `/`.

When trust is enabled and a header is present but invalid, the middleware responds `400` immediately. When trust is disabled, the header is ignored entirely.

The normalizer accepts exactly a plain absolute path: a leading single `/`, no scheme/host, no `//`, backslash, control characters or CRLF, query/fragment, `.`/`..` segments, or encoded traversal/separators. It removes one trailing slash except at root. Values are percent-encoded/escaped before being written into HTML attributes.

**Rationale:** One validator prevents configuration and header paths from diverging. Rejecting malformed trusted headers avoids generating attacker-controlled cookie paths or redirects. Failing fast on bad static configuration is safer than silently falling back to `/`, which would produce broken links that are hard to diagnose.

**Alternatives considered:** A `PathPrefix` field on every handler (invasive, easy to miss); passing the base through settings (would persist deployment state and require reload semantics); inferring the prefix from `X-Forwarded-*` (spoofable and unrelated to ingress).

### 2. Request context and stripping

The outer middleware stores the resolved base in the request context via an unexported typed key and exposes accessor helpers (`BasePathFromContext`, `CookiePath`). It strips the prefix only when the decoded `URL.Path` equals the base or begins with `base + "/"`; otherwise the path is treated as already stripped. A preserved path exactly equal to the base is redirected to `base + "/"` with a `302` (non-permanent, suitable for dynamic values), preserving the query. `/up` remains registered unprefixed, so unprefixed health checks keep working, while prefixed health checks reach it after stripping.

The middleware runs before demo-reset middleware and before the `ServeMux`, so existing handlers and their `/api/` checks see the same paths as today.

**RawPath handling:** The middleware clones the request and its `url.URL`. It strips the decoded `Path` on an exact or segment-boundary match. If `RawPath` is populated, it strips the matching escaped prefix (using `url.URL.EscapedPath` semantics) and leaves the result only if it remains a consistent escape of the new `Path`; otherwise it clears `RawPath` so the standard library cannot re-derive the full original path from it. `RawQuery`, method, body, headers, and context are preserved. An empty stripped result becomes `/`.

**Rationale:** Mutating only `Path` while leaving a full `RawPath` allows the standard library to prefer `RawPath`/`EscapedPath` and route on the unstripped value. Clearing an inconsistent `RawPath` is the safe behavior and mirrors the spirit of `http.StripPrefix` without its limitation of not updating `RawPath`.

**Alternatives considered:** `http.StripPrefix` (does not handle the already-stripped shape, exact-base redirect, or inconsistent `RawPath`); a reverse-proxy-only solution (no dynamic ingress support).

### 3. SPA shell transformation

`web/vite.config.ts` sets `base: "./"` so built module/asset/WASM URLs are relative. `web/index.html` changes its public `<link>` hrefs to `./...`. The Go SPA handler, on every `index.html` response (including deep-link fallback), reads the shell once, injects `<meta name="itemized-base-path" content="<resolved>">`, and rewrites built `./...` script/stylesheet/favicon/Apple-touch-icon/manifest references to absolute `resolved + "/" + rest`. It sets `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, and `Vary: X-Ingress-Path` on the shell. Static files (including `sw.js`, which keeps `no-cache`) still go through the file server after prefix stripping.

The rewriter operates on known relative reference patterns rather than parsing and reserializing the entire HTML document. It does not inject `<base>`; relative module imports and lazily imported chunks continue to resolve against the module URL, and `#fragment`/skip-link semantics stay untouched.

**Rationale:** Relative Vite output fixes lazy imports and the scanner WASM path, which HTML-only rewriting cannot reach. Absolute rewriting of public `<link>` and entry assets is still required because otherwise a deep route such as `/products/42` would resolve `./manifest.json` relative to `/products/`. `no-store` prevents a shell for one dynamic ingress token from being cached and reused for another.

**Alternatives considered:** Serving a separate `index.html` per deployment (requires rebuild or runtime template assets); a global `<base>` tag (changes fragment/skip-link behavior and can surprise React Router); rewriting only root-absolute paths (does not fix the WASM or lazy chunks).

### 4. Frontend base-path module

A small module reads `<meta name="itemized-base-path">` once at import (falling back to `/`), normalizes it, and exports:

- `appBasePath` — normalized prefix, always `/` or `/x/y` without a trailing slash.
- `withBase(path)` — idempotent join for logical same-origin paths. It preserves query/fragment, avoids duplicate slashes, recognizes an already-prefixed path only on a segment boundary (`/itemized` matches `/itemized/api`, not `/itemizedevil/api`), and returns absolute `http(s)://`, `blob:`, and protocol-relative `//...` values untouched.
- `withoutBase(path)` — strips the prefix only on a segment-boundary match.

`BrowserRouter` receives `basename={appBasePath === "/" ? undefined : appBasePath}`. Route definitions, `Link`s, and `navigate` calls remain logical. The helper is applied at the network/browser boundary: `apiFetch`, `openPDFForPrint`, label-preview `fetch`, shopping `EventSource`, OIDC URL construction, SW registration/lookup, and Help link interception/asset resolution.

The Service Worker receives no build-time prefix: `main.tsx` registers `withBase("/sw.js")` with `{ scope: withBase("/") }` (or a scope derived from the script URL), and `NotificationsCard` looks up the same scope. `sw.js` computes URLs from `self.registration.scope` for icons and logical click targets.

**Rationale:** A single boundary helper avoids sprinkling prefix logic through components and keeps tests focused. Idempotence matters because some URLs may already have been resolved upstream; absolute/protocol-relative pass-through prevents corrupting external links.

**Alternatives considered:** A global fetch wrapper (misses `EventSource`, SW registration, and `window.location`); rewriting every route with the prefix (breaks React Router basename semantics and makes deep links brittle); `import.meta.env.BASE_URL` (fixed at build time, cannot support dynamic ingress).

### 5. Authentication and redirects

`auth.SetSessionCookie` and `ClearSessionCookie` gain an explicit `path string` parameter (falling back to `/` when empty) so `internal/auth` never imports `internal/api`; `internal/api` reads the base from context and passes it. All current attributes (`HttpOnly`, `SameSite=Lax`, conditional `Secure`, TTL, token persistence) remain. Bearer authentication is untouched.

`AuthPage` derives `next` from React Router's basename-aware location (`useLocation().pathname + search`) rather than `window.location.pathname`, and constructs the OIDC login URL with `withBase`. The callback handler continues to sanitize `next` as a single-leading-slash app path and then joins it to the request's resolved base. `oidcConfig` continues to use the stable `BASE_URL` (`baseURL()` behavior), so static subpath installations must set `BASE_URL` to include the public subpath.

No origin/CSRF redesign is introduced. HA requests continue through normal itemized authentication; the change only makes cookies and redirects work at the ingress path.

**Rationale:** The explicit path parameter avoids an import cycle and makes cookie correctness testable. Basename-aware `next` is the only way to keep the value logical (no token) while returning users to the scanned screen.

### 6. Durable URL versus request-local URL ownership

- **Logical paths** (`/api/...`, `/go/...`, `/settings`, `/?status=...`) are stored in responses and payloads.
- **Request-local base** comes from config/header and is used only for the current browser session's HTML, cookies, and redirects.
- **Durable URLs** come from `BASE_URL` (`baseURL()`), with scheme, host, and optional stable subpath.

`baseURL()` continues to return the configured value when set. When unset, its request-derived form appends `BASE_PATH` but never the ingress header value. QR generation sites continue to call `baseURL()` and therefore never include an ingress token. `pdf_urls` stay logical; the frontend joins them once in `openPDFForPrint`. Push payload targets stay logical; the Service Worker resolves them against its scope.

**Rationale:** A printed label outlives an ingress session; embedding a token would make every label dead on the next restart. Keeping `pdf_urls` logical means server code does not need to know the browser's current deployment prefix.

### 7. PWA manifest and Help

`manifest.json` becomes manifest-relative: `start_url: "."`, `scope: "."`, and icon sources such as `icon-192.png`. A browser reading the manifest at `/itemized/manifest.json` resolves these to `/itemized/`. Generated Help retains `/help/...` and `/help-assets/...` in stored HTML; `HelpPage` and `ContextualHelpDrawer` resolve clicks and image sources through `withBase` (or rewrite `src`/`href` in a small mutation step), and `HelpPage` keeps client-side navigation for `/help/` links. Blob URLs remain untouched. Derived Help and README output are regenerated with `make docs-build` rather than edited by hand.

## Risks / Trade-offs

- **Double-prefixing or missed prefixing in the browser** → the helper is idempotent and centrally tested; direct integrations are enumerated and each gets a Vitest case.
- **A stale or inconsistent `RawPath` causing double-stripping or routing on the full path** → clone and reconcile `RawPath`, clear it when it cannot be stripped consistently, and cover empty/matching/mismatched cases in table tests.
- **HTML rewriting missing a new asset reference added later** → cover all known `./...` reference types in Go tests, and assert on the built HTML that Vite emits relative references.
- **Dynamic ingress token in a printed label** → `baseURL()` never reads the ingress header; tests assert QR output with a trusted header and stable `BASE_URL`, including preview/test payloads.
- **Changing ingress tokens invalidate the exact-path cookie** → document that a new token requires a fresh itemized login and recommend a stable direct `BASE_URL` for HA users.
- **Caching a shell generated for another token** → `no-store` plus `Vary: X-Ingress-Path` on shell responses.
- **Static subpath operators forgetting to include the subpath in `BASE_URL`** → documentation and the configuration reference call this out explicitly; OIDC callback registration depends on it.

## Migration Plan

1. Deploy the updated binary/image. Root deployments need no configuration change.
2. For a static subpath, set `BASE_PATH=/itemized` and `BASE_URL=https://home.example.com/itemized`; configure the proxy to preserve or strip the prefix.
3. For Home Assistant Ingress, set `TRUST_INGRESS_HEADER=true`; keep (or set) a stable direct `BASE_URL` for printed QR labels, and use local itemized login.
4. Roll back by removing the new variables and redeploying; store no prefix in the database, so rollback is configuration-only.

## Open Questions

None. The remaining work is implementation and verification; no deferred decision would change the specs or task breakdown.
