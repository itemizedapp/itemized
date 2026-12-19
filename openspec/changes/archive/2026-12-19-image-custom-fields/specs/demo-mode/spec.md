# Spec Delta

## ADDED Requirements

### Requirement: Custom field image uploads disabled in demo mode
When `DEMO_MODE=true`, the server SHALL reject `POST /api/custom-field-images` with HTTP 403 Forbidden and a clear demo-mode error message without storing any blob or metadata row. `GET /api/auth/status` SHALL report `media_uploads_enabled: false` (and `media_max_file_size` in bytes) so the web UI can disable image upload controls with a demo-mode notice.

#### Scenario: Image upload endpoint rejects requests in demo mode
- **WHEN** a visitor sends `POST /api/custom-field-images` with a valid PNG while `DEMO_MODE=true`
- **THEN** the server responds HTTP 403 Forbidden with `"disabled in demo mode"` and persists neither metadata nor image bytes

#### Scenario: Auth status reports media upload availability and limit
- **WHEN** a client calls `GET /api/auth/status`
- **THEN** the response includes `media_uploads_enabled` (`false` in demo mode or when no media store is configured, `true` otherwise) and `media_max_file_size` (configured max upload size in bytes)
