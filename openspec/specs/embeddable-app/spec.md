# embeddable-app Specification

## Purpose

Provides a public `itemized/app` Go package that lets external Go applications embed isolated `itemized` instances with programmatic configuration, outbound HTTP client injection, operator-managed policy controls, and on-demand notification evaluation.

## Requirements

### Requirement: Public embedding facade and database lifecycle
The `app` package SHALL export `OpenDB(path)`, `CheckpointAndClose(conn)`, `New(cfg)`, and `Instance` methods `Handler()`, `RunNotifications(ctx, now)`, `NotificationSchedule(ctx)`, and `UserCount(ctx)`, keeping `internal/` packages private while giving embedders full HTTP and lifecycle control over an instance.

#### Scenario: Embedding an isolated instance over an SQLite database
- **WHEN** a Go caller opens a database with `app.OpenDB(path)` and constructs an instance via `app.New(app.Config{DB: conn, ...})`
- **THEN** `instance.Handler()` serves the complete Itemized API and embedded SPA without requiring `cmd/itemized` or reading CLI startup flags
- **AND** `instance.UserCount(ctx)` returns the number of local/user accounts in that database

#### Scenario: Graceful WAL checkpoint and close
- **WHEN** a Go caller releases an instance database via `app.CheckpointAndClose(conn)`
- **THEN** the system executes `PRAGMA wal_checkpoint(TRUNCATE)` and closes `conn` even if the checkpoint returns an error

### Requirement: Per-instance environment and base URL isolation
When `Config.DisableEnvFallback` is `true`, the embedded instance SHALL ignore process environment variables (`BASE_URL`, `TRUST_PROXY`, `OIDC_*`, `LLM_*`) for both HTTP handlers and notification delivery, and when `Config.BaseURL` is non-empty it SHALL lock the effective `base_url` to that value (`base_url_source: "managed"`).

#### Scenario: Process environment variables do not bleed into embedded instances
- **WHEN** `BASE_URL`, `OIDC_ISSUER`, or `LLM_API_KEY` are set in the process environment and an instance is created with `DisableEnvFallback: true`
- **THEN** `GET /api/settings`, `GET /api/auth/status`, OIDC redirect URLs, and Web Push VAPID subscriber subjects ignore those environment variables

#### Scenario: Managed BaseURL locks base_url in settings and QR payloads
- **WHEN** an instance is configured with `BaseURL: "https://household.example.com"`
- **THEN** `GET /api/settings` returns `"base_url": "https://household.example.com"` and `"base_url_source": "managed"`
- **AND** `PATCH /api/settings` rejects differing `base_url` values with HTTP `409 Conflict`

### Requirement: Injectable outbound HTTP clients across all network paths
`app.Config` SHALL accept `HTTPClient *http.Client` and optional `LLMHTTPClient *http.Client` and wire them to every outbound HTTP path—OpenFoodFacts UPC lookups, Web Push delivery, OIDC discovery/token exchange, and LLM classification/receipt requests.

#### Scenario: Custom HTTPClient intercepts OIDC and Web Push requests
- **WHEN** an embedded instance is configured with a custom `HTTPClient` (and optional `LLMHTTPClient`)
- **THEN** OIDC discovery/exchange calls, OpenFoodFacts UPC calls, and Web Push deliveries execute through `HTTPClient`, and LLM requests execute through `LLMHTTPClient` (or `HTTPClient` when `LLMHTTPClient` is nil)

### Requirement: External notification scheduling integration
`app.Instance` SHALL expose `RunNotifications(ctx, now)` and `NotificationSchedule(ctx)` and support `Config.OnNotificationPrefsChanged` without spawning a background goroutine per instance. `NotificationScheduleSnapshot` SHALL return `Timezone`, `ActiveUserCount`, `EarliestDigest`, `DigestTimes` (sorted distinct union of enabled times), and `DigestSchedules` (sorted by `Time`, each with unioned active weekdays `0`–`6`).

#### Scenario: Preference and timezone updates notify the embedder hook
- **WHEN** a user updates `PATCH /api/notifications/preferences` or an admin updates `timezone` via `PATCH /api/settings`
- **THEN** the instance invokes `Config.OnNotificationPrefsChanged` with the updated `NotificationScheduleSnapshot` (resolved timezone, active user count, enabled digest times, and weekday-aware `DigestSchedules`)

#### Scenario: Per-digest schedules aggregate by time and union active weekdays
- **WHEN** a user enables expiration at `08:30` on `[1,3,5]` and shopping list at `17:00` on `[5,6]`, and a second user enables shopping list at `17:00` on `[0,6]`
- **THEN** `NotificationSchedule(ctx)` returns `ActiveUserCount: 2`, `EarliestDigest: "08:30"`, `DigestTimes: ["08:30", "17:00"]`, and `DigestSchedules: [{Time: "08:30", Days: [1,3,5]}, {Time: "17:00", Days: [0,5,6]}]`

### Requirement: Configurable media storage and upload limit on embedded instances
`app.Config` SHALL expose optional `MediaStore` (a pluggable `Put`/`Open`/`Delete` blob store interface), `MediaPath` (convenience local filesystem directory used when `MediaStore` is nil), and `MediaMaxFileSize` (`int64` bytes, defaulting to `5MB` decimal bytes when `<= 0`). When `Config.DisableEnvFallback` is `true`, the embedded instance SHALL ignore `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables.

#### Scenario: Embedded instance isolates media configuration from process environment
- **WHEN** `MEDIA_PATH=/host/media` and `MEDIA_MAX_FILE_SIZE=1MB` are set in the process environment and an instance is created with `DisableEnvFallback: true` and an explicit `MediaStore` (or `MediaPath`) and `MediaMaxFileSize`
- **THEN** the instance uses only the configured store and upload limit and ignores the process environment variables

#### Scenario: Custom MediaStore receives uploaded blobs without touching local disk
- **WHEN** an embedded instance is created with an in-memory or custom `MediaStore`
- **THEN** `POST /api/custom-field-images` and `GET /api/custom-field-images/{id}` store, serve, and delete image bytes exclusively through that `MediaStore`

### Requirement: Embedded instances disable background update checks
Embedded instances constructed via `app.New` SHALL NOT start a background update checker goroutine, SHALL report `update_check_enabled: false` and `update_check_source: "managed"` on `GET /api/settings`, SHALL reject conflicting changes to `update_check_enabled` via `PATCH /api/settings` with HTTP `409 Conflict`, and SHALL ignore the `DISABLE_UPDATE_CHECK` process environment variable when `Config.DisableEnvFallback` is `true`.

#### Scenario: Embedded instance reports managed update checks
- **WHEN** a caller constructs an instance with `app.New(cfg)` and an admin requests `GET /api/settings`
- **THEN** the response reports `update_check_enabled: false` and `update_check_source: "managed"`, and no `instance_id` is generated or outbound request made

#### Scenario: Embedded instance rejects manual update check trigger
- **WHEN** an admin sends `POST /api/settings/update-check` on an embedded instance
- **THEN** the server rejects the request with HTTP `409 Conflict`

### Requirement: Embedded instances ignore DEFAULT_LANGUAGE when DisableEnvFallback is enabled
When `Config.DisableEnvFallback` is `true`, an embedded instance constructed via `app.New` SHALL ignore the `DEFAULT_LANGUAGE` process environment variable across `GET /api/auth/status`, `GET /api/settings`, and `PATCH /api/settings` so multi-tenant instances remain isolated from host process configuration.

#### Scenario: Embedded instance ignores process DEFAULT_LANGUAGE
- **WHEN** the process environment sets `DEFAULT_LANGUAGE=de` and an embedded instance is created with `app.Config{DB: db, DisableEnvFallback: true}`
- **THEN** `GET /api/settings` does not report `default_language_source: "env"`, `GET /api/auth/status` returns the instance's own persisted `default_language` (or `""`), and an admin can update `default_language` via `PATCH /api/settings` without receiving HTTP `409 Conflict`
