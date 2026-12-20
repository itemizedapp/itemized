# Spec Delta

## ADDED Requirements

### Requirement: Update checks are disabled in demo mode
When `DEMO_MODE=true`, the server SHALL NOT start the background update checker, SHALL NOT generate an `instance_id`, SHALL report `update_check_enabled: false` and `update_check_source: "managed"` on `GET /api/settings`, SHALL omit `update_available` from `GET /api/auth/status`, and SHALL reject `POST /api/settings/update-check` and conflicting `update_check_enabled` updates.

#### Scenario: Demo mode suppresses update checks and indicator
- **WHEN** the server runs with `DEMO_MODE=true`
- **THEN** no outbound check-in occurs across hourly database resets, `GET /api/auth/status` omits `update_available`, and `GET /api/settings` reports `update_check_enabled: false` and `update_check_source: "managed"`
