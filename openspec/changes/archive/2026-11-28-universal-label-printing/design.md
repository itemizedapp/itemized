# Design

## Context

See `proposal.md` for motivation. Itemized ships as a single `CGO_ENABLED=0` Go binary inside a minimal Alpine container (`Dockerfile`) with an embedded React + Vite SPA (`web/embed.go`) and SQLite (`modernc.org/sqlite`). Currently, `internal/printer` renders Go `text/template` ZPL files (`templates/*.zpl`) directly into bytes passed to `Driver.Print(ctx, endpoint, zpl []byte)`, and `printers` has a SQLite `CHECK (driver IN ('ipp_zpl', 'raw_tcp_zpl'))` constraint without physical media fields.

## Goals / Non-Goals

**Goals:**
- Decouple label design from printer wire protocols via a pure-Go (`CGO_ENABLED=0`) layout and rasterization engine.
- Produce visually identical labels across ZPL (`ipp_zpl`, `raw_tcp_zpl`), Brother QL (`brother_ql_tcp`), TSPL (`tspl_tcp`), IPP/CUPS PDF (`ipp_pdf`), and Browser Print (`browser_pdf`), as well as the WYSIWYG live preview.
- Support printer-owned physical label sizes (in mm, with presets and custom mm/in input) and responsive shared templates that adapt across landscape, square, and portrait rolls.
- Keep the WYSIWYG editor simple, mobile-friendly, and free of drag-and-drop canvas fragility.

**Non-Goals:**
- Multi-label sheet layouts (e.g., Avery 5160 letter/A4 sheets) — single-label PDFs only for now.
- Direct USB or Bluetooth (Niimbot/Phomemo BLE/SPP) printing from the server container; USB printers are supported via CUPS (`ipp_pdf`) or OS print dialog (`browser_pdf`).
- Backwards compatibility for legacy raw ZPL custom templates.

## Decisions

### 1. Universal Intermediate Format: 1-Bit Monochrome Bitmap + Single-Label PDF
- **Decision**: Render every structured template + `LabelPayload` + `MediaSpec` (`width_mm`, `height_mm`, `dpi`) into a 1-bit monochrome `*image.Gray` (thresholded to strict black/white) in pure Go. All thermal drivers encode that bitmap into their native wire format (`ZPL ^GFA`, `Brother QL raster`, `TSPL BITMAP`), while `ipp_pdf` and `browser_pdf` wrap the rendered monochrome image in a minimal exact-dimension single-page PDF (`MediaBox [0 0 width_pt height_pt]`, Flate-compressed 1-bit `ImageMask`/XObject).
- **Rationale**: Almost every thermal protocol natively accepts 1-bit rasters, and Brother QL *only* speaks 1-bit raster. Using one pure-Go renderer guarantees pixel-exact WYSIWYG parity across every printer and full UTF-8/icon support without relying on printer-resident fonts or headless Chromium.
- **Alternatives considered**:
  - *Per-protocol native command generators (ZPL text + TSPL text + Brother raster)*: Requires maintaining 3+ independent text-wrapping/font-metric implementations and causes layout drift across printers.
  - *Headless browser / Chrome HTML-to-PDF*: Bloats the ~25 MB Alpine image to 400+ MB and breaks lightweight Raspberry Pi / multi-arch deployments.

### 2. Pure-Go Font, QR, Icon, and PDF Rendering
- **Decision**:
  - Embed an open-source sans-serif TrueType font family (Regular + Bold, e.g., Inter or Liberation Sans) via `//go:embed` and rasterize with `golang.org/x/image/font/opentype` (pure Go, `CGO_ENABLED=0`).
  - Generate pixel-aligned QR codes with `github.com/skip2/go-qrcode` (pure Go) scaled by integer module multiples so QR bars stay razor-sharp at 203 and 300 DPI.
  - Render built-in crisp monochrome icons (`hourglass`, `snowflake`, `calendar`, `box`, `pin`) from small embedded bitmaps or vector primitives scaled to line height.
  - Implement a small, self-contained pure-Go PDF writer (~150 lines using stdlib `compress/zlib`) that emits a single-page PDF 1.4 document with exact `MediaBox` in PostScript points (`mm * 72 / 25.4`) and a 1-bit `/FlateDecode` image stream.
- **Rationale**: Zero CGo, minimal dependency footprint, fast deterministic unit tests, and exact physical page dimensions for CUPS/AirPrint/OS print dialogs.

### 3. Structured Template Schema & 3×3 Anchor Grid Layout Engine
- **Decision**: Store templates as JSON in `label_templates.content` using a 9-position (3×3) anchor grid (`top_left`, `top_center`, `top_right`, `middle_left`, `middle_center`, `middle_right`, `bottom_left`, `bottom_center`, `bottom_right`) for both the QR code and each field, plus independent per-field text alignment (`left`, `center`, `right`):
  ```json
  {
    "version": 1,
    "padding_mm": 2.0,
    "qr": { "enabled": true, "position": "middle_left", "size": "md" },
    "fields": [
      { "field": "product_name", "enabled": true, "position": "top_right", "align": "left", "size": "lg", "bold": true, "max_lines": 3 },
      { "field": "due_date", "enabled": true, "position": "bottom_right", "align": "right", "size": "md", "icon": "hourglass", "date_format": "2006-01-02" }
    ]
  }
  ```
  - **Non-overlapping CSS-Grid / Flexbox row & column solver**: First partition the label into QR vs. text area (e.g., `[QR | Text]` when QR is left-anchored, `[Text | QR]` when right-anchored, `[QR / Text]` when top-center, `[Text / QR]` when bottom-center). Inside the text area, partition vertically strictly across **occupied rows** (`top`, `middle`, `bottom`) separated by `gap`: measure each occupied row's natural height, allocate compact rows (e.g., single-line `due_date` at `bottom`) their exact needed height, give remaining height to multi-line rows (e.g., `product_name` at `top`), and downscale fonts uniformly if combined occupied row heights exceed the available height. Within each row, partition horizontally across occupied columns (`left`, `center`, `right`) with `gap` so no two elements can ever share pixels.
  - **Cell-Focused 3×3 Label Grid Board UI**: Display a single 3×3 grid showing the elements placed in each cell. Clicking any cell selects that cell and renders a table of the elements in that cell directly below (with inline edit, reorder, and delete controls, plus an add-element control for that cell)—avoiding click-to-move ambiguity.
  - **Printer media form, auto-detect, & Settings polish**: Give the printer name and driver dropdown a spacious 2-column top row so model-first driver labels never truncate, render the endpoint input only for network drivers (removing any dashed placeholder box for `browser_pdf`), place `browser_pdf` at the bottom of the driver list to encourage LAN printing, and enforce unit-aware dimension bounds (`5–300 mm` or `0.2–12 in`). Replace the standalone auto-detect checkbox with an `Auto-detect...` option in the Label Size dropdown (default for IPP drivers); on create/update when `auto_detect_media` is true (outside demo mode), immediately query IPP `media-ready`, persist the detected `label_width_mm`/`label_height_mm`, or return an error if detection fails. Place `Learn more` inline immediately to the right of every Settings card heading across all Settings panels for visual consistency.
- **Rationale**: A 3×3 anchor grid with independent text alignment gives users intuitive corner/edge placement (like QR at `middle_left`, title at `top_right` left-aligned, expiration at `bottom_right` right-aligned) while remaining responsive across arbitrary label sizes and easy to edit via a visual 3×3 picker on both desktop and mobile.

### 4. Driver Protocol Encoders
- **Decision**: Change `Driver` interface to accept a rendered `RenderResult` (or `RenderedLabel` containing the 1-bit bitmap, `MediaSpec`, and lazy PDF bytes) plus `PrinterConfig`:
  - `ipp_zpl`: Encodes 1-bit bitmap to ZPL II ASCII RLE-compressed `^GFA` (`G`–`Y` = 1–19, `g`–`z` = 20–400, `:` repeat row, `,`/`!` row fill) inside `^XA^FO0,0^GFA,...^FS^XZ` (omitting `^PW`/`^LL` so Zebra ZSB RFID smart cartridges and calibrated ZPL printers do not abort on media-dimension conflicts) and posts via `goipp` with `application/vnd.zebra-zpl` (zero margins). Decodes the IPP `Print-Job` response message to surface any IPP-level error status codes and `status-message` details. Supports IPP `media-ready` parsing when `auto_detect_media` is true.
  - `raw_tcp_zpl`: Same RLE-compressed ZPL `^GFA` payload sent over normalized `host:port` (default `:9100`).
  - `ipp_pdf`: Posts exact-size PDF bytes via `goipp` `Print-Job` with `document-format: application/pdf` and `media-col` / zero margins. Supports `auto_detect_media` via `media-ready`.
  - `brother_ql_tcp`: Encodes Brother QL raster protocol over TCP `:9100` (invalidate 200 zero bytes, initialize `ESC @`, switch to raster mode `ESC i a 01`, print information `ESC i z` with media width/length and die-cut vs. continuous flags, expanded/cut mode `ESC i M` / `ESC i K`, 90-byte 720-dot centered raster lines `g 00 5A <data>`, and print-with-feed `0x1A`).
  - `tspl_tcp`: Encodes TSPL2 commands over TCP `:9100` (`SIZE <w> mm, <h> mm`, `GAP 2 mm, 0 mm` for die-cut or `GAP 0 mm, 0 mm` for continuous, `DIRECTION 1`, `CLS`, `BITMAP 0,0,<widthBytes>,<heightDots>,0,<rawInvertedBits>`, `PRINT 1,1`).
  - `browser_pdf`: No network transport; skipped by `printToActivePrinters` during background auto-prints. Manual print actions request `GET /api/labels/{entityType}/{id}/pdf?printer_id=<id>` (or `POST /api/printers/{id}/test?format=pdf` for Settings test print) and open/print the returned `application/pdf` in the browser.
- **Rationale**: Keeps each driver isolated (~80–150 lines) and easily unit-testable with golden byte assertions and fake TCP/HTTP servers.

### 5. Database Schema & Migration (`007_universal_label_printing.sql`)
- **Decision**: Because SQLite cannot alter a `CHECK` constraint in place, migration `007` will:
  1. Create `printers_new` with `driver CHECK (driver IN ('ipp_zpl', 'raw_tcp_zpl', 'ipp_pdf', 'brother_ql_tcp', 'tspl_tcp', 'browser_pdf'))`, plus `label_width_mm REAL NOT NULL DEFAULT 57.15`, `label_height_mm REAL NOT NULL DEFAULT 31.75`, `dpi INTEGER NOT NULL DEFAULT 300`, `media_type TEXT NOT NULL DEFAULT 'die_cut' CHECK (media_type IN ('die_cut', 'continuous'))`, `auto_detect_media INTEGER NOT NULL DEFAULT 0`.
  2. Copy existing rows from `printers` (setting `dpi = 203` for `raw_tcp_zpl`, `dpi = 300` and `auto_detect_media = 1` for `ipp_zpl`), drop `printers`, and rename `printers_new` to `printers`.
  3. Clear legacy raw ZPL rows in `label_templates` (`DELETE FROM label_templates WHERE substr(ltrim(content), 1, 1) != '{'`).
- **Rationale**: Safe, idempotent SQLite migration that preserves all existing printer records while cleanly transitioning templates to JSON.

### 6. Live Preview & Manual Print API Surface
- **Decision**:
  - `POST /api/label-templates/preview` (admin-only): accepts `{ entity_type, template, width_mm, height_mm, dpi, sample_payload? }` and returns `image/png` rendered by the exact server layout engine.
  - `GET /api/labels/{entityType}/{id}/pdf` (authenticated `admin` or `member`): renders a single-page `application/pdf` using the active `browser_pdf` printer's media config (or optional `printer_id` query param).
  - Existing manual print endpoints (`POST /api/items/{id}/print`, `POST /api/products/{id}/print`, `POST /api/locations/{id}/print`) return `{ ok: true, warnings?: [...], pdf_urls?: [...] }` so the frontend knows whether to open a browser PDF print view in addition to (or instead of) server-side LAN printing.

## Risks / Trade-offs

- **Brother QL hardware model variance (62mm vs. 103mm printheads)** → Start with the standard 62mm-class 720-dot printhead (QL-720NW, QL-810W, QL-820NWB, which represent the vast majority of self-hosted units) and validate media widths against supported DK roll widths (e.g., 12–62mm), with clear documentation of supported models.
- **IPP `media-ready` format diversity across vendors** → Parse standard PWG media size names (`<class>_<name>_<W>x<H>(mm|in)`) best-effort and always fall back gracefully to the printer's configured `label_width_mm` / `label_height_mm`.
- **TSPL polarity & gap defaults across budget printers** → TSPL `BITMAP` uses 0=black / 1=white (inverted vs. ZPL/Brother); cover this with explicit bit-level unit tests and use standard `GAP 2 mm, 0 mm` for die-cut labels.
- **Browser popup blockers on async manual print** → When triggering `browser_pdf` after a `POST .../print` call, avoid `window.open` after an async `await` where browsers may block popups; instead either open a blob URL in a hidden print `<iframe>` (`iframe.contentWindow.print()`) or provide a direct print/download fallback link in the flash banner.

## Migration Plan

1. Apply `007_universal_label_printing.sql` automatically on startup via existing `internal/db` migration runner.
2. Existing `ipp_zpl` and `raw_tcp_zpl` printers continue working immediately using migrated media defaults (`57.15 × 31.75 mm`, 300 DPI / 203 DPI) and the new default visual templates.
3. No manual user intervention required; administrators can adjust label sizes or customize visual templates in Settings at any time.
