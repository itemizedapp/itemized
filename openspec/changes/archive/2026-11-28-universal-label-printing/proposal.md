# Proposal

## Why

Itemized's label printing is currently coupled directly to Zebra ZPL templates hardcoded to a single label size (~2.25"×1" at 300 DPI), limiting adoption to Zebra printers and requiring manual ZPL editing to customize layouts or adapt to different label stock. Broadening printer support to inexpensive, popular self-hosted printers—and replacing raw ZPL templates with a printer-agnostic, multi-size visual label builder—makes label printing accessible to virtually any self-hosted household.

## What Changes

- **Printer-agnostic rendering pipeline**: Replace ZPL-coupled template rendering with a pure-Go (`CGO_ENABLED=0`) structured layout engine that renders shared label designs into 1-bit monochrome bitmaps (at each printer's DPI and physical label dimensions) and exact-size single-label PDFs.
- **Expanded printer drivers**: Add support for:
  - `ipp_pdf` — Generic IPP / CUPS / AirPrint single-label PDF printing (unlocking USB printers shared via CUPS such as DYMO, Rollo, Munbyn, Brother QL-800, and IPP Everywhere printers).
  - `brother_ql_tcp` — Brother QL network printers (QL-810W, QL-820NWB, QL-720NW) via Brother QL 1-bit raster over raw TCP `:9100`.
  - `tspl_tcp` — TSPL/TSPL2 network thermal printers (Rollo Wireless, TSC, Munbyn/iDPRT LAN) via `BITMAP` over raw TCP `:9100`.
  - `browser_pdf` — Client-side single-label PDF print/download configured as a printer type in Settings (enables manual label printing on any OS-installed printer without a LAN printer; skipped during background auto-prints).
  - Update existing `ipp_zpl` and `raw_tcp_zpl` drivers to encode rendered 1-bit bitmaps via ZPL `^GFA` so all drivers produce identical output.
- **Printer-owned label sizes & media settings**: Add per-printer media configuration (`label_width_mm`, `label_height_mm`, `dpi`, `media_type` for die-cut vs. continuous rolls, and optional IPP `media-ready` auto-detection) with common label size presets and custom mm/in dimensions.
- **Structured WYSIWYG label builder**: **BREAKING** — Replace raw ZPL text templates (`templates/*.zpl` and raw ZPL overrides in `label_templates`) with a structured JSON template format per entity (`item`, `product`, `location`) using a non-overlapping 9-position (3×3) CSS-Grid-style layout engine (`top_left` through `bottom_right`) for placing the QR code and each field with independent per-field text alignment (`left`, `center`, `right`), font sizing, icons, and a shared interactive 3×3 Label Grid Board backed by a live server-rendered preview with a printer/size switcher.

## Capabilities

### New Capabilities

_(None — all requirements extend the existing `label-printing` capability.)_

### Modified Capabilities

- `label-printing`: Broaden supported printer drivers (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`), add per-printer label size and media configuration, replace raw ZPL templates with structured printer-agnostic visual templates and live preview/WYSIWYG editing, and define client-side single-label PDF printing behavior.

## Impact

- **Database**: New migration (`007_universal_label_printing.sql`) recreating `printers` with the expanded driver `CHECK` constraint and media columns (`label_width_mm`, `label_height_mm`, `dpi`, `media_type`, `auto_detect_media`), migrating existing printer rows with defaults, and clearing legacy raw ZPL rows in `label_templates`.
- **Backend (`internal/printer/`, `internal/api/`)**: Pure-Go layout renderer (embedded open-source TTF fonts + QR encoder + minimal PDF writer), protocol encoders for ZPL `^GFA`, Brother QL raster, TSPL `BITMAP`, and IPP PDF; updated printer CRUD/validation, template CRUD, live preview endpoint, and single-label PDF print endpoint.
- **Dependencies (`go.mod`)**: Pure-Go additions (`golang.org/x/image` for TrueType rasterization, `github.com/skip2/go-qrcode` for QR generation) preserving `CGO_ENABLED=0` and the minimal Alpine container image.
- **Frontend (`web/src/`)**: Updated `LabelPrintingPanel` with driver-aware printer configuration (media presets, custom sizes, DPI, die-cut/continuous) and a mobile-friendly structured WYSIWYG label builder with live preview; updated manual Print Label actions to handle `browser_pdf` printers.
- **Documentation & Tests**: Updated Go/Vitest tests and help documentation for new printer drivers, label sizes, and the visual label editor.
