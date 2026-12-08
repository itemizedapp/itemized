# embeddable-app Specification

## Purpose

Provides a public `itemized/app` Go package that lets external Go applications embed isolated `itemized` instances with programmatic configuration, outbound HTTP client injection, operator-managed policy controls, and on-demand notification evaluation.

## ADDED Requirements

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
`app.Instance` SHALL expose `RunNotifications(ctx, now)` and `NotificationSchedule(ctx)` and support `Config.OnNotificationPrefsChanged` so external schedulers can track household digest schedules and trigger digest evaluation on demand without spawning a background goroutine per instance.

#### Scenario: Preference and timezone updates notify the embedder hook
- **WHEN** a user updates `PATCH /api/notifications/preferences` or an admin updates `timezone` via `PATCH /api/settings`
- **THEN** the instance invokes `Config.OnNotificationPrefsChanged` with the updated `NotificationScheduleSnapshot` (resolved timezone, active user count, and enabled digest times)
