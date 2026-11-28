# Tasks

## 1. Dependencies & Database Migration

- [x] 1.1 Add pure-Go font/image (`golang.org/x/image`) and QR (`github.com/skip2/go-qrcode`) dependencies to `go.mod`, embed an open-source sans-serif TTF family (Regular + Bold) under `internal/printer/fonts/`, and verify `CGO_ENABLED=0 go build ./...` succeeds.
- [x] 1.2 Add SQLite migration `internal/db/migrations/007_universal_label_printing.sql` to recreate `printers` with the expanded driver `CHECK` constraint (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`) and media columns (`label_width_mm`, `label_height_mm`, `dpi`, `media_type`, `auto_detect_media`), migrate existing printer rows with sensible defaults, and clear legacy raw ZPL rows in `label_templates`; verify with unit tests in `internal/db/db_test.go` covering fresh and upgraded databases.

## 2. Structured Template Schema & Pure-Go Layout Renderer

- [x] 2.1 Replace embedded `internal/printer/templates/*.zpl` and `internal/printer/funcs.go` with structured JSON template types, validation, and embedded default templates (`item`, `product`, `location`) supporting `auto`, `qr_left`, `qr_right`, `qr_top`, and `text_only` layouts; verify with unit tests in `internal/printer/` covering validation errors and default loading.
- [x] 2.2 Implement the pure-Go 1-bit monochrome bitmap renderer (QR code generation, embedded TTF text wrapping/downscaling, monochrome icons, and responsive `auto` layout selection for landscape vs. square/portrait media) plus PNG preview encoding; verify with unit tests asserting expected pixel dimensions, non-empty output, and aspect-ratio layout switching across multiple label sizes and DPIs.
- [x] 2.3 Implement the pure-Go exact-size single-page PDF encoder (embedding the 1-bit monochrome image with `/FlateDecode` and exact `MediaBox` dimensions in points); verify with unit tests inspecting PDF header, `MediaBox` dimensions, and stream integrity.

## 3. Pluggable Printer Drivers

- [x] 3.1 Refactor the `Driver` interface in `internal/printer/` to accept rendered labels (`RenderedLabel` + `PrinterConfig`), update `ipp_zpl` and `raw_tcp_zpl` to encode 1-bit bitmaps via ZPL `^GFA` (with IPP `media-ready` parsing and fallback for `auto_detect_media`), and update `internal/printer/printer_test.go` to pass.
- [x] 3.2 Implement `ipp_pdf` driver using `goipp` `Print-Job` with `application/pdf` and optional `media-ready` auto-detection; verify with HTTP test server unit tests checking IPP attributes and PDF payload.
- [x] 3.3 Implement `brother_ql_tcp` driver encoding Brother QL 1-bit raster commands (720-dot printhead centering, media width/length, die-cut vs. continuous flags, auto-cut) over normalized raw TCP `:9100`; verify with fake TCP listener unit tests checking raster header, line framing, and endpoint normalization.
- [x] 3.4 Implement `tspl_tcp` driver encoding TSPL2 `SIZE`, `GAP`, `CLS`, `BITMAP` (inverted polarity), and `PRINT` commands over normalized raw TCP `:9100`, and register `browser_pdf` as a client-side driver; verify with fake TCP listener unit tests checking TSPL output and bit polarity.

## 4. Backend API Endpoints & Workflows

- [x] 4.1 Update printer CRUD handlers (`GET/POST /api/printers`, `PATCH/DELETE /api/printers/{id}`, `POST /api/printers/{id}/test`) in `internal/api/workflows.go` to accept, validate, normalize (raw TCP for `raw_tcp_zpl`, `brother_ql_tcp`, `tspl_tcp`; optional endpoint for `browser_pdf`), and persist all 6 drivers and media fields; verify with API tests in `internal/api/api_test.go`.
- [x] 4.2 Update `PUT /api/label-templates/{entityType}`, `GET /api/label-templates`, and `DELETE /api/label-templates/{entityType}` for structured JSON templates and add admin-only `POST /api/label-templates/preview` returning `image/png`; verify with API tests covering validation (422), non-admin rejection (403), reset, and PNG preview response.
- [x] 4.3 Add authenticated `GET /api/labels/{entityType}/{id}/pdf` (and `POST /api/printers/{id}/test?format=pdf` for `browser_pdf` test prints), update manual print endpoints to return `pdf_urls` when a `browser_pdf` printer is enabled, and ensure `printToActivePrinters` silently skips `browser_pdf` during background Purchase/Open/Transfer auto-prints; verify with API tests in `internal/api/api_test.go`.

## 5. Frontend Settings, WYSIWYG Builder & Client PDF Printing

- [x] 5.1 Update `web/src/api.ts` types and `web/src/components/settings/LabelPrintingPanel.tsx` printer form and list to support all 6 drivers, driver-aware endpoint inputs (hidden for `browser_pdf`), label size presets + custom mm/in dimensions, DPI, die-cut/continuous toggle, IPP auto-detect toggle, inline edit, and `browser_pdf` Test Print; verify with Vitest tests in `web/src/pages/SettingsPage.test.tsx`.
- [x] 5.2 Replace the raw ZPL textarea in `LabelPrintingPanel.tsx` with the mobile-friendly structured WYSIWYG label builder (layout mode selector, QR size, padding, toggleable/reorderable fields with size/bold/lines/icon/date options, live server-rendered PNG preview with printer/size switcher, save, and reset); verify with Vitest tests in `web/src/pages/SettingsPage.test.tsx`.
- [x] 5.3 Update manual Print Label triggers across the web UI (`ProductDetailPage`, `TaxonomyPages`, etc.) to open/print returned `pdf_urls` for `browser_pdf` printers (via hidden print iframe with direct-link fallback) alongside existing LAN printing feedback, and update printer/template help docs under `docs/`; verify with Vitest tests (`npm test`) and docs check (`npm run docs:check`).

## 6. Integration Verification

- [x] 6.1 Run full Go verification (`go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and frontend verification (`cd web && npm test && npm run build`) and confirm zero errors or diagnostics.

## 7. 3×3 Anchor Grid Layout & Printer Form Layout Fixes

- [x] 7.1 Update `Template` JSON schema (`qr: { enabled, position, size }`, `fields[].position`, `fields[].align`), validation, and embedded default templates (`item.json`, `product.json`, `location.json` — with default `item` placing QR at `middle_left`, `product_name` at `top_right` left-aligned, and `due_date` at `bottom_right` right-aligned); verify with unit tests in `internal/printer/printer_test.go`.
- [x] 7.2 Refactor `internal/printer/render.go` to implement the 9-position (3×3) anchor grid layout engine with smart QR-avoidance bounding boxes, vertical stacking for shared anchors, and independent `left`/`center`/`right` text alignment; verify with unit tests asserting placement, alignment, and stacking across multiple label sizes.
- [x] 7.3 Fix the desktop/mobile printer media form layout in `web/src/components/settings/LabelPrintingPanel.tsx` so width/height inputs are never truncated, replace the global layout dropdown with a 3×3 anchor grid picker for the QR code and each field plus per-field text alignment controls, and update `web/src/api.ts`, `SettingsPage.test.tsx`, and `docs/configure/label-printing.md`; verify with `cd web && npm run docs:build && npm test && npm run docs:check && npm run build`.
- [x] 7.4 Run full Go verification (`CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and frontend verification (`cd web && npm test && npm run build`) and confirm zero errors or diagnostics.

## 8. Non-Overlapping Grid Solver, Interactive 3×3 Board & Printer Form Polish

- [x] 8.1 Refactor `internal/printer/render.go` into a strictly non-overlapping CSS-Grid/Flexbox row & column solver (partitioning QR vs. text area, then partitioning occupied vertical rows `top`/`middle`/`bottom` and horizontal columns `left`/`center`/`right` with gaps and uniform font downscaling so elements never collide); verify with unit tests in `internal/printer/printer_test.go` asserting disjoint element bounds for `top_right` + `bottom_right` and `top_left` + `middle_right` layouts.
- [x] 8.2 Replace per-row miniature 3×3 grids in `web/src/components/settings/LabelPrintingPanel.tsx` with a single shared interactive 3×3 Label Grid Board (showing element pills in their cells, click-to-select inspector for alignment/size/bold/icon/prefix/QR size, click-cell-to-move, and an Available Fields bar).
- [x] 8.3 Fix unit-aware `min`/`max` bounds on custom width/height inputs (`0.2–12 in` vs `5–300 mm`), update driver dropdown labels to model-first popularity order (`Browser Print / PDF`, `Brother QL`, `CUPS / AirPrint / IPP Everywhere`, `Zebra / ZPL Compatible`, `Zebra ZSB Series`, `Rollo / Munbyn / TSC / iDPRT`), and update `web/src/pages/SettingsPage.test.tsx` and `docs/configure/label-printing.md`; verify with `cd web && npm run docs:build && npm test && npm run docs:check && npm run build`.
- [x] 8.4 Run full Go verification (`CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and frontend verification (`cd web && npm test && npm run build`) and confirm zero errors or diagnostics.

## 9. Cell-Focused 3×3 Grid Table & Printer Form Refinement

- [x] 9.1 Refactor the Label Designer in `web/src/components/settings/LabelPrintingPanel.tsx` from click-to-move to a cell-focused 3×3 grid where clicking any cell selects it and displays a table of the elements in that cell (inline edit for alignment/size/bold/icon/prefix/QR size, reorder, delete) plus an add-element control for that cell.
- [x] 9.2 Update the printer form layout in `LabelPrintingPanel.tsx` (give the driver dropdown generous width without truncation, remove the dashed `browser_pdf` box, show the endpoint input only for network drivers, and move `browser_pdf` to the bottom of the driver list), and update `web/src/pages/SettingsPage.test.tsx` and `docs/configure/label-printing.md`; verify with `cd web && npm run docs:build && npm test && npm run docs:check && npm run build`.
- [x] 9.3 Run full verification (`cd web && npm run docs:build && npm test && npm run docs:check && npm run build`, `CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and confirm zero errors or diagnostics.

## 10. Auto-Detect Size Option, Updated Defaults & Settings Learn More Alignment

- [x] 10.1 Update `POST /api/printers` and `PATCH /api/printers/{id}` in `internal/api/workflows.go` to immediately query IPP `media-ready` when `auto_detect_media` is true on IPP drivers (outside demo mode), persisting detected `label_width_mm`/`label_height_mm` or returning an error if the printer cannot be queried; verify with API tests in `internal/api/label_printing_test.go`.
- [x] 10.2 Update embedded default templates (`item.json`, `product.json`, `location.json`) to anchor QR (`sm`) at `middle_left` and stack the primary + secondary fields (`md` bold + `sm` with icon, left-aligned, no prefix) in `middle_right`, and update `internal/printer/printer_test.go`.
- [x] 10.3 Replace the auto-detect checkbox in `LabelPrintingPanel.tsx` with `Auto-detect...` in the Label Size dropdown (default for IPP drivers, hiding manual width/height inputs while selected), align all Settings `Learn more` buttons immediately to the right of their card headings across all Settings panels (`LabelPrintingPanel`, `GeneralSettingsPanel`, `UsersSsoPanel`, `AiClassificationPanel`, `ApiTokensPanel`, `AccountPreferencesPanel`, `NotificationsCard`), and update `SettingsPage.test.tsx` and `docs/configure/label-printing.md`.
- [x] 10.4 Run full verification (`cd web && npm run docs:build && npm test && npm run docs:check && npm run build`, `CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and confirm zero errors or diagnostics.

## 11. Zebra ZSB ZPL Compression & IPP Error Reporting

- [x] 11.1 Update `EncodeZPL` in `internal/printer/drivers.go` to omit `^PW`/`^LL` and use standard ZPL II ASCII RLE compression for `^GFA`, and update `IPPDriver.Print` to decode and validate the IPP response status code (surfacing IPP `status-message` on errors); verify with unit tests in `internal/printer/printer_test.go`.
- [x] 11.2 Run full Go verification (`CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check` on all Go files) and confirm zero errors or diagnostics.
- [x] 11.3 Fix the ZPL II `^GFA` RLE repeat-count case mapping in `internal/printer/drivers.go` (`G`–`Y` = 1–19, `g`–`z` = 20–400), update the round-trip decoder test in `internal/printer/printer_test.go` to match the ZPL II spec, and verify with `CGO_ENABLED=0 go test ./...`, `go vet ./...`, and `gopls check`.
