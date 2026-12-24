# Proposal

## Why

Users printing on narrow or continuous thermal rolls (for example, Brother QL 62 mm continuous DK-2205 via CUPS or direct TCP — see GitHub issue #98) have no way to rotate labels by 0°, 90°, 180°, or 270°. As a result, landscape labels cannot be laid out across the roll length and printed along the feed direction without oversized output, clipping, or exceeding printhead width limits.

## What Changes

- Add a per-printer `rotation` setting (`0`, `90`, `180`, or `270` degrees clockwise, defaulting to `0`) stored on the `printers` table via SQLite migration `026_printer_rotation.sql`, matching `itemized`'s printer-owned media model while keeping label templates printer-agnostic.
- Extend `MediaSpec`, `PrinterConfig`, `PrinterRecord`, `POST /api/printers`, `PATCH /api/printers/{id}`, and `POST /api/label-templates/preview` to accept, validate (returning HTTP 422 for values outside `{0, 90, 180, 270}`), persist, and pass `rotation`.
- Update `RenderLabel` so `90°` and `270°` swap the layout canvas to `label_height_mm × label_width_mm`, lay out the 3×3 anchor grid and QR code, and rotate the rendered 1-bit monochrome bitmap clockwise back into physical `label_width_mm × label_height_mm` dimensions (transforming `QRRect` and `ElementRects` to match output coordinates). `180°` lays out on `label_width_mm × label_height_mm` and rotates the bitmap `180°`; `0°` is unchanged. Because rotation happens inside `RenderLabel`, all six drivers (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`), Test Print, single/batch PDF, and Live Preview work uniformly without driver-specific rotation quirks.
- Add a `Rotation` (`0°`, `90°`, `180°`, `270°`) selector to the **Settings → Label Printing** printer form for all drivers and label sizes (auto-detect, presets, and custom). Display non-zero rotation in the configured printer summary and in the Live Preview dropdown/header, and pass the selected configured printer's `rotation` to Live Preview so the preview displays the rotated-as-printed output without adding a template-level rotation setting.
- Add localized strings in all five web locales (`en`, `de`, `es`, `fr`, `nl`) and document per-printer rotation in `docs/configure/label-printing.md`.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `label-printing`: Extend printer-owned media configuration to store, validate, render, and expose per-printer `rotation` (`0`, `90`, `180`, `270` degrees clockwise), and update Live Preview behavior so selecting a configured printer previews its rotated-as-printed output.

## Impact

- **Database**: New migration `internal/db/migrations/026_printer_rotation.sql` adding `rotation` column (default `0`) with a `CHECK (rotation IN (0, 90, 180, 270))` constraint; migration coverage in `internal/db/db_test.go`.
- **Printer engine**: `internal/printer/template.go`, `internal/printer/printer.go`, `internal/printer/render.go`, `internal/printer/printer_test.go`.
- **API**: `internal/api/workflows.go`, `internal/api/label_printing_test.go`.
- **Frontend & i18n**: `web/src/api.ts`, `web/src/components/settings/LabelPrintingPanel.tsx`, `web/src/pages/SettingsPage.test.tsx`, `web/src/locales/{en,de,es,fr,nl}.json`.
- **Docs**: `docs/configure/label-printing.md` (and rebuilt generated docs/in-app help via `make docs-build`).
