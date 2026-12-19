# Proposal

## Why

Household inventory users need to store visual reference details alongside products, variants, and individual items—for example, photographing cooking instructions on a frozen meal (with optional variant overrides for family-size or spicy packs) or attaching a warranty/serial-plate photo to a specific item. Operators also need to control where image files live outside SQLite and cap upload sizes using human-readable environment variables.

## What Changes

- **Add `image` custom field type**: Extend category custom fields with `field_type: "image"` (single image per field), supporting both `product` (with variant overrides and clear-to-inherit) and `item` scopes, `required`, and `sensitive` flags.
- **Filesystem-backed media storage outside SQLite**: Keep structured image metadata (`id`, `mime_type`, `size_bytes`, `created_at`) in a `custom_field_images` SQLite table and references on the three value tables (`product_custom_field_values`, `variant_custom_field_values`, `item_custom_field_values`), while storing raw image bytes behind a small `BlobStore` interface (`internal/media`) defaulting to local disk under opaque random sharded IDs (`<id[:2]>/<id>`).
- **Upload-then-reference API with security & hygiene controls**:
  - `POST /api/custom-field-images` accepts `multipart/form-data` (`file`), enforces the configured max file size, sniffs magic bytes to allow only `image/jpeg`, `image/png`, and `image/webp` (rejecting SVG and other formats), stores the blob and metadata row, and returns HTTP `201` with `{"image": {"id", "mime_type", "size_bytes"}}`.
  - Existing JSON endpoints for products, variants, items, purchases, and shopping cart workflows accept an existing `image_id` string for `image`-typed fields (or `null`/`""` to clear) and return the opaque `image_id` string on reads.
  - `GET /api/custom-field-images/{id}` requires authentication, enforces interactive-only access (`403 Forbidden` for `itm_...` Personal API Tokens) and `Cache-Control: private, no-store` when referenced by any `sensitive` field (otherwise `Cache-Control: private, max-age=86400, immutable`), and always serves stored MIME with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`.
  - Unreferenced image rows and blobs are cleaned up on explicit replace/clear/delete and via startup/periodic orphan garbage collection (with a 24-hour grace window for newly staged uploads).
- **Operator environment variables and embeddable configuration**:
  - `MEDIA_PATH`: Directory for local disk media storage, defaulting to `<dirname(DB_PATH)>/media` (`/data/media` when using the default `DB_PATH=/data/itemized.db`). `docker-entrypoint.sh` creates and `chown`s `MEDIA_PATH` when running as root.
  - `MEDIA_MAX_FILE_SIZE`: Human-readable max upload size (e.g., `5MB`, `10MiB`, `500KB`, or integer bytes, case-insensitive), defaulting to `5MB` and failing fast on startup if invalid or non-positive.
  - `app.Config` gains `MediaStore`, `MediaPath`, and `MediaMaxFileSize` options honoring `DisableEnvFallback`.
- **Demo Mode safeguard**: Disable custom field image uploads in Demo Mode (`POST /api/custom-field-images` returns HTTP `403 Forbidden`), exposing `media_uploads_enabled` and `media_max_file_size` on `GET /api/auth/status`.
- **Web UI support with client-side resizing and sensitive image blur**:
  - Add **Image** type option on `/categories`.
  - Auto-downscale selected/captured photos client-side (`1600px` longest edge, JPEG quality `0.82`) before upload, baking EXIF orientation and stripping GPS metadata, and validate against `media_max_file_size`.
  - Add mobile-friendly photo picker, thumbnail preview, variant inherit/override/clear controls, and Demo Mode disabled notice in custom field forms.
  - Render non-sensitive image values on Product detail as thumbnails opening a click-to-zoom lightbox; render sensitive image values as a blurred/frosted click-to-reveal placeholder (fetching neither image ID nor bytes until revealed) with zoom and Hide controls.

## Capabilities

### New Capabilities
<!-- None; all changes extend existing capabilities. -->

### Modified Capabilities
- `category-custom-fields`: Add `field_type: "image"`, reference-based persistence and multi-row sharing across value tables, upload/serve endpoints with magic-byte validation and security headers, interactive-only access for sensitive images, and orphan garbage collection.
- `self-hosted-deployment`: Add optional `MEDIA_PATH` and `MEDIA_MAX_FILE_SIZE` environment variables (with human-readable size parsing and fail-fast validation) and ensure `docker-entrypoint.sh` prepares `MEDIA_PATH` ownership.
- `embeddable-app`: Extend `app.Config` with `MediaStore`, `MediaPath`, and `MediaMaxFileSize` and ensure `DisableEnvFallback` isolates media configuration from process environment variables.
- `demo-mode`: Disable custom field image uploads (`POST /api/custom-field-images`) in Demo Mode and report `media_uploads_enabled: false` on `GET /api/auth/status`.
- `web-ui`: Add **Image** custom field option on `/categories`, client-side downscaling photo picker/preview/inherit controls across forms, Demo Mode disabled notice, Product detail thumbnail with click-to-zoom lightbox, and blurred/frosted click-to-reveal placeholder for sensitive images.

## Impact

- **Database**: New migration `internal/db/migrations/022_image_custom_fields.sql` rebuilding `category_custom_fields` to expand the `field_type` `CHECK` constraint (safely outside a transaction in `internal/db/db.go` with `PRAGMA foreign_key_check`), adding `custom_field_images`, and adding `value_image_id` columns/indexes on `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values`.
- **New package**: `internal/media` (`BlobStore` interface, sharded local-disk store, in-memory store, human-readable size parser, unit tests).
- **Backend & Embedding**: `internal/api/custom_fields.go`, `internal/api/custom_field_images.go` (or equivalent handler file), `internal/api/server.go`, `internal/api/catalog.go`, `internal/api/items.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `cmd/itemized/main.go`, `app/app.go`, `app/app_test.go`.
- **Container**: `docker-entrypoint.sh` (and `Dockerfile` if default `MEDIA_PATH` env metadata is added).
- **Frontend**: `web/src/api.ts`, `web/src/utils/imageResize.ts`, `web/src/pages/TaxonomyPages.tsx`, `web/src/components/CustomFieldsInputs.tsx`, `web/src/pages/ProductDetailPage.tsx`, and Vitest tests.
- **Documentation**: `docs/self-hosting/configuration.md`, `docs/self-hosting/README.md`, `docs/contributing/packages.md`, `docs/architecture.md`, `docs/api.md`, `docs/use/locations-and-categories.md`, `docs/use/inventory-and-expiration.md`, plus regenerated `README.md` and in-app help bundle via `make docs-build`.
