# Design

## Context

See `proposal.md` for motivation. The current state that shapes the approach:

- `cmd/itemized/main.go` opens one SQLite database, calls `api.NewServer(conn, staticFS)`, and starts either the demo manager or `notify.Scheduler`. The module path is `itemized`.
- `api.Server` already bundles everything per database (`Auth`, `OIDC`, `NotifyStore`, `NotifyDispatcher`, `ShoppingBroker`, rate limiters). Several instances can coexist in one process once configuration stops coming from the environment.
- Environment reads remain in `internal/api/server.go`: `TRUST_PROXY` in `NewServer`, and the `envFallback` parameter of `getSetting`, which covers `BASE_URL`, `LLM_*`, and `OIDC_*`. Stored settings take precedence over the environment today.
- Demo mode is a set of `if s.DemoMode` branches: it locks OIDC/LLM settings, blocks printer network I/O, disables setup and login, and rate-limits UPC lookups. It already expresses "feature off" and "settings locked", but only as a hard-coded bundle.
- `notify.Scheduler.RunOnce` evaluates digests using `time.Now()` in the process-local zone. `notify.LocalTimezoneName()` reports that zone to the notifications API.
- `auth.Service.SetupAdmin` already enforces "only when zero users exist" atomically and returns `auth.ErrAlreadyInitialized`.
- `GET /api/settings` already hides secrets (`oidc_has_secret`, `llm_has_api_key`).
- A `browser_pdf` printer driver exists and renders PDFs in the browser with no server-originated network I/O.
- `internal/docsverify` fails the build if environment variables in code and in `docs/self-hosting/configuration.md` drift apart.

The intended downstream consumer is a separate, private Go module named as a sub-path of this module (for example `github.com/itemizedapp/itemized/cloud`). Go's `internal/` visibility rule is based on import-path prefix, so that module can import `internal/api`, `internal/db`, and `web` without this repo publishing a public package. That consumer is out of scope here. It shapes the design in one way: everything it needs must be reachable through `internal/api` constructors, options, and methods, without touching env vars or `main.go`.

## Goals / Non-Goals

**Goals:**
- One explicit options value per `api.Server`, so N servers in one process can each be configured differently.
- No `os.Getenv` in `internal/` (except tests). `main.go` is the only env-to-options translator.
- Demo mode keeps working, preferably expressed through the same switches instead of parallel branches.
- Safe defaults: the zero-value options reproduce today's behavior exactly.

**Non-Goals:**
- A public, stable Go API (`pkg/` or similar). The internal packages remain internal, and the downstream module accepts that they can change.
- Multi-household routing, LRU of open databases, or tenant discovery. These belong to the downstream router.
- Switching other "today" calculations (purchase dates, due-date math currently using `todayUTC()`) to the household timezone. That's a separate behavior change worth its own proposal. This change only moves digest timing and the reported timezone.
- Per-user timezones.
- Managed OIDC (an operator-supplied identity provider). Hosted households get no OIDC. The `oidc` switch only disables it.

## Decisions

### D1. `api.Options` struct passed to `NewServer`

```go
type PrintingMode string // "enabled" | "browser_only" | "disabled"
type SetupMode string    // "open" | "token" | "disabled"

type Options struct {
    StaticFS        fs.FS
    Printing        PrintingMode       // "" == enabled
    DisableOIDC     bool
    Managed         ManagedSettings    // nil fields == not managed
    Setup           SetupPolicy        // Mode + Token
    DefaultTimezone *time.Location     // nil == time.Local
    TrustProxy      bool
    EnvFallbacks    map[string]string  // optional non-authoritative fallbacks (see D3)
    Logger          *slog.Logger       // nil == slog.Default()
}

type ManagedSettings struct {
    LLM     *llm.Config  // non-nil == "llm" group managed
    BaseURL *string      // non-nil == "base_url" group managed
}

func NewServer(conn *sql.DB, opts Options) (*Server, error)
```

`NewServer` validates options (unknown modes, `token` mode with an empty or short token) and returns an error instead of panicking. The downstream router needs that to reject a bad tenant config without crashing the process.

*Alternatives:* functional options (`WithPrinting(...)`) are more ceremony for a single internal consumer. Keeping env reads but namespacing them per tenant is impossible in one process. A config interface queried per request is over-engineered, since options are fixed per instance (the router can rebuild an instance if a plan changes).

### D2. Capabilities derived from options, consumed by handlers and the UI

A small method on `Server`, `capabilities()`, computes the reported object from `Options` alone (no DB). Handlers gate on it through helpers (`requirePrinting(w, allowBrowserOnly bool)`, `oidcAvailable()`), and `handleAuthStatus` embeds it. The web UI reads `capabilities` from the auth-status query it already makes and threads it through a React context. That avoids prop-drilling into `ScannerDrawer`, `ShoppingPurchaseModal`, and similar components.

`printers_enabled` remains for backward compatibility and becomes `capabilities.printing != disabled && hasEnabledUsablePrinters`.

### D3. Settings precedence: managed > stored > fallback > default

`getSetting` loses its `envFallback` string parameter and becomes:

1. If the key belongs to a managed group → return the managed value (DB ignored).
2. Stored DB value (non-empty).
3. `Options.EnvFallbacks[key]`. `main.go` fills this from the existing `LLM_*`, `OIDC_*`, and `BASE_URL` variables for **non-managed** groups, preserving today's "env as fallback" behavior for self-hosters.
4. Default.

`main.go` reads `MANAGED_SETTINGS=llm,base_url` and, for each listed group, moves the corresponding env values out of `EnvFallbacks` into `Managed`. That gives self-hosters one mental model: listing a group in `MANAGED_SETTINGS` makes its env vars authoritative.

`PATCH /api/settings` rejects the **entire request** with 403 if it contains any field from a managed group (or OIDC fields when OIDC is disabled), naming the group. Partial application would leave the UI thinking a save succeeded. Demo mode keeps its existing silently-ignore behavior so its API contract doesn't change.

`GET /api/settings` adds `managed_settings: [...]` and `timezone`. For a managed `llm` group it returns provider and model, `llm_has_api_key`, and omits `llm_base_url`. The base URL of a hosted gateway is operator infrastructure, not household data.

*Alternative considered:* flipping precedence globally (env always wins). That would silently change behavior for existing self-hosters who set env values once and later edited them in the UI.

### D4. Printing gates at the route and service layer

- `disabled`: a wrapper on `/api/printers*`, `/api/label-templates*`, and every `print-label` route returns 403 `"label printing is disabled on this instance"`. Workflow handlers (purchase, quick add, open, transfer, shopping commit) check the mode before collecting print targets, so they return no print results or warnings. The existing demo-mode short-circuit at `workflows.go` sits at the right layer to generalize.
- `browser_only`: create and update of printers validate `driver == browser_pdf`. Print-target resolution filters out non-`browser_pdf` printers and reports them as unavailable. The printer test endpoint rejects network drivers. The goal is that no code path can reach `safePrinterDialContext`, enforced by a test that injects a dialer that fails the test if called.

Demo mode's "no printer network I/O" becomes `Printing: browser_only`-equivalent gating plus its existing demo notice text. Existing demo tests guard this.

### D5. OIDC switch

`oidcConfig()` returns an empty config when `DisableOIDC` is set, so `Enabled()`/`ForceActive()` are false everywhere they're already consulted. The OIDC login and callback routes return 404 when disabled (the routes "don't exist" on this instance). That's also what demo mode should report, and it keeps the outbound identity-provider request unreachable.

### D6. Setup policy and setup links

- **Server:** `handleAuthSetup` checks the policy before decoding credentials. `disabled` → 403. `token` → requires `setup_token` in the JSON body, compared with `crypto/subtle.ConstantTimeCompare` against the configured token. Failures use the same generic 403 message and count against the existing login rate limiter, keyed by client IP. `main.go` rejects a `SETUP_TOKEN` shorter than 16 characters so self-hosters don't pick guessable tokens.
- **Token lifetime:** the token is "one-time" in effect because setup closes once any user exists (`SetupAdmin` is atomic). No separate consumption state is stored. That's simpler, and the downstream router can rotate tokens by rebuilding the instance.
- **Client:** a new unauthenticated route `/setup` reads `token` from the query string, stores it in component state, and calls `history.replaceState` to strip it from the URL before rendering, so it doesn't stay in history, screenshots, or bookmarks. The server sets `Referrer-Policy: same-origin` on SPA responses, so the token can't leak through `Referer` before it's stripped.
- **Uninitialized + `token`/`disabled` without a link:** a dedicated minimal screen with the exact message from the spec. No navigation, login form, or branding chrome beyond the logo.
- **Hook:** `(*Server).ProvisionAdmin(ctx, email, password) (*auth.User, error)` wraps `Auth.SetupAdmin`, bypasses the policy, and returns `auth.ErrAlreadyInitialized` unchanged.

*Alternative considered:* a token in the path (`/setup/<token>`). Query strings are easier to strip with `replaceState` while keeping the route stable, and they're equally linkable.

### D7. Household timezone

A new `timezone` key in the `settings` table (IANA name, validated with `time.LoadLocation`). It needs no schema migration, since `settings` is key/value. Effective zone = stored → `Options.DefaultTimezone` → `time.Local`. `main.go` derives `DefaultTimezone` from `TZ` through `time.Local`, so self-hosters see no change until they set the field.

`notify.Scheduler` takes a `Location func(ctx) *time.Location` (or the server passes the resolved location into each run). `RunOnce` converts `now` into that zone before computing `todayStr`, the due window, and the snapshot date. `LocalTimezoneName()` is replaced by the server's effective timezone in the notifications API responses.

The UI uses the browser's `Intl.supportedValuesOf('timeZone')` for the searchable list, with a small static fallback list for older browsers.

### D8. Notification hooks for an external loop

- `(*Server).RunDueNotifications(ctx context.Context, now time.Time)` builds or reuses the server's scheduler logic and runs one evaluation at `now`. It recovers panics internally and logs them with the server's logger, so one bad household can't crash a multi-household loop.
- The built-in `notify.Scheduler` keeps ticking every minute but calls the same function. `main.go` still starts it for the standalone binary. The downstream router simply doesn't start it.
- `notify.Scheduler.Now` already exists for tests, so passing `now` explicitly is a small change.

### D9. Module rename

The module rename happens as the first task, in its own commit (mechanical `go mod edit -module` plus an import rewrite). That keeps review diffs for the behavior changes readable. The Dockerfile, Makefile, and CI don't reference the module path except through `go build ./cmd/itemized`, and the docs package map lists packages by directory. Anything that prints import paths is updated in the same commit.

### D10. Demo mode through options

`EnableDemoMode` keeps its signature but additionally sets the equivalent options internally: OIDC disabled, `llm` treated as locked-empty, printing gated, setup `disabled`. Demo-specific behavior (auto-login, reset banner, UPC limiter, silent-ignore of settings) stays as is. That removes most duplicated gating branches without changing the demo spec. If a branch can't be expressed cleanly, it stays. This is opportunistic cleanup, not a requirement.

## Risks / Trade-offs

- [Changing `NewServer`'s signature touches every test that builds a server] → Add a test helper `newTestServer(t, opts...)` first and migrate tests mechanically. Zero-value options keep behavior identical, so assertions don't change.
- [Managed-group rejection breaks the Settings UI if it sends whole-panel payloads] → The UI already sends per-panel partial payloads. Managed groups are rendered read-only and excluded from payloads (spec: web-ui). A test covers "save General while `base_url` managed".
- [Self-hosters set `MANAGED_SETTINGS=llm` without `LLM_*` values and AI silently turns off] → `main.go` logs a startup warning when a managed group has no values. Docs show both lines together.
- [Setup token brute force] → Minimum length 16, constant-time compare, login rate limiter, and the window closes as soon as setup completes.
- [Setup token leakage via logs] → The token travels in the POST body, not the URL, after the client strips it. The server never logs request bodies, and the `/setup?token=` page request is static SPA serving. Downstream reverse-proxy access logs are the operator's concern, documented in the configuration reference.
- [A household timezone change at the wrong moment sends a digest twice or skips one] → Deduplication is by local date string. A change can at most shift today's digest once. Acceptable and documented.
- [Internal packages imported by an outside module are an implicit API] → No compatibility promise. The downstream module pins a version and absorbs breakage. A short note in `docs/contributing/packages.md` says so, so contributors aren't surprised.
- [Module rename disrupts open branches] → Do it first and land it quickly. Rebases are a mechanical import rewrite.

## Migration Plan

1. The module rename lands first, with no behavior change.
2. Options plumbing lands with zero-value defaults. Existing deployments see no difference.
3. Feature switches, managed settings, setup policy, and timezone land behind options. Their env vars are opt-in, so existing compose files keep working.
4. Docs and the env-var drift checks are updated in the same change.

Rollback: each step is backward compatible with existing databases (only a new optional `settings` key is added), so reverting to an earlier image is safe. A stored `timezone` value is ignored by older versions.

## Open Questions

- Should the `Referrer-Policy` header apply to every response, or only SPA HTML responses? Either satisfies the spec. Decide during implementation based on what's simplest in the static file handler.
- Exact wording of the read-only "managed by the provider" note in AI & Classification. It's copy, and can be settled during UI review.
