# Design

## Context

See [proposal.md](./proposal.md) for motivation and requirements. Currently:

- Category custom fields (`category_custom_fields`) support `text`, `number`, and `boolean` with a SQLite `CHECK (field_type IN ('text', 'number', 'boolean'))` constraint and child FK references from `product_custom_field_values`, `variant_custom_field_values`, and `item_custom_field_values`.
- Custom field values travel through existing JSON endpoints bounded by `maxJSONBodyBytes = 1 MiB` (`internal/api/server.go`).
- `db.Open` configures `conn.SetMaxOpenConns(1)` and `db.Migrate` runs each `.sql` migration inside a transaction (`internal/db/db.go`), where SQLite ignores `PRAGMA foreign_keys = OFF`.
- `docker-entrypoint.sh` creates and `chown`s `DATA_DIR="$(dirname "${DB_PATH:-/data/itemized.db}")"`, and `Dockerfile` mounts `/data`.
- Receipt scanning already provides magic-byte MIME detection (`internal/api/receipt.go`) and client-side canvas downscaling (`web/src/utils/imageResize.ts`).
- `app.Config` (`app/app.go`) supports isolated embedded instances with `DisableEnvFallback`.

## Goals / Non-Goals

**Goals:**
- Keep SQLite focused on structured data by storing image metadata and references in SQLite and raw bytes outside SQLite behind a minimal `BlobStore` interface (`internal/media`).
- Avoid enlarging existing JSON payloads or bumping `maxJSONBodyBytes` by using an upload-then-reference flow.
- Preserve every security invariant of `category-custom-fields` (sensitive masking, interactive-only reveal/download, PAT rejection, magic-byte validation, safe response headers, no client filenames).
- Support zero-config Docker/HA upgrades (default `MEDIA_PATH` co-located with `DB_PATH`) and human-readable `MEDIA_MAX_FILE_SIZE` configuration with fail-fast validation.
- Keep multi-quantity purchases (`POST /api/workflows/purchase` with `quantity > 1`) storage-efficient via shared image ID references.

**Non-Goals:**
- Multiple images per single custom field (users define multiple `image` fields when needed).
- Server-side image transcoding, cropping, or thumbnail generation (client downscales on upload; modern browsers render thumbnails cleanly).
- Public unauthenticated image URLs or presigned object-store URLs.
- Enabling image uploads in Demo Mode.
- Changing receipt scanning's in-memory upload flow.

## Decisions

### 1. External `BlobStore` (`internal/media`) with Sharded Disk Default
Create `internal/media` with:
- `type BlobStore interface { Put(ctx context.Context, id string, r io.Reader) (int64, error); Open(ctx context.Context, id string) (io.ReadCloser, error); Delete(ctx context.Context, id string) error }`
- `DiskStore`: writes atomically (temp file in target dir + `os.Rename`) under `<root>/<id[:2]>/<id>` where `id` is a 128-bit cryptographically random lowercase hex string (32 hex chars, validated against `^[a-f0-9]{32}$` on every operation to prevent path traversal). No user-supplied filename or extension ever touches the filesystem.
- `MemoryStore`: thread-safe map-backed store for unit tests and embedded consumers.
- `ParseByteSize(raw string) (int64, error)`: parses human-readable sizes case-insensitively with optional whitespace:
  - bare integer → exact bytes
  - `B` → bytes
  - `K` / `KB` → 1,000 bytes; `KiB` → 1,024 bytes
  - `M` / `MB` → 1,000,000 bytes; `MiB` → 1,048,576 bytes
  - `G` / `GB` → 1,000,000,000 bytes; `GiB` → 1,073,741,824 bytes
  - Rejects empty, zero, negative, fractional overflow, or unknown suffixes. Default `DefaultMaxFileSize = 5_000_000` (`5MB`).

*Why over SQLite BLOBs*: `SetMaxOpenConns(1)` serializes all queries on one SQLite connection; streaming multi-MB photos out of SQLite would block API writes and bloat backups/WAL checkpoints without reclaiming space until `VACUUM`. Filesystem storage with a 3-method interface keeps SQLite small, reclaims space immediately on delete, and lets `itemized/app` embedders plug in object storage later.

### 2. SQLite Schema & FK-Safe Table Rebuild Migration
Migration `internal/db/migrations/022_image_custom_fields.sql`:
1. Rebuild `category_custom_fields` to expand `CHECK (field_type IN ('text', 'number', 'boolean', 'image'))`, preserving all columns (`id`, `category_id`, `key`, `name`, `scope`, `field_type`, `required`, `sensitive`, `sort_order`, `created_at`, `updated_at`), `UNIQUE(category_id, key)`, and `idx_category_custom_fields_category_order`.
2. Create `custom_field_images`:
   ```sql
   CREATE TABLE custom_field_images (
       id TEXT PRIMARY KEY,
       mime_type TEXT NOT NULL,
       size_bytes INTEGER NOT NULL,
       created_at TEXT NOT NULL
   );
   ```
3. Add `value_image_id TEXT REFERENCES custom_field_images(id)` + partial index (`WHERE value_image_id IS NOT NULL`) to each of:
   - `product_custom_field_values`
   - `variant_custom_field_values`
   - `item_custom_field_values`

*Migration runner adjustment (`internal/db/db.go`)*: Because SQLite ignores `PRAGMA foreign_keys = OFF` inside an active transaction, rebuilding `category_custom_fields` while child tables reference it via `ON DELETE CASCADE` would either fail or cascade-delete child rows. Support a directive comment or explicit non-transactional migration step in `db.Migrate` (e.g., `-- itemized:no_fk_tx` header in `022_image_custom_fields.sql`):
- Execute `PRAGMA foreign_keys = OFF` outside the transaction.
- Run the migration inside a transaction (including `PRAGMA foreign_key_check` validation before commit).
- Always restore `PRAGMA foreign_keys = ON` in a `defer` (verifying no FK violations exist).

*Alternative considered*: Removing the `CHECK` constraint only for future installs. Rejected because existing databases must migrate seamlessly without losing stored custom field values.

### 3. Reference Sharing & Orphan Garbage Collection
Multiple value rows may reference the same `value_image_id` (most notably `POST /api/workflows/purchase` with `quantity > 1`).

- **On write (`prepareCustomFieldOps`)**: When `field_type == "image"`, non-empty string values must pass `id` format validation and exist in `custom_field_images` (otherwise HTTP `422`). `null` or `""` produces a `clear` op.
- **Immediate post-commit cleanup**: Track previously referenced `image_id`s on replaced/cleared/deleted rows inside the transaction (or pre-read before `DELETE FROM category_custom_fields` / `products` / `variants` / `items`). After commit, for each candidate `image_id` that now has zero references across all three value tables, delete the row from `custom_field_images` and call `MediaStore.Delete(ctx, id)` (logging disk errors rather than failing the already-committed HTTP request).
- **Startup & periodic GC sweep**: A helper `Server.CleanupOrphanMedia(ctx, grace)` deletes rows in `custom_field_images` with zero references across all three value tables whose `created_at <= now - 24h`, then removes their blobs from `MediaStore`. In `cmd/itemized/main.go`, run once on startup (best-effort) and periodically (e.g., every 6 hours) in the background context. The 24-hour grace period protects staged uploads between `POST /api/custom-field-images` and form submission.

### 4. Upload-Then-Reference API & Security
- `POST /api/custom-field-images`:
  - Wrapped in `authed` middleware (allows browser cookies, bearer sessions, HA ingress, and PATs when Demo Mode is off).
  - Returns `403` `"disabled in demo mode"` if `s.DemoMode`. Returns `503` if `s.MediaStore == nil`.
  - Wraps body in `http.MaxBytesReader(w, r.Body, s.MediaMaxFileSize + multipartOverhead)` and reads file part with `io.LimitReader(f, s.MediaMaxFileSize + 1)`. Exceeding the limit returns HTTP `413` (multipart body cap) or HTTP `422` (file size cap) with a clear message showing the max size.
  - Detects MIME via magic bytes (reusing/sharing the `receiptImageMIME` helper supporting `image/jpeg`, `image/png`, `image/webp`; rejects SVG and everything else with HTTP `422`).
  - Buffers/streams to `MediaStore.Put(ctx, id, ...)`. On DB insert failure, best-effort calls `MediaStore.Delete(ctx, id)`.
  - Returns HTTP `201`: `{"image": {"id": id, "mime_type": mime, "size_bytes": size}}`.
- `GET /api/custom-field-images/{id}`:
  - Wrapped in `authed` middleware.
  - Validates ID format (`^[a-f0-9]{32}$`), fetches metadata from `custom_field_images` (`404` if missing).
  - Queries whether `{id}` is referenced by any row in `product_custom_field_values`, `variant_custom_field_values`, or `item_custom_field_values` joined to `category_custom_fields` where `sensitive = 1`.
  - If sensitive: rejects Personal API Tokens (`auth.IsAPIToken(r.Context())`) with HTTP `403 Forbidden`, and sets `Cache-Control: private, no-store`.
  - If non-sensitive: sets `Cache-Control: private, max-age=86400, immutable`.
  - Always sets `Content-Type: <stored mime_type>`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'none'`.
  - Opens blob via `MediaStore.Open(ctx, id)` (`404` if missing on disk, logged for operator visibility) and streams directly to `w` without holding the SQLite connection.
- `GET /api/auth/status`:
  - Adds `media_max_file_size` (`int64`, bytes) and `media_uploads_enabled` (`bool`: `!s.DemoMode && s.MediaStore != nil`).

*Why not store sensitive flag on `custom_field_images`*: A category field's `sensitive` flag can be toggled later via `PATCH /api/categories/{id}/fields/{fieldId}`. Joining at read time guarantees toggling `sensitive: true` takes effect immediately for all existing images without backfilling metadata.

*Note on subpath / Home Assistant Ingress*: Read endpoints return only the opaque `image_id` string in `custom_fields`, never an absolute URL. The SPA resolves image URLs through `withBase("/api/custom-field-images/" + id)`.

### 5. Environment Variables, Docker, and Embedding
- `cmd/itemized/main.go`:
  - Reads `MEDIA_MAX_FILE_SIZE` (default `5MB`); calls `log.Fatalf` if invalid.
  - Reads `MEDIA_PATH` (default `filepath.Join(filepath.Dir(dbPath), "media")`). Note: when `dbPath == ":memory:"`, callers should supply `MEDIA_PATH` or `app.Config.MediaStore`; `main.go` creates `media.NewDiskStore(mediaPath)`.
  - Wires `srv.MediaStore` and `srv.MediaMaxFileSize`, and starts the periodic orphan GC goroutine.
- `docker-entrypoint.sh`:
  - Computes `MEDIA_DIR="${MEDIA_PATH:-$(dirname "${DB_PATH:-/data/itemized.db}")/media}"`, runs `mkdir -p "$MEDIA_DIR"` and `chown -R "${PUID}:${PGID}" "$MEDIA_DIR"` when running as root.
- `app/app.go`:
  - Exports `MediaStore` interface (aliased or mirroring `media.BlobStore`) and adds `MediaStore`, `MediaPath`, and `MediaMaxFileSize` fields on `app.Config`.
  - When `cfg.MediaStore != nil`, uses it. Else if `cfg.MediaPath != ""`, initializes `media.NewDiskStore(cfg.MediaPath)`. Else leaves `MediaStore` nil (uploads disabled cleanly; never reads process env when `DisableEnvFallback` is `true`).
  - Defaults `MediaMaxFileSize` to `media.DefaultMaxFileSize` when `<= 0`.

### 6. Frontend Resizing, Forms, and Sensitive Blur
- `web/src/utils/imageResize.ts`: Generalize the filename fallback / options (keep existing `RECEIPT_IMAGE_MAX_EDGE = 1600`, `RECEIPT_IMAGE_JPEG_QUALITY = 0.82`) so custom field photos reuse `downscaleImage`. Canvas re-encoding bakes EXIF orientation and strips GPS/EXIF metadata automatically. Note: if a photo is already `<= 1600px` and the user wants GPS stripped too, consider always passing JPEG/camera photos through canvas when re-encoding or documenting current behavior cleanly; at minimum, downscaling guarantees `<= 1600px` and checks `file.size > media_max_file_size` before uploading.
- `web/src/components/CustomFieldsInputs.tsx`:
  - Extend `CustomFieldType` with `"image"` and `formatCustomFieldTypeLabel` with `"Image"`.
  - Photo picker (`<input type="file" accept="image/*" />`), upload progress state, inline error handling (size limit / unsupported type), thumbnail preview using `withBase("/api/custom-field-images/" + id)`.
  - Variant forms show inherited product thumbnail with an **Override** picker and **Inherit** button.
  - Sensitive image fields in forms render the blurred/frosted placeholder with Lock icon + Reveal (when populated and unrevealed) and Replace.
  - When `media_uploads_enabled === false`, disable file picker and show `"Image uploads are disabled in demo mode."`.
- `web/src/pages/ProductDetailPage.tsx`:
  - Non-sensitive image fields show a compact thumbnail (inside the Metadata Summary card for `product`-scoped fields, and inline on item/variant rows for `item`-scoped/overridden fields) that opens a lightbox modal (keyboard `Escape`, backdrop click, close button) so fine text like cooking instructions is easy to read on mobile and desktop.
  - Sensitive image fields show a frosted/blurred placeholder tile (CSS-styled placeholder pattern—never fetching the `image_id` or real bytes before click) with Lock icon + **Reveal**. Clicking triggers the existing `?include_sensitive=true` fetch, displays the zoomable thumbnail, and shows **Hide** to re-mask it.

## Risks / Trade-offs

- **Raw `.db`-only backups miss image blobs** → Document prominently in `docs/self-hosting/README.md` (Backups and restore drill) and in the changelog `Upgrade note:` that operators backing up only `itemized.db` instead of the full `/data` volume must also back up `MEDIA_PATH`.
- **Orphaned files if a crash happens between `MediaStore.Put` and SQLite insert** → Startup/periodic GC sweeps unreferenced rows older than 24h; optionally also sweep unknown disk files older than 24h not present in `custom_field_images` (Wait-safe: check file mtime `< now - 24h` before deleting).
- **SQLite `PRAGMA foreign_keys = OFF` table rebuild risk** → Migration runs `PRAGMA foreign_key_check` inside the transaction before commit, restores `PRAGMA foreign_keys = ON` unconditionally, and is covered by a migration test seeded with existing product/variant/item custom field values verifying zero rows lost.
- **Unauthenticated or PAT access to sensitive images** → Checked dynamically against `category_custom_fields.sensitive = 1` on every `GET /api/custom-field-images/{id}`, paired with `Cache-Control: private, no-store`, `nosniff`, and `CSP: default-src 'none'`.
- **Small SVG/XSS risk** → Strict magic-byte allowlist (`image/jpeg`, `image/png`, `image/webp` only) plus `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`.
