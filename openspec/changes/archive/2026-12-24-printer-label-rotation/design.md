# Design

## Context

See `proposal.md` for motivation (GitHub issue #98). Today, `itemized` splits label configuration into two layers:

- **Printers** own physical media attributes (`label_width_mm`, `label_height_mm`, `dpi`, `media_type`, `auto_detect_media`).
- **Templates** (`item`, `product`, `location`) are printer-agnostic JSON layouts shared across all printers.

All six drivers (`ipp_zpl`, `raw_tcp_zpl`, `ipp_pdf`, `brother_ql_tcp`, `tspl_tcp`, `browser_pdf`), Test Print, single/batch PDF export, and Live Preview consume the 1-bit monochrome `*RenderedLabel` produced by `printer.RenderLabel`. In particular, `EncodeBrotherQL` enforces `Media.WidthMM <= 65` (the 62 mm printhead) and feeds `HeightDots` along the roll, and `EncodeMultiPagePDF` writes `MediaBox` directly from `Media.WidthMM × Media.HeightMM`.

## Goals / Non-Goals

**Goals:**
- Support per-printer `0°`, `90°`, `180°`, and `270°` clockwise rotation for all drivers and all label sizes (auto-detect, presets, and custom).
- Lay out `90°`/`270°` labels on the swapped `H × W` canvas so landscape layouts use the full roll length before being rotated into physical `W × H` output.
- Produce identical physical output across all six drivers, Test Print, single/batch PDFs, and Live Preview without relying on driver-specific rotation commands.
- Keep `RenderedLabel.QRRect` and `RenderedLabel.ElementRects` accurate and disjoint in post-rotation output coordinates.

**Non-Goals:**
- Arbitrary non-90° rotation angles.
- Template-level or per-entity-type rotation overrides.
- Driver-specific rotation directives (PDF `/Rotate`, ZPL `^FWR`, TSPL `DIRECTION`) or changing `EncodeBrotherQL`, `EncodeZPL`, `EncodeTSPL`, or `EncodeMultiPagePDF`.

## Decisions

### 1. Store `rotation` on `printers` (not in Template JSON)
- **Decision**: Add `rotation INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270))` to `printers` via `internal/db/migrations/026_printer_rotation.sql`.
- **Rationale**: Feed orientation on a roll or mounted thermal printer is a property of the printer and loaded media. Placing `rotation` on `Printer` keeps templates printer-agnostic, applies consistently across `item`, `product`, `location`, and Test Print, and avoids conflicts when an instance has multiple printers with different orientations.
- **Alternatives considered**:
  - *Template JSON setting*: Avoids a migration and matches #98's literal mention of the Label Designer, but requires duplicating orientation across all three templates and breaks printer-agnosticism when two printers feed differently.
  - *Both printer and template settings*: Adds two overlapping controls with surprising precedence/additive rules.

### 2. Carry `Rotation` through `MediaSpec`, `PrinterConfig`, `PrinterRecord`, and preview API
- **Decision**: Add `Rotation int` (`json:"rotation"`) to `MediaSpec` and `PrinterConfig` (`internal/printer`), and `PrinterRecord` (`internal/api/workflows.go`). Default to `0` when omitted. In `ValidateMediaSpec`, reject any value outside `{0, 90, 180, 270}` with an error surfaced as HTTP 422 on `POST /api/printers`, `PATCH /api/printers/{id}`, and `POST /api/label-templates/preview`.
- **Rationale**: Every render path (`Print`, `PrintBatch`, `handleTestPrinter`, `handleRenderLabelPDF`, `handleRenderBatchLabelPDF`, `handlePreviewLabelTemplate`) already accepts `MediaSpec` or derives it via `PrinterConfig.MediaSpec()`.
- **IPP auto-detect preservation**: In `Service.PrintBatch`, when `auto_detect_media` queries IPP `media-ready`, only `media.WidthMM` and `media.HeightMM` are overwritten, so `media.Rotation` is preserved.

### 3. Perform canvas swap and clockwise bitmap rotation inside `RenderLabel`
- **Decision**:
  1. Compute physical `wDots` and `hDots` from `media.WidthMM`, `media.HeightMM`, and `media.DPI` (each clamped `>= 32`).
  2. Determine layout canvas dimensions:
     - `rotation == 0` or `180`: `canvasW = wDots`, `canvasH = hDots`
     - `rotation == 90` or `270`: `canvasW = hDots`, `canvasH = wDots`
  3. Render QR code, text grid, and `thresholdMonochrome` onto `img` of size `(canvasW, canvasH)`.
  4. If `media.Rotation != 0`, rotate `img` clockwise into a new `(wDots, hDots)` `*image.Gray` with `rotateGray`:
     - `90°` CW (`src` `sw × sh` → `dst` `sh × sw`): `dst(sh-1-y, x) = src(x, y)`
     - `180°` (`src` `sw × sh` → `dst` `sw × sh`): `dst(sw-1-x, sh-1-y) = src(x, y)`
     - `270°` CW (`src` `sw × sh` → `dst` `sh × sw`): `dst(y, sw-1-x) = src(x, y)`
  5. Transform `qrRect` and every entry in `elementRects` with a matching `rotateRect(rect, sw, sh, rotation)` helper (using half-open rectangle endpoints `Min..Max` mapped carefully so `Max - 1` maps cleanly before adding `+1`).
  6. Keep `RenderedLabel.WidthDots = wDots`, `RenderedLabel.HeightDots = hDots`, and `RenderedLabel.Media = media` (physical dimensions).
- **Rationale**: Single source of truth for all six drivers and previews. Zero PDF `/Rotate` inconsistencies across CUPS, AirPrint, and browser PDF viewers, and Brother QL's 62 mm printhead width check continues to validate the physical roll width.
- **Alternative considered**: Driver-specific rotation (`^FWR`, PDF `/Rotate`, TSPL `DIRECTION`) — rejected because each protocol handles text alignment, QR orientation, and media bounds differently and Live Preview would diverge from printed output.

### 4. Expose Rotation in the Settings printer form and inherit it in Live Preview
- **Decision**:
  - In `web/src/components/settings/LabelPrintingPanel.tsx`, add a `Rotation` `<select>` with options `0°`, `90°`, `180°`, `270°` inside the printer form, visible for all drivers and all label sizes (including IPP `Auto-detect...`). Bound width cleanly so desktop and mobile viewports stay free of horizontal overflow.
  - Reset `pRotation` to `0` in `resetPrinterForm`, populate `pr.rotation ?? 0` in `startEditPrinter`, and include `rotation: pRotation` in create/update payloads.
  - In the configured printers list, append `· <rotation>°` only when `(pr.rotation ?? 0) !== 0`.
  - In Live Preview, include `rotation: pr.rotation ?? 0` in `previewDimensions` for configured printers (and `0` for presets). Append `· <rotation>°` to configured printer dropdown labels and the Live Preview header when `rotation !== 0`. Render the rotated-as-printed PNG directly.
  - Do not add a rotation selector to the Label Designer template editor.
- **Rationale**: Keeps the ownership model unambiguous (printers own rotation) while giving immediate WYSIWYG confirmation that `90°` vs `270°` matches the printer's feed direction.

## Risks / Trade-offs

- **[Users initially looking in the Label Designer]** → Mitigation: Live Preview shows the selected printer's rotation in its dropdown label and header, and `docs/configure/label-printing.md` documents rotation right under **Adding a label printer**.
- **[`rotateRect` off-by-one on half-open `image.Rectangle` bounds]** → Mitigation: Map inclusive pixel corners `(Min.X, Min.Y)` and `(Max.X-1, Max.Y-1)` and convert back to half-open `[min, max+1)`, covered by unit tests asserting non-empty bounds within `(wDots, hDots)` and disjointness for `0°`, `90°`, `180°`, and `270°`.
- **[Confusing `90°` vs `270°` CW direction]** → Mitigation: Live Preview displays the exact rotated-as-printed bitmap so administrators can visually confirm orientation before printing, and unit tests verify pixel/corner placement for `90°`, `180°`, and `270°`.
- **[Migration number collision]** → Mitigation: Verified `internal/db/migrations/` ends at `025_disable_due_date.sql`; use `026_printer_rotation.sql`. (Note `024_` had two files historically; `026_` is uniquely ordered.)

## Migration Plan

- `026_printer_rotation.sql` runs an additive `ALTER TABLE printers ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270));`.
- Existing printers automatically receive `rotation = 0`, preserving prior behavior with zero manual operator steps.
- Rollback safety: older binaries that don't select `rotation` continue working against a table with a defaulted column; explicit rollback requires no data loss.
