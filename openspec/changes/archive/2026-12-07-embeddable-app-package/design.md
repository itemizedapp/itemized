# Design

## Context

See [proposal.md](./proposal.md) for motivation. Today `cmd/itemized/main.go` wires one `*sql.DB` into `*api.Server` and starts a single `notify.Scheduler` goroutine, while all application packages sit under `internal/`. Several handlers and store methods call `os.Getenv` directly (`BASE_URL`, `TRUST_PROXY`, `OIDC_*`, `LLM_*`), `auth.OIDCManager` uses `http.DefaultClient`, `notify.Scheduler` evaluates digests in container `time.Now()` (`TZ`), and `printer.ValidatePrinterIP` permits loopback/LAN destinations appropriate for self-hosted deployments.

External Go binaries that embed `itemized` need to run isolated instances in one process—each with its own `*sql.DB`, canonical `BaseURL`, outbound HTTP client, printer policy, operator-managed LLM configuration, and household timezone—without exposing `internal/` packages or adding environment variables to the standalone CLI.

## Goals / Non-Goals

### Goals
- Export a minimal, idiomatic public `app` package (`itemized/app`) wrapping `internal/*` without moving packages out of `internal/`.
- Isolate embedded instances from process environment variables when `DisableEnvFallback` is enabled, and allow explicit `BaseURLOverride` and `TrustProxy` configuration.
- Allow operators to supply an immutable, non-extractable `LLMOverride` without writing provider credentials or model names into SQLite `settings`.
- Allow operators to restrict printing to `browser_pdf` (`DisableNetworkPrinters`), blocking outbound network/LAN printer dialing even if legacy printer rows exist in SQLite.
- Allow injecting custom `*http.Client` instances across all four outbound HTTP paths (`auth.OIDCManager`, `notify.WebPushChannel`, `upc.Client`, and `llm.Classifier`).
- Support a household-configurable IANA `timezone` in SQLite `settings` and an on-demand `RunNotifications(ctx, now)` / `NotificationSchedule(ctx)` / `OnNotificationPrefsChanged` API for external schedulers.

### Non-Goals
- Multi-tenant database schema changes (each embedded `Instance` still owns one `*sql.DB`).
- Exposing `internal/` packages directly as stable public Go APIs.
- Adding new CLI environment variables to `cmd/itemized` (keeping `internal/docsverify/envvars_test.go` unchanged).
- Process orchestration, ingress routing, or billing/provisioning logic inside the `itemized` repository.

## Decisions

### 1. Thin public `app/` facade instead of un-internalizing `internal/`
Exporting `app/` (`app/doc.go`, `app/app.go`) as a narrow facade keeps `internal/api`, `internal/auth`, `internal/db`, `internal/domain`, `internal/llm`, `internal/notify`, `internal/printer`, and `internal/upc` encapsulated. External Go programs import `itemized/app` (and optionally `itemized/web` if customizing static assets), avoiding a large public API surface and keeping `internal/docsverify/packages_test.go` intact.

```text
  External Go Binary
         |
         v
  +--------------+
  | itemized/app |  (public facade: OpenDB, CheckpointAndClose, New, Instance)
  +------+-------+
         |
         +---> internal/db      (Open, Migrate, WAL, CheckpointAndClose)
         +---> internal/api     (Server with overrides & policy flags)
         +---> internal/auth    (OIDCManager with injectable HTTPClient)
         +---> internal/notify  (Store + Scheduler.RunOnceAt with TZ override)
         +---> internal/llm     (Classifier with optional LLMHTTPClient)
         +---> internal/upc     (Client with injectable HTTPClient)
```

Proposed public surface in `app/`:

```go
package app

type LLMConfig struct {
    Provider     string
    Model        string
    ReceiptModel string
    APIKey       string
    BaseURL      string
}

type NotificationScheduleSnapshot struct {
    Timezone         string
    ActiveUserCount  int
    EarliestDigest   string // earliest enabled HH:MM or ""
    DigestTimes      []string
}

type Config struct {
    DB       *sql.DB
    StaticFS fs.FS // optional; defaults to web.DistFS()

    BaseURL            string
    DisableEnvFallback bool
    TrustProxy         bool
    Timezone           *time.Location

    LLMOverride            *LLMConfig
    DisableNetworkPrinters bool

    HTTPClient    *http.Client // OIDC, WebPush, UPC (and LLM fallback)
    LLMHTTPClient *http.Client // optional override for LLM calls

    OnNotificationPrefsChanged func(ctx context.Context, snap NotificationScheduleSnapshot)
}

func OpenDB(path string) (*sql.DB, error)
func CheckpointAndClose(conn *sql.DB) error
func New(cfg Config) (*Instance, error)

func (i *Instance) Handler() http.Handler
func (i *Instance) RunNotifications(ctx context.Context, now time.Time)
func (i *Instance) NotificationSchedule(ctx context.Context) (NotificationScheduleSnapshot, error)
func (i *Instance) UserCount(ctx context.Context) (int, error)
```

- **Handler caching**: `New(cfg)` builds and caches `s.Handler()` once so per-request callers never rebuild the `http.ServeMux` or middleware chain.
- **CheckpointAndClose**: Runs `PRAGMA wal_checkpoint(TRUNCATE)` on `conn` and always calls `conn.Close()`, returning any combined error (`errors.Join`). This ensures `-wal` frames are folded cleanly before releasing file handles.

*Alternative considered*: Moving `internal/api`, `internal/db`, etc. to `pkg/`. Rejected because internal structs (`Server`, `Store`, `User`) change frequently and are not designed for external semver stability.

### 2. Config precedence & environment isolation
Add three fields to `internal/api.Server` and `internal/notify.Store`:
- `BaseURLOverride string` (normalized with trailing `/` stripped)
- `DisableEnvFallback bool`
- `TrustProxy bool` (already exists on `Server`, set explicitly in `app.New` rather than reading `TRUST_PROXY` when `DisableEnvFallback` is true)

Precedence rules:

| Setting | Priority 1 | Priority 2 | Priority 3 | Priority 4 |
|---|---|---|---|---|
| `base_url` | `BaseURLOverride` (`source: "managed"`) | `BASE_URL` env (skipped if `DisableEnvFallback`) | `settings.base_url` (`source: "db"`) | Request-derived (`source: "request"`) |
| `oidc_*` | `settings.oidc_*` | `OIDC_*` env (skipped if `DisableEnvFallback`) | `""` / `"false"` | — |
| `llm_*` | `LLMOverride` (read-only) | `settings.llm_*` | `LLM_*` env (skipped if `DisableEnvFallback`) | `""` |
| `timezone` | `settings.timezone` | `DefaultTimezone` (`Config.Timezone`) | Container `time.Local` | — |

In `Server.handleUpdateSettings`:
- When `BaseURLOverride != ""`, `PATCH /api/settings` returns `409 Conflict` if `req["base_url"]` differs from `BaseURLOverride` (matching the existing `BASE_URL` env behavior), and accepts an identical value as a no-op without persisting.
- `GeneralSettingsPanel.tsx` treats `base_url_source === "managed"` as read-only alongside `"env"`, displaying `"Managed by operator"` instead of `"Managed by BASE_URL environment variable"`.
- `notify.Store` gains `BaseURLOverride` and `DisableEnvFallback` fields so `Store.GetBaseURL(ctx)` respects the same isolation when constructing VAPID `mailto`/subscriber domains in `WebPushChannel.Send`.

### 3. Operator-managed `LLMOverride` (non-extractable & read-only)
When `Server.LLMOverride != nil`:
- `Server.llmConfig(ctx)` returns `*s.LLMOverride` directly without reading SQLite `settings` or `os.Getenv`.
- `GET /api/auth/status` reports `llm_enabled: llmCfg.Enabled()` and `receipt_scan_enabled: llmCfg.ReceiptEnabled()`.
- `GET /api/settings` returns `"llm_managed": true`, blanks `llm_provider`, `llm_model`, `llm_receipt_model`, and `llm_base_url` to `""`, and sets `"llm_has_api_key": llmCfg.APIKey != ""` so internal provider/model/endpoint choices and keys are never exposed.
- `PATCH /api/settings` rejects or ignores `llm_*` keys (`allowed["llm_*"] = !s.DemoMode && s.LLMOverride == nil`; returning `403 Forbidden` or ignoring—wait: to match Demo Mode and prevent silent confusion, ignoring or rejecting? Let's follow Demo Mode's `allowed` map and additionally reject explicit `llm_*` mutations with `403 Forbidden` when `LLMOverride != nil`—let's check existing `Server.handleUpdateSettings`: Demo Mode sets `allowed["llm_*"] = false` and HA mode returns `403` for `oidc_*`; returning `403` if any `llm_*` key is present when `s.LLMOverride != nil` is explicit and safe).
- `AiClassificationPanel.tsx` checks `settings?.llm_managed`: when true, it disables inputs and the Save button and shows a concise read-only notice (`"Managed by operator"`).

*Alternative considered*: Showing model names read-only in `GET /api/settings` (as Demo Mode does). Rejected per decision to omit internal model/provider metadata when operator-managed.

### 4. Browser-PDF-only printer policy (`DisableNetworkPrinters`)
When `Server.DisableNetworkPrinters` is `true`:
- `handleCreatePrinter` and `handleUpdatePrinter` reject any driver other than `printer.DriverBrowserPDF` with `403 Forbidden` (`"network printers are disabled"`).
- `handleTestPrinter` and `handleDetectPrinterMedia` reject any non-`browser_pdf` printer record (e.g., from an imported SQLite DB) with `403 Forbidden`.
- `hasPrinters(ctx)` counts only `WHERE enabled = 1 AND driver = 'browser_pdf'`, so `GET /api/auth/status` does not advertise `printers_enabled: true` for unreachable legacy network printers.
- Server-side auto-print (`workflows.go`) skips all non-`browser_pdf` drivers when `DisableNetworkPrinters` is true without dialing TCP/IPP or emitting print warnings.
- `GET /api/auth/status` and `GET /api/printers` include `"network_printers_enabled": !s.DisableNetworkPrinters` (defaulting to `true` when omitted in older mocks).
- `LabelPrintingPanel.tsx` filters `DRIVER_OPTIONS` to `browser_pdf` only when `network_printers_enabled === false` and defaults the add-printer driver state to `browser_pdf`.

### 5. Outbound HTTP client injection (closing OIDC gap)
`llm.Classifier`, `upc.Client`, and `notify.WebPushChannel` already expose `HTTPClient *http.Client`. Only `auth.OIDCManager` calls `oidc.NewProvider(ctx, cfg.Issuer)` and `oauthCfg.Exchange(ctx, ...)` without injecting a client.
- Add `HTTPClient *http.Client` to `auth.OIDCManager`.
- In `BeginAuth` and `CompleteAuth`, when `m.HTTPClient != nil`, wrap `ctx = oidc.ClientContext(ctx, m.HTTPClient)` before calling `oidc.NewProvider`, `oauthCfg.Exchange`, and `verifier.Verify`. (`go-oidc/v3` honors `oidc.ClientContext` for both OIDC discovery/JWKS and `golang.org/x/oauth2` token exchange.)
- In `app.New(cfg)`: wire `cfg.HTTPClient` to `OIDCManager.HTTPClient`, `WebPushChannel.HTTPClient`, and `UPC.HTTPClient`; wire `cfg.LLMHTTPClient` (falling back to `cfg.HTTPClient`) to `LLM.HTTPClient`.

### 6. Household IANA timezone & scheduler evaluation
- **Storage & validation**: Store `timezone` in `settings` (`key = 'timezone'`). In `PATCH /api/settings`, accept `timezone`: trimming whitespace, allowing `""` to clear back to fallback, and rejecting `"Local"` (case-insensitive) or any value failing `time.LoadLocation(tz)` with `422 Unprocessable Entity`.
- **Resolution**: Add `notify.Store.ResolveLocation(ctx context.Context) (*time.Location, string)` with precedence:
  1. Valid persisted `settings.timezone` (non-empty, not `"Local"`)
  2. `Store.DefaultTimezone` (populated from `app.Config.Timezone` when non-nil)
  3. `time.Now().Location()` (`LocalTimezoneName()`), where `LocalTimezoneName()` inspects `/etc/localtime` for a `zoneinfo/<IANA>` symlink suffix when `time.Local` reports `"Local"` before falling back to `time.Now().Zone()`
- **Scheduler**: Add `(*Scheduler).RunOnceAt(ctx context.Context, now time.Time)` which resolves `loc, _ := s.Store.ResolveLocation(ctx)` and evaluates `localNow := now.In(loc)` for `todayStr`, `todayDate`, and `isDueWindow(localNow, pref.DigestTime)`. Keep `RunOnce(ctx)` delegating to `s.RunOnceAt(ctx, s.Now())`.
- **API exposure & UI**:
  - `GET /api/settings` includes `"timezone": resolvedTZName` and `"timezone_configured": storedTZ`.
  - `GET /api/notifications/config`, `GET /api/notifications/preferences`, and `PATCH /api/notifications/preferences` return `"timezone": resolvedTZName` instead of hardcoded `notify.LocalTimezoneName()`.
  - `GeneralSettingsPanel.tsx` uses a 2×2 grid (`grid-cols-1 gap-4 sm:grid-cols-2`) with bottom-aligned `<label>` containers (`flex flex-col justify-between`) and a uniform `h-10` control height on `INPUT_CLASS` in `web/src/components/settings/styles.ts`, rendering Household Timezone as a `<select>` dropdown matching `Currency` with an empty `value=""` option (`Server default (<effective timezone>)`) plus IANA options from `Intl.supportedValuesOf("timeZone")` (with a fallback list including `UTC` and any persisted `timezone_configured`).
- **Schedule snapshot & callback**: Add `NotificationSchedule(ctx)` on `notify.Store` (and `app.Instance`) returning `Timezone`, `ActiveUserCount` (users with `expiration_enabled = 1 OR shopping_list_enabled = 1`), and distinct `DigestTimes`. `api.Server` invokes `OnNotificationPrefsChanged` (if non-nil) after `handleUpdateNotificationPreferences` succeeds and after `handleUpdateSettings` updates `timezone`.

## Risks / Trade-offs

- **Risk**: `time.LoadLocation("")` in Go returns `time.UTC`, and `time.LoadLocation("Local")` returns `time.Local` (host container timezone).
  → **Mitigation**: Explicitly reject `"Local"` (case-insensitive) in `ValidateTimezone` and treat `""` as "clear override to fall back to `DefaultTimezone` / container `TZ`".
- **Risk**: `Intl.supportedValuesOf('timeZone')` may be unavailable in older JS test environments (jsdom) or browsers.
  → **Mitigation**: Guard `Intl.supportedValuesOf` with `typeof Intl.supportedValuesOf === "function"` and populate the `<select>` from a fallback list including `UTC` and any persisted `timezone_configured` value so stored selections and default options always render cleanly.
- **Risk**: `internal/docsverify/envvars_test.go` scans `os.Getenv` in `cmd/` and `internal/` and asserts every env var is documented.
  → **Mitigation**: Keep `DisableEnvFallback` and `app.Config` strictly programmatic (zero new `os.Getenv` calls). Existing `os.Getenv` checks in `internal/api/server.go` and `internal/notify/notify.go` simply get gated on `!DisableEnvFallback`.
- **Risk**: Pre-existing SQLite databases opened with `DisableNetworkPrinters: true` might still have `ipp_*` or `raw_tcp_*` rows.
  → **Mitigation**: Enforce `DisableNetworkPrinters` on `hasPrinters`, `handleTestPrinter`, `handleDetectPrinterMedia`, and server-side auto-print skip checks in addition to create/update, while still allowing `DELETE /api/printers/{id}` so admins can clean up legacy rows.
