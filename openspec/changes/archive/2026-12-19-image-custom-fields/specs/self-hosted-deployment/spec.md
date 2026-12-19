# Spec Delta

## ADDED Requirements

### Requirement: Configurable media directory and max upload file size
The server SHALL support optional `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables. `MEDIA_PATH` SHALL specify the local filesystem directory for stored custom field images and SHALL default to `<dirname(DB_PATH)>/media` (which resolves to `/data/media` when using the default `DB_PATH=/data/itemized.db`). `MEDIA_MAX_FILE_SIZE` SHALL accept human-readable byte sizes (`B`, `KB`/`K`, `MB`/`M`, `GB`/`G`, `KiB`, `MiB`, `GiB`, or bare integer bytes, case-insensitive), SHALL default to `5MB`, and SHALL cause server startup to fail with a clear error when set to an invalid or non-positive value. When the container entrypoint runs as `root`, it SHALL create and `chown` the resolved `MEDIA_PATH` directory to `PUID:PGID` alongside the database directory.

#### Scenario: Default media path derives from DB_PATH
- **WHEN** the server starts with `DB_PATH=/data/itemized.db` and `MEDIA_PATH` unset
- **THEN** custom field image blobs are stored under `/data/media` without requiring additional configuration

#### Scenario: Custom MEDIA_PATH overrides default location
- **WHEN** the server starts with `DB_PATH=/data/itemized.db` and `MEDIA_PATH=/mnt/photos/itemized`
- **THEN** custom field image blobs are written to and read from `/mnt/photos/itemized`

#### Scenario: Human-readable MEDIA_MAX_FILE_SIZE values are parsed
- **WHEN** the server starts with `MEDIA_MAX_FILE_SIZE` set to `"10MB"`, `"2MiB"`, `"500kb"`, or `"2097152"`
- **THEN** the server parses the limit accurately (decimal for `KB`/`MB`/`GB`/`K`/`M`/`G`, binary for `KiB`/`MiB`/`GiB`, exact bytes for bare integers) and enforces it on `POST /api/custom-field-images`

#### Scenario: Invalid MEDIA_MAX_FILE_SIZE fails fast on startup
- **WHEN** the server starts with `MEDIA_MAX_FILE_SIZE=0`, `MEDIA_MAX_FILE_SIZE=-5MB`, or `MEDIA_MAX_FILE_SIZE=abc`
- **THEN** the server logs a descriptive error and exits non-zero before serving requests

#### Scenario: Container entrypoint prepares custom MEDIA_PATH ownership
- **WHEN** the Docker container starts as `root` with `PUID=1000`, `PGID=1000`, and `MEDIA_PATH=/mnt/media`
- **THEN** `docker-entrypoint.sh` creates `/mnt/media` if missing and ensures it is owned by `1000:1000` before launching `/usr/local/bin/itemized` as the non-root user
