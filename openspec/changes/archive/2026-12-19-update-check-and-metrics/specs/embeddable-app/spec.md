# Spec Delta

## ADDED Requirements

### Requirement: Embedded instances disable background update checks
Embedded instances constructed via `app.New` SHALL NOT start a background update checker goroutine, SHALL report `update_check_enabled: false` and `update_check_source: "managed"` on `GET /api/settings`, SHALL reject conflicting changes to `update_check_enabled` via `PATCH /api/settings` with HTTP `409 Conflict`, and SHALL ignore the `DISABLE_UPDATE_CHECK` process environment variable when `Config.DisableEnvFallback` is `true`.

#### Scenario: Embedded instance reports managed update checks
- **WHEN** a caller constructs an instance with `app.New(cfg)` and an admin requests `GET /api/settings`
- **THEN** the response reports `update_check_enabled: false` and `update_check_source: "managed"`, and no `instance_id` is generated or outbound request made

#### Scenario: Embedded instance rejects manual update check trigger
- **WHEN** an admin sends `POST /api/settings/update-check` on an embedded instance
- **THEN** the server rejects the request with HTTP `409 Conflict`
