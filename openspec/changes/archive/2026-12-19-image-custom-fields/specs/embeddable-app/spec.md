# Spec Delta

## ADDED Requirements

### Requirement: Configurable media storage and upload limit on embedded instances
`app.Config` SHALL expose optional `MediaStore` (a pluggable `Put`/`Open`/`Delete` blob store interface), `MediaPath` (convenience local filesystem directory used when `MediaStore` is nil), and `MediaMaxFileSize` (`int64` bytes, defaulting to `5MB` decimal bytes when `<= 0`). When `Config.DisableEnvFallback` is `true`, the embedded instance SHALL ignore `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables.

#### Scenario: Embedded instance isolates media configuration from process environment
- **WHEN** `MEDIA_PATH=/host/media` and `MEDIA_MAX_FILE_SIZE=1MB` are set in the process environment and an instance is created with `DisableEnvFallback: true` and an explicit `MediaStore` (or `MediaPath`) and `MediaMaxFileSize`
- **THEN** the instance uses only the configured store and upload limit and ignores the process environment variables

#### Scenario: Custom MediaStore receives uploaded blobs without touching local disk
- **WHEN** an embedded instance is created with an in-memory or custom `MediaStore`
- **THEN** `POST /api/custom-field-images` and `GET /api/custom-field-images/{id}` store, serve, and delete image bytes exclusively through that `MediaStore`
